import type {
  CompanyFundamentals,
  CorporateEvents,
  EarningsEvent,
  FinancialPeriod,
  Instrument,
  SplitEvent,
} from '../../src/shared/types.js';
import { fetchEmJsonWithRetry } from './eastmoney.js';
import { fetchTencentDailyCloses } from './tencent.js';
import {
  type FundamentalsCache,
  fetchCompanyFundamentals,
  fetchDatacenterRows,
  fetchNasdaqJson,
  resolveInstrumentSecucode,
} from './fundamentals.js';

/** Factor jump between two days that counts as a share-count change, not a dividend. */
const SPLIT_JUMP = 1.3;
const EVENTS_TTL_MS = 12 * 60 * 60 * 1000;
/** Retry sooner when part of the data (e.g. K-line history) could not be fetched. */
const PARTIAL_TTL_MS = 10 * 60 * 1000;

function isoDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** Nearest simple fraction a/b (b ≤ 10) within 3%, else the value rounded. */
export function simplifyRatio(value: number): { num: number; den: number } {
  let best = { num: Math.round(value), den: 1, err: Infinity };
  for (let den = 1; den <= 10; den++) {
    const num = Math.round(value * den);
    if (num < 1) continue;
    const err = Math.abs(num / den - value) / value;
    if (err < best.err - 1e-9) best = { num, den, err };
    if (err < 0.005) break;
  }
  return best.err <= 0.03 ? { num: best.num, den: best.den } : { num: Math.round(value * 100) / 100, den: 1 };
}

export function describeSplit(ratio: number): { kind: 'split' | 'reverse'; text: string } {
  if (ratio >= 1) {
    const { num, den } = simplifyRatio(ratio);
    return { kind: 'split', text: `${den} 股拆为 ${num} 股` };
  }
  const { num, den } = simplifyRatio(1 / ratio);
  return { kind: 'reverse', text: `${num} 股合为 ${den} 股` };
}

/**
 * Finds splits / reverse splits from unadjusted vs 后复权 daily closes: the
 * adjustment factor (hfq / raw) multiplies by the share ratio on the ex-date,
 * while cash dividends move it only a little.
 */
export function detectSplitsFromCloses(
  raw: ReadonlyArray<{ date: string; close: number }>,
  adjusted: ReadonlyArray<{ date: string; close: number }>,
): SplitEvent[] {
  const adj = new Map(adjusted.map((b) => [b.date, b.close]));
  const out: SplitEvent[] = [];
  let prev: number | null = null;
  for (const b of raw) {
    const a = adj.get(b.date);
    if (!(b.close > 0) || !(a !== undefined && a > 0)) continue;
    const factor = a / b.close;
    if (prev !== null) {
      const jump = factor / prev;
      if (jump >= SPLIT_JUMP || jump <= 1 / SPLIT_JUMP) {
        const { kind, text } = describeSplit(jump);
        out.push({ date: b.date, kind, ratio: jump, text });
      }
    }
    prev = factor;
  }
  return out;
}

