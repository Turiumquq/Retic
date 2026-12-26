import {
  DISPLAY_PERIOD_LIMIT,
  describeYoY,
  fiscalQuarterLabel,
  formatCompactPeriodLabel,
  periodEndingNear,
  yearAgoPeriod,
} from './fundamentalsUtils.js';
import type { CompanyFundamentals, EarningsForecastPeriod, FinancialPeriod } from './types.js';

export type TimelineMode = 'single' | 'cumulative' | 'annual';
export type TimelineMetric =
  | 'revenue'
  | 'netProfit'
  | 'grossMargin'
  | 'netMargin'
  | 'eps'
  | 'dividend';
export type ChangeBasis = 'yearAgo' | 'previous';

export interface Change {
  text: string;
  up: boolean;
}

type Values = Partial<Record<TimelineMetric, number>>;

export interface TimelinePeriod {
  label: string;
  reportDate: string;
  /** Set on forecasts: 「预期」, or the kind of the company's own guidance. */
  forecast?: string;
  values: Values;
  changes: Record<ChangeBasis, Partial<Record<TimelineMetric, Change>>>;
}

const COMPARED = ['revenue', 'netProfit', 'grossMargin', 'netMargin', 'eps'] as const;
const FORECAST_LIMIT = 2;
/** Analysts' EPS often leaves out one-off items; further apart than this it is another measure. */
const EPS_TOLERANCE = 0.1;
const isSameMeasure = (a: number, b: number) => Math.abs(a / b - 1) <= EPS_TOLERANCE;
/** Share counts this far apart in neighbouring periods mean a split rather than an offering. */
const SPLIT_RATIO = 1.8;
const LONGEST_PERIOD_DAYS: Record<Exclude<TimelineMode, 'cumulative'>, number> = {
  single: 200,
  annual: 400,
};

const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

/** Change of a margin, in percentage points. */
export function describePointChange(now?: number, before?: number): Change | undefined {
  if (now === undefined || before === undefined) return undefined;
  const diff = now - before;
  return { text: `${diff >= 0 ? '+' : '−'}${Math.abs(diff).toFixed(1)}pt`, up: diff >= 0 };
}

/** Dividends are left out: payments rarely fall in the same quarter each year. */
function describeChanges(
  now: Values,
  before: Values,
  reported: Values = {},
): Partial<Record<TimelineMetric, Change>> {
  return Object.fromEntries(
    COMPARED.map((metric) => [
      metric,
      metric === 'grossMargin' || metric === 'netMargin'
        ? describePointChange(now[metric], before[metric])
        : describeYoY(now[metric], before[metric], reported[metric]),
    ]),
  );
}

/** Dividends that went ex during the period, in the statements' currency only. */
function dividendWithin(
  data: CompanyFundamentals,
  mode: TimelineMode,
  period: FinancialPeriod,
  before: FinancialPeriod | undefined,
): number | undefined {
  const start =
    mode === 'cumulative'
      ? data.annualPeriods?.filter((p) => p.reportDate < period.reportDate).at(-1)?.reportDate
      : before && daysBetween(before.reportDate, period.reportDate) <= LONGEST_PERIOD_DAYS[mode]
        ? before.reportDate
        : undefined;
  if (!start) return undefined;
  let total = 0;
  for (const d of data.dividends) {
    if (d.currency === data.currency && d.exDate > start && d.exDate <= period.reportDate) {
      total += d.perShare ?? 0;
    }
  }
  return total || undefined;
}

/** Whether the forecast EPS is measured like the reported one, judged on the latest shared period. */
export function isForecastEpsComparable(data: CompanyFundamentals): boolean {
  const reference = data.forecast?.outlook?.periods.filter((p) => !p.forecast && p.eps).at(-1);
  if (!reference?.eps) return false;
  return [data.periods, data.annualPeriods ?? []].some((periods) => {
    const eps = periodEndingNear(periods, reference.reportDate)?.eps;
    return eps !== undefined && isSameMeasure(eps, reference.eps!);
  });
}

/**
 * First period whose EPS counts shares like the latest one. EPS arrives adjusted for splits;
 * a share count that still jumps is one the price history does not show, or could not be read.
 */
