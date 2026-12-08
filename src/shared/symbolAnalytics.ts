import type { Candle, Instrument } from './types.js';
import { cryptoPairSymbol } from './cryptoContract.js';

export type PerformancePeriodKey = '1W' | '1M' | '3M' | '6M' | 'YTD' | '1Y';

export interface PerformanceItem {
  key: PerformancePeriodKey;
  label: string;
  pct: number | null;
}

export interface SeasonalityPoint {
  /** Normalized progress within the calendar year: 0 (Jan 1) .. 1 (Dec 31). */
  x: number;
  /** Cumulative % return relative to the prior year's close (or first bar of the year). */
  pct: number;
  month: number;
  day: number;
}

export interface SeasonalityYearSeries {
  year: number;
  isCurrent: boolean;
  latestPct: number;
  points: SeasonalityPoint[];
}

export interface SymbolAnalytics {
  avgVolume30: number | null;
  performance: PerformanceItem[];
  seasonality: SeasonalityYearSeries[];
}

interface CalendarDate {
  year: number;
  month: number; // 1..12
  day: number;   // 1..31
  ordinal: number; // YYYYMMDD integer for fast comparison
  utcMidnightMs: number;
}

const CST_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function makeCalendarDate(year: number, month: number, day: number): CalendarDate {
  return {
    year,
    month,
    day,
    ordinal: year * 10000 + month * 100 + day,
    utcMidnightMs: Date.UTC(year, month - 1, day),
  };
}

/**
 * Normalize daily candle timestamps across adapters (Eastmoney 00:00 CST, Binance 00:00 UTC,
 * MT5 00:00 UTC+2/3, Futu 00:00 ET/HKT) to their canonical calendar trading date.
 */
function toCalendarDate(tsMs: number): CalendarDate {
  const shifted = new Date(tsMs + CST_OFFSET_MS);
  return makeCalendarDate(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth() + 1,
    shifted.getUTCDate(),
  );
}

function shiftCalendarDate(
  base: CalendarDate,
  delta: { days?: number; months?: number; years?: number },
): CalendarDate {
  if (delta.days) {
    const d = new Date(base.utcMidnightMs + delta.days * DAY_MS);
    return makeCalendarDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  const totalMonths = base.year * 12 + (base.month - 1) + (delta.months ?? 0) + (delta.years ?? 0) * 12;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12 + 1;
  const clampedDay = Math.min(base.day, daysInMonth(targetYear, targetMonth));
  return makeCalendarDate(targetYear, targetMonth, clampedDay);
}

function dayOfYearProgress(date: CalendarDate): number {
  const jan1Ms = Date.UTC(date.year, 0, 1);
  const dayIdx = Math.max(0, Math.round((date.utcMidnightMs - jan1Ms) / DAY_MS));
  const denom = isLeapYear(date.year) ? 365 : 364;
  return Math.min(1, dayIdx / denom);
}

const CRYPTO_QUOTES = ['USDT', 'USDC', 'FDUSD', 'BUSD', 'USD', 'BTC', 'ETH', 'EUR'] as const;
const INTL_FUTURES_EXCHANGES = new Set(['COMEX', 'NYMEX', 'CME', 'CBOT', 'ICE', 'LME']);
const CN_FUTURES_EXCHANGES = new Set(['SHFE', 'DCE', 'CZCE', 'CFFEX', 'INE', 'GFEX']);
const USD_COMMODITY_SYMBOLS = new Set([
  'USOIL', 'UKOIL', 'WTI', 'BRENT', 'NGAS', 'COPPER', 'XAUUSD', 'XAGUSD', 'XPTUSD', 'XPDUSD',
]);

/**
 * Infer a short display currency unit (e.g. USD, CNY, HKD, USDT) for the symbol details hero price.
 * Returns null for indices and unknown instruments where a currency code would be misleading.
 */
export function getInstrumentCurrency(
  instrument: Pick<Instrument, 'market' | 'symbol' | 'exchange' | 'secid'>,
): string | null {
  switch (instrument.market) {
    case 'US':
      return 'USD';
    case 'CN_A':
      return 'CNY';
    case 'HK':
      return 'HKD';
    case 'INDEX':
    case 'LOCAL':
      return null;
    case 'CRYPTO': {
      const clean = cryptoPairSymbol(instrument.symbol).replace(/[^A-Z0-9]/g, '');
      for (const quote of CRYPTO_QUOTES) {
        if (clean.length > quote.length && clean.endsWith(quote)) {
          return quote;
        }
      }
      return 'USDT';
    }
    case 'FOREX': {
      const base = instrument.symbol.toUpperCase().replace(/[^A-Z]/g, '');
      if (USD_COMMODITY_SYMBOLS.has(base)) return 'USD';
      if (base.length === 6) return base.slice(3);
      if (base.endsWith('USD')) return 'USD';
      return null;
    }
    case 'FUTURES': {
      const base = instrument.symbol.toUpperCase().replace(/[^A-Z]/g, '');
      if (USD_COMMODITY_SYMBOLS.has(base)) return 'USD';
      if (base.length === 6 && /^(XAU|XAG|XPT|XPD|EUR|GBP|AUD|NZD|USD|CAD|CHF|JPY)/.test(base)) {
        return base.slice(3);
      }
      const exch = (instrument.exchange ?? '').toUpperCase();
      if (INTL_FUTURES_EXCHANGES.has(exch)) return 'USD';
      if (CN_FUTURES_EXCHANGES.has(exch)) return 'CNY';
      const secid = instrument.secid ?? '';
      if (/^(113|114|115|142|220|225)\./.test(secid)) return 'CNY';
      if (/^(101|102|103|104|122)\./.test(secid)) return 'USD';
      return null;
    }
    default:
      return null;
  }
}

interface DatedBar {
  date: CalendarDate;
  bar: Candle;
}

function findReferenceClose(
  bars: DatedBar[],
  target: CalendarDate,
  maxGapDays = 21,
): number | null {
  // Binary search for the last bar with date.ordinal <= target.ordinal
  let lo = 0;
  let hi = bars.length - 1;
  let idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].date.ordinal <= target.ordinal) {
      idx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (idx < 0) return null;
  const ref = bars[idx];
  const gapDays = Math.round((target.utcMidnightMs - ref.date.utcMidnightMs) / DAY_MS);
  if (gapDays > maxGapDays) return null;
  return ref.bar.close > 0 ? ref.bar.close : null;
}

