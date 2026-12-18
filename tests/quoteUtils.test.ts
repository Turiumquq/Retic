import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearUsQuoteForPreOpen,
  isUsPreOpenClearedQuote,
  mergeLiveQuote,
  QuoteBasisStabilizer,
  reconcileUsRegularMt5Quote,
} from '../src/shared/quoteUtils.js';
import { EastmoneySseAccumulator } from '../electron/data/eastmoney.js';
import { secidToSinaUsSymbol } from '../electron/data/sina.js';
import { secidToTencentCode } from '../electron/data/tencent.js';
import { isUsPreOpenResetWindow } from '../src/shared/sessionUtils.js';
import type { Quote } from '../src/shared/types.js';

const daily: Quote = {
  id: 'mt5:XAUUSD',
  symbol: 'XAUUSD',
  name: 'Gold',
  price: 3500,
  prevClose: 3556.14,
  change: -56.14,
  changePercent: (-56.14 / 3556.14) * 100,
  open: 3550,
  high: 3560,
  low: 3510,
  volume: 1000,
  updatedAt: 1,
};

describe('mergeLiveQuote', () => {
  it('keeps the daily reference when a bar-derived tick arrives', () => {
    const bar: Quote = {
      ...daily,
      price: 3519.55,
      prevClose: 3524.15, // current 5m bar open, NOT yesterday's close
      open: 3524.15,
      change: -4.6,
      changePercent: -0.13,
      high: 3524.15,
      low: 3519.15,
      volume: 12,
      updatedAt: 2,
      priceOnly: true,
    };
    const merged = mergeLiveQuote(daily, bar);
    assert.equal(merged.price, 3519.55);
    assert.equal(merged.prevClose, 3556.14);
    assert.equal(merged.open, 3550);
    assert.equal(merged.volume, 1000);
    assert.ok(Math.abs(merged.changePercent - ((3519.55 - 3556.14) / 3556.14) * 100) < 1e-9);
    assert.equal(merged.high, 3560);
    assert.equal(merged.low, 3510);
    assert.equal(merged.updatedAt, 2);
    assert.equal(merged.priceOnly, undefined);
  });

  it('widens the day range when the tick breaks it', () => {
    const merged = mergeLiveQuote(daily, { ...daily, price: 3570, priceOnly: true });
    assert.equal(merged.high, 3570);
    assert.equal(merged.low, 3510);
  });

  it('replaces wholesale for real snapshots or when nothing is stored yet', () => {
    const snap: Quote = { ...daily, price: 3600, prevClose: 3590 };
    assert.deepEqual(mergeLiveQuote(daily, snap), snap);
    const bar: Quote = { ...daily, priceOnly: true };
    assert.deepEqual(mergeLiveQuote(undefined, bar), bar);
  });
});

describe('parseBinanceTickerRow', () => {
  it('measures change from the window open, also used as prevClose', async () => {
    const { parseBinanceTickerRow } = await import('../electron/data/binance.js');
    const q = parseBinanceTickerRow({
      symbol: 'BTCUSDT',
      lastPrice: '59520.01',
      openPrice: '60013.02',
      prevClosePrice: '60100',
      highPrice: '60652.01',
      lowPrice: '59391.34',
      volume: '5974.95',
    })!;
    assert.equal(q.prevClose, 60013.02);
    assert.ok(Math.abs(q.changePercent - -0.8215) < 0.001);
    assert.ok(Math.abs(q.change - -493.01) < 1e-6);
  });

  it('keeps the same basis when a live tick is merged', async () => {
    const { parseBinanceTickerRow } = await import('../electron/data/binance.js');
    const q = parseBinanceTickerRow({ symbol: 'X', lastPrice: '110', openPrice: '100' })!;
    const merged = mergeLiveQuote(q, { ...q, price: 120, priceOnly: true });
    assert.equal(merged.changePercent, 20);
  });

  it('rejects rows without a price', async () => {
    const { parseBinanceTickerRow } = await import('../electron/data/binance.js');
    assert.equal(parseBinanceTickerRow({ symbol: 'X', lastPrice: 'abc' }), null);
  });
});

