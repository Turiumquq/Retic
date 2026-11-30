import type { Quote } from './types.js';

/**
 * Merge an incoming live quote into the stored one.
 *
 * Quotes flagged `priceOnly` come from a streaming K-line bar: their
 * prevClose/open describe the current bar, not the trading day. Letting them
 * overwrite the daily snapshot made change% and 昨收 jump back and forth
 * between the bar's move and the real daily move. For those we keep the daily
 * reference and only move the price (and widen the day's high/low).
 */
export function mergeLiveQuote(prev: Quote | undefined, incoming: Quote): Quote {
  if (!incoming.priceOnly || !prev) return incoming;
  const change = incoming.price - prev.prevClose;
  return {
    ...prev,
    price: incoming.price,
    change,
    changePercent: prev.prevClose > 0 ? (change / prev.prevClose) * 100 : 0,
    high: prev.high !== undefined ? Math.max(prev.high, incoming.price) : prev.high,
    low: prev.low !== undefined ? Math.min(prev.low, incoming.price) : prev.low,
    updatedAt: incoming.updatedAt,
  };
}
