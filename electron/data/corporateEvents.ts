import type {
  CompanyFundamentals,
  CorporateEvents,
  EarningsEvent,
  FinancialPeriod,
  Instrument,
  SplitEvent,
} from '../../src/shared/types.js';
import {
  type FundamentalsCache,
  fetchCompanyFundamentals,
  fetchDatacenterRows,
  isReportLag,
  resolveInstrumentSecucode,
} from './fundamentals.js';
import { fetchSplits, isoDate, parseCnBonusRows } from './splits.js';

const EVENTS_TTL_MS = 12 * 60 * 60 * 1000;
/** Retry sooner when part of the data (e.g. K-line history) could not be fetched. */
const PARTIAL_TTL_MS = 10 * 60 * 1000;

const CN_PERIOD_NAMES = ['一季报', '半年报', '三季报', '年报'];
const US_QUARTER_NAMES = ['一季报', '二季报', '三季报', '四季报'];

/**
 * Uniform report names (the source mixes 一季报 / 第二季报 / 中报):
 * A 股 "2026 一季报 / 半年报 / 三季报 / 年报"; 美股 "2026 财年一季报 … 四季报".
 */
export function normalizeReportLabel(label: string, market: Instrument['market']): string {
  const year = label.match(/(\d{4})/)?.[1];
  if (!year) return label;
  let n = 0;
  if (/年报|四季|第四/.test(label)) n = 4;
  else if (/三季|第三/.test(label)) n = 3;
  else if (/中报|半年|二季|第二/.test(label)) n = 2;
  else if (/一季|第一/.test(label)) n = 1;
  if (!n) return label;
  return market === 'CN_A' ? `${year} ${CN_PERIOD_NAMES[n - 1]}` : `${year} 财年${US_QUARTER_NAMES[n - 1]}`;
}

/** A 股 annual reports are due by the end of April, four months after the year ends. */
const CN_MAX_REPORT_LAG_DAYS = 125;

const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

/** SEC filings that can date an earnings release. */
export interface SecReports {
  /** Days of an 8-K with results. */
  releases: string[];
  /** Large 6-K reports (foreign companies), with the period end each one names. */
  sixKs: Array<{ date: string; periodEnd: string }>;
}

/**
 * Results of a foreign company from its 6-K reports. Production and sales reports name the
 * same period end, so a 6-K only counts where the known date is missing or weeks later, and
 * the company was about as quick in another quarter within a year.
 */
function sixKRelease(reportDate: string, known: Map<string, string>, sixKs: SecReports['sixKs']): string | undefined {
  const date = sixKs.find(
    (r) => Math.abs(daysBetween(reportDate, r.periodEnd)) <= 3 && isReportLag(reportDate, r.date),
  )?.date;
  if (!date) return undefined;
  const current = known.get(reportDate);
  if (current && daysBetween(date, current) < 25) return undefined;
  const lag = daysBetween(reportDate, date);
  const usual = [...known].some(
    ([end, d]) =>
      end !== reportDate && Math.abs(daysBetween(reportDate, end)) <= 380 && Math.abs(daysBetween(end, d) - lag) <= 3,
  );
  return usual ? date : undefined;
}

/**
 * One earnings event per report period that has a disclosure date. A 股 shows
 * cumulative figures (the way reports are published); 美股 single quarters.
 */
