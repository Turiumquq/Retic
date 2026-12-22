import type { OrderBookLevel } from './types.js';

export interface CumulativeBookLevel extends OrderBookLevel {
  cumulative: number;
  notional: number;
}

export interface BookMetrics {
  bestBid: number | null;
  bestAsk: number | null;
  spread: number | null;
  spreadPercent: number | null;
  spreadBps: number | null;
  bidTotal: number;
  askTotal: number;
  bidRatio: number;
  askRatio: number;
  imbalancePercent: number;
  imbalanceDiff: number;
}

function stepDecimals(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 2;
  if (step >= 1) return 0;
  const s = step.toExponential(6);
  const expMatch = s.match(/e-(\d+)$/);
  if (expMatch) {
    const raw = step.toFixed(Math.min(10, Number(expMatch[1]) + 2)).replace(/0+$/, '');
    const dot = raw.indexOf('.');
    return dot >= 0 ? raw.length - dot - 1 : 0;
  }
  const str = String(step);
  const dot = str.indexOf('.');
  return dot >= 0 ? str.length - dot - 1 : 0;
}

function roundToStepDecimals(value: number, step: number): number {
  const decimals = stepDecimals(step);
  return Number(value.toFixed(decimals));
}

export function computeTickSteps(basePrecision: number, refPrice?: number): number[] {
  const clamped = Math.max(0, Math.min(8, Math.trunc(basePrecision)));
  const base = Number((10 ** -clamped).toFixed(clamped));
  // 1-5-10 sequence: deep books get usable in-between groupings (0.05, 0.5, 5).
  const rawSteps = [
    base,
    Number((base * 5).toFixed(clamped)),
    Number((base * 10).toFixed(Math.max(0, clamped - 1))),
    Number((base * 50).toFixed(Math.max(0, clamped - 1))),
    Number((base * 100).toFixed(Math.max(0, clamped - 2))),
    Number((base * 500).toFixed(Math.max(0, clamped - 2))),
    Number((base * 1000).toFixed(Math.max(0, clamped - 3))),
  ];

  if (typeof refPrice === 'number' && Number.isFinite(refPrice) && refPrice >= 1000) {
    rawSteps.push(Number((base * 5).toFixed(clamped)));
    rawSteps.push(Number((base * 50).toFixed(Math.max(0, clamped - 1))));
    rawSteps.push(50);
    if (refPrice >= 10000) {
      rawSteps.push(100);
    }
  }

  const unique = new Set<number>();
  for (const s of rawSteps) {
    if (Number.isFinite(s) && s > 0 && s >= base - 1e-12) {
      if (typeof refPrice === 'number' && Number.isFinite(refPrice) && refPrice > 0 && s > refPrice * 0.25) {
        continue;
      }
      unique.add(s);
    }
  }
  if (unique.size === 0) unique.add(base);
  return Array.from(unique).sort((a, b) => a - b);
}

export function aggregateOrderBookLevels(
  levels: OrderBookLevel[],
  step: number,
  side: 'bid' | 'ask',
  maxLevels = 20,
  dropPartial = true,
): OrderBookLevel[] {
  if (!Array.isArray(levels) || levels.length === 0) return [];
  const safeStep = Number.isFinite(step) && step > 0 ? step : 0.01;
  const buckets = new Map<number, { volume: number; orderCount: number; hasOrderCount: boolean }>();
  let validCount = 0;

  for (const lvl of levels) {
    if (!Number.isFinite(lvl.price) || lvl.price <= 0 || !Number.isFinite(lvl.volume) || lvl.volume < 0) {
      continue;
    }
    validCount += 1;
    const rawBucket =
      side === 'bid'
        ? Math.floor(lvl.price / safeStep + 1e-9) * safeStep
        : Math.ceil(lvl.price / safeStep - 1e-9) * safeStep;
    const bucketPrice = roundToStepDecimals(rawBucket, safeStep);
    if (bucketPrice <= 0) continue;

    const existing = buckets.get(bucketPrice);
    const cnt = typeof lvl.orderCount === 'number' && Number.isFinite(lvl.orderCount) ? lvl.orderCount : 0;
    const hasCnt = typeof lvl.orderCount === 'number' && Number.isFinite(lvl.orderCount);
    if (existing) {
      existing.volume += lvl.volume;
      existing.orderCount += cnt;
      existing.hasOrderCount = existing.hasOrderCount || hasCnt;
    } else {
      buckets.set(bucketPrice, {
        volume: lvl.volume,
        orderCount: cnt,
        hasOrderCount: hasCnt,
      });
    }
  }

  const out: OrderBookLevel[] = [];
  for (const [price, agg] of buckets.entries()) {
    out.push(
      agg.hasOrderCount
        ? { price, volume: agg.volume, orderCount: agg.orderCount }
        : { price, volume: agg.volume },
    );
  }

  out.sort((a, b) => (side === 'bid' ? b.price - a.price : a.price - b.price));
  const limit = Math.max(1, maxLevels);
  // The fetched depth usually ends inside the farthest bucket, so that bucket only holds
  // part of its price range. Drop it unless a further bucket proves it is complete.
  if (dropPartial && out.length <= limit && out.length > 1 && out.length < validCount) {
    out.pop();
  }
  return out.slice(0, limit);
}

