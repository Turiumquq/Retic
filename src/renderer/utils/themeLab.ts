import { APP_FONT_STACK } from '../../shared/defaults.js';

export type ThemeMode = 'dark' | 'light';
export type FontWeightPreset = 'normal' | '500' | '600';

export interface ThemeLabChartOverrides {
  // Candle bars
  upColor?: string;
  downColor?: string;
  upBorderColor?: string;
  downBorderColor?: string;
  upWickColor?: string;
  downWickColor?: string;
  noChangeColor?: string;

  // Grid & separators & line/area
  gridColor?: string;
  separatorColor?: string;
  lineColor?: string;
  areaVwapColor?: string;
  areaBaselineColor?: string;

  // Shared legacy axis fallbacks (backward compatible)
  axisLineColor?: string;
  tickTextColor?: string;

  // Y-axis (price scale)
  yAxisLineColor?: string;
  yAxisTickLineColor?: string;
  yAxisTickTextColor?: string;
  yAxisFont?: string;
  yAxisSize?: number;
  yAxisWeight?: FontWeightPreset;

  // X-axis (time scale)
  xAxisLineColor?: string;
  xAxisTickLineColor?: string;
  xAxisTickTextColor?: string;
  xAxisFont?: string;
  xAxisSize?: number;
  xAxisWeight?: FontWeightPreset;

  // Crosshair lines & price/time pills
  crosshairLineColor?: string;
  crosshairTextBg?: string;
  crosshairTextColor?: string;
  crosshairPriceBg?: string;
  crosshairPriceColor?: string;
  crosshairPriceFont?: string;
  crosshairPriceSize?: number;
  crosshairPriceWeight?: FontWeightPreset;
  crosshairTimeBg?: string;
  crosshairTimeColor?: string;
  crosshairTimeFont?: string;
  crosshairTimeSize?: number;
  crosshairTimeWeight?: FontWeightPreset;

  // Selected drawing overlay axis tags (X-axis timestamp & Y-axis price pills)
  overlayTagBg?: string;
  overlayTagColor?: string;

  // High/Low canvas marks
  highColor?: string;
  lowColor?: string;
  highLowFont?: string;
  highLowSize?: number;

  // Latest price line & pill box
  lastLineMode?: 'follow' | 'custom';
  lastLineColor?: string;
  lastTagMode?: 'follow' | 'custom';
  lastTagBg?: string;
  lastTagTextColor?: string;
  lastTagBorderColor?: string;
  lastTagRadius?: number;
  lastTagPadX?: number;
  lastTagPadY?: number;
  lastPriceFont?: string;
  lastPriceSize?: number;
  lastPriceWeight?: FontWeightPreset;

  // Bar countdown pill box
  countdownMode?: 'follow' | 'custom';
  countdownBg?: string;
  countdownTextColor?: string;
  countdownBorderColor?: string;
  countdownGap?: number;
  countdownRadius?: number;
  countdownPadY?: number;
  countdownFont?: string;
  countdownSize?: number;
  countdownWeight?: FontWeightPreset;

  // Global chart font fallbacks
  fontFamily?: string;
  axisTextSize?: number;
}

export interface ThemeLabFontOverrides {
  // Global UI & numeric stacks
  latinFont?: string;
  cjkFont?: string;
  numFont?: string;
  uiFontSize?: number;
  axisTextSize?: number;

  // Granular axis & tag fonts / sizes / weights
  yAxisFont?: string;
  yAxisSize?: number;
  yAxisWeight?: FontWeightPreset;

  lastPriceFont?: string;
  lastPriceSize?: number;
  lastPriceWeight?: FontWeightPreset;

  countdownFont?: string;
  countdownSize?: number;
  countdownWeight?: FontWeightPreset;

  xAxisFont?: string;
  xAxisSize?: number;
  xAxisWeight?: FontWeightPreset;

  crosshairPriceFont?: string;
  crosshairPriceSize?: number;
  crosshairPriceWeight?: FontWeightPreset;

