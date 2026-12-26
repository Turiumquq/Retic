import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  closedBarsOf,
  createAlert,
  defaultPriceTrigger,
  alertStatus,
  describeAlert,
  describeAlertCondition,
  evaluateCloseAlert,
  evaluateQuoteAlert,
  isAlertLive,
  normalizeAlert,
  reviseAlert,
} from '../src/shared/alertEngine.js';
import type { AlertCondition, Instrument, PriceAlert } from '../src/shared/types.js';

const inst = { id: 'X', symbol: 'X', name: 'X', market: 'US', source: 'eastmoney' } as Instrument;

function make(condition: AlertCondition, frequency: 'once' | 'every' = 'once', cooldownMs = 60_000): PriceAlert {
  return createAlert('a1', { instrument: inst, condition, frequency, cooldownMs }, 0);
}

test('migrates legacy price alerts to reach conditions', () => {
  const up = normalizeAlert({ id: 'a', instrument: inst, price: 10, direction: 'up', createdAt: 1 });
  assert.deepEqual(up?.condition, { kind: 'price', trigger: 'gte', price: 10 });
  assert.equal(up?.frequency, 'once');
  const down = normalizeAlert({ id: 'b', instrument: inst, price: 10, direction: 'down', createdAt: 1, triggeredAt: 5 });
  assert.deepEqual(down?.condition, { kind: 'price', trigger: 'lte', price: 10 });
  assert.equal(down?.triggeredAt, 5);
  assert.equal(down && isAlertLive(down), false);
  assert.equal(normalizeAlert({ id: 'c', instrument: inst, price: -1 }), null);
  assert.equal(normalizeAlert({ id: 'd', instrument: inst, condition: { kind: 'close', price: 1, timeframe: 'bad' } }), null);
});

test('crossing needs the previous quote on the other side', () => {
  const a = make({ kind: 'price', trigger: 'crossUp', price: 100 });
  assert.equal(evaluateQuoteAlert(a, undefined, { price: 101 }, 1).fire, false);
  assert.equal(evaluateQuoteAlert(a, 101, { price: 102 }, 1).fire, false);
  assert.equal(evaluateQuoteAlert(a, 101, { price: 99 }, 1).fire, false);
  const r = evaluateQuoteAlert(a, 99, { price: 100 }, 1);
  assert.equal(r.fire, true);
  assert.equal(r.next.triggeredAt, 1);
  assert.equal(evaluateQuoteAlert(r.next, 99, { price: 101 }, 2).fire, false);

  const either = make({ kind: 'price', trigger: 'cross', price: 100 });
  assert.equal(evaluateQuoteAlert(either, 101, { price: 99 }, 1).fire, true);
  const down = make({ kind: 'price', trigger: 'crossDown', price: 100 });
  assert.equal(evaluateQuoteAlert(down, 99, { price: 101 }, 1).fire, false);
  assert.equal(evaluateQuoteAlert(down, 101, { price: 100 }, 1).fire, true);
});

test('reach fires immediately when already satisfied', () => {
  const a = make({ kind: 'price', trigger: 'gte', price: 100 });
  assert.equal(evaluateQuoteAlert(a, undefined, { price: 105 }, 1).fire, true);
  const b = make({ kind: 'price', trigger: 'lte', price: 100 });
  assert.equal(evaluateQuoteAlert(b, undefined, { price: 105 }, 1).fire, false);
});

test('repeating level alerts re-arm only after the condition stops holding', () => {
  let a = make({ kind: 'price', trigger: 'gte', price: 100 }, 'every', 1000);
  let r = evaluateQuoteAlert(a, undefined, { price: 101 }, 0);
  assert.equal(r.fire, true);
  assert.equal(isAlertLive(r.next), true);
  a = r.next;
  r = evaluateQuoteAlert(a, 101, { price: 102 }, 5000);
  assert.equal(r.fire, false, 'still above: no repeat');
  a = evaluateQuoteAlert(r.next, 102, { price: 99 }, 6000).next;
  r = evaluateQuoteAlert(a, 99, { price: 101 }, 7000);
  assert.equal(r.fire, true, 'back above after dipping: fires again');
});

