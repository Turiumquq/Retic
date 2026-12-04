import fs from 'node:fs';
import path from 'node:path';
import type {
  CompanyFundamentals,
  CompanyFundamentalsResult,
  DividendRecord,
  EarningsForecast,
  EarningsForecastPeriod,
  FinancialPeriod,
  FundamentalsModuleKey,
  Instrument,
  SegmentSlice,
} from '../../src/shared/types.js';
import {
  computeSingleQuarterPeriods,
  normalizeCurrency,
  parseDividendExplain,
} from '../../src/shared/fundamentalsUtils.js';
import { fetchEmJsonWithRetry, toFiniteNumber } from './eastmoney.js';

const DATACENTER_BASE = 'https://datacenter.eastmoney.com/securities/api/data/v1/get';
const DATACENTER_WEB_BASE = 'https://datacenter-web.eastmoney.com/api/data/v1/get';
export const FUNDAMENTALS_TTL_MS = 12 * 60 * 60 * 1000;
export const FUNDAMENTALS_SCHEMA_VERSION = 3;

interface EastmoneyDatacenterResponse {
  success?: boolean;
  code?: number;
  message?: string;
  result?: {
    pages?: number;
    data?: Array<Record<string, unknown>> | null;
  } | null;
}

export function secidToSecucode(secid: string): string | null {
  const s = (secid || '').trim();
  const dotIdx = s.indexOf('.');
  if (dotIdx <= 0) return null;
  const prefix = s.slice(0, dotIdx);
  const code = s.slice(dotIdx + 1).trim().toUpperCase();
  if (!code) return null;

  if (prefix === '1') {
    return `${code}.SH`;
  }
  if (prefix === '0') {
    if (/^(8|4|92)/.test(code)) {
      return `${code}.BJ`;
    }
    return `${code}.SZ`;
  }
  if (prefix === '116') {
    const padded = /^\d+$/.test(code) ? code.padStart(5, '0') : code;
    return `${padded}.HK`;
  }
  if (prefix === '105') {
    return `${code}.O`;
  }
  if (prefix === '106') {
    return `${code}.N`;
  }
  if (prefix === '107') {
    return `${code}.A`;
  }
  return null;
}

export function resolveInstrumentSecucode(instrument: Instrument): string | null {
  if (instrument.market !== 'CN_A' && instrument.market !== 'HK' && instrument.market !== 'US') {
    return null;
  }
  if (instrument.secid) {
    const mapped = secidToSecucode(instrument.secid);
    if (mapped) return mapped;
  }

  const rawSym = (instrument.symbol || '').trim().toUpperCase();
  if (!rawSym) return null;

  if (instrument.market === 'CN_A') {
    const code = rawSym.replace(/\.(SH|SZ|BJ)$/i, '');
    if (/^(8|4|92)/.test(code)) return `${code}.BJ`;
    if (code.startsWith('6')) return `${code}.SH`;
    return `${code}.SZ`;
  }

  if (instrument.market === 'HK') {
    const code = rawSym.replace(/\.(HKG|HK)$/i, '');
    const padded = /^\d+$/.test(code) ? code.padStart(5, '0') : code;
    return `${padded}.HK`;
  }

  // US fallback (including MT5 suffix like NVDA.NAS, KO.NYS)
  const parts = rawSym.split('.');
  if (parts.length === 2) {
    const [base, suffix] = parts;
    if (suffix === 'NAS' || suffix === 'O' || suffix === 'OQ') return `${base}.O`;
    if (suffix === 'NYS' || suffix === 'N') return `${base}.N`;
    if (suffix === 'AMS' || suffix === 'A') return `${base}.A`;
  }
  return `${rawSym}.O`;
}

function toIsoDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

function optionalFinite(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '' || value === '-') {
    return undefined;
  }
  const n = toFiniteNumber(value, NaN);
  return Number.isFinite(n) ? n : undefined;
}

/** Collapse whitespace in long profile text and cap it to a readable length. */
export function cleanDescription(...values: unknown[]): string | undefined {
  for (const v of values) {
    const s = cleanString(v);
    if (!s) continue;
    const flat = s.replace(/\s+/g, ' ').trim();
    if (flat.length >= 8) return flat.length > 280 ? `${flat.slice(0, 278)}…` : flat;
  }
  return undefined;
}

function cleanString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const t = value.trim();
  return t && t !== '-' && t !== '--' ? t : undefined;
}

function buildDatacenterUrl(
  reportName: string,
  secucode: string,
  sortColumns: string,
  pageSize: number,
): string {
  const params = new URLSearchParams({
    reportName,
    columns: 'ALL',
    filter: `(SECUCODE="${secucode}")`,
    pageNumber: '1',
    pageSize: String(pageSize),
    sortColumns,
    sortTypes: '-1',
    source: 'WEB',
    client: 'WEB',
  });
  return `${DATACENTER_BASE}?${params.toString()}`;
}

async function fetchDatacenterRows(
  reportName: string,
  secucode: string,
  sortColumns: string,
  pageSize: number,
): Promise<Array<Record<string, unknown>>> {
  const url = buildDatacenterUrl(reportName, secucode, sortColumns, pageSize);
  const json = await fetchEmJsonWithRetry<EastmoneyDatacenterResponse>(url, 8000);
  if (json.success === false && json.code && json.code !== 0) {
    // 9201 = 返回数据为空 (valid empty result, e.g. zero dividend history)
    if (json.code === 9201) return [];
    throw new Error(json.message || `Eastmoney datacenter code ${json.code}`);
  }
  const rows = json?.result?.data;
  return Array.isArray(rows) ? rows : [];
}

