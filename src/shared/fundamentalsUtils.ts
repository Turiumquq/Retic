import type {
  CompanyFundamentals,
  DividendRecord,
  FinancialPeriod,
} from './types.js';

/** 面板/抽屉只展示最近的若干期；图表指标用完整历史。 */
export const DISPLAY_PERIOD_LIMIT = 12;

const recentCache = new WeakMap<CompanyFundamentals, CompanyFundamentals>();

/** Same object with every period list trimmed to the latest `limit` entries (cached per input). */
export function withRecentPeriods(
  data: CompanyFundamentals | undefined,
  limit = DISPLAY_PERIOD_LIMIT,
): CompanyFundamentals | undefined {
  if (!data) return data;
  const cached = limit === DISPLAY_PERIOD_LIMIT ? recentCache.get(data) : undefined;
  if (cached) return cached;
  const trim = <T,>(list: T[] | undefined): T[] | undefined =>
    list && list.length > limit ? list.slice(list.length - limit) : list;
  const trimmed: CompanyFundamentals = {
    ...data,
    periods: trim(data.periods) ?? [],
    cumulativePeriods: trim(data.cumulativePeriods),
    annualPeriods: trim(data.annualPeriods),
  };
  if (limit === DISPLAY_PERIOD_LIMIT) recentCache.set(data, trimmed);
  return trimmed;
}

export interface AnnualDividendBar {
  year: string;
  totalPerShare: number;
  currency: string;
  count: number;
  records: DividendRecord[];
}

export interface UpcomingExDividend {
  exDate: string;
  daysUntil: number;
  within30Days: boolean;
  text: string;
  perShare?: number;
  currency: string;
}

const CURRENCY_MAP: Record<string, string> = {
  人民币: 'CNY',
  人民币元: 'CNY',
  元: 'CNY',
  CNY: 'CNY',
  RMB: 'CNY',
  CNH: 'CNY',
  港元: 'HKD',
  港币: 'HKD',
  HKD: 'HKD',
  美元: 'USD',
  美金: 'USD',
  USD: 'USD',
  欧元: 'EUR',
  EUR: 'EUR',
  英镑: 'GBP',
  GBP: 'GBP',
  日元: 'JPY',
  JPY: 'JPY',
};

export function normalizeCurrency(raw: unknown, fallback = 'CNY'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (CURRENCY_MAP[trimmed]) return CURRENCY_MAP[trimmed];
  const upper = trimmed.toUpperCase();
  if (CURRENCY_MAP[upper]) return CURRENCY_MAP[upper];
  if (/^[A-Z]{3}$/.test(upper)) return upper;
  return fallback;
}

export function currencySymbol(currency: string): string {
  switch (currency.toUpperCase()) {
    case 'USD':
      return '$';
    case 'HKD':
      return 'HK$';
    case 'EUR':
      return '€';
    case 'GBP':
      return '£';
    case 'JPY':
    case 'CNY':
      return '¥';
    case 'TWD':
      return 'NT$';
    default:
      return `${currency.toUpperCase()} `;
  }
}

/**
 * Parse dividend explanation strings across A-shares, HK, and US formats:
 * - "每1股派0.25美元股息" -> { perShare: 0.25, currency: "USD" }
 * - "每股派港币5.3元" -> { perShare: 5.3, currency: "HKD" }
 * - "10派280.2423元(含税)" / "每10股派28.02元" -> { perShare: 28.02423, currency: "CNY" }
 */
