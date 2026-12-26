export type MarketCategory =
  | 'CN_A'
  | 'HK'
  | 'US'
  | 'FUTURES'
  | 'FOREX'
  | 'CRYPTO'
  | 'INDEX'
  | 'LOCAL';

export type BuiltinTimeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1d' | '1w' | '1M';

export type TimeframeUnit = 'm' | 'h' | 'd' | 'w' | 'M';

export type Timeframe = `${number}${TimeframeUnit}`;

export type CryptoChangeBasis = 'utc0' | 'rolling24h';

export type DataSourceId = 'eastmoney' | 'binance' | 'gate' | 'mt5' | 'local';

export interface Instrument {
  id: string;
  symbol: string;
  name: string;
  market: MarketCategory;
  source: DataSourceId;
  secid?: string;
  exchange?: string;
  pricePrecision?: number;
  volumePrecision?: number;
}

export interface Candle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  turnover?: number;
  [key: string]: unknown;
}

export type QuoteSource =
  | 'futu'
  | 'mt5'
  | 'eastmoney'
  | 'tencent'
  | 'sina'
  | 'binance'
  | 'gate'
  | 'local';

export type ExtendedSessionKind = 'pre' | 'post' | 'overnight';

export interface ExtendedHoursQuote {
  /** Which extended session produced this price: 盘前 / 盘后 / 夜盘. */
  session: ExtendedSessionKind;
  price: number;
  /** Change relative to regular-session close price. */
  change: number;
  changePercent: number;
  volume?: number;
  updatedAt?: number;
}

export interface Quote {
  id: string;
  symbol: string;
  name: string;
  price: number;
  prevClose: number;
  change: number;
  changePercent: number;
  high?: number;
  low?: number;
  open?: number;
  volume?: number;
  updatedAt: number;
  /** Which upstream data provider supplied this quote. */
  quoteSource?: QuoteSource;
  /**
   * True when the quote is derived from a streaming K-line bar rather than a
   * real daily snapshot: only `price` is authoritative, prevClose/open/high/low
   * describe the current bar and must not overwrite the daily quote.
   */
  priceOnly?: boolean;
  /**
   * Set on streaming `priceOnly` ticks emitted during US extended hours so
   * `mergeLiveQuote` updates `extendedQuote` without overwriting the regular-session price.
   */
  extendedSession?: ExtendedSessionKind;
  /**
   * Extended-hours quote for US stocks (盘前 / 盘后 / 夜盘), strictly separated
   * from the main regular-session `price` / `change` / `changePercent`.
   */
  extendedQuote?: ExtendedHoursQuote;
}

export type LayoutMode = '1' | '2h' | '2v' | '4';

export type CandleChartType =
  | 'candle_solid'
  | 'candle_up_stroke'
  | 'candle_stroke'
  | 'ohlc'
  | 'line'
  | 'area';

/** How K-line charts draw their bodies (a setting, not a chart type). */
export type CandleStyle = 'candle_solid' | 'candle_up_stroke' | 'candle_stroke';

/** The chart types the user picks between; every candle style is one kind. */
export type ChartKind = 'candle' | 'ohlc' | 'line' | 'area';

export function isCandleStyle(t: CandleChartType): t is CandleStyle {
  return t === 'candle_solid' || t === 'candle_up_stroke' || t === 'candle_stroke';
}

export function chartKindOf(t: CandleChartType): ChartKind {
  return isCandleStyle(t) ? 'candle' : t;
}

export type UsSessionFilter = 'all' | 'pre' | 'regular' | 'post' | 'overnight';

export interface IndicatorLineStyleConfig {
  color: string;
  size: number;
  style: 'solid' | 'dashed';
}

export interface IndicatorTimeframeRange {
  enabled: boolean;
  min: number;
  max: number;
}

export type IndicatorVisibility = Partial<Record<TimeframeUnit, IndicatorTimeframeRange>>;