test('repeating crossings respect the cooldown', () => {
  let a = make({ kind: 'price', trigger: 'cross', price: 100 }, 'every', 10_000);
  let r = evaluateQuoteAlert(a, 99, { price: 101 }, 0);
  assert.equal(r.fire, true);
  a = r.next;
  assert.equal(evaluateQuoteAlert(a, 101, { price: 99 }, 5_000).fire, false);
  assert.equal(evaluateQuoteAlert(a, 101, { price: 99 }, 10_000).fire, true);
});

test('change alerts use the quote change percent', () => {
  const up = make({ kind: 'change', trigger: 'up', percent: 5 });
  assert.equal(evaluateQuoteAlert(up, undefined, { price: 1, changePercent: 4.9 }, 1).fire, false);
  assert.equal(evaluateQuoteAlert(up, undefined, { price: 1, changePercent: 5 }, 1).fire, true);
  const down = make({ kind: 'change', trigger: 'down', percent: 3 });
  assert.equal(evaluateQuoteAlert(down, undefined, { price: 1, changePercent: 3 }, 1).fire, false);
  assert.equal(evaluateQuoteAlert(down, undefined, { price: 1, changePercent: -3.2 }, 1).fire, true);
  const either = make({ kind: 'change', trigger: 'either', percent: 2 });
  assert.equal(evaluateQuoteAlert(either, undefined, { price: 1, changePercent: -2 }, 1).fire, true);
  assert.equal(evaluateQuoteAlert(either, undefined, { price: 1 }, 1).fire, false);
});

test('close alerts judge each closed bar once and skip the bar at creation', () => {
  let a = make({ kind: 'close', trigger: 'above', price: 100, timeframe: '1h' });
  let r = evaluateCloseAlert(a, [{ timestamp: 1, close: 99 }, { timestamp: 2, close: 101 }], 0);
  assert.equal(r.fire, false, 'first look only records the bar');
  assert.equal(r.next.lastBarTime, 2);
  a = r.next;
  r = evaluateCloseAlert(a, [{ timestamp: 2, close: 101 }, { timestamp: 3, close: 102 }], 0);
  assert.equal(r.fire, false, 'already above: not a new break');
  a = r.next;
  r = evaluateCloseAlert(a, [{ timestamp: 3, close: 99 }, { timestamp: 4, close: 100.5 }], 0);
  assert.equal(r.fire, true);
  assert.equal(evaluateCloseAlert(r.next, [{ timestamp: 3, close: 99 }, { timestamp: 4, close: 100.5 }], 0).fire, false);

  const below = { ...make({ kind: 'close', trigger: 'below', price: 100, timeframe: '1d' }), lastBarTime: 1 };
  assert.equal(evaluateCloseAlert(below, [{ timestamp: 1, close: 100 }, { timestamp: 2, close: 99 }], 0).fire, true);
});

test('closedBarsOf drops the forming bar', () => {
  const h = 3_600_000;
  const bars = [{ timestamp: 0, close: 1 }, { timestamp: h, close: 2 }, { timestamp: 2 * h, close: 3 }];
  assert.deepEqual(closedBarsOf(bars, '1h', 2 * h + 10).map((b) => b.close), [1, 2]);
  assert.deepEqual(closedBarsOf(bars, '1h', 3 * h).map((b) => b.close), [1, 2, 3]);
});