export function parseDividendExplain(
  text: string,
  defaultCurrency = 'CNY',
): { perShare?: number; currency: string } {
  const s = (text || '').trim();
  let currency = defaultCurrency;
  if (/美元|美金|USD/i.test(s)) currency = 'USD';
  else if (/港元|港币|HKD/i.test(s)) currency = 'HKD';
  else if (/人民币|RMB|CNY/i.test(s)) currency = 'CNY';
  else if (/欧元|EUR/i.test(s)) currency = 'EUR';
  else if (/英镑|GBP/i.test(s)) currency = 'GBP';

  if (!s || /不分配|不派息|不转增|无分红/.test(s)) {
    return { currency };
  }

  // Pattern 1: 每10股派... / 10派280.24元 / 每10股现金分红...
  const perTenMatch = s.match(/(?:每\s*10\s*股|\b10\s*)(?:派|现金分红|派息|分红)[^\d.-]*(\d+(?:\.\d+)?)/);
  if (perTenMatch) {
    const val = Number(perTenMatch[1]);
    if (Number.isFinite(val) && val > 0) {
      return { perShare: val / 10, currency };
    }
  }

  // Pattern 2: 每N股派X... / 每股派...
  const perNMatch = s.match(/每\s*(\d+(?:\.\d+)?)?\s*股(?:派|分红|派息)[^\d.-]*(\d+(?:\.\d+)?)/);
  if (perNMatch) {
    const shares = perNMatch[1] ? Number(perNMatch[1]) : 1;
    const val = Number(perNMatch[2]);
    if (Number.isFinite(shares) && shares > 0 && Number.isFinite(val) && val > 0) {
      return { perShare: val / shares, currency };
    }
  }

  return { currency };
}

type QuarterSlot = 1 | 2 | 3 | 4;

interface ParsedPeriodSlot {
  fiscalYear: number;
  slot: QuarterSlot;
  period: FinancialPeriod;
}

function resolveFiscalSlot(period: FinancialPeriod): { fiscalYear: number; slot: QuarterSlot } | null {
  const dateMatch = period.reportDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!dateMatch) return null;
  const calYear = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);

  const labelYearMatch = period.label.match(/(20\d{2}|19\d{2})/);
  const fiscalYear = labelYearMatch ? Number(labelYearMatch[1]) : calYear;

  if (period.periodType === 'FY' || /年报/.test(period.label)) {
    return { fiscalYear, slot: 4 };
  }
  if (/三季/.test(period.label) || period.periodType === 'YTD') {
    return { fiscalYear, slot: 3 };
  }
  if (period.periodType === 'H' || /中报|半年/.test(period.label)) {
    return { fiscalYear, slot: 2 };
  }
  if (/一季/.test(period.label) || period.periodType === 'Q') {
    return { fiscalYear, slot: 1 };
  }

  if (month <= 3) return { fiscalYear, slot: 1 };
  if (month <= 6) return { fiscalYear, slot: 2 };
  if (month <= 9) return { fiscalYear, slot: 3 };
  return { fiscalYear, slot: 4 };
}

function diffDefined(curr?: number, prev?: number): number | undefined {
  if (typeof curr !== 'number' || !Number.isFinite(curr)) return undefined;
  if (typeof prev !== 'number' || !Number.isFinite(prev)) return undefined;
  return curr - prev;
}

export function computeYoY(curr?: number, prev?: number): number | undefined {
  if (
    typeof curr !== 'number' ||
    typeof prev !== 'number' ||
    !Number.isFinite(curr) ||
    !Number.isFinite(prev) ||
    prev === 0
  ) {
    return undefined;
  }
  return ((curr - prev) / Math.abs(prev)) * 100;
}

function computeMargin(profit?: number, revenue?: number): number | undefined {
  if (
    typeof profit !== 'number' ||
    typeof revenue !== 'number' ||
    !Number.isFinite(profit) ||
    !Number.isFinite(revenue) ||
    revenue <= 0
  ) {
    return undefined;
  }
  return (profit / revenue) * 100;
}

/**
 * Convert cumulative YTD periods (CN_A & HK) into single-quarter (or H1/H2
 * semi-annual when Q1/Q3 are not reported) FinancialPeriod entries sorted ascending.
 */