describe('QuoteBasisStabilizer', () => {
  const makeQuote = (
    id: string,
    price: number,
    prevClose: number,
  ): Quote => ({
    id,
    symbol: 'XAUUSD',
    name: 'Gold',
    price,
    prevClose,
    change: price - prevClose,
    changePercent: prevClose > 0 ? ((price - prevClose) / prevClose) * 100 : 0,
    updatedAt: 100,
  });

  it('keeps prevClose stable when switching or failing over between MT5 and Eastmoney', () => {
    const stab = new QuoteBasisStabilizer();
    const q1 = stab.stabilize(makeQuote('122.XAU', 3500, 3556.14), 'mt5');
    assert.equal(q1.prevClose, 3556.14);
    assert.equal(q1.quoteSource, 'mt5');

    // Failover / SSE tick from Eastmoney with a different broker/exchange prevClose
    const q2 = stab.stabilize(makeQuote('122.XAU', 3505, 3542.0), 'eastmoney');
    assert.equal(q2.prevClose, 3556.14);
    assert.ok(Math.abs(q2.change - (3505 - 3556.14)) < 1e-9);
    assert.ok(Math.abs(q2.changePercent - ((3505 - 3556.14) / 3556.14) * 100) < 1e-9);

    // Recover back to MT5 -> still consistent
    const q3 = stab.stabilize(makeQuote('122.XAU', 3510, 3556.14), 'mt5');
    assert.equal(q3.prevClose, 3556.14);
    assert.ok(Math.abs(q3.change - (3510 - 3556.14)) < 1e-9);
  });

  it('refreshes prevClose on same-source updates and on secondary-source day rollover', () => {
    const stab = new QuoteBasisStabilizer();
    stab.stabilize(makeQuote('105.NVDA', 142, 140), 'eastmoney');

    // User enables MT5 mid-day: MT5 raw prevClose (139.2) is anchored to 140
    const midDay = stab.stabilize(makeQuote('105.NVDA', 142.5, 139.2), 'mt5');
    assert.equal(midDay.prevClose, 140);

    // Repeated MT5 polls on the same day stay anchored to 140
    const midDay2 = stab.stabilize(makeQuote('105.NVDA', 143, 139.2), 'mt5');
    assert.equal(midDay2.prevClose, 140);

    // Next trading day: MT5 rolls over its own prevClose to 143.5 -> anchor updates
    const nextDay = stab.stabilize(makeQuote('105.NVDA', 145, 143.5), 'mt5');
    assert.equal(nextDay.prevClose, 143.5);
    assert.ok(Math.abs(nextDay.change - 1.5) < 1e-9);
  });

  it('upgrades a degenerate placeholder prevClose and clears crypto basis on explicit switch', () => {
    const stab = new QuoteBasisStabilizer();
    // Placeholder quote where prevClose === price and change === 0
    const deg = stab.stabilize(makeQuote('122.XAU', 3500, 3500), 'mt5');
    assert.equal(deg.prevClose, 3500);

    // Secondary source with real prevClose upgrades cleanly
    const real = stab.stabilize(makeQuote('122.XAU', 3500, 3542), 'eastmoney');
    assert.equal(real.prevClose, 3542);

    // Explicit crypto basis reset lets new basis take effect immediately
    stab.stabilize(makeQuote('BTCUSDT', 95000, 94000), 'binance');
    stab.clearSources(['binance', 'gate']);
    const afterSwitch = stab.stabilize(makeQuote('BTCUSDT', 95000, 96200), 'gate');
    assert.equal(afterSwitch.prevClose, 96200);
  });

  it('routes US extended-hours streaming ticks into extendedQuote without altering regular-session price', () => {
    const regularSnap: Quote = {
      ...makeQuote('105.NVDA', 152.55, 150.49),
      open: 147.32,
      high: 153.47,
      low: 146.88,
      quoteSource: 'sina',
    };

    const preTick: Quote = {
      ...makeQuote('105.NVDA', 157.35, 157.0),
      priceOnly: true,
      extendedSession: 'pre',
      updatedAt: 2000,
    };

    const merged = mergeLiveQuote(regularSnap, preTick);
    // Main regular-session price & change stay untouched
    assert.equal(merged.price, 152.55);
    assert.equal(merged.prevClose, 150.49);
    assert.ok(Math.abs(merged.change - 2.06) < 1e-9);
    assert.equal(merged.high, 153.47);
    // Extended-hours row reflects live pre-market vs regular close
    assert.ok(merged.extendedQuote);
    assert.equal(merged.extendedQuote.session, 'pre');
    assert.equal(merged.extendedQuote.price, 157.35);
    assert.ok(Math.abs(merged.extendedQuote.change - 4.8) < 1e-9);
    assert.ok(Math.abs(merged.extendedQuote.changePercent - (4.8 / 152.55) * 100) < 1e-9);

    // Eastmoney regular-only SSE refresh preserves existing extendedQuote
    const sseRegular: Quote = {
      ...makeQuote('105.NVDA', 152.55, 150.49),
      quoteSource: 'eastmoney',
      updatedAt: 3000,
    };
    const afterSse = mergeLiveQuote(merged, sseRegular);
    assert.equal(afterSse.extendedQuote?.price, 157.35);
    assert.equal(afterSse.extendedQuote?.session, 'pre');
  });

  it("lets an instrument's own feed replace a fallback feed's stale anchor", () => {
    const stab = new QuoteBasisStabilizer();
    // MT5 not ready yet: the free index feed, still before the US open, quotes
    // the day before yesterday's close.
    stab.stabilize(makeQuote('mt5:NAS100', 26252.68, 25728.48), 'tencent');

    // MT5 comes up with today's prevClose: the primary feed wins.
    const live = stab.stabilize(makeQuote('mt5:NAS100', 26828.71, 26282.81), 'mt5', {
      primary: true,
    });
    assert.equal(live.prevClose, 26282.81);
    assert.ok(Math.abs(live.changePercent - ((26828.71 - 26282.81) / 26282.81) * 100) < 1e-9);

    // A later fallback tick stays on the primary basis.
    const fb = stab.stabilize(makeQuote('mt5:NAS100', 26830, 26252.68), 'tencent');
    assert.equal(fb.prevClose, 26282.81);
  });

  it('clears individual symbol anchors via clearIds without disturbing others', () => {
    const stab = new QuoteBasisStabilizer();
    stab.stabilize(makeQuote('105.TSLA', 413.73, 400.0), 'tencent');
    stab.stabilize(makeQuote('122.XAU', 3500, 3556.14), 'mt5');

    stab.clearIds(['105.TSLA']);

    // TSLA re-anchors cleanly on regular market open
    const tslaOpen = stab.stabilize(makeQuote('105.TSLA', 416.71, 413.73), 'mt5');
    assert.equal(tslaOpen.prevClose, 413.73);
    assert.ok(Math.abs(tslaOpen.change - 2.98) < 1e-9);

    // XAU anchor remains untouched
    const xauFailover = stab.stabilize(makeQuote('122.XAU', 3505, 3542.0), 'eastmoney');
    assert.equal(xauFailover.prevClose, 3556.14);
  });
});