test('closedBarsOf uses real period ends and market hours', () => {
  const cn = { market: 'CN_A', symbol: '600519', secid: '1.600519' } as const;
  const crypto = { market: 'CRYPTO', symbol: 'BTCUSDT' } as const;
  const at = (iso: string) => Date.parse(iso);
  // A 股日线, stamped 2025-01-08 00:00 CST: still forming at 14:00, closed at 15:05.
  const day = [{ timestamp: at('2025-01-06T16:00:00Z'), close: 1 }, { timestamp: at('2025-01-07T16:00:00Z'), close: 2 }];
  assert.deepEqual(closedBarsOf(day, '1d', at('2025-01-08T06:00:00Z'), cn).map((b) => b.close), [1]);
  assert.deepEqual(closedBarsOf(day, '1d', at('2025-01-08T07:05:00Z'), cn).map((b) => b.close), [1, 2]);
  // A 股 2025-01 月线: open on Friday 01-31 noon, closed after that day's close.
  const jan = [{ timestamp: at('2024-11-30T16:00:00Z'), close: 1 }, { timestamp: at('2024-12-31T16:00:00Z'), close: 2 }];
  assert.deepEqual(closedBarsOf(jan, '1M', at('2025-01-31T04:00:00Z'), cn).map((b) => b.close), [1]);
  assert.deepEqual(closedBarsOf(jan, '1M', at('2025-01-31T07:30:00Z'), cn).map((b) => b.close), [1, 2]);
  // 2025-02 月线 (28 days) is closed by 03-01, not left open until 03-03.
  const feb = [{ timestamp: at('2024-12-31T16:00:00Z'), close: 1 }, { timestamp: at('2025-01-31T16:00:00Z'), close: 2 }];
  assert.deepEqual(closedBarsOf(feb, '1M', at('2025-03-01T04:00:00Z'), cn).map((b) => b.close), [1, 2]);
  // Crypto trades around the clock: a month closes only at its UTC end.
  const cm = [{ timestamp: at('2024-12-01T00:00:00Z'), close: 1 }, { timestamp: at('2025-01-01T00:00:00Z'), close: 2 }];
  assert.deepEqual(closedBarsOf(cm, '1M', at('2025-01-31T12:00:00Z'), crypto).map((b) => b.close), [1]);
  assert.deepEqual(closedBarsOf(cm, '1M', at('2025-02-01T00:00:00Z'), crypto).map((b) => b.close), [1, 2]);
});

test('editing clears runtime state', () => {
  const a: PriceAlert = { ...make({ kind: 'price', trigger: 'gte', price: 1 }), triggeredAt: 5, lastTriggeredAt: 5, armed: false };
  const b = reviseAlert(a, { condition: { kind: 'price', trigger: 'gte', price: 2 } });
  assert.equal(b.triggeredAt, undefined);
  assert.equal(b.armed, undefined);
  assert.equal(isAlertLive(b), true);
});

test('describe and default trigger', () => {
  assert.equal(describeAlertCondition({ kind: 'price', trigger: 'crossUp', price: 1.5 }, 2), '向上穿越 1.50');
  assert.equal(describeAlertCondition({ kind: 'change', trigger: 'either', percent: 5 }, 2), '涨跌幅达到 5%');
  assert.equal(describeAlertCondition({ kind: 'close', trigger: 'below', price: 3, timeframe: '1d' }, 1), '1D 收盘跌破 3.0');
  assert.equal(defaultPriceTrigger(110, 100), 'crossUp');
  assert.equal(defaultPriceTrigger(90, 100), 'crossDown');
  assert.equal(defaultPriceTrigger(90, undefined), 'cross');
});

test('extra conditions gate firing and are re-checked on the next quote', () => {
  const a = createAlert(
    'f',
    {
      instrument: inst,
      condition: { kind: 'price', trigger: 'gte', price: 10 },
      frequency: 'once',
      cooldownMs: 0,
      filters: [{ kind: 'change', trigger: 'up', percent: 3 }],
    },
    0,
  );
  const r1 = evaluateQuoteAlert(a, undefined, { price: 11, changePercent: 1 }, 1);
  assert.equal(r1.fire, false);
  const r2 = evaluateQuoteAlert(r1.next, 11, { price: 11, changePercent: 4 }, 2);
  assert.equal(r2.fire, true);
  const cross = createAlert(
    'g',
    {
      instrument: inst,
      condition: { kind: 'price', trigger: 'crossUp', price: 10 },
      frequency: 'once',
      cooldownMs: 0,
      filters: [{ kind: 'price', trigger: 'lte', price: 10.5 }],
    },
    0,
  );
  assert.equal(evaluateQuoteAlert(cross, 9, { price: 11 }, 1).fire, false);
  assert.equal(evaluateQuoteAlert(cross, 9, { price: 10.2 }, 1).fire, true);
});

test('expired alerts stop firing and report their status', () => {
  const a = createAlert(
    'e',
    { instrument: inst, condition: { kind: 'price', trigger: 'gte', price: 10 }, frequency: 'every', cooldownMs: 0, expiresAt: 100 },
    0,
  );
  assert.equal(alertStatus(a, 50), 'live');
  assert.equal(alertStatus(a, 100), 'expired');
  assert.equal(evaluateQuoteAlert(a, undefined, { price: 11 }, 150).fire, false);
  const done = { ...a, frequency: 'once' as const, triggeredAt: 10 };
  assert.equal(alertStatus(done, 150), 'triggered');
});

