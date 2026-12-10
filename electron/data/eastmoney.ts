import type {
  Candle,
  Instrument,
  MarketCategory,
  Quote,
  Timeframe,
  TradeTick,
} from '../../src/shared/types.js';

const EM_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
  Referer: 'https://quote.eastmoney.com/',
};

const KLT_MAP: Partial<Record<Timeframe, number>> = {
  '1m': 1,
  '5m': 5,
  '15m': 15,
  '30m': 30,
  '1h': 60,
  '4h': 60,
  '1d': 101,
  '1w': 102,
  '1M': 103,
};

// Bounded concurrency queue (max 3 concurrent Eastmoney HTTP calls) + backoff retry
// prevents Eastmoney CDN from resetting sockets under burst requests.
const MAX_EM_CONCURRENCY = 3;
let emActive = 0;
const emWaitQueue: Array<() => void> = [];

const EM_CIRCUIT_THRESHOLD = 2;
const EM_CIRCUIT_BACKOFF_MS = [60_000, 180_000, 300_000, 600_000];
const EM_HALF_OPEN_TIMEOUT_MS = 3_000;
const EM_PUSH_HOST_RE = /https?:\/\/[^/]*(push2his|push2)\.eastmoney\.com\b/i;

/**
 * One breaker per host family: `push2his` serves K-line history, `push2`
 * serves quotes and the SSE stream. A K-line outage must not stall live
 * quotes (and vice versa).
 */
export type EmCircuitKey = 'push2' | 'push2his';
const emCircuits: Record<
  EmCircuitKey,
  { failures: number; trips: number; openUntil: number; probing: boolean }
> = {
  push2: { failures: 0, trips: 0, openUntil: 0, probing: false },
  push2his: { failures: 0, trips: 0, openUntil: 0, probing: false },
};

export function resetEastmoneyCircuitsForTest(): void {
  emCircuits.push2 = { failures: 0, trips: 0, openUntil: 0, probing: false };
  emCircuits.push2his = { failures: 0, trips: 0, openUntil: 0, probing: false };
}

export function emCircuitKeyForUrl(url: string): EmCircuitKey | null {
  const m = EM_PUSH_HOST_RE.exec(url);
  if (!m) return null;
  return m[1].toLowerCase() === 'push2his' ? 'push2his' : 'push2';
}

export function isEastmoneyPushInCooldown(key: EmCircuitKey = 'push2'): boolean {
  const circuit = emCircuits[key];
  return circuit.probing || Date.now() < circuit.openUntil;
}

export function getEastmoneyPushCooldownRemainingMs(key: EmCircuitKey = 'push2'): number {
  return Math.max(0, emCircuits[key].openUntil - Date.now());
}

export async function runWithEmLimit<T>(task: () => Promise<T>): Promise<T> {
  if (emActive >= MAX_EM_CONCURRENCY) {
    await new Promise<void>((resolve) => emWaitQueue.push(resolve));
  }
  emActive += 1;
  try {
    return await task();
  } finally {
    emActive -= 1;
    const next = emWaitQueue.shift();
    if (next) next();
  }
}

