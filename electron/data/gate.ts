import type {
  Candle,
  CryptoChangeBasis,
  Instrument,
  OrderBookLevel,
  Quote,
  Timeframe,
  TradeTick,
} from '../../src/shared/types.js';
import {
  cryptoContractKind,
  cryptoPairSymbol,
  toCryptoContractSymbol,
} from '../../src/shared/cryptoContract.js';

const GATE_INTERVAL_MAP: Partial<Record<Timeframe, string>> = {
  '1m': '1m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1h': '1h',
  '4h': '4h',
  '1d': '1d',
  '1w': '7d',
  '1M': '30d',
};

export function toGatePair(symbol: string): string {
  const upper = symbol.toUpperCase().trim();
  if (upper.includes('_')) return upper;
  for (const quote of ['USDT', 'USDC', 'FDUSD', 'BTC', 'ETH']) {
    if (upper.endsWith(quote) && upper.length > quote.length) {
      return `${upper.slice(0, upper.length - quote.length)}_${quote}`;
    }
  }
  return upper;
}

/**
 * Gate.io candlesticks format:
 * [timestampSec, quoteVolume, close, high, low, open, baseVolume, windowClosed]
 * NOTE: close, high, low, open order!
 */
export function parseGateKlineRow(row: unknown[]): Candle | null {
  if (!Array.isArray(row) || row.length < 7) return null;
  const timestamp = Number(row[0]) * 1000;
  const turnover = Number(row[1]);
  const close = Number(row[2]);
  const high = Number(row[3]);
  const low = Number(row[4]);
  const open = Number(row[5]);
  const volume = Number(row[6]);

  if (
    !Number.isFinite(timestamp) ||
    !Number.isFinite(open) ||
    !Number.isFinite(high) ||
    !Number.isFinite(low) ||
    !Number.isFinite(close)
  ) {
    return null;
  }

  return {
    timestamp,
    open,
    high,
    low,
    close,
    volume: Number.isFinite(volume) ? volume : 0,
    turnover: Number.isFinite(turnover) ? turnover : 0,
  };
}

export async function fetchGateKlines(
  symbol: string,
  timeframe: Timeframe,
  limit = 500,
  endTime?: number,
  restBaseUrl = 'https://api.gateio.ws',
): Promise<Candle[]> {
  if (cryptoContractKind(symbol)) {
    return fetchGateFuturesKlines(symbol, timeframe, limit, endTime, restBaseUrl);
  }
  const base = restBaseUrl.replace(/\/$/, '');
  const pair = toGatePair(symbol);
  const interval = GATE_INTERVAL_MAP[timeframe] ?? '1d';
  const clampedLimit = Math.min(Math.max(1, limit), 1000);
  const params = new URLSearchParams({
    currency_pair: pair,
    interval,
    limit: String(clampedLimit),
  });
  if (endTime && Number.isFinite(endTime)) {
    params.set('to', String(Math.floor((endTime - 1) / 1000)));
  }

  const res = await fetch(`${base}/api/v4/spot/candlesticks?${params.toString()}`, {
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`Gate klines HTTP ${res.status}`);
  const rows = (await res.json()) as unknown[][];
  if (!Array.isArray(rows)) return [];

  const out: Candle[] = [];
  for (const row of rows) {
    const c = parseGateKlineRow(row);
    if (c && (!endTime || c.timestamp < endTime)) out.push(c);
  }
  out.sort((a, b) => a.timestamp - b.timestamp);
  return out;
}

export async function fetchGateQuotes(
  symbols: string[],
  restBaseUrl = 'https://api.gateio.ws',
  basis: CryptoChangeBasis = 'utc0',
): Promise<Record<string, Quote>> {
  if (symbols.length === 0) return {};
  const base = restBaseUrl.replace(/\/$/, '');
  const quotes: Record<string, Quote> = {};
  const contracts = symbols.filter((sym) => cryptoContractKind(sym));
  if (contracts.length > 0) {
    Object.assign(quotes, await fetchGateFuturesQuotes(contracts, restBaseUrl, basis));
    symbols = symbols.filter((sym) => !cryptoContractKind(sym));
  }
  // Gate reports change_percentage for the chosen window; default is rolling 24h.
  const tz = basis === 'utc0' ? '&timezone=utc0' : '';

  await Promise.allSettled(
    symbols.map(async (sym) => {
      const pair = toGatePair(sym);
      const res = await fetch(
        `${base}/api/v4/spot/tickers?currency_pair=${encodeURIComponent(pair)}${tz}`,
        { signal: AbortSignal.timeout(6000) },
      );
      if (!res.ok) return;
      const rows = (await res.json()) as Array<Record<string, string>>;
      const row = rows?.[0];
      if (!row) return;
      const price = Number(row.last);
      const changePercent = Number(row.change_percentage);
      if (!Number.isFinite(price)) return;
      const prevClose =
        Number.isFinite(changePercent) && changePercent !== -100
          ? price / (1 + changePercent / 100)
          : price;
      quotes[sym] = {
        id: sym,
        symbol: sym,
        name: sym,
        price,
        prevClose,
        change: price - prevClose,
        changePercent: Number.isFinite(changePercent) ? changePercent : 0,
        high: Number(row.high_24h),
        low: Number(row.low_24h),
        volume: Number(row.base_volume),
        updatedAt: Date.now(),
      };
    }),
  );

  return quotes;
}

function parseGateDepthSide(rows: unknown, side: 'bid' | 'ask'): OrderBookLevel[] {
  if (!Array.isArray(rows)) return [];
  const levels: OrderBookLevel[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const price = Number(row[0]);
    const volume = Number(row[1]);
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(volume) || volume <= 0) {
      continue;
    }
    levels.push({ price, volume });
  }
  levels.sort((a, b) => (side === 'bid' ? b.price - a.price : a.price - b.price));
  return levels;
}

