import type {
  Candle,
  ExtendedHoursQuote,
  ExtendedSessionKind,
  Instrument,
  MarketCategory,
  OrderBookLevel,
  OrderBookSnapshot,
  Quote,
  Timeframe,
} from '../../src/shared/types.js';
import {
  aggregateDailyToPeriod,
  aggregateTo4h,
  parseEastmoneyTimestamp,
  toFiniteNumber,
} from './eastmoney.js';

const SINA_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
  Referer: 'https://finance.sina.com.cn/',
};

export interface SinaFuturesTarget {
  scope: 'cn' | 'global';
  symbol: string;
}

export function secidToSinaFuturesCode(secid: string): SinaFuturesTarget | null {
  const s = secid.trim();
  const dot = s.indexOf('.');
  if (dot <= 0) return null;
  const mkt = s.slice(0, dot);
  const rawCode = s.slice(dot + 1).trim();
  if (!rawCode) return null;

  // Domestic futures (SHFE=113, DCE=114, CZCE=115, CFFEX=220, INE=142)
  if (['113', '114', '115', '142', '220'].includes(mkt)) {
    const upper = rawCode.toUpperCase();
    const symbol = upper.endsWith('M') && upper.length > 1 ? `${upper.slice(0, -1)}0` : upper;
    return { scope: 'cn', symbol };
  }

  // Global commodities / futures (101=COMEX/NYMEX, 102=NYBOT/ICE, 103=CBOT, 104=LME, 122=FORPM Spot)
  if (['101', '102', '103', '104', '122'].includes(mkt)) {
    const upper = rawCode.toUpperCase();
    const symbol = upper.endsWith('00Y') && upper.length > 3 ? upper.slice(0, -3) : upper;
    return { scope: 'global', symbol };
  }

  return null;
}

export function parseSinaJsonpArray(jsonpText: string): Array<Record<string, unknown>> {
  const start = jsonpText.indexOf('[');
  const end = jsonpText.lastIndexOf(']');
  if (start === -1 || end === -1 || end <= start) return [];
  const parsed = JSON.parse(jsonpText.slice(start, end + 1)) as unknown;
  return Array.isArray(parsed) ? (parsed as Array<Record<string, unknown>>) : [];
}

const NY_DATETIME_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function parseUsEasternTimestamp(dateStr: string): number {
  const s = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return parseEastmoneyTimestamp(s);
  }
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) {
    return parseEastmoneyTimestamp(s);
  }
  const [, y, mo, d, hh, mm, ss = '00'] = m;
  const targetUtc = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mm), Number(ss));
  let guess = targetUtc + 5 * 60 * 60 * 1000;
  for (let i = 0; i < 2; i++) {
    const parts = NY_DATETIME_FORMATTER.formatToParts(new Date(guess));
    const map: Record<string, string> = {};
    for (const part of parts) {
      if (part.type !== 'literal') map[part.type] = part.value;
    }
    const nyAsUtc = Date.UTC(
      Number(map.year),
      Number(map.month) - 1,
      Number(map.day),
      Number(map.hour),
      Number(map.minute),
      Number(map.second),
    );
    guess += targetUtc - nyAsUtc;
  }
  return guess;
}

export function parseSinaFuturesRow(row: Record<string, unknown>): Candle | null {
  const dateRaw = String(row.d ?? row.date ?? '');
  const timestamp = parseEastmoneyTimestamp(dateRaw);
  const open = Number(row.o ?? row.open);
  const high = Number(row.h ?? row.high);
  const low = Number(row.l ?? row.low);
  const close = Number(row.c ?? row.close);
  const volume = toFiniteNumber(row.v ?? row.volume, 0);

  if (
    !Number.isFinite(timestamp) ||
    !Number.isFinite(open) ||
    !Number.isFinite(high) ||
    !Number.isFinite(low) ||
    !Number.isFinite(close)
  ) {
    return null;
  }

  return { timestamp, open, high, low, close, volume };
}

