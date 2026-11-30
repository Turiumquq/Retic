import { parseTimeframe } from './timeframeUtils.js';
import type { Candle, Instrument, Timeframe, UsSessionFilter } from './types.js';

export type { UsSessionFilter };
export type UsTradingSession = 'pre' | 'regular' | 'post' | 'overnight';

export const US_SESSION_LABELS: Record<UsTradingSession, string> = {
  pre: '盘前',
  regular: '盘中',
  post: '盘后',
  overnight: '夜盘',
};

export const US_SESSION_FILTER_OPTIONS: ReadonlyArray<{
  value: UsSessionFilter;
  label: string;
  desc: string;
}> = [
  { value: 'all', label: '全天', desc: '完整 24h / 含盘前盘后' },
  { value: 'pre', label: '盘前', desc: '美东 04:00–09:30' },
  { value: 'regular', label: '盘中', desc: '美东 09:30–16:00' },
  { value: 'post', label: '盘后', desc: '美东 16:00–20:00' },
  { value: 'overnight', label: '夜盘', desc: '美东 20:00–04:00' },
];

const US_EQUITY_INDEX_SYMBOLS = new Set<string>([
  'NDX',
  'NDX100',
  'NAS100',
  'IXIC',
  'SPX',
  'US500',
  'DJIA',
  'DJI',
  'US30',
  'US2000',
  'RUT',
  'VIX',
]);

const PRE_START_MIN = 4 * 60; // 04:00 ET
const RTH_START_MIN = 9 * 60 + 30; // 09:30 ET
const RTH_END_MIN = 16 * 60; // 16:00 ET
const POST_END_MIN = 20 * 60; // 20:00 ET

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const ET_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Determine whether an instrument follows US equity / US index session hours. */
export function isUsSessionInstrument(
  instrument: Pick<Instrument, 'market' | 'symbol' | 'secid'>,
): boolean {
  if (instrument.market === 'US') return true;
  if (instrument.market === 'INDEX') {
    const rawSym = (instrument.symbol || '').trim().toUpperCase();
    const cleanSym = rawSym.replace(/^\.+/, '').split('.')[0] ?? '';
    const secidUpper = (instrument.secid || '').trim().toUpperCase();
    const secidDot = secidUpper.indexOf('.');
    const secidCode =
      secidDot >= 0 ? secidUpper.slice(secidDot + 1).replace(/^\.+/, '') : secidUpper;
    return (
      US_EQUITY_INDEX_SYMBOLS.has(cleanSym) || US_EQUITY_INDEX_SYMBOLS.has(secidCode)
    );
  }
  return false;
}

/** True when timeframe is strictly intraday (< 1 day). */
export function isIntradayTimeframe(timeframe: Timeframe): boolean {
  const parsed = parseTimeframe(timeframe);
  return Boolean(parsed && parsed.approxMinutes < 1440);
}

/** Extract US Eastern calendar date, weekday (0=Sun..6=Sat), and minute of day. */
export function getUsEasternParts(timestampMs: number): {
  weekday: number;
  minuteOfDay: number;
  dateKey: string;
} {
  let weekday = 0;
  let year = '1970';
  let month = '01';
  let day = '01';
  let hour = 0;
  let minute = 0;

  for (const part of ET_FORMATTER.formatToParts(new Date(timestampMs))) {
    switch (part.type) {
      case 'weekday':
        weekday = WEEKDAY_MAP[part.value] ?? 0;
        break;
      case 'year':
        year = part.value;
        break;
      case 'month':
        month = part.value;
        break;
      case 'day':
        day = part.value;
        break;
      case 'hour':
        hour = Number(part.value);
        break;
      case 'minute':
        minute = Number(part.value);
        break;
    }
  }

  return {
    weekday,
    minuteOfDay: (hour % 24) * 60 + minute,
    dateKey: `${year}-${month}-${day}`,
  };
}

