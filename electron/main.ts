import {
  app,
  BrowserWindow,
  crashReporter,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  net as electronNet,
  Notification,
  powerMonitor,
  screen,
  session,
  shell,
  type WebContents,
} from 'electron';
import { execFile } from 'node:child_process';
import dns from 'node:dns';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Agent, EnvHttpProxyAgent, setGlobalDispatcher } from 'undici';
import type {
  CustomScript,
  Instrument,
  KlineRequestParams,
  MarketCategory,
  PersistedState,
  SecurityKlineRequest,
  SystemFontInfo,
  ThemeMode,
  Timeframe,
  UpdateCheckResult,
  UsSessionFilter,
  WindowBounds,
  WorkspaceTab,
} from '../src/shared/types.js';
import {
  MAIN_WINDOW_ID,
  makeDetachedWindowId,
  mergeWindowSave,
  removeDetachedWindow,
  stateForWindow,
  upsertDetachedWindow,
} from '../src/shared/multiWindow.js';
import { LocalStore } from './store.js';
import {
  isBoundsVisibleOnDisplays,
  loadWindowState,
  saveWindowState,
  type WindowBoundsState,
} from './windowState.js';
import { MarketDataManager } from './data/index.js';
import { attachWindowRecovery } from './windowRecovery.js';
import { launchMt5Terminal } from './data/mt5Terminal.js';
import { launchFutuOpenD } from './data/futuOpenD.js';
import { parseCsvKlines } from './data/localCsv.js';
import { LogoCache } from './data/logos.js';
import { fetchCompanyFundamentals, FundamentalsCache } from './data/fundamentals.js';
import { fetchCorporateEvents } from './data/corporateEvents.js';

// Node's fetch drops idle sockets after 4s, so every chart switch paid a fresh
// TLS handshake (~1s). Quote polling every few seconds keeps these warm.
// Honor HTTP_PROXY / HTTPS_PROXY when present while always keeping loopback local
// for MT5 / Futu gateways.
const hasProxyEnv = Boolean(
  process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy,
);
const envNoProxy = (process.env.NO_PROXY || process.env.no_proxy || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const mergedNoProxy = Array.from(new Set([...envNoProxy, '127.0.0.1', 'localhost', '::1'])).join(',');
// Eastmoney's IPv6 edges (`push2` & `push2his`) accept TCP/TLS and then reset
// the socket right after the HTTP request (`UND_ERR_SOCKET`). Prefer IPv4 DNS
// answers first, falling back to the OS default for IPv6-only hosts or literals.
type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | dns.LookupAddress[],
  family?: number,
) => void;

const rawDnsLookup = dns.lookup as unknown as (
  hostname: string,
  options: dns.LookupOptions,
  callback: LookupCallback,
) => void;

function ipv4FirstLookup(
  hostname: string,
  options: dns.LookupOptions,
  callback: LookupCallback,
): void {
  if (options.family === 6 || net.isIP(hostname) !== 0) {
    rawDnsLookup(hostname, options, callback);
    return;
  }
  rawDnsLookup(hostname, { ...options, family: 4 }, (err, address, family) => {
    if (!err && address && (!Array.isArray(address) || address.length > 0)) {
      callback(null, address, family);
      return;
    }
    rawDnsLookup(hostname, options, callback);
  });
}

const connectOpts = { lookup: ipv4FirstLookup };

/** `proxyUrl`: route through this proxy (from the system settings) instead of the env vars. */
function createDispatcher(proxyUrl?: string): Agent | EnvHttpProxyAgent {
  const base = { keepAliveTimeout: 60_000, keepAliveMaxTimeout: 120_000, connect: connectOpts };
  if (proxyUrl) {
    return new EnvHttpProxyAgent({ ...base, httpProxy: proxyUrl, httpsProxy: proxyUrl, noProxy: mergedNoProxy });
  }
  return hasProxyEnv ? new EnvHttpProxyAgent({ ...base, noProxy: mergedNoProxy }) : new Agent(base);
}

setGlobalDispatcher(createDispatcher());

/**
 * Started from Explorer, the app has no HTTP(S)_PROXY even when Windows has a system
 * proxy (Clash, v2rayN…), so Node's fetch went direct while every browser used the
 * proxy: Binance timed out and crypto fell back to Gate. Follow the system proxy,
 * re-checking it so switching the proxy off or on applies without a restart.
 */
let systemProxyUrl: string | null = null;

/** First usable entry of a PAC-style answer: "PROXY 127.0.0.1:7897; DIRECT" → http://127.0.0.1:7897. */
function parseSystemProxy(rule: string): string | null {
  const first = rule.split(';')[0]?.trim() ?? '';
  const match = /^(PROXY|HTTPS)\s+(\S+)$/i.exec(first);
  if (!match) return null;
  return `${match[1].toUpperCase() === 'HTTPS' ? 'https' : 'http'}://${match[2]}`;
}

async function syncSystemProxy(): Promise<void> {
  if (hasProxyEnv) return;
  let next: string | null = null;
  try {
    next = parseSystemProxy(await session.defaultSession.resolveProxy('https://api.binance.com'));
  } catch {
    return;
  }
  if (next === systemProxyUrl) return;
  systemProxyUrl = next;
  setGlobalDispatcher(createDispatcher(next ?? undefined));
}

