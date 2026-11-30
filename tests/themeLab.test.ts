import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFontStacks,
  buildThemeLabExportJson,
  createEmptyThemeLabState,
  formatCssColor,
  parseCssColor,
  parseThemeLabImportJson,
  resolveActiveChartOverrides,
  sanitizeThemeLabState,
} from '../src/renderer/utils/themeLab.js';

describe('Theme Lab Utilities', () => {
  it('parses and formats hex and rgba colors cleanly', () => {
    assert.deepEqual(parseCssColor('#1a2b3c'), { hex: '#1a2b3c', alpha: 1 });
    assert.deepEqual(parseCssColor('#abc'), { hex: '#aabbcc', alpha: 1 });
    assert.deepEqual(parseCssColor('#ffffff26'), { hex: '#ffffff', alpha: 0.15 });
    const parsed = parseCssColor('rgba(255, 128, 0, 0.25)');
    assert.equal(parsed.hex, '#ff8000');
    assert.equal(parsed.alpha, 0.25);

    assert.equal(formatCssColor('#FF8000', 1), '#ff8000');
    assert.equal(formatCssColor('#ff8000', 0.25), 'rgba(255, 128, 0, 0.25)');
  });

  it('builds font stacks and cascades UI colors and fonts into chart overrides', () => {
    const empty = createEmptyThemeLabState();
    assert.equal(resolveActiveChartOverrides(empty, 'dark'), undefined);

    const state = sanitizeThemeLabState({
      dark: {
        css: { '--up-color': '#ff4d4f', '--bg-shell': '#09090b' },
        chart: {
          downColor: '#10b981',
          countdownMode: 'custom',
          countdownBg: '#202024',
        },
      },
      light: { css: {}, chart: {} },
      fonts: {
        latinFont: 'Segoe UI',
        cjkFont: 'Microsoft YaHei UI',
        numFont: 'Cascadia Mono',
        axisTextSize: 12,
      },
    });

    const stacks = buildFontStacks(state.fonts);
    assert.ok(stacks.sans?.includes("'Segoe UI'"));
    assert.ok(stacks.cjk?.includes("'Microsoft YaHei UI'"));
    assert.ok(stacks.mono?.startsWith("'Cascadia Mono'"));

    const darkChart = resolveActiveChartOverrides(state, 'dark');
    assert.ok(darkChart);
    assert.equal(darkChart.upColor, '#ff4d4f');
    assert.equal(darkChart.downColor, '#10b981');
    assert.equal(darkChart.countdownMode, 'custom');
    assert.equal(darkChart.countdownBg, '#202024');
    assert.equal(darkChart.axisTextSize, 12);
    assert.ok(darkChart.fontFamily?.includes("'Cascadia Mono'"));
  });

  it('exports and re-imports configuration JSON losslessly and rejects invalid input', () => {
    const state = sanitizeThemeLabState({
      dark: {
        css: { '--bg-surface': '#111214', '--icon-fg': '#d4d4d8' },
        chart: { gridColor: 'rgba(255, 255, 255, 0.06)', highColor: '#f59e0b' },
      },
      light: { css: { '--bg-shell': '#f2f3f5' }, chart: {} },
      fonts: { cjkFont: 'MiSans', uiFontSize: 13 },
    });

    const json = buildThemeLabExportJson(state, {
      activeTheme: 'dark',
      colorScheme: 'cn',
      accentPreset: 'graphite',
    });
    const parsed = parseThemeLabImportJson(json);
    assert.deepEqual(parsed, state);
    assert.equal(parseThemeLabImportJson('not-json'), null);
    assert.equal(parseThemeLabImportJson('[]'), null);
  });
});
