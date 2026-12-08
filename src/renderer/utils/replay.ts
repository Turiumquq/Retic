import type { Timeframe } from '../../shared/types.js';
import { parseTimeframe } from '../../shared/timeframeUtils.js';

const MINUTE_MS = 60_000;

/** Approximate length of one bar; months count as 30 days. */
export function timeframeSpanMs(tf: Timeframe): number {
  return (parseTimeframe(tf)?.approxMinutes ?? 1440) * MINUTE_MS;
}

/** Bars are stamped at their open; a bar is finished at open + span. */
export function barCloseTime(timestamp: number, tf: Timeframe): number {
  return timestamp + timeframeSpanMs(tf);
}

/**
 * Index of the last bar already finished at `anchor` (a close time), or -1.
 * Used when switching timeframe mid-replay: the bar still forming at the
 * anchor is not shown yet. A weekly bar counts as finished after Friday's
 * daily bar (one day before the next week's stamp).
 */
export function replayIndexAtAnchor(
  bars: ReadonlyArray<{ timestamp: number }>,
  anchor: number,
  tf: Timeframe,
): number {
  const span = timeframeSpanMs(tf) - (parseTimeframe(tf)?.unit === 'w' ? MINUTE_MS * 1440 : 0);
  let lo = 0;
  let hi = bars.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].timestamp + span <= anchor) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/** First bar opening at or after `time`, or -1 when every bar is earlier. */
export function replayIndexAtOrAfter(bars: ReadonlyArray<{ timestamp: number }>, time: number): number {
  let lo = 0;
  let hi = bars.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].timestamp >= time) {
      found = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  return found;
}

// ---- Simulated trading (one instrument, one net position) ----

export interface SimFill {
  time: number;
  side: 'buy' | 'sell';
  qty: number;
  price: number;
  /** Profit realized by the part of this fill that reduced the position. */
  realized?: number;
  /** Filled on a daily or longer bar: show the date without a time. */
  dateOnly?: boolean;
}

export interface SimState {
  /** Signed net position: > 0 long, < 0 short. */
  qty: number;
  avgPrice: number;
  realized: number;
  fills: SimFill[];
}

export const EMPTY_SIM: SimState = { qty: 0, avgPrice: 0, realized: 0, fills: [] };

const round = (v: number) => Math.round(v * 1e8) / 1e8;

export function simOrder(s: SimState, side: 'buy' | 'sell', qty: number, price: number, time: number): SimState {
  if (!(qty > 0) || !(price > 0)) return s;
  const signed = side === 'buy' ? qty : -qty;
  let { qty: pos, avgPrice } = s;
  let realized: number | undefined;
  if (pos !== 0 && Math.sign(pos) !== Math.sign(signed)) {
    const closing = Math.min(Math.abs(pos), qty);
    realized = round(closing * (price - avgPrice) * Math.sign(pos));
    pos = round(pos + Math.sign(signed) * closing);
    const rest = qty - closing;
    if (pos === 0) avgPrice = 0;
    if (rest > 0) {
      pos = round(Math.sign(signed) * rest);
      avgPrice = price;
    }
  } else {
    const next = round(pos + signed);
    avgPrice = round((Math.abs(pos) * avgPrice + qty * price) / Math.abs(next));
    pos = next;
  }
  const fill: SimFill = { time, side, qty, price, ...(realized !== undefined ? { realized } : {}) };
  return { qty: pos, avgPrice, realized: round(s.realized + (realized ?? 0)), fills: [...s.fills, fill] };
}

export function simFlatten(s: SimState, price: number, time: number): SimState {
  if (s.qty === 0) return s;
  return simOrder(s, s.qty > 0 ? 'sell' : 'buy', Math.abs(s.qty), price, time);
}

export function simUnrealized(s: SimState, price: number): number {
  return s.qty === 0 ? 0 : round(s.qty * (price - s.avgPrice));
}

export interface SimStats {
  fills: number;
  closes: number;
  winRate: number | null;
  total: number;
  maxDrawdown: number;
}

/** `equity` is realized + unrealized P&L sampled at each replayed bar. */
export function simStats(s: SimState, equity: readonly number[], lastPrice: number): SimStats {
  const closes = s.fills.filter((f) => f.realized !== undefined);
  const wins = closes.filter((f) => (f.realized ?? 0) > 0).length;
  let peak = 0;
  let maxDrawdown = 0;
  for (const e of [...equity, s.realized + simUnrealized(s, lastPrice)]) {
    peak = Math.max(peak, e);
    maxDrawdown = Math.max(maxDrawdown, peak - e);
  }
  return {
    fills: s.fills.length,
    closes: closes.length,
    winRate: closes.length > 0 ? wins / closes.length : null,
    total: round(s.realized + simUnrealized(s, lastPrice)),
    maxDrawdown: round(maxDrawdown),
  };
}