function parseSinaUsIntradayRow(row: Record<string, unknown>): Candle | null {
  const dateRaw = String(row.d ?? row.date ?? '');
  const timestamp = parseUsEasternTimestamp(dateRaw);
  const open = Number(row.o ?? row.open);
  const high = Number(row.h ?? row.high);
  const low = Number(row.l ?? row.low);
  const close = Number(row.c ?? row.close);
  const volume = toFiniteNumber(row.v ?? row.volume, 0);
  const turnover = row.a !== undefined ? toFiniteNumber(row.a, 0) : undefined;

  if (
    !Number.isFinite(timestamp) ||
    !Number.isFinite(open) ||
    !Number.isFinite(high) ||
    !Number.isFinite(low) ||
    !Number.isFinite(close)
  ) {
    return null;
  }

  return turnover !== undefined
    ? { timestamp, open, high, low, close, volume, turnover }
    : { timestamp, open, high, low, close, volume };
}

function intradayMinutesForSina(timeframe: Timeframe): number | null {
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
    case '4h':
      return 60;
    default:
      return null;
  }
}

export async function fetchSinaFuturesKlines(
  secid: string,
  timeframe: Timeframe,
  limit = 500,
  endTime?: number,
): Promise<Candle[]> {
  const target = secidToSinaFuturesCode(secid);
  if (!target) return [];

  const mins = intradayMinutesForSina(timeframe);
  let url = '';
  if (target.scope === 'cn') {
    if (mins !== null) {
      url = `https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var/InnerFuturesNewService.getFewMinLine?symbol=${encodeURIComponent(target.symbol)}&type=${mins}`;
    } else if (timeframe === '1d' || timeframe === '1w' || timeframe === '1M') {
      url = `https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var/InnerFuturesNewService.getDailyKLine?symbol=${encodeURIComponent(target.symbol)}`;
    } else {
      return [];
    }
  } else {
    if (mins !== null) {
      url = `https://gu.sina.cn/ft/api/jsonp.php/var/GlobalService.getMink?symbol=${encodeURIComponent(target.symbol)}&type=${mins}`;
    } else if (timeframe === '1d' || timeframe === '1w' || timeframe === '1M') {
      url = `https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var/GlobalFuturesService.getGlobalFuturesDailyKLine?symbol=${encodeURIComponent(target.symbol)}`;
    } else {
      return [];
    }
  }

  const res = await fetch(url, { headers: SINA_HEADERS, signal: AbortSignal.timeout(9000) });
  if (!res.ok) throw new Error(`Sina futures HTTP ${res.status}`);
  const text = await res.text();
  const rows = parseSinaJsonpArray(text);
  const dedup = new Map<number, Candle>();
  for (const row of rows) {
    const c = parseSinaFuturesRow(row);
    if (c) dedup.set(c.timestamp, c);
  }
  let candles = Array.from(dedup.values()).sort((a, b) => a.timestamp - b.timestamp);
  if (timeframe === '4h') {
    candles = aggregateTo4h(candles);
  } else if (timeframe === '1w' || timeframe === '1M') {
    candles = aggregateDailyToPeriod(candles, timeframe);
  }
  const filtered = endTime ? candles.filter((c) => c.timestamp < endTime) : candles;
  return filtered.slice(-limit);
}

const MT5_US_EXCHANGE_SUFFIX_RE = /\.(NAS|NYS|ARC|BAT|AMX)$/i;

export function secidToSinaUsSymbol(secid: string, market?: MarketCategory): string | null {
  const s = secid.trim();
  if (!s) return null;
  const dot = s.indexOf('.');
  const mkt = dot > 0 ? s.slice(0, dot) : '';
  const sym = dot > 0 ? s.slice(dot + 1).trim() : s;
  if (!sym) return null;

  if (mkt === '100') {
    const upper = sym.toUpperCase();
    if (upper === 'NDX') return '.NDX';
    if (upper === 'IXIC') return '.IXIC';
    if (upper === 'SPX') return '.INX';
    if (upper === 'DJIA') return '.DJI';
    return null;
  }

  if (mkt === '105' || mkt === '106' || mkt === '107') {
    return sym.toUpperCase().replace(/_/g, '.');
  }

  if (market === 'US') {
    const clean = s.replace(/^mt5:/i, '').replace(MT5_US_EXCHANGE_SUFFIX_RE, '');
    return clean ? clean.toUpperCase().replace(/_/g, '.') : null;
  }

  return null;
}

/** Intraday feeds whose latest bar is older than this are dead/frozen (e.g. Sina `.INX`/`.DJI` 1m stuck at 2020). */
const SINA_INTRADAY_STALE_MS = 45 * 24 * 60 * 60 * 1000;

