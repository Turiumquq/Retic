import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../src/shared/defaults.js';
import {
  aggregateUsRthCandles,
  alignBarsToSessionTimeline,
  buildIntradaySessionTimeline,
  canResampleUsRthFrom30m,
  classifyUsSeriesSessions,
  classifyUsSession,
  computeIntradayVwapSeries,
  filterCandlesByUsSession,
  filterUsRegularCandles,
  getAreaTradingDayKey,
  isFxSessionInstrument,
  isIntradayTimeframe,
  isUsSessionInstrument,
  resolveAreaBaseline,
  sliceBarsToTradingDay,
} from '../src/shared/sessionUtils.js';
import type { Candle } from '../src/shared/types.js';

function etEdt(isoLocal: string): number {
  return Date.parse(`${isoLocal}-04:00`);
}

function etEst(isoLocal: string): number {
  return Date.parse(`${isoLocal}-05:00`);
}

describe('US Session Utilities & Line Chart Styles', () => {
  it('identifies US equities and US equity indices while excluding non-US indices and other markets', () => {
    assert.equal(
      isUsSessionInstrument({ market: 'US', symbol: 'NVDA', secid: '105.NVDA' }),
      true,
    );
    assert.equal(
      isUsSessionInstrument({ market: 'US', symbol: 'NVDA.NAS', secid: 'NVDA.NAS' }),
      true,
    );
    assert.equal(
      isUsSessionInstrument({ market: 'INDEX', symbol: 'NAS100', secid: 'NAS100' }),
      true,
    );
    assert.equal(
      isUsSessionInstrument({ market: 'INDEX', symbol: 'NDX', secid: '100.NDX' }),
      true,
    );
    assert.equal(
      isUsSessionInstrument({ market: 'INDEX', symbol: 'US500', secid: 'US500' }),
      true,
    );
    assert.equal(
      isUsSessionInstrument({ market: 'INDEX', symbol: 'US30', secid: '100.DJIA' }),
      true,
    );

    assert.equal(
      isUsSessionInstrument({ market: 'INDEX', symbol: 'UDI', secid: '100.UDI' }),
      false,
    );
    assert.equal(
      isUsSessionInstrument({ market: 'INDEX', symbol: 'HSI', secid: '100.HSI' }),
      false,
    );
    assert.equal(
      isUsSessionInstrument({ market: 'INDEX', symbol: '000001', secid: '1.000001' }),
      false,
    );
    assert.equal(
      isUsSessionInstrument({ market: 'CN_A', symbol: '600519', secid: '1.600519' }),
      false,
    );
    assert.equal(
      isUsSessionInstrument({ market: 'HK', symbol: '00700', secid: '116.00700' }),
      false,
    );
    assert.equal(
      isUsSessionInstrument({ market: 'CRYPTO', symbol: 'BTCUSDT' }),
      false,
    );
    assert.equal(
      isUsSessionInstrument({ market: 'FOREX', symbol: 'EURUSD', secid: '119.EURUSD' }),
      false,
    );
  });

  it('detects intraday vs daily+ timeframes accurately', () => {
    assert.equal(isIntradayTimeframe('1m'), true);
    assert.equal(isIntradayTimeframe('5m'), true);
    assert.equal(isIntradayTimeframe('30m'), true);
    assert.equal(isIntradayTimeframe('1h'), true);
    assert.equal(isIntradayTimeframe('4h'), true);
    assert.equal(isIntradayTimeframe('12h'), true);
    assert.equal(isIntradayTimeframe('1d'), false);
    assert.equal(isIntradayTimeframe('1w'), false);
    assert.equal(isIntradayTimeframe('1M'), false);
  });

  it('classifies US sessions across EDT summer and EST winter boundaries and weekends', () => {
    // Summer EDT (-04:00) on Wednesday 2026-07-15
    assert.equal(classifyUsSession(etEdt('2026-07-15T03:59:00')), 'overnight');
    assert.equal(classifyUsSession(etEdt('2026-07-15T04:00:00')), 'pre');
    assert.equal(classifyUsSession(etEdt('2026-07-15T09:29:00')), 'pre');
    assert.equal(classifyUsSession(etEdt('2026-07-15T09:30:00')), 'regular');
    assert.equal(classifyUsSession(etEdt('2026-07-15T15:59:00')), 'regular');
    assert.equal(classifyUsSession(etEdt('2026-07-15T16:00:00')), 'post');
    assert.equal(classifyUsSession(etEdt('2026-07-15T19:59:00')), 'post');
    assert.equal(classifyUsSession(etEdt('2026-07-15T20:00:00')), 'overnight');

    // Winter EST (-05:00) on Thursday 2026-01-15
    assert.equal(classifyUsSession(etEst('2026-01-15T03:59:00')), 'overnight');
    assert.equal(classifyUsSession(etEst('2026-01-15T04:00:00')), 'pre');
    assert.equal(classifyUsSession(etEst('2026-01-15T09:29:00')), 'pre');
    assert.equal(classifyUsSession(etEst('2026-01-15T09:30:00')), 'regular');
    assert.equal(classifyUsSession(etEst('2026-01-15T15:59:00')), 'regular');
    assert.equal(classifyUsSession(etEst('2026-01-15T16:00:00')), 'post');
    assert.equal(classifyUsSession(etEst('2026-01-15T19:59:00')), 'post');
    assert.equal(classifyUsSession(etEst('2026-01-15T20:00:00')), 'overnight');

    // Weekends are always overnight
    assert.equal(classifyUsSession(etEdt('2026-07-18T12:00:00')), 'overnight'); // Saturday
    assert.equal(classifyUsSession(etEdt('2026-07-19T12:00:00')), 'overnight'); // Sunday
  });

  it('distinguishes 24h open-stamped bars from close-stamped RTH-only bars', () => {
    // 24h open-stamped bars include pre-market and 09:30 -> 16:00 is post-market
    const openStamped = [
      etEdt('2026-07-15T08:00:00'),
      etEdt('2026-07-15T09:30:00'),
      etEdt('2026-07-15T15:55:00'),
      etEdt('2026-07-15T16:00:00'),
    ];
    assert.deepEqual(classifyUsSeriesSessions(openStamped), [
      'pre',
      'regular',
      'regular',
      'post',
    ]);

    // Close-stamped RTH-only feed (09:35..16:00, no 09:30, no extended hours) -> 16:00 is regular
    const closeStampedRth = [
      etEdt('2026-07-15T09:35:00'),
      etEdt('2026-07-15T12:00:00'),
      etEdt('2026-07-15T16:00:00'),
    ];
    assert.deepEqual(classifyUsSeriesSessions(closeStampedRth), [
      'regular',
      'regular',
      'regular',
    ]);
  });

  it('filters US regular trading bars and aggregates 30m RTH bars into 1h and 4h aligned to 09:30 ET', () => {
    assert.equal(canResampleUsRthFrom30m('1h'), true);
    assert.equal(canResampleUsRthFrom30m('4h'), true);
    assert.equal(canResampleUsRthFrom30m('30m'), false);
    assert.equal(canResampleUsRthFrom30m('1d'), false);

    // Build a full 24h day of 30m bars on 2026-07-15 EDT (00:00 .. 23:30)
    const bars30m: Candle[] = [];
    for (let m = 0; m < 24 * 60; m += 30) {
      const hh = String(Math.floor(m / 60)).padStart(2, '0');
      const mm = String(m % 60).padStart(2, '0');
      const ts = etEdt(`2026-07-15T${hh}:${mm}:00`);
      const base = 100 + m / 30;
      bars30m.push({
        timestamp: ts,
        open: base,
        high: base + 2,
        low: base - 1,
        close: base + 1,
        volume: 10,
      });
    }

    const rth30m = filterUsRegularCandles(bars30m, '30m');
    assert.equal(rth30m.length, 13); // 09:30 .. 15:30 inclusive (13 half-hour slots)
    assert.equal(rth30m[0].timestamp, etEdt('2026-07-15T09:30:00'));
    assert.equal(rth30m[rth30m.length - 1].timestamp, etEdt('2026-07-15T15:30:00'));

    const rth1h = aggregateUsRthCandles(rth30m, 60);
    // 09:30, 10:30, 11:30, 12:30, 13:30, 14:30, 15:30 (half-hour close slot) -> 7 bars
    assert.equal(rth1h.length, 7);
    assert.deepEqual(
      rth1h.map((b) => b.timestamp),
      [
        etEdt('2026-07-15T09:30:00'),
        etEdt('2026-07-15T10:30:00'),
        etEdt('2026-07-15T11:30:00'),
        etEdt('2026-07-15T12:30:00'),
        etEdt('2026-07-15T13:30:00'),
        etEdt('2026-07-15T14:30:00'),
        etEdt('2026-07-15T15:30:00'),
      ],
    );
    // Verify OHLCV merge on first 1h bucket (09:30 + 10:00)
    assert.equal(rth1h[0].open, rth30m[0].open);
    assert.equal(rth1h[0].high, Math.max(rth30m[0].high, rth30m[1].high));
    assert.equal(rth1h[0].low, Math.min(rth30m[0].low, rth30m[1].low));
    assert.equal(rth1h[0].close, rth30m[1].close);
    assert.equal(rth1h[0].volume, 20);
    // Final 15:30-16:00 bar is a single 30m slot
    assert.equal(rth1h[6].volume, 10);

    const rth4h = aggregateUsRthCandles(rth30m, 240);
    assert.equal(rth4h.length, 2);
    assert.equal(rth4h[0].timestamp, etEdt('2026-07-15T09:30:00')); // 09:30–13:30 (8 slots)
    assert.equal(rth4h[0].volume, 80);
    assert.equal(rth4h[1].timestamp, etEdt('2026-07-15T13:30:00')); // 13:30–16:00 (5 slots)
    assert.equal(rth4h[1].volume, 50);
  });

  it('filters candles across all 5 US session filters and groups trading cycles across 20:00 ET', () => {
    // 2026-07-13 Mon 20:00 ET -> 2026-07-14 Tue 19:55 ET share trading-day key 2026-07-14
    const bars: Candle[] = [
      { timestamp: etEdt('2026-07-13T19:55:00'), open: 99, high: 100, low: 98, close: 99.5, volume: 10 }, // Mon post (day 2026-07-13)
      { timestamp: etEdt('2026-07-13T20:00:00'), open: 100, high: 101, low: 99, close: 100.5, volume: 10 }, // Tue overnight (day 2026-07-14)
      { timestamp: etEdt('2026-07-14T02:00:00'), open: 100.5, high: 102, low: 100, close: 101, volume: 10 }, // Tue overnight
      { timestamp: etEdt('2026-07-14T08:00:00'), open: 101, high: 103, low: 100, close: 102, volume: 20 }, // Tue pre
      { timestamp: etEdt('2026-07-14T10:00:00'), open: 102, high: 105, low: 101, close: 104, volume: 50 }, // Tue regular
      { timestamp: etEdt('2026-07-14T17:00:00'), open: 104, high: 105, low: 103, close: 104.5, volume: 15 }, // Tue post
    ];

    assert.equal(filterCandlesByUsSession(bars, '5m', 'all').length, 6);
    assert.deepEqual(
      filterCandlesByUsSession(bars, '5m', 'pre').map((b) => b.timestamp),
      [etEdt('2026-07-14T08:00:00')],
    );
    assert.deepEqual(
      filterCandlesByUsSession(bars, '5m', 'regular').map((b) => b.timestamp),
      [etEdt('2026-07-14T10:00:00')],
    );
    assert.deepEqual(
      filterCandlesByUsSession(bars, '5m', 'post').map((b) => b.timestamp),
      [etEdt('2026-07-13T19:55:00'), etEdt('2026-07-14T17:00:00')],
    );
    assert.deepEqual(
      filterCandlesByUsSession(bars, '5m', 'overnight').map((b) => b.timestamp),
      [etEdt('2026-07-13T20:00:00'), etEdt('2026-07-14T02:00:00')],
    );
  });

  it('builds a plain line style distinct from the area chart', async () => {
    const g = globalThis as unknown as { window?: unknown };
    const hadWindow = 'window' in g;
    const prevWindow = g.window;
    if (!hadWindow) {
      g.window = { navigator: { userAgent: 'node' } };
    }
    try {
      const {
        buildChartStyles,
        getDataListSignature,
        setChartIndicatorWarmupBars,
        wrapIndicatorCalcWithWarmup,
      } = await import('../src/renderer/engine/klineAdapter.js');
      // Line: a plain close line with no fill and no live dot, in one colour.
      const lineStyle = buildChartStyles(DEFAULT_SETTINGS, 'dark', 'line');
      assert.equal(lineStyle.candle?.type, 'area');
      assert.equal(lineStyle.candle?.area?.smooth, false);
      assert.equal(lineStyle.candle?.area?.backgroundColor, 'rgba(0, 0, 0, 0)');
      assert.equal(lineStyle.candle?.area?.point?.show, false);

      const areaUpStyle = buildChartStyles(DEFAULT_SETTINGS, 'dark', 'area', false, undefined, {
        trend: 'up',
        live: true,
      });
      assert.equal(areaUpStyle.candle?.type, 'area');
      assert.equal(areaUpStyle.candle?.area?.smooth, false);
      assert.ok(Array.isArray(areaUpStyle.candle?.area?.backgroundColor));
      assert.equal(areaUpStyle.candle?.area?.point?.show, true);
      assert.notEqual(areaUpStyle.candle?.area?.lineColor, lineStyle.candle?.area?.lineColor);

      const areaClosedStyle = buildChartStyles(DEFAULT_SETTINGS, 'dark', 'area', false, undefined, {
        trend: 'down',
        live: false,
      });
      assert.equal(areaClosedStyle.candle?.area?.point?.show, false);
      assert.notEqual(areaClosedStyle.candle?.area?.lineColor, areaUpStyle.candle?.area?.lineColor);

      const mockChart = { id: 'test-warmup-chart' };

      // Test indicator calc warm-up wrapper (simulates MACD requiring 35 bars)
      const makeBars = (count: number, startTs: number, basePrice: number): Candle[] =>
        Array.from({ length: count }, (_, idx) => ({
          timestamp: startTs + idx * 300_000,
          open: basePrice + idx,
          high: basePrice + idx + 1,
          low: basePrice + idx - 1,
          close: basePrice + idx + 0.5,
          volume: 100 + idx,
        }));

      const warmupBars = makeBars(50, etEdt('2026-07-14T09:30:00'), 100);
      const dayBars = makeBars(40, warmupBars[warmupBars.length - 1].timestamp + 300_000, 150);

      const calcEmaLikeMacd = (list: { close: number }[]) =>
        list.map((b, i) => (i >= 34 ? { macd: b.close * 0.1 } : {}));

      const wrappedCalc = wrapIndicatorCalcWithWarmup<{ macd?: number }>(
        mockChart.id,
        calcEmaLikeMacd as unknown as Parameters<typeof wrapIndicatorCalcWithWarmup<{ macd?: number }>>[1],
      );

      // Without warm-up: bar 0 is unpopulated
      setChartIndicatorWarmupBars(
        mockChart as unknown as Parameters<typeof setChartIndicatorWarmupBars>[0],
        [],
      );
      const coldResult = wrappedCalc(
        dayBars,
        {} as Parameters<typeof wrappedCalc>[1],
      ) as Array<{ macd?: number }>;
      assert.equal(coldResult.length, dayBars.length);
      assert.equal(coldResult[0].macd, undefined);
      assert.notEqual(coldResult[34].macd, undefined);

      // With 50 warm-up bars: all day bars [0..39] are populated and match full-history calc
      setChartIndicatorWarmupBars(
        mockChart as unknown as Parameters<typeof setChartIndicatorWarmupBars>[0],
        warmupBars,
      );
      const warmResult = wrappedCalc(
        dayBars,
        {} as Parameters<typeof wrappedCalc>[1],
      ) as Array<{ macd?: number }>;
      const fullResult = calcEmaLikeMacd(warmupBars.concat(dayBars));
      assert.equal(warmResult.length, dayBars.length);
      assert.deepEqual(warmResult, fullResult.slice(warmupBars.length));
      assert.notEqual(warmResult[0].macd, undefined);

      // Clearing warm-up restores cold behavior
      setChartIndicatorWarmupBars(
        mockChart as unknown as Parameters<typeof setChartIndicatorWarmupBars>[0],
        [],
      );
      const clearedResult = wrappedCalc(
        dayBars,
        {} as Parameters<typeof wrappedCalc>[1],
      ) as Array<{ macd?: number }>;
      assert.equal(clearedResult[0].macd, undefined);

      // Test getDataListSignature distinguishes identical timestamps with different prices/tickers
      const stockABars = makeBars(10, etEdt('2026-07-15T04:00:00'), 380);
      const stockBBars = makeBars(10, etEdt('2026-07-15T04:00:00'), 80);
      const sigA = getDataListSignature(stockABars, 'COIN');
      const sigB = getDataListSignature(stockBBars, 'SNDK');
      const sigBSameTickerAsA = getDataListSignature(stockBBars, 'COIN');
      const sigASamePricesDiffTicker = getDataListSignature(stockABars, 'SNDK');
      assert.notEqual(sigA, sigB);
      assert.notEqual(sigA, sigBSameTickerAsA);
      assert.notEqual(sigA, sigASamePricesDiffTicker);

      const updatedLast = stockBBars.slice();
      updatedLast[updatedLast.length - 1] = {
        ...updatedLast[updatedLast.length - 1],
        close: updatedLast[updatedLast.length - 1].close + 1,
        volume: (updatedLast[updatedLast.length - 1].volume ?? 0) + 50,
      };
      assert.notEqual(sigB, getDataListSignature(updatedLast, 'SNDK'));
    } finally {
      if (!hadWindow) {
        delete g.window;
      } else {
        g.window = prevWindow;
      }
    }
  });

  it('builds fixed-width session timelines across US, CN_A, HK, and CRYPTO markets', () => {
    const usInst = { market: 'US' as const, symbol: 'NVDA', secid: '105.NVDA' };
    assert.equal(
      buildIntradaySessionTimeline({ instrument: usInst, dayKey: '2026-07-15', sessionFilter: 'pre' }).totalSlots,
      330,
    );
    assert.equal(
      buildIntradaySessionTimeline({ instrument: usInst, dayKey: '2026-07-15', sessionFilter: 'regular' }).totalSlots,
      390,
    );
    assert.equal(
      buildIntradaySessionTimeline({ instrument: usInst, dayKey: '2026-07-15', sessionFilter: 'post' }).totalSlots,
      240,
    );
    assert.equal(
      buildIntradaySessionTimeline({ instrument: usInst, dayKey: '2026-07-15', sessionFilter: 'overnight' }).totalSlots,
      480,
    );
    assert.equal(
      buildIntradaySessionTimeline({
        instrument: usInst,
        dayKey: '2026-07-15',
        sessionFilter: 'all',
        hasOvernightBars: true,
        hasExtendedBars: true,
      }).totalSlots,
      1440,
    );
    assert.equal(
      buildIntradaySessionTimeline({
        instrument: usInst,
        dayKey: '2026-07-15',
        sessionFilter: 'all',
        hasOvernightBars: false,
        hasExtendedBars: true,
      }).totalSlots,
      960,
    );

    const cnTl = buildIntradaySessionTimeline({
      instrument: { market: 'CN_A', symbol: '600519', secid: '1.600519' },
      dayKey: '2026-11-30',
    });
    assert.equal(cnTl.totalSlots, 240);
    assert.ok(cnTl.anchorTicks.some((t) => t.slotIndex === 120 && t.secondaryTimestamp !== undefined));

    const hkTl = buildIntradaySessionTimeline({
      instrument: { market: 'HK', symbol: '00700', secid: '116.00700' },
      dayKey: '2026-11-30',
    });
    assert.equal(hkTl.totalSlots, 330);
    assert.ok(hkTl.anchorTicks.some((t) => t.slotIndex === 150 && t.secondaryTimestamp !== undefined));

    const cryptoTl = buildIntradaySessionTimeline({
      instrument: { market: 'CRYPTO', symbol: 'BTCUSDT' },
      dayKey: '2026-11-30',
    });
    assert.equal(cryptoTl.totalSlots, 1440);
  });

  it('buckets area timelines by the chosen timeframe and still lands close-stamped bars', () => {
    const usInst = { market: 'US' as const, symbol: 'NVDA', secid: '105.NVDA' };
    const us5 = buildIntradaySessionTimeline({
      instrument: usInst,
      dayKey: '2026-07-15',
      sessionFilter: 'all',
      hasExtendedBars: true,
      stepMinutes: 5,
    });
    assert.equal(us5.totalSlots, 192); // 04:00–20:00
    const openBar = (iso: string, close: number): Candle => ({
      timestamp: etEdt(iso),
      open: close,
      high: close,
      low: close,
      close,
      volume: 10,
    });
    const startStamped = alignBarsToSessionTimeline(
      [openBar('2026-07-15T04:00:00', 1), openBar('2026-07-15T04:05:00', 2), openBar('2026-07-15T04:15:00', 3)],
      us5,
    );
    assert.equal(startStamped.firstSlot, 0);
    assert.equal(startStamped.lastSlot, 3);
    assert.deepEqual(startStamped.bars.map((b) => b.close), [1, 2, 2, 3]);

    // CN_A 60m bars are stamped at their close: 10:30, 11:30, 14:00, 15:00.
    const cn60 = buildIntradaySessionTimeline({
      instrument: { market: 'CN_A', symbol: '600519', secid: '1.600519' },
      dayKey: '2026-11-30',
      stepMinutes: 60,
    });
    assert.equal(cn60.totalSlots, 4);
    const cst = (hhmm: string) => Date.parse(`2026-11-30T${hhmm}:00+08:00`);
    const cnBars: Candle[] = ['10:30', '11:30', '14:00', '15:00'].map((t, i) => ({
      timestamp: cst(t),
      open: i,
      high: i,
      low: i,
      close: i,
      volume: 10,
    }));
    const cnAligned = alignBarsToSessionTimeline(cnBars, cn60);
    assert.equal(cnAligned.closeStamped, true);
    assert.deepEqual(cnAligned.bars.map((b) => b.close), [0, 1, 2, 3]);
  });

  it('runs spot gold / FX area days from 18:00 ET to 17:00 ET', () => {
    const xau = { market: 'FUTURES' as const, symbol: 'XAUUSD', secid: 'XAUUSD' };
    // Sunday 18:00 ET (Monday 07:00 Beijing) opens Monday's session.
    assert.equal(getAreaTradingDayKey(etEst('2026-12-06T18:00:00'), xau, 'Asia/Shanghai'), '2026-12-07');
    assert.equal(getAreaTradingDayKey(etEst('2026-12-07T16:59:00'), xau, 'Asia/Shanghai'), '2026-12-07');
    assert.equal(getAreaTradingDayKey(etEst('2026-12-07T18:00:00'), xau, 'Asia/Shanghai'), '2026-12-08');
    // Shanghai gold futures keep calendar days.
    assert.equal(isFxSessionInstrument({ market: 'FUTURES', symbol: 'aum' }), false);
    assert.equal(isFxSessionInstrument({ market: 'FOREX', symbol: 'EURUSD' }), true);

    const tl = buildIntradaySessionTimeline({ instrument: xau, dayKey: '2026-12-07', fallbackTimezone: 'Asia/Shanghai' });
    assert.equal(tl.totalSlots, 23 * 60);
    assert.equal(tl.slotTimestamps[0], etEst('2026-12-06T18:00:00'));
    const firstBar: Candle = {
      timestamp: etEst('2026-12-06T18:00:00'),
      open: 1,
      high: 1,
      low: 1,
      close: 1,
      volume: 1,
    };
    assert.equal(alignBarsToSessionTimeline([firstBar], tl).firstSlot, 0);
  });

  it('aligns partial, delayed, sparse, and close-stamped sessions onto fixed timelines without stretching', () => {
    const usInst = { market: 'US' as const, symbol: 'NVDA', secid: '105.NVDA' };

    // Partial US RTH session: 09:30..10:59 (90 bars out of 390 -> 300 slots blank on the right)
    const rthTl = buildIntradaySessionTimeline({
      instrument: usInst,
      dayKey: '2026-07-15',
      sessionFilter: 'regular',
    });
    const partialBars: Candle[] = Array.from({ length: 90 }, (_, i) => ({
      timestamp: etEdt('2026-07-15T09:30:00') + i * 60_000,
      open: 150 + i * 0.1,
      high: 150.5 + i * 0.1,
      low: 149.5 + i * 0.1,
      close: 150.2 + i * 0.1,
      volume: 1000,
    }));
    const alignedRth = alignBarsToSessionTimeline(partialBars, rthTl);
    assert.equal(alignedRth.firstSlot, 0);
    assert.equal(alignedRth.lastSlot, 89);
    assert.equal(alignedRth.totalSlots, 390);
    assert.equal(alignedRth.bars.length, 90);

    // Delayed + sparse US pre-market: trades at 04:10 and 04:13 -> firstSlot=10, lastSlot=13, 2 interior flat gaps
    const preTl = buildIntradaySessionTimeline({
      instrument: usInst,
      dayKey: '2026-07-15',
      sessionFilter: 'pre',
    });
    const sparsePre: Candle[] = [
      { timestamp: etEdt('2026-07-15T04:10:00'), open: 100, high: 101, low: 99, close: 100.5, volume: 500 },
      { timestamp: etEdt('2026-07-15T04:13:00'), open: 101, high: 102, low: 100.5, close: 101.5, volume: 300 },
    ];
    const alignedPre = alignBarsToSessionTimeline(sparsePre, preTl);
    assert.equal(alignedPre.firstSlot, 10);
    assert.equal(alignedPre.lastSlot, 13);
    assert.equal(alignedPre.bars.length, 4);
    assert.equal(alignedPre.bars[1].close, 100.5);
    assert.equal(alignedPre.bars[1].volume, 0);
    assert.equal(alignedPre.bars[2].volume, 0);
    assert.equal(alignedPre.bars[3].close, 101.5);

    // Zero-volume interior gap bars must not skew intraday VWAP
    const vwap = computeIntradayVwapSeries(alignedPre.bars, usInst);
    assert.equal(vwap[1], vwap[0]);
    assert.equal(vwap[2], vwap[0]);

    // Close-stamped CN_A feed (09:31..11:30, 13:01..15:00) aligns cleanly to all 240 slots [0..239]
    const cnInst = { market: 'CN_A' as const, symbol: '600519', secid: '1.600519' };
    const cnTl = buildIntradaySessionTimeline({ instrument: cnInst, dayKey: '2026-11-30' });
    const cnCloseStamped: Candle[] = [];
    for (let i = 1; i <= 120; i++) {
      cnCloseStamped.push({
        timestamp: Date.parse('2026-11-30T09:30:00+08:00') + i * 60_000,
        open: 1460,
        high: 1462,
        low: 1459,
        close: 1461,
        volume: 100,
      });
    }
    for (let i = 1; i <= 120; i++) {
      cnCloseStamped.push({
        timestamp: Date.parse('2026-11-30T13:00:00+08:00') + i * 60_000,
        open: 1461,
        high: 1466,
        low: 1460,
        close: 1465,
        volume: 100,
      });
    }
    const alignedCn = alignBarsToSessionTimeline(cnCloseStamped, cnTl);
    assert.equal(alignedCn.closeStamped, true);
    assert.equal(alignedCn.firstSlot, 0);
    assert.equal(alignedCn.lastSlot, 239);
    assert.equal(alignedCn.bars.length, 240);

    // Trading day slicing and baseline resolution (post uses same-day RTH close)
    const twoDayUs: Candle[] = [
      { timestamp: etEdt('2026-07-14T15:59:00'), open: 140, high: 141, low: 139, close: 140.5, volume: 100 },
      { timestamp: etEdt('2026-07-15T09:30:00'), open: 142, high: 143, low: 141, close: 142.5, volume: 100 },
      { timestamp: etEdt('2026-07-15T15:59:00'), open: 144, high: 145, low: 143, close: 144.8, volume: 100 },
      { timestamp: etEdt('2026-07-15T16:10:00'), open: 145, high: 146, low: 144.5, close: 145.6, volume: 50 },
    ];
    const postSlice = sliceBarsToTradingDay(twoDayUs, usInst, {
      sessionFilter: 'post',
      timeframe: '1m',
    });
    assert.equal(postSlice.dayKey, '2026-07-15');
    assert.equal(postSlice.prevDayClose, 140.5);
    assert.equal(postSlice.sameDayRthClose, 144.8);
    assert.equal(postSlice.bars.length, 1);

    const postBaseline = resolveAreaBaseline(postSlice.bars, {
      instrument: usInst,
      sessionFilter: 'post',
      prevDayClose: postSlice.prevDayClose,
      sameDayRthClose: postSlice.sameDayRthClose,
    });
    assert.deepEqual(postBaseline, { price: 144.8, label: '盘中收' });

    const rthBaseline = resolveAreaBaseline(postSlice.bars, {
      instrument: usInst,
      sessionFilter: 'regular',
      prevDayClose: postSlice.prevDayClose,
      sameDayRthClose: postSlice.sameDayRthClose,
    });
    assert.deepEqual(rthBaseline, { price: 140.5, label: '昨收' });
  });
});
