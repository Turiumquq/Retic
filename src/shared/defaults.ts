import type {
  AppSettings,
  ChartSlotState,
  CustomScript,
  Instrument,
  MarketCategory,
  PersistedState,
  PersistedUiState,
  Timeframe,
  WatchlistCollection,
  WatchlistFlag,
  WatchlistFolder,
  WorkspaceTab,
} from './types.js';

export const MARKET_LABELS: Record<MarketCategory, string> = {
  CN_A: 'A股',
  HK: '港股',
  US: '美股',
  FUTURES: '期货',
  FOREX: '外汇',
  CRYPTO: '加密',
  INDEX: '指数',
  LOCAL: '本地',
};

export const MARKET_FOLDER_ORDER: MarketCategory[] = [
  'CN_A',
  'US',
  'HK',
  'FUTURES',
  'FOREX',
  'CRYPTO',
  'INDEX',
  'LOCAL',
];

export const TIMEFRAMES: Array<{ value: Timeframe; label: string }> = [
  { value: '1m', label: '1m' },
  { value: '5m', label: '5m' },
  { value: '15m', label: '15m' },
  { value: '30m', label: '30m' },
  { value: '1h', label: '1h' },
  { value: '4h', label: '4h' },
  { value: '1d', label: '1D' },
  { value: '1w', label: '1W' },
  { value: '1M', label: '1M' },
];

// Inter (Latin + digits) and MiSans 400/500/600 (Chinese) are bundled with the
// app; later entries only matter if a user picks another font in ThemeLab.
// Prices use the same sans with tabular figures instead of a monospace font.
const CJK_FALLBACK = "'MiSans', 'HarmonyOS Sans SC', 'Microsoft YaHei UI', 'PingFang SC', sans-serif";
export const APP_FONT_STACK = {
  sans: `'Inter Variable', ${CJK_FALLBACK}`,
  num: `'Inter Variable', ${CJK_FALLBACK}`,
  code: "'Cascadia Mono', 'JetBrains Mono', Consolas, 'Microsoft YaHei UI', monospace",
} as const;

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  density: 'comfortable',
  uiScale: 100,
  colorScheme: 'cn',
  showGridHorizontal: true,
  showGridVertical: true,
  gridLineStyle: 'solid',
  showLastPriceLine: true,
  showBarCountdown: true,
  showWatermark: true,
  showHoverCard: false,
  crosshairStyle: 'dashed',
  yAxisPosition: 'right',
  rightOffsetPx: 64,
  favoriteTimeframes: ['5m', '15m', '1h', '4h', '1d', '1w'],
  candleStyle: 'candle_solid',
  candleShowBody: true,
  candleShowBorder: true,
  candleShowWick: true,
  favoriteChartKinds: ['candle', 'line'],
  customTimeframes: [],
  quoteRefreshMs: 5000,
  priceFlashEnabled: true,
  alertLogRetentionDays: 7,
  eventMarks: true,
  eventEarnings: true,
  eventSplits: true,
  eventNextEarnings: true,
  timezone: 'Asia/Shanghai',
  drawingColor: '#2962ff',
  drawingLineWidth: 1.5,
  cryptoProvider: 'binance',
  cryptoChangeBasis: 'utc0',
  binanceRestUrl: 'https://data-api.binance.vision',
  binanceWsUrl: 'wss://data-stream.binance.vision/ws',
  gateRestUrl: 'https://api.gateio.ws',
  defaultFqt: 1,
  futuEnabled: false,
  futuHost: '127.0.0.1',
  futuPort: 33333,
  futuWsKey: '',
  futuUseSsl: false,
  futuAutoLaunchOpenD: false,
  futuOpenDPath: '',
  mt5Enabled: false,
  mt5GatewayUrl: 'http://127.0.0.1:18765',
  mt5AutoStart: true,
  mt5AutoLaunchTerminal: false,
  mt5TerminalPath: '',
  animationsEnabled: true,
  showUsExtendedHoursBg: true,
  usRegularHoursOnly: false,
  areaShowVwap: true,
  volumeDisplayMode: 'sub',
  favoriteIndicators: [],
  favoriteDrawingTools: [],
};

export const DEFAULT_WATCHLIST_GROUPS: string[] = ['持仓关注', '短线盯盘', '观察池'];

export const DEFAULT_UI_STATE: PersistedUiState = {
  watchlistOpen: true,
  watchlistWidth: 320,
  watchlistTabsCollapsed: false,
  watchlistDetailsCollapsed: false,
  watchlistGrouping: 'custom',
  watchlistLabelMode: 'smart',
  watchlistShowLogo: true,
  collapsedGroups: [],
  indicatorsCollapsed: false,
  focusMode: false,
};