// CRITICAL: Redirect ALL Electron userData / sessionData / cache paths off C: drive
// into a portable `userdata/` folder alongside the project / executable, while
// honoring explicit `--user-data-dir` / env overrides for isolated runs.
const portableBaseDir = app.isPackaged ? path.dirname(app.getPath('exe')) : process.cwd();
// An installed copy (it has an uninstaller beside it) keeps data in %APPDATA%\Retic: updates
// replace the install folder, which would wipe a userdata folder inside it.
const isInstalled =
  app.isPackaged &&
  fs.existsSync(path.join(path.dirname(app.getPath('exe')), 'Uninstall Retic.exe'));
const explicitUserData =
  app.commandLine.getSwitchValue('user-data-dir') ||
  process.env.RETIC_USER_DATA_DIR ||
  process.env.ANTITRADE_USER_DATA_DIR ||
  '';
const portableUserDataDir = explicitUserData
  ? path.resolve(explicitUserData)
  : isInstalled
    ? path.join(app.getPath('appData'), 'Retic')
    : path.resolve(portableBaseDir, 'userdata');
const windowStateFile = path.join(portableUserDataDir, 'window-state.json');
fs.mkdirSync(portableUserDataDir, { recursive: true });
app.setPath('userData', portableUserDataDir);
app.setPath('sessionData', path.join(portableUserDataDir, 'session'));
app.setPath('crashDumps', path.join(portableUserDataDir, 'crashes'));
app.setPath('logs', path.join(portableUserDataDir, 'logs'));
// Own taskbar group on Windows, so the taskbar shows the window icon instead of electron.exe's.
const APP_USER_MODEL_ID = 'com.retic.desktop';
// Packaged builds carry the icons and the MT5 gateway as plain files in resources/.
const RESOURCES_DIR = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', '..', 'resources');
const APP_ICON_PATH = path.join(RESOURCES_DIR, 'icon', 'icon.ico');
const APP_ICON_PNG_PATH = path.join(RESOURCES_DIR, 'icon', 'icon-256.png');
const MT5_GATEWAY_DIR = app.isPackaged
  ? path.join(process.resourcesPath, 'mt5-gateway')
  : path.resolve(portableBaseDir, 'mt5-gateway');
// Built by scripts/build-mt5-python.mjs; dev runs fall back to the system python without it.
const MT5_BUNDLED_PYTHON = app.isPackaged
  ? path.join(process.resourcesPath, 'mt5-python', 'python.exe')
  : path.resolve(portableBaseDir, '.cache', 'mt5-python', 'python.exe');

/**
 * Windows names a toast by its AppUserModelID. Without a Start-menu shortcut carrying that ID
 * (dev runs, a moved or unregistered copy) it would show "com.retic.desktop": register a display name and icon for
 * it under the current user, which needs no admin rights.
 */
function registerNotificationIdentity(): void {
  if (process.platform !== 'win32') return;
  const key = `HKCU\\Software\\Classes\\AppUserModelId\\${APP_USER_MODEL_ID}`;
  const icon = APP_ICON_PNG_PATH;
  // CustomActivator routes clicks on toasts in the notification center back to this app
  // when no Start-menu shortcut carries the activator (dev runs).
  const values: Array<[string, string]> = [
    ['DisplayName', 'Retic'],
    ['CustomActivator', TOAST_ACTIVATOR_CLSID],
  ];
  if (fs.existsSync(icon)) values.push(['IconUri', icon]);
  for (const [name, data] of values) {
    execFile('reg', ['add', key, '/v', name, '/t', 'REG_SZ', '/d', data, '/f'], { windowsHide: true }, () => {
      // Best effort: toasts still work, only under the raw ID.
    });
  }
}
/**
 * Fixed, so a toast left in the notification center still reaches the app after a restart.
 * It is the one already on the dev Start-menu shortcut (Electron.lnk): Electron rewrites
 * that shortcut, dropping its icon, whenever the ID differs.
 */
const TOAST_ACTIVATOR_CLSID = '{1FB31D56-AE10-4C87-891F-D019642167D9}';
if (process.platform === 'win32') {
  app.setAppUserModelId(APP_USER_MODEL_ID);
  app.setToastActivatorCLSID(TOAST_ACTIVATOR_CLSID);
  registerNotificationIdentity();
}
// Keep minidumps locally (never uploaded) so a crash after sleep leaves evidence.
crashReporter.start({ uploadToServer: false });
// Chromium's native occlusion tracking marks the window hidden when the lid
// closes / the screen turns off and on Modern Standby laptops sometimes never
// marks it visible again, leaving a white window until restart.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

let mainWindow: BrowserWindow | null = null;
/** Recent alert notifications, kept referenced while they may still be in the notification center. */
const liveNotifications: Notification[] = [];
const MAX_LIVE_NOTIFICATIONS = 30;
/** Alert toast clicked before any window could take it (the app was started by the click). */
let pendingAlertInstrument: Instrument | null = null;
/** Torn-off windows by id; each shows its own tabs. */
const detachedWindows = new Map<string, BrowserWindow>();
/** App windows, most recently focused first: stands in for z-order when finding the window under the cursor. */
let focusOrder: BrowserWindow[] = [];
/** Window id ('main' or a detached id) per webContents id. */
const windowIdByContents = new Map<number, string>();
/** The whole saved state, merged from every window's saves. */
let currentState: PersistedState;
/** Set once the app is closing: windows closing now keep their saved entry. */
let quitting = false;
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

