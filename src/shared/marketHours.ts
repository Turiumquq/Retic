import { classifyUsSession, isUsSessionInstrument } from './sessionUtils.js';
import { parseTimeframe } from './timeframeUtils.js';
import type { Instrument, Timeframe } from './types.js';

/**
 * Weekly trading schedule per market, used to tell "trading now" from "closed" for the
 * bar-close countdown. Exchange holidays are not modelled.
 */
type Window = [startMin: number, endMin: number];

interface WeeklySchedule {
  tz: string;
  /** Trading windows per weekday (0 = Sunday), minutes from local midnight. */
  days: Record<number, Window[]>;
}

const weekdays = (windows: Window[]): Record<number, Window[]> => ({
  1: windows,
  2: windows,
  3: windows,
  4: windows,
  5: windows,
});

const SCHEDULES: Partial<Record<Instrument['market'], WeeklySchedule>> = {
  CN_A: { tz: 'Asia/Shanghai', days: weekdays([[570, 690], [780, 900]]) },
  HK: { tz: 'Asia/Hong_Kong', days: weekdays([[570, 720], [780, 960]]) },
  // Sunday 17:00 to Friday 17:00 New York time.
  FOREX: {
    tz: 'America/New_York',
    days: {
      0: [[1020, 1440]],
      1: [[0, 1440]],
      2: [[0, 1440]],
      3: [[0, 1440]],
      4: [[0, 1440]],
      5: [[0, 1020]],
    },
  },
};

// US: regular 09:30–16:00 ET; extended adds pre/post (04:00–20:00) and the overnight
// session (Sunday–Thursday 20:00 to the next day 04:00).
const US_REGULAR: WeeklySchedule = { tz: 'America/New_York', days: weekdays([[570, 960]]) };
const US_EXTENDED: WeeklySchedule = {
  tz: 'America/New_York',
  days: {
    0: [[1200, 1440]],
    1: [[0, 1440]],
    2: [[0, 1440]],
    3: [[0, 1440]],
    4: [[0, 1440]],
    5: [[0, 1200]],
  },
};

const formatterCache = new Map<string, Intl.DateTimeFormat>();
const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function localWeekdayMinute(ts: number, tz: string): { weekday: number; minute: number } {
  let fmt = formatterCache.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'short',
      hour: 'numeric',
      minute: 'numeric',
      hourCycle: 'h23',
    });
    formatterCache.set(tz, fmt);
  }
  let weekday = 0;
  let hour = 0;
  let minute = 0;
  for (const part of fmt.formatToParts(new Date(ts))) {
    if (part.type === 'weekday') weekday = WEEKDAY_INDEX[part.value] ?? 0;
    else if (part.type === 'hour') hour = Number(part.value);
    else if (part.type === 'minute') minute = Number(part.value);
  }
  return { weekday, minute: hour * 60 + minute };
}

const SPOT_METAL_OR_FX_RE = /^(XAU|XAG|XPT|XPD)(USD|EUR|CNH|AUD|GBP)?$|^(EUR|GBP|AUD|NZD|USD|CAD|CHF|JPY){2}$/;

function isSpotMetalOrFxSymbol(symbol: string): boolean {
  const clean = symbol.toUpperCase().replace(/[^A-Z]/g, '');
  return SPOT_METAL_OR_FX_RE.test(clean);
}

/**
 * true / false when the market's hours are known, null when they aren't (futures,
 * non-US indices, local data) so callers can fall back to always showing the clock.
 */
export function isMarketTradingAt(
  instrument: Pick<Instrument, 'market' | 'symbol' | 'secid'>,
  ts: number,
  options?: { usRegularOnly?: boolean },
): boolean | null {
  if (instrument.market === 'CRYPTO') return true;
  if (instrument.market === 'LOCAL') return null;
  const schedule = isUsSessionInstrument(instrument)
    ? options?.usRegularOnly
      ? US_REGULAR
      : US_EXTENDED
    : instrument.market === 'FUTURES' && isSpotMetalOrFxSymbol(instrument.symbol)
      ? SCHEDULES.FOREX
      : SCHEDULES[instrument.market];
  if (!schedule) return null;
  const { weekday, minute } = localWeekdayMinute(ts, schedule.tz);
  return (schedule.days[weekday] ?? []).some(([start, end]) => minute >= start && minute < end);
}

export type MarketStatusKind = 'open' | 'pre' | 'post' | 'overnight' | 'closed';

export interface MarketStatusInfo {
  kind: MarketStatusKind;
  label: string;
}

/**
 * Human-readable live market session status for the bottom symbol details card.
 * Returns null when the instrument's schedule is unknown (futures, non-US indices, local).
 */
