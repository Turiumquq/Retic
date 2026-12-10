import type { Instrument, WatchlistCollection } from './types.js';

/**
 * Plain-text watchlist files, compatible with TradingView's list export:
 * comma (or newline) separated `EXCHANGE:SYMBOL` tokens, with `###Name`
 * tokens starting a section (our folders).
 */

export type WatchlistTextEntry =
  | { kind: 'section'; name: string }
  | { kind: 'symbol'; exchange?: string; symbol: string };

/** Index symbols whose TradingView ticker differs from ours. */
const TV_INDEX: Record<string, [string, string]> = {
  SPX: ['SP', 'SPX'],
  NDX: ['NASDAQ', 'NDX'],
  IXIC: ['NASDAQ', 'IXIC'],
  DJIA: ['DJ', 'DJI'],
  DJI: ['DJ', 'DJI'],
  UDI: ['TVC', 'DXY'],
  HSI: ['HSI', 'HSI'],
  HSTECH: ['HSI', 'HSTECH'],
  N225: ['TVC', 'NI225'],
  VIX: ['TVC', 'VIX'],
};

/** MT5 CFD symbols → the OANDA tickers TradingView lists for them. */
const TV_MT5: Record<string, [string, string]> = {
  NAS100: ['OANDA', 'NAS100USD'],
  US30: ['OANDA', 'US30USD'],
  US500: ['OANDA', 'SPX500USD'],
  SPX500: ['OANDA', 'SPX500USD'],
  XAUUSD: ['OANDA', 'XAUUSD'],
  XAGUSD: ['OANDA', 'XAGUSD'],
};

const CN_FUTURES: Record<string, string> = {
  SHFE: 'SHFE',
  DCE: 'DCE',
  CZCE: 'ZCE',
  INE: 'INE',
  GFEX: 'GFEX',
  CFFEX: 'CFFEX',
};
const INTL_FUTURES = new Set(['COMEX', 'NYMEX', 'CME', 'CBOT']);

const CRYPTO_EXCHANGE: Record<string, string> = {
  BINANCE: 'BINANCE',
  'GATE.IO': 'GATEIO',
};

interface TvSymbol {
  exchange?: string;
  symbol: string;
}

/** Numeric codes compare without leading zeros (HKEX:700 ≡ 00700). */
function normalizeSymbol(symbol: string): string {
  const up = symbol.trim().toUpperCase();
  return /^\d+$/.test(up) ? up.replace(/^0+(?=\d)/, '') : up;
}

function tvKey(sym: TvSymbol): string {
  return `${(sym.exchange ?? '').trim().toUpperCase()}:${normalizeSymbol(sym.symbol)}`;
}

/** How TradingView names this instrument; no exchange when it has no TradingView equivalent. */
export function toTradingViewSymbol(inst: Instrument): TvSymbol {
  const symbol = inst.symbol.trim();
  const up = symbol.toUpperCase();
  const ex = (inst.exchange ?? '').trim();
  const exUp = ex.toUpperCase();
  const secMkt = inst.secid?.split('.')[0];

  if (inst.source === 'mt5') {
    const mapped = TV_MT5[up];
    if (mapped) return { exchange: mapped[0], symbol: mapped[1] };
    if (inst.market === 'FOREX' && /^[A-Z]{6}$/.test(up)) return { exchange: 'FX', symbol: up };
    return { symbol };
  }
  if (up === 'XAUUSD' || up === 'XAGUSD') return { exchange: 'OANDA', symbol: up };
  // Eastmoney serves global indices as QQZS / secid 100.*, sometimes tagged with the home market.
  const isIndex = inst.market === 'INDEX' || exUp === 'QQZS' || secMkt === '100';
  if (isIndex && TV_INDEX[up]) {
    const [tvEx, tvSym] = TV_INDEX[up];
    return { exchange: tvEx, symbol: tvSym };
  }
  if ((inst.market === 'FOREX' || exUp === 'FX' || exUp === 'FOREX') && /^[A-Z]{6}$/.test(up)) {
    return { exchange: 'FX', symbol: up };
  }
  if (CN_FUTURES[exUp]) {
    const m = /^([a-z]+)m$/i.exec(symbol);
    if (m) return { exchange: CN_FUTURES[exUp], symbol: `${m[1].toUpperCase()}1!` };
  }
  if (INTL_FUTURES.has(exUp)) {
    const m = /^([A-Z]+)00Y$/.exec(up);
    if (m) return { exchange: exUp, symbol: `${m[1]}1!` };
  }
  if (CRYPTO_EXCHANGE[exUp]) return { exchange: CRYPTO_EXCHANGE[exUp], symbol: up };
  if (/^\d+$/.test(up)) {
    if (exUp === 'BJ' || ex === '北交所') return { exchange: 'BSE', symbol: up };
    if (exUp === 'SH' || ex === '上交所' || (secMkt === '1' && inst.market !== 'HK')) {
      return { exchange: 'SSE', symbol: up };
    }
    if (exUp === 'SZ' || ex === '深交所' || (secMkt === '0' && inst.market !== 'HK')) {
      return { exchange: 'SZSE', symbol: up };
    }
    if (inst.market === 'HK' || exUp === 'HKEX' || exUp === 'HK') {
      return { exchange: 'HKEX', symbol: normalizeSymbol(up) };
    }
  }
  if (/^[A-Z][A-Z0-9_]*$/.test(exUp)) return { exchange: exUp, symbol: up };
  return { symbol };
}