export function parseGateOrderBookPayload(
  raw: unknown,
): { bids: OrderBookLevel[]; asks: OrderBookLevel[] } | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as { bids?: unknown; asks?: unknown };
  const bids = parseGateDepthSide(obj.bids, 'bid');
  const asks = parseGateDepthSide(obj.asks, 'ask');
  if (bids.length === 0 && asks.length === 0) return null;
  return { bids, asks };
}

export function parseGateTradesPayload(raw: unknown): TradeTick[] {
  if (!Array.isArray(raw)) return [];
  const trades: TradeTick[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const row = item as {
      id?: unknown;
      create_time_ms?: unknown;
      create_time?: unknown;
      side?: unknown;
      amount?: unknown;
      price?: unknown;
    };
    const price = Number(row.price);
    const volume = Number(row.amount);
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(volume) || volume <= 0) {
      continue;
    }
    const msRaw = Number(row.create_time_ms);
    const secRaw = Number(row.create_time);
    const time =
      Number.isFinite(msRaw) && msRaw > 0
        ? Math.round(msRaw)
        : Number.isFinite(secRaw) && secRaw > 0
          ? Math.round(secRaw * 1000)
          : Date.now();
    const sideStr = String(row.side ?? '').toLowerCase();
    const side: TradeTick['side'] =
      sideStr === 'buy' ? 'buy' : sideStr === 'sell' ? 'sell' : 'neutral';
    const id = row.id !== undefined && row.id !== null ? String(row.id) : `${time}-${price}-${volume}`;
    trades.push({ id, time, price, volume, side });
  }
  trades.sort((a, b) => b.time - a.time);
  return trades.slice(0, 50);
}

export async function fetchGateOrderBook(
  symbol: string,
  limit = 20,
  restBaseUrl = 'https://api.gateio.ws',
): Promise<{ bids: OrderBookLevel[]; asks: OrderBookLevel[] }> {
  if (cryptoContractKind(symbol)) return fetchGateFuturesOrderBook(symbol, limit, restBaseUrl);
  const base = restBaseUrl.replace(/\/$/, '');
  const pair = toGatePair(symbol);
  const clamped = Math.min(Math.max(5, limit), 1000);
  const res = await fetch(
    `${base}/api/v4/spot/order_book?currency_pair=${encodeURIComponent(pair)}&limit=${clamped}`,
    { signal: AbortSignal.timeout(5000) },
  );
  if (!res.ok) throw new Error(`Gate order_book HTTP ${res.status}`);
  const json = (await res.json()) as unknown;
  const parsed = parseGateOrderBookPayload(json);
  if (!parsed) throw new Error('Gate order_book empty');
  return parsed;
}

