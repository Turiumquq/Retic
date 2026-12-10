import type { Candle } from '../../shared/types.js';
import * as taLib from './ta.js';

export interface ScriptInputDef {
  name: string;
  defaultValue: number;
  min?: number;
  max?: number;
  step?: number;
}

export interface PlotLineSpec {
  kind: 'line';
  key: string;
  title: string;
  color: string;
  lineWidth: number;
  style: 'solid' | 'dashed';
  values: Array<number | null>;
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
}

export interface PlotAreaSpec {
  a: Array<number | null>;
  b: Array<number | null>;
  color: string;
  opacity: number;
}

export interface HLineSpec {
  value: number;
  color: string;
  style: 'solid' | 'dashed';
  label?: string;
}

export type MarkerShape =
  | 'triangleUp'
  | 'triangleDown'
  | 'circle'
  | 'arrowUp'
  | 'arrowDown'
  | 'none';

export interface MarkerSpec {
  condition: boolean[];
  text: string;
  texts?: Array<string | null>;
  shape: MarkerShape;
  color: string;
  position: 'aboveBar' | 'belowBar';
  fontSize?: number;
}

/** A named condition the script exposes to alerts (alertCondition). */
export interface AlertConditionSpec {
  title: string;
  condition: boolean[];
}

export interface CompiledPlotResult {
  plots: Array<PlotLineSpec | PlotHistSpec>;
  areas: PlotAreaSpec[];
  hlines: HLineSpec[];
  markers: MarkerSpec[];
  inputs: ScriptInputDef[];
  /** Conditions declared with alertCondition(), for alerts only (not drawn). */
  alerts?: AlertConditionSpec[];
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