describe('US pre-open 5-minute reset window and quote guards', () => {
  it('matches 09:25–09:30 ET on weekdays across EST and EDT, excluding weekends', () => {
    // Winter (EST = UTC-5, BJT = ET + 13h): 09:25 ET = 22:25 BJT
    assert.equal(isUsPreOpenResetWindow(Date.parse('2026-12-01T22:24:59+08:00')), false);
    assert.equal(isUsPreOpenResetWindow(Date.parse('2026-12-01T22:25:00+08:00')), true);
    assert.equal(isUsPreOpenResetWindow(Date.parse('2026-12-01T22:29:59+08:00')), true);
    assert.equal(isUsPreOpenResetWindow(Date.parse('2026-12-01T22:30:00+08:00')), false);

    // Summer (EDT = UTC-4, BJT = ET + 12h): 09:25 ET = 21:25 BJT
    assert.equal(isUsPreOpenResetWindow(Date.parse('2026-07-01T21:24:59+08:00')), false);
    assert.equal(isUsPreOpenResetWindow(Date.parse('2026-07-01T21:25:00+08:00')), true);
    assert.equal(isUsPreOpenResetWindow(Date.parse('2026-07-01T21:30:00+08:00')), false);

    // Weekend (Saturday 2026-12-05 09:27 ET = 22:27 BJT)
    assert.equal(isUsPreOpenResetWindow(Date.parse('2026-12-05T22:27:00+08:00')), false);
  });

  it('detects premature pre-open cleared quotes while allowing real flat closes', () => {
    const sinaCleared: Quote = {
      id: '105.TSLA',
      symbol: 'TSLA',
      name: '特斯拉',
      price: 413.73,
      prevClose: 413.73,
      change: 0,
      changePercent: 0,
      open: 0,
      high: 0,
      low: 0,
      volume: 0,
      updatedAt: 1,
    };
    assert.equal(isUsPreOpenClearedQuote(sinaCleared), true);

    const placeholderCleared: Quote = {
      ...sinaCleared,
      open: 413.73,
      high: 413.73,
      low: 413.73,
      volume: 0,
    };
    assert.equal(isUsPreOpenClearedQuote(placeholderCleared), true);

    // Genuine flat regular close has traded volume & intraday OHLC
    const realFlatClose: Quote = {
      ...sinaCleared,
      open: 415.02,
      high: 417.0,
      low: 404.11,
      volume: 46_547_310,
    };
    assert.equal(isUsPreOpenClearedQuote(realFlatClose), false);

    // Normal previous-day gain
    const normalPrevClose: Quote = {
      ...realFlatClose,
      prevClose: 400.0,
      change: 13.73,
      changePercent: 3.4325,
    };
    assert.equal(isUsPreOpenClearedQuote(normalPrevClose), false);
  });

  it('clears regular-session intraday fields while preserving reference price and extendedQuote', () => {
    const prevReg: Quote = {
      id: '105.QQQ',
      symbol: 'QQQ',
      name: '纳指100ETF',
      price: 658.15,
      prevClose: 650.99,
      change: 7.16,
      changePercent: 1.1,
      open: 655.79,
      high: 661.76,
      low: 653.39,
      volume: 50_402_643,
      updatedAt: 1000,
      extendedQuote: {
        session: 'pre',
        price: 660.8,
        change: 2.65,
        changePercent: 0.4,
        updatedAt: 1000,
      },
    };
    const cleared = clearUsQuoteForPreOpen(prevReg);
    assert.equal(cleared.price, 658.15);
    assert.equal(cleared.prevClose, 658.15);
    assert.equal(cleared.change, 0);
    assert.equal(cleared.changePercent, 0);
    assert.equal(cleared.open, 0);
    assert.equal(cleared.high, 0);
    assert.equal(cleared.low, 0);
    assert.equal(cleared.volume, 0);
    assert.deepEqual(cleared.extendedQuote, prevReg.extendedQuote);
  });
});