/**
 * Verify that live quote volume and 30-day average kline volume share compatible units
 * (e.g., reject comparing Sina exchange share volume ~2.8e8 against MT5 tick volume ~4.6e4).
 */
export function isVolumeComparisonCompatible(
  liveVolume: number | undefined,
  avgVolume30: number | null | undefined,
): boolean {
  if (!liveVolume || !avgVolume30 || !Number.isFinite(liveVolume) || !Number.isFinite(avgVolume30)) {
    return false;
  }
  if (liveVolume <= 0 || avgVolume30 <= 0) return false;
  const ratio = liveVolume / avgVolume30;
  if (ratio > 25) return false;
  if (ratio < 0.002 && avgVolume30 > 1e5) return false;
  return true;
}

const PERFORMANCE_DEFS: ReadonlyArray<{ key: PerformancePeriodKey; label: string }> = [
  { key: '1W', label: '1W' },
  { key: '1M', label: '1M' },
  { key: '3M', label: '3M' },
  { key: '6M', label: '6M' },
  { key: 'YTD', label: 'YTD' },
  { key: '1Y', label: '1Y' },
];

/**
 * Compute 30-day average volume, multi-horizon performance returns (1W/1M/3M/6M/YTD/1Y),
 * and multi-year seasonality curves (up to 3 most recent calendar years) from daily candles.
 */
