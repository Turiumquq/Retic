import type { BuiltinTimeframe, Timeframe, TimeframeUnit } from './types.js';

export const BUILTIN_TIMEFRAMES: readonly BuiltinTimeframe[] = [
  '1m',
  '5m',
  '15m',
  '30m',
  '1h',
  '4h',
  '1d',
  '1w',
  '1M',
];

const BUILTIN_TIMEFRAME_SET = new Set<string>(BUILTIN_TIMEFRAMES);

export const TIMEFRAME_UNIT_LIMITS: Record<
  TimeframeUnit,
  { min: number; max: number; label: string }
> = {
  m: { min: 1, max: 1440, label: '分钟' },
  h: { min: 1, max: 24, label: '小时' },
  d: { min: 1, max: 365, label: '日' },
  w: { min: 1, max: 52, label: '周' },
  M: { min: 1, max: 24, label: '月' },
};

const UNIT_RANK: Record<TimeframeUnit, number> = {
  m: 0,
  h: 1,
  d: 2,
  w: 3,
  M: 4,
};

const MAX_CUSTOM_TIMEFRAMES = 50;

export interface ParsedTimeframe {
  value: Timeframe;
  span: number;
  unit: TimeframeUnit;
  label: string;
  fullLabel: string;
  approxMinutes: number;
}

export function isBuiltinTimeframe(tf: string): tf is BuiltinTimeframe {
  return BUILTIN_TIMEFRAME_SET.has(tf);
}

export function canonicalizeTimeframe(
  span: number,
  unit: TimeframeUnit,
): Timeframe | null {
  if (!Number.isInteger(span)) return null;
  const limits = TIMEFRAME_UNIT_LIMITS[unit];
  if (!limits || span < limits.min || span > limits.max) return null;

  // Fold exact hour multiples entered as minutes (e.g. 60m -> 1h, 240m -> 4h, 1440m -> 24h).
  // Never fold days into weeks/months because N trading days != calendar week/month.
  if (unit === 'm' && span >= 60 && span % 60 === 0) {
    const hours = span / 60;
    if (hours <= TIMEFRAME_UNIT_LIMITS.h.max) {
      return `${hours}h` as Timeframe;
    }
  }

  return `${span}${unit}` as Timeframe;
}

function formatUnitDisplayLabel(span: number, unit: TimeframeUnit): string {
  if (unit === 'd') return `${span}D`;
  if (unit === 'w') return `${span}W`;
  return `${span}${unit}`;
}

function computeApproxMinutes(span: number, unit: TimeframeUnit): number {
  switch (unit) {
    case 'm':
      return span;
    case 'h':
      return span * 60;
    case 'd':
      return span * 1440;
    case 'w':
      return span * 10080;
    case 'M':
      return span * 43200;
  }
}

export function parseTimeframe(raw: unknown): ParsedTimeframe | null {
  if (typeof raw !== 'string') return null;
  const match = raw.match(/^([1-9]\d*)([mhdwM])$/);
  if (!match) return null;

  const span = Number(match[1]);
  const unit = match[2] as TimeframeUnit;
  const limits = TIMEFRAME_UNIT_LIMITS[unit];
  if (!Number.isInteger(span) || span < limits.min || span > limits.max) {
    return null;
  }

  return {
    value: `${span}${unit}` as Timeframe,
    span,
    unit,
    label: formatUnitDisplayLabel(span, unit),
    fullLabel: `${span} ${limits.label}`,
    approxMinutes: computeApproxMinutes(span, unit),
  };
}

export function parseTimeframeInput(raw: string): ParsedTimeframe | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^[1-9]\d*$/.test(trimmed)) {
    const tf = canonicalizeTimeframe(Number(trimmed), 'm');
    return tf ? parseTimeframe(tf) : null;
  }

  const match = trimmed.match(/^([1-9]\d*)\s*([a-zA-Z\u4e00-\u9fff]+)$/);
  if (!match) return null;

  const span = Number(match[1]);
  const suffix = match[2];
  const lower = suffix.toLowerCase();

  let unit: TimeframeUnit | null = null;
  if (
    suffix === 'm' ||
    lower === 'min' ||
    lower === 'mins' ||
    lower === 'minute' ||
    lower === 'minutes' ||
    suffix === '分' ||
    suffix === '分钟'
  ) {
    unit = 'm';
  } else if (
    lower === 'h' ||
    lower === 'hr' ||
    lower === 'hrs' ||
    lower === 'hour' ||
    lower === 'hours' ||
    suffix === '小时' ||
    suffix === '时'
  ) {
    unit = 'h';
  } else if (
    lower === 'd' ||
    lower === 'day' ||
    lower === 'days' ||
    suffix === '日' ||
    suffix === '天'
  ) {
    unit = 'd';
  } else if (
    lower === 'w' ||
    lower === 'wk' ||
    lower === 'wks' ||
    lower === 'week' ||
    lower === 'weeks' ||
    suffix === '周'
  ) {
    unit = 'w';
  } else if (
    suffix === 'M' ||
    lower === 'mo' ||
    lower === 'mos' ||
    lower === 'month' ||
    lower === 'months' ||
    suffix === '月' ||
    suffix === '个月'
  ) {
    unit = 'M';
  }

  if (!unit) return null;
  const canonical = canonicalizeTimeframe(span, unit);
  return canonical ? parseTimeframe(canonical) : null;
}

