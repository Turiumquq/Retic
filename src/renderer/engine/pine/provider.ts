import type { IProvider, ISymbolInfo, Kline } from 'pinets';
import type { Candle, Instrument, SecurityKlineRequest, Timeframe } from '../../../shared/types.js';
import { parseTimeframe } from '../../../shared/timeframeUtils.js';

export interface PineSymbolContext {
  ticker: string;
  market: string;
  exchange: string;
  timeframe?: Timeframe;
  instrument?: Pick<Instrument, 'id' | 'symbol' | 'market' | 'source' | 'secid' | 'exchange'>;
}

export type SecurityKlinesFetcher = (req: SecurityKlineRequest) => Promise<Candle[]>;

interface SecurityCacheEntry {
  expiresAt: number;
  candles: Candle[];
}

const SECURITY_CACHE = new Map<string, SecurityCacheEntry>();
const SECURITY_INFLIGHT = new Map<string, Promise<Candle[]>>();
const CACHE_OK_TTL_MS = 60_000;
const CACHE_EMPTY_TTL_MS = 30_000;

export function clearPineSecurityCache(): void {
  SECURITY_CACHE.clear();
  SECURITY_INFLIGHT.clear();
}

export function reticTimeframeToPine(tf?: Timeframe): string {
  if (!tf) return 'D';
  const parsed = parseTimeframe(tf);
  if (!parsed) return 'D';
  switch (parsed.unit) {
    case 'm':
      return String(parsed.span);
    case 'h':
      return String(parsed.span * 60);
    case 'd':
      return parsed.span === 1 ? 'D' : `${parsed.span}D`;
    case 'w':
      return parsed.span === 1 ? 'W' : `${parsed.span}W`;
    case 'M':
      return parsed.span === 1 ? 'M' : `${parsed.span}M`;
  }
}

export function pineTimeframeToRetic(pineTf: string | undefined, fallback: Timeframe = '1d'): Timeframe {
  const raw = (pineTf ?? '').trim();
  if (!raw) return fallback;
  const upper = raw.toUpperCase();

  // Pure minutes (Pine convention: "1", "5", "15", "60", "240")
  if (/^\d+$/.test(upper)) {
    const mins = Number(upper);
    if (mins > 0 && mins % 60 === 0) {
      return `${mins / 60}h` as Timeframe;
    }
    return `${Math.max(1, mins)}m` as Timeframe;
  }

  // Already Retic-style lowercase/uppercase: 5m, 15m, 1h, 4h, 1d, 1w, 1M
  const mMatch = /^(\d+)m$/i.exec(raw);
  if (mMatch && raw.endsWith('m')) {
    return `${Math.max(1, Number(mMatch[1]))}m` as Timeframe;
  }
  const hMatch = /^(\d+)H$/.exec(upper);
  if (hMatch) {
    return `${Math.max(1, Number(hMatch[1]))}h` as Timeframe;
  }
  const dMatch = /^(\d*)D$/.exec(upper);
  if (dMatch) {
    return `${Math.max(1, Number(dMatch[1] || '1'))}d` as Timeframe;
  }
  const wMatch = /^(\d*)W$/.exec(upper);
  if (wMatch) {
    return `${Math.max(1, Number(wMatch[1] || '1'))}w` as Timeframe;
  }
  const moMatch = /^(\d*)M$/.exec(raw);
  if (moMatch) {
    return `${Math.max(1, Number(moMatch[1] || '1'))}M` as Timeframe;
  }

  return fallback;
}

