import path from 'node:path';
import type {
  AppSettings,
  BuiltinTimeframe,
  Candle,
  DataSourceHealth,
  Instrument,
  KlineRequestParams,
  MarketCategory,
  OrderBookSnapshot,
  OrderBookUpdate,
  Quote,
  QuoteSource,
  Timeframe,
  TradeTick,
} from '../../src/shared/types.js';
import { QuoteBasisStabilizer } from '../../src/shared/quoteUtils.js';
import { isBuiltinTimeframe, parseTimeframe } from '../../src/shared/timeframeUtils.js';
import {
  aggregateUsRthCandles,
  canResampleUsRthFrom30m,
  classifyUsSession,
  doesBarMatchUsSessionFilter,
  filterCandlesByUsSession,
  filterUsRegularCandles,
  getUsRthBucketKey,
  isIntradayTimeframe,
  isUsSessionInstrument,
  type UsSessionFilter,
} from '../../src/shared/sessionUtils.js';
import { isMarketTradingAt } from '../../src/shared/marketHours.js';
import type { LocalStore } from '../store.js';
import {
  aggregateByBucket,
  aggregateByConsecutiveCount,
  dedupAndSortCandles,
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
  fetchSinaOrderBook,
  fetchSinaQuotes,
  fetchSinaUsKlines,
  instrumentToSinaQuoteCode,
} from './sina.js';
import { FutuOpenDClient, instrumentToFutuSecurity } from './futu.js';
import { isMt5NativeTimeframe, Mt5GatewayClient } from './mt5.js';
import { Mt5GatewayProcessManager } from './mt5GatewayProcess.js';

interface CacheEntry {
  expiresAt: number;
  data: Candle[];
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
  private readonly quoteBasis = new QuoteBasisStabilizer();
  private readonly futu: FutuOpenDClient;
  private readonly mt5: Mt5GatewayClient;
  private readonly mt5Process: Mt5GatewayProcessManager;