function windowIdOf(contents: WebContents): string {
  return windowIdByContents.get(contents.id) ?? MAIN_WINDOW_ID;
}

function allAppWindows(): BrowserWindow[] {
  const list: BrowserWindow[] = [];
  if (mainWindow && !mainWindow.isDestroyed()) list.push(mainWindow);
  for (const win of detachedWindows.values()) if (!win.isDestroyed()) list.push(win);
  return list;
}

function senderWindow(contents: WebContents): BrowserWindow | undefined {
  return BrowserWindow.fromWebContents(contents) ?? mainWindow ?? undefined;
}

function persistCurrentState(): void {
  store.saveState(currentState);
}

// ---- Live subscriptions, kept per window so two windows never share a subId ----
type SubOwner = { contents: WebContents; subId: string };
const klineSubs = new Map<string, SubOwner>();
const orderBookSubs = new Map<string, SubOwner>();
const subKey = (contents: WebContents, subId: string) => `${contents.id}|${subId}`;

function clearSubscriptionsFor(contentsId: number): void {
  const prefix = `${contentsId}|`;
  for (const key of [...klineSubs.keys()]) {
    if (!key.startsWith(prefix)) continue;
    klineSubs.delete(key);
    dataManager?.unsubscribeKline(key);
  }
  for (const key of [...orderBookSubs.keys()]) {
    if (!key.startsWith(prefix)) continue;
    orderBookSubs.delete(key);
    dataManager?.unsubscribeOrderBook(key);
  }
}

function sendTo(contents: WebContents, channel: string, payload: unknown): void {
  if (!contents.isDestroyed()) contents.send(channel, payload);
}

/** Windows whose first Chromium compositor frame has painted (`ready-to-show`). */
const paintedWindows = new WeakSet<BrowserWindow>();

/** Creates a frameless app window showing `windowId`'s tabs. */
function buildAppWindow(
  windowId: string,
  geometry: { x?: number; y?: number; width: number; height: number },
  initialTheme: 'dark' | 'light',
  show = true,
): BrowserWindow {
  const win = new BrowserWindow({
    ...geometry,
    minWidth: 1024,
    minHeight: 640,
    show,
    backgroundColor: getWindowBackgroundColor(initialTheme),
    title: 'Retic',
    titleBarStyle: 'hidden',
    autoHideMenuBar: true,
    icon: APP_ICON_PATH,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      additionalArguments: [`--retic-window=${windowId}`, `--retic-theme=${initialTheme}`],
    },
  });
  win.once('ready-to-show', () => {
    paintedWindows.add(win);
  });
  const contentsId = win.webContents.id;
  windowIdByContents.set(contentsId, windowId);

  if (process.platform === 'win32') {
    // Without these the taskbar jump list and "pin" fall back to electron.exe's name and icon.
    const exe = `"${process.execPath}"`;
    win.setAppDetails({
      appId: APP_USER_MODEL_ID,
      appIconPath: APP_ICON_PATH,
      appIconIndex: 0,
      relaunchCommand: app.isPackaged ? exe : `${exe} "${app.getAppPath()}"`,
      relaunchDisplayName: 'Retic',
    });
  }

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    const url = new URL(devUrl);
    url.searchParams.set('theme', initialTheme);
    void win.loadURL(url.toString());
  } else {
    void win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'), {
      query: { theme: initialTheme },
    });
  }

  win.webContents.on('before-input-event', (_event, input) => {
    if (input.type === 'keyDown' && (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i'))) {
      win.webContents.toggleDevTools();
    }
    // Manual way out of a blank window without restarting the app.
    if (input.type === 'keyDown' && input.key === 'F5' && !input.control && !input.alt) {
      win.webContents.reload();
    }
  });

  const emitMaximizedState = () => {
    if (!win.isDestroyed()) win.webContents.send('window:maximized-changed', win.isMaximized());
  };
  win.on('maximize', emitMaximizedState);
  win.on('unmaximize', emitMaximizedState);
  win.on('enter-full-screen', emitMaximizedState);
  win.on('leave-full-screen', emitMaximizedState);
  // Polling-based live charts may have missed bars while the window was in the
  // background; re-sync them as soon as the user comes back.
  win.on('focus', () => {
    focusOrder = [win, ...focusOrder.filter((w) => w !== win)];
    dataManager?.refreshLiveSubscriptions();
  });
  win.on('show', () => dataManager?.refreshLiveSubscriptions());
  win.on('restore', () => dataManager?.refreshLiveSubscriptions());
  focusOrder = [...focusOrder, win];
  win.on('closed', () => {
    focusOrder = focusOrder.filter((w) => w !== win);
    clearSubscriptionsFor(contentsId);
    windowIdByContents.delete(contentsId);
  });
  return win;
}