function computeRatioMargin(profit?: number, revenue?: number): number | undefined {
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

export function parseCnFinancialRows(rows: Array<Record<string, unknown>>): {
  currency: string;
  periods: FinancialPeriod[];
  cumulativePeriods: FinancialPeriod[];
  annualPeriods: FinancialPeriod[];
} {
  let currency = 'CNY';
  const allCum: FinancialPeriod[] = [];
  const annual: FinancialPeriod[] = [];

  for (const row of rows) {
    const reportDate = toIsoDate(row.REPORT_DATE);
    if (!reportDate) continue;
    currency = normalizeCurrency(row.CURRENCY, currency);

    const reportType = cleanString(row.REPORT_TYPE) ?? '';
    const label = cleanString(row.REPORT_DATE_NAME) ?? `${reportDate.slice(0, 4)} ${reportType}`;

    let periodType: FinancialPeriod['periodType'] = 'YTD';
    if (reportType.includes('一季')) periodType = 'Q';
    else if (reportType.includes('中报') || reportType.includes('半年')) periodType = 'H';
    else if (reportType.includes('年报')) periodType = 'FY';
    else if (reportType.includes('三季')) periodType = 'YTD';

    const revenue = optionalFinite(row.TOTALOPERATEREVE);
    const grossProfit = optionalFinite(row.MLR);
    const netProfit = optionalFinite(row.PARENTNETPROFIT);
    const grossMargin = computeRatioMargin(grossProfit, revenue) ?? optionalFinite(row.XSMLL);
    const netMargin = computeRatioMargin(netProfit, revenue) ?? optionalFinite(row.XSJLL);

    const period: FinancialPeriod = {
      reportDate,
      label,
      periodType,
      revenue,
      revenueYoY: optionalFinite(row.TOTALOPERATEREVETZ),
      grossProfit,
      grossMargin,
      netProfit,
      netProfitYoY: optionalFinite(row.PARENTNETPROFITTZ),
      netMargin,
      eps: optionalFinite(row.EPSJB),
    };

    allCum.push(period);
    if (periodType === 'FY') {
      annual.push(period);
    }
  }

  allCum.sort((a, b) => a.reportDate.localeCompare(b.reportDate));
  annual.sort((a, b) => a.reportDate.localeCompare(b.reportDate));

  return {
    currency,
    periods: computeSingleQuarterPeriods(allCum, 12),
    cumulativePeriods: allCum.slice(-12),
    annualPeriods: annual.slice(-12),
  };
}

export function parseHkFinancialRows(rows: Array<Record<string, unknown>>): {
  currency: string;
  periods: FinancialPeriod[];
  cumulativePeriods: FinancialPeriod[];
  annualPeriods: FinancialPeriod[];
  snapshot: CompanyFundamentals['snapshot'];
} {
  let currency = 'HKD';
  const allCum: FinancialPeriod[] = [];
  const annual: FinancialPeriod[] = [];

  for (const row of rows) {
    const reportDate = toIsoDate(row.REPORT_DATE);
    if (!reportDate) continue;
    currency = normalizeCurrency(row.CURRENCY, currency);

    const code = cleanString(row.DATE_TYPE_CODE) ?? '';
    const reportType = cleanString(row.REPORT_TYPE) ?? '';
    const label = reportType || reportDate;

    let periodType: FinancialPeriod['periodType'] = 'YTD';
    if (code === '003' || reportType.includes('一季')) periodType = 'Q';
    else if (code === '002' || reportType.includes('中报') || reportType.includes('半年')) periodType = 'H';
    else if (code === '001' || reportType.includes('年报')) periodType = 'FY';
    else if (code === '004' || reportType.includes('三季')) periodType = 'YTD';

    const revenue = optionalFinite(row.OPERATE_INCOME);
    const grossProfit = optionalFinite(row.GROSS_PROFIT);
    const netProfit = optionalFinite(row.HOLDER_PROFIT);
    const grossMargin =
      optionalFinite(row.GROSS_PROFIT_RATIO) ?? computeRatioMargin(grossProfit, revenue);
    const netMargin =
      computeRatioMargin(netProfit, revenue) ?? optionalFinite(row.NET_PROFIT_RATIO);

    const period: FinancialPeriod = {
      reportDate,
      label,
      periodType,
      revenue,
      revenueYoY: optionalFinite(row.OPERATE_INCOME_YOY),
      grossProfit,
      grossMargin,
      netProfit,
      netProfitYoY: optionalFinite(row.HOLDER_PROFIT_YOY),
      netMargin,
      eps: optionalFinite(row.BASIC_EPS),
    };

    allCum.push(period);
    if (periodType === 'FY') {
      annual.push(period);
    }
  }

  allCum.sort((a, b) => a.reportDate.localeCompare(b.reportDate));
  annual.sort((a, b) => a.reportDate.localeCompare(b.reportDate));

  const latest = rows[0];
  const snapshot: CompanyFundamentals['snapshot'] = latest
    ? {
        pe: optionalFinite(latest.PE_TTM),
        pb: optionalFinite(latest.PB_TTM),
        dividendYield: optionalFinite(latest.DIVIDEND_RATE),
        marketCap: optionalFinite(latest.TOTAL_MARKET_CAP),
        marketCapCurrency: 'HKD',
      }
    : { marketCapCurrency: 'HKD' };

  return {
    currency,
    periods: computeSingleQuarterPeriods(allCum, 12),
    cumulativePeriods: allCum.slice(-12),
    annualPeriods: annual.slice(-12),
    snapshot,
  };
}

export function parseUsFinancialRows(rows: Array<Record<string, unknown>>): {
  currency: string;
  periods: FinancialPeriod[];
  cumulativePeriods: FinancialPeriod[];
  annualPeriods: FinancialPeriod[];
} {
  let currency = 'USD';
  const singleMap = new Map<string, FinancialPeriod>();
  const cumMap = new Map<string, FinancialPeriod>();
  const annualMap = new Map<string, FinancialPeriod>();

  for (const row of rows) {
    const reportDate = toIsoDate(row.REPORT_DATE);
    if (!reportDate) continue;
    currency = normalizeCurrency(row.CURRENCY, currency);

    const dateType = cleanString(row.DATE_TYPE) ?? '';
    const reportDataType = cleanString(row.REPORT_DATA_TYPE) ?? cleanString(row.REPORT_TYPE) ?? reportDate;
    const revenue = optionalFinite(row.OPERATE_INCOME);
    const grossProfit = optionalFinite(row.GROSS_PROFIT);
    const netProfit = optionalFinite(row.PARENT_HOLDER_NETPROFIT);

    const isAnnual = dateType === '年报' || /年报/.test(reportDataType);
    const isSingle = dateType === '单季报';
    const isCumulative = dateType === '累计季报' || dateType === '累计';

    let periodType: FinancialPeriod['periodType'] = 'Q';
    if (isAnnual) periodType = 'FY';
    else if (isCumulative) periodType = /中报/.test(reportDataType) ? 'H' : 'YTD';

    const period: FinancialPeriod = {
      reportDate,
      label: reportDataType,
      periodType,
      revenue,
      revenueYoY: optionalFinite(row.OPERATE_INCOME_YOY),
      grossProfit,
      grossMargin:
        optionalFinite(row.GROSS_PROFIT_RATIO) ?? computeRatioMargin(grossProfit, revenue),
      netProfit,
      netProfitYoY: optionalFinite(row.PARENT_HOLDER_NETPROFIT_YOY),
      netMargin:
        computeRatioMargin(netProfit, revenue) ?? optionalFinite(row.NET_PROFIT_RATIO),
      eps: optionalFinite(row.BASIC_EPS),
    };

    if (isSingle && !singleMap.has(reportDate)) {
      singleMap.set(reportDate, period);
    } else if (isCumulative && !cumMap.has(reportDate)) {
      cumMap.set(reportDate, period);
    } else if (isAnnual && !annualMap.has(reportDate)) {
      annualMap.set(reportDate, period);
    }
  }

  const sortAsc = (list: FinancialPeriod[]) =>
    list.sort((a, b) => a.reportDate.localeCompare(b.reportDate)).slice(-12);

  const single = sortAsc(Array.from(singleMap.values()));
  const cumulative = sortAsc(Array.from(cumMap.values()));
  const annual = sortAsc(Array.from(annualMap.values()));

  return {
    currency,
    periods: single.length > 0 ? single : cumulative.length > 0 ? cumulative : annual,
    cumulativePeriods: cumulative,
    annualPeriods: annual,
  };
}

function normalizeSegmentSlices(rawSlices: SegmentSlice[]): SegmentSlice[] {
  const valid = rawSlices.filter((s) => s.name && Number.isFinite(s.value) && s.value > 0);
  if (valid.length === 0) return [];
  const totalVal = valid.reduce((sum, s) => sum + s.value, 0);
  const ratioSum = valid.reduce((sum, s) => sum + (Number.isFinite(s.ratio) ? s.ratio : 0), 0);

  return valid
    .map((s) => ({
      name: s.name,
      value: s.value,
      ratio:
        ratioSum > 0.5 && ratioSum <= 1.2 && s.ratio > 0
          ? s.ratio / ratioSum
          : totalVal > 0
            ? s.value / totalVal
            : 0,
    }))
    .sort((a, b) => b.value - a.value);
}

function extractLatestSegments(
  rows: Array<Record<string, unknown>>,
  nameKeys: string[],
  filterFn?: (row: Record<string, unknown>) => boolean,
): { reportName: string; slices: SegmentSlice[]; currency?: string } {
  const filtered = filterFn ? rows.filter(filterFn) : rows;
  if (filtered.length === 0) return { reportName: '', slices: [] };

  let latestDate = '';
  let latestReportName = '';
  let currency: string | undefined;
  for (const row of filtered) {
    const d = toIsoDate(row.REPORT_DATE) ?? '';
    if (d > latestDate) {
      latestDate = d;
      latestReportName = cleanString(row.REPORT_NAME) ?? d;
    }
  }
  if (!latestDate) return { reportName: '', slices: [] };

  const slices: SegmentSlice[] = [];
  for (const row of filtered) {
    if (toIsoDate(row.REPORT_DATE) !== latestDate) continue;
    if (String(row.IS_TOTAL ?? '') === '1') continue;

    let name = '';
    for (const key of nameKeys) {
      const candidate = cleanString(row[key]);
      if (candidate) {
        name = candidate;
        break;
      }
    }
    if (!name || name === '合计' || name === '总计') continue;

    const value = optionalFinite(row.MAIN_BUSINESS_INCOME);
    if (value === undefined || value <= 0) continue;
    const ratio = optionalFinite(row.MBI_RATIO) ?? 0;
    if (!currency && row.CURRENCY) {
      currency = normalizeCurrency(row.CURRENCY, '');
    }
    slices.push({ name, value, ratio });
  }

  return {
    reportName: latestReportName,
    slices: normalizeSegmentSlices(slices),
    currency: currency || undefined,
  };
}

export function parseCnSegmentRows(rows: Array<Record<string, unknown>>): CompanyFundamentals['segments'] {
  // MAINOP_TYPE: '2' = 产品, '3' = 地区, '1' = 行业
  const byProduct = extractLatestSegments(rows, ['ITEM_NAME'], (r) => String(r.MAINOP_TYPE) === '2');
  const byIndustry =
    byProduct.slices.length === 0
      ? extractLatestSegments(rows, ['ITEM_NAME'], (r) => String(r.MAINOP_TYPE) === '1')
      : byProduct;
  const byRegion = extractLatestSegments(rows, ['ITEM_NAME'], (r) => String(r.MAINOP_TYPE) === '3');

  return {
    reportName: byIndustry.reportName || byRegion.reportName,
    regionReportName: byRegion.reportName || undefined,
    byProduct: byIndustry.slices,
    byRegion: byRegion.slices,
  };
}

export function parseHkSegmentRows(
  productRows: Array<Record<string, unknown>>,
  regionRows: Array<Record<string, unknown>>,
): { segments: CompanyFundamentals['segments']; currency?: string } {
  const byProduct = extractLatestSegments(productRows, ['PRODUCT_NAME_SIMPLE', 'PRODUCT_NAME']);
  const byRegion = extractLatestSegments(regionRows, ['REGION_NAME_SIMPLE', 'REGION_NAME']);
  return {
    segments: {
      reportName: byProduct.reportName || byRegion.reportName,
      regionReportName: byRegion.reportName || undefined,
      byProduct: byProduct.slices,
      byRegion: byRegion.slices,
    },
    currency: byProduct.currency || byRegion.currency,
  };
}

export function parseUsSegmentRows(
  productRows: Array<Record<string, unknown>>,
  regionRows: Array<Record<string, unknown>>,
): CompanyFundamentals['segments'] {
  const byProduct = extractLatestSegments(productRows, ['PRODUCT_NAME']);
  const byRegion = extractLatestSegments(regionRows, ['REGION_NAME']);
  return {
    reportName: byProduct.reportName || byRegion.reportName,
    regionReportName: byRegion.reportName || undefined,
    byProduct: byProduct.slices,
    byRegion: byRegion.slices,
  };
}

function cutoffDate5Years(nowMs = Date.now()): string {
  const year = new Date(nowMs).getUTCFullYear() - 5;
  return `${year}-01-01`;
}

export function parseCnDividendRows(
  rows: Array<Record<string, unknown>>,
  nowMs = Date.now(),
): DividendRecord[] {
  const cutoff = cutoffDate5Years(nowMs);
  const list: DividendRecord[] = [];
  for (const row of rows) {
    const exDate = toIsoDate(row.EX_DIVIDEND_DATE) ?? toIsoDate(row.EQUITY_RECORD_DATE) ?? toIsoDate(row.PLAN_NOTICE_DATE);
    if (!exDate || exDate < cutoff) continue;
    const text = cleanString(row.IMPL_PLAN_PROFILE) ?? '';
    const pretax10 = optionalFinite(row.PRETAX_BONUS_RMB);
    const parsed = parseDividendExplain(text, 'CNY');
    const perShare =
      typeof pretax10 === 'number' && pretax10 > 0
        ? pretax10 / 10
        : parsed.perShare;
    if (perShare === undefined && !text) continue;
    const reportDate = toIsoDate(row.REPORT_DATE);
    list.push({
      exDate,
      payDate: toIsoDate(row.EQUITY_RECORD_DATE) ?? undefined,
      period: reportDate ? reportDate.slice(0, 4) : undefined,
      perShare,
      currency: 'CNY',
      text: text || `每股派${(perShare ?? 0).toFixed(4)}元`,
    });
  }
  return list.sort((a, b) => b.exDate.localeCompare(a.exDate));
}

export function parseHkDividendRows(
  rows: Array<Record<string, unknown>>,
  nowMs = Date.now(),
): DividendRecord[] {
  const cutoff = cutoffDate5Years(nowMs);
  const list: DividendRecord[] = [];
  for (const row of rows) {
    const exDate = toIsoDate(row.EX_DIVIDEND_DATE) ?? toIsoDate(row.NOTICE_DATE);
    if (!exDate || exDate < cutoff) continue;
    const text = cleanString(row.PLAN_EXPLAIN) ?? '';
    if (!text) continue;
    const parsed = parseDividendExplain(text, 'HKD');
    list.push({
      exDate,
      payDate: toIsoDate(row.DIVIDEND_DATE) ?? undefined,
      period: cleanString(row.ASSIGN_PERIOD),
      perShare: parsed.perShare,
      currency: parsed.currency,
      text,
    });
  }
  return list.sort((a, b) => b.exDate.localeCompare(a.exDate));
}

export function parseUsDividendRows(
  rows: Array<Record<string, unknown>>,
  nowMs = Date.now(),
): DividendRecord[] {
  const cutoff = cutoffDate5Years(nowMs);
  const list: DividendRecord[] = [];
  for (const row of rows) {
    const exDate = toIsoDate(row.EX_DIVIDEND_DATE);
    if (!exDate || exDate < cutoff) continue;
    const text = cleanString(row.PLAN_EXPLAIN) ?? '';
    if (!text) continue;
    const parsed = parseDividendExplain(text, 'USD');
    list.push({
      exDate,
      payDate: toIsoDate(row.BONUS_PAY_DATE) ?? undefined,
      period: cleanString(row.ASSIGN_PERIOD),
      perShare: parsed.perShare,
      currency: parsed.currency,
      text,
    });
  }
  return list.sort((a, b) => b.exDate.localeCompare(a.exDate));
}

function extractTopCategory(raw: unknown): string | undefined {
  const s = cleanString(raw);
  if (!s) return undefined;
  const parts = s
    .split(/[-—/]/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts[0] : undefined;
}

export function parseCnProfileRow(
  row: Record<string, unknown> | undefined,
  instrument: Instrument,
): CompanyFundamentals['profile'] {
  if (!row) {
    return { name: instrument.name, exchange: instrument.exchange };
  }
  const conceptsRaw = cleanString(row.BLGAINIAN);
  const concepts = conceptsRaw
    ? conceptsRaw
        .split(',')
        .map((c) => c.trim().replace(/_+$/, ''))
        .filter(Boolean)
        .slice(0, 6)
    : undefined;
  const founded = toIsoDate(row.FOUND_DATE) ?? cleanString(row.FOUND_DATE);
  const industry = cleanString(row.EM2016) ?? cleanString(row.CSRC_INDUSTRY_NAME);
  const sector =
    extractTopCategory(row.EM2016) ??
    cleanString(row.BOARD_NAME_1LEVEL) ??
    extractTopCategory(row.CSRC_INDUSTRY_NAME);
  return {
    name: cleanString(row.ORG_NAME) ?? cleanString(row.SECURITY_NAME_ABBR) ?? instrument.name,
    enName: cleanString(row.ORG_NAME_EN),
    sector,
    industry,
    concepts,
    founded: founded ? founded.slice(0, 4) : undefined,
    exchange: cleanString(row.TRADE_MARKET_ZF) ?? cleanString(row.TRADE_MARKET) ?? instrument.exchange,
    chairman: cleanString(row.CHAIRMAN),
    description: cleanDescription(row.ORG_PROFILE, row.ORG_PROFIE, row.BUSINESS_SCOPE),
  };
}

export function parseHkOrUsProfileRow(
  row: Record<string, unknown> | undefined,
  instrument: Instrument,
  sectorOverride?: string,
): CompanyFundamentals['profile'] {
  if (!row) {
    return {
      name: instrument.name,
      exchange: instrument.exchange,
      ...(sectorOverride ? { sector: sectorOverride } : {}),
    };
  }
  const founded = cleanString(row.FOUND_DATE);
  const sector = cleanString(sectorOverride) ?? extractTopCategory(row.INDUSTRY_TYPE);
  return {
    name: cleanString(row.ORG_NAME) ?? cleanString(row.SECURITY_NAME_ABBR) ?? instrument.name,
    enName: cleanString(row.ORG_EN_ABBR),
    sector,
    industry: cleanString(row.BELONG_INDUSTRY),
    founded: founded ? founded.slice(0, 4) : undefined,
    exchange: cleanString(row.BELONG_MARKET) ?? instrument.exchange,
    chairman: cleanString(row.CHAIRMAN),
    description: cleanDescription(row.MAIN_BUSINESS, row.ORG_PROFILE),
  };
}

export function computeTrailingDividendYield(
  dividends: DividendRecord[],
  closePrice: number | undefined,
  nowMs = Date.now(),
): number | undefined {
  if (typeof closePrice !== 'number' || !Number.isFinite(closePrice) || closePrice <= 0) {
    return undefined;
  }
  const todayStr = new Date(nowMs + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const yearAgoStr = new Date(nowMs + 8 * 60 * 60 * 1000 - 365 * 86_400_000)
    .toISOString()
    .slice(0, 10);

  let sum = 0;
  for (const d of dividends) {
    if (d.exDate <= todayStr && d.exDate >= yearAgoStr && typeof d.perShare === 'number') {
      sum += d.perShare;
    }
  }
  if (sum <= 0) return undefined;
  return (sum / closePrice) * 100;
}

export function parseCnValuationRow(
  row: Record<string, unknown> | undefined,
  dividends: DividendRecord[],
  nowMs = Date.now(),
): CompanyFundamentals['snapshot'] {
  if (!row) return {};
  const closePrice = optionalFinite(row.CLOSE_PRICE);
  return {
    pe: optionalFinite(row.PE_TTM),
    pb: optionalFinite(row.PB_MRQ),
    marketCap: optionalFinite(row.TOTAL_MARKET_CAP),
    marketCapCurrency: 'CNY',
    dividendYield: computeTrailingDividendYield(dividends, closePrice, nowMs),
  };
}

export function parseUsValuationRow(
  row: Record<string, unknown> | undefined,
): CompanyFundamentals['snapshot'] {
  if (!row) return {};
  return {
    pe: optionalFinite(row.PE_TTM),
    pb: optionalFinite(row.PB),
    dividendYield: optionalFinite(row.DIVIDEND_RATE),
    marketCap: optionalFinite(row.TOTAL_MARKET_CAP),
    marketCapCurrency: 'USD',
  };
}

export class FundamentalsCache {
  private readonly filePath: string;
  private readonly memory = new Map<string, CompanyFundamentals>();
  private loaded = false;

  constructor(userDataDir: string) {
    this.filePath = path.join(userDataDir, 'fundamentals-cache.json');
  }

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, CompanyFundamentals>;
      if (parsed && typeof parsed === 'object') {
        for (const [key, val] of Object.entries(parsed)) {
          if (val && typeof val === 'object' && typeof val.secucode === 'string') {
            this.memory.set(key, val);
          }
        }
      }
    } catch {
      // corrupt cache file is non-fatal
    }
  }

  getFresh(secucode: string, ttlMs = FUNDAMENTALS_TTL_MS, nowMs = Date.now()): CompanyFundamentals | null {
    this.ensureLoaded();
    const entry = this.memory.get(secucode);
    if (!entry) return null;
    if (nowMs - entry.fetchedAt > ttlMs) return null;
    return entry;
  }

  getStale(secucode: string): CompanyFundamentals | null {
    this.ensureLoaded();
    return this.memory.get(secucode) ?? null;
  }

  set(data: CompanyFundamentals): void {
    this.ensureLoaded();
    this.memory.set(data.secucode, data);
    // Keep cache bounded to 100 companies
    if (this.memory.size > 100) {
      const oldestKey = this.memory.keys().next().value;
      if (oldestKey) this.memory.delete(oldestKey);
    }
    this.flush();
  }

  private flush(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const obj: Record<string, CompanyFundamentals> = {};
      for (const [k, v] of this.memory.entries()) {
        obj[k] = v;
      }
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(obj), 'utf8');
      fs.renameSync(tmp, this.filePath);
    } catch {
      // disk write failure is non-fatal
    }
  }
}

