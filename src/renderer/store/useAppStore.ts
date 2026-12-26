import { create } from 'zustand';
import type {
  AlertLogEntry,
  AppSettings,
  AlertCondition,
  BarAlertCondition,
  Candle,
  CandleChartType,
  ChartKind,
  ChartSlotState,
  CompanyFundamentals,
  CustomScript,
  IndicatorInstance,
  IndicatorLineStyleConfig,
  IndicatorVisibility,
  Instrument,
  LayoutMode,
  PersistedState,
  PersistedUiState,
  AlertDraft,
  PriceAlert,
  Quote,
  SavedDrawing,
  Timeframe,
  UsSessionFilter,
  WatchlistCollection,
  WatchlistFolder,
  UpdateCheckResult,
  WatchlistItemMeta,
  WorkspaceTab,
  YAxisScaleMode,
} from '../../shared/types.js';
import { mergeLiveQuote } from '../../shared/quoteUtils.js';
import { mergeDrawingsAcrossTimeframes } from '../utils/drawingKeys.js';
import {
  MAIN_WINDOW_ID,
  SHARED_STATE_KEYS,
  type SharedStateKey,
  type SharedStatePatch,
} from '../../shared/multiWindow.js';
import {
  alertBarConditions,
  barConditionHit,
  closedBarsOf,
  filterKey,
  closePollIntervalMs,
  createAlert,
  DEFAULT_ALERT_NOTIFY,
  draftOfAlert,
  evaluateBarAlert,
  evaluateCloseAlert,
  evaluateQuoteAlert,
  isAlertLive,
  isBarCondition,
  normalizeAlertLog,
  normalizeAlerts,
  pruneAlertLog,
  pruneFinishedAlerts,
  reviseAlert,
  sameAlertTarget,
} from '../../shared/alertEngine.js';
import { createAlertLiveFeed } from '../engine/alertLiveFeed.js';
import { playAlertChime } from '../utils/alertSound.js';
import {
  describeBarTrigger,
  quoteSpark,
  toastTitle,
  type AlertSpark,
  type AlertToastItem,
} from '../utils/alertToast.js';
import { buildBarFrame, buildConditionFrame } from '../engine/alertSeries.js';
import { getEffectivePrecision } from '../utils/watchlistUtils.js';
import {
  buildWatchlistFromInstruments,
  createDefaultState,
  DEFAULT_SETTINGS,
  DEFAULT_UI_STATE,
  DEFAULT_WATCHLIST_GROUPS,
} from '../../shared/defaults.js';
import {
  canonicalizeTimeframe,
  compareTimeframes,
  formatTimeframeShort,
  getAllTimeframes,
  isBuiltinTimeframe,
  parseTimeframe,
  sanitizeCustomTimeframes,
  sanitizeFavoriteTimeframes,
} from '../../shared/timeframeUtils.js';
import {
  closeOtherTabs as closeOtherTabsInList,
  closeTabInList,
  closeTabsToRight as closeTabsToRightInList,
  createTabFromTemplate,
  duplicateTab as duplicateTabInList,
  getAdjacentTabId,
  getTabActiveSlot,
  insertTab,
  pickNextInstrumentForNewTab,
  reorderTabs as reorderTabsInList,
  resolveActiveSlotIdForLayout,
  resolveInstrumentLabel,
  resolveTabsFromLoaded,
  togglePinTab as togglePinTabInList,
} from '../../shared/tabUtils.js';
import {
  cloneIndicatorsPreservingIds,
  resolveSharedIndicatorsFromLoaded,
  sanitizeIndicatorVisibility,
  sanitizePaneHeight,
  sanitizePaneRatio,
  syncIndicatorsToTabs,
} from '../../shared/indicatorLayoutUtils.js';
import {
  duplicateIndicator,
  moveIndicatorToPane,
  removeIndicatorFromList,
  reorderIndicator,
  type IndicatorOrderMove,
  type IndicatorPaneTarget,
} from '../../shared/indicatorArrange.js';
import {
  BUILTIN_INDICATORS,
  builtinArrayToParamsRecord,
  resolveIndicatorLineStyles,
} from '../engine/builtins.js';
import type { TimelineMetric } from '../../shared/fundamentalsTimeline.js';
import { getFundamentalMeta } from '../engine/fundamentalIndicators.js';
import { probeScript } from '../engine/scriptEngine.js';
import {
  addInstrumentToCollection,
  moveFolderOrder,
  moveInstrumentToFolder,
  removeInstrumentFromCollection,
  reorderInstrumentInCollection,
} from '../utils/watchlistUtils.js';

export type SettingsTab = 'appearance' | 'chart' | 'behavior' | 'data' | 'shortcuts' | 'about';

export interface DrawingCommand {
  seq: number;
  slotId: string;
  action: 'clear' | 'deleteSelected' | 'cancelTool';
}

export interface RangePresetCommand {
  seq: number;
  slotId: string;
  /** Bar count to fit; 0 = all loaded bars. Ignored when `months` is set. */
  bars: number;
  /** Show the most recent N calendar months of data. */
  months?: number;
}

export interface ScreenshotCommand {
  seq: number;
  slotId: string;
}

export interface DrawingHistory {
  past: SavedDrawing[][];
  future: SavedDrawing[][];
}

const DRAWING_HISTORY_LIMIT = 100;

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'info' | 'error';
  /** One button beside the text (撤销); the toast then stays a little longer. */
  action?: { label: string; run: () => void };
}

export interface FundamentalsEntry {
  data?: CompanyFundamentals;
  unsupportedReason?: string;
  loading: boolean;
  error?: string;
  seenCount: number;
}

const FUNDAMENTALS_TTL_MS = 12 * 60 * 60 * 1000;
/** Results whose forecast could not be fetched are asked for again sooner. */
const FUNDAMENTALS_PARTIAL_TTL_MS = 5 * 60 * 1000;

interface AppStore extends PersistedState {
  initialized: boolean;
  resolvedTheme: 'dark' | 'light';
  activeSlotId: string;
  activeScriptId: string;
  scriptRevision: number;
  quotes: Record<string, Quote>;

  // Modals & drawers
  searchOpen: boolean;
  indicatorModalOpen: boolean;
  settingsOpen: boolean;
  /** Last update check; 'available' marks the settings button. */
  updateCheck: UpdateCheckResult | null;
  themeLabOpen: boolean;
  themeLabRev: number;
  settingsTab: SettingsTab;
  editorOpen: boolean;
  watchlistOpen: boolean;
  sidebarTab: 'watchlist' | 'orderbook' | 'company';
  fundamentalsDrawerOpen: boolean;
  /** The metric the full view charts. */
  fundamentalsMetric: TimelineMetric;
  fundamentalsById: Record<string, FundamentalsEntry>;
  /** `tab`: the settings tab to open on (default: the main one). */
  editingIndicator: { slotId: string; instanceId: string; tab?: 'visibility' } | null;
  maximizedSlotId: string | null;
  closedTabs: WorkspaceTab[];

  // Drawing tools & transient commands
  activeDrawingTool: string | null;
  magnetMode: 'normal' | 'weak_magnet' | 'strong_magnet';
  stayInDrawingMode: boolean;
  drawingsLocked: boolean;
  drawingsVisible: boolean;
  drawingCommand: DrawingCommand | null;
  rangePresetCommand: RangePresetCommand | null;
  yAxisAutoBySlot: Record<string, boolean>;
  yAxisResetCommand: { seq: number; slotId: string } | null;
  screenshotCommand: ScreenshotCommand | null;
  toast: ToastMessage | null;

  // Price alerts (persisted) and bar replay (session only)
  alerts: PriceAlert[];
  /** Fired-alert cards, newest first (session only, main window). */
  alertToasts: AlertToastItem[];
  /** Fired alerts, newest first (persisted, 7 days). */
  alertLog: AlertLogEntry[];
  /** When 最近触发 was last opened. */
  alertLogSeenAt: number;
  /** Scroll a chart to a bar once that bar has loaded (from 最近触发). */
  chartFocusCommand: {
    seq: number;
    slotId: string;
    instrumentId: string;
    timestamp: number;
    /** The symbol or timeframe was just switched: wait for the new bars. */
    waitReload: boolean;
  } | null;
  /** Ask the toolbar alert menu to open its editor (new alert or an existing one). */
  alertEditorRequest: AlertEditorRequest | null;
  replaySlotId: string | null;

  // Drawing undo / redo, per drawing key (session only)
  drawingHistory: Record<string, DrawingHistory>;
  /** Panes showing one of `keys` redraw their drawings from the store (`skipSlotId` already has them). */
  drawingRestoreCommand: { seq: number; keys: string[]; skipSlotId?: string } | null;

  // Actions
  initApp: () => Promise<void>;
  setResolvedTheme: (theme: 'dark' | 'light') => void;
  setActiveTab: (tabId: string) => void;
  createTab: (options?: {
    instrument?: Instrument;
    afterTabId?: string;
    activate?: boolean;
    openSearch?: boolean;
  }) => string;
  openInstrumentInNewTab: (
    instrument: Instrument,
    options?: { activate?: boolean },
  ) => string;
  duplicateTab: (tabId: string) => string | null;
  closeTab: (tabId: string) => void;
  closeOtherTabs: (tabId: string) => void;
  closeTabsToRight: (tabId: string) => void;
  reopenClosedTab: () => void;
  togglePinTab: (tabId: string) => void;
  reorderTabs: (
    draggedId: string,
    targetId: string,
    position: 'before' | 'after',
  ) => void;
  switchAdjacentTab: (delta: 1 | -1) => void;
  switchTabByIndex: (index: number) => void;
  /** Opens a tab in a new window and drops it here; `atCursor` places the window under the pointer. */
  moveTabToNewWindow: (tabId: string, options?: { atCursor?: boolean }) => Promise<void>;
  /** Adds a tab dragged in from another window. */
  receiveTransferredTab: (
    tab: WorkspaceTab,
    targetId?: string,
    position?: 'before' | 'after',
  ) => void;
  /** Drops a tab another window took; closes this window if it was the last one. */
  removeTransferredTab: (tabId: string) => void;
  /** Applies shared fields another window changed. */
  applyRemoteShared: (patch: SharedStatePatch) => void;

  setLayout: (layout: LayoutMode) => void;
  setActiveSlot: (slotId: string) => void;
  setMaximizedSlotId: (slotId: string | null) => void;
  setSlotInstrument: (slotId: string, instrument: Instrument) => void;
  openInstrumentInSlot: (slotIndex: number, instrument: Instrument) => void;
  setSlotTimeframe: (slotId: string, timeframe: Timeframe) => void;
  addCustomTimeframe: (timeframe: Timeframe) => boolean;
  removeCustomTimeframe: (timeframe: Timeframe) => void;
  toggleFavoriteTimeframe: (timeframe: Timeframe) => void;
  toggleFavoriteChartKind: (kind: ChartKind) => void;
  setSlotChartType: (slotId: string, chartType: CandleChartType) => void;
  setSlotAreaSessionFilter: (slotId: string, filter: UsSessionFilter) => void;
  /** Enter 分时; a session filter (US) is applied in the same step. */
  setSlotIntraday: (slotId: string, intraday: boolean, filter?: UsSessionFilter) => void;
  setSlotYAxisMode: (slotId: string, mode: YAxisScaleMode) => void;

  addBuiltinIndicator: (slotId: string, name: string) => void;
  addFundamentalIndicator: (slotId: string, name: string) => void;
  addCustomIndicator: (slotId: string, scriptId: string) => void;
  toggleFavoriteIndicator: (favKey: string) => void;
  toggleFavoriteDrawingTool: (toolName: string) => void;
  removeIndicator: (slotId: string, instanceId: string) => void;
  toggleIndicatorVisibility: (slotId: string, instanceId: string) => void;
  updateIndicatorParams: (
    slotId: string,
    instanceId: string,
    params: Record<string, number | string | boolean>,
  ) => void;
  updateIndicatorConfig: (
    slotId: string,
    instanceId: string,
    patch: {
      params?: Record<string, number | string | boolean>;
      dynamicPeriods?: number[];
      lineStyles?: IndicatorLineStyleConfig[];
      visibility?: IndicatorVisibility | null;
    },
  ) => void;
  /** Px heights of expanded sub panes in a chart `containerHeight` tall; stored as shares of it. */
  updateIndicatorPaneHeights: (
    slotId: string,
    heights: Record<string, number>,
    containerHeight: number,
  ) => void;
  toggleIndicatorPaneCollapsed: (slotId: string, instanceId: string) => void;
  /** Draw order: among sub-panes, or among the main pane's indicators. */
  reorderIndicator: (
    slotId: string,
    instanceId: string,
    move: IndicatorOrderMove,
    timeframe?: Timeframe,
  ) => void;
  moveIndicatorPane: (
    slotId: string,
    instanceId: string,
    target: IndicatorPaneTarget,
    timeframe?: Timeframe,
  ) => void;
  duplicateIndicator: (slotId: string, instanceId: string) => void;