/** Keeps grouping steps that still yield at least `minLevels` rows on both sides. */
export function filterUsableTickSteps(
  steps: number[],
  bids: OrderBookLevel[],
  asks: OrderBookLevel[],
  minLevels: number,
): number[] {
  if (steps.length === 0) return steps;
  const usable = steps.filter((step, idx) => {
    if (idx === 0) return true;
    const b = aggregateOrderBookLevels(bids, step, 'bid', minLevels);
    const a = aggregateOrderBookLevels(asks, step, 'ask', minLevels);
    return (bids.length === 0 || b.length >= minLevels) && (asks.length === 0 || a.length >= minLevels);
  });
  return usable;
}

export function computeCumulativeLevels(
  levels: OrderBookLevel[],
  maxLevels: number,
): {
  rows: CumulativeBookLevel[];
  maxCumulative: number;
  maxSingle: number;
} {
  const sliced = levels.slice(0, Math.max(0, maxLevels));
  const rows: CumulativeBookLevel[] = [];
  let cumulative = 0;
  let notional = 0;
  let maxSingle = 0;

  for (const lvl of sliced) {
    const vol = Number.isFinite(lvl.volume) && lvl.volume > 0 ? lvl.volume : 0;
    cumulative += vol;
    notional += lvl.price * vol;
    if (vol > maxSingle) maxSingle = vol;
    rows.push({
      ...lvl,
      volume: vol,
      cumulative,
      notional,
    });
  }

  return {
    rows,
    maxCumulative: cumulative,
    maxSingle,
  };
}

export function computeBookMetrics(
  bids: OrderBookLevel[],
  asks: OrderBookLevel[],
  maxLevels = 20,
): BookMetrics {
  const bestBid = bids.length > 0 && Number.isFinite(bids[0].price) ? bids[0].price : null;
  const bestAsk = asks.length > 0 && Number.isFinite(asks[0].price) ? asks[0].price : null;

  const spread =
    bestBid !== null && bestAsk !== null && bestAsk >= bestBid
      ? bestAsk - bestBid
      : null;
  const mid =
    bestBid !== null && bestAsk !== null && bestBid > 0 && bestAsk > 0
      ? (bestBid + bestAsk) / 2
      : null;
  const spreadPercent = spread !== null && mid && mid > 0 ? (spread / mid) * 100 : null;
  const spreadBps = spreadPercent !== null ? spreadPercent * 100 : null;

  let bidTotal = 0;
  for (const b of bids.slice(0, maxLevels)) {
    if (Number.isFinite(b.volume) && b.volume > 0) bidTotal += b.volume;
  }
  let askTotal = 0;
  for (const a of asks.slice(0, maxLevels)) {
    if (Number.isFinite(a.volume) && a.volume > 0) askTotal += a.volume;
  }

  const sum = bidTotal + askTotal;
  const bidRatio = sum > 0 ? (bidTotal / sum) * 100 : 50;
  const askRatio = sum > 0 ? (askTotal / sum) * 100 : 50;
  const imbalanceDiff = bidTotal - askTotal;
  const imbalancePercent = sum > 0 ? (imbalanceDiff / sum) * 100 : 0;

  return {
    bestBid,
    bestAsk,
    spread,
    spreadPercent,
    spreadBps,
    bidTotal,
    askTotal,
    bidRatio,
    askRatio,
    imbalancePercent,
    imbalanceDiff,
  };
}

