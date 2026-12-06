import type { CorporateEvents, EarningsEvent, Instrument, SplitEvent, Timeframe } from '../../shared/types.js';
import { getZonedDateParts } from '../../shared/sessionUtils.js';

export type EventMarkItem =
  | { type: 'earnings'; date: string; event: EarningsEvent }
  | { type: 'split'; date: string; event: SplitEvent }
  | { type: 'next'; date: string; label?: string };

export interface EventMark {
  /** Bar index; past the last bar for a future (next earnings) mark. */
  index: number;
  items: EventMarkItem[];
}

const MARKET_TZ: Partial<Record<Instrument['market'], string>> = {
  US: 'America/New_York',
  CN_A: 'Asia/Shanghai',
  HK: 'Asia/Hong_Kong',
};

export function marketTimeZone(market: Instrument['market']): string {
  return MARKET_TZ[market] ?? 'Asia/Shanghai';
}

export interface EventFilter {
  earnings: boolean;
  splits: boolean;
  next: boolean;
}

function weekdaysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  let n = 0;
  for (let t = a + 86_400_000; t <= b; t += 86_400_000) {
    const d = new Date(t).getUTCDay();
    if (d !== 0 && d !== 6) n++;
  }
  return n;
}

/** Bars from the last bar to a future date, for daily / weekly / monthly charts only. */
export function futureBarOffset(lastDate: string, target: string, timeframe: Timeframe): number | null {
  if (target <= lastDate) return null;
  const m = /^(\d+)([mhdwM])$/.exec(timeframe);
  if (!m) return null;
  const span = Number(m[1]);
  const unit = m[2];
  if (unit === 'd') return Math.max(1, Math.ceil(weekdaysBetween(lastDate, target) / span));
  if (unit === 'w') {
    const days = (Date.parse(target) - Date.parse(lastDate)) / 86_400_000;
    return Math.max(1, Math.ceil(days / 7 / span));
  }
  if (unit === 'M') {
    const months =
      (Number(target.slice(0, 4)) - Number(lastDate.slice(0, 4))) * 12 +
      Number(target.slice(5, 7)) -
      Number(lastDate.slice(5, 7));
    return months > 0 ? Math.ceil(months / span) : null;
  }
  return null;
}

/**
 * Places each event on the first bar whose trading date is on or after the
 * event date (intraday: the day's first bar; weekly / monthly bars are stamped
 * at period end). Events past the last bar are dropped, except next earnings,
 * which goes into the future area on D / W / M charts.
 */
export function placeEventMarks(
  bars: ReadonlyArray<{ timestamp: number }>,
  events: CorporateEvents,
  filter: EventFilter,
  timeZone: string,
  timeframe: Timeframe,
): EventMark[] {
  if (bars.length === 0) return [];
  const dates = bars.map((b) => getZonedDateParts(b.timestamp, timeZone).dateKey);
  const first = dates[0];
  const last = dates[dates.length - 1];
  const items: EventMarkItem[] = [];
  if (filter.earnings) for (const e of events.earnings) items.push({ type: 'earnings', date: e.date, event: e });
  if (filter.splits) for (const e of events.splits) items.push({ type: 'split', date: e.date, event: e });

  const byIndex = new Map<number, EventMarkItem[]>();
  const put = (index: number, item: EventMarkItem) => {
    const list = byIndex.get(index);
    if (list) list.push(item);
    else byIndex.set(index, [item]);
  };
  for (const item of items) {
    if (item.date < first || item.date > last) continue;
    let lo = 0;
    let hi = dates.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (dates[mid] < item.date) lo = mid + 1;
      else hi = mid;
    }
    put(lo, item);
  }
  if (filter.next && events.next) {
    const offset = futureBarOffset(last, events.next.date, timeframe);
    if (offset !== null) put(bars.length - 1 + offset, { type: 'next', date: events.next.date, label: events.next.label });
  }
  return Array.from(byIndex.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([index, list]) => ({ index, items: list }));
}

/** Letter shown in the round mark: E = earnings, S = split / 送转 / 合股. */
export function eventGlyph(item: EventMarkItem): string {
  return item.type === 'split' ? 'S' : 'E';
}

/** Signed amount with 亿 / 万 units. */
export function formatEventAmount(v: number | undefined): string | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  const a = Math.abs(v);
  const s = v < 0 ? '-' : '';
  if (a >= 1e8) return `${s}${(a / 1e8).toFixed(2)}亿`;
  if (a >= 1e4) return `${s}${(a / 1e4).toFixed(2)}万`;
  return `${s}${a.toFixed(2)}`;
}

export function formatEventYoY(v: number | undefined): string | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
}
