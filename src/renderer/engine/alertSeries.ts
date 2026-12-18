import { dispose, init, type Indicator, type KLineData } from 'klinecharts';
import type {
  AlertIndicatorRef,
  AlertOperand,
  BarAlertCondition,
  Candle,
  CustomScript,
  Instrument,
  PriceAlert,
  Timeframe,
} from '../../shared/types.js';
import {
  conditionIndicators,
  indicatorRefKey,
  operandIndicator,
  type BarFrame,
} from '../../shared/alertEngine.js';
import { BUILTIN_INDICATORS } from './builtins.js';
import { detectScriptLanguage, executeScriptAsync, scriptSignals } from './scriptEngine.js';

/** One output line of an indicator. */
export interface IndicatorLineInfo {
  key: string;
  title: string;
  /** Histogram-like figures (MACD 柱, VOL) draw as bars in the alert card. */
  bar: boolean;
}

export interface IndicatorOutput {
  lines: IndicatorLineInfo[];
  values: Record<string, Array<number | null>>;
  /** Script signals: marker texts and alertCondition titles. */
  signals: Record<string, boolean[]>;
}

interface BuiltinTemplate {
  calc: Indicator['calc'];
  figures: Indicator['figures'];
  regenerateFigures: Indicator['regenerateFigures'];
}

const templates = new Map<string, BuiltinTemplate | null>();

/**
 * The klinecharts template of a built-in indicator, read from a throwaway
 * off-screen chart, so alerts compute exactly what the chart draws.
 */
function builtinTemplate(name: string): BuiltinTemplate | null {
  if (templates.has(name)) return templates.get(name) ?? null;
  let tpl: BuiltinTemplate | null = null;
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:200px;height:120px;visibility:hidden';
  document.body.appendChild(host);
  try {
    const chart = init(host);
    if (chart) {
      chart.createIndicator(name, false);
      const ind = chart.getIndicators({ name })[0];
      if (ind && typeof ind.calc === 'function') {
        tpl = { calc: ind.calc, figures: ind.figures, regenerateFigures: ind.regenerateFigures };
      }
      dispose(chart);
    }
  } catch {
    tpl = null;
  } finally {
    host.remove();
  }
  templates.set(name, tpl);
  return tpl;
}

function cleanTitle(title: string | undefined, fallback: string): string {
  const t = (title ?? '').replace(/[:：]\s*$/, '').trim();
  return t || fallback.toUpperCase();
}

function builtinFigures(name: string, calcParams: number[]): Indicator['figures'] {
  const tpl = builtinTemplate(name);
  if (!tpl) return [];
  return tpl.regenerateFigures ? tpl.regenerateFigures(calcParams) : tpl.figures;
}

export function defaultBuiltinParams(name: string): number[] {
  return [...(BUILTIN_INDICATORS.find((b) => b.name === name)?.defaultParams ?? [])];
}

/** Lines of a built-in indicator with these params (no data needed). */
export function builtinLines(name: string, calcParams: number[]): IndicatorLineInfo[] {
  return builtinFigures(name, calcParams).map((f) => ({
    key: f.key,
    title: cleanTitle(f.title, f.key),
    bar: f.type === 'bar',
  }));
}

