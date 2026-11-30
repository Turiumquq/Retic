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

/**
 * Group US trading cycles from 20:00 ET (overnight open) through 19:59 ET next day
 * (post-market close) under a single trading day key.
 */
export function getUsTradingDayKey(timestampMs: number): string {
  return getUsEasternParts(timestampMs + 4 * 60 * 60 * 1000).dateKey;
}

/** Trading day key for intraday VWAP / baseline resets across US and non-US markets. */
export function getLineChartDayKey(timestampMs: number, isUsSession: boolean): string {
  return isUsSession
    ? getUsTradingDayKey(timestampMs)
    : new Date(timestampMs).toISOString().slice(0, 10);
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

/**
 * Count trailing bars belonging to the latest US trading cycle (for focusing the
 * line chart viewport on the current day / session).
 */
export function countBarsInLatestUsSessionBlock(
  timestamps: readonly number[],
  filter: UsSessionFilter,
): number {
  const n = timestamps.length;
  if (n === 0) return 0;

  const latestKey = getUsTradingDayKey(timestamps[n - 1]);
  let idx = n - 1;
  while (idx > 0 && getUsTradingDayKey(timestamps[idx - 1]) === latestKey) {
    idx -= 1;
  }
  let count = n - idx;

  if (filter === 'all' && count < 20 && idx > 0) {
    const prevKey = getUsTradingDayKey(timestamps[idx - 1]);
    while (idx > 0 && getUsTradingDayKey(timestamps[idx - 1]) === prevKey) {
      idx -= 1;
    }
    count = n - idx;
  }

  return count;
}

/**
 * Compute intraday VWAP (volume-weighted typical price), resetting at each
 * trading-day boundary and falling back to equal-weighted close average when
 * volume is unavailable.
 */
export function computeIntradayVwapSeries(
  bars: readonly Candle[],
  isUsSession: boolean,
): Array<number | null> {
  const out: Array<number | null> = new Array(bars.length);
  let prevDayKey: string | null = null;
  let cumPV = 0;
  let cumVol = 0;
  let cumClose = 0;
  let dayCount = 0;

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (!b || !Number.isFinite(b.close)) {
      out[i] = null;
      continue;
    }
    const dayKey = getLineChartDayKey(b.timestamp, isUsSession);
    if (dayKey !== prevDayKey) {
      prevDayKey = dayKey;
      cumPV = 0;
      cumVol = 0;
      cumClose = 0;
      dayCount = 0;
    }
    const typical =
      Number.isFinite(b.high) && Number.isFinite(b.low)
        ? (b.high + b.low + b.close) / 3
        : b.close;
    if (Number.isFinite(b.volume) && b.volume > 0) {
      cumPV += typical * b.volume;
      cumVol += b.volume;
    }
    cumClose += b.close;
    dayCount += 1;
    out[i] = cumVol > 0 ? cumPV / cumVol : cumClose / dayCount;
  }
  return out;
}

