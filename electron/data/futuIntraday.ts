import type { Candle, Timeframe } from '../../src/shared/types.js';
import { getUsEasternParts } from '../../src/shared/sessionUtils.js';
import { dedupAndSortCandles, mergeCandleGroup } from './resample.js';

/**
 * US intraday bars from FutuOpenD, all sessions (pre, regular, post, overnight).
 *
 * Futu stamps each bar at its close (09:31 for 09:30–09:31) in ET. The app stamps bars
 * at their open, so every Futu bar is shifted back to its start here. Futu's 1h bars
 * split at the regular open and close: …08:00–09:00, 09:00–09:30, 09:30–10:30 …
 * 14:30–15:30, 15:30–16:00, 16:00–17:00… Live bars are built from the 1m feed with the
 * same buckets, so they line up with the history.
 */

export const FUTU_US_INTRADAY_MINUTES: Partial<Record<Timeframe, number>> = {
  '1m': 1,
  '5m': 5,
  '15m': 15,
  '30m': 30,
  '1h': 60,
};

const MINUTE_MS = 60_000;

/** Hour bucket starts in ET minutes of day: whole hours, plus 09:30–16:00 on the half hour. */
const HOUR_BUCKET_STARTS: number[] = (() => {
  const starts = new Set<number>();
  for (let h = 0; h < 24; h += 1) {
    const m = h * 60;
    if (m <= 9 * 60 || m >= 16 * 60) starts.add(m);
  }
  for (let m = 9 * 60 + 30; m <= 15 * 60 + 30; m += 60) starts.add(m);
  starts.add(16 * 60);
  return Array.from(starts).sort((a, b) => a - b);
})();

export function isFutuUsIntradayTimeframe(tf: Timeframe): boolean {
  return FUTU_US_INTRADAY_MINUTES[tf] !== undefined;
}

/** Start (ms) of the bucket an open-stamped time falls in. */
export function futuUsBucketStartMs(openMs: number, tf: Timeframe): number {
  const minutes = FUTU_US_INTRADAY_MINUTES[tf] ?? 1;
  const base = openMs - (openMs % MINUTE_MS);
  const { minuteOfDay } = getUsEasternParts(base);
  if (minutes < 60) return base - (minuteOfDay % minutes) * MINUTE_MS;
  let start = 0;
  for (const s of HOUR_BUCKET_STARTS) {
    if (s <= minuteOfDay) start = s;
    else break;
  }
  return base - (minuteOfDay - start) * MINUTE_MS;
}

/** Open time of a Futu bar stamped at its close. */
export function futuUsBarOpenMs(closeMs: number, tf: Timeframe): number {
  const minutes = FUTU_US_INTRADAY_MINUTES[tf] ?? 1;
  if (minutes < 60) return closeMs - minutes * MINUTE_MS;
  // The bar ends on a bucket edge, so its open is the bucket holding the minute before.
  return futuUsBucketStartMs(closeMs - MINUTE_MS, tf);
}

/** ET wall-clock "YYYY-MM-DD HH:mm:00" for Futu history range bounds. */
export function formatFutuUsTime(ms: number): string {
  const { dateKey, minuteOfDay } = getUsEasternParts(ms);
  const hh = String(Math.floor(minuteOfDay / 60)).padStart(2, '0');
  const mm = String(minuteOfDay % 60).padStart(2, '0');
  return `${dateKey} ${hh}:${mm}:00`;
}

/** Buckets kept after a batch: the forming one plus a few finished ones for late minutes. */
const RETAINED_BUCKETS = 4;

/**
 * Builds bars of a timeframe from open-stamped 1m bars. A minute bar that arrives
 * again (live updates, reconciliation) replaces the earlier copy. The last few
 * finished buckets are kept, so a late final minute or a reconciliation batch after a
 * dropped connection still corrects or fills them.
 */
export class FutuMinuteBucketAggregator {
  private readonly buckets = new Map<number, Map<number, Candle>>();

  constructor(private readonly timeframe: Timeframe) {}

  /** Adds 1m bars; returns every bar that changed, oldest first. */
  ingest(bars: Candle[]): Candle[] {
    const changed = new Set<number>();
    const floor = this.buckets.size >= RETAINED_BUCKETS ? this.oldestBucketStart : null;
    for (const bar of dedupAndSortCandles(bars)) {
      const start = futuUsBucketStartMs(bar.timestamp, this.timeframe);
      if (floor !== null && start < floor) continue;
      let minutes = this.buckets.get(start);
      if (!minutes) {
        minutes = new Map<number, Candle>();
        this.buckets.set(start, minutes);
      }
      const prev = minutes.get(bar.timestamp);
      // A reconciliation fetch can lag the live feed for the forming minute.
      if (prev && prev.volume > bar.volume) continue;
      minutes.set(bar.timestamp, bar);
      changed.add(start);
    }
    const starts = this.sortedStarts();
    for (const start of starts.slice(0, Math.max(0, starts.length - RETAINED_BUCKETS))) {
      this.buckets.delete(start);
      changed.delete(start);
    }
    return Array.from(changed)
      .sort((a, b) => a - b)
      .map((start) => {
        const minutes = Array.from(this.buckets.get(start)!.values());
        return { ...mergeCandleGroup(dedupAndSortCandles(minutes)), timestamp: start };
      });
  }

  /** Start of the bar being built, or null before the first minute. */
  get currentBucketStart(): number | null {
    const starts = this.sortedStarts();
    return starts.length > 0 ? starts[starts.length - 1] : null;
  }

  /**
   * Where a reconciliation fetch should start: the bucket before the forming one, so
   * its final minute and anything missed between the two are fetched again.
   */
  get reconcileFromMs(): number | null {
    const starts = this.sortedStarts();
    if (starts.length === 0) return null;
    return starts.length >= 2 ? starts[starts.length - 2] : starts[0];
  }

  private get oldestBucketStart(): number | null {
    const starts = this.sortedStarts();
    return starts.length > 0 ? starts[0] : null;
  }

  private sortedStarts(): number[] {
    return Array.from(this.buckets.keys()).sort((a, b) => a - b);
  }
}