function toKLine(c: Candle): KLineData {
  return {
    timestamp: c.timestamp,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
    volume: c.volume,
    turnover: c.turnover,
  };
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

async function computeBuiltin(ref: AlertIndicatorRef, candles: Candle[]): Promise<IndicatorOutput | null> {
  const tpl = builtinTemplate(ref.name);
  if (!tpl) return null;
  const calcParams = ref.calcParams && ref.calcParams.length > 0 ? ref.calcParams : defaultBuiltinParams(ref.name);
  const figures = builtinFigures(ref.name, calcParams);
  const indicator = { name: ref.name, calcParams, figures, extendData: undefined } as unknown as Indicator;
  const rows = (await tpl.calc(candles.map(toKLine), indicator)) as Array<Record<string, unknown>>;
  const values: Record<string, Array<number | null>> = {};
  for (const f of figures) values[f.key] = candles.map((_, i) => num(rows?.[i]?.[f.key]));
  return { lines: builtinLines(ref.name, calcParams), values, signals: {} };
}

async function computeScript(
  script: CustomScript,
  inputs: Record<string, number | string | boolean> | undefined,
  candles: Candle[],
  instrument: Instrument,
  timeframe: Timeframe | undefined,
  lastBarClosed: boolean,
): Promise<IndicatorOutput | null> {
  const res = await executeScriptAsync(
    script.code,
    candles,
    inputs ?? {},
    {
      ticker: instrument.symbol,
      market: instrument.market,
      exchange: instrument.exchange ?? '',
      instrument,
      // Pine's timeframe.* and barstate.isconfirmed on the newest bar depend on it.
      timeframe,
    },
    { language: script.language, lastBarClosed },
  );
  if (!res.ok) return null;
  const lines: IndicatorLineInfo[] = [];
  const values: Record<string, Array<number | null>> = {};
  for (const p of res.result.plots) {
    if (p.displayNone || values[p.key]) continue;
    lines.push({ key: p.key, title: p.title || p.key, bar: p.kind === 'histogram' });
    values[p.key] = p.values;
  }
  const signals = scriptSignals(res.result, detectScriptLanguage(script.code, script.language));
  return { lines, values, signals };
}

export async function computeIndicator(
  ref: AlertIndicatorRef,
  candles: Candle[],
  instrument: Instrument,
  scripts: CustomScript[],
  timeframe?: Timeframe,
  /** Every candle is closed: alerts that confirm on bar close pass only closed bars. */
  lastBarClosed = false,
): Promise<IndicatorOutput | null> {
  if (ref.source === 'builtin') return computeBuiltin(ref, candles);
  const script = scripts.find((s) => s.id === ref.name);
  return script
    ? await computeScript(script, ref.inputs, candles, instrument, timeframe, lastBarClosed)
    : null;
}

/** Outputs of every indicator a condition reads, keyed by `indicatorRefKey`. */
export type IndicatorOutputs = Map<string, IndicatorOutput>;

function operandSeries(
  cond: Extract<BarAlertCondition, { kind: 'indicator' }>,
  o: AlertOperand,
  candles: Candle[],
  outputs: IndicatorOutputs,
): Array<number | null> | undefined {
  if (o.type === 'price') return candles.map((c) => c.close);
  if (o.type === 'value') return candles.map(() => o.value);
  const ref = operandIndicator(cond, o);
  return ref ? outputs.get(indicatorRefKey(ref))?.values[o.line] : undefined;
}

/** K lines plus a bar condition's series, aligned; null when an indicator / script can't run. */
export async function buildConditionFrame(
  cond: BarAlertCondition,
  instrument: Instrument,
  candles: Candle[],
  scripts: CustomScript[],
): Promise<{ frame: BarFrame; outputs: IndicatorOutputs } | null> {
  const frame: BarFrame = {
    times: candles.map((c) => c.timestamp),
    high: candles.map((c) => c.high),
    low: candles.map((c) => c.low),
    close: candles.map((c) => c.close),
  };
  const outputs: IndicatorOutputs = new Map();
  if (cond.kind === 'indicator') {
    const closedOnly = cond.confirm !== 'live';
    for (const ref of conditionIndicators(cond)) {
      const output = await computeIndicator(ref, candles, instrument, scripts, cond.timeframe, closedOnly);
      if (!output) return null;
      outputs.set(indicatorRefKey(ref), output);
    }
    frame.left = operandSeries(cond, cond.left, candles, outputs);
    frame.right = operandSeries(cond, cond.right, candles, outputs);
    if (!frame.left || !frame.right) return null;
    if (cond.lower) {
      frame.lower = operandSeries(cond, cond.lower, candles, outputs);
      if (!frame.lower) return null;
    }
    return { frame, outputs };
  }
  if (cond.kind === 'signal') {
    const ref: AlertIndicatorRef = { source: 'script', name: cond.scriptId, inputs: cond.inputs };
    const output = await computeIndicator(
      ref,
      candles,
      instrument,
      scripts,
      cond.timeframe,
      cond.confirm !== 'live',
    );
    const signal = output?.signals[cond.signal];
    if (!output || !signal) return null;
    frame.signal = signal;
    outputs.set(indicatorRefKey(ref), output);
    return { frame, outputs };
  }
  return { frame, outputs };
}

/** K lines plus the alert's main-condition series. */
export async function buildBarFrame(
  alert: PriceAlert,
  candles: Candle[],
  scripts: CustomScript[],
): Promise<{ frame: BarFrame; outputs: IndicatorOutputs } | null> {
  const cond = alert.condition;
  if (cond.kind !== 'close' && cond.kind !== 'indicator' && cond.kind !== 'signal') {
    return { frame: { times: [], high: [], low: [], close: [] }, outputs: new Map() };
  }
  return buildConditionFrame(cond, alert.instrument, candles, scripts);
}