export function getMarketStatusInfo(
  instrument: Pick<Instrument, 'market' | 'symbol' | 'secid'>,
  ts: number = Date.now(),
): MarketStatusInfo | null {
  if (instrument.market === 'CRYPTO') {
    return { kind: 'open', label: '开市' };
  }
  if (instrument.market === 'LOCAL') {
    return null;
  }
  if (isUsSessionInstrument(instrument)) {
    if (isMarketTradingAt(instrument, ts, { usRegularOnly: true })) {
      return { kind: 'open', label: '开市' };
    }
    if (isMarketTradingAt(instrument, ts, { usRegularOnly: false })) {
      const session = classifyUsSession(ts);
      if (session === 'pre') return { kind: 'pre', label: '盘前交易' };
      if (session === 'post') return { kind: 'post', label: '盘后交易' };
      if (session === 'overnight') return { kind: 'overnight', label: '夜盘交易' };
    }
    return { kind: 'closed', label: '休市' };
  }
  const open = isMarketTradingAt(instrument, ts);
  if (open === null) return null;
  return open ? { kind: 'open', label: '开市' } : { kind: 'closed', label: '休市' };
}

const COUNTDOWN_UNIT_MS: Record<string, number> = { m: 60_000, h: 3_600_000 };

/**
 * Determine whether the chart is actively forming a live intraday bar right now and
 * should display a bar-close countdown. Prevents bogus countdowns on US stocks that
 * lack live pre/post/overnight K-line feeds (e.g. free RTH-only sources outside regular
 * hours) as well as stale bars on market holidays or halted symbols.
 */
export function shouldShowBarCountdown(
  instrument: Pick<Instrument, 'market' | 'symbol' | 'secid'>,
  timeframe: Timeframe,
  lastBarTimestamp: number | null | undefined,
  nowMs: number,
  options?: {
    usRegularOnly?: boolean;
    closeStampedRthOnly?: boolean;
  },
): boolean {
  const parsed = parseTimeframe(timeframe);
  const unitMs = parsed ? COUNTDOWN_UNIT_MS[parsed.unit] : undefined;
  if (!parsed || !unitMs) return false;

  const trading = isMarketTradingAt(instrument, nowMs, {
    usRegularOnly: options?.usRegularOnly,
  });
  if (trading === false) return false;

  if (typeof lastBarTimestamp !== 'number' || !Number.isFinite(lastBarTimestamp) || lastBarTimestamp <= 0) {
    return false;
  }

  const periodMs = parsed.span * unitMs;
  const ageMs = nowMs - lastBarTimestamp;

  // Outside US regular trading hours (pre / post / overnight): only show a countdown
  // if the chart actually carries fresh bars from the currently active extended session.
  if (
    isUsSessionInstrument(instrument) &&
    !options?.usRegularOnly &&
    isMarketTradingAt(instrument, nowMs, { usRegularOnly: true }) === false
  ) {
    if (options?.closeStampedRthOnly) return false;
    const nowSession = classifyUsSession(nowMs);
    const barSession = classifyUsSession(lastBarTimestamp, {
      closeStampedRthOnly: options?.closeStampedRthOnly,
    });
    if (barSession !== nowSession) return false;
    const maxExtendedAgeMs = Math.max(periodMs * 3, 45 * 60 * 1000);
    if (ageMs >= maxExtendedAgeMs) return false;
    return true;
  }

  // General stale-bar guard (exchange holidays, halted stocks, disconnected feeds).
  const maxStaleAgeMs = Math.max(periodMs * 6, 4 * 60 * 60 * 1000);
  if (ageMs >= maxStaleAgeMs) return false;

  return true;
}

/**
 * Time left in the bar that started at `barStart`, as "mm:ss" or "h:mm:ss". Only for
 * minute/hour bars; daily and longer bars return null.
 */
export function formatBarCountdown(
  timeframe: Timeframe,
  barStart: number,
  now: number,
): string | null {
  const parsed = parseTimeframe(timeframe);
  const unitMs = parsed ? COUNTDOWN_UNIT_MS[parsed.unit] : undefined;
  if (!parsed || !unitMs) return null;
  const periodMs = parsed.span * unitMs;
  const elapsed = now - barStart;
  // Past the bar's end (no new bar yet): count the current period from the bar grid.
  const remaining = periodMs - (((elapsed % periodMs) + periodMs) % periodMs);
  const totalSec = Math.max(0, Math.ceil(remaining / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const mmss = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return h > 0 ? `${h}:${mmss}` : mmss;
}