  crosshairTimeFont?: string;
  crosshairTimeSize?: number;
  crosshairTimeWeight?: FontWeightPreset;

  highLowFont?: string;
  highLowSize?: number;

  extremeTagFont?: string;
  extremeTagSize?: number;
  extremeTagWeight?: FontWeightPreset;

  statusbarFont?: string;
  statusbarSize?: number;

  replayBarFont?: string;
  replayBarSize?: number;
  hudFont?: string;
  hudSize?: number;

  fundFont?: string;
  fundSize?: number;
  fundTitleSize?: number;
  fundChipSize?: number;
  fundNumFont?: string;
  fundNumSize?: number;
}

export interface ThemeLabThemeLayer {
  css: Record<string, string>;
  chart: ThemeLabChartOverrides;
}

export interface ThemeLabState {
  dark: ThemeLabThemeLayer;
  light: ThemeLabThemeLayer;
  fonts: ThemeLabFontOverrides;
}

export interface ThemeLabExportPayload {
  version: 1;
  activeTheme: ThemeMode;
  colorScheme: string;
  accentPreset: string;
  dark: ThemeLabThemeLayer;
  light: ThemeLabThemeLayer;
  fonts: ThemeLabFontOverrides;
}

const STORAGE_KEY = 'antitrade.themeLab.v1';

const MANAGED_CSS_VARS = [
  // Core UI surfaces & text
  '--bg-shell',
  '--bg-titlebar',
  '--bg-surface',
  '--bg-surface-2',
  '--bg-elevated',
  '--bg-input',
  '--bg-subtle',
  '--bg-hover',
  '--bg-active-row',
  '--bg-footer',
  '--border-subtle',
  '--border-row',
  '--border-strong',
  '--text-primary',
  '--text-secondary',
  '--text-muted',
  '--icon-fg',
  '--scrollbar-thumb',
  '--accent',
  '--accent-hover',
  '--accent-fg',
  '--accent-soft',
  '--accent-text',
  '--accent-border',
  '--up-color',
  '--up-soft',
  '--down-color',
  '--down-soft',

  // Chart canvas, HUD, hover card, watermark
  '--chart-bg',
  '--bg-hud',
  '--bg-hud-hover',
  '--hud-font',
  '--tooltip-bg',
  '--tooltip-border',
  '--watermark-color',
  '--watermark-opacity',

  // Bottom status bar (below time axis)
  '--statusbar-bg',
  '--statusbar-border',
  '--statusbar-fg',
  '--statusbar-active-bg',
  '--statusbar-active-fg',
  '--statusbar-font',
  '--statusbar-font-size',

  // Replay bar
  '--replay-bar-bg',
  '--replay-bar-border',
  '--replay-bar-fg',
  '--replay-bar-muted',
  '--replay-cursor-color',
  '--replay-bar-font',
  '--replay-bar-size',
  '--hud-size',

  // Price axis extreme tags
  '--extreme-tag-bg',
  '--extreme-tag-color',
  '--extreme-tag-border',
  '--extreme-tag-font',
  '--extreme-tag-size',
  '--extreme-tag-weight',

  // Company / fundamentals panel
  '--fund-drawer-bg',
  '--fund-card-bg',
  '--fund-card-hover-bg',
  '--fund-card-border',
  '--bento-spotlight',
  '--amber',
  '--market-blue',
  '--seg-0',
  '--seg-1',
  '--seg-2',
  '--seg-3',
  '--seg-4',
  '--seg-5',
  '--seg-6',
  '--seg-7',
  '--fund-font',
  '--fund-font-size',
  '--fund-title-size',
  '--fund-chip-size',
  '--fund-num-font',
  '--fund-num-size',

  // Global typography
  '--font-cjk',
  '--font-sans',
  '--font-mono',
  '--ui-font-size',
  '--ui-font-sm',
  '--ui-font-xs',
  '--ui-font-lg',
  '--ui-font-title',
  '--ui-font-xl',
  '--axis-font-size',
] as const;