export function parseCnAppointRows(
  rows: Array<Record<string, unknown>>,
  nowMs = Date.now(),
): {
  nextReportDate?: string;
  nextReportName?: string;
  daysUntilReport?: number;
} {
  const todayStr = new Date(nowMs + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const todayMs = Date.parse(`${todayStr}T00:00:00+08:00`);
  let best:
    | { nextReportDate: string; nextReportName?: string; daysUntilReport: number }
    | undefined;

  for (const row of rows) {
    if (String(row.IS_PUBLISH ?? '').trim() === '1') continue;
    const dateStr =
      toIsoDate(row.THIRD_CHANGE_DATE) ??
      toIsoDate(row.SECOND_CHANGE_DATE) ??
      toIsoDate(row.FIRST_CHANGE_DATE) ??
      toIsoDate(row.APPOINT_PUBLISH_DATE) ??
      toIsoDate(row.FIRST_APPOINT_DATE);
    if (!dateStr) continue;
    const targetMs = Date.parse(`${dateStr}T00:00:00+08:00`);
    if (!Number.isFinite(targetMs)) continue;
    const rawDays = Math.round((targetMs - todayMs) / 86_400_000);
    if (rawDays < -1) continue;
    if (!best || dateStr < best.nextReportDate) {
      best = {
        nextReportDate: dateStr,
        nextReportName: cleanString(row.REPORT_TYPE_NAME),
        daysUntilReport: Math.max(0, rawDays),
      };
    }
  }
  return best ?? {};
}

function formatPredictLabel(reportDate: string): { label: string; granularity: 'Q' | 'FY' } {
  const yy = reportDate.slice(2, 4);
  const yyyy = reportDate.slice(0, 4);
  if (reportDate.endsWith('-03-31')) return { label: `${yy}Q1E`, granularity: 'Q' };
  if (reportDate.endsWith('-06-30')) return { label: `${yy}H1E`, granularity: 'Q' };
  if (reportDate.endsWith('-09-30')) return { label: `${yy}Q3E`, granularity: 'Q' };
  if (reportDate.endsWith('-12-31')) return { label: `${yyyy}E`, granularity: 'FY' };
  return { label: `${reportDate.slice(2, 7)}E`, granularity: 'Q' };
}

function resolvePredictPair(
  loRaw: unknown,
  hiRaw: unknown,
  jzRaw?: unknown,
): { low?: number; high?: number; mid?: number } {
  const lo = optionalFinite(loRaw);
  const hi = optionalFinite(hiRaw);
  const jz = optionalFinite(jzRaw);
  if (lo !== undefined && hi !== undefined) {
    return {
      low: Math.min(lo, hi),
      high: Math.max(lo, hi),
      mid: (lo + hi) / 2,
    };
  }
  const single = hi ?? lo ?? jz;
  return single !== undefined ? { mid: single } : {};
}

export function parseCnPredictRows(
  rows: Array<Record<string, unknown>>,
  latestActualDate?: string,
): EarningsForecastPeriod | null {
  let latestReportDate: string | null = null;
  for (const row of rows) {
    const rd = toIsoDate(row.REPORT_DATE);
    if (!rd) continue;
    if (latestActualDate && rd <= latestActualDate) continue;
    if (!latestReportDate || rd > latestReportDate) {
      latestReportDate = rd;
    }
  }
  if (!latestReportDate) return null;

  const matching = rows.filter((r) => toIsoDate(r.REPORT_DATE) === latestReportDate);
  if (matching.length === 0) return null;

  const { label, granularity } = formatPredictLabel(latestReportDate);
  const out: EarningsForecastPeriod = {
    label,
    fiscalEnd: latestReportDate,
    granularity,
    sourceTag: '业绩预告',
  };

  for (const row of matching) {
    if (!out.predictType) {
      out.predictType = cleanString(row.PREDICT_TYPE);
    }
    const finance = cleanString(row.PREDICT_FINANCE) ?? '';
    const amt = resolvePredictPair(
      row.PREDICT_AMT_LOWER,
      row.PREDICT_AMT_UPPER,
      row.FORECAST_JZ,
    );
    const amp = resolvePredictPair(
      row.ADD_AMP_LOWER,
      row.ADD_AMP_UPPER,
      row.INCREASE_JZ,
    );

    if (finance.includes('营业收入')) {
      if (amt.mid !== undefined) {
        out.revenue = amt.mid;
        out.revenueLow = amt.low;
        out.revenueHigh = amt.high;
      }
      if (amp.mid !== undefined) out.revenueYoY = amp.mid;
    } else if (
      finance.includes('净利润') &&
      !finance.includes('扣非') &&
      !finance.includes('扣除')
    ) {
      if (amt.mid !== undefined) {
        out.netProfit = amt.mid;
        out.netProfitLow = amt.low;
        out.netProfitHigh = amt.high;
      }
      if (amp.mid !== undefined) out.netProfitYoY = amp.mid;
    } else if (finance.includes('每股收益')) {
      if (amt.mid !== undefined) {
        out.eps = amt.mid;
        out.epsLow = amt.low;
        out.epsHigh = amt.high;
      }
    }
  }

  if (
    out.revenue === undefined &&
    out.netProfit === undefined &&
    out.eps === undefined
  ) {
    return null;
  }
  return out;
}

export function parseCnProfitForecast(
  payload: Record<string, unknown> | null | undefined,
  cumulativePeriods: FinancialPeriod[] = [],
  latestActualDate?: string,
): {
  ratingText?: string;
  ratingCount?: number;
  quarterly: EarningsForecastPeriod[];
  annual: EarningsForecastPeriod[];
} {
  if (!payload || typeof payload !== 'object') {
    return { quarterly: [], annual: [] };
  }

  const pjtj = Array.isArray(payload.pjtj)
    ? (payload.pjtj[0] as Record<string, unknown> | undefined)
    : undefined;
  const ratingText = cleanString(pjtj?.COMPRE_RATING);
  const ratingCount = optionalFinite(pjtj?.RATING_ORG_NUM);

  const chartRows = Array.isArray(payload.yctj_chart)
    ? (payload.yctj_chart as Array<Record<string, unknown>>)
    : [];

  const annualMap = new Map<number, EarningsForecastPeriod>();
  for (const row of chartRows) {
    if (String(row.YEAR_MARK ?? '').trim().toUpperCase() !== 'E') continue;
    const yr = optionalFinite(row.YEAR);
    if (yr === undefined || !Number.isInteger(yr)) continue;
    const revenue = optionalFinite(row.TOTAL_OPERATE_INCOME);
    const netProfit = optionalFinite(row.PARENT_NETPROFIT);
    const eps = optionalFinite(row.EPS);
    if (revenue === undefined && netProfit === undefined && eps === undefined) continue;

    annualMap.set(yr, {
      label: `${yr}E`,
      fiscalEnd: `${yr}-12-31`,
      granularity: 'FY',
      sourceTag: '一致预期',
      revenue,
      revenueYoY: optionalFinite(row.TOTAL_OPERATE_INCOME_RATIO),
      netProfit,
      netProfitYoY: optionalFinite(row.PARENT_NETPROFIT_RATIO),
      eps,
      analystCount: ratingCount,
    });
  }

  const annual = Array.from(annualMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, v]) => v);

  // Derive implied Q4E when the latest cumulative report is Q3 of a forecast year
  const quarterly: EarningsForecastPeriod[] = [];
  const q3List = cumulativePeriods
    .filter((p) => p.reportDate.endsWith('-09-30'))
    .sort((a, b) => a.reportDate.localeCompare(b.reportDate));
  const latestQ3 = q3List[q3List.length - 1];
  if (latestQ3) {
    const q3Year = Number(latestQ3.reportDate.slice(0, 4));
    const fy = annualMap.get(q3Year);
    const q4End = `${q3Year}-12-31`;
    if (fy && (!latestActualDate || q4End > latestActualDate)) {
      const q4Rev =
        typeof fy.revenue === 'number' && typeof latestQ3.revenue === 'number'
          ? fy.revenue - latestQ3.revenue
          : undefined;
      const q4Net =
        typeof fy.netProfit === 'number' && typeof latestQ3.netProfit === 'number'
          ? fy.netProfit - latestQ3.netProfit
          : undefined;
      const q4Eps =
        typeof fy.eps === 'number' && typeof latestQ3.eps === 'number'
          ? fy.eps - latestQ3.eps
          : undefined;

      if (q4Rev !== undefined || q4Net !== undefined || q4Eps !== undefined) {
        quarterly.push({
          label: `${String(q3Year).slice(-2)}Q4E`,
          fiscalEnd: q4End,
          granularity: 'Q',
          sourceTag: '一致预期推算',
          revenue: q4Rev,
          netProfit: q4Net,
          eps: q4Eps,
          analystCount: fy.analystCount,
        });
      }
    }
  }

  return { ratingText, ratingCount, quarterly, annual };
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function parseNasdaqFiscalEnd(raw: unknown): { iso: string; yy: string; mm: string } | null {
  if (typeof raw !== 'string') return null;
  const m = raw.trim().match(/^([A-Za-z]{3})\s+(\d{4})$/);
  if (!m) return null;
  const month = MONTH_MAP[m[1].toLowerCase()];
  const year = Number(m[2]);
  if (!month || !Number.isInteger(year)) return null;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  const dd = String(lastDay).padStart(2, '0');
  return {
    iso: `${year}-${mm}-${dd}`,
    yy: String(year).slice(-2),
    mm,
  };
}