export function isSinaIntradaySeriesStale(candles: Candle[], nowMs = Date.now()): boolean {
  if (candles.length === 0) return false;
  const latest = candles[candles.length - 1].timestamp;
  return Number.isFinite(latest) && nowMs - latest > SINA_INTRADAY_STALE_MS;
}

export async function fetchSinaUsKlines(
  secid: string,
  timeframe: Timeframe,
  limit = 500,
  market?: MarketCategory,
  endTime?: number,
): Promise<Candle[]> {
  const sym = secidToSinaUsSymbol(secid, market);
  if (!sym) return [];

  const mins = intradayMinutesForSina(timeframe);
  const isDailyOrHigher = timeframe === '1d' || timeframe === '1w' || timeframe === '1M';
  if (mins === null && !isDailyOrHigher) return [];

  const url =
    mins !== null
      ? `https://stock.finance.sina.com.cn/usstock/api/jsonp_v2.php/var/US_MinKService.getMinK?symbol=${encodeURIComponent(sym)}&type=${mins}`
      : `https://stock.finance.sina.com.cn/usstock/api/jsonp_v2.php/var/US_MinKService.getDailyK?symbol=${encodeURIComponent(sym)}`;

  const res = await fetch(url, { headers: SINA_HEADERS, signal: AbortSignal.timeout(9000) });
  if (!res.ok) throw new Error(`Sina US HTTP ${res.status}`);
  const text = await res.text();
  const rows = parseSinaJsonpArray(text);
  const dedup = new Map<number, Candle>();
  for (const row of rows) {
    const c = mins !== null ? parseSinaUsIntradayRow(row) : parseSinaUsDailyRow(row);
    if (c) dedup.set(c.timestamp, c);
  }
  let candles = Array.from(dedup.values()).sort((a, b) => a.timestamp - b.timestamp);
  if (mins !== null && isSinaIntradaySeriesStale(candles)) {
    return [];
  }
  if (timeframe === '4h') {
    candles = aggregateTo4h(candles);
  } else if (timeframe === '1w' || timeframe === '1M') {
    candles = aggregateDailyToPeriod(candles, timeframe);
  }
  const filtered = endTime ? candles.filter((c) => c.timestamp < endTime) : candles;
  return filtered.slice(-limit);
}

/** Sina US daily row; `a` is the day's dollar turnover. */
export function parseSinaUsDailyRow(row: Record<string, unknown>): Candle | null {
  const candle = parseSinaFuturesRow(row);
  if (!candle) return null;
  const turnover = toFiniteNumber(row.a, 0);
  return turnover > 0 ? { ...candle, turnover } : candle;
}

/**
 * Daily dollar turnover of a US stock, keyed by bar timestamp. Sina serves the whole
 * history in one response (no row limit), so callers should cache it.
 */
