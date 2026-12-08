import type {
  Candle,
  DataSourceHealth,
  Instrument,
  MarketCategory,
  OrderBookLevel,
  OrderBookSnapshot,
  Quote,
  Timeframe,
} from '../../src/shared/types.js';

export interface Mt5Config {
  enabled: boolean;
  gatewayUrl: string;
  autoStart: boolean;
}

export interface Mt5SymbolRow {
  symbol: string;
  name: string;
  description: string;
  category: string;
  market: MarketCategory;
  path: string;
  digits: number;
  exchange: string;
}

export interface Mt5RawBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface Mt5QuoteRow {
  symbol: string;
  price: number;
  bid?: number;
  ask?: number;
  prev_close: number;
  open?: number;
  high?: number;
  low?: number;
  change: number;
  change_percent: number;
  volume?: number;
  time: number;
  digits?: number;
}

export interface Mt5OrderBookPayload {
  symbol: string;
  digits?: number;
  is_dom?: boolean;
  last?: number;
  bid?: number;
  ask?: number;
  time?: number;
  bids?: Array<{ price: number; volume: number }>;
  asks?: Array<{ price: number; volume: number }>;
}

const MT5_NATIVE_TIMEFRAMES = new Set<string>([
  '1m',
  '2m',
  '3m',
  '4m',
  '5m',
  '6m',
  '10m',
  '12m',
  '15m',
  '20m',
  '30m',
  '1h',
  '2h',
  '3h',
  '4h',
  '6h',
  '8h',
  '12h',
  '1d',
  '1w',
  '1M',
]);

const MT5_CATALOG_TTL_MS = 5 * 60 * 1000;
const MT5_FAIL_COOLDOWN_MS = 15_000;

const KNOWN_MT5_ALIASES: Record<string, string | string[]> = {
  '100.NDX': 'NAS100',
  NDX: 'NAS100',
  '100.NDX100': 'NAS100',
  NDX100: 'NAS100',
  '100.HSI': 'HK50',
  HSI: 'HK50',
  '100.SPX': 'US500',
  SPX: 'US500',
  '100.DJIA': 'US30',
  DJIA: 'US30',
  '100.N225': 'JPN225',
  N225: 'JPN225',
  // 美元指数: broker naming varies, first one present in the catalog wins
  '100.UDI': ['USIDX', 'DXY', 'USDX', 'USDIDX', 'DX'],
  '122.XAU': 'XAUUSD',
  '122.XAG': 'XAGUSD',
};

export function isMt5NativeTimeframe(tf: Timeframe): boolean {
  return MT5_NATIVE_TIMEFRAMES.has(tf);
}

export function parseMt5Bar(raw: Mt5RawBar | null | undefined): Candle | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = Number(raw.time);
  const open = Number(raw.open);
  const high = Number(raw.high);
  const low = Number(raw.low);
  const close = Number(raw.close);
  const volume = Number(raw.volume ?? 0);
  if (
    !Number.isFinite(t) ||
    t <= 0 ||
    !Number.isFinite(open) ||
    !Number.isFinite(high) ||
    !Number.isFinite(low) ||
    !Number.isFinite(close)
  ) {
    return null;
  }
  return {
    timestamp: Math.round(t * 1000),
    open,
    high,
    low,
    close,
    volume: Number.isFinite(volume) ? volume : 0,
  };
}