  setActiveScriptId: (id: string) => void;
  createScript: (paneType?: 'overlay' | 'sub') => string;
  saveScript: (script: CustomScript) => void;
  deleteScript: (id: string) => void;
  importScripts: (scripts: CustomScript[]) => void;

  addToWatchlist: (instrument: Instrument, targetFolderId?: string) => void;
  removeFromWatchlist: (id: string) => void;
  toggleWatchlist: (instrument: Instrument) => void;
  updateWatchlistMeta: (id: string, patch: Partial<WatchlistItemMeta>) => void;
  reorderWatchlistItems: (
    draggedId: string,
    targetId: string,
    position: 'before' | 'after',
    keepFolders?: boolean,
  ) => void;

  setActiveWatchlist: (id: string) => void;
  createWatchlist: (name: string, duplicateFromId?: string) => string;
  renameWatchlist: (id: string, newName: string) => void;
  deleteWatchlist: (id: string) => void;
  /** Remove every instrument and folder from a list; the list itself stays. */
  clearWatchlist: (id: string) => void;
  /** Create a list from imported instruments and folders, and switch to it. */
  importWatchlist: (
    name: string,
    data: { instruments: Instrument[]; folders: Array<{ name: string; instrumentIds: string[] }> },
  ) => string;
  addInstrumentToOtherWatchlist: (targetWatchlistId: string, instrument: Instrument) => void;

  createFolder: (name: string) => void;
  renameFolder: (folderId: string, newName: string) => void;
  deleteFolder: (folderId: string, deleteInstruments?: boolean) => void;
  toggleFolderCollapsed: (folderId: string) => void;
  moveFolder: (folderId: string, direction: 'up' | 'down') => void;
  moveInstrumentFolder: (instId: string, targetFolderId: string | null) => void;

  addWatchlistGroup: (name: string) => void;
  renameWatchlistGroup: (oldName: string, newName: string) => void;
  deleteWatchlistGroup: (name: string) => void;
  refreshQuotes: () => Promise<void>;
  applyLiveQuote: (quote: Quote) => void;

  saveDrawingsForKey: (key: string, list: SavedDrawing[], sourceSlotId?: string) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  resetSettingsToDefault: () => void;
  updateUiState: (patch: Partial<PersistedUiState>) => void;
  toggleCollapsedGroup: (groupKey: string) => void;
  toggleFocusMode: () => void;
  replaceWorkspaceState: (imported: Partial<PersistedState>) => void;

  setSearchOpen: (open: boolean) => void;
  setIndicatorModalOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setUpdateCheck: (result: UpdateCheckResult) => void;
  setThemeLabOpen: (open: boolean) => void;
  bumpThemeLabRev: () => void;
  setSettingsTab: (tab: SettingsTab) => void;
  openSettingsAt: (tab: SettingsTab) => void;
  setEditorOpen: (open: boolean) => void;
  setWatchlistOpen: (open: boolean) => void;
  setSidebarTab: (tab: 'watchlist' | 'orderbook' | 'company') => void;
  setFundamentalsDrawerOpen: (open: boolean) => void;
  setFundamentalsMetric: (metric: TimelineMetric) => void;
  markFundamentalsSeen: (instrumentId: string) => void;
  loadCompanyFundamentals: (instrument: Instrument, forceRefresh?: boolean) => Promise<void>;
  setEditingIndicator: (
    target: { slotId: string; instanceId: string; tab?: 'visibility' } | null,
  ) => void;

  setActiveDrawingTool: (tool: string | null) => void;
  setMagnetMode: (mode: 'normal' | 'weak_magnet' | 'strong_magnet') => void;
  cycleMagnetMode: () => void;
  toggleStayInDrawingMode: () => void;
  toggleDrawingsLocked: () => void;
  toggleDrawingsVisible: () => void;
  dispatchDrawingCommand: (slotId: string, action: DrawingCommand['action']) => void;
  dispatchRangePreset: (slotId: string, bars: number, months?: number) => void;
  setSlotYAxisAuto: (slotId: string, auto: boolean) => void;
  dispatchResetYAxis: (slotId: string) => void;
  dispatchScreenshot: (slotId: string) => void;
  showToast: (text: string, tone?: ToastMessage['tone'], action?: ToastMessage['action']) => void;

  addAlert: (draft: AlertDraft) => void;
  updateAlert: (id: string, patch: Partial<AlertDraft>) => void;
  removeAlert: (id: string) => void;
  /** Empties 最近触发 and drops finished alerts; 撤销 in the toast puts them back. */
  clearAlertHistory: () => void;
  /** Turns a fired or expired alert back on, recreating it if it was deleted. */
  reenableAlert: (entry: AlertLogEntry) => void;
  markAlertLogSeen: () => void;
  focusChartTime: (slotId: string, instrumentId: string, timestamp: number, waitReload: boolean) => void;
  dismissAlertToast: (id: string) => void;
  clearAlertToasts: () => void;
  checkAlerts: () => void;
  /** Polls close-confirm alerts; with `quotes`, also refreshes quotes of alert symbols. */
  pollAlerts: (quotes: boolean) => Promise<void>;
  openAlertEditor: (req: Omit<AlertEditorRequest, 'seq'>) => void;
  closeAlertEditor: () => void;
  setReplaySlotId: (slotId: string | null) => void;
  undoDrawings: (key: string) => void;
  redoDrawings: (key: string) => void;
}

const defaults = createDefaultState();

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let toastSeq = 0;

export function currentWindowId(): string {
  return window.tradingAPI?.windowId ?? MAIN_WINDOW_ID;
}

export function isMainWindow(): boolean {
  return currentWindowId() === MAIN_WINDOW_ID;
}

/**
 * Shared values as last saved or received from another window. A save carries
 * only the shared fields that changed since, so one window never writes back
 * another window's newer data with its own stale copy.
 */
const lastSyncedShared: Partial<Record<SharedStateKey, unknown>> = {};

function markSharedSynced(s: Pick<AppStore, SharedStateKey>): void {
  for (const key of SHARED_STATE_KEYS) lastSyncedShared[key] = s[key];
}

function buildSavePayload(s: AppStore): Partial<PersistedState> {
  const payload: Partial<PersistedState> = {
    uiState: s.uiState,
    layout: s.layout,
    slots: s.slots,
    tabs: s.tabs,
    activeTabId: s.activeTabId,
  };
  const out = payload as Record<string, unknown>;
  for (const key of SHARED_STATE_KEYS) {
    if (s[key] !== lastSyncedShared[key]) {
      out[key] = s[key];
      lastSyncedShared[key] = s[key];
    }
  }
  return payload;
}

export interface AlertEditorRequest {
  seq: number;
  /** Edit this alert; otherwise create one for `instrument`. */
  alertId?: string;
  instrument?: Instrument;
  /** Prefilled price for a new price alert. */
  price?: number;
  /** A new indicator alert on this indicator of the active chart. */
  indicatorInstanceId?: string;
}

/** Last quote price seen per instrument, for crossing detection (session only). */
const lastAlertPrices = new Map<string, number>();
/** Next poll time per close-alert series (instrument|timeframe). */
const closeAlertNextPoll = new Map<string, number>();
let closePollRunning = false;
/** A series fell due while a poll was running. */
let closePollAgain = false;

/** Bars of one series to judge alerts on. */
interface LoadedSeries {
  /** Every bar, the forming one last. */
  all: Candle[];
  /** Only the closed bars; null for a push from the stream, which concerns live conditions only. */
  closed: Candle[] | null;
  /** `all` holds the exchange's own bars up to the newest. */
  settled: boolean;
}

function isLiveBarCondition(c: AlertCondition): boolean {
  return (c.kind === 'indicator' || c.kind === 'signal') && c.confirm === 'live';
}

function barSeriesKey(instrument: Instrument, timeframe: Timeframe): string {
  return `${instrument.id}|${timeframe}`;
}

/** Quote alerts, and alerts with a quote-kind extra condition (price / change). */
function needsQuote(a: PriceAlert): boolean {
  return !isBarCondition(a.condition) || (a.filters ?? []).some((f) => !isBarCondition(f));
}

/** Latest bar reading of each bar-kind extra condition, keyed by `filterKey`. */
const alertFilterHits = new Map<string, boolean>();

function barHitOf(alertId: string): (f: BarAlertCondition) => boolean | undefined {
  return (f) => alertFilterHits.get(filterKey(alertId, f));
}

const MAX_ALERT_TOASTS = 50;
let alertToastSeq = 0;

/** Readings and trend picture captured when a bar alert fires. */
interface AlertTrigger {
  values: string;
  spark?: AlertSpark;
  /** Open time of the bar that fired. */
  barTime?: number;
}

function announceAlert(
  alert: PriceAlert,
  price: number | undefined,
  get: () => AppStore,
  set: (partial: Partial<AppStore> | ((s: AppStore) => Partial<AppStore>)) => void,
  trigger?: AlertTrigger,
): void {
  const state = get();
  const precision = getEffectivePrecision(alert.instrument, state.watchlistMeta[alert.instrument.id]);
  const { title, detail } = toastTitle(alert, precision);
  const hasPrice = price !== undefined && Number.isFinite(price);
  const values = trigger?.values ?? (hasPrice ? `现价 ${price.toFixed(precision)}` : '');
  const notify = alert.notify ?? DEFAULT_ALERT_NOTIFY;
  const cond = alert.condition;
  const id = `alert-toast-${++alertToastSeq}`;
  const at = Date.now();
  const timeframe = isBarCondition(cond) ? cond.timeframe : undefined;
  const entry: AlertLogEntry = {
    id,
    alertId: alert.id,
    instrument: alert.instrument,
    timeframe,
    title,
    values,
    at,
    barTime: trigger?.barTime,
    spark: trigger?.spark,
    draft: draftOfAlert(alert),
  };
  set((s) => ({ alertLog: pruneAlertLog([entry, ...s.alertLog], at, s.settings.alertLogRetentionDays) }));
  schedulePersist(get);
  if (notify.toast) {
    const item: AlertToastItem = {
      id,
      alertId: alert.id,
      instrument: alert.instrument,
      timeframe,
      title,
      detail,
      values,
      at,
      spark: trigger?.spark,
    };
    set((s) => ({ alertToasts: [item, ...s.alertToasts].slice(0, MAX_ALERT_TOASTS) }));
  }
  // Quote alerts have no bars at hand: fetch a few for the trend picture.
  if (!trigger && window.tradingAPI) {
    void window.tradingAPI
      .getKlines({ instrument: alert.instrument, timeframe: '5m' as Timeframe, limit: 40, fqt: state.settings.defaultFqt })
      .then((bars) => {
        if (!bars || bars.length < 2) return;
        const spark = quoteSpark(alert, bars);
        set((s) => ({
          alertToasts: s.alertToasts.map((t) => (t.id === id ? { ...t, spark } : t)),
          alertLog: s.alertLog.map((e) => (e.id === id ? { ...e, spark } : e)),
        }));
        schedulePersist(get);
      })
      .catch(() => undefined);
  }
  if (notify.sound) playAlertChime();
  if (notify.system && !document.hasFocus()) {
    const name = resolveInstrumentLabel(alert.instrument, state.uiState.watchlistLabelMode);
    const tf = isBarCondition(cond) ? ` ${formatTimeframeShort(cond.timeframe)}` : '';
    const body = [title, values].filter(Boolean).join('\n');
    void window.tradingAPI?.showAlertNotification?.({ title: `${name}${tf}`, body, instrument: alert.instrument });
  }
}

/** Runs of `judgeBarSeries`, one after another: two at once could announce the same hit twice. */
let judgeChain: Promise<void> = Promise.resolve();

type StoreSet = (partial: Partial<AppStore> | ((s: AppStore) => Partial<AppStore>)) => void;

/** Judges every alert that reads one of these series. */
function judgeBarSeries(series: Map<string, LoadedSeries>, get: () => AppStore, set: StoreSet): Promise<void> {
  const run = judgeChain.then(() => judgeBarSeriesNow(series, get, set));
  judgeChain = run.catch(() => undefined);
  return run;
}

