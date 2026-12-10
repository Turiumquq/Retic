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