export function parseMt5OrderBook(
  raw: Mt5OrderBookPayload | null | undefined,
  inst: Instrument,
): OrderBookSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;

  const bids: OrderBookLevel[] = [];
  for (const row of raw.bids ?? []) {
    const price = Number(row?.price);
    const volume = Number(row?.volume ?? 0);
    if (Number.isFinite(price) && price > 0) {
      bids.push({ price, volume: Number.isFinite(volume) && volume > 0 ? volume : 0 });
    }
  }
  const asks: OrderBookLevel[] = [];
  for (const row of raw.asks ?? []) {
    const price = Number(row?.price);
    const volume = Number(row?.volume ?? 0);
    if (Number.isFinite(price) && price > 0) {
      asks.push({ price, volume: Number.isFinite(volume) && volume > 0 ? volume : 0 });
    }
  }

  bids.sort((a, b) => b.price - a.price);
  asks.sort((a, b) => a.price - b.price);

  if (bids.length === 0 && asks.length === 0) return null;

  const isDom = Boolean(raw.is_dom) && (bids.length > 1 || asks.length > 1);
  const lastPrice = Number(raw.last);
  const fallbackBid = bids[0]?.price;

  return {
    instrumentId: inst.id,
    source: 'mt5',
    sourceLabel: isDom ? 'MT5 DOM' : 'MT5 报价',
    transport: 'poll',
    depthKind: isDom ? 'l2' : 'bbo',
    unitLabel: isDom ? '手' : '',
    bids,
    asks,
    lastPrice:
      Number.isFinite(lastPrice) && lastPrice > 0
        ? lastPrice
        : fallbackBid,
    supportsTrades: false,
    updatedAt:
      typeof raw.time === 'number' && Number.isFinite(raw.time) && raw.time > 0
        ? Math.round(raw.time * 1000)
        : Date.now(),
  };
}

export function mapMt5SymbolToInstrument(row: Mt5SymbolRow): Instrument {
  const exch =
    row.exchange && row.exchange !== 'MT5' ? `MT5 · ${row.exchange}` : 'MT5';
  return {
    id: `mt5:${row.symbol}`,
    symbol: row.symbol,
    name: row.description || row.symbol,
    market: row.market,
    source: 'mt5',
    secid: row.symbol,
    exchange: exch,
    pricePrecision: Number.isFinite(row.digits) ? row.digits : 2,
    volumePrecision: 0,
  };
}

const MT5_ZH_ALIASES: Record<string, string[]> = {
  // US Stocks
  'NVDA.NAS': ['英伟达', '辉达'],
  'AAPL.NAS': ['苹果'],
  'TSLA.NAS': ['特斯拉'],
  'MSFT.NAS': ['微软'],
  'AMZN.NAS': ['亚马逊'],
  'GOOG.NAS': ['谷歌'],
  'GOOGL.NAS': ['谷歌'],
  'META.NAS': ['脸书', '元宇宙'],
  'AMD.NAS': ['超威', '超微半导体'],
  'AVGO.NAS': ['博通'],
  'NFLX.NAS': ['奈飞', '网飞'],
  'INTC.NAS': ['英特尔'],
  'QCOM.NAS': ['高通'],
  'MU.NAS': ['美光'],
  'ORCL.NYS': ['甲骨文'],
  'BABA.NYS': ['阿里巴巴', '阿里'],
  'PDD.NAS': ['拼多多'],
  'JD.NAS': ['京东'],
  'BAIDU.NAS': ['百度'],
  'BIDU.NAS': ['百度'],
  'NIO.NYS': ['蔚来'],
  'XPEV.NYS': ['小鹏'],
  'LI.NAS': ['理想'],
  'BILI.NAS': ['哔哩哔哩', 'B站'],
  'NTES.NAS': ['网易'],
  'TCOM.NAS': ['携程'],
  'TSM.NYS': ['台积电'],
  'ASML.NAS': ['阿斯麦'],
  'COIN.NAS': ['Coinbase'],
  'PLTR.NYS': ['帕兰提尔'],
  'MSTR.NAS': ['微策略'],
  // HK Stocks
  '0700.HKG': ['腾讯', '腾讯控股'],
  '9988.HKG': ['阿里港股', '阿里巴巴'],
  '3690.HKG': ['美团'],
  '1810.HKG': ['小米'],
  '1211.HKG': ['比亚迪'],
  '9618.HKG': ['京东'],
  '9999.HKG': ['网易'],
  '0941.HKG': ['中国移动'],
  '0005.HKG': ['汇丰'],
  // Commodities & Indices & Forex
  XAUUSD: ['黄金', '现货黄金', '伦敦金'],
  XAGUSD: ['白银', '现货白银'],
  XPTUSD: ['铂金'],
  XTIUSD: ['美油', '原油', 'WTI原油'],
  XBRUSD: ['布油', '布伦特原油'],
  NAS100: ['纳指', '纳斯达克', '纳斯达克100'],
  US500: ['标普', '标普500'],
  US30: ['道指', '道琼斯'],
  US2000: ['罗素2000'],
  HK50: ['恒指', '恒生指数'],
  JPN225: ['日经', '日经225'],
  GER40: ['德指', '德国DAX'],
  CHCUSD: ['富时A50', 'A50'],
  EURUSD: ['欧美', '欧元美元'],
  USDJPY: ['美日', '美元日元'],
  GBPUSD: ['镑美', '英镑美元'],
  USDCNH: ['离岸人民币', '人民币'],
};

