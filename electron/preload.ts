import { contextBridge, ipcRenderer } from 'electron';
import type {
  Candle,
  CustomScript,
  Instrument,
  KlineRequestParams,
  MarketCategory,
  OrderBookUpdate,
  PersistedState,
  Quote,
  SecurityKlineRequest,
  Timeframe,
  DragGrabOffset,
  TabDropAnswer,
  TabDropRequest,
  TradingAPI,
  UsSessionFilter,
  WorkspaceTab,
} from '../src/shared/types.js';

const WINDOW_ARG = '--retic-window=';
const windowId =
  process.argv.find((arg) => arg.startsWith(WINDOW_ARG))?.slice(WINDOW_ARG.length) || 'main';
const THEME_ARG = '--retic-theme=';
const rawInitialTheme = process.argv
  .find((arg) => arg.startsWith(THEME_ARG))
  ?.slice(THEME_ARG.length);
const initialTheme: 'dark' | 'light' | undefined =
  rawInitialTheme === 'light' || rawInitialTheme === 'dark' ? rawInitialTheme : undefined;

const api: TradingAPI = {
  loadState: () => ipcRenderer.invoke('store:load'),
  saveState: (state: Partial<PersistedState>) => ipcRenderer.invoke('store:save', state),
  saveStateSync: (state: Partial<PersistedState>) =>
    Boolean(ipcRenderer.sendSync('store:save-sync', state)),
  windowId,
  initialTheme,
  detachTab: (tab: WorkspaceTab, opts?: { atCursor?: boolean }) =>
    ipcRenderer.invoke('window:detach-tab', tab, opts),
  tearOffTab: (tab: WorkspaceTab, grab: DragGrabOffset) =>
    ipcRenderer.invoke('window:tear-off-tab', tab, grab),
  startWindowDrag: (tab: WorkspaceTab, grab: DragGrabOffset) =>
    ipcRenderer.invoke('window:window-drag-start', tab, grab),
  endWindowDrag: () => ipcRenderer.invoke('window:window-drag-end'),
  onWindowDragState: (callback: (dragging: boolean) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, dragging: boolean) => callback(dragging);
    ipcRenderer.on('window:drag-state', handler);
    return () => {
      ipcRenderer.removeListener('window:drag-state', handler);
    };
  },
  onTabDrop: (handler: (request: TabDropRequest) => TabDropAnswer) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      request: TabDropRequest & { replyId: number },
    ) => {
      let answer: TabDropAnswer = 'outside';
      try {
        answer = handler(request);
      } finally {
        ipcRenderer.send('window:reply', request.replyId, answer);
      }
    };
    ipcRenderer.on('window:tab-drop', listener);
    return () => {
      ipcRenderer.removeListener('window:tab-drop', listener);
    };
  },
  onSharedStateChanged: (callback: (patch: Partial<PersistedState>) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, patch: Partial<PersistedState>) =>
      callback(patch);
    ipcRenderer.on('state:shared-changed', handler);
    return () => {
      ipcRenderer.removeListener('state:shared-changed', handler);
    };
  },
  showAlertNotification: (payload: { title: string; body: string; instrument: Instrument }) =>
    ipcRenderer.invoke('alert:notify', payload),
  checkForUpdate: () => ipcRenderer.invoke('app:check-update'),
  openReleasePage: (url?: string) => ipcRenderer.invoke('app:open-release', url),
  onAlertNotificationClick: (callback: (instrument: Instrument) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, instrument: Instrument) => callback(instrument);
    ipcRenderer.on('alert:open-instrument', handler);
    return () => {
      ipcRenderer.removeListener('alert:open-instrument', handler);
    };
  },
  setWindowTheme: (resolvedTheme: 'dark' | 'light') =>
    ipcRenderer.invoke('window:set-theme', resolvedTheme),
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('window:toggle-maximize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  isWindowMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  onWindowMaximizedChange: (callback: (maximized: boolean) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, maximized: boolean) => {
      callback(maximized);
    };
    ipcRenderer.on('window:maximized-changed', handler);
    return () => {
      ipcRenderer.removeListener('window:maximized-changed', handler);
    };
  },
  exportWorkspaceJson: (state: PersistedState) =>
    ipcRenderer.invoke('workspace:export-json', state),
  importWorkspaceJson: () => ipcRenderer.invoke('workspace:import-json'),
  exportWatchlistText: (name: string, text: string) =>
    ipcRenderer.invoke('watchlist:export-txt', name, text),
  importWatchlistText: () => ipcRenderer.invoke('watchlist:import-txt'),
  saveChartScreenshot: (dataUrl: string, defaultFileName: string) =>
    ipcRenderer.invoke('chart:save-screenshot', dataUrl, defaultFileName),
  searchSymbols: (query: string, market?: MarketCategory | 'ALL') =>
    ipcRenderer.invoke('market:search', query, market),
  getKlines: (params: KlineRequestParams) => ipcRenderer.invoke('market:klines', params),
  getSecurityKlines: (params: SecurityKlineRequest) =>
    ipcRenderer.invoke('market:security-klines', params),
  getQuotes: (instruments: Instrument[]) => ipcRenderer.invoke('market:quotes', instruments),
  subscribeKline: (
    subId: string,
    instrument: Instrument,
    timeframe: Timeframe,
    fqt?: 0 | 1 | 2,
    sessionFilter?: UsSessionFilter,
  ) => ipcRenderer.invoke('market:subscribe', subId, instrument, timeframe, fqt, sessionFilter),
  unsubscribeKline: (subId: string) => ipcRenderer.invoke('market:unsubscribe', subId),
  onKlineUpdate: (callback: (payload: { subId: string; candle: Candle }) => void) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      payload: { subId: string; candle: Candle },
    ) => {
      callback(payload);
    };
    ipcRenderer.on('market:kline-update', handler);
    return () => {
      ipcRenderer.removeListener('market:kline-update', handler);
    };
  },
  onKlineReset: (callback: (payload: { subId: string }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: { subId: string }) => {
      callback(payload);
    };
    ipcRenderer.on('market:kline-reset', handler);
    return () => {
      ipcRenderer.removeListener('market:kline-reset', handler);
    };
  },
  onQuoteUpdate: (callback: (quote: Quote) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, quote: Quote) => {
      callback(quote);
    };
    ipcRenderer.on('market:quote-update', handler);
    return () => {
      ipcRenderer.removeListener('market:quote-update', handler);
    };
  },
  subscribeOrderBook: (subId: string, instrument: Instrument) =>
    ipcRenderer.invoke('market:subscribe-orderbook', subId, instrument),
  unsubscribeOrderBook: (subId: string) =>
    ipcRenderer.invoke('market:unsubscribe-orderbook', subId),
  onOrderBookUpdate: (callback: (payload: OrderBookUpdate) => void) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      payload: OrderBookUpdate,
    ) => {
      callback(payload);
    };
    ipcRenderer.on('market:orderbook-update', handler);
    return () => {
      ipcRenderer.removeListener('market:orderbook-update', handler);
    };
  },
  checkHealth: () => ipcRenderer.invoke('market:health'),
  getStockLogo: (symbol: string, market?: MarketCategory) =>
    ipcRenderer.invoke('logo:get', symbol, market),
  launchMt5Terminal: (customPath?: string) =>
    ipcRenderer.invoke('mt5:launch-terminal', customPath),
  pickMt5TerminalPath: () => ipcRenderer.invoke('mt5:pick-terminal-path'),
  launchFutuOpenD: (customPath?: string) =>
    ipcRenderer.invoke('futu:launch-opend', customPath),
  pickFutuOpenDPath: () => ipcRenderer.invoke('futu:pick-opend-path'),
  importLocalCsv: () => ipcRenderer.invoke('local:import-csv'),
  exportScriptsJson: (scripts: CustomScript[]) =>
    ipcRenderer.invoke('scripts:export-json', scripts),
  importScriptsJson: () => ipcRenderer.invoke('scripts:import-json'),
  getCompanyFundamentals: (instrument: Instrument, forceRefresh?: boolean) =>
    ipcRenderer.invoke('company:fundamentals', instrument, forceRefresh),
  getCorporateEvents: (instrument: Instrument) => ipcRenderer.invoke('company:events', instrument),
  listSystemFonts: () => ipcRenderer.invoke('system:list-fonts'),
};

contextBridge.exposeInMainWorld('tradingAPI', api);