export async function fetchSinaUsDailyTurnover(sym: string): Promise<Map<number, number>> {
  const url = `https://stock.finance.sina.com.cn/usstock/api/jsonp_v2.php/var/US_MinKService.getDailyK?symbol=${encodeURIComponent(sym)}`;
  const res = await fetch(url, { headers: SINA_HEADERS, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Sina US HTTP ${res.status}`);
  const byTs = new Map<number, number>();
  for (const row of parseSinaJsonpArray(await res.text())) {
    const c = parseSinaUsDailyRow(row);
    if (c?.turnover) byTs.set(c.timestamp, c.turnover);
  }
  return byTs;
}

/**
 * A-share minute-bar turnover (CNY) keyed by bar timestamp, for a Tencent-style code
 * (`sh600519`). Sina stamps bars at their close, like Tencent `mkline`; at most 1023.
 */
export async function fetchSinaCnMinuteTurnover(
  code: string,
  minutes: number,
  count: number,
): Promise<Map<number, number>> {
  const datalen = Math.max(1, Math.min(count, 1023));
  const url = `https://quotes.sina.cn/cn/api/jsonp_v2.php/var/CN_MarketDataService.getKLineData?symbol=${encodeURIComponent(code)}&scale=${minutes}&ma=no&datalen=${datalen}`;
  const res = await fetch(url, { headers: SINA_HEADERS, signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`Sina CN HTTP ${res.status}`);
  const byTs = new Map<number, number>();
  for (const row of parseSinaJsonpArray(await res.text())) {
    const timestamp = parseEastmoneyTimestamp(String(row.day ?? ''));
    const amount = toFiniteNumber(row.amount, 0);
    if (Number.isFinite(timestamp) && amount > 0) byTs.set(timestamp, amount);
  }
  return byTs;
}

export async function fetchSinaForexKlines(
  secid: string,
  timeframe: Timeframe,
  limit = 500,
  endTime?: number,
): Promise<Candle[]> {
  const scale = intradayMinutesForSina(timeframe);
  if (scale === null) return [];

  const s = secid.trim();
  const dot = s.indexOf('.');
  const mkt = dot > 0 ? s.slice(0, dot) : '';
  const sym = dot > 0 ? s.slice(dot + 1).trim() : s;
  if (!sym || (dot > 0 && mkt !== '119')) return [];

  const code = sym.toLowerCase().startsWith('fx_') ? sym.toLowerCase() : `fx_s${sym.toLowerCase()}`;
  const datalen = endTime
    ? 500
    : timeframe === '4h'
      ? Math.min(Math.max(limit * 4 + 16, 40), 500)
      : Math.min(Math.max(limit, 20), 500);

  const url = `https://vip.stock.finance.sina.com.cn/forex/api/jsonp.php/var/NewForexService.getMinKline?symbol=${encodeURIComponent(code)}&scale=${scale}&datalen=${datalen}`;
  const res = await fetch(url, { headers: SINA_HEADERS, signal: AbortSignal.timeout(9000) });
  if (!res.ok) throw new Error(`Sina Forex HTTP ${res.status}`);
  const text = await res.text();
  const rows = parseSinaJsonpArray(text);
  const dedup = new Map<number, Candle>();
  for (const row of rows) {
    const c = parseSinaFuturesRow(row);
    if (c) dedup.set(c.timestamp, c);
  }
  let candles = Array.from(dedup.values()).sort((a, b) => a.timestamp - b.timestamp);
  if (timeframe === '4h') {
    candles = aggregateTo4h(candles);
  }
  const filtered = endTime ? candles.filter((c) => c.timestamp < endTime) : candles;
  return filtered.slice(-limit);
}

/**
 * Global indices Eastmoney lists under `100.*` that Sina carries as forex-style
 * codes. Sina only serves their daily history (no intraday) plus a live quote.
 */
const SINA_GLOBAL_INDEX_CODES: Record<string, string> = {
  UDI: 'DINIW',
};

export function secidToSinaGlobalIndexCode(secid: string): string | null {
  const m = secid.trim().match(/^100\.([A-Za-z0-9]+)$/);
  return m ? (SINA_GLOBAL_INDEX_CODES[m[1].toUpperCase()] ?? null) : null;
}

/** Parses `var("YYYY-MM-DD,open,low,high,close,|...")` from NewForexService.getDayKLine. */
export function parseSinaForexDayKline(jsonpText: string): Candle[] {
  const m = jsonpText.match(/var\s*\(\s*"([^"]*)"\s*\)/);
  if (!m) return [];
  const dedup = new Map<number, Candle>();
  for (const rec of m[1].split('|')) {
    const [date, o, l, h, c] = rec.split(',');
    if (!date) continue;
    const timestamp = parseEastmoneyTimestamp(date);
    const open = Number(o);
    const low = Number(l);
    const high = Number(h);
    const close = Number(c);
    if (![timestamp, open, low, high, close].every(Number.isFinite) || close <= 0) continue;
    dedup.set(timestamp, { timestamp, open, high, low, close, volume: 0 });
  }
  return Array.from(dedup.values()).sort((a, b) => a.timestamp - b.timestamp);
}

export async function fetchSinaGlobalIndexKlines(
  secid: string,
  timeframe: Timeframe,
  limit = 500,
  endTime?: number,
): Promise<Candle[]> {
  const code = secidToSinaGlobalIndexCode(secid);
  if (!code) return [];
  if (timeframe !== '1d' && timeframe !== '1w' && timeframe !== '1M') return [];

  const url = `https://vip.stock.finance.sina.com.cn/forex/api/jsonp.php/var/NewForexService.getDayKLine?symbol=${encodeURIComponent(code)}`;
  const res = await fetch(url, { headers: SINA_HEADERS, signal: AbortSignal.timeout(9000) });
  if (!res.ok) throw new Error(`Sina index HTTP ${res.status}`);
  let candles = parseSinaForexDayKline(await res.text());
  if (timeframe !== '1d') candles = aggregateDailyToPeriod(candles, timeframe);
  const filtered = endTime ? candles.filter((c) => c.timestamp < endTime) : candles;
  return filtered.slice(-limit);
}

export function parseSinaUsExtendedSession(timeStr: string | undefined): ExtendedSessionKind | null {
  if (!timeStr) return null;
  const m = timeStr.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!m) return null;
  let hh = Number(m[1]);
  const mm = Number(m[2]);
  const ampm = m[3].toUpperCase();
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh < 1 || hh > 12 || mm < 0 || mm > 59) {
    return null;
  }
  if (ampm === 'AM') {
    if (hh === 12) hh = 0;
  } else if (hh !== 12) {
    hh += 12;
  }
  const mins = hh * 60 + mm;
  if (mins >= 240 && mins < 570) return 'pre';
  if (mins >= 960 && mins < 1200) return 'post';
  if (mins >= 1200 || mins < 240) return 'overnight';
  return null;
}

export function instrumentToSinaQuoteCode(inst: Instrument): string | null {
  const secid = inst.secid || inst.id;
  if (inst.market === 'US') {
    const usSym = secidToSinaUsSymbol(secid, inst.market);
    if (!usSym || usSym.startsWith('.')) return null;
    return `gb_${usSym.toLowerCase()}`;
  }
  if (inst.market === 'FOREX' || secid.startsWith('119.')) {
    const sym = (secid.includes('.') ? secid.split('.')[1] : inst.symbol).toLowerCase();
    return sym ? `fx_s${sym}` : null;
  }
  const globalIndex = secidToSinaGlobalIndexCode(secid);
  if (globalIndex) return globalIndex;
  const target = secidToSinaFuturesCode(secid);
  if (!target) return null;
  return target.scope === 'cn' ? `nf_${target.symbol}` : `hf_${target.symbol}`;
}

export function parseSinaQuotePayload(
  rawText: string,
  codeToInst: Map<string, Instrument>,
): Record<string, Quote> {
  const quotes: Record<string, Quote> = {};
  const lines = rawText.split(/;\s*\r?\n?/);
  for (const line of lines) {
    const m = line.match(/var\s+hq_str_([a-zA-Z0-9_.$]+)="([^"]*)"/);
    if (!m) continue;
    const code = m[1];
    const inst = codeToInst.get(code);
    if (!inst || !m[2]) continue;
    const parts = m[2].split(',');

    if (code.startsWith('gb_') && parts.length >= 27) {
      const price = toFiniteNumber(parts[1], 0);
      if (price <= 0) continue;
      const prevClose = toFiniteNumber(parts[26], price);
      const rawChg = parts[4]?.trim();
      const rawPct = parts[2]?.trim();
      const change =
        rawChg && Number.isFinite(Number(rawChg)) ? Number(rawChg) : price - prevClose;
      const changePercent =
        rawPct && Number.isFinite(Number(rawPct))
          ? Number(rawPct)
          : prevClose > 0
            ? (change / prevClose) * 100
            : 0;
      const open = toFiniteNumber(parts[5], price);
      const high = toFiniteNumber(parts[6], price);
      const low = toFiniteNumber(parts[7], price);
      const volume = toFiniteNumber(parts[10], 0);

      let extendedQuote: ExtendedHoursQuote | undefined;
      const extPrice = toFiniteNumber(parts[21], 0);
      const extSession = parseSinaUsExtendedSession(parts[24]);
      if (extPrice > 0 && extSession) {
        const extRef = toFiniteNumber(parts[35], price) || price;
        const extChange = Number.isFinite(Number(parts[23]))
          ? Number(parts[23])
          : extPrice - extRef;
        const extPct = Number.isFinite(Number(parts[22]))
          ? Number(parts[22])
          : extRef > 0
            ? (extChange / extRef) * 100
            : 0;
        const extVol = toFiniteNumber(parts[27], 0);
        extendedQuote = {
          session: extSession,
          price: extPrice,
          change: extChange,
          changePercent: extPct,
          volume: extVol > 0 ? extVol : undefined,
          updatedAt: Date.now(),
        };
      }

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
        extendedQuote,
      };
    } else if (code.startsWith('nf_') && parts.length >= 15) {
      const open = toFiniteNumber(parts[2], 0);
      const high = toFiniteNumber(parts[3], 0);
      const low = toFiniteNumber(parts[4], 0);
      const price = toFiniteNumber(parts[8], 0);
      const prevClose = toFiniteNumber(parts[10], price);
      const volume = toFiniteNumber(parts[14], 0);
      if (price <= 0) continue;
      const change = price - prevClose;
      const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;
      quotes[inst.id] = {
        id: inst.id,
        symbol: inst.symbol,
        name: inst.name,
        price,
        prevClose,
        change,
        changePercent,
        high: high || price,
        low: low || price,
        open: open || price,
        volume,
        updatedAt: Date.now(),
      };
    } else if (code.startsWith('hf_') && parts.length >= 9) {
      const price = toFiniteNumber(parts[0], 0);
      const high = toFiniteNumber(parts[4], price);
      const low = toFiniteNumber(parts[5], price);
      const prevClose = toFiniteNumber(parts[7], price);
      const open = toFiniteNumber(parts[8], price);
      if (price <= 0) continue;
      const change = price - prevClose;
      const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;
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
        volume: toFiniteNumber(parts[9], 0),
        updatedAt: Date.now(),
      };
    } else if (/^DINI/.test(code) && parts.length >= 9) {
      // time, bid, ask, prevClose, ?, open, high, low, last, name, date
      const price = toFiniteNumber(parts[8] || parts[1], 0);
      if (price <= 0) continue;
      const prevClose = toFiniteNumber(parts[3], price);
      const change = price - prevClose;
      quotes[inst.id] = {
        id: inst.id,
        symbol: inst.symbol,
        name: inst.name,
        price,
        prevClose,
        change,
        changePercent: prevClose > 0 ? (change / prevClose) * 100 : 0,
        high: toFiniteNumber(parts[6], price),
        low: toFiniteNumber(parts[7], price),
        open: toFiniteNumber(parts[5], price),
        volume: 0,
        updatedAt: Date.now(),
      };
    } else if (code.startsWith('fx_') && parts.length >= 12) {
      const price = toFiniteNumber(parts[8] || parts[1], 0);
      const prevClose = toFiniteNumber(parts[3], price);
      const open = toFiniteNumber(parts[5], price);
      const high = toFiniteNumber(parts[6], price);
      const low = toFiniteNumber(parts[7], price);
      const changePercent = toFiniteNumber(parts[10], 0);
      const change = toFiniteNumber(parts[11], price - prevClose);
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
    }
  }
  return quotes;
}