const MT5_POPULAR_ORDER = [
  'NVDA.NAS',
  'AAPL.NAS',
  'TSLA.NAS',
  'MSFT.NAS',
  'AMZN.NAS',
  'GOOG.NAS',
  'META.NAS',
  'AMD.NAS',
  'AVGO.NAS',
  'BABA.NYS',
  'PDD.NAS',
  'TSM.NYS',
  '0700.HKG',
  '9988.HKG',
  '3690.HKG',
  '1810.HKG',
  'XAUUSD',
  'XAGUSD',
  'XTIUSD',
  'XBRUSD',
  'NAS100',
  'US500',
  'US30',
  'HK50',
  'JPN225',
  'EURUSD',
  'USDJPY',
  'GBPUSD',
  'USDCNH',
];

const MT5_POPULAR_RANK = new Map<string, number>(
  MT5_POPULAR_ORDER.map((sym, idx) => [sym, idx]),
);

function sortByPopularity(items: Mt5SymbolRow[]): Mt5SymbolRow[] {
  return [...items].sort((a, b) => {
    const ra = MT5_POPULAR_RANK.get(a.symbol) ?? Number.MAX_SAFE_INTEGER;
    const rb = MT5_POPULAR_RANK.get(b.symbol) ?? Number.MAX_SAFE_INTEGER;
    if (ra !== rb) return ra - rb;
    return a.symbol.localeCompare(b.symbol);
  });
}

export function filterAndRankMt5Symbols(
  items: Mt5SymbolRow[],
  query: string,
  market: MarketCategory | 'ALL' = 'ALL',
  limit = 40,
): Instrument[] {
  if (market === 'CRYPTO' || market === 'LOCAL' || market === 'CN_A') {
    return [];
  }

  const marketFiltered =
    market === 'ALL' ? items : items.filter((item) => item.market === market);
  if (marketFiltered.length === 0) return [];

  let q = query.trim().toLowerCase();
  if (q === 'mt5') {
    q = '';
  } else if (q.startsWith('mt5 ')) {
    q = q.slice(4).trim();
  }

  if (!q) {
    return sortByPopularity(marketFiltered).slice(0, limit).map(mapMt5SymbolToInstrument);
  }

  const exact: Mt5SymbolRow[] = [];
  const prefix: Mt5SymbolRow[] = [];
  const contains: Mt5SymbolRow[] = [];

  for (const item of marketFiltered) {
    const sym = item.symbol.toLowerCase();
    const desc = item.description.toLowerCase();
    const cat = item.category.toLowerCase();
    const baseSym = sym.split('.')[0] ?? sym;
    const aliases = MT5_ZH_ALIASES[item.symbol] ?? [];
    const aliasExact = aliases.some((a) => a.toLowerCase() === q);
    const aliasPrefix = aliases.some((a) => a.toLowerCase().startsWith(q));
    const aliasContains = aliases.some((a) => a.toLowerCase().includes(q));

    if (sym === q || baseSym === q || aliasExact) {
      exact.push(item);
    } else if (sym.startsWith(q) || desc.startsWith(q) || aliasPrefix) {
      prefix.push(item);
    } else if (
      sym.includes(q) ||
      desc.includes(q) ||
      cat.includes(q) ||
      aliasContains
    ) {
      contains.push(item);
    }
  }

  return [...sortByPopularity(exact), ...sortByPopularity(prefix), ...sortByPopularity(contains)]
    .slice(0, limit)
    .map(mapMt5SymbolToInstrument);
}