export const WATCHLIST_FLAG_COLORS: Record<WatchlistFlag, { label: string; color: string }> = {
  red: { label: '红旗 · 核心持仓', color: '#f23645' },
  orange: { label: '橙旗 · 重点异动', color: '#f97316' },
  yellow: { label: '黄旗 · 短线盯盘', color: '#eab308' },
  green: { label: '绿旗 · 低吸观察', color: '#12b886' },
  blue: { label: '蓝旗 · 长线跟踪', color: '#2962ff' },
};

export const DEFAULT_WATCHLIST: Instrument[] = [
  // A股 & 国内指数
  {
    id: '1.600519',
    symbol: '600519',
    name: '贵州茅台',
    market: 'CN_A',
    source: 'eastmoney',
    secid: '1.600519',
    exchange: 'SH',
    pricePrecision: 2,
    volumePrecision: 0,
  },
  {
    id: '0.300750',
    symbol: '300750',
    name: '宁德时代',
    market: 'CN_A',
    source: 'eastmoney',
    secid: '0.300750',
    exchange: 'SZ',
    pricePrecision: 2,
    volumePrecision: 0,
  },
  {
    id: '1.000001',
    symbol: '000001',
    name: '上证指数',
    market: 'INDEX',
    source: 'eastmoney',
    secid: '1.000001',
    exchange: 'SH',
    pricePrecision: 2,
    volumePrecision: 0,
  },
  // 港股
  {
    id: '116.00700',
    symbol: '00700',
    name: '腾讯控股',
    market: 'HK',
    source: 'eastmoney',
    secid: '116.00700',
    exchange: 'HKEX',
    pricePrecision: 2,
    volumePrecision: 0,
  },
  {
    id: '100.HSI',
    symbol: 'HSI',
    name: '恒生指数',
    market: 'INDEX',
    source: 'eastmoney',
    secid: '100.HSI',
    exchange: 'HKEX',
    pricePrecision: 2,
    volumePrecision: 0,
  },
  // 美股 & 指数
  {
    id: '105.NVDA',
    symbol: 'NVDA',
    name: '英伟达',
    market: 'US',
    source: 'eastmoney',
    secid: '105.NVDA',
    exchange: 'NASDAQ',
    pricePrecision: 2,
    volumePrecision: 0,
  },
  {
    id: '105.AAPL',
    symbol: 'AAPL',
    name: '苹果',
    market: 'US',
    source: 'eastmoney',
    secid: '105.AAPL',
    exchange: 'NASDAQ',
    pricePrecision: 2,
    volumePrecision: 0,
  },
  {
    id: '100.NDX',
    symbol: 'NDX',
    name: '纳斯达克100',
    market: 'INDEX',
    source: 'eastmoney',
    secid: '100.NDX',
    exchange: 'NASDAQ',
    pricePrecision: 2,
    volumePrecision: 0,
  },
  // 国内期货
  {
    id: '113.rbm',
    symbol: 'rbm',
    name: '螺纹钢主连',
    market: 'FUTURES',
    source: 'eastmoney',
    secid: '113.rbm',
    exchange: 'SHFE',
    pricePrecision: 0,
    volumePrecision: 0,
  },
  {
    id: '113.aum',
    symbol: 'aum',
    name: '沪金主连',
    market: 'FUTURES',
    source: 'eastmoney',
    secid: '113.aum',
    exchange: 'SHFE',
    pricePrecision: 2,
    volumePrecision: 0,
  },
  // 外盘商品 & 外汇
  {
    id: '101.GC00Y',
    symbol: 'GC00Y',
    name: 'COMEX黄金',
    market: 'FUTURES',
    source: 'eastmoney',
    secid: '101.GC00Y',
    exchange: 'COMEX',
    pricePrecision: 1,
    volumePrecision: 0,
  },
  {
    id: '122.XAU',
    symbol: 'XAUUSD',
    name: '现货黄金(伦敦金)',
    market: 'FUTURES',
    source: 'eastmoney',
    secid: '122.XAU',
    exchange: 'OTC',
    pricePrecision: 2,
    volumePrecision: 0,
  },
  {
    id: '119.EURUSD',
    symbol: 'EURUSD',
    name: '欧元兑美元',
    market: 'FOREX',
    source: 'eastmoney',
    secid: '119.EURUSD',
    exchange: 'FX',
    pricePrecision: 4,
    volumePrecision: 0,
  },
  // 加密货币
  {
    id: 'BTCUSDT',
    symbol: 'BTCUSDT',
    name: 'Bitcoin / USDT',
    market: 'CRYPTO',
    source: 'binance',
    exchange: 'Binance',
    pricePrecision: 2,
    volumePrecision: 4,
  },
  {
    id: 'ETHUSDT',
    symbol: 'ETHUSDT',
    name: 'Ethereum / USDT',
    market: 'CRYPTO',
    source: 'binance',
    exchange: 'Binance',
    pricePrecision: 2,
    volumePrecision: 4,
  },
  {
    id: 'SOLUSDT',
    symbol: 'SOLUSDT',
    name: 'Solana / USDT',
    market: 'CRYPTO',
    source: 'binance',
    exchange: 'Binance',
    pricePrecision: 2,
    volumePrecision: 2,
  },
];