export async function fetchGateRecentTrades(
  symbol: string,
  limit = 40,
  restBaseUrl = 'https://api.gateio.ws',
): Promise<TradeTick[]> {
  if (cryptoContractKind(symbol)) return fetchGateFuturesRecentTrades(symbol, limit, restBaseUrl);
  const base = restBaseUrl.replace(/\/$/, '');
  const pair = toGatePair(symbol);
  const clamped = Math.min(Math.max(1, limit), 100);
  const res = await fetch(
    `${base}/api/v4/spot/trades?currency_pair=${encodeURIComponent(pair)}&limit=${clamped}`,
    { signal: AbortSignal.timeout(5000) },
  );
  if (!res.ok) throw new Error(`Gate trades HTTP ${res.status}`);
  const json = (await res.json()) as unknown;
  return parseGateTradesPayload(json);
}

// ---------------------------------------------------------------------------
// USDT perpetual futures (`BTCUSDT.P` ↔ Gate contract `BTC_USDT`). Reachable
// without a proxy, unlike fapi.binance.com, so it backs Binance's futures.
// Sizes are in contracts; `quanto_multiplier` converts them to the base coin.
// ---------------------------------------------------------------------------

const GATE_FUTURES_PATH = '/api/v4/futures/usdt';
const multiplierByContract = new Map<string, number>();

/** `BTCUSDT.P` → `BTC_USDT`. Gate lists perpetuals only; delivery contracts have no Gate twin. */
export function toGateContract(symbol: string): string {
  if (cryptoContractKind(symbol) !== 'perpetual') {
    throw new Error(`Gate futures: unsupported contract ${symbol}`);
  }
  return toGatePair(cryptoPairSymbol(symbol));
}

function decimalsOf(step: unknown): number | undefined {
  const text = String(step ?? '').trim();
  if (!text || !Number.isFinite(Number(text))) return undefined;
  const trimmed = text.includes('.') ? text.replace(/0+$/, '') : text;
  const dot = trimmed.indexOf('.');
  return dot >= 0 ? Math.min(8, trimmed.length - dot - 1) : 0;
}

/** One Gate `/futures/usdt/contracts` row → a perpetual instrument, or null when not tradable. */
export function parseGateFuturesContract(raw: unknown): Instrument | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as {
    name?: string;
    status?: string;
    in_delisting?: boolean;
    quanto_multiplier?: string;
    order_price_round?: string;
  };
  const name = String(row.name ?? '').toUpperCase();
  const [base, quote] = name.split('_');
  if (!base || quote !== 'USDT') return null;
  if (row.in_delisting || (row.status && row.status !== 'trading')) return null;
  const multiplier = Number(row.quanto_multiplier);
  if (Number.isFinite(multiplier) && multiplier > 0) multiplierByContract.set(name, multiplier);
  const symbol = toCryptoContractSymbol(`${base}${quote}`, 'perpetual');
  return {
    id: symbol,
    symbol,
    name: `${base} / ${quote} 永续`,
    market: 'CRYPTO',
    source: 'gate',
    exchange: 'Gate.io',
    pricePrecision: decimalsOf(row.order_price_round) ?? 2,
    volumePrecision: decimalsOf(row.quanto_multiplier) ?? 4,
  };
}

export function parseGateFuturesContracts(rows: unknown): Instrument[] {
  if (!Array.isArray(rows)) return [];
  const out: Instrument[] = [];
  for (const row of rows) {
    const item = parseGateFuturesContract(row);
    if (item) out.push(item);
  }
  return out;
}