test('optional fields survive persistence and drag edits; full edits replace them', () => {
  const a = createAlert(
    'o',
    {
      instrument: inst,
      condition: { kind: 'price', trigger: 'cross', price: 10 },
      frequency: 'once',
      cooldownMs: 0,
      filters: [{ kind: 'price', trigger: 'gte', price: 9 }],
      expiresAt: 500,
      message: ' 突破 ',
      notify: { toast: true, system: false, sound: false },
    },
    0,
  );
  assert.equal(a.message, '突破');
  const restored = normalizeAlert(JSON.parse(JSON.stringify(a)));
  assert.deepEqual(JSON.parse(JSON.stringify(restored)), { ...JSON.parse(JSON.stringify(a)), cooldownMs: restored?.cooldownMs });
  const dragged = reviseAlert(a, { condition: { kind: 'price', trigger: 'cross', price: 12 } });
  assert.deepEqual(dragged.filters, a.filters);
  assert.equal(dragged.message, '突破');
  const edited = reviseAlert(a, { frequency: 'once', condition: a.condition, cooldownMs: 0 });
  assert.equal(edited.filters, undefined);
  assert.equal(edited.message, undefined);
  assert.equal(describeAlert(a, 2), '任一方向穿越 10.00 且 价格大于等于 9.00');
});

// ---------------------------------------------------------------------------
// Indicator / script-signal alerts

import { evaluateBarAlert, indicatorRefKey, type BarFrame } from '../src/shared/alertEngine.js';
import { describeBarTrigger } from '../src/renderer/utils/alertToast.js';

const kdj = {
  source: 'builtin' as const,
  name: 'KDJ',
  calcParams: [9, 3, 3],
  lineTitles: { k: 'K', d: 'D', j: 'J' },
};

function frame(left: Array<number | null>, right: Array<number | null>, extra: Partial<BarFrame> = {}): BarFrame {
  const n = left.length;
  return {
    times: Array.from({ length: n }, (_, i) => (i + 1) * 1000),
    high: Array.from({ length: n }, () => 110),
    low: Array.from({ length: n }, () => 90),
    close: Array.from({ length: n }, () => 100),
    left,
    right,
    ...extra,
  };
}

test('indicator conditions persist and read as one line of text', () => {
  const cond: AlertCondition = {
    kind: 'indicator',
    timeframe: '15m',
    indicator: kdj,
    left: { type: 'line', line: 'j' },
    op: 'crossUp',
    right: { type: 'value', value: 100 },
    confirm: 'close',
  };
  const a = normalizeAlert(JSON.parse(JSON.stringify(make(cond))));
  assert.deepEqual(a?.condition, cond);
  assert.equal(describeAlertCondition(cond, 2), '15m KDJ(9,3,3) J 上穿 100');
  assert.equal(describeAlertCondition(cond, 2, false), 'KDJ(9,3,3) J 上穿 100');
  const kd: AlertCondition = { ...cond, left: { type: 'line', line: 'k' }, right: { type: 'line', line: 'd' } };
  assert.equal(describeAlertCondition(kd, 2, false), 'KDJ(9,3,3) K 上穿 D');
  const ema: AlertCondition = {
    ...cond,
    indicator: { source: 'builtin', name: 'EMA', calcParams: [20], lineTitles: { ema1: 'EMA20' } },
    left: { type: 'price' },
    op: 'touch',
    right: { type: 'line', line: 'ema1' },
  };
  assert.equal(describeAlertCondition(ema, 2, false), '价格触碰 EMA20');
  // No line on either side, or a bad op, is not an indicator alert.
  assert.equal(normalizeAlert({ id: 'x', instrument: inst, condition: { ...cond, left: { type: 'price' }, right: { type: 'value', value: 1 } } }), null);
  assert.equal(normalizeAlert({ id: 'y', instrument: inst, condition: { ...cond, op: 'nope' } }), null);
});