const RELEASES_PAGE = 'https://github.com/Turiumquq/Retic/releases';
// RETIC_UPDATE_API points the check at another feed, for testing the update prompt.
const LATEST_RELEASE_API =
  process.env.RETIC_UPDATE_API || 'https://api.github.com/repos/Turiumquq/Retic/releases/latest';

/** -1, 0 or 1 comparing dotted versions such as "1.0.0" and "v1.2". */
function compareVersions(a: string, b: string): number {
  const parts = (v: string) => v.replace(/^v/i, '').split(/[.-]/).map((p) => Number.parseInt(p, 10) || 0);
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

async function checkForUpdate(): Promise<UpdateCheckResult> {
  const current = app.getVersion();
  try {
    const res = await fetch(LATEST_RELEASE_API, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Retic' },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404) return { status: 'none', current };
    if (!res.ok) return { status: 'error', current };
    const body = (await res.json()) as { tag_name?: string; html_url?: string };
    const latest = (body.tag_name ?? '').replace(/^v/i, '');
    if (!latest) return { status: 'none', current };
    return compareVersions(latest, current) > 0
      ? { status: 'available', current, latest, url: body.html_url || RELEASES_PAGE }
      : { status: 'latest', current, latest };
  } catch {
    return { status: 'error', current };
  }
}

const xmlEscape = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Alert toast whose launch arguments carry the symbol, so a click can open it at any time. */
function alertToastXml(title: string, body: string, launch: string, icon?: string): string {
  const image = icon
    ? `<image placement="appLogoOverride" src="${xmlEscape(pathToFileURL(icon).href)}"/>`
    : '';
  return (
    `<toast launch="${xmlEscape(launch)}" activationType="foreground">` +
    `<visual><binding template="ToastGeneric"><text>${xmlEscape(title)}</text>` +
    `<text>${xmlEscape(body)}</text>${image}</binding></visual></toast>`
  );
}

/**
 * Windows only lets the foreground app raise a window; from a toast click the window
 * would just flash in the taskbar. Pinning it on top for a moment brings it forward.
 */
function bringWindowToFront(win: BrowserWindow): void {
  if (win.isMinimized()) win.restore();
  win.show();
  if (process.platform === 'win32') {
    win.setAlwaysOnTop(true);
    win.focus();
    win.setAlwaysOnTop(false);
  }
  win.moveTop();
  win.focus();
}

function openAlertFromNotification(instrument: Instrument | null, contentsId?: number): void {
  const win =
    (contentsId !== undefined
      ? BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.id === contentsId)
      : undefined) ?? (mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined);
  if (!win) {
    pendingAlertInstrument = instrument;
    return;
  }
  bringWindowToFront(win);
  if (instrument) win.webContents.send('alert:open-instrument', instrument);
}

function createWindow(initialTheme: 'dark' | 'light'): void {
  const displays = screen.getAllDisplays().map((d) => d.workArea);
  const savedWindowState = loadWindowState(windowStateFile, displays);

  mainWindow = buildAppWindow(
    MAIN_WINDOW_ID,
    {
      width: savedWindowState.width,
      height: savedWindowState.height,
      ...(typeof savedWindowState.x === 'number' && typeof savedWindowState.y === 'number'
        ? { x: savedWindowState.x, y: savedWindowState.y }
        : {}),
    },
    initialTheme,
  );

  if (savedWindowState.isMaximized) {
    mainWindow.maximize();
  }

  // The app was started by clicking an alert toast: open its symbol once the page listens.
  mainWindow.webContents.once('did-finish-load', () => {
    const instrument = pendingAlertInstrument;
    pendingAlertInstrument = null;
    if (!instrument) return;
    setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('alert:open-instrument', instrument);
      }
    }, 1500);
  });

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

  mainWindow.on('maximize', persistWindowStateNow);
  mainWindow.on('unmaximize', persistWindowStateNow);
  mainWindow.on('close', () => {
    persistWindowStateNow();
    // Closing the main window ends the session; torn-off windows reopen next launch.
    quitting = true;
  });

  mainWindow.on('closed', () => {
    if (windowSaveTimer) {
      clearTimeout(windowSaveTimer);
      windowSaveTimer = null;
    }
    mainWindow = null;
    app.quit();
  });
}

const DETACHED_FALLBACK_SIZE = { width: 1280, height: 820 };

