import type { Candle, Instrument, ScriptLanguage, Timeframe } from '../../shared/types.js';
import * as taLib from './ta.js';
import { detectScriptLanguage } from './pine/detect.js';
import { executePineScript, probePineScript, type ExecutePineOptions } from './pine/adapter.js';

export { detectScriptLanguage, extractPineMeta } from './pine/detect.js';
export { upgradePineV4ToV5 } from './pine/v4Upgrade.js';
export { clearPineSecurityCache } from './pine/provider.js';

export type ScriptInputType = 'int' | 'float' | 'bool' | 'string' | 'color' | 'source';

export interface ScriptInputDef {
  /** Storage key in indicator.params. */
  name: string;
  /** Optional Pine input id (e.g. in_0). */
  id?: string;
  /** Optional Pine variable identifier fallback. */
  varId?: string;
  /** Optional human-facing label (defaults to name). */
  label?: string;
  /** Input control kind (defaults to 'float' for legacy JS inputs). */
  type?: ScriptInputType;
  defaultValue: number | string | boolean;
  min?: number;
  max?: number;
  step?: number;
  options?: Array<string | number>;
  group?: string;
  inline?: string;
  tooltip?: string;
}

export type PlotLineStyleMode =
  | 'line'
  | 'linebr'
  | 'stepline'
  | 'steplinebr'
  | 'circles'
  | 'cross'
  | 'area'
  | 'areabr'
  | 'columns'
  | 'histogram';

export interface PlotLineSpec {
  kind: 'line';
  key: string;
  title: string;
  color: string;
  lineWidth: number;
  style: 'solid' | 'dashed';
  values: Array<number | null>;
  /** Optional per-bar dynamic colors (Pine). */
  colors?: Array<string | null>;
  /** Optional Pine plot style mode. */
  plotStyle?: PlotLineStyleMode;
  /** True when display=display.none (kept for fill() reference, not drawn). */
  displayNone?: boolean;
}

export interface PlotHistSpec {
  kind: 'histogram';
  key: string;
  title: string;
  color: string;
  upColor: string;
  downColor: string;
  baseValue: number;
  values: Array<number | null>;
  /** Optional per-bar dynamic colors (Pine). */
  colors?: Array<string | null>;
  plotStyle?: 'columns' | 'histogram';
  displayNone?: boolean;
}

export interface PlotCandleSpec {
  kind: 'candle' | 'bar';
  key: string;
  title: string;
  open: Array<number | null>;
  high: Array<number | null>;
  low: Array<number | null>;
  close: Array<number | null>;
  colors: Array<string | null>;
  wickColors: Array<string | null>;
  borderColors: Array<string | null>;
}

export interface PlotAreaSpec {
  a: Array<number | null>;
  b: Array<number | null>;
  color: string;
  opacity: number;
  /** Optional per-bar dynamic fill colors (Pine fill()). */
  colors?: Array<string | null>;
}

export interface HLineSpec {
  value: number;
  color: string;
  style: 'solid' | 'dashed';
  label?: string;
}

export interface BgColorSpec {
  colors: Array<string | null>;
}

export interface BarColorSpec {
  colors: Array<string | null>;
}

export type MarkerShape =
  | 'triangleUp'
  | 'triangleDown'
  | 'circle'
  | 'arrowUp'
  | 'arrowDown'
  | 'diamond'
  | 'square'
  | 'cross'
  | 'xcross'
  | 'flag'
  | 'labelUp'
  | 'labelDown'
  | 'none';

export interface MarkerSpec {
  /** Pine plotshape / plotchar title: names the marker as an alert signal. */
  title?: string;
  /** Where a Pine marker comes from: alerts list strategy fills, shapes only as a fallback. */
  source?: 'shape' | 'strategy';
  /** display.none / display.data_window, or a plotchar with nothing to draw: not on the chart. */
  offChart?: boolean;
  condition: boolean[];
  text: string;
  texts?: Array<string | null>;
  shape: MarkerShape;
  color: string;
  colors?: Array<string | null>;
  textColors?: Array<string | null>;
  position: 'aboveBar' | 'belowBar';
  location?: 'aboveBar' | 'belowBar' | 'top' | 'bottom' | 'absolute';
  /** Y-coordinates when location === 'absolute'. */
  values?: Array<number | null>;
  size?: 'tiny' | 'small' | 'normal' | 'large' | 'huge' | 'auto';
  fontSize?: number;
  forceOverlay?: boolean;
}

