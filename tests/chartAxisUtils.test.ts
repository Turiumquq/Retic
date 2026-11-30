import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isChartYAxisAutoScale,
  resetChartYAxisAutoScale,
  resolveAxisWheelAction,
  type AutoScaleYAxisLike,
  type ChartYAxisHostLike,
} from '../src/renderer/engine/chartAxisUtils.js';

function createMockChart(initialAxes: AutoScaleYAxisLike[]): {
  chart: ChartYAxisHostLike;
  overrideCalls: Array<{ paneId?: string }>;
} {
  const overrideCalls: Array<{ paneId?: string }> = [];
  const chart: ChartYAxisHostLike = {
    getYAxes(filter) {
      return initialAxes.filter((ax) => {
        if (filter?.paneId && ax.paneId !== filter.paneId) return false;
        if (filter?.id && ax.id !== filter.id) return false;
        return true;
      }) as unknown as ReturnType<ChartYAxisHostLike['getYAxes']>;
    },
    overrideYAxis(axis) {
      overrideCalls.push({ paneId: axis.paneId });
    },
  };
  return { chart, overrideCalls };
}

describe('Chart Y-Axis Auto-Scale Helpers', () => {
  it('detects manual vs automatic Y-axis scaling state accurately', () => {
    let candleAuto = true;
    let subAuto = false;
    const { chart } = createMockChart([
      {
        id: 'yAxis_candle',
        paneId: 'candle_pane',
        getAutoCalcTickFlag: () => candleAuto,
        setAutoCalcTickFlag: (f) => {
          candleAuto = f;
        },
      },
      {
        id: 'yAxis_vol',
        paneId: 'pane_vol',
        getAutoCalcTickFlag: () => subAuto,
        setAutoCalcTickFlag: (f) => {
          subAuto = f;
        },
      },
    ]);

    assert.equal(isChartYAxisAutoScale(chart, 'candle_pane'), true);
    assert.equal(isChartYAxisAutoScale(chart, 'pane_vol'), false);

    candleAuto = false;
    assert.equal(isChartYAxisAutoScale(chart, 'candle_pane'), false);
  });

  it('re-enables autoCalcTickFlag on manual axes and calls overrideYAxis once per pane', () => {
    let candleAuto = false;
    let candleOverlayAuto = false;
    let subAuto = false;
    const { chart, overrideCalls } = createMockChart([
      {
        id: 'yAxis_candle',
        paneId: 'candle_pane',
        getAutoCalcTickFlag: () => candleAuto,
        setAutoCalcTickFlag: (f) => {
          candleAuto = f;
        },
      },
      {
        id: 'yAxis_extra',
        paneId: 'candle_pane',
        getAutoCalcTickFlag: () => candleOverlayAuto,
        setAutoCalcTickFlag: (f) => {
          candleOverlayAuto = f;
        },
      },
      {
        id: 'yAxis_sub',
        paneId: 'pane_macd',
        getAutoCalcTickFlag: () => subAuto,
        setAutoCalcTickFlag: (f) => {
          subAuto = f;
        },
      },
    ]);

    resetChartYAxisAutoScale(chart);

    assert.equal(candleAuto, true);
    assert.equal(candleOverlayAuto, true);
    assert.equal(subAuto, true);
    assert.deepEqual(overrideCalls, [
      { paneId: 'candle_pane' },
      { paneId: 'pane_macd' },
    ]);
    assert.equal(isChartYAxisAutoScale(chart, 'candle_pane'), true);
    assert.equal(isChartYAxisAutoScale(chart, 'pane_macd'), true);
  });

  it('inverts vertical wheel over main and sub-pane Y-axis strip and zooms X-axis consistently', () => {
    const layout = {
      yAxisStrip: { left: 900, top: 0, width: 70, height: 400 },
      xAxisBox: { left: 0, top: 560, width: 970, height: 28 },
      xAxisMain: { left: 0, top: 560, width: 900, height: 28 },
    };

    // Main-pane Y-axis -> invert so wheel-up magnifies vertically
    assert.deepEqual(
      resolveAxisWheelAction({ x: 930, y: 200 }, layout, { deltaX: 0, deltaY: -100 }),
      { kind: 'invert-y-axis' },
    );
    // Sub-pane Y-axis (below candle_pane, above x_axis_pane) -> also invert
    assert.deepEqual(
      resolveAxisWheelAction({ x: 930, y: 480 }, layout, { deltaX: 0, deltaY: 100 }),
      { kind: 'invert-y-axis' },
    );
    // Horizontal trackpad scroll over Y-axis -> untouched
    assert.deepEqual(
      resolveAxisWheelAction({ x: 930, y: 200 }, layout, { deltaX: 120, deltaY: -20 }),
      { kind: 'none' },
    );
    // Main canvas -> untouched (klinecharts already zooms in on wheel-up)
    assert.deepEqual(
      resolveAxisWheelAction({ x: 400, y: 200 }, layout, { deltaX: 0, deltaY: -100 }),
      { kind: 'none' },
    );
    // X-axis wheel-up -> zoom in (scale > 1); wheel-down -> zoom out (scale < 1)
    const xUp = resolveAxisWheelAction({ x: 400, y: 572 }, layout, { deltaX: 0, deltaY: -100 });
    assert.equal(xUp.kind, 'zoom-x-axis');
    if (xUp.kind === 'zoom-x-axis') assert.ok(xUp.scale > 1);

    const xDown = resolveAxisWheelAction({ x: 400, y: 572 }, layout, { deltaX: 0, deltaY: 100 });
    assert.equal(xDown.kind, 'zoom-x-axis');
    if (xDown.kind === 'zoom-x-axis') assert.ok(xDown.scale < 1);
  });
});
