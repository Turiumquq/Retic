import path from 'node:path';
import type {
  AppSettings,
  BuiltinTimeframe,
  Candle,
  CryptoChangeBasis,
  DataSourceHealth,
  ExtendedHoursQuote,
  Instrument,
  KlineRequestParams,
  MarketCategory,
  OrderBookSnapshot,
  OrderBookUpdate,
  Quote,
  QuoteSource,
  SecurityKlineRequest,
  Timeframe,
  TradeTick,
} from '../../src/shared/types.js';
import {
  clearUsQuoteForPreOpen,
  isSameQuotePrice,
  isUsPreOpenClearedQuote,
  QuoteBasisStabilizer,
  reconcileUsRegularMt5Quote,
} from '../../src/shared/quoteUtils.js';
import { isBuiltinTimeframe, mayHaveNewBar, parseTimeframe } from '../../src/shared/timeframeUtils.js';
import {
  aggregateUsRthCandles,
  canResampleUsRthFrom30m,
  classifyUsSession,
  doesBarMatchUsSessionFilter,
  filterCandlesByUsSession,
  filterUsRegularCandles,
  getUsEasternParts,
  getUsRthBucketKey,
  isIntradayTimeframe,
  isUsPreOpenResetWindow,
  isUsSessionInstrument,
  type UsSessionFilter,
} from '../../src/shared/sessionUtils.js';
import { isMarketTradingAt } from '../../src/shared/marketHours.js';
import { UsExchangeVolume } from './usExchangeVolume.js';
import { US_TURNOVER_TIMEFRAMES, UsDailyTurnoverCache, usTurnoverPeriodKey } from './usTurnover.js';
import type { LocalStore } from '../store.js';
import {
  aggregateByBucket,
  aggregateByConsecutiveCount,
  dedupAndSortCandles,
  dropPlaceholderCandles,
  getBucketKeyForBar,
  isAtBucketStart,
  isBinanceNativeTimeframe,
  mergeCandleGroup,
  resampleCandles,
  resampleLocalCsvCandles,
  resolveResamplePlan,
} from './resample.js';
import {
  fetchEastmoneyKlines,
  fetchEastmoneyQuotes,
  fetchEastmoneyRecentTrades,
  searchEastmoney,
  subscribeEastmoneySSE,
} from './eastmoney.js';
import {
  fetchBinanceKlines,
  fetchBinanceOrderBook,
  fetchBinanceQuotes,
  fetchBinanceRecentTrades,
  searchBinance,
  subscribeBinanceKline,
  subscribeBinanceOrderBook,
  warmupCryptoPairs,
} from './binance.js';
import {
  fetchGateKlines,
  fetchGateOrderBook,
  fetchGateQuotes,
  fetchGateRecentTrades,
} from './gate.js';
import {
  fetchTencentKlines,
  fetchTencentOrderBook,
  fetchTencentQuotes,
  secidToTencentCode,
} from './tencent.js';
import {
  fetchSinaForexKlines,
  fetchSinaFuturesKlines,
  fetchSinaGlobalIndexKlines,
  fetchSinaOrderBook,
  fetchSinaQuotes,
  fetchSinaUsKlines,
  fetchSinaUsDailyTurnover,
  secidToSinaUsSymbol,
  instrumentToSinaQuoteCode,
  secidToSinaGlobalIndexCode,
} from './sina.js';
import { FUTU_MARKET, FutuOpenDClient, instrumentToFutuSecurity } from './futu.js';
import {
  FutuMinuteBucketAggregator,
  futuUsBucketStartMs,
  isFutuUsIntradayTimeframe,
} from './futuIntraday.js';
import { isMt5NativeTimeframe, Mt5GatewayClient, resolveMt5InstrumentToFallback } from './mt5.js';
import { Mt5GatewayProcessManager, type Mt5GatewayProcessOptions } from './mt5GatewayProcess.js';
import { rankSearchResults } from './searchRank.js';
import { isCryptoContract } from '../../src/shared/cryptoContract.js';
import { isBinanceFuturesReachable } from './binance.js';
import { resolveSecurityKlines, type SecurityFetchFn } from './securityData.js';

interface CacheEntry {
  expiresAt: number;
  data: Candle[];
}

/** Non-crypto kline providers in failover order. */
type KlineSourceId =
  | 'futu'
  | 'mt5'
  | 'eastmoney'
  | 'tencent'
  | 'sina-us'
  | 'sina-index'
  | 'sina-fx'
  | 'sina-futures';

interface KlineSourceCandidate {
  id: KlineSourceId;
  run: () => Promise<Candle[]>;
  /** A successful (even empty) answer from this source ends history paging. */
  authoritativeEmpty?: boolean;
}

interface KlineSubscriptionMeta {
  instrumentId: string;
  /** Timeframes this subscription actually requests from a provider. */
  timeframes: Set<string>;
  /** Renderer-facing subscription id to reset. */
  notifyId: string;
}

/** Live polling backfills up to this many bars before asking the chart to reload. */
const BACKFILL_LIMITS = [8, 400] as const;
const KLINE_RESET_DEBOUNCE_MS = 8000;
const KLINE_CACHE_TTL_MS = 12_000;
const PINNED_FAILURES_BEFORE_REPIN = 3;
/** First retry of Futu after a free source stood in for it (past OpenD's fail cooldown). */
const FUTU_RECOVERY_FIRST_MS = 35_000;
const FUTU_RECOVERY_MAX_MS = 5 * 60_000;
const FUTU_RECONCILE_MAX_MINUTES = 240;
const FUTU_ROLLOVER_RECONCILE_DELAY_MS = 3000;
const FUTU_HELD_RECONCILE_DELAY_MS = 300;
/** Wall-clock slack before a bar counts as finished (provider clocks drift a little). */
const BAR_END_GRACE_MS = 2000;
/** Extra wait after a bar's end before polling for the next one. */
const BOUNDARY_POLL_DELAY_MS = 1500;

/**
 * Whether `barTimestamp` still belongs to the active forming period at `now`.
 * Used so transient K-line poll hiccups do not freeze live SSE price updates
 * on a bar (e.g. today's `1d` bar) that has not rolled over yet, while still
 * blocking SSE ticks from painting onto an already-closed bar after sleep.
 */
export function isBarStillActiveForSse(
  barTimestamp: number,
  timeframe: Timeframe,
  now: number,
): boolean {
  const tf = parseTimeframe(timeframe);
  if (!tf || !Number.isFinite(barTimestamp)) return false;
  const spanMs = tf.approxMinutes * 60_000;
  return now >= barTimestamp && now < barTimestamp + spanMs;
}

/**
 * Whether a daily / weekly / monthly stock bar is the one trading now. Until a poll brings
 * the new day's bar (opening auction, first seconds of a session) the last one held is the
 * previous day's, and live prices must not be painted onto it. Other markets roll their day
 * at varying hours and are left to the poll.
 */
export function isStockPeriodBarCurrent(
  barTimestamp: number,
  timeframe: Timeframe,
  market: MarketCategory,
  now: number,
): boolean {
  if (timeframe !== '1d' && timeframe !== '1w' && timeframe !== '1M') return true;
  if (market !== 'CN_A' && market !== 'HK' && market !== 'US') return true;
  // Bars carry their trading date at 00:00 +08:00, whatever the market.
  const today =
    market === 'US' ? Date.parse(`${getUsEasternParts(now).dateKey}T00:00:00+08:00`) : now;
  return usTurnoverPeriodKey(barTimestamp, timeframe) === usTurnoverPeriodKey(today, timeframe);
}

/**
 * Whether an open-stamped intraday bar's period is over at `now` (with a little
 * slack). Live ticks after that belong to the next bar, so they must not be painted
 * onto this one. Daily and longer bars never count as ended here: their stamps vary by
 * provider and their rollover is left to the poll.
 */
export function hasIntradayBarEnded(
  barTimestamp: number,
  timeframe: Timeframe,
  now: number,
): boolean {
  if (!isIntradayTimeframe(timeframe)) return false;
  const tf = parseTimeframe(timeframe);
  if (!tf || !Number.isFinite(barTimestamp)) return false;
  return now >= barTimestamp + tf.approxMinutes * 60_000 + BAR_END_GRACE_MS;
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return Promise.race([
    promise.finally(() => {
      if (timer) clearTimeout(timer);
    }),
    new Promise<T>((resolve) => {
      timer = setTimeout(() => resolve(fallback), ms);
    }),
  ]);
}

export class MarketDataManager {
  private readonly store: LocalStore;
  private settings: AppSettings;
  private readonly subscriptions = new Map<string, () => void>();
  private readonly orderBookSubscriptions = new Map<string, () => void>();
  private readonly klineCache = new Map<string, CacheEntry>();
  private readonly baseSeriesCache = new Map<string, CacheEntry>();
  private readonly usDailyTurnover = new UsDailyTurnoverCache(fetchSinaUsDailyTurnover);
  /**
   * One provider per instrument+timeframe. History, paging and live polling all
   * read from it so bars from providers with different timestamp conventions
   * are never stitched into one series. Keyed `${instrumentId}|${timeframe}`.
   */
  private readonly pinnedKlineSources = new Map<string, KlineSourceId>();
  /**
   * Series a free source served because Futu failed (OpenD still starting, a dropped
   * connection, its retry cooldown). Free sources carry the regular session only, so
   * these move back to Futu once it answers again. Keyed like `pinnedKlineSources`.
   */
  private readonly futuFallbackSeries = new Map<
    string,
    { instrument: Instrument; timeframe: Timeframe; fqt: 0 | 1 | 2 }
  >();
  private futuRecoveryTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly klineSubMeta = new Map<string, KlineSubscriptionMeta>();
  private readonly usVolume = new UsExchangeVolume((instrument, timeframe, limit, endTime) =>
    this.fetchUsExchangeKlines(instrument, timeframe, limit, endTime),
  );
  private readonly lastKlineResetAt = new Map<string, number>();
  private readonly liveRefreshers = new Set<() => void>();
  private klineResetListener: ((subId: string) => void) | null = null;
  private readonly quoteBasis = new QuoteBasisStabilizer();
  private readonly lastValidUsRegularQuotes = new Map<string, Quote>();
  private readonly usRegularClearedDateById = new Map<string, string>();
  private readonly futu: FutuOpenDClient;
  private readonly mt5: Mt5GatewayClient;
  private readonly mt5Process: Mt5GatewayProcessManager;

  constructor(
    store: LocalStore,
    initialSettings: AppSettings,
    mt5GatewayDir = path.resolve(process.cwd(), 'mt5-gateway'),
    mt5Options?: Mt5GatewayProcessOptions,
  ) {
    this.store = store;
    this.settings = initialSettings;
    this.futu = new FutuOpenDClient({
      enabled: initialSettings.futuEnabled,
      host: initialSettings.futuHost,
      port: initialSettings.futuPort,
      wsKey: initialSettings.futuWsKey,
      useSsl: initialSettings.futuUseSsl,
    });
    this.mt5 = new Mt5GatewayClient({
      enabled: initialSettings.mt5Enabled,
      gatewayUrl: initialSettings.mt5GatewayUrl,
      autoStart: initialSettings.mt5AutoStart,
    });
    this.mt5Process = new Mt5GatewayProcessManager(mt5GatewayDir, mt5Options);
    warmupCryptoPairs({
      binanceRestUrl: initialSettings.binanceRestUrl,
      gateRestUrl: initialSettings.gateRestUrl,
      cryptoProvider: initialSettings.cryptoProvider,
    });
    if (initialSettings.mt5Enabled) {
      if (initialSettings.mt5AutoStart) {
        void this.ensureMt5Ready().then(() => {
          void this.mt5.getCatalog();
        });
      } else {
        void this.mt5.getCatalog();
      }
    }
  }

  private async ensureMt5Ready(force = false): Promise<void> {
    if (!this.settings.mt5Enabled || !this.settings.mt5AutoStart) return;
    const alive = await this.mt5Process.ensureRunning(
      this.settings.mt5GatewayUrl,
      this.settings.mt5Enabled,
      this.settings.mt5AutoStart,
      force,
    );
    if (alive) {
      this.mt5.clearCooldown();
    }
  }

  updateSettings(settings: AppSettings): void {
    const prevCryptoBasis = this.settings.cryptoChangeBasis ?? 'utc0';
    const nextCryptoBasis = settings.cryptoChangeBasis ?? 'utc0';
    if (prevCryptoBasis !== nextCryptoBasis) {
      this.quoteBasis.clearSources(['binance', 'gate']);
    }
    const mt5SettingsChanged =
      settings.mt5Enabled !== this.settings.mt5Enabled ||
      settings.mt5AutoStart !== this.settings.mt5AutoStart ||
      settings.mt5GatewayUrl !== this.settings.mt5GatewayUrl;
    this.settings = settings;
    this.futu.updateConfig({
      enabled: settings.futuEnabled,
      host: settings.futuHost,
      port: settings.futuPort,
      wsKey: settings.futuWsKey,
      useSsl: settings.futuUseSsl,
    });
    this.mt5.updateConfig({
      enabled: settings.mt5Enabled,
      gatewayUrl: settings.mt5GatewayUrl,
      autoStart: settings.mt5AutoStart,
    });
    warmupCryptoPairs({
      binanceRestUrl: settings.binanceRestUrl,
      gateRestUrl: settings.gateRestUrl,
      cryptoProvider: settings.cryptoProvider,
    });
    if (mt5SettingsChanged) {
      this.mt5Process.clearCooldown();
    }
    const mt5StartPromise = this.mt5Process.ensureRunning(
      settings.mt5GatewayUrl,
      settings.mt5Enabled,
      settings.mt5AutoStart,
      mt5SettingsChanged,
    );
    if (settings.mt5Enabled) {
      void mt5StartPromise.then((alive) => {
        if (alive) this.mt5.clearCooldown();
        void this.mt5.getCatalog();
      });
    }
  }

