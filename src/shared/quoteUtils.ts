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
    low:
      prev.low !== undefined
        ? prev.low > 0
          ? Math.min(prev.low, incoming.price)
          : incoming.price
        : prev.low,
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

export function isSameQuotePrice(a: number, b: number): boolean {
  return samePrice(a, b);
}

/**
 * True when an upstream provider (e.g. Sina ~09:00–09:15 ET) has prematurely
 * cleared regular-session fields before market open: prevClose === price,
 * change === 0, volume === 0, and open/high/low cleared (0 or placeholder price).
 */
export function isUsPreOpenClearedQuote(quote: Quote | undefined): boolean {
  if (!quote || !(quote.price > 0)) return false;
  if (quote.change !== 0 || quote.changePercent !== 0) return false;
  if (!samePrice(quote.prevClose, quote.price)) return false;
  if ((quote.volume ?? 0) > 0) return false;
  const openCleared =
    quote.open === undefined || quote.open <= 0 || samePrice(quote.open, quote.price);
  const highCleared =
    quote.high === undefined || quote.high <= 0 || samePrice(quote.high, quote.price);
  const lowCleared =
    quote.low === undefined || quote.low <= 0 || samePrice(quote.low, quote.price);
  return openCleared && highCleared && lowCleared;
}

/**
 * Reset regular-session intraday fields for the 5-minute US pre-open window
 * (09:25–09:30 ET) while keeping the closing reference price and any live
 * extended-hours (盘前) quote intact.
 */
export function clearUsQuoteForPreOpen(quote: Quote): Quote {
  const refPrice = quote.price > 0 ? quote.price : quote.prevClose;
  return {
    ...quote,
    price: refPrice,
    prevClose: refPrice,
    change: 0,
    changePercent: 0,
    open: 0,
    high: 0,
    low: 0,
    volume: 0,
  };
}

/**
 * Reconcile a live US regular-session quote from MT5 with an official US exchange
 * reference quote (e.g. Sina / Tencent).
 *
 * MT5 broker D1 candles roll over at broker server midnight (e.g. UTC+2 = 17:00 EST /
 * 18:00 EDT), so MT5's `prevClose` is a broker after-hours CFD price rather than the
 * official 16:00 ET regular-session closing price, and its day OHLCV includes overnight
 * / pre-market broker ticks. Keep MT5's real-time `price` so the watchlist stays in sync
 * with live MT5 K-line candles while anchoring `prevClose`, `change`, `changePercent`,
 * and regular-session OHLCV to the official US exchange feed.
 */
export function reconcileUsRegularMt5Quote(
  mt5Quote: Quote,
  officialRef: Quote | undefined,
): Quote {
  // MT5 volume for a US stock CFD is tick volume, not shares: only the official one shows.
  if (!officialRef || !(officialRef.prevClose > 0)) {
    return { ...mt5Quote, volume: undefined, extendedQuote: undefined };
  }
  const price = mt5Quote.price > 0 ? mt5Quote.price : officialRef.price;
  const prevClose = officialRef.prevClose;
  const change = price - prevClose;
  const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;
  const open =
    officialRef.open !== undefined && officialRef.open > 0 ? officialRef.open : price;
  const high =
    officialRef.high !== undefined && officialRef.high > 0
      ? Math.max(officialRef.high, price)
      : price;
  const low =
    officialRef.low !== undefined && officialRef.low > 0
      ? Math.min(officialRef.low, price)
      : price;
  const volume =
    officialRef.volume !== undefined && officialRef.volume > 0 ? officialRef.volume : undefined;

  return {
    ...mt5Quote,
    price,
    prevClose,
    change,
    changePercent,
    open,
    high,
    low,
    volume,
    extendedQuote: undefined,
  };
}

function isContradictoryPrevClose(q: Quote): boolean {
  return q.prevClose > 0 && samePrice(q.prevClose, q.price) && Math.abs(q.change) > 1e-6;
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

  /**
   * `primary`: `source` is the instrument's own feed (e.g. MT5 for `mt5:NAS100`).
   * Its prevClose always replaces an anchor a fallback feed set while the primary
   * was unavailable; otherwise a fallback's stale basis (say, a free index feed
   * still quoting the day before yesterday's close before the US open) sticks for
   * the whole day because the primary's own prevClose never changes again.
   */
  stabilize(quote: Quote, source: QuoteSource, opts?: { primary?: boolean }): Quote {
    if (quote.priceOnly) {
      return { ...quote, quoteSource: source };
    }

    const existing = this.anchors.get(quote.id);
    if (isContradictoryPrevClose(quote)) {
      if (existing && existing.prevClose > 0) {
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
      return { ...quote, quoteSource: source };
    }

    const rawPrev = quote.prevClose;
    const incomingDegenerate = isDegenerateRef(quote);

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

    // The instrument's own feed takes the anchor back from a fallback feed.
    // Upgrade if the previous anchor only had a placeholder prevClose === price
    if (
      (opts?.primary || existing.isDegenerate) &&
      !incomingDegenerate &&
      rawPrev > 0
    ) {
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

  clearIds(ids: Iterable<string>): void {
    for (const id of ids) {
      this.anchors.delete(id);
    }
  }

  clear(): void {
    this.anchors.clear();
  }
}
