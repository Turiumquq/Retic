import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  binanceFuturesApiSymbol,
  cryptoContractKind,
  cryptoPairSymbol,
} from '../src/shared/cryptoContract.js';
import {
  BinanceLocalBook,
  binanceRestRoute,
  binanceWsRoute,
  parseBinanceDepthDiff,
  parseBinanceFuturesContracts,
  resetCryptoPairsCacheForTest,
  searchBinance,
} from '../electron/data/binance.js';
import { rankSearchResults, searchMatchTier } from '../electron/data/searchRank.js';
import { cryptoBaseAsset as logoBaseAsset } from '../electron/data/logos.js';
import { splitCryptoPair } from '../src/shared/tabUtils.js';
import {
  parseGateFuturesContracts,
  parseGateFuturesKlineRow,
  parseGateFuturesOrderBook,
  parseGateFuturesTrades,
  toGateContract,
} from '../electron/data/gate.js';
import { contractProbeBase, isBinanceFuturesReachable } from '../electron/data/binance.js';
import { getInstrumentCurrency } from '../src/shared/symbolAnalytics.js';
import type { Instrument } from '../src/shared/types.js';

const tick = (tickSize: string, stepSize: string) => [
  { filterType: 'PRICE_FILTER', tickSize },
  { filterType: 'LOT_SIZE', stepSize },
];

const FUTURES_INFO = {
  symbols: [
    { symbol: 'BTCUSDT', status: 'TRADING', contractType: 'PERPETUAL', baseAsset: 'BTC', quoteAsset: 'USDT', filters: tick('0.10', '0.001') },
    { symbol: 'BTCUSDT_261225', status: 'TRADING', contractType: 'CURRENT_QUARTER', baseAsset: 'BTC', quoteAsset: 'USDT', filters: tick('0.1', '0.001') },
    { symbol: 'XAUUSDT', status: 'TRADING', contractType: 'TRADIFI_PERPETUAL', baseAsset: 'XAU', quoteAsset: 'USDT', filters: tick('0.01', '0.001') },
    { symbol: '1000PEPEUSDT', status: 'TRADING', contractType: 'PERPETUAL', baseAsset: '1000PEPE', quoteAsset: 'USDT', filters: tick('0.0000001', '1') },
    { symbol: 'OLDUSDT', status: 'SETTLING', contractType: 'PERPETUAL', baseAsset: 'OLD', quoteAsset: 'USDT' },
    { symbol: 'BTCUSD1', status: 'TRADING', contractType: 'PERPETUAL', baseAsset: 'BTC', quoteAsset: 'USD1' },
  ],
};

const SPOT_INFO = {
  symbols: [
    { symbol: 'BTCUSDT', status: 'TRADING', baseAsset: 'BTC', quoteAsset: 'USDT', filters: tick('0.01', '0.00001') },
    { symbol: 'BTCUSDC', status: 'TRADING', baseAsset: 'BTC', quoteAsset: 'USDC', filters: tick('0.01', '0.00001') },
    { symbol: 'ETHUSDT', status: 'TRADING', baseAsset: 'ETH', quoteAsset: 'USDT', filters: tick('0.01', '0.0001') },
  ],
};