export const DEFAULT_SCRIPTS: CustomScript[] = [
  {
    id: 'script-ema-cross',
    name: 'EMA双均线趋势信号',
    paneType: 'overlay',
    updatedAt: 1700000001000,
    code: `// JavaScript
// 主图叠加：EMA 双均线 + 云带填充 + 金叉死叉信号
const fastLen = input('快线', 12, { min: 2, max: 200, step: 1 });
const slowLen = input('慢线', 26, { min: 3, max: 400, step: 1 });

const fast = ema(close, fastLen);
const slow = ema(close, slowLen);

plot(fast, { title: 'EMA快线', color: '#2962ff', lineWidth: 1.5 });
plot(slow, { title: 'EMA慢线', color: '#ff9800', lineWidth: 1.5 });
plotArea(fast, slow, { color: '#2962ff', opacity: 0.14 });

plotMarker(crossOver(fast, slow), {
  text: '买',
  shape: 'triangleUp',
  color: '#26a69a',
  position: 'belowBar',
});

plotMarker(crossUnder(fast, slow), {
  text: '卖',
  shape: 'triangleDown',
  color: '#ef5350',
  position: 'aboveBar',
});
`,
  },
  {
    id: 'script-boll-pro',
    name: '增强布林带通道',
    paneType: 'overlay',
    updatedAt: 1700000002000,
    code: `// JavaScript
// 主图叠加：布林带上下轨通道与阴影填充
const period = input('周期', 20, { min: 5, max: 200, step: 1 });
const mult = input('倍数', 2, { min: 0.5, max: 5, step: 0.1 });

const band = boll(close, period, mult);

plot(band.upper, { title: '上轨', color: '#ab47bc', lineWidth: 1.2, style: 'dashed' });
plot(band.mid,   { title: '中轨', color: '#ffd54f', lineWidth: 1.4 });
plot(band.lower, { title: '下轨', color: '#26c6da', lineWidth: 1.2, style: 'dashed' });
plotArea(band.upper, band.lower, { color: '#7e57c2', opacity: 0.08 });
`,
  },
  {
    id: 'script-rsi-signal',
    name: 'RSI 超买超卖策略',
    paneType: 'sub',
    updatedAt: 1700000003000,
    code: `// JavaScript
// 独立副图：RSI 强弱线 + 超买超卖参考线 + 极值标注
const period = input('周期', 14, { min: 2, max: 100, step: 1 });
const ob = input('超买', 70, { min: 50, max: 95, step: 1 });
const os = input('超卖', 30, { min: 5, max: 50, step: 1 });

const r = rsi(close, period);
const obLine = r.map(() => ob);
const osLine = r.map(() => os);

plot(r, { title: 'RSI', color: '#ab47bc', lineWidth: 1.8 });
hline(ob, { color: '#ef5350', style: 'dashed', label: '超买 ' + ob });
hline(50, { color: '#787b86', style: 'dashed' });
hline(os, { color: '#26a69a', style: 'dashed', label: '超卖 ' + os });

plotMarker(crossOver(r, osLine), {
  text: '底',
  shape: 'circle',
  color: '#26a69a',
  position: 'belowBar',
});
plotMarker(crossUnder(r, obLine), {
  text: '顶',
  shape: 'circle',
  color: '#ef5350',
  position: 'aboveBar',
});
`,
  },
  {
    id: 'script-macd-momentum',
    name: 'MACD 动量柱',
    paneType: 'sub',
    updatedAt: 1700000004000,
    code: `// JavaScript
// 独立副图：MACD DIF/DEA 与红绿动量柱
const fast = input('快线', 12, { min: 2, max: 100, step: 1 });
const slow = input('慢线', 26, { min: 3, max: 200, step: 1 });
const sig = input('信号', 9, { min: 2, max: 60, step: 1 });

const res = macd(close, fast, slow, sig);

plotHistogram(res.hist, {
  title: '柱状图',
  upColor: '#26a69a',
  downColor: '#ef5350',
  baseValue: 0,
});
plot(res.dif, { title: 'DIF', color: '#2962ff', lineWidth: 1.5 });
plot(res.dea, { title: 'DEA', color: '#ff9800', lineWidth: 1.5 });
hline(0, { color: '#4c525e', style: 'solid' });
`,
  },
  {
    id: 'script-bar-count',
    name: 'K线计数 Bar Count',
    paneType: 'overlay',
    updatedAt: 1700000005000,
    code: `// JavaScript
// 主图叠加：K线计数 —— 每个交易日从开盘第 1 根K线重新计数，每隔 N 根在K线下方标注一次
// 自动按品种所在交易所的时区和常规交易时段计数（美股按美东 09:30–16:00，盘前盘后不计数）。
const step = input('每隔几根显示', 2, { min: 1, max: 50, step: 1 });
const fontSize = input('字号', 11, { min: 8, max: 28, step: 1 });
const autoSession = input('按交易所时段(1是/0按本机日期)', 1, { min: 0, max: 1, step: 1 });
const color = '#ff9800'; // 文字颜色，可改成 '#ffffff' 等

// 各市场时段：时区、开盘时间(时*60+分)、时段长度(分钟)。可按需修改。
const SESSIONS = {
  US: { tz: 'America/New_York', start: 9 * 60 + 30, length: 390 },   // 09:30–16:00 美东
  CN_A: { tz: 'Asia/Shanghai', start: 9 * 60 + 30, length: 330 },    // 09:30–15:00
  HK: { tz: 'Asia/Hong_Kong', start: 9 * 60 + 30, length: 390 },     // 09:30–16:00
  FUTURES: { tz: 'Asia/Shanghai', start: 21 * 60, length: 1440 },    // 交易日从 21:00 夜盘开始
  FOREX: { tz: 'America/New_York', start: 17 * 60, length: 1440 },   // 外汇日从美东 17:00 开始
  CRYPTO: { tz: 'UTC', start: 0, length: 1440 },                     // 加密货币按 UTC 0 点
};
const session = autoSession >= 1 ? SESSIONS[syminfo.market] : undefined;

let fmt = null;
if (session) {
  fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: session.tz, hourCycle: 'h23',
    year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
  });
}
// 把时间戳换算成交易所当地的"墙上时间"（以 UTC 毫秒表示），没有时段配置时用本机时间
function wallClock(ts) {
  if (!fmt) {
    const d = new Date(ts);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes());
  }
  const p = {};
  for (const part of fmt.formatToParts(new Date(ts))) p[part.type] = Number(part.value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
}

const DAY = 86400000;
const start = session ? session.start : 0;
const length = session ? session.length : 1440;
const labels = new Array(len).fill(null);
let count = 0;
let prevKey = null;
for (let i = 0; i < len; i++) {
  const rel = wallClock(time[i]) - start * 60000;
  const key = Math.floor(rel / DAY);                     // 交易日编号
  const minuteInSession = (((rel % DAY) + DAY) % DAY) / 60000;
  if (minuteInSession >= length) continue;               // 盘前盘后：不计数、不标注
  count = key !== prevKey ? 1 : count + 1;
  prevKey = key;
  if (count % step === 0) labels[i] = String(count);
}

plotLabel(labels, { color, position: 'belowBar', fontSize });
`,
  },
];

