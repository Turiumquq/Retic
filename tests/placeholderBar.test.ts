import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MarketDataManager } from '../electron/data/index.js';
import { dropPlaceholderCandles, isPlaceholderCandle } from '../electron/data/resample.js';
import { DEFAULT_SETTINGS } from '../src/shared/defaults.js';
import type { Candle, Instrument } from '../src/shared/types.js';
import type { LocalStore } from '../electron/store.js';

const FCX: Instrument = {
  id: '106.FCX',
  symbol: 'FCX',
  name: 'Freeport-McMoRan',
  market: 'US',
  source: 'eastmoney',
  secid: '106.FCX',
};

const candle = (o: number, h: number, l: number, c: number, volume = 0): Candle => ({
  timestamp: 1,
  open: o,
  high: h,
  low: l,
  close: c,
  volume,
});

describe('pre-open placeholder bars', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('tells a placeholder from real bars', () => {
    assert.equal(isPlaceholderCandle(candle(50.89, 0, 0, 50.89)), true);
    assert.equal(isPlaceholderCandle(candle(0, 0, 0, 50.89)), true);
    assert.equal(isPlaceholderCandle(candle(0, 0, 0, 0)), true);
    // Flat untraded bar, oil below zero, an adjusted price that rounds to 0.
    assert.equal(isPlaceholderCandle(candle(50.89, 50.89, 50.89, 50.89)), false);
    assert.equal(isPlaceholderCandle(candle(17.7, 17.8, -40.3, -37.6, 100)), false);
    assert.equal(isPlaceholderCandle(candle(0, 0, 0, 0, 100)), false);
    const bars = [candle(1, 2, 1, 2, 5)];
    assert.equal(dropPlaceholderCandles(bars), bars);
  });

  it('keeps the placeholder out of loaded history and live polls', async () => {
    const rows = [
      ['2026-12-17', '49.80', '49.60', '50.10', '49.20', '15000000'],
      ['2026-12-18', '49.53', '50.89', '51.04', '49.51', '19630621'],
      ['2026-12-21', '50.89', '50.89', '0.00', '0.00', '0'],
    ];
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input);
      const sym = /(usFCX(?:\.[A-Z]+)?)/.exec(decodeURIComponent(url))?.[1];
      if (!/fqkline|kline\/kline/.test(url) || !sym) throw new Error('offline');
      return new Response(JSON.stringify({ data: { [sym]: { qfqday: rows, day: rows } } }));
    }) as typeof fetch;
    const mgr = new MarketDataManager({} as LocalStore, {
      ...DEFAULT_SETTINGS,
      mt5Enabled: false,
      futuEnabled: false,
    });
    const internals = mgr as unknown as {
      fetchKlinesResolved: (i: Instrument, tf: string, n: number, end: undefined, fqt: 1) => Promise<Candle[]>;
      fetchLatestCandleForSubscription: (i: Instrument, tf: string, fqt: 1) => Promise<Candle | null>;
    };
    const history = await internals.fetchKlinesResolved(FCX, '1d', 500, undefined, 1);
    assert.deepEqual(history.map((b) => b.low), [49.2, 49.51]);
    // Now pinned to the provider: the poll takes the other path.
    const latest = await internals.fetchLatestCandleForSubscription(FCX, '1d', 1);
    assert.equal(latest?.close, 50.89);
    assert.equal(latest?.low, 49.51);
  });
});
