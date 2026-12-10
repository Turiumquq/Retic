import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  UsExchangeVolume,
  detectCloseStamped,
  pickExchangeVolumeStep,
} from '../electron/data/usExchangeVolume';
import type { Candle, Instrument } from '../src/shared/types';

// 2026-12-08 (Tue) 09:30 ET = 14:30 UTC
const RTH_OPEN = Date.UTC(2026, 11, 8, 14, 30);
const MIN = 60_000;
const nvda = { id: '105.NVDA', symbol: 'NVDA', name: 'NVIDIA', market: 'US', source: 'eastmoney', secid: '105.NVDA' } as Instrument;
const bar = (ts: number, volume: number): Candle => ({ timestamp: ts, open: 1, high: 1, low: 1, close: 1, volume });

describe('UsExchangeVolume', () => {
  it('picks an exchange step that tiles the MT5 bar', () => {
    assert.equal(pickExchangeVolumeStep('1m'), 1);
    assert.equal(pickExchangeVolumeStep('15m'), 15);
    assert.equal(pickExchangeVolumeStep('1h'), 30);
    assert.equal(pickExchangeVolumeStep('4h'), 30);
    assert.equal(pickExchangeVolumeStep('1d'), null);
  });

  it('detects close-stamped and open-stamped batches', () => {
    assert.equal(detectCloseStamped([bar(RTH_OPEN + 5 * MIN, 1), bar(RTH_OPEN + 390 * MIN, 1)]), true);
    assert.equal(detectCloseStamped([bar(RTH_OPEN, 1), bar(RTH_OPEN + 5 * MIN, 1)]), false);
    assert.equal(detectCloseStamped([bar(RTH_OPEN + 60 * MIN, 1)]), null);
  });

  it('replaces MT5 tick volume with exchange volume and zeroes pre-market bars', async () => {
    // Close-stamped exchange 5m bars: 09:35 → 1000, 09:40 → 2000, ..., 16:00 closes the day.
    const exchange = [bar(RTH_OPEN + 5 * MIN, 1000), bar(RTH_OPEN + 10 * MIN, 2000), bar(RTH_OPEN + 390 * MIN, 9)];
    const vol = new UsExchangeVolume(async () => exchange);
    assert.equal(vol.applies(nvda, '5m'), true);
    const mt5 = [bar(RTH_OPEN - 5 * MIN, 77), bar(RTH_OPEN, 55), bar(RTH_OPEN + 5 * MIN, 66)];
    const out = await vol.overlayBars(nvda, '5m', mt5, Date.UTC(2026, 11, 9));
    assert.deepEqual(out.map((b) => b.volume), [0, 1000, 2000]);
  });

  it('sums 30m exchange bars into an hourly MT5 bar', async () => {
    const exchange = [bar(RTH_OPEN + 30 * MIN, 300), bar(RTH_OPEN + 60 * MIN, 400), bar(RTH_OPEN + 90 * MIN, 500), bar(RTH_OPEN + 390 * MIN, 1)];
    const vol = new UsExchangeVolume(async () => exchange);
    // MT5 hourly bars open on the hour: 09:00 holds 09:30–10:00, 10:00 holds 10:00–11:00.
    const mt5 = [bar(RTH_OPEN - 30 * MIN, 5), bar(RTH_OPEN + 30 * MIN, 5)];
    const out = await vol.overlayBars(nvda, '1h', mt5, Date.UTC(2026, 11, 9));
    assert.deepEqual(out.map((b) => b.volume), [300, 900]);
  });

  it('carries exchange turnover, and none when a bar is only partly covered', async () => {
    const withAmt = (ts: number, volume: number, turnover?: number): Candle => ({ ...bar(ts, volume), turnover });
    // Close-stamped 30m bars: 09:30–10:00 has turnover, 10:00–10:30 does not.
    const exchange = [
      withAmt(RTH_OPEN + 30 * MIN, 300, 30_000),
      withAmt(RTH_OPEN + 60 * MIN, 400, 40_000),
      withAmt(RTH_OPEN + 90 * MIN, 500),
      withAmt(RTH_OPEN + 390 * MIN, 1, 100),
    ];
    const vol = new UsExchangeVolume(async () => exchange);
    const mt5 = [
      { ...bar(RTH_OPEN - 60 * MIN, 5), turnover: 999 },
      bar(RTH_OPEN - 30 * MIN, 5),
      bar(RTH_OPEN + 30 * MIN, 5),
    ];
    const out = await vol.overlayBars(nvda, '1h', mt5, Date.UTC(2026, 11, 9));
    // 08:30 has no exchange coverage, 09:00 holds 09:30–10:00, 10:00 misses 10:30–11:00's amount.
    assert.deepEqual(out.map((b) => b.turnover), [undefined, 30_000, undefined]);
  });

  it('covers MT5 US stock symbols but not index CFDs or daily bars', () => {
    const vol = new UsExchangeVolume(async () => []);
    assert.equal(vol.applies({ ...nvda, id: 'mt5:NVDA.NAS', source: 'mt5' } as Instrument, '5m'), true);
    assert.equal(vol.applies({ ...nvda, id: 'mt5:US500', market: 'INDEX', symbol: 'US500', source: 'mt5' } as Instrument, '5m'), false);
    assert.equal(vol.applies(nvda, '1d'), false);
  });
});
