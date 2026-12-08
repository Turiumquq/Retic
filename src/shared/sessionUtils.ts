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
const US_PRE_OPEN_RESET_MIN = 9 * 60 + 25; // 09:25 ET (5 minutes before regular open)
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

const SPOT_METAL_OR_FX_RE =
  /^(XAU|XAG|XPT|XPD)(USD|EUR|CNH|AUD|GBP)?$|^(EUR|GBP|AUD|NZD|USD|CAD|CHF|JPY){2}$/;

/**
 * Forex and spot metals (XAUUSD…) trade Sunday 18:00 to Friday 17:00 New York time and
 * roll their trading day at 17:00 ET, not at midnight.
 */
export function isFxSessionInstrument(
  instrument: Pick<Instrument, 'market' | 'symbol'>,
): boolean {
  if (instrument.market === 'FOREX') return true;
  if (instrument.market !== 'FUTURES') return false;
  return SPOT_METAL_OR_FX_RE.test((instrument.symbol || '').toUpperCase().replace(/[^A-Z]/g, ''));
}

/** FX trading day opens at 18:00 ET (17:00–18:00 is the daily break). */
const FX_DAY_OPEN_MIN = 18 * 60;
const FX_DAY_CLOSE_MIN = 17 * 60;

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

/** True during the 5-minute US pre-open reset window (09:25–09:30 ET, Mon–Fri). */
export function isUsPreOpenResetWindow(timestampMs: number): boolean {
  const { weekday, minuteOfDay } = getUsEasternParts(timestampMs);
  return (
    weekday >= 1 &&
    weekday <= 5 &&
    minuteOfDay >= US_PRE_OPEN_RESET_MIN &&
    minuteOfDay < RTH_START_MIN
  );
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
  hasOvernightBars: boolean;
  hasExtendedBars: boolean;
}

const zonedFormatters = new Map<string, Intl.DateTimeFormat>();

function getZonedFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = zonedFormatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    zonedFormatters.set(timeZone, fmt);
  }
  return fmt;
}