function parseNasdaqAnnouncementDate(
  announcement: unknown,
  nowMs: number,
): { nextReportDate?: string; daysUntilReport?: number } {
  if (typeof announcement !== 'string') return {};
  const m = announcement.match(
    /(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2}),\s+(\d{4})/i,
  );
  if (!m) return {};
  const month = MONTH_MAP[m[1].slice(0, 3).toLowerCase()];
  const day = Number(m[2]);
  const year = Number(m[3]);
  if (!month || !Number.isInteger(day) || !Number.isInteger(year)) return {};
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const targetMs = Date.parse(`${iso}T00:00:00Z`);
  const todayIso = new Date(nowMs).toISOString().slice(0, 10);
  const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
  const days = Math.round((targetMs - todayMs) / 86_400_000);
  if (!Number.isFinite(days) || days < -1) return {};
  return {
    nextReportDate: iso,
    daysUntilReport: Math.max(0, days),
  };
}

export function parseNasdaqEarningsForecast(
  forecastJson: Record<string, unknown> | null | undefined,
  dateJson?: Record<string, unknown> | null | undefined,
  latestActualDate?: string,
  nowMs = Date.now(),
): EarningsForecast | undefined {
  const dateInfo = parseNasdaqAnnouncementDate(
    (dateJson?.data as Record<string, unknown> | undefined)?.announcement,
    nowMs,
  );

  const dataObj = forecastJson?.data as Record<string, unknown> | undefined;
  const qRowsRaw = (dataObj?.quarterlyForecast as Record<string, unknown> | undefined)?.rows;
  const yRowsRaw = (dataObj?.yearlyForecast as Record<string, unknown> | undefined)?.rows;

  const latestActualYm = latestActualDate ? latestActualDate.slice(0, 7) : undefined;
  const quarterly: EarningsForecastPeriod[] = [];
  if (Array.isArray(qRowsRaw)) {
    for (const raw of qRowsRaw as Array<Record<string, unknown>>) {
      const fe = parseNasdaqFiscalEnd(raw.fiscalEnd);
      if (latestActualYm && fe && fe.iso.slice(0, 7) <= latestActualYm) continue;
      const eps = optionalFinite(raw.consensusEPSForecast);
      if (eps === undefined) continue;
      quarterly.push({
        label: fe ? `${fe.yy}/${fe.mm}E` : String(raw.fiscalEnd ?? ''),
        fiscalEnd: fe?.iso,
        granularity: 'Q',
        sourceTag: '一致预期',
        eps,
        epsLow: optionalFinite(raw.lowEPSForecast),
        epsHigh: optionalFinite(raw.highEPSForecast),
        analystCount: optionalFinite(raw.noOfEstimates),
        revisionsUp: optionalFinite(raw.up),
        revisionsDown: optionalFinite(raw.down),
      });
      if (quarterly.length >= 4) break;
    }
  }

  const annual: EarningsForecastPeriod[] = [];
  if (Array.isArray(yRowsRaw)) {
    for (const raw of yRowsRaw as Array<Record<string, unknown>>) {
      const fe = parseNasdaqFiscalEnd(raw.fiscalEnd);
      const eps = optionalFinite(raw.consensusEPSForecast);
      if (eps === undefined) continue;
      annual.push({
        label: fe ? (fe.mm === '12' ? `20${fe.yy}E` : `FY${fe.yy}/${fe.mm}E`) : String(raw.fiscalEnd ?? ''),
        fiscalEnd: fe?.iso,
        granularity: 'FY',
        sourceTag: '一致预期',
        eps,
        epsLow: optionalFinite(raw.lowEPSForecast),
        epsHigh: optionalFinite(raw.highEPSForecast),
        analystCount: optionalFinite(raw.noOfEstimates),
        revisionsUp: optionalFinite(raw.up),
        revisionsDown: optionalFinite(raw.down),
      });
      if (annual.length >= 3) break;
    }
  }

  if (!dateInfo.nextReportDate && quarterly.length === 0 && annual.length === 0) {
    return undefined;
  }

  const isApproaching =
    typeof dateInfo.daysUntilReport === 'number' &&
    dateInfo.daysUntilReport >= 0 &&
    dateInfo.daysUntilReport <= 45;

  return {
    nextReportDate: dateInfo.nextReportDate,
    nextReportName: dateInfo.nextReportDate ? '下期美股财报' : undefined,
    daysUntilReport: dateInfo.daysUntilReport,
    isApproaching,
    quarterly,
    annual,
    provider: 'nasdaq',
  };
}

