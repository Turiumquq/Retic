import type { Quote, QuoteSource } from './types.js';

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
  if (!prev) return incoming;
  if (incoming.priceOnly && incoming.extendedSession) {
    const refClose = prev.price > 0 ? prev.price : incoming.prevClose;
    const extChange = incoming.price - refClose;
    return {
      ...prev,
      updatedAt: incoming.updatedAt,
      extendedQuote: {
        session: incoming.extendedSession,
        price: incoming.price,
        change: extChange,
        changePercent: refClose > 0 ? (extChange / refClose) * 100 : 0,
        volume: prev.extendedQuote?.session === incoming.extendedSession
          ? prev.extendedQuote.volume
          : undefined,
        updatedAt: incoming.updatedAt,
      },
    };
  }
  if (!incoming.priceOnly) {
    // Preserve existing extended-hours quote when a regular-only push (e.g. Eastmoney SSE)
    // refreshes the main snapshot without extended-hours fields.
    if (!incoming.extendedQuote && prev.extendedQuote && incoming.quoteSource === 'eastmoney') {
      return { ...incoming, extendedQuote: prev.extendedQuote };
    }
    return incoming;
  }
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

interface QuoteBasisAnchor {
  prevClose: number;
  source: QuoteSource;
  isDegenerate: boolean;
  lastRawPrevCloseBySource: Partial<Record<QuoteSource, number>>;
}

const MAX_BASIS_DRIFT_RATIO = 0.15;

function isDegenerateRef(q: Quote): boolean {
  return (
    !(q.prevClose > 0) ||
    (q.prevClose === q.price && q.change === 0 && q.changePercent === 0)
  );
}

function samePrice(a: number, b: number): boolean {
  if (a === b) return true;
  const denom = Math.max(Math.abs(a), Math.abs(b), 1);
  return Math.abs(a - b) / denom < 1e-6;
}

/**
 * Keeps each instrument's `prevClose` (and therefore change / changePercent)
 * consistent when quotes fail over or switch between providers (e.g. Eastmoney
 * <-> MT5, Futu <-> Eastmoney, Eastmoney <-> Tencent/Sina) within the same
 * trading day, while still allowing same-source updates and genuine day
 * rollovers to refresh the reference.
 */
export class QuoteBasisStabilizer {
  private readonly anchors = new Map<string, QuoteBasisAnchor>();

  stabilize(quote: Quote, source: QuoteSource): Quote {
    if (quote.priceOnly) {
      return { ...quote, quoteSource: source };
    }

    const rawPrev = quote.prevClose;
    const incomingDegenerate = isDegenerateRef(quote);
    const existing = this.anchors.get(quote.id);

    if (!existing) {
      if (rawPrev > 0) {
        this.anchors.set(quote.id, {
          prevClose: rawPrev,
          source,
          isDegenerate: incomingDegenerate,
          lastRawPrevCloseBySource: { [source]: rawPrev },
        });
      }
      return { ...quote, quoteSource: source };
    }

    // Same source owns the anchor: always accept updates (day rollovers / rolling 24h)
    if (existing.source === source) {
      if (rawPrev > 0) {
        existing.prevClose = rawPrev;
        existing.isDegenerate = incomingDegenerate;
        existing.lastRawPrevCloseBySource[source] = rawPrev;
      }
      return { ...quote, quoteSource: source };
    }

    // Upgrade if the previous anchor only had a placeholder prevClose === price
    if (existing.isDegenerate && !incomingDegenerate && rawPrev > 0) {
      this.anchors.set(quote.id, {
        prevClose: rawPrev,
        source,
        isDegenerate: false,
        lastRawPrevCloseBySource: { [source]: rawPrev },
      });
      return { ...quote, quoteSource: source };
    }

    const prevRawForSource = existing.lastRawPrevCloseBySource[source];
    if (rawPrev > 0) {
      // Secondary source itself changed its prevClose -> genuine day rollover
      if (prevRawForSource !== undefined && !samePrice(prevRawForSource, rawPrev)) {
        this.anchors.set(quote.id, {
          prevClose: rawPrev,
          source,
          isDegenerate: incomingDegenerate,
          lastRawPrevCloseBySource: { [source]: rawPrev },
        });
        return { ...quote, quoteSource: source };
      }
      existing.lastRawPrevCloseBySource[source] = rawPrev;

      // Large scale divergence (split or mismatched contract) -> adopt incoming basis
      const drift = Math.abs(rawPrev - existing.prevClose) / existing.prevClose;
      if (drift >= MAX_BASIS_DRIFT_RATIO) {
        this.anchors.set(quote.id, {
          prevClose: rawPrev,
          source,
          isDegenerate: incomingDegenerate,
          lastRawPrevCloseBySource: { [source]: rawPrev },
        });
        return { ...quote, quoteSource: source };
      }
    }

    const ref = existing.prevClose;
    const change = quote.price - ref;
    return {
      ...quote,
      prevClose: ref,
      change,
      changePercent: ref > 0 ? (change / ref) * 100 : 0,
      quoteSource: source,
    };
  }

  clearSources(sources: readonly QuoteSource[]): void {
    const set = new Set<QuoteSource>(sources);
    for (const [id, anchor] of this.anchors.entries()) {
      if (set.has(anchor.source)) {
        this.anchors.delete(id);
        continue;
      }
      for (const s of sources) {
        delete anchor.lastRawPrevCloseBySource[s];
      }
    }
  }

  clear(): void {
    this.anchors.clear();
  }
}
