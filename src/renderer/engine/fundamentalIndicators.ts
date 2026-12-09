import {
  currencySymbol,
  formatCompactPeriodLabel,
  formatMoney,
} from '../../shared/fundamentalsUtils.js';
import type {
  Candle,
  CompanyFundamentals,
  FinancialPeriod,
  IndicatorInstance,
} from '../../shared/types.js';

export type FundamentalPeriodMode = 'FQ' | 'FY' | 'YTD';
export type FundamentalDisplayStyle = 'bar' | 'line' | 'step';
export type FundamentalCategory = 'income' | 'profitability' | 'valuation';
export type FundamentalFormatKind = 'money' | 'percent' | 'eps' | 'ratio' | 'dividend';

export interface FundamentalIndicatorMeta {
  name: string;
  title: string;
  shortTitle: string;
  category: FundamentalCategory;
  description: string;
  formatKind: FundamentalFormatKind;
  signed: boolean;
  supportsPeriodMode: boolean;
  defaultPeriodMode: FundamentalPeriodMode;
  defaultDisplayStyle: FundamentalDisplayStyle;
  defaultColor: string;
}

export const FUNDAMENTAL_CATEGORY_LABELS: Record<FundamentalCategory, string> = {
  income: '利润表',
  profitability: '盈利与成长',
  valuation: '估值与分红',
};

export const FUNDAMENTAL_PERIOD_MODE_LABELS: Record<FundamentalPeriodMode, string> = {
  FQ: '单季',
  FY: '年度',
  YTD: '累计',
};

export const FUNDAMENTAL_INDICATORS: FundamentalIndicatorMeta[] = [
  {
    name: 'FUND_REVENUE',
    title: '营业收入',
    shortTitle: '营收',
    category: 'income',
    description: 'Total Revenue 营业总收入',
    formatKind: 'money',
    signed: false,
    supportsPeriodMode: true,
    defaultPeriodMode: 'FQ',
    defaultDisplayStyle: 'step',
    defaultColor: '#2962ff',
  },
  {
    name: 'FUND_NET_PROFIT',
    title: '净利润',
    shortTitle: '净利润',
    category: 'income',
    description: 'Net Income 归母净利润',
    formatKind: 'money',
    signed: true,
    supportsPeriodMode: true,
    defaultPeriodMode: 'FQ',
    defaultDisplayStyle: 'step',
    defaultColor: '#12b886',
  },
  {
    name: 'FUND_GROSS_PROFIT',
    title: '毛利润',
    shortTitle: '毛利',
    category: 'income',
    description: 'Gross Profit 销售毛利润',
    formatKind: 'money',
    signed: true,
    supportsPeriodMode: true,
    defaultPeriodMode: 'FQ',
    defaultDisplayStyle: 'step',
    defaultColor: '#06b6d4',
  },
  {
    name: 'FUND_EPS',
    title: '每股收益 EPS',
    shortTitle: 'EPS',
    category: 'income',
    description: 'Earnings Per Share 基本每股收益',
    formatKind: 'eps',
    signed: true,
    supportsPeriodMode: true,
    defaultPeriodMode: 'FQ',
    defaultDisplayStyle: 'step',
    defaultColor: '#f59e0b',
  },
  {
    name: 'FUND_GROSS_MARGIN',
    title: '毛利率',
    shortTitle: '毛利率',
    category: 'profitability',
    description: 'Gross Margin 销售毛利率 %',
    formatKind: 'percent',
    signed: false,
    supportsPeriodMode: true,
    defaultPeriodMode: 'FQ',
    defaultDisplayStyle: 'line',
    defaultColor: '#10b981',
  },
  {
    name: 'FUND_NET_MARGIN',
    title: '净利率',
    shortTitle: '净利率',
    category: 'profitability',
    description: 'Net Margin 销售净利率 %',
    formatKind: 'percent',
    signed: true,
    supportsPeriodMode: true,
    defaultPeriodMode: 'FQ',
    defaultDisplayStyle: 'line',
    defaultColor: '#a855f7',
  },
  {
    name: 'FUND_REV_YOY',
    title: '营收同比',
    shortTitle: '营收YoY',
    category: 'profitability',
    description: 'Revenue YoY Growth 营业收入同比增长率 %',
    formatKind: 'percent',
    signed: true,
    supportsPeriodMode: true,
    defaultPeriodMode: 'FQ',
    defaultDisplayStyle: 'bar',
    defaultColor: '#2962ff',
  },
  {
    name: 'FUND_NP_YOY',
    title: '净利润同比',
    shortTitle: '净利YoY',
    category: 'profitability',
    description: 'Net Income YoY Growth 净利润同比增长率 %',
    formatKind: 'percent',
    signed: true,
    supportsPeriodMode: true,
    defaultPeriodMode: 'FQ',
    defaultDisplayStyle: 'bar',
    defaultColor: '#f97316',
  },
  {
    name: 'FUND_PE_TTM',
    title: '市盈率 PE (TTM)',
    shortTitle: 'PE',
    category: 'valuation',
    description: 'Price to Earnings Ratio 滚动市盈率',
    formatKind: 'ratio',
    signed: false,
    supportsPeriodMode: false,
    defaultPeriodMode: 'FQ',
    defaultDisplayStyle: 'line',
    defaultColor: '#ec4899',
  },
  {
    name: 'FUND_DIVIDEND',
    title: '每股分红',
    shortTitle: '分红',
    category: 'valuation',
    description: 'Dividends Per Share 除权除息每股派息',
    formatKind: 'dividend',
    signed: false,
    supportsPeriodMode: false,
    defaultPeriodMode: 'FY',
    defaultDisplayStyle: 'bar',
    defaultColor: '#eab308',
  },
];

