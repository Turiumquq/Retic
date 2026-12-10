import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { hasIntradayBarEnded, isBarStillActiveForSse, MarketDataManager } from '../electron/data/index.js';
import { DEFAULT_SETTINGS } from '../src/shared/defaults.js';
import type { Candle, Instrument } from '../src/shared/types.js';
import type { LocalStore } from '../electron/store.js';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 4, 15, 0);

// Not an Eastmoney instrument, so no SSE stream is opened.
const NBIS: Instrument = {
  id: '105.NBIS',
  symbol: 'NBIS',
  name: 'Nebius',
  market: 'US',
  source: 'tencent' as Instrument['source'],
  secid: '105.NBIS',
};

function bar(i: number, close = 100 + i): Candle {
  return { timestamp: T0 + i * 5 * MIN, open: close, high: close, low: close, close, volume: 1 };
}

function range(from: number, to: number): Candle[] {
  const out: Candle[] = [];
  for (let i = from; i <= to; i++) out.push(bar(i));
  return out;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

type Internals = {
  fetchKlinesResolved: (inst: Instrument, tf: string, limit: number) => Promise<Candle[]>;
  fetchLatestCandleForSubscription: () => Promise<Candle | null>;
  startFallbackKlineSubscription: (
    inst: Instrument,
    tf: string,
    fqt: undefined,
    onCandle: (c: Candle) => void,
    onQuote: undefined,
    resetId: string,
  ) => () => void;
  pinKlineSource: (inst: Instrument, tf: string, source: string) => void;
  klineSubMeta: Map<string, { instrumentId: string; timeframes: Set<string>; notifyId: string }>;
  klineCache: Map<string, { expiresAt: number; data: Candle[] }>;
};

describe('live kline sync', () => {
  const realFetch = globalThis.fetch;
  let mgr: MarketDataManager;
  let internals: Internals;
  let resets: string[];

  beforeEach(() => {
    globalThis.fetch = (() => Promise.reject(new Error('offline'))) as typeof fetch;
    mgr = new MarketDataManager({} as LocalStore, { ...DEFAULT_SETTINGS, mt5Enabled: false, futuEnabled: false });
    internals = mgr as unknown as Internals;
    resets = [];
    mgr.setKlineResetListener((id) => resets.push(id));
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('backfills every bar missed while polls were stalled', async () => {
    let source = range(0, 2);
    internals.fetchKlinesResolved = async (_i, _tf, limit) => source.slice(-limit);
    internals.fetchLatestCandleForSubscription = async () => source[source.length - 1];

    const emitted: number[] = [];
    const stop = internals.startFallbackKlineSubscription(
      NBIS, '5m', undefined, (c) => emitted.push(c.timestamp), undefined, 'sub-1',
    );
    await flush();
    assert.deepEqual(emitted, [bar(0), bar(1), bar(2)].map((b) => b.timestamp));

    // Bar 2 kept trading and five more bars closed while the machine slept;
    // the next poll only sees the newest one.
    source = range(0, 7);
    source[2] = bar(2, 555);
    emitted.length = 0;
    mgr.refreshLiveSubscriptions();
    await flush();
    await flush();
    assert.deepEqual(emitted, range(2, 7).map((b) => b.timestamp));
    assert.deepEqual(resets, []);
    stop();
  });

  it('asks the chart to reload when the gap is larger than the backfill window', async () => {
    let source = range(0, 2);
    internals.fetchKlinesResolved = async (_i, _tf, limit) => source.slice(-limit);
    internals.fetchLatestCandleForSubscription = async () => source[source.length - 1];

    const stop = internals.startFallbackKlineSubscription(
      NBIS, '5m', undefined, () => {}, undefined, 'sub-2',
    );
    await flush();

    source = range(0, 1000);
    mgr.refreshLiveSubscriptions();
    await flush();
    await flush();
    assert.deepEqual(resets, ['sub-2']);
    stop();
  });

  it('reloads charts on the series when its provider changes', () => {
    internals.klineSubMeta.set('sub-3', {
      instrumentId: NBIS.id,
      timeframes: new Set(['5m']),
      notifyId: 'chart-3',
    });
    internals.klineSubMeta.set('sub-4', {
      instrumentId: NBIS.id,
      timeframes: new Set(['1d']),
      notifyId: 'chart-4',
    });
    internals.klineCache.set(`${NBIS.id}|5m|500`, { expiresAt: Date.now() + 10_000, data: [] });

    internals.pinKlineSource(NBIS, '5m', 'eastmoney');
    assert.deepEqual(resets, [], 'first pin is not a switch');

    internals.pinKlineSource(NBIS, '5m', 'eastmoney');
    assert.deepEqual(resets, [], 'same provider again is not a switch');

    internals.pinKlineSource(NBIS, '5m', 'tencent');
    assert.deepEqual(resets, ['chart-3'], 'only the 5m chart reloads');
    assert.equal(internals.klineCache.size, 0, 'bars cached from the old provider are dropped');
  });

  it('allows SSE updates while the held bar is still within its period, and blocks once rolled over', () => {
    const dayOpen = Date.parse('2026-12-09T00:00:00+08:00');
    assert.equal(isBarStillActiveForSse(dayOpen, '1d', Date.parse('2026-12-09T10:02:00+08:00')), true);
    assert.equal(isBarStillActiveForSse(dayOpen, '1d', Date.parse('2026-12-10T09:30:00+08:00')), false);

    const bar5m = Date.parse('2026-12-09T10:00:00+08:00');
    assert.equal(isBarStillActiveForSse(bar5m, '5m', Date.parse('2026-12-09T10:03:30+08:00')), true);
    assert.equal(isBarStillActiveForSse(bar5m, '5m', Date.parse('2026-12-09T10:06:00+08:00')), false);
  });

  it('treats an intraday bar as ended once its period is over, never a daily one', () => {
    const bar5m = Date.parse('2026-12-09T10:00:00+08:00');
    assert.equal(hasIntradayBarEnded(bar5m, '5m', Date.parse('2026-12-09T10:04:59+08:00')), false);
    assert.equal(hasIntradayBarEnded(bar5m, '5m', Date.parse('2026-12-09T10:05:01+08:00')), false, 'within slack');
    assert.equal(hasIntradayBarEnded(bar5m, '5m', Date.parse('2026-12-09T10:05:03+08:00')), true);
    const dayOpen = Date.parse('2026-12-09T00:00:00+08:00');
    assert.equal(hasIntradayBarEnded(dayOpen, '1d', Date.parse('2026-12-11T00:00:00+08:00')), false);
  });

  it('polls right after the held bar ends instead of waiting for the next regular poll', async () => {
    const span = 5 * MIN;
    const open = Date.now() - span + 200; // ends in 200 ms
    const held: Candle = { timestamp: open, open: 1, high: 1, low: 1, close: 1, volume: 1 };
    const next: Candle = { ...held, timestamp: open + span, close: 2 };
    let latest = held;
    internals.fetchKlinesResolved = async () => [latest];
    let polls = 0;
    internals.fetchLatestCandleForSubscription = async () => {
      polls += 1;
      return latest;
    };
    const emitted: number[] = [];
    const stop = internals.startFallbackKlineSubscription(
      NBIS, '5m', undefined, (c) => emitted.push(c.timestamp), undefined, 'sub-5',
    );
    await flush();
    assert.deepEqual(emitted, [open]);
    latest = next;
    internals.fetchKlinesResolved = async () => [held, next];
    await new Promise((resolve) => setTimeout(resolve, 2200));
    assert.ok(polls >= 1, 'boundary poll ran');
    assert.deepEqual(emitted, [open, open + span]);
    stop();
  });
});
