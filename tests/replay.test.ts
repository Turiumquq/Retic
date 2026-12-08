import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_SIM,
  replayIndexAtAnchor,
  replayIndexAtOrAfter,
  simFlatten,
  simOrder,
  simStats,
  simUnrealized,
} from '../src/renderer/utils/replay.js';

const H = 3_600_000;
const D = 24 * H;

test('switching timeframe keeps the replay at the same moment', () => {
  // Daily bar of day 2 is current: anchor = its close.
  const anchor = 2 * D + D;
  const hourly = Array.from({ length: 24 * 5 }, (_, i) => ({ timestamp: i * H }));
  // Every hourly bar up to the end of day 2 is shown.
  assert.equal(replayIndexAtAnchor(hourly, anchor, '1h'), 24 * 3 - 1);
  // From 1h at 10:00 on day 3 back to daily: day 3 is still forming.
  const daily = Array.from({ length: 10 }, (_, i) => ({ timestamp: i * D }));
  assert.equal(replayIndexAtAnchor(daily, 3 * D + 11 * H, '1d'), 2);
  assert.equal(replayIndexAtAnchor(daily, 0, '1d'), -1);
});

test('a weekly bar is finished once its Friday daily bar has closed', () => {
  // Weeks stamped on Sundays (day 0, 7, 14); trading days Mon–Fri = days 1–5.
  const weekly = [0, 7, 14].map((d) => ({ timestamp: d * D }));
  const fridayClose = 5 * D + D;
  const thursdayClose = 4 * D + D;
  assert.equal(replayIndexAtAnchor(weekly, fridayClose, '1w'), 0);
  assert.equal(replayIndexAtAnchor(weekly, thursdayClose, '1w'), -1);
});

test('date start finds the first bar on or after the date', () => {
  const daily = [0, 1, 2, 5, 6].map((d) => ({ timestamp: d * D }));
  assert.equal(replayIndexAtOrAfter(daily, 3 * D), 3);
  assert.equal(replayIndexAtOrAfter(daily, 0), 0);
  assert.equal(replayIndexAtOrAfter(daily, 9 * D), -1);
});

test('net position: add, partial close, reverse, flatten', () => {
  let s = simOrder(EMPTY_SIM, 'buy', 1, 100, 1);
  s = simOrder(s, 'buy', 1, 110, 2);
  assert.equal(s.qty, 2);
  assert.equal(s.avgPrice, 105);
  assert.equal(simUnrealized(s, 120), 30);
  s = simOrder(s, 'sell', 1, 120, 3);
  assert.equal(s.fills[2].realized, 15);
  assert.equal(s.qty, 1);
  s = simOrder(s, 'sell', 3, 100, 4); // close 1 long (-5), open 2 short @100
  assert.equal(s.fills[3].realized, -5);
  assert.equal(s.qty, -2);
  assert.equal(s.avgPrice, 100);
  s = simFlatten(s, 90, 5);
  assert.equal(s.qty, 0);
  assert.equal(s.fills[4].realized, 20);
  assert.equal(s.realized, 30);
});

test('stats: win rate, total and max drawdown', () => {
  let s = simOrder(EMPTY_SIM, 'buy', 1, 100, 1);
  s = simOrder(s, 'sell', 1, 90, 2);
  s = simOrder(s, 'buy', 1, 90, 3);
  s = simOrder(s, 'sell', 1, 120, 4);
  const st = simStats(s, [0, -5, -10, -10, 5, 20], 120);
  assert.equal(st.fills, 4);
  assert.equal(st.closes, 2);
  assert.equal(st.winRate, 0.5);
  assert.equal(st.total, 20);
  assert.equal(st.maxDrawdown, 10);
});