export interface IndicatorInstance {
  instanceId: string;
  kind: 'builtin' | 'custom' | 'fundamental';
  name: string;
  title: string;
  paneType: 'overlay' | 'sub';
  paneId?: string;
  /** Sub-pane height in px as last laid out; read only when `paneRatio` is missing (older saves). */
  paneHeight?: number;
  /** Sub-pane height as a share of the chart's height, so it scales with split views. */
  paneRatio?: number;
  paneCollapsed?: boolean;
  /** A sub-pane indicator drawn in another indicator's pane: that indicator's instanceId. */
  mergedInto?: string;
  params: Record<string, number | string | boolean>;
  dynamicPeriods?: number[];
  lineStyles?: IndicatorLineStyleConfig[];
  visibility?: IndicatorVisibility;
  visible: boolean;
  scriptId?: string;
}

export type ScriptLanguage = 'js' | 'pine';

export interface CustomScript {
  id: string;
  name: string;
  paneType: 'overlay' | 'sub';
  language?: ScriptLanguage;
  code: string;
  updatedAt: number;
}

export interface SecurityKlineRequest {
  symbol: string;
  timeframe: Timeframe;
  limit?: number;
  currentInstrument?: Pick<Instrument, 'id' | 'symbol' | 'market' | 'source' | 'secid' | 'exchange'>;
}

export interface SavedDrawing {
  id: string;
  name: string;
  points: Array<{ timestamp?: number; value?: number }>;
  styles?: Record<string, unknown>;
  extendData?: unknown;
  /** Locked on its own; "lock all drawings" is separate and never saved here. */
  lock?: boolean;
}

export type YAxisScaleMode = 'normal' | 'logarithm' | 'percentage';

export type VolumeDisplayMode = 'sub' | 'overlay';

export type ThemeMode = 'dark' | 'light' | 'system';


export type UiDensity = 'comfortable' | 'compact';

export type ColorScheme = 'cn' | 'intl' | 'colorblind';

export type TimezoneId = 'Asia/Shanghai' | 'America/New_York' | 'UTC';

export type WatchlistFlag = 'red' | 'orange' | 'yellow' | 'green' | 'blue';

/** How the watchlist body is grouped: flat, by the user's folders, or by market. */
export type WatchlistGrouping = 'none' | 'custom' | 'market';

export type WatchlistColumnKey = 'price' | 'change' | 'pct' | 'volume' | 'extended';

export type WatchlistSortKey = 'custom' | 'symbol' | 'price' | 'changePercent';

export type WatchlistSortDir = 'asc' | 'desc';

export type WatchlistLabelMode = 'smart' | 'name' | 'symbol';

export interface WatchlistItemMeta {
  pinned?: boolean;
  flag?: WatchlistFlag;
  group?: string;
  note?: string;
  customPrecision?: number;
}

export interface WatchlistFolder {
  id: string;
  name: string;
  collapsed?: boolean;
  marketHint?: MarketCategory;
  instrumentIds: string[];
}

export interface WatchlistCollection {
  id: string;
  name: string;
  instruments: Instrument[];
  folders: WatchlistFolder[];
}

export interface PersistedUiState {
  watchlistOpen: boolean;
  watchlistWidth: number;
  watchlistTabsCollapsed?: boolean;
  watchlistDetailsCollapsed: boolean;
  /** Optional custom height (px) for the bottom symbol details panel; undefined = auto fit. */
  watchlistDetailsHeight?: number;
  watchlistGrouping?: WatchlistGrouping;
  watchlistLabelMode?: WatchlistLabelMode;
  /** Numeric columns shown in the watchlist, in display order. */
  watchlistColumns?: WatchlistColumnKey[];
  /** Legacy (pre-watchlistColumns): whether the 涨跌 column was on. */
  watchlistShowChange?: boolean;
  watchlistShowLogo?: boolean;
  collapsedGroups?: string[];
  indicatorsCollapsed?: boolean;
  focusMode: boolean;
}