/** Classify a UTC millisecond timestamp into a US trading session in America/New_York. */
export function classifyUsSession(
  timestampMs: number,
  options?: { closeStampedRthOnly?: boolean },
): UsTradingSession {
  const { weekday, minuteOfDay } = getUsEasternParts(timestampMs);
  if (weekday === 0 || weekday === 6) return 'overnight';
  if (options?.closeStampedRthOnly && minuteOfDay === RTH_END_MIN) return 'regular';
  if (minuteOfDay >= RTH_START_MIN && minuteOfDay < RTH_END_MIN) return 'regular';
  if (minuteOfDay >= PRE_START_MIN && minuteOfDay < RTH_START_MIN) return 'pre';
  if (minuteOfDay >= RTH_END_MIN && minuteOfDay < POST_END_MIN) return 'post';
  return 'overnight';
}

/**
 * Detect close-stamped RTH-only series (e.g. Eastmoney US fallback 09:35..16:00 ET)
 * so the 16:00 closing bar is not misclassified as post-market.
 */
export function isCloseStampedRthOnlySeries(timestamps: readonly number[]): boolean {
  if (timestamps.length === 0) return false;
  let has960 = false;
  for (const ts of timestamps) {
    if (!Number.isFinite(ts)) continue;
    const { weekday, minuteOfDay } = getUsEasternParts(ts);
    if (weekday === 0 || weekday === 6) return false;
    if (minuteOfDay === RTH_START_MIN) return false;
    if (minuteOfDay < RTH_START_MIN || minuteOfDay > RTH_END_MIN) return false;
    if (minuteOfDay === RTH_END_MIN) has960 = true;
  }
  return has960;
}

/** Classify all timestamps in a bar series, handling close-stamped RTH-only feeds. */
export function classifyUsSeriesSessions(
  timestamps: readonly number[],
): UsTradingSession[] {
  const closeStampedRthOnly = isCloseStampedRthOnlySeries(timestamps);
  return timestamps.map((ts) => classifyUsSession(ts, { closeStampedRthOnly }));
}

/** True when an intraday bar belongs to Regular Trading Hours (09:30–16:00 ET). */
export function isUsRegularTradingBar(
  timestampMs: number,
  timeframe: Timeframe,
  options?: { closeStampedRthOnly?: boolean },
): boolean {
  if (!isIntradayTimeframe(timeframe)) return true;
  const { weekday, minuteOfDay } = getUsEasternParts(timestampMs);
  if (weekday === 0 || weekday === 6) return false;
  if (options?.closeStampedRthOnly && minuteOfDay === RTH_END_MIN) return true;

  const parsed = parseTimeframe(timeframe);
  const intervalMin = parsed?.approxMinutes ?? 1;
  if (intervalMin <= 30 && 30 % intervalMin === 0) {
    return minuteOfDay >= RTH_START_MIN && minuteOfDay < RTH_END_MIN;
  }
  return minuteOfDay < RTH_END_MIN && minuteOfDay + intervalMin > RTH_START_MIN;
}

/** True for intraday timeframes > 30m divisible by 30m (e.g. 1h, 90m, 2h, 4h). */
export function canResampleUsRthFrom30m(timeframe: Timeframe): boolean {
  const parsed = parseTimeframe(timeframe);
  return Boolean(
    parsed &&
      parsed.approxMinutes > 30 &&
      parsed.approxMinutes < 1440 &&
      parsed.approxMinutes % 30 === 0,
  );
}

/** Compute an RTH-aligned bucket key anchored to 09:30 ET, or null outside RTH. */
export function getUsRthBucketKey(
  timestampMs: number,
  intervalMinutes: number,
): string | null {
  const { weekday, minuteOfDay, dateKey } = getUsEasternParts(timestampMs);
  if (weekday === 0 || weekday === 6) return null;
  if (minuteOfDay < RTH_START_MIN || minuteOfDay >= RTH_END_MIN) return null;
  const bucketIdx = Math.floor((minuteOfDay - RTH_START_MIN) / intervalMinutes);
  return `${dateKey}:${bucketIdx}`;
}