async function fetchDatacenterWebRows(
  reportName: string,
  secucode: string,
  sortColumns: string,
  pageSize: number,
): Promise<Array<Record<string, unknown>>> {
  const params = new URLSearchParams({
    reportName,
    columns: 'ALL',
    filter: `(SECUCODE="${secucode}")`,
    pageNumber: '1',
    pageSize: String(pageSize),
    sortColumns,
    sortTypes: '-1',
  });
  const res = await fetch(`${DATACENTER_WEB_BASE}?${params.toString()}`, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/128.0.0.0 Safari/537.36',
      Referer: 'https://data.eastmoney.com/',
    },
    signal: AbortSignal.timeout(5500),
  });
  if (!res.ok) return [];
  const json = (await res.json()) as EastmoneyDatacenterResponse;
  return Array.isArray(json?.result?.data) ? json.result.data : [];
}

async function fetchCnProfitForecastRaw(secucode: string): Promise<Record<string, unknown> | null> {
  const [code, suffix] = secucode.split('.');
  if (!code || !suffix) return null;
  const emPrefix = suffix === 'SH' ? 'SH' : suffix === 'BJ' ? 'BJ' : 'SZ';
  const url = `https://emweb.securities.eastmoney.com/PC_HSF10/ProfitForecast/PageAjax?code=${encodeURIComponent(`${emPrefix}${code}`)}`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/128.0.0.0 Safari/537.36',
      Referer: 'https://emweb.securities.eastmoney.com/',
    },
    signal: AbortSignal.timeout(5500),
  });
  if (!res.ok) return null;
  return (await res.json()) as Record<string, unknown>;
}

