import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from '../src/shared/types.js';
import { parseEastmoneyTimestamp } from '../electron/data/eastmoney.js';
import { parseSinaUsDailyRow } from '../electron/data/sina.js';
import {
  fillUsTurnover,
  UsDailyTurnoverCache,
  usTurnoverPeriodKey,
} from '../electron/data/usTurnover.js';

const ts = (d: string) => parseEastmoneyTimestamp(d);
const bar = (d: string, turnover?: number): Candle => ({
  timestamp: ts(d),
  open: 1,
  high: 1,
  low: 1,
  close: 1,
  volume: 1,
  ...(turnover !== undefined ? { turnover } : {}),
});

// 2026-11-30 (Mon) .. 2026-12-08 (Tue)
const daily = new Map<number, number>([
  [ts('2026-11-27'), 5],
  [ts('2026-11-30'), 10],
  [ts('2026-12-01'), 20],
  [ts('2026-12-04'), 30],
  [ts('2026-12-07'), 40],
  [ts('2026-12-08'), 50],
]);

describe('US turnover fill', () => {
  it('keys weeks by Monday and months by yyyy-mm', () => {
    assert.equal(usTurnoverPeriodKey(ts('2026-12-04'), '1w'), '2026-11-30');
    assert.equal(usTurnoverPeriodKey(ts('2026-11-30'), '1w'), '2026-11-30');
    assert.equal(usTurnoverPeriodKey(ts('2026-12-06'), '1w'), '2026-11-30');
    assert.equal(usTurnoverPeriodKey(ts('2026-12-08'), '1M'), '2026-12');
  });

  it('fills daily bars by date and leaves real turnover alone', () => {
    const out = fillUsTurnover([bar('2026-12-07'), bar('2026-12-08', 99), bar('2026-12-09')], '1d', daily);
    assert.deepEqual(out.map((b) => b.turnover), [40, 99, undefined]);
  });

  it('sums weekly and monthly bars stamped on the period end', () => {
    const weeks = fillUsTurnover([bar('2026-11-27'), bar('2026-12-04'), bar('2026-12-08')], '1w', daily);
    assert.deepEqual(weeks.map((b) => b.turnover), [5, 60, 90]);
    const months = fillUsTurnover([bar('2026-11-30'), bar('2026-12-08')], '1M', daily);
    assert.deepEqual(months.map((b) => b.turnover), [15, 140]);
  });

  it('ignores intraday timeframes', () => {
    const bars = [bar('2026-12-07')];
    assert.equal(fillUsTurnover(bars, '5m', daily), bars);
  });

  it('parses Sina daily turnover', () => {
    const c = parseSinaUsDailyRow({ d: '2026-12-07', o: '1', h: '2', l: '1', c: '2', v: '10', a: '43092400000' });
    assert.equal(c?.turnover, 43092400000);
  });

  it('fetches in the background and reports the first load once', async () => {
    let calls = 0;
    const cache = new UsDailyTurnoverCache(async () => {
      calls += 1;
      return daily;
    });
    let loaded = 0;
    const first = cache.fill('NVDA', '1d', [bar('2026-12-07')], () => (loaded += 1));
    assert.equal(first[0].turnover, undefined);
    cache.fill('NVDA', '1d', [bar('2026-12-07')], () => (loaded += 1));
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(calls, 1);
    assert.equal(loaded, 2);
    const second = cache.fill('NVDA', '1d', [bar('2026-12-07')], () => (loaded += 1));
    assert.equal(second[0].turnover, 40);
    assert.equal(loaded, 2);
  });
});