describe('crypto contract symbols', () => {
  it('tells perpetual, delivery and spot apart', () => {
    assert.equal(cryptoContractKind('BTCUSDT.P'), 'perpetual');
    assert.equal(cryptoContractKind('btcusdt.p'), 'perpetual');
    assert.equal(cryptoContractKind('BTCUSDT_261225'), 'delivery');
    assert.equal(cryptoContractKind('BTCUSDT'), null);
    assert.equal(cryptoContractKind('HYPE_USDT'), null);
  });

  it('maps app symbols to the pair and the futures API symbol', () => {
    assert.equal(cryptoPairSymbol('BTCUSDT.P'), 'BTCUSDT');
    assert.equal(cryptoPairSymbol('BTCUSDT_261225'), 'BTCUSDT');
    assert.equal(cryptoPairSymbol('ethusdt'), 'ETHUSDT');
    assert.equal(binanceFuturesApiSymbol('BTCUSDT.P'), 'BTCUSDT');
    assert.equal(binanceFuturesApiSymbol('BTCUSDT_261225'), 'BTCUSDT_261225');
  });

  it('routes contracts to the futures API and spot to the configured endpoint', () => {
    assert.deepEqual(binanceRestRoute('BTCUSDT.P', 'https://data-api.binance.vision/'), {
      base: 'https://fapi.binance.com',
      prefix: '/fapi/v1',
      apiSymbol: 'BTCUSDT',
      futures: true,
    });
    assert.deepEqual(binanceRestRoute('btcusdt', 'https://data-api.binance.vision/'), {
      base: 'https://data-api.binance.vision',
      prefix: '/api/v3',
      apiSymbol: 'BTCUSDT',
      futures: false,
    });
    assert.deepEqual(binanceWsRoute('BTCUSDT.P', 'wss://data-stream.binance.vision/ws'), {
      base: 'wss://fstream.binance.com/market/ws',
      stream: 'btcusdt',
    });
    assert.deepEqual(binanceWsRoute('BTCUSDT.P', 'wss://data-stream.binance.vision/ws', 'public'), {
      base: 'wss://fstream.binance.com/public/ws',
      stream: 'btcusdt',
    });
    assert.deepEqual(binanceWsRoute('btcusdt', 'wss://data-stream.binance.vision/ws', 'public'), {
      base: 'wss://data-stream.binance.vision/ws',
      stream: 'btcusdt',
    });
  });

  it('keeps base, quote and logo intact for contracts', () => {
    assert.deepEqual(splitCryptoPair('BTCUSDT.P'), { base: 'BTC', quote: 'USDT.P' });
    assert.deepEqual(splitCryptoPair('BTCUSDT_261225'), { base: 'BTC', quote: 'USDT_261225' });
    assert.equal(logoBaseAsset('BTCUSDT.P'), 'BTC');
    assert.equal(logoBaseAsset('BTCUSDT_261225'), 'BTC');
    assert.equal(logoBaseAsset('1000PEPEUSDT.P'), 'PEPE');
    assert.equal(getInstrumentCurrency({ market: 'CRYPTO', symbol: 'ETHUSDC.P' }), 'USDC');
  });
});

describe('Binance futures contract list', () => {
  it('parses tradable USDT/USDC perpetuals and quarterlies', () => {
    const items = parseBinanceFuturesContracts(FUTURES_INFO);
    assert.deepEqual(
      items.map((i) => [i.symbol, i.name]),
      [
        ['BTCUSDT.P', 'BTC / USDT 永续'],
        ['XAUUSDT.P', 'XAU / USDT 永续'],
        ['1000PEPEUSDT.P', '1000PEPE / USDT 永续'],
        ['BTCUSDT_261225', 'BTC / USDT 交割 2612'],
      ],
    );
    const btc = items[0];
    assert.equal(btc.id, 'BTCUSDT.P');
    assert.equal(btc.market, 'CRYPTO');
    assert.equal(btc.source, 'binance');
    assert.equal(btc.exchange, 'Binance');
    assert.equal(btc.pricePrecision, 1);
    assert.equal(btc.volumePrecision, 3);
    assert.deepEqual(parseBinanceFuturesContracts(null), []);
  });

  it('returns contracts next to spot pairs in search', async () => {
    resetCryptoPairsCacheForTest();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      const body = url.includes('/fapi/') ? FUTURES_INFO : SPOT_INFO;
      return new Response(JSON.stringify(body), { status: 200 });
    }) as typeof fetch;
    try {
      await searchBinance('btc', 'http://spot.test');
      // Let both background list loads settle.
      await new Promise((r) => setTimeout(r, 20));
      const btc = rankSearchResults(await searchBinance('btc', 'http://spot.test'), 'btc');
      assert.deepEqual(
        btc.map((i) => i.symbol),
        ['BTCUSDT', 'BTCUSDT.P', 'BTCUSDT_261225', 'BTCUSDC'],
      );
      const exact = await searchBinance('BTCUSDT.P', 'http://spot.test');
      assert.equal(exact[0]?.symbol, 'BTCUSDT.P');
      const pepe = rankSearchResults(await searchBinance('pepe', 'http://spot.test'), 'pepe');
      assert.deepEqual(pepe.map((i) => i.symbol), ['1000PEPEUSDT.P']);
    } finally {
      globalThis.fetch = originalFetch;
      resetCryptoPairsCacheForTest();
    }
  });
});

