import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mergeLiveQuote } from '../src/shared/quoteUtils.js';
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
