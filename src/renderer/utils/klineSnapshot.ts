import type { Candle, Timeframe } from '../../shared/types.js';
import { mayHaveNewBar, parseTimeframe } from '../../shared/timeframeUtils.js';

/**
 * Last loaded bars per chart key, kept for the session so switching back to a
 * symbol or timeframe draws at once while a fresh copy loads in the background.
 */
interface Snapshot {
  bars: Candle[];
  savedAt: number;
}

const MAX_ENTRIES = 40;
/** A snapshot older than this many bar periods is not worth showing. */
const MAX_AGE_BARS = 200;
const MAX_AGE_MS = 24 * 3600_000;

const snapshots = new Map<string, Snapshot>();

export function saveKlineSnapshot(key: string, bars: Candle[], now = Date.now()): void {
  if (bars.length === 0) return;
  snapshots.delete(key);
  snapshots.set(key, { bars, savedAt: now });
  while (snapshots.size > MAX_ENTRIES) {
    const oldest = snapshots.keys().next().value;
    if (oldest === undefined) break;
    snapshots.delete(oldest);
  }
}

export function getKlineSnapshot(
  key: string,
  timeframe: Timeframe,
  now = Date.now(),
): Candle[] | null {
  const hit = snapshots.get(key);
  if (!hit) return null;
  const minutes = parseTimeframe(timeframe)?.approxMinutes ?? 60;
  const maxAge = Math.min(MAX_AGE_BARS * minutes * 60_000, MAX_AGE_MS);
  if (now - hit.savedAt > maxAge || mayHaveNewBar(hit.savedAt, now, minutes)) {
    snapshots.delete(key);
    return null;
  }
  // refresh LRU position
  snapshots.delete(key);
  snapshots.set(key, hit);
  return hit.bars;
}

/**
 * True when the fresh series has bars the snapshot lacks, so the chart must be
 * reloaded. A changed price on the same last bar is left to the live stream.
 */
export function snapshotIsBehind(snapshot: Candle[], fresh: Candle[]): boolean {
  if (fresh.length === 0) return false;
  if (snapshot.length === 0) return true;
  return fresh[fresh.length - 1].timestamp !== snapshot[snapshot.length - 1].timestamp;
}

/**
 * True when the fresh series has bars inside the snapshot's span that the snapshot
 * lacks: it came from a source with fewer sessions (regular hours only while Futu was
 * down). Merging would leave the snapshot's older holes, so the chart must reload.
 */
export function snapshotMissesBars(snapshot: Candle[], fresh: Candle[]): boolean {
  if (snapshot.length === 0 || fresh.length === 0) return false;
  const first = snapshot[0].timestamp;
  const last = snapshot[snapshot.length - 1].timestamp;
  const have = new Set(snapshot.map((b) => b.timestamp));
  return fresh.some((b) => b.timestamp > first && b.timestamp < last && !have.has(b.timestamp));
}

export function clearKlineSnapshotsForTest(): void {
  snapshots.clear();
}

const EMPTY_INIT_RETRY_DELAYS_MS = [1200, 2200, 3500, 5000] as const;
const EMPTY_INIT_RETRY_MAX_MS = 15_000;

/**
 * Returns the backoff delay (ms) before retrying a failed or empty initial
 * kline load. Remote sources keep retrying (capped at 15s) while the loading
 * bar stays up; null only when empty results are expected (local CSV or a
 * filtered US trading session).
 */
export function resolveEmptyInitRetryDelayMs(
  attempt: number,
  options: { isLocal: boolean; hasSessionFilter: boolean },
): number | null {
  if (options.isLocal || options.hasSessionFilter) return null;
  if (attempt < 0) return EMPTY_INIT_RETRY_DELAYS_MS[0];
  return EMPTY_INIT_RETRY_DELAYS_MS[attempt] ?? EMPTY_INIT_RETRY_MAX_MS;
}