export interface AppSettings {
  theme: ThemeMode;
  density: UiDensity;
  uiScale: 90 | 100 | 110;
  colorScheme: ColorScheme;
  showGridHorizontal: boolean;
  showGridVertical: boolean;
  gridLineStyle: 'solid' | 'dashed';
  showLastPriceLine: boolean;
  /** Time left in the current bar, under the last-price tag on the price axis. */
  showBarCountdown?: boolean;
  showWatermark: boolean;
  /** Floating OHLC card next to the cursor (the top-left HUD already tracks the crosshair). */
  showHoverCard?: boolean;
  crosshairStyle: 'dashed' | 'solid';
  yAxisPosition: 'right' | 'left';
  rightOffsetPx: number;
  favoriteTimeframes: Timeframe[];
  /** K-line body style used by every slot whose chart kind is K线. */
  candleStyle: CandleStyle;
  /** K-line parts to draw; a hidden part is painted transparent. */
  candleShowBody?: boolean;
  candleShowBorder?: boolean;
  candleShowWick?: boolean;
  /** Chart kinds pinned to the top bar as one-click toggles. */
  favoriteChartKinds: ChartKind[];
  customTimeframes: Timeframe[];
  quoteRefreshMs: number;
  priceFlashEnabled: boolean;
  /** Days fired alerts stay in 最近触发 (and finished alerts in the list); 0 = never cleared. */
  alertLogRetentionDays: number;
  /** 公司事件标识（总开关 + 分类）。 */
  eventMarks: boolean;
  eventEarnings: boolean;
  eventSplits: boolean;
  eventNextEarnings: boolean;
  timezone: TimezoneId;
  drawingColor: string;
  drawingLineWidth: number;
  cryptoProvider: 'binance' | 'gate';
  /** 加密货币涨跌幅起算点：UTC 0 点切日，或 24 小时滚动。 */
  cryptoChangeBasis: CryptoChangeBasis;
  binanceRestUrl: string;
  binanceWsUrl: string;
  gateRestUrl: string;
  defaultFqt: 0 | 1 | 2;
  futuEnabled: boolean;
  futuHost: string;
  futuPort: number;
  futuWsKey: string;
  futuUseSsl: boolean;
  futuAutoLaunchOpenD: boolean;
  futuOpenDPath: string;
  mt5Enabled: boolean;
  mt5GatewayUrl: string;
  mt5AutoStart: boolean;
  mt5AutoLaunchTerminal: boolean;
  mt5TerminalPath: string;
  animationsEnabled?: boolean;
  /** Shade US pre-market / post-market / overnight sessions on intraday charts. */
  showUsExtendedHoursBg?: boolean;
  /** Filter US intraday charts to Regular Trading Hours (09:30–16:00 ET) only. */
  usRegularHoursOnly?: boolean;
  /** Show intraday VWAP average line on area charts. */
  areaShowVwap?: boolean;
  /** Display built-in VOL in an independent sub-pane or overlaid in the main pane background. */
  volumeDisplayMode?: VolumeDisplayMode;
  /** Starred indicator keys ('builtin:MA', 'fundamental:FUND_REVENUE', 'custom:<scriptId>'). */
  favoriteIndicators?: string[];
  /** Starred drawing tool names, in the order they were starred. */
  favoriteDrawingTools?: string[];
}

export interface ChartSlotState {
  slotId: string;
  instrument: Instrument;
  timeframe: Timeframe;
  chartType: CandleChartType;
  yAxisMode?: YAxisScaleMode;
  areaSessionFilter?: UsSessionFilter;
  /** 分时 view: one trading day at 1m, always drawn as an area; `timeframe`/`chartType` are kept for leaving it. */
  intraday?: boolean;
  indicators: IndicatorInstance[];
}

export interface WorkspaceTab {
  id: string;
  layout: LayoutMode;
  slots: ChartSlotState[];
  activeSlotId: string;
  pinned?: boolean;
}

/**
 * 价格：穿越（需上一笔报价在另一侧）、到达（已满足即触发），或相对一个通道
 * （进入 / 离开需上一笔报价在另一侧；在通道内 / 外已满足即触发）。
 */
export type AlertPriceTrigger =
  | 'crossUp'
  | 'crossDown'
  | 'cross'
  | 'gte'
  | 'lte'
  | 'enter'
  | 'exit'
  | 'inside'
  | 'outside';
/** 当日涨跌幅：涨幅 ≥ X%、跌幅 ≥ X%、任一方向 ≥ X%。 */
export type AlertChangeTrigger = 'up' | 'down' | 'either';
/** 指定周期 K 线收盘由下向上站上 / 由上向下跌破。 */
export type AlertCloseTrigger = 'above' | 'below';