export function createDefaultSlots(): ChartSlotState[] {
  const findDefault = (id: string) =>
    DEFAULT_WATCHLIST.find((item) => item.id === id) ?? DEFAULT_WATCHLIST[0];

  return [
    {
      slotId: 'slot-1',
      instrument: findDefault('1.600519'), // 贵州茅台
      timeframe: '1d',
      chartType: 'candle_solid',
      indicators: [
        {
          instanceId: 'init-ma-1',
          kind: 'builtin',
          name: 'MA',
          title: '均线 MA',
          paneType: 'overlay',
          params: { p0: 5, p1: 10, p2: 20, p3: 60 },
          visible: true,
        },
        {
          instanceId: 'init-vol-1',
          kind: 'builtin',
          name: 'VOL',
          title: '成交量 VOL',
          paneType: 'sub',
          params: { p0: 5, p1: 10, p2: 20 },
          visible: true,
        },
        {
          instanceId: 'init-macd-1',
          kind: 'builtin',
          name: 'MACD',
          title: 'MACD',
          paneType: 'sub',
          params: { p0: 12, p1: 26, p2: 9 },
          visible: true,
        },
      ],
    },
    {
      slotId: 'slot-2',
      instrument: findDefault('BTCUSDT'), // BTCUSDT
      timeframe: '1h',
      chartType: 'candle_solid',
      indicators: [
        {
          instanceId: 'init-ema-2',
          kind: 'custom',
          name: 'EMA双均线趋势信号',
          title: 'EMA双均线趋势信号',
          paneType: 'overlay',
          params: { 快线: 12, 慢线: 26 },
          visible: true,
          scriptId: 'script-ema-cross',
        },
        {
          instanceId: 'init-vol-2',
          kind: 'builtin',
          name: 'VOL',
          title: '成交量 VOL',
          paneType: 'sub',
          params: { p0: 5, p1: 10, p2: 20 },
          visible: true,
        },
      ],
    },
    {
      slotId: 'slot-3',
      instrument: findDefault('105.NVDA'), // NVDA
      timeframe: '1d',
      chartType: 'candle_solid',
      indicators: [
        {
          instanceId: 'init-boll-3',
          kind: 'builtin',
          name: 'BOLL',
          title: '布林带 BOLL',
          paneType: 'overlay',
          params: { p0: 20, p1: 2 },
          visible: true,
        },
      ],
    },
    {
      slotId: 'slot-4',
      instrument: findDefault('101.GC00Y'), // COMEX黄金
      timeframe: '1d',
      chartType: 'candle_solid',
      indicators: [
        {
          instanceId: 'init-rsi-4',
          kind: 'custom',
          name: 'RSI 超买超卖策略',
          title: 'RSI 超买超卖策略',
          paneType: 'sub',
          params: { 周期: 14, 超买: 70, 超卖: 30 },
          visible: true,
          scriptId: 'script-rsi-signal',
        },
      ],
    },
  ];
}