export function buildEarningsEvents(
  f: Pick<CompanyFundamentals, 'periods' | 'cumulativePeriods' | 'annualPeriods'>,
  market: Instrument['market'],
  sec: SecReports = { releases: [], sixKs: [] },
): EarningsEvent[] {
  const maxLag = market === 'CN_A' ? CN_MAX_REPORT_LAG_DAYS : undefined;
  const order: Array<FinancialPeriod[] | undefined> =
    market === 'CN_A' ? [f.cumulativePeriods, f.annualPeriods, f.periods] : [f.periods, f.annualPeriods, f.cumulativePeriods];
  const byReport = new Map<string, FinancialPeriod>();
  const dates = new Map<string, string>();
  for (const p of order.flatMap((list) => list ?? [])) {
    if (!byReport.has(p.reportDate)) byReport.set(p.reportDate, p);
    if (dates.has(p.reportDate)) continue;
    const date = [...sec.releases, p.noticeDate].find((d) => d && isReportLag(p.reportDate, d, maxLag));
    if (date) dates.set(p.reportDate, date);
  }
  return Array.from(byReport.values())
    .flatMap((p) => {
      const date = sixKRelease(p.reportDate, dates, sec.sixKs) ?? dates.get(p.reportDate);
      return date ? [{ ...p, date }] : [];
    })
    .map((p) => ({
      date: p.date,
      reportDate: p.reportDate,
      label: normalizeReportLabel(p.label, market),
      revenue: p.revenue,
      revenueYoY: p.revenueYoY,
      netProfit: p.netProfit,
      netProfitYoY: p.netProfitYoY,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

const SEC_HEADERS = { 'User-Agent': 'Retic/1.0 (personal use)', Accept: 'application/json' };

/** SEC answers 403 now and then to automated clients; retry a couple of times. */
async function fetchSecJson(url: string): Promise<unknown> {
  let last = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 1200 * attempt));
    const res = await fetch(url, { headers: SEC_HEADERS, signal: AbortSignal.timeout(15000) });
    if (res.ok) return res.json();
    last = res.status;
    if (res.status !== 403 && res.status !== 429 && res.status < 500) break;
  }
  throw new Error(`SEC ${last}`);
}
let secTickers: Promise<Map<string, number>> | null = null;

function loadSecTickers(): Promise<Map<string, number>> {
  if (!secTickers) {
    secTickers = fetchSecJson('https://www.sec.gov/files/company_tickers.json')
      .then((raw: unknown) => {
        const j = raw as Record<string, { cik_str: number; ticker: string }>;
        const m = new Map<string, number>();
        for (const e of Object.values(j)) m.set(e.ticker.toUpperCase(), e.cik_str);
        return m;
      })
      .catch((err) => {
        secTickers = null;
        throw err;
      });
  }
  return secTickers;
}

/** A results 6-K comes with statements and slides; notices and monthly sales are far smaller. */
const MIN_RESULTS_6K_BYTES = 500_000;

/** Earnings release days from a company's SEC filings: 8-K item 2.02 (results), or a large 6-K. */
export function parseSecReports(json: unknown): SecReports {
  const out: SecReports = { releases: [], sixKs: [] };
  const f = (
    json as {
      filings?: {
        recent?: { form?: string[]; items?: string[]; filingDate?: string[]; reportDate?: string[]; size?: number[] };
      };
    }
  )?.filings?.recent;
  if (!f?.form || !f.filingDate) return out;
  for (let i = 0; i < f.form.length; i++) {
    const date = isoDate(f.filingDate[i]);
    const periodEnd = isoDate(f.reportDate?.[i]);
    if (!date) continue;
    if (f.form[i] === '8-K' && /(^|,)\s*2\.02\b/.test(f.items?.[i] ?? '')) out.releases.push(date);
    else if (f.form[i] === '6-K' && periodEnd && (f.size?.[i] ?? 0) >= MIN_RESULTS_6K_BYTES) out.sixKs.push({ date, periodEnd });
  }
  out.releases.sort();
  out.sixKs.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

export async function fetchSecReports(ticker: string): Promise<SecReports> {
  const cik = (await loadSecTickers()).get(ticker.toUpperCase().replace('.', '-'));
  if (!cik) return { releases: [], sixKs: [] };
  return parseSecReports(
    await fetchSecJson(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, '0')}.json`),
  );
}

const EMPTY: CorporateEvents = { currency: '', earnings: [], splits: [] };
const memo = new Map<string, { at: number; ttl: number; value: CorporateEvents }>();

/** 财报披露日、拆股 / 送转 / 合股、下次财报。Only A 股 / 港股 / 美股 stocks. */
export async function fetchCorporateEvents(
  instrument: Instrument,
  cache: FundamentalsCache,
  now = Date.now(),
): Promise<CorporateEvents> {
  if (instrument.market !== 'CN_A' && instrument.market !== 'HK' && instrument.market !== 'US') return EMPTY;
  const secucode = resolveInstrumentSecucode(instrument);
  if (!secucode) return EMPTY;
  const hit = memo.get(secucode);
  if (hit && now - hit.at < hit.ttl) return hit.value;

  let partial = false;
  const fundamentalsP = fetchCompanyFundamentals(instrument, { cache });
  const splitsP: Promise<SplitEvent[]> =
    instrument.market === 'CN_A'
      ? fetchDatacenterRows('RPT_SHAREBONUS_DET', secucode, 'EX_DIVIDEND_DATE', 60).then(parseCnBonusRows)
      : fetchSplits(instrument, secucode);
  const secP = instrument.market === 'US' ? fetchSecReports(secucode.split('.')[0]) : Promise.resolve(undefined);

  const [fRes, sRes, secRes] = await Promise.allSettled([fundamentalsP, splitsP, secP]);
  for (const [name, r] of [['fundamentals', fRes], ['splits', sRes], ['sec', secRes]] as const) {
    if (r.status === 'rejected') console.warn(`[events] ${secucode} ${name} failed:`, String(r.reason));
  }
  if (secRes.status === 'rejected') partial = true;
  const f = fRes.status === 'fulfilled' && !('unsupported' in fRes.value) ? (fRes.value as CompanyFundamentals) : null;
  if (!f || f.moduleErrors?.financials) partial = true;
  if (sRes.status === 'rejected') partial = true;

  const today = new Date(now).toISOString().slice(0, 10);
  const nextDate = f?.forecast?.nextReportDate;
  const value: CorporateEvents = {
    currency: f?.currency ?? '',
    earnings: f
      ? buildEarningsEvents(f, instrument.market, secRes.status === 'fulfilled' ? secRes.value : undefined)
      : [],
    splits: sRes.status === 'fulfilled' ? sRes.value : [],
    ...(nextDate && nextDate >= today
      ? { next: { date: nextDate, ...(f?.forecast?.nextReportName ? { label: f.forecast.nextReportName } : {}) } }
      : {}),
  };
  memo.set(secucode, { at: now, ttl: partial ? PARTIAL_TTL_MS : EVENTS_TTL_MS, value });
  return value;
}
