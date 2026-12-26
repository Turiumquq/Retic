import type { DividendRecord, FinancialPeriod, Instrument, SplitEvent } from '../../src/shared/types.js';
import { fetchEmJsonWithRetry } from './eastmoney.js';
import { fetchTencentDailyCloses } from './tencent.js';

/** Factor jump between two days that counts as a share-count change, not a dividend. */
const SPLIT_JUMP = 1.3;
const SPLITS_TTL_MS = 12 * 60 * 60 * 1000;

export function isoDate(raw: unknown): string | null {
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

/**
 * Counts every period's EPS in today's shares. A feed keeps a figure as it was last printed, so
 * after a split the older quarters stay in old shares until a later report repeats them. Which
 * splits a figure misses shows in the share count behind it (net profit / EPS), compared with
 * the next newer period. The newest is judged by its report date, or by the shares in issue.
 */
export function adjustEpsForSplits(
  periods: FinancialPeriod[],
  splits: readonly SplitEvent[],
  sharesInIssue?: number,
): FinancialPeriod[] {
  if (splits.length === 0) return periods;
  const newestFirst = [...splits].sort((a, b) => b.date.localeCompare(a.date));
  const out = [...periods];
  let shares = sharesInIssue;
  for (let i = out.length - 1; i >= 0; i--) {
    const p = out[i];
    if (!p.eps || !p.netProfit || p.netProfit / p.eps <= 0) continue;
    const count = p.netProfit / p.eps;
    const known = shares === undefined ? (p.noticeDate ?? p.reportDate) : p.reportDate;
    const factors = [1];
    for (const s of newestFirst) if (s.date > known) factors.push(factors[factors.length - 1] * s.ratio);
    const gap = (factor: number) => Math.abs(Math.log((count * factor) / shares!));
    const factor =
      shares === undefined ? factors[factors.length - 1] : factors.reduce((a, b) => (gap(b) < gap(a) ? b : a));
    if (factor !== 1) out[i] = { ...p, eps: p.eps / factor };
    // Rounding makes the count behind a tiny EPS meaningless.
    if (Math.abs(p.eps) >= 0.05) shares = count * factor;
  }
  return out;
}

/** Dividends stay as declared in the feeds; this counts them in today's shares. */
export function adjustDividendsForSplits(
  dividends: DividendRecord[],
  splits: readonly SplitEvent[],
): DividendRecord[] {
  return dividends.map((d) => {
    const factor = splits.reduce((product, s) => (s.date >= d.exDate ? product * s.ratio : product), 1);
    return d.perShare && factor !== 1 ? { ...d, perShare: d.perShare / factor } : d;
  });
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

async function loadSplits(instrument: Instrument, secucode: string): Promise<SplitEvent[]> {
  const secid = emSecid(instrument, secucode);
  if (!secid) return [];
  try {
    const [raw, hfq] = await Promise.all([fetchDailyCloses(secid, 0), fetchDailyCloses(secid, 2)]);
    return detectSplitsFromCloses(raw, hfq);
  } catch {
    const { raw, adj } = await fetchTencentSplitCloses(secid, instrument.market as 'HK' | 'US', Date.now());
    return detectSplitsFromCloses(raw, adj);
  }
}

const memo = new Map<string, { at: number; splits: Promise<SplitEvent[]> }>();

/** Splits of a 港股 / 美股, shared by the company panel and the chart marks. */
export function fetchSplits(instrument: Instrument, secucode: string): Promise<SplitEvent[]> {
  const hit = memo.get(secucode);
  if (hit && Date.now() - hit.at < SPLITS_TTL_MS) return hit.splits;
  const splits = loadSplits(instrument, secucode);
  memo.set(secucode, { at: Date.now(), splits });
  splits.catch(() => memo.delete(secucode));
  return splits;
}