test('script signal conditions persist with the script name for text', () => {
  const cond: AlertCondition = {
    kind: 'signal',
    timeframe: '1h',
    scriptId: 's1',
    scriptTitle: 'EMA双均线',
    signal: '买',
    confirm: 'live',
  };
  const a = normalizeAlert(JSON.parse(JSON.stringify(make(cond))));
  assert.deepEqual(a?.condition, cond);
  assert.equal(describeAlertCondition(cond, 2, false), 'EMA双均线：买');
});

test('close-confirm crossing records the first bar, then fires once per new bar', () => {
  const a = make({
    kind: 'indicator',
    timeframe: '15m',
    indicator: kdj,
    left: { type: 'line', line: 'j' },
    op: 'crossUp',
    right: { type: 'value', value: 100 },
    confirm: 'close',
  }, 'every', 0);
  const f1 = frame([90, 95], [100, 100]);
  const r1 = evaluateBarAlert(a, f1, 1);
  assert.equal(r1.fire, false);
  assert.equal(r1.next.lastBarTime, 2000);
  const f2 = frame([90, 95, 101], [100, 100, 100]);
  const r2 = evaluateBarAlert(r1.next, f2, 2);
  assert.equal(r2.fire, true);
  assert.equal(r2.next.lastBarTime, 3000);
  // Same bar again: judged already.
  assert.equal(evaluateBarAlert(r2.next, f2, 3).fire, false);
});

test('line-vs-line crossing, touch and levels', () => {
  const base = {
    kind: 'indicator' as const,
    timeframe: '1h' as const,
    indicator: kdj,
    confirm: 'live' as const,
  };
  const cross = make({ ...base, left: { type: 'line', line: 'k' }, op: 'crossUp', right: { type: 'line', line: 'd' } });
  assert.equal(evaluateBarAlert(cross, frame([20, 24], [22, 22]), 1).fire, true);
  assert.equal(evaluateBarAlert(cross, frame([20, 21], [22, 22]), 1).fire, false);

  const touch = make({ ...base, left: { type: 'price' }, op: 'touch', right: { type: 'line', line: 'ema1' } });
  assert.equal(evaluateBarAlert(touch, frame([100, 100], [80, 95]), 1).fire, true);
  assert.equal(evaluateBarAlert(touch, frame([100, 100], [80, 120]), 1).fire, false);

  // Live alerts fire at most once per bar.
  const gt = make({ ...base, left: { type: 'line', line: 'j' }, op: 'gt', right: { type: 'value', value: 100 } }, 'every', 0);
  const r = evaluateBarAlert(gt, frame([90, 105], [100, 100]), 1);
  assert.equal(r.fire, true);
  assert.equal(r.next.firedBarTime, 2000);
  assert.equal(evaluateBarAlert({ ...r.next, armed: undefined }, frame([90, 106], [100, 100]), 2).fire, false);
});

test('a live alert judges a bar it was watching once more after the bar ended', () => {
  const touch = make(
    {
      kind: 'indicator',
      timeframe: '1h',
      indicator: kdj,
      confirm: 'live',
      left: { type: 'price' },
      op: 'touch',
      right: { type: 'line', line: 'ema1' },
    },
    'every',
    0,
  );
  // Not touching the forming bar (2000) so far.
  const watching = evaluateBarAlert(touch, frame([100, 100], [80, 120]), 1, undefined, true);
  assert.equal(watching.fire, false);
  assert.equal(watching.next.lastBarTime, 2000);

  // It touched in its last moments; the next bar (3000) does not.
  const ended = frame([100, 100, 100], [80, 95, 120]);
  assert.equal(evaluateBarAlert(watching.next, ended, 2).fire, false); // a push: final values not in yet
  const late = evaluateBarAlert(watching.next, ended, 2, undefined, true);
  assert.equal(late.fire, true);
  assert.equal(late.bar, 1);
  assert.equal(late.next.firedBarTime, 2000);
  assert.equal(evaluateBarAlert(late.next, ended, 3, undefined, true).fire, false);

  // Fetched bars that end before the bar that fired, or before the one being watched, are old news.
  const older = frame([100, 100], [80, 95]);
  assert.equal(evaluateBarAlert({ ...touch, firedBarTime: 3000 }, older, 3, undefined, true).fire, false);
  const watchingNewer = { ...touch, lastBarTime: 3000 };
  const stale = evaluateBarAlert(watchingNewer, older, 3, undefined, true);
  assert.equal(stale.fire, false);
  assert.equal(stale.next, watchingNewer);

  // Already announced on that bar, or not watching it: nothing to catch up on.
  assert.equal(evaluateBarAlert({ ...watching.next, firedBarTime: 2000 }, ended, 2, undefined, true).fire, false);
  assert.equal(evaluateBarAlert(touch, ended, 2, undefined, true).fire, false);
  assert.equal(evaluateBarAlert({ ...watching.next, lastBarTime: 1000 }, ended, 2, undefined, true).fire, false);
});