  /** Called when a chart must reload its whole series (provider switch, gap too big to backfill). */
  setKlineResetListener(listener: ((subId: string) => void) | null): void {
    this.klineResetListener = listener;
  }

  /** Re-poll every polling-based live subscription now (system resume, window focus). */
  refreshLiveSubscriptions(): void {
    for (const refresh of this.liveRefreshers) refresh();
  }

  private getPinnedKlineSource(instrument: Instrument, timeframe: Timeframe): KlineSourceId | undefined {
    return this.pinnedKlineSources.get(`${instrument.id}|${timeframe}`);
  }

  private pinKlineSource(instrument: Instrument, timeframe: Timeframe, source: KlineSourceId): void {
    const key = `${instrument.id}|${timeframe}`;
    const prev = this.pinnedKlineSources.get(key);
    this.pinnedKlineSources.set(key, source);
    if (!prev || prev === source) return;

    // Provider changed: drop cached bars from the old one and make every chart
    // reading this series reload it from the new provider.
    this.reloadInstrumentKlines(instrument.id, (tfs) => tfs.has(timeframe));
  }

  /** Drop an instrument's cached bars and make the matching charts reload them. */
  private reloadInstrumentKlines(
    instrumentId: string,
    matches: (timeframes: ReadonlySet<string>) => boolean,
  ): void {
    const prefix = `${instrumentId}|`;
    for (const cacheKey of Array.from(this.klineCache.keys())) {
      if (cacheKey.startsWith(prefix)) this.klineCache.delete(cacheKey);
    }
    for (const cacheKey of Array.from(this.baseSeriesCache.keys())) {
      if (cacheKey.startsWith(prefix)) this.baseSeriesCache.delete(cacheKey);
    }
    for (const meta of this.klineSubMeta.values()) {
      if (meta.instrumentId === instrumentId && matches(meta.timeframes)) {
        this.requestKlineReset(meta.notifyId);
      }
    }
  }

  private noteFutuFallback(instrument: Instrument, timeframe: Timeframe, fqt: 0 | 1 | 2): void {
    this.futuFallbackSeries.set(`${instrument.id}|${timeframe}`, { instrument, timeframe, fqt });
    this.scheduleFutuRecovery(FUTU_RECOVERY_FIRST_MS);
  }

  private scheduleFutuRecovery(delayMs: number): void {
    if (this.futuRecoveryTimer || this.futuFallbackSeries.size === 0) return;
    this.futuRecoveryTimer = setTimeout(() => {
      this.futuRecoveryTimer = null;
      void this.recoverFutuSeries(delayMs);
    }, delayMs);
  }

  /** Once Futu answers again, reload every series a free source filled in for it. */
  private async recoverFutuSeries(lastDelayMs: number): Promise<void> {
    for (const [key, entry] of this.futuFallbackSeries) {
      if (!this.futuServesKlines(entry.instrument, entry.timeframe)) {
        this.futuFallbackSeries.delete(key);
      }
    }
    const probe = this.futuFallbackSeries.values().next().value;
    if (!probe) return;
    let ok = false;
    try {
      const bars = await this.futu.getUsIntradayKlines(probe.instrument, '1m', 2, undefined, probe.fqt);
      ok = bars.length > 0;
    } catch {
      ok = false;
    }
    if (!ok) {
      this.scheduleFutuRecovery(Math.min(lastDelayMs * 2, FUTU_RECOVERY_MAX_MS));
      return;
    }
    const entries = Array.from(this.futuFallbackSeries.entries());
    this.futuFallbackSeries.clear();
    for (const [key, entry] of entries) {
      if (this.pinnedKlineSources.get(key) === 'futu') continue;
      // Unpinned, the reload picks the first source that answers: Futu now.
      this.pinnedKlineSources.delete(key);
      this.reloadInstrumentKlines(entry.instrument.id, (tfs) => tfs.has(entry.timeframe));
    }
  }

  /** US daily+ bars from Tencent / Eastmoney lack turnover: fill it from Sina's daily series. */
  private withUsTurnover(
    instrument: Instrument,
    effective: Instrument,
    secid: string,
    timeframe: Timeframe,
    bars: Candle[],
  ): Candle[] {
    if (effective.market !== 'US' || !US_TURNOVER_TIMEFRAMES.has(timeframe)) return bars;
    const sym = secidToSinaUsSymbol(secid, effective.market);
    if (!sym) return bars;
    return this.usDailyTurnover.fill(sym, timeframe, bars, () => {
      this.reloadInstrumentKlines(instrument.id, (tfs) =>
        [...tfs].some((tf) => US_TURNOVER_TIMEFRAMES.has(tf as Timeframe)),
      );
    });
  }

  /**
   * Futu serves US stock bars from 1m to 1h, all sessions included. Other markets and
   * daily bars stay on the free sources: each new stock costs Futu history quota.
   */
  private futuServesKlines(instrument: Instrument, timeframe: Timeframe): boolean {
    return (
      this.settings.futuEnabled &&
      instrument.market === 'US' &&
      isFutuUsIntradayTimeframe(timeframe) &&
      instrumentToFutuSecurity(instrument)?.market === FUTU_MARKET.US
    );
  }

  /**
   * MT5 US CFDs trade nearly around the clock with tick volume, so their daily and
   * longer bars include pre/post-market, run gapless and carry no real volume. US
   * daily+ series always come from the exchange-session providers.
   */
  private mt5ServesKlines(instrument: Instrument, timeframe: Timeframe): boolean {
    if (!this.settings.mt5Enabled) return false;
    if (isIntradayTimeframe(timeframe)) return true;
    if (instrument.source === 'mt5') {
      // MT5's own US stock CFD symbols: daily+ from the matching exchange listing.
      return !(instrument.market === 'US' && resolveMt5InstrumentToFallback(instrument));
    }
    return !isUsSessionInstrument(instrument);
  }

  /** MT5 bars with US stock volume rebuilt from exchange bars (see UsExchangeVolume). */
  private async getMt5Klines(
    instrument: Instrument,
    timeframe: Timeframe,
    limit: number,
    endTime?: number,
  ): Promise<Candle[]> {
    const bars = await this.mt5.getKlines(instrument, timeframe, limit, endTime);
    if (bars.length === 0 || !this.usVolume.applies(instrument, timeframe)) return bars;
    return await this.usVolume.overlayBars(instrument, timeframe, bars, endTime);
  }

  /** Live MT5 bars for US stocks: exchange volume, re-sent as the exchange catches up. */
  private withUsExchangeVolume(
    instrument: Instrument,
    timeframe: Timeframe,
    onCandle: (candle: Candle) => void,
  ): (candle: Candle) => void {
    if (!this.usVolume.applies(instrument, timeframe)) return onCandle;
    let latest: Candle | null = null;
    return (candle) => {
      latest = candle;
      onCandle(this.usVolume.applyCandle(instrument, timeframe, candle));
      void this.usVolume.refreshTail(instrument, timeframe).then((changed) => {
        if (changed && latest) onCandle(this.usVolume.applyCandle(instrument, timeframe, latest));
      });
    };
  }

  /** Exchange-session US minute bars, never pinned (only their volume is used). */
  private async fetchUsExchangeKlines(
    instrument: Instrument,
    timeframe: Timeframe,
    limit: number,
    endTime: number | undefined,
  ): Promise<Candle[]> {
    const listing = instrument.source === 'mt5' ? resolveMt5InstrumentToFallback(instrument) : instrument;
    if (!listing) return [];
    const secid = listing.secid || listing.id;
    const market = listing.market;
    const fqt = this.settings.defaultFqt;
    const runs: Array<() => Promise<Candle[]>> = [
      () => fetchEastmoneyKlines(secid, timeframe, limit, endTime, fqt, market),
      () => fetchSinaUsKlines(secid, timeframe, limit, market, endTime),
      () => fetchTencentKlines(secid, timeframe, Math.min(limit, 640), fqt, market, endTime),
    ];
    let lastError: unknown = null;
    for (const run of runs) {
      try {
        const bars = await run();
        if (bars.length > 0) return bars;
      } catch (err) {
        lastError = err;
      }
    }
    if (lastError) throw lastError instanceof Error ? lastError : new Error(String(lastError));
    return [];
  }

  /** MT5 may serve a timeframe directly unless the series is pinned to another provider. */
  private canUseMt5Shortcut(instrument: Instrument, timeframe: Timeframe, allowRepin: boolean): boolean {
    if (allowRepin || instrument.source === 'mt5') return true;
    const pinned = this.getPinnedKlineSource(instrument, timeframe);
    return !pinned || pinned === 'mt5';
  }

  private requestKlineReset(notifyId: string): void {
    const now = Date.now();
    const last = this.lastKlineResetAt.get(notifyId) ?? 0;
    if (now - last < KLINE_RESET_DEBOUNCE_MS) return;
    this.lastKlineResetAt.set(notifyId, now);
    this.klineResetListener?.(notifyId);
  }

  async searchSymbols(
    query: string,
    market: MarketCategory | 'ALL' = 'ALL',
  ): Promise<Instrument[]> {
    const q = query.trim();
    const state = this.store.loadState();
    const localMap = new Map<string, Instrument>();
    for (const col of state.watchlists ?? []) {
      for (const item of col.instruments) {
        if (item.source === 'local') localMap.set(item.id, item);
      }
    }
    for (const item of state.watchlist) {
      if (item.source === 'local') localMap.set(item.id, item);
    }
    const localItems = Array.from(localMap.values());

    const localMatches = localItems.filter((item) => {
      if (market !== 'ALL' && item.market !== market) return false;
      if (!q) return true;
      const lower = q.toLowerCase();
      return (
        item.symbol.toLowerCase().includes(lower) ||
        item.name.toLowerCase().includes(lower)
      );
    });

    const tasks: Array<Promise<Instrument[]>> = [];
    if (market === 'ALL' || market === 'CRYPTO') {
      tasks.push(
        searchBinance(q, this.settings.binanceRestUrl, {
          gateRestUrl: this.settings.gateRestUrl,
          cryptoProvider: this.settings.cryptoProvider,
        }).catch(() => []),
      );
    }
    if (market !== 'CRYPTO' && market !== 'LOCAL') {
      const mt5First =
        this.settings.mt5Enabled &&
        market !== 'CN_A' &&
        (market === 'US' ||
          market === 'HK' ||
          market === 'FOREX' ||
          market === 'INDEX' ||
          market === 'FUTURES' ||
          q.toLowerCase().startsWith('mt5'));
      if (mt5First) {
        tasks.push(withTimeout(this.mt5.searchSymbols(q, market).catch(() => []), 1000, []));
      }
      if (q) {
        tasks.push(withTimeout(searchEastmoney(q).catch(() => []), 3500, []));
      } else {
        tasks.push(
          Promise.resolve(
            state.watchlist.filter(
              (item) =>
                item.source === 'eastmoney' &&
                (market === 'ALL' || item.market === market),
            ),
          ),
        );
      }
      if (this.settings.mt5Enabled && market !== 'CN_A' && !mt5First) {
        tasks.push(withTimeout(this.mt5.searchSymbols(q, market).catch(() => []), 1000, []));
      }
    }

    const settled = await Promise.all(tasks);
    const merged: Instrument[] = [...localMatches];
    const seen = new Set<string>(localMatches.map((i) => i.id));

    for (const list of settled) {
      for (const item of list) {
        if (market !== 'ALL' && item.market !== market) continue;
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        merged.push(item);
      }
    }

    return rankSearchResults(merged, q).slice(0, 40);
  }

  async getKlines(params: KlineRequestParams): Promise<Candle[]> {
    const {
      instrument,
      timeframe,
      limit = 500,
      endTime,
      fqt,
      regularHoursOnly,
      sessionFilter,
    } = params;
    const effectiveFqt = fqt ?? this.settings.defaultFqt;
    const effectiveFilter: UsSessionFilter =
      sessionFilter ?? (regularHoursOnly ? 'regular' : 'all');
    const applyUsFilter =
      effectiveFilter !== 'all' &&
      isUsSessionInstrument(instrument) &&
      isIntradayTimeframe(timeframe);

    if (instrument.source === 'local') {
      const all = this.store.loadLocalCsvCandles(instrument.id);
      const resampled = resampleLocalCsvCandles(all, timeframe);
      const sessionFiltered = applyUsFilter
        ? filterCandlesByUsSession(resampled, timeframe, effectiveFilter)
        : resampled;
      const filtered = endTime
        ? sessionFiltered.filter((c) => c.timestamp < endTime)
        : sessionFiltered;
      return filtered.length > limit ? filtered.slice(filtered.length - limit) : filtered;
    }

    const mt5Tag = this.mt5ServesKlines(instrument, timeframe)
      ? `mt5:${this.settings.mt5GatewayUrl}`
      : 'no-mt5';
    const filterTag = applyUsFilter ? effectiveFilter : 'all';
    const cacheKey = `${instrument.id}|${timeframe}|${limit}|${endTime ?? 'latest'}|${effectiveFqt}|${this.settings.cryptoProvider}|${this.futuServesKlines(instrument, timeframe) ? 'futu' : 'free'}|${mt5Tag}|${filterTag}`;
    const cached = this.klineCache.get(cacheKey);
    const now = Date.now();
    if (
      cached &&
      cached.expiresAt > now &&
      // A bar that opened since then would be missing: the live stream would append
      // after the cached last bar and leave a gap.
      (endTime !== undefined ||
        !mayHaveNewBar(cached.expiresAt - KLINE_CACHE_TTL_MS, now, parseTimeframe(timeframe)?.approxMinutes ?? 60))
    ) {
      return cached.data;
    }

    // A fresh load (not paging back) may pick the best provider available now;
    // paging always stays on the provider the series was loaded from.
    const allowRepin = endTime === undefined;
    const bars = applyUsFilter
      ? await this.fetchUsFilteredKlines(
          instrument,
          timeframe,
          limit,
          endTime,
          effectiveFqt,
          effectiveFilter,
          allowRepin,
        )
      : await this.fetchKlinesResolved(
          instrument,
          timeframe,
          limit,
          endTime,
          effectiveFqt,
          allowRepin,
        );

    if (bars.length > 0) {
      this.klineCache.set(cacheKey, {
        expiresAt: Date.now() + KLINE_CACHE_TTL_MS,
        data: bars,
      });
      if (this.klineCache.size > 120) {
        const oldestKey = this.klineCache.keys().next().value;
        if (oldestKey) this.klineCache.delete(oldestKey);
      }
    }

    return bars;
  }

