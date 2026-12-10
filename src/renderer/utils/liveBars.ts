/**
 * Live bars reach the chart in batches (one per frame) and may correct or fill bars
 * behind the last one: a late final minute, or bars backfilled after a dropped stream.
 * klinecharts only appends or replaces its last bar, so older bars go through here.
 */

type Stamped = { timestamp: number };

/**
 * Puts a bar older than the list's last into `list` in place: replaces the bar with the
 * same timestamp, or inserts it in time order. Returns false (list untouched) when the
 * bar is not older than the last one, or predates the first loaded bar.
 */
export function placeOlderBar<T extends Stamped>(list: T[], bar: T): boolean {
  const n = list.length;
  if (n === 0) return false;
  if (bar.timestamp >= list[n - 1].timestamp) return false;
  if (bar.timestamp < list[0].timestamp) return false;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].timestamp < bar.timestamp) lo = mid + 1;
    else hi = mid;
  }
  if (list[lo].timestamp === bar.timestamp) list[lo] = bar;
  else list.splice(lo, 0, bar);
  return true;
}

/** Collects bars between frames; a newer copy of the same bar replaces the older. */
export class LiveBarBuffer<T extends Stamped> {
  private readonly bars = new Map<number, T>();

  add(bar: T): void {
    this.bars.set(bar.timestamp, bar);
  }

  /** Everything collected, oldest first; empties the buffer. */
  drain(): T[] {
    const out = Array.from(this.bars.values()).sort((a, b) => a.timestamp - b.timestamp);
    this.bars.clear();
    return out;
  }

  clear(): void {
    this.bars.clear();
  }

  get size(): number {
    return this.bars.size;
  }
}

/**
 * Merges a freshly fetched series into the bars on screen without reloading: bars
 * behind the last one are replaced or inserted in place, and bars after it are
 * returned for the caller to append (through the chart, so it scrolls and redraws).
 * The last bar on screen is left to the live stream (its price is newer than a
 * fetch's) unless the fetch has bars after it, which means it has closed. Returns null
 * when the fetch does not reach back to the last bar (a gap only a full reload closes).
 */
export function mergeFetchedBars<T extends Stamped>(
  list: T[],
  fetched: T[],
): { append: T[]; changedOlder: boolean } | null {
  if (list.length === 0 || fetched.length === 0) return null;
  const lastTs = list[list.length - 1].timestamp;
  if (fetched[0].timestamp > lastTs) return null;
  let changedOlder = false;
  const append: T[] = [];
  let closedLast: T | null = null;
  for (const bar of fetched) {
    if (bar.timestamp > lastTs) append.push(bar);
    else if (bar.timestamp === lastTs) closedLast = bar;
    else if (placeOlderBar(list, bar)) changedOlder = true;
  }
  if (append.length > 0 && closedLast) {
    list[list.length - 1] = closedLast;
    changedOlder = true;
  }
  return { append, changedOlder };
}
