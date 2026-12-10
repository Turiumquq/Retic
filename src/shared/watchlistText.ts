import type { Instrument, WatchlistCollection } from './types.js';

/**
 * Plain-text watchlist files, compatible with TradingView's list export:
 * comma (or newline) separated `EXCHANGE:SYMBOL` tokens, with `###Name`
 * tokens starting a section (our folders).
 */

export type WatchlistTextEntry =
  | { kind: 'section'; name: string }
  | { kind: 'symbol'; exchange?: string; symbol: string };

/** Our exchange code → the code TradingView files use. */
const EXPORT_EXCHANGE: Record<string, string> = {
  SH: 'SSE',
  SZ: 'SZSE',
  BJ: 'BSE',
};

const IMPORT_EXCHANGE: Record<string, string> = Object.fromEntries(
  Object.entries(EXPORT_EXCHANGE).map(([ours, tv]) => [tv, ours]),
);

function normalizeExchange(exchange: string | undefined): string | undefined {
  if (!exchange) return undefined;
  const up = exchange.trim().toUpperCase();
  return IMPORT_EXCHANGE[up] ?? up;
}

/** Numeric codes compare without leading zeros (HKEX:700 ≡ 00700). */
function normalizeSymbol(symbol: string): string {
  const up = symbol.trim().toUpperCase();
  return /^\d+$/.test(up) ? up.replace(/^0+(?=\d)/, '') : up;
}

function instrumentToken(inst: Instrument): string {
  if (!inst.exchange) return inst.symbol;
  const ex = EXPORT_EXCHANGE[inst.exchange.toUpperCase()] ?? inst.exchange;
  return `${ex}:${inst.symbol}`;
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

/** 2 = symbol and exchange agree, 1 = symbol agrees and exchange unknown on one side, 0 = no match. */
export function matchInstrument(
  inst: Instrument,
  entry: { exchange?: string; symbol: string },
): 0 | 1 | 2 {
  if (normalizeSymbol(inst.symbol) !== normalizeSymbol(entry.symbol)) return 0;
  const want = normalizeExchange(entry.exchange);
  const have = normalizeExchange(inst.exchange);
  if (!want || !have) return 1;
  return want === have ? 2 : 0;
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
        const found = pickInstrument(await search(entry.symbol), entry);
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