test('script signals fire on the bar where the signal is on', () => {
  const a = make({ kind: 'signal', timeframe: '1h', scriptId: 's1', signal: '买', confirm: 'live' });
  assert.equal(evaluateBarAlert(a, frame([1, 1], [1, 1], { signal: [true, false] }), 1).fire, false);
  assert.equal(evaluateBarAlert(a, frame([1, 1], [1, 1], { signal: [false, true] }), 1).fire, true);
});

test('alert card readings list the indicator lines at the trigger bar', () => {
  const a = make({
    kind: 'indicator',
    timeframe: '15m',
    indicator: kdj,
    left: { type: 'line', line: 'j' },
    op: 'crossUp',
    right: { type: 'value', value: 100 },
    confirm: 'close',
  });
  const f = frame([90, 101.04], [100, 100]);
  const output = {
    lines: [
      { key: 'k', title: 'K', bar: false },
      { key: 'd', title: 'D', bar: false },
      { key: 'j', title: 'J', bar: false },
    ],
    values: { k: [80, 86.4], d: [78, 79.1], j: [90, 101.04] },
  };
  const { values, spark } = describeBarTrigger(a, f, 1, 2, new Map([[indicatorRefKey(kdj), output]]));
  assert.equal(values, 'K 86.4 · D 79.1 · J 101.04');
  assert.equal(spark.level, 100);
  assert.deepEqual(spark.dot, { index: 1, value: 100 });
});

import {
  ALERT_LOG_MAX,
  normalizeAlertLog,
  pruneAlertLog,
  pruneFinishedAlerts,
} from '../src/shared/alertEngine.js';
import type { AlertLogEntry } from '../src/shared/types.js';

const LOG_INST: Instrument = { id: 'x', symbol: 'X', name: 'X', market: 'US', source: 'eastmoney' } as Instrument;

function logEntry(id: string, at: number): AlertLogEntry {
  return {
    id,
    alertId: `a-${id}`,
    instrument: LOG_INST,
    title: '向上穿越 10',
    values: '',
    at,
    draft: {
      instrument: LOG_INST,
      condition: { kind: 'price', trigger: 'crossUp', price: 10 } as AlertCondition,
      frequency: 'once',
      cooldownMs: 0,
    },
  };
}

const WEEK_MS = 7 * 24 * 3600_000;

test('alert log keeps the retention days and a hard cap, newest first', () => {
  const now = 1_000_000_000_000;
  const old = logEntry('old', now - WEEK_MS - 1);
  const many = Array.from({ length: ALERT_LOG_MAX + 5 }, (_, i) => logEntry(`e${i}`, now - i * 1000));
  const out = pruneAlertLog([old, ...many.slice().reverse()], now);
  assert.equal(out.length, ALERT_LOG_MAX);
  assert.equal(out[0].id, 'e0');
  assert.ok(!out.some((e) => e.id === 'old'));
  // 1 day drops what 7 days keeps; 0 never clears by age.
  const day = logEntry('day', now - 2 * 24 * 3600_000);
  assert.equal(pruneAlertLog([day], now, 1).length, 0);
  assert.equal(pruneAlertLog([day], now, 7).length, 1);
  assert.equal(pruneAlertLog([old], now, 0).length, 1);
});

test('alert log survives a save round trip and drops broken entries', () => {
  const now = 1_000_000_000_000;
  const raw = JSON.parse(JSON.stringify([logEntry('ok', now - 5000), { id: 'bad' }]));
  const out = normalizeAlertLog(raw, now);
  assert.equal(out.length, 1);
  assert.equal(out[0].draft.instrument.id, 'x');
  assert.equal(out[0].draft.condition.kind, 'price');
});