export function resolveInstrumentToMt5Symbol(
  instrument: Instrument,
  catalogSet?: Set<string>,
): string | null {
  // Hard boundary: crypto and A-shares never route through MT5
  if (
    instrument.market === 'CRYPTO' ||
    instrument.source === 'binance' ||
    instrument.source === 'gate' ||
    instrument.source === 'local' ||
    instrument.market === 'CN_A'
  ) {
    return null;
  }

  if (instrument.source === 'mt5') {
    const direct = (instrument.secid || instrument.symbol).trim();
    return direct || null;
  }

  if (!catalogSet || catalogSet.size === 0) {
    return null;
  }

  const secid = (instrument.secid || instrument.id).trim();
  const symUpper = instrument.symbol.trim().toUpperCase();

  // Do not remap domestic futures or COMEX futures to spot CFD
  if (secid.startsWith('113.') || secid === '101.GC00Y') {
    return null;
  }

  const candidates: string[] = [];

  const alias = KNOWN_MT5_ALIASES[secid] ?? KNOWN_MT5_ALIASES[symUpper];
  if (alias) {
    candidates.push(...(Array.isArray(alias) ? alias : [alias]));
  }

  if (instrument.market === 'FOREX') {
    if (symUpper) candidates.push(symUpper);
  } else if (instrument.market === 'US') {
    if (symUpper) {
      candidates.push(`${symUpper}.NAS`, `${symUpper}.NYS`, `${symUpper}.BAT`, symUpper);
    }
  } else if (instrument.market === 'HK') {
    if (/^\d+$/.test(symUpper)) {
      const stripped = String(parseInt(symUpper, 10)).padStart(4, '0');
      candidates.push(`${stripped}.HKG`);
    } else if (symUpper) {
      candidates.push(`${symUpper}.HKG`, symUpper);
    }
  } else if (instrument.market === 'INDEX' || instrument.market === 'FUTURES') {
    if (symUpper) candidates.push(symUpper);
  }

  for (const cand of candidates) {
    if (catalogSet.has(cand)) {
      return cand;
    }
  }

  return null;
}

const MT5_FALLBACK_SECIDS: Record<string, { secid: string; market: MarketCategory; symbol?: string }> = {
  XAUUSD: { secid: '122.XAU', market: 'FUTURES', symbol: 'XAUUSD' },
  XAGUSD: { secid: '122.XAG', market: 'FUTURES', symbol: 'XAGUSD' },
  NAS100: { secid: '100.NDX', market: 'INDEX', symbol: 'NDX' },
  US500: { secid: '100.SPX', market: 'INDEX', symbol: 'SPX' },
  US30: { secid: '100.DJIA', market: 'INDEX', symbol: 'DJIA' },
  HK50: { secid: '100.HSI', market: 'INDEX', symbol: 'HSI' },
  JPN225: { secid: '100.N225', market: 'INDEX', symbol: 'N225' },
  USIDX: { secid: '100.UDI', market: 'INDEX', symbol: 'UDI' },
  DXY: { secid: '100.UDI', market: 'INDEX', symbol: 'UDI' },
  USDX: { secid: '100.UDI', market: 'INDEX', symbol: 'UDI' },
  USDIDX: { secid: '100.UDI', market: 'INDEX', symbol: 'UDI' },
  DX: { secid: '100.UDI', market: 'INDEX', symbol: 'UDI' },
};

/**
 * Maps an MT5-sourced instrument (`mt5:XAUUSD`, `mt5:USDJPY`, `mt5:NAS100`,
 * `mt5:NVDA.NAS`, `mt5:0700.HKG`) onto an equivalent Eastmoney/Tencent/Sina
 * instrument while keeping `id` unchanged so charts, quotes, and order books
 * continue working seamlessly when MT5 is disabled or unavailable.
 */
