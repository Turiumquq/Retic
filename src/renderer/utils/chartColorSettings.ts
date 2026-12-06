import type { ThemeLabChartOverrides, ThemeLabState, ThemeMode } from './themeLab.js';

/**
 * K-line colors exposed in 设置 → 图表与 K 线. They are stored in the same
 * per-theme Theme Lab layer as the 实时调色盘, so both panels always edit one value.
 */
export const SETTINGS_CHART_COLOR_KEYS = [
  'upColor',
  'upBorderColor',
  'upWickColor',
  'downColor',
  'downBorderColor',
  'downWickColor',
  'highColor',
  'lowColor',
  'gridColor',
  'lastLineColor',
] as const satisfies ReadonlyArray<keyof ThemeLabChartOverrides>;

export type SettingsChartColorKey = (typeof SETTINGS_CHART_COLOR_KEYS)[number];

export const CHART_BG_CSS_VAR = '--chart-bg';

export interface MarketColors {
  upColor: string;
  downColor: string;
}

export interface ChartColorView {
  upColor: string;
  upBorderColor: string;
  upWickColor: string;
  downColor: string;
  downBorderColor: string;
  downWickColor: string;
  highColor: string;
  lowColor: string;
  gridColor: string;
  /** Color shown for the custom last-price line (follows the up color until set). */
  lastLineColor: string;
  lastLineMode: 'follow' | 'custom';
  /** Canvas background override; undefined means the theme surface color. */
  chartBg?: string;
  modified: Record<SettingsChartColorKey | 'chartBg', boolean>;
}

/** Same fallbacks as `buildChartStyles` in klineAdapter. */
export function getDefaultHighLowColor(isDark: boolean): string {
  return isDark ? '#9c9ca0' : '#5f6062';
}

export function getDefaultGridColor(isDark: boolean): string {
  return isDark ? 'rgba(255, 255, 255, 0.045)' : 'rgba(23, 24, 26, 0.06)';
}

export function resolveChartColorView(
  state: ThemeLabState,
  theme: ThemeMode,
  market: MarketColors,
): ChartColorView {
  const layer = state[theme];
  const chart = layer.chart;
  const isDark = theme === 'dark';
  const up = chart.upColor ?? layer.css['--up-color'] ?? market.upColor;
  const down = chart.downColor ?? layer.css['--down-color'] ?? market.downColor;
  const highLow = getDefaultHighLowColor(isDark);
  const modified = {} as ChartColorView['modified'];
  for (const key of SETTINGS_CHART_COLOR_KEYS) {
    modified[key] = typeof chart[key] === 'string';
  }
  modified.chartBg = Boolean(layer.css[CHART_BG_CSS_VAR]);
  const lastLineMode = chart.lastLineMode ?? (chart.lastLineColor ? 'custom' : 'follow');
  return {
    upColor: up,
    upBorderColor: chart.upBorderColor ?? up,
    upWickColor: chart.upWickColor ?? up,
    downColor: down,
    downBorderColor: chart.downBorderColor ?? down,
    downWickColor: chart.downWickColor ?? down,
    highColor: chart.highColor ?? highLow,
    lowColor: chart.lowColor ?? highLow,
    gridColor: chart.gridColor ?? getDefaultGridColor(isDark),
    lastLineColor: chart.lastLineColor ?? up,
    lastLineMode,
    chartBg: layer.css[CHART_BG_CSS_VAR],
    modified,
  };
}

function withChart(
  state: ThemeLabState,
  theme: ThemeMode,
  chart: ThemeLabChartOverrides,
): ThemeLabState {
  return { ...state, [theme]: { ...state[theme], chart } };
}

/** Sets (or clears with `undefined`) one K-line color for the given theme. */
export function setChartColor(
  state: ThemeLabState,
  theme: ThemeMode,
  key: SettingsChartColorKey,
  value: string | undefined,
): ThemeLabState {
  const chart: ThemeLabChartOverrides = { ...state[theme].chart };
  const trimmed = value?.trim();
  if (trimmed) {
    chart[key] = trimmed;
    if (key === 'lastLineColor') chart.lastLineMode = 'custom';
  } else {
    delete chart[key];
    if (key === 'lastLineColor') delete chart.lastLineMode;
  }
  return withChart(state, theme, chart);
}

/** Clears several keys at once (e.g. the whole 上涨 K 线 row). */
export function clearChartColors(
  state: ThemeLabState,
  theme: ThemeMode,
  keys: readonly SettingsChartColorKey[],
): ThemeLabState {
  const chart: ThemeLabChartOverrides = { ...state[theme].chart };
  for (const key of keys) {
    delete chart[key];
    if (key === 'lastLineColor') delete chart.lastLineMode;
  }
  return withChart(state, theme, chart);
}

/** 跟随涨跌 drops the custom color; 自定义 seeds it with the current effective color. */
export function setLastLineMode(
  state: ThemeLabState,
  theme: ThemeMode,
  mode: 'follow' | 'custom',
  seedColor: string,
): ThemeLabState {
  const chart: ThemeLabChartOverrides = { ...state[theme].chart };
  if (mode === 'follow') {
    delete chart.lastLineColor;
    delete chart.lastLineMode;
  } else {
    chart.lastLineMode = 'custom';
    chart.lastLineColor = chart.lastLineColor ?? seedColor;
  }
  return withChart(state, theme, chart);
}

export function setChartBackground(
  state: ThemeLabState,
  theme: ThemeMode,
  value: string | undefined,
): ThemeLabState {
  const css = { ...state[theme].css };
  const trimmed = value?.trim();
  if (trimmed) css[CHART_BG_CSS_VAR] = trimmed;
  else delete css[CHART_BG_CSS_VAR];
  return { ...state, [theme]: { ...state[theme], css } };
}

export function hasCustomChartColors(state: ThemeLabState, theme: ThemeMode): boolean {
  const layer = state[theme];
  return (
    SETTINGS_CHART_COLOR_KEYS.some((k) => typeof layer.chart[k] === 'string') ||
    layer.chart.lastLineMode !== undefined ||
    Boolean(layer.css[CHART_BG_CSS_VAR])
  );
}

/** 一键恢复预设: drops every K-line color this panel manages for the given theme. */
export function resetChartColors(state: ThemeLabState, theme: ThemeMode): ThemeLabState {
  const cleared = clearChartColors(state, theme, SETTINGS_CHART_COLOR_KEYS);
  return setChartBackground(cleared, theme, undefined);
}