async function judgeBarSeriesNow(
  series: Map<string, LoadedSeries>,
  get: () => AppStore,
  set: StoreSet,
): Promise<void> {
  // 1. Read every bar-kind extra condition on the latest bar of its series.
  let hitsChanged = false;
  const liveKeys = new Set<string>();
  for (const a of get().alerts.filter(isAlertLive)) {
    for (const f of a.filters ?? []) {
      if (!isBarCondition(f)) continue;
      const k = filterKey(a.id, f);
      liveKeys.add(k);
      const loaded = series.get(barSeriesKey(a.instrument, f.timeframe));
      if (!loaded || (!loaded.closed && !isLiveBarCondition(f))) continue;
      const candles = isLiveBarCondition(f) ? loaded.all : (loaded.closed ?? []);
      let hit = false;
      try {
        const built = await buildConditionFrame(f, a.instrument, candles, get().scripts);
        hit = built ? barConditionHit(f, built.frame, candles.length - 1) : false;
      } catch {
        hit = false;
      }
      if (alertFilterHits.get(k) !== hit) {
        alertFilterHits.set(k, hit);
        hitsChanged = true;
      }
    }
  }
  for (const k of [...alertFilterHits.keys()]) if (!liveKeys.has(k)) alertFilterHits.delete(k);

  // 2. Judge the main bar conditions.
  for (const [key, loaded] of series) {
    const group = get().alerts.filter(
      (a) =>
        isAlertLive(a) &&
        isBarCondition(a.condition) &&
        barSeriesKey(a.instrument, a.condition.timeframe) === key &&
        (loaded.closed !== null || isLiveBarCondition(a.condition)),
    );
    if (group.length === 0) continue;
    const instrument = group[0].instrument;
    const all = loaded.all;
    const closed = loaded.closed ?? [];
    const quote = get().quotes[instrument.id];
    const prevPrice = lastAlertPrices.get(instrument.id);
    const precision = getEffectivePrecision(instrument, get().watchlistMeta[instrument.id]);
    const updates = new Map<string, PriceAlert>();
    const fired: Array<{ alert: PriceAlert; trigger: AlertTrigger; price: number | undefined }> = [];
    for (const a of group) {
      const at = Date.now();
      const c = a.condition;
      const ctx = { quote, prevPrice, barHit: barHitOf(a.id) };
      if (c.kind === 'close') {
        const r = evaluateCloseAlert(a, closed.slice(-2), at, ctx);
        if (r.next !== a) updates.set(a.id, r.next);
        if (r.fire) {
          const built = await buildBarFrame(r.next, closed, []);
          const trigger = built
            ? describeBarTrigger(r.next, built.frame, closed.length - 1, precision, null)
            : { values: '' };
          const last = closed[closed.length - 1];
          fired.push({ alert: r.next, trigger: { ...trigger, barTime: last?.timestamp }, price: last?.close });
        }
        continue;
      }
      if (c.kind !== 'indicator' && c.kind !== 'signal') continue;
      const candles = c.confirm === 'live' ? all : closed;
      let built: Awaited<ReturnType<typeof buildBarFrame>> = null;
      try {
        built = await buildBarFrame(a, candles, get().scripts);
      } catch {
        built = null;
      }
      if (!built) continue;
      const r = evaluateBarAlert(a, built.frame, at, ctx, loaded.settled);
      if (r.next !== a) updates.set(a.id, r.next);
      if (r.fire) {
        const index = r.bar ?? candles.length - 1;
        const trigger = describeBarTrigger(r.next, built.frame, index, precision, built.outputs);
        const bar = candles[index];
        fired.push({ alert: r.next, trigger: { ...trigger, barTime: bar?.timestamp }, price: bar?.close });
      }
    }
    if (updates.size === 0) continue;
    // An alert edited or deleted while it was being judged is left alone and stays silent.
    const judged = new Set(group);
    const untouched = new Set(get().alerts.flatMap((a) => (judged.has(a) ? [a.id] : [])));
    set((cur) => ({
      alerts: cur.alerts.map((a) => (untouched.has(a.id) ? (updates.get(a.id) ?? a) : a)),
    }));
    schedulePersist(get);
    for (const f of fired) if (untouched.has(f.alert.id)) announceAlert(f.alert, f.price, get, set, f.trigger);
  }
  // Quote alerts waiting on an extra bar condition re-check with the new readings.
  if (hitsChanged) get().checkAlerts();
}

/** Has live alerts judged as prices move, on the K line stream the charts use. */
const alertLiveFeed = createAlertLiveFeed({
  subscribe: (subId, { instrument, timeframe, fqt }) =>
    void window.tradingAPI?.subscribeKline(subId, instrument, timeframe, fqt, 'all'),
  unsubscribe: (subId) => void window.tradingAPI?.unsubscribeKline(subId),
  judge: (key, bars) =>
    judgeBarSeries(
      new Map([[key, { all: bars, closed: null, settled: false }]]),
      useAppStore.getState,
      useAppStore.setState,
    ),
  refresh: (key) => {
    closeAlertNextPoll.delete(key);
    void useAppStore.getState().pollAlerts(false);
  },
});

/** Follows the series that live alerts read; only the main window judges alerts. */
export function startAlertLiveFeed(): () => void {
  const api = window.tradingAPI;
  if (!api || !isMainWindow()) return () => undefined;
  const sync = () => {
    const s = useAppStore.getState();
    if (!s.initialized) return;
    alertLiveFeed.sync(
      s.alerts
        .filter((a) => isAlertLive(a))
        .flatMap((a) =>
          alertBarConditions(a)
            .filter(isLiveBarCondition)
            .map((c) => ({
              key: barSeriesKey(a.instrument, c.timeframe),
              instrument: a.instrument,
              timeframe: c.timeframe,
              fqt: s.settings.defaultFqt,
            })),
        ),
    );
  };
  const offs = [
    api.onKlineUpdate(({ subId, candle }) => alertLiveFeed.onCandle(subId, candle)),
    api.onKlineReset(({ subId }) => alertLiveFeed.onReset(subId)),
    useAppStore.subscribe((s, prev) => {
      if (
        s.alerts !== prev.alerts ||
        s.initialized !== prev.initialized ||
        s.settings.defaultFqt !== prev.settings.defaultFqt
      ) {
        sync();
      }
    }),
  ];
  sync();
  return () => {
    for (const off of offs) off();
    alertLiveFeed.sync([]);
  };
}

function syncActiveTabState(
  tabs: WorkspaceTab[],
  activeTabId: string,
): {
  tabs: WorkspaceTab[];
  activeTabId: string;
  layout: LayoutMode;
  slots: ChartSlotState[];
  activeSlotId: string;
} {
  const target = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const activeSlotId = resolveActiveSlotIdForLayout(
    target.layout,
    target.slots,
    target.activeSlotId,
  );
  const syncedTabs =
    target.activeSlotId === activeSlotId
      ? tabs
      : tabs.map((t) => (t.id === target.id ? { ...t, activeSlotId } : t));
  return {
    tabs: syncedTabs,
    activeTabId: target.id,
    layout: target.layout,
    slots: target.slots,
    activeSlotId,
  };
}

function updateActiveTab(
  state: AppStore,
  updater: (tab: WorkspaceTab) => WorkspaceTab,
) {
  const nextTabs = state.tabs.map((tab) =>
    tab.id === state.activeTabId ? updater(tab) : tab,
  );
  return syncActiveTabState(nextTabs, state.activeTabId);
}

function updateActiveTabSlot(
  state: AppStore,
  slotId: string,
  updater: (slot: ChartSlotState) => ChartSlotState,
) {
  return updateActiveTab(state, (tab) => ({
    ...tab,
    slots: tab.slots.map((slot) => (slot.slotId === slotId ? updater(slot) : slot)),
  }));
}

function applyIndicatorMutation(
  state: AppStore,
  slotId: string,
  updater: (indicators: IndicatorInstance[]) => IndicatorInstance[],
): Partial<AppStore> {
  const activeTab =
    state.tabs.find((t) => t.id === state.activeTabId) ?? state.tabs[0];
  const targetSlot = activeTab?.slots.find((s) => s.slotId === slotId);
  if (!targetSlot) return {};

  const nextIndicators = updater(targetSlot.indicators);
  const nextShared = cloneIndicatorsPreservingIds(nextIndicators);
  const nextTabs = syncIndicatorsToTabs(state.tabs, nextShared);
  return {
    ...syncActiveTabState(nextTabs, state.activeTabId),
    sharedIndicators: nextShared,
  };
}

function resolveWatchlistsFromLoaded(
  loaded: Partial<PersistedState>,
  def: PersistedState,
): {
  watchlists: WatchlistCollection[];
  activeWatchlistId: string;
  watchlist: Instrument[];
} {
  let watchlists: WatchlistCollection[] =
    Array.isArray(loaded.watchlists) && loaded.watchlists.length > 0
      ? loaded.watchlists
      : [];
  if (watchlists.length === 0) {
    const legacy =
      Array.isArray(loaded.watchlist) && loaded.watchlist.length > 0
        ? loaded.watchlist
        : def.watchlist;
    watchlists = [buildWatchlistFromInstruments('wl-default', '主自选', legacy)];
  }
  const activeWatchlistId =
    typeof loaded.activeWatchlistId === 'string' &&
    watchlists.some((w) => w.id === loaded.activeWatchlistId)
      ? loaded.activeWatchlistId
      : watchlists[0].id;
  const activeCol =
    watchlists.find((w) => w.id === activeWatchlistId) ?? watchlists[0];
  return {
    watchlists,
    activeWatchlistId,
    watchlist: activeCol.instruments,
  };
}

function updateActiveCollection(
  state: AppStore,
  updater: (col: WatchlistCollection) => WatchlistCollection,
): { watchlists: WatchlistCollection[]; watchlist: Instrument[] } {
  const nextWatchlists = state.watchlists.map((col) =>
    col.id === state.activeWatchlistId ? updater(col) : col,
  );
  const activeCol =
    nextWatchlists.find((col) => col.id === state.activeWatchlistId) ??
    nextWatchlists[0];
  return {
    watchlists: nextWatchlists,
    watchlist: activeCol ? activeCol.instruments : state.watchlist,
  };
}

function mergeSettings(raw?: Partial<AppSettings>): AppSettings {
  const customTimeframes = sanitizeCustomTimeframes(raw?.customTimeframes);
  const merged = {
    ...DEFAULT_SETTINGS,
    ...(raw ?? {}),
    // The old yellow default was persisted with every save; treat it as "never chosen".
    drawingColor:
      !raw?.drawingColor || raw.drawingColor.toLowerCase() === '#e0a629'
        ? DEFAULT_SETTINGS.drawingColor
        : raw.drawingColor,
    cryptoChangeBasis: (raw?.cryptoChangeBasis === 'rolling24h' ? 'rolling24h' : 'utc0') as AppSettings['cryptoChangeBasis'],
    volumeDisplayMode: (raw?.volumeDisplayMode === 'overlay' ? 'overlay' : 'sub') as AppSettings['volumeDisplayMode'],
    customTimeframes,
    favoriteTimeframes: sanitizeFavoriteTimeframes(
      raw?.favoriteTimeframes,
      customTimeframes,
      DEFAULT_SETTINGS.favoriteTimeframes,
    ),
    candleStyle: (['candle_solid', 'candle_up_stroke', 'candle_stroke'] as const).includes(
      raw?.candleStyle as never,
    )
      ? (raw?.candleStyle as AppSettings['candleStyle'])
      : DEFAULT_SETTINGS.candleStyle,
    favoriteChartKinds: Array.isArray(raw?.favoriteChartKinds)
      ? (['candle', 'ohlc', 'line', 'area'] as const).filter((k) =>
          (raw?.favoriteChartKinds as unknown[]).includes(k),
        )
      : [...DEFAULT_SETTINGS.favoriteChartKinds],
    favoriteIndicators: Array.isArray(raw?.favoriteIndicators)
      ? Array.from(
          new Set(
            raw.favoriteIndicators.filter(
              (v): v is string => typeof v === 'string' && v.trim().length > 0,
            ),
          ),
        )
      : [],
    favoriteDrawingTools: Array.isArray(raw?.favoriteDrawingTools)
      ? Array.from(
          new Set(
            raw.favoriteDrawingTools.filter(
              (v): v is string => typeof v === 'string' && v.trim().length > 0,
            ),
          ),
        )
      : [],
  };
  delete (merged as unknown as Record<string, unknown>).fontPreset;
  delete (merged as unknown as Record<string, unknown>).showFavoriteDrawingBar;
  delete (merged as unknown as Record<string, unknown>).syncIndicatorsAcrossCharts;
  return merged;
}

const DATA_SOURCE_SETTING_KEYS = new Set<keyof AppSettings>([
  'cryptoProvider',
  'cryptoChangeBasis',
  'defaultFqt',
  'futuEnabled',
  'futuHost',
  'futuPort',
  'futuWsKey',
  'futuUseSsl',
  'futuAutoLaunchOpenD',
  'futuOpenDPath',
  'mt5Enabled',
  'mt5GatewayUrl',
  'mt5AutoStart',
  'mt5AutoLaunchTerminal',
  'mt5TerminalPath',
  'binanceRestUrl',
  'binanceWsUrl',
  'gateRestUrl',
]);

function flushPersist(getState: () => AppStore): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const persisted = buildSavePayload(getState());
  void window.tradingAPI?.saveState(persisted);
}

function schedulePersist(getState: () => AppStore): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const persisted = buildSavePayload(getState());
    void window.tradingAPI?.saveState(persisted);
  }, 220);
}

function makeInstanceId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

