import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseGateCurrencyPairs,
  resetCryptoPairsCacheForTest,
  searchBinance,
} from '../electron/data/binance.js';
import {
  clearEastmoneySearchCacheForTest,
  searchEastmoney,
} from '../electron/data/eastmoney.js';

describe('Symbol Search Performance & Caching', () => {
  it('skips non-ASCII / Chinese queries in searchBinance immediately', async () => {
    resetCryptoPairsCacheForTest();
    const originalFetch = globalThis.fetch;
    let fetchCount = 0;
    globalThis.fetch = (async () => {
      fetchCount += 1;
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    try {
      const t0 = performance.now();
      const res = await searchBinance('茅台');
      const elapsed = performance.now() - t0;
      assert.deepEqual(res, []);
      assert.equal(fetchCount, 0);
      assert.ok(elapsed < 30, `expected fast return, got ${elapsed}ms`);
    } finally {
      globalThis.fetch = originalFetch;
      resetCryptoPairsCacheForTest();
    }
  });

  it('returns POPULAR_CRYPTO matches non-blockingly even when exchange endpoint is unreachable', async () => {
    resetCryptoPairsCacheForTest();
    const originalFetch = globalThis.fetch;
    // The endpoint answers only after the search returned, so a blocking search never ends.
    let answer = () => {};
    const answered = new Promise<void>((r) => (answer = r));
    let contractProbes = 0;
    globalThis.fetch = (async (url: string) => {
      if (String(url).includes('/futures/usdt/contracts/')) contractProbes += 1;
      await answered;
      throw new Error('network unreachable');
    }) as typeof fetch;
    let blocked = false;
    const giveUp = setTimeout(() => {
      blocked = true;
      answer();
    }, 3000);

    try {
      const res = await searchBinance('BTC', 'http://127.0.0.1:1', {
        gateRestUrl: 'http://127.0.0.1:1',
      });
      assert.ok(res.some((item) => item.symbol === 'BTCUSDT'));
      assert.equal(blocked, false, 'the search waited for the exchange');
      answer();
      // Let background warmup settle before restoring globalThis.fetch.
      await new Promise((r) => setTimeout(r, 50));
      // The exchange just failed: the next searches do not wait for it again.
      await searchBinance('ETH', 'http://127.0.0.1:1', { gateRestUrl: 'http://127.0.0.1:1' });
      assert.equal(contractProbes, 1);
    } finally {
      clearTimeout(giveUp);
      globalThis.fetch = originalFetch;
      resetCryptoPairsCacheForTest();
    }
  });

  it('parses Gate.io currency_pairs cleanly and excludes non-tradable or unsupported quotes', () => {
    const parsed = parseGateCurrencyPairs([
      {
        trade_status: 'tradable',
        base: 'btc',
        base_name: 'Bitcoin',
        quote: 'usdt',
        precision: 1,
        amount_precision: 6,
      },
      {
        trade_status: 'untradable',
        base: 'ETH',
        base_name: 'Ethereum',
        quote: 'USDT',
        precision: 2,
        amount_precision: 4,
      },
      {
        trade_status: 'tradable',
        base: 'SOL',
        base_name: 'Solana',
        quote: 'ETH',
        precision: 4,
        amount_precision: 2,
      },
    ]);

    assert.equal(parsed.length, 1);
    assert.deepEqual(parsed[0], {
      id: 'BTCUSDT',
      symbol: 'BTCUSDT',
      name: 'Bitcoin / USDT',
      market: 'CRYPTO',
      source: 'gate',
      exchange: 'Gate.io',
      pricePrecision: 1,
      volumePrecision: 6,
    });
  });

  it('caches and deduplicates concurrent Eastmoney search requests', async () => {
    clearEastmoneySearchCacheForTest();
    const originalFetch = globalThis.fetch;
    let fetchCount = 0;

    globalThis.fetch = (async () => {
      fetchCount += 1;
      await new Promise((r) => setTimeout(r, 25));
      return new Response(
        JSON.stringify({
          QuotationCodeTable: {
            Data: [
              {
                QuoteID: '105.NVDA',
                MktNum: '105',
                Code: 'NVDA',
                Name: '英伟达',
                Classify: 'UsStock',
                JYS: 'NASDAQ',
              },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    try {
      const [first, second] = await Promise.all([
        searchEastmoney('NVDA'),
        searchEastmoney('nvda'),
      ]);
      assert.equal(fetchCount, 1);
      assert.equal(first.length, 1);
      assert.equal(first[0].id, '105.NVDA');
      assert.equal(second.length, 1);

      const third = await searchEastmoney('  NVDA  ');
      assert.equal(fetchCount, 1);
      assert.equal(third[0].name, '英伟达');
    } finally {
      globalThis.fetch = originalFetch;
      clearEastmoneySearchCacheForTest();
    }
  });
});