export async function fetchEmJsonWithRetry<T>(url: string, timeoutMs = 6000): Promise<T> {
  const circuitKey = emCircuitKeyForUrl(url);
  const circuit = circuitKey ? emCircuits[circuitKey] : null;
  if (circuit && (circuit.probing || Date.now() < circuit.openUntil)) {
    throw new Error(`Eastmoney ${circuitKey} cooldown active`);
  }

  // Once a host family has already tripped, re-probe with a single short attempt
  // and gate concurrent callers so overseas outages don't cause periodic 6–12s stalls.
  const isHalfOpenProbe = Boolean(circuit && circuit.trips > 0);
  if (circuit && isHalfOpenProbe) {
    circuit.probing = true;
  }

  const backoff = isHalfOpenProbe ? [] : [200];
  const effectiveTimeout = isHalfOpenProbe ? Math.min(timeoutMs, EM_HALF_OPEN_TIMEOUT_MS) : timeoutMs;
  let lastError: unknown;
  try {
    for (let attempt = 0; attempt <= backoff.length; attempt++) {
      try {
        const result = await runWithEmLimit(async () => {
          const res = await fetch(url, {
            headers: EM_HEADERS,
            signal: AbortSignal.timeout(effectiveTimeout),
          });
          if (!res.ok) {
            throw new Error(`Eastmoney HTTP ${res.status}`);
          }
          return (await res.json()) as T;
        });
        if (circuit) {
          circuit.failures = 0;
          circuit.trips = 0;
          circuit.openUntil = 0;
        }
        return result;
      } catch (err) {
        lastError = err;
        const isTimeout =
          err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
        if (isTimeout) break;
        if (attempt < backoff.length) {
          await new Promise((r) => setTimeout(r, backoff[attempt]));
        }
      }
    }

    if (circuit) {
      circuit.failures += 1;
      if (isHalfOpenProbe || circuit.failures >= EM_CIRCUIT_THRESHOLD) {
        const cooldownMs =
          EM_CIRCUIT_BACKOFF_MS[Math.min(circuit.trips, EM_CIRCUIT_BACKOFF_MS.length - 1)];
        circuit.trips += 1;
        circuit.openUntil = Date.now() + cooldownMs;
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  } finally {
    if (circuit && isHalfOpenProbe) {
      circuit.probing = false;
    }
  }
}

export function toFiniteNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : fallback;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed || trimmed === '-') return fallback;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

export function parseEastmoneyTimestamp(dateStr: string): number {
  const s = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(:\d{2})?$/.test(s)) {
    const normalized =
      s.length === 16 ? `${s.replace(' ', 'T')}:00+08:00` : `${s.replace(' ', 'T')}+08:00`;
    return Date.parse(normalized);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return Date.parse(`${s}T00:00:00+08:00`);
  }
  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? parsed : NaN;
}

/**
 * Eastmoney kline CSV order:
 * f51=date, f52=open, f53=close, f54=high, f55=low, f56=volume, f57=turnover, f58=amplitude
 * NOTE: O-C-H-L order!
 */
export function parseEastmoneyKlineLine(line: string): Candle | null {
  const parts = line.split(',');
  if (parts.length < 6) return null;
  const timestamp = parseEastmoneyTimestamp(parts[0]);
  const open = Number(parts[1]);
  const close = Number(parts[2]);
  const high = Number(parts[3]);
  const low = Number(parts[4]);
  const volume = toFiniteNumber(parts[5], 0);
  const turnover = parts.length >= 7 ? toFiniteNumber(parts[6], 0) : 0;

  if (
    !Number.isFinite(timestamp) ||
    !Number.isFinite(open) ||
    !Number.isFinite(close) ||
    !Number.isFinite(high) ||
    !Number.isFinite(low)
  ) {
    return null;
  }

  return { timestamp, open, high, low, close, volume, turnover };
}

export function aggregateTo4h(bars1h: Candle[]): Candle[] {
  if (bars1h.length === 0) return [];
  const bucketMs = 4 * 60 * 60 * 1000;
  const sorted = [...bars1h].sort((a, b) => a.timestamp - b.timestamp);
  const result: Candle[] = [];
  let current: Candle | null = null;
  let currentBucket = -1;

  for (const bar of sorted) {
    const offsetTs = bar.timestamp + 8 * 60 * 60 * 1000;
    const bucket = Math.floor(offsetTs / bucketMs);
    if (!current || bucket !== currentBucket) {
      if (current) result.push(current);
      currentBucket = bucket;
      current = { ...bar };
    } else {
      current.high = Math.max(current.high, bar.high);
      current.low = Math.min(current.low, bar.low);
      current.close = bar.close;
      current.volume += bar.volume;
      current.turnover = (current.turnover ?? 0) + (bar.turnover ?? 0);
    }
  }
  if (current) result.push(current);
  return result;
}

