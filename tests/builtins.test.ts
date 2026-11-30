import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_INDICATORS,
  DEFAULT_INDICATOR_COLORS,
  resolveBuiltinCalcParams,
  resolveIndicatorLineStyles,
  suggestNextPeriod,
} from '../src/renderer/engine/builtins.js';

describe('Built-in Indicator Dynamic Config Helpers', () => {
  it('resolves variable-period EMA down to 1 period or expanded custom count', () => {
    const emaMeta = BUILTIN_INDICATORS.find((b) => b.name === 'EMA');
    assert.ok(emaMeta);

    assert.deepEqual(emaMeta.defaultParams, [20]);

    assert.deepEqual(
      resolveBuiltinCalcParams(emaMeta, {
        params: { p0: 20 },
        dynamicPeriods: [21],
      }),
      [21],
    );

    assert.deepEqual(
      resolveBuiltinCalcParams(emaMeta, {
        params: { p0: 5, p1: 10 },
        dynamicPeriods: [5, 10, 20, 60, 144],
      }),
      [5, 10, 20, 60, 144],
    );

    // Legacy persisted instances without dynamicPeriods preserve their p0..pN order
    assert.deepEqual(
      resolveBuiltinCalcParams(emaMeta, {
        params: { p0: 6, p1: 12, p2: 20 },
      }),
      [6, 12, 20],
    );
  });

  it('allows 0 MA periods on VOL while falling back on minPeriods=1', () => {
    const volMeta = BUILTIN_INDICATORS.find((b) => b.name === 'VOL');
    const rsiMeta = BUILTIN_INDICATORS.find((b) => b.name === 'RSI');
    assert.ok(volMeta && rsiMeta);

    assert.deepEqual(
      resolveBuiltinCalcParams(volMeta, {
        params: {},
        dynamicPeriods: [],
      }),
      [],
    );

    assert.deepEqual(
      resolveBuiltinCalcParams(rsiMeta, {
        params: {},
        dynamicPeriods: [],
      }),
      [14],
    );
  });

  it('resolves fixed-param BOLL and line style defaults cleanly', () => {
    const bollMeta = BUILTIN_INDICATORS.find((b) => b.name === 'BOLL');
    assert.ok(bollMeta);

    assert.deepEqual(
      resolveBuiltinCalcParams(bollMeta, {
        params: { p0: 25, p1: 2.5 },
      }),
      [25, 2.5],
    );

    const resolved = resolveIndicatorLineStyles(4, [
      { color: '#ff00aa', size: 2, style: 'dashed' },
    ]);
    assert.equal(resolved.length, 4);
    assert.deepEqual(resolved[0], {
      color: '#ff00aa',
      size: 2,
      style: 'dashed',
    });
    assert.deepEqual(resolved[1], {
      color: DEFAULT_INDICATOR_COLORS[1],
      size: 1.5,
      style: 'solid',
    });
  });

  it('suggests sensible next trading periods', () => {
    assert.equal(suggestNextPeriod([20]), 30);
    assert.equal(suggestNextPeriod([5, 10, 20]), 30);
    assert.equal(suggestNextPeriod([20, 60]), 120);
    assert.equal(suggestNextPeriod([]), 5);
  });
});