export function buildWatchlistFromInstruments(
  id: string,
  name: string,
  instruments: Instrument[],
): WatchlistCollection {
  const folders: WatchlistFolder[] = [];
  for (const cat of MARKET_FOLDER_ORDER) {
    const matched = instruments.filter((inst) => inst.market === cat);
    if (matched.length > 0) {
      folders.push({
        id: `fld-${cat.toLowerCase()}`,
        name: MARKET_LABELS[cat],
        collapsed: false,
        marketHint: cat,
        instrumentIds: matched.map((m) => m.id),
      });
    }
  }
  return {
    id,
    name,
    instruments: [...instruments],
    folders,
  };
}

export function createDefaultWatchlists(): WatchlistCollection[] {
  return [buildWatchlistFromInstruments('wl-default', '主自选', DEFAULT_WATCHLIST)];
}

export function createDefaultTabs(slots?: ChartSlotState[]): WorkspaceTab[] {
  const baseSlots = slots ?? createDefaultSlots();
  return [
    {
      id: 'tab-1',
      layout: '1',
      slots: baseSlots,
      activeSlotId: baseSlots[0]?.slotId ?? 'slot-1',
    },
  ];
}

export function createDefaultState(): PersistedState {
  const watchlists = createDefaultWatchlists();
  const baseSlots = createDefaultSlots();
  const sharedIndicators = baseSlots[0].indicators.map((ind) => ({
    ...ind,
    params: { ...ind.params },
    dynamicPeriods: ind.dynamicPeriods ? [...ind.dynamicPeriods] : undefined,
    lineStyles: ind.lineStyles ? ind.lineStyles.map((ls) => ({ ...ls })) : undefined,
  }));
  const slots = baseSlots.map((slot) => ({
    ...slot,
    indicators: sharedIndicators.map((ind) => ({
      ...ind,
      params: { ...ind.params },
      dynamicPeriods: ind.dynamicPeriods ? [...ind.dynamicPeriods] : undefined,
      lineStyles: ind.lineStyles ? ind.lineStyles.map((ls) => ({ ...ls })) : undefined,
    })),
  }));
  const tabs = createDefaultTabs(slots);
  return {
    watchlist: [...DEFAULT_WATCHLIST],
    watchlists,
    activeWatchlistId: watchlists[0].id,
    watchlistMeta: {},
    watchlistGroups: [...DEFAULT_WATCHLIST_GROUPS],
    uiState: { ...DEFAULT_UI_STATE, collapsedGroups: [] },
    scripts: DEFAULT_SCRIPTS,
    drawings: {},
    settings: {
      ...DEFAULT_SETTINGS,
      favoriteTimeframes: [...DEFAULT_SETTINGS.favoriteTimeframes],
      customTimeframes: [...DEFAULT_SETTINGS.customTimeframes],
    },
    layout: tabs[0].layout,
    slots,
    tabs,
    activeTabId: tabs[0].id,
    sharedIndicators,
  };
}