/** What to type into our symbol search to find a TradingView ticker. */
export function searchQueryFor(entry: TvSymbol): string {
  const ex = (entry.exchange ?? '').trim().toUpperCase();
  const sym = entry.symbol.trim().toUpperCase();
  for (const [ours, [tvEx, tvSym]] of Object.entries(TV_INDEX)) {
    if (tvEx === ex && tvSym === sym) return ours;
  }
  for (const [ours, [tvEx, tvSym]] of Object.entries(TV_MT5)) {
    if (tvEx === ex && tvSym === sym) return ours;
  }
  const cont = /^([A-Z]+)1!$/.exec(sym);
  if (cont) {
    if (Object.values(CN_FUTURES).includes(ex)) return `${cont[1].toLowerCase()}m`;
    if (INTL_FUTURES.has(ex)) return `${cont[1]}00Y`;
  }
  if (ex === 'HKEX' && /^\d+$/.test(sym)) return sym.padStart(5, '0');
  return entry.symbol.trim();
}

function instrumentToken(inst: Instrument): string {
  const tv = toTradingViewSymbol(inst);
  return tv.exchange ? `${tv.exchange}:${tv.symbol}` : tv.symbol;
}

export function serializeWatchlistText(col: WatchlistCollection): string {
  const byId = new Map(col.instruments.map((inst) => [inst.id, inst]));
  const inFolder = new Set(col.folders.flatMap((f) => f.instrumentIds));
  const tokens: string[] = col.instruments
    .filter((inst) => !inFolder.has(inst.id))
    .map(instrumentToken);
  for (const folder of col.folders) {
    tokens.push(`###${folder.name}`);
    for (const id of folder.instrumentIds) {
      const inst = byId.get(id);
      if (inst) tokens.push(instrumentToken(inst));
    }
  }
  return tokens.join(',');
}

export function parseWatchlistText(text: string): WatchlistTextEntry[] {
  const entries: WatchlistTextEntry[] = [];
  for (const raw of text.replace(/^﻿/, '').split(/[,\r\n]+/)) {
    const token = raw.trim();
    if (!token) continue;
    if (token.startsWith('###')) {
      const name = token.slice(3).trim();
      if (name) entries.push({ kind: 'section', name });
      continue;
    }
    const colon = token.lastIndexOf(':');
    if (colon > 0 && colon < token.length - 1) {
      entries.push({
        kind: 'symbol',
        exchange: token.slice(0, colon).trim(),
        symbol: token.slice(colon + 1).trim(),
      });
    } else {
      entries.push({ kind: 'symbol', symbol: token.replace(/:$/, '') });
    }
  }
  return entries;
}

/** 2 = same TradingView ticker, 1 = same symbol with no exchange to check, 0 = no match. */
export function matchInstrument(inst: Instrument, entry: TvSymbol): 0 | 1 | 2 {
  const tv = toTradingViewSymbol(inst);
  if (entry.exchange && tv.exchange) return tvKey(tv) === tvKey(entry) ? 2 : 0;
  const sameSymbol =
    normalizeSymbol(tv.symbol) === normalizeSymbol(entry.symbol) ||
    normalizeSymbol(inst.symbol) === normalizeSymbol(entry.symbol);
  return sameSymbol ? 1 : 0;
}

export function pickInstrument(
  candidates: Instrument[],
  entry: { exchange?: string; symbol: string },
): Instrument | undefined {
  let best: Instrument | undefined;
  let bestScore = 0;
  for (const inst of candidates) {
    const score = matchInstrument(inst, entry);
    if (score > bestScore) {
      best = inst;
      bestScore = score;
      if (score === 2) break;
    }
  }
  return best;
}

export interface ImportedWatchlist {
  instruments: Instrument[];
  folders: Array<{ name: string; instrumentIds: string[] }>;
  missing: string[];
}

/**
 * Resolve parsed entries into instruments: first against `known` (anything
 * already in the user's lists), then through `search`. Unresolved tokens are
 * reported in `missing`.
 */
export async function resolveWatchlistText(
  entries: WatchlistTextEntry[],
  known: Instrument[],
  search: (query: string) => Promise<Instrument[]>,
): Promise<ImportedWatchlist> {
  const instruments: Instrument[] = [];
  const seen = new Set<string>();
  const folders: ImportedWatchlist['folders'] = [];
  const missing: string[] = [];
  let current: ImportedWatchlist['folders'][number] | null = null;

  for (const entry of entries) {
    if (entry.kind === 'section') {
      current = { name: entry.name, instrumentIds: [] };
      folders.push(current);
      continue;
    }
    let inst = pickInstrument(known, entry);
    if (!inst || matchInstrument(inst, entry) < 2) {
      try {
        const found = pickInstrument(await search(searchQueryFor(entry)), entry);
        if (found && (!inst || matchInstrument(found, entry) > matchInstrument(inst, entry))) {
          inst = found;
        }
      } catch {
        // search failure: fall back to whatever `known` gave us
      }
    }
    if (!inst) {
      missing.push(entry.exchange ? `${entry.exchange}:${entry.symbol}` : entry.symbol);
      continue;
    }
    if (seen.has(inst.id)) continue;
    seen.add(inst.id);
    instruments.push(inst);
    current?.instrumentIds.push(inst.id);
  }
  return { instruments, folders, missing };
}