/** Opens a torn-off window for an entry already in `currentState.detachedWindows`. */
function openDetachedWindow(
  windowId: string,
  initialTheme: 'dark' | 'light',
  opts: { showNow?: boolean } = {},
): BrowserWindow | null {
  const entry = (currentState.detachedWindows ?? []).find((w) => w.id === windowId);
  if (!entry) return null;
  const displays = screen.getAllDisplays().map((d) => d.workArea);
  const b = entry.bounds;
  const geometry =
    b && isBoundsVisibleOnDisplays(b, displays)
      ? { x: b.x, y: b.y, width: Math.max(1024, b.width), height: Math.max(640, b.height) }
      : { ...DETACHED_FALLBACK_SIZE };

  const win = buildAppWindow(windowId, geometry, initialTheme, false);
  detachedWindows.set(windowId, win);
  if (opts.showNow) {
    // A tab being dragged out: wait for the first compositor paint so Windows
    // never flashes an unpainted white/black surface, without taking focus
    // (taking focus would end the drag in the source window).
    const revealInactive = () => {
      if (fallbackTimer) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      if (!win.isDestroyed() && !win.isVisible()) {
        win.showInactive();
      }
    };
    let fallbackTimer: ReturnType<typeof setTimeout> | null = setTimeout(revealInactive, 260);
    win.once('ready-to-show', revealInactive);
    win.once('closed', () => {
      if (fallbackTimer) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
    });
  } else {
    // Restored at launch: shown once painted, so it never flashes an empty frame.
    win.once('ready-to-show', () => {
      if (win.isDestroyed()) return;
      if (b?.isMaximized) win.maximize();
      win.show();
    });
  }

  let lastNormal = win.getNormalBounds();
  let boundsTimer: ReturnType<typeof setTimeout> | null = null;
  const saveBounds = () => {
    if (boundsTimer) clearTimeout(boundsTimer);
    boundsTimer = null;
    const cur = (currentState.detachedWindows ?? []).find((w) => w.id === windowId);
    if (!cur || win.isDestroyed()) return;
    if (!win.isMaximized() && !win.isMinimized()) lastNormal = win.getNormalBounds();
    const bounds: WindowBounds = { ...lastNormal, isMaximized: win.isMaximized() };
    currentState = upsertDetachedWindow(currentState, { ...cur, bounds });
    persistCurrentState();
  };
  const scheduleBounds = () => {
    if (boundsTimer) clearTimeout(boundsTimer);
    boundsTimer = setTimeout(saveBounds, 400);
  };
  win.on('resize', scheduleBounds);
  win.on('move', scheduleBounds);
  win.on('maximize', saveBounds);
  win.on('unmaximize', saveBounds);
  win.on('close', saveBounds);
  win.on('closed', () => {
    if (boundsTimer) clearTimeout(boundsTimer);
    detachedWindows.delete(windowId);
    // Closing a torn-off window closes its tabs, as in a browser.
    if (!quitting) {
      currentState = removeDetachedWindow(currentState, windowId);
      persistCurrentState();
    }
  });
  return win;
}

function detachTabToNewWindow(
  tab: WorkspaceTab,
  source: WebContents,
  atCursor: boolean,
): boolean {
  const sourceWin = BrowserWindow.fromWebContents(source);
  const cursor = screen.getCursorScreenPoint();
  const base = sourceWin && !sourceWin.isDestroyed() ? sourceWin.getNormalBounds() : null;
  const width = base?.width ?? DETACHED_FALLBACK_SIZE.width;
  const height = base?.height ?? DETACHED_FALLBACK_SIZE.height;
  // Put the new window's tab strip under the cursor, the way a browser tab tears off.
  const bounds: WindowBounds = atCursor || !base
    ? { x: cursor.x - 140, y: cursor.y - 16, width, height }
    : { x: base.x + 32, y: base.y + 32, width, height };
  // Keep the whole window on the display the tab was dropped on.
  const workArea = screen.getDisplayNearestPoint(cursor).workArea;
  bounds.width = Math.min(bounds.width, workArea.width);
  bounds.height = Math.min(bounds.height, workArea.height);
  bounds.x = Math.min(Math.max(bounds.x, workArea.x), workArea.x + workArea.width - bounds.width);
  bounds.y = Math.min(Math.max(bounds.y, workArea.y), workArea.y + workArea.height - bounds.height);

  const id = makeDetachedWindowId();
  currentState = upsertDetachedWindow(currentState, {
    id,
    tabs: [tab],
    activeTabId: tab.id,
    bounds,
  });
  persistCurrentState();
  const theme = resolveInitialTheme(currentState.settings.theme);
  return openDetachedWindow(id, theme) !== null;
}

// ---- Requests the main process sends to a window and awaits an answer for ----
let replySeq = 0;
const pendingReplies = new Map<number, (value: unknown) => void>();

function askWindow(win: BrowserWindow, channel: string, payload: object, timeoutMs = 1_500): Promise<unknown> {
  return new Promise((resolve) => {
    const replyId = ++replySeq;
    const timer = setTimeout(() => {
      pendingReplies.delete(replyId);
      resolve(null);
    }, timeoutMs);
    pendingReplies.set(replyId, (value) => {
      clearTimeout(timer);
      resolve(value);
    });
    win.webContents.send(channel, { ...payload, replyId });
  });
}

/** The topmost app window whose content area holds the screen point. */
function windowAtPoint(
  point: { x: number; y: number },
  exclude?: BrowserWindow,
): BrowserWindow | null {
  for (const win of focusOrder) {
    if (win === exclude || win.isDestroyed() || !win.isVisible() || win.isMinimized()) continue;
    const r = win.getContentBounds();
    if (point.x >= r.x && point.x < r.x + r.width && point.y >= r.y && point.y < r.y + r.height) {
      return win;
    }
  }
  return null;
}

type TabDropAnswer = 'accepted' | 'outside';

/** A window following the pointer while its tab is dragged. */
interface WindowDrag {
  win: BrowserWindow;
  tab: WorkspaceTab;
  timer: ReturnType<typeof setInterval>;
}
let windowDrag: WindowDrag | null = null;

