import type { Instrument } from '../../src/shared/types.js';
import { cryptoPairSymbol } from '../../src/shared/cryptoContract.js';

const CRYPTO_QUOTES = ['FDUSD', 'USDT', 'USDC', 'BTC'];

/** Suffixes that turn a base asset into a leveraged / tokenized product (AMD3L, AMDON, AMDX…). */
const DERIVATIVE_SUFFIX = /^(\d+[LS]|UP|DOWN|BULL|BEAR|ON|X)$/;
const DERIVATIVE_NAME = /\b\d+x\b|\d+x(long|short)|\blong\b|\bshort\b|tokeni[sz]ed|\bondo\b|xstock/i;

function isCrypto(item: Instrument): boolean {
  return item.market === 'CRYPTO' || item.source === 'binance' || item.source === 'gate';
}

/** Base asset of a crypto pair or contract: AMD3LUSDT → AMD3L, BTCUSDT.P → BTC. */
export function cryptoBaseAsset(symbol: string): string {
  // Futures quote small coins per 1000 (1000PEPEUSDT.P); match them on the coin itself.
  const upper = cryptoPairSymbol(symbol).replace(/^(1000000|1000|1M)(?=[A-Z])/, '');
  for (const quote of CRYPTO_QUOTES) {
    if (upper.length > quote.length && upper.endsWith(quote)) {
      return upper.slice(0, -quote.length);
    }
  }
  return upper;
}

function isCryptoDerivative(item: Instrument, base: string, q: string): boolean {
  if (DERIVATIVE_NAME.test(item.name)) return true;
  return base.startsWith(q) && DERIVATIVE_SUFFIX.test(base.slice(q.length));
}

/**
 * Lower is better:
 * 0 exact ticker (stocks, ETFs, indices…) · 1 exact crypto spot ·
 * 2 ticker prefix · 3 crypto spot prefix · 4 other non-crypto match (name, pinyin) ·
 * 5 other crypto spot match · 6 crypto derivatives (leveraged, tokenized).
 */
export function searchMatchTier(item: Instrument, query: string): number {
  const q = query.trim().toUpperCase();
  if (!q) return 0;
  if (isCrypto(item)) {
    const base = cryptoBaseAsset(item.symbol);
    if (isCryptoDerivative(item, base, q)) return 6;
    if (base === q || item.symbol.toUpperCase() === q) return 1;
    if (base.startsWith(q)) return 3;
    return 5;
  }
  const symbol = item.symbol.toUpperCase();
  // Broker symbols carry a venue suffix (AMD.NAS); the ticker part is what users type.
  const ticker = symbol.split('.')[0];
  if (symbol === q || ticker === q) return 0;
  if (symbol.startsWith(q)) return 2;
  return 4;
}

/** Broker CFDs mirror listed tickers; show the listing first when both match equally. */
function sourceRank(item: Instrument): number {
  return item.source === 'mt5' ? 1 : 0;
}

/** Order merged results from every provider by how well they match, keeping provider order within a tier. */
export function rankSearchResults(items: Instrument[], query: string): Instrument[] {
  if (!query.trim()) return items;
  return items
    .map((item, index) => ({ item, index, tier: searchMatchTier(item, query), src: sourceRank(item) }))
    .sort((a, b) => a.tier - b.tier || a.src - b.src || a.index - b.index)
    .map((entry) => entry.item);
}