export function inferCurrencyPair(
  rawTicker: string,
  market: string,
): { basecurrency: string; currency: string; cleanTicker: string } {
  const noPrefix = rawTicker.includes(':') ? rawTicker.split(':').pop()! : rawTicker;
  let clean = noPrefix.trim().toUpperCase();
  clean = clean.replace(/_OI$/i, '');
  clean = clean.replace(/\.P$/i, '');
  clean = clean.replace(/_\d{6}$/, '');

  const m = market.toUpperCase();
  if (m === 'CRYPTO' || /(?:USDT|USDC|FDUSD|BUSD|USD|BTC|ETH)$/.test(clean)) {
    const sep = clean.includes('_') ? '_' : clean.includes('-') ? '-' : clean.includes('/') ? '/' : '';
    if (sep) {
      const [base, quote] = clean.split(sep);
      if (base && quote) {
        return { basecurrency: base, currency: quote, cleanTicker: clean };
      }
    }
    for (const quote of ['USDT', 'USDC', 'FDUSD', 'BUSD', 'USD', 'BTC', 'ETH', 'EUR']) {
      if (clean.endsWith(quote) && clean.length > quote.length) {
        return {
          basecurrency: clean.slice(0, clean.length - quote.length),
          currency: quote,
          cleanTicker: clean,
        };
      }
    }
  }

  if (m === 'FOREX' && clean.length === 6) {
    return { basecurrency: clean.slice(0, 3), currency: clean.slice(3), cleanTicker: clean };
  }
  if (m === 'CN_A' || m === 'FUTURES') {
    return { basecurrency: clean, currency: 'CNY', cleanTicker: clean };
  }
  if (m === 'HK') {
    return { basecurrency: clean, currency: 'HKD', cleanTicker: clean };
  }
  if (m === 'US') {
    return { basecurrency: clean, currency: 'USD', cleanTicker: clean };
  }
  return { basecurrency: clean || 'BTC', currency: 'USD', cleanTicker: clean };
}

export function inferTimezoneForMarket(market: string): string {
  switch (market.toUpperCase()) {
    case 'US':
      return 'America/New_York';
    case 'CN_A':
    case 'FUTURES':
      return 'Asia/Shanghai';
    case 'HK':
      return 'Asia/Hong_Kong';
    case 'CRYPTO':
    case 'FOREX':
    default:
      return 'UTC';
  }
}

function buildSymbolInfo(tickerId: string, ctx?: PineSymbolContext): ISymbolInfo {
  const hasPrefix = tickerId.includes(':');
  const prefix = hasPrefix
    ? tickerId.split(':')[0].toUpperCase()
    : (ctx?.exchange || 'RETIC').toUpperCase();
  const rawTicker = hasPrefix ? tickerId.split(':').slice(1).join(':') : tickerId;
  const market = ctx?.market || (rawTicker.endsWith('_OI') ? 'CRYPTO' : '');
  const { basecurrency, currency, cleanTicker } = inferCurrencyPair(rawTicker, market);
  const fullTickerId = hasPrefix ? tickerId : `${prefix}:${rawTicker}`;
  const timezone = inferTimezoneForMarket(market);
  const type =
    market === 'CRYPTO'
      ? 'crypto'
      : market === 'FOREX'
        ? 'forex'
        : market === 'FUTURES'
          ? 'futures'
          : market === 'INDEX'
            ? 'index'
            : 'stock';

  return {
    current_contract: '',
    description: rawTicker,
    isin: '',
    main_tickerid: fullTickerId,
    prefix,
    root: basecurrency || cleanTicker,
    ticker: rawTicker,
    tickerid: fullTickerId,
    type,
    basecurrency,
    country: market === 'CN_A' ? 'CN' : market === 'HK' ? 'HK' : market === 'US' ? 'US' : '',
    currency,
    timezone,
    employees: 0,
    industry: '',
    sector: '',
    shareholders: 0,
    shares_outstanding_float: 0,
    shares_outstanding_total: 0,
    expiration_date: 0,
    session: 'regular',
    volumetype: 'base',
    mincontract: 1,
    minmove: 1,
    mintick: 0.01,
    pointvalue: 1,
    pricescale: 100,
    recommendations_buy: 0,
    recommendations_buy_strong: 0,
    recommendations_date: 0,
    recommendations_hold: 0,
    recommendations_sell: 0,
    recommendations_sell_strong: 0,
    recommendations_total: 0,
    target_price_average: 0,
    target_price_date: 0,
    target_price_estimates: 0,
    target_price_high: 0,
    target_price_low: 0,
    target_price_median: 0,
  };
}

