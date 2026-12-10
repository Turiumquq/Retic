import type {
  Candle,
  Instrument,
  MarketCategory,
  OrderBookLevel,
  OrderBookSnapshot,
  Quote,
  Timeframe,
} from '../../src/shared/types.js';
import { aggregateTo4h, parseEastmoneyTimestamp, toFiniteNumber } from './eastmoney.js';
import { fetchSinaCnMinuteTurnover } from './sina.js';

const QQ_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
  Referer: 'https://gu.qq.com/',
};

const MT5_US_EXCHANGE_SUFFIX_RE = /\.(NAS|NYS|ARC|BAT|AMX)$/i;

export function secidToTencentCode(secid: string, market?: MarketCategory): string | null {
  const s = secid.trim();
  const dot = s.indexOf('.');
  if (dot <= 0) {
    if (market === 'US' && s) {
      const clean = s.replace(/^mt5:/i, '');
      return clean ? `us${clean}` : null;
    }
    return null;
  }
  const mkt = s.slice(0, dot);
  const sym = s.slice(dot + 1);
  if (!sym) return null;

  if (mkt === '1') return `sh${sym}`;
  if (mkt === '0') return `sz${sym}`;
  if (mkt === '116') return `hk${sym.padStart(5, '0')}`;
  if (mkt === '119') return `wh${sym.toUpperCase()}`;
  if (mkt === '105' || mkt === '106' || mkt === '107') {
    return `us${sym}`;
  }
  if (market === 'US') {
    const clean = s.replace(/^mt5:/i, '').replace(MT5_US_EXCHANGE_SUFFIX_RE, '');
    return clean ? `us${clean}` : null;
  }
  if (mkt === '100') {
    const upper = sym.toUpperCase();
    if (upper === 'HSI') return 'hkHSI';
    if (upper === 'NDX') return 'us.NDX';
    if (upper === 'IXIC') return 'us.IXIC';
    if (upper === 'SPX') return 'us.INX';
    if (upper === 'DJIA') return 'us.DJI';
  }
  return null;
}

export function parseTencentTimestamp(raw: string): number {
  const s = raw.trim();
  if (/^\d{12}$/.test(s)) {
    // YYYYMMDDHHmm (Tencent minute kline)
    const y = s.slice(0, 4);
    const m = s.slice(4, 6);
    const d = s.slice(6, 8);
    const hh = s.slice(8, 10);
    const mm = s.slice(10, 12);
    return Date.parse(`${y}-${m}-${d}T${hh}:${mm}:00+08:00`);
  }
  return parseEastmoneyTimestamp(s);
}

/**
 * Tencent kline row format:
 * [date, open, close, high, low, volume, ...] (O-C-H-L order!)
 */
/**
 * Tencent kline row: [date, open, close, high, low, volume, …]. Adjusted HK daily+
 * rows and A-share `newfqkline` rows add [{…}, turnover rate %, turnover in 10k];
 * pass `withTurnover` to read it. US rows and A-share minute rows carry none.
 */
export function parseTencentKlineRow(row: unknown[], withTurnover = false): Candle | null {
  if (!Array.isArray(row) || row.length < 6) return null;
  const timestamp = parseTencentTimestamp(String(row[0] ?? ''));
  const open = Number(row[1]);
  const close = Number(row[2]);
  const high = Number(row[3]);
  const low = Number(row[4]);
  const volume = toFiniteNumber(row[5], 0);

  if (
    !Number.isFinite(timestamp) ||
    !Number.isFinite(open) ||
    !Number.isFinite(close) ||
    !Number.isFinite(high) ||
    !Number.isFinite(low)
  ) {
    return null;
  }

  if (withTurnover && row.length >= 9) {
    const amount = toFiniteNumber(row[8], 0);
    if (amount > 0) return { timestamp, open, high, low, close, volume, turnover: amount * 10_000 };
  }
  return { timestamp, open, high, low, close, volume };
}