function firstSplitAdjusted(periods: FinancialPeriod[]): string {
  let shares: number | undefined;
  for (let i = periods.length - 1; i >= 0; i--) {
    const { eps, netProfit } = periods[i];
    // Rounding makes the count behind a tiny EPS meaningless.
    if (!netProfit || eps === undefined || Math.abs(eps) < 0.05) continue;
    const count = netProfit / eps;
    if (count <= 0) continue;
    if (shares && Math.max(shares / count, count / shares) >= SPLIT_RATIO) {
      return periods[i + 1].reportDate;
    }
    shares = count;
  }
  return '';
}

function annualLabel(period: FinancialPeriod): string {
  return formatCompactPeriodLabel(period).replace(/^(\d{2})FY$/, '20$1');
}

function forecastLabel(
  fiscalEnd: string,
  mode: TimelineMode,
  actuals: FinancialPeriod[],
  latest: FinancialPeriod,
): string {
  if (mode !== 'annual') return fiscalQuarterLabel(fiscalEnd, actuals);
  const years = Math.round(daysBetween(latest.reportDate, fiscalEnd) / 365.25);
  return String(Number(annualLabel(latest)) + years);
}

/** Reported periods of one kind followed by the next forecasts, each with its changes. */
export function buildTimeline(data: CompanyFundamentals, mode: TimelineMode): TimelinePeriod[] {
  const actuals =
    mode === 'annual'
      ? (data.annualPeriods ?? [])
      : mode === 'cumulative'
        ? (data.cumulativePeriods ?? [])
        : data.periods;
  const latest = actuals.at(-1);
  if (!latest) return [];

  const splitAdjustedFrom = firstSplitAdjusted(actuals);
  const valuesOf = (p: FinancialPeriod): Values => {
    const { revenue, netProfit, grossMargin, netMargin } = p;
    const eps = p.reportDate >= splitAdjustedFrom ? p.eps : undefined;
    const dividend = dividendWithin(data, mode, p, actuals[actuals.indexOf(p) - 1]);
    return { revenue, netProfit, grossMargin, netMargin, eps, dividend };
  };
  const valuesBefore = (p?: FinancialPeriod) => (p ? valuesOf(p) : {});

  const timeline = actuals.slice(-DISPLAY_PERIOD_LIMIT).map((p): TimelinePeriod => {
    const values = valuesOf(p);
    return {
      label: mode === 'annual' ? annualLabel(p) : formatCompactPeriodLabel(p),
      reportDate: p.reportDate,
      values,
      changes: {
        yearAgo: describeChanges(values, valuesBefore(yearAgoPeriod(actuals, p)), {
          revenue: p.revenueYoY,
          netProfit: p.netProfitYoY,
        }),
        previous: describeChanges(values, valuesBefore(actuals[actuals.indexOf(p) - 1])),
      },
    };
  });

  const forecasts: EarningsForecastPeriod[] =
    (mode === 'single'
      ? data.forecast?.quarterly
      : mode === 'annual'
        ? data.forecast?.annual
        : undefined) ?? [];
  const epsComparable = isForecastEpsComparable(data);
  for (const f of forecasts) {
    if (timeline.filter((p) => p.forecast).length === FORECAST_LIMIT) break;
    if (!f.fiscalEnd || daysBetween(latest.reportDate, f.fiscalEnd) <= 20) continue;
    const values: Values = {
      revenue: f.revenue,
      netProfit: f.netProfit,
      netMargin: f.revenue && f.netProfit !== undefined ? (f.netProfit / f.revenue) * 100 : undefined,
      eps: epsComparable ? f.eps : undefined,
    };
    if (Object.values(values).every((v) => v === undefined)) continue;
    const reported = yearAgoPeriod(actuals, { reportDate: f.fiscalEnd });
    const yearAgo = reported
      ? valuesOf(reported)
      : (yearAgoPeriod(timeline, { reportDate: f.fiscalEnd })?.values ?? {});
    timeline.push({
      label: forecastLabel(f.fiscalEnd, mode, actuals, latest),
      reportDate: f.fiscalEnd,
      forecast: f.predictType || '预期',
      values,
      changes: {
        yearAgo: describeChanges(values, yearAgo),
        previous: describeChanges(values, timeline.at(-1)!.values),
      },
    });
  }
  return timeline;
}