/** Extract calendar date (`YYYY-MM-DD`), weekday (0=Sun..6=Sat), and minute of day in an IANA timezone. */
export function getZonedDateParts(
  timestampMs: number,
  timeZone: string,
): { weekday: number; minuteOfDay: number; dateKey: string } {
  if (timeZone === 'America/New_York') return getUsEasternParts(timestampMs);
  let weekday = 0;
  let year = '1970';
  let month = '01';
  let day = '01';
  let hour = 0;
  let minute = 0;
  for (const part of getZonedFormatter(timeZone).formatToParts(new Date(timestampMs))) {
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

/**
 * Group US trading cycles from 20:00 ET (overnight open) through 19:59 ET next day
 * (post-market close) under a single trading day key.
 */
export function getUsTradingDayKey(timestampMs: number): string {
  return getUsEasternParts(timestampMs + 4 * 60 * 60 * 1000).dateKey;
}

/** Resolve the IANA timezone governing single-day intraday sessions for an instrument. */
export function getAreaSessionTimezone(
  instrument: Pick<Instrument, 'market' | 'symbol' | 'secid'>,
  fallbackTimezone = 'UTC',
): string {
  if (isUsSessionInstrument(instrument)) return 'America/New_York';
  if (isFxSessionInstrument(instrument)) return 'America/New_York';
  if (instrument.market === 'CN_A') return 'Asia/Shanghai';
  if (instrument.market === 'HK') return 'Asia/Hong_Kong';
  if (instrument.market === 'CRYPTO') return 'UTC';
  return fallbackTimezone || 'UTC';
}

/** Resolve the single-day trading day key (`YYYY-MM-DD`) for intraday area charts across markets. */
export function getAreaTradingDayKey(
  timestampMs: number,
  instrument: Pick<Instrument, 'market' | 'symbol' | 'secid'>,
  fallbackTimezone = 'UTC',
): string {
  if (isUsSessionInstrument(instrument)) {
    return getUsTradingDayKey(timestampMs);
  }
  if (isFxSessionInstrument(instrument)) {
    // 18:00 ET opens the next day's session.
    return getZonedDateParts(
      timestampMs + (1440 - FX_DAY_OPEN_MIN) * 60_000,
      'America/New_York',
    ).dateKey;
  }
  return getZonedDateParts(timestampMs, getAreaSessionTimezone(instrument, fallbackTimezone)).dateKey;
}

/** Shift a `YYYY-MM-DD` Gregorian calendar date by `deltaDays`. */
export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = String(dt.getUTCFullYear()).padStart(4, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/** Convert a wall-clock `(YYYY-MM-DD, hour, minute)` in `timeZone` to exact UTC epoch ms (DST-safe). */
export function zonedDateTimeToUtcMs(
  dateKey: string,
  hour: number,
  minute: number,
  timeZone: string,
): number {
  let effectiveDate = dateKey;
  let totalMin = hour * 60 + minute;
  while (totalMin < 0) {
    effectiveDate = shiftDateKey(effectiveDate, -1);
    totalMin += 1440;
  }
  while (totalMin >= 1440) {
    effectiveDate = shiftDateKey(effectiveDate, 1);
    totalMin -= 1440;
  }
  const h = Math.floor(totalMin / 60);
  const min = totalMin % 60;
  const [y, m, d] = effectiveDate.split('-').map(Number);
  const targetUtcGuess = Date.UTC(y, m - 1, d, h, min, 0, 0);
  if (timeZone === 'UTC' || timeZone === 'Etc/UTC') return targetUtcGuess;

  let ts = targetUtcGuess;
  for (let pass = 0; pass < 2; pass++) {
    const parts = getZonedDateParts(ts, timeZone);
    const [py, pm, pd] = parts.dateKey.split('-').map(Number);
    const localAsUtc = Date.UTC(
      py,
      pm - 1,
      pd,
      Math.floor(parts.minuteOfDay / 60),
      parts.minuteOfDay % 60,
      0,
      0,
    );
    const diff = targetUtcGuess - localAsUtc;
    if (diff === 0) break;
    ts += diff;
  }
  return ts;
}

export interface IntradaySessionAnchorTick {
  /** 0-based slot index along the fixed timeline `[0, totalSlots - 1]`. */
  slotIndex: number;
  /** Exact UTC timestamp in ms (formatted in user's display timezone on the X-axis). */
  timestamp: number;
  /** Optional secondary UTC timestamp for split lunch-break labels (e.g. `11:30/13:00`). */
  secondaryTimestamp?: number;
}

export interface IntradaySessionTimeline {
  dayKey: string;
  timeZone: string;
  /** Chronological slot start UTC timestamps covering the full session. */
  slotTimestamps: number[];
  totalSlots: number;
  /** Fixed session clock anchor ticks covering the full width (including unreached blank space). */
  anchorTicks: IntradaySessionAnchorTick[];
  /** Lookup from any snapped minute epoch (`ms`) inside a slot to that slot's index. */
  slotIndexByMinute: Map<number, number>;
  /** Inclusive sub-window end timestamps (`11:30`, `15:00`, `16:00`, etc.) mapped to their closing slot index. */
  inclusiveEndMap: Map<number, number>;
}

const MINUTE_MS = 60_000;

function snapMinute(ts: number): number {
  return Math.floor(ts / MINUTE_MS) * MINUTE_MS;
}

function appendWindowSlots(
  slotTimestamps: number[],
  slotIndexByMinute: Map<number, number>,
  inclusiveEndMap: Map<number, number>,
  startMs: number,
  endMs: number,
  stepMinutes = 1,
): { startSlot: number; endSlot: number } {
  const startSlot = slotTimestamps.length;
  const stepMs = Math.max(1, Math.trunc(stepMinutes)) * MINUTE_MS;
  for (let t = startMs; t < endMs; t += stepMs) {
    const slotIndex = slotTimestamps.length;
    slotTimestamps.push(snapMinute(t));
    // Every minute inside the bucket resolves to it, so live ticks and odd bar stamps land.
    const bucketEnd = Math.min(t + stepMs, endMs);
    for (let m = t; m < bucketEnd; m += MINUTE_MS) {
      slotIndexByMinute.set(snapMinute(m), slotIndex);
    }
  }
  const endSlot = Math.max(startSlot, slotTimestamps.length - 1);
  if (slotTimestamps.length > startSlot) {
    inclusiveEndMap.set(snapMinute(endMs), endSlot);
  }
  return { startSlot, endSlot };
}

/**
 * Build the fixed session timeline (1m slots by default) for an intraday area chart.
 * Every slot occupies a fixed fraction (`1 / totalSlots`) of the chart width so bars
 * advance strictly by elapsed clock time and unreached future time remains blank.
 */
export function buildIntradaySessionTimeline(options: {
  instrument: Pick<Instrument, 'market' | 'symbol' | 'secid'>;
  dayKey: string;
  sessionFilter?: UsSessionFilter;
  hasOvernightBars?: boolean;
  hasExtendedBars?: boolean;
  fallbackTimezone?: string;
  /** Slot width in minutes (the area chart's timeframe); defaults to 1m. */
  stepMinutes?: number;
}): IntradaySessionTimeline {
  const {
    instrument,
    dayKey,
    sessionFilter = 'all',
    hasOvernightBars = false,
    hasExtendedBars = true,
    fallbackTimezone = 'UTC',
    stepMinutes = 1,
  } = options;
  const timeZone = getAreaSessionTimezone(instrument, fallbackTimezone);
  const slotTimestamps: number[] = [];
  const slotIndexByMinute = new Map<number, number>();
  const inclusiveEndMap = new Map<number, number>();
  const anchorTicks: IntradaySessionAnchorTick[] = [];

  const toMs = (offsetMin: number) => zonedDateTimeToUtcMs(dayKey, 0, offsetMin, timeZone);

  const pushAnchorAtMs = (ts: number, secondaryTs?: number) => {
    const snapped = snapMinute(ts);
    const exact = slotIndexByMinute.get(snapped);
    const mapped = exact ?? inclusiveEndMap.get(snapped);
    if (mapped !== undefined) {
      anchorTicks.push({
        slotIndex: mapped,
        timestamp: snapped,
        secondaryTimestamp: secondaryTs !== undefined ? snapMinute(secondaryTs) : undefined,
      });
    }
  };

  if (isUsSessionInstrument(instrument)) {
    let startMin: number;
    let endMin: number;
    let anchorMins: number[];
    if (sessionFilter === 'pre') {
      startMin = PRE_START_MIN; // 04:00
      endMin = RTH_START_MIN; // 09:30
      anchorMins = [240, 300, 360, 420, 480, 540, 570];
    } else if (sessionFilter === 'regular') {
      startMin = RTH_START_MIN; // 09:30
      endMin = RTH_END_MIN; // 16:00
      anchorMins = [570, 630, 690, 750, 810, 870, 960];
    } else if (sessionFilter === 'post') {
      startMin = RTH_END_MIN; // 16:00
      endMin = POST_END_MIN; // 20:00
      anchorMins = [960, 1020, 1080, 1140, 1200];
    } else if (sessionFilter === 'overnight') {
      startMin = -240; // prev day 20:00
      endMin = PRE_START_MIN; // 04:00
      anchorMins = [-240, -120, 0, 120, 240];
    } else if (hasOvernightBars) {
      startMin = -240; // prev day 20:00
      endMin = POST_END_MIN; // 20:00
      anchorMins = [-240, 0, 240, 570, 780, 960, 1200];
    } else if (hasExtendedBars) {
      startMin = PRE_START_MIN; // 04:00
      endMin = POST_END_MIN; // 20:00
      anchorMins = [240, 420, 570, 750, 960, 1200];
    } else {
      startMin = RTH_START_MIN; // 09:30
      endMin = RTH_END_MIN; // 16:00
      anchorMins = [570, 630, 690, 750, 810, 870, 960];
    }

    appendWindowSlots(
      slotTimestamps,
      slotIndexByMinute,
      inclusiveEndMap,
      toMs(startMin),
      toMs(endMin),
      stepMinutes,
    );
    for (const m of anchorMins) {
      pushAnchorAtMs(toMs(m));
    }
  } else if (isFxSessionInstrument(instrument)) {
    // Previous day 18:00 ET to 17:00 ET (23h); labels follow the display timezone.
    const startMin = FX_DAY_OPEN_MIN - 1440;
    appendWindowSlots(
      slotTimestamps,
      slotIndexByMinute,
      inclusiveEndMap,
      toMs(startMin),
      toMs(FX_DAY_CLOSE_MIN),
      stepMinutes,
    );
    for (const m of [startMin, -120, 120, 360, 600, 840, FX_DAY_CLOSE_MIN]) {
      pushAnchorAtMs(toMs(m));
    }
  } else if (instrument.market === 'CN_A') {
    const amStart = toMs(9 * 60 + 30);
    const amEnd = toMs(11 * 60 + 30);
    const pmStart = toMs(13 * 60);
    const pmEnd = toMs(15 * 60);
    appendWindowSlots(slotTimestamps, slotIndexByMinute, inclusiveEndMap, amStart, amEnd, stepMinutes);
    const pm = appendWindowSlots(slotTimestamps, slotIndexByMinute, inclusiveEndMap, pmStart, pmEnd, stepMinutes);
    pushAnchorAtMs(amStart);
    pushAnchorAtMs(toMs(10 * 60 + 30));
    anchorTicks.push({
      slotIndex: pm.startSlot,
      timestamp: amEnd,
      secondaryTimestamp: pmStart,
    });
    pushAnchorAtMs(toMs(14 * 60));
    pushAnchorAtMs(pmEnd);
  } else if (instrument.market === 'HK') {
    const amStart = toMs(9 * 60 + 30);
    const amEnd = toMs(12 * 60);
    const pmStart = toMs(13 * 60);
    const pmEnd = toMs(16 * 60);
    appendWindowSlots(slotTimestamps, slotIndexByMinute, inclusiveEndMap, amStart, amEnd, stepMinutes);
    const pm = appendWindowSlots(slotTimestamps, slotIndexByMinute, inclusiveEndMap, pmStart, pmEnd, stepMinutes);
    pushAnchorAtMs(amStart);
    pushAnchorAtMs(toMs(10 * 60 + 30));
    anchorTicks.push({
      slotIndex: pm.startSlot,
      timestamp: amEnd,
      secondaryTimestamp: pmStart,
    });
    pushAnchorAtMs(toMs(14 * 60 + 30));
    pushAnchorAtMs(pmEnd);
  } else {
    // 24h markets (CRYPTO, FOREX, FUTURES, non-US INDEX, LOCAL)
    const startMs = toMs(0);
    const endMs = toMs(1440);
    appendWindowSlots(slotTimestamps, slotIndexByMinute, inclusiveEndMap, startMs, endMs, stepMinutes);
    for (const m of [0, 240, 480, 720, 960, 1200, 1440]) {
      pushAnchorAtMs(toMs(m));
    }
  }

  return {
    dayKey,
    timeZone,
    slotTimestamps,
    totalSlots: slotTimestamps.length,
    anchorTicks,
    slotIndexByMinute,
    inclusiveEndMap,
  };
}

/** Detect whether a 1m intraday series is close-stamped (shifted +1m, e.g. 09:31..11:30 & 13:01..15:00). */
export function isCloseStampedTimelineSeries(
  bars: readonly Pick<Candle, 'timestamp'>[],
  timeline: IntradaySessionTimeline,
): boolean {
  if (bars.length === 0 || timeline.totalSlots === 0) return false;
  const firstSlotMs = timeline.slotTimestamps[0];
  let hasFirstOpen = false;
  let hasInclusiveEnd = false;
  for (const b of bars) {
    const m = snapMinute(b.timestamp);
    if (m === firstSlotMs) hasFirstOpen = true;
    if (timeline.inclusiveEndMap.has(m)) hasInclusiveEnd = true;
  }
  return !hasFirstOpen && hasInclusiveEnd;
}

/** Map a candle timestamp onto its 0-based slot index inside `timeline`, or -1 if outside. */
export function resolveSlotIndexForTimestamp(
  timestampMs: number,
  timeline: IntradaySessionTimeline,
  closeStamped = false,
): number {
  const rawMin = snapMinute(timestampMs);
  if (closeStamped) {
    const shifted = timeline.slotIndexByMinute.get(rawMin - MINUTE_MS);
    if (shifted !== undefined) return shifted;
  }
  const exact = timeline.slotIndexByMinute.get(rawMin);
  if (exact !== undefined) return exact;
  const endMapped = timeline.inclusiveEndMap.get(rawMin);
  if (endMapped !== undefined) return endMapped;
  return -1;
}

export interface AlignedIntradaySession {
  bars: Candle[];
  firstSlot: number;
  lastSlot: number;
  totalSlots: number;
  closeStamped: boolean;
  timeline: IntradaySessionTimeline;
}

/**
 * Align real 1m candles onto the fixed session timeline `[firstSlot .. lastSlot]`.
 * - Leading empty minutes before `firstSlot` are omitted (positioned via left offset).
 * - Interior missing minutes (`firstSlot < k < lastSlot`) are forward-filled flat with `volume: 0`
 *   so every bar stays locked to its exact clock position on the fixed-width chart.
 * - Future minutes after `lastSlot` are omitted so the right portion of the chart stays blank.
 */
export function alignBarsToSessionTimeline(
  bars: readonly Candle[],
  timeline: IntradaySessionTimeline,
): AlignedIntradaySession {
  if (bars.length === 0 || timeline.totalSlots === 0) {
    return {
      bars: [],
      firstSlot: 0,
      lastSlot: -1,
      totalSlots: timeline.totalSlots,
      closeStamped: false,
      timeline,
    };
  }

  const closeStamped = isCloseStampedTimelineSeries(bars, timeline);
  const bySlot = new Map<number, Candle>();
  let firstSlot = timeline.totalSlots;
  let lastSlot = -1;

  for (const bar of bars) {
    const slot = resolveSlotIndexForTimestamp(bar.timestamp, timeline, closeStamped);
    if (slot < 0 || slot >= timeline.totalSlots) continue;
    const prev = bySlot.get(slot);
    if (!prev) {
      bySlot.set(slot, { ...bar, timestamp: timeline.slotTimestamps[slot] });
    } else {
      // Merge inclusive boundary bar (e.g. 11:30 or 15:00) into the closing minute slot
      bySlot.set(slot, {
        timestamp: timeline.slotTimestamps[slot],
        open: prev.open,
        high: Math.max(prev.high, bar.high),
        low: Math.min(prev.low, bar.low),
        close: bar.close,
        volume:
          (Number.isFinite(prev.volume) ? prev.volume : 0) +
          (Number.isFinite(bar.volume) ? bar.volume : 0),
        turnover:
          typeof prev.turnover === 'number' || typeof bar.turnover === 'number'
            ? (prev.turnover ?? 0) + (bar.turnover ?? 0)
            : undefined,
      });
    }
    if (slot < firstSlot) firstSlot = slot;
    if (slot > lastSlot) lastSlot = slot;
  }

  if (lastSlot < firstSlot) {
    return {
      bars: [...bars],
      firstSlot: 0,
      lastSlot: Math.max(0, bars.length - 1),
      totalSlots: Math.max(timeline.totalSlots, bars.length),
      closeStamped,
      timeline,
    };
  }

  const aligned: Candle[] = [];
  let carryClose = bySlot.get(firstSlot)!.close;
  for (let slot = firstSlot; slot <= lastSlot; slot++) {
    const real = bySlot.get(slot);
    if (real) {
      carryClose = real.close;
      aligned.push(real);
    } else {
      aligned.push({
        timestamp: timeline.slotTimestamps[slot],
        open: carryClose,
        high: carryClose,
        low: carryClose,
        close: carryClose,
        volume: 0,
      });
    }
  }

  return {
    bars: aligned,
    firstSlot,
    lastSlot,
    totalSlots: timeline.totalSlots,
    closeStamped,
    timeline,
  };
}

/**
 * Compute intraday VWAP (volume-weighted typical price), resetting at each
 * trading-day boundary and ignoring zero-volume carry-forward gap bars when volume exists.
 */
export function computeIntradayVwapSeries(
  bars: readonly Candle[],
  instrument: Pick<Instrument, 'market' | 'symbol' | 'secid'>,
  fallbackTimezone = 'UTC',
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
    const dayKey = getAreaTradingDayKey(b.timestamp, instrument, fallbackTimezone);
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
    const hasVol = Number.isFinite(b.volume) && b.volume > 0;
    if (hasVol) {
      cumPV += typical * b.volume;
      cumVol += b.volume;
    }
    // Equal-weight fallback counts real bars (or any bar if the entire feed has no volume)
    if (hasVol || cumVol === 0) {
      cumClose += b.close;
      dayCount += 1;
    }
    out[i] = cumVol > 0 ? cumPV / cumVol : dayCount > 0 ? cumClose / dayCount : b.close;
  }
  return out;
}

/** Resolve the reference baseline price & label for intraday area charts. */
export function resolveAreaBaseline(
  bars: ReadonlyArray<Pick<Candle, 'timestamp' | 'open' | 'close'>>,
  options: {
    instrument: Pick<Instrument, 'market' | 'symbol' | 'secid'>;
    sessionFilter: UsSessionFilter;
    fallbackTimezone?: string;
    quotePrevClose?: number;
    prevDayClose?: number;
    sameDayRthClose?: number;
  },
): { price: number; label: string } | null {
  if (bars.length === 0) return null;

  const isUs = isUsSessionInstrument(options.instrument);
  const lastBar = bars[bars.length - 1];
  const latestClose = lastBar.close;
  const tz = options.fallbackTimezone ?? 'UTC';
  const latestDayKey = getAreaTradingDayKey(lastBar.timestamp, options.instrument, tz);

  let dayStartIdx = bars.length - 1;
  while (
    dayStartIdx > 0 &&
    getAreaTradingDayKey(bars[dayStartIdx - 1].timestamp, options.instrument, tz) === latestDayKey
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
    if (!isUs) {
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

  if (isUs && options.sessionFilter === 'post') {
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

  if (isUs && options.sessionFilter === 'pre') {
    return { price: bars[dayStartIdx].open, label: '盘前开' };
  }
  if (isUs && options.sessionFilter === 'overnight') {
    return { price: bars[dayStartIdx].open, label: '夜盘开' };
  }
  return { price: bars[dayStartIdx].open, label: '基准' };
}

/**
 * Slice a 1m intraday series down to a single trading day across any market (US, CN_A, HK,
 * CRYPTO, etc.), optionally filtering by US trading session while resolving warm-up bars,
 * previous-day close, same-day RTH close, and extended-hours coverage metadata.
 */
export function sliceBarsToTradingDay(
  bars: readonly Candle[],
  instrument: Pick<Instrument, 'market' | 'symbol' | 'secid'>,
  options: {
    dayOffsetFromLatest?: number;
    maxWarmupBars?: number;
    timeframe?: Timeframe;
    sessionFilter?: UsSessionFilter;
    fallbackTimezone?: string;
  } = {},
): UsTradingDaySlice {
  const empty: UsTradingDaySlice = {
    bars: [],
    warmupBars: [],
    dayKey: null,
    availableDays: [],
    dayOffset: 0,
    prevDayClose: undefined,
    sameDayRthClose: undefined,
    isLatestTradingDay: false,
    hasOvernightBars: false,
    hasExtendedBars: false,
  };
  if (bars.length === 0) return empty;

  const isUs = isUsSessionInstrument(instrument);
  const dayOffsetFromLatest = options.dayOffsetFromLatest ?? 0;
  const maxWarmupBars = options.maxWarmupBars ?? 250;
  const timeframe = options.timeframe ?? '1m';
  const sessionFilter: UsSessionFilter = isUs ? (options.sessionFilter ?? 'all') : 'all';
  const fallbackTz = options.fallbackTimezone ?? 'UTC';
  const closeStampedRthOnly = isUs ? isCloseStampedRthOnlySeries(bars.map((b) => b.timestamp)) : false;

  const allDayKeys: string[] = [];
  const allDayKeySet = new Set<string>();
  const closeByDay = new Map<string, number>();
  let hasOvernightBars = false;
  let hasExtendedBars = false;

  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    const dayKey = getAreaTradingDayKey(bar.timestamp, instrument, fallbackTz);
    if (!allDayKeySet.has(dayKey)) {
      allDayKeySet.add(dayKey);
      allDayKeys.push(dayKey);
    }
    if (isUs) {
      const sess = classifyUsSession(bar.timestamp, { closeStampedRthOnly });
      if (sess === 'overnight') {
        hasOvernightBars = true;
        hasExtendedBars = true;
      } else if (sess === 'pre' || sess === 'post') {
        hasExtendedBars = true;
      }
      if (
        isUsRegularTradingBar(bar.timestamp, timeframe, { closeStampedRthOnly }) &&
        Number.isFinite(bar.close) &&
        bar.close > 0
      ) {
        closeByDay.set(dayKey, bar.close);
      }
    } else if (Number.isFinite(bar.close) && bar.close > 0) {
      closeByDay.set(dayKey, bar.close);
    }
  }

  const latestOverallDayKey = allDayKeys[allDayKeys.length - 1] ?? null;

  const filteredRanges: Array<{ dayKey: string; firstBarIndex: number; bars: Candle[] }> = [];
  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    if (
      isUs &&
      sessionFilter !== 'all' &&
      !doesBarMatchUsSessionFilter(bar.timestamp, timeframe, sessionFilter, {
        closeStampedRthOnly,
      })
    ) {
      continue;
    }
    const dayKey = getAreaTradingDayKey(bar.timestamp, instrument, fallbackTz);
    const prev = filteredRanges[filteredRanges.length - 1];
    if (!prev || prev.dayKey !== dayKey) {
      filteredRanges.push({ dayKey, firstBarIndex: i, bars: [bar] });
    } else {
      prev.bars.push(bar);
    }
  }

  if (filteredRanges.length === 0) {
    return {
      ...empty,
      hasOvernightBars,
      hasExtendedBars,
    };
  }

  const availableDays = filteredRanges.map((r) => r.dayKey);
  const maxOffset = filteredRanges.length - 1;
  const rawOffset = Number.isFinite(dayOffsetFromLatest) ? Math.trunc(dayOffsetFromLatest) : 0;
  const clampedOffset = Math.max(0, Math.min(maxOffset, rawOffset));
  const target = filteredRanges[filteredRanges.length - 1 - clampedOffset];

  const sameDayRthClose = isUs ? closeByDay.get(target.dayKey) : undefined;

  let prevDayClose: number | undefined;
  const targetAllIdx = allDayKeys.indexOf(target.dayKey);
  for (let i = targetAllIdx - 1; i >= 0; i--) {
    const candidate = closeByDay.get(allDayKeys[i]);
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
    hasOvernightBars,
    hasExtendedBars,
  };
}

/** Convenience wrapper for slicing US intraday series to a single trading day. */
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
  const opts =
    typeof maxWarmupBarsOrOptions === 'number'
      ? { maxWarmupBars: maxWarmupBarsOrOptions }
      : maxWarmupBarsOrOptions;
  return sliceBarsToTradingDay(
    bars,
    { market: 'US', symbol: 'US' },
    {
      dayOffsetFromLatest,
      maxWarmupBars: opts.maxWarmupBars,
      timeframe: opts.timeframe ?? '5m',
      sessionFilter: opts.sessionFilter ?? 'all',
    },
  );
}