  /** Contracts also go to Gate while fapi.binance.com is unreachable (common without a proxy). */
  private prefersGate(instrument: Instrument): boolean {
    if (this.settings.cryptoProvider === 'gate' || instrument.source === 'gate') return true;
    return isCryptoContract(instrument.symbol) && !isBinanceFuturesReachable();
  }

  private isCryptoInstrument(instrument: Instrument): boolean {
    return (
      instrument.market === 'CRYPTO' ||
      instrument.source === 'binance' ||
      instrument.source === 'gate'
    );
  }

  private getBaseSeriesCacheKey(
    instrument: Instrument,
    baseTimeframe: '1d' | '1w' | '1M',
    effectiveFqt: 0 | 1 | 2,
  ): string {
    const mt5Tag = this.mt5ServesKlines(instrument, baseTimeframe)
      ? `mt5:${this.settings.mt5GatewayUrl}`
      : 'no-mt5';
    return `${instrument.id}|${baseTimeframe}|${effectiveFqt}|${this.settings.cryptoProvider}|${this.futuServesKlines(instrument, baseTimeframe) ? 'futu' : 'free'}|${mt5Tag}`;
  }

  private async getFullNonCryptoBaseSeries(
    instrument: Instrument,
    baseTimeframe: '1d' | '1w' | '1M',
    effectiveFqt: 0 | 1 | 2,
    allowRepin = false,
  ): Promise<Candle[]> {
    const cacheKey = this.getBaseSeriesCacheKey(instrument, baseTimeframe, effectiveFqt);
    const cached = this.baseSeriesCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }
    const raw = await this.fetchKlinesWithFailover(
      instrument,
      baseTimeframe,
      10000,
      undefined,
      effectiveFqt,
      allowRepin,
    );
    const sorted = dedupAndSortCandles(raw);
    if (sorted.length > 0) {
      this.baseSeriesCache.set(cacheKey, {
        expiresAt: Date.now() + 15000,
        data: sorted,
      });
      if (this.baseSeriesCache.size > 40) {
        const oldestKey = this.baseSeriesCache.keys().next().value;
        if (oldestKey) this.baseSeriesCache.delete(oldestKey);
      }
    }
    return sorted;
  }

  private async refreshTailOfNonCryptoBaseSeries(
    instrument: Instrument,
    baseTimeframe: '1d' | '1w' | '1M',
    effectiveFqt: 0 | 1 | 2,
    allowRepin = false,
  ): Promise<Candle[]> {
    const cacheKey = this.getBaseSeriesCacheKey(instrument, baseTimeframe, effectiveFqt);
    const cached = this.baseSeriesCache.get(cacheKey);
    if (cached && cached.data.length > 0) {
      const tail = await this.fetchKlinesWithFailover(
        instrument,
        baseTimeframe,
        5,
        undefined,
        effectiveFqt,
        allowRepin,
      );
      const merged = dedupAndSortCandles([...cached.data, ...tail]);
      this.baseSeriesCache.set(cacheKey, {
        expiresAt: Date.now() + 15000,
        data: merged,
      });
      return merged;
    }
    return this.getFullNonCryptoBaseSeries(instrument, baseTimeframe, effectiveFqt, allowRepin);
  }

  private async fetchBaseBarsPaged(
    instrument: Instrument,
    baseTimeframe: BuiltinTimeframe,
    targetCount: number,
    endTime: number | undefined,
    effectiveFqt: 0 | 1 | 2,
    isCrypto: boolean,
    allowRepin = false,
  ): Promise<{ bars: Candle[]; hitCap: boolean }> {
    if (!isCrypto) {
      const maxFetch = Math.min(Math.max(targetCount, 1), 2000);
      const bars = dedupAndSortCandles(
        await this.fetchKlinesWithFailover(
          instrument,
          baseTimeframe,
          maxFetch,
          endTime,
          effectiveFqt,
          allowRepin,
        ),
      );
      return {
        bars,
        hitCap: bars.length >= maxFetch || (targetCount > 2000 && bars.length > 0),
      };
    }

    const maxPages = endTime === undefined ? 3 : 1;
    const collected: Candle[] = [];
    let cursorEnd = endTime;
    let hitCap = false;

    for (let page = 0; page < maxPages; page++) {
      const remaining = targetCount - collected.length;
      if (remaining <= 0) break;
      const batchLimit = Math.min(remaining, 1000);
      const batch = dedupAndSortCandles(
        await this.fetchKlinesWithFailover(
          instrument,
          baseTimeframe,
          batchLimit,
          cursorEnd,
          effectiveFqt,
          allowRepin,
        ),
      );
      if (batch.length === 0) {
        hitCap = false;
        break;
      }
      collected.unshift(...batch);
      if (batch.length < batchLimit) {
        hitCap = false;
        break;
      }
      cursorEnd = batch[0].timestamp;
      if (page === maxPages - 1 || collected.length >= targetCount) {
        hitCap = true;
      }
    }

    return {
      bars: dedupAndSortCandles(collected),
      hitCap,
    };
  }

  private async fetchUsFilteredKlines(
    instrument: Instrument,
    timeframe: Timeframe,
    limit: number,
    endTime: number | undefined,
    effectiveFqt: 0 | 1 | 2,
    filter: Exclude<UsSessionFilter, 'all'>,
    allowRepin = false,
  ): Promise<Candle[]> {
    const maxPages = 4;

    if (filter === 'regular' && canResampleUsRthFrom30m(timeframe)) {
      const intervalMinutes = parseTimeframe(timeframe)?.approxMinutes ?? 60;
      const slotsPerBar = intervalMinutes / 30;
      const batchLimit = Math.min(Math.max(limit * slotsPerBar * 4, 1500), 5000);
      const collected: Candle[] = [];
      let cursorEnd = endTime;

      for (let page = 0; page < maxPages; page++) {
        const batch = dedupAndSortCandles(
          await this.fetchKlinesResolved(
            instrument,
            '30m',
            batchLimit,
            cursorEnd,
            effectiveFqt,
            allowRepin,
          ),
        );
        if (batch.length === 0) break;
        const oldestTs = batch[0].timestamp;
        if (cursorEnd !== undefined && oldestTs >= cursorEnd) break;
        collected.unshift(...batch);

        const allRaw30m = dedupAndSortCandles(collected);
        const rth30m = filterUsRegularCandles(allRaw30m, '30m');
        let aggregated = aggregateUsRthCandles(rth30m, intervalMinutes);
        if (endTime !== undefined) {
          aggregated = aggregated.filter((c) => c.timestamp < endTime);
        }
        if (aggregated.length >= limit || batch.length < Math.min(batchLimit, 200)) {
          return aggregated.length > limit
            ? aggregated.slice(aggregated.length - limit)
            : aggregated;
        }
        cursorEnd = oldestTs;
      }

      if (collected.length > 0) {
        const allRaw30m = dedupAndSortCandles(collected);
        const rth30m = filterUsRegularCandles(allRaw30m, '30m');
        let aggregated = aggregateUsRthCandles(rth30m, intervalMinutes);
        if (endTime !== undefined) {
          aggregated = aggregated.filter((c) => c.timestamp < endTime);
        }
        return aggregated.length > limit
          ? aggregated.slice(aggregated.length - limit)
          : aggregated;
      }
    }

    const batchLimit = Math.min(Math.max(limit * 5, 1500), 5000);
    const collected: Candle[] = [];
    let cursorEnd = endTime;

    for (let page = 0; page < maxPages; page++) {
      const batch = dedupAndSortCandles(
        await this.fetchKlinesResolved(
          instrument,
          timeframe,
          batchLimit,
          cursorEnd,
          effectiveFqt,
          allowRepin,
        ),
      );
      if (batch.length === 0) break;
      const oldestTs = batch[0].timestamp;
      if (cursorEnd !== undefined && oldestTs >= cursorEnd) break;
      collected.unshift(...batch);

      const allRaw = dedupAndSortCandles(collected);
      let filtered = filterCandlesByUsSession(allRaw, timeframe, filter);
      if (endTime !== undefined) {
        filtered = filtered.filter((c) => c.timestamp < endTime);
      }
      if (filtered.length >= limit || batch.length < Math.min(batchLimit, 200)) {
        return filtered.length > limit
          ? filtered.slice(filtered.length - limit)
          : filtered;
      }
      cursorEnd = oldestTs;
    }

    const allRaw = dedupAndSortCandles(collected);
    let filtered = filterCandlesByUsSession(allRaw, timeframe, filter);
    if (endTime !== undefined) {
      filtered = filtered.filter((c) => c.timestamp < endTime);
    }
    return filtered.length > limit ? filtered.slice(filtered.length - limit) : filtered;
  }

  private async fetchKlinesResolved(
    instrument: Instrument,
    timeframe: Timeframe,
    limit: number,
    endTime: number | undefined,
    effectiveFqt: 0 | 1 | 2,
    allowRepin = false,
  ): Promise<Candle[]> {
    if (isBuiltinTimeframe(timeframe)) {
      return await this.fetchKlinesWithFailover(
        instrument,
        timeframe,
        limit,
        endTime,
        effectiveFqt,
        allowRepin,
      );
    }

    const isCrypto = this.isCryptoInstrument(instrument);
    if (
      !isCrypto &&
      this.mt5ServesKlines(instrument, timeframe) &&
      instrument.market !== 'CN_A' &&
      isMt5NativeTimeframe(timeframe) &&
      this.canUseMt5Shortcut(instrument, timeframe, allowRepin)
    ) {
      await this.ensureMt5Ready();
      const mt5Bars = await this.getMt5Klines(instrument, timeframe, limit, endTime);
      if (mt5Bars.length > 0) {
        this.pinKlineSource(instrument, timeframe, 'mt5');
        return mt5Bars;
      }
      if (instrument.source === 'mt5' && !resolveMt5InstrumentToFallback(instrument)) {
        return mt5Bars;
      }
    }

    const preferGate =
      this.prefersGate(instrument);

    if (isCrypto && !preferGate && isBinanceNativeTimeframe(timeframe)) {
      try {
        return await fetchBinanceKlines(
          instrument.symbol,
          timeframe,
          limit,
          endTime,
          this.settings.binanceRestUrl,
        );
      } catch {
        // Fall through to resampled Gate failover path
      }
    }

    const plan = resolveResamplePlan(timeframe, { isCrypto });
    const isFullSeriesNonCrypto =
      !isCrypto &&
      (plan.strategy === 'trading_days' ||
        plan.strategy === 'trading_weeks' ||
        plan.strategy === 'calendar_months');

    if (isFullSeriesNonCrypto) {
      const baseTf = plan.baseTimeframe as '1d' | '1w' | '1M';
      const baseBars = await this.getFullNonCryptoBaseSeries(
        instrument,
        baseTf,
        effectiveFqt,
        allowRepin,
      );

      if (
        endTime !== undefined &&
        baseBars.length > 0 &&
        endTime <= baseBars[0].timestamp
      ) {
        const olderRaw = await this.fetchKlinesWithFailover(
          instrument,
          baseTf,
          Math.min(limit * plan.factor + plan.factor, 640),
          baseBars[0].timestamp,
          effectiveFqt,
          allowRepin,
        );
        if (olderRaw.length === 0) return [];
        const olderAgg =
          plan.strategy === 'calendar_months'
            ? aggregateByBucket(olderRaw, plan)
            : aggregateByConsecutiveCount(olderRaw, plan.span, 'end');
        const filteredOlder = olderAgg.filter((c) => c.timestamp < endTime);
        return filteredOlder.length > limit
          ? filteredOlder.slice(filteredOlder.length - limit)
          : filteredOlder;
      }

      const aggregated = resampleCandles(baseBars, plan);
      const filtered = endTime
        ? aggregated.filter((c) => c.timestamp < endTime)
        : aggregated;
      return filtered.length > limit
        ? filtered.slice(filtered.length - limit)
        : filtered;
    }

    const targetCount = Math.max(limit * plan.factor + plan.factor * 2, plan.factor * 4);
    const { bars: baseBars, hitCap } = await this.fetchBaseBarsPaged(
      instrument,
      plan.baseTimeframe,
      targetCount,
      endTime,
      effectiveFqt,
      isCrypto,
      allowRepin,
    );
    if (baseBars.length === 0) return [];

    let aggregated = resampleCandles(baseBars, plan);
    if (hitCap && aggregated.length > 1 && !isAtBucketStart(baseBars[0], plan)) {
      aggregated = aggregated.slice(1);
    }
    const filtered = endTime
      ? aggregated.filter((c) => c.timestamp < endTime)
      : aggregated;
    return filtered.length > limit
      ? filtered.slice(filtered.length - limit)
      : filtered;
  }

  private async fetchKlinesWithFailover(
    instrument: Instrument,
    timeframe: Timeframe,
    limit: number,
    endTime: number | undefined,
    effectiveFqt: 0 | 1 | 2,
    allowRepin = false,
  ): Promise<Candle[]> {
    if (
      instrument.market === 'CRYPTO' ||
      instrument.source === 'binance' ||
      instrument.source === 'gate'
    ) {
      const preferGate =
        this.prefersGate(instrument);
      if (preferGate) {
        try {
          return await fetchGateKlines(
            instrument.symbol,
            timeframe,
            limit,
            endTime,
            this.settings.gateRestUrl,
          );
        } catch {
          return await fetchBinanceKlines(
            instrument.symbol,
            timeframe,
            limit,
            endTime,
            this.settings.binanceRestUrl,
          );
        }
      } else {
        try {
          return await fetchBinanceKlines(
            instrument.symbol,
            timeframe,
            limit,
            endTime,
            this.settings.binanceRestUrl,
          );
        } catch {
          return await fetchGateKlines(
            instrument.symbol,
            timeframe,
            limit,
            endTime,
            this.settings.gateRestUrl,
          );
        }
      }
    }

    let effectiveInstrument = instrument;
    if (instrument.source === 'mt5') {
      if (this.mt5ServesKlines(instrument, timeframe)) {
        await this.ensureMt5Ready();
        const mt5Bars = await this.getMt5Klines(instrument, timeframe, limit, endTime);
        if (mt5Bars.length > 0) {
          this.pinKlineSource(instrument, timeframe, 'mt5');
          return mt5Bars;
        }
      }
      const fallback = resolveMt5InstrumentToFallback(instrument);
      if (!fallback) return [];
      effectiveInstrument = fallback;
    }

    const secid = effectiveInstrument.secid || effectiveInstrument.id;
    const candidates: KlineSourceCandidate[] = [];

    // Optional Priority: Futu OpenD for US stock intraday bars, all sessions
    if (this.futuServesKlines(effectiveInstrument, timeframe)) {
      candidates.push({
        id: 'futu',
        run: () =>
          this.futu.getUsIntradayKlines(effectiveInstrument, timeframe, limit, endTime, effectiveFqt),
      });
    }

    // Optional Priority: Local MT5 Gateway for Forex / Commodities / Global Indices / US & HK CFDs
    if (instrument.source !== 'mt5' && this.mt5ServesKlines(instrument, timeframe) && effectiveInstrument.market !== 'CN_A') {
      candidates.push({
        id: 'mt5',
        run: async () => {
          await this.ensureMt5Ready();
          return await this.getMt5Klines(effectiveInstrument, timeframe, limit, endTime);
        },
      });
    }

    // Primary: Eastmoney (with concurrency limit, retries & cooldown circuit breaker)
    candidates.push({
      id: 'eastmoney',
      run: async () =>
        this.withUsTurnover(
          instrument,
          effectiveInstrument,
          secid,
          timeframe,
          await fetchEastmoneyKlines(secid, timeframe, limit, endTime, effectiveFqt, effectiveInstrument.market),
        ),
    });

    // Failover 1: Tencent Finance for A-shares, HK, US, Indices, and Forex
    if (
      effectiveInstrument.market === 'CN_A' ||
      effectiveInstrument.market === 'HK' ||
      effectiveInstrument.market === 'US' ||
      effectiveInstrument.market === 'INDEX' ||
      effectiveInstrument.market === 'FOREX'
    ) {
      candidates.push({
        id: 'tencent',
        authoritativeEmpty: true,
        run: async () =>
          this.withUsTurnover(
            instrument,
            effectiveInstrument,
            secid,
            timeframe,
            await fetchTencentKlines(
              secid,
              timeframe,
              Math.min(limit, 640),
              effectiveFqt,
              effectiveInstrument.market,
              endTime,
            ),
          ),
      });
    }

    // Failover 2: Sina US Stocks & Indices (intraday + daily/weekly/monthly)
    if (effectiveInstrument.market === 'US' || effectiveInstrument.market === 'INDEX') {
      candidates.push({
        id: 'sina-us',
        authoritativeEmpty: true,
        run: () => fetchSinaUsKlines(secid, timeframe, limit, effectiveInstrument.market, endTime),
      });
    }

    // Failover 2b: Sina global indices Tencent / Sina US don't carry (e.g. 美元指数),
    // daily and above only
    if (effectiveInstrument.market === 'INDEX' && secidToSinaGlobalIndexCode(secid)) {
      candidates.push({
        id: 'sina-index',
        authoritativeEmpty: true,
        run: () => fetchSinaGlobalIndexKlines(secid, timeframe, limit, endTime),
      });
    }

    // Failover 3: Sina Forex intraday
    if (effectiveInstrument.market === 'FOREX' || secid.startsWith('119.')) {
      candidates.push({
        id: 'sina-fx',
        authoritativeEmpty: true,
        run: () => fetchSinaForexKlines(secid, timeframe, limit, endTime),
      });
    }

    // Failover 4: Sina Futures for Domestic & Global Futures (all timeframes)
    if (effectiveInstrument.market === 'FUTURES') {
      candidates.push({
        id: 'sina-futures',
        authoritativeEmpty: true,
        run: () => fetchSinaFuturesKlines(secid, timeframe, limit, endTime),
      });
    }

    // Stick to the provider this series was loaded from. Paging and live polls
    // never fall over to another provider: its bars may be stamped differently
    // (bar open vs bar close, CST vs ET) and would not line up with the chart.
    const pinned = this.getPinnedKlineSource(instrument, timeframe);
    const pinnedCandidate = pinned ? candidates.find((c) => c.id === pinned) : undefined;
    if (pinnedCandidate && !allowRepin) {
      return dropPlaceholderCandles(await pinnedCandidate.run());
    }

    let lastError: unknown = null;
    let fallbackSucceeded = false;
    let futuMissed = false;
    for (const candidate of candidates) {
      try {
        const bars = dropPlaceholderCandles(await candidate.run());
        if (candidate.authoritativeEmpty) fallbackSucceeded = true;
        if (bars.length > 0) {
          this.pinKlineSource(instrument, timeframe, candidate.id);
          if (candidate.id === 'futu') {
            this.futuFallbackSeries.delete(`${instrument.id}|${timeframe}`);
          } else if (futuMissed) {
            this.noteFutuFallback(instrument, timeframe, effectiveFqt);
          }
          return bars;
        }
        if (candidate.id === 'futu') futuMissed = true;
      } catch (err) {
        lastError = err;
        if (candidate.id === 'futu') futuMissed = true;
      }
    }

    if (fallbackSucceeded) {
      return [];
    }
    if (lastError) {
      throw lastError instanceof Error ? lastError : new Error(String(lastError));
    }
    return [];
  }

  private async fetchContractQuotes(
    symbols: string[],
    basis: CryptoChangeBasis,
  ): Promise<Record<string, Quote>> {
    const quotes: Record<string, Quote> =
      this.settings.cryptoProvider !== 'gate' && isBinanceFuturesReachable()
        ? await fetchBinanceQuotes(symbols, this.settings.binanceRestUrl, basis).catch(() => ({}))
        : {};
    const missing = symbols.filter((sym) => !quotes[sym]);
    if (missing.length > 0) {
      Object.assign(quotes, await fetchGateQuotes(missing, this.settings.gateRestUrl, basis).catch(() => ({})));
    }
    return quotes;
  }

  async getQuotes(instruments: Instrument[]): Promise<Record<string, Quote>> {
    const eastmoneyItems: Instrument[] = [];
    const mt5DirectItems: Instrument[] = [];
    const cryptoSymbols: string[] = [];
    const localItems: Instrument[] = [];

    for (const inst of instruments) {
      if (inst.source === 'local') {
        localItems.push(inst);
      } else if (
        inst.market === 'CRYPTO' ||
        inst.source === 'binance' ||
        inst.source === 'gate'
      ) {
        cryptoSymbols.push(inst.symbol);
      } else if (inst.source === 'mt5') {
        mt5DirectItems.push(inst);
      } else {
        eastmoneyItems.push(inst);
      }
    }

    const nowMs = Date.now();
    const usStocks = instruments.filter(
      (inst) => inst.market === 'US' && inst.source !== 'local',
    );
    const usStockIds = new Set(usStocks.map((inst) => inst.id));
    const usNowSession = classifyUsSession(nowMs);
    const isUsRegularOpen =
      usStocks.length > 0 &&
      usNowSession === 'regular' &&
      isMarketTradingAt(usStocks[0], nowMs, { usRegularOnly: true }) === true;
    const isUsExtendedOpen =
      usStocks.length > 0 &&
      !isUsRegularOpen &&
      isMarketTradingAt(usStocks[0], nowMs) === true;

    if (isUsRegularOpen) {
      const usDateKey = getUsEasternParts(nowMs).dateKey;
      const toClear: string[] = [];
      for (const id of usStockIds) {
        if (this.usRegularClearedDateById.get(id) !== usDateKey) {
          this.usRegularClearedDateById.set(id, usDateKey);
          this.lastValidUsRegularQuotes.delete(id);
          toClear.push(id);
        }
      }
      if (toClear.length > 0) {
        this.quoteBasis.clearIds(toClear);
      }
    }

    // Fetch batched Sina US quotes in parallel:
    // - Outside US regular hours: supplies official regular-session (盘中) close/change
    //   plus live pre/post quotes.
    // - During US regular hours when MT5 is enabled: supplies official US 16:00 ET prevClose
    //   and RTH OHLCV so MT5 US stocks never anchor to broker server-midnight D1 prev_close.
    const sinaUsPromise: Promise<Record<string, Quote>> =
      usStocks.length > 0 && (!isUsRegularOpen || this.settings.mt5Enabled)
        ? fetchSinaQuotes(usStocks).catch(() => ({}))
        : Promise.resolve({});

    const result: Record<string, Quote> = {};
    const mt5RawQuotes: Record<string, Quote> = {};
    const assignWithBasis = (
      quotes: Record<string, Quote>,
      source: QuoteSource,
      overwrite = true,
      primaryIds?: ReadonlySet<string>,
    ) => {
      for (const [k, v] of Object.entries(quotes)) {
        if (!overwrite && result[k]) continue;
        result[k] = this.quoteBasis.stabilize(v, source, { primary: primaryIds?.has(k) });
      }
    };

    if (this.settings.futuEnabled && eastmoneyItems.length > 0) {
      try {
        const futuQuotes = await this.futu.getQuotes(eastmoneyItems);
        assignWithBasis(futuQuotes, 'futu');
      } catch {
        // seamlessly fall through to no-login sources
      }
    }

    if (this.settings.mt5Enabled) {
      const mt5Candidates = [
        ...mt5DirectItems,
        ...eastmoneyItems.filter((inst) => !result[inst.id] && inst.market !== 'CN_A'),
      ];
      if (mt5Candidates.length > 0) {
        try {
          await this.ensureMt5Ready();
          const mt5Quotes = await this.mt5.getQuotes(mt5Candidates);
          Object.assign(mt5RawQuotes, mt5Quotes);
          // Never lock QuoteBasisStabilizer to MT5's broker prevClose for US stocks before
          // reconciling against official US exchange quotes (both inside and outside RTH).
          const mt5ForBasis: Record<string, Quote> = {};
          for (const [k, v] of Object.entries(mt5Quotes)) {
            if (usStockIds.has(k)) {
              result[k] = { ...v, quoteSource: 'mt5' };
            } else {
              mt5ForBasis[k] = v;
            }
          }
          assignWithBasis(
            mt5ForBasis,
            'mt5',
            true,
            new Set(mt5DirectItems.map((inst) => inst.id)),
          );
        } catch {
          // seamlessly fall through to free sources
        }
      }
    }

    const mt5FallbackItems: Instrument[] = [];
    for (const inst of mt5DirectItems) {
      if (result[inst.id]) continue;
      const fb = resolveMt5InstrumentToFallback(inst);
      if (fb) mt5FallbackItems.push(fb);
    }

    const freeQuotePool = [...eastmoneyItems, ...mt5FallbackItems];
    const remainingForEm = freeQuotePool.filter((inst) => !result[inst.id]);
    const eastmoneyIds = Array.from(new Set(remainingForEm.map((i) => i.secid || i.id)));

    const changeBasis = this.settings.cryptoChangeBasis ?? 'utc0';
    // Contracts: Binance futures when reachable, Gate futures for whatever is still missing.
    const contractSymbols = cryptoSymbols.filter((sym) => isCryptoContract(sym));
    const spotSymbols = cryptoSymbols.filter((sym) => !isCryptoContract(sym));
    const fetchCryptoWithSource = async (): Promise<{
      quotes: Record<string, Quote>;
      source: 'binance' | 'gate';
    }> => {
      if (spotSymbols.length === 0) {
        return { quotes: {}, source: 'binance' };
      }
      if (this.settings.cryptoProvider === 'gate') {
        try {
          return {
            quotes: await fetchGateQuotes(spotSymbols, this.settings.gateRestUrl, changeBasis),
            source: 'gate',
          };
        } catch {
          return {
            quotes: await fetchBinanceQuotes(spotSymbols, this.settings.binanceRestUrl, changeBasis),
            source: 'binance',
          };
        }
      }
      try {
        return {
          quotes: await fetchBinanceQuotes(spotSymbols, this.settings.binanceRestUrl, changeBasis),
          source: 'binance',
        };
      } catch {
        return {
          quotes: await fetchGateQuotes(spotSymbols, this.settings.gateRestUrl, changeBasis),
          source: 'gate',
        };
      }
    };

    const [emRes, cryptoRes, contractRes] = await Promise.allSettled([
      eastmoneyIds.length > 0
        ? fetchEastmoneyQuotes(eastmoneyIds)
        : Promise.resolve<Record<string, Quote>>({}),
      fetchCryptoWithSource(),
      contractSymbols.length > 0
        ? this.fetchContractQuotes(contractSymbols, changeBasis)
        : Promise.resolve<Record<string, Quote>>({}),
    ]);

    if (emRes.status === 'fulfilled') {
      const mappedEm: Record<string, Quote> = {};
      for (const inst of remainingForEm) {
        const q = emRes.value[inst.secid || inst.id];
        if (!q) continue;
        mappedEm[inst.id] =
          inst.id === q.id
            ? q
            : { ...q, id: inst.id, symbol: inst.symbol, name: inst.name };
      }
      assignWithBasis(mappedEm, 'eastmoney');
    }
    if (cryptoRes.status === 'fulfilled') {
      assignWithBasis(cryptoRes.value.quotes, cryptoRes.value.source);
    }
    if (contractRes.status === 'fulfilled') {
      assignWithBasis(contractRes.value, 'binance');
    }

    // Fill any missing/failed quotes from Tencent Finance & Sina Finance in parallel
    const missingItems = freeQuotePool.filter((inst) => !result[inst.id]);
    if (missingItems.length > 0) {
      const [qqRes, sinaRes] = await Promise.allSettled([
        fetchTencentQuotes(missingItems),
        fetchSinaQuotes(missingItems),
      ]);
      if (qqRes.status === 'fulfilled') assignWithBasis(qqRes.value, 'tencent');
      if (sinaRes.status === 'fulfilled') {
        assignWithBasis(sinaRes.value, 'sina', false);
      }
    }

    // Reconcile US stocks: primary quote is always regular-session (盘中), while
    // extendedQuote carries live 盘前 / 盘后 / 夜盘 outside regular market hours.
    // Outside RTH, keep the previous session's regular-session change/OHLCV intact
    // until the 5-minute pre-open reset window (09:25–09:30 ET), when all US stocks
    // clear uniformly in preparation for market open.
    const sinaUsQuotes = await sinaUsPromise;
    const isUsPreOpenReset =
      usStocks.length > 0 && !isUsRegularOpen && isUsPreOpenResetWindow(nowMs);

    let tencentUsBackup: Record<string, Quote> = {};
    if (usStocks.length > 0 && isUsRegularOpen) {
      const needsBackup: Instrument[] = [];
      for (const inst of usStocks) {
        const cur = result[inst.id];
        const sinaQ = sinaUsQuotes[inst.id];
        if (cur?.quoteSource === 'mt5' && (!sinaQ || !(sinaQ.prevClose > 0))) {
          needsBackup.push(inst);
        }
      }
      if (needsBackup.length > 0) {
        tencentUsBackup = await fetchTencentQuotes(needsBackup).catch(() => ({}));
      }
    } else if (usStocks.length > 0 && !isUsRegularOpen && !isUsPreOpenReset) {
      const needsBackup: Instrument[] = [];
      for (const inst of usStocks) {
        const cur = result[inst.id];
        const sinaQ = sinaUsQuotes[inst.id];
        if (cur?.quoteSource === 'mt5') {
          if (!sinaQ || isUsPreOpenClearedQuote(sinaQ)) {
            needsBackup.push(inst);
          }
        } else if (cur) {
          if (cur.quoteSource !== 'tencent' && isUsPreOpenClearedQuote(cur)) {
            needsBackup.push(inst);
          }
        } else if (isUsPreOpenClearedQuote(sinaQ)) {
          needsBackup.push(inst);
        }
      }
      if (needsBackup.length > 0) {
        tencentUsBackup = await fetchTencentQuotes(needsBackup).catch(() => ({}));
      }
    }

    if (isUsPreOpenReset) {
      this.quoteBasis.clearIds(usStockIds);
    }

    const rememberValidUsRegular = (instId: string, q: Quote) => {
      if (!isUsPreOpenClearedQuote(q)) {
        this.lastValidUsRegularQuotes.set(instId, { ...q, extendedQuote: undefined });
      }
    };

    const resolvePreResetRegular = (
      instId: string,
      primary: Quote | undefined,
      primarySource: QuoteSource,
      alreadyStabilized: boolean,
    ): Quote | undefined => {
      if (primary && !isUsPreOpenClearedQuote(primary)) {
        const stabilized = alreadyStabilized
          ? primary
          : this.quoteBasis.stabilize(primary, primarySource);
        rememberValidUsRegular(instId, stabilized);
        return stabilized;
      }
      const qqQ = tencentUsBackup[instId];
      if (qqQ && !isUsPreOpenClearedQuote(qqQ)) {
        const stabilized = this.quoteBasis.stabilize(qqQ, 'tencent');
        rememberValidUsRegular(instId, stabilized);
        return stabilized;
      }
      const cached = this.lastValidUsRegularQuotes.get(instId);
      if (primary && cached && isSameQuotePrice(cached.price, primary.price)) {
        return { ...cached, updatedAt: primary.updatedAt };
      }
      if (primary) {
        return alreadyStabilized
          ? primary
          : this.quoteBasis.stabilize(primary, primarySource);
      }
      return undefined;
    };

    const resolveMt5Extended = (
      regPrice: number,
      sinaQ: Quote | undefined,
      mt5Raw: Quote | undefined,
    ): ExtendedHoursQuote | undefined => {
      const sinaExt = sinaQ?.extendedQuote;
      let extendedQuote = sinaExt;
      if (
        usNowSession === 'overnight' &&
        isUsExtendedOpen &&
        mt5Raw &&
        mt5Raw.price > 0
      ) {
        const diff = mt5Raw.price - regPrice;
        extendedQuote = {
          session: 'overnight',
          price: mt5Raw.price,
          change: diff,
          changePercent: regPrice > 0 ? (diff / regPrice) * 100 : 0,
          updatedAt: mt5Raw.updatedAt,
        };
      } else if (
        (!sinaExt || sinaExt.session !== usNowSession) &&
        isUsExtendedOpen &&
        usNowSession !== 'regular' &&
        mt5Raw &&
        mt5Raw.price > 0
      ) {
        const diff = mt5Raw.price - regPrice;
        extendedQuote = {
          session: usNowSession,
          price: mt5Raw.price,
          change: diff,
          changePercent: regPrice > 0 ? (diff / regPrice) * 100 : 0,
          updatedAt: mt5Raw.updatedAt,
        };
      }
      return extendedQuote;
    };

    for (const inst of usStocks) {
      const cur = result[inst.id];
      const sinaQ = sinaUsQuotes[inst.id];
      if (isUsRegularOpen) {
        this.lastValidUsRegularQuotes.delete(inst.id);
        if (cur?.quoteSource === 'mt5') {
          const mt5Raw = mt5RawQuotes[inst.id] ?? cur;
          const qqQ = tencentUsBackup[inst.id];
          const officialRef =
            sinaQ && sinaQ.prevClose > 0
              ? { quote: sinaQ, source: 'sina' as QuoteSource }
              : qqQ && qqQ.prevClose > 0
                ? { quote: qqQ, source: 'tencent' as QuoteSource }
                : null;
          if (officialRef) {
            const reconciled = reconcileUsRegularMt5Quote(mt5Raw, officialRef.quote);
            result[inst.id] = this.quoteBasis.stabilize(reconciled, officialRef.source);
          } else {
            result[inst.id] = this.quoteBasis.stabilize(
              { ...mt5Raw, volume: undefined, extendedQuote: undefined },
              'mt5',
            );
          }
        } else if (cur?.extendedQuote) {
          result[inst.id] = { ...cur, extendedQuote: undefined };
        }
        continue;
      }

      if (cur?.quoteSource === 'futu') {
        const ext = cur.extendedQuote ?? sinaQ?.extendedQuote;
        if (isUsPreOpenReset) {
          result[inst.id] = clearUsQuoteForPreOpen({ ...cur, extendedQuote: ext });
        } else {
          const base = resolvePreResetRegular(inst.id, cur, 'futu', true) ?? cur;
          result[inst.id] = { ...base, extendedQuote: ext };
        }
        continue;
      }

      if (cur?.quoteSource === 'mt5') {
        const mt5Raw = mt5RawQuotes[inst.id];
        if (isUsPreOpenReset) {
          const base =
            sinaQ ??
            this.lastValidUsRegularQuotes.get(inst.id) ??
            (mt5Raw ? { ...mt5Raw, volume: undefined } : undefined);
          if (base) {
            const regPrice = base.price > 0 ? base.price : base.prevClose;
            const extendedQuote = resolveMt5Extended(regPrice, sinaQ, mt5Raw);
            result[inst.id] = clearUsQuoteForPreOpen({ ...base, extendedQuote });
          }
        } else {
          const regQuote = resolvePreResetRegular(inst.id, sinaQ, 'sina', false);
          if (regQuote) {
            const extendedQuote = resolveMt5Extended(regQuote.price, sinaQ, mt5Raw);
            result[inst.id] = { ...regQuote, extendedQuote };
          } else if (mt5Raw) {
            result[inst.id] = this.quoteBasis.stabilize({ ...mt5Raw, volume: undefined }, 'mt5');
          }
        }
        continue;
      }

      if (cur) {
        const ext = cur.extendedQuote ?? sinaQ?.extendedQuote;
        if (isUsPreOpenReset) {
          result[inst.id] = clearUsQuoteForPreOpen({ ...cur, extendedQuote: ext });
        } else {
          const base =
            resolvePreResetRegular(inst.id, cur, cur.quoteSource ?? 'eastmoney', true) ?? cur;
          result[inst.id] = { ...base, extendedQuote: ext };
        }
      } else if (sinaQ) {
        if (isUsPreOpenReset) {
          result[inst.id] = clearUsQuoteForPreOpen(sinaQ);
        } else {
          const base = resolvePreResetRegular(inst.id, sinaQ, 'sina', false);
          if (base) {
            result[inst.id] = { ...base, extendedQuote: sinaQ.extendedQuote };
          }
        }
      }
    }

    for (const local of localItems) {
      const candles = this.store.loadLocalCsvCandles(local.id);
      if (candles.length > 0) {
        const last = candles[candles.length - 1];
        const prev = candles.length > 1 ? candles[candles.length - 2] : last;
        const change = last.close - prev.close;
        const changePercent = prev.close !== 0 ? (change / prev.close) * 100 : 0;
        result[local.id] = this.quoteBasis.stabilize(
          {
            id: local.id,
            symbol: local.symbol,
            name: local.name,
            price: last.close,
            prevClose: prev.close,
            change,
            changePercent,
            high: last.high,
            low: last.low,
            open: last.open,
            volume: last.volume,
            updatedAt: last.timestamp,
          },
          'local',
        );
      }
    }

    return result;
  }

  private async fetchLatestCandleForSubscription(
    instrument: Instrument,
    timeframe: Timeframe,
    effectiveFqt: 0 | 1 | 2,
    allowRepin = false,
  ): Promise<Candle | null> {
    if (
      !this.isCryptoInstrument(instrument) &&
      this.mt5ServesKlines(instrument, timeframe) &&
      instrument.market !== 'CN_A' &&
      isMt5NativeTimeframe(timeframe) &&
      this.canUseMt5Shortcut(instrument, timeframe, allowRepin)
    ) {
      await this.ensureMt5Ready();
      const mt5Bars = await this.getMt5Klines(instrument, timeframe, 2);
      if (mt5Bars.length > 0) {
        this.pinKlineSource(instrument, timeframe, 'mt5');
        return mt5Bars[mt5Bars.length - 1];
      }
    }

    if (isBuiltinTimeframe(timeframe)) {
      const bars = await this.fetchKlinesWithFailover(
        instrument,
        timeframe,
        2,
        undefined,
        effectiveFqt,
        allowRepin,
      );
      return bars.length > 0 ? bars[bars.length - 1] : null;
    }

    const isCrypto = this.isCryptoInstrument(instrument);
    const plan = resolveResamplePlan(timeframe, { isCrypto });
    const isFullSeriesNonCrypto =
      !isCrypto &&
      (plan.strategy === 'trading_days' ||
        plan.strategy === 'trading_weeks' ||
        plan.strategy === 'calendar_months');

    if (isFullSeriesNonCrypto) {
      const allBase = await this.refreshTailOfNonCryptoBaseSeries(
        instrument,
        plan.baseTimeframe as '1d' | '1w' | '1M',
        effectiveFqt,
        allowRepin,
      );
      if (allBase.length === 0) return null;
      if (plan.strategy === 'calendar_months') {
        const tailResampled = resampleCandles(
          allBase.slice(-Math.max(plan.span * 2, 12)),
          plan,
        );
        return tailResampled.length > 0 ? tailResampled[tailResampled.length - 1] : null;
      }
      const tailStart = Math.floor((allBase.length - 1) / plan.span) * plan.span;
      return mergeCandleGroup(allBase.slice(tailStart));
    }

    const { bars } = await this.fetchBaseBarsPaged(
      instrument,
      plan.baseTimeframe,
      Math.min(Math.max(plan.factor * 3, 12), 200),
      undefined,
      effectiveFqt,
      isCrypto,
      allowRepin,
    );
    const resampled = resampleCandles(bars, plan);
    return resampled.length > 0 ? resampled[resampled.length - 1] : null;
  }

  subscribeKline(
    subId: string,
    instrument: Instrument,
    timeframe: Timeframe,
    fqt: 0 | 1 | 2 | undefined,
    onCandle: (candle: Candle) => void,
    onQuote?: (quote: Quote) => void,
    sessionFilter?: UsSessionFilter,
    notifyId?: string,
  ): void {
    this.unsubscribeKline(subId);

    if (instrument.source === 'local') return;

    const resetId = notifyId ?? subId;
    if (!this.isCryptoInstrument(instrument)) {
      const timeframes = new Set<string>([timeframe]);
      if (!isBuiltinTimeframe(timeframe)) {
        timeframes.add(resolveResamplePlan(timeframe, { isCrypto: false }).baseTimeframe);
      }
      this.klineSubMeta.set(subId, { instrumentId: instrument.id, timeframes, notifyId: resetId });
    }

    const effectiveFilter: UsSessionFilter = sessionFilter ?? 'all';
    const applyUsFilter =
      effectiveFilter !== 'all' &&
      isUsSessionInstrument(instrument) &&
      isIntradayTimeframe(timeframe);

    if (
      applyUsFilter &&
      effectiveFilter === 'regular' &&
      canResampleUsRthFrom30m(timeframe)
    ) {
      const intervalMinutes = parseTimeframe(timeframe)?.approxMinutes ?? 60;
      const innerSubId = `${subId}::rth30m`;
      let stopped = false;
      const bucketBars = new Map<number, Candle>();
      let currentBucketKey: string | null = null;
      let currentBucketMaxTs = -Infinity;
      let seeding = false;
      // The first bucket is joined midway: hold it until its earlier bars are fetched.
      let firstSeeded = false;

      const emitBucket = () => {
        if (!firstSeeded) return;
        const sorted = dedupAndSortCandles(Array.from(bucketBars.values()));
        if (sorted.length === 0) return;
        onCandle(mergeCandleGroup(sorted));
      };

      const seedBucket = async (targetKey: string) => {
        if (seeding || stopped) return;
        seeding = true;
        try {
          const seedLimit = Math.min(Math.max((intervalMinutes / 30) * 4, 12), 100);
          const bars = await this.fetchKlinesResolved(
            instrument,
            '30m',
            seedLimit,
            undefined,
            fqt ?? this.settings.defaultFqt,
          );
          if (stopped || currentBucketKey !== targetKey) return;
          for (const b of bars) {
            if (
              getUsRthBucketKey(b.timestamp, intervalMinutes) === targetKey &&
              !bucketBars.has(b.timestamp)
            ) {
              bucketBars.set(b.timestamp, b);
            }
          }
        } catch {
          // ignore transient seed errors; live ticks still build forward
        } finally {
          seeding = false;
          if (!stopped) {
            firstSeeded = true;
            emitBucket();
          }
        }
      };

      this.subscribeKline(
        innerSubId,
        instrument,
        '30m',
        fqt,
        (baseCandle) => {
          if (stopped) return;
          const key = getUsRthBucketKey(baseCandle.timestamp, intervalMinutes);
          if (!key) return;
          const isFirstKey = currentBucketKey === null;
          if (currentBucketKey !== null && key !== currentBucketKey) {
            if (baseCandle.timestamp < currentBucketMaxTs) return;
            bucketBars.clear();
            // A bucket that started while live is whole from its first bar.
            firstSeeded = true;
          }
          currentBucketKey = key;
          currentBucketMaxTs = Math.max(currentBucketMaxTs, baseCandle.timestamp);
          bucketBars.set(baseCandle.timestamp, baseCandle);
          emitBucket();
          if (isFirstKey) {
            void seedBucket(key);
          }
        },
        onQuote,
        'all',
        resetId,
      );

      this.subscriptions.set(subId, () => {
        stopped = true;
        this.unsubscribeKline(innerSubId);
      });
      return;
    }

    const rawOnQuote = onQuote;
    onQuote = rawOnQuote
      ? (q) => {
          if (instrument.market === 'US' && !q.extendedQuote && q.quoteSource !== 'eastmoney') {
            const now = Date.now();
            const usSession = classifyUsSession(now);
            if (usSession !== 'regular' && isMarketTradingAt(instrument, now) === true) {
              rawOnQuote({ ...q, priceOnly: true, extendedSession: usSession });
              return;
            }
          }
          rawOnQuote(q);
        }
      : undefined;

    const effectiveOnCandle = applyUsFilter
      ? (candle: Candle) => {
          if (doesBarMatchUsSessionFilter(candle.timestamp, timeframe, effectiveFilter)) {
            onCandle(candle);
          }
        }
      : onCandle;

    if (
      (instrument.market === 'CRYPTO' || instrument.source === 'binance') &&
      !this.prefersGate(instrument)
    ) {
      if (isBinanceNativeTimeframe(timeframe)) {
        const unsub = subscribeBinanceKline(
          instrument.symbol,
          timeframe,
          this.settings.binanceWsUrl,
          (candle) => {
            effectiveOnCandle(candle);
            if (onQuote) {
              onQuote({
                id: instrument.id,
                symbol: instrument.symbol,
                name: instrument.name,
                price: candle.close,
                prevClose: candle.open,
                change: candle.close - candle.open,
                changePercent:
                  candle.open > 0 ? ((candle.close - candle.open) / candle.open) * 100 : 0,
                high: candle.high,
                low: candle.low,
                open: candle.open,
                volume: candle.volume,
                updatedAt: Date.now(),
                priceOnly: true,
              });
            }
          },
        );
        this.subscriptions.set(subId, unsub);
        return;
      }

      const plan = resolveResamplePlan(timeframe, { isCrypto: true });
      let stopped = false;
      const bucketBars = new Map<number, Candle>();
      let currentBucketKey: number | null = null;
      // The first bucket is joined midway: hold it until the seed fetch settles.
      let firstSeeded = false;

      const emitMergedBucket = () => {
        if (!firstSeeded) return;
        const sorted = dedupAndSortCandles(Array.from(bucketBars.values()));
        if (sorted.length === 0) return;
        const merged = mergeCandleGroup(sorted);
        effectiveOnCandle(merged);
        if (onQuote) {
          onQuote({
            id: instrument.id,
            symbol: instrument.symbol,
            name: instrument.name,
            price: merged.close,
            prevClose: merged.open,
            change: merged.close - merged.open,
            changePercent:
              merged.open > 0 ? ((merged.close - merged.open) / merged.open) * 100 : 0,
            high: merged.high,
            low: merged.low,
            open: merged.open,
            volume: merged.volume,
            updatedAt: Date.now(),
            priceOnly: true,
          });
        }
      };

      const seedLimit = Math.min(Math.max(plan.factor * 2 + 2, 12), 100);
      void fetchBinanceKlines(
        instrument.symbol,
        plan.baseTimeframe,
        seedLimit,
        undefined,
        this.settings.binanceRestUrl,
      )
        .then((bars) => {
          if (stopped) return;
          firstSeeded = true;
          if (bars.length === 0) {
            emitMergedBucket();
            return;
          }
          const sorted = dedupAndSortCandles(bars);
          const latestBar = sorted[sorted.length - 1];
          const targetKey = currentBucketKey ?? getBucketKeyForBar(latestBar, plan);
          if (targetKey === null) return;
          currentBucketKey = targetKey;
          for (const bar of sorted) {
            if (getBucketKeyForBar(bar, plan) === targetKey && !bucketBars.has(bar.timestamp)) {
              bucketBars.set(bar.timestamp, bar);
            }
          }
          emitMergedBucket();
        })
        .catch(() => {
          // Transient seed error: show what the live WS has built so far.
          if (stopped) return;
          firstSeeded = true;
          emitMergedBucket();
        });

      const unsubBase = subscribeBinanceKline(
        instrument.symbol,
        plan.baseTimeframe,
        this.settings.binanceWsUrl,
        (baseCandle) => {
          if (stopped) return;
          const key = getBucketKeyForBar(baseCandle, plan);
          if (key === null) return;
          if (currentBucketKey !== null && key !== currentBucketKey) {
            if (key < currentBucketKey) return;
            bucketBars.clear();
            firstSeeded = true;
          }
          currentBucketKey = key;
          bucketBars.set(baseCandle.timestamp, baseCandle);
          emitMergedBucket();
        },
      );

      this.subscriptions.set(subId, () => {
        stopped = true;
        unsubBase();
      });
      return;
    }

    // Futu: one 1m subscription per stock feeds every intraday timeframe, built here
    // with Futu's own buckets. Only when the history came from Futu, so bars line up.
    if (
      isBuiltinTimeframe(timeframe) &&
      this.futuServesKlines(instrument, timeframe) &&
      this.getPinnedKlineSource(instrument, timeframe) === 'futu'
    ) {
      const effectiveFqt = fqt ?? this.settings.defaultFqt;
      const aggregator = new FutuMinuteBucketAggregator(timeframe);
      let cancelled = false;
      let futuUnsub: (() => void) | null = null;
      let fallbackUnsub: (() => void) | null = null;
      let reconcileTimer: ReturnType<typeof setInterval> | null = null;
      let rolloverTimer: ReturnType<typeof setTimeout> | null = null;
      const emit = (bars: Candle[]) => {
        if (cancelled) return;
        for (const bar of bars) effectiveOnCandle(bar);
      };
      // Seeds the forming bar, corrects the previous one and fills buckets a dropped
      // connection or a missed push left out (from the oldest bucket kept, so a hole
      // stays fillable for a few more reconciliations if one fetch fails).
      const reconcile = async () => {
        const now = Date.now();
        const start =
          aggregator.reconcileStartWithin(now, (FUTU_RECONCILE_MAX_MINUTES - 3) * 60_000) ??
          futuUsBucketStartMs(now, timeframe);
        const minutes = Math.ceil((Date.now() - start) / 60_000) + 2;
        const bars = await this.futu
          .getUsIntradayKlines(
            instrument,
            '1m',
            Math.min(Math.max(minutes, 2), FUTU_RECONCILE_MAX_MINUTES),
            undefined,
            effectiveFqt,
          )
          .catch((err: unknown) => {
            // Logged so an occasional missing bar can be traced to a failed fetch
            // (network, OpenD, or Futu's history rate limit).
            console.warn(
              `[futu] reconcile failed for ${instrument.symbol} ${timeframe}:`,
              err instanceof Error ? err.message : err,
            );
            return [] as Candle[];
          });
        emit(aggregator.ingest(bars, start));
      };

      this.subscriptions.set(subId, () => {
        cancelled = true;
        if (reconcileTimer) clearInterval(reconcileTimer);
        if (rolloverTimer) clearTimeout(rolloverTimer);
        if (futuUnsub) futuUnsub();
        if (fallbackUnsub) fallbackUnsub();
      });

      const scheduleReconcile = (delayMs: number) => {
        if (rolloverTimer) return;
        rolloverTimer = setTimeout(() => {
          rolloverTimer = null;
          if (!cancelled) void reconcile();
        }, delayMs);
      };
      const onMinuteBar = (bar: Candle) => {
        const before = aggregator.currentBucketStart;
        emit(aggregator.ingest([bar]));
        const after = aggregator.currentBucketStart;
        if (aggregator.hasHeldBars) {
          // Joined a bar midway: fetch its earlier minutes before showing it.
          scheduleReconcile(FUTU_HELD_RECONCILE_DELAY_MS);
        } else if (before !== null && after !== null && after > before) {
          // A new bucket started: re-fetch shortly so the finished bar gets its final
          // minute and any bucket skipped by a dropped push is filled.
          scheduleReconcile(FUTU_ROLLOVER_RECONCILE_DELAY_MS);
        }
      };

      void this.futu
        .subscribeUsMinuteBars(subId, instrument, effectiveFqt, onMinuteBar)
        .then((unsub) => {
          if (cancelled) {
            unsub();
            return;
          }
          futuUnsub = unsub;
          void reconcile();
          reconcileTimer = setInterval(() => void reconcile(), 60_000);
        })
        .catch(() => {
          if (cancelled) return;
          fallbackUnsub = this.startFallbackKlineSubscription(
            instrument,
            timeframe,
            fqt,
            effectiveOnCandle,
            onQuote,
            resetId,
          );
        });
      return;
    }

    if (
      this.mt5ServesKlines(instrument, timeframe) &&
      instrument.market !== 'CN_A' &&
      (instrument.source === 'mt5' || !this.isCryptoInstrument(instrument))
    ) {
      let cancelled = false;
      let mt5Unsub: (() => void) | null = null;
      let fallbackUnsub: (() => void) | null = null;

      this.subscriptions.set(subId, () => {
        cancelled = true;
        if (mt5Unsub) mt5Unsub();
        if (fallbackUnsub) fallbackUnsub();
      });

      const startMt5Sub = async () => {
        await this.ensureMt5Ready();
        if (cancelled) return;

        const mt5Sym = await this.mt5.resolveSymbol(instrument);
        if (cancelled) return;

        if (!mt5Sym) {
          if (instrument.source !== 'mt5' || resolveMt5InstrumentToFallback(instrument)) {
            fallbackUnsub = this.startFallbackKlineSubscription(
              instrument,
              timeframe,
              fqt,
              effectiveOnCandle,
              onQuote,
              resetId,
            );
          }
          return;
        }

        if (isMt5NativeTimeframe(timeframe)) {
          const emitLive = this.withUsExchangeVolume(instrument, timeframe, (candle) => {
            if (!cancelled) effectiveOnCandle(candle);
          });
          // The stream resumes from the forming bar only: re-send every bar since the
          // drop so the chart has no hole (it replaces bars it already has).
          const backfill = async (downSince: number) => {
            const spanMs = (parseTimeframe(timeframe)?.approxMinutes ?? 1) * 60_000;
            const limit = Math.min(Math.ceil((Date.now() - downSince) / spanMs) + 3, 500);
            const bars = await this.getMt5Klines(instrument, timeframe, limit).catch(
              () => [] as Candle[],
            );
            if (cancelled) return;
            if (bars.length === 0) {
              this.requestKlineReset(resetId);
              return;
            }
            for (const bar of dedupAndSortCandles(bars)) effectiveOnCandle(bar);
          };
          try {
            const unsub = await this.mt5.subscribeKline(
              subId,
              instrument,
              timeframe,
              emitLive,
              onQuote,
              (downSince) => void backfill(downSince),
            );
            if (cancelled) {
              unsub();
              return;
            }
            mt5Unsub = unsub;
          } catch {
            if (!cancelled && (instrument.source !== 'mt5' || resolveMt5InstrumentToFallback(instrument))) {
              fallbackUnsub = this.startFallbackKlineSubscription(
                instrument,
                timeframe,
                fqt,
                effectiveOnCandle,
                onQuote,
                resetId,
              );
            }
          }
          return;
        }

        const plan = resolveResamplePlan(timeframe, { isCrypto: false });
        const effectiveFqt = fqt ?? this.settings.defaultFqt;
        const isFullSeries =
          plan.strategy === 'trading_days' ||
          plan.strategy === 'trading_weeks' ||
          plan.strategy === 'calendar_months';
        const bucketBars = new Map<number, Candle>();
        let currentBucketKey: number | null = null;

        const handleMt5CustomBar = async (baseCandle: Candle) => {
          if (cancelled) return;
          if (isFullSeries) {
            const baseTf = plan.baseTimeframe as '1d' | '1w' | '1M';
            const cacheKey = this.getBaseSeriesCacheKey(instrument, baseTf, effectiveFqt);
            const existing =
              this.baseSeriesCache.get(cacheKey)?.data ??
              (await this.getFullNonCryptoBaseSeries(instrument, baseTf, effectiveFqt).catch(
                () => [] as Candle[],
              ));
            if (cancelled) return;
            const mergedSeries = dedupAndSortCandles([...existing, baseCandle]);
            if (mergedSeries.length === 0) return;
            this.baseSeriesCache.set(cacheKey, {
              expiresAt: Date.now() + 15000,
              data: mergedSeries,
            });
            if (plan.strategy === 'calendar_months') {
              const tailResampled = resampleCandles(
                mergedSeries.slice(-Math.max(plan.span * 2, 12)),
                plan,
              );
              if (tailResampled.length > 0) {
                effectiveOnCandle(tailResampled[tailResampled.length - 1]);
              }
            } else {
              const tailStart =
                Math.floor((mergedSeries.length - 1) / plan.span) * plan.span;
              effectiveOnCandle(mergeCandleGroup(mergedSeries.slice(tailStart)));
            }
            return;
          }

          const key = getBucketKeyForBar(baseCandle, plan);
          if (key === null) return;
          if (currentBucketKey === null) {
            const { bars } = await this.fetchBaseBarsPaged(
              instrument,
              plan.baseTimeframe,
              Math.min(Math.max(plan.factor * 2, 12), 100),
              undefined,
              effectiveFqt,
              false,
            ).catch(() => ({ bars: [] as Candle[], hitCap: false }));
            if (cancelled) return;
            for (const b of bars) {
              if (getBucketKeyForBar(b, plan) === key && !bucketBars.has(b.timestamp)) {
                bucketBars.set(b.timestamp, b);
              }
            }
          } else if (key !== currentBucketKey) {
            if (key < currentBucketKey) return;
            bucketBars.clear();
          }
          currentBucketKey = key;
          bucketBars.set(baseCandle.timestamp, baseCandle);
          const sorted = dedupAndSortCandles(Array.from(bucketBars.values()));
          if (sorted.length > 0) {
            effectiveOnCandle(mergeCandleGroup(sorted));
          }
        };

        try {
          const unsub = await this.mt5.subscribeKline(
            subId,
            instrument,
            plan.baseTimeframe,
            this.withUsExchangeVolume(instrument, plan.baseTimeframe, (baseCandle) => {
              void handleMt5CustomBar(baseCandle);
            }),
            onQuote,
            // Resampled bars missed while the stream was down: reload the series.
            () => {
              if (!cancelled) this.requestKlineReset(resetId);
            },
          );
          if (cancelled) {
            unsub();
            return;
          }
          mt5Unsub = unsub;
        } catch {
          if (!cancelled && (instrument.source !== 'mt5' || resolveMt5InstrumentToFallback(instrument))) {
            fallbackUnsub = this.startFallbackKlineSubscription(
              instrument,
              timeframe,
              fqt,
              effectiveOnCandle,
              onQuote,
              resetId,
            );
          }
        }
      };

      void startMt5Sub();
      return;
    }

    if (instrument.source === 'mt5' && !resolveMt5InstrumentToFallback(instrument)) {
      return;
    }

    const cleanup = this.startFallbackKlineSubscription(
      instrument,
      timeframe,
      fqt,
      effectiveOnCandle,
      onQuote,
      resetId,
    );
    this.subscriptions.set(subId, cleanup);
  }

  private startFallbackKlineSubscription(
    instrument: Instrument,
    timeframe: Timeframe,
    fqt: 0 | 1 | 2 | undefined,
    onCandle: (candle: Candle) => void,
    onQuote: ((quote: Quote) => void) | undefined,
    resetId: string,
  ): () => void {
    let active = true;
    let latestBar: Candle | null = null;
    let lastSignature = '';
    let inFlight = false;
    let rerunRequested = false;
    let failures = 0;
    let lastPollOkAt = 0;
    let lastStaleKickAt = 0;
    let endedKickFor: number | null = null;
    let boundaryTimer: ReturnType<typeof setTimeout> | null = null;
    let boundaryFor: number | null = null;
    const pollMs = instrument.market === 'CRYPTO' ? 3000 : 12000;
    const intraday = isIntradayTimeframe(timeframe);
    const spanMs = (parseTimeframe(timeframe)?.approxMinutes ?? 0) * 60_000;
    const effectiveFqt = () => fqt ?? this.settings.defaultFqt;
    // Price the live stream has shown on the forming bar. A poll's copy of that bar
    // can lag it by a few seconds; taken as is, a red bar would flash green until
    // the next tick. The poll keeps open and volume, the live stream the close.
    let live: { ts: number; close: number; high: number; low: number; at: number } | null = null;
    const withLivePrice = (bar: Candle): Candle => {
      const now = Date.now();
      if (
        !live ||
        live.ts !== bar.timestamp ||
        now - live.at > pollMs * 2 ||
        !isBarStillActiveForSse(bar.timestamp, timeframe, now)
      ) {
        return bar;
      }
      return {
        ...bar,
        close: live.close,
        high: Math.max(bar.high, live.high),
        low: Math.min(bar.low, live.low),
      };
    };

    const emitIfChanged = (bar: Candle) => {
      const sig = `${bar.timestamp}:${bar.open}:${bar.high}:${bar.low}:${bar.close}:${bar.volume}`;
      if (sig !== lastSignature) {
        lastSignature = sig;
        onCandle(bar);
      }
    };

    // Emit every recent bar from `fromTs` on, oldest first. The chart replaces a
    // bar with the same timestamp, appends newer ones and ignores older ones, so
    // this closes any gap left by missed polls (sleep, network loss, throttling).
    // `fromTs` null = first poll: send everything fetched.
    const emitRecentFrom = async (fromTs: number | null): Promise<boolean> => {
      for (const limit of BACKFILL_LIMITS) {
        const bars = dedupAndSortCandles(
          await this.fetchKlinesResolved(instrument, timeframe, limit, undefined, effectiveFqt()),
        );
        if (!active) return true;
        if (bars.length === 0) continue;
        if (fromTs !== null && bars[0].timestamp > fromTs) continue;
        for (const raw of bars) {
          if (fromTs !== null && raw.timestamp < fromTs) continue;
          const bar = withLivePrice(raw);
          latestBar = bar;
          emitIfChanged(bar);
        }
        return true;
      }
      return false;
    };

    const reconcileLatestBar = async () => {
      if (!active) return;
      if (inFlight) {
        rerunRequested = true;
        return;
      }
      inFlight = true;
      try {
        if (latestBar === null) {
          // First poll: send the last few bars so anything that closed between
          // the history load and this subscription is not skipped.
          await emitRecentFrom(null);
          if (latestBar) {
            failures = 0;
            lastPollOkAt = Date.now();
          }
          return;
        }

        // After repeated failures of the pinned provider, let the chain pick
        // another one; a provider switch makes the chart reload from it.
        const allowRepin = failures >= PINNED_FAILURES_BEFORE_REPIN;
        const fetched = await this.fetchLatestCandleForSubscription(
          instrument,
          timeframe,
          effectiveFqt(),
          allowRepin,
        );
        if (!active) return;
        const bar = fetched ? withLivePrice(fetched) : null;
        if (!bar) {
          failures += 1;
          return;
        }
        failures = 0;
        lastPollOkAt = Date.now();

        const prev: Candle = latestBar;
        if (bar.timestamp < prev.timestamp) return;
        if (bar.timestamp > prev.timestamp) {
          // Rolled over: finalize the previous bar and fill every bar since.
          const filled = await emitRecentFrom(prev.timestamp);
          if (!active) return;
          if (!filled) {
            this.requestKlineReset(resetId);
            return;
          }
          if (latestBar && bar.timestamp < latestBar.timestamp) return;
        }
        latestBar = bar;
        emitIfChanged(bar);
      } catch {
        failures += 1;
      } finally {
        inFlight = false;
        scheduleBoundaryPoll();
        if (rerunRequested && active) {
          rerunRequested = false;
          void reconcileLatestBar();
        }
      }
    };

    // Poll right after the held bar's period ends, so the next bar shows up within a
    // couple of seconds instead of at the next regular poll.
    const scheduleBoundaryPoll = () => {
      if (!active || !intraday || spanMs <= 0 || !latestBar) return;
      if (boundaryFor === latestBar.timestamp && boundaryTimer) return;
      const due = latestBar.timestamp + spanMs + BOUNDARY_POLL_DELAY_MS - Date.now();
      if (due <= 0 || due > 6 * 60 * 60_000) return;
      if (boundaryTimer) clearTimeout(boundaryTimer);
      boundaryFor = latestBar.timestamp;
      boundaryTimer = setTimeout(() => {
        boundaryTimer = null;
        void reconcileLatestBar();
      }, due);
    };

    const refresh = () => {
      void reconcileLatestBar();
    };
    this.liveRefreshers.add(refresh);

    // Seed current anchor bar right away
    void reconcileLatestBar();

    // True real-time SSE stream for Eastmoney-backed markets (including mapped MT5 fallbacks)
    let stopSse: (() => void) | null = null;
    const sseInstrument =
      instrument.source === 'mt5' ? resolveMt5InstrumentToFallback(instrument) : instrument;
    if (sseInstrument?.source === 'eastmoney') {
      const secid = sseInstrument.secid || sseInstrument.id;
      stopSse = subscribeEastmoneySSE(secid, (tick) => {
        if (!active) return;
        if (onQuote) {
          const rawQuote: Quote = {
            id: instrument.id,
            symbol: instrument.symbol,
            name: instrument.name,
            price: tick.price,
            prevClose: tick.prevClose,
            change: tick.change,
            changePercent: tick.changePercent,
            high: tick.high,
            low: tick.low,
            open: tick.open,
            volume: tick.volume,
            updatedAt: Date.now(),
            priceOnly: tick.hasPrevClose ? undefined : true,
          };
          if (!tick.hasPrevClose) {
            onQuote({ ...rawQuote, quoteSource: 'eastmoney' });
          } else if (instrument.market === 'US') {
            const now = Date.now();
            const usRegularOpen =
              classifyUsSession(now) === 'regular' &&
              isMarketTradingAt(instrument, now, { usRegularOnly: true }) === true;
            if (!usRegularOpen) {
              if (isUsPreOpenResetWindow(now)) {
                this.quoteBasis.clearIds([instrument.id]);
                onQuote({ ...clearUsQuoteForPreOpen(rawQuote), quoteSource: 'eastmoney' });
              } else if (!isUsPreOpenClearedQuote(rawQuote)) {
                onQuote(this.quoteBasis.stabilize(rawQuote, 'eastmoney'));
              }
            } else {
              onQuote(this.quoteBasis.stabilize(rawQuote, 'eastmoney'));
            }
          } else {
            onQuote(this.quoteBasis.stabilize(rawQuote, 'eastmoney'));
          }
        }
        // SSE pushes unadjusted prices. Under 后复权 the bar is on a different
        // scale, so leave it to the reconciliation poll instead of mixing scales.
        if (latestBar && (fqt ?? this.settings.defaultFqt) !== 2) {
          const now = Date.now();
          // The held bar's period is over: this tick belongs to the next bar, which
          // only a poll can open. Fetch it now rather than paint onto the old bar.
          if (hasIntradayBarEnded(latestBar.timestamp, timeframe, now)) {
            if (endedKickFor !== latestBar.timestamp || now - lastStaleKickAt > 15_000) {
              endedKickFor = latestBar.timestamp;
              lastStaleKickAt = now;
              void reconcileLatestBar();
            }
            return;
          }
          if (!isStockPeriodBarCurrent(latestBar.timestamp, timeframe, sseInstrument.market, now)) {
            return;
          }
          if (now - lastPollOkAt > pollMs * 2) {
            if (now - lastStaleKickAt > 3000) {
              lastStaleKickAt = now;
              void reconcileLatestBar();
            }
            // Only drop SSE ticks when the held bar has genuinely rolled past its
            // timeframe span (e.g. after sleep). While it is still the active
            // forming bar (like today's 1d bar), keep live prices flowing so the
            // chart stays in sync with the watchlist while polling recovers.
            if (!isBarStillActiveForSse(latestBar.timestamp, timeframe, now)) {
              return;
            }
          }
          latestBar = {
            ...latestBar,
            close: tick.price,
            high: Math.max(latestBar.high, tick.price),
            low: Math.min(latestBar.low, tick.price),
          };
          const same = live?.ts === latestBar.timestamp ? live : null;
          live = {
            ts: latestBar.timestamp,
            close: tick.price,
            high: Math.max(same?.high ?? tick.price, tick.price),
            low: Math.min(same?.low ?? tick.price, tick.price),
            at: now,
          };
          emitIfChanged(latestBar);
        }
      });
    }

    // Gentle reconciliation poll for timeframe rollovers (or primary poll for Gate)
    const timer = setInterval(refresh, pollMs);

    return () => {
      active = false;
      clearInterval(timer);
      if (boundaryTimer) clearTimeout(boundaryTimer);
      this.liveRefreshers.delete(refresh);
      if (stopSse) stopSse();
    };
  }

  unsubscribeKline(subId: string): void {
    this.klineSubMeta.delete(subId);
    const cleanup = this.subscriptions.get(subId);
    if (cleanup) {
      cleanup();
      this.subscriptions.delete(subId);
    }
  }

  subscribeOrderBook(
    subId: string,
    instrument: Instrument,
    onUpdate: (update: OrderBookUpdate) => void,
  ): void {
    this.unsubscribeOrderBook(subId);

    if (instrument.source === 'local') {
      onUpdate({
        subId,
        status: 'unsupported',
        reason: '本地 CSV 品种暂无盘口数据',
        
      });
      return;
    }

    let cancelled = false;
    let innerCleanup: (() => void) | null = null;

    const registerCleanup = (fn: () => void) => {
      if (cancelled) {
        fn();
        return;
      }
      innerCleanup = fn;
    };

    this.orderBookSubscriptions.set(subId, () => {
      cancelled = true;
      if (innerCleanup) {
        innerCleanup();
        innerCleanup = null;
      }
    });

    const emitReady = (snapshot: OrderBookSnapshot) => {
      if (!cancelled) {
        onUpdate({ subId, status: 'ready', snapshot });
      }
    };

    const emitUnsupported = (reason: string, hint?: string) => {
      if (!cancelled) {
        onUpdate({ subId, status: 'unsupported', reason, hint });
      }
    };

    const emitError = (message: string) => {
      if (!cancelled) {
        onUpdate({ subId, status: 'error', message });
      }
    };

    // 1. Crypto (Binance WS + Gate REST polling failover)
    if (
      instrument.market === 'CRYPTO' ||
      instrument.source === 'binance' ||
      instrument.source === 'gate'
    ) {
      const startGatePoller = (allowBinanceFallback: boolean): (() => void) => {
        let active = true;
        let hasDelivered = false;
        const pollOnce = async () => {
          if (!active || cancelled) return;
          try {
            const [book, trades] = await Promise.all([
              fetchGateOrderBook(instrument.symbol, 1000, this.settings.gateRestUrl),
              fetchGateRecentTrades(instrument.symbol, 40, this.settings.gateRestUrl).catch(
                () => [] as TradeTick[],
              ),
            ]);
            if (!active || cancelled) return;
            hasDelivered = true;
            emitReady({
              instrumentId: instrument.id,
              source: 'gate',
              sourceLabel: 'Gate.io',
              transport: 'poll',
              depthKind: 'l2',
              unitLabel: '',
              bids: book.bids,
              asks: book.asks,
              lastPrice: trades[0]?.price,
              trades,
              supportsTrades: true,
              updatedAt: Date.now(),
            });
          } catch (err) {
            if (!active || cancelled) return;
            if (allowBinanceFallback) {
              try {
                const [book, trades] = await Promise.all([
                  fetchBinanceOrderBook(instrument.symbol, 500, this.settings.binanceRestUrl),
                  fetchBinanceRecentTrades(instrument.symbol, 40, this.settings.binanceRestUrl).catch(
                    () => [] as TradeTick[],
                  ),
                ]);
                if (!active || cancelled) return;
                hasDelivered = true;
                emitReady({
                  instrumentId: instrument.id,
                  source: 'binance',
                  sourceLabel: 'Binance',
                  transport: 'poll',
                  depthKind: 'l2',
                  unitLabel: '',
                  bids: book.bids,
                  asks: book.asks,
                  lastPrice: trades[0]?.price,
                  trades,
                  supportsTrades: true,
                  updatedAt: Date.now(),
                });
                return;
              } catch {
                // fall through to error
              }
            }
            if (!hasDelivered) {
              emitError(err instanceof Error ? err.message : '无法获取加密货币盘口数据');
            }
          }
        };

        void pollOnce();
        const timer = setInterval(() => {
          void pollOnce();
        }, 1000);
        return () => {
          active = false;
          clearInterval(timer);
        };
      };

      const preferGate =
        this.prefersGate(instrument);
      if (preferGate) {
        registerCleanup(startGatePoller(true));
        return;
      }

      let binanceStop: (() => void) | null = null;
      let gateStop: (() => void) | null = null;
      binanceStop = subscribeBinanceOrderBook(
        instrument.symbol,
        this.settings.binanceWsUrl,
        this.settings.binanceRestUrl,
        instrument,
        emitReady,
        () => {
          if (cancelled) return;
          if (binanceStop) {
            binanceStop();
            binanceStop = null;
          }
          gateStop = startGatePoller(false);
        },
      );
      registerCleanup(() => {
        if (binanceStop) binanceStop();
        if (gateStop) gateStop();
      });
      return;
    }

    // 2. Direct MT5 polling helper
    const startMt5Poller = (): (() => void) => {
      let active = true;
      let hasDelivered = false;
      let consecutiveMisses = 0;

      const pollOnce = async () => {
        if (!active || cancelled) return;
        try {
          await this.ensureMt5Ready();
          const snap = await this.mt5.getOrderBook(instrument);
          if (!active || cancelled) return;
          if (snap) {
            hasDelivered = true;
            consecutiveMisses = 0;
            emitReady(snap);
          } else {
            consecutiveMisses += 1;
            if (!hasDelivered && consecutiveMisses >= 2) {
              emitError('MT5 网关暂未返回该品种的买卖报价');
            }
          }
        } catch (err) {
          if (!active || cancelled) return;
          if (!hasDelivered) {
            emitError(err instanceof Error ? err.message : 'MT5 盘口获取失败');
          }
        }
      };

      void pollOnce();
      const timer = setInterval(() => {
        void pollOnce();
      }, 700);
      return () => {
        active = false;
        clearInterval(timer);
      };
    };

    if (instrument.source === 'mt5') {
      const fallbackInst = resolveMt5InstrumentToFallback(instrument);
      if (!this.settings.mt5Enabled) {
        if (fallbackInst) {
          this.subscribeOrderBook(subId, fallbackInst, onUpdate);
          return;
        }
        emitUnsupported('MT5 本地网关未启用');
        return;
      }
      if (!fallbackInst) {
        registerCleanup(startMt5Poller());
        return;
      }
      void (async () => {
        await this.ensureMt5Ready();
        if (cancelled) return;
        const snap = await this.mt5.getOrderBook(instrument).catch(() => null);
        if (cancelled) return;
        if (snap) {
          emitReady(snap);
          registerCleanup(startMt5Poller());
        } else {
          this.subscribeOrderBook(subId, fallbackInst, onUpdate);
        }
      })();
      return;
    }

    // 3. Fallback router for non-crypto instruments (MT5 -> CN_A -> Futures/Forex -> US/HK)
    const startFallbackOrderBook = async () => {
      if (cancelled) return;

      if (this.settings.mt5Enabled && instrument.market !== 'CN_A') {
        try {
          await this.ensureMt5Ready();
          const mt5Sym = await this.mt5.resolveSymbol(instrument);
          if (cancelled) return;
          if (mt5Sym) {
            registerCleanup(startMt5Poller());
            return;
          }
        } catch {
          // fall through to public free feeds
        }
      }

      if (cancelled) return;

      if (instrument.market === 'CN_A') {
        const secid = instrument.secid || instrument.id;
        const qqCode = secidToTencentCode(secid, instrument.market);
        if (!qqCode) {
          emitUnsupported('暂不支持该 A 股代码的盘口查询');
          return;
        }

        let active = true;
        let hasDelivered = false;
        let latestBook: OrderBookSnapshot | null = null;
        let latestTrades: TradeTick[] = [];

        const pushCombined = () => {
          if (!active || cancelled || !latestBook) return;
          hasDelivered = true;
          emitReady({
            ...latestBook,
            trades: latestTrades,
            supportsTrades: true,
          });
        };

        const pollBook = async () => {
          if (!active || cancelled) return;
          try {
            const snap = await fetchTencentOrderBook(instrument);
            if (!active || cancelled) return;
            if (snap) {
              latestBook = snap;
              pushCombined();
            } else if (!hasDelivered) {
              emitError('暂未获取到五档盘口数据（可能处于非交易时段或停牌）');
            }
          } catch (err) {
            if (!active || cancelled) return;
            if (!hasDelivered) {
              emitError(err instanceof Error ? err.message : 'A 股盘口获取失败');
            }
          }
        };

        const pollTrades = async () => {
          if (!active || cancelled) return;
          try {
            const ticks = await fetchEastmoneyRecentTrades(secid, 40);
            if (!active || cancelled) return;
            latestTrades = ticks;
            if (latestBook) pushCombined();
          } catch {
            // keep existing trades if transient error
          }
        };

        void pollBook();
        void pollTrades();
        const bookTimer = setInterval(() => {
          void pollBook();
        }, 1500);
        const tradeTimer = setInterval(() => {
          void pollTrades();
        }, 2500);

        registerCleanup(() => {
          active = false;
          clearInterval(bookTimer);
          clearInterval(tradeTimer);
        });
        return;
      }

      if (instrument.market === 'FUTURES' || instrument.market === 'FOREX') {
        const sinaCode = instrumentToSinaQuoteCode(instrument);
        if (sinaCode) {
          let active = true;
          let hasDelivered = false;
          const intervalMs = sinaCode.startsWith('nf_') ? 1500 : 2000;

          const pollOnce = async () => {
            if (!active || cancelled) return;
            try {
              const snap = await fetchSinaOrderBook(instrument);
              if (!active || cancelled) return;
              if (snap) {
                hasDelivered = true;
                emitReady(snap);
              } else if (!hasDelivered) {
                emitError('暂未获取到该品种的盘口报价');
              }
            } catch (err) {
              if (!active || cancelled) return;
              if (!hasDelivered) {
                emitError(err instanceof Error ? err.message : '新浪盘口获取失败');
              }
            }
          };

          void pollOnce();
          const timer = setInterval(() => {
            void pollOnce();
          }, intervalMs);
          registerCleanup(() => {
            active = false;
            clearInterval(timer);
          });
          return;
        }
      }

      if (instrument.market === 'US' || instrument.market === 'HK') {
        const secid = instrument.secid || instrument.id;
        const qqCode = secidToTencentCode(secid, instrument.market);
        if (qqCode) {
          let active = true;
          let hasDelivered = false;

          const pollOnce = async () => {
            if (!active || cancelled) return;
            try {
              const snap = await fetchTencentOrderBook(instrument);
              if (!active || cancelled) return;
              if (snap) {
                hasDelivered = true;
                emitReady(snap);
              } else if (!hasDelivered) {
                emitUnsupported(
                  '免费源无盘口报价',
                );
              }
            } catch (err) {
              if (!active || cancelled) return;
              if (!hasDelivered) {
                emitError(err instanceof Error ? err.message : '盘口报价获取失败');
              }
            }
          };

          void pollOnce();
          const timer = setInterval(() => {
            void pollOnce();
          }, 2000);
          registerCleanup(() => {
            active = false;
            clearInterval(timer);
          });
          return;
        }
      }

      emitUnsupported(
        instrument.market === 'INDEX'
          ? '指数暂不支持盘口深度'
          : '当前品种暂无可用盘口数据源',
        instrument.market === 'INDEX'
          ? '指数为加权计算点位，本身没有委托挂单盘口；可在设置中开启 MT5 查看对应股指 CFD 报价。'
          : '可在设置中开启富途 OpenD 或 MT5 本地网关获取更多市场的实时盘口。',
      );
    };

    // 4. Optional Priority: Futu OpenD for HK / US / CN_A equities
    if (this.settings.futuEnabled && instrumentToFutuSecurity(instrument)) {
      void this.futu
        .subscribeOrderBook(`${subId}::futu`, instrument, (snapshot) => {
          emitReady(snapshot);
        })
        .then((unsub) => {
          registerCleanup(unsub);
        })
        .catch(() => {
          void startFallbackOrderBook();
        });
      return;
    }

    void startFallbackOrderBook();
  }

  unsubscribeOrderBook(subId: string): void {
    const cleanup = this.orderBookSubscriptions.get(subId);
    if (cleanup) {
      cleanup();
      this.orderBookSubscriptions.delete(subId);
    }
  }

  /** Drop every renderer-owned subscription, e.g. when the page reloads or its process dies. */
  clearRendererSubscriptions(): void {
    for (const subId of [...this.subscriptions.keys()]) this.unsubscribeKline(subId);
    for (const subId of [...this.orderBookSubscriptions.keys()]) this.unsubscribeOrderBook(subId);
  }

  dispose(): void {
    if (this.futuRecoveryTimer) clearTimeout(this.futuRecoveryTimer);
    this.futuRecoveryTimer = null;
    this.futuFallbackSeries.clear();
    for (const cleanup of this.subscriptions.values()) {
      cleanup();
    }
    this.subscriptions.clear();
    for (const cleanup of this.orderBookSubscriptions.values()) {
      cleanup();
    }
    this.orderBookSubscriptions.clear();
    this.futu.dispose();
    this.mt5.dispose();
    this.mt5Process.stop();
  }

  async getSecurityKlines(req: SecurityKlineRequest, fetchFn?: SecurityFetchFn): Promise<Candle[]> {
    return await resolveSecurityKlines(req, {
      getKlines: (params) => this.getKlines(params),
      searchSymbols: (query, market) => this.searchSymbols(query, market),
      getGateRestUrl: () => this.settings.gateRestUrl || 'https://api.gateio.ws',
      fetchFn,
    });
  }

  async testConnectivity(): Promise<DataSourceHealth[]> {
    const probe = async (
      id: string,
      name: string,
      url: string,
      headers: Record<string, string> = {},
    ): Promise<DataSourceHealth> => {
      const start = Date.now();
      try {
        const res = await fetch(url, {
          headers: { 'User-Agent': 'Mozilla/5.0', ...headers },
          signal: AbortSignal.timeout(5000),
        });
        const latencyMs = Date.now() - start;
        if (!res.ok) {
          return { id, name, ok: false, latencyMs, detail: `HTTP ${res.status}` };
        }
        return { id, name, ok: true, latencyMs, detail: '正常' };
      } catch (err) {
        const latencyMs = Date.now() - start;
        return {
          id,
          name,
          ok: false,
          latencyMs,
          detail: err instanceof Error ? err.message : '连接失败',
        };
      }
    };

    return Promise.all([
      probe(
        'eastmoney',
        '东方财富',
        'https://push2.eastmoney.com/api/qt/stock/get?secid=1.600519&fields=f43',
      ),
      probe(
        'tencent',
        '腾讯财经',
        'https://qt.gtimg.cn/q=sh600519',
      ),
      probe(
        'sina',
        '新浪财经',
        'https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var/InnerFuturesNewService.getDailyKLine?symbol=RB0',
        { Referer: 'https://finance.sina.com.cn/' },
      ),
      probe(
        'binance',
        'Binance Vision',
        `${this.settings.binanceRestUrl.replace(/\/$/, '')}/api/v3/ping`,
      ),
      probe(
        'gate',
        'Gate.io',
        `${this.settings.gateRestUrl.replace(/\/$/, '')}/api/v4/spot/time`,
      ),
      (async () => {
        await this.ensureMt5Ready(true);
        return this.mt5.checkHealth();
      })(),
      this.futu.checkHealth(),
    ]);
  }
}
