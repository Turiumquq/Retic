import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../src/shared/defaults.js';
import {
  aggregateUsRthCandles,
  canResampleUsRthFrom30m,
  classifyUsSeriesSessions,
  classifyUsSession,
  computeIntradayVwapSeries,
  countBarsInLatestUsSessionBlock,
  filterCandlesByUsSession,
  filterUsRegularCandles,
  getUsTradingDayKey,
  isIntradayTimeframe,
  isUsSessionInstrument,
  resolveLineBaseline,
  sliceBarsToUsTradingDay,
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

    assert.equal(getUsTradingDayKey(bars[0].timestamp), '2026-07-13');
    assert.equal(getUsTradingDayKey(bars[1].timestamp), '2026-07-14');
    assert.equal(getUsTradingDayKey(bars[5].timestamp), '2026-07-14');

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

    // 5 bars belong to 2026-07-14 cycle when filtered to a non-all session
    assert.equal(
      countBarsInLatestUsSessionBlock(
        bars.map((b) => b.timestamp),
        'regular',
      ),
      5,
    );
    // Right after 20:00 ET rollover with < 20 bars in 'all', include previous day too
    assert.equal(
      countBarsInLatestUsSessionBlock(
        bars.map((b) => b.timestamp),
        'all',
      ),
      6,
    );
  });

  it('computes intraday VWAP resetting across trading days and resolves line baselines', () => {
    const day1Bar1: Candle = {
      timestamp: etEdt('2026-07-14T09:30:00'),
      open: 100,
      high: 102,
      low: 99,
      close: 102, // typical = 101
      volume: 10,
    };
    const day1Bar2: Candle = {
      timestamp: etEdt('2026-07-14T10:00:00'),
      open: 102,
      high: 106,
      low: 102,
      close: 104, // typical = 104
      volume: 30,
    };
    const day2ZeroVol: Candle = {
      timestamp: etEdt('2026-07-15T09:30:00'),
      open: 105,
      high: 107,
      low: 104,
      close: 106,
      volume: 0,
    };
    const day2ZeroVol2: Candle = {
      timestamp: etEdt('2026-07-15T10:00:00'),
      open: 106,
      high: 108,
      low: 105,
      close: 108,
      volume: 0,
    };

    const vwap = computeIntradayVwapSeries(
      [day1Bar1, day1Bar2, day2ZeroVol, day2ZeroVol2],
      true,
    );
    assert.equal(vwap[0], 101);
    assert.equal(vwap[1], (101 * 10 + 104 * 30) / 40);
    // Resets on day 2 and falls back to cumulative close average when volume is 0
    assert.equal(vwap[2], 106);
    assert.equal(vwap[3], 107);

    const multiDayBaseline = resolveLineBaseline(
      [day1Bar1, day1Bar2, day2ZeroVol, day2ZeroVol2],
      { isUsSession: true, isIntraday: true, sessionFilter: 'all', quotePrevClose: 999 },
    );
    assert.deepEqual(multiDayBaseline, { price: 104, label: '昨收' });

    const singleDayQuoteBaseline = resolveLineBaseline([day2ZeroVol, day2ZeroVol2], {
      isUsSession: true,
      isIntraday: true,
      sessionFilter: 'pre',
      quotePrevClose: 103.5,
    });
    assert.deepEqual(singleDayQuoteBaseline, { price: 103.5, label: '昨收' });

    const postOpenBaseline = resolveLineBaseline([day2ZeroVol, day2ZeroVol2], {
      isUsSession: true,
      isIntraday: true,
      sessionFilter: 'post',
      quotePrevClose: 103.5,
    });
    assert.deepEqual(postOpenBaseline, { price: 105, label: '盘后开' });

    assert.equal(
      resolveLineBaseline([day2ZeroVol], {
        isUsSession: true,
        isIntraday: false,
        sessionFilter: 'all',
      }),
      null,
    );
  });

  it('slices US intraday bars to strictly one trading day and preserves prevDayClose', () => {
    const multiDayRth: Candle[] = [
      { timestamp: etEdt('2026-07-13T09:30:00'), open: 90, high: 92, low: 89, close: 91, volume: 10 },
      { timestamp: etEdt('2026-07-13T15:55:00'), open: 91, high: 93, low: 90, close: 92.5, volume: 15 },
      { timestamp: etEdt('2026-07-14T09:30:00'), open: 93, high: 95, low: 92, close: 94, volume: 12 },
      { timestamp: etEdt('2026-07-14T15:55:00'), open: 94, high: 96, low: 93, close: 95.25, volume: 20 },
      { timestamp: etEdt('2026-07-15T09:30:00'), open: 96, high: 97, low: 95, close: 96.5, volume: 18 },
      { timestamp: etEdt('2026-07-15T12:00:00'), open: 96.5, high: 98, low: 96, close: 97.5, volume: 25 },
    ];

    // Latest day (offset 0): strictly 2026-07-15, prevDayClose from 2026-07-14 close
    const latest = sliceBarsToUsTradingDay(multiDayRth, 0);
    assert.equal(latest.dayKey, '2026-07-15');
    assert.deepEqual(latest.availableDays, ['2026-07-13', '2026-07-14', '2026-07-15']);
    assert.equal(latest.dayOffset, 0);
    assert.equal(latest.bars.length, 2);
    assert.equal(latest.warmupBars.length, 4);
    assert.equal(latest.warmupBars[latest.warmupBars.length - 1].close, 95.25);
    assert.equal(latest.prevDayClose, 95.25);

    const cappedWarmup = sliceBarsToUsTradingDay(multiDayRth, 0, 2);
    assert.equal(cappedWarmup.warmupBars.length, 2);
    assert.equal(cappedWarmup.warmupBars[0].timestamp, etEdt('2026-07-14T09:30:00'));

    const latestBaseline = resolveLineBaseline(latest.bars, {
      isUsSession: true,
      isIntraday: true,
      sessionFilter: 'regular',
      prevDayClose: latest.prevDayClose,
    });
    assert.deepEqual(latestBaseline, { price: 95.25, label: '昨收' });

    // Step back 1 day (offset 1): strictly 2026-07-14, prevDayClose from 2026-07-13 close
    const prev = sliceBarsToUsTradingDay(multiDayRth, 1);
    assert.equal(prev.dayKey, '2026-07-14');
    assert.equal(prev.dayOffset, 1);
    assert.equal(prev.bars.length, 2);
    assert.equal(prev.warmupBars.length, 2);
    assert.equal(prev.prevDayClose, 92.5);

    // Out-of-bounds offset clamps cleanly to earliest day (2026-07-13)
    const oldest = sliceBarsToUsTradingDay(multiDayRth, 99);
    assert.equal(oldest.dayKey, '2026-07-13');
    assert.equal(oldest.dayOffset, 2);
    assert.equal(oldest.warmupBars.length, 0);
    assert.equal(oldest.prevDayClose, undefined);
    assert.equal(oldest.sameDayRthClose, 92.5);
    assert.equal(oldest.isLatestTradingDay, false);
  });

  it('resolves US single-day session baselines against RTH close across pre/regular/post/all/overnight and holidays', () => {
    // Day 1 (2026-07-13): overnight, pre, regular (closes 140), post (closes 142)
    // Day 2 (2026-07-14): holiday / overnight+pre only, NO RTH bars
    // Day 3 (2026-07-15): overnight, pre, regular (closes 150), post (closes 152)
    // Day 4 (2026-07-16): overnight, pre only (no regular/post yet)
    const bars: Candle[] = [
      { timestamp: etEdt('2026-07-12T21:00:00'), open: 135, high: 136, low: 134, close: 135.5, volume: 10 }, // Day1 overnight
      { timestamp: etEdt('2026-07-13T09:25:00'), open: 137, high: 138, low: 136, close: 137.5, volume: 20 }, // Day1 pre
      { timestamp: etEdt('2026-07-13T10:00:00'), open: 138, high: 140, low: 137, close: 139, volume: 50 }, // Day1 regular
      { timestamp: etEdt('2026-07-13T15:55:00'), open: 139, high: 141, low: 138.5, close: 140, volume: 60 }, // Day1 regular close
      { timestamp: etEdt('2026-07-13T19:55:00'), open: 140, high: 142.5, low: 139.5, close: 142, volume: 25 }, // Day1 post

      // Day 2 (2026-07-14): no RTH bars (simulating holiday with extended-hours ticks only)
      { timestamp: etEdt('2026-07-13T20:00:00'), open: 142, high: 143, low: 141, close: 142.5, volume: 5 }, // Day2 overnight
      { timestamp: etEdt('2026-07-14T08:00:00'), open: 142.5, high: 144, low: 142, close: 143, volume: 8 }, // Day2 pre

      // Day 3 (2026-07-15): full sessions
      { timestamp: etEdt('2026-07-14T20:00:00'), open: 143, high: 144, low: 142, close: 143.5, volume: 10 }, // Day3 overnight
      { timestamp: etEdt('2026-07-15T04:00:00'), open: 144, high: 145, low: 143, close: 144.5, volume: 15 }, // Day3 pre
      { timestamp: etEdt('2026-07-15T09:25:00'), open: 144.5, high: 146, low: 144, close: 145, volume: 18 }, // Day3 pre
      { timestamp: etEdt('2026-07-15T09:30:00'), open: 145, high: 148, low: 144.5, close: 147, volume: 80 }, // Day3 regular
      { timestamp: etEdt('2026-07-15T15:55:00'), open: 149, high: 151, low: 148.5, close: 150, volume: 90 }, // Day3 regular close
      { timestamp: etEdt('2026-07-15T16:00:00'), open: 150.5, high: 152, low: 150, close: 151, volume: 30 }, // Day3 post
      { timestamp: etEdt('2026-07-15T19:55:00'), open: 151, high: 153, low: 150.5, close: 152, volume: 22 }, // Day3 post

      // Day 4 (2026-07-16): latest day, pre-market in progress, no RTH yet
      { timestamp: etEdt('2026-07-15T20:00:00'), open: 152, high: 153, low: 151.5, close: 152.5, volume: 12 }, // Day4 overnight
      { timestamp: etEdt('2026-07-16T04:00:00'), open: 153, high: 156.8, low: 151.5, close: 151.55, volume: 40 }, // Day4 pre
    ];

    // 1. Pre-market on Day 4: prevDayClose MUST be Day 3 RTH close (150), NOT Day 3 pre-market close (145)
    const day4Pre = sliceBarsToUsTradingDay(bars, 0, { timeframe: '5m', sessionFilter: 'pre' });
    assert.equal(day4Pre.dayKey, '2026-07-16');
    assert.equal(day4Pre.isLatestTradingDay, true);
    assert.equal(day4Pre.bars.length, 1);
    assert.equal(day4Pre.prevDayClose, 150);
    assert.equal(day4Pre.sameDayRthClose, undefined);
    assert.deepEqual(
      resolveLineBaseline(day4Pre.bars, {
        isUsSession: true,
        isIntraday: true,
        sessionFilter: 'pre',
        prevDayClose: day4Pre.prevDayClose,
        sameDayRthClose: day4Pre.sameDayRthClose,
        quotePrevClose: 999,
      }),
      { price: 150, label: '昨收' },
    );

    // 2. Overnight on Day 4: prevDayClose is Day 3 RTH close (150)
    const day4Overnight = sliceBarsToUsTradingDay(bars, 0, {
      timeframe: '5m',
      sessionFilter: 'overnight',
    });
    assert.equal(day4Overnight.dayKey, '2026-07-16');
    assert.equal(day4Overnight.prevDayClose, 150);
    assert.deepEqual(
      resolveLineBaseline(day4Overnight.bars, {
        isUsSession: true,
        isIntraday: true,
        sessionFilter: 'overnight',
        prevDayClose: day4Overnight.prevDayClose,
      }),
      { price: 150, label: '昨收' },
    );

    // 3. All-day on Day 4: prevDayClose is Day 3 RTH close (150), NOT Day 3 post-market close (152)
    const day4All = sliceBarsToUsTradingDay(bars, 0, { timeframe: '5m', sessionFilter: 'all' });
    assert.equal(day4All.dayKey, '2026-07-16');
    assert.equal(day4All.prevDayClose, 150);
    assert.deepEqual(
      resolveLineBaseline(day4All.bars, {
        isUsSession: true,
        isIntraday: true,
        sessionFilter: 'all',
        prevDayClose: day4All.prevDayClose,
      }),
      { price: 150, label: '昨收' },
    );

    // 4. Regular on Day 4 (when Day 4 has no RTH bars yet): displays Day 3 regular,
    //    isLatestTradingDay is false (so stale Day 4 quotePrevClose won't be used),
    //    and prevDayClose skips Day 2 holiday to Day 1 RTH close (140)!
    const day3Reg = sliceBarsToUsTradingDay(bars, 0, { timeframe: '5m', sessionFilter: 'regular' });
    assert.equal(day3Reg.dayKey, '2026-07-15');
    assert.equal(day3Reg.isLatestTradingDay, false);
    assert.equal(day3Reg.bars.length, 2);
    assert.equal(day3Reg.prevDayClose, 140);
    assert.equal(day3Reg.sameDayRthClose, 150);
    assert.deepEqual(
      resolveLineBaseline(day3Reg.bars, {
        isUsSession: true,
        isIntraday: true,
        sessionFilter: 'regular',
        prevDayClose: day3Reg.prevDayClose,
      }),
      { price: 140, label: '昨收' },
    );

    // 5. Post-market on Day 3: baseline is same-day RTH close (150, '盘中收')
    const day3Post = sliceBarsToUsTradingDay(bars, 0, { timeframe: '5m', sessionFilter: 'post' });
    assert.equal(day3Post.dayKey, '2026-07-15');
    assert.equal(day3Post.sameDayRthClose, 150);
    assert.deepEqual(
      resolveLineBaseline(day3Post.bars, {
        isUsSession: true,
        isIntraday: true,
        sessionFilter: 'post',
        prevDayClose: day3Post.prevDayClose,
        sameDayRthClose: day3Post.sameDayRthClose,
      }),
      { price: 150, label: '盘中收' },
    );

    // 6. Multi-day US 'all' series (non-sliced) in resolveLineBaseline picks Day 3 RTH close (150), not Day 3 post (152)
    assert.deepEqual(
      resolveLineBaseline(bars, {
        isUsSession: true,
        isIntraday: true,
        sessionFilter: 'all',
      }),
      { price: 150, label: '昨收' },
    );
  });

  it('builds dynamic trend line chart styles cleanly, distinct from area chart', async () => {
    const g = globalThis as unknown as { window?: unknown };
    const hadWindow = 'window' in g;
    const prevWindow = g.window;
    if (!hadWindow) {
      g.window = { navigator: { userAgent: 'node' } };
    }
    try {
      const {
        buildChartStyles,
        fitSingleDayLineChartViewport,
        getDataListSignature,
        setChartIndicatorWarmupBars,
        wrapIndicatorCalcWithWarmup,
      } = await import('../src/renderer/engine/klineAdapter.js');
      const upLine = buildChartStyles(DEFAULT_SETTINGS, 'dark', 'line', 'up');
      const downLine = buildChartStyles(DEFAULT_SETTINGS, 'dark', 'line', 'down');
      const neutralLine = buildChartStyles(DEFAULT_SETTINGS, 'dark', 'line', 'neutral');

      assert.equal(upLine.candle?.type, 'area');
      assert.equal(upLine.candle?.area?.smooth, false);
      assert.equal(upLine.candle?.area?.lineColor, '#e5484d'); // cn scheme upColor
      assert.equal(downLine.candle?.area?.lineColor, '#00b578'); // cn scheme downColor
      assert.equal(neutralLine.candle?.area?.lineColor, '#4c8dff');
      const bg = upLine.candle?.area?.backgroundColor;
      assert.ok(Array.isArray(bg));
      const stop0 = bg[0];
      assert.ok(stop0);
      assert.equal(stop0.offset, 0);
      assert.ok(stop0.color?.includes('0)'));
      assert.equal(upLine.candle?.area?.point?.show, true);

      const areaStyle = buildChartStyles(DEFAULT_SETTINGS, 'dark', 'area');
      assert.equal(areaStyle.candle?.type, 'area');
      assert.equal(areaStyle.candle?.area?.smooth, true);
      assert.ok(Array.isArray(areaStyle.candle?.area?.backgroundColor));
      assert.equal(areaStyle.candle?.area?.point?.show, true);
      assert.equal(areaStyle.candle?.area?.point?.animation, true);

      let appliedBarSpace = 0;
      let scrolledDuration = -1;
      const mockChart = {
        id: 'test-warmup-chart',
        getDataList: () => new Array(10).fill({ timestamp: 1, open: 1, high: 1, low: 1, close: 1 }),
        getSize: () => ({ width: 1000, height: 500 }),
        setBarSpace: (space: number) => {
          appliedBarSpace = space;
        },
        scrollToRealTime: (ms?: number) => {
          scrolledDuration = ms ?? -1;
        },
        getYAxisOptions: () => undefined,
        getYAxes: () => [],
        overrideYAxis: () => {},
        getPaneOptions: () => [],
      };
      fitSingleDayLineChartViewport(
        mockChart as unknown as Parameters<typeof fitSingleDayLineChartViewport>[0],
        10,
      );
      assert.ok(
        appliedBarSpace > 90,
        `expected barSpace > 90 for 10 bars across 1000px, got ${appliedBarSpace}`,
      );
      assert.equal(scrolledDuration, 0);

      // Regression: the pane narrows right after the fit (resize, wider price labels).
      // The deferred refit must use the settled width so the session start stays visible.
      {
        let paneWidth = 1000;
        let lastSpace = 0;
        const frames: Array<() => void> = [];
        const g2 = globalThis as unknown as { requestAnimationFrame?: unknown };
        const prevRaf = g2.requestAnimationFrame;
        g2.requestAnimationFrame = (cb: () => void) => {
          frames.push(cb);
          return frames.length;
        };
        try {
          const resizingChart = {
            ...mockChart,
            getSize: () => ({ width: paneWidth, height: 500 }),
            setBarSpace: (space: number) => {
              lastSpace = space;
            },
          };
          fitSingleDayLineChartViewport(
            resizingChart as unknown as Parameters<typeof fitSingleDayLineChartViewport>[0],
            10,
          );
          const staleSpace = lastSpace;
          paneWidth = 700;
          while (frames.length > 0) frames.shift()?.();
          assert.ok(lastSpace < staleSpace, 'refit should shrink bars to the narrower pane');
          assert.ok(
            lastSpace * 10 <= 700,
            `10 bars at ${lastSpace}px must fit a 700px pane`,
          );
        } finally {
          g2.requestAnimationFrame = prevRaf;
        }
      }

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
});