function alignOiCandlesToPrimary(
  oiCandles: Candle[],
  primaryCandles: Candle[],
  timeframe: Timeframe,
): Candle[] {
  if (oiCandles.length === 0 || primaryCandles.length === 0) return oiCandles;
  const approxMin = parseTimeframe(timeframe)?.approxMinutes ?? 1;
  const barDurMs = Math.max(60_000, approxMin * 60_000);
  // Allow carrying 5m OI across 1m bars and carrying the last closed OI onto the live forming bar.
  const maxCarryMs = Math.max(barDurMs * 2, 10 * 60_000);

  const out: Candle[] = [];
  let oiIdx = -1;
  for (const bar of primaryCandles) {
    while (
      oiIdx + 1 < oiCandles.length &&
      oiCandles[oiIdx + 1].timestamp <= bar.timestamp
    ) {
      oiIdx++;
    }
    if (oiIdx < 0) continue;
    const src = oiCandles[oiIdx];
    if (src.timestamp === bar.timestamp) {
      out.push(src);
    } else if (bar.timestamp - src.timestamp <= maxCarryMs) {
      out.push({
        timestamp: bar.timestamp,
        open: src.close,
        high: src.close,
        low: src.close,
        close: src.close,
        volume: 0,
      });
    }
  }
  return out.length > 0 ? out : oiCandles;
}

function candlesToKlines(candles: Candle[], timeframe: Timeframe, lastBarClosed = false): Kline[] {
  const approxMin = parseTimeframe(timeframe)?.approxMinutes ?? 1;
  const dur = Math.max(60_000, approxMin * 60_000);
  const lastIdx = candles.length - 1;
  return candles.map((c, idx) => {
    const nextTs = idx + 1 < candles.length ? candles[idx + 1].timestamp : c.timestamp + dur;
    let closeTime = Math.max(c.timestamp, Math.min(nextTs - 1, c.timestamp + dur - 1));
    // A bar known to be closed (a stock's daily bar after the session) must not end in the future,
    // or barstate.isconfirmed stays false on it.
    if (lastBarClosed && idx === lastIdx) closeTime = Math.max(c.timestamp, Math.min(closeTime, Date.now() - 1));
    return {
      openTime: c.timestamp,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: c.volume ?? 0,
      closeTime,
      quoteAssetVolume: c.turnover ?? 0,
      numberOfTrades: 0,
      takerBuyBaseAssetVolume: 0,
      takerBuyQuoteAssetVolume: 0,
      ignore: 0,
    };
  });
}

function getDefaultSecurityFetcher(): SecurityKlinesFetcher | undefined {
  const g = globalThis as unknown as {
    window?: { tradingAPI?: { getSecurityKlines?: SecurityKlinesFetcher } };
  };
  return g.window?.tradingAPI?.getSecurityKlines;
}

export class ReticPineProvider implements IProvider {
  private readonly primaryCandles: Candle[];
  private readonly primaryTickerId: string;
  private readonly primaryPineTf: string;
  private readonly primaryTimeframe: Timeframe;
  private readonly symbolCtx: PineSymbolContext;
  private readonly fetcher?: SecurityKlinesFetcher;
  readonly missingSymbols = new Set<string>();
  private readonly lastBarClosed: boolean;