export async function fetchSinaQuotes(
  instruments: Instrument[],
): Promise<Record<string, Quote>> {
  const codeToInst = new Map<string, Instrument>();
  const codeToAliases = new Map<string, Instrument[]>();
  for (const inst of instruments) {
    const code = instrumentToSinaQuoteCode(inst);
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
  const url = `https://hq.sinajs.cn/list=${codes.map((c) => encodeURIComponent(c)).join(',')}`;
  const res = await fetch(url, { headers: SINA_HEADERS, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Sina quote HTTP ${res.status}`);
  const text = new TextDecoder('gbk').decode(await res.arrayBuffer());
  const quotes = parseSinaQuotePayload(text, codeToInst);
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

export function parseSinaOrderBookPayload(
  rawText: string,
  code: string,
  inst: Instrument,
): OrderBookSnapshot | null {
  const lines = rawText.split(/;\s*\r?\n?/);
  for (const line of lines) {
    const m = line.match(/var\s+hq_str_([a-zA-Z0-9_]+)="([^"]*)"/);
    if (!m || m[1] !== code || !m[2]) continue;
    const parts = m[2].split(',');

    if (code.startsWith('nf_') && parts.length >= 15) {
      const lastPrice = toFiniteNumber(parts[8], 0);
      const prevClose = toFiniteNumber(parts[10], lastPrice);
      const bids: OrderBookLevel[] = [];
      const asks: OrderBookLevel[] = [];

      const b1p = toFiniteNumber(parts[6], 0);
      const b1v = toFiniteNumber(parts[11], 0);
      if (b1p > 0) bids.push({ price: b1p, volume: b1v });

      const a1p = toFiniteNumber(parts[7], 0);
      const a1v = toFiniteNumber(parts[12], 0);
      if (a1p > 0) asks.push({ price: a1p, volume: a1v });

      // Domestic futures 5-level fields verified live:
      // bids 2..5: (28,29), (30,31), (32,33), (34,35)
      // asks 2..5: (36,37), (38,39), (40,41), (42,43)
      if (parts.length >= 36) {
        for (let i = 0; i < 4; i++) {
          const bp = toFiniteNumber(parts[28 + i * 2], 0);
          const bv = toFiniteNumber(parts[29 + i * 2], 0);
          if (bp > 0 && bv > 0) bids.push({ price: bp, volume: bv });
        }
      }
      if (parts.length >= 44) {
        for (let i = 0; i < 4; i++) {
          const ap = toFiniteNumber(parts[36 + i * 2], 0);
          const av = toFiniteNumber(parts[37 + i * 2], 0);
          if (ap > 0 && av > 0) asks.push({ price: ap, volume: av });
        }
      }

      if (bids.length === 0 && asks.length === 0) return null;
      bids.sort((a, b) => b.price - a.price);
      asks.sort((a, b) => a.price - b.price);

      const isMulti = bids.length > 1 || asks.length > 1;
      return {
        instrumentId: inst.id,
        source: 'sina',
        sourceLabel: isMulti ? '新浪期货五档' : '新浪期货',
        transport: 'poll',
        depthKind: isMulti ? 'l1_5' : 'bbo',
        unitLabel: '手',
        bids,
        asks,
        lastPrice: lastPrice > 0 ? lastPrice : undefined,
        prevClose: prevClose > 0 ? prevClose : undefined,
        supportsTrades: false,
        updatedAt: Date.now(),
      };
    }

    if (code.startsWith('hf_') && parts.length >= 9) {
      const lastPrice = toFiniteNumber(parts[0], 0);
      const prevClose = toFiniteNumber(parts[7], lastPrice);
      const bidPrice = toFiniteNumber(parts[2], 0);
      const askPrice = toFiniteNumber(parts[3], 0);
      const bidVol = toFiniteNumber(parts[10], 0);
      const askVol = toFiniteNumber(parts[11], 0);
      const bids: OrderBookLevel[] = bidPrice > 0 ? [{ price: bidPrice, volume: bidVol }] : [];
      const asks: OrderBookLevel[] = askPrice > 0 ? [{ price: askPrice, volume: askVol }] : [];
      if (bids.length === 0 && asks.length === 0) return null;
      return {
        instrumentId: inst.id,
        source: 'sina',
        sourceLabel: '新浪外盘',
        transport: 'poll',
        depthKind: 'bbo',
        unitLabel: '手',
        bids,
        asks,
        lastPrice: lastPrice > 0 ? lastPrice : undefined,
        prevClose: prevClose > 0 ? prevClose : undefined,
        supportsTrades: false,
        updatedAt: Date.now(),
      };
    }

    if (code.startsWith('fx_') && parts.length >= 9) {
      const lastPrice = toFiniteNumber(parts[8] || parts[1], 0);
      const prevClose = toFiniteNumber(parts[3], lastPrice);
      const bidPrice = toFiniteNumber(parts[1], 0);
      const askPrice = toFiniteNumber(parts[2], 0);
      const bids: OrderBookLevel[] = bidPrice > 0 ? [{ price: bidPrice, volume: 0 }] : [];
      const asks: OrderBookLevel[] = askPrice > 0 ? [{ price: askPrice, volume: 0 }] : [];
      if (bids.length === 0 && asks.length === 0) return null;
      return {
        instrumentId: inst.id,
        source: 'sina',
        sourceLabel: '新浪外汇',
        transport: 'poll',
        depthKind: 'bbo',
        unitLabel: '',
        bids,
        asks,
        lastPrice: lastPrice > 0 ? lastPrice : undefined,
        prevClose: prevClose > 0 ? prevClose : undefined,
        supportsTrades: false,
        updatedAt: Date.now(),
      };
    }
  }
  return null;
}

export async function fetchSinaOrderBook(
  inst: Instrument,
): Promise<OrderBookSnapshot | null> {
  const code = instrumentToSinaQuoteCode(inst);
  if (!code) return null;
  const url = `https://hq.sinajs.cn/list=${encodeURIComponent(code)}`;
  const res = await fetch(url, { headers: SINA_HEADERS, signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`Sina orderbook HTTP ${res.status}`);
  const text = new TextDecoder('gbk').decode(await res.arrayBuffer());
  return parseSinaOrderBookPayload(text, code, inst);
}
