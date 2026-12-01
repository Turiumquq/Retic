import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getMarketStatusInfo,
  shouldShowBarCountdown,
} from '../src/shared/marketHours.js';
import {
  computeSymbolAnalytics,
  getInstrumentCurrency,
  isVolumeComparisonCompatible,
} from '../src/shared/symbolAnalytics.js';
import type { Candle } from '../src/shared/types.js';

function makeDailyBar(
  year: number,
  month: number,
  day: number,
  close: number,
  volume = 1000,
  open = close,
): Candle {
  // 00:00 CST = UTC - 8h (matches Eastmoney daily candle timestamps)
  const timestamp = Date.UTC(year, month - 1, day) - 8 * 60 * 60 * 1000;
  return {
    timestamp,
    open,
    high: Math.max(open, close),
    low: Math.min(open, close),
    close,
    volume,
  };
}

test('getInstrumentCurrency maps all market categories cleanly', () => {
  assert.equal(getInstrumentCurrency({ market: 'US', symbol: 'NVDA' }), 'USD');
  assert.equal(getInstrumentCurrency({ market: 'CN_A', symbol: '600519' }), 'CNY');
  assert.equal(getInstrumentCurrency({ market: 'HK', symbol: '00700' }), 'HKD');
  assert.equal(getInstrumentCurrency({ market: 'CRYPTO', symbol: 'BTCUSDT' }), 'USDT');
  assert.equal(getInstrumentCurrency({ market: 'CRYPTO', symbol: 'ETHUSDC' }), 'USDC');
  assert.equal(getInstrumentCurrency({ market: 'FOREX', symbol: 'XAUUSD' }), 'USD');
  assert.equal(getInstrumentCurrency({ market: 'FOREX', symbol: 'USDJPY' }), 'JPY');
  assert.equal(getInstrumentCurrency({ market: 'INDEX', symbol: 'NDX' }), null);
  assert.equal(
    getInstrumentCurrency({ market: 'FUTURES', symbol: 'rb0', exchange: 'SHFE' }),
    'CNY',
  );
  assert.equal(
    getInstrumentCurrency({ market: 'FUTURES', symbol: 'GC0', exchange: 'COMEX' }),
    'USD',
  );
  // Spot gold / metals routed as MT5 CFD FUTURES still infer USD cleanly
  assert.equal(
    getInstrumentCurrency({ market: 'FUTURES', symbol: 'XAUUSD', exchange: 'MT5 · CFD' }),
    'USD',
  );
});

test('isVolumeComparisonCompatible rejects cross-unit mismatches and allows same-unit volumes', () => {
  assert.equal(isVolumeComparisonCompatible(286800, 548000), true);
  assert.equal(isVolumeComparisonCompatible(50000, 200000), true);
  // Reject Sina share volume (283M) vs MT5 tick volume (46.4K)
  assert.equal(isVolumeComparisonCompatible(283_000_000, 46_400), false);
  assert.equal(isVolumeComparisonCompatible(0, 500_000), false);
  assert.equal(isVolumeComparisonCompatible(500_000, null), false);
});

test('getMarketStatusInfo reports US pre/open/post/overnight/closed accurately', () => {
  const nvda = { market: 'US' as const, symbol: 'NVDA', secid: '105.NVDA' };
  // Tuesday 2026-12-01 (EST = UTC-5)
  assert.deepEqual(getMarketStatusInfo(nvda, Date.parse('2026-12-01T11:30:00Z')), {
    kind: 'pre',
    label: '盘前交易',
  });
  assert.deepEqual(getMarketStatusInfo(nvda, Date.parse('2026-12-01T15:00:00Z')), {
    kind: 'open',
    label: '开市',
  });
  assert.deepEqual(getMarketStatusInfo(nvda, Date.parse('2026-12-01T22:00:00Z')), {
    kind: 'post',
    label: '盘后交易',
  });
  assert.deepEqual(getMarketStatusInfo(nvda, Date.parse('2026-12-02T03:00:00Z')), {
    kind: 'overnight',
    label: '夜盘交易',
  });
  // Saturday closed
  assert.deepEqual(getMarketStatusInfo(nvda, Date.parse('2026-12-05T15:00:00Z')), {
    kind: 'closed',
    label: '休市',
  });
  // Crypto is always open
  assert.deepEqual(
    getMarketStatusInfo({ market: 'CRYPTO', symbol: 'BTCUSDT' }, Date.parse('2026-12-05T15:00:00Z')),
    { kind: 'open', label: '开市' },
  );
  // Spot gold (XAUUSD routed via MT5 FUTURES) follows global 24x5 bullion hours
  assert.deepEqual(
    getMarketStatusInfo({ market: 'FUTURES', symbol: 'XAUUSD' }, Date.parse('2026-12-01T11:30:00Z')),
    { kind: 'open', label: '开市' },
  );
  assert.deepEqual(
    getMarketStatusInfo({ market: 'FUTURES', symbol: 'XAUUSD' }, Date.parse('2026-12-05T15:00:00Z')),
    { kind: 'closed', label: '休市' },
  );
});

