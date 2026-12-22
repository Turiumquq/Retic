import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Chart } from 'klinecharts';
import type { SavedDrawing } from '../src/shared/types.js';

// klinecharts reads the browser's user agent while it loads.
(globalThis as { window?: unknown }).window ??= { navigator: { userAgent: 'node' } };
const { applyDrawingsOverlayState, exportChartDrawings, restoreChartDrawings, setChartDrawingLock } =
  await import('../src/renderer/engine/klineAdapter.js');

type FakeOverlay = { id: string; lock: boolean; visible: boolean; [k: string]: unknown };

/** Just the overlay store of a chart. */
function fakeChart(): Chart {
  let overlays: FakeOverlay[] = [];
  const pick = (f: { id?: string }) => overlays.filter((o) => f.id === undefined || o.id === f.id);
  return {
    getOverlays: (f: { id?: string }) => pick(f),
    overrideOverlay: (o: { id?: string }) => pick(o).forEach((ov) => Object.assign(ov, o, { id: ov.id })),
    removeOverlay: (f: { id?: string }) => {
      const gone = pick(f);
      overlays = overlays.filter((o) => !gone.includes(o));
    },
    createOverlay: (list: FakeOverlay[]) => {
      overlays.push(...list.map((o) => ({ ...o, currentStep: -1 })));
    },
  } as unknown as Chart;
}

const line = (id: string): SavedDrawing => ({
  id,
  name: 'segment',
  points: [
    { timestamp: 1, value: 10 },
    { timestamp: 2, value: 20 },
  ],
});
const callbacks = { onChanged: () => {} };
const locks = (chart: Chart) =>
  Object.fromEntries(chart.getOverlays({}).map((o) => [o.id, o.lock]));

describe('drawing lock', () => {
  it('survives switching timeframe and back', () => {
    const chart = fakeChart();
    restoreChartDrawings(chart, [line('a'), line('b')], callbacks);
    setChartDrawingLock(chart, 'a', true, false);
    for (let i = 0; i < 2; i++) {
      restoreChartDrawings(chart, exportChartDrawings(chart), callbacks);
      assert.deepEqual(locks(chart), { a: true, b: false });
    }
    setChartDrawingLock(chart, 'a', false, false);
    restoreChartDrawings(chart, exportChartDrawings(chart), callbacks);
    assert.deepEqual(locks(chart), { a: false, b: false });
    // Unlocked drawings are saved as before, with no extra key.
    assert.equal('lock' in exportChartDrawings(chart)[0], false);
  });

  it('keeps "lock all" out of the saved lock', () => {
    const chart = fakeChart();
    restoreChartDrawings(chart, [{ ...line('a'), lock: true }, line('b')], callbacks, { lockAll: true });
    assert.deepEqual(locks(chart), { a: true, b: true });
    assert.deepEqual(exportChartDrawings(chart).map((d) => d.lock), [true, undefined]);
    applyDrawingsOverlayState(chart, false, true);
    assert.deepEqual(locks(chart), { a: true, b: false });
  });

  it('keeps the lock when drawings are hidden and shown', () => {
    const chart = fakeChart();
    restoreChartDrawings(chart, [{ ...line('a'), lock: true }, line('b')], callbacks);
    applyDrawingsOverlayState(chart, false, false);
    applyDrawingsOverlayState(chart, false, true);
    assert.deepEqual(locks(chart), { a: true, b: false });
  });
});