export function getFundamentalMeta(name: string): FundamentalIndicatorMeta | undefined {
  return FUNDAMENTAL_INDICATORS.find((m) => m.name === name);
}

export function resolveFundamentalPeriodMode(
  meta: FundamentalIndicatorMeta,
  inst: Pick<IndicatorInstance, 'params'>,
): FundamentalPeriodMode {
  const raw = inst.params?.periodMode;
  if (raw === 'FQ' || raw === 'FY' || raw === 'YTD') {
    return raw;
  }
  return meta.defaultPeriodMode;
}

export function resolveFundamentalDisplayStyle(
  meta: FundamentalIndicatorMeta,
  inst: Pick<IndicatorInstance, 'params'>,
): FundamentalDisplayStyle {
  const raw = inst.params?.displayStyle;
  // Panes created before the step style existed saved 'bar' as their default;
  // only a style the user picked (displayStyleSet) is kept.
  if (raw === 'bar' && meta.defaultDisplayStyle === 'step' && !inst.params?.displayStyleSet) {
    return 'step';
  }
  if (raw === 'bar' || raw === 'line' || raw === 'step') {
    return raw;
  }
  return meta.defaultDisplayStyle;
}

export interface FundamentalBlock {
  startIdx: number;
  endIdx: number;
  value: number;
  label: string;
  /** True for point-in-time events like ex-dividend dates rather than multi-bar fiscal spans. */
  isEvent?: boolean;
}

export interface FundamentalSeriesResult {
  status: 'ok' | 'loading' | 'unsupported' | 'empty';
  statusMessage?: string;
  values: Array<number | null>;
  periodLabels: Array<string | null>;
  blocks: FundamentalBlock[];
  /** Index of the last candle covered by an official report period (for drawing dotted step extension). */
  lastReportedIdx: number;
  currency: string;
  effectivePeriodMode: FundamentalPeriodMode;
  latestValue: number | null;
  latestLabel: string | null;
}

const DAY_MS = 86_400_000;

/**
 * When a report became public (end of that day). Some sources stamp a period
 * with the filing a year later that repeats it as a comparative, so a date
 * more than 125 days after the period end is moved back by whole years.
 * Without a notice date (港股) the date is estimated: 90 days after a year end,
 * 60 days after any other period end.
 */
export function disclosureMs(
  p: Pick<FinancialPeriod, 'reportDate' | 'noticeDate'> & Partial<Pick<FinancialPeriod, 'periodType'>>,
): number | null {
  const end = parseIsoDateEndMs(p.reportDate);
  if (end === null) return null;
  if (!p.noticeDate) {
    const yearEnd = p.periodType === 'FY' || p.reportDate.slice(5, 7) === '12';
    return end + (yearEnd ? 90 : 60) * DAY_MS;
  }
  const notice = parseIsoDateEndMs(p.noticeDate);
  if (notice === null) return null;
  const limit = end + 125 * DAY_MS;
  const d = new Date(notice);
  while (d.getTime() > limit) d.setUTCFullYear(d.getUTCFullYear() - 1);
  return d.getTime() > end ? d.getTime() : limit;
}

