import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyThemeLabState, resolveActiveChartOverrides } from '../src/renderer/utils/themeLab.js';
import {
  clearChartColors,
  hasCustomChartColors,
  resetChartColors,
  resolveChartColorView,
  setChartBackground,
  setChartColor,
  setLastLineMode,
} from '../src/renderer/utils/chartColorSettings.js';

const MARKET = { upColor: '#e5484d', downColor: '#00b578' };

describe('Settings K-line colors', () => {
  it('falls back to market colors and theme defaults', () => {
    const view = resolveChartColorView(createEmptyThemeLabState(), 'dark', MARKET);
    assert.equal(view.upColor, '#e5484d');
    assert.equal(view.upBorderColor, '#e5484d');
    assert.equal(view.downWickColor, '#00b578');
    assert.equal(view.highColor, '#9c9ca0');
    assert.equal(view.gridColor, 'rgba(255, 255, 255, 0.045)');
    assert.equal(view.lastLineMode, 'follow');
    assert.equal(view.chartBg, undefined);
    assert.equal(Object.values(view.modified).some(Boolean), false);
  });

  it('border and wick follow a custom body color until set', () => {
    let s = setChartColor(createEmptyThemeLabState(), 'dark', 'upColor', '#ff0000');
    let view = resolveChartColorView(s, 'dark', MARKET);
    assert.equal(view.upBorderColor, '#ff0000');
    assert.equal(view.upWickColor, '#ff0000');
    assert.equal(view.modified.upColor, true);
    assert.equal(view.modified.upBorderColor, false);

    s = setChartColor(s, 'dark', 'upWickColor', '#00ff00');
    view = resolveChartColorView(s, 'dark', MARKET);
    assert.equal(view.upWickColor, '#00ff00');

    s = clearChartColors(s, 'dark', ['upColor', 'upBorderColor', 'upWickColor']);
    assert.deepEqual(s.dark.chart, {});
  });

  it('keeps dark and light layers separate', () => {
    const s = setChartColor(createEmptyThemeLabState(), 'light', 'gridColor', '#cccccc');
    assert.equal(s.light.chart.gridColor, '#cccccc');
    assert.equal(s.dark.chart.gridColor, undefined);
  });

  it('switches the last price line between follow and custom', () => {
    let s = setLastLineMode(createEmptyThemeLabState(), 'dark', 'custom', '#e5484d');
    assert.equal(s.dark.chart.lastLineMode, 'custom');
    assert.equal(s.dark.chart.lastLineColor, '#e5484d');
    s = setChartColor(s, 'dark', 'lastLineColor', '#123456');
    assert.equal(resolveActiveChartOverrides(s, 'dark')?.lastLineColor, '#123456');
    s = setLastLineMode(s, 'dark', 'follow', '#e5484d');
    assert.equal(s.dark.chart.lastLineColor, undefined);
    assert.equal(resolveChartColorView(s, 'dark', MARKET).lastLineMode, 'follow');
  });

  it('resets every managed color and the canvas background, leaving other lab tokens', () => {
    let s = createEmptyThemeLabState();
    s = { ...s, dark: { ...s.dark, chart: { crosshairLineColor: '#111111' } } };
    s = setChartColor(s, 'dark', 'highColor', '#ffffff');
    s = setLastLineMode(s, 'dark', 'custom', '#e5484d');
    s = setChartBackground(s, 'dark', '#0b0b0d');
    assert.equal(hasCustomChartColors(s, 'dark'), true);
    assert.equal(resolveChartColorView(s, 'dark', MARKET).chartBg, '#0b0b0d');

    s = resetChartColors(s, 'dark');
    assert.equal(hasCustomChartColors(s, 'dark'), false);
    assert.deepEqual(s.dark.chart, { crosshairLineColor: '#111111' });
    assert.deepEqual(s.dark.css, {});
  });
});