export function resolveMt5InstrumentToFallback(instrument: Instrument): Instrument | null {
  if (instrument.source !== 'mt5') return null;
  const raw = (instrument.secid || instrument.symbol || '').trim().toUpperCase().replace(/^MT5:/, '');
  if (!raw) return null;

  const known = MT5_FALLBACK_SECIDS[raw];
  if (known) {
    return {
      ...instrument,
      source: 'eastmoney',
      secid: known.secid,
      market: known.market,
      symbol: known.symbol ?? instrument.symbol,
    };
  }

  if (instrument.market === 'FOREX' && /^[A-Z]{6}$/.test(raw)) {
    return {
      ...instrument,
      source: 'eastmoney',
      secid: `119.${raw}`,
      market: 'FOREX',
      symbol: raw,
    };
  }

  if (instrument.market === 'US') {
    const m = raw.match(/^([A-Z0-9_-]+)(?:\.(NAS|NYS|AMX|ARC|BAT))?$/);
    if (m) {
      const [, base, suffix] = m;
      const prefix =
        suffix === 'NYS' ? '106' : suffix === 'AMX' || suffix === 'ARC' || suffix === 'BAT' ? '107' : '105';
      return {
        ...instrument,
        source: 'eastmoney',
        secid: `${prefix}.${base}`,
        market: 'US',
        symbol: base,
      };
    }
  }

  if (instrument.market === 'HK') {
    const digits = raw.replace(/\.(HKG|HK)$/i, '');
    if (/^\d{1,5}$/.test(digits)) {
      const padded = digits.padStart(5, '0');
      return {
        ...instrument,
        source: 'eastmoney',
        secid: `116.${padded}`,
        market: 'HK',
        symbol: padded,
      };
    }
  }

  return null;
}

function formatUtcOffsetLabel(offsetSec: number): string {
  const hours = offsetSec / 3600;
  if (Number.isInteger(hours)) {
    return `UTC${hours >= 0 ? `+${hours}` : hours}`;
  }
  const sign = offsetSec >= 0 ? '+' : '-';
  const abs = Math.abs(offsetSec);
  const h = Math.floor(abs / 3600);
  const m = Math.floor((abs % 3600) / 60);
  return `UTC${sign}${h}:${String(m).padStart(2, '0')}`;
}

export class Mt5GatewayClient {
  private config: Mt5Config;
  private failCooldownUntil = 0;
  private catalogCache: {
    expiresAt: number;
    items: Mt5SymbolRow[];
    symbolSet: Set<string>;
  } | null = null;
  private catalogInFlight: Promise<{
    items: Mt5SymbolRow[];
    symbolSet: Set<string>;
  }> | null = null;
  private readonly activeSockets = new Set<WebSocket>();

  constructor(config: Mt5Config) {
    this.config = { ...config };
  }

  updateConfig(next: Mt5Config): void {
    const urlChanged = next.gatewayUrl !== this.config.gatewayUrl;
    const enabledChanged = next.enabled !== this.config.enabled;
    this.config = { ...next };
    if (urlChanged) {
      this.catalogCache = null;
      this.catalogInFlight = null;
      this.failCooldownUntil = 0;
    } else if (enabledChanged && next.enabled) {
      this.failCooldownUntil = 0;
    }
  }

  private getBaseUrl(): string {
    return (this.config.gatewayUrl || 'http://127.0.0.1:18765').trim().replace(/\/$/, '');
  }

  private isInCooldown(): boolean {
    return Date.now() < this.failCooldownUntil;
  }

  private markFailure(): void {
    this.failCooldownUntil = Date.now() + MT5_FAIL_COOLDOWN_MS;
  }

  clearCooldown(): void {
    this.failCooldownUntil = 0;
  }

  private clearFailure(): void {
    this.failCooldownUntil = 0;
  }

