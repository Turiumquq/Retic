import type {
  Candle,
  CryptoChangeBasis,
  Instrument,
  OrderBookLevel,
  OrderBookSnapshot,
  Quote,
  Timeframe,
  TradeTick,
} from '../../src/shared/types.js';
import {
  binanceFuturesApiSymbol,
  cryptoContractKind,
  cryptoPairSymbol,
  isCryptoContract,
  toCryptoContractSymbol,
  type CryptoContractKind,
} from '../../src/shared/cryptoContract.js';
import { fetchGateFuturesContract, fetchGateFuturesContracts } from './gate.js';

/** USDⓈ-M futures endpoints. The spot mirror (data-api.binance.vision) carries no futures. */
export const BINANCE_FUTURES_REST_URL = 'https://fapi.binance.com';
export const BINANCE_FUTURES_MARKET_WS_URL = 'wss://fstream.binance.com/market/ws';
export const BINANCE_FUTURES_PUBLIC_WS_URL = 'wss://fstream.binance.com/public/ws';
export const BINANCE_FUTURES_WS_URL = BINANCE_FUTURES_MARKET_WS_URL;

export type BinanceFuturesWsChannel = 'market' | 'public';

const BINANCE_INTERVAL_MAP: Partial<Record<Timeframe, string>> = {
  '1m': '1m',
  '3m': '3m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1h': '1h',
  '2h': '2h',
  '4h': '4h',
  '6h': '6h',
  '8h': '8h',
  '12h': '12h',
  '1d': '1d',
  '3d': '3d',
  '1w': '1w',
  '1M': '1M',
};

const POPULAR_CRYPTO: Instrument[] = [
  { id: 'BTCUSDT', symbol: 'BTCUSDT', name: 'Bitcoin / USDT', market: 'CRYPTO', source: 'binance', exchange: 'Binance', pricePrecision: 2, volumePrecision: 4 },
  { id: 'ETHUSDT', symbol: 'ETHUSDT', name: 'Ethereum / USDT', market: 'CRYPTO', source: 'binance', exchange: 'Binance', pricePrecision: 2, volumePrecision: 4 },
  { id: 'SOLUSDT', symbol: 'SOLUSDT', name: 'Solana / USDT', market: 'CRYPTO', source: 'binance', exchange: 'Binance', pricePrecision: 2, volumePrecision: 2 },
  { id: 'BNBUSDT', symbol: 'BNBUSDT', name: 'BNB / USDT', market: 'CRYPTO', source: 'binance', exchange: 'Binance', pricePrecision: 2, volumePrecision: 3 },
  { id: 'XRPUSDT', symbol: 'XRPUSDT', name: 'XRP / USDT', market: 'CRYPTO', source: 'binance', exchange: 'Binance', pricePrecision: 4, volumePrecision: 1 },
  { id: 'DOGEUSDT', symbol: 'DOGEUSDT', name: 'Dogecoin / USDT', market: 'CRYPTO', source: 'binance', exchange: 'Binance', pricePrecision: 5, volumePrecision: 0 },
  { id: 'ADAUSDT', symbol: 'ADAUSDT', name: 'Cardano / USDT', market: 'CRYPTO', source: 'binance', exchange: 'Binance', pricePrecision: 4, volumePrecision: 1 },
  { id: 'AVAXUSDT', symbol: 'AVAXUSDT', name: 'Avalanche / USDT', market: 'CRYPTO', source: 'binance', exchange: 'Binance', pricePrecision: 2, volumePrecision: 2 },
  { id: 'LINKUSDT', symbol: 'LINKUSDT', name: 'Chainlink / USDT', market: 'CRYPTO', source: 'binance', exchange: 'Binance', pricePrecision: 2, volumePrecision: 2 },
  { id: 'SUIUSDT', symbol: 'SUIUSDT', name: 'Sui / USDT', market: 'CRYPTO', source: 'binance', exchange: 'Binance', pricePrecision: 4, volumePrecision: 1 },
  { id: 'PEPEUSDT', symbol: 'PEPEUSDT', name: 'PEPE / USDT', market: 'CRYPTO', source: 'binance', exchange: 'Binance', pricePrecision: 8, volumePrecision: 0 },
  { id: 'TONUSDT', symbol: 'TONUSDT', name: 'Toncoin / USDT', market: 'CRYPTO', source: 'binance', exchange: 'Binance', pricePrecision: 3, volumePrecision: 2 },
];

/** `fallback`: the list came from the backup source, so the preferred one is retried sooner. */
let cachedPairs: { ts: number; items: Instrument[]; key: string; fallback: boolean } | null = null;
let inFlightPairsLoad: { key: string; promise: Promise<Instrument[]> } | null = null;
const lastFailedAtByKey = new Map<string, number>();

const PAIR_CACHE_TTL_MS = 30 * 60 * 1000;
const PAIR_FAIL_COOLDOWN_MS = 5 * 60 * 1000;
const SUPPORTED_CRYPTO_QUOTES = new Set(['USDT', 'FDUSD', 'USDC', 'BTC']);

export interface CryptoSearchOptions {
  binanceRestUrl?: string;
  gateRestUrl?: string;
  cryptoProvider?: 'binance' | 'gate';
}

export function resetCryptoPairsCacheForTest(): void {
  cachedPairs = null;
  inFlightPairsLoad = null;
  lastFailedAtByKey.clear();
  cachedContracts = null;
  inFlightContractsLoad = null;
  contractsFailedAt = 0;
  utc0OpenBySymbol.clear();
  probedContracts.clear();
  probesInFlight.clear();
  probeFailedAt = -Infinity;
  binanceFuturesBlockedAt = 0;
}

let cachedContracts: { ts: number; items: Instrument[] } | null = null;
let inFlightContractsLoad: Promise<Instrument[]> | null = null;
let contractsFailedAt = 0;

const SUPPORTED_CONTRACT_QUOTES = new Set(['USDT', 'USDC']);

function contractKindOf(contractType: string | undefined): CryptoContractKind | null {
  const type = String(contractType ?? '');
  // PERPETUAL, TRADIFI_PERPETUAL (gold, stocks…) are perpetuals; quarters are delivery contracts.
  if (type.endsWith('PERPETUAL')) return 'perpetual';
  if (type === 'CURRENT_QUARTER' || type === 'NEXT_QUARTER') return 'delivery';
  return null;
}

