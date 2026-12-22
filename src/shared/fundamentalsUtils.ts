import type {
  CompanyFundamentals,
  DividendRecord,
  FinancialPeriod,
  SegmentSlice,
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

export interface TreemapItem {
  id: string;
  name: string;
  value: number;
  ratio: number;
}

export interface TreemapRect {
  id: string;
  name: string;
  value: number;
  ratio: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface WaffleCell {
  index: number;
  sliceIndex: number;
  name: string;
  value: number;
  ratio: number;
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

export interface GrowthHeatmapRow {
  key: 'revenueYoY' | 'netProfitYoY' | 'grossMarginDelta';
  label: string;
  unit: '%';
  cells: Array<{
    reportDate: string;
    label: string;
    value?: number;
  }>;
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

/**
 * Bruls–Huizing–van Wijk squarified treemap layout.
 * Produces non-overlapping rectangles filling `[0, width] x [0, height]`.
 */
export function squarify(
  items: TreemapItem[],
  width: number,
  height: number,
): TreemapRect[] {
  if (width <= 0 || height <= 0) return [];
  const valid = items
    .filter((i) => Number.isFinite(i.value) && i.value > 0)
    .sort((a, b) => b.value - a.value);
  if (valid.length === 0) return [];

  const totalValue = valid.reduce((sum, item) => sum + item.value, 0);
  if (totalValue <= 0) return [];

  const totalArea = width * height;
  const scaled = valid.map((item) => ({
    ...item,
    area: (item.value / totalValue) * totalArea,
  }));

  const rects: TreemapRect[] = [];

  const worstAspectRatio = (areas: number[], side: number): number => {
    if (areas.length === 0 || side <= 0) return Infinity;
    const sum = areas.reduce((a, b) => a + b, 0);
    if (sum <= 0) return Infinity;
    let maxA = -Infinity;
    let minA = Infinity;
    for (const a of areas) {
      if (a > maxA) maxA = a;
      if (a < minA) minA = a;
    }
    const s2 = side * side;
    const sum2 = sum * sum;
    return Math.max((s2 * maxA) / sum2, sum2 / (s2 * minA));
  };

  const layoutRow = (
    row: typeof scaled,
    rx: number,
    ry: number,
    rw: number,
    rh: number,
  ): { x: number; y: number; w: number; h: number } => {
    const rowArea = row.reduce((s, r) => s + r.area, 0);
    if (rw >= rh) {
      const colW = rh > 0 ? rowArea / rh : 0;
      let cy = ry;
      for (let i = 0; i < row.length; i++) {
        const item = row[i];
        const ih = i === row.length - 1 ? Math.max(0, ry + rh - cy) : colW > 0 ? item.area / colW : 0;
        rects.push({
          id: item.id,
          name: item.name,
          value: item.value,
          ratio: item.ratio,
          x: rx,
          y: cy,
          w: colW,
          h: ih,
        });
        cy += ih;
      }
      return { x: rx + colW, y: ry, w: Math.max(0, rw - colW), h: rh };
    } else {
      const rowH = rw > 0 ? rowArea / rw : 0;
      let cx = rx;
      for (let i = 0; i < row.length; i++) {
        const item = row[i];
        const iw = i === row.length - 1 ? Math.max(0, rx + rw - cx) : rowH > 0 ? item.area / rowH : 0;
        rects.push({
          id: item.id,
          name: item.name,
          value: item.value,
          ratio: item.ratio,
          x: cx,
          y: ry,
          w: iw,
          h: rowH,
        });
        cx += iw;
      }
      return { x: rx, y: ry + rowH, w: rw, h: Math.max(0, rh - rowH) };
    }
  };

  let box = { x: 0, y: 0, w: width, h: height };
  let row: typeof scaled = [];

  for (const item of scaled) {
    const side = Math.min(box.w, box.h);
    const currentAreas = row.map((r) => r.area);
    const nextAreas = [...currentAreas, item.area];
    if (
      row.length === 0 ||
      worstAspectRatio(nextAreas, side) <= worstAspectRatio(currentAreas, side)
    ) {
      row.push(item);
    } else {
      box = layoutRow(row, box.x, box.y, box.w, box.h);
      row = [item];
    }
  }
  if (row.length > 0) {
    layoutRow(row, box.x, box.y, box.w, box.h);
  }

  return rects;
}

/**
 * Allocate exactly `totalCells` (default 100) waffle cells across slices
 * using largest-remainder rounding so every non-trivial slice is represented.
 */
export function allocateWaffleCells(
  slices: SegmentSlice[],
  totalCells = 100,
): WaffleCell[] {
  const valid = slices
    .map((s, idx) => ({ slice: s, sliceIndex: idx }))
    .filter((x) => Number.isFinite(x.slice.ratio) && x.slice.ratio > 0);
  if (valid.length === 0) return [];

  const ratioSum = valid.reduce((sum, x) => sum + x.slice.ratio, 0);
  if (ratioSum <= 0) return [];

  const rawCounts = valid.map((x) => {
    const exact = (x.slice.ratio / ratioSum) * totalCells;
    const floor = Math.floor(exact);
    return {
      ...x,
      floor,
      rem: exact - floor,
    };
  });

  let allocated = rawCounts.reduce((s, x) => s + x.floor, 0);
  const byRem = [...rawCounts].sort((a, b) => b.rem - a.rem);
  let i = 0;
  while (allocated < totalCells && byRem.length > 0) {
    byRem[i % byRem.length].floor += 1;
    allocated += 1;
    i += 1;
  }

  const cells: WaffleCell[] = [];
  let index = 0;
  for (const item of rawCounts) {
    for (let c = 0; c < item.floor && index < totalCells; c++) {
      cells.push({
        index,
        sliceIndex: item.sliceIndex,
        name: item.slice.name,
        value: item.slice.value,
        ratio: item.slice.ratio,
      });
      index += 1;
    }
  }
  return cells;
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
const isoDays = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY_MS;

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

export function buildGrowthHeatmapData(periods: FinancialPeriod[]): GrowthHeatmapRow[] {
  const slice = periods.slice(-12);
  const bySlotKey = new Map<string, FinancialPeriod>();
  for (const p of periods) {
    const resolved = resolveFiscalSlot(p);
    if (resolved) {
      bySlotKey.set(`${resolved.fiscalYear}-${resolved.slot}`, p);
    }
  }

  const gmDeltaCells = slice.map((p, idx) => {
    let delta: number | undefined;
    const resolved = resolveFiscalSlot(p);
    if (resolved && typeof p.grossMargin === 'number') {
      const prevYear = bySlotKey.get(`${resolved.fiscalYear - 1}-${resolved.slot}`);
      if (prevYear && typeof prevYear.grossMargin === 'number') {
        delta = p.grossMargin - prevYear.grossMargin;
      } else if (idx > 0 && typeof slice[idx - 1].grossMargin === 'number') {
        delta = p.grossMargin - slice[idx - 1].grossMargin!;
      }
    }
    return {
      reportDate: p.reportDate,
      label: formatCompactPeriodLabel(p),
      value: delta,
    };
  });

  return [
    {
      key: 'revenueYoY',
      label: '营收同比',
      unit: '%',
      cells: slice.map((p) => ({
        reportDate: p.reportDate,
        label: formatCompactPeriodLabel(p),
        value: p.revenueYoY,
      })),
    },
    {
      key: 'netProfitYoY',
      label: '净利润同比',
      unit: '%',
      cells: slice.map((p) => ({
        reportDate: p.reportDate,
        label: formatCompactPeriodLabel(p),
        value: p.netProfitYoY,
      })),
    },
    {
      key: 'grossMarginDelta',
      label: '毛利率变化',
      unit: '%',
      cells: gmDeltaCells,
    },
  ];
}

/**
 * Tight, data-hugging nice Y-axis bounds so ratio/margin lines with narrow bands
 * (e.g. 72%..76%) remain legible rather than collapsing toward a zero baseline.
 */
export function niceTightAxis(
  minV: number,
  maxV: number,
  target = 4,
): { lo: number; hi: number; ticks: number[] } {
  if (!Number.isFinite(minV) || !Number.isFinite(maxV)) {
    return { lo: 0, hi: 1, ticks: [0, 0.5, 1] };
  }
  let lo0 = Math.min(minV, maxV);
  let hi0 = Math.max(minV, maxV);
  const rawSpan = hi0 - lo0;
  if (rawSpan <= 1e-9) {
    const pad = Math.max(Math.abs(hi0) * 0.15, 1);
    lo0 = lo0 >= 0 && lo0 - pad < 0 ? 0 : lo0 - pad;
    hi0 = hi0 + pad;
  } else {
    const pad = rawSpan * 0.12;
    lo0 = lo0 >= 0 && lo0 <= hi0 * 0.2 ? 0 : lo0 - pad;
    hi0 = hi0 + pad;
  }

  const range = hi0 - lo0 || 1;
  const rawStep = range / Math.max(2, target);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const step =
    [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= rawStep) ?? 10 * mag;

  const lo = Math.floor(lo0 / step) * step;
  const hi = Math.ceil(hi0 / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step * 0.25; v += step) {
    ticks.push(Math.abs(v) < step * 1e-6 ? 0 : v);
  }
  return {
    lo,
    hi: hi <= lo ? lo + step : hi,
    ticks: ticks.length >= 2 ? ticks : [lo, lo + step],
  };
}

/**
 * Fritsch-Carlson monotone cubic Hermite spline path (`C` commands) that keeps
 * transitions silky smooth without overshooting local peaks or troughs.
 */
export function buildSmoothLinePath(
  points: ReadonlyArray<{ x: number; y: number }>,
): string {
  const n = points.length;
  if (n === 0) return '';
  if (n === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  if (n === 2) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} L ${points[1].x.toFixed(1)} ${points[1].y.toFixed(1)}`;
  }

  const dx: number[] = new Array(n - 1);
  const sec: number[] = new Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    dx[i] = points[i + 1].x - points[i].x;
    const dy = points[i + 1].y - points[i].y;
    sec[i] = Math.abs(dx[i]) > 1e-6 ? dy / dx[i] : 0;
  }

  const m: number[] = new Array(n).fill(0);
  m[0] = sec[0];
  m[n - 1] = sec[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (sec[i - 1] * sec[i] <= 0) {
      m[i] = 0;
    } else {
      m[i] = (sec[i - 1] + sec[i]) / 2;
    }
  }

  // Enforce monotonicity so curves never bulge past data extrema
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(sec[i]) <= 1e-9) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const alpha = m[i] / sec[i];
    const beta = m[i + 1] / sec[i];
    const mag = Math.hypot(alpha, beta);
    if (mag > 3) {
      const scale = 3 / mag;
      m[i] = scale * alpha * sec[i];
      m[i + 1] = scale * beta * sec[i];
    }
  }

  const parts: string[] = [
    `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`,
  ];
  for (let i = 0; i < n - 1; i++) {
    const stepX = dx[i] / 3;
    const cp1x = points[i].x + stepX;
    const cp1y = points[i].y + m[i] * stepX;
    const cp2x = points[i + 1].x - stepX;
    const cp2y = points[i + 1].y - m[i + 1] * stepX;
    parts.push(
      `C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${points[i + 1].x.toFixed(1)} ${points[i + 1].y.toFixed(1)}`,
    );
  }
  return parts.join(' ');
}

const CJK_FULLWIDTH_RE = /[\u2e80-\u9fff\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef]/;
const NARROW_PUNCT_RE = /[.,:' ]/;

export interface LabelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Estimate horizontal SVG text pixel width without requiring DOM `getBBox`.
 * Biased slightly conservative so monospace/CJK labels maintain safe clearance.
 */
export function estimateSvgTextWidth(text: string, fontSize = 10.5): number {
  if (!text) return 0;
  let width = 0;
  for (const ch of text) {
    if (CJK_FULLWIDTH_RE.test(ch)) {
      width += fontSize * 1.05;
    } else if (NARROW_PUNCT_RE.test(ch)) {
      width += fontSize * 0.45;
    } else {
      width += fontSize * 0.65;
    }
  }
  return width;
}

/**
 * Select non-overlapping centered X-axis tick indices.
 * Prioritizes `priorityIndex` (e.g. hovered point), then endpoints, then strided steps.
 */
export function selectNonOverlappingTickIndices(
  items: ReadonlyArray<{ x: number; width: number }>,
  minGap = 8,
  priorityIndex?: number | null,
): Set<number> {
  const n = items.length;
  if (n === 0) return new Set();

  const overlapsX = (i: number, j: number) =>
    Math.abs(items[i].x - items[j].x) < (items[i].width + items[j].width) / 2 + minGap;

  const selected: number[] = [];
  const tryAdd = (idx: number) => {
    if (idx < 0 || idx >= n || selected.includes(idx)) return;
    if (selected.some((s) => overlapsX(idx, s))) return;
    selected.push(idx);
  };

  if (typeof priorityIndex === 'number' && priorityIndex >= 0 && priorityIndex < n) {
    selected.push(priorityIndex);
  }

  tryAdd(0);
  if (n > 1) {
    tryAdd(n - 1);
  }

  let minStepX = Infinity;
  for (let i = 0; i < n - 1; i++) {
    const dx = Math.abs(items[i + 1].x - items[i].x);
    if (dx > 0 && dx < minStepX) {
      minStepX = dx;
    }
  }
  const maxW = Math.max(0, ...items.map((it) => it.width));
  const stride =
    Number.isFinite(minStepX) && minStepX > 0
      ? Math.max(1, Math.ceil((maxW + minGap) / minStepX))
      : 1;

  for (let i = stride; i < n - 1; i += stride) {
    tryAdd(i);
  }

  return new Set(selected);
}

/**
 * Select non-overlapping centered SVG value labels given obstacle rectangles
 * (such as Y-axis strip, right edge, or watermarks) and optional hovered priority.
 */
export function selectNonOverlappingValueLabels(
  items: ReadonlyArray<{
    x: number;
    y: number;
    width: number;
    height?: number;
    priority?: number;
  }>,
  obstacles: ReadonlyArray<LabelBox> = [],
  priorityIndex?: number | null,
  padX = 6,
  padY = 3,
): Set<number> {
  const n = items.length;
  if (n === 0) return new Set();

  const boxes: LabelBox[] = items.map((item) => {
    const h = item.height ?? 12;
    return {
      x: item.x - item.width / 2 - padX / 2,
      y: item.y - h + 2 - padY / 2,
      w: item.width + padX,
      h: h + padY,
    };
  });

  const boxesIntersect = (a: LabelBox, b: LabelBox): boolean =>
    a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

  const hitsObstacle = (box: LabelBox): boolean =>
    obstacles.some((obs) => boxesIntersect(box, obs));

  const hasValidPriority =
    typeof priorityIndex === 'number' && priorityIndex >= 0 && priorityIndex < n;

  if (!hasValidPriority) {
    let allClear = true;
    for (let i = 0; i < n && allClear; i++) {
      if (hitsObstacle(boxes[i])) {
        allClear = false;
        break;
      }
      for (let j = i + 1; j < n; j++) {
        if (boxesIntersect(boxes[i], boxes[j])) {
          allClear = false;
          break;
        }
      }
    }
    if (allClear) {
      return new Set(items.map((_, i) => i));
    }
  }

  const selected = new Set<number>();
  const placed: LabelBox[] = [];

  const canPlace = (idx: number): boolean =>
    !hitsObstacle(boxes[idx]) && placed.every((p) => !boxesIntersect(boxes[idx], p));

  if (hasValidPriority) {
    selected.add(priorityIndex!);
    placed.push(boxes[priorityIndex!]);
  }

  const anchorSet = new Set<number>();
  const highPriority = items
    .map((it, idx) => ({ idx, priority: it.priority ?? 0 }))
    .filter((entry) => entry.priority > 0)
    .sort((a, b) => b.priority - a.priority || b.idx - a.idx);

  for (const entry of highPriority) {
    anchorSet.add(entry.idx);
  }
  anchorSet.add(0);
  if (n > 1) anchorSet.add(n - 1);

  for (const idx of anchorSet) {
    if (!selected.has(idx) && canPlace(idx)) {
      selected.add(idx);
      placed.push(boxes[idx]);
    }
  }

  let minStepX = Infinity;
  for (let i = 0; i < n - 1; i++) {
    const dx = Math.abs(items[i + 1].x - items[i].x);
    if (dx > 0 && dx < minStepX) {
      minStepX = dx;
    }
  }
  const maxW = Math.max(0, ...items.map((it) => it.width));
  const stride =
    Number.isFinite(minStepX) && minStepX > 0
      ? Math.max(1, Math.ceil((maxW + padX) / minStepX))
      : 1;

  for (let i = 0; i < n; i += stride) {
    if (!selected.has(i) && canPlace(i)) {
      selected.add(i);
      placed.push(boxes[i]);
    }
  }

  return selected;
}