function extractTencentKlineArray(
  node: Record<string, unknown> | undefined,
  preferredKeys: string[],
): unknown[][] {
  if (!node || typeof node !== 'object') return [];
  for (const key of preferredKeys) {
    const val = node[key];
    if (Array.isArray(val) && val.length > 0) return val as unknown[][];
  }
  for (const val of Object.values(node)) {
    if (Array.isArray(val) && val.length > 0 && Array.isArray(val[0])) {
      return val as unknown[][];
    }
  }
  return [];
}

export interface TencentMinuteDay {
  date?: string;
  data?: string[];
}

function timeframeToMinutes(timeframe: Timeframe): number {
  switch (timeframe) {
    case '1m':
      return 1;
    case '5m':
      return 5;
    case '15m':
      return 15;
    case '30m':
      return 30;
    case '1h':
      return 60;
    case '4h':
      return 240;
    default:
      return 1;
  }
}

export function parseTencent5DayMinutePayload(
  days: TencentMinuteDay[],
  timeframe: Timeframe,
): Candle[] {
  if (!Array.isArray(days) || days.length === 0) return [];

  const sortedDays = [...days]
    .filter((d) => typeof d?.date === 'string' && /^\d{8}$/.test(d.date.trim()) && Array.isArray(d.data))
    .sort((a, b) => a.date!.trim().localeCompare(b.date!.trim()));

  const bars1m: Candle[] = [];
  for (const day of sortedDays) {
    const dateStr = day.date!.trim();
    const yyyy = dateStr.slice(0, 4);
    const mm = dateStr.slice(4, 6);
    const dd = dateStr.slice(6, 8);

    let prevCumVol = 0;
    let prevCumAmt = 0;
    let prevPrice: number | null = null;

    for (const rawLine of day.data ?? []) {
      const parts = String(rawLine).trim().split(/\s+/);
      if (parts.length < 2) continue;
      const hhmm = parts[0];
      if (!/^\d{4}$/.test(hhmm)) continue;

      const price = Number(parts[1]);
      if (!Number.isFinite(price) || price <= 0) continue;

      const timestamp = Date.parse(
        `${yyyy}-${mm}-${dd}T${hhmm.slice(0, 2)}:${hhmm.slice(2, 4)}:00+08:00`,
      );
      if (!Number.isFinite(timestamp)) continue;

      const cumVol = parts[2] !== undefined ? toFiniteNumber(parts[2], prevCumVol) : prevCumVol;
      const cumAmt = parts[3] !== undefined ? toFiniteNumber(parts[3], prevCumAmt) : prevCumAmt;
      const barVol = Math.max(0, cumVol - prevCumVol);
      const barAmt = Math.max(0, cumAmt - prevCumAmt);
      prevCumVol = cumVol;
      prevCumAmt = cumAmt;

      const open = prevPrice ?? price;
      const close = price;
      prevPrice = price;

      bars1m.push({
        timestamp,
        open,
        high: Math.max(open, close),
        low: Math.min(open, close),
        close,
        volume: barVol,
        turnover: barAmt,
      });
    }
  }

  const dedup1m = new Map<number, Candle>();
  for (const bar of bars1m) {
    dedup1m.set(bar.timestamp, bar);
  }
  const ordered1m = Array.from(dedup1m.values()).sort((a, b) => a.timestamp - b.timestamp);

  if (timeframe === '1m') return ordered1m;

  const mins = timeframeToMinutes(timeframe);
  const bucketMs = mins * 60 * 1000;
  const aggregated: Candle[] = [];
  let current: Candle | null = null;
  let currentBucket = -1;

  for (const bar of ordered1m) {
    const offsetTs = bar.timestamp + 8 * 60 * 60 * 1000;
    const bucket = Math.floor(offsetTs / bucketMs);
    if (!current || bucket !== currentBucket) {
      if (current) aggregated.push(current);
      currentBucket = bucket;
      current = { ...bar };
    } else {
      current.high = Math.max(current.high, bar.high);
      current.low = Math.min(current.low, bar.low);
      current.close = bar.close;
      current.volume += bar.volume;
      current.turnover = (current.turnover ?? 0) + (bar.turnover ?? 0);
    }
  }
  if (current) aggregated.push(current);
  return aggregated;
}