export function computeSingleQuarterPeriods(
  cumulative: FinancialPeriod[],
  maxPeriods = 12,
): FinancialPeriod[] {
  if (cumulative.length === 0) return [];

  const sorted = [...cumulative].sort((a, b) =>
    a.reportDate.localeCompare(b.reportDate),
  );

  const byYear = new Map<number, Partial<Record<QuarterSlot, FinancialPeriod>>>();
  const parsedList: ParsedPeriodSlot[] = [];

  for (const p of sorted) {
    const resolved = resolveFiscalSlot(p);
    if (!resolved) continue;
    const yearMap = byYear.get(resolved.fiscalYear) ?? {};
    yearMap[resolved.slot] = p;
    byYear.set(resolved.fiscalYear, yearMap);
    parsedList.push({ ...resolved, period: p });
  }

  const singleByKey = new Map<string, FinancialPeriod>();
  const orderedKeys: Array<{ fiscalYear: number; slot: QuarterSlot; key: string }> = [];

  for (const { fiscalYear, slot, period } of parsedList) {
    const yearMap = byYear.get(fiscalYear)!;
    const key = `${fiscalYear}-S${slot}`;
    if (singleByKey.has(key)) continue;

    let rev: number | undefined;
    let gp: number | undefined;
    let np: number | undefined;
    let eps: number | undefined;
    let periodType: FinancialPeriod['periodType'] = 'Q';
    let label = `${fiscalYear} Q${slot}`;
    let fallbackRevYoY: number | undefined;
    let fallbackNpYoY: number | undefined;

    if (slot === 1) {
      rev = period.revenue;
      gp = period.grossProfit;
      np = period.netProfit;
      eps = period.eps;
      fallbackRevYoY = period.revenueYoY;
      fallbackNpYoY = period.netProfitYoY;
    } else if (slot === 2) {
      const q1 = yearMap[1];
      if (q1) {
        rev = diffDefined(period.revenue, q1.revenue);
        gp = diffDefined(period.grossProfit, q1.grossProfit);
        np = diffDefined(period.netProfit, q1.netProfit);
        eps = diffDefined(period.eps, q1.eps);
      } else {
        // HK companies that report semi-annually without Q1
        rev = period.revenue;
        gp = period.grossProfit;
        np = period.netProfit;
        eps = period.eps;
        periodType = 'H';
        label = `${fiscalYear} H1`;
        fallbackRevYoY = period.revenueYoY;
        fallbackNpYoY = period.netProfitYoY;
      }
    } else if (slot === 3) {
      const h1 = yearMap[2];
      if (!h1) continue;
      rev = diffDefined(period.revenue, h1.revenue);
      gp = diffDefined(period.grossProfit, h1.grossProfit);
      np = diffDefined(period.netProfit, h1.netProfit);
      eps = diffDefined(period.eps, h1.eps);
    } else {
      const q3 = yearMap[3];
      const h1 = yearMap[2];
      if (q3) {
        rev = diffDefined(period.revenue, q3.revenue);
        gp = diffDefined(period.grossProfit, q3.grossProfit);
        np = diffDefined(period.netProfit, q3.netProfit);
        eps = diffDefined(period.eps, q3.eps);
      } else if (h1 && !yearMap[1]) {
        rev = diffDefined(period.revenue, h1.revenue);
        gp = diffDefined(period.grossProfit, h1.grossProfit);
        np = diffDefined(period.netProfit, h1.netProfit);
        eps = diffDefined(period.eps, h1.eps);
        periodType = 'H';
        label = `${fiscalYear} H2`;
      } else {
        continue;
      }
    }

    if (rev === undefined && np === undefined) continue;

    const grossMargin = computeMargin(gp, rev) ?? (slot === 1 ? period.grossMargin : undefined);
    const netMargin = computeMargin(np, rev) ?? (slot === 1 ? period.netMargin : undefined);

    singleByKey.set(key, {
      reportDate: period.reportDate,
      noticeDate: period.noticeDate,
      label,
      periodType,
      revenue: rev,
      revenueYoY: fallbackRevYoY,
      grossProfit: gp,
      grossMargin,
      netProfit: np,
      netProfitYoY: fallbackNpYoY,
      netMargin,
      eps,
    });
    orderedKeys.push({ fiscalYear, slot, key });
  }

  // Second pass: populate YoY against the exact same slot of fiscalYear - 1
  for (const { fiscalYear, slot, key } of orderedKeys) {
    const curr = singleByKey.get(key);
    const prev = singleByKey.get(`${fiscalYear - 1}-S${slot}`);
    // H1 vs a single Q2 (or vice versa) is not a like-for-like comparison.
    if (!curr || !prev || curr.periodType !== prev.periodType) continue;
    const revYoY = computeYoY(curr.revenue, prev.revenue);
    const npYoY = computeYoY(curr.netProfit, prev.netProfit);
    if (revYoY !== undefined) curr.revenueYoY = revYoY;
    if (npYoY !== undefined) curr.netProfitYoY = npYoY;
  }

  const result = orderedKeys
    .map((entry) => singleByKey.get(entry.key)!)
    .sort((a, b) => a.reportDate.localeCompare(b.reportDate));

  return result.length > maxPeriods ? result.slice(result.length - maxPeriods) : result;
}