export interface UiFontScaleTokens {
  base: string;
  sm: string;
  xs: string;
  lg: string;
  title: string;
  xl: string;
}

/**
 * Maps a body font size preset (12 / 12.5 / 13 / 14) to discrete integer/half-step
 * tokens that never fall below 11px and never produce 11.5px / 13.5px half-steps.
 */
export function resolveUiFontScale(uiFontSize: number): UiFontScaleTokens {
  if (uiFontSize <= 12) {
    return { base: '12px', sm: '11px', xs: '11px', lg: '12px', title: '13px', xl: '14px' };
  }
  if (uiFontSize < 13) {
    return { base: '12.5px', sm: '12px', xs: '11px', lg: '13px', title: '14px', xl: '15px' };
  }
  if (uiFontSize < 14) {
    return { base: '13px', sm: '13px', xs: '12px', lg: '14px', title: '15px', xl: '16px' };
  }
  return { base: '14px', sm: '14px', xs: '12px', lg: '15px', title: '16px', xl: '17px' };
}

export function createEmptyThemeLabState(): ThemeLabState {
  return {
    dark: { css: {}, chart: {} },
    light: { css: {}, chart: {} },
    fonts: {},
  };
}

let cachedState: ThemeLabState | null = null;

function sanitizeRecord(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string' && v.trim()) {
      out[k] = v.trim();
    }
  }
  return out;
}

function parseWeight(v: unknown): FontWeightPreset | undefined {
  return v === 'normal' || v === '500' || v === '600' ? v : undefined;
}

function parseNum(v: unknown, min: number, max: number): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max) {
    return v;
  }
  return undefined;
}

function sanitizeChartOverrides(raw: unknown): ThemeLabChartOverrides {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const src = raw as Record<string, unknown>;
  const out: ThemeLabChartOverrides = {};
  const strKeys: Array<keyof ThemeLabChartOverrides> = [
    'upColor',
    'downColor',
    'upBorderColor',
    'downBorderColor',
    'upWickColor',
    'downWickColor',
    'noChangeColor',
    'gridColor',
    'separatorColor',
    'lineColor',
    'areaVwapColor',
    'areaBaselineColor',
    'axisLineColor',
    'tickTextColor',
    'yAxisLineColor',
    'yAxisTickLineColor',
    'yAxisTickTextColor',
    'yAxisFont',
    'xAxisLineColor',
    'xAxisTickLineColor',
    'xAxisTickTextColor',
    'xAxisFont',
    'crosshairLineColor',
    'crosshairTextBg',
    'crosshairTextColor',
    'crosshairPriceBg',
    'crosshairPriceColor',
    'crosshairPriceFont',
    'crosshairTimeBg',
    'crosshairTimeColor',
    'crosshairTimeFont',
    'overlayTagBg',
    'overlayTagColor',
    'highColor',
    'lowColor',
    'highLowFont',
    'lastLineColor',
    'lastTagBg',
    'lastTagTextColor',
    'lastTagBorderColor',
    'lastPriceFont',
    'countdownBg',
    'countdownTextColor',
    'countdownBorderColor',
    'countdownFont',
    'fontFamily',
  ];
  for (const key of strKeys) {
    const v = src[key];
    if (typeof v === 'string' && v.trim()) {
      (out as Record<string, unknown>)[key] = v.trim();
    }
  }
  if (src.lastLineMode === 'follow' || src.lastLineMode === 'custom') {
    out.lastLineMode = src.lastLineMode;
  }
  if (src.lastTagMode === 'follow' || src.lastTagMode === 'custom') {
    out.lastTagMode = src.lastTagMode;
  }
  if (src.countdownMode === 'follow' || src.countdownMode === 'custom') {
    out.countdownMode = src.countdownMode;
  }

  const numFields: Array<[keyof ThemeLabChartOverrides, number, number]> = [
    ['axisTextSize', 10, 16],
    ['yAxisSize', 10, 16],
    ['xAxisSize', 10, 16],
    ['lastPriceSize', 10, 16],
    ['countdownSize', 10, 16],
    ['crosshairPriceSize', 10, 16],
    ['crosshairTimeSize', 10, 16],
    ['highLowSize', 10, 16],
    ['lastTagRadius', 0, 8],
    ['lastTagPadX', 2, 12],
    ['lastTagPadY', 0, 8],
    ['countdownGap', 0, 8],
    ['countdownRadius', 0, 8],
    ['countdownPadY', 0, 8],
  ];
  for (const [k, min, max] of numFields) {
    const n = parseNum(src[k], min, max);
    if (n !== undefined) (out as Record<string, unknown>)[k] = n;
  }

  const weightFields: Array<keyof ThemeLabChartOverrides> = [
    'yAxisWeight',
    'xAxisWeight',
    'lastPriceWeight',
    'countdownWeight',
    'crosshairPriceWeight',
    'crosshairTimeWeight',
  ];
  for (const k of weightFields) {
    const w = parseWeight(src[k]);
    if (w) (out as Record<string, unknown>)[k] = w;
  }

  return out;
}