export async function fetchTencentKlines(
  secid: string,
  timeframe: Timeframe,
  limit = 320,
  fqt: 0 | 1 | 2 = 1,
  market?: MarketCategory,
  endTime?: number,
): Promise<Candle[]> {
  const code = secidToTencentCode(secid, market);
  if (!code) return [];

  const isIntraday = ['1m', '5m', '15m', '30m', '1h', '4h'].includes(timeframe);
  if (isIntraday) {
    if (code.startsWith('sh') || code.startsWith('sz')) {
      const mins =
        timeframe === '1m'
          ? 1
          : timeframe === '5m'
            ? 5
            : timeframe === '15m'
              ? 15
              : timeframe === '30m'
                ? 30
                : 60;
      const reqCount =
        timeframe === '4h' ? Math.min(Math.max(limit * 4 + 8, 24), 640) : Math.min(endTime ? 640 : limit, 640);
      // mkline rows carry no turnover; Sina's matching minute bars do.
      const turnoverTask = fetchSinaCnMinuteTurnover(code, mins, reqCount).catch(() => null);
      const url = `https://ifzq.gtimg.cn/appstock/app/kline/mkline?param=${encodeURIComponent(code)},m${mins},,${reqCount}`;
      const res = await fetch(url, { headers: QQ_HEADERS, signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`Tencent mkline HTTP ${res.status}`);
      const json = (await res.json()) as { data?: Record<string, Record<string, unknown>> };
      const rows = extractTencentKlineArray(json?.data?.[code], [`m${mins}`]);
      let candles = rows.map((row) => parseTencentKlineRow(row)).filter((c): c is Candle => c !== null);
      candles.sort((a, b) => a.timestamp - b.timestamp);
      const turnover = await turnoverTask;
      if (turnover && turnover.size > 0) {
        candles = candles.map((c) => {
          const amount = turnover.get(c.timestamp);
          return amount ? { ...c, turnover: amount } : c;
        });
      }
      if (timeframe === '4h') candles = aggregateTo4h(candles);
      // mkline has no adjustment parameter and always returns 不复权 prices.
      if (fqt === 2) {
        const factor = await getTencentHfqFactor(code);
        if (factor === null) throw new Error('Tencent hfq factor unavailable');
        candles = scaleCandlesByFactor(candles, factor);
      }
      const filtered = endTime ? candles.filter((c) => c.timestamp < endTime) : candles;
      return filtered.slice(-limit);
    }

    if (code.startsWith('hk')) {
      const url = `https://web.ifzq.gtimg.cn/appstock/app/day/query?code=${encodeURIComponent(code)}`;
      const res = await fetch(url, { headers: QQ_HEADERS, signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`Tencent HK day/query HTTP ${res.status}`);
      const json = (await res.json()) as {
        data?: Record<string, { data?: TencentMinuteDay[] }>;
      };
      const candles = parseTencent5DayMinutePayload(json?.data?.[code]?.data ?? [], timeframe);
      const filtered = endTime ? candles.filter((c) => c.timestamp < endTime) : candles;
      return filtered.slice(-limit);
    }

    return [];
  }

  const period = timeframe === '1w' ? 'week' : timeframe === '1M' ? 'month' : 'day';
  const adj = fqt === 1 ? 'qfq' : fqt === 2 ? 'hfq' : '';
  const clampedLimit = Math.min(endTime ? limit + 2 : limit, 640);
  const dateRange: TencentDateRange | undefined = endTime
    ? { end: new Date(endTime + 8 * 60 * 60 * 1000).toISOString().slice(0, 10) }
    : undefined;

  let sorted = await fetchTencentFqBars(code, period, adj, clampedLimit, secid, dateRange);
  if (!endTime && fqt === 2 && isTencentCnCode(code) && sorted.length >= 2) {
    try {
      const raw = await fetchTencentFqBars(code, period, '', 3, secid);
      sorted = repairTencentHfqTail(sorted, raw);
    } catch {
      // keep Tencent's own tail if the unadjusted probe fails
    }
  }
  const filtered = endTime ? sorted.filter((c) => c.timestamp < endTime) : sorted;
  return filtered.slice(-limit);
}

function isTencentCnCode(code: string): boolean {
  return code.startsWith('sh') || code.startsWith('sz');
}

export type TencentAdj = '' | 'qfq' | 'hfq';

export interface TencentDateRange {
  start?: string;
  end?: string;
}

/**
 * Resolves Tencent `usfqkline` / `kline` candidate symbols for a US code,
 * putting the exchange implied by Eastmoney's market prefix (`105` NASDAQ → `.OQ`,
 * `106` NYSE → `.N`, `107` AMEX → `.AM`) first so wrong-exchange 1-bar stubs
 * are never preferred over the real listing.
 */
export function tencentUsSymbolCandidates(code: string, secid?: string): string[] {
  if (!code.startsWith('us') || code.includes('.')) return [code];
  const raw = (secid ?? '').trim();
  const dot = raw.indexOf('.');
  const mkt = dot > 0 ? raw.slice(0, dot) : '';
  let preferred: '.OQ' | '.N' | '.AM' | null = null;
  if (mkt === '105' || /\.NAS$/i.test(raw)) preferred = '.OQ';
  else if (mkt === '106' || /\.NYS$/i.test(raw)) preferred = '.N';
  else if (mkt === '107' || /\.(AMX|ARC|BAT)$/i.test(raw)) preferred = '.AM';

  const suffixes: Array<'.OQ' | '.N' | '.AM'> = ['.OQ', '.N', '.AM'];
  const ordered = preferred
    ? [preferred, ...suffixes.filter((s) => s !== preferred)]
    : suffixes;
  return [...ordered.map((s) => `${code}${s}`), code];
}

const TENCENT_KLINE_HOSTS = ['https://ifzq.gtimg.cn', 'https://web.ifzq.gtimg.cn'] as const;

async function fetchTencentFqBars(
  code: string,
  period: 'day' | 'week' | 'month',
  adj: TencentAdj,
  limit: number,
  secid?: string,
  dateRange?: TencentDateRange,
): Promise<Candle[]> {
  // Unadjusted (`adj === ''`) bars are served cleanly by `kline/kline` across
  // A 股 / 港股 / 美股, avoiding both empty `hkfqkline`/`usfqkline` responses
  // and WAF blocks on `fqkline/get`.
  const useRawKlineEndpoint = adj === '';
  const endpointPath = useRawKlineEndpoint
    ? '/appstock/app/kline/kline'
    : code.startsWith('hk')
      ? '/appstock/app/hkfqkline/get'
      : code.startsWith('us')
        ? '/appstock/app/usfqkline/get'
        : '/appstock/app/fqkline/get';

  const candidates = tencentUsSymbolCandidates(code, secid);
  const start = dateRange?.start ?? '';
  const end = dateRange?.end ?? '';
  let best: Candle[] = [];

  // A 股: `newfqkline` serves raw / qfq / hfq rows with turnover; the older
  // endpoints stay as a fallback.
  const isCn = isTencentCnCode(code);
  const endpoints = [
    ...(isCn ? [{ path: '/appstock/app/newfqkline/get', withAdj: true }] : []),
    { path: endpointPath, withAdj: !useRawKlineEndpoint },
  ];

  for (const sym of candidates) {
    let rows: unknown[][] = [];
    // `web.ifzq.gtimg.cn` occasionally triggers Tencent WAF HTTP 501 while
    // `ifzq.gtimg.cn` serves cleanly; fall back between the two hosts.
    for (const { path: epPath, withAdj } of endpoints) {
      const param = withAdj
        ? `${encodeURIComponent(sym)},${period},${start},${end},${limit},${adj}`
        : `${encodeURIComponent(sym)},${period},${start},${end},${limit}`;
      for (const host of TENCENT_KLINE_HOSTS) {
        const url = `${host}${epPath}?param=${param}`;
        let res: Response;
        try {
          res = await fetch(url, { headers: QQ_HEADERS, signal: AbortSignal.timeout(8000) });
        } catch {
          continue;
        }
        if (!res.ok) continue;
        let json: { data?: Record<string, Record<string, unknown>> };
        try {
          json = (await res.json()) as { data?: Record<string, Record<string, unknown>> };
        } catch {
          continue;
        }
        rows = extractTencentKlineArray(json?.data?.[sym], [
          `${adj}${period}`,
          period,
          `qfq${period}`,
        ]);
        if (rows.length > 0) break;
      }
      if (rows.length > 0) break;
    }
    if (rows.length === 0) continue;

    const dedup = new Map<number, Candle>();
    for (const row of rows) {
      const c = parseTencentKlineRow(row, code.startsWith('hk') || isCn);
      if (c) dedup.set(c.timestamp, c);
    }
    const parsed = Array.from(dedup.values()).sort((a, b) => a.timestamp - b.timestamp);
    if (parsed.length > best.length) {
      best = parsed;
    }
    // Tencent returns a 1-bar stub for wrong US exchange suffixes (e.g. usTSM.OQ);
    // keep probing remaining suffixes unless we got a real multi-bar series.
    if (parsed.length > 1 || limit <= 1 || candidates.length === 1) {
      return parsed;
    }
  }

  return best;
}

/**
 * Fetches daily closes (`YYYY-MM-DD`, close) from Tencent for split detection
 * when Eastmoney's `push2his` endpoint is unreachable.
 */
export async function fetchTencentDailyCloses(
  secid: string,
  market: MarketCategory,
  adj: TencentAdj,
  dateRange?: TencentDateRange,
): Promise<Array<{ date: string; close: number }>> {
  const code = secidToTencentCode(secid, market);
  if (!code) return [];
  const candles = await fetchTencentFqBars(code, 'day', adj, 640, secid, dateRange);
  return candles.map((c) => ({
    date: new Date(c.timestamp + 8 * 60 * 60 * 1000).toISOString().slice(0, 10),
    close: c.close,
  }));
}

/** Deviation above which Tencent's own 后复权 tail bar is treated as broken. */
const HFQ_TAIL_TOLERANCE = 0.03;

function scaleCandle(c: Candle, factor: number): Candle {
  const round = (v: number) => Math.round(v * factor * 1000) / 1000;
  return { ...c, open: round(c.open), high: round(c.high), low: round(c.low), close: round(c.close) };
}

/**
 * Tencent's 后复权 series often ships the in-progress bar unadjusted or with a
 * stale factor (e.g. 宁德时代 428 → 218). Rebuild that bar from the unadjusted
 * series and the factor of the last completed bar. Small gaps are left alone,
 * so a genuine ex-dividend day with a correct Tencent bar is not rewritten.
 */
export function repairTencentHfqTail(hfq: Candle[], raw: Candle[]): Candle[] {
  if (hfq.length < 2 || raw.length < 2) return hfq;
  const rawByTs = new Map(raw.map((c) => [c.timestamp, c]));
  const last = hfq[hfq.length - 1];
  const prev = hfq[hfq.length - 2];
  const rawLast = rawByTs.get(last.timestamp);
  const rawPrev = rawByTs.get(prev.timestamp);
  if (!rawLast || !rawPrev || !(rawPrev.close > 0) || !(rawLast.close > 0)) return hfq;

  const factor = prev.close / rawPrev.close;
  const expectedClose = rawLast.close * factor;
  if (Math.abs(last.close / expectedClose - 1) <= HFQ_TAIL_TOLERANCE) return hfq;

  return [...hfq.slice(0, -1), { ...scaleCandle(rawLast, factor), volume: last.volume }];
}

const HFQ_FACTOR_TTL_MS = 10 * 60_000;
const hfqFactorCache = new Map<string, { factor: number; at: number }>();

/** 后复权 / 不复权 ratio of the last completed daily bar. */
async function getTencentHfqFactor(code: string): Promise<number | null> {
  const hit = hfqFactorCache.get(code);
  if (hit && Date.now() - hit.at < HFQ_FACTOR_TTL_MS) return hit.factor;
  const [hfq, raw] = await Promise.all([
    fetchTencentFqBars(code, 'day', 'hfq', 4),
    fetchTencentFqBars(code, 'day', '', 4),
  ]);
  const factor = hfqFactorFromDaily(hfq, raw);
  if (factor !== null) hfqFactorCache.set(code, { factor, at: Date.now() });
  return factor;
}

/** Uses the second-to-last aligned bar: today's bar may itself be broken. */
export function hfqFactorFromDaily(hfq: Candle[], raw: Candle[]): number | null {
  const rawByTs = new Map(raw.map((c) => [c.timestamp, c]));
  const aligned = hfq.filter((c) => (rawByTs.get(c.timestamp)?.close ?? 0) > 0);
  const ref = aligned.length >= 2 ? aligned[aligned.length - 2] : aligned[0];
  if (!ref || !(ref.close > 0)) return null;
  return ref.close / rawByTs.get(ref.timestamp)!.close;
}

export function scaleCandlesByFactor(candles: Candle[], factor: number): Candle[] {
  return candles.map((c) => scaleCandle(c, factor));
}

export function parseTencentQuotePayload(
  rawText: string,
  codeToInstrument: Map<string, Instrument>,
): Record<string, Quote> {
  const quotes: Record<string, Quote> = {};
  const lines = rawText.split(/;\s*\r?\n?/);
  for (const line of lines) {
    const m = line.match(/^v_([^=]+)="([^"]*)"/);
    if (!m) continue;
    const code = m[1];
    const parts = m[2].split('~');
    const inst = codeToInstrument.get(code);
    if (!inst) continue;

    // Tencent Forex format (v_whEURUSD): ~22 fields
    if (code.startsWith('wh') && parts.length >= 14) {
      const price = toFiniteNumber(parts[3], 0);
      const prevClose = toFiniteNumber(parts[6], price);
      const open = toFiniteNumber(parts[7], price);
      const high = toFiniteNumber(parts[8], price);
      const low = toFiniteNumber(parts[9], price);
      const change = toFiniteNumber(parts[12], price - prevClose);
      const changePercent = toFiniteNumber(
        parts[13],
        prevClose > 0 ? ((price - prevClose) / prevClose) * 100 : 0,
      );
      if (price <= 0) continue;
      quotes[inst.id] = {
        id: inst.id,
        symbol: inst.symbol,
        name: inst.name,
        price,
        prevClose,
        change,
        changePercent,
        high,
        low,
        open,
        volume: 0,
        updatedAt: Date.now(),
      };
      continue;
    }

    if (parts.length < 35) continue;

    const price = toFiniteNumber(parts[3], 0);
    const prevClose = toFiniteNumber(parts[4], price);
    const open = toFiniteNumber(parts[5], price);
    const volume = toFiniteNumber(parts[6], 0);
    const change = toFiniteNumber(parts[31], price - prevClose);
    const changePercent = toFiniteNumber(
      parts[32],
      prevClose > 0 ? ((price - prevClose) / prevClose) * 100 : 0,
    );
    const high = toFiniteNumber(parts[33], price);
    const low = toFiniteNumber(parts[34], price);

    if (price <= 0) continue;

    quotes[inst.id] = {
      id: inst.id,
      symbol: inst.symbol,
      name: inst.name,
      price,
      prevClose,
      change,
      changePercent,
      high,
      low,
      open,
      volume,
      updatedAt: Date.now(),
    };
  }
  return quotes;
}

export async function fetchTencentQuotes(
  instruments: Instrument[],
): Promise<Record<string, Quote>> {
  const codeToInst = new Map<string, Instrument>();
  const codeToAliases = new Map<string, Instrument[]>();
  for (const inst of instruments) {
    const code = secidToTencentCode(inst.secid || inst.id, inst.market);
    if (!code) continue;
    const primary = codeToInst.get(code);
    if (!primary) {
      codeToInst.set(code, inst);
    } else if (primary.id !== inst.id) {
      const list = codeToAliases.get(code) ?? [];
      list.push(inst);
      codeToAliases.set(code, list);
    }
  }
  if (codeToInst.size === 0) return {};

  const codes = Array.from(codeToInst.keys());
  const url = `https://qt.gtimg.cn/q=${codes.map((c) => encodeURIComponent(c)).join(',')}`;
  const res = await fetch(url, { headers: QQ_HEADERS, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Tencent quote HTTP ${res.status}`);
  const buf = await res.arrayBuffer();
  const text = new TextDecoder('gbk').decode(buf);
  const quotes = parseTencentQuotePayload(text, codeToInst);
  for (const [code, aliases] of codeToAliases.entries()) {
    const primary = codeToInst.get(code);
    const baseQuote = primary ? quotes[primary.id] : undefined;
    if (!baseQuote) continue;
    for (const alias of aliases) {
      quotes[alias.id] = { ...baseQuote, id: alias.id, symbol: alias.symbol, name: alias.name };
    }
  }
  return quotes;
}

export function parseTencentOrderBookPayload(
  rawText: string,
  code: string,
  inst: Instrument,
): OrderBookSnapshot | null {
  const lines = rawText.split(/;\s*\r?\n?/);
  for (const line of lines) {
    const m = line.match(/^v_([^=]+)="([^"]*)"/);
    if (!m || m[1] !== code || !m[2]) continue;
    const parts = m[2].split('~');
    if (parts.length < 28) continue;

    const lastPrice = toFiniteNumber(parts[3], 0);
    const prevClose = toFiniteNumber(parts[4], lastPrice);
    const outerVolume = inst.market === 'CN_A' ? toFiniteNumber(parts[7], 0) : undefined;
    const innerVolume = inst.market === 'CN_A' ? toFiniteNumber(parts[8], 0) : undefined;

    const bids: OrderBookLevel[] = [];
    const asks: OrderBookLevel[] = [];

    for (let i = 0; i < 5; i++) {
      const bidPrice = toFiniteNumber(parts[9 + i * 2], 0);
      const bidVol = toFiniteNumber(parts[10 + i * 2], 0);
      if (bidPrice > 0 && (i === 0 || bidVol > 0)) {
        bids.push({ price: bidPrice, volume: bidVol });
      }

      const askPrice = toFiniteNumber(parts[19 + i * 2], 0);
      const askVol = toFiniteNumber(parts[20 + i * 2], 0);
      if (askPrice > 0 && (i === 0 || askVol > 0)) {
        asks.push({ price: askPrice, volume: askVol });
      }
    }

    if (bids.length === 0 && asks.length === 0) return null;

    bids.sort((a, b) => b.price - a.price);
    asks.sort((a, b) => a.price - b.price);

    const isMulti = bids.length > 1 || asks.length > 1;
    const depthKind = isMulti ? 'l1_5' : 'bbo';
    const sourceLabel = inst.market === 'CN_A' ? '腾讯五档' : '腾讯 BBO';
    const unitLabel = inst.market === 'CN_A' ? '手' : '股';

    return {
      instrumentId: inst.id,
      source: 'tencent',
      sourceLabel,
      transport: 'poll',
      depthKind,
      unitLabel,
      bids,
      asks,
      lastPrice: lastPrice > 0 ? lastPrice : undefined,
      prevClose: prevClose > 0 ? prevClose : undefined,
      outerVolume,
      innerVolume,
      supportsTrades: inst.market === 'CN_A',
      updatedAt: Date.now(),
    };
  }
  return null;
}

export async function fetchTencentOrderBook(
  inst: Instrument,
): Promise<OrderBookSnapshot | null> {
  const code = secidToTencentCode(inst.secid || inst.id, inst.market);
  if (!code) return null;
  const url = `https://qt.gtimg.cn/q=${encodeURIComponent(code)}`;
  const res = await fetch(url, { headers: QQ_HEADERS, signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`Tencent orderbook HTTP ${res.status}`);
  const text = new TextDecoder('gbk').decode(await res.arrayBuffer());
  return parseTencentOrderBookPayload(text, code, inst);
}