/** An indicator an alert reads: a built-in (klinecharts) one or a user script. */
export interface AlertIndicatorRef {
  source: 'builtin' | 'script';
  /** Built-in indicator name (KDJ, EMA…) or the script id. */
  name: string;
  /** Built-in calc params, e.g. [9, 3, 3]. */
  calcParams?: number[];
  /** Script input overrides. */
  inputs?: Record<string, number | string | boolean>;
  /** Display name kept for text (script name at creation). */
  title?: string;
  /** Line key → display title (K, EMA20, 快线…), captured when the alert was made. */
  lineTitles?: Record<string, string>;
}

/**
 * One side of an indicator comparison: the bar close, a line of an indicator,
 * or a number. A line without `indicator` belongs to the condition's indicator.
 */
export type AlertOperand =
  | { type: 'price' }
  | { type: 'line'; line: string; indicator?: AlertIndicatorRef }
  | { type: 'value'; value: number };

/**
 * 上穿 / 下穿 / 穿越 / 大于 / 小于 / 触碰（K 线最高最低价碰到线）/
 * 进入、离开通道 / 在通道内、外 / N 根 K 线内上涨、下跌（数值或 %）.
 */
export type AlertSeriesOp =
  | 'crossUp'
  | 'crossDown'
  | 'cross'
  | 'gt'
  | 'lt'
  | 'touch'
  | 'enter'
  | 'exit'
  | 'inside'
  | 'outside'
  | 'moveUp'
  | 'moveDown'
  | 'moveUpPct'
  | 'moveDownPct';

/** When a bar-based condition is judged: on the closed bar, or live on the forming bar. */
export type AlertConfirm = 'close' | 'live';

export type AlertCondition =
  /** Channel triggers: `price` is the upper bound, `lower` the lower one. */
  | { kind: 'price'; trigger: AlertPriceTrigger; price: number; lower?: number }
  | { kind: 'change'; trigger: AlertChangeTrigger; percent: number }
  | { kind: 'close'; trigger: AlertCloseTrigger; price: number; timeframe: Timeframe }
  | {
      kind: 'indicator';
      timeframe: Timeframe;
      /** Indicator of lines that carry none (alerts made before lines named their own). */
      indicator?: AlertIndicatorRef;
      left: AlertOperand;
      op: AlertSeriesOp;
      /** Channel ops: the upper bound. Moving ops: the amount (a value). */
      right: AlertOperand;
      /** Channel ops: the lower bound. */
      lower?: AlertOperand;
      /** Moving ops: the move is measured over this many bars. */
      bars?: number;
      confirm: AlertConfirm;
    }
  | {
      kind: 'signal';
      timeframe: Timeframe;
      /** Script id; signals are its markers and alertcondition() calls. */
      scriptId: string;
      inputs?: Record<string, number | string | boolean>;
      /** Script name at creation, for text when the script is gone. */
      scriptTitle?: string;
      /** Signal title (marker text or alertCondition title). */
      signal: string;
      confirm: AlertConfirm;
    };

/** Conditions judged on K lines of a timeframe (polled), not on live quotes. */
export type BarAlertCondition = Extract<AlertCondition, { kind: 'close' | 'indicator' | 'signal' }>;

export type AlertFrequency = 'once' | 'every';

/**
 * Extra "且" conditions: full conditions that must also hold when the main one
 * fires. Quote kinds are judged on the latest quote, bar kinds on the latest bar
 * of their own timeframe.
 */
export type AlertFilter = AlertCondition;

/** How a firing is announced. */
export interface AlertNotify {
  toast: boolean;
  system: boolean;
  sound: boolean;
}

export interface PriceAlert {
  id: string;
  instrument: Instrument;
  condition: AlertCondition;
  frequency: AlertFrequency;
  /** Minimum gap between two firings of an 'every' alert. */
  cooldownMs: number;
  createdAt: number;
  /** 'once' alerts: when it fired (the alert is then finished). */
  triggeredAt?: number;
  /** Last firing, for cooldown and display. */
  lastTriggeredAt?: number;
  /** Level conditions (gte / lte / change) re-arm only after the condition stops holding. */
  armed?: boolean;
  /** Bar alerts: open time of the last closed bar already evaluated; live ones, of the bar being watched. */
  lastBarTime?: number;
  /** Live bar alerts: open time of the bar that last fired (fires at most once per bar). */
  firedBarTime?: number;
  filters?: AlertFilter[];
  /** After this time the alert no longer fires. */
  expiresAt?: number;
  /** Custom text for the toast / notification; empty means the condition text. */
  message?: string;
  notify?: AlertNotify;
}

