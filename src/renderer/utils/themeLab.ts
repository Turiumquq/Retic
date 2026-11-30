import { APP_FONT_STACK } from '../../shared/defaults.js';

export type ThemeMode = 'dark' | 'light';

export interface ThemeLabChartOverrides {
  upColor?: string;
  downColor?: string;
  upBorderColor?: string;
  downBorderColor?: string;
  upWickColor?: string;
  downWickColor?: string;
  noChangeColor?: string;
  gridColor?: string;
  axisLineColor?: string;
  tickTextColor?: string;
  crosshairLineColor?: string;
  crosshairTextBg?: string;
  crosshairTextColor?: string;
  highColor?: string;
  lowColor?: string;
  lastLineColor?: string;
  lastTagBg?: string;
  lastTagTextColor?: string;
  countdownMode?: 'follow' | 'custom';
  countdownBg?: string;
  countdownTextColor?: string;
  countdownBorderColor?: string;
  fontFamily?: string;
  axisTextSize?: number;
}

export interface ThemeLabFontOverrides {
  latinFont?: string;
  cjkFont?: string;
  numFont?: string;
  uiFontSize?: number;
  axisTextSize?: number;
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
  '--bg-shell',
  '--bg-titlebar',
  '--bg-surface',
  '--bg-surface-2',
  '--bg-elevated',
  '--bg-input',
  '--bg-hover',
  '--bg-active-row',
  '--border-subtle',
  '--border-strong',
  '--text-primary',
  '--text-secondary',
  '--text-muted',
  '--icon-fg',
  '--accent',
  '--accent-hover',
  '--accent-soft',
  '--accent-text',
  '--accent-border',
  '--up-color',
  '--up-soft',
  '--down-color',
  '--down-soft',
  '--chart-bg',
  '--replay-bar-bg',
  '--replay-bar-border',
  '--replay-bar-fg',
  '--replay-bar-muted',
  '--replay-cursor-color',
  '--extreme-tag-bg',
  '--extreme-tag-color',
  '--extreme-tag-border',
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
    'axisLineColor',
    'tickTextColor',
    'crosshairLineColor',
    'crosshairTextBg',
    'crosshairTextColor',
    'highColor',
    'lowColor',
    'lastLineColor',
    'lastTagBg',
    'lastTagTextColor',
    'countdownBg',
    'countdownTextColor',
    'countdownBorderColor',
    'fontFamily',
  ];
  for (const key of strKeys) {
    const v = src[key];
    if (typeof v === 'string' && v.trim()) {
      (out as Record<string, unknown>)[key] = v.trim();
    }
  }
  if (src.countdownMode === 'follow' || src.countdownMode === 'custom') {
    out.countdownMode = src.countdownMode;
  }
  if (
    typeof src.axisTextSize === 'number' &&
    Number.isFinite(src.axisTextSize) &&
    src.axisTextSize >= 10 &&
    src.axisTextSize <= 16
  ) {
    out.axisTextSize = src.axisTextSize;
  }
  return out;
}

function sanitizeFontOverrides(raw: unknown): ThemeLabFontOverrides {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const src = raw as Record<string, unknown>;
  const out: ThemeLabFontOverrides = {};
  if (typeof src.latinFont === 'string' && src.latinFont.trim()) {
    out.latinFont = src.latinFont.trim();
  }
  if (typeof src.cjkFont === 'string' && src.cjkFont.trim()) {
    out.cjkFont = src.cjkFont.trim();
  }
  if (typeof src.numFont === 'string' && src.numFont.trim()) {
    out.numFont = src.numFont.trim();
  }
  if (
    typeof src.uiFontSize === 'number' &&
    Number.isFinite(src.uiFontSize) &&
    src.uiFontSize >= 11 &&
    src.uiFontSize <= 15
  ) {
    out.uiFontSize = src.uiFontSize;
  }
  if (
    typeof src.axisTextSize === 'number' &&
    Number.isFinite(src.axisTextSize) &&
    src.axisTextSize >= 11 &&
    src.axisTextSize <= 14
  ) {
    out.axisTextSize = src.axisTextSize;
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

function quoteFontName(name: string): string {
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
 * UI `--up-color` / `--down-color` and font overrides when chart-specific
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
  if (!out.fontFamily && stacks.chartFont) {
    out.fontFamily = stacks.chartFont;
  }
  if (out.axisTextSize === undefined && state.fonts.axisTextSize !== undefined) {
    out.axisTextSize = state.fonts.axisTextSize;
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