/**
 * When a period's numbers were known: its disclosure date, but never later
 * than now (a report already in the data has been published).
 */
function knownFromMs(p: FinancialPeriod, periodEndMs: number): number {
  const disclosed = disclosureMs(p) ?? periodEndMs;
  return Math.max(periodEndMs, Math.min(disclosed, Date.now()));
}

function parseIsoDateEndMs(isoDate: string): number | null {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!Number.isFinite(y) || !Number.isFinite(mo) || !Number.isFinite(d)) return null;
  return Date.UTC(y, mo - 1, d, 23, 59, 59, 999);
}

function parseIsoDateStartMs(isoDate: string): number | null {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!Number.isFinite(y) || !Number.isFinite(mo) || !Number.isFinite(d)) return null;
  return Date.UTC(y, mo - 1, d, 0, 0, 0, 0);
}

function extractPeriodMetric(
  period: FinancialPeriod,
  metricName: string,
): number | undefined {
  switch (metricName) {
    case 'FUND_REVENUE':
      return period.revenue;
    case 'FUND_NET_PROFIT':
      return period.netProfit;
    case 'FUND_GROSS_PROFIT':
      return period.grossProfit;
    case 'FUND_EPS':
      return period.eps;
    case 'FUND_GROSS_MARGIN':
      return period.grossMargin;
    case 'FUND_NET_MARGIN':
      return period.netMargin;
    case 'FUND_REV_YOY':
      return period.revenueYoY;
    case 'FUND_NP_YOY':
      return period.netProfitYoY;
    default:
      return undefined;
  }
}

function pickPeriodList(
  data: CompanyFundamentals,
  requested: FundamentalPeriodMode,
  metricName: string,
): { list: FinancialPeriod[]; effectiveMode: FundamentalPeriodMode } {
  const hasMetric = (arr?: FinancialPeriod[]) =>
    Array.isArray(arr) &&
    arr.some((p) => {
      const v = extractPeriodMetric(p, metricName);
      return typeof v === 'number' && Number.isFinite(v);
    });

  const order: FundamentalPeriodMode[] =
    requested === 'FY'
      ? ['FY', 'FQ', 'YTD']
      : requested === 'YTD'
        ? ['YTD', 'FQ', 'FY']
        : ['FQ', 'FY', 'YTD'];

  for (const mode of order) {
    const arr =
      mode === 'FY'
        ? data.annualPeriods
        : mode === 'YTD'
          ? data.cumulativePeriods
          : data.periods;
    if (hasMetric(arr)) {
      return { list: arr!, effectiveMode: mode };
    }
  }
  return { list: [], effectiveMode: requested };
}

function defaultPeriodSpanMs(period: FinancialPeriod): number {
  if (period.periodType === 'FY') return 365 * DAY_MS;
  if (period.periodType === 'H') return 182 * DAY_MS;
  return 92 * DAY_MS;
}