export interface PineLabelSpec {
  x: number;
  xloc: 'bar_index' | 'bar_time';
  y: number;
  yloc: 'price' | 'abovebar' | 'belowbar';
  text: string;
  color: string;
  textColor: string;
  style: string;
  size: 'tiny' | 'small' | 'normal' | 'large' | 'huge' | 'auto';
  textAlign: 'left' | 'center' | 'right';
  forceOverlay?: boolean;
}

export interface PineLineSpec {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  xloc: 'bar_index' | 'bar_time';
  extend: 'none' | 'left' | 'right' | 'both';
  color: string;
  style: 'solid' | 'dashed' | 'dotted';
  width: number;
  forceOverlay?: boolean;
}

export interface PineBoxSpec {
  left: number;
  top: number;
  right: number;
  bottom: number;
  xloc: 'bar_index' | 'bar_time';
  extend: 'none' | 'left' | 'right' | 'both';
  borderColor: string;
  borderWidth: number;
  borderStyle: 'solid' | 'dashed' | 'dotted';
  bgColor: string;
  text: string;
  textColor: string;
  textSize: 'tiny' | 'small' | 'normal' | 'large' | 'huge' | 'auto';
  textHAlign: 'left' | 'center' | 'right';
  textVAlign: 'top' | 'center' | 'bottom';
  forceOverlay?: boolean;
}

/** linefill.new(): the area between two lines, following their extend. */
export interface PineLinefillSpec {
  line1: PineLineSpec;
  line2: PineLineSpec;
  color: string;
}

export interface PinePolylinePointSpec {
  x: number;
  xloc: 'bar_index' | 'bar_time';
  y: number;
}

export interface PinePolylineSpec {
  points: PinePolylinePointSpec[];
  curved: boolean;
  closed: boolean;
  lineColor: string;
  fillColor: string;
  lineStyle: 'solid' | 'dashed' | 'dotted';
  lineWidth: number;
  forceOverlay?: boolean;
}

export interface PineTableCellSpec {
  text: string;
  textColor: string;
  bgColor: string;
  textHAlign: 'left' | 'center' | 'right';
  textSize: 'tiny' | 'small' | 'normal' | 'large' | 'huge' | 'auto';
}

export interface PineTableSpec {
  position: string;
  columns: number;
  rows: number;
  bgColor: string;
  frameColor: string;
  frameWidth: number;
  borderColor: string;
  borderWidth: number;
  cells: Array<Array<PineTableCellSpec | null>>;
  /** Cells joined into one: the first cell's text spreads over all of them. */
  merges?: Array<{ startCol: number; startRow: number; endCol: number; endRow: number }>;
}

/** A named condition the script exposes to alerts (alertCondition). */
export interface AlertConditionSpec {
  title: string;
  condition: boolean[];
}

export interface CompiledPlotResult {
  plots: Array<PlotLineSpec | PlotHistSpec>;
  candles?: PlotCandleSpec[];
  areas: PlotAreaSpec[];
  hlines: HLineSpec[];
  markers: MarkerSpec[];
  bgColors?: BgColorSpec[];
  barColors?: BarColorSpec[];
  labels?: PineLabelSpec[];
  lines?: PineLineSpec[];
  boxes?: PineBoxSpec[];
  tables?: PineTableSpec[];
  linefills?: PineLinefillSpec[];
  polylines?: PinePolylineSpec[];
  inputs: ScriptInputDef[];
  /** Conditions declared with alertCondition(), for alerts only (not drawn). */
  alerts?: AlertConditionSpec[];
  warnings?: string[];
  indicatorMeta?: {
    title?: string;
    overlay?: boolean;
    format?: string;
  };
}

export interface ScriptProbeResult {
  ok: boolean;
  language: ScriptLanguage;
  inputs: ScriptInputDef[];
  plots?: Array<PlotLineSpec | PlotHistSpec>;
  title?: string;
  paneType?: 'overlay' | 'sub';
  pineVersion?: number;
  declarationType?: 'indicator' | 'strategy';
  error?: string;
  line?: number;
}

export type ScriptRunResponse =
  | {
      ok: true;
      result: CompiledPlotResult;
      inputs: ScriptInputDef[];
      elapsedMs: number;
    }
  | {
      ok: false;
      error: string;
      line?: number;
    };

const DEFAULT_PALETTE = [
  '#2962ff',
  '#ff9800',
  '#ab47bc',
  '#26a69a',
  '#ef5350',
  '#26c6da',
  '#ffd54f',
  '#ec407a',
];