/** Small trend picture for a fired alert: the watched series, what it was compared to, and the trigger. */
export interface AlertSpark {
  /** Drawn in the neutral line color (price or the indicator line). */
  main: Array<number | null>;
  /** Draw `main` as bars (MACD 柱, VOL). */
  bars?: boolean;
  /** The other line, drawn in the accent color (EMA20, D…). */
  ref?: Array<number | null>;
  /** A fixed level, drawn as an accent dashed line. */
  level?: number;
  /** The trigger point: index into the arrays and its value. */
  dot: { index: number; value: number } | null;
}

/** A fired alert, kept for the 警报 menu's 最近触发 list. */
export interface AlertLogEntry {
  id: string;
  alertId: string;
  instrument: Instrument;
  timeframe?: Timeframe;
  /** Custom message, or the condition text. */
  title: string;
  /** Readings at the trigger. */
  values: string;
  at: number;
  /** Open time of the bar that fired (bar alerts): the chart scrolls to it. */
  barTime?: number;
  spark?: AlertSpark;
  /** The alert as it was, so it can be re-enabled even after it was deleted. */
  draft: AlertDraft;
}

/** Fields the alert editor sets; the rest is runtime state. */
export interface AlertDraft {
  instrument: Instrument;
  condition: AlertCondition;
  frequency: AlertFrequency;
  cooldownMs: number;
  filters?: AlertFilter[];
  expiresAt?: number;
  message?: string;
  notify?: AlertNotify;
}

export interface PersistedState {
  watchlist: Instrument[];
  watchlists: WatchlistCollection[];
  activeWatchlistId: string;
  watchlistMeta: Record<string, WatchlistItemMeta>;
  watchlistGroups: string[];
  uiState: PersistedUiState;
  scripts: CustomScript[];
  drawings: Record<string, SavedDrawing[]>;
  settings: AppSettings;
  layout: LayoutMode;
  slots: ChartSlotState[];
  tabs: WorkspaceTab[];
  activeTabId: string;
  sharedIndicators?: IndicatorInstance[];
  alerts?: PriceAlert[];
  /** Fired alerts, newest first (kept 7 days). */
  alertLog?: AlertLogEntry[];
  /** When the 最近触发 list was last opened: newer entries show a dot on the toolbar button. */
  alertLogSeenAt?: number;
  /** Windows torn off the main window; the top-level tabs belong to the main window. */
  detachedWindows?: DetachedWindowState[];
}

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  isMaximized?: boolean;
}

export interface DetachedWindowState {
  id: string;
  tabs: WorkspaceTab[];
  activeTabId: string;
  bounds?: WindowBounds;
}

/** The main process asks the window under the pointer whether a dragged tab lands on its tab bar. */
export interface TabDropRequest {
  tab: WorkspaceTab;
  /** Pointer position in this window's CSS pixels. */
  x: number;
  y: number;
}

export type TabDropAnswer = 'accepted' | 'outside';

/** Where the pointer holds a dragged window, in its CSS pixels. */
export interface DragGrabOffset {
  x: number;
  y: number;
}

export interface KlineRequestParams {
  instrument: Instrument;
  timeframe: Timeframe;
  limit?: number;
  endTime?: number;
  fqt?: 0 | 1 | 2;
  regularHoursOnly?: boolean;
  sessionFilter?: UsSessionFilter;
}

export interface StockLogo {
  /** PNG as a data: URL (served from the local logo cache). */
  dataUrl: string;
  /** 'color' = standalone logo on neutral grey disc; 'dark' = light-on-transparent
   * logo needing a dark disc; 'mono' = white glyph meant for a dark disc;
   * 'coin' = round emblem or full-bleed card drawn edge to edge. */
  variant: 'color' | 'dark' | 'mono' | 'coin';
  /** Main colour of the artwork (#rrggbb); absent for black/white/grey logos. */
  brandColor?: string;
}

export interface DataSourceHealth {
  id: string;
  name: string;
  ok: boolean;
  latencyMs: number;
  detail: string;
}

export interface Mt5LaunchResult {
  ok: boolean;
  alreadyRunning: boolean;
  path: string | null;
  detail: string;
}

export interface OrderBookLevel {
  price: number;
  volume: number;
  orderCount?: number;
}