test('computeSymbolAnalytics computes 30D average volume, 6 performance horizons, and 3-year seasonality', () => {
  // Build daily bars from 2024-01-02 through 2026-12-01 (every 2 calendar days for speed)
  const bars: Candle[] = [];
  const start = Date.UTC(2023, 11, 29); // Dec 29, 2023 close = 100
  bars.push(makeDailyBar(2023, 12, 29, 100, 500));

  for (let ms = Date.UTC(2024, 0, 2); ms <= Date.UTC(2026, 10, 30); ms += 24 * 60 * 60 * 1000) {
    const d = new Date(ms);
    const wd = d.getUTCDay();
    if (wd === 0 || wd === 6) continue;
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    // Deterministic price curve: 2024: 100->120, 2025: 120->150, 2026: 150->180
    let close = 100;
    if (y === 2024) close = 100 + (m / 12) * 20;
    else if (y === 2025) close = 120 + (m / 12) * 30;
    else close = 150 + (m / 12) * 30;
    // Set exact known points for crisp assertions
    if (y === 2025 && m === 12 && day === 31) close = 150;
    if (y === 2025 && m === 12 && day === 1) close = 140;
    if (y === 2026 && m === 6 && day === 1) close = 160;
    if (y === 2026 && m === 9 && day === 1) close = 170;
    if (y === 2026 && m === 11 && day === 2) close = 175;
    if (y === 2026 && m === 11 && day === 24) close = 180;
    if (y === 2026 && m === 11 && day === 30) close = 198;
    bars.push(makeDailyBar(y, m, day, close, 2000));
  }
  // Add an incomplete partial bar for today (2026-12-01) with tiny volume 100 that must be excluded from 30D avg
  bars.push(makeDailyBar(2026, 12, 1, 198, 100));

  const nowMs = Date.parse('2026-12-01T11:30:00Z'); // 2026-12-01 19:30 CST
  const res = computeSymbolAnalytics(bars, { livePrice: 198, nowMs });

  // 30-day avg excludes today's partial 100 volume -> exact 2000
  assert.equal(res.avgVolume30, 2000);

  const byKey = Object.fromEntries(res.performance.map((p) => [p.key, p.pct]));
  // 1W: from 2026-11-24 (180) to 198 = +10%
  assert.ok(Math.abs((byKey['1W'] ?? 0) - 10) < 0.01);
  // YTD: from 2025-12-31 (150) to 198 = +32%
  assert.ok(Math.abs((byKey.YTD ?? 0) - 32) < 0.01);
  // 1Y: from 2025-12-01 (140) to 198 = +41.428%
  assert.ok(Math.abs((byKey['1Y'] ?? 0) - ((198 - 140) / 140) * 100) < 0.01);
  // 6M: from 2026-06-01 (160) to 198 = +23.75%
  assert.ok(Math.abs((byKey['6M'] ?? 0) - 23.75) < 0.01);

  // Seasonality has 3 years: 2026 (current), 2025, 2024
  assert.deepEqual(
    res.seasonality.map((s) => s.year),
    [2026, 2025, 2024],
  );
  assert.equal(res.seasonality[0].isCurrent, true);
  assert.equal(res.seasonality[1].isCurrent, false);
  // 2026 latestPct matches YTD (+32%)
  assert.ok(Math.abs(res.seasonality[0].latestPct - 32) < 0.01);
  // All x coordinates within [0, 1]
  for (const s of res.seasonality) {
    for (const pt of s.points) {
      assert.ok(pt.x >= 0 && pt.x <= 1);
    }
  }
});