test('finished alerts are dropped 7 days after they ended', () => {
  const now = 1_000_000_000_000;
  const base = { instrument: LOG_INST, condition: { kind: 'price', trigger: 'crossUp', price: 10 } as AlertCondition, frequency: 'once' as const, cooldownMs: 0, createdAt: 0 };
  const alerts: PriceAlert[] = [
    { ...base, id: 'live' },
    { ...base, id: 'recent', triggeredAt: now - 1000 },
    { ...base, id: 'stale', triggeredAt: now - WEEK_MS - 1 },
    { ...base, id: 'expired-old', expiresAt: now - WEEK_MS - 1 },
  ];
  assert.deepEqual(pruneFinishedAlerts(alerts, now).map((a) => a.id), ['live', 'recent']);
  assert.equal(pruneFinishedAlerts(alerts, now, 0).length, alerts.length);
});

import { sameAlertTarget } from '../src/shared/alertEngine.js';

test('same alert target ignores key order and runtime fields', () => {
  const a = { instrument: LOG_INST, condition: { kind: 'price', trigger: 'crossUp', price: 1500 } as AlertCondition };
  const b = { instrument: LOG_INST, condition: { price: 1500, trigger: 'crossUp', kind: 'price' } as AlertCondition };
  const c = { instrument: LOG_INST, condition: { kind: 'price', trigger: 'crossDown', price: 1500 } as AlertCondition };
  assert.ok(sameAlertTarget(a, b));
  assert.ok(!sameAlertTarget(a, c));
  assert.ok(!sameAlertTarget(a, { ...a, instrument: { ...LOG_INST, id: 'y' } }));
});

// ---------------------------------------------------------------------------
// TradingView-style conditions: channels, moves, cross-indicator lines, full extra conditions

import { barConditionHit, filtersHold, filterKey } from '../src/shared/alertEngine.js';

test('old price filters migrate to full conditions', () => {
  const a = normalizeAlert({
    id: 'm',
    instrument: inst,
    condition: { kind: 'price', trigger: 'cross', price: 10 },
    filters: [{ kind: 'price', op: 'lte', price: 12 }, { kind: 'change', trigger: 'up', percent: 2 }],
  });
  assert.deepEqual(a?.filters, [
    { kind: 'price', trigger: 'lte', price: 12 },
    { kind: 'change', trigger: 'up', percent: 2 },
  ]);
});

test('price channels: enter / exit need the previous quote, inside / outside are states', () => {
  const enter = make({ kind: 'price', trigger: 'enter', price: 12, lower: 10 });
  assert.equal(evaluateQuoteAlert(enter, undefined, { price: 11 }, 1).fire, false);
  assert.equal(evaluateQuoteAlert(enter, 9, { price: 10.5 }, 1).fire, true);
  assert.equal(evaluateQuoteAlert(enter, 11, { price: 11.5 }, 1).fire, false);
  const exit = make({ kind: 'price', trigger: 'exit', price: 12, lower: 10 });
  assert.equal(evaluateQuoteAlert(exit, 11, { price: 12.5 }, 1).fire, true);
  const outside = make({ kind: 'price', trigger: 'outside', price: 12, lower: 10 });
  assert.equal(evaluateQuoteAlert(outside, undefined, { price: 9 }, 1).fire, true);
  // Bounds are stored upper / lower whichever order they were typed in.
  const swapped = normalizeAlert({ id: 's', instrument: inst, condition: { kind: 'price', trigger: 'inside', price: 10, lower: 12 } });
  assert.deepEqual(swapped?.condition, { kind: 'price', trigger: 'inside', price: 12, lower: 10 });
  assert.equal(normalizeAlert({ id: 't', instrument: inst, condition: { kind: 'price', trigger: 'inside', price: 10 } }), null);
  assert.equal(describeAlertCondition(swapped!.condition, 2), '在通道内 10.00 ~ 12.00');
});

const rsi = { source: 'builtin' as const, name: 'RSI', calcParams: [14], lineTitles: { rsi1: 'RSI14' } };
const ma = { source: 'builtin' as const, name: 'MA', calcParams: [5, 20], lineTitles: { ma1: 'MA5', ma2: 'MA20' } };