export function aggregateDailyToPeriod(
  dailyBars: Candle[],
  period: '1w' | '1M',
): Candle[] {
  if (dailyBars.length === 0) return [];
  const sorted = [...dailyBars].sort((a, b) => a.timestamp - b.timestamp);
  const result: Candle[] = [];
  let current: Candle | null = null;
  let currentKey = '';

  for (const bar of sorted) {
    const cst = new Date(bar.timestamp + 8 * 60 * 60 * 1000);
    let key: string;
    if (period === '1M') {
      key = `${cst.getUTCFullYear()}-${cst.getUTCMonth()}`;
    } else {
      const diffToMon = (cst.getUTCDay() + 6) % 7;
      const mon = new Date(
        Date.UTC(cst.getUTCFullYear(), cst.getUTCMonth(), cst.getUTCDate() - diffToMon),
      );
      key = `${mon.getUTCFullYear()}-${mon.getUTCMonth()}-${mon.getUTCDate()}`;
    }

    if (!current || key !== currentKey) {
      if (current) result.push(current);
      currentKey = key;
      current = { ...bar };
    } else {
      current.timestamp = bar.timestamp;
      current.high = Math.max(current.high, bar.high);
      current.low = Math.min(current.low, bar.low);
      current.close = bar.close;
      current.volume += bar.volume;
      current.turnover = (current.turnover ?? 0) + (bar.turnover ?? 0);
    }
  }
  if (current) result.push(current);
  return result;
}

/**
 * Markets this app can chart. Anything else Eastmoney returns (off-exchange
 * funds, London, Xetra, Taiwan, Korea…) maps to null and is left out of search.
 */
function mapEastmoneyMarket(item: Record<string, string>): MarketCategory | null {
  const classify = (item.Classify || '').trim();
  const mktNum = (item.MktNum || '').trim();
  const secType = (item.SecurityTypeName || '').trim();

  if (classify === 'UsStock' || mktNum === '105' || mktNum === '106' || mktNum === '107') {
    return 'US';
  }
  if (classify === 'HK' || mktNum === '116') {
    return 'HK';
  }
  if (classify.toUpperCase() === 'FOREX' || mktNum === '119' || mktNum === '120') {
    return 'FOREX';
  }
  if (
    classify === 'Futures' ||
    classify === 'FORPM' ||
    ['113', '114', '115', '142', '101', '102', '103', '104', '122'].includes(mktNum) ||
    secType.includes('期货')
  ) {
    return 'FUTURES';
  }
  if (classify === 'Index' || secType.includes('指数') || mktNum === '100') {
    return 'INDEX';
  }
  // 0/1: Shenzhen/Shanghai listings (stocks, ETFs, bonds, NEEQ); 90: concept/industry boards.
  if (classify === 'AStock' || mktNum === '0' || mktNum === '1' || mktNum === '90') {
    return 'CN_A';
  }
  return null;
}

function defaultPrecisionForMarket(market: MarketCategory): number {
  if (market === 'FOREX') return 4;
  if (market === 'FUTURES') return 2;
  return 2;
}