function sanitizeFontOverrides(raw: unknown): ThemeLabFontOverrides {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const src = raw as Record<string, unknown>;
  const out: ThemeLabFontOverrides = {};
  const strFields: Array<keyof ThemeLabFontOverrides> = [
    'latinFont',
    'cjkFont',
    'numFont',
    'yAxisFont',
    'lastPriceFont',
    'countdownFont',
    'xAxisFont',
    'crosshairPriceFont',
    'crosshairTimeFont',
    'highLowFont',
    'extremeTagFont',
    'statusbarFont',
    'replayBarFont',
    'hudFont',
    'fundFont',
    'fundNumFont',
  ];
  for (const key of strFields) {
    const v = src[key];
    if (typeof v === 'string' && v.trim()) {
      (out as Record<string, unknown>)[key] = v.trim();
    }
  }

  const numFields: Array<[keyof ThemeLabFontOverrides, number, number]> = [
    ['uiFontSize', 11, 15],
    ['axisTextSize', 10, 16],
    ['yAxisSize', 10, 16],
    ['lastPriceSize', 10, 16],
    ['countdownSize', 10, 16],
    ['xAxisSize', 10, 16],
    ['crosshairPriceSize', 10, 16],
    ['crosshairTimeSize', 10, 16],
    ['highLowSize', 10, 16],
    ['extremeTagSize', 10, 16],
    ['statusbarSize', 10, 15],
    ['replayBarSize', 10, 16],
    ['hudSize', 10, 16],
    ['fundTitleSize', 12, 22],
    ['fundChipSize', 11, 18],
    ['fundSize', 11, 16],
    ['fundNumSize', 14, 30],
  ];
  for (const [k, min, max] of numFields) {
    const n = parseNum(src[k], min, max);
    if (n !== undefined) (out as Record<string, unknown>)[k] = n;
  }

  const weightFields: Array<keyof ThemeLabFontOverrides> = [
    'yAxisWeight',
    'lastPriceWeight',
    'countdownWeight',
    'xAxisWeight',
    'crosshairPriceWeight',
    'crosshairTimeWeight',
    'extremeTagWeight',
  ];
  for (const k of weightFields) {
    const w = parseWeight(src[k]);
    if (w) (out as Record<string, unknown>)[k] = w;
  }

  return out;
}

