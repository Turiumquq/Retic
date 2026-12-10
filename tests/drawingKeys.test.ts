import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SavedDrawing } from '../src/shared/types.js';
import { mergeDrawingsAcrossTimeframes } from '../src/renderer/utils/drawingKeys.js';

const d = (id: string): SavedDrawing => ({ id, name: 'fibonacciLine', points: [] });

describe('drawing keys', () => {
  it('folds per-timeframe keys into the symbol key', () => {
    const out = mergeDrawingsAcrossTimeframes({
      '105.NVDA__15m': [d('a'), d('b')],
      '105.NVDA__1m': [d('c')],
      '105.NVDA__2h': [d('e')],
      '1.600519__1d': [d('x')],
    });
    assert.deepEqual(Object.keys(out).sort(), ['1.600519', '105.NVDA']);
    assert.deepEqual(out['105.NVDA'].map((x) => x.id), ['a', 'b', 'c', 'e']);
  });

  it('keeps symbol keys first, drops duplicate ids and empty lists', () => {
    const out = mergeDrawingsAcrossTimeframes({
      'NVDA__5m': [d('a'), d('b')],
      NVDA: [d('b'), d('z')],
      'AAPL__5m': [],
    });
    assert.deepEqual(out, { NVDA: [d('b'), d('z'), d('a')] });
  });

  it('leaves keys whose suffix is not a timeframe alone', () => {
    const out = mergeDrawingsAcrossTimeframes({ 'local__my_file': [d('a')] });
    assert.deepEqual(Object.keys(out), ['local__my_file']);
  });
});
