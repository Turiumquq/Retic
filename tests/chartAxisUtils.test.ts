import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isChartYAxisAutoScale,
  resetChartYAxisAutoScale,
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
});
