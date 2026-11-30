import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeDayRangeBar } from '../src/renderer/utils/watchlistUtils.js';

describe('computeDayRangeBar', () => {
  it('centres on the previous close with a symmetric scale', () => {
    // 昨收 54.77, low 52.25, high 55.22, price 52.60 (the INTC screenshot)
    const r = computeDayRangeBar(54.77, 52.25, 55.22, 52.6);
    assert.equal(r.lowPos, 0); // the bigger excursion (down 2.52) reaches the left edge
    assert.ok(r.highPos > 50 && r.highPos < 60); // up 0.45 → ~58.9
    assert.ok(r.pricePos < 50 && r.pricePos > r.lowPos);
  });

  it('keeps a gap-up day entirely on the right', () => {
    const r = computeDayRangeBar(100, 102, 110, 108);
    assert.ok(r.lowPos > 50);
    assert.equal(r.highPos, 100);
    assert.ok(r.pricePos > 50);
  });

  it('degrades to the centre without a usable reference', () => {
    assert.deepEqual(computeDayRangeBar(0, 1, 2, 1.5), { lowPos: 50, highPos: 50, pricePos: 50 });
    assert.deepEqual(computeDayRangeBar(10, 10, 10, 10), { lowPos: 50, highPos: 50, pricePos: 50 });
  });
});