/** Moves `win` with the pointer, keeping the grabbed point under it. */
function followPointer(win: BrowserWindow, grab: { x: number; y: number }, tab: WorkspaceTab): void {
  stopWindowDrag();
  const zoom = win.webContents.getZoomFactor() || 1;
  const frame = win.getBounds();
  const content = win.getContentBounds();
  const dx = grab.x * zoom + (content.x - frame.x);
  const dy = grab.y * zoom + (content.y - frame.y);
  // setPosition on a scaled display grows the window a little on every call; pin the size.
  const { width, height } = frame;
  let lastX = Number.NaN;
  let lastY = Number.NaN;
  const tick = () => {
    if (win.isDestroyed()) {
      stopWindowDrag();
      return;
    }
    const c = screen.getCursorScreenPoint();
    const nextX = Math.round(c.x - dx);
    const nextY = Math.round(c.y - dy);
    if (nextX === lastX && nextY === lastY) return;
    lastX = nextX;
    lastY = nextY;
    win.setBounds({ x: nextX, y: nextY, width, height });
  };
  tick();
  windowDrag = { win, tab, timer: setInterval(tick, 8) };
  win.webContents.send('window:drag-state', true);
}

function stopWindowDrag(): WindowDrag | null {
  const drag = windowDrag;
  windowDrag = null;
  if (drag) {
    clearInterval(drag.timer);
    if (!drag.win.isDestroyed()) drag.win.webContents.send('window:drag-state', false);
  }
  return drag;
}

/** The dragged window was released: merge its tab into the tab bar under the pointer, if any. */
async function finishWindowDrag(): Promise<'merged' | 'placed' | 'none'> {
  const drag = stopWindowDrag();
  if (!drag || drag.win.isDestroyed()) return 'none';
  const cursor = screen.getCursorScreenPoint();
  const target = windowAtPoint(cursor, drag.win);
  if (target) {
    const content = target.getContentBounds();
    const zoom = target.webContents.getZoomFactor() || 1;
    const answer = (await askWindow(target, 'window:tab-drop', {
      tab: drag.tab,
      x: (cursor.x - content.x) / zoom,
      y: (cursor.y - content.y) / zoom,
    })) as TabDropAnswer | null;
    if (answer === 'accepted') {
      // The tab now lives in the target; the window it was dragged in goes.
      if (!drag.win.isDestroyed()) drag.win.close();
      target.focus();
      return 'merged';
    }
  }
  if (!drag.win.isDestroyed()) {
    const showAndFocus = () => {
      if (!drag.win.isDestroyed()) {
        drag.win.show();
        drag.win.focus();
      }
    };
    if (paintedWindows.has(drag.win) || drag.win.isVisible()) {
      showAndFocus();
    } else {
      drag.win.once('ready-to-show', showAndFocus);
    }
  }
  return 'placed';
}

