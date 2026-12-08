import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalizeTimeframe,
  compareTimeframes,
  formatTimeframeFullLabel,
  formatTimeframeLabel,
  getAllTimeframes,
  groupTimeframesForMenu,
  isBuiltinTimeframe,
  parseTimeframe,
  parseTimeframeInput,
  sanitizeCustomTimeframes,
  sanitizeFavoriteTimeframes,
} from '../src/shared/timeframeUtils.js';
import { createDefaultSlots } from '../src/shared/defaults.js';
import { getTabDisplayInfo, normalizeSlots } from '../src/shared/tabUtils.js';
import type { Candle, Timeframe, WorkspaceTab } from '../src/shared/types.js';
import {
  aggregateByBucket,
  aggregateByConsecutiveCount,
  isAtBucketStart,
  isBinanceNativeTimeframe,
  resampleCandles,
  resampleLocalCsvCandles,
  resolveResamplePlan,
} from '../electron/data/resample.js';

function makeDailyBar(
  isoDateCst: string,
  open: number,
  high: number,
  low: number,
  close: number,
  volume = 100,
  turnover = 1000,
): Candle {
  return {
    timestamp: Date.parse(`${isoDateCst}T00:00:00+08:00`),
    open,
    high,
    low,
    close,
    volume,
    turnover,
  };
}

function makeUtcDailyBar(
  isoDateUtc: string,
  open: number,
  high: number,
  low: number,
  close: number,
  volume = 100,
): Candle {
  return {
    timestamp: Date.parse(`${isoDateUtc}T00:00:00.000Z`),
    open,
    high,
    low,
    close,
    volume,
  };
}