export function formatMoney(
  value: number | undefined,
  currency: string,
  unitMode: 'cn' | 'intl',
): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '--';
  const sym = currencySymbol(currency);
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);

  if (unitMode === 'cn') {
    if (abs >= 1e12) return `${sign}${sym}${(abs / 1e12).toFixed(2)}万亿`;
    if (abs >= 1e8) return `${sign}${sym}${(abs / 1e8).toFixed(2)}亿`;
    if (abs >= 1e4) return `${sign}${sym}${(abs / 1e4).toFixed(1)}万`;
    return `${sign}${sym}${abs.toFixed(0)}`;
  }

  if (abs >= 1e12) return `${sign}${sym}${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}${sym}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${sym}${(abs / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${sign}${sym}${(abs / 1e3).toFixed(1)}K`;
  return `${sign}${sym}${abs.toFixed(0)}`;
}

export function formatSignedPercent(value: number | undefined, digits = 1): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '--';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(digits)}%`;
}

export function formatCompactPeriodLabel(period: FinancialPeriod): string {
  const m = period.label.match(/(20\d{2}|19\d{2})/);
  const yr = m ? m[1].slice(2) : period.reportDate.slice(2, 4);
  if (/第四季|Q4/i.test(period.label)) return `${yr}Q4`;
  if (/第三季|三季|Q3/i.test(period.label)) return `${yr}Q3`;
  if (/第二季|Q2/i.test(period.label)) return `${yr}Q2`;
  if (/一季|第一季|Q1/i.test(period.label)) return `${yr}Q1`;
  if (/中报|半年|H1/i.test(period.label)) return `${yr}H1`;
  if (/H2/i.test(period.label)) return `${yr}H2`;
  if (/年报|FY/i.test(period.label) || period.periodType === 'FY') return `${yr}FY`;
  return `${yr}${period.periodType}`;
}

const DAY_MS = 86_400_000;
export const isoDays = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY_MS;

function shiftYears(iso: string, years: number): string {
  // Feb 29 has no counterpart in most years; the callers all allow a few days of slack.
  return `${Number(iso.slice(0, 4)) + years}${iso.slice(4).replace('02-29', '02-28')}`;
}

/** The period ending within 20 days of `iso` (US fiscal quarters drift by a few days). */
export function periodEndingNear<T extends { reportDate: string }>(
  periods: T[],
  iso: string,
): T | undefined {
  return periods.find((p) => Math.abs(isoDays(p.reportDate) - isoDays(iso)) <= 20);
}

export function yearAgoPeriod<T extends { reportDate: string }>(
  periods: T[],
  period: { reportDate: string },
): T | undefined {
  return periodEndingNear(periods, shiftYears(period.reportDate, -1));
}

/** 「27Q4」 for a quarter end, named like the company's own reports, reported or not. */
export function fiscalQuarterLabel(fiscalEnd: string, periods: FinancialPeriod[]): string {
  for (let back = 0; back <= 4; back++) {
    const match = periodEndingNear(periods, shiftYears(fiscalEnd, -back));
    const parts = match && formatCompactPeriodLabel(match).match(/^(\d{2})(\D.*)$/);
    if (parts) return `${String((Number(parts[1]) + back) % 100).padStart(2, '0')}${parts[2]}`;
  }
  return `${fiscalEnd.slice(2, 4)}/${fiscalEnd.slice(5, 7)}`;
}

/** 「约 2 月下旬」: a year after the same report came out last time; undefined if already past. */
export function estimateNextReport(
  periods: FinancialPeriod[],
  nowMs = Date.now(),
): string | undefined {
  const latest = periods[periods.length - 1];
  const lastYear = latest && yearAgoPeriod(periods, latest);
  const next = lastYear && periods[periods.indexOf(lastYear) + 1];
  if (!next?.noticeDate || next === latest) return undefined;
  const date = shiftYears(next.noticeDate, 1);
  if (isoDays(date) < nowMs / DAY_MS) return undefined;
  const day = Number(date.slice(8, 10));
  return `约 ${Number(date.slice(5, 7))} 月${day <= 10 ? '上旬' : day <= 20 ? '中旬' : '下旬'}`;
}

/** A curve through the points that never swings past them (monotone cubic). */
export function smoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  const slopes = points.slice(1).map((p, i) => (p.y - points[i].y) / (p.x - points[i].x));
  const tangents = points.map((_, i) => {
    const before = slopes[i - 1];
    const after = slopes[i];
    if (before === undefined || after === undefined) return before ?? after ?? 0;
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });
  const at = (x: number, y: number) => `${x.toFixed(2)} ${y.toFixed(2)}`;
  return points
    .map((p, i) => {
      if (i === 0) return `M ${at(p.x, p.y)}`;
      const from = points[i - 1];
      const step = (p.x - from.x) / 3;
      const c1 = at(from.x + step, from.y + tangents[i - 1] * step);
      const c2 = at(p.x - step, p.y - tangents[i] * step);
      return `C ${c1} ${c2} ${at(p.x, p.y)}`;
    })
    .join(' ');
}

/** Splits 100 squares among the shares: the index of the share each square belongs to. */
export function waffleCells(shares: number[]): number[] {
  const total = shares.reduce((sum, s) => sum + s, 0);
  if (!(total > 0)) return [];
  const exact = shares.map((s) => (s / total) * 100);
  const counts = exact.map(Math.floor);
  const byRemainder = exact
    .map((v, i) => ({ i, rest: v - counts[i] }))
    .sort((a, b) => b.rest - a.rest);
  const missing = 100 - counts.reduce((sum, n) => sum + n, 0);
  for (const { i } of byRemainder.slice(0, missing)) counts[i] += 1;
  return counts.flatMap((n, i) => Array<number>(n).fill(i));
}

/** Year-on-year change in words: a percentage says nothing once either side is a loss. */
export function describeYoY(
  value: number | undefined,
  prev: number | undefined,
  yoy = computeYoY(value, prev),
): { text: string; up: boolean } | undefined {
  if (value === undefined) return undefined;
  if (prev !== undefined && prev < 0 !== value < 0) {
    return value < 0 ? { text: '转亏', up: false } : { text: '扭亏', up: true };
  }
  if (yoy === undefined || !Number.isFinite(yoy)) return undefined;
  if (value < 0) {
    return { text: `亏损${yoy >= 0 ? '收窄' : '扩大'} ${Math.abs(yoy).toFixed(1)}%`, up: yoy >= 0 };
  }
  return { text: formatSignedPercent(yoy).replace('-', '−'), up: yoy >= 0 };
}

export function aggregateDividendsByYear(
  dividends: DividendRecord[],
  nowMs = Date.now(),
): {
  years: AnnualDividendBar[];
  nextExDate?: UpcomingExDividend;
} {
  const todayStr = new Date(nowMs + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const yearMap = new Map<string, AnnualDividendBar>();
  let nextExDate: UpcomingExDividend | undefined;

  for (const rec of dividends) {
    if (!rec.exDate) continue;
    const yr = rec.exDate.slice(0, 4);
    if (/^\d{4}$/.test(yr)) {
      const existing = yearMap.get(yr) ?? {
        year: yr,
        totalPerShare: 0,
        currency: rec.currency,
        count: 0,
        records: [],
      };
      if (typeof rec.perShare === 'number' && Number.isFinite(rec.perShare)) {
        existing.totalPerShare += rec.perShare;
      }
      existing.count += 1;
      existing.records.push(rec);
      yearMap.set(yr, existing);
    }

    if (rec.exDate >= todayStr) {
      const exMs = Date.parse(`${rec.exDate}T00:00:00+08:00`);
      const todayMs = Date.parse(`${todayStr}T00:00:00+08:00`);
      const daysUntil = Math.round((exMs - todayMs) / 86_400_000);
      if (
        daysUntil >= 0 &&
        (!nextExDate || rec.exDate < nextExDate.exDate)
      ) {
        nextExDate = {
          exDate: rec.exDate,
          daysUntil,
          within30Days: daysUntil <= 30,
          text: rec.text,
          perShare: rec.perShare,
          currency: rec.currency,
        };
      }
    }
  }

  const years = Array.from(yearMap.values())
    .sort((a, b) => a.year.localeCompare(b.year))
    .slice(-5);

  return { years, nextExDate };
}