/** Applies one window's save and pushes the shared fields it changed to the other windows. */
function applyWindowSave(sender: WebContents, incoming: Partial<PersistedState>): void {
  const windowId = windowIdOf(sender);
  const { next, shared } = mergeWindowSave(currentState, incoming, windowId);
  currentState = next;
  persistCurrentState();
  if (!quitting) dataManager.updateSettings(currentState.settings);
  if (Object.keys(shared).length === 0) return;
  for (const win of allAppWindows()) {
    if (win.webContents.id !== sender.id) sendTo(win.webContents, 'state:shared-changed', shared);
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('app:check-update', () => checkForUpdate());
  // Only the project's own release pages: the renderer never opens arbitrary URLs.
  ipcMain.handle('app:open-release', (_event, url?: string) => {
    void shell.openExternal(typeof url === 'string' && url.startsWith(`${RELEASES_PAGE}/`) ? url : RELEASES_PAGE);
  });

  ipcMain.handle('store:load', (event) => {
    const windowId = windowIdOf(event.sender);
    // A detached window whose entry is gone shows the main window's tabs.
    return stateForWindow(currentState, windowId) ?? stateForWindow(currentState, MAIN_WINDOW_ID);
  });

  ipcMain.handle('store:save', (event, state: Partial<PersistedState>) => {
    applyWindowSave(event.sender, state);
  });

  ipcMain.on('store:save-sync', (event, state: Partial<PersistedState>) => {
    try {
      applyWindowSave(event.sender, state);
      event.returnValue = true;
    } catch {
      event.returnValue = false;
    }
  });

  ipcMain.handle('window:detach-tab', (event, tab: WorkspaceTab, opts?: { atCursor?: boolean }) => {
    if (!tab || typeof tab.id !== 'string') return false;
    return detachTabToNewWindow(tab, event.sender, opts?.atCursor !== false);
  });

  ipcMain.handle('window:tear-off-tab', (event, tab: WorkspaceTab, grab: { x: number; y: number }) => {
    if (!tab || typeof tab.id !== 'string' || !grab) return false;
    const source = BrowserWindow.fromWebContents(event.sender);
    const base = source && !source.isDestroyed() ? source.getNormalBounds() : null;
    const cursor = screen.getCursorScreenPoint();
    const id = makeDetachedWindowId();
    currentState = upsertDetachedWindow(currentState, {
      id,
      tabs: [tab],
      activeTabId: tab.id,
      bounds: {
        x: Math.round(cursor.x - grab.x),
        y: Math.round(cursor.y - grab.y),
        width: base?.width ?? DETACHED_FALLBACK_SIZE.width,
        height: base?.height ?? DETACHED_FALLBACK_SIZE.height,
      },
    });
    persistCurrentState();
    const win = openDetachedWindow(id, resolveInitialTheme(currentState.settings.theme), {
      showNow: true,
    });
    if (!win) return false;
    followPointer(win, grab, tab);
    return true;
  });

  ipcMain.handle('window:window-drag-start', (event, tab: WorkspaceTab, grab: { x: number; y: number }) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed() || !tab || !grab) return;
    let hold = grab;
    if (win.isMaximized()) {
      win.unmaximize();
      // The restored window is narrower: keep the grab point inside its tab bar.
      hold = { x: Math.min(grab.x, Math.max(120, win.getContentBounds().width / 3)), y: grab.y };
    }
    followPointer(win, hold, tab);
  });

  ipcMain.handle('window:window-drag-end', () => finishWindowDrag());

  ipcMain.on('window:reply', (_event, replyId: number, value: unknown) => {
    const done = pendingReplies.get(replyId);
    pendingReplies.delete(replyId);
    done?.(value);
  });

  // Fired alerts while the window is in the background: a Windows toast that brings
  // the window back and opens the symbol when clicked.
  ipcMain.handle(
    'alert:notify',
    (event, payload: { title: string; body: string; instrument: Instrument }) => {
      if (!Notification.isSupported()) return;
      const launch = JSON.stringify({ alert: payload.instrument, contents: event.sender.id });
      const icon = fs.existsSync(APP_ICON_PNG_PATH) ? APP_ICON_PNG_PATH : undefined;
      const note = new Notification(
        process.platform === 'win32'
          ? { toastXml: alertToastXml(payload.title, payload.body, launch, icon) }
          : { title: payload.title, body: payload.body, icon },
      );
      liveNotifications.push(note);
      if (liveNotifications.length > MAX_LIVE_NOTIFICATIONS) liveNotifications.shift();
      if (process.platform !== 'win32') {
        note.on('click', () => openAlertFromNotification(payload.instrument, event.sender.id));
      }
      note.show();
    },
  );
  if (process.platform === 'win32') {
    // Every toast click lands here: the banner, the notification center long after the toast
    // object is gone, or a click that started the app.
    Notification.handleActivation((details) => {
      let parsed: { alert?: Instrument; contents?: number } = {};
      try {
        parsed = JSON.parse(details.arguments);
      } catch {
        // A toast from an older version: just bring the window back.
      }
      openAlertFromNotification(parsed.alert ?? null, parsed.contents);
    });
  }

  ipcMain.handle('window:set-theme', (event, resolvedTheme: 'dark' | 'light') => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) return;
    win.setBackgroundColor(getWindowBackgroundColor(resolvedTheme));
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
    const res = await dialog.showSaveDialog(senderWindow(_event.sender)!, {
      title: '导出工作区配置备份',
      defaultPath: 'retic-workspace.json',
      filters: [{ name: 'JSON 文件', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return false;
    fs.writeFileSync(res.filePath, JSON.stringify(state, null, 2), 'utf8');
    return true;
  });

  ipcMain.handle('workspace:import-json', async (_event) => {
    const res = await dialog.showOpenDialog(senderWindow(_event.sender)!, {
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

  ipcMain.handle('watchlist:export-txt', async (_event, name: string, text: string) => {
    const safeName = String(name || 'watchlist').replace(/[\\/:*?"<>|]+/g, '_');
    const res = await dialog.showSaveDialog(senderWindow(_event.sender)!, {
      title: '导出列表',
      defaultPath: `${safeName}.txt`,
      filters: [{ name: '文本文件', extensions: ['txt'] }],
    });
    if (res.canceled || !res.filePath) return false;
    fs.writeFileSync(res.filePath, String(text), 'utf8');
    return true;
  });

  ipcMain.handle('watchlist:import-txt', async (_event) => {
    const res = await dialog.showOpenDialog(senderWindow(_event.sender)!, {
      title: '导入列表',
      properties: ['openFile'],
      filters: [{ name: '文本文件', extensions: ['txt'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const filePath = res.filePaths[0];
    return {
      name: path.basename(filePath, path.extname(filePath)),
      text: fs.readFileSync(filePath, 'utf8'),
    };
  });

  ipcMain.handle(
    'chart:save-screenshot',
    async (_event, dataUrl: string, defaultFileName: string) => {
      const res = await dialog.showSaveDialog(senderWindow(_event.sender)!, {
        title: '保存图表截图',
        defaultPath: defaultFileName || 'retic-chart.png',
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

  ipcMain.handle('market:security-klines', async (_event, params: SecurityKlineRequest) => {
    return await dataManager.getSecurityKlines(params, (url, init) =>
      electronNet.fetch(url, init),
    );
  });

  ipcMain.handle('market:quotes', async (_event, instruments: Instrument[]) => {
    return await dataManager.getQuotes(instruments);
  });

  ipcMain.handle(
    'market:subscribe',
    (
      event,
      subId: string,
      instrument: Instrument,
      timeframe: Timeframe,
      fqt?: 0 | 1 | 2,
      sessionFilter?: UsSessionFilter,
    ) => {
      const contents = event.sender;
      const key = subKey(contents, subId);
      klineSubs.set(key, { contents, subId });
      dataManager.subscribeKline(
        key,
        instrument,
        timeframe,
        fqt,
        (candle) => sendTo(contents, 'market:kline-update', { subId, candle }),
        (quote) => sendTo(contents, 'market:quote-update', quote),
        sessionFilter,
      );
    },
  );

  ipcMain.handle('market:unsubscribe', (event, subId: string) => {
    const key = subKey(event.sender, subId);
    klineSubs.delete(key);
    dataManager.unsubscribeKline(key);
  });

  ipcMain.handle(
    'market:subscribe-orderbook',
    (event, subId: string, instrument: Instrument) => {
      const contents = event.sender;
      const key = subKey(contents, subId);
      orderBookSubs.set(key, { contents, subId });
      dataManager.subscribeOrderBook(key, instrument, (update) =>
        sendTo(contents, 'market:orderbook-update', { ...update, subId }),
      );
    },
  );

  ipcMain.handle('market:unsubscribe-orderbook', (event, subId: string) => {
    const key = subKey(event.sender, subId);
    orderBookSubs.delete(key);
    dataManager.unsubscribeOrderBook(key);
  });

  ipcMain.handle('logo:get', async (_event, symbol: unknown, market: unknown) => {
    if (typeof symbol !== 'string') return null;
    const m = market === 'CN_A' || market === 'HK' || market === 'CRYPTO' ? market : 'US';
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

  ipcMain.handle('mt5:pick-terminal-path', async (_event) => {
    const res = await dialog.showOpenDialog(senderWindow(_event.sender)!, {
      title: '选择 MetaTrader 5 客户端 (terminal64.exe)',
      properties: ['openFile'],
      filters: [{ name: '可执行程序', extensions: ['exe'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('futu:launch-opend', async (_event, customPath?: string) => {
    return await launchFutuOpenD(customPath);
  });

  ipcMain.handle('futu:pick-opend-path', async (_event) => {
    const res = await dialog.showOpenDialog(senderWindow(_event.sender)!, {
      title: '选择富途 OpenD (Futu_OpenD.exe)',
      properties: ['openFile'],
      filters: [{ name: '可执行程序', extensions: ['exe'] }],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('local:import-csv', async (_event) => {
    const res = await dialog.showOpenDialog(senderWindow(_event.sender)!, {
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
    const current = structuredClone(currentState);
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
    currentState = current;
    persistCurrentState();

    return { instrument, count: candles.length };
  });

  ipcMain.handle('scripts:export-json', async (_event, scripts: CustomScript[]) => {
    const res = await dialog.showSaveDialog(senderWindow(_event.sender)!, {
      title: '导出自定义指标脚本',
      defaultPath: 'retic-scripts.json',
      filters: [{ name: 'JSON 文件', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return false;
    fs.writeFileSync(res.filePath, JSON.stringify(scripts, null, 2), 'utf8');
    return true;
  });

  ipcMain.handle('scripts:import-json', async (_event) => {
    const res = await dialog.showOpenDialog(senderWindow(_event.sender)!, {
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
  void syncSystemProxy();
  setInterval(() => void syncSystemProxy(), 30_000);
  store = new LocalStore(portableUserDataDir);
  logoCache = new LogoCache(portableUserDataDir);
  fundamentalsCache = new FundamentalsCache(portableUserDataDir);
  const initial = store.loadState();
  currentState = initial;
  dataManager = new MarketDataManager(
    store,
    initial.settings,
    MT5_GATEWAY_DIR,
    {
      bundledPython: MT5_BUNDLED_PYTHON,
      // The install folder is replaced on update: keep the bar cache and logs in user data.
      dataDir: app.isPackaged ? path.join(portableUserDataDir, 'mt5-gateway') : undefined,
    },
  );

  if (initial.settings.mt5Enabled && initial.settings.mt5AutoLaunchTerminal) {
    void launchMt5Terminal(initial.settings.mt5TerminalPath);
  }
  if (initial.settings.futuEnabled && initial.settings.futuAutoLaunchOpenD) {
    void launchFutuOpenD(initial.settings.futuOpenDPath);
  }

  dataManager.setKlineResetListener((key) => {
    const owner = klineSubs.get(key);
    if (owner) sendTo(owner.contents, 'market:kline-reset', { subId: owner.subId });
  });
  powerMonitor.on('resume', () => dataManager?.refreshLiveSubscriptions());
  powerMonitor.on('unlock-screen', () => dataManager?.refreshLiveSubscriptions());
  attachWindowRecovery(allAppWindows, {
    logDir: app.getPath('logs'),
    onBeforeReload: (win) => clearSubscriptionsFor(win.webContents.id),
  });

  registerIpcHandlers();
  const theme = resolveInitialTheme(initial.settings.theme);
  createWindow(theme);
  for (const entry of initial.detachedWindows ?? []) openDetachedWindow(entry.id, theme);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      quitting = false;
      createWindow(resolveInitialTheme(currentState.settings.theme));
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
  quitting = true;
  dataManager?.dispose();
});