describe('EastmoneySseAccumulator delta-frame preservation', () => {
  it('preserves prevClose and intraday OHLC across full:0 delta frames', () => {
    const acc = new EastmoneySseAccumulator();

    // Frame 1: full snapshot for SOXX
    const t1 = acc.applyFrame({
      full: 1,
      data: {
        f43: 141.89,
        f44: 142.15,
        f45: 139.72,
        f46: 140.965,
        f47: 1200000,
        f60: 137.91,
        f169: 3.98,
        f170: 2.89,
      },
    });
    assert.ok(t1);
    assert.equal(t1.hasPrevClose, true);
    assert.equal(t1.prevClose, 137.91);
    assert.equal(t1.open, 140.965);
    assert.equal(t1.high, 142.15);
    assert.equal(t1.low, 139.72);

    // Frame 2: delta frame omits f60 (prevClose), f44/f45/f46 (OHLC)
    const t2 = acc.applyFrame({
      full: 0,
      data: {
        f43: 142.31,
        f47: 1250000,
        f169: 4.4,
        f170: 3.19,
      },
    });
    assert.ok(t2);
    assert.equal(t2.hasPrevClose, true);
    assert.equal(t2.price, 142.31);
    assert.equal(t2.prevClose, 137.91); // must NOT reset to 142.31!
    assert.equal(t2.open, 140.965);
    assert.equal(t2.high, 142.31); // widened to new high
    assert.equal(t2.low, 139.72);
    assert.equal(t2.change, 4.4);
    assert.equal(t2.changePercent, 3.19);
    assert.equal(t2.volume, 1250000);

    // Frame 3: delta frame with only price change (no f169/f170) recomputes from prevClose
    const t3 = acc.applyFrame({
      full: 0,
      data: {
        f43: 142.11,
      },
    });
    assert.ok(t3);
    assert.equal(t3.prevClose, 137.91);
    assert.ok(Math.abs(t3.change - (142.11 - 137.91)) < 1e-9);
    assert.ok(Math.abs(t3.changePercent - ((142.11 - 137.91) / 137.91) * 100) < 1e-9);
    assert.equal(t3.high, 142.31);
    assert.equal(t3.low, 139.72);
  });

  it('marks hasPrevClose=false if a delta frame arrives before f60 is ever seen', () => {
    const acc = new EastmoneySseAccumulator();
    const tick = acc.applyFrame({
      full: 0,
      data: { f43: 659.99, f169: 1.84, f170: 0.28 },
    });
    assert.ok(tick);
    assert.equal(tick.hasPrevClose, false);
  });
});