export function computeSymbolAnalytics(
  dailyBars: Candle[],
  options?: {
    livePrice?: number | null;
    nowMs?: number;
    maxSeasonalityYears?: number;
  },
): SymbolAnalytics {
  const emptyPerf: PerformanceItem[] = PERFORMANCE_DEFS.map((d) => ({
    key: d.key,
    label: d.label,
    pct: null,
  }));

  if (!dailyBars || dailyBars.length === 0) {
    return { avgVolume30: null, performance: emptyPerf, seasonality: [] };
  }

  // Deduplicate by calendar date, keeping the latest candle for each date, sorted ascending.
  const byOrdinal = new Map<number, DatedBar>();
  for (const bar of dailyBars) {
    if (!Number.isFinite(bar.timestamp) || !Number.isFinite(bar.close) || bar.close <= 0) continue;
    const date = toCalendarDate(bar.timestamp);
    const existing = byOrdinal.get(date.ordinal);
    if (!existing || bar.timestamp >= existing.bar.timestamp) {
      byOrdinal.set(date.ordinal, { date, bar });
    }
  }

  const sorted = Array.from(byOrdinal.values()).sort((a, b) => a.date.ordinal - b.date.ordinal);
  if (sorted.length === 0) {
    return { avgVolume30: null, performance: emptyPerf, seasonality: [] };
  }

  const nowMs = options?.nowMs ?? Date.now();
  const todayDate = toCalendarDate(nowMs);
  const lastEntry = sorted[sorted.length - 1];
  const livePrice =
    options?.livePrice && Number.isFinite(options.livePrice) && options.livePrice > 0
      ? options.livePrice
      : null;
  const currentPrice = livePrice ?? lastEntry.bar.close;

  // 1. 30-day average volume across completed prior daily bars (excluding today's partial session).
  const completedVolBars = sorted.filter(
    (entry) =>
      entry.date.ordinal < todayDate.ordinal &&
      Number.isFinite(entry.bar.volume) &&
      entry.bar.volume > 0,
  );
  const volSample =
    completedVolBars.length >= 5
      ? completedVolBars.slice(-30)
      : sorted
          .slice(0, -1)
          .filter((e) => Number.isFinite(e.bar.volume) && e.bar.volume > 0)
          .slice(-30);
  const avgVolume30 =
    volSample.length >= 5
      ? volSample.reduce((sum, e) => sum + e.bar.volume, 0) / volSample.length
      : null;

  // 2. Multi-horizon performance returns.
  const anchorDate =
    livePrice && todayDate.ordinal > lastEntry.date.ordinal ? todayDate : lastEntry.date;

  const targetDates: Record<PerformancePeriodKey, CalendarDate> = {
    '1W': shiftCalendarDate(anchorDate, { days: -7 }),
    '1M': shiftCalendarDate(anchorDate, { months: -1 }),
    '3M': shiftCalendarDate(anchorDate, { months: -3 }),
    '6M': shiftCalendarDate(anchorDate, { months: -6 }),
    YTD: makeCalendarDate(anchorDate.year - 1, 12, 31),
    '1Y': shiftCalendarDate(anchorDate, { years: -1 }),
  };

  const performance: PerformanceItem[] = PERFORMANCE_DEFS.map(({ key, label }) => {
    const refClose = findReferenceClose(sorted, targetDates[key]);
    if (refClose === null || refClose <= 0) {
      return { key, label, pct: null };
    }
    return {
      key,
      label,
      pct: ((currentPrice - refClose) / refClose) * 100,
    };
  });

  // 3. Multi-year Seasonality (most recent N calendar years, default 3).
  const byYear = new Map<number, DatedBar[]>();
  for (const entry of sorted) {
    let bucket = byYear.get(entry.date.year);
    if (!bucket) {
      bucket = [];
      byYear.set(entry.date.year, bucket);
    }
    bucket.push(entry);
  }

  const maxYears = options?.maxSeasonalityYears ?? 3;
  const yearsDesc = Array.from(byYear.keys()).sort((a, b) => b - a);
  const latestYear = yearsDesc[0];
  const seasonality: SeasonalityYearSeries[] = [];

  for (const year of yearsDesc) {
    if (seasonality.length >= maxYears) break;
    const yearBars = byYear.get(year)!;
    const prevYearBars = byYear.get(year - 1);
    const prevYearClose =
      prevYearBars && prevYearBars.length > 0
        ? prevYearBars[prevYearBars.length - 1].bar.close
        : null;
    const firstBar = yearBars[0].bar;
    const basePrice =
      prevYearClose && prevYearClose > 0
        ? prevYearClose
        : firstBar.open > 0
          ? firstBar.open
          : firstBar.close;

    if (!Number.isFinite(basePrice) || basePrice <= 0) continue;

    const points: SeasonalityPoint[] = yearBars.map((entry) => ({
      x: dayOfYearProgress(entry.date),
      pct: ((entry.bar.close - basePrice) / basePrice) * 100,
      month: entry.date.month,
      day: entry.date.day,
    }));

    // Keep the current year curve aligned with the live price.
    if (year === latestYear && livePrice && todayDate.year === year) {
      const livePct = ((livePrice - basePrice) / basePrice) * 100;
      const lastYearBar = yearBars[yearBars.length - 1];
      if (lastYearBar.date.ordinal === todayDate.ordinal) {
        points[points.length - 1] = {
          ...points[points.length - 1],
          pct: livePct,
        };
      } else if (todayDate.ordinal > lastYearBar.date.ordinal) {
        points.push({
          x: dayOfYearProgress(todayDate),
          pct: livePct,
          month: todayDate.month,
          day: todayDate.day,
        });
      }
    }

    if (points.length < 2) continue;

    seasonality.push({
      year,
      isCurrent: year === latestYear,
      latestPct: points[points.length - 1].pct,
      points,
    });
  }

  return {
    avgVolume30,
    performance,
    seasonality,
  };
}