test('indicator channels and moves', () => {
  const channel: AlertCondition = {
    kind: 'indicator',
    timeframe: '1h',
    left: { type: 'line', line: 'rsi1', indicator: rsi },
    op: 'enter',
    right: { type: 'value', value: 70 },
    lower: { type: 'value', value: 30 },
    confirm: 'live',
  };
  const restored = normalizeAlert(JSON.parse(JSON.stringify(make(channel))));
  assert.deepEqual(restored?.condition, channel);
  assert.equal(describeAlertCondition(channel, 2, false), 'RSI14 进入通道 30 ~ 70');
  const f = (left: number[]) =>
    frame(left, left.map(() => 70), { lower: left.map(() => 30) });
  assert.equal(barConditionHit(channel as never, f([20, 40]), 1), true);
  assert.equal(barConditionHit(channel as never, f([40, 50]), 1), false);
  assert.equal(barConditionHit({ ...channel, op: 'exit' } as never, f([50, 75]), 1), true);
  assert.equal(barConditionHit({ ...channel, op: 'outside' } as never, f([50, 25]), 1), true);
  // A channel without its second bound is not valid.
  assert.equal(normalizeAlert({ id: 'x', instrument: inst, condition: { ...channel, lower: undefined } }), null);

  const move: AlertCondition = {
    kind: 'indicator',
    timeframe: '1d',
    left: { type: 'price' },
    op: 'moveUpPct',
    right: { type: 'value', value: 5 },
    bars: 3,
    confirm: 'close',
  };
  assert.deepEqual(normalizeAlert(JSON.parse(JSON.stringify(make(move))))?.condition, move);
  assert.equal(describeAlertCondition(move, 2, false), '价格 3 根内上涨 5%');
  const priceFrame = (closes: number[]) => frame(closes, closes.map(() => 5));
  assert.equal(barConditionHit(move as never, priceFrame([100, 101, 102, 105]), 3), true);
  assert.equal(barConditionHit(move as never, priceFrame([100, 101, 102, 104.9]), 3), false);
  assert.equal(barConditionHit({ ...move, op: 'moveDown', right: { type: 'value', value: 2 } } as never, priceFrame([10, 9, 8, 7.5]), 3), true);
  assert.equal(normalizeAlert({ id: 'y', instrument: inst, condition: { ...move, bars: 0 } }), null);
});

test('lines of two different indicators compare and read with both names', () => {
  const cond: AlertCondition = {
    kind: 'indicator',
    timeframe: '1h',
    left: { type: 'line', line: 'ma1', indicator: ma },
    op: 'crossUp',
    right: { type: 'line', line: 'rsi1', indicator: rsi },
    confirm: 'close',
  };
  assert.deepEqual(normalizeAlert(JSON.parse(JSON.stringify(make(cond))))?.condition, cond);
  assert.equal(describeAlertCondition(cond, 2, false), 'MA5 上穿 RSI14');
});

test('bar-kind extra conditions gate firing through their latest reading', () => {
  const extra: AlertCondition = {
    kind: 'indicator',
    timeframe: '1d',
    left: { type: 'line', line: 'rsi1', indicator: rsi },
    op: 'gt',
    right: { type: 'value', value: 50 },
    confirm: 'close',
  };
  const a = createAlert(
    'x',
    { instrument: inst, condition: { kind: 'price', trigger: 'gte', price: 10 }, frequency: 'once', cooldownMs: 0, filters: [extra] },
    0,
  );
  const hits = new Map<string, boolean>();
  const barHit = (f: AlertCondition) => hits.get(filterKey(a.id, f));
  assert.equal(evaluateQuoteAlert(a, undefined, { price: 11 }, 1, barHit).fire, false, 'not read yet');
  hits.set(filterKey(a.id, extra), false);
  const r = evaluateQuoteAlert(a, undefined, { price: 11 }, 1, barHit);
  assert.equal(r.fire, false);
  hits.set(filterKey(a.id, extra), true);
  assert.equal(evaluateQuoteAlert(r.next, 11, { price: 11 }, 2, barHit).fire, true);
  assert.equal(filtersHold([extra], {}), false);
  assert.equal(describeAlert(a, 2, false), '大于等于 10.00 且 1D RSI14 大于 50');
});