  async getCatalog(forceRefresh = false): Promise<{
    items: Mt5SymbolRow[];
    symbolSet: Set<string>;
  }> {
    if (!this.config.enabled) {
      return { items: [], symbolSet: new Set() };
    }
    if (!forceRefresh && this.catalogCache && this.catalogCache.expiresAt > Date.now()) {
      return {
        items: this.catalogCache.items,
        symbolSet: this.catalogCache.symbolSet,
      };
    }
    if (!forceRefresh && this.isInCooldown()) {
      return {
        items: this.catalogCache?.items ?? [],
        symbolSet: this.catalogCache?.symbolSet ?? new Set(),
      };
    }
    if (!forceRefresh && this.catalogInFlight) {
      return this.catalogInFlight;
    }

    let loadPromise: Promise<{
      items: Mt5SymbolRow[];
      symbolSet: Set<string>;
    }> | null = null;
    loadPromise = (async () => {
      try {
        const url = `${this.getBaseUrl()}/api/symbols${forceRefresh ? '?refresh=true' : ''}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as { symbols?: Mt5SymbolRow[] };
        const items = (json.symbols ?? []).filter((row) => row.market !== 'CRYPTO');
        const symbolSet = new Set(items.map((row) => row.symbol));
        this.catalogCache = {
          expiresAt: Date.now() + MT5_CATALOG_TTL_MS,
          items,
          symbolSet,
        };
        this.clearFailure();
        return { items, symbolSet };
      } catch {
        this.markFailure();
        return {
          items: this.catalogCache?.items ?? [],
          symbolSet: this.catalogCache?.symbolSet ?? new Set(),
        };
      } finally {
        if (this.catalogInFlight === loadPromise) {
          this.catalogInFlight = null;
        }
      }
    })();

    this.catalogInFlight = loadPromise;
    return loadPromise;
  }

  async searchSymbols(
    query: string,
    market: MarketCategory | 'ALL' = 'ALL',
  ): Promise<Instrument[]> {
    if (
      !this.config.enabled ||
      market === 'CRYPTO' ||
      market === 'LOCAL' ||
      market === 'CN_A'
    ) {
      return [];
    }

    let items: Mt5SymbolRow[];
    if (this.catalogCache && this.catalogCache.items.length > 0) {
      items = this.catalogCache.items;
      if (this.catalogCache.expiresAt <= Date.now()) {
        void this.getCatalog();
      }
    } else {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const result = await Promise.race([
        this.getCatalog(),
        new Promise<{ items: Mt5SymbolRow[] }>((resolve) => {
          timer = setTimeout(() => resolve({ items: [] }), 800);
        }),
      ]).finally(() => {
        if (timer) clearTimeout(timer);
      });
      items = result.items;
    }
    if (items.length === 0) return [];

    return filterAndRankMt5Symbols(items, query, market, 40);
  }

  async resolveSymbol(instrument: Instrument): Promise<string | null> {
    if (!this.config.enabled) return null;
    if (
      instrument.market === 'CRYPTO' ||
      instrument.source === 'binance' ||
      instrument.source === 'gate' ||
      instrument.source === 'local' ||
      instrument.market === 'CN_A'
    ) {
      return null;
    }
    if (instrument.source === 'mt5') {
      return resolveInstrumentToMt5Symbol(instrument);
    }
    const { symbolSet } = await this.getCatalog();
    return resolveInstrumentToMt5Symbol(instrument, symbolSet);
  }

  async getKlines(
    instrument: Instrument,
    timeframe: Timeframe,
    limit: number,
    endTime?: number,
  ): Promise<Candle[]> {
    if (!this.config.enabled || this.isInCooldown()) return [];
    if (!isMt5NativeTimeframe(timeframe)) return [];

    const mt5Symbol = await this.resolveSymbol(instrument);
    if (!mt5Symbol) return [];

    const params = new URLSearchParams({
      symbol: mt5Symbol,
      interval: timeframe,
      limit: String(Math.min(Math.max(limit, 1), 5000)),
    });
    if (endTime !== undefined && Number.isFinite(endTime) && endTime > 0) {
      params.set('to', String(Math.floor(endTime / 1000)));
    }

    try {
      const res = await fetch(`${this.getBaseUrl()}/api/klines?${params.toString()}`, {
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        // 503 means MT5 terminal is still syncing history for this symbol;
        // do not lock out the whole gateway for 15s on a transient warmup miss.
        if (res.status >= 500 && res.status !== 503) this.markFailure();
        return [];
      }
      const json = (await res.json()) as { bars?: Mt5RawBar[] };
      this.clearFailure();
      const bars: Candle[] = [];
      for (const raw of json.bars ?? []) {
        const parsed = parseMt5Bar(raw);
        if (parsed) bars.push(parsed);
      }
      return bars.sort((a, b) => a.timestamp - b.timestamp);
    } catch {
      this.markFailure();
      return [];
    }
  }

  async getQuotes(instruments: Instrument[]): Promise<Record<string, Quote>> {
    const out: Record<string, Quote> = {};
    if (!this.config.enabled || this.isInCooldown() || instruments.length === 0) {
      return out;
    }

    const { symbolSet } = await this.getCatalog();
    const pairs: Array<{ instrument: Instrument; mt5Sym: string }> = [];
    for (const inst of instruments) {
      const mt5Sym =
        inst.source === 'mt5'
          ? resolveInstrumentToMt5Symbol(inst)
          : resolveInstrumentToMt5Symbol(inst, symbolSet);
      if (mt5Sym) {
        pairs.push({ instrument: inst, mt5Sym });
      }
    }
    if (pairs.length === 0) return out;

    const uniqueSyms = Array.from(new Set(pairs.map((p) => p.mt5Sym))).slice(0, 100);

    try {
      const res = await fetch(
        `${this.getBaseUrl()}/api/quotes?symbols=${encodeURIComponent(uniqueSyms.join(','))}`,
        { signal: AbortSignal.timeout(5000) },
      );
      if (!res.ok) {
        if (res.status >= 500) this.markFailure();
        return out;
      }
      const json = (await res.json()) as { quotes?: Record<string, Mt5QuoteRow> };
      const map = json.quotes ?? {};
      this.clearFailure();

      for (const { instrument, mt5Sym } of pairs) {
        const q = map[mt5Sym];
        if (!q || !Number.isFinite(q.price) || q.price <= 0) continue;
        out[instrument.id] = {
          id: instrument.id,
          symbol: instrument.symbol,
          name: instrument.name,
          price: q.price,
          prevClose: Number.isFinite(q.prev_close) ? q.prev_close : q.price,
          change: Number.isFinite(q.change) ? q.change : 0,
          changePercent: Number.isFinite(q.change_percent) ? q.change_percent : 0,
          high: Number.isFinite(q.high) ? q.high : q.price,
          low: Number.isFinite(q.low) ? q.low : q.price,
          open: Number.isFinite(q.open) ? q.open : q.price,
          volume: Number.isFinite(q.volume) ? q.volume : 0,
          updatedAt: Number.isFinite(q.time) && q.time > 0 ? q.time * 1000 : Date.now(),
        };
      }
    } catch {
      this.markFailure();
    }

    return out;
  }

  async getOrderBook(instrument: Instrument): Promise<OrderBookSnapshot | null> {
    if (!this.config.enabled || this.isInCooldown()) return null;
    const mt5Sym = await this.resolveSymbol(instrument);
    if (!mt5Sym) return null;

    try {
      const res = await fetch(
        `${this.getBaseUrl()}/api/orderbook?symbol=${encodeURIComponent(mt5Sym)}`,
        { signal: AbortSignal.timeout(4000) },
      );
      if (!res.ok) {
        if (res.status >= 500) this.markFailure();
        return null;
      }
      const json = (await res.json()) as Mt5OrderBookPayload;
      this.clearFailure();
      return parseMt5OrderBook(json, instrument);
    } catch {
      this.markFailure();
      return null;
    }
  }

  async subscribeKline(
    _subId: string,
    instrument: Instrument,
    timeframe: Timeframe,
    onCandle: (candle: Candle) => void,
    onQuote?: (quote: Quote) => void,
  ): Promise<() => void> {
    if (!this.config.enabled) {
      throw new Error('MT5 gateway disabled');
    }
    if (!isMt5NativeTimeframe(timeframe)) {
      throw new Error(`Unsupported MT5 native timeframe: ${timeframe}`);
    }
    const mt5Sym = await this.resolveSymbol(instrument);
    if (!mt5Sym) {
      throw new Error(`Instrument not available on MT5: ${instrument.symbol}`);
    }

    const wsBase = this.getBaseUrl().replace(/^http/i, 'ws');
    const streamUrl = `${wsBase}/ws/kline?symbol=${encodeURIComponent(mt5Sym)}&interval=${encodeURIComponent(timeframe)}`;

    let stopped = false;
    let ws: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const emitBarAndQuote = (bar: Candle) => {
      onCandle(bar);
      if (onQuote) {
        onQuote({
          id: instrument.id,
          symbol: instrument.symbol,
          name: instrument.name,
          price: bar.close,
          prevClose: bar.open,
          change: bar.close - bar.open,
          changePercent: bar.open > 0 ? ((bar.close - bar.open) / bar.open) * 100 : 0,
          high: bar.high,
          low: bar.low,
          open: bar.open,
          volume: bar.volume,
          updatedAt: Date.now(),
          priceOnly: true,
        });
      }
    };

    const connect = () => {
      if (stopped) return;
      try {
        ws = new WebSocket(streamUrl);
      } catch {
        scheduleReconnect();
        return;
      }

      this.activeSockets.add(ws);

      ws.onopen = () => {
        attempt = 0;
        this.clearFailure();
      };

      ws.onmessage = (event) => {
        if (stopped) return;
        try {
          const msg = JSON.parse(String(event.data)) as {
            type?: string;
            bar?: Mt5RawBar;
            closed_bar?: Mt5RawBar;
          };
          if (msg.type !== 'kline') return;
          if (msg.closed_bar) {
            const closed = parseMt5Bar(msg.closed_bar);
            if (closed) onCandle(closed);
          }
          if (msg.bar) {
            const current = parseMt5Bar(msg.bar);
            if (current) emitBarAndQuote(current);
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onerror = () => {
        // handled in onclose
      };

      ws.onclose = () => {
        if (ws) {
          this.activeSockets.delete(ws);
          ws = null;
        }
        if (!stopped) scheduleReconnect();
      };
    };

    const scheduleReconnect = () => {
      if (stopped) return;
      const delay = Math.min(1000 * Math.pow(2, attempt), 15000);
      attempt += 1;
      retryTimer = setTimeout(connect, delay);
    };

    connect();

    return () => {
      stopped = true;
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      if (ws) {
        this.activeSockets.delete(ws);
        try {
          ws.close();
        } catch {
          // ignore
        }
        ws = null;
      }
    };
  }

  async checkHealth(): Promise<DataSourceHealth> {
    const name = 'MT5 本地网关 (外汇/商品/股指/美港股)';
    if (!this.config.enabled) {
      return {
        id: 'mt5',
        name,
        ok: false,
        latencyMs: 0,
        detail: '未启用（可在下方开启）',
      };
    }

    const baseUrl = this.getBaseUrl();
    const start = Date.now();
    try {
      const res = await fetch(`${baseUrl}/api/health`, {
        signal: AbortSignal.timeout(4000),
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) {
        return { id: 'mt5', name, ok: false, latencyMs, detail: `HTTP ${res.status}` };
      }
      const json = (await res.json()) as {
        service?: string;
        ok?: boolean;
        connected?: boolean;
        server?: string;
        symbol_count?: number;
        tz_offset_sec?: number;
      };
      if (
        json.service !== 'antitrade-mt5-gateway' &&
        typeof json.connected !== 'boolean'
      ) {
        return {
          id: 'mt5',
          name,
          ok: false,
          latencyMs,
          detail: '端口已被其他程序占用，请在设置中更换网关端口',
        };
      }
      if (!json.ok || !json.connected) {
        return {
          id: 'mt5',
          name,
          ok: false,
          latencyMs,
          detail: '网关运行中，但 MT5 桌面端未连接',
        };
      }
      const tzLabel =
        typeof json.tz_offset_sec === 'number'
          ? formatUtcOffsetLabel(json.tz_offset_sec)
          : '';
      const parts = [
        json.server || '已连接',
        typeof json.symbol_count === 'number' ? `${json.symbol_count}品种` : '',
        tzLabel,
      ].filter(Boolean);
      return {
        id: 'mt5',
        name,
        ok: true,
        latencyMs,
        detail: parts.join(' · '),
      };
    } catch {
      return {
        id: 'mt5',
        name,
        ok: false,
        latencyMs: Date.now() - start,
        detail: `未连接 ${baseUrl}（请启动 mt5-gateway 或开启自动启动）`,
      };
    }
  }

  dispose(): void {
    for (const ws of this.activeSockets) {
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
    this.activeSockets.clear();
    this.catalogCache = null;
  }
}