function computePeTtmSeries(
  candles: ReadonlyArray<Pick<Candle, 'timestamp' | 'close'>>,
  data: CompanyFundamentals,
): FundamentalSeriesResult {
  const n = candles.length;
  const values: Array<number | null> = new Array(n).fill(null);
  const periodLabels: Array<string | null> = new Array(n).fill(null);

  if (n === 0) {
    return {
      status: 'empty',
      statusMessage: '暂无 K 线数据',
      values,
      periodLabels,
      blocks: [],
      lastReportedIdx: -1,
      currency: data.currency,
      effectivePeriodMode: 'FQ',
      latestValue: null,
      latestLabel: null,
    };
  }

  interface TtmPoint {
    /** When this TTM value became known: its report's disclosure date. */
    endMs: number;
    ttmEps: number;
    label: string;
  }

  const ttmByDate = new Map<string, TtmPoint>();

  // 1. Seed from annual EPS so long-range charts have PE even before 4 consecutive quarters
  const annualSorted = [...(data.annualPeriods ?? [])]
    .filter((p) => typeof p.eps === 'number' && Number.isFinite(p.eps))
    .sort((a, b) => a.reportDate.localeCompare(b.reportDate));
  for (const p of annualSorted) {
    const endMs = parseIsoDateEndMs(p.reportDate);
    if (endMs === null || !p.eps || p.eps <= 0) continue;
    ttmByDate.set(p.reportDate, {
      endMs: knownFromMs(p, endMs),
      ttmEps: p.eps,
      label: formatCompactPeriodLabel(p),
    });
  }

  // 2. Compute rolling 4-quarter (or 2-half) TTM EPS from single periods
  const singleSorted = [...(data.periods ?? [])]
    .filter((p) => typeof p.eps === 'number' && Number.isFinite(p.eps))
    .sort((a, b) => a.reportDate.localeCompare(b.reportDate));

  for (let i = 0; i < singleSorted.length; i++) {
    const cur = singleSorted[i];
    const endMs = parseIsoDateEndMs(cur.reportDate);
    if (endMs === null) continue;

    if (cur.periodType === 'Q' && i >= 3) {
      const win = singleSorted.slice(i - 3, i + 1);
      const startMs = parseIsoDateEndMs(win[0].reportDate);
      if (
        startMs !== null &&
        win.every((w) => w.periodType === 'Q' && typeof w.eps === 'number') &&
        endMs - startMs <= 420 * DAY_MS
      ) {
        const sum = win.reduce((acc, w) => acc + (w.eps ?? 0), 0);
        if (sum > 0) {
          ttmByDate.set(cur.reportDate, {
            endMs: knownFromMs(cur, endMs),
            ttmEps: sum,
            label: `${formatCompactPeriodLabel(cur)} TTM`,
          });
        }
      }
    } else if (cur.periodType === 'H' && i >= 1) {
      const prev = singleSorted[i - 1];
      const prevMs = parseIsoDateEndMs(prev.reportDate);
      if (
        prevMs !== null &&
        prev.periodType === 'H' &&
        typeof prev.eps === 'number' &&
        endMs - prevMs <= 420 * DAY_MS
      ) {
        const sum = (prev.eps ?? 0) + (cur.eps ?? 0);
        if (sum > 0) {
          ttmByDate.set(cur.reportDate, {
            endMs: knownFromMs(cur, endMs),
            ttmEps: sum,
            label: `${formatCompactPeriodLabel(cur)} TTM`,
          });
        }
      }
    }
  }

  // Reports disclosed after the last bar stay out (bar replay).
  const lastBarMs = candles[n - 1].timestamp;
  const ttmPoints = Array.from(ttmByDate.values())
    .filter((pt) => pt.endMs - DAY_MS < lastBarMs)
    .sort((a, b) => a.endMs - b.endMs);

  // Fallback: if no positive EPS history, derive implied TTM EPS from snapshot.pe
  if (
    ttmPoints.length === 0 &&
    typeof data.snapshot?.pe === 'number' &&
    Number.isFinite(data.snapshot.pe) &&
    data.snapshot.pe > 0
  ) {
    const lastClose = candles[n - 1].close;
    if (Number.isFinite(lastClose) && lastClose > 0) {
      ttmPoints.push({
        endMs: candles[0].timestamp,
        ttmEps: lastClose / data.snapshot.pe,
        label: 'TTM',
      });
    }
  }

  if (ttmPoints.length === 0) {
    return {
      status: 'empty',
      statusMessage: '暂无有效盈利数据计算 PE',
      values,
      periodLabels,
      blocks: [],
      lastReportedIdx: -1,
      currency: data.currency,
      effectivePeriodMode: 'FQ',
      latestValue: null,
      latestLabel: null,
    };
  }

  let ptr = -1;
  let hasAny = false;
  let latestValue: number | null = null;
  let latestLabel: string | null = null;

  for (let i = 0; i < n; i++) {
    const ts = candles[i].timestamp;
    while (ptr + 1 < ttmPoints.length && ttmPoints[ptr + 1].endMs - DAY_MS < ts) {
      ptr += 1;
    }
    const active = ptr >= 0 ? ttmPoints[ptr] : ttmPoints[0];
    // Don't backfill more than 1 year before the earliest report point
    if (ptr < 0 && active.endMs - ts > 365 * DAY_MS) continue;

    const close = candles[i].close;
    if (Number.isFinite(close) && close > 0 && active.ttmEps > 0) {
      const pe = close / active.ttmEps;
      if (Number.isFinite(pe) && pe > 0 && pe < 10_000) {
        values[i] = pe;
        periodLabels[i] = active.label;
        hasAny = true;
        latestValue = pe;
        latestLabel = active.label;
      }
    }
  }

  if (!hasAny) {
    return {
      status: 'empty',
      statusMessage: '暂无当前时间范围的 PE 数据',
      values,
      periodLabels,
      blocks: [],
      lastReportedIdx: -1,
      currency: data.currency,
      effectivePeriodMode: 'FQ',
      latestValue: null,
      latestLabel: null,
    };
  }

  return {
    status: 'ok',
    values,
    periodLabels,
    blocks: [],
    lastReportedIdx: n - 1,
    currency: data.currency,
    effectivePeriodMode: 'FQ',
    latestValue,
    latestLabel,
  };
}