export interface TradeTick {
  id: string;
  time: number;
  timeText?: string;
  price: number;
  volume: number;
  side: 'buy' | 'sell' | 'neutral';
}

export type OrderBookSource = 'binance' | 'gate' | 'tencent' | 'sina' | 'futu' | 'mt5';

export type OrderBookDepthKind = 'l2' | 'l1_5' | 'bbo';

export interface OrderBookSnapshot {
  instrumentId: string;
  source: OrderBookSource;
  sourceLabel: string;
  transport: 'ws' | 'poll';
  depthKind: OrderBookDepthKind;
  unitLabel: string;
  bids: OrderBookLevel[]; // descending (best bid at index 0)
  asks: OrderBookLevel[]; // ascending (best ask at index 0)
  lastPrice?: number;
  prevClose?: number;
  outerVolume?: number;
  innerVolume?: number;
  trades?: TradeTick[]; // newest first, up to 50
  supportsTrades?: boolean;
  updatedAt: number;
}

export type OrderBookUpdate =
  | { subId: string; status: 'ready'; snapshot: OrderBookSnapshot }
  | { subId: string; status: 'unsupported'; reason: string; hint?: string }
  | { subId: string; status: 'error'; message: string };

/** One live market push from the main process to a page. */
export type LiveItem =
  | { channel: 'market:kline-update'; payload: { subId: string; candle: Candle } }
  | { channel: 'market:kline-reset'; payload: { subId: string } }
  | { channel: 'market:quote-update'; payload: Quote }
  | { channel: 'market:orderbook-update'; payload: OrderBookUpdate };

/** Pushes that go to a page together; it answers with `seq` once it has drawn them. */
export interface LiveBatch {
  seq: number;
  items: LiveItem[];
}

export interface SystemFontInfo {
  /** DirectWrite canonical family name (used in CSS / Canvas `font-family`). */
  family: string;
  /** Localized display name (e.g. '微软雅黑'), falls back to `family`. */
  displayName: string;
  /** True when the font carries a CJK display name or is a known CJK typeface. */
  hasCjk: boolean;
}

/** The latest GitHub release compared with the running version. */
export type UpdateCheckResult =
  | { status: 'available'; current: string; latest: string; url: string }
  | { status: 'latest'; current: string; latest: string }
  /** No release published yet. */
  | { status: 'none'; current: string }
  | { status: 'error'; current: string };

