import { app, BrowserWindow, crashReporter, dialog, ipcMain, Menu, nativeTheme, powerMonitor, screen } from 'electron';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Agent, setGlobalDispatcher } from 'undici';
import type {
  CustomScript,
  Instrument,
  KlineRequestParams,
  MarketCategory,
  PersistedState,
  SystemFontInfo,
  ThemeMode,
  Timeframe,
  UsSessionFilter,
} from '../src/shared/types.js';
import { LocalStore } from './store.js';
import {
  loadWindowState,
  saveWindowState,
  type WindowBoundsState,
} from './windowState.js';
import { MarketDataManager } from './data/index.js';
import { attachWindowRecovery } from './windowRecovery.js';
import { launchMt5Terminal } from './data/mt5Terminal.js';
import { parseCsvKlines } from './data/localCsv.js';
import { LogoCache } from './data/logos.js';
import { fetchCompanyFundamentals, FundamentalsCache } from './data/fundamentals.js';
import { fetchCorporateEvents } from './data/corporateEvents.js';

// Node's fetch drops idle sockets after 4s, so every chart switch paid a fresh
// TLS handshake (~1s). Quote polling every few seconds keeps these warm.
setGlobalDispatcher(new Agent({ keepAliveTimeout: 60_000, keepAliveMaxTimeout: 120_000 }));

// CRITICAL: Redirect ALL Electron userData / sessionData / cache paths off C: drive
// into a portable `userdata/` folder alongside the project / executable, while
// honoring explicit `--user-data-dir` / env overrides for isolated runs.
const portableBaseDir = app.isPackaged ? path.dirname(app.getPath('exe')) : process.cwd();
const explicitUserData =
  app.commandLine.getSwitchValue('user-data-dir') ||
  process.env.ANTITRADE_USER_DATA_DIR ||
  '';
const portableUserDataDir = explicitUserData
  ? path.resolve(explicitUserData)
  : path.resolve(portableBaseDir, 'userdata');
const windowStateFile = path.join(portableUserDataDir, 'window-state.json');
fs.mkdirSync(portableUserDataDir, { recursive: true });
app.setPath('userData', portableUserDataDir);
app.setPath('sessionData', path.join(portableUserDataDir, 'session'));
app.setPath('crashDumps', path.join(portableUserDataDir, 'crashes'));
app.setPath('logs', path.join(portableUserDataDir, 'logs'));
// Keep minidumps locally (never uploaded) so a crash after sleep leaves evidence.
crashReporter.start({ uploadToServer: false });
// Chromium's native occlusion tracking marks the window hidden when the lid
// closes / the screen turns off and on Modern Standby laptops sometimes never
// marks it visible again, leaving a white window until restart.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

let mainWindow: BrowserWindow | null = null;
let store: LocalStore;
let dataManager: MarketDataManager;
let logoCache: LogoCache;
let fundamentalsCache: FundamentalsCache;

function resolveInitialTheme(mode?: ThemeMode): 'dark' | 'light' {
  if (mode === 'light') return 'light';
  if (mode === 'system') {
    return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  }
  return 'dark';
}

function getWindowBackgroundColor(resolvedTheme: 'dark' | 'light'): string {
  return resolvedTheme === 'light' ? '#eceef1' : '#0b0b0c';
}