function formatCstDateYYYYMMDD(ms: number): string {
  const cst = new Date(ms + 8 * 60 * 60 * 1000);
  const y = cst.getUTCFullYear();
  const m = String(cst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(cst.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

/**
 * Eastmoney's `JYS` is a numeric exchange code for A-shares (e.g. "2"), which
 * leaked into the UI as a meaningless number. Derive a readable venue instead.
 */
function resolveEastmoneyExchange(
  row: Record<string, string>,
  market: MarketCategory,
  secid: string,
): string {
  if (market === 'CN_A') {
    const [mkt, code = ''] = secid.split('.');
    if (mkt === '1') return '上交所';
    if (/^(8|4|92)/.test(code)) return '北交所';
    return '深交所';
  }
  const jys = (row.JYS || '').trim();
  if (jys && !/^\d+$/.test(jys)) return jys;
  return (row.SecurityTypeName || '').trim();
}

/**
 * Eastmoney also matches the pinyin initials of a name (and of former names),
 * so "sndk" pulls in every "三年定开" fund and "amd" pulls in 埃蒙迪. When the
 * query is exactly some listed ticker, keep only A-share rows whose code or
 * name contains it; otherwise pinyin shorthand (gzmt → 贵州茅台) still works.
 */
export function parseEastmoneySuggestRows(
  rows: Array<Record<string, string>> | null | undefined,
  query: string,
): Instrument[] {
  if (!Array.isArray(rows)) return [];
  const q = query.trim().toUpperCase();
  const supported: Array<{ row: Record<string, string>; market: MarketCategory }> = [];
  for (const row of rows) {
    const market = mapEastmoneyMarket(row);
    if (market) supported.push({ row, market });
  }
  const exactTicker = supported.some(({ row }) => (row.Code || '').toUpperCase() === q);
  const out: Instrument[] = [];
  const seen = new Set<string>();
  for (const { row, market } of supported) {
    if (exactTicker && market === 'CN_A') {
      const code = (row.Code || '').toUpperCase();
      const name = (row.Name || '').toUpperCase();
      if (!code.includes(q) && !name.includes(q)) continue;
    }
    const secid = row.QuoteID || (row.MktNum && row.Code ? `${row.MktNum}.${row.Code}` : '');
    if (!secid || seen.has(secid)) continue;
    seen.add(secid);
    out.push({
      id: secid,
      symbol: row.Code || secid,
      name: row.Name || row.Code || secid,
      market,
      source: 'eastmoney',
      secid,
      exchange: resolveEastmoneyExchange(row, market, secid),
      pricePrecision: defaultPrecisionForMarket(market),
      volumePrecision: 0,
    });
  }
  return out;
}

const EM_SEARCH_CACHE_TTL_MS = 60_000;
const EM_SEARCH_CACHE_MAX = 120;
const emSearchCache = new Map<string, { expiresAt: number; items: Instrument[] }>();
const emSearchInFlight = new Map<string, Promise<Instrument[]>>();

export function clearEastmoneySearchCacheForTest(): void {
  emSearchCache.clear();
  emSearchInFlight.clear();
}

export async function searchEastmoney(query: string): Promise<Instrument[]> {
  const q = query.trim();
  if (!q) return [];
  const key = q.toLowerCase();

  const cached = emSearchCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.items.slice();
  }

  const existing = emSearchInFlight.get(key);
  if (existing) {
    return existing.then((items) => items.slice());
  }

  const promise = (async (): Promise<Instrument[]> => {
    const url =
      `https://searchapi.eastmoney.com/api/suggest/get?input=${encodeURIComponent(q)}` +
      `&type=14&token=D43BF722C8E33BDC906FB84D85E326E8&count=25`;
    // Bypass push2 concurrency queue & backoff retry so typeahead returns fast.
    const res = await fetch(url, {
      headers: EM_HEADERS,
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) {
      throw new Error(`Eastmoney search HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      QuotationCodeTable?: { Data?: Array<Record<string, string>> | null };
    };
    const out = parseEastmoneySuggestRows(json?.QuotationCodeTable?.Data, q);

    if (emSearchCache.size >= EM_SEARCH_CACHE_MAX) {
      const oldestKey = emSearchCache.keys().next().value;
      if (oldestKey !== undefined) emSearchCache.delete(oldestKey);
    }
    emSearchCache.set(key, {
      expiresAt: Date.now() + EM_SEARCH_CACHE_TTL_MS,
      items: out,
    });
    return out;
  })().finally(() => {
    emSearchInFlight.delete(key);
  });

  emSearchInFlight.set(key, promise);
  return promise.then((items) => items.slice());
}

export async function fetchEastmoneyKlines(
  secid: string,
  timeframe: Timeframe,
  limit = 500,
  endTime?: number,
  fqt: 0 | 1 | 2 = 1,
  market?: MarketCategory,
): Promise<Candle[]> {
  const klt = KLT_MAP[timeframe] ?? 101;
  const effectiveFqt =
    market === 'FUTURES' ||
    market === 'FOREX' ||
    market === 'INDEX' ||
    secid.startsWith('100.') ||
    secid.startsWith('101.') ||
    secid.startsWith('113.') ||
    secid.startsWith('114.') ||
    secid.startsWith('115.') ||
    secid.startsWith('119.') ||
    secid.startsWith('122.')
      ? 0
      : fqt;

  const fetchLimit = timeframe === '4h' ? Math.min(limit * 4 + 16, 2000) : limit;
  const endParam = endTime ? formatCstDateYYYYMMDD(endTime + 24 * 60 * 60 * 1000) : '20500101';

  const url =
    `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${encodeURIComponent(secid)}` +
    `&fields1=f1,f2,f3,f4,f5,f6` +
    `&fields2=f51,f52,f53,f54,f55,f56,f57,f58` +
    `&klt=${klt}&fqt=${effectiveFqt}&end=${endParam}&lmt=${fetchLimit}`;

  const json = await fetchEmJsonWithRetry<{
    data?: { klines?: string[] } | null;
  }>(url, 4500);
  const rawLines = json?.data?.klines;
  if (!Array.isArray(rawLines) || rawLines.length === 0) return [];

  const dedup = new Map<number, Candle>();
  for (const line of rawLines) {
    const candle = parseEastmoneyKlineLine(line);
    if (!candle) continue;
    if (endTime && candle.timestamp >= endTime) continue;
    dedup.set(candle.timestamp, candle);
  }

  let candles = Array.from(dedup.values()).sort((a, b) => a.timestamp - b.timestamp);
  if (timeframe === '4h') {
    candles = aggregateTo4h(candles);
  }
  if (candles.length > limit) {
    candles = candles.slice(candles.length - limit);
  }
  return candles;
}

export function sanitizeEastmoneyQuoteRow(
  item: Record<string, unknown>,
  requestedIdsByLower?: Map<string, string>,
): Quote | null {
  const code = typeof item.f12 === 'string' ? item.f12 : String(item.f12 ?? '');
  const mkt = item.f13 !== undefined && item.f13 !== null ? String(item.f13) : '';
  if (!code || !mkt) return null;

  const rawId = `${mkt}.${code}`;
  const id = requestedIdsByLower?.get(rawId.toLowerCase()) ?? rawId;
  const price = toFiniteNumber(item.f2, 0);
  const prevClose = toFiniteNumber(item.f18, price);
  const change = toFiniteNumber(item.f4, price - prevClose);
  const changePercent = toFiniteNumber(
    item.f3,
    prevClose > 0 ? ((price - prevClose) / prevClose) * 100 : 0,
  );

  return {
    id,
    symbol: code,
    name: typeof item.f14 === 'string' && item.f14 !== '-' ? item.f14 : code,
    price,
    prevClose,
    change,
    changePercent,
    high: toFiniteNumber(item.f15, price),
    low: toFiniteNumber(item.f16, price),
    open: toFiniteNumber(item.f17, price),
    volume: toFiniteNumber(item.f5, 0),
    updatedAt: Date.now(),
  };
}

export async function fetchEastmoneyQuotes(secids: string[]): Promise<Record<string, Quote>> {
  if (secids.length === 0) return {};
  const idMap = new Map<string, string>();
  for (const s of secids) idMap.set(s.toLowerCase(), s);

  const url =
    `https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&secids=${encodeURIComponent(secids.join(','))}` +
    `&fields=f12,f13,f14,f2,f3,f4,f5,f6,f15,f16,f17,f18`;

  const json = await fetchEmJsonWithRetry<{
    data?: { diff?: Array<Record<string, unknown>> } | null;
  }>(url, 4000);
  const rows = json?.data?.diff;
  if (!Array.isArray(rows)) return {};

  const quotes: Record<string, Quote> = {};
  for (const row of rows) {
    const q = sanitizeEastmoneyQuoteRow(row, idMap);
    if (q) quotes[q.id] = q;
  }
  return quotes;
}

export interface EastmoneySseTick {
  price: number;
  high: number;
  low: number;
  open: number;
  prevClose: number;
  change: number;
  changePercent: number;
  volume: number;
  /** True once a valid `f60` (yesterday close) has been seen on this SSE stream. */
  hasPrevClose: boolean;
}

function parseOptionalFiniteNumber(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed || trimmed === '-') return undefined;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function parseOptionalPositiveNumber(value: unknown): number | undefined {
  const num = parseOptionalFiniteNumber(value);
  return num !== undefined && num > 0 ? num : undefined;
}

/**
 * Stateful decoder for Eastmoney SSE frames.
 *
 * Frame 1 arrives with `full: 1` containing the full quote snapshot (`f43`, `f44`,
 * `f45`, `f46`, `f47`, `f60`, `f169`, `f170`). Subsequent frames arrive with
 * `full: 0` containing ONLY changed fields (omitting `f60` prevClose and `f44`/`f45`/`f46`
 * day OHLC). Accumulating per connection keeps `prevClose` and intraday OHLC intact
 * instead of defaulting missing fields to the current tick price.
 */
export class EastmoneySseAccumulator {
  private price = 0;
  private prevClose = 0;
  private high = 0;
  private low = 0;
  private open = 0;
  private volume = 0;
  private change = 0;
  private changePercent = 0;

  reset(): void {
    this.price = 0;
    this.prevClose = 0;
    this.high = 0;
    this.low = 0;
    this.open = 0;
    this.volume = 0;
    this.change = 0;
    this.changePercent = 0;
  }

  applyFrame(payload: {
    full?: number;
    data?: Record<string, unknown> | null;
  }): EastmoneySseTick | null {
    const d = payload?.data;
    if (!d || typeof d !== 'object') return null;

    if (payload.full === 1) {
      this.reset();
    }

    const nextPrice = parseOptionalPositiveNumber(d.f43);
    if (nextPrice !== undefined) this.price = nextPrice;
    if (!(this.price > 0)) return null;

    const nextPrevClose = parseOptionalPositiveNumber(d.f60);
    if (nextPrevClose !== undefined) this.prevClose = nextPrevClose;

    const nextHigh = parseOptionalPositiveNumber(d.f44);
    if (nextHigh !== undefined) this.high = nextHigh;

    const nextLow = parseOptionalPositiveNumber(d.f45);
    if (nextLow !== undefined) this.low = nextLow;

    const nextOpen = parseOptionalPositiveNumber(d.f46);
    if (nextOpen !== undefined) this.open = nextOpen;

    const nextVolume = parseOptionalFiniteNumber(d.f47);
    if (nextVolume !== undefined && nextVolume >= 0) this.volume = nextVolume;

    const hasPrevClose = this.prevClose > 0;
    const nextChange = parseOptionalFiniteNumber(d.f169);
    const nextChangePercent = parseOptionalFiniteNumber(d.f170);

    if (nextChange !== undefined) {
      this.change = nextChange;
    } else if (hasPrevClose) {
      this.change = this.price - this.prevClose;
    }

    if (nextChangePercent !== undefined) {
      this.changePercent = nextChangePercent;
    } else if (hasPrevClose) {
      this.changePercent = ((this.price - this.prevClose) / this.prevClose) * 100;
    }

    const high = this.high > 0 ? Math.max(this.high, this.price) : this.price;
    const low = this.low > 0 ? Math.min(this.low, this.price) : this.price;
    const open = this.open > 0 ? this.open : this.price;
    this.high = high;
    this.low = low;

    return {
      price: this.price,
      high,
      low,
      open,
      prevClose: hasPrevClose ? this.prevClose : this.price,
      change: this.change,
      changePercent: this.changePercent,
      volume: this.volume,
      hasPrevClose,
    };
  }
}

export function subscribeEastmoneySSE(
  secid: string,
  onTick: (tick: EastmoneySseTick) => void,
): () => void {
  let stopped = false;
  let controller: AbortController | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;

  const url =
    `https://push2.eastmoney.com/api/qt/stock/sse?fields=f43,f44,f45,f46,f47,f48,f57,f58,f60,f169,f170` +
    `&secid=${encodeURIComponent(secid)}&invt=2&fltt=2`;

  const scheduleReconnect = (overrideDelayMs?: number) => {
    if (stopped) return;
    const delay =
      overrideDelayMs !== undefined
        ? Math.max(2000, overrideDelayMs)
        : Math.min(2000 * Math.pow(2, attempt), 60000);
    if (overrideDelayMs === undefined) {
      attempt += 1;
    }
    retryTimer = setTimeout(() => {
      void connect();
    }, delay);
  };

  const connect = async () => {
    if (stopped) return;
    if (isEastmoneyPushInCooldown()) {
      scheduleReconnect(getEastmoneyPushCooldownRemainingMs());
      return;
    }
    controller = new AbortController();
    const accumulator = new EastmoneySseAccumulator();
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': EM_HEADERS['User-Agent'],
          Referer: EM_HEADERS.Referer,
          Accept: 'text/event-stream',
        },
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        throw new Error(`SSE HTTP ${res.status}`);
      }

      attempt = 0;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!stopped) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split(/\r?\n\r?\n/);
        buffer = events.pop() ?? '';

        for (const ev of events) {
          const dataLines = ev
            .split(/\r?\n/)
            .filter((l) => l.startsWith('data:'))
            .map((l) => l.slice(5).trim());
          if (dataLines.length === 0) continue;
          try {
            const payload = JSON.parse(dataLines.join('\n')) as {
              full?: number;
              data?: Record<string, unknown> | null;
            };
            const tick = accumulator.applyFrame(payload);
            if (tick) onTick(tick);
          } catch {
            // ignore non-JSON heartbeat frames
          }
        }
      }
    } catch {
      // swallow abort & transient disconnect errors
    } finally {
      controller = null;
      if (!stopped) scheduleReconnect();
    }
  };

  void connect();

  return () => {
    stopped = true;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (controller) {
      try {
        controller.abort();
      } catch {
        // ignore
      }
      controller = null;
    }
  };
}

export function parseEastmoneyDetailsPayload(data: unknown): TradeTick[] {
  if (!data || typeof data !== 'object') return [];
  const details = (data as { details?: unknown }).details;
  if (!Array.isArray(details)) return [];

  const out: TradeTick[] = [];
  for (let idx = 0; idx < details.length; idx++) {
    const raw = details[idx];
    if (typeof raw !== 'string') continue;
    const parts = raw.split(',');
    if (parts.length < 3) continue;
    const timeText = parts[0].trim();
    const price = Number(parts[1]);
    const volume = toFiniteNumber(parts[2], 0);
    if (!timeText || !Number.isFinite(price) || price <= 0 || volume <= 0) continue;

    const bsFlag = parts[4]?.trim();
    const side: TradeTick['side'] =
      bsFlag === '2' ? 'buy' : bsFlag === '1' ? 'sell' : 'neutral';

    out.push({
      id: `${timeText}-${idx}-${price}-${volume}`,
      time: Date.now(),
      timeText,
      price,
      volume,
      side,
    });
  }

  out.reverse();
  return out.slice(0, 50);
}

export async function fetchEastmoneyRecentTrades(
  secid: string,
  count = 40,
): Promise<TradeTick[]> {
  const safeCount = Math.min(Math.max(1, Math.floor(count)), 100);
  const url =
    `https://push2.eastmoney.com/api/qt/stock/details/get?secid=${encodeURIComponent(secid)}` +
    `&fields1=f1,f2,f3,f4&fields2=f51,f52,f53,f54,f55&pos=-${safeCount}`;
  const json = await fetchEmJsonWithRetry<{ data?: unknown }>(url, 6000);
  return parseEastmoneyDetailsPayload(json?.data);
}