describe('Custom Timeframe Utilities & Resampling', () => {
  it('parses, canonicalizes, and validates timeframes across all units', () => {
    const p3d = parseTimeframe('3d');
    assert.ok(p3d);
    assert.equal(p3d.value, '3d');
    assert.equal(p3d.span, 3);
    assert.equal(p3d.unit, 'd');
    assert.equal(p3d.label, '3D');
    assert.equal(p3d.fullLabel, '3 日');

    assert.equal(parseTimeframe('3m')?.label, '3m');
    assert.equal(parseTimeframe('3m')?.fullLabel, '3 分钟');
    assert.equal(parseTimeframe('3M')?.label, '3M');
    assert.equal(parseTimeframe('3M')?.fullLabel, '3 月');
    assert.equal(parseTimeframe('2w')?.label, '2W');
    assert.equal(parseTimeframe('2h')?.label, '2h');

    assert.equal(parseTimeframe('0d'), null);
    assert.equal(parseTimeframe('-3d'), null);
    assert.equal(parseTimeframe('3D'), null);
    assert.equal(parseTimeframe('366d'), null);
    assert.equal(parseTimeframe('1441m'), null);
    assert.equal(parseTimeframe('25h'), null);
    assert.equal(parseTimeframe('53w'), null);
    assert.equal(parseTimeframe('25M'), null);
    assert.equal(parseTimeframe('abc'), null);
    assert.equal(parseTimeframe(null), null);

    // Canonicalization folds exact hour multiples of minutes, never days into weeks/months
    assert.equal(canonicalizeTimeframe(60, 'm'), '1h');
    assert.equal(canonicalizeTimeframe(120, 'm'), '2h');
    assert.equal(canonicalizeTimeframe(240, 'm'), '4h');
    assert.equal(canonicalizeTimeframe(1440, 'm'), '24h');
    assert.equal(canonicalizeTimeframe(90, 'm'), '90m');
    assert.equal(canonicalizeTimeframe(5, 'd'), '5d');
    assert.equal(canonicalizeTimeframe(7, 'd'), '7d');
    assert.equal(canonicalizeTimeframe(30, 'd'), '30d');
    assert.equal(canonicalizeTimeframe(0, 'd'), null);
    assert.equal(canonicalizeTimeframe(366, 'd'), null);

    // TradingView-style quick input parsing
    assert.equal(parseTimeframeInput('15')?.value, '15m');
    assert.equal(parseTimeframeInput('60')?.value, '1h');
    assert.equal(parseTimeframeInput('240')?.value, '4h');
    assert.equal(parseTimeframeInput('3')?.value, '3m');
    assert.equal(parseTimeframeInput('3m')?.value, '3m');
    assert.equal(parseTimeframeInput('3M')?.value, '3M');
    assert.equal(parseTimeframeInput('3d')?.value, '3d');
    assert.equal(parseTimeframeInput('3D')?.value, '3d');
    assert.equal(parseTimeframeInput('3日')?.value, '3d');
    assert.equal(parseTimeframeInput('3天')?.value, '3d');
    assert.equal(parseTimeframeInput('2h')?.value, '2h');
    assert.equal(parseTimeframeInput('2小时')?.value, '2h');
    assert.equal(parseTimeframeInput('2w')?.value, '2w');
    assert.equal(parseTimeframeInput('2周')?.value, '2w');
    assert.equal(parseTimeframeInput('3月')?.value, '3M');
    assert.equal(parseTimeframeInput('10min')?.value, '10m');
    assert.equal(parseTimeframeInput('10分钟')?.value, '10m');
    assert.equal(parseTimeframeInput('0d'), null);
    assert.equal(parseTimeframeInput('366d'), null);
    assert.equal(parseTimeframeInput(''), null);

    assert.equal(isBuiltinTimeframe('1d'), true);
    assert.equal(isBuiltinTimeframe('3d'), false);
    assert.equal(formatTimeframeLabel('3d'), '3D');
    assert.equal(formatTimeframeFullLabel('3d'), '3 日');
  });

  it('sorts, sanitizes, and groups custom and favorite timeframes cleanly', () => {
    const unsorted: Timeframe[] = ['3M', '3d', '10m', '24h', '1d', '2w', '2h', '7d', '1w'];
    const sorted = [...unsorted].sort(compareTimeframes);
    assert.deepEqual(sorted, ['10m', '2h', '24h', '1d', '3d', '7d', '1w', '2w', '3M']);

    const custom = sanitizeCustomTimeframes(['3d', '1d', '2h', '3d', 'invalid', '10m', '4h']);
    assert.deepEqual(custom, ['10m', '2h', '3d']);

    const all = getAllTimeframes(custom);
    assert.ok(all.includes('3d'));
    assert.ok(all.includes('2h'));
    assert.ok(all.includes('10m'));
    assert.ok(all.indexOf('3d') > all.indexOf('1d'));
    assert.ok(all.indexOf('3d') < all.indexOf('1w'));

    const favs = sanitizeFavoriteTimeframes(['3d', '9d', '1d', '3d'], custom, ['1d']);
    assert.deepEqual(favs, ['1d', '3d']);

    const fallbackFavs = sanitizeFavoriteTimeframes(['9d'], custom, ['5m', '1d']);
    assert.deepEqual(fallbackFavs, ['5m', '1d']);

    const groups = groupTimeframesForMenu(custom);
    assert.equal(groups.length, 3);
    assert.equal(groups[0].key, 'minutes');
    assert.ok(groups[0].items.some((i) => i.value === '10m'));
    assert.equal(groups[1].key, 'hours');
    assert.ok(groups[1].items.some((i) => i.value === '2h'));
    assert.equal(groups[2].key, 'days');
    assert.ok(groups[2].items.some((i) => i.value === '3d'));
  });

  it('resolves resample plans accurately for traditional markets and crypto', () => {
    const p10m = resolveResamplePlan('10m', { isCrypto: false });
    assert.equal(p10m.baseTimeframe, '5m');
    assert.equal(p10m.factor, 2);
    assert.equal(p10m.strategy, 'intraday_bucket');

    const p13m = resolveResamplePlan('13m', { isCrypto: false });
    assert.equal(p13m.baseTimeframe, '1m');
    assert.equal(p13m.factor, 13);

    const p90m = resolveResamplePlan('90m', { isCrypto: false });
    assert.equal(p90m.baseTimeframe, '30m');
    assert.equal(p90m.factor, 3);

    const p8hCrypto = resolveResamplePlan('8h', { isCrypto: true });
    assert.equal(p8hCrypto.baseTimeframe, '4h');
    assert.equal(p8hCrypto.factor, 2);

    const p8hStock = resolveResamplePlan('8h', { isCrypto: false });
    assert.equal(p8hStock.baseTimeframe, '1h');
    assert.equal(p8hStock.factor, 8);

    const p3dStock = resolveResamplePlan('3d', { isCrypto: false });
    assert.equal(p3dStock.baseTimeframe, '1d');
    assert.equal(p3dStock.strategy, 'trading_days');

    const p3dCrypto = resolveResamplePlan('3d', { isCrypto: true });
    assert.equal(p3dCrypto.baseTimeframe, '1d');
    assert.equal(p3dCrypto.strategy, 'crypto_days');

    const p2wStock = resolveResamplePlan('2w', { isCrypto: false });
    assert.equal(p2wStock.baseTimeframe, '1w');
    assert.equal(p2wStock.strategy, 'trading_weeks');

    const p2wCrypto = resolveResamplePlan('2w', { isCrypto: true });
    assert.equal(p2wCrypto.baseTimeframe, '1w');
    assert.equal(p2wCrypto.strategy, 'crypto_weeks');

    const p3M = resolveResamplePlan('3M', { isCrypto: false });
    assert.equal(p3M.baseTimeframe, '1M');
    assert.equal(p3M.strategy, 'calendar_months');

    assert.equal(resolveResamplePlan('1d', { isCrypto: false }).strategy, 'passthrough');

    assert.equal(isBinanceNativeTimeframe('3d'), true);
    assert.equal(isBinanceNativeTimeframe('12h'), true);
    assert.equal(isBinanceNativeTimeframe('2d'), false);
    assert.equal(isBinanceNativeTimeframe('5d'), false);
    assert.equal(isBinanceNativeTimeframe('10m'), false);
    assert.equal(isBinanceNativeTimeframe('2w'), false);
    assert.equal(isBinanceNativeTimeframe('3M'), false);
  });

  it('aggregates stock daily bars by consecutive trading days without weekend stubs or historical repainting', () => {
    // 7 trading days skipping Thu-Fri holiday & weekend
    const d0 = makeDailyBar('2026-11-16', 100, 105, 98, 103, 100, 1000); // Mon
    const d1 = makeDailyBar('2026-11-17', 103, 109, 101, 107, 150, 1600); // Tue
    const d2 = makeDailyBar('2026-11-18', 107, 108, 95, 99, 200, 2000);  // Wed
    const d3 = makeDailyBar('2026-11-23', 99, 104, 97, 102, 120, 1200);  // Mon
    const d4 = makeDailyBar('2026-11-24', 102, 112, 100, 111, 180, 1900); // Tue
    const d5 = makeDailyBar('2026-11-25', 111, 115, 109, 113, 140, 1550); // Wed
    const d6 = makeDailyBar('2026-11-26', 113, 116, 110, 114, 90, 1020);  // Thu

    const plan = resolveResamplePlan('3d', { isCrypto: false });
    const bars3d = resampleCandles([d3, d0, d6, d2, d5, d1, d4], plan);

    assert.equal(bars3d.length, 3);
    assert.deepEqual(bars3d[0], {
      timestamp: d0.timestamp,
      open: 100,
      high: 109,
      low: 95,
      close: 99,
      volume: 450,
      turnover: 4600,
    });
    assert.deepEqual(bars3d[1], {
      timestamp: d3.timestamp,
      open: 99,
      high: 115,
      low: 97,
      close: 113,
      volume: 440,
      turnover: 4650,
    });
    assert.deepEqual(bars3d[2], {
      timestamp: d6.timestamp,
      open: 113,
      high: 116,
      low: 110,
      close: 114,
      volume: 90,
      turnover: 1020,
    });

    // Appending day 7 updates bar[2] in place (preserving d6.timestamp & d6.open) without changing bars 0..1
    const d7 = makeDailyBar('2026-11-27', 114, 120, 112, 119, 110, 1300);
    const afterDay7 = resampleCandles([d0, d1, d2, d3, d4, d5, d6, d7], plan);
    assert.equal(afterDay7.length, 3);
    assert.deepEqual(afterDay7[0], bars3d[0]);
    assert.deepEqual(afterDay7[1], bars3d[1]);
    assert.equal(afterDay7[2].timestamp, d6.timestamp);
    assert.equal(afterDay7[2].open, 113);
    assert.equal(afterDay7[2].high, 120);
    assert.equal(afterDay7[2].close, 119);
    assert.equal(afterDay7[2].volume, 200);

    // Day 8 completes bar[2], Day 9 opens bar[3]
    const d8 = makeDailyBar('2026-11-30', 119, 122, 118, 121, 130, 1500);
    const d9 = makeDailyBar('2026-12-01', 121, 125, 120, 124, 160, 1950);
    const afterDay9 = resampleCandles([d0, d1, d2, d3, d4, d5, d6, d7, d8, d9], plan);
    assert.equal(afterDay9.length, 4);
    assert.equal(afterDay9[2].timestamp, d6.timestamp);
    assert.equal(afterDay9[2].close, 121);
    assert.equal(afterDay9[3].timestamp, d9.timestamp);
    assert.equal(afterDay9[3].open, 121);

    // align: 'end' anchors chunks to the newest boundary for left pagination seams
    const endAligned = aggregateByConsecutiveCount([d0, d1, d2, d3, d4, d5, d6], 3, 'end');
    assert.equal(endAligned.length, 3);
    assert.equal(endAligned[0].timestamp, d0.timestamp);
    assert.equal(endAligned[0].close, d0.close);
    assert.equal(endAligned[1].timestamp, d1.timestamp);
    assert.equal(endAligned[1].close, d3.close);
    assert.equal(endAligned[2].timestamp, d4.timestamp);
    assert.equal(endAligned[2].close, d6.close);
  });

  it('aggregates crypto days, crypto weeks, intraday buckets, and calendar months accurately', () => {
    // 2026-01-01 is day index 20454, 20454 % 3 === 0 -> exact 3d bucket start
    const c0 = makeUtcDailyBar('2026-01-01', 100, 105, 98, 102, 10);
    const c1 = makeUtcDailyBar('2026-01-02', 102, 108, 101, 107, 20);
    const c2 = makeUtcDailyBar('2026-01-03', 107, 110, 105, 106, 15);
    const c3 = makeUtcDailyBar('2026-01-04', 106, 112, 104, 111, 25);

    const crypto3dPlan = resolveResamplePlan('3d', { isCrypto: true });
    assert.equal(isAtBucketStart(c0, crypto3dPlan), true);
    assert.equal(isAtBucketStart(c1, crypto3dPlan), false);

    const crypto3d = aggregateByBucket([c0, c1, c2, c3], crypto3dPlan);
    assert.equal(crypto3d.length, 2);
    assert.equal(crypto3d[0].timestamp, c0.timestamp);
    assert.equal(crypto3d[0].close, 106);
    assert.equal(crypto3d[0].volume, 45);
    assert.equal(crypto3d[1].timestamp, c3.timestamp);

    // 2w crypto aggregation across consecutive Mondays
    const w0 = makeUtcDailyBar('2026-01-05', 100, 110, 95, 108, 50); // Mon (week idx 2922, even)
    const w1 = makeUtcDailyBar('2026-01-12', 108, 115, 105, 112, 60); // Mon (week idx 2923)
    const w2 = makeUtcDailyBar('2026-01-19', 112, 120, 110, 118, 70); // Mon (week idx 2924)
    const crypto2wPlan = resolveResamplePlan('2w', { isCrypto: true });
    assert.equal(isAtBucketStart(w0, crypto2wPlan), true);
    assert.equal(isAtBucketStart(w1, crypto2wPlan), false);
    const crypto2w = aggregateByBucket([w0, w1, w2], crypto2wPlan);
    assert.equal(crypto2w.length, 2);
    assert.equal(crypto2w[0].volume, 110);
    assert.equal(crypto2w[1].timestamp, w2.timestamp);

    // 10m intraday aggregation from 5m bars
    const baseMin = Date.parse('2026-11-25T09:30:00+08:00');
    const m5Bars: Candle[] = [
      { timestamp: baseMin, open: 10, high: 11, low: 9, close: 10.5, volume: 10 },
      { timestamp: baseMin + 5 * 60_000, open: 10.5, high: 12, low: 10, close: 11.5, volume: 20 },
      { timestamp: baseMin + 10 * 60_000, open: 11.5, high: 13, low: 11, close: 12.5, volume: 15 },
    ];
    const plan10m = resolveResamplePlan('10m', { isCrypto: false });
    assert.equal(isAtBucketStart(m5Bars[0], plan10m), true);
    assert.equal(isAtBucketStart(m5Bars[1], plan10m), false);
    const agg10m = resampleCandles(m5Bars, plan10m);
    assert.equal(agg10m.length, 2);
    assert.equal(agg10m[0].open, 10);
    assert.equal(agg10m[0].close, 11.5);
    assert.equal(agg10m[0].volume, 30);

    // 3M quarterly aggregation
    const jan = makeDailyBar('2026-01-05', 100, 110, 99, 105, 10);
    const mar = makeDailyBar('2026-03-02', 105, 115, 103, 112, 20);
    const apr = makeDailyBar('2026-04-01', 112, 120, 110, 118, 30);
    const plan3M = resolveResamplePlan('3M', { isCrypto: false });
    const agg3M = resampleCandles([jan, mar, apr], plan3M);
    assert.equal(agg3M.length, 2);
    assert.equal(agg3M[0].timestamp, jan.timestamp);
    assert.equal(agg3M[0].close, 112);
    assert.equal(agg3M[0].volume, 30);
    assert.equal(agg3M[1].timestamp, apr.timestamp);
  });

  it('resamples local CSV candles appropriately without upsampling', () => {
    const dailyCsv: Candle[] = [
      makeDailyBar('2026-11-16', 10, 11, 9, 10.5, 100),
      makeDailyBar('2026-11-17', 10.5, 12, 10, 11, 120),
      makeDailyBar('2026-11-18', 11, 12.5, 10.5, 12, 130),
      makeDailyBar('2026-11-23', 12, 13, 11.5, 12.5, 140),
    ];

    // No upsampling from daily to 15m
    assert.equal(resampleLocalCsvCandles(dailyCsv, '15m').length, 4);

    // Daily CSV -> 3d trading days
    const csv3d = resampleLocalCsvCandles(dailyCsv, '3d');
    assert.equal(csv3d.length, 2);
    assert.equal(csv3d[0].close, 12);
    assert.equal(csv3d[0].volume, 350);

    // Daily CSV -> 1w Monday-aligned
    const csv1w = resampleLocalCsvCandles(dailyCsv, '1w');
    assert.equal(csv1w.length, 2);
    assert.equal(csv1w[0].volume, 350);

    // Intraday CSV -> 10m and 3d
    const t0 = Date.parse('2026-11-23T09:30:00+08:00');
    const t1 = Date.parse('2026-11-24T09:30:00+08:00');
    const t2 = Date.parse('2026-11-25T09:30:00+08:00');
    const t3 = Date.parse('2026-11-26T09:30:00+08:00');
    const intradayCsv: Candle[] = [
      { timestamp: t0, open: 10, high: 11, low: 9, close: 10.5, volume: 10 },
      { timestamp: t0 + 5 * 60_000, open: 10.5, high: 12, low: 10, close: 11.5, volume: 20 },
      { timestamp: t0 + 10 * 60_000, open: 11.5, high: 12.5, low: 11, close: 12, volume: 15 },
      { timestamp: t1, open: 12, high: 13, low: 11, close: 12.5, volume: 30 },
      { timestamp: t1 + 5 * 60_000, open: 12.5, high: 13.5, low: 12, close: 13, volume: 25 },
      { timestamp: t2, open: 13, high: 14, low: 12, close: 13.5, volume: 40 },
      { timestamp: t2 + 5 * 60_000, open: 13.5, high: 14.5, low: 13, close: 14, volume: 35 },
      { timestamp: t3, open: 14, high: 15, low: 13, close: 14.5, volume: 50 },
    ];
    const intra10m = resampleLocalCsvCandles(intradayCsv, '10m');
    assert.equal(intra10m.length, 5);
    assert.equal(intra10m[0].volume, 30);
    assert.equal(intra10m[1].volume, 15);
    assert.equal(intra10m[2].volume, 55);

    const intra3d = resampleLocalCsvCandles(intradayCsv, '3d');
    assert.equal(intra3d.length, 2);
    assert.equal(intra3d[0].open, 10);
    assert.equal(intra3d[0].close, 14);
    assert.equal(intra3d[0].volume, 175);
    assert.equal(intra3d[1].open, 14);
    assert.equal(intra3d[1].volume, 50);
  });

  it('converts custom timeframes to klinecharts Period and preserves custom slot timeframes', async () => {
    const g = globalThis as unknown as { window?: unknown };
    const hadWindow = 'window' in g;
    const prevWindow = g.window;
    if (!hadWindow) {
      g.window = { navigator: { userAgent: 'node' } };
    }
    try {
      const { timeframeToPeriod } = await import('../src/renderer/engine/klineAdapter.js');
      assert.deepEqual(timeframeToPeriod('3d'), { type: 'day', span: 3 });
      assert.deepEqual(timeframeToPeriod('2h'), { type: 'hour', span: 2 });
      assert.deepEqual(timeframeToPeriod('10m'), { type: 'minute', span: 10 });
      assert.deepEqual(timeframeToPeriod('2w'), { type: 'week', span: 2 });
      assert.deepEqual(timeframeToPeriod('3M'), { type: 'month', span: 3 });
    } finally {
      if (!hadWindow) {
        delete g.window;
      } else {
        g.window = prevWindow;
      }
    }

    const fallbackSlots = createDefaultSlots();
    const rawSlots = [
      { ...fallbackSlots[0], timeframe: '3d' },
      { ...fallbackSlots[1], timeframe: 'invalid_tf' },
      { ...fallbackSlots[2], timeframe: '0d' },
      { ...fallbackSlots[3], timeframe: '999d' },
    ];
    const normalized = normalizeSlots(rawSlots, fallbackSlots);
    assert.equal(normalized[0].timeframe, '3d');
    assert.equal(normalized[1].timeframe, fallbackSlots[1].timeframe);
    assert.equal(normalized[2].timeframe, fallbackSlots[2].timeframe);
    assert.equal(normalized[3].timeframe, fallbackSlots[3].timeframe);

    const tab: WorkspaceTab = {
      id: 'tab-custom',
      layout: '1',
      slots: normalized,
      activeSlotId: 'slot-1',
    };
    const display = getTabDisplayInfo(tab);
    assert.equal(display.tfLabel, '3D');
  });

  it('migrates old area slots to 分时 and keeps an explicit continuous area', () => {
    const fallbackSlots = createDefaultSlots();
    const normalized = normalizeSlots(
      [
        { ...fallbackSlots[0], chartType: 'area' },
        { ...fallbackSlots[1], chartType: 'area', intraday: false },
        { ...fallbackSlots[2], chartType: 'candle_solid', intraday: true },
      ],
      fallbackSlots,
    );
    assert.equal(normalized[0].intraday, true);
    assert.equal(normalized[0].chartType, 'candle_solid');
    assert.equal(normalized[1].intraday, false);
    assert.equal(normalized[1].chartType, 'area');
    assert.equal(normalized[2].intraday, true);
    assert.notEqual(normalized[3].intraday, true);
  });
});
