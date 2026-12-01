import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mergeLiveQuote, QuoteBasisStabilizer } from '../src/shared/quoteUtils.js';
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
});