/** Resolve the reference baseline price & label for intraday line charts. */
export function resolveLineBaseline(
  bars: ReadonlyArray<Pick<Candle, 'timestamp' | 'open' | 'close'>>,
  options: {
    isUsSession: boolean;
    isIntraday: boolean;
    sessionFilter: UsSessionFilter;
    quotePrevClose?: number;
    prevDayClose?: number;
    sameDayRthClose?: number;
  },
): { price: number; label: string } | null {
  if (bars.length === 0 || !options.isIntraday) return null;

  const lastBar = bars[bars.length - 1];
  const latestClose = lastBar.close;
  const latestDayKey = getLineChartDayKey(lastBar.timestamp, options.isUsSession);

  let dayStartIdx = bars.length - 1;
  while (
    dayStartIdx > 0 &&
    getLineChartDayKey(bars[dayStartIdx - 1].timestamp, options.isUsSession) === latestDayKey
  ) {
    dayStartIdx -= 1;
  }

  const validPrevDayClose =
    typeof options.prevDayClose === 'number' &&
    Number.isFinite(options.prevDayClose) &&
    options.prevDayClose > 0
      ? options.prevDayClose
      : undefined;

  const validSameDayRthClose =
    typeof options.sameDayRthClose === 'number' &&
    Number.isFinite(options.sameDayRthClose) &&
    options.sameDayRthClose > 0
      ? options.sameDayRthClose
      : undefined;

  const validQuotePrev =
    typeof options.quotePrevClose === 'number' &&
    Number.isFinite(options.quotePrevClose) &&
    options.quotePrevClose > 0 &&
    latestClose > 0 &&
    options.quotePrevClose >= latestClose * 0.5 &&
    options.quotePrevClose <= latestClose * 1.5
      ? options.quotePrevClose
      : undefined;

  let inSeriesPrevClose: number | undefined;
  if (dayStartIdx > 0) {
    if (!options.isUsSession) {
      const candidate = bars[dayStartIdx - 1].close;
      if (Number.isFinite(candidate) && candidate > 0) {
        inSeriesPrevClose = candidate;
      }
    } else {
      const prevTimestamps = bars.slice(0, dayStartIdx).map((b) => b.timestamp);
      const closeStampedRthOnly = isCloseStampedRthOnlySeries(prevTimestamps);
      for (let i = dayStartIdx - 1; i >= 0; i--) {
        if (classifyUsSession(bars[i].timestamp, { closeStampedRthOnly }) === 'regular') {
          const candidate = bars[i].close;
          if (Number.isFinite(candidate) && candidate > 0) {
            inSeriesPrevClose = candidate;
            break;
          }
        }
      }
    }
  }

  if (options.sessionFilter === 'post') {
    if (validSameDayRthClose !== undefined) {
      return { price: validSameDayRthClose, label: '盘中收' };
    }
    return { price: bars[dayStartIdx].open, label: '盘后开' };
  }

  if (validPrevDayClose !== undefined) {
    return { price: validPrevDayClose, label: '昨收' };
  }
  if (inSeriesPrevClose !== undefined) {
    return { price: inSeriesPrevClose, label: '昨收' };
  }
  if (validQuotePrev !== undefined) {
    return { price: validQuotePrev, label: '昨收' };
  }

  if (options.sessionFilter === 'pre') {
    return { price: bars[dayStartIdx].open, label: '盘前开' };
  }
  if (options.sessionFilter === 'overnight') {
    return { price: bars[dayStartIdx].open, label: '夜盘开' };
  }
  return { price: bars[dayStartIdx].open, label: '基准' };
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

/**
 * Slice a US intraday series down to a single trading day (grouped by
 * `getUsTradingDayKey`), optionally filtering by US trading session while
 * resolving preceding warm-up bars plus previous and same-day Regular Trading
 * Hours (RTH) close prices from the full unfiltered series.
 */
export function sliceBarsToUsTradingDay(
  bars: readonly Candle[],
  dayOffsetFromLatest = 0,
  maxWarmupBarsOrOptions:
    | number
    | {
        maxWarmupBars?: number;
        timeframe?: Timeframe;
        sessionFilter?: UsSessionFilter;
      } = 250,
): UsTradingDaySlice {
  if (bars.length === 0) {
    return {
      bars: [],
      warmupBars: [],
      dayKey: null,
      availableDays: [],
      dayOffset: 0,
      prevDayClose: undefined,
      sameDayRthClose: undefined,
      isLatestTradingDay: false,
    };
  }

  const maxWarmupBars =
    typeof maxWarmupBarsOrOptions === 'number'
      ? maxWarmupBarsOrOptions
      : (maxWarmupBarsOrOptions.maxWarmupBars ?? 250);
  const timeframe =
    typeof maxWarmupBarsOrOptions === 'number'
      ? '5m'
      : (maxWarmupBarsOrOptions.timeframe ?? '5m');
  const sessionFilter =
    typeof maxWarmupBarsOrOptions === 'number'
      ? 'all'
      : (maxWarmupBarsOrOptions.sessionFilter ?? 'all');

  const closeStampedRthOnly = isCloseStampedRthOnlySeries(bars.map((b) => b.timestamp));

  const allDayKeys: string[] = [];
  const allDayKeySet = new Set<string>();
  const rthCloseByDay = new Map<string, number>();

  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    const dayKey = getUsTradingDayKey(bar.timestamp);
    if (!allDayKeySet.has(dayKey)) {
      allDayKeySet.add(dayKey);
      allDayKeys.push(dayKey);
    }
    if (
      isUsRegularTradingBar(bar.timestamp, timeframe, { closeStampedRthOnly }) &&
      Number.isFinite(bar.close) &&
      bar.close > 0
    ) {
      rthCloseByDay.set(dayKey, bar.close);
    }
  }

  const latestOverallDayKey = allDayKeys[allDayKeys.length - 1] ?? null;

  const filteredRanges: Array<{ dayKey: string; firstBarIndex: number; bars: Candle[] }> = [];
  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    if (
      sessionFilter !== 'all' &&
      !doesBarMatchUsSessionFilter(bar.timestamp, timeframe, sessionFilter, {
        closeStampedRthOnly,
      })
    ) {
      continue;
    }
    const dayKey = getUsTradingDayKey(bar.timestamp);
    const prev = filteredRanges[filteredRanges.length - 1];
    if (!prev || prev.dayKey !== dayKey) {
      filteredRanges.push({ dayKey, firstBarIndex: i, bars: [bar] });
    } else {
      prev.bars.push(bar);
    }
  }

  if (filteredRanges.length === 0) {
    return {
      bars: [],
      warmupBars: [],
      dayKey: null,
      availableDays: [],
      dayOffset: 0,
      prevDayClose: undefined,
      sameDayRthClose: undefined,
      isLatestTradingDay: false,
    };
  }

  const availableDays = filteredRanges.map((r) => r.dayKey);
  const maxOffset = filteredRanges.length - 1;
  const rawOffset = Number.isFinite(dayOffsetFromLatest) ? Math.trunc(dayOffsetFromLatest) : 0;
  const clampedOffset = Math.max(0, Math.min(maxOffset, rawOffset));
  const target = filteredRanges[filteredRanges.length - 1 - clampedOffset];

  const sameDayRthClose = rthCloseByDay.get(target.dayKey);

  let prevDayClose: number | undefined;
  const targetAllIdx = allDayKeys.indexOf(target.dayKey);
  for (let i = targetAllIdx - 1; i >= 0; i--) {
    const candidate = rthCloseByDay.get(allDayKeys[i]);
    if (candidate !== undefined) {
      prevDayClose = candidate;
      break;
    }
  }

  const warmupStart = Math.max(0, target.firstBarIndex - Math.max(0, Math.trunc(maxWarmupBars)));

  return {
    bars: target.bars,
    warmupBars: bars.slice(warmupStart, target.firstBarIndex),
    dayKey: target.dayKey,
    availableDays,
    dayOffset: clampedOffset,
    prevDayClose,
    sameDayRthClose,
    isLatestTradingDay: target.dayKey === latestOverallDayKey,
  };
}