/** Parses `/fapi/v1/exchangeInfo` into perpetual (`BTCUSDT.P`) and delivery (`BTCUSDT_261225`) instruments. */
export function parseBinanceFuturesContracts(raw: unknown): Instrument[] {
  const symbols = (raw as { symbols?: unknown } | null)?.symbols;
  if (!Array.isArray(symbols)) return [];
  const perpetuals: Instrument[] = [];
  const deliveries: Instrument[] = [];
  for (const entry of symbols) {
    if (!entry || typeof entry !== 'object') continue;
    const s = entry as {
      symbol?: string;
      status?: string;
      contractType?: string;
      baseAsset?: string;
      quoteAsset?: string;
      filters?: Array<{ filterType?: string; tickSize?: string; stepSize?: string }>;
    };
    if (s.status !== 'TRADING' || !s.symbol) continue;
    const quote = String(s.quoteAsset ?? '').toUpperCase();
    if (!SUPPORTED_CONTRACT_QUOTES.has(quote)) continue;
    const kind = contractKindOf(s.contractType);
    if (!kind) continue;
    const symbol = toCryptoContractSymbol(s.symbol, kind);
    if (cryptoContractKind(symbol) !== kind) continue;
    const base = String(s.baseAsset ?? '').toUpperCase() || cryptoPairSymbol(symbol);
    const { pricePrecision, volumePrecision } = inferPricePrecisionFromFilter(s);
    const delivery = kind === 'delivery' ? symbol.slice(-6, -2) : '';
    const item: Instrument = {
      id: symbol,
      symbol,
      name: kind === 'perpetual' ? `${base} / ${quote} 永续` : `${base} / ${quote} 交割 ${delivery}`,
      market: 'CRYPTO',
      source: 'binance',
      exchange: 'Binance',
      pricePrecision,
      volumePrecision,
    };
    (kind === 'perpetual' ? perpetuals : deliveries).push(item);
  }
  return [...perpetuals, ...deliveries];
}

async function fetchBinanceFuturesContracts(timeoutMs = 8000): Promise<Instrument[]> {
  try {
    const res = await fetch(`${BINANCE_FUTURES_REST_URL}/fapi/v1/exchangeInfo`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const items = parseBinanceFuturesContracts(await res.json());
    binanceFuturesBlockedAt = 0;
    return items;
  } catch (err) {
    binanceFuturesBlockedAt = Date.now();
    throw err;
  }
}

/**
 * fapi.binance.com is reset by many networks (mainland China) while Gate's futures
 * API is not. After a failed call, contracts go to Gate for a while.
 */
let binanceFuturesBlockedAt = 0;
const BINANCE_FUTURES_RETRY_MS = 10 * 60 * 1000;

export function isBinanceFuturesReachable(): boolean {
  return !binanceFuturesBlockedAt || Date.now() - binanceFuturesBlockedAt > BINANCE_FUTURES_RETRY_MS;
}

export function markBinanceFuturesUnreachable(): void {
  binanceFuturesBlockedAt = Date.now();
}

/** Background load of the futures contract list (Binance, else Gate); search never waits for it. */
export function warmupCryptoContracts(options?: Pick<CryptoSearchOptions, 'gateRestUrl' | 'cryptoProvider'>): void {
  if (cachedContracts && Date.now() - cachedContracts.ts < PAIR_CACHE_TTL_MS) return;
  if (inFlightContractsLoad) return;
  if (contractsFailedAt && Date.now() - contractsFailedAt < PAIR_FAIL_COOLDOWN_MS) return;
  const gateRestUrl = (options?.gateRestUrl || 'https://api.gateio.ws').trim();
  const loaders = [
    ...(options?.cryptoProvider !== 'gate' && isBinanceFuturesReachable()
      ? [() => fetchBinanceFuturesContracts()]
      : []),
    // The full Gate list is ~700 KB; on a slow link it can take most of a minute.
    () => fetchGateFuturesContracts(gateRestUrl, 90_000),
  ];
  inFlightContractsLoad = (async () => {
    for (const load of loaders) {
      try {
        const items = await load();
        if (items.length > 0) {
          cachedContracts = { ts: Date.now(), items };
          contractsFailedAt = 0;
          return items;
        }
      } catch {
        // try the next source
      }
    }
    contractsFailedAt = Date.now();
    return cachedContracts?.items ?? [];
  })().finally(() => {
    inFlightContractsLoad = null;
  });
}

/** Single-contract lookups while the full list is still loading: base coin → perpetual or null. */
const probedContracts = new Map<string, { ts: number; item: Instrument | null }>();

/** Coin a query names, if it looks like one: "btc", "BTCUSDT", "btcusdt.p" → BTC. */
export function contractProbeBase(query: string): string | null {
  const pair = cryptoPairSymbol(query).replace(/[^A-Z0-9]/g, '');
  const base = pair.endsWith('USDT') && pair.length > 4 ? pair.slice(0, -4) : pair;
  return /^[A-Z0-9]{2,15}$/.test(base) ? base : null;
}

/** Searching for a stock waits for this probe too, so an unreachable Gate must not hold it up. */
const PROBE_WAIT_MS = 800;
const PROBE_RETRY_AFTER_FAILURE_MS = 60_000;
const probesInFlight = new Map<string, Promise<Instrument | null>>();
let probeFailedAt = -Infinity;

async function probeContract(query: string, gateRestUrl: string): Promise<Instrument | null> {
  const base = contractProbeBase(query);
  if (!base) return null;
  const hit = probedContracts.get(base);
  if (hit && Date.now() - hit.ts < PAIR_CACHE_TTL_MS) return hit.item;
  let probe = probesInFlight.get(base);
  if (!probe) {
    if (Date.now() - probeFailedAt < PROBE_RETRY_AFTER_FAILURE_MS) return null;
    probe = fetchGateFuturesContract(`${base}_USDT`, gateRestUrl, 3000)
      .then((item) => {
        probedContracts.set(base, { ts: Date.now(), item });
        return item;
      })
      .catch(() => {
        probeFailedAt = Date.now();
        return null;
      })
      .finally(() => probesInFlight.delete(base));
    probesInFlight.set(base, probe);
  }
  // A slower answer is still cached for the next keystroke.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const giveUp = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), PROBE_WAIT_MS);
  });
  return await Promise.race([probe, giveUp]).finally(() => clearTimeout(timer));
}