function normalizeSeries(
  input: Array<number | null | undefined> | number,
  len: number,
): Array<number | null> {
  if (typeof input === 'number') {
    const val = Number.isFinite(input) ? input : null;
    return Array.from({ length: len }, () => val);
  }
  if (!Array.isArray(input)) {
    return new Array<number | null>(len).fill(null);
  }
  const out = new Array<number | null>(len);
  for (let i = 0; i < len; i++) {
    const v = input[i];
    out[i] = typeof v === 'number' && Number.isFinite(v) ? v : null;
  }
  return out;
}

function normalizeCondition(input: unknown, len: number): boolean[] {
  if (!Array.isArray(input)) return new Array<boolean>(len).fill(false);
  const out = new Array<boolean>(len);
  for (let i = 0; i < len; i++) {
    out[i] = Boolean(input[i]);
  }
  return out;
}

function normalizeTextSeries(input: unknown, len: number): Array<string | null> {
  if (!Array.isArray(input)) return new Array<string | null>(len).fill(null);
  const out = new Array<string | null>(len);
  for (let i = 0; i < len; i++) {
    const v = input[i];
    if (v === null || v === undefined) {
      out[i] = null;
      continue;
    }
    const s = String(v).trim();
    out[i] = s.length > 0 ? s : null;
  }
  return out;
}

export interface ScriptSymbolInfo {
  ticker: string;
  market: string;
  exchange: string;
  timeframe?: Timeframe;
  instrument?: Pick<Instrument, 'id' | 'symbol' | 'market' | 'source' | 'secid' | 'exchange'>;
}