  constructor(
    candles: Candle[],
    symbolCtx: PineSymbolContext,
    fetcher?: SecurityKlinesFetcher,
    opts?: { lastBarClosed?: boolean },
  ) {
    this.lastBarClosed = opts?.lastBarClosed ?? false;
    this.primaryCandles = candles;
    this.symbolCtx = symbolCtx;
    this.primaryTimeframe = symbolCtx.timeframe ?? '1d';
    this.primaryPineTf = reticTimeframeToPine(this.primaryTimeframe);
    const prefix = (symbolCtx.exchange || 'RETIC').toUpperCase();
    const ticker = symbolCtx.ticker || 'SYMBOL';
    this.primaryTickerId = ticker.includes(':') ? ticker : `${prefix}:${ticker}`;
    this.fetcher = fetcher ?? getDefaultSecurityFetcher();
  }

  getTickerId(): string {
    return this.primaryTickerId;
  }

  getPineTimeframe(): string {
    return this.primaryPineTf;
  }

  configure(): void {
    // No external config required
  }

  async getSymbolInfo(tickerId: string): Promise<ISymbolInfo> {
    const normalized = tickerId || this.primaryTickerId;
    const isPrimary = this.isSameSymbol(normalized);
    return buildSymbolInfo(normalized, isPrimary ? this.symbolCtx : undefined);
  }

  private isSameSymbol(tickerId: string): boolean {
    if (!tickerId) return true;
    const a = tickerId.trim().toUpperCase();
    const b = this.primaryTickerId.trim().toUpperCase();
    if (a === b) return true;
    const aShort = a.includes(':') ? a.split(':').pop()! : a;
    const bShort = b.includes(':') ? b.split(':').pop()! : b;
    return aShort === bShort;
  }

  async getMarketData(
    tickerId: string,
    timeframe: string,
    limit?: number,
  ): Promise<Kline[]> {
    const reqTf = pineTimeframeToRetic(timeframe, this.primaryTimeframe);
    const sameSymbol = this.isSameSymbol(tickerId);
    const sameTf = reqTf === this.primaryTimeframe;

    if (sameSymbol && sameTf) {
      return candlesToKlines(this.primaryCandles, this.primaryTimeframe, this.lastBarClosed);
    }

    if (!this.fetcher) {
      this.missingSymbols.add(tickerId || this.primaryTickerId);
      return [];
    }

    const reqSymbol = sameSymbol ? '' : tickerId;
    const reqLimit = Math.max(limit ?? 500, this.primaryCandles.length, 300);
    const cacheKey = `${reqSymbol || this.symbolCtx.instrument?.id || this.primaryTickerId}::${reqTf}`;
    const now = Date.now();
    const cached = SECURITY_CACHE.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      if (cached.candles.length === 0) {
        this.missingSymbols.add(tickerId || this.primaryTickerId);
      }
      return candlesToKlines(cached.candles, reqTf);
    }

    let pending = SECURITY_INFLIGHT.get(cacheKey);
    if (!pending) {
      pending = this.fetcher({
        symbol: reqSymbol,
        timeframe: reqTf,
        limit: reqLimit,
        currentInstrument: this.symbolCtx.instrument,
      })
        .then((rows) => {
          const valid = Array.isArray(rows) ? rows : [];
          SECURITY_CACHE.set(cacheKey, {
            candles: valid,
            expiresAt: Date.now() + (valid.length > 0 ? CACHE_OK_TTL_MS : CACHE_EMPTY_TTL_MS),
          });
          return valid;
        })
        .catch(() => {
          SECURITY_CACHE.set(cacheKey, {
            candles: [],
            expiresAt: Date.now() + CACHE_EMPTY_TTL_MS,
          });
          return [];
        })
        .finally(() => {
          SECURITY_INFLIGHT.delete(cacheKey);
        });
      SECURITY_INFLIGHT.set(cacheKey, pending);
    }

    const rawCandles = await pending;
    if (rawCandles.length === 0) {
      this.missingSymbols.add(tickerId || this.primaryTickerId);
      return [];
    }
    const isOi = tickerId.toUpperCase().endsWith('_OI');
    const aligned =
      sameTf && isOi
        ? alignOiCandlesToPrimary(rawCandles, this.primaryCandles, reqTf)
        : rawCandles;
    return candlesToKlines(aligned, reqTf);
  }
}
