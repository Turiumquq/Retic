import type { Candle, Timeframe } from '../../src/shared/types.js';

/**
 * Tencent serves US daily / weekly / monthly bars without turnover (and Eastmoney may
 * leave it 0). Sina's daily US series has it, but only as one ~0.5–1 MB full-history
 * response, so it is fetched in the background, cached per symbol, and used to fill
 * the bars that lack turnover.
 */

const FRESH_MS = 10 * 60_000;
const RETRY_AFTER_FAILURE_MS = 2 * 60_000;
const CST_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;

export const US_TURNOVER_TIMEFRAMES: ReadonlySet<Timeframe> = new Set<Timeframe>(['1d', '1w', '1M']);

/**
 * Daily+ bars are stamped at 00:00 +08:00 of their trading date. Weekly bars carry
 * the date of the week's last trading day and monthly bars the month's, so a bar's
 * period is the calendar week (Monday key) or month containing that date.
 */
export function usTurnoverPeriodKey(ts: number, timeframe: Timeframe): string {
  const d = new Date(ts + CST_OFFSET_MS);
  if (timeframe === '1M') return d.toISOString().slice(0, 7);
  if (timeframe === '1w') {
    const mondayOffset = (d.getUTCDay() + 6) % 7;
    return new Date(d.getTime() - mondayOffset * DAY_MS).toISOString().slice(0, 10);
  }
  return d.toISOString().slice(0, 10);
}

/** Fill bars whose turnover is missing or zero from daily turnover; others are left alone. */
export function fillUsTurnover(
  bars: Candle[],
  timeframe: Timeframe,
  dailyTurnover: ReadonlyMap<number, number>,
): Candle[] {
  if (!US_TURNOVER_TIMEFRAMES.has(timeframe) || dailyTurnover.size === 0) return bars;
  const byKey = new Map<string, number>();
  for (const [ts, amount] of dailyTurnover) {
    const key = usTurnoverPeriodKey(ts, timeframe);
    byKey.set(key, (byKey.get(key) ?? 0) + amount);
  }
  let changed = false;
  const out = bars.map((bar) => {
    if (typeof bar.turnover === 'number' && bar.turnover > 0) return bar;
    const amount = byKey.get(usTurnoverPeriodKey(bar.timestamp, timeframe));
    if (!amount) return bar;
    changed = true;
    return { ...bar, turnover: amount };
  });
  return changed ? out : bars;
}

interface Entry {
  byTs: Map<number, number>;
  fetchedAt: number;
}

export class UsDailyTurnoverCache {
  private readonly entries = new Map<string, Entry>();
  private readonly inFlight = new Map<string, Promise<void>>();
  private readonly failedAt = new Map<string, number>();
  private readonly firstLoadWaiters = new Map<string, Set<() => void>>();

  constructor(private readonly fetchDaily: (sym: string) => Promise<Map<number, number>>) {}

  /**
   * Fill from what is cached and refresh in the background when stale. When nothing
   * was cached yet, `onFirstLoad` runs once the data arrives so callers can reload.
   */
  fill(sym: string, timeframe: Timeframe, bars: Candle[], onFirstLoad: () => void): Candle[] {
    if (!US_TURNOVER_TIMEFRAMES.has(timeframe) || bars.length === 0) return bars;
    if (bars.every((b) => typeof b.turnover === 'number' && b.turnover > 0)) return bars;
    const entry = this.entries.get(sym);
    if (!entry) {
      let waiters = this.firstLoadWaiters.get(sym);
      if (!waiters) {
        waiters = new Set();
        this.firstLoadWaiters.set(sym, waiters);
      }
      waiters.add(onFirstLoad);
    }
    if (!entry || Date.now() - entry.fetchedAt > FRESH_MS) this.refresh(sym);
    return entry ? fillUsTurnover(bars, timeframe, entry.byTs) : bars;
  }

  private refresh(sym: string): void {
    if (this.inFlight.has(sym)) return;
    if (Date.now() - (this.failedAt.get(sym) ?? 0) < RETRY_AFTER_FAILURE_MS) return;
    const task = this.fetchDaily(sym)
      .then((byTs) => {
        if (byTs.size === 0) throw new Error('empty');
        this.entries.set(sym, { byTs, fetchedAt: Date.now() });
        this.failedAt.delete(sym);
        const waiters = this.firstLoadWaiters.get(sym);
        this.firstLoadWaiters.delete(sym);
        for (const fn of waiters ?? []) fn();
      })
      .catch(() => {
        this.failedAt.set(sym, Date.now());
      })
      .finally(() => {
        this.inFlight.delete(sym);
      });
    this.inFlight.set(sym, task);
  }
}