export function parseGateCurrencyPairs(rows: unknown): Instrument[] {
  if (!Array.isArray(rows)) return [];
  const items: Instrument[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue;
    const row = raw as {
      trade_status?: string;
      base?: string;
      base_name?: string;
      quote?: string;
      precision?: number;
      amount_precision?: number;
    };
    if (row.trade_status !== 'tradable') continue;
    const base = String(row.base ?? '').trim().toUpperCase();
    const quote = String(row.quote ?? '').trim().toUpperCase();
    if (!base || !quote || !SUPPORTED_CRYPTO_QUOTES.has(quote)) continue;
    const symbol = `${base}${quote}`;
    const baseName = String(row.base_name ?? '').trim();
    const pricePrecision =
      typeof row.precision === 'number' && Number.isFinite(row.precision)
        ? Math.max(0, Math.min(8, Math.trunc(row.precision)))
        : 2;
    const volumePrecision =
      typeof row.amount_precision === 'number' && Number.isFinite(row.amount_precision)
        ? Math.max(0, Math.min(8, Math.trunc(row.amount_precision)))
        : 4;
    items.push({
      id: symbol,
      symbol,
      name: `${baseName || base} / ${quote}`,
      market: 'CRYPTO',
      source: 'gate',
      exchange: 'Gate.io',
      pricePrecision,
      volumePrecision,
    });
  }
  return items;
}

function inferPricePrecisionFromFilter(symbolInfo: {
  filters?: Array<{ filterType?: string; tickSize?: string; stepSize?: string }>;
}): { pricePrecision: number; volumePrecision: number } {
  let pricePrecision = 2;
  let volumePrecision = 4;
  const priceFilter = symbolInfo.filters?.find((f) => f.filterType === 'PRICE_FILTER');
  if (priceFilter?.tickSize) {
    const trimmed = priceFilter.tickSize.replace(/0+$/, '');
    const dot = trimmed.indexOf('.');
    pricePrecision = dot >= 0 ? Math.max(0, trimmed.length - dot - 1) : 0;
  }
  const lotFilter = symbolInfo.filters?.find((f) => f.filterType === 'LOT_SIZE');
  if (lotFilter?.stepSize) {
    const trimmed = lotFilter.stepSize.replace(/0+$/, '');
    const dot = trimmed.indexOf('.');
    volumePrecision = dot >= 0 ? Math.max(0, trimmed.length - dot - 1) : 0;
  }
  return { pricePrecision, volumePrecision };
}