test('computeSymbolAnalytics returns null for horizons beyond available listing history', () => {
  // Only 20 daily bars (newly listed token)
  const bars: Candle[] = [];
  for (let day = 10; day <= 29; day++) {
    bars.push(makeDailyBar(2026, 11, day, 50 + (day - 10), 1000));
  }
  const nowMs = Date.parse('2026-11-30T10:00:00Z');
  const res = computeSymbolAnalytics(bars, { livePrice: 70, nowMs });

  const byKey = Object.fromEntries(res.performance.map((p) => [p.key, p.pct]));
  assert.ok(byKey['1W'] !== null);
  assert.equal(byKey['1M'], null);
  assert.equal(byKey['3M'], null);
  assert.equal(byKey['6M'], null);
  assert.equal(byKey.YTD, null);
  assert.equal(byKey['1Y'], null);
  assert.equal(res.seasonality.length, 1);
  assert.equal(res.seasonality[0].year, 2026);
});

test('shouldShowBarCountdown hides countdown on US symbols lacking live extended bars and stale bars', () => {
  const soxx = { market: 'US' as const, symbol: 'SOXX', secid: '105.SOXX' };
  const mu = { market: 'US' as const, symbol: 'MU', secid: '105.MU' };
  const xau = { market: 'FUTURES' as const, symbol: 'XAUUSD', secid: 'XAUUSD' };

  // During US pre-market: Tue 2026-12-01 07:42 AM EST (= 12:42 UTC)
  const preNow = Date.parse('2026-12-01T12:42:00Z');
  // SOXX only has prior day's RTH close bar (Mon 2026-11-30 15:55 EST = 20:55 UTC) -> NO countdown
  assert.equal(
    shouldShowBarCountdown(soxx, '5m', Date.parse('2026-11-30T20:55:00Z'), preNow),
    false,
  );
  // MU on MT5 has fresh live pre-market 5m bar (07:40 AM EST = 12:40 UTC) -> SHOW countdown
  assert.equal(
    shouldShowBarCountdown(mu, '5m', Date.parse('2026-12-01T12:40:00Z'), preNow),
    true,
  );

  // Immediately after RTH close: Tue 2026-12-01 16:02 EST (= 21:02 UTC)
  const postNow = Date.parse('2026-12-01T21:02:00Z');
  // Eastmoney close-stamped RTH bar at 16:00 EST -> NO countdown when closeStampedRthOnly=true
  assert.equal(
    shouldShowBarCountdown(soxx, '5m', Date.parse('2026-12-01T21:00:00Z'), postNow, {
      closeStampedRthOnly: true,
    }),
    false,
  );
  // Real live post-market bar at 16:00 EST on MT5/Futu -> SHOW countdown
  assert.equal(
    shouldShowBarCountdown(mu, '5m', Date.parse('2026-12-01T21:00:00Z'), postNow, {
      closeStampedRthOnly: false,
    }),
    true,
  );

  // Regular hours with fresh bar -> SHOW countdown
  const rthNow = Date.parse('2026-12-01T15:32:00Z'); // 10:32 AM EST
  assert.equal(
    shouldShowBarCountdown(soxx, '5m', Date.parse('2026-12-01T15:30:00Z'), rthNow),
    true,
  );
  // Exchange holiday during regular hours (last bar from yesterday) -> NO countdown
  assert.equal(
    shouldShowBarCountdown(soxx, '5m', Date.parse('2026-11-30T20:55:00Z'), rthNow),
    false,
  );
  // Active 24x5 spot gold -> SHOW countdown
  assert.equal(
    shouldShowBarCountdown(xau, '15m', Date.parse('2026-12-01T12:30:00Z'), preNow),
    true,
  );
  // Daily bars never show countdown
  assert.equal(
    shouldShowBarCountdown(xau, '1d', Date.parse('2026-12-01T00:00:00Z'), preNow),
    false,
  );
});
