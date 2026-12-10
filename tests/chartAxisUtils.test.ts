import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computePercentageAxisRange,
  formatPercentageAxisText,
  isChartYAxisAutoScale,
  resetChartYAxisAutoScale,
  resolveAxisWheelAction,
  resolvePercentageAxisBasePrice,
  type AutoScaleYAxisLike,
  type ChartYAxisHostLike,
  areaAxisBandFromRange,
  areaAxisLineValues,
  computeAreaAxisBand,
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

describe('Percentage Y-Axis Baseline Helpers', () => {
  it('formats percentage labels with explicit sign and normalizes -0.00%', () => {
    assert.equal(formatPercentageAxisText(7.6556), '+7.66%');
    assert.equal(formatPercentageAxisText(-1.234), '-1.23%');
    assert.equal(formatPercentageAxisText(0), '0.00%');
    assert.equal(formatPercentageAxisText(-0.001), '0.00%');
    assert.equal(formatPercentageAxisText(0.001), '0.00%');
    assert.equal(formatPercentageAxisText(Number.NaN), '0.00%');
  });

  it('anchors percentage range to yesterday close instead of first visible bar', () => {
    // MSTR example: prev close = 79.55, pre-market range 85.21..87.71, last = 85.64 (+7.66%)
    const base = 79.55;
    const defaultRange = {
      from: 85.21,
      to: 87.71,
      range: 2.5,
      realFrom: 85.21,
      realTo: 87.71,
      realRange: 2.5,
      displayFrom: 85.21,
      displayTo: 87.71,
      displayRange: 2.5,
    };
    const pctRange = computePercentageAxisRange(defaultRange, base);
    assert.equal(pctRange.from, 85.21);
    assert.equal(pctRange.to, 87.71);
    assert.equal(formatPercentageAxisText(pctRange.realFrom), '+7.12%');
    assert.equal(formatPercentageAxisText(pctRange.realTo), '+10.26%');

    // Linear mapping of last price 85.64 produces exact +7.66%
    const lastPct =
      ((85.64 - pctRange.from) / pctRange.range) * pctRange.realRange + pctRange.realFrom;
    assert.equal(formatPercentageAxisText(lastPct), '+7.66%');

    // Baseline itself maps to 0.00%
    const basePct =
      ((base - pctRange.from) / pctRange.range) * pctRange.realRange + pctRange.realFrom;
    assert.equal(formatPercentageAxisText(basePct), '0.00%');
  });

  it('handles flat single-price ranges without zero-division collapse', () => {
    const base = 79.55;
    const flatRange = {
      from: 85.64,
      to: 85.64,
      range: 0,
      realFrom: 85.64,
      realTo: 85.64,
      realRange: 0,
      displayFrom: 85.64,
      displayTo: 85.64,
      displayRange: 0,
    };
    const pctRange = computePercentageAxisRange(flatRange, base);
    assert.ok(pctRange.range > 0);
    assert.ok(pctRange.realRange > 0);
    const midPct =
      ((85.64 - pctRange.from) / pctRange.range) * pctRange.realRange + pctRange.realFrom;
    assert.equal(formatPercentageAxisText(midPct), '+7.66%');
  });

  it('prefers registered chart baseline and falls back to first visible bar close', () => {
    const mockChart = {
      id: 'chart_1',
      getDataList: () => [
        { timestamp: 1, open: 85.4, high: 85.5, low: 85.2, close: 85.44 },
        { timestamp: 2, open: 85.44, high: 85.7, low: 85.4, close: 85.64 },
      ],
      getVisibleRange: () => ({ from: 0, to: 2, realFrom: 0, realTo: 2 }),
    };

    const withBaseline = new Map<string, number>([['chart_1', 79.55]]);
    assert.equal(resolvePercentageAxisBasePrice(mockChart, withBaseline), 79.55);

    const emptyMap = new Map<string, number>();
    assert.equal(resolvePercentageAxisBasePrice(mockChart, emptyMap), 85.44);
  });

  it('re-anchors 0% to the new first visible bar after scrolling, also when manually scaled', async () => {
    const { refreshPercentageAxisBase } = await import('../src/renderer/engine/chartAxisUtils.js');
    const data = [100, 80, 50].map((close, i) => ({ timestamp: i, open: close, high: close, low: close, close }));
    const visible = { from: 0, to: 3, realFrom: 0, realTo: 3 };
    let range = computePercentageAxisRange(
      { from: 40, to: 110, range: 70, realFrom: 40, realTo: 110, realRange: 70, displayFrom: 40, displayTo: 110, displayRange: 70 },
      100,
    );
    let auto = false;
    let overrides = 0;
    const axis = {
      name: 'percentage',
      getRange: () => range,
      setRange: (r: typeof range) => { range = r; },
      getAutoCalcTickFlag: () => auto,
    };
    const chart = {
      id: 'pct_refresh_chart',
      getDataList: () => data,
      getVisibleRange: () => visible,
      getYAxes: () => [axis],
      overrideYAxis: () => { overrides += 1; },
    };
    const run = () =>
      refreshPercentageAxisBase(
        chart as unknown as Parameters<typeof refreshPercentageAxisBase>[0],
        new Map(),
        ['percentage'],
      );

    run();
    assert.equal(overrides, 0, 'base unchanged → no rebuild');

    visible.from = 1; // scrolled: first visible close is now 80
    run();
    assert.equal(overrides, 1);
    assert.equal(range.from, 40, 'manual price range kept');
    assert.ok(Math.abs(range.realFrom - -50) < 1e-9, '40 vs 80 → -50%');

    visible.from = 2;
    auto = true;
    const before = range;
    run();
    assert.equal(overrides, 2, 'auto axis still forced to rebuild ticks');
    assert.equal(range, before, 'auto axis range left to klinecharts');
  });
});

describe('Area (分时) Y-Axis Helpers', () => {
  const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;

  it('pads the high/low by 20% each side and splits the band into 4 equal lines', () => {
    const band = computeAreaAxisBand(132.76, 137.14)!;
    assert.ok(close(band.from, 132.76 - 0.876));
    assert.ok(close(band.to, 137.14 + 0.876));
    const lines = areaAxisLineValues(band);
    assert.equal(lines.length, 5);
    assert.ok(close(lines[0], band.to));
    assert.ok(close(lines[4], band.from));
    assert.ok(close(lines[2], (132.76 + 137.14) / 2));
  });

  it('gives a flat series a small band instead of a zero range', () => {
    const band = computeAreaAxisBand(100, 100)!;
    assert.ok(band.from < 100 && band.to > 100);
    assert.equal(computeAreaAxisBand(Number.NaN, 1), null);
  });

  it('recovers the band from a range klinecharts widened by pixel or ratio gaps', () => {
    const band = { from: 10, to: 20 };
    const height = 400;
    // 10px top, 0.32 of the height at the bottom, applied the way klinecharts does it.
    const t = 10 / height;
    const b = 0.32;
    const from = band.from - 10 * b;
    const to = band.to + 10 * t;
    const got = areaAxisBandFromRange({ from, range: to - from }, height, { top: 10, bottom: 0.32 });
    assert.ok(close(got.from, 10));
    assert.ok(close(got.to, 20));
  });
});