export interface TradingAPI {
  loadState: () => Promise<PersistedState>;
  /** Saves this window's tabs plus whichever shared fields it changed. */
  saveState: (state: Partial<PersistedState>) => Promise<void>;
  saveStateSync?: (state: Partial<PersistedState>) => boolean;
  /** 'main' for the main window, otherwise a detached window's id. */
  windowId?: string;
  /** Resolved initial theme passed from the main process to avoid startup flash. */
  initialTheme?: 'dark' | 'light';
  /** Opens `tab` in a new window under the cursor; false if nothing was opened. */
  detachTab?: (tab: WorkspaceTab, opts?: { atCursor?: boolean }) => Promise<boolean>;
  /**
   * A tab dragged off the tab bar: opens it in a new window that follows the
   * pointer until `endWindowDrag`. False if no window was opened.
   */
  tearOffTab?: (tab: WorkspaceTab, grab: DragGrabOffset) => Promise<boolean>;
  /** This window's only tab is dragged: the whole window follows the pointer. */
  startWindowDrag?: (tab: WorkspaceTab, grab: DragGrabOffset) => Promise<void>;
  /** Pointer released: the dragged window merges into the tab bar under it, or stays where it is. */
  endWindowDrag?: () => Promise<'merged' | 'placed' | 'none'>;
  /**
   * This window is following the pointer: it watches for the button release
   * too, since the release lands on it if the source window lost the pointer.
   */
  onWindowDragState?: (callback: (dragging: boolean) => void) => () => void;
  /** Answers whether a tab dragged from another window lands on this window's tab bar. */
  onTabDrop?: (handler: (request: TabDropRequest) => TabDropAnswer) => () => void;
  onSharedStateChanged?: (callback: (patch: Partial<PersistedState>) => void) => () => void;
  /** Windows notification for a fired alert; clicking it focuses the window and opens the symbol. */
  showAlertNotification?: (payload: { title: string; body: string; instrument: Instrument }) => Promise<void>;
  checkForUpdate?: () => Promise<UpdateCheckResult>;
  /** Opens a release page of this project in the default browser. */
  openReleasePage?: (url?: string) => Promise<void>;
  onAlertNotificationClick?: (callback: (instrument: Instrument) => void) => () => void;
  setWindowTheme: (resolvedTheme: 'dark' | 'light') => Promise<void>;
  minimizeWindow: () => Promise<void>;
  toggleMaximizeWindow: () => Promise<boolean>;
  closeWindow: () => Promise<void>;
  isWindowMaximized: () => Promise<boolean>;
  onWindowMaximizedChange: (callback: (maximized: boolean) => void) => () => void;
  exportWorkspaceJson: (state: PersistedState) => Promise<boolean>;
  importWorkspaceJson: () => Promise<Partial<PersistedState> | null>;
  exportWatchlistText: (name: string, text: string) => Promise<boolean>;
  importWatchlistText: () => Promise<{ name: string; text: string } | null>;
  saveChartScreenshot: (dataUrl: string, defaultFileName: string) => Promise<boolean>;
  searchSymbols: (query: string, market?: MarketCategory | 'ALL') => Promise<Instrument[]>;
  getKlines: (params: KlineRequestParams) => Promise<Candle[]>;
  getSecurityKlines?: (params: SecurityKlineRequest) => Promise<Candle[]>;
  getQuotes: (instruments: Instrument[]) => Promise<Record<string, Quote>>;
  subscribeKline: (
    subId: string,
    instrument: Instrument,
    timeframe: Timeframe,
    fqt?: 0 | 1 | 2,
    sessionFilter?: UsSessionFilter,
  ) => Promise<void>;
  unsubscribeKline: (subId: string) => Promise<void>;
  onKlineUpdate: (
    callback: (payload: { subId: string; candle: Candle }) => void,
  ) => () => void;
  /** The main process asks a chart to reload its whole series (provider switch, unfillable gap). */
  onKlineReset: (callback: (payload: { subId: string }) => void) => () => void;
  onQuoteUpdate: (callback: (quote: Quote) => void) => () => void;
  subscribeOrderBook: (subId: string, instrument: Instrument) => Promise<void>;
  unsubscribeOrderBook: (subId: string) => Promise<void>;
  onOrderBookUpdate: (callback: (payload: OrderBookUpdate) => void) => () => void;
  checkHealth: () => Promise<DataSourceHealth[]>;
  getStockLogo: (symbol: string, market?: MarketCategory) => Promise<StockLogo | null>;
  launchMt5Terminal: (customPath?: string) => Promise<Mt5LaunchResult>;
  pickMt5TerminalPath: () => Promise<string | null>;
  launchFutuOpenD: (customPath?: string) => Promise<Mt5LaunchResult>;
  pickFutuOpenDPath: () => Promise<string | null>;
  importLocalCsv: () => Promise<{ instrument: Instrument; count: number } | null>;
  exportScriptsJson: (scripts: CustomScript[]) => Promise<boolean>;
  importScriptFile: () => Promise<CustomScript[] | null>;
  getCompanyFundamentals: (
    instrument: Instrument,
    forceRefresh?: boolean,
  ) => Promise<CompanyFundamentalsResult>;
  getCorporateEvents: (instrument: Instrument) => Promise<CorporateEvents>;
  listSystemFonts?: () => Promise<SystemFontInfo[]>;
}

export interface FinancialPeriod {
  reportDate: string; // ISO YYYY-MM-DD
  label: string; // 「2026 Q3」「2027财年三季报」
  periodType: 'Q' | 'H' | 'FY' | 'YTD';
  revenue?: number;
  revenueYoY?: number;
  grossProfit?: number;
  grossMargin?: number;
  netProfit?: number;
  netProfitYoY?: number;
  netMargin?: number;
  eps?: number;
  /** Actual disclosure date (A 股 / 美股); not available for 港股. */
  noticeDate?: string;
}

export interface SegmentSlice {
  name: string;
  value: number;
  ratio: number;
}

export interface DividendRecord {
  exDate: string;
  payDate?: string;
  period?: string;
  /** In today's shares, as `eps` is: adjusted for later splits. */
  perShare?: number;
  currency: string;
  text: string;
}

