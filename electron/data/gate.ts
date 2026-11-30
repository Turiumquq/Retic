import type {
  Candle,
  CryptoChangeBasis,
  OrderBookLevel,
  Quote,
  Timeframe,
  TradeTick,
} from '../../src/shared/types.js';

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