export async function fetchGateFuturesContracts(
  restBaseUrl = 'https://api.gateio.ws',
  timeoutMs = 60000,
): Promise<Instrument[]> {
  const base = restBaseUrl.replace(/\/$/, '');
  const res = await fetch(`${base}${GATE_FUTURES_PATH}/contracts`, {
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Gate contracts HTTP ${res.status}`);
  return parseGateFuturesContracts(await res.json());
}

/** Looks up one perpetual (`BTC_USDT`); null when Gate has no such contract. */
export async function fetchGateFuturesContract(
  contract: string,
  restBaseUrl = 'https://api.gateio.ws',
  timeoutMs = 4000,
): Promise<Instrument | null> {
  const base = restBaseUrl.replace(/\/$/, '');
  const res = await fetch(`${base}${GATE_FUTURES_PATH}/contracts/${encodeURIComponent(contract)}`, {
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status === 400 || res.status === 404) return null;
  if (!res.ok) throw new Error(`Gate contract HTTP ${res.status}`);
  return parseGateFuturesContract(await res.json());
}

async function contractMultiplier(contract: string, restBaseUrl: string): Promise<number> {
  const known = multiplierByContract.get(contract);
  if (known) return known;
  await fetchGateFuturesContract(contract, restBaseUrl).catch(() => null);
  return multiplierByContract.get(contract) ?? 1;
}

/** Gate futures candlestick: `{ t (sec), o, h, l, c, v (contracts), sum (quote) }`. */
export function parseGateFuturesKlineRow(raw: unknown, multiplier = 1): Candle | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const timestamp = Number(row.t) * 1000;
  const open = Number(row.o);
  const high = Number(row.h);
  const low = Number(row.l);
  const close = Number(row.c);
  if (![timestamp, open, high, low, close].every(Number.isFinite)) return null;
  const size = Number(row.v);
  const turnover = Number(row.sum);
  return {
    timestamp,
    open,
    high,
    low,
    close,
    volume: Number.isFinite(size) ? size * multiplier : 0,
    turnover: Number.isFinite(turnover) ? turnover : 0,
  };
}

async function fetchGateFuturesKlines(
  symbol: string,
  timeframe: Timeframe,
  limit: number,
  endTime: number | undefined,
  restBaseUrl: string,
): Promise<Candle[]> {
  const base = restBaseUrl.replace(/\/$/, '');
  const contract = toGateContract(symbol);
  const interval = GATE_INTERVAL_MAP[timeframe] ?? '1d';
  const clampedLimit = Math.min(Math.max(1, limit), 1999);
  const params = new URLSearchParams({ contract, interval, limit: String(clampedLimit) });
  if (endTime && Number.isFinite(endTime)) {
    params.set('to', String(Math.floor((endTime - 1) / 1000)));
  }
  const [res, multiplier] = await Promise.all([
    fetch(`${base}${GATE_FUTURES_PATH}/candlesticks?${params.toString()}`, {
      signal: AbortSignal.timeout(10000),
    }),
    contractMultiplier(contract, restBaseUrl),
  ]);
  if (!res.ok) throw new Error(`Gate futures klines HTTP ${res.status}`);
  const rows = (await res.json()) as unknown;
  if (!Array.isArray(rows)) return [];
  const out: Candle[] = [];
  for (const row of rows) {
    const c = parseGateFuturesKlineRow(row, multiplier);
    if (c && (!endTime || c.timestamp < endTime)) out.push(c);
  }
  out.sort((a, b) => a.timestamp - b.timestamp);
  // With `to`, Gate returns limit + 1 bars.
  return out.slice(-clampedLimit);
}

const gateUtc0Open = new Map<string, { day: number; open: number }>();

async function fetchGateFuturesUtc0Open(contract: string, restBaseUrl: string): Promise<number | null> {
  const day = Math.floor(Date.now() / 86_400_000);
  const cached = gateUtc0Open.get(contract);
  if (cached && cached.day === day) return cached.open;
  const base = restBaseUrl.replace(/\/$/, '');
  const res = await fetch(
    `${base}${GATE_FUTURES_PATH}/candlesticks?contract=${encodeURIComponent(contract)}&interval=1d&limit=1`,
    { signal: AbortSignal.timeout(6000) },
  );
  if (!res.ok) return null;
  const rows = (await res.json()) as unknown;
  const bar = Array.isArray(rows) && rows.length > 0 ? parseGateFuturesKlineRow(rows[rows.length - 1]) : null;
  if (!bar || !(bar.open > 0) || Math.floor(bar.timestamp / 86_400_000) !== day) return null;
  gateUtc0Open.set(contract, { day, open: bar.open });
  return bar.open;
}

async function fetchGateFuturesQuotes(
  symbols: string[],
  restBaseUrl: string,
  basis: CryptoChangeBasis,
): Promise<Record<string, Quote>> {
  const base = restBaseUrl.replace(/\/$/, '');
  const quotes: Record<string, Quote> = {};
  await Promise.allSettled(
    symbols.map(async (sym) => {
      const contract = toGateContract(sym);
      const res = await fetch(
        `${base}${GATE_FUTURES_PATH}/tickers?contract=${encodeURIComponent(contract)}`,
        { signal: AbortSignal.timeout(6000) },
      );
      if (!res.ok) return;
      const rows = (await res.json()) as Array<Record<string, string>>;
      const row = rows?.[0];
      if (!row) return;
      const price = Number(row.last);
      if (!Number.isFinite(price)) return;
      const changePercent = Number(row.change_percentage);
      let prevClose =
        Number.isFinite(changePercent) && changePercent !== -100
          ? price / (1 + changePercent / 100)
          : price;
      if (basis === 'utc0') {
        const open = await fetchGateFuturesUtc0Open(contract, restBaseUrl).catch(() => null);
        if (open) prevClose = open;
      }
      const change = price - prevClose;
      quotes[sym] = {
        id: sym,
        symbol: sym,
        name: sym,
        price,
        prevClose,
        change,
        changePercent: prevClose > 0 ? (change / prevClose) * 100 : 0,
        high: Number(row.high_24h),
        low: Number(row.low_24h),
        volume: Number(row.volume_24h_base),
        updatedAt: Date.now(),
      };
    }),
  );
  return quotes;
}

function parseGateFuturesDepthSide(rows: unknown, side: 'bid' | 'ask', multiplier: number): OrderBookLevel[] {
  if (!Array.isArray(rows)) return [];
  const levels: OrderBookLevel[] = [];
  for (const row of rows) {
    const obj = row as { p?: unknown; s?: unknown } | null;
    const price = Number(obj?.p);
    const volume = Number(obj?.s) * multiplier;
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(volume) || volume <= 0) continue;
    levels.push({ price, volume });
  }
  levels.sort((a, b) => (side === 'bid' ? b.price - a.price : a.price - b.price));
  return levels;
}

export function parseGateFuturesOrderBook(
  raw: unknown,
  multiplier = 1,
): { bids: OrderBookLevel[]; asks: OrderBookLevel[] } | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as { bids?: unknown; asks?: unknown };
  const bids = parseGateFuturesDepthSide(obj.bids, 'bid', multiplier);
  const asks = parseGateFuturesDepthSide(obj.asks, 'ask', multiplier);
  if (bids.length === 0 && asks.length === 0) return null;
  return { bids, asks };
}

/** Futures trades carry a signed `size`: positive = taker buy, negative = taker sell. */
export function parseGateFuturesTrades(raw: unknown, multiplier = 1): TradeTick[] {
  if (!Array.isArray(raw)) return [];
  const trades: TradeTick[] = [];
  for (const item of raw) {
    const row = item as { id?: unknown; create_time_ms?: unknown; create_time?: unknown; size?: unknown; price?: unknown } | null;
    if (!row) continue;
    const price = Number(row.price);
    const size = Number(row.size);
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(size) || size === 0) continue;
    const sec = Number(row.create_time_ms ?? row.create_time);
    const time = Number.isFinite(sec) && sec > 0 ? Math.round(sec * 1000) : Date.now();
    const volume = Math.abs(size) * multiplier;
    const id = row.id !== undefined && row.id !== null ? String(row.id) : `${time}-${price}-${volume}`;
    trades.push({ id, time, price, volume, side: size > 0 ? 'buy' : 'sell' });
  }
  trades.sort((a, b) => b.time - a.time);
  return trades.slice(0, 50);
}

async function fetchGateFuturesOrderBook(
  symbol: string,
  limit: number,
  restBaseUrl: string,
): Promise<{ bids: OrderBookLevel[]; asks: OrderBookLevel[] }> {
  const base = restBaseUrl.replace(/\/$/, '');
  const contract = toGateContract(symbol);
  const clamped = Math.min(Math.max(5, limit), 300);
  const [res, multiplier] = await Promise.all([
    fetch(`${base}${GATE_FUTURES_PATH}/order_book?contract=${encodeURIComponent(contract)}&limit=${clamped}`, {
      signal: AbortSignal.timeout(5000),
    }),
    contractMultiplier(contract, restBaseUrl),
  ]);
  if (!res.ok) throw new Error(`Gate futures order_book HTTP ${res.status}`);
  const parsed = parseGateFuturesOrderBook(await res.json(), multiplier);
  if (!parsed) throw new Error('Gate futures order_book empty');
  return parsed;
}

async function fetchGateFuturesRecentTrades(
  symbol: string,
  limit: number,
  restBaseUrl: string,
): Promise<TradeTick[]> {
  const base = restBaseUrl.replace(/\/$/, '');
  const contract = toGateContract(symbol);
  const clamped = Math.min(Math.max(1, limit), 100);
  const [res, multiplier] = await Promise.all([
    fetch(`${base}${GATE_FUTURES_PATH}/trades?contract=${encodeURIComponent(contract)}&limit=${clamped}`, {
      signal: AbortSignal.timeout(5000),
    }),
    contractMultiplier(contract, restBaseUrl),
  ]);
  if (!res.ok) throw new Error(`Gate futures trades HTTP ${res.status}`);
  return parseGateFuturesTrades(await res.json(), multiplier);
}