export function executeScript(
  code: string,
  candles: Candle[],
  paramOverrides: Record<string, number | string | boolean> = {},
  symbol?: Partial<ScriptSymbolInfo>,
): ScriptRunResponse {
  const start = performance.now();
  const len = candles.length;

  const open = new Array<number>(len);
  const high = new Array<number>(len);
  const low = new Array<number>(len);
  const close = new Array<number>(len);
  const volume = new Array<number>(len);
  const time = new Array<number>(len);
  const hl2 = new Array<number>(len);
  const hlc3 = new Array<number>(len);
  const ohlc4 = new Array<number>(len);

  for (let i = 0; i < len; i++) {
    const c = candles[i];
    open[i] = c.open;
    high[i] = c.high;
    low[i] = c.low;
    close[i] = c.close;
    volume[i] = c.volume ?? 0;
    time[i] = c.timestamp;
    hl2[i] = (c.high + c.low) / 2;
    hlc3[i] = (c.high + c.low + c.close) / 3;
    ohlc4[i] = (c.open + c.high + c.low + c.close) / 4;
  }

  const syminfo: ScriptSymbolInfo = Object.freeze({
    ticker: symbol?.ticker ?? '',
    market: symbol?.market ?? '',
    exchange: symbol?.exchange ?? '',
  });

  const inputs: ScriptInputDef[] = [];
  const seenInputs = new Set<string>();
  const plots: Array<PlotLineSpec | PlotHistSpec> = [];
  const areas: PlotAreaSpec[] = [];
  const hlines: HLineSpec[] = [];
  const markers: MarkerSpec[] = [];
  const alertConditions: AlertConditionSpec[] = [];

  const input = (
    name: string,
    defaultValue: number,
    opts?: { min?: number; max?: number; step?: number },
  ): number => {
    if (!seenInputs.has(name)) {
      seenInputs.add(name);
      inputs.push({
        name,
        defaultValue,
        min: opts?.min,
        max: opts?.max,
        step: opts?.step,
      });
    }
    const override = paramOverrides[name];
    if (typeof override === 'number' && Number.isFinite(override)) return override;
    if (typeof override === 'string' && override.trim() !== '') {
      const n = Number(override);
      if (Number.isFinite(n)) return n;
    }
    return defaultValue;
  };

  const plot = (
    series: Array<number | null | undefined> | number,
    opts?: { title?: string; color?: string; lineWidth?: number; style?: 'solid' | 'dashed' },
  ): void => {
    const idx = plots.length;
    const key = `s_${idx}`;
    const color = opts?.color || DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length];
    plots.push({
      kind: 'line',
      key,
      title: opts?.title || `Line ${idx + 1}`,
      color,
      lineWidth: typeof opts?.lineWidth === 'number' ? opts.lineWidth : 1.5,
      style: opts?.style === 'dashed' ? 'dashed' : 'solid',
      values: normalizeSeries(series, len),
    });
  };

  const plotHistogram = (
    series: Array<number | null | undefined> | number,
    opts?: {
      title?: string;
      color?: string;
      upColor?: string;
      downColor?: string;
      baseValue?: number;
    },
  ): void => {
    const idx = plots.length;
    const key = `s_${idx}`;
    const color = opts?.color || '#26a69a';
    plots.push({
      kind: 'histogram',
      key,
      title: opts?.title || `Hist ${idx + 1}`,
      color,
      upColor: opts?.upColor || opts?.color || '#26a69a',
      downColor: opts?.downColor || opts?.color || '#ef5350',
      baseValue: typeof opts?.baseValue === 'number' ? opts.baseValue : 0,
      values: normalizeSeries(series, len),
    });
  };

  const plotArea = (
    seriesA: Array<number | null | undefined> | number,
    seriesB: Array<number | null | undefined> | number,
    opts?: { color?: string; opacity?: number },
  ): void => {
    areas.push({
      a: normalizeSeries(seriesA, len),
      b: normalizeSeries(seriesB, len),
      color: opts?.color || '#2962ff',
      opacity: typeof opts?.opacity === 'number' ? Math.max(0, Math.min(1, opts.opacity)) : 0.15,
    });
  };

  const hline = (
    value: number,
    opts?: { color?: string; style?: 'solid' | 'dashed'; label?: string },
  ): void => {
    if (!Number.isFinite(value)) return;
    hlines.push({
      value,
      color: opts?.color || '#787b86',
      style: opts?.style === 'solid' ? 'solid' : 'dashed',
      label: opts?.label,
    });
  };

  const plotMarker = (
    conditionSeries: unknown,
    opts?: {
      text?: string | Array<string | number | null | undefined>;
      shape?: MarkerShape;
      color?: string;
      position?: 'aboveBar' | 'belowBar';
      fontSize?: number;
    },
  ): void => {
    const hasTextArray = Array.isArray(opts?.text);
    const fontSize =
      typeof opts?.fontSize === 'number' && Number.isFinite(opts.fontSize)
        ? Math.max(8, Math.min(28, opts.fontSize))
        : undefined;
    markers.push({
      condition: normalizeCondition(conditionSeries, len),
      text: hasTextArray ? '' : String(opts?.text ?? ''),
      texts: hasTextArray ? normalizeTextSeries(opts?.text, len) : undefined,
      shape: opts?.shape ?? 'triangleUp',
      color: opts?.color || '#ffd54f',
      position: opts?.position === 'aboveBar' ? 'aboveBar' : 'belowBar',
      fontSize,
    });
  };

  const plotLabel = (
    textsSeries: unknown,
    opts?: {
      color?: string;
      position?: 'aboveBar' | 'belowBar';
      fontSize?: number;
    },
  ): void => {
    const texts = normalizeTextSeries(textsSeries, len);
    const fontSize =
      typeof opts?.fontSize === 'number' && Number.isFinite(opts.fontSize)
        ? Math.max(8, Math.min(28, opts.fontSize))
        : undefined;
    markers.push({
      condition: texts.map((t) => t !== null && t !== ''),
      text: '',
      texts,
      shape: 'none',
      color: opts?.color || '#ff9800',
      position: opts?.position === 'aboveBar' ? 'aboveBar' : 'belowBar',
      fontSize,
    });
  };

  const alertCondition = (conditionSeries: unknown, title?: string): void => {
    const name = String(title ?? '').trim() || `条件 ${alertConditions.length + 1}`;
    if (alertConditions.some((a) => a.title === name)) return;
    alertConditions.push({ title: name, condition: normalizeCondition(conditionSeries, len) });
  };

  const envKeys = [
    'open',
    'high',
    'low',
    'close',
    'volume',
    'time',
    'hl2',
    'hlc3',
    'ohlc4',
    'bars',
    'len',
    'syminfo',
    'ta',
    'sma',
    'ema',
    'wma',
    'rma',
    'stdev',
    'highest',
    'lowest',
    'sum',
    'shift',
    'change',
    'roc',
    'rsi',
    'macd',
    'boll',
    'atr',
    'kdj',
    'crossOver',
    'crossUnder',
    'rising',
    'falling',
    'add',
    'sub',
    'mul',
    'div',
    'max',
    'min',
    'abs',
    'input',
    'plot',
    'plotHistogram',
    'plotArea',
    'hline',
    'plotMarker',
    'plotLabel',
    'alertCondition',
    // Shadow sensitive globals
    'window',
    'document',
    'globalThis',
    'self',
    'fetch',
    'XMLHttpRequest',
    'WebSocket',
    'localStorage',
    'sessionStorage',
    'indexedDB',
    'tradingAPI',
    'Function',
    'process',
    'require',
  ];

  const envValues = [
    open,
    high,
    low,
    close,
    volume,
    time,
    hl2,
    hlc3,
    ohlc4,
    candles,
    len,
    syminfo,
    taLib.ta,
    taLib.sma,
    taLib.ema,
    taLib.wma,
    taLib.rma,
    taLib.stdev,
    taLib.highest,
    taLib.lowest,
    taLib.sum,
    taLib.shift,
    taLib.change,
    taLib.roc,
    taLib.rsi,
    taLib.macd,
    taLib.boll,
    taLib.atr,
    taLib.kdj,
    taLib.crossOver,
    taLib.crossUnder,
    taLib.rising,
    taLib.falling,
    taLib.add,
    taLib.sub,
    taLib.mul,
    taLib.div,
    taLib.max,
    taLib.min,
    taLib.abs,
    input,
    plot,
    plotHistogram,
    plotArea,
    hline,
    plotMarker,
    plotLabel,
    alertCondition,
    // Shadowed globals
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
  ];

  try {
    const fn = new Function(...envKeys, `'use strict';\n${code}`);
    fn(...envValues);
    const elapsedMs = Math.max(0.01, Number((performance.now() - start).toFixed(2)));
    return {
      ok: true,
      result: { plots, areas, hlines, markers, inputs, alerts: alertConditions },
      inputs,
      elapsedMs,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    let line: number | undefined;
    if (err instanceof Error && err.stack) {
      const match = err.stack.match(/<anonymous>:(\d+):\d+/);
      if (match) {
        const rawLine = Number(match[1]);
        // Function constructor adds 2 wrapper lines before user code ('use strict'; line)
        if (Number.isFinite(rawLine) && rawLine > 2) {
          line = rawLine - 3;
        }
      }
    }
    return {
      ok: false,
      error: msg,
      line,
    };
  }
}

