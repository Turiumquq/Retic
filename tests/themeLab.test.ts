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
  resolveUiFontScale,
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
        chart: {
          gridColor: 'rgba(255, 255, 255, 0.06)',
          highColor: '#f59e0b',
          overlayTagBg: '#1e293b',
          overlayTagColor: '#f8fafc',
        },
      },
      light: { css: { '--bg-shell': '#f2f3f5' }, chart: {} },
      fonts: {
        cjkFont: 'MiSans',
        uiFontSize: 13,
        fundTitleSize: 16,
        fundChipSize: 13,
        fundSize: 13,
        fundNumSize: 22,
        hudSize: 12,
        replayBarSize: 13,
      },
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

  it('resolves discrete UI font scale tiers without sub-11px or forbidden half-steps', () => {
    const forbidden = new Set(['9px', '10px', '10.5px', '11.5px', '13.5px']);
    for (const sz of [12, 12.5, 13, 14]) {
      const scale = resolveUiFontScale(sz);
      for (const val of Object.values(scale)) {
        assert.ok(!forbidden.has(val), `unexpected size ${val} for preset ${sz}`);
        assert.ok(parseFloat(val) >= 11, `size ${val} below 11px for preset ${sz}`);
      }
    }
    assert.equal(resolveUiFontScale(12.5).base, '12.5px');
    assert.equal(resolveUiFontScale(12.5).sm, '12px');
    assert.equal(resolveUiFontScale(12.5).xs, '11px');
    assert.equal(resolveUiFontScale(14).sm, '14px');
    assert.ok(parseFloat(resolveUiFontScale(13).sm) > parseFloat(resolveUiFontScale(12).sm));
  });

  it('cascades granular axis, last-price, countdown, time-axis, and company overrides cleanly', () => {
    const state = sanitizeThemeLabState({
      dark: {
        css: {
          '--fund-card-bg': '#17171a',
          '--seg-0': '#2563eb',
          '--statusbar-bg': '#101012',
        },
        chart: {
          yAxisTickTextColor: '#a1a1aa',
          xAxisTickTextColor: '#888890',
          lastLineMode: 'custom',
          lastLineColor: '#fbbf24',
          lastTagMode: 'custom',
          lastTagBg: '#1d4ed8',
          lastTagRadius: 4,
          lastTagPadX: 7,
          countdownMode: 'custom',
          countdownBg: '#18181b',
          countdownGap: 3,
          crosshairTimeBg: '#3f3f46',
          areaVwapColor: '#f59e0b',
        },
      },
      light: { css: {}, chart: {} },
      fonts: {
        numFont: 'Cascadia Mono',
        yAxisFont: 'Consolas',
        yAxisSize: 12,
        yAxisWeight: '500',
        countdownFont: 'Ubuntu Mono',
        countdownSize: 11,
        countdownWeight: '600',
        xAxisFont: 'Segoe UI',
        xAxisSize: 11,
        xAxisWeight: '500',
        fundFont: 'MiSans',
        fundNumFont: 'Cascadia Mono',
      },
    });

    const chart = resolveActiveChartOverrides(state, 'dark');
    assert.ok(chart);
    assert.equal(chart.yAxisTickTextColor, '#a1a1aa');
    assert.equal(chart.xAxisTickTextColor, '#888890');
    assert.equal(chart.countdownGap, 3);
    assert.equal(chart.lastTagRadius, 4);
    assert.equal(chart.lastTagPadX, 7);
    assert.ok(chart.yAxisFont?.startsWith("'Consolas'"));
    assert.equal(chart.yAxisSize, 12);
    assert.equal(chart.yAxisWeight, '500');
    assert.ok(chart.countdownFont?.startsWith("'Ubuntu Mono'"));
    assert.equal(chart.countdownSize, 11);
    assert.equal(chart.countdownWeight, '600');
    assert.ok(chart.xAxisFont?.startsWith("'Segoe UI'"));
    assert.equal(chart.xAxisWeight, '500');

    const json = buildThemeLabExportJson(state, {
      activeTheme: 'dark',
      colorScheme: 'cn',
      accentPreset: 'graphite',
    });
    assert.deepEqual(parseThemeLabImportJson(json), state);
  });
});
