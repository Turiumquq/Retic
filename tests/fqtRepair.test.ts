import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from '../src/shared/types.js';
import { emCircuitKeyForUrl } from '../electron/data/eastmoney.js';
import {
  hfqFactorFromDaily,
  repairTencentHfqTail,
  scaleCandlesByFactor,
} from '../electron/data/tencent.js';

const bar = (timestamp: number, close: number, volume = 100): Candle => ({
  timestamp,
  open: close,
  high: close * 1.01,
  low: close * 0.99,
  close,
  volume,
});

describe('repairTencentHfqTail', () => {
  // 宁德时代 2026-11-30: Tencent hfq tail came back unadjusted (218.8 after 428.5).
  const raw = [bar(1, 204.22), bar(2, 215.89), bar(3, 218.8)];

  it('rebuilds an unadjusted tail bar with the previous bar factor', () => {
    const hfq = [bar(1, 407.528), bar(2, 428.534), bar(3, 218.8, 777)];
    const out = repairTencentHfqTail(hfq, raw);
    const factor = 428.534 / 215.89;
    assert.ok(Math.abs(out[2].close - 218.8 * factor) < 0.01);
    assert.ok(out[2].low < out[2].close && out[2].high > out[2].close);
    assert.equal(out[2].volume, 777);
    assert.deepEqual(out.slice(0, 2), hfq.slice(0, 2));
  });

  it('fixes a tail bar priced with a stale factor', () => {
    // 贵州茅台: 10089 → 9370 (−7%) while the raw close barely moved.
    const rawMt = [bar(1, 1469), bar(2, 1472.36), bar(3, 1465.5)];
    const hfq = [bar(1, 10070.505), bar(2, 10089.415), bar(3, 9370.62)];
    const out = repairTencentHfqTail(hfq, rawMt);
    assert.ok(Math.abs(out[2].close - 10042.4) < 0.5);
  });

  it('leaves a consistent tail alone', () => {
    const hfq = [bar(1, 407.528), bar(2, 428.534), bar(3, 434.31)];
    assert.equal(repairTencentHfqTail(hfq, raw), hfq);
  });

  it('leaves the series alone when timestamps do not line up', () => {
    const hfq = [bar(10, 407.528), bar(11, 428.534), bar(12, 218.8)];
    assert.equal(repairTencentHfqTail(hfq, raw), hfq);
  });
});

describe('hfqFactorFromDaily', () => {
  it('uses the last completed bar, not the possibly broken tail', () => {
    const raw = [bar(1, 204.22), bar(2, 215.89), bar(3, 218.8)];
    const hfq = [bar(1, 407.528), bar(2, 428.534), bar(3, 218.8)];
    assert.equal(hfqFactorFromDaily(hfq, raw), 428.534 / 215.89);
  });

  it('returns null without overlapping bars', () => {
    assert.equal(hfqFactorFromDaily([bar(1, 10)], [bar(2, 5)]), null);
  });

  it('scales every price field', () => {
    const [c] = scaleCandlesByFactor([bar(1, 100, 9)], 2);
    assert.equal(c.close, 200);
    assert.equal(c.volume, 9);
  });
});

describe('emCircuitKeyForUrl', () => {
  it('keeps K-line history and quotes on separate breakers', () => {
    assert.equal(emCircuitKeyForUrl('https://push2his.eastmoney.com/api/qt/stock/kline/get'), 'push2his');
    assert.equal(emCircuitKeyForUrl('https://push2.eastmoney.com/api/qt/ulist.np/get'), 'push2');
    assert.equal(emCircuitKeyForUrl('https://82.push2.eastmoney.com/api/qt/stock/sse'), 'push2');
    assert.equal(emCircuitKeyForUrl('https://searchapi.eastmoney.com/api/suggest/get'), null);
  });
});