export function sanitizeThemeLabState(raw: unknown): ThemeLabState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createEmptyThemeLabState();
  }
  const obj = raw as Record<string, unknown>;
  const parseLayer = (layerRaw: unknown): ThemeLabThemeLayer => {
    if (!layerRaw || typeof layerRaw !== 'object' || Array.isArray(layerRaw)) {
      return { css: {}, chart: {} };
    }
    const l = layerRaw as Record<string, unknown>;
    return {
      css: sanitizeRecord(l.css),
      chart: sanitizeChartOverrides(l.chart),
    };
  };
  return {
    dark: parseLayer(obj.dark),
    light: parseLayer(obj.light),
    fonts: sanitizeFontOverrides(obj.fonts),
  };
}

export function loadThemeLabState(): ThemeLabState {
  if (cachedState) return cachedState;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        cachedState = sanitizeThemeLabState(JSON.parse(raw));
        return cachedState;
      }
    }
  } catch {
    // ignore malformed localStorage
  }
  cachedState = createEmptyThemeLabState();
  return cachedState;
}

export function saveThemeLabState(next: ThemeLabState): void {
  cachedState = next;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const hasAny =
        Object.keys(next.dark.css).length > 0 ||
        Object.keys(next.dark.chart).length > 0 ||
        Object.keys(next.light.css).length > 0 ||
        Object.keys(next.light.chart).length > 0 ||
        Object.keys(next.fonts).length > 0;
      if (hasAny) {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } else {
        window.localStorage.removeItem(STORAGE_KEY);
      }
    }
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Saves a new Theme Lab state and applies it to the document. Callers outside the
 * Theme Lab panel (e.g. 设置 → K 线颜色) must also bump `themeLabRev` so charts restyle.
 */
export function commitThemeLabState(next: ThemeLabState, resolvedTheme: ThemeMode): void {
  saveThemeLabState(next);
  applyThemeLabToDocument(next, resolvedTheme);
}

export function quoteFontName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '';
  if (
    trimmed.includes(',') ||
    trimmed.startsWith("'") ||
    trimmed.startsWith('"') ||
    /^(sans-serif|serif|monospace|system-ui|ui-sans-serif|ui-monospace)$/i.test(trimmed)
  ) {
    return trimmed;
  }
  return `'${trimmed.replace(/'/g, "\\'")}'`;
}

export function buildSingleFontStack(primary: string | undefined, fallback: string): string | undefined {
  if (!primary || !primary.trim()) return undefined;
  return `${quoteFontName(primary)}, ${fallback}`;
}

export function buildFontStacks(fonts: ThemeLabFontOverrides): {
  cjk?: string;
  sans?: string;
  mono?: string;
  chartFont?: string;
} {
  const hasLatin = Boolean(fonts.latinFont);
  const hasCjk = Boolean(fonts.cjkFont);
  const hasNum = Boolean(fonts.numFont);
  if (!hasLatin && !hasCjk && !hasNum) return {};

  const defaultCjk = "'MiSans', 'HarmonyOS Sans SC', 'Microsoft YaHei UI', 'PingFang SC', sans-serif";
  const cjk = hasCjk ? `${quoteFontName(fonts.cjkFont!)}, ${defaultCjk}` : defaultCjk;
  const latin = hasLatin ? quoteFontName(fonts.latinFont!) : "'Inter Variable'";
  const sans = `${latin}, ${cjk}`;
  const mono = hasNum ? `${quoteFontName(fonts.numFont!)}, ${sans}` : sans;
  return {
    cjk: hasCjk ? cjk : undefined,
    sans: hasLatin || hasCjk ? sans : undefined,
    mono: hasNum || hasLatin || hasCjk ? mono : undefined,
    chartFont: mono || APP_FONT_STACK.num,
  };
}