export function isValidTimeframe(raw: unknown): raw is Timeframe {
  return parseTimeframe(raw) !== null;
}

export function formatTimeframeLabel(tf: string): string {
  return parseTimeframe(tf)?.label ?? tf;
}

/** Compact code for dense UI: 15m, 1h, 4h, 1D, 1W, 1M. */
export function formatTimeframeShort(tf: string): string {
  const p = parseTimeframe(tf);
  if (!p) return tf;
  const unit = p.unit === 'd' ? 'D' : p.unit === 'w' ? 'W' : p.unit;
  return `${p.span}${unit}`;
}

export function formatTimeframeFullLabel(tf: string): string {
  return parseTimeframe(tf)?.fullLabel ?? tf;
}

export function compareTimeframes(a: Timeframe, b: Timeframe): number {
  const pa = parseTimeframe(a);
  const pb = parseTimeframe(b);
  if (!pa && !pb) return a.localeCompare(b);
  if (!pa) return 1;
  if (!pb) return -1;

  if (pa.approxMinutes !== pb.approxMinutes) {
    return pa.approxMinutes - pb.approxMinutes;
  }
  if (UNIT_RANK[pa.unit] !== UNIT_RANK[pb.unit]) {
    return UNIT_RANK[pa.unit] - UNIT_RANK[pb.unit];
  }
  return pa.span - pb.span;
}

export function sanitizeCustomTimeframes(raw: unknown): Timeframe[] {
  if (!Array.isArray(raw)) return [];
  const unique = new Set<Timeframe>();
  for (const item of raw) {
    const parsed = parseTimeframe(item);
    if (!parsed) continue;
    const canonical = canonicalizeTimeframe(parsed.span, parsed.unit);
    if (!canonical || isBuiltinTimeframe(canonical)) continue;
    unique.add(canonical);
  }
  return Array.from(unique).sort(compareTimeframes).slice(0, MAX_CUSTOM_TIMEFRAMES);
}

export function getAllTimeframes(customTimeframes: Timeframe[]): Timeframe[] {
  const unique = new Set<Timeframe>(BUILTIN_TIMEFRAMES);
  for (const tf of sanitizeCustomTimeframes(customTimeframes)) {
    unique.add(tf);
  }
  return Array.from(unique).sort(compareTimeframes);
}

export function sanitizeFavoriteTimeframes(
  raw: unknown,
  customTimeframes: Timeframe[],
  fallback: Timeframe[],
): Timeframe[] {
  const allowed = new Set<string>(getAllTimeframes(customTimeframes));
  const unique = new Set<Timeframe>();
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && allowed.has(item)) {
        unique.add(item as Timeframe);
      }
    }
  }
  if (unique.size === 0) {
    return [...fallback];
  }
  return Array.from(unique).sort(compareTimeframes);
}

export function groupTimeframesForMenu(
  customTimeframes: Timeframe[],
): Array<{
  key: 'minutes' | 'hours' | 'days';
  title: string;
  items: ParsedTimeframe[];
}> {
  const allParsed = getAllTimeframes(customTimeframes)
    .map((tf) => parseTimeframe(tf))
    .filter((p): p is ParsedTimeframe => p !== null);

  const groups: Array<{
    key: 'minutes' | 'hours' | 'days';
    title: string;
    items: ParsedTimeframe[];
  }> = [
    {
      key: 'minutes',
      title: '分钟',
      items: allParsed.filter((p) => p.unit === 'm'),
    },
    {
      key: 'hours',
      title: '小时',
      items: allParsed.filter((p) => p.unit === 'h'),
    },
    {
      key: 'days',
      title: '天 / 周 / 月',
      items: allParsed.filter(
        (p) => p.unit === 'd' || p.unit === 'w' || p.unit === 'M',
      ),
    },
  ];

  return groups.filter((g) => g.items.length > 0);
}

/**
 * Count how many of the trailing bars fall inside the last `months` calendar
 * months (measured back from the newest bar). Counting real timestamps rather
 * than multiplying by the timeframe keeps it correct across nights, weekends
 * and holidays. `covered` is false when the loaded history starts after the
 * cutoff, i.e. older data has not been loaded yet.
 */
export function countBarsInRecentMonths(
  timestamps: readonly number[],
  months: number,
): { bars: number; covered: boolean } {
  const n = timestamps.length;
  if (n === 0) return { bars: 0, covered: false };
  const cutoffDate = new Date(timestamps[n - 1]);
  cutoffDate.setMonth(cutoffDate.getMonth() - months);
  const cutoff = cutoffDate.getTime();
  let first = n - 1;
  while (first > 0 && timestamps[first - 1] >= cutoff) first -= 1;
  return { bars: n - first, covered: timestamps[0] < cutoff };
}

/**
 * Whether a bar may have opened between `savedAt` and `now`. Cached bars from
 * then are behind: the live stream would append the current bar right after their last
 * one, leaving the bars in between missing (a gap) until a fresh copy fills them.
 * Windows are the bar period, capped at 30 min so the half-hour starts of hourly and
 * longer bars (09:30, 22:30) count as well.
 */
export function mayHaveNewBar(savedAt: number, now: number, barMinutes: number): boolean {
  const windowMs = Math.min(barMinutes, 30) * 60_000;
  if (!(windowMs > 0)) return true;
  return Math.floor(now / windowMs) !== Math.floor(savedAt / windowMs);
}