const NASDAQ_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/128.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  Origin: 'https://www.nasdaq.com',
  Referer: 'https://www.nasdaq.com/',
};

async function fetchNasdaqJson(url: string): Promise<Record<string, unknown> | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: NASDAQ_HEADERS,
        signal: AbortSignal.timeout(6500),
      });
      if (res.ok) {
        return (await res.json()) as Record<string, unknown>;
      }
      if (res.status < 500 && res.status !== 429) return null;
    } catch {
      // retry once on transient CDN reset/timeout
    }
    if (attempt === 0) {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  return null;
}

export function buildCnEarningsForecast(params: {
  appointRows: Array<Record<string, unknown>>;
  predictRows: Array<Record<string, unknown>>;
  profitPayload: Record<string, unknown> | null;
  cumulativePeriods: FinancialPeriod[];
  latestActualDate?: string;
  nowMs?: number;
}): EarningsForecast | undefined {
  const nowMs = params.nowMs ?? Date.now();
  const appoint = parseCnAppointRows(params.appointRows, nowMs);
  const officialPredict = parseCnPredictRows(params.predictRows, params.latestActualDate);
  const consensus = parseCnProfitForecast(
    params.profitPayload,
    params.cumulativePeriods,
    params.latestActualDate,
  );

  const quarterly: EarningsForecastPeriod[] = [];
  const annual: EarningsForecastPeriod[] = [...consensus.annual];

  if (officialPredict) {
    if (officialPredict.granularity === 'FY') {
      // Official full-year pre-announcement complements consensus; derive Q4E if Q3 YTD exists
      const existingIdx = annual.findIndex((a) => a.fiscalEnd === officialPredict.fiscalEnd);
      if (existingIdx >= 0) {
        annual[existingIdx] = {
          ...annual[existingIdx],
          ...officialPredict,
          analystCount: annual[existingIdx].analystCount,
        };
      } else {
        annual.unshift(officialPredict);
      }

      if (officialPredict.fiscalEnd) {
        const fyYear = Number(officialPredict.fiscalEnd.slice(0, 4));
        const q3 = params.cumulativePeriods.find((p) => p.reportDate === `${fyYear}-09-30`);
        if (q3) {
          const q4Rev =
            typeof officialPredict.revenue === 'number' && typeof q3.revenue === 'number'
              ? officialPredict.revenue - q3.revenue
              : undefined;
          const q4Net =
            typeof officialPredict.netProfit === 'number' && typeof q3.netProfit === 'number'
              ? officialPredict.netProfit - q3.netProfit
              : undefined;
          if (q4Rev !== undefined || q4Net !== undefined) {
            quarterly.push({
              label: `${String(fyYear).slice(-2)}Q4E`,
              fiscalEnd: officialPredict.fiscalEnd,
              granularity: 'Q',
              sourceTag: '业绩预告推算',
              predictType: officialPredict.predictType,
              revenue: q4Rev,
              netProfit: q4Net,
              revenueYoY: officialPredict.revenueYoY,
              netProfitYoY: officialPredict.netProfitYoY,
            });
          }
        }
      }
    } else {
      quarterly.push(officialPredict);
    }
  }

  for (const qItem of consensus.quarterly) {
    if (!quarterly.some((q) => q.label === qItem.label || (q.fiscalEnd && q.fiscalEnd === qItem.fiscalEnd))) {
      quarterly.push(qItem);
    }
  }

  if (
    !appoint.nextReportDate &&
    quarterly.length === 0 &&
    annual.length === 0 &&
    !consensus.ratingText
  ) {
    return undefined;
  }

  const isApproaching =
    (typeof appoint.daysUntilReport === 'number' &&
      appoint.daysUntilReport >= 0 &&
      appoint.daysUntilReport <= 45) ||
    officialPredict !== null;

  return {
    nextReportDate: appoint.nextReportDate,
    nextReportName: appoint.nextReportName,
    daysUntilReport: appoint.daysUntilReport,
    isApproaching,
    ratingText: consensus.ratingText,
    ratingCount: consensus.ratingCount,
    quarterly,
    annual,
    provider: 'eastmoney',
  };
}

