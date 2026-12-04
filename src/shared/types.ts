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
  paneHeight?: number;
  paneCollapsed?: boolean;
  params: Record<string, number | string | boolean>;
  dynamicPeriods?: number[];
  lineStyles?: IndicatorLineStyleConfig[];
  visibility?: IndicatorVisibility;
  visible: boolean;
  scriptId?: string;
}

export interface CustomScript {
  id: string;
  name: string;
  paneType: 'overlay' | 'sub';
  code: string;
  updatedAt: number;
}

export interface SavedDrawing {
  id: string;
  name: string;
  points: Array<{ timestamp?: number; value?: number }>;
  styles?: Record<string, unknown>;
  extendData?: unknown;
}

export type YAxisScaleMode = 'normal' | 'logarithm' | 'percentage';

export type VolumeDisplayMode = 'sub' | 'overlay';

export type ThemeMode = 'dark' | 'light' | 'system';

export type AccentPreset = 'graphite' | 'blue' | 'amber' | 'emerald';

export type UiDensity = 'comfortable' | 'compact';

export type ColorScheme = 'cn' | 'intl' | 'colorblind';

export type TimezoneId = 'Asia/Shanghai' | 'America/New_York' | 'UTC';

export type WatchlistFlag = 'red' | 'orange' | 'yellow' | 'green' | 'blue';

export type WatchlistViewMode = 'flat' | 'grouped';

export type WatchlistGroupBy = 'market' | 'custom';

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
  watchlistViewMode?: WatchlistViewMode;
  watchlistGroupBy?: WatchlistGroupBy;
  watchlistLabelMode?: WatchlistLabelMode;
  /** Show the absolute change column (涨跌额); off by default to give names room. */
  watchlistShowChange?: boolean;
  collapsedGroups?: string[];
  indicatorsCollapsed?: boolean;
  focusMode: boolean;
}

export interface AppSettings {
  theme: ThemeMode;
  accentPreset: AccentPreset;
  density: UiDensity;
  uiScale: 90 | 100 | 110;
  colorScheme: ColorScheme;
  showGridHorizontal: boolean;
  showGridVertical: boolean;
  gridLineStyle: 'solid' | 'dashed';
  showLastPriceLine: boolean;
  showHighLowMark: boolean;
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
  /** Chart kinds pinned to the top bar as one-click toggles. */
  favoriteChartKinds: ChartKind[];
  customTimeframes: Timeframe[];
  quoteRefreshMs: number;
  priceFlashEnabled: boolean;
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
}

export interface ChartSlotState {
  slotId: string;
  instrument: Instrument;
  timeframe: Timeframe;
  chartType: CandleChartType;
  yAxisMode?: YAxisScaleMode;
  areaSessionFilter?: UsSessionFilter;
  indicators: IndicatorInstance[];
}

export interface WorkspaceTab {
  id: string;
  layout: LayoutMode;
  slots: ChartSlotState[];
  activeSlotId: string;
  pinned?: boolean;
}

export interface PriceAlert {
  id: string;
  instrument: Instrument;
  price: number;
  /** 'up': fires once the price reaches `price` from below; 'down': from above. */
  direction: 'up' | 'down';
  createdAt: number;
  triggeredAt?: number;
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
  /** 'color' = full-colour logo; 'mono' = white glyph meant for a dark disc. */
  variant: 'color' | 'mono';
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

export interface SystemFontInfo {
  /** DirectWrite canonical family name (used in CSS / Canvas `font-family`). */
  family: string;
  /** Localized display name (e.g. '微软雅黑'), falls back to `family`. */
  displayName: string;
  /** True when the font carries a CJK display name or is a known CJK typeface. */
  hasCjk: boolean;
}

export interface TradingAPI {
  loadState: () => Promise<PersistedState>;
  saveState: (state: PersistedState) => Promise<void>;
  saveStateSync?: (state: PersistedState) => boolean;
  setWindowTheme: (resolvedTheme: 'dark' | 'light') => Promise<void>;
  minimizeWindow: () => Promise<void>;
  toggleMaximizeWindow: () => Promise<boolean>;
  closeWindow: () => Promise<void>;
  isWindowMaximized: () => Promise<boolean>;
  onWindowMaximizedChange: (callback: (maximized: boolean) => void) => () => void;
  exportWorkspaceJson: (state: PersistedState) => Promise<boolean>;
  importWorkspaceJson: () => Promise<Partial<PersistedState> | null>;
  saveChartScreenshot: (dataUrl: string, defaultFileName: string) => Promise<boolean>;
  searchSymbols: (query: string, market?: MarketCategory | 'ALL') => Promise<Instrument[]>;
  getKlines: (params: KlineRequestParams) => Promise<Candle[]>;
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
  importLocalCsv: () => Promise<{ instrument: Instrument; count: number } | null>;
  exportScriptsJson: (scripts: CustomScript[]) => Promise<boolean>;
  importScriptsJson: () => Promise<CustomScript[] | null>;
  getCompanyFundamentals: (
    instrument: Instrument,
    forceRefresh?: boolean,
  ) => Promise<CompanyFundamentalsResult>;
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

export interface EarningsForecast {
  nextReportDate?: string;
  nextReportName?: string;
  daysUntilReport?: number;
  isApproaching: boolean;
  ratingText?: string;
  ratingCount?: number;
  quarterly: EarningsForecastPeriod[];
  annual: EarningsForecastPeriod[];
  provider: 'eastmoney' | 'nasdaq';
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
  periods: FinancialPeriod[]; // 单季/默认按时间升序，最多 12 期
  cumulativePeriods?: FinancialPeriod[]; // 累计（时间升序，最多 12 期）
  annualPeriods?: FinancialPeriod[]; // 年度（时间升序，最多 12 期）
  segments: {
    reportName: string;
    regionReportName?: string;
    byProduct: SegmentSlice[];
    byRegion: SegmentSlice[];
  };
  dividends: DividendRecord[]; // 最近 5 年
  forecast?: EarningsForecast;
  schemaVersion?: number;
  fetchedAt: number;
  moduleErrors?: Partial<Record<FundamentalsModuleKey, string>>;
}

export type CompanyFundamentalsResult =
  | CompanyFundamentals
  | { unsupported: true; reason: string };