function computeDividendSeries(
  candles: ReadonlyArray<Pick<Candle, 'timestamp' | 'close'>>,
  data: CompanyFundamentals,
): FundamentalSeriesResult {
  const n = candles.length;
  const values: Array<number | null> = new Array(n).fill(null);
  const periodLabels: Array<string | null> = new Array(n).fill(null);
  const blocks: FundamentalBlock[] = [];

  const validRecs = (data.dividends ?? [])
    .filter(
      (d) =>
        typeof d.perShare === 'number' &&
        Number.isFinite(d.perShare) &&
        d.perShare > 0 &&
        Boolean(d.exDate),
    )
    .map((d) => ({
      exDate: d.exDate,
      exMs: parseIsoDateStartMs(d.exDate),
      perShare: d.perShare!,
      currency: d.currency || data.currency,
    }))
    .filter((d): d is { exDate: string; exMs: number; perShare: number; currency: string } => d.exMs !== null)
    .sort((a, b) => a.exMs - b.exMs);

  const divCurrency = validRecs[validRecs.length - 1]?.currency ?? data.currency;

  if (n === 0 || validRecs.length === 0) {
    return {
      status: 'empty',
      statusMessage: '暂无历史分红数据',
      values,
      periodLabels,
      blocks,
      lastReportedIdx: -1,
      currency: divCurrency,
      effectivePeriodMode: 'FY',
      latestValue: null,
      latestLabel: null,
    };
  }

  const firstTs = candles[0].timestamp;
  const lastTs = candles[n - 1].timestamp;

  // Map each dividend event onto its matching candle index
  const byIdx = new Map<number, { value: number; label: string }>();
  for (const rec of validRecs) {
    if (rec.exMs < firstTs - 14 * DAY_MS || rec.exMs > lastTs + 7 * DAY_MS) continue;
    // Binary search for first candle with timestamp >= exMs
    let lo = 0;
    let hi = n - 1;
    let found = n - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (candles[mid].timestamp >= rec.exMs) {
        found = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }
    const existing = byIdx.get(found);
    const shortDate = rec.exDate.slice(2, 7); // YY-MM
    if (existing) {
      existing.value += rec.perShare;
    } else {
      byIdx.set(found, { value: rec.perShare, label: shortDate });
    }
  }

  const sortedEntries = Array.from(byIdx.entries()).sort((a, b) => a[0] - b[0]);
  for (const [idx, item] of sortedEntries) {
    values[idx] = item.value;
    periodLabels[idx] = item.label;
    blocks.push({
      startIdx: idx,
      endIdx: idx,
      value: item.value,
      label: item.label,
      isEvent: true,
    });
  }

  const latestRec = validRecs[validRecs.length - 1];
  // If no ex-date falls inside the current intraday/short window, still expose the latest payout on the last bar
  if (blocks.length === 0) {
    const label = latestRec.exDate.slice(2, 7);
    values[n - 1] = latestRec.perShare;
    periodLabels[n - 1] = label;
    blocks.push({
      startIdx: 0,
      endIdx: n - 1,
      value: latestRec.perShare,
      label,
    });
  }

  return {
    status: 'ok',
    values,
    periodLabels,
    blocks,
    lastReportedIdx: blocks[blocks.length - 1]?.endIdx ?? -1,
    currency: divCurrency,
    effectivePeriodMode: 'FY',
    latestValue: latestRec.perShare,
    latestLabel: latestRec.exDate.slice(2, 7),
  };
}

