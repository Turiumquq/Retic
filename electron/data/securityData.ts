import type {
  Candle,
  Instrument,
  MarketCategory,
  SecurityKlineRequest,
  Timeframe,
} from '../../src/shared/types.js';
import { BINANCE_FUTURES_REST_URL } from './binance.js';

export type SecurityFetchFn = (
  input: string,
  init?: { signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const BINANCE_COINM_REST_URL = 'https://dapi.binance.com';
const BYBIT_REST_URL = 'https://api.bybit.com';
const KRAKEN_FUTURES_REST_URL = 'https://futures.kraken.com';

const BINANCE_OI_PERIODS: Partial<Record<Timeframe, string>> = {
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1h': '1h',
  '2h': '2h',
  '4h': '4h',
  '6h': '6h',
  '12h': '12h',
  '1d': '1d',
};

const BYBIT_OI_INTERVALS: Partial<Record<Timeframe, string>> = {
  '5m': '5min',
  '15m': '15min',
  '30m': '30min',
  '1h': '1h',
  '4h': '4h',
  '1d': '1d',
};

const GATE_OI_INTERVALS: Partial<Record<Timeframe, string>> = {
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1h': '1h',
  '4h': '4h',
  '1d': '1d',
};

const KRAKEN_OI_INTERVALS: Partial<Record<Timeframe, number>> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
};

export interface ParsedOiSymbol {
  kind: 'oi';
  exchange: string;
  rawTicker: string;
  base: string;
  quote: string;
  isCoinMargined: boolean;
}

export interface ParsedRegularSymbol {
  kind: 'regular';
  exchange: string;
  ticker: string;
}

export type ParsedSecuritySymbol = ParsedOiSymbol | ParsedRegularSymbol;

export function parseSecuritySymbol(rawSymbol: string): ParsedSecuritySymbol {
  const trimmed = rawSymbol.trim().toUpperCase();
  const colonIdx = trimmed.indexOf(':');
  const exchange = colonIdx > 0 ? trimmed.slice(0, colonIdx) : '';
  const ticker = colonIdx > 0 ? trimmed.slice(colonIdx + 1) : trimmed;

  if (ticker.endsWith('_OI')) {
    const core = ticker.replace(/_OI$/, '').replace(/\.P$/, '');
    let base = core;
    let quote = 'USDT';
    for (const q of ['USDT', 'BUSD', 'USDC', 'FDUSD', 'USD']) {
      if (core.endsWith(q) && core.length > q.length) {
        base = core.slice(0, core.length - q.length);
        quote = q;
        break;
      }
    }
    const isCoinMargined = quote === 'USD';
    return {
      kind: 'oi',
      exchange,
      rawTicker: ticker,
      base,
      quote,
      isCoinMargined,
    };
  }

  return {
    kind: 'regular',
    exchange,
    ticker,
  };
}

function oiPointsToCandles(points: Array<{ timestamp: number; value: number }>): Candle[] {
  const sorted = points
    .filter((p) => Number.isFinite(p.timestamp) && Number.isFinite(p.value))
    .sort((a, b) => a.timestamp - b.timestamp);

  const out: Candle[] = [];
  let prevClose: number | null = null;
  for (const pt of sorted) {
    if (out.length > 0 && out[out.length - 1].timestamp === pt.timestamp) {
      const prev = out[out.length - 1];
      prev.close = pt.value;
      prev.high = Math.max(prev.high, pt.value);
      prev.low = Math.min(prev.low, pt.value);
      prevClose = pt.value;
      continue;
    }
    const open = prevClose ?? pt.value;
    const close = pt.value;
    out.push({
      timestamp: pt.timestamp,
      open,
      high: Math.max(open, close),
      low: Math.min(open, close),
      close,
      volume: 0,
    });
    prevClose = close;
  }
  return out;
}

const oiCache = new Map<string, { expiresAt: number; candles: Candle[] }>();
const endpointCooldown = new Map<string, number>();
const OI_CACHE_TTL_MS = 60_000;
const OI_FAIL_COOLDOWN_MS = 60_000;

function isEndpointInCooldown(key: string): boolean {
  const until = endpointCooldown.get(key);
  return until !== undefined && until > Date.now();
}

function markEndpointFailed(key: string): void {
  endpointCooldown.set(key, Date.now() + OI_FAIL_COOLDOWN_MS);
}

function resolveBinanceOiPeriod(tf: Timeframe): string {
  return BINANCE_OI_PERIODS[tf] ?? (tf.endsWith('m') ? '5m' : tf.endsWith('h') ? '1h' : '1d');
}

async function fetchBinanceUsdtOi(
  base: string,
  quote: string,
  tf: Timeframe,
  limit: number,
  fetchFn: SecurityFetchFn,
): Promise<Candle[]> {
  if (isEndpointInCooldown('binance-usdt-oi')) {
    return [];
  }
  const period = resolveBinanceOiPeriod(tf);
  const symbol = `${base}${quote}`;
  const clampedLimit = Math.min(Math.max(30, limit), 500);
  const url = `${BINANCE_FUTURES_REST_URL}/futures/data/openInterestHist?symbol=${encodeURIComponent(symbol)}&period=${encodeURIComponent(period)}&limit=${clampedLimit}`;
  try {
    const res = await fetchFn(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) {
      if (res.status >= 500 || res.status === 451 || res.status === 403) {
        markEndpointFailed('binance-usdt-oi');
      }
      return [];
    }
    const rows = (await res.json()) as Array<{
      timestamp?: number | string;
      sumOpenInterest?: number | string;
    }>;
    if (!Array.isArray(rows)) return [];
    // TradingView BINANCE:*USDT.P_OI is denominated in base coin units (sumOpenInterest)
    return oiPointsToCandles(
      rows.map((r) => ({
        timestamp: Number(r.timestamp),
        value: Number(r.sumOpenInterest),
      })),
    );
  } catch {
    markEndpointFailed('binance-usdt-oi');
    return [];
  }
}

async function fetchBinanceCoinMOi(
  base: string,
  tf: Timeframe,
  limit: number,
  fetchFn: SecurityFetchFn,
): Promise<Candle[]> {
  if (isEndpointInCooldown('binance-coinm-oi')) {
    return [];
  }
  const period = resolveBinanceOiPeriod(tf);
  const pair = `${base}USD`;
  const contractUsdSize = base === 'BTC' ? 100 : 10;
  const clampedLimit = Math.min(Math.max(30, limit), 500);
  const url = `${BINANCE_COINM_REST_URL}/futures/data/openInterestHist?pair=${encodeURIComponent(pair)}&contractType=PERPETUAL&period=${encodeURIComponent(period)}&limit=${clampedLimit}`;
  try {
    const res = await fetchFn(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) {
      if (res.status >= 500 || res.status === 451 || res.status === 403) {
        markEndpointFailed('binance-coinm-oi');
      }
      return [];
    }
    const rows = (await res.json()) as Array<{
      timestamp?: number | string;
      sumOpenInterest?: number | string;
    }>;
    if (!Array.isArray(rows)) return [];
    // TradingView BINANCE:*USD.P_OI is denominated in USD notional (contracts * contractUsdSize)
    return oiPointsToCandles(
      rows.map((r) => ({
        timestamp: Number(r.timestamp),
        value: Number(r.sumOpenInterest) * contractUsdSize,
      })),
    );
  } catch {
    markEndpointFailed('binance-coinm-oi');
    return [];
  }
}

async function fetchGateUsdtOi(
  base: string,
  tf: Timeframe,
  limit: number,
  fetchFn: SecurityFetchFn,
  gateRestUrl = 'https://api.gateio.ws',
  unit: 'coin' | 'usd' = 'coin',
): Promise<Candle[]> {
  if (isEndpointInCooldown('gate-usdt-oi')) return [];
  const interval = GATE_OI_INTERVALS[tf] ?? (tf.endsWith('m') ? '15m' : tf.endsWith('h') ? '1h' : '1d');
  const contract = `${base}_USDT`;
  const clampedLimit = Math.min(Math.max(30, limit), 200);
  const baseUrl = gateRestUrl.replace(/\/$/, '');
  const url = `${baseUrl}/api/v4/futures/usdt/contract_stats?contract=${encodeURIComponent(contract)}&interval=${encodeURIComponent(interval)}&limit=${clampedLimit}`;
  try {
    const res = await fetchFn(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return [];
    const rows = (await res.json()) as Array<{
      time?: number | string;
      open_interest_usd?: number | string;
      open_interest?: number | string;
      mark_price?: number | string;
    }>;
    if (!Array.isArray(rows)) return [];
    return oiPointsToCandles(
      rows.map((r) => {
        const oiUsd = Number(r.open_interest_usd);
        const mark = Number(r.mark_price);
        let value: number;
        if (unit === 'coin' && Number.isFinite(oiUsd) && Number.isFinite(mark) && mark > 0) {
          // Convert USD open interest to base coin units to match TradingView *USDT.P_OI convention
          value = oiUsd / mark;
        } else {
          value = Number.isFinite(oiUsd) ? oiUsd : Number(r.open_interest);
        }
        return {
          timestamp: Number(r.time) * 1000,
          value,
        };
      }),
    );
  } catch {
    markEndpointFailed('gate-usdt-oi');
    return [];
  }
}

async function fetchBybitOi(
  base: string,
  quote: string,
  isCoinMargined: boolean,
  tf: Timeframe,
  limit: number,
  fetchFn: SecurityFetchFn,
): Promise<Candle[]> {
  if (isEndpointInCooldown('bybit-oi')) return [];
  const intervalTime =
    BYBIT_OI_INTERVALS[tf] ?? (tf.endsWith('m') ? '5min' : tf.endsWith('h') ? '1h' : '1d');
  const category = isCoinMargined ? 'inverse' : 'linear';
  const symbol = isCoinMargined ? `${base}USD` : `${base}${quote}`;
  const targetCount = Math.min(Math.max(50, limit), 400);
  const pts: Array<{ timestamp: number; value: number }> = [];
  let cursor = '';
  const maxPages = Math.ceil(targetCount / 200);

  try {
    for (let page = 0; page < maxPages; page++) {
      const pageLimit = Math.min(200, targetCount - pts.length);
      if (pageLimit <= 0) break;
      const params = new URLSearchParams({
        category,
        symbol,
        intervalTime,
        limit: String(pageLimit),
      });
      if (cursor) params.set('cursor', cursor);
      const url = `${BYBIT_REST_URL}/v5/market/open-interest?${params.toString()}`;
      const res = await fetchFn(url, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) break;
      const json = (await res.json()) as {
        result?: {
          list?: Array<{ openInterest?: string; timestamp?: string }>;
          nextPageCursor?: string;
        };
      };
      const list = json?.result?.list;
      if (!Array.isArray(list) || list.length === 0) break;
      for (const item of list) {
        pts.push({
          timestamp: Number(item.timestamp),
          value: Number(item.openInterest),
        });
      }
      cursor = json?.result?.nextPageCursor ?? '';
      if (!cursor) break;
    }
    return oiPointsToCandles(pts);
  } catch {
    markEndpointFailed('bybit-oi');
    return [];
  }
}

/**
 * Binance's public openInterestHist only retains the latest 30 days (~30 daily bars).
 * When a longer history is available from Bybit or Gate, prepend older bars scaled
 * to Binance's earliest timestamp so daily charts show smooth, continuous OI history
 * without a cliff or flat-zero left half.
 */
function stitchOlderOiHistory(primary: Candle[], history: Candle[]): Candle[] {
  if (primary.length === 0) return history;
  if (history.length === 0) return primary;
  const earliestTs = primary[0].timestamp;
  const older = history.filter((c) => c.timestamp < earliestTs);
  if (older.length === 0) return primary;

  // Find anchor in history at or immediately before earliestTs to level-match seamlessly
  let anchor = history.find((c) => c.timestamp === earliestTs);
  if (!anchor) {
    anchor = older[older.length - 1];
  }
  const scale =
    anchor && anchor.close > 0 && primary[0].open > 0
      ? primary[0].open / anchor.close
      : 1;

  const scaledOlder: Candle[] = older.map((c) => ({
    timestamp: c.timestamp,
    open: c.open * scale,
    high: c.high * scale,
    low: c.low * scale,
    close: c.close * scale,
    volume: 0,
  }));
  return scaledOlder.concat(primary);
}

async function fetchKrakenOi(
  base: string,
  tf: Timeframe,
  fetchFn: SecurityFetchFn,
): Promise<Candle[]> {
  if (isEndpointInCooldown('kraken-oi')) return [];
  const intervalSec = KRAKEN_OI_INTERVALS[tf] ?? 3600;
  const krakenBase = base === 'BTC' ? 'XBT' : base;
  const symbol = `PI_${krakenBase}USD`;
  const url = `${KRAKEN_FUTURES_REST_URL}/api/charts/v1/analytics/${encodeURIComponent(symbol)}/open-interest?interval=${intervalSec}`;
  try {
    const res = await fetchFn(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      result?: { timestamp?: number[]; data?: Array<number | string | Array<number | string>> };
    };
    const ts = json?.result?.timestamp;
    const data = json?.result?.data;
    if (!Array.isArray(ts) || !Array.isArray(data)) return [];
    const out: Candle[] = [];
    const n = Math.min(ts.length, data.length);
    let prevClose: number | null = null;
    for (let i = 0; i < n; i++) {
      const tRaw = Number(ts[i]);
      const timestamp = tRaw < 1e12 ? tRaw * 1000 : tRaw;
      const d = data[i];
      if (!Number.isFinite(timestamp)) continue;
      if (Array.isArray(d) && d.length >= 4) {
        const o = Number(d[0]);
        const h = Number(d[1]);
        const l = Number(d[2]);
        const c = Number(d[3]);
        if (Number.isFinite(o) && Number.isFinite(h) && Number.isFinite(l) && Number.isFinite(c)) {
          out.push({ timestamp, open: o, high: h, low: l, close: c, volume: 0 });
          prevClose = c;
        }
      } else {
        const v = Number(d);
        if (Number.isFinite(v)) {
          const open = prevClose ?? v;
          out.push({
            timestamp,
            open,
            high: Math.max(open, v),
            low: Math.min(open, v),
            close: v,
            volume: 0,
          });
          prevClose = v;
        }
      }
    }
    out.sort((a, b) => a.timestamp - b.timestamp);
    return out;
  } catch {
    markEndpointFailed('kraken-oi');
    return [];
  }
}

export async function fetchOpenInterestCandles(
  parsed: ParsedOiSymbol,
  timeframe: Timeframe,
  limit = 500,
  gateRestUrl = 'https://api.gateio.ws',
  fetchFn: SecurityFetchFn = (url, init) => fetch(url, init),
): Promise<Candle[]> {
  const cacheKey = `${parsed.exchange}:${parsed.rawTicker}:${timeframe}`;
  const cached = oiCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.candles;
  }

  let candles: Candle[] = [];
  if (parsed.exchange === 'BINANCE' || parsed.exchange === '') {
    if (parsed.isCoinMargined) {
      if (parsed.base === 'XBT') {
        candles = await fetchKrakenOi('BTC', timeframe, fetchFn);
      } else {
        candles = await fetchBinanceCoinMOi(parsed.base, timeframe, limit, fetchFn);
        if (candles.length < Math.min(limit, 180)) {
          const hist = await fetchBybitOi(parsed.base, 'USD', true, timeframe, limit, fetchFn);
          candles = stitchOlderOiHistory(candles, hist);
        }
        if (candles.length === 0 && parsed.exchange === '') {
          candles = await fetchKrakenOi(parsed.base, timeframe, fetchFn);
        }
      }
    } else if (parsed.quote === 'USDT' || parsed.quote === 'USDC') {
      candles = await fetchBinanceUsdtOi(parsed.base, parsed.quote, timeframe, limit, fetchFn);
      // Extend beyond Binance's 30-day API retention (e.g. 1d / 4h) or fall back when Binance is blocked.
      if (candles.length < Math.min(limit, 180) && parsed.quote === 'USDT') {
        let hist = await fetchBybitOi(parsed.base, 'USDT', false, timeframe, limit, fetchFn);
        if (hist.length === 0) {
          hist = await fetchGateUsdtOi(parsed.base, timeframe, limit, fetchFn, gateRestUrl, 'coin');
        }
        candles = stitchOlderOiHistory(candles, hist);
      }
    }
  } else if (parsed.exchange === 'BYBIT') {
    candles = await fetchBybitOi(
      parsed.base,
      parsed.quote,
      parsed.isCoinMargined,
      timeframe,
      limit,
      fetchFn,
    );
  } else if (parsed.exchange === 'GATE' || parsed.exchange === 'GATEIO') {
    candles = await fetchGateUsdtOi(parsed.base, timeframe, limit, fetchFn, gateRestUrl, 'coin');
  } else if (parsed.exchange === 'KRAKEN') {
    candles = await fetchKrakenOi(parsed.base, timeframe, fetchFn);
  }

  oiCache.set(cacheKey, {
    expiresAt: Date.now() + OI_CACHE_TTL_MS,
    candles,
  });
  return candles;
}

export interface SecurityDataHost {
  getKlines(params: { instrument: Instrument; timeframe: Timeframe; limit?: number }): Promise<Candle[]>;
  searchSymbols(query: string, market?: MarketCategory | 'ALL'): Promise<Instrument[]>;
  getGateRestUrl(): string;
  fetchFn?: SecurityFetchFn;
}

function buildDirectInstrument(parsed: ParsedRegularSymbol): Instrument | null {
  const { exchange, ticker } = parsed;
  if (exchange === 'BINANCE') {
    return {
      id: ticker,
      symbol: ticker,
      name: ticker,
      market: 'CRYPTO',
      source: 'binance',
      exchange: 'Binance',
    };
  }
  if (exchange === 'GATE' || exchange === 'GATEIO') {
    return {
      id: ticker,
      symbol: ticker,
      name: ticker,
      market: 'CRYPTO',
      source: 'gate',
      exchange: 'Gate',
    };
  }
  if ((exchange === 'SSE' || exchange === 'SH') && /^\d{6}$/.test(ticker)) {
    return {
      id: `1.${ticker}`,
      symbol: ticker,
      name: ticker,
      market: 'CN_A',
      source: 'eastmoney',
      secid: `1.${ticker}`,
      exchange: 'SH',
    };
  }
  if ((exchange === 'SZSE' || exchange === 'SZ') && /^\d{6}$/.test(ticker)) {
    return {
      id: `0.${ticker}`,
      symbol: ticker,
      name: ticker,
      market: 'CN_A',
      source: 'eastmoney',
      secid: `0.${ticker}`,
      exchange: 'SZ',
    };
  }
  if (exchange === 'HKEX' && /^\d{5}$/.test(ticker)) {
    return {
      id: `116.${ticker}`,
      symbol: ticker,
      name: ticker,
      market: 'HK',
      source: 'eastmoney',
      secid: `116.${ticker}`,
      exchange: 'HKEX',
    };
  }
  return null;
}

function marketHintFromExchange(exchange: string): MarketCategory | 'ALL' {
  switch (exchange) {
    case 'NASDAQ':
    case 'NYSE':
    case 'AMEX':
    case 'ARCA':
      return 'US';
    case 'SSE':
    case 'SZSE':
    case 'SH':
    case 'SZ':
      return 'CN_A';
    case 'HKEX':
    case 'HK':
      return 'HK';
    case 'BINANCE':
    case 'GATE':
    case 'OKX':
    case 'BYBIT':
    case 'COINBASE':
    case 'CRYPTO':
      return 'CRYPTO';
    case 'FX':
    case 'OANDA':
    case 'FOREX':
      return 'FOREX';
    default:
      return 'ALL';
  }
}

export async function resolveSecurityKlines(
  req: SecurityKlineRequest,
  host: SecurityDataHost,
): Promise<Candle[]> {
  const limit = Math.min(Math.max(100, req.limit ?? 500), 2000);
  const rawSym = (req.symbol ?? '').trim();

  // Same-symbol MTF request
  if (!rawSym && req.currentInstrument) {
    const inst: Instrument = {
      id: req.currentInstrument.id,
      symbol: req.currentInstrument.symbol,
      name: req.currentInstrument.symbol,
      market: req.currentInstrument.market,
      source: req.currentInstrument.source,
      secid: req.currentInstrument.secid,
      exchange: req.currentInstrument.exchange,
    };
    return await host.getKlines({ instrument: inst, timeframe: req.timeframe, limit });
  }

  if (!rawSym) return [];

  const parsed = parseSecuritySymbol(rawSym);
  if (parsed.kind === 'oi') {
    return await fetchOpenInterestCandles(
      parsed,
      req.timeframe,
      limit,
      host.getGateRestUrl(),
      host.fetchFn,
    );
  }

  // Check if parsed ticker matches currentInstrument
  if (
    req.currentInstrument &&
    parsed.ticker.toUpperCase() === req.currentInstrument.symbol.toUpperCase()
  ) {
    const inst: Instrument = {
      id: req.currentInstrument.id,
      symbol: req.currentInstrument.symbol,
      name: req.currentInstrument.symbol,
      market: req.currentInstrument.market,
      source: req.currentInstrument.source,
      secid: req.currentInstrument.secid,
      exchange: req.currentInstrument.exchange,
    };
    return await host.getKlines({ instrument: inst, timeframe: req.timeframe, limit });
  }

  const direct = buildDirectInstrument(parsed);
  if (direct) {
    return await host.getKlines({ instrument: direct, timeframe: req.timeframe, limit });
  }

  const hint = marketHintFromExchange(parsed.exchange);
  const results = await host.searchSymbols(parsed.ticker, hint);
  const matched =
    results.find((r) => r.symbol.toUpperCase() === parsed.ticker) ??
    results[0];
  if (!matched) return [];

  return await host.getKlines({ instrument: matched, timeframe: req.timeframe, limit });
}