async function fetchBinanceExchangePairs(
  restBaseUrl: string,
  timeoutMs = 3500,
): Promise<Instrument[]> {
  const base = restBaseUrl.replace(/\/$/, '');
  // Only trading symbols, no permission sets: ~55 KB gzipped instead of ~340 KB, which
  // decides whether the list arrives in time over a slow direct link (mainland China).
  const res = await fetch(
    `${base}/api/v3/exchangeInfo?permissions=SPOT&symbolStatus=TRADING&showPermissionSets=false`,
    {
      signal: AbortSignal.timeout(timeoutMs),
    },
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = (await res.json()) as {
    symbols?: Array<{
      symbol: string;
      status: string;
      baseAsset: string;
      quoteAsset: string;
      filters?: Array<{ filterType?: string; tickSize?: string; stepSize?: string }>;
    }>;
  };
  const items: Instrument[] = [];
  for (const s of json.symbols ?? []) {
    if (s.status !== 'TRADING') continue;
    if (!SUPPORTED_CRYPTO_QUOTES.has(s.quoteAsset)) continue;
    const { pricePrecision, volumePrecision } = inferPricePrecisionFromFilter(s);
    items.push({
      id: s.symbol,
      symbol: s.symbol,
      name: `${s.baseAsset} / ${s.quoteAsset}`,
      market: 'CRYPTO',
      source: 'binance',
      exchange: 'Binance',
      pricePrecision,
      volumePrecision,
    });
  }
  return items;
}

async function fetchGateExchangePairs(
  gateRestUrl: string,
  timeoutMs = 5000,
): Promise<Instrument[]> {
  const base = gateRestUrl.replace(/\/$/, '');
  const res = await fetch(`${base}/api/v4/spot/currency_pairs`, {
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = (await res.json()) as unknown;
  return parseGateCurrencyPairs(json);
}

/**
 * Triggers non-blocking background warmup of crypto trading pairs (with Gate.io
 * failover and failure cooldown) so interactive symbol search never stalls.
 */
export function warmupCryptoPairs(options?: CryptoSearchOptions): void {
  const cryptoProvider = options?.cryptoProvider ?? 'binance';
  const binanceRestUrl = (options?.binanceRestUrl || 'https://data-api.binance.vision').trim();
  const gateRestUrl = (options?.gateRestUrl || 'https://api.gateio.ws').trim();
  const key = `${cryptoProvider}|${binanceRestUrl}|${gateRestUrl}`;

  const cacheTtl = cachedPairs?.fallback ? PAIR_FAIL_COOLDOWN_MS : PAIR_CACHE_TTL_MS;
  if (cachedPairs && cachedPairs.key === key && Date.now() - cachedPairs.ts < cacheTtl) {
    return;
  }
  if (inFlightPairsLoad && inFlightPairsLoad.key === key) {
    return;
  }
  const lastFailed = lastFailedAtByKey.get(key);
  if (lastFailed !== undefined && Date.now() - lastFailed < PAIR_FAIL_COOLDOWN_MS) {
    return;
  }

  const promise = (async (): Promise<Instrument[]> => {
    const loaders =
      cryptoProvider === 'gate'
        ? [
            () => fetchGateExchangePairs(gateRestUrl, 30_000),
            () => fetchBinanceExchangePairs(binanceRestUrl, 15_000),
          ]
        : [
            // Background only: generous timeouts so a slow link still gets the full list.
            () => fetchBinanceExchangePairs(binanceRestUrl, 15_000),
            () => fetchGateExchangePairs(gateRestUrl, 30_000),
          ];

    for (const [index, load] of loaders.entries()) {
      try {
        const items = await load();
        if (items.length > 0) {
          cachedPairs = { ts: Date.now(), items, key, fallback: index > 0 };
          lastFailedAtByKey.delete(key);
          return items;
        }
      } catch {
        // try next source
      }
    }

    lastFailedAtByKey.set(key, Date.now());
    return cachedPairs?.items ?? POPULAR_CRYPTO;
  })().finally(() => {
    if (inFlightPairsLoad?.key === key) {
      inFlightPairsLoad = null;
    }
  });

  inFlightPairsLoad = { key, promise };
}

/**
 * Word-start match on a pair name, splitting camelCase too, so "AMD" finds
 * "AMD Ondo Tokenized" but not "AmazingTeamDAO".
 */
function nameHasWordStartingWith(name: string, upperQuery: string): boolean {
  const words = name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  return words.some((w) => w.toUpperCase().startsWith(upperQuery));
}

export async function searchBinance(
  query: string,
  restBaseUrl = 'https://data-api.binance.vision',
  options?: Pick<CryptoSearchOptions, 'gateRestUrl' | 'cryptoProvider'>,
): Promise<Instrument[]> {
  const trimmed = query.trim();
  // Crypto tickers and names are strictly ASCII; skip non-ASCII (e.g. Chinese) queries immediately.
  if (trimmed && /[^\x20-\x7E]/.test(trimmed)) {
    return [];
  }

  warmupCryptoPairs({
    binanceRestUrl: restBaseUrl,
    gateRestUrl: options?.gateRestUrl,
    cryptoProvider: options?.cryptoProvider,
  });

  warmupCryptoContracts(options);

  const q = trimmed.toUpperCase();
  const pairs = cachedPairs?.items ?? POPULAR_CRYPTO;
  if (!q) return pairs.slice(0, 20);

  let contractItems = cachedContracts?.items ?? [];
  if (contractItems.length === 0) {
    const probed = await probeContract(q, (options?.gateRestUrl || 'https://api.gateio.ws').trim());
    if (probed) contractItems = [probed];
  }
  const spot = matchCryptoInstruments(pairs, q);
  const contracts = matchCryptoInstruments(contractItems, q);
  // Spot first within each match class, so "btc" reads BTCUSDT, BTCUSDT.P, …
  return [
    ...spot.exact,
    ...contracts.exact,
    ...spot.startsWith,
    ...contracts.startsWith,
    ...spot.contains,
    ...contracts.contains,
  ].slice(0, 30);
}

function matchCryptoInstruments(
  items: Instrument[],
  q: string,
): { exact: Instrument[]; startsWith: Instrument[]; contains: Instrument[] } {
  const exact: Instrument[] = [];
  const startsWith: Instrument[] = [];
  const contains: Instrument[] = [];
  for (const item of items) {
    const sym = item.symbol.toUpperCase();
    // Contracts match on their pair too: "BTCUSDT" finds BTCUSDT.P.
    const pair = isCryptoContract(sym) ? cryptoPairSymbol(sym) : sym;
    if (sym === q || pair === q || pair === `${q}USDT`) {
      exact.push(item);
    } else if (sym.startsWith(q)) {
      startsWith.push(item);
    } else if (sym.includes(q) || nameHasWordStartingWith(item.name, q)) {
      contains.push(item);
    }
  }
  return { exact, startsWith, contains };
}

/**
 * Where a symbol's REST calls go: contracts (`BTCUSDT.P`, `BTCUSDT_261225`) use the
 * USDⓈ-M futures API, everything else the configured spot endpoint.
 */
export function binanceRestRoute(
  symbol: string,
  spotRestUrl: string,
): { base: string; prefix: string; apiSymbol: string; futures: boolean } {
  if (isCryptoContract(symbol)) {
    return {
      base: BINANCE_FUTURES_REST_URL,
      prefix: '/fapi/v1',
      apiSymbol: binanceFuturesApiSymbol(symbol),
      futures: true,
    };
  }
  return {
    base: spotRestUrl.replace(/\/$/, ''),
    prefix: '/api/v3',
    apiSymbol: symbol.toUpperCase(),
    futures: false,
  };
}

/**
 * Stream base for a symbol: USDⓈ-M futures split streams across `/market/ws`
 * (kline, aggTrade) and `/public/ws` (depth); spot uses the configured endpoint.
 */
export function binanceWsRoute(
  symbol: string,
  spotWsUrl: string,
  channel: BinanceFuturesWsChannel = 'market',
): { base: string; stream: string } {
  if (isCryptoContract(symbol)) {
    return {
      base: channel === 'public' ? BINANCE_FUTURES_PUBLIC_WS_URL : BINANCE_FUTURES_MARKET_WS_URL,
      stream: binanceFuturesApiSymbol(symbol).toLowerCase(),
    };
  }
  return { base: spotWsUrl.replace(/\/$/, ''), stream: symbol.toLowerCase() };
}

/** fetch() that flags fapi as unreachable when a futures request fails at the network level. */
async function fetchMarkingFutures(futures: boolean, url: string, timeoutMs: number): Promise<Response> {
  try {
    return await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    if (futures) markBinanceFuturesUnreachable();
    throw err;
  }
}

export function parseBinanceKlineRow(row: unknown[]): Candle | null {
  if (!Array.isArray(row) || row.length < 6) return null;
  const timestamp = Number(row[0]);
  const open = Number(row[1]);
  const high = Number(row[2]);
  const low = Number(row[3]);
  const close = Number(row[4]);
  const volume = Number(row[5]);
  const turnover = row[7] !== undefined ? Number(row[7]) : 0;

  if (
    !Number.isFinite(timestamp) ||
    !Number.isFinite(open) ||
    !Number.isFinite(high) ||
    !Number.isFinite(low) ||
    !Number.isFinite(close)
  ) {
    return null;
  }

  return {
    timestamp,
    open,
    high,
    low,
    close,
    volume: Number.isFinite(volume) ? volume : 0,
    turnover: Number.isFinite(turnover) ? turnover : 0,
  };
}

export async function fetchBinanceKlines(
  symbol: string,
  timeframe: Timeframe,
  limit = 500,
  endTime?: number,
  restBaseUrl = 'https://data-api.binance.vision',
): Promise<Candle[]> {
  const route = binanceRestRoute(symbol, restBaseUrl);
  const interval = BINANCE_INTERVAL_MAP[timeframe] ?? '1d';
  const clampedLimit = Math.min(Math.max(1, limit), 1000);
  const params = new URLSearchParams({
    symbol: route.apiSymbol,
    interval,
    limit: String(clampedLimit),
  });
  if (endTime && Number.isFinite(endTime)) {
    params.set('endTime', String(Math.floor(endTime) - 1));
  }

  const res = await fetchMarkingFutures(route.futures, `${route.base}${route.prefix}/klines?${params.toString()}`, 10000);
  if (!res.ok) throw new Error(`Binance klines HTTP ${res.status}`);
  const rows = (await res.json()) as unknown[][];
  if (!Array.isArray(rows)) return [];

  const out: Candle[] = [];
  for (const row of rows) {
    const c = parseBinanceKlineRow(row);
    if (c) out.push(c);
  }
  out.sort((a, b) => a.timestamp - b.timestamp);
  return out;
}

/**
 * Turns a `ticker/24hr` or `ticker/tradingDay` row into a Quote. Both report
 * change against `openPrice` (24h ago, or UTC 0:00), so that is the reference
 * price: live ticks merged later then keep the same basis.
 */
export function parseBinanceTickerRow(row: Record<string, string>): Quote | null {
  const sym = row.symbol;
  const price = Number(row.lastPrice);
  if (!sym || !Number.isFinite(price)) return null;
  const open = Number(row.openPrice);
  const reference = Number.isFinite(open) && open > 0 ? open : price;
  const change = price - reference;
  return {
    id: sym,
    symbol: sym,
    name: sym,
    price,
    prevClose: reference,
    change,
    changePercent: reference > 0 ? (change / reference) * 100 : 0,
    high: Number(row.highPrice),
    low: Number(row.lowPrice),
    open: reference,
    volume: Number(row.volume),
    updatedAt: Date.now(),
  };
}

export async function fetchBinanceQuotes(
  symbols: string[],
  restBaseUrl = 'https://data-api.binance.vision',
  basis: CryptoChangeBasis = 'utc0',
): Promise<Record<string, Quote>> {
  if (symbols.length === 0) return {};
  const base = restBaseUrl.replace(/\/$/, '');
  const allSymbols = Array.from(new Set(symbols.map((s) => s.toUpperCase())));
  const uniqueSymbols = allSymbols.filter((s) => !isCryptoContract(s));
  const quotes: Record<string, Quote> = {};
  const contractSymbols = allSymbols.filter((s) => isCryptoContract(s));
  if (contractSymbols.length > 0) {
    Object.assign(quotes, await fetchBinanceFuturesQuotes(contractSymbols, basis));
  }
  // tradingDay with timeZone=0 measures from today's UTC 0:00 open.
  const endpoint = basis === 'utc0' ? 'ticker/tradingDay' : 'ticker/24hr';
  const tz = basis === 'utc0' ? '&timeZone=0' : '';

  const chunkSize = 40;
  for (let i = 0; i < uniqueSymbols.length; i += chunkSize) {
    const chunk = uniqueSymbols.slice(i, i + chunkSize);
    const url = `${base}/api/v3/${endpoint}?symbols=${encodeURIComponent(JSON.stringify(chunk))}${tz}`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rows = (await res.json()) as Array<Record<string, string>>;
      for (const row of rows) {
        const quote = parseBinanceTickerRow(row);
        if (quote) quotes[quote.symbol] = quote;
      }
    } catch {
      // Fallback: fetch individually so one unknown symbol doesn't fail the batch
      await Promise.allSettled(
        chunk.map(async (sym) => {
          const r = await fetch(`${base}/api/v3/${endpoint}?symbol=${encodeURIComponent(sym)}${tz}`, {
            signal: AbortSignal.timeout(5000),
          });
          if (!r.ok) return;
          const quote = parseBinanceTickerRow((await r.json()) as Record<string, string>);
          if (quote) quotes[sym] = quote;
        }),
      );
    }
  }

  return quotes;
}

/** UTC-day open per contract, so futures quotes can use the same 0:00 UTC basis as spot. */
const utc0OpenBySymbol = new Map<string, { day: number; open: number }>();

async function fetchFuturesUtc0Open(apiSymbol: string): Promise<number | null> {
  const day = Math.floor(Date.now() / 86_400_000);
  const cached = utc0OpenBySymbol.get(apiSymbol);
  if (cached && cached.day === day) return cached.open;
  const res = await fetch(
    `${BINANCE_FUTURES_REST_URL}/fapi/v1/klines?symbol=${encodeURIComponent(apiSymbol)}&interval=1d&limit=1`,
    { signal: AbortSignal.timeout(5000) },
  );
  if (!res.ok) return null;
  const rows = (await res.json()) as unknown[][];
  const bar = Array.isArray(rows) && rows.length > 0 ? parseBinanceKlineRow(rows[rows.length - 1]) : null;
  if (!bar || !(bar.open > 0)) return null;
  utc0OpenBySymbol.set(apiSymbol, { day: Math.floor(bar.timestamp / 86_400_000), open: bar.open });
  return bar.open;
}

/** Futures has no `ticker/tradingDay`; take the 24h ticker and re-base it on the UTC-day open when asked. */
async function fetchBinanceFuturesQuotes(
  symbols: string[],
  basis: CryptoChangeBasis,
): Promise<Record<string, Quote>> {
  const quotes: Record<string, Quote> = {};
  await Promise.allSettled(
    symbols.map(async (sym) => {
      const apiSymbol = binanceFuturesApiSymbol(sym);
      const res = await fetchMarkingFutures(
        true,
        `${BINANCE_FUTURES_REST_URL}/fapi/v1/ticker/24hr?symbol=${encodeURIComponent(apiSymbol)}`,
        6000,
      );
      if (!res.ok) return;
      const quote = parseBinanceTickerRow((await res.json()) as Record<string, string>);
      if (!quote) return;
      let reference = quote.prevClose;
      if (basis === 'utc0') {
        const open = await fetchFuturesUtc0Open(apiSymbol).catch(() => null);
        if (open) reference = open;
      }
      const change = quote.price - reference;
      quotes[sym] = {
        ...quote,
        id: sym,
        symbol: sym,
        name: sym,
        prevClose: reference,
        open: reference,
        change,
        changePercent: reference > 0 ? (change / reference) * 100 : 0,
      };
    }),
  );
  return quotes;
}

export function subscribeBinanceKline(
  symbol: string,
  timeframe: Timeframe,
  wsBaseUrl: string,
  onCandle: (candle: Candle) => void,
): () => void {
  const interval = BINANCE_INTERVAL_MAP[timeframe] ?? '1d';
  const wsRoute = binanceWsRoute(symbol, wsBaseUrl, 'market');
  const streamUrl = `${wsRoute.base}/${wsRoute.stream}@kline_${interval}`;

  let stopped = false;
  let ws: WebSocket | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;

  const connect = () => {
    if (stopped) return;
    try {
      ws = new WebSocket(streamUrl);
    } catch {
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      attempt = 0;
    };

    ws.onmessage = (event) => {
      if (stopped) return;
      try {
        const msg = JSON.parse(String(event.data)) as {
          k?: {
            t: number;
            o: string;
            h: string;
            l: string;
            c: string;
            v: string;
            q?: string;
          };
        };
        const k = msg?.k;
        if (!k) return;
        const candle: Candle = {
          timestamp: Number(k.t),
          open: Number(k.o),
          high: Number(k.h),
          low: Number(k.l),
          close: Number(k.c),
          volume: Number(k.v),
          turnover: k.q ? Number(k.q) : 0,
        };
        if (Number.isFinite(candle.timestamp) && Number.isFinite(candle.close)) {
          onCandle(candle);
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onerror = () => {
      // handled in onclose
    };

    ws.onclose = () => {
      ws = null;
      if (!stopped) scheduleReconnect();
    };
  };

  const scheduleReconnect = () => {
    if (stopped) return;
    const delay = Math.min(1000 * Math.pow(2, attempt), 15000);
    attempt += 1;
    retryTimer = setTimeout(connect, delay);
  };

  connect();

  return () => {
    stopped = true;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
      if (ws) {
      try {
        ws.close();
      } catch {
        // ignore
      }
      ws = null;
    }
  };
}

function parseBinanceDepthSide(
  rows: unknown,
  side: 'bid' | 'ask',
): OrderBookLevel[] {
  if (!Array.isArray(rows)) return [];
  const levels: OrderBookLevel[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const price = Number(row[0]);
    const volume = Number(row[1]);
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(volume) || volume <= 0) {
      continue;
    }
    levels.push({ price, volume });
  }
  levels.sort((a, b) => (side === 'bid' ? b.price - a.price : a.price - b.price));
  return levels;
}

export function parseBinanceDepthPayload(
  raw: unknown,
): { bids: OrderBookLevel[]; asks: OrderBookLevel[] } | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as { bids?: unknown; asks?: unknown };
  const bids = parseBinanceDepthSide(obj.bids, 'bid');
  const asks = parseBinanceDepthSide(obj.asks, 'ask');
  if (bids.length === 0 && asks.length === 0) return null;
  return { bids, asks };
}

export function parseBinanceAggTrade(raw: unknown): TradeTick | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as {
    a?: unknown;
    p?: unknown;
    q?: unknown;
    T?: unknown;
    m?: unknown;
  };
  const price = Number(obj.p);
  const volume = Number(obj.q);
  const time = Number(obj.T);
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(volume) || volume <= 0) {
    return null;
  }
  const safeTime = Number.isFinite(time) && time > 0 ? time : Date.now();
  const id = obj.a !== undefined && obj.a !== null ? String(obj.a) : `${safeTime}-${price}-${volume}`;
  // m === true means the buyer was the market maker -> sell taker (aggressor sold)
  const side: TradeTick['side'] = obj.m === true ? 'sell' : obj.m === false ? 'buy' : 'neutral';
  return { id, time: safeTime, price, volume, side };
}

/** Depth fetched for the order book panel; wide enough for coarse price grouping. */
export const BINANCE_BOOK_DEPTH = 1000;

/** Futures depth only accepts these limits. */
const FUTURES_DEPTH_LIMITS = [5, 10, 20, 50, 100, 500, 1000];

export async function fetchBinanceOrderBook(
  symbol: string,
  limit = 20,
  restBaseUrl = 'https://data-api.binance.vision',
): Promise<{ bids: OrderBookLevel[]; asks: OrderBookLevel[]; lastUpdateId?: number }> {
  const route = binanceRestRoute(symbol, restBaseUrl);
  const clamped = route.futures
    ? FUTURES_DEPTH_LIMITS.find((n) => n >= limit) ?? 1000
    : Math.min(Math.max(5, limit), 5000);
  const url = `${route.base}${route.prefix}/depth?symbol=${encodeURIComponent(route.apiSymbol)}&limit=${clamped}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`Binance depth HTTP ${res.status}`);
  const json = (await res.json()) as unknown;
  const parsed = parseBinanceDepthPayload(json);
  if (!parsed) throw new Error('Binance depth empty');
  const lastUpdateId = Number((json as { lastUpdateId?: unknown }).lastUpdateId);
  return Number.isFinite(lastUpdateId) ? { ...parsed, lastUpdateId } : parsed;
}

export interface BinanceDepthDiff {
  firstUpdateId: number;
  finalUpdateId: number;
  /** Futures only (`pu`): final update id of the previous event, used to chain events. */
  prevFinalUpdateId?: number;
  bids: Array<[number, number]>;
  asks: Array<[number, number]>;
}

function parseDiffSide(rows: unknown): Array<[number, number]> {
  if (!Array.isArray(rows)) return [];
  const out: Array<[number, number]> = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const price = Number(row[0]);
    const qty = Number(row[1]);
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(qty) || qty < 0) continue;
    out.push([price, qty]);
  }
  return out;
}

/** Parses a `<symbol>@depth` diff event (qty 0 = level removed). */
export function parseBinanceDepthDiff(raw: unknown): BinanceDepthDiff | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as { e?: unknown; U?: unknown; u?: unknown; pu?: unknown; b?: unknown; a?: unknown };
  const firstUpdateId = Number(obj.U);
  const finalUpdateId = Number(obj.u);
  if (!Number.isFinite(firstUpdateId) || !Number.isFinite(finalUpdateId)) return null;
  const prevFinalUpdateId = obj.pu === undefined ? undefined : Number(obj.pu);
  return {
    firstUpdateId,
    finalUpdateId,
    ...(prevFinalUpdateId !== undefined && Number.isFinite(prevFinalUpdateId) ? { prevFinalUpdateId } : {}),
    bids: parseDiffSide(obj.b),
    asks: parseDiffSide(obj.a),
  };
}

/**
 * Local order book maintained from a REST snapshot + diff stream, following
 * Binance's documented sync procedure.
 */
export class BinanceLocalBook {
  private bids = new Map<number, number>();
  private asks = new Map<number, number>();
  private lastUpdateId = -1;
  /** Futures: whether an event has been applied since the snapshot (then `pu` must chain). */
  private chained = false;

  get synced(): boolean {
    return this.lastUpdateId >= 0;
  }

  reset(): void {
    this.bids.clear();
    this.asks.clear();
    this.lastUpdateId = -1;
    this.chained = false;
  }

  loadSnapshot(snapshot: {
    bids: OrderBookLevel[];
    asks: OrderBookLevel[];
    lastUpdateId: number;
  }): void {
    this.bids = new Map(snapshot.bids.map((l) => [l.price, l.volume]));
    this.asks = new Map(snapshot.asks.map((l) => [l.price, l.volume]));
    this.lastUpdateId = snapshot.lastUpdateId;
    this.chained = false;
  }

  /** 'gap' means updates were missed and a fresh snapshot is required. */
  apply(diff: BinanceDepthDiff): 'applied' | 'stale' | 'gap' {
    if (!this.synced) return 'gap';
    if (diff.prevFinalUpdateId !== undefined) {
      // Futures: first event must straddle the snapshot id, later ones chain via `pu`.
      if (diff.finalUpdateId < this.lastUpdateId) return 'stale';
      const continues = diff.prevFinalUpdateId === this.lastUpdateId;
      if (this.chained ? !continues : diff.firstUpdateId > this.lastUpdateId && !continues) {
        return 'gap';
      }
      this.chained = true;
    } else {
      if (diff.finalUpdateId <= this.lastUpdateId) return 'stale';
      if (diff.firstUpdateId > this.lastUpdateId + 1) return 'gap';
    }
    for (const [price, qty] of diff.bids) {
      if (qty === 0) this.bids.delete(price);
      else this.bids.set(price, qty);
    }
    for (const [price, qty] of diff.asks) {
      if (qty === 0) this.asks.delete(price);
      else this.asks.set(price, qty);
    }
    this.lastUpdateId = diff.finalUpdateId;
    return 'applied';
  }

  top(limit: number): { bids: OrderBookLevel[]; asks: OrderBookLevel[] } {
    const pick = (map: Map<number, number>, side: 'bid' | 'ask') => {
      const prices = Array.from(map.keys()).sort((a, b) => (side === 'bid' ? b - a : a - b));
      // Levels far outside the snapshot window only ever come from diffs and are
      // incomplete; drop them so the map cannot grow without bound.
      if (prices.length > limit * 2) {
        for (const p of prices.slice(limit * 2)) map.delete(p);
      }
      return prices.slice(0, limit).map((price) => ({ price, volume: map.get(price)! }));
    };
    return { bids: pick(this.bids, 'bid'), asks: pick(this.asks, 'ask') };
  }
}

export async function fetchBinanceRecentTrades(
  symbol: string,
  limit = 40,
  restBaseUrl = 'https://data-api.binance.vision',
): Promise<TradeTick[]> {
  const route = binanceRestRoute(symbol, restBaseUrl);
  const clamped = Math.min(Math.max(1, limit), 100);
  const url = `${route.base}${route.prefix}/aggTrades?symbol=${encodeURIComponent(route.apiSymbol)}&limit=${clamped}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`Binance aggTrades HTTP ${res.status}`);
  const rows = (await res.json()) as unknown;
  if (!Array.isArray(rows)) return [];
  const trades: TradeTick[] = [];
  for (const row of rows) {
    const t = parseBinanceAggTrade(row);
    if (t) trades.push(t);
  }
  trades.sort((a, b) => b.time - a.time);
  return trades.slice(0, 50);
}