  constructor(
    store: LocalStore,
    initialSettings: AppSettings,
    mt5GatewayDir = path.resolve(process.cwd(), 'mt5-gateway'),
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
    this.mt5Process = new Mt5GatewayProcessManager(mt5GatewayDir);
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

  private async ensureMt5Ready(): Promise<void> {
    if (!this.settings.mt5Enabled || !this.settings.mt5AutoStart) return;
    const alive = await this.mt5Process.ensureRunning(
      this.settings.mt5GatewayUrl,
      this.settings.mt5Enabled,
      this.settings.mt5AutoStart,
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
    const mt5StartPromise = this.mt5Process.ensureRunning(
      settings.mt5GatewayUrl,
      settings.mt5Enabled,
      settings.mt5AutoStart,
    );
    if (settings.mt5Enabled) {
      void mt5StartPromise.then((alive) => {
        if (alive) this.mt5.clearCooldown();
        void this.mt5.getCatalog();
      });
    }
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

    return merged.slice(0, 40);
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

    const mt5Tag = this.settings.mt5Enabled ? `mt5:${this.settings.mt5GatewayUrl}` : 'no-mt5';
    const filterTag = applyUsFilter ? effectiveFilter : 'all';
    const cacheKey = `${instrument.id}|${timeframe}|${limit}|${endTime ?? 'latest'}|${effectiveFqt}|${this.settings.cryptoProvider}|${this.settings.futuEnabled ? 'futu' : 'free'}|${mt5Tag}|${filterTag}`;
    const cached = this.klineCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }

    const bars = applyUsFilter
      ? await this.fetchUsFilteredKlines(
          instrument,
          timeframe,
          limit,
          endTime,
          effectiveFqt,
          effectiveFilter,
        )
      : await this.fetchKlinesResolved(
          instrument,
          timeframe,
          limit,
          endTime,
          effectiveFqt,
        );

    if (bars.length > 0) {
      this.klineCache.set(cacheKey, {
        expiresAt: Date.now() + 12000,
        data: bars,
      });
      if (this.klineCache.size > 120) {
        const oldestKey = this.klineCache.keys().next().value;
        if (oldestKey) this.klineCache.delete(oldestKey);
      }
    }

    return bars;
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
    const mt5Tag = this.settings.mt5Enabled ? `mt5:${this.settings.mt5GatewayUrl}` : 'no-mt5';
    return `${instrument.id}|${baseTimeframe}|${effectiveFqt}|${this.settings.cryptoProvider}|${this.settings.futuEnabled ? 'futu' : 'free'}|${mt5Tag}`;
  }

  private async getFullNonCryptoBaseSeries(
    instrument: Instrument,
    baseTimeframe: '1d' | '1w' | '1M',
    effectiveFqt: 0 | 1 | 2,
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
      );
      const merged = dedupAndSortCandles([...cached.data, ...tail]);
      this.baseSeriesCache.set(cacheKey, {
        expiresAt: Date.now() + 15000,
        data: merged,
      });
      return merged;
    }
    return this.getFullNonCryptoBaseSeries(instrument, baseTimeframe, effectiveFqt);
  }

  private async fetchBaseBarsPaged(
    instrument: Instrument,
    baseTimeframe: BuiltinTimeframe,
    targetCount: number,
    endTime: number | undefined,
    effectiveFqt: 0 | 1 | 2,
    isCrypto: boolean,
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
  ): Promise<Candle[]> {
    if (isBuiltinTimeframe(timeframe)) {
      return await this.fetchKlinesWithFailover(
        instrument,
        timeframe,
        limit,
        endTime,
        effectiveFqt,
      );
    }

    const isCrypto = this.isCryptoInstrument(instrument);
    if (
      !isCrypto &&
      this.settings.mt5Enabled &&
      instrument.market !== 'CN_A' &&
      isMt5NativeTimeframe(timeframe)
    ) {
      await this.ensureMt5Ready();
      const mt5Bars = await this.mt5.getKlines(instrument, timeframe, limit, endTime);
      if (mt5Bars.length > 0 || instrument.source === 'mt5') {
        return mt5Bars;
      }
    }

    const preferGate =
      this.settings.cryptoProvider === 'gate' || instrument.source === 'gate';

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
  ): Promise<Candle[]> {
    if (
      instrument.market === 'CRYPTO' ||
      instrument.source === 'binance' ||
      instrument.source === 'gate'
    ) {
      const preferGate =
        this.settings.cryptoProvider === 'gate' || instrument.source === 'gate';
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

    if (instrument.source === 'mt5') {
      if (!this.settings.mt5Enabled) return [];
      await this.ensureMt5Ready();
      return await this.mt5.getKlines(instrument, timeframe, limit, endTime);
    }

    const secid = instrument.secid || instrument.id;
    let lastError: unknown = null;
    let fallbackSucceeded = false;

    // Optional Priority: Futu OpenD for HK / US / CN_A equities & indices
    if (this.settings.futuEnabled && instrumentToFutuSecurity(instrument)) {
      try {
        const futuBars = await this.futu.getKlines(
          instrument,
          timeframe,
          limit,
          endTime,
          effectiveFqt,
        );
        if (futuBars.length > 0) return futuBars;
      } catch (err) {
        lastError = err;
      }
    }

    // Optional Priority: Local MT5 Gateway for Forex / Commodities / Global Indices / US & HK CFDs
    if (this.settings.mt5Enabled && instrument.market !== 'CN_A') {
      try {
        await this.ensureMt5Ready();
        const mt5Bars = await this.mt5.getKlines(instrument, timeframe, limit, endTime);
        if (mt5Bars.length > 0) return mt5Bars;
      } catch (err) {
        lastError = err;
      }
    }

    // Primary: Eastmoney (with concurrency limit, retries & cooldown circuit breaker)
    try {
      const emBars = await fetchEastmoneyKlines(
        secid,
        timeframe,
        limit,
        endTime,
        effectiveFqt,
        instrument.market,
      );
      if (emBars.length > 0) return emBars;
    } catch (err) {
      lastError = err;
    }

    // Failover 1: Tencent Finance for A-shares, HK, US, Indices, and Forex
    if (
      instrument.market === 'CN_A' ||
      instrument.market === 'HK' ||
      instrument.market === 'US' ||
      instrument.market === 'INDEX' ||
      instrument.market === 'FOREX'
    ) {
      try {
        const qqBars = await fetchTencentKlines(
          secid,
          timeframe,
          Math.min(limit, 640),
          effectiveFqt,
          instrument.market,
          endTime,
        );
        fallbackSucceeded = true;
        if (qqBars.length > 0) return qqBars;
      } catch (err) {
        lastError = err;
      }
    }

    // Failover 2: Sina US Stocks & Indices (intraday + daily/weekly/monthly)
    if (instrument.market === 'US' || instrument.market === 'INDEX') {
      try {
        const sinaUsBars = await fetchSinaUsKlines(
          secid,
          timeframe,
          limit,
          instrument.market,
          endTime,
        );
        fallbackSucceeded = true;
        if (sinaUsBars.length > 0) return sinaUsBars;
      } catch (err) {
        lastError = err;
      }
    }

    // Failover 3: Sina Forex intraday
    if (instrument.market === 'FOREX' || secid.startsWith('119.')) {
      try {
        const sinaFxBars = await fetchSinaForexKlines(secid, timeframe, limit, endTime);
        fallbackSucceeded = true;
        if (sinaFxBars.length > 0) return sinaFxBars;
      } catch (err) {
        lastError = err;
      }
    }

    // Failover 4: Sina Futures for Domestic & Global Futures (all timeframes)
    if (instrument.market === 'FUTURES') {
      try {
        const sinaBars = await fetchSinaFuturesKlines(secid, timeframe, limit, endTime);
        fallbackSucceeded = true;
        if (sinaBars.length > 0) return sinaBars;
      } catch (err) {
        lastError = err;
      }
    }

    if (endTime !== undefined && fallbackSucceeded) {
      return [];
    }
    if (lastError) {
      throw lastError instanceof Error ? lastError : new Error(String(lastError));
    }
    return [];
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

    // Fetch batched Sina US quotes in parallel outside US regular hours so we always
    // have BOTH official regular-session (盘中) close/change AND live pre/post quotes.
    const sinaUsPromise: Promise<Record<string, Quote>> =
      usStocks.length > 0 && !isUsRegularOpen
        ? fetchSinaQuotes(usStocks).catch(() => ({}))
        : Promise.resolve({});

    const result: Record<string, Quote> = {};
    const mt5RawQuotes: Record<string, Quote> = {};
    const assignWithBasis = (quotes: Record<string, Quote>, source: QuoteSource, overwrite = true) => {
      for (const [k, v] of Object.entries(quotes)) {
        if (!overwrite && result[k]) continue;
        result[k] = this.quoteBasis.stabilize(v, source);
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
          // Outside US regular hours, avoid locking QuoteBasisStabilizer to MT5's
          // broker prevClose before Sina's official regular-session quote is reconciled.
          const mt5ForBasis: Record<string, Quote> = {};
          for (const [k, v] of Object.entries(mt5Quotes)) {
            if (!isUsRegularOpen && usStockIds.has(k)) {
              result[k] = { ...v, quoteSource: 'mt5' };
            } else {
              mt5ForBasis[k] = v;
            }
          }
          assignWithBasis(mt5ForBasis, 'mt5');
        } catch {
          // seamlessly fall through to free sources
        }
      }
    }

    const remainingForEm = eastmoneyItems.filter((inst) => !result[inst.id]);
    const eastmoneyIds = remainingForEm.map((i) => i.secid || i.id);

    const changeBasis = this.settings.cryptoChangeBasis ?? 'utc0';
    const fetchCryptoWithSource = async (): Promise<{
      quotes: Record<string, Quote>;
      source: 'binance' | 'gate';
    }> => {
      if (cryptoSymbols.length === 0) {
        return { quotes: {}, source: 'binance' };
      }
      if (this.settings.cryptoProvider === 'gate') {
        try {
          return {
            quotes: await fetchGateQuotes(cryptoSymbols, this.settings.gateRestUrl, changeBasis),
            source: 'gate',
          };
        } catch {
          return {
            quotes: await fetchBinanceQuotes(cryptoSymbols, this.settings.binanceRestUrl, changeBasis),
            source: 'binance',
          };
        }
      }
      try {
        return {
          quotes: await fetchBinanceQuotes(cryptoSymbols, this.settings.binanceRestUrl, changeBasis),
          source: 'binance',
        };
      } catch {
        return {
          quotes: await fetchGateQuotes(cryptoSymbols, this.settings.gateRestUrl, changeBasis),
          source: 'gate',
        };
      }
    };

    const [emRes, cryptoRes] = await Promise.allSettled([
      eastmoneyIds.length > 0 ? fetchEastmoneyQuotes(eastmoneyIds) : Promise.resolve({}),
      fetchCryptoWithSource(),
    ]);

    if (emRes.status === 'fulfilled') {
      assignWithBasis(emRes.value, 'eastmoney');
    }
    if (cryptoRes.status === 'fulfilled') {
      assignWithBasis(cryptoRes.value.quotes, cryptoRes.value.source);
    }

    // Fill any missing/failed quotes from Tencent Finance & Sina Finance in parallel
    const missingItems = eastmoneyItems.filter((inst) => !result[inst.id]);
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
    const sinaUsQuotes = await sinaUsPromise;
    for (const inst of usStocks) {
      const cur = result[inst.id];
      const sinaQ = sinaUsQuotes[inst.id];
      if (isUsRegularOpen) {
        if (cur?.extendedQuote) {
          result[inst.id] = { ...cur, extendedQuote: undefined };
        }
        continue;
      }

      if (cur?.quoteSource === 'futu') {
        if (!cur.extendedQuote && sinaQ?.extendedQuote) {
          result[inst.id] = { ...cur, extendedQuote: sinaQ.extendedQuote };
        }
        continue;
      }

      if (cur?.quoteSource === 'mt5') {
        const mt5Raw = mt5RawQuotes[inst.id];
        if (sinaQ) {
          const regQuote = this.quoteBasis.stabilize(sinaQ, 'sina');
          const sinaExt = sinaQ.extendedQuote;
          let extendedQuote = sinaExt;
          if (
            usNowSession === 'overnight' &&
            isUsExtendedOpen &&
            mt5Raw &&
            mt5Raw.price > 0
          ) {
            const diff = mt5Raw.price - regQuote.price;
            extendedQuote = {
              session: 'overnight',
              price: mt5Raw.price,
              change: diff,
              changePercent: regQuote.price > 0 ? (diff / regQuote.price) * 100 : 0,
              updatedAt: mt5Raw.updatedAt,
            };
          } else if (
            (!sinaExt || sinaExt.session !== usNowSession) &&
            isUsExtendedOpen &&
            usNowSession !== 'regular' &&
            mt5Raw &&
            mt5Raw.price > 0
          ) {
            const diff = mt5Raw.price - regQuote.price;
            extendedQuote = {
              session: usNowSession,
              price: mt5Raw.price,
              change: diff,
              changePercent: regQuote.price > 0 ? (diff / regQuote.price) * 100 : 0,
              updatedAt: mt5Raw.updatedAt,
            };
          }
          result[inst.id] = { ...regQuote, extendedQuote };
        } else if (mt5Raw) {
          result[inst.id] = this.quoteBasis.stabilize(mt5Raw, 'mt5');
        }
        continue;
      }

      if (cur) {
        if (!cur.extendedQuote && sinaQ?.extendedQuote) {
          result[inst.id] = { ...cur, extendedQuote: sinaQ.extendedQuote };
        }
      } else if (sinaQ) {
        result[inst.id] = this.quoteBasis.stabilize(sinaQ, 'sina');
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
  ): Promise<Candle | null> {
    if (
      !this.isCryptoInstrument(instrument) &&
      this.settings.mt5Enabled &&
      instrument.market !== 'CN_A' &&
      isMt5NativeTimeframe(timeframe)
    ) {
      await this.ensureMt5Ready();
      const mt5Bars = await this.mt5.getKlines(instrument, timeframe, 2);
      if (mt5Bars.length > 0) return mt5Bars[mt5Bars.length - 1];
    }

    if (isBuiltinTimeframe(timeframe)) {
      const bars = await this.fetchKlinesWithFailover(
        instrument,
        timeframe,
        2,
        undefined,
        effectiveFqt,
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
  ): void {
    this.unsubscribeKline(subId);

    if (instrument.source === 'local') return;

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

      const emitBucket = () => {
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
          let added = false;
          for (const b of bars) {
            if (
              getUsRthBucketKey(b.timestamp, intervalMinutes) === targetKey &&
              !bucketBars.has(b.timestamp)
            ) {
              bucketBars.set(b.timestamp, b);
              added = true;
            }
          }
          if (added) emitBucket();
        } catch {
          // ignore transient seed errors; live ticks still build forward
        } finally {
          seeding = false;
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
      this.settings.cryptoProvider === 'binance'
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

      const emitMergedBucket = () => {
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
          if (stopped || bars.length === 0) return;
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
          // ignore transient seed errors; live WS ticks still build forward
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

    if (this.settings.futuEnabled && instrumentToFutuSecurity(instrument)) {
      const effectiveFqt = fqt ?? this.settings.defaultFqt;
      let cancelled = false;
      let futuUnsub: (() => void) | null = null;
      let fallbackUnsub: (() => void) | null = null;

      this.subscriptions.set(subId, () => {
        cancelled = true;
        if (futuUnsub) futuUnsub();
        if (fallbackUnsub) fallbackUnsub();
      });

      if (isBuiltinTimeframe(timeframe)) {
        void this.futu
          .subscribeKline(
            subId,
            instrument,
            timeframe,
            effectiveFqt,
            (candle) => {
              if (!cancelled) effectiveOnCandle(candle);
            },
            onQuote,
          )
          .then((unsub) => {
            if (cancelled) {
              unsub();
              return;
            }
            futuUnsub = unsub;
          })
          .catch(() => {
            if (cancelled) return;
            fallbackUnsub = this.startFallbackKlineSubscription(
              instrument,
              timeframe,
              fqt,
              effectiveOnCandle,
              onQuote,
            );
          });
        return;
      }

      const plan = resolveResamplePlan(timeframe, { isCrypto: false });
      const isFullSeries =
        plan.strategy === 'trading_days' ||
        plan.strategy === 'trading_weeks' ||
        plan.strategy === 'calendar_months';
      const bucketBars = new Map<number, Candle>();
      let currentBucketKey: number | null = null;

      const handleFutuCustomBar = async (baseCandle: Candle) => {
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

      void this.futu
        .subscribeKline(
          subId,
          instrument,
          plan.baseTimeframe,
          effectiveFqt,
          (baseCandle) => {
            void handleFutuCustomBar(baseCandle);
          },
          onQuote,
        )
        .then((unsub) => {
          if (cancelled) {
            unsub();
            return;
          }
          futuUnsub = unsub;
        })
        .catch(() => {
          if (cancelled) return;
          fallbackUnsub = this.startFallbackKlineSubscription(
            instrument,
            timeframe,
            fqt,
            effectiveOnCandle,
            onQuote,
          );
        });
      return;
    }

    if (
      this.settings.mt5Enabled &&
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
          if (instrument.source !== 'mt5') {
            fallbackUnsub = this.startFallbackKlineSubscription(
              instrument,
              timeframe,
              fqt,
              effectiveOnCandle,
              onQuote,
            );
          }
          return;
        }

        if (isMt5NativeTimeframe(timeframe)) {
          try {
            const unsub = await this.mt5.subscribeKline(
              subId,
              instrument,
              timeframe,
              (candle) => {
                if (!cancelled) effectiveOnCandle(candle);
              },
              onQuote,
            );
            if (cancelled) {
              unsub();
              return;
            }
            mt5Unsub = unsub;
          } catch {
            if (!cancelled && instrument.source !== 'mt5') {
              fallbackUnsub = this.startFallbackKlineSubscription(
                instrument,
                timeframe,
                fqt,
                effectiveOnCandle,
                onQuote,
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
            (baseCandle) => {
              void handleMt5CustomBar(baseCandle);
            },
            onQuote,
          );
          if (cancelled) {
            unsub();
            return;
          }
          mt5Unsub = unsub;
        } catch {
          if (!cancelled && instrument.source !== 'mt5') {
            fallbackUnsub = this.startFallbackKlineSubscription(
              instrument,
              timeframe,
              fqt,
              effectiveOnCandle,
              onQuote,
            );
          }
        }
      };

      void startMt5Sub();
      return;
    }

    const cleanup = this.startFallbackKlineSubscription(
      instrument,
      timeframe,
      fqt,
      effectiveOnCandle,
      onQuote,
    );
    this.subscriptions.set(subId, cleanup);
  }

  private startFallbackKlineSubscription(
    instrument: Instrument,
    timeframe: Timeframe,
    fqt: 0 | 1 | 2 | undefined,
    onCandle: (candle: Candle) => void,
    onQuote?: (quote: Quote) => void,
  ): () => void {
    let active = true;
    let latestBar: Candle | null = null;
    let lastSignature = '';

    const emitIfChanged = (bar: Candle) => {
      const sig = `${bar.timestamp}:${bar.open}:${bar.high}:${bar.low}:${bar.close}:${bar.volume}`;
      if (sig !== lastSignature) {
        lastSignature = sig;
        onCandle(bar);
      }
    };

    const reconcileLatestBar = async () => {
      if (!active) return;
      try {
        const bar = await this.fetchLatestCandleForSubscription(
          instrument,
          timeframe,
          fqt ?? this.settings.defaultFqt,
        );
        if (!active || !bar) return;
        latestBar = bar;
        emitIfChanged(latestBar);
      } catch {
        // ignore transient poll failures
      }
    };

    // Seed current anchor bar right away
    void reconcileLatestBar();

    // True real-time SSE stream for Eastmoney-backed markets
    let stopSse: (() => void) | null = null;
    if (instrument.source === 'eastmoney') {
      const secid = instrument.secid || instrument.id;
      stopSse = subscribeEastmoneySSE(secid, (tick) => {
        if (!active) return;
        if (onQuote) {
          onQuote(
            this.quoteBasis.stabilize(
              {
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
              },
              'eastmoney',
            ),
          );
        }
        // SSE pushes unadjusted prices. Under 后复权 the bar is on a different
        // scale, so leave it to the reconciliation poll instead of mixing scales.
        if (latestBar && (fqt ?? this.settings.defaultFqt) !== 2) {
          latestBar = {
            ...latestBar,
            close: tick.price,
            high: Math.max(latestBar.high, tick.price),
            low: Math.min(latestBar.low, tick.price),
          };
          emitIfChanged(latestBar);
        }
      });
    }

    // Gentle reconciliation poll for timeframe rollovers (or primary poll for Gate)
    const pollMs = instrument.market === 'CRYPTO' ? 3000 : 12000;
    const timer = setInterval(reconcileLatestBar, pollMs);

    return () => {
      active = false;
      clearInterval(timer);
      if (stopSse) stopSse();
    };
  }

  unsubscribeKline(subId: string): void {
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
        this.settings.cryptoProvider === 'gate' || instrument.source === 'gate';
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
      if (!this.settings.mt5Enabled) {
        emitUnsupported('MT5 本地网关未启用');
        return;
      }
      registerCleanup(startMt5Poller());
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

  dispose(): void {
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
        return { id, name, ok: true, latencyMs, detail: '免VPN直连正常' };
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
        await this.ensureMt5Ready();
        return this.mt5.checkHealth();
      })(),
      this.futu.checkHealth(),
    ]);
  }
}