function hexToRgbaSafe(hex: string, alpha: number): string | null {
  const m = hex.trim().match(/^#([0-9a-fA-F]{6})$/);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/**
 * Applies the active theme layer & font overrides to `document.documentElement`.
 * Clears any previously set lab variables that are no longer overridden.
 */
export function applyThemeLabToDocument(
  state: ThemeLabState,
  resolvedTheme: ThemeMode,
): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const layer = state[resolvedTheme];
  const isDark = resolvedTheme === 'dark';

  const toApply = new Map<string, string>();

  for (const [k, v] of Object.entries(layer.css)) {
    if (v) toApply.set(k, v);
  }

  // Derive soft / border companions automatically when base color is overridden
  if (layer.css['--up-color'] && !layer.css['--up-soft']) {
    const soft = hexToRgbaSafe(layer.css['--up-color'], isDark ? 0.14 : 0.11);
    if (soft) toApply.set('--up-soft', soft);
  }
  if (layer.css['--down-color'] && !layer.css['--down-soft']) {
    const soft = hexToRgbaSafe(layer.css['--down-color'], isDark ? 0.14 : 0.11);
    if (soft) toApply.set('--down-soft', soft);
  }
  if (layer.css['--accent']) {
    if (!layer.css['--accent-soft']) {
      const soft = hexToRgbaSafe(layer.css['--accent'], isDark ? 0.16 : 0.1);
      if (soft) toApply.set('--accent-soft', soft);
    }
    if (!layer.css['--accent-border']) {
      const bdr = hexToRgbaSafe(layer.css['--accent'], isDark ? 0.45 : 0.36);
      if (bdr) toApply.set('--accent-border', bdr);
    }
  }

  const stacks = buildFontStacks(state.fonts);
  const baseSans = stacks.sans ?? APP_FONT_STACK.sans;
  const baseMono = stacks.mono ?? APP_FONT_STACK.num;
  if (stacks.cjk) toApply.set('--font-cjk', stacks.cjk);
  if (stacks.sans) toApply.set('--font-sans', stacks.sans);
  if (stacks.mono) toApply.set('--font-mono', stacks.mono);
  if (state.fonts.uiFontSize) {
    const scale = resolveUiFontScale(state.fonts.uiFontSize);
    toApply.set('--ui-font-size', scale.base);
    toApply.set('--ui-font-sm', scale.sm);
    toApply.set('--ui-font-xs', scale.xs);
    toApply.set('--ui-font-lg', scale.lg);
    toApply.set('--ui-font-title', scale.title);
    toApply.set('--ui-font-xl', scale.xl);
  }
  if (state.fonts.axisTextSize) {
    toApply.set('--axis-font-size', `${state.fonts.axisTextSize}px`);
  }

  // Granular CSS typography overrides
  const extremeFont = buildSingleFontStack(state.fonts.extremeTagFont, baseMono);
  if (extremeFont) toApply.set('--extreme-tag-font', extremeFont);
  if (state.fonts.extremeTagSize) toApply.set('--extreme-tag-size', `${state.fonts.extremeTagSize}px`);
  if (state.fonts.extremeTagWeight) toApply.set('--extreme-tag-weight', state.fonts.extremeTagWeight);

  const statusbarFont = buildSingleFontStack(state.fonts.statusbarFont, baseMono);
  if (statusbarFont) toApply.set('--statusbar-font', statusbarFont);
  if (state.fonts.statusbarSize) toApply.set('--statusbar-font-size', `${state.fonts.statusbarSize}px`);

  const replayBarFont = buildSingleFontStack(state.fonts.replayBarFont, baseSans);
  if (replayBarFont) toApply.set('--replay-bar-font', replayBarFont);
  if (state.fonts.replayBarSize) toApply.set('--replay-bar-size', `${state.fonts.replayBarSize}px`);

  const hudFont = buildSingleFontStack(state.fonts.hudFont, baseMono);
  if (hudFont) toApply.set('--hud-font', hudFont);
  if (state.fonts.hudSize) toApply.set('--hud-size', `${state.fonts.hudSize}px`);

  const fundFont = buildSingleFontStack(state.fonts.fundFont, baseSans);
  if (fundFont) toApply.set('--fund-font', fundFont);
  if (state.fonts.fundSize) toApply.set('--fund-font-size', `${state.fonts.fundSize}px`);
  if (state.fonts.fundTitleSize) toApply.set('--fund-title-size', `${state.fonts.fundTitleSize}px`);
  if (state.fonts.fundChipSize) toApply.set('--fund-chip-size', `${state.fonts.fundChipSize}px`);
  const fundNumFont = buildSingleFontStack(state.fonts.fundNumFont, baseMono);
  if (fundNumFont) toApply.set('--fund-num-font', fundNumFont);
  if (state.fonts.fundNumSize) toApply.set('--fund-num-size', `${state.fonts.fundNumSize}px`);

  for (const key of MANAGED_CSS_VARS) {
    const val = toApply.get(key);
    if (val !== undefined) {
      root.style.setProperty(key, val);
    } else {
      root.style.removeProperty(key);
    }
  }
}

/**
 * Resolves effective K-line chart overrides for `buildChartStyles`, cascading
 * UI `--up-color` / `--down-color` and granular font overrides when chart-specific
 * overrides are not separately specified.
 */
export function resolveActiveChartOverrides(
  state: ThemeLabState,
  resolvedTheme: ThemeMode,
): ThemeLabChartOverrides | undefined {
  const layer = state[resolvedTheme];
  const out: ThemeLabChartOverrides = { ...layer.chart };

  if (!out.upColor && layer.css['--up-color']) {
    out.upColor = layer.css['--up-color'];
  }
  if (!out.downColor && layer.css['--down-color']) {
    out.downColor = layer.css['--down-color'];
  }

  const stacks = buildFontStacks(state.fonts);
  const baseChartFont = out.fontFamily ?? stacks.chartFont ?? APP_FONT_STACK.num;
  if (!out.fontFamily && stacks.chartFont) {
    out.fontFamily = stacks.chartFont;
  }
  if (out.axisTextSize === undefined && state.fonts.axisTextSize !== undefined) {
    out.axisTextSize = state.fonts.axisTextSize;
  }

  // Cascade granular font / size / weight from `state.fonts` into chart overrides
  const applyFont = (
    chartKey: keyof ThemeLabChartOverrides,
    fontVal: string | undefined,
    fallback: string,
  ) => {
    const existing = out[chartKey] as string | undefined;
    if (existing) {
      (out as Record<string, unknown>)[chartKey] = buildSingleFontStack(existing, fallback) ?? existing;
    } else if (fontVal) {
      (out as Record<string, unknown>)[chartKey] = buildSingleFontStack(fontVal, fallback);
    }
  };

  applyFont('yAxisFont', state.fonts.yAxisFont, baseChartFont);
  const yFallback = out.yAxisFont ?? baseChartFont;
  applyFont('lastPriceFont', state.fonts.lastPriceFont, yFallback);
  const lastFallback = out.lastPriceFont ?? yFallback;
  applyFont('countdownFont', state.fonts.countdownFont, lastFallback);
  applyFont('xAxisFont', state.fonts.xAxisFont, baseChartFont);
  const xFallback = out.xAxisFont ?? baseChartFont;
  applyFont('crosshairPriceFont', state.fonts.crosshairPriceFont, yFallback);
  applyFont('crosshairTimeFont', state.fonts.crosshairTimeFont, xFallback);
  applyFont('highLowFont', state.fonts.highLowFont, yFallback);

  if (out.yAxisSize === undefined && state.fonts.yAxisSize !== undefined) {
    out.yAxisSize = state.fonts.yAxisSize;
  }
  if (out.yAxisWeight === undefined && state.fonts.yAxisWeight !== undefined) {
    out.yAxisWeight = state.fonts.yAxisWeight;
  }
  if (out.lastPriceSize === undefined && state.fonts.lastPriceSize !== undefined) {
    out.lastPriceSize = state.fonts.lastPriceSize;
  }
  if (out.lastPriceWeight === undefined && state.fonts.lastPriceWeight !== undefined) {
    out.lastPriceWeight = state.fonts.lastPriceWeight;
  }
  if (out.countdownSize === undefined && state.fonts.countdownSize !== undefined) {
    out.countdownSize = state.fonts.countdownSize;
  }
  if (out.countdownWeight === undefined && state.fonts.countdownWeight !== undefined) {
    out.countdownWeight = state.fonts.countdownWeight;
  }
  if (out.xAxisSize === undefined && state.fonts.xAxisSize !== undefined) {
    out.xAxisSize = state.fonts.xAxisSize;
  }
  if (out.xAxisWeight === undefined && state.fonts.xAxisWeight !== undefined) {
    out.xAxisWeight = state.fonts.xAxisWeight;
  }
  if (out.crosshairPriceSize === undefined && state.fonts.crosshairPriceSize !== undefined) {
    out.crosshairPriceSize = state.fonts.crosshairPriceSize;
  }
  if (out.crosshairPriceWeight === undefined && state.fonts.crosshairPriceWeight !== undefined) {
    out.crosshairPriceWeight = state.fonts.crosshairPriceWeight;
  }
  if (out.crosshairTimeSize === undefined && state.fonts.crosshairTimeSize !== undefined) {
    out.crosshairTimeSize = state.fonts.crosshairTimeSize;
  }
  if (out.crosshairTimeWeight === undefined && state.fonts.crosshairTimeWeight !== undefined) {
    out.crosshairTimeWeight = state.fonts.crosshairTimeWeight;
  }
  if (out.highLowSize === undefined && state.fonts.highLowSize !== undefined) {
    out.highLowSize = state.fonts.highLowSize;
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

export function buildThemeLabExportJson(
  state: ThemeLabState,
  meta: { activeTheme: ThemeMode; colorScheme: string; accentPreset: string },
): string {
  const payload: ThemeLabExportPayload = {
    version: 1,
    activeTheme: meta.activeTheme,
    colorScheme: meta.colorScheme,
    accentPreset: meta.accentPreset,
    dark: state.dark,
    light: state.light,
    fonts: state.fonts,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseThemeLabImportJson(raw: string): ThemeLabState | null {
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return sanitizeThemeLabState(parsed);
  } catch {
    return null;
  }
}

/** Parse any CSS color string (hex / hex8 / rgb / rgba) into hex (#rrggbb) + alpha (0..1). */
export function parseCssColor(raw: string): { hex: string; alpha: number } {
  const s = raw.trim();
  const hex8 = s.match(/^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})$/);
  if (hex8) {
    return {
      hex: `#${hex8[1].toLowerCase()}`,
      alpha: Math.round((parseInt(hex8[2], 16) / 255) * 100) / 100,
    };
  }
  const hex6 = s.match(/^#([0-9a-fA-F]{6})$/);
  if (hex6) return { hex: `#${hex6[1].toLowerCase()}`, alpha: 1 };
  const hex3 = s.match(/^#([0-9a-fA-F]{3})$/);
  if (hex3) {
    const [r, g, b] = hex3[1].split('');
    return { hex: `#${r}${r}${g}${g}${b}${b}`.toLowerCase(), alpha: 1 };
  }
  const rgba = s.match(
    /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d*(?:\.\d+)?))?\s*\)$/i,
  );
  if (rgba) {
    const clamp255 = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
    const toHex = (n: number) => clamp255(n).toString(16).padStart(2, '0');
    const r = toHex(Number(rgba[1]));
    const g = toHex(Number(rgba[2]));
    const b = toHex(Number(rgba[3]));
    const a =
      rgba[4] !== undefined && rgba[4] !== ''
        ? Math.max(0, Math.min(1, Number(rgba[4])))
        : 1;
    return { hex: `#${r}${g}${b}`, alpha: a };
  }
  return { hex: '#808080', alpha: 1 };
}

export function formatCssColor(hex: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, Math.round(alpha * 100) / 100));
  if (a >= 0.995) return hex.toLowerCase();
  const rgba = hexToRgbaSafe(hex, a);
  return rgba ?? hex.toLowerCase();
}
