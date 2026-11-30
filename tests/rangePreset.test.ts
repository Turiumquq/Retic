import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { countBarsInRecentMonths } from '../src/shared/timeframeUtils.js';

const DAY = 86_400_000;

describe('countBarsInRecentMonths', () => {
  it('counts only bars inside the last N calendar months', () => {
    // Daily bars from 2026-01-01 to 2026-11-25
    const start = Date.UTC(2026, 0, 1);
    const end = Date.UTC(2026, 10, 25);
    const ts: number[] = [];
    for (let t = start; t <= end; t += DAY) ts.push(t);
    const res = countBarsInRecentMonths(ts, 1);
    // 2026-10-25 .. 2026-11-25 inclusive = 32 days
    assert.equal(res.bars, 32);
    assert.equal(res.covered, true);
  });

  it('skips gaps (weekends/nights) by using real timestamps', () => {
    // Hourly bars only on weekdays across ~2 months
    const end = Date.UTC(2026, 10, 25, 12);
    const ts: number[] = [];
    for (let t = end - 70 * DAY; t <= end; t += 3_600_000) {
      const d = new Date(t).getUTCDay();
      if (d !== 0 && d !== 6) ts.push(t);
    }
    const res = countBarsInRecentMonths(ts, 1);
    const cutoff = new Date(end);
    cutoff.setMonth(cutoff.getMonth() - 1);
    assert.equal(res.bars, ts.filter((t) => t >= cutoff.getTime()).length);
    assert.equal(res.covered, true);
  });

  it('reports not covered when loaded history is shorter than the span', () => {
    const end = Date.UTC(2026, 10, 25);
    const ts = Array.from({ length: 10 }, (_, i) => end - (9 - i) * DAY);
    const res = countBarsInRecentMonths(ts, 12);
    assert.equal(res.bars, 10);
    assert.equal(res.covered, false);
  });
});
