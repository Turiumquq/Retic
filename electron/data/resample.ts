import type {
  BuiltinTimeframe,
  Candle,
  Timeframe,
  TimeframeUnit,
} from '../../src/shared/types.js';
import { isBuiltinTimeframe, parseTimeframe } from '../../src/shared/timeframeUtils.js';

const CST_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const FIRST_MONDAY_UTC_MS = Date.UTC(1970, 0, 5);

const BINANCE_NATIVE_TIMEFRAMES = new Set<string>([
  '1m',
  '3m',
  '5m',
  '15m',
  '30m',
  '1h',
  '2h',
  '4h',
  '6h',
  '8h',
  '12h',
  '1d',
  '3d',
  '1w',
  '1M',
]);

export function isBinanceNativeTimeframe(tf: Timeframe): boolean {
  return BINANCE_NATIVE_TIMEFRAMES.has(tf);
}

export type ResampleStrategy =
  | 'passthrough'
  | 'intraday_bucket'
  | 'trading_days'
  | 'crypto_days'
  | 'trading_weeks'
  | 'crypto_weeks'
  | 'calendar_months';

export interface ResamplePlan {
  timeframe: Timeframe;
  baseTimeframe: BuiltinTimeframe;
  span: number;
  unit: TimeframeUnit;
  factor: number;
  strategy: ResampleStrategy;
  offsetMs: number;
  intervalMinutes: number;
}

export function resolveResamplePlan(
  tf: Timeframe,
  options: { isCrypto: boolean },
): ResamplePlan {
  const parsed = parseTimeframe(tf);
  const offsetMs = options.isCrypto ? 0 : CST_OFFSET_MS;

  if (!parsed) {
    return {
      timeframe: '1d',
      baseTimeframe: '1d',
      span: 1,
      unit: 'd',
      factor: 1,
      strategy: 'passthrough',
      offsetMs,
      intervalMinutes: 1440,
    };
  }

  if (isBuiltinTimeframe(tf)) {
    return {
      timeframe: tf,
      baseTimeframe: tf,
      span: parsed.span,
      unit: parsed.unit,
      factor: 1,
      strategy: 'passthrough',
      offsetMs,
      intervalMinutes: parsed.approxMinutes,
    };
  }

  const { span, unit } = parsed;

  switch (unit) {
    case 'm': {
      let baseTimeframe: BuiltinTimeframe = '1m';
      let factor = span;
      if (span % 60 === 0) {
        baseTimeframe = '1h';
        factor = span / 60;
      } else if (span % 30 === 0) {
        baseTimeframe = '30m';
        factor = span / 30;
      } else if (span % 15 === 0) {
        baseTimeframe = '15m';
        factor = span / 15;
      } else if (span % 5 === 0) {
        baseTimeframe = '5m';
        factor = span / 5;
      }
      return {
        timeframe: tf,
        baseTimeframe,
        span,
        unit,
        factor,
        strategy: 'intraday_bucket',
        offsetMs,
        intervalMinutes: span,
      };
    }

    case 'h': {
      const use4h = options.isCrypto && span % 4 === 0;
      return {
        timeframe: tf,
        baseTimeframe: use4h ? '4h' : '1h',
        span,
        unit,
        factor: use4h ? span / 4 : span,
        strategy: 'intraday_bucket',
        offsetMs,
        intervalMinutes: span * 60,
      };
    }

    case 'd':
      return {
        timeframe: tf,
        baseTimeframe: '1d',
        span,
        unit,
        factor: span,
        strategy: options.isCrypto ? 'crypto_days' : 'trading_days',
        offsetMs,
        intervalMinutes: span * 1440,
      };

    case 'w':
      return {
        timeframe: tf,
        baseTimeframe: '1w',
        span,
        unit,
        factor: span,
        strategy: options.isCrypto ? 'crypto_weeks' : 'trading_weeks',
        offsetMs,
        intervalMinutes: span * 10080,
      };

    case 'M':
      return {
        timeframe: tf,
        baseTimeframe: '1M',
        span,
        unit,
        factor: span,
        strategy: 'calendar_months',
        offsetMs,
        intervalMinutes: span * 43200,
      };
  }
}

export function dedupAndSortCandles(bars: Candle[]): Candle[] {
  if (bars.length === 0) return [];
  const map = new Map<number, Candle>();
  for (const bar of bars) {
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
    map.set(bar.timestamp, bar);
  }
  return Array.from(map.values()).sort((a, b) => a.timestamp - b.timestamp);
}

