import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Instrument } from '../src/shared/types.js';
import {
  aggregateOrderBookLevels,
  computeBookMetrics,
  computeCumulativeLevels,
  fitOrderBookLevels,
  formatBookSpread,
  formatSpreadBps,
  holdLevelCount,
  type LevelCountHold,
  orderBookSpareHeight,
  computeTickSteps,
  filterUsableTickSteps,
  formatBookPrice,
  formatBookVolume,
} from '../src/shared/orderBookUtils.js';
import {
  BinanceLocalBook,
  parseBinanceAggTrade,
  parseBinanceDepthDiff,
  parseBinanceDepthPayload,
} from '../electron/data/binance.js';
import {
  parseGateOrderBookPayload,
  parseGateTradesPayload,
} from '../electron/data/gate.js';
import { parseTencentOrderBookPayload } from '../electron/data/tencent.js';
import { parseEastmoneyDetailsPayload } from '../electron/data/eastmoney.js';
import { parseSinaOrderBookPayload } from '../electron/data/sina.js';
import {
  parseFutuOrderBook,
  parseFutuTickerList,
} from '../electron/data/futu.js';
import { parseMt5OrderBook } from '../electron/data/mt5.js';

describe('Order Book Utilities & Multi-Market Adapters', () => {
  it('computes tick steps and aggregates order book levels without float artifacts', () => {
    const steps = computeTickSteps(2, 61468);
    assert.ok(steps.includes(0.01));
    assert.ok(steps.includes(0.1));
    assert.ok(steps.includes(1));
    assert.ok(steps.includes(10));
    assert.ok(steps.includes(50));

    const bids = [
      { price: 61468.99, volume: 1.2 },
      { price: 61468.12, volume: 0.8 },
      { price: 61467.55, volume: 2.0 },
    ];
    // The farthest bucket (61467) only covers part of its range, so it is dropped.
    const aggBids = aggregateOrderBookLevels(bids, 1, 'bid', 10);
    assert.equal(aggBids.length, 1);
    assert.equal(aggBids[0].price, 61468);
    assert.ok(Math.abs(aggBids[0].volume - 2.0) < 1e-9);
    // When more buckets exist than are shown, the shown ones are complete and kept.
    assert.equal(aggregateOrderBookLevels(bids, 1, 'bid', 1).length, 1);
    // At the native tick nothing is merged, so nothing is dropped.
    assert.equal(aggregateOrderBookLevels(bids, 0.01, 'bid', 10).length, 3);

    const asks = [
      { price: 61468.01, volume: 1.5 },
      { price: 61468.95, volume: 0.5 },
      { price: 61469.1, volume: 3.0 },
    ];
    const aggAsks = aggregateOrderBookLevels(asks, 1, 'ask', 10);
    assert.equal(aggAsks.length, 1);
    assert.equal(aggAsks[0].price, 61469);
    assert.ok(Math.abs(aggAsks[0].volume - 2.0) < 1e-9);
  });

  it('hides grouping steps that a shallow book cannot fill', () => {
    // 20 levels at 0.01 tick span only 0.19 — grouping by 1 collapses to a single row.
    const bids = Array.from({ length: 20 }, (_, i) => ({ price: 63.83 - i * 0.01, volume: 100 }));
    const asks = Array.from({ length: 20 }, (_, i) => ({ price: 63.84 + i * 0.01, volume: 100 }));
    const steps = computeTickSteps(2, 63.8);
    assert.deepEqual(filterUsableTickSteps(steps, bids, asks, 5), [0.01]);

    // 1000 levels span ~10 on each side, enough for steps up to 1 but not 5.
    const deepBids = Array.from({ length: 1000 }, (_, i) => ({ price: Number((63.83 - i * 0.01).toFixed(2)), volume: 100 }));
    const deepAsks = Array.from({ length: 1000 }, (_, i) => ({ price: Number((63.84 + i * 0.01).toFixed(2)), volume: 100 }));
    assert.deepEqual(filterUsableTickSteps(steps, deepBids, deepAsks, 5), [0.01, 0.05, 0.1, 0.5, 1]);
  });

  it('maintains a Binance local book from snapshot + diff stream', () => {
    const book = new BinanceLocalBook();
    assert.equal(book.apply({ firstUpdateId: 1, finalUpdateId: 2, bids: [], asks: [] }), 'gap');
    book.loadSnapshot({
      lastUpdateId: 100,
      bids: [{ price: 10, volume: 1 }, { price: 9, volume: 2 }],
      asks: [{ price: 11, volume: 3 }],
    });
    assert.equal(book.apply({ firstUpdateId: 90, finalUpdateId: 100, bids: [[10, 5]], asks: [] }), 'stale');
    assert.equal(
      book.apply({ firstUpdateId: 95, finalUpdateId: 105, bids: [[10, 0], [9.5, 4]], asks: [[12, 1]] }),
      'applied',
    );
    assert.deepEqual(book.top(10), {
      bids: [{ price: 9.5, volume: 4 }, { price: 9, volume: 2 }],
      asks: [{ price: 11, volume: 3 }, { price: 12, volume: 1 }],
    });
    assert.equal(book.apply({ firstUpdateId: 107, finalUpdateId: 110, bids: [], asks: [] }), 'gap');

    const diff = parseBinanceDepthDiff({ e: 'depthUpdate', U: 1, u: 3, b: [['1.5', '0.00']], a: [['2', '4']] });
    assert.deepEqual(diff, { firstUpdateId: 1, finalUpdateId: 3, bids: [[1.5, 0]], asks: [[2, 4]] });
  });

  it('computes cumulative levels, metrics, hover VWAP summary, and formats numbers cleanly', () => {
    const bids = [
      { price: 100, volume: 10 },
      { price: 99, volume: 20 },
    ];
    const asks = [
      { price: 101, volume: 5 },
      { price: 102, volume: 15 },
    ];

    const bidCum = computeCumulativeLevels(bids, 10);
    assert.equal(bidCum.maxCumulative, 30);
    assert.equal(bidCum.maxSingle, 20);
    assert.equal(bidCum.rows[1].cumulative, 30);

    const metrics = computeBookMetrics(bids, asks, 10);
    assert.equal(metrics.bestBid, 100);
    assert.equal(metrics.bestAsk, 101);
    assert.equal(metrics.spread, 1);
    assert.equal(metrics.bidTotal, 30);
    assert.equal(metrics.askTotal, 20);
    assert.equal(metrics.bidRatio, 60);
    assert.equal(metrics.askRatio, 40);
    assert.equal(metrics.imbalancePercent, 20);

    assert.equal(formatBookPrice(1472.3, 2), '1472.30');
    assert.equal(formatBookVolume(15000, '手'), '1.50万');
    assert.equal(formatBookVolume(2500, '', 2), '2.50K');
  });

  it('parses Binance depth & aggTrade payloads', () => {
    const depth = parseBinanceDepthPayload({
      bids: [
        ['61467.00', '0.5'],
        ['61468.00', '1.3'],
      ],
      asks: [
        ['61469.00', '2.0'],
        ['61468.01', '1.1'],
      ],
    });
    assert.ok(depth);
    assert.equal(depth.bids[0].price, 61468);
    assert.equal(depth.asks[0].price, 61468.01);

    const trade = parseBinanceAggTrade({
      a: 4134353655,
      p: '61468.75',
      q: '0.00072',
      T: 1795788444466,
      m: true,
    });
    assert.ok(trade);
    assert.equal(trade.side, 'sell');
    assert.equal(trade.price, 61468.75);
  });

  it('parses Gate.io order book & trades payloads', () => {
    const depth = parseGateOrderBookPayload({
      bids: [['61465.9', '0.19'], ['61465.3', '0.08']],
      asks: [['61466.0', '0.03'], ['61466.7', '0.05']],
    });
    assert.ok(depth);
    assert.equal(depth.bids[0].price, 61465.9);
    assert.equal(depth.asks[0].price, 61466);

    const trades = parseGateTradesPayload([
      {
        id: '101',
        create_time_ms: '1795788438849.36',
        side: 'buy',
        amount: '0.05',
        price: '61473',
      },
    ]);
    assert.equal(trades.length, 1);
    assert.equal(trades[0].side, 'buy');
    assert.equal(trades[0].time, 1795788438849);
  });

  it('parses Tencent A-share 5-level book and US/HK BBO payloads', () => {
    const aShareInst: Instrument = {
      id: '1.600519',
      symbol: '600519',
      name: '贵州茅台',
      market: 'CN_A',
      source: 'eastmoney',
      secid: '1.600519',
    };
    const rawA =
      'v_sh600519="1~贵州茅台~600519~1472.36~1469.00~1469.99~39808~22287~17521~' +
      '1472.32~1~1472.31~2~1472.30~2~1472.26~19~1472.25~7~' +
      '1472.36~2~1473.00~6~1473.03~2~1473.60~3~1473.68~2~";';

    const bookA = parseTencentOrderBookPayload(rawA, 'sh600519', aShareInst);
    assert.ok(bookA);
    assert.equal(bookA.depthKind, 'l1_5');
    assert.equal(bookA.bids.length, 5);
    assert.equal(bookA.asks.length, 5);
    assert.equal(bookA.outerVolume, 22287);
    assert.equal(bookA.innerVolume, 17521);
    assert.equal(bookA.bids[0].price, 1472.32);
    assert.equal(bookA.asks[0].price, 1472.36);

    const usInst: Instrument = {
      id: '105.NVDA',
      symbol: 'NVDA',
      name: '英伟达',
      market: 'US',
      source: 'eastmoney',
      secid: '105.NVDA',
    };
    const rawUs =
      'v_usNVDA="200~英伟达~NVDA.OQ~149.30~155.38~144.06~366571889~0~0~' +
      '151.22~600~0~0~0~0~0~0~0~0~' +
      '151.25~500~0~0~0~0~0~0~0~0~";';
    const bookUs = parseTencentOrderBookPayload(rawUs, 'usNVDA', usInst);
    assert.ok(bookUs);
    assert.equal(bookUs.depthKind, 'bbo');
    assert.equal(bookUs.bids[0].price, 151.22);
    assert.equal(bookUs.bids[0].volume, 600);
    assert.equal(bookUs.asks[0].price, 151.25);
    assert.equal(bookUs.asks[0].volume, 500);
  });

  it('parses Eastmoney A-share recent trade details newest-first', () => {
    const trades = parseEastmoneyDetailsPayload({
      details: [
        '14:59:50,1472.00,3,1,1',
        '15:00:00,1472.36,5,2,2',
      ],
    });
    assert.equal(trades.length, 2);
    assert.equal(trades[0].timeText, '15:00:00');
    assert.equal(trades[0].side, 'buy');
    assert.equal(trades[1].side, 'sell');
  });

  it('parses Sina CN futures 5-level, global futures, and forex order books', () => {
    const cnFut: Instrument = {
      id: '113.rbm',
      symbol: 'rbm',
      name: '螺纹钢主连',
      market: 'FUTURES',
      source: 'eastmoney',
      secid: '113.rbm',
    };
    const rawNf =
      'var hq_str_nf_RB0="螺纹钢连续,220726,3045,3054,3033,0,3047,3048,3048,0,3029,113,746,' +
      '1160988,215131,沪,螺纹钢,2026-11-27,1,,,,,,,,,3043.26,3046,769,3045,1093,3044,584,' +
      '3043,764,3049,1248,3050,1235,3051,975,3052,1186";';
    const bookNf = parseSinaOrderBookPayload(rawNf, 'nf_RB0', cnFut);
    assert.ok(bookNf);
    assert.equal(bookNf.depthKind, 'l1_5');
    assert.equal(bookNf.bids.length, 5);
    assert.equal(bookNf.asks.length, 5);
    assert.equal(bookNf.bids[0].price, 3047);
    assert.equal(bookNf.asks[0].price, 3048);

    const fxInst: Instrument = {
      id: '119.EURUSD',
      symbol: 'EURUSD',
      name: '欧元兑美元',
      market: 'FOREX',
      source: 'eastmoney',
      secid: '119.EURUSD',
    };
    const rawFx =
      'var hq_str_fx_seurusd="22:09:05,1.094800,1.095000,1.096700,44,1.097300,1.098600,1.094200,1.094800,欧元兑美元";';
    const bookFx = parseSinaOrderBookPayload(rawFx, 'fx_seurusd', fxInst);
    assert.ok(bookFx);
    assert.equal(bookFx.depthKind, 'bbo');
    assert.equal(bookFx.bids[0].price, 1.0948);
    assert.equal(bookFx.asks[0].price, 1.095);
  });

  it('parses Futu order book (including orederCount typo) and ticker list', () => {
    const hkInst: Instrument = {
      id: '116.00700',
      symbol: '00700',
      name: '腾讯控股',
      market: 'HK',
      source: 'eastmoney',
      secid: '116.00700',
    };
    const book = parseFutuOrderBook(
      {
        orderBookBidList: [{ price: 352.0, volume: 1200, orederCount: 8 }],
        orderBookAskList: [{ price: 352.2, hpVolume: 500, orederCount: 3 }],
      },
      hkInst,
    );
    assert.ok(book);
    assert.equal(book.bids[0].volume, 1200);
    assert.equal(book.bids[0].orderCount, 8);
    assert.equal(book.asks[0].volume, 500);

    const ticks = parseFutuTickerList(
      [
        {
          time: '2026-11-27 15:59:55',
          sequence: 9991,
          dir: 1,
          price: 352.0,
          volume: 200,
        },
      ],
      1,
    );
    assert.equal(ticks.length, 1);
    assert.equal(ticks[0].side, 'buy');
    assert.equal(ticks[0].timeText, '15:59:55');
  });

  it('parses MT5 DOM and BBO fallback payloads', () => {
    const mt5Inst: Instrument = {
      id: 'mt5:XAUUSD',
      symbol: 'XAUUSD',
      name: 'Gold',
      market: 'FUTURES',
      source: 'mt5',
      secid: 'XAUUSD',
    };

    const dom = parseMt5OrderBook(
      {
        symbol: 'XAUUSD',
        is_dom: true,
        last: 2650.5,
        bids: [
          { price: 2650.4, volume: 12 },
          { price: 2650.2, volume: 25 },
        ],
        asks: [
          { price: 2650.6, volume: 10 },
          { price: 2650.8, volume: 18 },
        ],
      },
      mt5Inst,
    );
    assert.ok(dom);
    assert.equal(dom.depthKind, 'l2');
    assert.equal(dom.sourceLabel, 'MT5 DOM');

    const bbo = parseMt5OrderBook(
      {
        symbol: 'XAUUSD',
        is_dom: false,
        last: 2650.5,
        bids: [{ price: 2650.4, volume: 0 }],
        asks: [{ price: 2650.6, volume: 0 }],
      },
      mt5Inst,
    );
    assert.ok(bbo);
    assert.equal(bbo.depthKind, 'bbo');
    assert.equal(bbo.sourceLabel, 'MT5 报价');
  });
});