describe('contract search ranking', () => {
  const perp = (symbol: string, name: string): Instrument => ({
    id: symbol, symbol, name, market: 'CRYPTO', source: 'binance', exchange: 'Binance',
  });

  it('treats a contract of the queried coin as an exact crypto match', () => {
    assert.equal(searchMatchTier(perp('BTCUSDT.P', 'BTC / USDT 永续'), 'btc'), 1);
    assert.equal(searchMatchTier(perp('BTCUSDT_261225', 'BTC / USDT 交割 2612'), 'btc'), 1);
    assert.equal(searchMatchTier(perp('1000PEPEUSDT.P', '1000PEPE / USDT 永续'), 'pepe'), 1);
    assert.equal(searchMatchTier(perp('BTCUSDT.P', 'BTC / USDT 永续'), 'btcusdt.p'), 1);
  });
});

describe('futures order book sync', () => {
  it('chains futures diffs through pu instead of U = last + 1', () => {
    const diff = parseBinanceDepthDiff({ e: 'depthUpdate', U: 95, u: 105, pu: 90, b: [['10', '5']], a: [] });
    assert.equal(diff?.prevFinalUpdateId, 90);
    const book = new BinanceLocalBook();
    book.loadSnapshot({
      lastUpdateId: 100,
      bids: [{ price: 10, volume: 1 }],
      asks: [{ price: 11, volume: 3 }],
    });
    // Ends before the snapshot: dropped.
    assert.equal(book.apply({ firstUpdateId: 80, finalUpdateId: 99, prevFinalUpdateId: 70, bids: [], asks: [] }), 'stale');
    // First event straddles the snapshot id.
    assert.equal(book.apply(diff!), 'applied');
    // Next one chains on pu even though U jumps past u + 1.
    assert.equal(
      book.apply({ firstUpdateId: 120, finalUpdateId: 130, prevFinalUpdateId: 105, bids: [[9, 2]], asks: [] }),
      'applied',
    );
    assert.deepEqual(book.top(5).bids, [{ price: 10, volume: 5 }, { price: 9, volume: 2 }]);
    // A broken chain needs a new snapshot.
    assert.equal(
      book.apply({ firstUpdateId: 140, finalUpdateId: 150, prevFinalUpdateId: 135, bids: [], asks: [] }),
      'gap',
    );
  });

  it('accepts a first event that continues the snapshot, rejects one after a gap', () => {
    const book = new BinanceLocalBook();
    book.loadSnapshot({ lastUpdateId: 100, bids: [], asks: [] });
    assert.equal(
      book.apply({ firstUpdateId: 104, finalUpdateId: 110, prevFinalUpdateId: 102, bids: [], asks: [] }),
      'gap',
    );
    book.loadSnapshot({ lastUpdateId: 100, bids: [], asks: [] });
    assert.equal(
      book.apply({ firstUpdateId: 101, finalUpdateId: 110, prevFinalUpdateId: 100, bids: [], asks: [] }),
      'applied',
    );
  });
});

