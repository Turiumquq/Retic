import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  instrumentToSinaQuoteCode,
  parseSinaForexDayKline,
  parseSinaQuotePayload,
  secidToSinaGlobalIndexCode,
} from '../electron/data/sina.js';
import type { Instrument } from '../src/shared/types.js';

const dxy = {
  id: '100.UDI',
  secid: '100.UDI',
  symbol: 'UDI',
  name: '美元指数',
  market: 'INDEX',
  source: 'eastmoney',
} as Instrument;

describe('Sina global index fallback (美元指数)', () => {
  it('maps 100.UDI to DINIW only', () => {
    assert.equal(secidToSinaGlobalIndexCode('100.UDI'), 'DINIW');
    assert.equal(secidToSinaGlobalIndexCode('100.HSI'), null);
    assert.equal(secidToSinaGlobalIndexCode('UDI'), null);
    assert.equal(instrumentToSinaQuoteCode(dxy), 'DINIW');
  });

  it('parses day kline in open,low,high,close order', () => {
    const text =
      '/*<script>location.href=\'//sina.com\';</script>*/\nvar("2026-12-07,104.9788,104.5627,105.0569,104.6505,|2026-12-08,104.6500,104.5968,104.7380,104.7196");';
    const bars = parseSinaForexDayKline(text);
    assert.equal(bars.length, 2);
    assert.deepEqual(bars[1], {
      timestamp: Date.parse('2026-12-08T00:00:00+08:00'),
      open: 104.65,
      high: 104.738,
      low: 104.5968,
      close: 104.7196,
      volume: 0,
    });
    assert.deepEqual(parseSinaForexDayKline('var(null);'), []);
  });

  it('parses DINIW quote', () => {
    const raw =
      'var hq_str_DINIW="13:56:11,104.7223,104.7223,104.6505,1776,104.6487,104.7727,104.5951,104.7223,美元指数,2026-12-08";';
    const q = parseSinaQuotePayload(raw, new Map([['DINIW', dxy]]))['100.UDI'];
    assert.ok(q);
    assert.equal(q.price, 104.7223);
    assert.equal(q.prevClose, 104.6505);
    assert.equal(q.open, 104.6487);
    assert.equal(q.high, 104.7727);
    assert.equal(q.low, 104.5951);
    assert.ok(Math.abs(q.changePercent - 0.0686) < 0.001);
  });
});