/** Height-driven level count for L2 books, so the ladder fits without a scrollbar. */
export const ORDER_BOOK_LEVEL_LIMITS = {
  both: { min: 3, max: 10, fallback: 8 },
  single: { min: 5, max: 20, fallback: 20 },
} as const;

export function fitOrderBookLevels(
  bodyHeight: number,
  rowHeight: number,
  stripHeight: number,
  mode: 'both' | 'single',
): number {
  const limits = ORDER_BOOK_LEVEL_LIMITS[mode];
  if (!(bodyHeight > 0) || !(rowHeight > 0)) return limits.fallback;
  const rowsSpace = Math.max(0, bodyHeight - Math.max(0, stripHeight));
  const perSide = mode === 'both' ? rowsSpace / 2 : rowsSpace;
  const fit = Math.floor(perSide / rowHeight);
  return Math.min(limits.max, Math.max(limits.min, fit));
}

/** Height the ladder leaves unused below its `rows`, handed to the section below it. */
export function orderBookSpareHeight(
  availableHeight: number,
  rowHeight: number,
  stripHeight: number,
  rows: number,
): number {
  if (!(availableHeight > 0) || !(rowHeight > 0)) return 0;
  const used = rows * rowHeight + Math.max(0, stripHeight);
  return Math.max(0, Math.floor(availableHeight - used));
}

/** Recent level counts, largest first; `key` names the book they belong to. */
export interface LevelCountHold {
  key: string;
  peaks: Array<{ count: number; at: number }>;
}

/**
 * Largest level count of the last `holdMs`. Thin books gain and lose a level on every
 * push; sizing them by this keeps the rows from jumping.
 */
export function holdLevelCount(
  hold: LevelCountHold,
  key: string,
  count: number,
  now: number,
  holdMs = 8000,
): number {
  if (hold.key !== key) {
    hold.key = key;
    hold.peaks = [];
  }
  const { peaks } = hold;
  while (peaks.length > 0 && peaks[peaks.length - 1].count <= count) peaks.pop();
  peaks.push({ count, at: now });
  while (now - peaks[0].at > holdMs) peaks.shift();
  return peaks[0].count;
}

export function formatBookVolume(
  vol: number,
  unitLabel: string,
  volumePrecision?: number,
): string {
  if (!Number.isFinite(vol) || vol <= 0) return '--';

  if (unitLabel === '手' || unitLabel === '股') {
    if (vol >= 1e8) return `${(vol / 1e8).toFixed(2)}亿`;
    if (vol >= 1e4) return `${(vol / 1e4).toFixed(2)}万`;
    return Math.round(vol).toLocaleString('en-US');
  }

  if (vol >= 1e6) return `${(vol / 1e6).toFixed(2)}M`;
  if (vol >= 1000) return `${(vol / 1000).toFixed(2)}K`;
  if (vol >= 100) return vol.toFixed(1);
  if (vol >= 1) {
    const dp = typeof volumePrecision === 'number' ? Math.min(3, Math.max(0, volumePrecision)) : 2;
    return vol.toFixed(dp);
  }
  const dp = typeof volumePrecision === 'number' ? Math.min(5, Math.max(2, volumePrecision)) : 4;
  return vol.toFixed(dp);
}

/** Best bid / ask gap: 0 is a real value (locked market), unlike a price of 0. */
export function formatBookSpread(spread: number, precision: number): string {
  return spread.toFixed(Math.max(0, Math.min(8, Math.trunc(precision))));
}

export function formatSpreadBps(bps: number): string {
  if (bps >= 10) return String(Math.round(bps));
  return bps > 0 && bps < 0.1 ? bps.toFixed(2) : bps.toFixed(1);
}

export function formatBookPrice(price: number, precision: number): string {
  if (!Number.isFinite(price) || price <= 0) return '--';
  const clamped = Math.max(0, Math.min(8, Math.trunc(precision)));
  return price.toFixed(clamped);
}