describe('US regular-session MT5 reconciliation and basis hardening', () => {
  it('anchors MT5 live regular-session price to official US exchange prevClose and RTH OHLCV', () => {
    const mt5Nvda: Quote = {
      id: '105.NVDA',
      symbol: 'NVDA',
      name: '英伟达',
      price: 157.98,
      prevClose: 151.59, // MT5 broker server-midnight (17:00 EST) close - WRONG!
      change: 6.39,
      changePercent: 4.22,
      open: 151.6,
      high: 160.66,
      low: 150.65,
      volume: 3357,
      updatedAt: 5000,
      quoteSource: 'mt5',
    };
    const sinaNvda: Quote = {
      id: '105.NVDA',
      symbol: 'NVDA',
      name: '英伟达',
      price: 157.95,
      prevClose: 152.55, // Official US 16:00 ET previous regular close
      change: 5.4,
      changePercent: 3.54,
      open: 157.035,
      high: 159.98,
      low: 155.57,
      volume: 42_000_000,
      updatedAt: 4900,
    };

    const reconciled = reconcileUsRegularMt5Quote(mt5Nvda, sinaNvda);
    assert.equal(reconciled.price, 157.98); // keeps live MT5 price
    assert.equal(reconciled.prevClose, 152.55); // uses official prevClose
    assert.ok(Math.abs(reconciled.change - (157.98 - 152.55)) < 1e-9);
    assert.ok(Math.abs(reconciled.changePercent - ((157.98 - 152.55) / 152.55) * 100) < 1e-9);
    assert.equal(reconciled.open, 157.035);
    assert.equal(reconciled.high, 159.98);
    assert.equal(reconciled.low, 155.57);
    assert.equal(reconciled.volume, 42_000_000);
    assert.equal(reconciled.extendedQuote, undefined);
  });

  it('uses official prevClose even at opening bell before official OHLC prints arrive', () => {
    const mt5Mstr: Quote = {
      id: '105.MSTR',
      symbol: 'MSTR',
      name: 'Strategy',
      price: 85.2,
      prevClose: 81.58,
      change: 3.62,
      changePercent: 4.44,
      open: 81.59,
      high: 87.72,
      low: 81.45,
      volume: 1200,
      updatedAt: 5000,
    };
    const sinaOpening: Quote = {
      id: '105.MSTR',
      symbol: 'MSTR',
      name: 'Strategy',
      price: 79.55,
      prevClose: 79.55,
      change: 0,
      changePercent: 0,
      open: 0,
      high: 0,
      low: 0,
      volume: 0,
      updatedAt: 4990,
    };

    const reconciled = reconcileUsRegularMt5Quote(mt5Mstr, sinaOpening);
    assert.equal(reconciled.price, 85.2);
    assert.equal(reconciled.prevClose, 79.55);
    assert.ok(Math.abs(reconciled.change - (85.2 - 79.55)) < 1e-9);
    assert.equal(reconciled.open, 85.2);
    assert.equal(reconciled.high, 85.2);
    assert.equal(reconciled.low, 85.2);
  });

  it('prevents contradictory prevClose === price with non-zero change from poisoning QuoteBasisStabilizer', () => {
    const stab = new QuoteBasisStabilizer();
    stab.stabilize(
      {
        id: '105.SOXX',
        symbol: 'SOXX',
        name: '半导体ETF',
        price: 141.89,
        prevClose: 137.91,
        change: 3.98,
        changePercent: 2.89,
        updatedAt: 100,
      },
      'eastmoney',
    );

    // Malformed tick where prevClose was defaulted to price while change is non-zero
    const poisoned = stab.stabilize(
      {
        id: '105.SOXX',
        symbol: 'SOXX',
        name: '半导体ETF',
        price: 142.31,
        prevClose: 142.31,
        change: 4.4,
        changePercent: 3.19,
        updatedAt: 200,
      },
      'eastmoney',
    );
    assert.equal(poisoned.prevClose, 137.91);
    assert.ok(Math.abs(poisoned.change - (142.31 - 137.91)) < 1e-9);

    // Subsequent failover to Tencent stays anchored to 137.91
    const failover = stab.stabilize(
      {
        id: '105.SOXX',
        symbol: 'SOXX',
        name: '半导体ETF',
        price: 142.11,
        prevClose: 137.91,
        change: 4.2,
        changePercent: 3.05,
        updatedAt: 300,
      },
      'tencent',
    );
    assert.equal(failover.prevClose, 137.91);
    assert.ok(Math.abs(failover.change - (142.11 - 137.91)) < 1e-9);
  });

  it('replaces cleared low=0 when merging a priceOnly tick after pre-open reset', () => {
    const cleared = clearUsQuoteForPreOpen({
      ...daily,
      id: '105.NVDA',
      price: 152.55,
      prevClose: 150.49,
    });
    const merged = mergeLiveQuote(cleared, {
      ...cleared,
      price: 157.04,
      priceOnly: true,
      updatedAt: 999,
    });
    assert.equal(merged.prevClose, 152.55);
    assert.equal(merged.high, 157.04);
    assert.equal(merged.low, 157.04);
    assert.ok(Math.abs(merged.change - (157.04 - 152.55)) < 1e-9);
  });

  it('maps MT5-style US symbols cleanly for Sina and Tencent official quote lookup', () => {
    assert.equal(secidToSinaUsSymbol('105.NVDA', 'US'), 'NVDA');
    assert.equal(secidToSinaUsSymbol('NVDA.NAS', 'US'), 'NVDA');
    assert.equal(secidToSinaUsSymbol('FCX.NYS', 'US'), 'FCX');
    assert.equal(secidToSinaUsSymbol('mt5:TSLA.NAS', 'US'), 'TSLA');
    assert.equal(secidToSinaUsSymbol('106.BRK_B', 'US'), 'BRK.B');

    assert.equal(secidToTencentCode('105.NVDA', 'US'), 'usNVDA');
    assert.equal(secidToTencentCode('NVDA.NAS', 'US'), 'usNVDA');
    assert.equal(secidToTencentCode('FCX.NYS', 'US'), 'usFCX');
    assert.equal(secidToTencentCode('mt5:TSLA.NAS', 'US'), 'usTSLA');
  });
});