export function subscribeBinanceOrderBook(
  symbol: string,
  wsBaseUrl: string,
  restBaseUrl: string,
  instrument: Instrument,
  onSnapshot: (snapshot: OrderBookSnapshot) => void,
  onError?: (err: Error) => void,
): () => void {
  const depthRoute = binanceWsRoute(symbol, wsBaseUrl, 'public');
  const tradeRoute = binanceWsRoute(symbol, wsBaseUrl, 'market');
  const depthUrl = `${depthRoute.base}/${depthRoute.stream}@depth@100ms`;
  const tradeUrl = `${tradeRoute.base}/${tradeRoute.stream}@aggTrade`;

  let stopped = false;
  let depthWs: WebSocket | null = null;
  let tradeWs: WebSocket | null = null;
  let depthRetryTimer: ReturnType<typeof setTimeout> | null = null;
  let tradeRetryTimer: ReturnType<typeof setTimeout> | null = null;
  let snapshotRetryTimer: ReturnType<typeof setTimeout> | null = null;
  let emitTimer: ReturnType<typeof setTimeout> | null = null;
  let depthAttempt = 0;
  let tradeAttempt = 0;
  let snapshotAttempt = 0;
  let snapshotInFlight = false;
  let hasReceivedData = false;
  let restFailed = false;

  // Local book: REST snapshot + diff stream (the partial-depth stream only carries 20 levels,
  // which is far too shallow for coarse price grouping).
  const book = new BinanceLocalBook();
  let pendingDiffs: BinanceDepthDiff[] = [];
  const MAX_PENDING_DIFFS = 3000;

  let currentBids: OrderBookLevel[] = [];
  let currentAsks: OrderBookLevel[] = [];
  let currentTrades: TradeTick[] = [];
  let lastPrice: number | undefined;
  let lastEmitAt = 0;

  const flushEmit = () => {
    emitTimer = null;
    if (stopped) return;
    if (book.synced) {
      const top = book.top(BINANCE_BOOK_DEPTH);
      currentBids = top.bids;
      currentAsks = top.asks;
    }
    if (currentBids.length === 0 && currentAsks.length === 0) return;
    lastEmitAt = Date.now();
    onSnapshot({
      instrumentId: instrument.id,
      source: 'binance',
      sourceLabel: 'Binance',
      transport: 'ws',
      depthKind: 'l2',
      unitLabel: '',
      bids: currentBids,
      asks: currentAsks,
      lastPrice: lastPrice ?? currentTrades[0]?.price,
      trades: currentTrades,
      supportsTrades: true,
      updatedAt: lastEmitAt,
    });
  };

  const scheduleEmit = (immediate = false) => {
    if (stopped) return;
    if (immediate) {
      if (emitTimer) {
        clearTimeout(emitTimer);
        emitTimer = null;
      }
      flushEmit();
      return;
    }
    const elapsed = Date.now() - lastEmitAt;
    if (elapsed >= 120) {
      if (emitTimer) {
        clearTimeout(emitTimer);
        emitTimer = null;
      }
      flushEmit();
    } else if (!emitTimer) {
      emitTimer = setTimeout(flushEmit, Math.max(20, 120 - elapsed));
    }
  };

  const bufferDiff = (diff: BinanceDepthDiff) => {
    pendingDiffs.push(diff);
    if (pendingDiffs.length > MAX_PENDING_DIFFS) pendingDiffs.shift();
  };

  const requestSnapshot = () => {
    if (stopped || snapshotInFlight || snapshotRetryTimer) return;
    snapshotInFlight = true;
    fetchBinanceOrderBook(symbol, BINANCE_BOOK_DEPTH, restBaseUrl)
      .then((snap) => {
        snapshotInFlight = false;
        if (stopped) return;
        hasReceivedData = true;
        // Show the snapshot right away even if it still has to catch up with the stream.
        currentBids = snap.bids;
        currentAsks = snap.asks;
        if (snap.lastUpdateId === undefined) {
          scheduleEmit(true);
          return;
        }
        book.loadSnapshot({ bids: snap.bids, asks: snap.asks, lastUpdateId: snap.lastUpdateId });
        const buffered = pendingDiffs;
        pendingDiffs = [];
        for (let i = 0; i < buffered.length; i++) {
          if (book.apply(buffered[i]) === 'gap') {
            // Snapshot is older than the buffered stream; keep buffering and fetch again.
            book.reset();
            pendingDiffs = buffered.slice(i);
            const delay = Math.min(500 * Math.pow(2, snapshotAttempt), 5000);
            snapshotAttempt += 1;
            snapshotRetryTimer = setTimeout(() => {
              snapshotRetryTimer = null;
              requestSnapshot();
            }, delay);
            break;
          }
        }
        if (book.synced) snapshotAttempt = 0;
        scheduleEmit(true);
      })
      .catch(() => {
        snapshotInFlight = false;
        if (stopped) return;
        if (!hasReceivedData) restFailed = true;
        const delay = Math.min(1000 * Math.pow(2, snapshotAttempt), 15000);
        snapshotAttempt += 1;
        snapshotRetryTimer = setTimeout(() => {
          snapshotRetryTimer = null;
          requestSnapshot();
        }, delay);
      });
  };

  requestSnapshot();
  void fetchBinanceRecentTrades(symbol, 40, restBaseUrl)
    .then((trades) => {
      if (stopped || trades.length === 0) return;
      currentTrades = trades;
      lastPrice = trades[0]?.price;
      scheduleEmit();
    })
    .catch(() => {
      // trades are optional
    });

  const scheduleDepthReconnect = () => {
    if (stopped) return;
    const delay = Math.min(1000 * Math.pow(2, depthAttempt), 15000);
    depthAttempt += 1;
    depthRetryTimer = setTimeout(connectDepth, delay);
  };

  const connectDepth = () => {
    if (stopped) return;
    try {
      depthWs = new WebSocket(depthUrl);
    } catch {
      if (!hasReceivedData && restFailed && onError) {
        onError(new Error('Binance order book WebSocket failed'));
        return;
      }
      scheduleDepthReconnect();
      return;
    }

    depthWs.onopen = () => {
      depthAttempt = 0;
    };

    depthWs.onmessage = (event) => {
      if (stopped) return;
      try {
        const msg = JSON.parse(String(event.data)) as unknown;
        const diff = parseBinanceDepthDiff(msg);
        if (!diff) return;
        if (!book.synced) {
          bufferDiff(diff);
          requestSnapshot();
          return;
        }
        const result = book.apply(diff);
        if (result === 'gap') {
          book.reset();
          pendingDiffs = [diff];
          requestSnapshot();
          return;
        }
        if (result === 'applied') {
          hasReceivedData = true;
          scheduleEmit();
        }
      } catch {
        // ignore malformed frames
      }
    };

    depthWs.onerror = () => {
      // handled in onclose
    };

    depthWs.onclose = () => {
      depthWs = null;
      if (stopped) return;
      // Updates are lost while disconnected; resync from a fresh snapshot after reconnecting.
      book.reset();
      pendingDiffs = [];
      if (!hasReceivedData && restFailed && depthAttempt >= 1 && onError) {
        onError(new Error('Binance order book unreachable'));
        return;
      }
      scheduleDepthReconnect();
    };
  };

  const scheduleTradeReconnect = () => {
    if (stopped) return;
    const delay = Math.min(1500 * Math.pow(2, tradeAttempt), 20000);
    tradeAttempt += 1;
    tradeRetryTimer = setTimeout(connectTrade, delay);
  };

  const connectTrade = () => {
    if (stopped) return;
    try {
      tradeWs = new WebSocket(tradeUrl);
    } catch {
      scheduleTradeReconnect();
      return;
    }

    tradeWs.onopen = () => {
      tradeAttempt = 0;
    };

    tradeWs.onmessage = (event) => {
      if (stopped) return;
      try {
        const msg = JSON.parse(String(event.data)) as unknown;
        const tick = parseBinanceAggTrade(msg);
        if (!tick) return;
        lastPrice = tick.price;
        if (!currentTrades.some((t) => t.id === tick.id)) {
          currentTrades = [tick, ...currentTrades].slice(0, 50);
        }
        scheduleEmit();
      } catch {
        // ignore malformed frames
      }
    };

    tradeWs.onerror = () => {
      // handled in onclose
    };

    tradeWs.onclose = () => {
      tradeWs = null;
      if (!stopped) scheduleTradeReconnect();
    };
  };

  connectDepth();
  connectTrade();

  return () => {
    stopped = true;
    if (depthRetryTimer) clearTimeout(depthRetryTimer);
    if (tradeRetryTimer) clearTimeout(tradeRetryTimer);
    if (snapshotRetryTimer) clearTimeout(snapshotRetryTimer);
    if (emitTimer) clearTimeout(emitTimer);
    snapshotRetryTimer = null;
    depthRetryTimer = null;
    tradeRetryTimer = null;
    emitTimer = null;
    if (depthWs) {
      try {
        depthWs.close();
      } catch {
        // ignore
      }
      depthWs = null;
    }
    if (tradeWs) {
      try {
        tradeWs.close();
      } catch {
        // ignore
      }
      tradeWs = null;
    }
  };
}