export function computeFundamentalSeries(
  metricName: string,
  candles: ReadonlyArray<Pick<Candle, 'timestamp' | 'close'>>,
  entry: {
    data?: CompanyFundamentals;
    loading?: boolean;
    unsupportedReason?: string;
    error?: string;
  } | undefined,
  requestedPeriodMode: FundamentalPeriodMode = 'FQ',
): FundamentalSeriesResult {
  const n = candles.length;
  const emptyValues: Array<number | null> = new Array(n).fill(null);
  const emptyLabels: Array<string | null> = new Array(n).fill(null);

  if (!entry || (entry.loading && !entry.data)) {
    return {
      status: 'loading',
      statusMessage: '正在加载基本面数据...',
      values: emptyValues,
      periodLabels: emptyLabels,
      blocks: [],
      lastReportedIdx: -1,
      currency: 'CNY',
      effectivePeriodMode: requestedPeriodMode,
      latestValue: null,
      latestLabel: null,
    };
  }

  if (entry.unsupportedReason && !entry.data) {
    return {
      status: 'unsupported',
      statusMessage: '当前品种暂不支持基本面数据',
      values: emptyValues,
      periodLabels: emptyLabels,
      blocks: [],
      lastReportedIdx: -1,
      currency: 'CNY',
      effectivePeriodMode: requestedPeriodMode,
      latestValue: null,
      latestLabel: null,
    };
  }

  if (!entry.data) {
    return {
      status: 'empty',
      statusMessage: entry.error ? `基本面加载失败：${entry.error}` : '暂无基本面数据',
      values: emptyValues,
      periodLabels: emptyLabels,
      blocks: [],
      lastReportedIdx: -1,
      currency: 'CNY',
      effectivePeriodMode: requestedPeriodMode,
      latestValue: null,
      latestLabel: null,
    };
  }

  const data = entry.data;

  if (metricName === 'FUND_PE_TTM') {
    return computePeTtmSeries(candles, data);
  }
  if (metricName === 'FUND_DIVIDEND') {
    return computeDividendSeries(candles, data);
  }

  const { list, effectiveMode } = pickPeriodList(data, requestedPeriodMode, metricName);
  // Leave out reports disclosed after the last bar (matters in bar replay).
  const lastBarMs = n > 0 ? candles[n - 1].timestamp : Infinity;
  // A report already in the data was public by now at the latest, so an
  // estimated date never hides it on a live chart.
  const nowMs = Date.now();
  const parsedPeriods = list
    .filter((p) => {
      const disclosed = disclosureMs(p);
      if (disclosed === null) return true;
      return Math.min(disclosed, nowMs) - DAY_MS < lastBarMs;
    })
    .map((p) => {
      const val = extractPeriodMetric(p, metricName);
      const endMs = parseIsoDateEndMs(p.reportDate);
      if (typeof val !== 'number' || !Number.isFinite(val) || endMs === null) return null;
      return {
        period: p,
        value: val,
        endMs,
        label: formatCompactPeriodLabel(p),
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => a.endMs - b.endMs);

  if (parsedPeriods.length === 0 || n === 0) {
    return {
      status: 'empty',
      statusMessage: '暂无该项基本面数据',
      values: emptyValues,
      periodLabels: emptyLabels,
      blocks: [],
      lastReportedIdx: -1,
      currency: data.currency,
      effectivePeriodMode: effectiveMode,
      latestValue: null,
      latestLabel: null,
    };
  }

  const values: Array<number | null> = new Array(n).fill(null);
  const periodLabels: Array<string | null> = new Array(n).fill(null);
  const blocks: FundamentalBlock[] = [];

  // Build non-overlapping fiscal intervals [startMs, endMs] for each reported period
  const intervals = parsedPeriods.map((item, idx) => {
    const startMs =
      idx === 0
        ? item.endMs - defaultPeriodSpanMs(item.period)
        : parsedPeriods[idx - 1].endMs + 1;
    return {
      ...item,
      startMs,
    };
  });

  let lastReportedIdx = -1;
  for (const iv of intervals) {
    let startIdx = -1;
    let endIdx = -1;
    for (let i = 0; i < n; i++) {
      const ts = candles[i].timestamp;
      if (ts >= iv.startMs && ts <= iv.endMs) {
        if (startIdx === -1) startIdx = i;
        endIdx = i;
        values[i] = iv.value;
        periodLabels[i] = iv.label;
      }
    }
    if (startIdx !== -1 && endIdx !== -1) {
      blocks.push({
        startIdx,
        endIdx,
        value: iv.value,
        label: iv.label,
      });
      if (endIdx > lastReportedIdx) lastReportedIdx = endIdx;
    }
  }

  const latest = intervals[intervals.length - 1];

  // Carry latest reported value forward for candles after the last fiscal end
  // so HUD legend, crosshair, and right Y-axis badge stay informative on recent bars.
  if (blocks.length > 0) {
    for (let i = lastReportedIdx + 1; i < n; i++) {
      if (candles[i].timestamp > latest.endMs) {
        values[i] = latest.value;
        periodLabels[i] = latest.label;
      }
    }
  } else {
    // Intraday or short window entirely after (or between) report dates:
    // find the latest report at or before the last candle and display it cleanly across the window.
    const refTs = candles[n - 1].timestamp;
    let chosen = latest;
    for (let k = intervals.length - 1; k >= 0; k--) {
      if (intervals[k].endMs <= refTs) {
        chosen = intervals[k];
        break;
      }
    }
    for (let i = 0; i < n; i++) {
      values[i] = chosen.value;
      periodLabels[i] = chosen.label;
    }
    blocks.push({
      startIdx: 0,
      endIdx: n - 1,
      value: chosen.value,
      label: chosen.label,
    });
    lastReportedIdx = n - 1;
  }

  return {
    status: 'ok',
    values,
    periodLabels,
    blocks,
    lastReportedIdx,
    currency: data.currency,
    effectivePeriodMode: effectiveMode,
    latestValue: latest.value,
    latestLabel: latest.label,
  };
}

export function formatFundamentalAxisValue(
  value: number,
  formatKind: FundamentalFormatKind,
  unitMode: 'cn' | 'intl',
): string {
  if (!Number.isFinite(value)) return '';
  if (formatKind === 'money') {
    const sign = value < 0 ? '-' : '';
    const abs = Math.abs(value);
    if (unitMode === 'cn') {
      if (abs >= 1e12) return `${sign}${(abs / 1e12).toFixed(1)}万亿`;
      if (abs >= 1e8) return `${sign}${(abs / 1e8).toFixed(abs >= 1e10 ? 0 : 1)}亿`;
      if (abs >= 1e4) return `${sign}${(abs / 1e4).toFixed(0)}万`;
      return `${sign}${abs.toFixed(0)}`;
    }
    if (abs >= 1e12) return `${sign}${(abs / 1e12).toFixed(1)}T`;
    if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(abs >= 1e11 ? 0 : 1)}B`;
    if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(abs >= 1e8 ? 0 : 1)}M`;
    if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(0)}K`;
    return `${sign}${abs.toFixed(0)}`;
  }
  if (formatKind === 'percent') {
    return `${value.toFixed(Math.abs(value) >= 100 ? 0 : 1)}%`;
  }
  if (formatKind === 'ratio') {
    return `${value.toFixed(Math.abs(value) >= 100 ? 0 : 1)}x`;
  }
  return value.toFixed(2);
}

export function formatFundamentalLegendValue(
  value: number,
  formatKind: FundamentalFormatKind,
  currency: string,
  unitMode: 'cn' | 'intl',
  signed = false,
): string {
  if (!Number.isFinite(value)) return '--';
  if (formatKind === 'money') {
    return formatMoney(value, currency, unitMode);
  }
  if (formatKind === 'percent') {
    const sign = signed && value > 0 ? '+' : '';
    return `${sign}${value.toFixed(2)}%`;
  }
  if (formatKind === 'ratio') {
    return `${value.toFixed(2)}x`;
  }
  if (formatKind === 'eps' || formatKind === 'dividend') {
    const sym = currencySymbol(currency);
    const sign = value < 0 ? '-' : '';
    return `${sign}${sym}${Math.abs(value).toFixed(2)}`;
  }
  return value.toFixed(2);
}