describe('fitOrderBookLevels', () => {
  it('fits both sides plus the price strip without scrolling', () => {
    // 22px rows, 32px strip: (400 - 32) / 2 / 22 = 8.3 -> 8 per side
    assert.equal(fitOrderBookLevels(400, 22, 32, 'both'), 8);
    assert.ok(8 * 2 * 22 + 32 <= 400);
  });

  it('clamps to the level limits', () => {
    assert.equal(fitOrderBookLevels(2000, 22, 32, 'both'), 10);
    assert.equal(fitOrderBookLevels(80, 22, 32, 'both'), 3);
    assert.equal(fitOrderBookLevels(2000, 22, 32, 'single'), 20);
    assert.equal(fitOrderBookLevels(200, 22, 32, 'single'), 7);
  });

  it('falls back before the ladder is measured', () => {
    assert.equal(fitOrderBookLevels(0, 22, 32, 'both'), 8);
    assert.equal(fitOrderBookLevels(400, 0, 32, 'single'), 20);
  });
});

describe('orderBookSpareHeight', () => {
  it('returns what is left below whole rows', () => {
    // 455px, 32px strip, 9 rows a side at 22px: 455 - 428 = 27
    assert.equal(orderBookSpareHeight(455, 22, 32, 18), 27);
    assert.equal(orderBookSpareHeight(300, 22, 32, 12), 4);
    // A thin book (2 asks, 3 bids) hands over all the rows it does not use.
    assert.equal(orderBookSpareHeight(455, 22, 32, 5), 313);
  });

  it('is never negative', () => {
    assert.equal(orderBookSpareHeight(100, 22, 32, 6), 0);
    assert.equal(orderBookSpareHeight(0, 22, 32, 16), 0);
  });
});