/** Filter intraday candles to US Regular Trading Hours (09:30–16:00 ET). */
export function filterUsRegularCandles(
  bars: Candle[],
  timeframe: Timeframe,
): Candle[] {
  if (!isIntradayTimeframe(timeframe) || bars.length === 0) return bars;
  const closeStampedRthOnly = isCloseStampedRthOnlySeries(bars.map((b) => b.timestamp));
  return bars.filter((bar) =>
    isUsRegularTradingBar(bar.timestamp, timeframe, { closeStampedRthOnly }),
  );
}

function mergeRthCandleGroup(group: Candle[]): Candle {
  const first = group[0];
  const last = group[group.length - 1];
  let high = first.high;
  let low = first.low;
  let volume = 0;
  let turnover = 0;

  for (const bar of group) {
    if (bar.high > high) high = bar.high;
    if (bar.low < low) low = bar.low;
    if (Number.isFinite(bar.volume)) volume += bar.volume;
    if (typeof bar.turnover === 'number' && Number.isFinite(bar.turnover)) {
      turnover += bar.turnover;
    }
  }

  return {
    timestamp: first.timestamp,
    open: first.open,
    high,
    low,
    close: last.close,
    volume,
    turnover,
  };
}

/** Aggregate RTH 30m bars into RTH-aligned larger intraday bars (09:30 ET anchored). */
export function aggregateUsRthCandles(
  rthBaseBars: Candle[],
  intervalMinutes: number,
): Candle[] {
  if (rthBaseBars.length === 0) return [];
  const byTs = new Map<number, Candle>();
  for (const bar of rthBaseBars) {
    if (
      !bar ||
      !Number.isFinite(bar.timestamp) ||
      !Number.isFinite(bar.open) ||
      !Number.isFinite(bar.high) ||
      !Number.isFinite(bar.low) ||
      !Number.isFinite(bar.close)
    ) {
      continue;
    }
    byTs.set(bar.timestamp, bar);
  }
  const sorted = Array.from(byTs.values()).sort((a, b) => a.timestamp - b.timestamp);

  const out: Candle[] = [];
  let currentKey: string | null = null;
  let group: Candle[] = [];

  for (const bar of sorted) {
    const key = getUsRthBucketKey(bar.timestamp, intervalMinutes);
    if (!key) continue;
    if (currentKey === null || key !== currentKey) {
      if (group.length > 0) out.push(mergeRthCandleGroup(group));
      currentKey = key;
      group = [bar];
    } else {
      group.push(bar);
    }
  }
  if (group.length > 0) out.push(mergeRthCandleGroup(group));
  return out;
}

/** True when an intraday bar belongs to the requested US session filter. */
export function doesBarMatchUsSessionFilter(
  timestampMs: number,
  timeframe: Timeframe,
  filter: UsSessionFilter,
  options?: { closeStampedRthOnly?: boolean },
): boolean {
  if (filter === 'all' || !isIntradayTimeframe(timeframe)) return true;
  if (filter === 'regular') {
    return isUsRegularTradingBar(timestampMs, timeframe, options);
  }
  return classifyUsSession(timestampMs, options) === filter;
}

/** Filter intraday candles to the requested US session filter. */
export function filterCandlesByUsSession(
  bars: Candle[],
  timeframe: Timeframe,
  filter: UsSessionFilter,
): Candle[] {
  if (filter === 'all' || !isIntradayTimeframe(timeframe) || bars.length === 0) {
    return bars;
  }
  if (filter === 'regular') {
    return filterUsRegularCandles(bars, timeframe);
  }
  const closeStampedRthOnly = isCloseStampedRthOnlySeries(bars.map((b) => b.timestamp));
  return bars.filter(
    (b) => classifyUsSession(b.timestamp, { closeStampedRthOnly }) === filter,
  );
}

export interface UsTradingDaySlice {
  bars: Candle[];
  warmupBars: Candle[];
  dayKey: string | null;
  availableDays: string[];
  dayOffset: number;
  prevDayClose?: number;
  sameDayRthClose?: number;
  isLatestTradingDay: boolean;
}

