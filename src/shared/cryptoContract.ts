/**
 * Binance USDⓈ-M futures in this app:
 * - perpetual: `BTCUSDT.P` (TradingView style; the API symbol is `BTCUSDT`)
 * - delivery:  `BTCUSDT_261225` (Binance's own symbol)
 * Spot pairs keep the bare `BTCUSDT`, so both can live side by side.
 */
export type CryptoContractKind = 'perpetual' | 'delivery';

const PERP_SUFFIX = '.P';
const DELIVERY_RE = /_(\d{6})$/;

export function cryptoContractKind(symbol: string): CryptoContractKind | null {
  const upper = symbol.trim().toUpperCase();
  if (upper.length > PERP_SUFFIX.length && upper.endsWith(PERP_SUFFIX)) return 'perpetual';
  if (DELIVERY_RE.test(upper)) return 'delivery';
  return null;
}

export function isCryptoContract(symbol: string): boolean {
  return cryptoContractKind(symbol) !== null;
}

/** Underlying pair of a contract (`BTCUSDT.P` / `BTCUSDT_261225` → `BTCUSDT`); spot symbols pass through. */
export function cryptoPairSymbol(symbol: string): string {
  const upper = symbol.trim().toUpperCase();
  const kind = cryptoContractKind(upper);
  if (kind === 'perpetual') return upper.slice(0, -PERP_SUFFIX.length);
  if (kind === 'delivery') return upper.replace(DELIVERY_RE, '');
  return upper;
}

/** Symbol to send to Binance's futures API (`BTCUSDT.P` → `BTCUSDT`). */
export function binanceFuturesApiSymbol(symbol: string): string {
  const upper = symbol.trim().toUpperCase();
  return cryptoContractKind(upper) === 'perpetual' ? upper.slice(0, -PERP_SUFFIX.length) : upper;
}

/** App symbol for a Binance futures API symbol: perpetuals get `.P`, delivery keeps its date. */
export function toCryptoContractSymbol(apiSymbol: string, kind: CryptoContractKind): string {
  const upper = apiSymbol.trim().toUpperCase();
  return kind === 'perpetual' ? `${upper}${PERP_SUFFIX}` : upper;
}