const initialResolvedTheme: 'dark' | 'light' =
  typeof window !== 'undefined' && window.tradingAPI?.initialTheme === 'light'
    ? 'light'
    : 'dark';

export const useAppStore = create<AppStore>((set, get) => ({
  ...defaults,
  initialized: false,
  resolvedTheme: initialResolvedTheme,
  activeSlotId: defaults.slots[0].slotId,
  activeScriptId: defaults.scripts[0]?.id ?? '',
  scriptRevision: 1,
  quotes: {},

  searchOpen: false,
  indicatorModalOpen: false,
  settingsOpen: false,
  updateCheck: null,
  themeLabOpen: false,
  themeLabRev: 0,
  settingsTab: 'appearance',
  editorOpen: false,
  watchlistOpen: defaults.uiState.watchlistOpen,
  sidebarTab: 'watchlist',
  fundamentalsDrawerOpen: false,
  fundamentalsMetric: 'revenue',
  fundamentalsById: {},
  editingIndicator: null,
  maximizedSlotId: null,
  closedTabs: [],

  activeDrawingTool: null,
  magnetMode: 'normal',
  stayInDrawingMode: false,
  drawingsLocked: false,
  drawingsVisible: true,
  drawingCommand: null,
  rangePresetCommand: null,
  yAxisAutoBySlot: {},
  yAxisResetCommand: null,
  screenshotCommand: null,
  toast: null,
  alerts: [],
  alertToasts: [],
  alertLog: [],
  alertLogSeenAt: 0,
  chartFocusCommand: null,
  alertEditorRequest: null,
  replaySlotId: null,
  drawingHistory: {},
  drawingRestoreCommand: null,

  initApp: async () => {
    try {
      const loaded = await window.tradingAPI.loadState();
      const mergedUiState: PersistedUiState = {
        ...DEFAULT_UI_STATE,
        ...(loaded.uiState ?? {}),
        collapsedGroups: Array.isArray(loaded.uiState?.collapsedGroups)
          ? loaded.uiState.collapsedGroups
          : [],
      };
      const resolved = resolveWatchlistsFromLoaded(loaded, defaults);
      const mergedSettings = mergeSettings(loaded.settings);
      const resolvedTabs = resolveTabsFromLoaded(loaded, {
        layout: defaults.layout,
        slots: defaults.slots,
      });
      const resolvedInd = resolveSharedIndicatorsFromLoaded(
        loaded,
        resolvedTabs,
        true,
      );
      set({
        ...resolved,
        ...resolvedTabs,
        tabs: resolvedInd.tabs,
        slots: resolvedInd.slots,
        sharedIndicators: resolvedInd.sharedIndicators,
        watchlistMeta: loaded.watchlistMeta ?? {},
        watchlistGroups:
          Array.isArray(loaded.watchlistGroups) && loaded.watchlistGroups.length > 0
            ? loaded.watchlistGroups
            : [...DEFAULT_WATCHLIST_GROUPS],
        uiState: mergedUiState,
        watchlistOpen: mergedUiState.watchlistOpen,
        scripts: loaded.scripts,
        drawings: mergeDrawingsAcrossTimeframes(loaded.drawings),
        alerts: pruneFinishedAlerts(normalizeAlerts(loaded.alerts), Date.now(), mergedSettings.alertLogRetentionDays),
        alertLog: normalizeAlertLog(loaded.alertLog, Date.now(), mergedSettings.alertLogRetentionDays),
        alertLogSeenAt: loaded.alertLogSeenAt ?? 0,
        settings: mergedSettings,
        activeScriptId: loaded.scripts[0]?.id ?? '',
        closedTabs: [],
        editingIndicator: null,
        maximizedSlotId: null,
        initialized: true,
      });
      markSharedSynced(get());
      void get().refreshQuotes();
    } catch {
      set({ initialized: true });
    }
  },

  setResolvedTheme: (resolvedTheme) => set({ resolvedTheme }),

  setActiveTab: (tabId) => {
    const state = get();
    if (!state.tabs.some((t) => t.id === tabId)) return;
    set({
      ...syncActiveTabState(state.tabs, tabId),
      maximizedSlotId: null,
      editingIndicator: null,
      activeDrawingTool: null,
    });
    schedulePersist(get);
  },

  createTab: (options) => {
    const state = get();
    const sourceTab =
      state.tabs.find((t) => t.id === state.activeTabId) ?? state.tabs[0];
    const fallbackInst =
      (sourceTab
        ? getTabActiveSlot(sourceTab).instrument
        : state.slots[0]?.instrument) ?? defaults.slots[0].instrument;
    const instrument =
      options?.instrument ??
      pickNextInstrumentForNewTab(state.tabs, state.watchlist, fallbackInst);
    const newId = makeInstanceId('tab');
    const templateIndicators =
      state.sharedIndicators ??
      (sourceTab ? getTabActiveSlot(sourceTab).indicators : defaults.slots[0].indicators);
    const newTab = createTabFromTemplate({
      id: newId,
      instrument,
      sourceTab,
      fallbackSlots: defaults.slots,
      idFactory: makeInstanceId,
      templateIndicators,
      preserveIndicatorIds: true,
    });
    const nextTabs = insertTab(state.tabs, newTab, options?.afterTabId);
    const activate = options?.activate ?? true;
    const nextActiveId = activate ? newId : state.activeTabId;

    set({
      ...syncActiveTabState(nextTabs, nextActiveId),
      ...(activate
        ? {
            maximizedSlotId: null,
            editingIndicator: null,
            activeDrawingTool: null,
          }
        : {}),
      ...(options?.openSearch ? { searchOpen: true } : {}),
    });
    schedulePersist(get);
    if (!state.quotes[instrument.id]) {
      void get().refreshQuotes();
    }
    return newId;
  },

  openInstrumentInNewTab: (instrument, options) => {
    return get().createTab({
      instrument,
      afterTabId: get().activeTabId,
      activate: options?.activate ?? true,
    });
  },

  duplicateTab: (tabId) => {
    const state = get();
    const source = state.tabs.find((t) => t.id === tabId);
    if (!source) return null;
    const newId = makeInstanceId('tab');
    const shared = state.sharedIndicators ?? getTabActiveSlot(source).indicators;
    const clonedBase = duplicateTabInList(source, newId, makeInstanceId);
    const cloned: WorkspaceTab = {
      ...clonedBase,
      slots: clonedBase.slots.map((slot) => ({
        ...slot,
        indicators: cloneIndicatorsPreservingIds(shared),
      })),
    };
    const nextTabs = insertTab(state.tabs, cloned, tabId);
    set({
      ...syncActiveTabState(nextTabs, newId),
      maximizedSlotId: null,
      editingIndicator: null,
      activeDrawingTool: null,
    });
    schedulePersist(get);
    return newId;
  },

  closeTab: (tabId) => {
    const state = get();
    const res = closeTabInList(state.tabs, state.activeTabId, tabId);
    if (res.blockedByPin) {
      state.showToast('已固定标签页，请右键取消固定后再关闭', 'info');
      return;
    }
    if (!res.closedTab) return;
    const nextClosed = [res.closedTab, ...state.closedTabs].slice(0, 15);
    set({
      ...syncActiveTabState(res.tabs, res.activeTabId),
      closedTabs: nextClosed,
      maximizedSlotId: null,
      editingIndicator: null,
      activeDrawingTool: null,
    });
    schedulePersist(get);
  },

  closeOtherTabs: (tabId) => {
    const state = get();
    const res = closeOtherTabsInList(state.tabs, tabId);
    if (res.closedTabs.length === 0) return;
    const nextClosed = [...[...res.closedTabs].reverse(), ...state.closedTabs].slice(
      0,
      15,
    );
    set({
      ...syncActiveTabState(res.tabs, res.activeTabId),
      closedTabs: nextClosed,
      maximizedSlotId: null,
      editingIndicator: null,
      activeDrawingTool: null,
    });
    schedulePersist(get);
  },

  closeTabsToRight: (tabId) => {
    const state = get();
    const res = closeTabsToRightInList(state.tabs, state.activeTabId, tabId);
    if (res.closedTabs.length === 0) return;
    const nextClosed = [...[...res.closedTabs].reverse(), ...state.closedTabs].slice(
      0,
      15,
    );
    set({
      ...syncActiveTabState(res.tabs, res.activeTabId),
      closedTabs: nextClosed,
      maximizedSlotId: null,
      editingIndicator: null,
      activeDrawingTool: null,
    });
    schedulePersist(get);
  },

  reopenClosedTab: () => {
    const state = get();
    if (state.closedTabs.length === 0) return;
    const [top, ...rest] = state.closedTabs;
    const restoredId = state.tabs.some((t) => t.id === top.id)
      ? makeInstanceId('tab')
      : top.id;
    const restoredSlots = top.slots.map((slot) => ({
      ...slot,
      indicators: cloneIndicatorsPreservingIds(state.sharedIndicators ?? []),
    }));
    const restored: WorkspaceTab = {
      ...top,
      id: restoredId,
      pinned: false,
      slots: restoredSlots,
    };
    const nextTabs = insertTab(state.tabs, restored);
    set({
      ...syncActiveTabState(nextTabs, restored.id),
      closedTabs: rest,
      maximizedSlotId: null,
      editingIndicator: null,
      activeDrawingTool: null,
    });
    schedulePersist(get);
    const activeInst = getTabActiveSlot(restored).instrument;
    if (!state.quotes[activeInst.id]) {
      void get().refreshQuotes();
    }
  },

  togglePinTab: (tabId) => {
    set((state) => {
      const nextTabs = togglePinTabInList(state.tabs, tabId);
      return syncActiveTabState(nextTabs, state.activeTabId);
    });
    schedulePersist(get);
  },

  reorderTabs: (draggedId, targetId, position) => {
    set((state) => {
      const nextTabs = reorderTabsInList(state.tabs, draggedId, targetId, position);
      if (nextTabs === state.tabs) return state;
      return syncActiveTabState(nextTabs, state.activeTabId);
    });
    schedulePersist(get);
  },

  switchAdjacentTab: (delta) => {
    const state = get();
    if (state.tabs.length <= 1) return;
    const nextId = getAdjacentTabId(state.tabs, state.activeTabId, delta);
    if (nextId !== state.activeTabId) {
      state.setActiveTab(nextId);
    }
  },

  switchTabByIndex: (index) => {
    const state = get();
    if (state.tabs.length === 0) return;
    const targetTab =
      index >= 8 ? state.tabs[state.tabs.length - 1] : state.tabs[index];
    if (targetTab && targetTab.id !== state.activeTabId) {
      state.setActiveTab(targetTab.id);
    }
  },

  moveTabToNewWindow: async (tabId, options) => {
    const api = window.tradingAPI;
    const tab = get().tabs.find((t) => t.id === tabId);
    if (!api?.detachTab || !tab || get().tabs.length <= 1) return;
    const opened = await api.detachTab(tab, { atCursor: options?.atCursor });
    if (opened) get().removeTransferredTab(tabId);
  },

  receiveTransferredTab: (tab, targetId, position = 'after') => {
    const state = get();
    if (state.tabs.some((t) => t.id === tab.id)) return;
    const incoming = syncIndicatorsToTabs([tab], state.sharedIndicators ?? [])[0];
    const nextTabs = [...state.tabs];
    const targetIdx = targetId ? nextTabs.findIndex((t) => t.id === targetId) : -1;
    const pinnedCount = nextTabs.filter((t) => Boolean(t.pinned)).length;
    let insertAt =
      targetIdx === -1 ? nextTabs.length : position === 'before' ? targetIdx : targetIdx + 1;
    insertAt = incoming.pinned ? Math.min(insertAt, pinnedCount) : Math.max(insertAt, pinnedCount);
    nextTabs.splice(insertAt, 0, incoming);
    set({
      ...syncActiveTabState(nextTabs, incoming.id),
      maximizedSlotId: null,
      editingIndicator: null,
    });
    schedulePersist(get);
  },

  removeTransferredTab: (tabId) => {
    const state = get();
    const idx = state.tabs.findIndex((t) => t.id === tabId);
    if (idx === -1) return;
    if (state.tabs.length <= 1) {
      // A torn-off window whose last tab left closes, as in a browser.
      if (!isMainWindow()) void window.tradingAPI?.closeWindow();
      return;
    }
    const nextTabs = state.tabs.filter((t) => t.id !== tabId);
    const nextActive =
      state.activeTabId === tabId
        ? nextTabs[Math.min(idx, nextTabs.length - 1)].id
        : state.activeTabId;
    set({
      ...syncActiveTabState(nextTabs, nextActive),
      maximizedSlotId: null,
      editingIndicator: null,
    });
    schedulePersist(get);
  },

  applyRemoteShared: (patch) => {
    const state = get();
    const next: Partial<AppStore> = {};
    if (patch.watchlists) next.watchlists = patch.watchlists;
    if (patch.activeWatchlistId) next.activeWatchlistId = patch.activeWatchlistId;
    if (patch.watchlist) next.watchlist = patch.watchlist;
    if (patch.watchlistMeta) next.watchlistMeta = patch.watchlistMeta;
    if (patch.watchlistGroups) next.watchlistGroups = patch.watchlistGroups;
    if (patch.settings) next.settings = mergeSettings(patch.settings);
    if (patch.alerts) next.alerts = normalizeAlerts(patch.alerts);
    if (patch.alertLog) {
      const days = (next.settings ?? state.settings).alertLogRetentionDays;
      next.alertLog = normalizeAlertLog(patch.alertLog, Date.now(), days);
    }
    if (patch.alertLogSeenAt !== undefined) next.alertLogSeenAt = patch.alertLogSeenAt;
    if (patch.scripts) {
      next.scripts = patch.scripts;
      next.scriptRevision = state.scriptRevision + 1;
    }
    if (patch.sharedIndicators) {
      const tabs = syncIndicatorsToTabs(state.tabs, patch.sharedIndicators);
      Object.assign(next, syncActiveTabState(tabs, state.activeTabId), {
        sharedIndicators: patch.sharedIndicators,
      });
    }
    if (patch.drawings) {
      const prev = state.drawings;
      const incoming = patch.drawings;
      const changed = Array.from(new Set([...Object.keys(prev), ...Object.keys(incoming)])).filter(
        (key) => JSON.stringify(prev[key] ?? []) !== JSON.stringify(incoming[key] ?? []),
      );
      next.drawings = incoming;
      if (changed.length > 0) {
        // Local undo history no longer matches what the other window saved.
        const history = { ...state.drawingHistory };
        for (const key of changed) delete history[key];
        next.drawingHistory = history;
        next.drawingRestoreCommand = {
          seq: (state.drawingRestoreCommand?.seq ?? 0) + 1,
          keys: changed,
        };
      }
    }
    set(next);
    const applied = get();
    for (const key of SHARED_STATE_KEYS) {
      if (patch[key] !== undefined) lastSyncedShared[key] = applied[key];
    }
    // Alerts made or edited in another window are judged here at once, as local ones are.
    if (patch.alerts && isMainWindow()) {
      applied.checkAlerts();
      if (applied.alerts.some((a) => alertBarConditions(a).length > 0)) void applied.pollAlerts(false);
    }
  },

  setLayout: (layout) => {
    set((state) => ({
      ...updateActiveTab(state, (tab) => ({
        ...tab,
        layout,
        activeSlotId: resolveActiveSlotIdForLayout(layout, tab.slots, tab.activeSlotId),
      })),
      maximizedSlotId: null,
    }));
    schedulePersist(get);
  },

  setActiveSlot: (slotId) => {
    set((state) =>
      updateActiveTab(state, (tab) => ({ ...tab, activeSlotId: slotId })),
    );
    schedulePersist(get);
  },

  setMaximizedSlotId: (slotId) => set({ maximizedSlotId: slotId }),

  setSlotInstrument: (slotId, instrument) => {
    set((state) =>
      updateActiveTabSlot(state, slotId, (slot) => ({ ...slot, instrument })),
    );
    schedulePersist(get);
    if (!get().quotes[instrument.id]) {
      void get().refreshQuotes();
    }
  },

  openInstrumentInSlot: (slotIndex, instrument) => {
    const state = get();
    const currentTab =
      state.tabs.find((t) => t.id === state.activeTabId) ?? state.tabs[0];
    const targetSlot = currentTab?.slots[slotIndex];
    if (!currentTab || !targetSlot) return;

    const currentCount =
      currentTab.layout === '1' ? 1 : currentTab.layout === '4' ? 4 : 2;
    let nextLayout = currentTab.layout;
    if (slotIndex >= currentCount) {
      nextLayout = slotIndex >= 2 ? '4' : '2h';
    }

    set({
      ...updateActiveTab(state, (tab) => ({
        ...tab,
        layout: nextLayout,
        activeSlotId: targetSlot.slotId,
        slots: tab.slots.map((slot, idx) =>
          idx === slotIndex ? { ...slot, instrument } : slot,
        ),
      })),
      maximizedSlotId: null,
    });
    schedulePersist(get);
    if (!get().quotes[instrument.id]) {
      void get().refreshQuotes();
    }
  },

  setSlotTimeframe: (slotId, timeframe) => {
    set((state) =>
      updateActiveTabSlot(state, slotId, (slot) => ({ ...slot, timeframe, intraday: false })),
    );
    schedulePersist(get);
  },

  addCustomTimeframe: (timeframe) => {
    const parsed = parseTimeframe(timeframe);
    if (!parsed) return false;
    const canonical = canonicalizeTimeframe(parsed.span, parsed.unit);
    if (!canonical || isBuiltinTimeframe(canonical)) return false;

    const cur = get().settings.customTimeframes ?? [];
    if (cur.includes(canonical)) return false;

    const nextCustom = sanitizeCustomTimeframes([...cur, canonical]);
    set((state) => ({
      settings: { ...state.settings, customTimeframes: nextCustom },
    }));
    schedulePersist(get);
    return true;
  },

  removeCustomTimeframe: (timeframe) => {
    set((state) => {
      const nextCustom = (state.settings.customTimeframes ?? []).filter(
        (item) => item !== timeframe,
      );
      const nextFavorites = state.settings.favoriteTimeframes.filter(
        (item) => item !== timeframe,
      );
      return {
        settings: {
          ...state.settings,
          customTimeframes: nextCustom,
          favoriteTimeframes: nextFavorites.length > 0 ? nextFavorites : ['1d'],
        },
      };
    });
    schedulePersist(get);
  },

  toggleFavoriteChartKind: (kind) => {
    const state = get();
    const cur = state.settings.favoriteChartKinds ?? [];
    const next = cur.includes(kind)
      ? cur.filter((k) => k !== kind)
      : (['candle', 'ohlc', 'line', 'area'] as const).filter((k) => k === kind || cur.includes(k));
    set({ settings: { ...state.settings, favoriteChartKinds: next } });
  },

  toggleFavoriteTimeframe: (timeframe) => {
    const state = get();
    const cur = state.settings.favoriteTimeframes;
    if (cur.includes(timeframe)) {
      if (cur.length <= 1) return;
      set({
        settings: {
          ...state.settings,
          favoriteTimeframes: cur.filter((item) => item !== timeframe),
        },
      });
    } else {
      const allowed = new Set(getAllTimeframes(state.settings.customTimeframes));
      if (!allowed.has(timeframe)) return;
      const nextFavorites = Array.from(new Set([...cur, timeframe])).sort(
        compareTimeframes,
      );
      set({
        settings: {
          ...state.settings,
          favoriteTimeframes: nextFavorites,
        },
      });
    }
    schedulePersist(get);
  },

  setSlotChartType: (slotId, chartType) => {
    set((state) =>
      updateActiveTabSlot(state, slotId, (slot) => ({ ...slot, chartType, intraday: false })),
    );
    schedulePersist(get);
  },

  setSlotAreaSessionFilter: (slotId, filter) => {
    set((state) =>
      updateActiveTabSlot(state, slotId, (slot) => ({
        ...slot,
        areaSessionFilter: filter,
      })),
    );
    schedulePersist(get);
  },

  setSlotIntraday: (slotId, intraday, filter) => {
    set((state) =>
      updateActiveTabSlot(state, slotId, (slot) => ({
        ...slot,
        intraday,
        ...(filter ? { areaSessionFilter: filter } : {}),
      })),
    );
    schedulePersist(get);
  },


  setSlotYAxisMode: (slotId, mode) => {
    set((state) =>
      updateActiveTabSlot(state, slotId, (slot) => ({ ...slot, yAxisMode: mode })),
    );
    schedulePersist(get);
  },

  addBuiltinIndicator: (slotId, name) => {
    const meta = BUILTIN_INDICATORS.find((b) => b.name === name);
    if (!meta) return;
    const instance: IndicatorInstance = {
      instanceId: makeInstanceId('bi'),
      kind: 'builtin',
      name: meta.name,
      title: meta.title,
      paneType: meta.paneType,
      params: builtinArrayToParamsRecord(meta.defaultParams),
      dynamicPeriods: meta.variablePeriods ? [...meta.defaultParams] : undefined,
      lineStyles: meta.variablePeriods
        ? resolveIndicatorLineStyles(meta.defaultParams.length)
        : meta.lineLabels?.length
          ? resolveIndicatorLineStyles(meta.lineLabels.length)
          : undefined,
      visible: true,
    };
    set((state) =>
      applyIndicatorMutation(state, slotId, (indicators) => [
        ...indicators,
        instance,
      ]),
    );
    schedulePersist(get);
  },

  addFundamentalIndicator: (slotId, name) => {
    const meta = getFundamentalMeta(name);
    if (!meta) return;
    const instance: IndicatorInstance = {
      instanceId: makeInstanceId('fn'),
      kind: 'fundamental',
      name: meta.name,
      title: meta.title,
      paneType: 'sub',
      params: {
        periodMode: meta.defaultPeriodMode,
        displayStyle: meta.defaultDisplayStyle,
      },
      lineStyles: [
        {
          color: meta.defaultColor,
          size: 1.5,
          style: 'solid',
        },
      ],
      visible: true,
    };
    set((state) =>
      applyIndicatorMutation(state, slotId, (indicators) => [
        ...indicators,
        instance,
      ]),
    );
    schedulePersist(get);
  },

  addCustomIndicator: (slotId, scriptId) => {
    const script = get().scripts.find((s) => s.id === scriptId);
    if (!script) return;
    const probe = probeScript(script.code, script.language);
    const params: Record<string, number | string | boolean> = {};
    if (probe.ok) {
      for (const inp of probe.inputs) {
        params[inp.name] = inp.defaultValue;
      }
    }
    const instance: IndicatorInstance = {
      instanceId: makeInstanceId('cs'),
      kind: 'custom',
      name: script.name,
      title: script.name,
      paneType: script.paneType,
      params,
      visible: true,
      scriptId: script.id,
    };
    set((state) =>
      applyIndicatorMutation(state, slotId, (indicators) => [
        ...indicators,
        instance,
      ]),
    );
    schedulePersist(get);
  },

  toggleFavoriteIndicator: (favKey) => {
    const clean = favKey.trim();
    if (!clean) return;
    set((state) => {
      const cur = state.settings.favoriteIndicators ?? [];
      const exists = cur.includes(clean);
      const next = exists ? cur.filter((k) => k !== clean) : [...cur, clean];
      return {
        settings: {
          ...state.settings,
          favoriteIndicators: next,
        },
      };
    });
    schedulePersist(get);
  },

  toggleFavoriteDrawingTool: (toolName) => {
    if (!toolName) return;
    set((state) => {
      const cur = state.settings.favoriteDrawingTools ?? [];
      const exists = cur.includes(toolName);
      return {
        settings: {
          ...state.settings,
          favoriteDrawingTools: exists ? cur.filter((k) => k !== toolName) : [...cur, toolName],
        },
      };
    });
    schedulePersist(get);
  },


  removeIndicator: (slotId, instanceId) => {
    set((state) =>
      applyIndicatorMutation(state, slotId, (indicators) =>
        removeIndicatorFromList(indicators, instanceId, state.settings.volumeDisplayMode),
      ),
    );
    schedulePersist(get);
  },

  reorderIndicator: (slotId, instanceId, move, timeframe) => {
    set((state) =>
      applyIndicatorMutation(state, slotId, (indicators) =>
        reorderIndicator(indicators, instanceId, move, {
          volumeDisplayMode: state.settings.volumeDisplayMode,
          timeframe,
        }),
      ),
    );
    schedulePersist(get);
  },

  moveIndicatorPane: (slotId, instanceId, target, timeframe) => {
    set((state) =>
      applyIndicatorMutation(state, slotId, (indicators) =>
        moveIndicatorToPane(indicators, instanceId, target, {
          volumeDisplayMode: state.settings.volumeDisplayMode,
          timeframe,
        }),
      ),
    );
    schedulePersist(get);
  },

  duplicateIndicator: (slotId, instanceId) => {
    set((state) =>
      applyIndicatorMutation(state, slotId, (indicators) => {
        const src = indicators.find((ind) => ind.instanceId === instanceId);
        if (!src) return indicators;
        const prefix = src.kind === 'builtin' ? 'bi' : src.kind === 'fundamental' ? 'fn' : 'cs';
        return duplicateIndicator(indicators, instanceId, makeInstanceId(prefix));
      }),
    );
    schedulePersist(get);
  },

  toggleIndicatorVisibility: (slotId, instanceId) => {
    set((state) =>
      applyIndicatorMutation(state, slotId, (indicators) =>
        indicators.map((ind) =>
          ind.instanceId === instanceId ? { ...ind, visible: !ind.visible } : ind,
        ),
      ),
    );
    schedulePersist(get);
  },

  updateIndicatorParams: (slotId, instanceId, params) => {
    set((state) =>
      applyIndicatorMutation(state, slotId, (indicators) =>
        indicators.map((ind) =>
          ind.instanceId === instanceId ? { ...ind, params } : ind,
        ),
      ),
    );
    schedulePersist(get);
  },

  updateIndicatorConfig: (slotId, instanceId, patch) => {
    set((state) =>
      applyIndicatorMutation(state, slotId, (indicators) =>
        indicators.map((ind) => {
          if (ind.instanceId !== instanceId) return ind;
          const next: IndicatorInstance = {
            ...ind,
            ...(patch.params !== undefined ? { params: patch.params } : {}),
            ...(patch.dynamicPeriods !== undefined
              ? { dynamicPeriods: patch.dynamicPeriods }
              : {}),
            ...(patch.lineStyles !== undefined
              ? { lineStyles: patch.lineStyles }
              : {}),
          };
          if (patch.visibility !== undefined) {
            const cleanVis =
              patch.visibility === null
                ? undefined
                : sanitizeIndicatorVisibility(patch.visibility);
            if (cleanVis) {
              next.visibility = cleanVis;
            } else {
              delete next.visibility;
            }
          }
          return next;
        }),
      ),
    );
    schedulePersist(get);
  },

  updateIndicatorPaneHeights: (slotId, heights, containerHeight) => {
    if (!Number.isFinite(containerHeight) || containerHeight <= 0) return;
    const curState = get();
    const activeTab =
      curState.tabs.find((t) => t.id === curState.activeTabId) ?? curState.tabs[0];
    const targetSlot = activeTab?.slots.find((s) => s.slotId === slotId);
    if (!targetSlot) return;

    const next = (ind: IndicatorInstance) => {
      if (ind.paneType !== 'sub' || ind.paneCollapsed) return null;
      const h = sanitizePaneHeight(heights[ind.instanceId]);
      const ratio = h !== undefined ? sanitizePaneRatio(h / containerHeight) : undefined;
      return h !== undefined && ratio !== undefined ? { h, ratio } : null;
    };
    const changed = targetSlot.indicators.some((ind) => {
      const n = next(ind);
      return n !== null && (n.h !== ind.paneHeight || n.ratio !== ind.paneRatio);
    });
    if (!changed) return;

    set((state) =>
      applyIndicatorMutation(state, slotId, (indicators) =>
        indicators.map((ind) => {
          const n = next(ind);
          return n ? { ...ind, paneHeight: n.h, paneRatio: n.ratio } : ind;
        }),
      ),
    );
    schedulePersist(get);
  },

  toggleIndicatorPaneCollapsed: (slotId, instanceId) => {
    set((state) =>
      applyIndicatorMutation(state, slotId, (indicators) =>
        indicators.map((ind) =>
          ind.instanceId === instanceId
            ? {
                ...ind,
                paneCollapsed: ind.paneCollapsed ? undefined : true,
              }
            : ind,
        ),
      ),
    );
    schedulePersist(get);
  },

  setActiveScriptId: (id) => set({ activeScriptId: id }),

  createScript: (paneType = 'overlay') => {
    const id = makeInstanceId('script');
    const count = get().scripts.length + 1;
    const newScript: CustomScript = {
      id,
      name: `自定义指标 ${count}`,
      paneType,
      language: 'pine',
      updatedAt: Date.now(),
      code:
        paneType === 'overlay'
          ? `//@version=5\nindicator("自定义指标 ${count}", overlay=true)\nlength = input.int(20, "均线周期", minval=1)\nmaLine = ta.ema(close, length)\nplot(maLine, title="EMA", color=#2962ff, linewidth=2)\n`
          : `//@version=5\nindicator("自定义指标 ${count}", overlay=false)\nlength = input.int(14, "周期", minval=1)\nval = ta.rsi(close, length)\nplot(val, title="RSI", color=#ab47bc, linewidth=2)\nhline(70, color=#ef5350)\nhline(30, color=#26a69a)\n`,
    };
    set((state) => ({
      scripts: [newScript, ...state.scripts],
      activeScriptId: id,
      editorOpen: true,
    }));
    schedulePersist(get);
    return id;
  },

  saveScript: (script) => {
    const updated: CustomScript = { ...script, updatedAt: Date.now() };
    // An indicator moved to another pane from its menu stays there, unless the
    // script's own pane type changes.
    const prevPaneType = get().scripts.find((s) => s.id === updated.id)?.paneType;
    const paneTypeChanged = prevPaneType !== updated.paneType;
    const patchScriptIndicator = (ind: IndicatorInstance): IndicatorInstance => {
      if (ind.scriptId !== updated.id) return ind;
      const next: IndicatorInstance = {
        ...ind,
        name: updated.name,
        title: updated.name,
        paneType: paneTypeChanged ? updated.paneType : ind.paneType,
      };
      if (next.paneType === 'overlay') {
        delete next.paneHeight;
        delete next.paneRatio;
        delete next.paneCollapsed;
        delete next.mergedInto;
      }
      return next;
    };
    set((state) => {
      const nextShared = (state.sharedIndicators ?? []).map(patchScriptIndicator);
      const rawTabs = state.tabs.map((tab) => ({
        ...tab,
        slots: tab.slots.map((slot) => ({
          ...slot,
          indicators: slot.indicators.map(patchScriptIndicator),
        })),
      }));
      const nextTabs = syncIndicatorsToTabs(rawTabs, nextShared);
      return {
        scripts: state.scripts.map((s) => (s.id === updated.id ? updated : s)),
        sharedIndicators: nextShared,
        ...syncActiveTabState(nextTabs, state.activeTabId),
        scriptRevision: state.scriptRevision + 1,
      };
    });
    schedulePersist(get);
  },

  deleteScript: (id) => {
    set((state) => {
      const remaining = state.scripts.filter((s) => s.id !== id);
      const nextActive =
        state.activeScriptId === id ? (remaining[0]?.id ?? '') : state.activeScriptId;
      const nextShared = (state.sharedIndicators ?? []).filter(
        (ind) => ind.scriptId !== id,
      );
      const rawTabs = state.tabs.map((tab) => ({
        ...tab,
        slots: tab.slots.map((slot) => ({
          ...slot,
          indicators: slot.indicators.filter((ind) => ind.scriptId !== id),
        })),
      }));
      const nextTabs = syncIndicatorsToTabs(rawTabs, nextShared);
      const favKey = `custom:${id}`;
      const curFavs = state.settings.favoriteIndicators ?? [];
      const nextSettings = curFavs.includes(favKey)
        ? {
            ...state.settings,
            favoriteIndicators: curFavs.filter((k) => k !== favKey),
          }
        : state.settings;
      return {
        scripts: remaining,
        activeScriptId: nextActive,
        sharedIndicators: nextShared,
        settings: nextSettings,
        ...syncActiveTabState(nextTabs, state.activeTabId),
        scriptRevision: state.scriptRevision + 1,
      };
    });
    schedulePersist(get);
  },

  importScripts: (imported) => {
    set((state) => {
      const map = new Map<string, CustomScript>();
      for (const s of state.scripts) map.set(s.id, s);
      for (const s of imported) map.set(s.id, s);
      const next = Array.from(map.values());
      return {
        scripts: next,
        activeScriptId: imported[0]?.id ?? state.activeScriptId,
        scriptRevision: state.scriptRevision + 1,
      };
    });
    schedulePersist(get);
  },

  addToWatchlist: (instrument, targetFolderId) => {
    set((state) =>
      updateActiveCollection(state, (col) =>
        addInstrumentToCollection(col, instrument, targetFolderId),
      ),
    );
    schedulePersist(get);
    void get().refreshQuotes();
  },

  removeFromWatchlist: (id) => {
    set((state) => {
      const updated = updateActiveCollection(state, (col) =>
        removeInstrumentFromCollection(col, id),
      );
      const usedElsewhere = updated.watchlists.some((col) =>
        col.instruments.some((w) => w.id === id),
      );
      if (!usedElsewhere && state.watchlistMeta[id]) {
        const nextMeta = { ...state.watchlistMeta };
        delete nextMeta[id];
        return { ...updated, watchlistMeta: nextMeta };
      }
      return updated;
    });
    schedulePersist(get);
  },

  toggleWatchlist: (instrument) => {
    const exists = get().watchlist.some((w) => w.id === instrument.id);
    if (exists) {
      get().removeFromWatchlist(instrument.id);
    } else {
      get().addToWatchlist(instrument);
    }
  },

  updateWatchlistMeta: (id, patch) => {
    set((state) => {
      const prev = state.watchlistMeta[id] ?? {};
      const merged: WatchlistItemMeta = { ...prev, ...patch };
      if (!merged.pinned) delete merged.pinned;
      if (!merged.flag) delete merged.flag;
      if (!merged.group) delete merged.group;
      if (!merged.note) delete merged.note;
      if (merged.customPrecision === undefined) delete merged.customPrecision;

      const nextMap = { ...state.watchlistMeta };
      if (Object.keys(merged).length === 0) {
        delete nextMap[id];
      } else {
        nextMap[id] = merged;
      }
      return { watchlistMeta: nextMap };
    });
    schedulePersist(get);
  },

  reorderWatchlistItems: (draggedId, targetId, position, keepFolders) => {
    set((state) =>
      updateActiveCollection(state, (col) =>
        reorderInstrumentInCollection(col, draggedId, targetId, position, keepFolders),
      ),
    );
    schedulePersist(get);
  },

  setActiveWatchlist: (id) => {
    const target = get().watchlists.find((w) => w.id === id);
    if (!target) return;
    set({
      activeWatchlistId: target.id,
      watchlist: target.instruments,
    });
    schedulePersist(get);
    void get().refreshQuotes();
  },

  createWatchlist: (name, duplicateFromId) => {
    const trimmed = name.trim() || '新建自选表';
    const id = makeInstanceId('wl');
    const source = duplicateFromId
      ? get().watchlists.find((w) => w.id === duplicateFromId)
      : undefined;
    const newCollection: WatchlistCollection = source
      ? {
          id,
          name: trimmed,
          instruments: [...source.instruments],
          folders: source.folders.map((f) => ({
            ...f,
            instrumentIds: [...f.instrumentIds],
          })),
        }
      : {
          id,
          name: trimmed,
          instruments: [],
          folders: [],
        };

    set((state) => ({
      watchlists: [...state.watchlists, newCollection],
      activeWatchlistId: id,
      watchlist: newCollection.instruments,
    }));
    schedulePersist(get);
    if (newCollection.instruments.length > 0) {
      void get().refreshQuotes();
    }
    return id;
  },

  renameWatchlist: (id, newName) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    set((state) => ({
      watchlists: state.watchlists.map((w) =>
        w.id === id ? { ...w, name: trimmed } : w,
      ),
    }));
    schedulePersist(get);
  },

  deleteWatchlist: (id) => {
    set((state) => {
      if (state.watchlists.length <= 1) return state;
      const remaining = state.watchlists.filter((w) => w.id !== id);
      const nextActive =
        state.activeWatchlistId === id
          ? remaining[0]
          : remaining.find((w) => w.id === state.activeWatchlistId) ?? remaining[0];
      return {
        watchlists: remaining,
        activeWatchlistId: nextActive.id,
        watchlist: nextActive.instruments,
      };
    });
    schedulePersist(get);
    void get().refreshQuotes();
  },

  clearWatchlist: (id) => {
    set((state) => {
      const target = state.watchlists.find((w) => w.id === id);
      if (!target) return state;
      const watchlists = state.watchlists.map((w) =>
        w.id === id ? { ...w, instruments: [], folders: [] } : w,
      );
      const stillUsed = new Set(watchlists.flatMap((w) => w.instruments.map((i) => i.id)));
      const watchlistMeta = { ...state.watchlistMeta };
      for (const inst of target.instruments) {
        if (!stillUsed.has(inst.id)) delete watchlistMeta[inst.id];
      }
      return {
        watchlists,
        watchlistMeta,
        watchlist: state.activeWatchlistId === id ? [] : state.watchlist,
      };
    });
    schedulePersist(get);
  },

  importWatchlist: (name, data) => {
    const id = makeInstanceId('wl');
    const collection: WatchlistCollection = {
      id,
      name: name.trim() || '导入的列表',
      instruments: [...data.instruments],
      folders: data.folders.map((f) => ({
        id: makeInstanceId('fld'),
        name: f.name,
        collapsed: false,
        instrumentIds: [...f.instrumentIds],
      })),
    };
    set((state) => ({
      watchlists: [...state.watchlists, collection],
      activeWatchlistId: id,
      watchlist: collection.instruments,
    }));
    schedulePersist(get);
    if (collection.instruments.length > 0) void get().refreshQuotes();
    return id;
  },

  addInstrumentToOtherWatchlist: (targetWatchlistId, instrument) => {
    set((state) => ({
      watchlists: state.watchlists.map((col) =>
        col.id === targetWatchlistId
          ? addInstrumentToCollection(col, instrument)
          : col,
      ),
    }));
    schedulePersist(get);
  },

  createFolder: (name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const newFolder: WatchlistFolder = {
      id: makeInstanceId('fld'),
      name: trimmed,
      collapsed: false,
      instrumentIds: [],
    };
    set((state) =>
      updateActiveCollection(state, (col) => ({
        ...col,
        folders: [...col.folders, newFolder],
      })),
    );
    schedulePersist(get);
  },

  renameFolder: (folderId, newName) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    set((state) =>
      updateActiveCollection(state, (col) => ({
        ...col,
        folders: col.folders.map((f) =>
          f.id === folderId ? { ...f, name: trimmed } : f,
        ),
      })),
    );
    schedulePersist(get);
  },

  deleteFolder: (folderId, deleteInstruments = false) => {
    set((state) =>
      updateActiveCollection(state, (col) => {
        const target = col.folders.find((f) => f.id === folderId);
        if (!target) return col;
        const removeSet = new Set(target.instrumentIds);
        return {
          ...col,
          instruments: deleteInstruments
            ? col.instruments.filter((w) => !removeSet.has(w.id))
            : col.instruments,
          folders: col.folders.filter((f) => f.id !== folderId),
        };
      }),
    );
    schedulePersist(get);
  },

  toggleFolderCollapsed: (folderId) => {
    set((state) =>
      updateActiveCollection(state, (col) => ({
        ...col,
        folders: col.folders.map((f) =>
          f.id === folderId ? { ...f, collapsed: !f.collapsed } : f,
        ),
      })),
    );
    schedulePersist(get);
  },

  moveFolder: (folderId, direction) => {
    set((state) =>
      updateActiveCollection(state, (col) =>
        moveFolderOrder(col, folderId, direction),
      ),
    );
    schedulePersist(get);
  },

  moveInstrumentFolder: (instId, targetFolderId) => {
    set((state) =>
      updateActiveCollection(state, (col) =>
        moveInstrumentToFolder(col, instId, targetFolderId),
      ),
    );
    schedulePersist(get);
  },

  addWatchlistGroup: (name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    set((state) => {
      if (state.watchlistGroups.includes(trimmed)) return state;
      return { watchlistGroups: [...state.watchlistGroups, trimmed] };
    });
    schedulePersist(get);
  },

  renameWatchlistGroup: (oldName, newName) => {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === oldName) return;
    set((state) => {
      if (state.watchlistGroups.includes(trimmed)) return state;
      const nextGroups = state.watchlistGroups.map((g) =>
        g === oldName ? trimmed : g,
      );
      const nextMeta: Record<string, WatchlistItemMeta> = {};
      for (const [id, meta] of Object.entries(state.watchlistMeta)) {
        nextMeta[id] = meta.group === oldName ? { ...meta, group: trimmed } : meta;
      }
      const oldCollapsedKey = `custom:${oldName}`;
      const newCollapsedKey = `custom:${trimmed}`;
      const nextCollapsed = (state.uiState.collapsedGroups ?? []).map((k) =>
        k === oldCollapsedKey ? newCollapsedKey : k,
      );
      return {
        watchlistGroups: nextGroups,
        watchlistMeta: nextMeta,
        uiState: { ...state.uiState, collapsedGroups: nextCollapsed },
      };
    });
    schedulePersist(get);
  },

  deleteWatchlistGroup: (name) => {
    set((state) => {
      const nextGroups = state.watchlistGroups.filter((g) => g !== name);
      const nextMeta: Record<string, WatchlistItemMeta> = {};
      for (const [id, meta] of Object.entries(state.watchlistMeta)) {
        if (meta.group === name) {
          const rest = { ...meta };
          delete rest.group;
          if (Object.keys(rest).length > 0) nextMeta[id] = rest;
        } else {
          nextMeta[id] = meta;
        }
      }
      return {
        watchlistGroups: nextGroups,
        watchlistMeta: nextMeta,
        uiState: {
          ...state.uiState,
          collapsedGroups: (state.uiState.collapsedGroups ?? []).filter(
            (k) => k !== `custom:${name}`,
          ),
        },
      };
    });
    schedulePersist(get);
  },

  refreshQuotes: async () => {
    const state = get();
    const uniqueMap = new Map<string, Instrument>();
    for (const inst of state.watchlist) {
      uniqueMap.set(inst.id, inst);
    }
    for (const tab of state.tabs) {
      const activeInst = getTabActiveSlot(tab).instrument;
      uniqueMap.set(activeInst.id, activeInst);
    }
    for (const alert of state.alerts) {
      if (isAlertLive(alert) && needsQuote(alert)) {
        uniqueMap.set(alert.instrument.id, alert.instrument);
      }
    }
    const list = Array.from(uniqueMap.values());
    if (list.length === 0 || !window.tradingAPI) return;
    try {
      const nextQuotes = await window.tradingAPI.getQuotes(list);
      set((cur) => ({
        quotes: { ...cur.quotes, ...nextQuotes },
      }));
      get().checkAlerts();
    } catch {
      // ignore transient network errors
    }
  },

  applyLiveQuote: (quote) => {
    set((state) => ({
      quotes: {
        ...state.quotes,
        [quote.id]: mergeLiveQuote(state.quotes[quote.id], quote),
      },
    }));
    if (get().alerts.some((a) => isAlertLive(a) && a.instrument.id === quote.id)) {
      get().checkAlerts();
    }
  },

  checkAlerts: () => {
    const state = get();
    // Only the main window evaluates alerts, so each fires once.
    if (state.alerts.length === 0 || !isMainWindow()) return;
    const now = Date.now();
    const fired: PriceAlert[] = [];
    let changed = false;
    const next = state.alerts.map((a) => {
      if (isBarCondition(a.condition)) return a;
      const q = state.quotes[a.instrument.id];
      if (!q) return a;
      const r = evaluateQuoteAlert(a, lastAlertPrices.get(a.instrument.id), q, now, barHitOf(a.id));
      if (r.next !== a) changed = true;
      if (r.fire) fired.push(r.next);
      return r.next;
    });
    for (const a of state.alerts) {
      const p = state.quotes[a.instrument.id]?.price;
      if (typeof p === 'number' && Number.isFinite(p) && p > 0) lastAlertPrices.set(a.instrument.id, p);
    }
    if (!changed) return;
    set({ alerts: next });
    schedulePersist(get);
    for (const a of fired) announceAlert(a, state.quotes[a.instrument.id]?.price, get, set);
  },

  pollAlerts: async (quotes) => {
    const api = window.tradingAPI;
    if (!api || !isMainWindow()) return;
    const live = get().alerts.filter(isAlertLive);
    if (quotes) {
      const insts = new Map<string, Instrument>();
      for (const a of live) if (needsQuote(a)) insts.set(a.instrument.id, a.instrument);
      if (insts.size > 0) {
        try {
          const nextQuotes = await api.getQuotes([...insts.values()]);
          set((cur) => ({ quotes: { ...cur.quotes, ...nextQuotes } }));
          get().checkAlerts();
        } catch {
          // transient network errors
        }
      }
    }
    if (closePollRunning) {
      closePollAgain = true;
      return;
    }
    const now = Date.now();
    // Series (symbol + timeframe) read by a main condition or an extra condition.
    const due = new Map<string, { instrument: Instrument; timeframe: Timeframe }>();
    for (const a of live) {
      const main = a.condition;
      for (const c of alertBarConditions(a)) {
        const key = barSeriesKey(a.instrument, c.timeframe);
        // A new close-confirm alert records its first bar right away, even if the series was just polled;
        // a new extra condition is read right away too.
        const fresh =
          c === main
            ? (c.kind === 'close' || c.confirm === 'close') && a.lastBarTime === undefined
            : !alertFilterHits.has(filterKey(a.id, c));
        if (fresh || (closeAlertNextPoll.get(key) ?? 0) <= now) due.set(key, { instrument: a.instrument, timeframe: c.timeframe });
      }
    }
    if (due.size === 0) return;
    closePollRunning = true;
    try {
      // 1. Load each due series once.
      const loaded = new Map<string, { fetched: Candle[]; closed: Candle[] }>();
      for (const [key, { instrument, timeframe }] of due) {
        const conds = get()
          .alerts.filter((a) => isAlertLive(a) && a.instrument.id === instrument.id)
          .flatMap(alertBarConditions)
          .filter((c) => c.timeframe === timeframe);
        if (conds.length === 0) continue;
        const history = conds.some((c) => c.kind !== 'close');
        const liveMode = conds.some((c) => c.kind !== 'close' && c.confirm === 'live');
        const interval = closePollIntervalMs(timeframe);
        // A little under the 15 s timer, or a tick that comes a moment early would skip a round.
        closeAlertNextPoll.set(key, now + (liveMode ? Math.min(interval, 14_000) : interval));
        let bars: Candle[];
        try {
          bars = await api.getKlines({
            instrument,
            timeframe,
            limit: history ? 600 : 40,
            fqt: get().settings.defaultFqt,
          });
        } catch {
          continue;
        }
        const fetched = [...(bars ?? [])].sort((x, y) => x.timestamp - y.timestamp);
        alertLiveFeed.seed(key, fetched);
        loaded.set(key, { fetched, closed: closedBarsOf(fetched, timeframe, Date.now(), instrument) });
      }

      // 2. Judge the alerts that read them, on the prices streamed in the meantime.
      const series = new Map<string, LoadedSeries>();
      for (const [key, { fetched, closed }] of loaded) {
        const all = alertLiveFeed.bars(key) ?? fetched;
        const settled = all[all.length - 1]?.timestamp === fetched[fetched.length - 1]?.timestamp;
        series.set(key, { all, closed, settled });
      }
      await judgeBarSeries(series, get, set);
    } finally {
      closePollRunning = false;
      if (closePollAgain) {
        closePollAgain = false;
        void get().pollAlerts(false);
      }
    }
  },

  openAlertEditor: (req) => {
    set((state) => ({ alertEditorRequest: { ...req, seq: (state.alertEditorRequest?.seq ?? 0) + 1 } }));
  },

  closeAlertEditor: () => set({ alertEditorRequest: null }),

  saveDrawingsForKey: (key, list, sourceSlotId) => {
    set((state) => {
      const prev = state.drawings[key] ?? [];
      if (JSON.stringify(prev) === JSON.stringify(list)) {
        return { drawings: { ...state.drawings, [key]: list } };
      }
      const hist = state.drawingHistory[key] ?? { past: [], future: [] };
      return {
        drawings: { ...state.drawings, [key]: list },
        // Other panes on the same symbol (any timeframe) pick up the change.
        drawingRestoreCommand: {
          seq: (state.drawingRestoreCommand?.seq ?? 0) + 1,
          keys: [key],
          skipSlotId: sourceSlotId,
        },
        drawingHistory: {
          ...state.drawingHistory,
          [key]: {
            past: [...hist.past, prev].slice(-DRAWING_HISTORY_LIMIT),
            future: [],
          },
        },
      };
    });
    schedulePersist(get);
  },

  undoDrawings: (key) => {
    const state = get();
    const hist = state.drawingHistory[key];
    if (!hist || hist.past.length === 0) return;
    const prev = hist.past[hist.past.length - 1];
    const cur = state.drawings[key] ?? [];
    set({
      drawings: { ...state.drawings, [key]: prev },
      drawingHistory: {
        ...state.drawingHistory,
        [key]: { past: hist.past.slice(0, -1), future: [...hist.future, cur] },
      },
      drawingRestoreCommand: { seq: (state.drawingRestoreCommand?.seq ?? 0) + 1, keys: [key] },
    });
    schedulePersist(get);
  },

  redoDrawings: (key) => {
    const state = get();
    const hist = state.drawingHistory[key];
    if (!hist || hist.future.length === 0) return;
    const next = hist.future[hist.future.length - 1];
    const cur = state.drawings[key] ?? [];
    set({
      drawings: { ...state.drawings, [key]: next },
      drawingHistory: {
        ...state.drawingHistory,
        [key]: { past: [...hist.past, cur], future: hist.future.slice(0, -1) },
      },
      drawingRestoreCommand: { seq: (state.drawingRestoreCommand?.seq ?? 0) + 1, keys: [key] },
    });
    schedulePersist(get);
  },

  addAlert: (draft) => {
    const alert = createAlert(makeInstanceId('alert'), draft, Date.now());
    const cur = get().quotes[draft.instrument.id]?.price;
    if (typeof cur === 'number' && Number.isFinite(cur) && cur > 0) {
      lastAlertPrices.set(draft.instrument.id, cur);
    }
    set((state) => ({ alerts: [...state.alerts, alert] }));
    schedulePersist(get);
    get().checkAlerts();
    if (alertBarConditions(alert).length > 0) void get().pollAlerts(false);
  },

  updateAlert: (id, patch) => {
    let revised: PriceAlert | null = null;
    set((state) => ({
      alerts: state.alerts.map((a) => {
        if (a.id !== id) return a;
        revised = reviseAlert(a, patch);
        return revised;
      }),
    }));
    if (!revised) return;
    schedulePersist(get);
    get().checkAlerts();
    if (alertBarConditions(revised as PriceAlert).length > 0) void get().pollAlerts(false);
  },

  removeAlert: (id) => {
    set((state) => ({ alerts: state.alerts.filter((a) => a.id !== id) }));
    schedulePersist(get);
  },

  dismissAlertToast: (id) => set((state) => ({ alertToasts: state.alertToasts.filter((t) => t.id !== id) })),

  clearAlertToasts: () => set({ alertToasts: [] }),

  reenableAlert: (entry) => {
    const now = Date.now();
    const { alerts } = get();
    const cur = alerts.find((a) => a.id === entry.alertId);
    if (cur && isAlertLive(cur, now)) return;
    // An identical alert is already on: turning this one on too would only duplicate it.
    if (alerts.some((a) => a.id !== entry.alertId && isAlertLive(a, now) && sameAlertTarget(a, entry.draft))) return;
    const base = cur ? draftOfAlert(cur) : entry.draft;
    // A passed expiry would finish it again at once.
    const draft = { ...base, expiresAt: base.expiresAt !== undefined && base.expiresAt > now ? base.expiresAt : undefined };
    if (cur) get().updateAlert(cur.id, draft);
    else get().addAlert(draft);
  },

  clearAlertHistory: () => {
    const { alerts, alertLog } = get();
    const finished = alerts.filter((a) => !isAlertLive(a));
    if (alertLog.length === 0 && finished.length === 0) return;
    set({ alertLog: [], alerts: alerts.filter((a) => isAlertLive(a)) });
    schedulePersist(get);
    get().showToast('已清空最近触发', 'info', {
      label: '撤销',
      run: () => {
        set((s) => ({
          alertLog: pruneAlertLog([...alertLog, ...s.alertLog], Date.now(), s.settings.alertLogRetentionDays),
          alerts: [...s.alerts, ...finished.filter((f) => !s.alerts.some((a) => a.id === f.id))],
          toast: null,
        }));
        schedulePersist(get);
      },
    });
  },

  markAlertLogSeen: () => {
    set({ alertLogSeenAt: Date.now() });
    schedulePersist(get);
  },

  focusChartTime: (slotId, instrumentId, timestamp, waitReload) =>
    set((state) => ({
      chartFocusCommand: { seq: (state.chartFocusCommand?.seq ?? 0) + 1, slotId, instrumentId, timestamp, waitReload },
    })),

  setReplaySlotId: (slotId) => set({ replaySlotId: slotId }),

  updateSettings: (patch) => {
    set((state) => ({
      settings: { ...state.settings, ...patch },
    }));
    if (patch.alertLogRetentionDays !== undefined) {
      const days = patch.alertLogRetentionDays;
      set((state) => ({
        alertLog: pruneAlertLog(state.alertLog, Date.now(), days),
        alerts: pruneFinishedAlerts(state.alerts, Date.now(), days),
      }));
    }
    const touchesDataSource = (Object.keys(patch) as Array<keyof AppSettings>).some((key) =>
      DATA_SOURCE_SETTING_KEYS.has(key),
    );
    if (touchesDataSource) {
      flushPersist(get);
    } else {
      schedulePersist(get);
    }
  },

  resetSettingsToDefault: () => {
    set({
      settings: {
        ...DEFAULT_SETTINGS,
        favoriteTimeframes: [...DEFAULT_SETTINGS.favoriteTimeframes],
        customTimeframes: [...DEFAULT_SETTINGS.customTimeframes],
        favoriteIndicators: [],
        favoriteDrawingTools: [],
      },
    });
    flushPersist(get);
  },

  updateUiState: (patch) => {
    set((state) => {
      const nextUi = { ...state.uiState, ...patch };
      return {
        uiState: nextUi,
        watchlistOpen: nextUi.watchlistOpen,
      };
    });
    schedulePersist(get);
  },

  toggleCollapsedGroup: (groupKey) => {
    set((state) => {
      const cur = state.uiState.collapsedGroups ?? [];
      const exists = cur.includes(groupKey);
      const nextCollapsed = exists
        ? cur.filter((k) => k !== groupKey)
        : [...cur, groupKey];
      return {
        uiState: { ...state.uiState, collapsedGroups: nextCollapsed },
      };
    });
    schedulePersist(get);
  },

  toggleFocusMode: () => {
    set((state) => ({
      uiState: { ...state.uiState, focusMode: !state.uiState.focusMode },
    }));
    schedulePersist(get);
  },

  replaceWorkspaceState: (imported) => {
    const def = createDefaultState();
    const mergedUi: PersistedUiState = {
      ...DEFAULT_UI_STATE,
      ...(imported.uiState ?? {}),
      collapsedGroups: Array.isArray(imported.uiState?.collapsedGroups)
        ? imported.uiState.collapsedGroups
        : [],
    };
    const nextScripts =
      Array.isArray(imported.scripts) && imported.scripts.length > 0
        ? imported.scripts
        : def.scripts;
    const resolvedWatchlists = resolveWatchlistsFromLoaded(imported, def);
    const mergedSettings = mergeSettings(imported.settings);
    const resolvedTabs = resolveTabsFromLoaded(imported, {
      layout: def.layout,
      slots: def.slots,
    });
    const resolvedInd = resolveSharedIndicatorsFromLoaded(
      imported,
      resolvedTabs,
      true,
    );

    set({
      ...resolvedWatchlists,
      ...resolvedTabs,
      tabs: resolvedInd.tabs,
      slots: resolvedInd.slots,
      sharedIndicators: resolvedInd.sharedIndicators,
      watchlistMeta:
        imported.watchlistMeta && typeof imported.watchlistMeta === 'object'
          ? imported.watchlistMeta
          : {},
      watchlistGroups:
        Array.isArray(imported.watchlistGroups) && imported.watchlistGroups.length > 0
          ? imported.watchlistGroups
          : [...DEFAULT_WATCHLIST_GROUPS],
      uiState: mergedUi,
      watchlistOpen: mergedUi.watchlistOpen,
      scripts: nextScripts,
      drawings:
        imported.drawings && typeof imported.drawings === 'object'
          ? mergeDrawingsAcrossTimeframes(imported.drawings)
          : {},
      settings: mergedSettings,
      activeScriptId: nextScripts[0]?.id ?? '',
      scriptRevision: get().scriptRevision + 1,
      closedTabs: [],
      editingIndicator: null,
      maximizedSlotId: null,
    });
    schedulePersist(get);
    void get().refreshQuotes();
  },

  setSearchOpen: (open) => set({ searchOpen: open }),
  setIndicatorModalOpen: (open) => set({ indicatorModalOpen: open }),
  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setUpdateCheck: (updateCheck) => set({ updateCheck }),
  setThemeLabOpen: (open) => set({ themeLabOpen: open }),
  bumpThemeLabRev: () => set((s) => ({ themeLabRev: s.themeLabRev + 1 })),
  setSettingsTab: (settingsTab) => set({ settingsTab }),
  openSettingsAt: (tab) => set({ settingsTab: tab, settingsOpen: true }),
  setEditorOpen: (open) => set({ editorOpen: open }),
  setWatchlistOpen: (open) => {
    set((state) => ({
      watchlistOpen: open,
      uiState: { ...state.uiState, watchlistOpen: open },
    }));
    schedulePersist(get);
  },
  setSidebarTab: (sidebarTab) => set({ sidebarTab }),
  setFundamentalsDrawerOpen: (fundamentalsDrawerOpen) => set({ fundamentalsDrawerOpen }),
  setFundamentalsMetric: (fundamentalsMetric) => set({ fundamentalsMetric }),
  markFundamentalsSeen: (instrumentId) =>
    set((state) => {
      const existing = state.fundamentalsById[instrumentId];
      if (!existing) return state;
      return {
        fundamentalsById: {
          ...state.fundamentalsById,
          [instrumentId]: { ...existing, seenCount: existing.seenCount + 1 },
        },
      };
    }),
  loadCompanyFundamentals: async (instrument, forceRefresh = false) => {
    const id = instrument.id;
    const current = get().fundamentalsById[id];
    if (current?.loading && !forceRefresh) return;

    if (
      !forceRefresh &&
      current?.data &&
      Date.now() - current.data.fetchedAt <
        (current.data.partial ? FUNDAMENTALS_PARTIAL_TTL_MS : FUNDAMENTALS_TTL_MS)
    ) {
      return;
    }

    if (
      !forceRefresh &&
      current?.unsupportedReason &&
      instrument.market !== 'CN_A' &&
      instrument.market !== 'HK' &&
      instrument.market !== 'US'
    ) {
      return;
    }

    set((state) => ({
      fundamentalsById: {
        ...state.fundamentalsById,
        [id]: {
          ...(state.fundamentalsById[id] ?? { seenCount: 0 }),
          loading: true,
          error: undefined,
          unsupportedReason: undefined,
        },
      },
    }));

    try {
      const result = await window.tradingAPI.getCompanyFundamentals(instrument, forceRefresh);
      set((state) => {
        const prev = state.fundamentalsById[id] ?? { seenCount: 0 };
        if ('unsupported' in result && result.unsupported) {
          return {
            fundamentalsById: {
              ...state.fundamentalsById,
              [id]: {
                ...prev,
                loading: false,
                unsupportedReason: result.reason,
                error: undefined,
              },
            },
          };
        }
        return {
          fundamentalsById: {
            ...state.fundamentalsById,
            [id]: {
              ...prev,
              data: result as CompanyFundamentals,
              loading: false,
              unsupportedReason: undefined,
              error: undefined,
            },
          },
        };
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '基本面数据获取失败';
      set((state) => {
        const prev = state.fundamentalsById[id] ?? { seenCount: 0 };
        return {
          fundamentalsById: {
            ...state.fundamentalsById,
            [id]: {
              ...prev,
              loading: false,
              error: message,
            },
          },
        };
      });
    }
  },
  setEditingIndicator: (target) => set({ editingIndicator: target }),

  setActiveDrawingTool: (tool) =>
    set((state) => ({
      activeDrawingTool: tool,
      drawingsVisible: tool !== null ? true : state.drawingsVisible,
    })),
  setMagnetMode: (mode) => set({ magnetMode: mode }),
  cycleMagnetMode: () =>
    set((state) => {
      const next =
        state.magnetMode === 'normal'
          ? 'weak_magnet'
          : state.magnetMode === 'weak_magnet'
            ? 'strong_magnet'
            : 'normal';
      return { magnetMode: next };
    }),
  toggleStayInDrawingMode: () =>
    set((state) => ({ stayInDrawingMode: !state.stayInDrawingMode })),
  toggleDrawingsLocked: () =>
    set((state) => ({ drawingsLocked: !state.drawingsLocked })),
  toggleDrawingsVisible: () =>
    set((state) => ({ drawingsVisible: !state.drawingsVisible })),
  dispatchDrawingCommand: (slotId, action) =>
    set((state) => ({
      drawingCommand: {
        seq: (state.drawingCommand?.seq ?? 0) + 1,
        slotId,
        action,
      },
    })),
  dispatchRangePreset: (slotId, bars, months) =>
    set((state) => ({
      rangePresetCommand: {
        seq: (state.rangePresetCommand?.seq ?? 0) + 1,
        slotId,
        bars,
        months,
      },
    })),
  setSlotYAxisAuto: (slotId, auto) =>
    set((state) => {
      const current = state.yAxisAutoBySlot[slotId] ?? true;
      if (current === auto) return state;
      return {
        yAxisAutoBySlot: { ...state.yAxisAutoBySlot, [slotId]: auto },
      };
    }),
  dispatchResetYAxis: (slotId) =>
    set((state) => ({
      yAxisResetCommand: {
        seq: (state.yAxisResetCommand?.seq ?? 0) + 1,
        slotId,
      },
    })),
  dispatchScreenshot: (slotId) =>
    set((state) => ({
      screenshotCommand: {
        seq: (state.screenshotCommand?.seq ?? 0) + 1,
        slotId,
      },
    })),
  showToast: (text, tone = 'info', action) => {
    const id = ++toastSeq;
    set({ toast: { id, text, tone, action } });
    setTimeout(
      () => {
        if (get().toast?.id === id) {
          set({ toast: null });
        }
      },
      action ? 5000 : 2600,
    );
  },
}));

/** Drawings belong to the symbol: one set shows on every timeframe. */
export function getDrawingKey(slot: ChartSlotState): string {
  return slot.instrument.id;
}

export function flushPendingPersist(): void {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!useAppStore.getState().initialized) return;
  const persisted = buildSavePayload(useAppStore.getState());
  if (window.tradingAPI?.saveStateSync) {
    window.tradingAPI.saveStateSync(persisted);
  } else {
    void window.tradingAPI?.saveState(persisted);
  }
}