describe('thin books', () => {
  it('keeps every level when nothing can be grouped', () => {
    // Futu lists one price once per venue; merging must not cost the farthest price.
    const bids = [
      { price: 141.42, volume: 100 },
      { price: 141.42, volume: 200 },
      { price: 141.35, volume: 50 },
    ];
    assert.deepEqual(aggregateOrderBookLevels(bids, 0.01, 'bid', 10, false), [
      { price: 141.42, volume: 300 },
      { price: 141.35, volume: 50 },
    ]);
  });

  it('holds the largest recent level count, then lets it shrink', () => {
    const hold: LevelCountHold = { key: '', peaks: [] };
    const at = (count: number, now: number, key = 'A') => holdLevelCount(hold, key, count, now, 8000);
    assert.equal(at(2, 0), 2);
    assert.equal(at(3, 1000), 3);
    assert.equal(at(1, 2000), 3);
    assert.equal(at(2, 5000), 3);
    assert.equal(at(1, 9000), 3);
    assert.equal(at(1, 9001), 2, 'falls to the next largest, not to the latest');
    assert.equal(at(1, 13001), 1);
    assert.equal(at(5, 13002), 5, 'grows at once');
    assert.equal(at(1, 13003, 'B'), 1, 'another book starts over');
  });

  it('shows a locked market as 0, not as missing', () => {
    assert.equal(formatBookSpread(0, 3), '0.000');
    assert.equal(formatSpreadBps(0), '0.0');
    assert.equal(formatSpreadBps(0.0096), '0.01');
    assert.equal(formatSpreadBps(2.83), '2.8');
    assert.equal(formatSpreadBps(12.4), '12');
  });
});