/**
 * Before a session opens, quote providers may already list the day's bar with the previous
 * close as open / close and 0 for high and low. Nothing has traded, so it is not a bar yet;
 * drawn, it is a column from the price down to 0. A real bar at 0 (adjusted prices of old
 * bars can round to it) has every price at 0 and some volume.
 */
export function isPlaceholderCandle(bar: Candle): boolean {
  if (bar.high !== 0 || bar.low !== 0) return false;
  return bar.open !== 0 || bar.close !== 0 || !(bar.volume > 0);
}

export function dropPlaceholderCandles(bars: Candle[]): Candle[] {
  return bars.some(isPlaceholderCandle) ? bars.filter((b) => !isPlaceholderCandle(b)) : bars;
}

export function mergeCandleGroup(group: Candle[]): Candle {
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

export function aggregateByConsecutiveCount(
  bars: Candle[],
  span: number,
  align: 'start' | 'end' = 'start',
): Candle[] {
  const sorted = dedupAndSortCandles(bars);
  if (sorted.length === 0 || span <= 1) return sorted;

  const out: Candle[] = [];
  if (align === 'end') {
    const rem = sorted.length % span;
    let idx = 0;
    if (rem > 0) {
      out.push(mergeCandleGroup(sorted.slice(0, rem)));
      idx = rem;
    }
    for (; idx < sorted.length; idx += span) {
      out.push(mergeCandleGroup(sorted.slice(idx, idx + span)));
    }
    return out;
  }

  for (let idx = 0; idx < sorted.length; idx += span) {
    out.push(mergeCandleGroup(sorted.slice(idx, idx + span)));
  }
  return out;
}

export function getBucketKeyForBar(bar: Candle, plan: ResamplePlan): number | null {
  switch (plan.strategy) {
    case 'intraday_bucket': {
      const bucketMs = plan.intervalMinutes * 60_000;
      return Math.floor((bar.timestamp + plan.offsetMs) / bucketMs);
    }
    case 'crypto_days':
      return Math.floor(Math.floor(bar.timestamp / DAY_MS) / plan.span);
    case 'crypto_weeks':
      return Math.floor(
        Math.floor((bar.timestamp - FIRST_MONDAY_UTC_MS) / (7 * DAY_MS)) / plan.span,
      );
    case 'calendar_months': {
      const dt = new Date(bar.timestamp + plan.offsetMs);
      return Math.floor((dt.getUTCFullYear() * 12 + dt.getUTCMonth()) / plan.span);
    }
    default:
      return null;
  }
}

export function isAtBucketStart(bar: Candle, plan: ResamplePlan): boolean {
  switch (plan.strategy) {
    case 'intraday_bucket': {
      const bucketMs = plan.intervalMinutes * 60_000;
      return (bar.timestamp + plan.offsetMs) % bucketMs === 0;
    }
    case 'crypto_days':
      return Math.floor(bar.timestamp / DAY_MS) % plan.span === 0;
    case 'crypto_weeks':
      return (
        Math.floor((bar.timestamp - FIRST_MONDAY_UTC_MS) / (7 * DAY_MS)) % plan.span === 0
      );
    case 'calendar_months': {
      const dt = new Date(bar.timestamp + plan.offsetMs);
      return (dt.getUTCFullYear() * 12 + dt.getUTCMonth()) % plan.span === 0;
    }
    default:
      return true;
  }
}

export function aggregateByBucket(bars: Candle[], plan: ResamplePlan): Candle[] {
  const sorted = dedupAndSortCandles(bars);
  if (sorted.length === 0) return [];
  if (plan.strategy === 'passthrough') return sorted;

  const out: Candle[] = [];
  let currentGroup: Candle[] = [];
  let currentKey: number | null = null;

  for (const bar of sorted) {
    const key = getBucketKeyForBar(bar, plan);
    if (key === null) return sorted;
    if (currentKey === null || key !== currentKey) {
      if (currentGroup.length > 0) {
        out.push(mergeCandleGroup(currentGroup));
      }
      currentKey = key;
      currentGroup = [bar];
    } else {
      currentGroup.push(bar);
    }
  }

  if (currentGroup.length > 0) {
    out.push(mergeCandleGroup(currentGroup));
  }
  return out;
}

export function resampleCandles(baseBars: Candle[], plan: ResamplePlan): Candle[] {
  if (plan.strategy === 'passthrough') {
    return dedupAndSortCandles(baseBars);
  }
  if (plan.strategy === 'trading_days' || plan.strategy === 'trading_weeks') {
    return aggregateByConsecutiveCount(baseBars, plan.span, 'start');
  }
  return aggregateByBucket(baseBars, plan);
}

function groupByStringKey(
  sorted: Candle[],
  keyFn: (bar: Candle) => string,
): Candle[] {
  const out: Candle[] = [];
  let group: Candle[] = [];
  let currentKey = '';

  for (const bar of sorted) {
    const key = keyFn(bar);
    if (group.length === 0 || key !== currentKey) {
      if (group.length > 0) out.push(mergeCandleGroup(group));
      currentKey = key;
      group = [bar];
    } else {
      group.push(bar);
    }
  }

  if (group.length > 0) out.push(mergeCandleGroup(group));
  return out;
}

function collapseIntradayToDailyCst(sorted: Candle[]): Candle[] {
  return groupByStringKey(sorted, (bar) => {
    const cst = new Date(bar.timestamp + CST_OFFSET_MS);
    return `${cst.getUTCFullYear()}-${cst.getUTCMonth()}-${cst.getUTCDate()}`;
  });
}

function collapseDailyToWeeklyCst(sorted: Candle[]): Candle[] {
  return groupByStringKey(sorted, (bar) => {
    const cst = new Date(bar.timestamp + CST_OFFSET_MS);
    const diffToMon = (cst.getUTCDay() + 6) % 7;
    const mon = new Date(
      Date.UTC(cst.getUTCFullYear(), cst.getUTCMonth(), cst.getUTCDate() - diffToMon),
    );
    return `${mon.getUTCFullYear()}-${mon.getUTCMonth()}-${mon.getUTCDate()}`;
  });
}

function collapseToMonthlyCst(sorted: Candle[]): Candle[] {
  return groupByStringKey(sorted, (bar) => {
    const cst = new Date(bar.timestamp + CST_OFFSET_MS);
    return `${cst.getUTCFullYear()}-${cst.getUTCMonth()}`;
  });
}

function estimateMedianDeltaMs(sorted: Candle[]): number {
  const deltas: number[] = [];
  const limit = Math.min(sorted.length - 1, 50);
  for (let i = 1; i <= limit; i++) {
    const diff = sorted[i].timestamp - sorted[i - 1].timestamp;
    if (diff > 0) deltas.push(diff);
  }
  if (deltas.length === 0) return 0;
  deltas.sort((a, b) => a - b);
  return deltas[Math.floor(deltas.length / 2)];
}

export function resampleLocalCsvCandles(
  rawBars: Candle[],
  timeframe: Timeframe,
): Candle[] {
  const sorted = dedupAndSortCandles(rawBars);
  if (sorted.length <= 1) return sorted;

  const parsed = parseTimeframe(timeframe);
  if (!parsed) return sorted;

  const medianDeltaMs = estimateMedianDeltaMs(sorted);
  if (medianDeltaMs > 0 && parsed.approxMinutes * 60_000 <= medianDeltaMs * 1.15) {
    return sorted;
  }

  switch (parsed.unit) {
    case 'm':
    case 'h': {
      const plan = resolveResamplePlan(timeframe, { isCrypto: false });
      if (plan.strategy === 'passthrough') {
        return aggregateByBucket(sorted, {
          ...plan,
          strategy: 'intraday_bucket',
        });
      }
      return aggregateByBucket(sorted, plan);
    }

    case 'd': {
      const daily =
        medianDeltaMs > 0 && medianDeltaMs < 20 * 3600_000
          ? collapseIntradayToDailyCst(sorted)
          : sorted;
      return parsed.span <= 1
        ? daily
        : aggregateByConsecutiveCount(daily, parsed.span, 'start');
    }

    case 'w': {
      let weekly = sorted;
      if (medianDeltaMs > 0 && medianDeltaMs < 20 * 3600_000) {
        weekly = collapseDailyToWeeklyCst(collapseIntradayToDailyCst(sorted));
      } else if (medianDeltaMs > 0 && medianDeltaMs < 5 * DAY_MS) {
        weekly = collapseDailyToWeeklyCst(sorted);
      }
      return parsed.span <= 1
        ? weekly
        : aggregateByConsecutiveCount(weekly, parsed.span, 'start');
    }

    case 'M': {
      const monthly =
        medianDeltaMs > 0 && medianDeltaMs < 20 * DAY_MS
          ? collapseToMonthlyCst(sorted)
          : sorted;
      if (parsed.span <= 1) return monthly;
      const plan = resolveResamplePlan(timeframe, { isCrypto: false });
      return aggregateByBucket(monthly, plan);
    }
  }
}