function createWindow(initialTheme: 'dark' | 'light'): void {
  const displays = screen.getAllDisplays().map((d) => d.workArea);
  const savedWindowState = loadWindowState(windowStateFile, displays);

  mainWindow = new BrowserWindow({
    width: savedWindowState.width,
    height: savedWindowState.height,
    ...(typeof savedWindowState.x === 'number' && typeof savedWindowState.y === 'number'
      ? { x: savedWindowState.x, y: savedWindowState.y }
      : {}),
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: getWindowBackgroundColor(initialTheme),
    title: 'AntiTrade — 全市场自由看盘终端',
    titleBarStyle: 'hidden',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (savedWindowState.isMaximized) {
    mainWindow.maximize();
  }

  let lastNormalBounds = mainWindow.getNormalBounds();
  let windowSaveTimer: ReturnType<typeof setTimeout> | null = null;

  const collectWindowState = (): WindowBoundsState => {
    const win = mainWindow;
    if (!win || win.isDestroyed()) {
      return {
        x: lastNormalBounds.x,
        y: lastNormalBounds.y,
        width: lastNormalBounds.width,
        height: lastNormalBounds.height,
        isMaximized: savedWindowState.isMaximized,
      };
    }
    const maximized = win.isMaximized();
    if (!maximized && !win.isMinimized()) {
      lastNormalBounds = win.getNormalBounds();
    }
    return {
      x: lastNormalBounds.x,
      y: lastNormalBounds.y,
      width: lastNormalBounds.width,
      height: lastNormalBounds.height,
      isMaximized: maximized,
    };
  };

  const persistWindowStateNow = () => {
    if (windowSaveTimer) {
      clearTimeout(windowSaveTimer);
      windowSaveTimer = null;
    }
    try {
      saveWindowState(windowStateFile, collectWindowState());
    } catch {
      // ignore non-fatal disk write error on window close
    }
  };

  const scheduleWindowStatePersist = () => {
    if (windowSaveTimer) clearTimeout(windowSaveTimer);
    windowSaveTimer = setTimeout(() => {
      windowSaveTimer = null;
      persistWindowStateNow();
    }, 250);
  };

  mainWindow.on('resize', () => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isMaximized() && !mainWindow.isMinimized()) {
      lastNormalBounds = mainWindow.getNormalBounds();
    }
    scheduleWindowStatePersist();
  });
  mainWindow.on('move', () => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isMaximized() && !mainWindow.isMinimized()) {
      lastNormalBounds = mainWindow.getNormalBounds();
    }
    scheduleWindowStatePersist();
  });

  Menu.setApplicationMenu(null);

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  }

  mainWindow.webContents.on('before-input-event', (_event, input) => {
    if (input.type === 'keyDown' && (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i'))) {
      mainWindow?.webContents.toggleDevTools();
    }
    // Manual way out of a blank window without restarting the app.
    if (input.type === 'keyDown' && input.key === 'F5' && !input.control && !input.alt) {
      mainWindow?.webContents.reload();
    }
  });

  const emitMaximizedState = () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:maximized-changed', mainWindow.isMaximized());
    }
  };
  mainWindow.on('maximize', () => {
    emitMaximizedState();
    persistWindowStateNow();
  });
  mainWindow.on('unmaximize', () => {
    emitMaximizedState();
    persistWindowStateNow();
  });
  // Polling-based live charts may have missed bars while the window was in the
  // background; re-sync them as soon as the user comes back.
  mainWindow.on('focus', () => dataManager?.refreshLiveSubscriptions());
  mainWindow.on('show', () => dataManager?.refreshLiveSubscriptions());
  mainWindow.on('restore', () => dataManager?.refreshLiveSubscriptions());
  mainWindow.on('enter-full-screen', emitMaximizedState);
  mainWindow.on('leave-full-screen', emitMaximizedState);
  mainWindow.on('close', persistWindowStateNow);

  mainWindow.on('closed', () => {
    if (windowSaveTimer) {
      clearTimeout(windowSaveTimer);
      windowSaveTimer = null;
    }
    dataManager.dispose();
    mainWindow = null;
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('store:load', () => {
    return store.loadState();
  });

  ipcMain.handle('store:save', (_event, state: PersistedState) => {
    store.saveState(state);
    dataManager.updateSettings(state.settings);
  });

  ipcMain.on('store:save-sync', (event, state: PersistedState) => {
    try {
      store.saveState(state);
      dataManager.updateSettings(state.settings);
      event.returnValue = true;
    } catch {
      event.returnValue = false;
    }
  });

  ipcMain.handle('window:set-theme', (_event, resolvedTheme: 'dark' | 'light') => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.setBackgroundColor(getWindowBackgroundColor(resolvedTheme));
  });

  ipcMain.handle('window:minimize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    if (win && !win.isDestroyed()) {
      win.minimize();
    }
  });

  ipcMain.handle('window:toggle-maximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    if (!win || win.isDestroyed()) return false;
    if (win.isMaximized()) {
      win.unmaximize();
    } else {
      win.maximize();
    }
    return win.isMaximized();
  });

  ipcMain.handle('window:close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    if (win && !win.isDestroyed()) {
      win.close();
    }
  });

  ipcMain.handle('window:is-maximized', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    return Boolean(win && !win.isDestroyed() && win.isMaximized());
  });

  ipcMain.handle('workspace:export-json', async (_event, state: PersistedState) => {
    const res = await dialog.showSaveDialog(mainWindow ?? undefined!, {
      title: '导出工作区配置备份',
      defaultPath: 'antitrade-workspace.json',
      filters: [{ name: 'JSON 文件', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return false;
    fs.writeFileSync(res.filePath, JSON.stringify(state, null, 2), 'utf8');
    return true;
  });

  ipcMain.handle('workspace:import-json', async () => {
    const res = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: '导入工作区配置备份',
      properties: ['openFile'],
      filters: [{ name: 'JSON 文件', extensions: ['json'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const raw = fs.readFileSync(res.filePaths[0], 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('工作区配置文件格式无效');
    }
    return parsed as Partial<PersistedState>;
  });

  ipcMain.handle(
    'chart:save-screenshot',
    async (_event, dataUrl: string, defaultFileName: string) => {
      const res = await dialog.showSaveDialog(mainWindow ?? undefined!, {
        title: '保存图表截图',
        defaultPath: defaultFileName || 'antitrade-chart.png',
        filters: [{ name: 'PNG 图片', extensions: ['png'] }],
      });
      if (res.canceled || !res.filePath) return false;
      const base64 = dataUrl.replace(/^data:image\/\w+;base64,/, '');
      fs.writeFileSync(res.filePath, Buffer.from(base64, 'base64'));
      return true;
    },
  );

  ipcMain.handle(
    'market:search',
    async (_event, query: string, market?: MarketCategory | 'ALL') => {
      return await dataManager.searchSymbols(query, market ?? 'ALL');
    },
  );

  ipcMain.handle('market:klines', async (_event, params: KlineRequestParams) => {
    return await dataManager.getKlines(params);
  });

  ipcMain.handle('market:quotes', async (_event, instruments: Instrument[]) => {
    return await dataManager.getQuotes(instruments);
  });

  ipcMain.handle(
    'market:subscribe',
    (
      _event,
      subId: string,
      instrument: Instrument,
      timeframe: Timeframe,
      fqt?: 0 | 1 | 2,
      sessionFilter?: UsSessionFilter,
    ) => {
      dataManager.subscribeKline(
        subId,
        instrument,
        timeframe,
        fqt,
        (candle) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('market:kline-update', { subId, candle });
          }
        },
        (quote) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('market:quote-update', quote);
          }
        },
        sessionFilter,
      );
    },
  );

  ipcMain.handle('market:unsubscribe', (_event, subId: string) => {
    dataManager.unsubscribeKline(subId);
  });

  ipcMain.handle(
    'market:subscribe-orderbook',
    (_event, subId: string, instrument: Instrument) => {
      dataManager.subscribeOrderBook(subId, instrument, (update) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('market:orderbook-update', update);
        }
      });
    },
  );

  ipcMain.handle('market:unsubscribe-orderbook', (_event, subId: string) => {
    dataManager.unsubscribeOrderBook(subId);
  });

  ipcMain.handle('logo:get', async (_event, symbol: unknown, market: unknown) => {
    if (typeof symbol !== 'string') return null;
    const m = market === 'CN_A' || market === 'HK' ? market : 'US';
    return await logoCache.get(symbol, m);
  });

  ipcMain.handle(
    'company:fundamentals',
    async (_event, instrument: Instrument, forceRefresh?: boolean) => {
      return await fetchCompanyFundamentals(instrument, {
        cache: fundamentalsCache,
        forceRefresh: Boolean(forceRefresh),
      });
    },
  );

  ipcMain.handle('company:events', async (_event, instrument: Instrument) => {
    return await fetchCorporateEvents(instrument, fundamentalsCache);
  });

  ipcMain.handle('market:health', async () => {
    return await dataManager.testConnectivity();
  });

  let cachedSystemFonts: SystemFontInfo[] | null = null;
  const NON_UI_FONT_RE =
    /^(?:AcadEref|AIGDT|AmdtSymbols|AMGDT|CityBlueprint|CountryBlueprint|EuroRoman|GDT|GENISO|GothicE|GothicG|GothicI|GreekC|GreekS|HoloLens MDL2 Assets|ISOCP|ISOCT|ItalicC|ItalicT|Marlett|MonoTxt|PanRoman|Proxy|RomanC|RomanD|RomanS|RomanT|Romantic|SansSerif|ScriptC|ScriptS|Segoe Fluent Icons|Segoe MDL2 Assets|Segoe UI Emoji|Segoe UI Symbol|Simplex|SuperFrench|SyAstro|SyMap|SyMath|SyMeteo|SyMusic|Symbol|Symap|Technic|Txt|Webdings|Wingdings|Global |FFont-Family)/i;
  const KNOWN_CJK_FONT_RE =
    /(?:^|\b)(?:MiSans|HarmonyOS|PingFang|Noto Sans (?:SC|TC|CJK|HK)|Noto Serif (?:SC|TC|CJK|HK)|Source Han|Sarasa|Alibaba|PuHuiTi|LXGW|OPPO|Vivo|Honor|Smiley|Hiragino|Microsoft YaHei|Microsoft JhengHei|DengXian|SimSun|NSimSun|SimHei|KaiTi|FangSong|YouYuan|LiSu|MingLiU|PMingLiU|DFKai|ST(?:Xihei|Heiti|Song|Fangsong|Kaiti|Zhongsong|Xingkai|Xinwei|Hupo|Liti|Caiyun)|FZ|HY|WenQuanYi|Meiryo|Yu Gothic|MS Gothic|Malgun)/i;

  ipcMain.handle('system:list-fonts', async () => {
    if (cachedSystemFonts) return cachedSystemFonts;
    if (process.platform !== 'win32') {
      cachedSystemFonts = [];
      return cachedSystemFonts;
    }
    const psCmd = [
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
      'Add-Type -AssemblyName PresentationCore',
      '$enLang = [System.Windows.Markup.XmlLanguage]::GetLanguage("en-us")',
      '$zhLang = [System.Windows.Markup.XmlLanguage]::GetLanguage("zh-cn")',
      '$zhTw = [System.Windows.Markup.XmlLanguage]::GetLanguage("zh-tw")',
      '[System.Windows.Media.Fonts]::SystemFontFamilies | ForEach-Object {',
      '  $names = $_.FamilyNames',
      '  $en = if ($names.ContainsKey($enLang)) { $names[$enLang] } else { $_.Source }',
      '  $zh = if ($names.ContainsKey($zhLang)) { $names[$zhLang] } elseif ($names.ContainsKey($zhTw)) { $names[$zhTw] } else { "" }',
      '  if ($en) { "$en`t$zh" }',
      '}',
    ].join('; ');
    cachedSystemFonts = await new Promise<SystemFontInfo[]>((resolve) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', psCmd],
        { timeout: 8000, maxBuffer: 4 * 1024 * 1024 },
        (err, stdout) => {
          if (err || !stdout) {
            resolve([]);
            return;
          }
          const byFamily = new Map<string, SystemFontInfo>();
          for (const line of stdout.split(/\r?\n/)) {
            const parts = line.split('\t');
            const family = (parts[0] ?? '').trim();
            const zh = (parts[1] ?? '').trim();
            if (!family || NON_UI_FONT_RE.test(family) || byFamily.has(family)) continue;
            const displayName = zh || family;
            const hasCjk = /[\u4e00-\u9fff]/.test(displayName) || KNOWN_CJK_FONT_RE.test(family);
            byFamily.set(family, { family, displayName, hasCjk });
          }
          const sorted = Array.from(byFamily.values()).sort((a, b) =>
            a.displayName.localeCompare(b.displayName, 'zh-CN'),
          );
          resolve(sorted);
        },
      );
    });
    return cachedSystemFonts;
  });

  ipcMain.handle('mt5:launch-terminal', async (_event, customPath?: string) => {
    return await launchMt5Terminal(customPath);
  });

  ipcMain.handle('mt5:pick-terminal-path', async () => {
    const res = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: '选择 MetaTrader 5 客户端 (terminal64.exe)',
      properties: ['openFile'],
      filters: [{ name: '可执行程序', extensions: ['exe'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('local:import-csv', async () => {
    const res = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: '导入本地 CSV K线数据',
      properties: ['openFile'],
      filters: [{ name: 'CSV / 文本数据', extensions: ['csv', 'txt'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;

    const filePath = res.filePaths[0];
    const content = fs.readFileSync(filePath, 'utf8');
    const candles = parseCsvKlines(content);
    if (candles.length === 0) {
      throw new Error('未能从该 CSV 文件中解析出有效的 OHLC K线数据');
    }

    const baseName = path.basename(filePath, path.extname(filePath));
    const slug = baseName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32) || 'csv';
    const instrument: Instrument = {
      id: `local:${slug}_${Date.now()}`,
      symbol: baseName.toUpperCase().slice(0, 16),
      name: baseName,
      market: 'LOCAL',
      source: 'local',
      exchange: 'LOCAL',
      pricePrecision: 2,
      volumePrecision: 0,
    };

    store.saveLocalCsvCandles(instrument.id, candles);
    const current = store.loadState();
    current.watchlist = [instrument, ...current.watchlist.filter((w) => w.id !== instrument.id)];
    const activeCol = current.watchlists.find((w) => w.id === current.activeWatchlistId) ?? current.watchlists[0];
    if (activeCol) {
      activeCol.instruments = current.watchlist;
      const localFolder = activeCol.folders.find((f) => f.marketHint === 'LOCAL');
      if (localFolder) {
        localFolder.collapsed = false;
        if (!localFolder.instrumentIds.includes(instrument.id)) {
          localFolder.instrumentIds.unshift(instrument.id);
        }
      } else {
        activeCol.folders.push({
          id: 'fld-local',
          name: '本地',
          collapsed: false,
          marketHint: 'LOCAL',
          instrumentIds: [instrument.id],
        });
      }
    }
    store.saveState(current);

    return { instrument, count: candles.length };
  });

  ipcMain.handle('scripts:export-json', async (_event, scripts: CustomScript[]) => {
    const res = await dialog.showSaveDialog(mainWindow ?? undefined!, {
      title: '导出自定义指标脚本',
      defaultPath: 'antitrade-scripts.json',
      filters: [{ name: 'JSON 文件', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return false;
    fs.writeFileSync(res.filePath, JSON.stringify(scripts, null, 2), 'utf8');
    return true;
  });

  ipcMain.handle('scripts:import-json', async () => {
    const res = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: '导入自定义指标脚本',
      properties: ['openFile'],
      filters: [{ name: 'JSON 文件', extensions: ['json'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const raw = fs.readFileSync(res.filePaths[0], 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      throw new Error('脚本文件格式无效，应为指标数组 JSON');
    }
    const valid: CustomScript[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Partial<CustomScript>;
      if (typeof obj.name === 'string' && typeof obj.code === 'string') {
        valid.push({
          id: typeof obj.id === 'string' && obj.id ? obj.id : `script-${Date.now()}-${valid.length}`,
          name: obj.name,
          paneType: obj.paneType === 'sub' ? 'sub' : 'overlay',
          code: obj.code,
          updatedAt: Date.now(),
        });
      }
    }
    if (valid.length === 0) {
      throw new Error('文件中未包含有效的自定义指标定义');
    }
    return valid;
  });
}

void app.whenReady().then(() => {
  store = new LocalStore(portableUserDataDir);
  logoCache = new LogoCache(portableUserDataDir);
  fundamentalsCache = new FundamentalsCache(portableUserDataDir);
  const initial = store.loadState();
  dataManager = new MarketDataManager(
    store,
    initial.settings,
    path.resolve(portableBaseDir, 'mt5-gateway'),
  );

  if (initial.settings.mt5Enabled && initial.settings.mt5AutoLaunchTerminal) {
    void launchMt5Terminal(initial.settings.mt5TerminalPath);
  }

  dataManager.setKlineResetListener((subId) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('market:kline-reset', { subId });
    }
  });
  powerMonitor.on('resume', () => dataManager?.refreshLiveSubscriptions());
  powerMonitor.on('unlock-screen', () => dataManager?.refreshLiveSubscriptions());
  attachWindowRecovery(() => mainWindow, {
    logDir: app.getPath('logs'),
    onBeforeReload: () => dataManager?.clearRendererSubscriptions(),
  });

  registerIpcHandlers();
  createWindow(resolveInitialTheme(initial.settings.theme));

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      const latest = store.loadState();
      createWindow(resolveInitialTheme(latest.settings.theme));
    }
  });
});

app.on('window-all-closed', () => {
  dataManager?.dispose();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  dataManager?.dispose();
});