describe('Gate futures fallback', () => {
  it('maps perpetuals to Gate contract names', () => {
    assert.equal(toGateContract('BTCUSDT.P'), 'BTC_USDT');
    assert.equal(toGateContract('1000PEPEUSDT.P'), '1000PEPE_USDT');
    assert.throws(() => toGateContract('BTCUSDT_261225'));
    assert.throws(() => toGateContract('BTCUSDT'));
  });

  it('parses tradable USDT contracts as perpetual instruments', () => {
    const items = parseGateFuturesContracts([
      { name: 'BTC_USDT', status: 'trading', in_delisting: false, quanto_multiplier: '0.0001', order_price_round: '0.1' },
      { name: 'OLD_USDT', status: 'delisting', in_delisting: true, quanto_multiplier: '1', order_price_round: '0.01' },
      { name: 'BTC_USD', status: 'trading', quanto_multiplier: '1', order_price_round: '0.1' },
    ]);
    assert.deepEqual(items, [
      {
        id: 'BTCUSDT.P',
        symbol: 'BTCUSDT.P',
        name: 'BTC / USDT 永续',
        market: 'CRYPTO',
        source: 'gate',
        exchange: 'Gate.io',
        pricePrecision: 1,
        volumePrecision: 4,
      },
    ]);
  });

  it('converts contract sizes to coin amounts', () => {
    const bar = parseGateFuturesKlineRow({ t: 1796709600, o: '1', h: '3', l: '0.5', c: '2', v: 20000, sum: '30' }, 0.0001);
    assert.deepEqual(bar, { timestamp: 1796709600000, open: 1, high: 3, low: 0.5, close: 2, volume: 2, turnover: 30 });
    const book = parseGateFuturesOrderBook(
      { asks: [{ p: '101', s: 30 }, { p: '100.5', s: 10 }], bids: [{ p: '100', s: 20 }] },
      0.1,
    );
    assert.deepEqual(book, {
      bids: [{ price: 100, volume: 2 }],
      asks: [{ price: 100.5, volume: 1 }, { price: 101, volume: 3 }],
    });
    const trades = parseGateFuturesTrades(
      [
        { id: 1, create_time_ms: 1796715163.932, size: -7, price: '100' },
        { id: 2, create_time_ms: 1796715164.094, size: 18, price: '101' },
      ],
      0.5,
    );
    assert.deepEqual(trades.map((t) => [t.id, t.side, t.volume, t.time]), [
      ['2', 'buy', 9, 1796715164094],
      ['1', 'sell', 3.5, 1796715163932],
    ]);
  });

  it('derives the coin to probe from a query', () => {
    assert.equal(contractProbeBase('btc'), 'BTC');
    assert.equal(contractProbeBase('BTCUSDT'), 'BTC');
    assert.equal(contractProbeBase('btcusdt.p'), 'BTC');
    assert.equal(contractProbeBase('b'), null);
  });

  it('falls back to Gate contracts when Binance futures is unreachable', async () => {
    resetCryptoPairsCacheForTest();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('fapi.binance.com')) throw new TypeError('fetch failed');
      if (url.includes('/futures/usdt/contracts')) {
        return new Response(
          JSON.stringify([{ name: 'ETH_USDT', status: 'trading', quanto_multiplier: '0.01', order_price_round: '0.01' }]),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify(SPOT_INFO), { status: 200 });
    }) as typeof fetch;
    try {
      await searchBinance('eth', 'http://spot.test', { gateRestUrl: 'http://gate.test' });
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(isBinanceFuturesReachable(), false);
      const eth = rankSearchResults(await searchBinance('eth', 'http://spot.test'), 'eth');
      assert.deepEqual(eth.map((i) => [i.symbol, i.exchange]), [
        ['ETHUSDT', 'Binance'],
        ['ETHUSDT.P', 'Gate.io'],
      ]);
    } finally {
      globalThis.fetch = originalFetch;
      resetCryptoPairsCacheForTest();
    }
  });

  it('probes a single contract while the full list is still loading', async () => {
    resetCryptoPairsCacheForTest();
    const originalFetch = globalThis.fetch;
    const never = new Promise<Response>(() => {});
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('/futures/usdt/contracts/SOL_USDT')) {
        return new Response(
          JSON.stringify({ name: 'SOL_USDT', status: 'trading', quanto_multiplier: '1', order_price_round: '0.01' }),
          { status: 200 },
        );
      }
      if (url.includes('/futures/usdt/contracts/')) {
        return new Response(JSON.stringify({ label: 'CONTRACT_NOT_FOUND' }), { status: 400 });
      }
      return never; // list downloads still running
    }) as typeof fetch;
    try {
      const sol = await searchBinance('sol', 'http://spot.test', { gateRestUrl: 'http://gate.test', cryptoProvider: 'gate' });
      assert.ok(sol.some((i) => i.symbol === 'SOLUSDT.P' && i.exchange === 'Gate.io'));
      const nope = await searchBinance('zzzq', 'http://spot.test', { gateRestUrl: 'http://gate.test', cryptoProvider: 'gate' });
      assert.equal(nope.some((i) => i.symbol.endsWith('.P')), false);
    } finally {
      globalThis.fetch = originalFetch;
      resetCryptoPairsCacheForTest();
    }
  });
});
