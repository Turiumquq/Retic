import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SavedDrawing } from '../src/shared/types.js';

(globalThis as { window?: unknown }).window ??= { navigator: { userAgent: 'node' } };
const { useAppStore } = await import('../src/renderer/store/useAppStore.js');

const line = (id: string, value: number, lock?: boolean): SavedDrawing => ({
  id,
  name: 'horizontalStraightLine',
  points: [{ timestamp: 1, value }],
  ...(lock ? { lock } : {}),
});
const s = () => useAppStore.getState();

describe('saved drawings', () => {
  beforeEach(() => {
    useAppStore.setState({ drawings: {}, drawingHistory: {}, drawingRestoreCommand: null });
  });

  it('undoes and redoes a lock like any other edit', () => {
    s().saveDrawingsForKey('A', [line('1', 10)]);
    s().saveDrawingsForKey('A', [line('1', 10, true)]);
    s().undoDrawings('A');
    assert.deepEqual(s().drawings.A, [line('1', 10)]);
    s().redoDrawings('A');
    assert.deepEqual(s().drawings.A, [line('1', 10, true)]);
    s().undoDrawings('A');
    s().undoDrawings('A');
    assert.deepEqual(s().drawings.A, []);
    s().undoDrawings('A');
    assert.deepEqual(s().drawings.A, []);
  });

  it('keeps symbols apart', () => {
    s().saveDrawingsForKey('A', [line('1', 10)]);
    s().saveDrawingsForKey('B', [line('2', 20)]);
    s().saveDrawingsForKey('A', []);
    s().undoDrawings('B');
    assert.deepEqual(s().drawings, { A: [], B: [] });
    s().undoDrawings('A');
    assert.deepEqual(s().drawings.A, [line('1', 10)]);
  });

  it('tells other panes to redraw, not the one that made the edit, and only on a change', () => {
    s().saveDrawingsForKey('A', [line('1', 10)], 'slot-1');
    assert.deepEqual(s().drawingRestoreCommand, { seq: 1, keys: ['A'], skipSlotId: 'slot-1' });
    s().saveDrawingsForKey('A', [line('1', 10)], 'slot-1');
    assert.equal(s().drawingRestoreCommand?.seq, 1);
    s().undoDrawings('A');
    assert.deepEqual(s().drawingRestoreCommand, { seq: 2, keys: ['A'] });
  });
});