function signalName(text: string, index: number): string {
  return text.trim() || `信号 ${index + 1}`;
}

/**
 * The signals a script offers to alerts, by name. Pine follows TradingView: the script's
 * alertcondition() / alert() calls and strategy fills; shapes drawn on the chart stand in
 * only when the script declares no alerts. JS scripts offer their markers and alertCondition().
 */
export function scriptSignals(
  result: CompiledPlotResult,
  language: ScriptLanguage,
): Record<string, boolean[]> {
  const signals: Record<string, boolean[]> = {};
  const add = (name: string, condition: boolean[]) => {
    if (!signals[name]) signals[name] = condition;
  };
  const alerts = result.alerts ?? [];
  if (language === 'pine') {
    for (const a of alerts) add(a.title, a.condition);
    result.markers.forEach((m, i) => {
      if (m.source === 'strategy') add(signalName(m.text, i), m.condition);
    });
    if (alerts.length === 0) {
      result.markers.forEach((m, i) => {
        if (m.source === 'shape' && !m.offChart) add(signalName(m.title ?? m.text, i), m.condition);
      });
    }
  } else {
    result.markers.forEach((m, i) => add(signalName(m.title ?? m.text, i), m.condition));
    for (const a of alerts) add(a.title, a.condition);
  }
  return signals;
}

/**
 * Synchronous probe for both JS and Pine scripts: parses/compiles and returns
 * input definitions, declaration metadata (title/overlay), and syntax errors.
 */
export function probeScript(
  code: string,
  explicitLanguage?: ScriptLanguage,
): ScriptProbeResult {
  const language = detectScriptLanguage(code, explicitLanguage);
  if (language === 'pine') {
    return probePineScript(code);
  }
  const res = executeScript(code, []);
  if (!res.ok) {
    return {
      ok: false,
      language: 'js',
      inputs: [],
      error: res.error,
      line: res.line,
    };
  }
  return {
    ok: true,
    language: 'js',
    inputs: res.inputs,
    plots: res.result.plots,
  };
}

/**
 * Unified async execution entry point for both JS and Pine Script (v4/v5/v6).
 * JS scripts run synchronously under the hood; Pine scripts run via PineTS.
 */
export async function executeScriptAsync(
  code: string,
  candles: Candle[],
  paramOverrides: Record<string, number | string | boolean> = {},
  symbol?: Partial<ScriptSymbolInfo>,
  options?: ExecutePineOptions & { language?: ScriptLanguage },
): Promise<ScriptRunResponse> {
  const language = detectScriptLanguage(code, options?.language);
  if (language === 'pine') {
    return executePineScript(code, candles, paramOverrides, symbol, options);
  }
  return executeScript(code, candles, paramOverrides, symbol);
}