export async function fetchCompanyFundamentals(
  instrument: Instrument,
  options?: { cache?: FundamentalsCache; forceRefresh?: boolean },
): Promise<CompanyFundamentalsResult> {
  if (instrument.market !== 'CN_A' && instrument.market !== 'HK' && instrument.market !== 'US') {
    return {
      unsupported: true,
      reason: '基本面数据仅支持 A股 / 港股 / 美股',
    };
  }

  const secucode = resolveInstrumentSecucode(instrument);
  if (!secucode) {
    return {
      unsupported: true,
      reason: '未能识别该品种的证券代码',
    };
  }

  const cache = options?.cache;
  if (cache && !options?.forceRefresh) {
    const cached = cache.getFresh(secucode);
    if (cached && cached.schemaVersion === FUNDAMENTALS_SCHEMA_VERSION) {
      return cached;
    }
  }

  const moduleErrors: Partial<Record<FundamentalsModuleKey, string>> = {};
  const now = Date.now();
  let result: CompanyFundamentals;
  let succeededCount = 0;

  if (instrument.market === 'CN_A') {
    const [
      finRes,
      segRes,
      divRes,
      valRes,
      profRes,
      appointRes,
      predictRes,
      profitFcRes,
    ] = await Promise.allSettled([
      fetchDatacenterRows('RPT_F10_FINANCE_MAINFINADATA', secucode, 'REPORT_DATE', 24),
      fetchDatacenterRows('RPT_F10_FN_MAINOP', secucode, 'REPORT_DATE', 60),
      fetchDatacenterRows('RPT_SHAREBONUS_DET', secucode, 'EX_DIVIDEND_DATE', 25),
      fetchDatacenterRows('RPT_VALUEANALYSIS_DET', secucode, 'TRADE_DATE', 1),
      fetchDatacenterRows('RPT_F10_ORG_BASICINFO', secucode, 'SECUCODE', 1),
      fetchDatacenterWebRows('RPT_PUBLIC_BS_APPOIN', secucode, 'REPORT_DATE', 4),
      fetchDatacenterWebRows('RPT_PUBLIC_OP_NEWPREDICT', secucode, 'REPORT_DATE', 8),
      fetchCnProfitForecastRaw(secucode),
    ]);

    const fin =
      finRes.status === 'fulfilled'
        ? (succeededCount++, parseCnFinancialRows(finRes.value))
        : ((moduleErrors.financials = '财报数据获取失败'),
          { currency: 'CNY', periods: [], cumulativePeriods: [], annualPeriods: [] });

    const segments =
      segRes.status === 'fulfilled'
        ? (succeededCount++, parseCnSegmentRows(segRes.value))
        : ((moduleErrors.segments = '业务构成获取失败'),
          { reportName: '', byProduct: [], byRegion: [] });

    const dividends =
      divRes.status === 'fulfilled'
        ? (succeededCount++, parseCnDividendRows(divRes.value, now))
        : ((moduleErrors.dividends = '分红记录获取失败'), []);

    const snapshot =
      valRes.status === 'fulfilled'
        ? (succeededCount++, parseCnValuationRow(valRes.value[0], dividends, now))
        : ((moduleErrors.snapshot = '估值快照获取失败'), {});

    const profile =
      profRes.status === 'fulfilled'
        ? (succeededCount++, parseCnProfileRow(profRes.value[0], instrument))
        : ((moduleErrors.profile = '公司简介获取失败'),
          { name: instrument.name, exchange: instrument.exchange });

    const latestActualDate =
      fin.cumulativePeriods[fin.cumulativePeriods.length - 1]?.reportDate ??
      fin.periods[fin.periods.length - 1]?.reportDate;

    const forecast = buildCnEarningsForecast({
      appointRows: appointRes.status === 'fulfilled' ? appointRes.value : [],
      predictRows: predictRes.status === 'fulfilled' ? predictRes.value : [],
      profitPayload: profitFcRes.status === 'fulfilled' ? profitFcRes.value : null,
      cumulativePeriods: fin.cumulativePeriods,
      latestActualDate,
      nowMs: now,
    });

    result = {
      secucode,
      currency: fin.currency,
      profile,
      snapshot,
      periods: fin.periods,
      cumulativePeriods: fin.cumulativePeriods,
      annualPeriods: fin.annualPeriods,
      segments,
      dividends,
      ...(forecast ? { forecast } : {}),
      schemaVersion: FUNDAMENTALS_SCHEMA_VERSION,
      fetchedAt: now,
      ...(Object.keys(moduleErrors).length > 0 ? { moduleErrors } : {}),
    };
  } else if (instrument.market === 'HK') {
    const [finRes, prodRes, regRes, divRes, profRes] = await Promise.allSettled([
      fetchDatacenterRows('RPT_HKF10_FN_MAININDICATOR', secucode, 'REPORT_DATE', 24),
      fetchDatacenterRows('RPT_HKF10_INFO_PRODUCTSTRUCTURE', secucode, 'REPORT_DATE', 30),
      fetchDatacenterRows('RPT_HKF10_INFO_REGIONSTRUCTURE', secucode, 'REPORT_DATE', 30),
      fetchDatacenterRows('RPT_HKF10_INFO_DIVIDEND', secucode, 'EX_DIVIDEND_DATE', 25),
      fetchDatacenterRows('RPT_HKF10_INFO_ORGPROFILE', secucode, 'SECUCODE', 1),
    ]);

    const fin =
      finRes.status === 'fulfilled'
        ? (succeededCount++, parseHkFinancialRows(finRes.value))
        : ((moduleErrors.financials = '财报数据获取失败'),
          (moduleErrors.snapshot = '估值快照获取失败'),
          {
            currency: 'HKD',
            periods: [],
            cumulativePeriods: [],
            annualPeriods: [],
            snapshot: { marketCapCurrency: 'HKD' },
          });

    const prodRows = prodRes.status === 'fulfilled' ? (succeededCount++, prodRes.value) : [];
    const regRows = regRes.status === 'fulfilled' ? (succeededCount++, regRes.value) : [];
    if (prodRes.status === 'rejected' && regRes.status === 'rejected') {
      moduleErrors.segments = '业务构成获取失败';
    }
    const parsedSeg = parseHkSegmentRows(prodRows, regRows);

    const dividends =
      divRes.status === 'fulfilled'
        ? (succeededCount++, parseHkDividendRows(divRes.value, now))
        : ((moduleErrors.dividends = '分红记录获取失败'), []);

    const profile =
      profRes.status === 'fulfilled'
        ? (succeededCount++, parseHkOrUsProfileRow(profRes.value[0], instrument))
        : ((moduleErrors.profile = '公司简介获取失败'),
          { name: instrument.name, exchange: instrument.exchange });

    result = {
      secucode,
      currency: parsedSeg.currency || fin.currency,
      profile,
      snapshot: fin.snapshot,
      periods: fin.periods,
      cumulativePeriods: fin.cumulativePeriods,
      annualPeriods: fin.annualPeriods,
      segments: parsedSeg.segments,
      dividends,
      schemaVersion: FUNDAMENTALS_SCHEMA_VERSION,
      fetchedAt: now,
      ...(Object.keys(moduleErrors).length > 0 ? { moduleErrors } : {}),
    };
  } else {
    // US
    const [usCode, usSuffix] = secucode.split('.');
    const usTicker = encodeURIComponent(usCode.toUpperCase());
    const usSecid =
      instrument.secid && /^10[567]\./.test(instrument.secid)
        ? instrument.secid
        : `${usSuffix === 'N' ? '106' : usSuffix === 'A' ? '107' : '105'}.${usCode.toUpperCase()}`;
    const [finRes, prodRes, regRes, divRes, valRes, profRes, nqFcRes, nqDateRes, usSectorRes] =
      await Promise.allSettled([
        fetchDatacenterRows('RPT_USF10_FN_GMAININDICATOR', secucode, 'REPORT_DATE', 40),
        fetchDatacenterRows('RPT_USF10_INFO_PRODUCTSTRUCTURE', secucode, 'REPORT_DATE', 30),
        fetchDatacenterRows('RPT_USF10_INFO_REGIONSTRUCTURE', secucode, 'REPORT_DATE', 30),
        fetchDatacenterRows('RPT_USF10_INFO_DIVIDEND', secucode, 'EX_DIVIDEND_DATE', 30),
        fetchDatacenterRows('RPT_USF10_DATA_MAININDICATOR', secucode, 'SECUCODE', 1),
        fetchDatacenterRows('RPT_USF10_INFO_ORGPROFILE', secucode, 'SECUCODE', 1),
        fetchNasdaqJson(`https://api.nasdaq.com/api/analyst/${usTicker}/earnings-forecast`),
        fetchNasdaqJson(`https://api.nasdaq.com/api/analyst/${usTicker}/earnings-date`),
        fetchEmJsonWithRetry<{ data?: { f127?: string } }>(
          `https://push2.eastmoney.com/api/qt/stock/get?secid=${encodeURIComponent(usSecid)}&fields=f127`,
          4000,
        ),
      ]);

    const fin =
      finRes.status === 'fulfilled'
        ? (succeededCount++, parseUsFinancialRows(finRes.value))
        : ((moduleErrors.financials = '财报数据获取失败'),
          { currency: 'USD', periods: [], cumulativePeriods: [], annualPeriods: [] });

    const prodRows = prodRes.status === 'fulfilled' ? (succeededCount++, prodRes.value) : [];
    const regRows = regRes.status === 'fulfilled' ? (succeededCount++, regRes.value) : [];
    if (prodRes.status === 'rejected' && regRes.status === 'rejected') {
      moduleErrors.segments = '业务构成获取失败';
    }
    const segments = parseUsSegmentRows(prodRows, regRows);

    const dividends =
      divRes.status === 'fulfilled'
        ? (succeededCount++, parseUsDividendRows(divRes.value, now))
        : ((moduleErrors.dividends = '分红记录获取失败'), []);

    const snapshot =
      valRes.status === 'fulfilled'
        ? (succeededCount++, parseUsValuationRow(valRes.value[0]))
        : ((moduleErrors.snapshot = '估值快照获取失败'), {});

    const usSector =
      usSectorRes.status === 'fulfilled' ? cleanString(usSectorRes.value?.data?.f127) : undefined;

    const profile =
      profRes.status === 'fulfilled'
        ? (succeededCount++, parseHkOrUsProfileRow(profRes.value[0], instrument, usSector))
        : ((moduleErrors.profile = '公司简介获取失败'),
          {
            name: instrument.name,
            exchange: instrument.exchange,
            ...(usSector ? { sector: usSector } : {}),
          });

    const latestActualDate = fin.periods[fin.periods.length - 1]?.reportDate;
    const forecast = parseNasdaqEarningsForecast(
      nqFcRes.status === 'fulfilled' ? nqFcRes.value : null,
      nqDateRes.status === 'fulfilled' ? nqDateRes.value : null,
      latestActualDate,
      now,
    );

    result = {
      secucode,
      currency: fin.currency,
      profile,
      snapshot,
      periods: fin.periods,
      cumulativePeriods: fin.cumulativePeriods,
      annualPeriods: fin.annualPeriods,
      segments,
      dividends,
      ...(forecast ? { forecast } : {}),
      schemaVersion: FUNDAMENTALS_SCHEMA_VERSION,
      fetchedAt: now,
      ...(Object.keys(moduleErrors).length > 0 ? { moduleErrors } : {}),
    };
  }

  if (succeededCount === 0 && cache) {
    const stale = cache.getStale(secucode);
    if (stale) return stale;
  }

  if (cache && succeededCount > 0) {
    cache.set(result);
  }

  return result;
}