/** A 股 送转 from the dividend table: BONUS_IT_RATIO = 送 + 转 shares per 10. */
export function parseCnBonusRows(rows: Array<Record<string, unknown>>): SplitEvent[] {
  const out: SplitEvent[] = [];
  for (const row of rows) {
    const per10 = Number(row.BONUS_IT_RATIO);
    const date = isoDate(row.EX_DIVIDEND_DATE);
    if (!date || !Number.isFinite(per10) || per10 <= 0) continue;
    const text = typeof row.IMPL_PLAN_PROFILE === 'string' ? row.IMPL_PLAN_PROFILE.trim() : '';
    out.push({ date, kind: 'bonus', ratio: 1 + per10 / 10, text: text || `10 送转 ${per10}` });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

const MONTHS: Record<string, string> = {
  Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06',
  Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12',
};

/** Nasdaq earnings-surprise rows → fiscal quarter end month (`YYYY-MM`) → report date. */
export function parseNasdaqReportedDates(json: unknown): Map<string, string> {
  const map = new Map<string, string>();
  const rows = (json as { data?: { earningsSurpriseTable?: { rows?: unknown[] } } } | null)?.data
    ?.earningsSurpriseTable?.rows;
  if (!Array.isArray(rows)) return map;
  for (const r of rows as Array<Record<string, unknown>>) {
    const q = typeof r.fiscalQtrEnd === 'string' ? r.fiscalQtrEnd.match(/^([A-Za-z]{3})\s+(\d{4})$/) : null;
    const d = typeof r.dateReported === 'string' ? r.dateReported.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/) : null;
    if (!q || !d || !MONTHS[q[1]]) continue;
    map.set(`${q[2]}-${MONTHS[q[1]]}`, `${d[3]}-${d[1].padStart(2, '0')}-${d[2].padStart(2, '0')}`);
  }
  return map;
}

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

/**
 * Restated rows carry the date of a later filing; a real first disclosure
 * comes within ~4 months after the period ends.
 */
function isPlausibleDisclosure(reportDate: string, date: string | undefined): date is string {
  if (!date) return false;
  const days = (Date.parse(date) - Date.parse(reportDate)) / 86_400_000;
  return days > 0 && days <= 125;
}

/**
 * One earnings event per report period that has a disclosure date. A 股 shows
 * cumulative figures (the way reports are published); 美股 single quarters.
 */
export function buildEarningsEvents(
  f: Pick<CompanyFundamentals, 'periods' | 'cumulativePeriods' | 'annualPeriods'>,
  market: Instrument['market'],
  reported: Map<string, string> = new Map(),
  releaseDates: readonly string[] = [],
): EarningsEvent[] {
  const sortedReleases = [...releaseDates].sort();
  const firstRelease = (reportDate: string) =>
    sortedReleases.find((d) => isPlausibleDisclosure(reportDate, d));
  const order: Array<FinancialPeriod[] | undefined> =
    market === 'CN_A' ? [f.cumulativePeriods, f.annualPeriods, f.periods] : [f.periods, f.annualPeriods, f.cumulativePeriods];
  const byReport = new Map<string, FinancialPeriod>();
  for (const list of order) {
    if (!list) continue;
    for (const p of list) {
      if (byReport.has(p.reportDate)) continue;
      const date = [firstRelease(p.reportDate), reported.get(p.reportDate.slice(0, 7)), p.noticeDate].find((d) =>
        isPlausibleDisclosure(p.reportDate, d),
      );
      if (!date) continue;
      byReport.set(p.reportDate, { ...p, noticeDate: date });
    }
  }
  return Array.from(byReport.values())
    .map((p) => ({
      date: p.noticeDate as string,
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

/** SEC 8-K item 2.02 (results of operations) filing dates: the actual earnings release days. */
export function parseSecEarningsReleases(json: unknown): string[] {
  const f = (json as { filings?: { recent?: { form?: string[]; items?: string[]; filingDate?: string[] } } })
    ?.filings?.recent;
  if (!f?.form || !f.items || !f.filingDate) return [];
  const out: string[] = [];
  for (let i = 0; i < f.form.length; i++) {
    if (f.form[i] === '8-K' && /(^|,)\s*2\.02\b/.test(f.items[i] ?? '') && isoDate(f.filingDate[i])) out.push(f.filingDate[i]);
  }
  return out.sort();
}

export async function fetchSecEarningsReleases(ticker: string): Promise<string[]> {
  const cik = (await loadSecTickers()).get(ticker.toUpperCase().replace('.', '-'));
  if (!cik) return [];
  return parseSecEarningsReleases(
    await fetchSecJson(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, '0')}.json`),
  );
}

function emSecid(instrument: Instrument, secucode: string): string | null {
  if (instrument.secid && /^(105|106|107|116)\./.test(instrument.secid)) return instrument.secid;
  const [code, suffix] = secucode.split('.');
  if (instrument.market === 'HK') return `116.${code}`;
  if (instrument.market === 'US') return `${suffix === 'N' ? '106' : suffix === 'A' ? '107' : '105'}.${code.toUpperCase()}`;
  return null;
}

async function fetchDailyCloses(secid: string, fqt: 0 | 2): Promise<Array<{ date: string; close: number }>> {
  const url =
    `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${encodeURIComponent(secid)}` +
    `&fields1=f1&fields2=f51,f53&klt=101&fqt=${fqt}&beg=0&end=20500101`;
  const json = await fetchEmJsonWithRetry<{ data?: { klines?: string[] } }>(url, 15000);
  const lines = json?.data?.klines;
  if (!Array.isArray(lines)) throw new Error('no klines');
  return lines
    .map((l) => l.split(','))
    .map(([date, close]) => ({ date, close: Number(close) }))
    .filter((b) => /^\d{4}-\d{2}-\d{2}$/.test(b.date) && Number.isFinite(b.close));
}

function mergeDailyCloses(
  chunks: Array<Array<{ date: string; close: number }>>,
): Array<{ date: string; close: number }> {
  const byDate = new Map<string, number>();
  for (const chunk of chunks) {
    for (const row of chunk) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(row.date) && Number.isFinite(row.close) && row.close > 0) {
        byDate.set(row.date, row.close);
      }
    }
  }
  return Array.from(byDate.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, close]) => ({ date, close }));
}

/**
 * Fallback split detection via Tencent daily bars when Eastmoney `push2his` is
 * unavailable. Fetches ~9 years in 3 overlapping windows (latest + 2 historical).
 * Both `qfq / raw` (US) and `hfq / raw` (HK) jump by the exact split ratio on ex-date.
 */
async function fetchTencentSplitCloses(
  secid: string,
  market: 'HK' | 'US',
  nowMs: number,
): Promise<{ raw: Array<{ date: string; close: number }>; adj: Array<{ date: string; close: number }> }> {
  const adjKind = market === 'HK' ? 'hfq' : 'qfq';
  const curYear = new Date(nowMs).getUTCFullYear();
  // Each 2-year window holds ~505 trading days (< Tencent's 640-bar cap), so
  // windows tile continuously back ~8 years with zero gaps between ex-dates.
  const ranges: Array<{ start?: string; end?: string }> = [
    {},
    { start: `${curYear - 4}-01-01`, end: `${curYear - 2}-01-15` },
    { start: `${curYear - 6}-01-01`, end: `${curYear - 4}-01-15` },
    { start: `${curYear - 8}-01-01`, end: `${curYear - 6}-01-15` },
  ];

  const [rawChunks, adjChunks] = await Promise.all([
    Promise.all(ranges.map((r) => fetchTencentDailyCloses(secid, market, '', r).catch(() => []))),
    Promise.all(ranges.map((r) => fetchTencentDailyCloses(secid, market, adjKind, r).catch(() => []))),
  ]);

  const raw = mergeDailyCloses(rawChunks);
  const adj = mergeDailyCloses(adjChunks);
  if (raw.length === 0 || adj.length === 0) {
    throw new Error('Tencent daily closes unavailable for split detection');
  }
  return { raw, adj };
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
      : (async () => {
          const secid = emSecid(instrument, secucode);
          if (!secid) return [];
          try {
            const [raw, hfq] = await Promise.all([fetchDailyCloses(secid, 0), fetchDailyCloses(secid, 2)]);
            return detectSplitsFromCloses(raw, hfq);
          } catch {
            const { raw, adj } = await fetchTencentSplitCloses(secid, instrument.market as 'HK' | 'US', now);
            return detectSplitsFromCloses(raw, adj);
          }
        })();
  const reportedP: Promise<Map<string, string>> =
    instrument.market === 'US'
      ? fetchNasdaqJson(
          `https://api.nasdaq.com/api/company/${encodeURIComponent(secucode.split('.')[0])}/earnings-surprise`,
        ).then(parseNasdaqReportedDates)
      : Promise.resolve(new Map());

  const releasesP: Promise<string[]> =
    instrument.market === 'US' ? fetchSecEarningsReleases(secucode.split('.')[0]) : Promise.resolve([]);

  const [fRes, sRes, rRes, relRes] = await Promise.allSettled([fundamentalsP, splitsP, reportedP, releasesP]);
  for (const [name, r] of [['fundamentals', fRes], ['splits', sRes], ['nasdaq', rRes], ['sec', relRes]] as const) {
    if (r.status === 'rejected') console.warn(`[events] ${secucode} ${name} failed:`, String(r.reason));
  }
  if (relRes.status === 'rejected') partial = true;
  const f = fRes.status === 'fulfilled' && !('unsupported' in fRes.value) ? (fRes.value as CompanyFundamentals) : null;
  if (!f || f.moduleErrors?.financials) partial = true;
  if (sRes.status === 'rejected') partial = true;

  const today = new Date(now).toISOString().slice(0, 10);
  const nextDate = f?.forecast?.nextReportDate;
  const value: CorporateEvents = {
    currency: f?.currency ?? '',
    earnings: f
      ? buildEarningsEvents(
          f,
          instrument.market,
          rRes.status === 'fulfilled' ? rRes.value : new Map(),
          relRes.status === 'fulfilled' ? relRes.value : [],
        )
      : [],
    splits: sRes.status === 'fulfilled' ? sRes.value : [],
    ...(nextDate && nextDate >= today
      ? { next: { date: nextDate, ...(f?.forecast?.nextReportName ? { label: f.forecast.nextReportName } : {}) } }
      : {}),
  };
  memo.set(secucode, { at: now, ttl: partial ? PARTIAL_TTL_MS : EVENTS_TTL_MS, value });
  return value;
}