export type FundamentalsModuleKey =
  | 'profile'
  | 'financials'
  | 'segments'
  | 'dividends'
  | 'snapshot';

export interface EarningsForecastPeriod {
  label: string;
  fiscalEnd?: string;
  granularity: 'Q' | 'FY';
  sourceTag: string;
  revenue?: number;
  revenueLow?: number;
  revenueHigh?: number;
  revenueYoY?: number;
  netProfit?: number;
  netProfitLow?: number;
  netProfitHigh?: number;
  netProfitYoY?: number;
  eps?: number;
  epsLow?: number;
  epsHigh?: number;
  analystCount?: number;
  revisionsUp?: number;
  revisionsDown?: number;
  predictType?: string;
}

export interface OutlookPeriod {
  label: string;
  reportDate: string;
  forecast: boolean;
  /** Kind of the company's own guidance, e.g. 「预增」. */
  guidance?: string;
  revenue?: number;
  netProfit?: number;
  eps?: number;
}

/**
 * Reported and forecast periods of one provider, oldest first. Providers define revenue
 * differently (banks, insurers), so these are not mixed with the statement figures.
 */
export interface EarningsOutlook {
  currency: string;
  adjustedEps: boolean;
  periods: OutlookPeriod[];
}

/** Analyst ratings, with the mean price target in the listing currency where the feed has one. */
export interface AnalystView {
  buy: number;
  hold: number;
  sell: number;
  targetMean?: number;
  targetLow?: number;
  targetHigh?: number;
}

export interface EarningsForecast {
  nextReportDate?: string;
  /** The provider's guess rather than a date the company has announced. */
  nextReportEstimated?: boolean;
  nextReportName?: string;
  daysUntilReport?: number;
  isApproaching: boolean;
  ratingText?: string;
  ratingCount?: number;
  quarterly: EarningsForecastPeriod[];
  annual: EarningsForecastPeriod[];
  outlook?: EarningsOutlook;
  provider: 'eastmoney' | 'stockanalysis';
}

export interface CompanyFundamentals {
  secucode: string;
  currency: string; // 统一成 ISO 代码：CNY/HKD/USD
  profile: {
    name: string;
    enName?: string;
    sector?: string;
    industry?: string;
    concepts?: string[];
    founded?: string;
    exchange?: string;
    chairman?: string;
    /** 公司简介 / 主营业务（一段话） */
    description?: string;
  };
  snapshot: {
    pe?: number;
    pb?: number;
    dividendYield?: number;
    marketCap?: number;
    marketCapCurrency?: string;
  };
  periods: FinancialPeriod[]; // 单季/默认按时间升序，完整历史
  cumulativePeriods?: FinancialPeriod[]; // 累计（时间升序，完整历史）
  annualPeriods?: FinancialPeriod[]; // 年度（时间升序，完整历史）
  segments: {
    reportName: string;
    regionReportName?: string;
    /** Currency of the slices where it differs from the statements (港股). */
    currency?: string;
    byProduct: SegmentSlice[];
    byRegion: SegmentSlice[];
  };
  dividends: DividendRecord[]; // 最近 5 年
  forecast?: EarningsForecast;
  analysts?: AnalystView;
  schemaVersion?: number;
  fetchedAt: number;
  /** The forecast source could not be reached, so ask again sooner. */
  partial?: boolean;
  moduleErrors?: Partial<Record<FundamentalsModuleKey, string>>;
}

export type CompanyFundamentalsResult =
  | CompanyFundamentals
  | { unsupported: true; reason: string };

/** A published earnings report, placed on its disclosure date. */
export interface EarningsEvent {
  date: string;
  reportDate: string;
  label: string;
  revenue?: number;
  revenueYoY?: number;
  netProfit?: number;
  netProfitYoY?: number;
}

/** Share-count change: split, reverse split (合股) or A 股 送转. */
export interface SplitEvent {
  date: string;
  kind: 'split' | 'reverse' | 'bonus';
  /** Shares after per share before (4 = 1 拆 4, 0.1 = 10 合 1). */
  ratio: number;
  text: string;
}

export interface CorporateEvents {
  currency: string;
  earnings: EarningsEvent[];
  splits: SplitEvent[];
  next?: { date: string; label?: string };
}
