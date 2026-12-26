import { Indicator, PineTS, type IPineInput } from 'pinets';
import type { Candle, ScriptLanguage } from '../../../shared/types.js';
import type {
  AlertConditionSpec,
  BarColorSpec,
  BgColorSpec,
  CompiledPlotResult,
  HLineSpec,
  MarkerShape,
  MarkerSpec,
  PineBoxSpec,
  PineLabelSpec,
  PineLineSpec,
  PineLinefillSpec,
  PinePolylinePointSpec,
  PinePolylineSpec,
  PineTableCellSpec,
  PineTableSpec,
  PlotAreaSpec,
  PlotCandleSpec,
  PlotHistSpec,
  PlotLineSpec,
  PlotLineStyleMode,
  ScriptInputDef,
  ScriptInputType,
  ScriptProbeResult,
  ScriptRunResponse,
  ScriptSymbolInfo,
} from '../scriptEngine.js';
import {
  extractBalancedParenContent,
  extractPineMeta,
  splitTopLevelArgs,
  type PineDeclarationMeta,
} from './detect.js';
import { trackFormingBar } from './liveRollback.js';
import { ReticPineProvider, type SecurityKlinesFetcher } from './provider.js';
import { upgradePineV4ToV5, upgradePineV4ToV5WithLineMap } from './v4Upgrade.js';

interface CachedProbe {
  upgradedCode: string;
  meta: PineDeclarationMeta;
  inputsMeta: IPineInput[];
  inputs: ScriptInputDef[];
  declarationType: 'indicator' | 'strategy' | null;
  overlay: boolean;
  alertDecls: AlertDeclarations;
  /** Calls request.*: the other series it reads are not refreshed by an incremental update. */
  usesRequest: boolean;
}

/** Signal name for every alert() call of a script, like TradingView's "Any alert() function call". */
export const ANY_ALERT_CALL_SIGNAL = '任何 alert() 函数调用';

interface AlertDeclarations {
  /** alertcondition() titles, in source order. */
  conditionTitles: string[];
  hasAlertCalls: boolean;
}

/**
 * alertcondition() / alert() calls found in the source. PineTS only reports alerts that
 * fired, so a signal that has not fired on the loaded bars would otherwise not be listed.
 */
function scanAlertDeclarations(code: string): AlertDeclarations {
  const conditionTitles: string[] = [];
  let hasAlertCalls = false;
  const re = /\b(alertcondition|alert)\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code)) !== null) {
    const lineStart = code.lastIndexOf('\n', m.index) + 1;
    const before = code.slice(lineStart, m.index);
    if (before.includes('//') || /[.\w]$/.test(code.slice(0, m.index))) continue;
    // Inside a string literal, e.g. label.new(..., "alert(1)")
    const quotes = before.replace(/\\./g, '');
    if ((quotes.split('"').length - 1) % 2 === 1 || (quotes.split("'").length - 1) % 2 === 1) continue;
    if (m[1] === 'alert') {
      hasAlertCalls = true;
      continue;
    }
    const args = extractBalancedParenContent(code, m.index + m[0].length - 1);
    if (args === null) continue;
    const parts = splitTopLevelArgs(args).map((a) => a.trim());
    const named = parts.find((a) => /^title\s*=/.test(a));
    const raw = named ? named.replace(/^title\s*=\s*/, '') : parts[1] && !/^\w+\s*=(?!=)/.test(parts[1]) ? parts[1] : '';
    const lit = /^"((?:[^"\\]|\\.)*)"$|^'((?:[^'\\]|\\.)*)'$/.exec(raw);
    const title = (lit?.[1] ?? lit?.[2] ?? '').trim();
    if (title && !conditionTitles.includes(title)) conditionTitles.push(title);
  }
  return { conditionTitles, hasAlertCalls };
}

const PROBE_CACHE = new Map<string, CachedProbe>();
const INDICATOR_CACHE = new Map<string, Indicator>();
const MAX_CACHE_ENTRIES = 48;

function setBoundedCache<K, V>(map: Map<K, V>, key: K, val: V, max = MAX_CACHE_ENTRIES): void {
  if (map.size >= max && !map.has(key)) {
    const firstKey = map.keys().next().value;
    if (firstKey !== undefined) map.delete(firstKey);
  }
  map.set(key, val);
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function normalizeColor(c: unknown): string | null {
  if (typeof c !== 'string') return null;
  const trimmed = c.trim();
  if (!trimmed || trimmed === 'na' || trimmed === 'transparent') return null;
  return trimmed;
}

/**
 * PineTS leaves a color argument that was not passed as '' and an explicit `na` as null/NaN:
 * the first takes Pine's default, the second draws nothing ('' renders transparent).
 */
function pineColorOr(raw: unknown, fallback: string): string {
  if (raw === '' || raw === undefined) return fallback;
  return normalizeColor(raw) ?? '';
}

function mapPineInputType(t: IPineInput['type']): ScriptInputType {
  switch (t) {
    case 'int':
      return 'int';
    case 'float':
    case 'price':
      return 'float';
    case 'bool':
      return 'bool';
    case 'color':
      return 'color';
    case 'source':
      return 'source';
    default:
      return 'string';
  }
}

function normalizeDefaultValue(inp: IPineInput, type: ScriptInputType): number | string | boolean {
  const v = inp.defval;
  if (type === 'bool') return Boolean(v);
  if (type === 'int' || type === 'float') {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }
  if (type === 'color') {
    if (typeof v === 'string' && v.trim()) return v.trim();
    return '#2962ff';
  }
  if (type === 'source') {
    return typeof v === 'string' && v.trim() ? v.trim() : 'close';
  }
  return v === undefined || v === null ? '' : String(v);
}

function convertPineInputs(inputsMeta: IPineInput[]): ScriptInputDef[] {
  const titleCounts = new Map<string, number>();
  for (const inp of inputsMeta) {
    const t = (inp.title ?? '').trim();
    if (t) titleCounts.set(t, (titleCounts.get(t) ?? 0) + 1);
  }

  return inputsMeta.map((inp) => {
    const type = mapPineInputType(inp.type);
    const rawTitle = (inp.title ?? '').trim();
    const isUniqueTitle = rawTitle.length > 0 && (titleCounts.get(rawTitle) ?? 0) === 1;
    const key = isUniqueTitle ? rawTitle : inp.id;
    const label = rawTitle || inp.varId || inp.id;
    const options = Array.isArray(inp.options)
      ? inp.options.filter((o): o is string | number => typeof o === 'string' || typeof o === 'number')
      : undefined;

    return {
      name: key,
      id: inp.id,
      varId: inp.varId,
      label,
      type,
      defaultValue: normalizeDefaultValue(inp, type),
      min: isFiniteNum(inp.minval) ? inp.minval : undefined,
      max: isFiniteNum(inp.maxval) ? inp.maxval : undefined,
      step: isFiniteNum(inp.step) ? inp.step : type === 'int' ? 1 : undefined,
      options: options && options.length > 0 ? options : undefined,
      group: inp.group || undefined,
      inline: inp.inline || undefined,
      tooltip: inp.tooltip || undefined,
    };
  });
}

/** Error line in the user's source (the upgraded code PineTS saw may have extra lines). */
function extractErrorLine(err: unknown, code: string): number | undefined {
  const line = extractRawErrorLine(err);
  return line === undefined ? undefined : upgradePineV4ToV5WithLineMap(code).toSourceLine(line);
}

function extractRawErrorLine(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const e = err as { line?: unknown; message?: unknown };
  if (typeof e.line === 'number' && Number.isFinite(e.line)) return e.line;
  const msg = typeof e.message === 'string' ? e.message : String(err);
  const m =
    /\bline\s+(\d+)\b/i.exec(msg) ?? /\bat\s+(\d+):\d+/.exec(msg) ?? /:(\d+):\d+/.exec(msg);
  if (m) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return undefined;
}

function getOrBuildProbe(code: string): CachedProbe {
  const cached = PROBE_CACHE.get(code);
  if (cached) return cached;

  const meta = extractPineMeta(code);
  const upgradedCode = upgradePineV4ToV5(code);
  const ind = new Indicator(upgradedCode);
  ind.prepare();
  const inputsMeta = ind.getInputsMeta();
  const inputs = convertPineInputs(inputsMeta);
  const declarationType = ind.getDeclarationType();
  const overlay =
    typeof meta.overlay === 'boolean'
      ? meta.overlay
      : Boolean(ind.prop?.overlay);

  const entry: CachedProbe = {
    upgradedCode,
    meta,
    inputsMeta,
    inputs,
    declarationType,
    overlay,
    alertDecls: scanAlertDeclarations(upgradedCode),
    // Comments are not stripped: a false match only costs speed, a missed one gives wrong values.
    usesRequest: /\brequest\s*\.\s*\w+\s*\(/.test(upgradedCode),
  };
  setBoundedCache(PROBE_CACHE, code, entry);
  return entry;
}

export function probePineScript(code: string): ScriptProbeResult {
  try {
    const entry = getOrBuildProbe(code);
    return {
      ok: true,
      language: 'pine' as ScriptLanguage,
      inputs: entry.inputs,
      title: entry.meta.title || entry.meta.shorttitle,
      paneType: entry.overlay ? 'overlay' : 'sub',
      pineVersion: entry.meta.version ?? 5,
      declarationType: entry.declarationType ?? undefined,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      language: 'pine' as ScriptLanguage,
      inputs: [],
      error: msg,
      line: extractErrorLine(err, code),
    };
  }
}

function buildRuntimeOverrides(
  inputsMeta: IPineInput[],
  inputs: ScriptInputDef[],
  paramOverrides: Record<string, number | string | boolean>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (let i = 0; i < inputsMeta.length; i++) {
    const meta = inputsMeta[i];
    const def = inputs[i];
    const raw =
      paramOverrides[def.name] ??
      (def.id ? paramOverrides[def.id] : undefined) ??
      (def.varId ? paramOverrides[def.varId] : undefined) ??
      (meta.title ? paramOverrides[meta.title] : undefined);
    if (raw === undefined) continue;
    let coerced: unknown = raw;
    if (def.type === 'int') {
      const n = Number(raw);
      if (!Number.isFinite(n)) continue;
      coerced = Math.round(n);
    } else if (def.type === 'float') {
      const n = Number(raw);
      if (!Number.isFinite(n)) continue;
      coerced = n;
    } else if (def.type === 'bool') {
      coerced = Boolean(raw);
    } else {
      coerced = String(raw);
    }
    out[meta.id] = coerced;
    if (meta.title && def.name === meta.title) {
      out[meta.title] = coerced;
    }
  }
  return out;
}

function mapPineShape(rawShape: unknown): MarkerShape {
  const s = String(rawShape ?? '').toLowerCase();
  if (s.includes('triangleup')) return 'triangleUp';
  if (s.includes('triangledown')) return 'triangleDown';
  if (s.includes('arrowup')) return 'arrowUp';
  if (s.includes('arrowdown')) return 'arrowDown';
  if (s.includes('diamond')) return 'diamond';
  if (s.includes('square')) return 'square';
  if (s.includes('xcross')) return 'xcross';
  if (s.includes('cross')) return 'cross';
  if (s.includes('flag')) return 'flag';
  if (s.includes('labelup')) return 'labelUp';
  if (s.includes('labeldown')) return 'labelDown';
  if (s.includes('circle')) return 'circle';
  return 'circle';
}

function mapPineLocation(rawLoc: unknown): 'aboveBar' | 'belowBar' | 'top' | 'bottom' | 'absolute' {
  const s = String(rawLoc ?? '').toLowerCase();
  if (s.includes('abovebar')) return 'aboveBar';
  if (s.includes('belowbar')) return 'belowBar';
  if (s.includes('absolute')) return 'absolute';
  if (s.includes('top')) return 'top';
  if (s.includes('bottom')) return 'bottom';
  return 'aboveBar';
}

function mapPineSize(rawSize: unknown): 'tiny' | 'small' | 'normal' | 'large' | 'huge' | 'auto' {
  const s = String(rawSize ?? '').toLowerCase();
  if (s.includes('tiny')) return 'tiny';
  if (s.includes('small')) return 'small';
  if (s.includes('large')) return 'large';
  if (s.includes('huge')) return 'huge';
  if (s.includes('auto')) return 'auto';
  return 'normal';
}

function pineSizeToFontSize(size: string): number {
  switch (size) {
    case 'tiny':
      return 9.5;
    case 'small':
      return 10.5;
    case 'large':
      return 14;
    case 'huge':
      return 17;
    default:
      return 11.5;
  }
}

function mapPinePlotStyle(rawStyle: unknown): PlotLineStyleMode {
  const s = String(rawStyle ?? '').toLowerCase();
  if (s.includes('steplinebr')) return 'steplinebr';
  if (s.includes('stepline')) return 'stepline';
  if (s.includes('linebr')) return 'linebr';
  if (s.includes('circles')) return 'circles';
  if (s.includes('cross')) return 'cross';
  if (s.includes('areabr')) return 'areabr';
  if (s.includes('area')) return 'area';
  if (s.includes('columns')) return 'columns';
  if (s.includes('histogram')) return 'histogram';
  return 'line';
}

function mapPineLineStroke(rawStyle: unknown): 'solid' | 'dashed' | 'dotted' {
  const s = String(rawStyle ?? '').toLowerCase();
  if (s.includes('dotted')) return 'dotted';
  if (s.includes('dashed')) return 'dashed';
  return 'solid';
}

function mapPineExtend(rawExtend: unknown): 'none' | 'left' | 'right' | 'both' {
  const s = String(rawExtend ?? '').toLowerCase();
  if (s === 'l' || s.includes('left')) return 'left';
  if (s === 'r' || s.includes('right')) return 'right';
  if (s === 'b' || s.includes('both')) return 'both';
  return 'none';
}

function mapPineYLoc(rawYloc: unknown): 'price' | 'abovebar' | 'belowbar' {
  const s = String(rawYloc ?? '').toLowerCase();
  if (s === 'ab' || s.includes('abovebar')) return 'abovebar';
  if (s === 'bl' || s.includes('belowbar')) return 'belowbar';
  return 'price';
}

function mapPineXLoc(rawXloc: unknown): 'bar_index' | 'bar_time' {
  const s = String(rawXloc ?? '').toLowerCase();
  if (s === 'bt' || s.includes('time')) return 'bar_time';
  return 'bar_index';
}

/** plot/plotshape/bgcolor `offset=`: the value computed on bar i is drawn on bar i + offset. */
function readOffset(opts: Record<string, any>): number {
  const n = Number(opts.offset);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

function shiftSeries<T>(arr: T[], offset: number, empty: T): T[] {
  if (offset === 0) return arr;
  const out = new Array<T>(arr.length).fill(empty);
  for (let i = 0; i < arr.length; i++) {
    const j = i + offset;
    if (j >= 0 && j < arr.length) out[j] = arr[i];
  }
  return out;
}

function isDisplayNone(rawDisplay: unknown): boolean {
  if (rawDisplay === 0) return true;
  if (typeof rawDisplay === 'string') {
    const s = rawDisplay.toLowerCase();
    return s === 'none' || s === 'display.none';
  }
  return false;
}

function toLineSpec(item: any): PineLineSpec | null {
  if (!item || typeof item !== 'object' || item._deleted) return null;
  if (!isFiniteNum(item.x1) || !isFiniteNum(item.y1) || !isFiniteNum(item.x2) || !isFiniteNum(item.y2)) {
    return null;
  }
  return {
    x1: item.x1,
    y1: item.y1,
    x2: item.x2,
    y2: item.y2,
    xloc: mapPineXLoc(item.xloc),
    extend: mapPineExtend(item.extend),
    color: normalizeColor(item.color) ?? '#2962ff',
    style: mapPineLineStroke(item.style),
    width: isFiniteNum(item.width) ? Math.max(1, item.width) : 1.5,
    forceOverlay: Boolean(item.force_overlay),
  };
}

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

function mapContextToCompiledResult(
  ctx: Record<string, any>,
  len: number,
  inputs: ScriptInputDef[],
  missingSymbols: Set<string>,
  alertDecls: AlertDeclarations = { conditionTitles: [], hasAlertCalls: false },
): CompiledPlotResult {
  const plots: Array<PlotLineSpec | PlotHistSpec> = [];
  const candlesOut: PlotCandleSpec[] = [];
  const areas: PlotAreaSpec[] = [];
  const hlines: HLineSpec[] = [];
  const markers: MarkerSpec[] = [];
  const bgColors: BgColorSpec[] = [];
  const barColors: BarColorSpec[] = [];
  const labels: PineLabelSpec[] = [];
  const lines: PineLineSpec[] = [];
  const boxes: PineBoxSpec[] = [];
  const tables: PineTableSpec[] = [];
  const linefills: PineLinefillSpec[] = [];
  const polylines: PinePolylineSpec[] = [];
  const alerts: AlertConditionSpec[] = [];

  const rawPlots: Record<string, any> = (ctx.plots && typeof ctx.plots === 'object') ? ctx.plots : {};
  const seriesByRef = new Map<string, Array<number | null>>();
  const pendingFills: Array<{ key: string; entry: any }> = [];

  for (const [plotKey, entry] of Object.entries(rawPlots)) {
    if (!entry || typeof entry !== 'object') continue;
    const opts = entry.options ?? {};
    const style = String(opts.style ?? '').toLowerCase();
    const dataArr: any[] = Array.isArray(entry.data) ? entry.data : [];
    const offset = readOffset(opts);

    // 1. Drawing collections
    if (style === 'label' || plotKey === '__labels__') {
      const items = dataArr[dataArr.length - 1]?.value;
      if (Array.isArray(items)) {
        for (const item of items) {
          if (!item || item._deleted) continue;
          labels.push({
            x: isFiniteNum(item.x) ? item.x : 0,
            xloc: mapPineXLoc(item.xloc),
            y: isFiniteNum(item.y) ? item.y : 0,
            yloc: mapPineYLoc(item.yloc),
            text: item.text !== undefined && item.text !== null ? String(item.text) : '',
            color: pineColorOr(item.color, '#2962FF'),
            textColor: pineColorOr(item.textcolor, '#ffffff'),
            style: String(item.style ?? 'style_label_down'),
            size: mapPineSize(item.size),
            textAlign:
              item.textalign === 'left' || item.textalign === 'right' ? item.textalign : 'center',
            forceOverlay: Boolean(item.force_overlay),
          });
        }
      }
      continue;
    }

    if (style === 'drawing_line' || plotKey === '__lines__') {
      const items = dataArr[dataArr.length - 1]?.value;
      if (Array.isArray(items)) {
        for (const item of items) {
          const spec = toLineSpec(item);
          if (spec) lines.push(spec);
        }
      }
      continue;
    }

    if (style === 'drawing_box' || plotKey === '__boxes__') {
      const items = dataArr[dataArr.length - 1]?.value;
      if (Array.isArray(items)) {
        for (const item of items) {
          if (!item || item._deleted) continue;
          if (
            !isFiniteNum(item.left) ||
            !isFiniteNum(item.top) ||
            !isFiniteNum(item.right) ||
            !isFiniteNum(item.bottom)
          ) {
            continue;
          }
          boxes.push({
            left: item.left,
            top: item.top,
            right: item.right,
            bottom: item.bottom,
            xloc: mapPineXLoc(item.xloc),
            extend: mapPineExtend(item.extend),
            borderColor: pineColorOr(item.border_color, '#2962FF'),
            borderWidth: isFiniteNum(item.border_width) ? Math.max(0, item.border_width) : 1,
            borderStyle: mapPineLineStroke(item.border_style),
            bgColor: pineColorOr(item.bgcolor, '#2962FF'),
            text: item.text ? String(item.text) : '',
            textColor: pineColorOr(item.text_color, '#000000'),
            textSize: mapPineSize(item.text_size),
            textHAlign:
              item.text_halign === 'left' || item.text_halign === 'right'
                ? item.text_halign
                : 'center',
            textVAlign:
              item.text_valign === 'top' || item.text_valign === 'bottom'
                ? item.text_valign
                : 'center',
            forceOverlay: Boolean(item.force_overlay),
          });
        }
      }
      continue;
    }

    if (style === 'table' || plotKey === '__tables__') {
      const items = dataArr[dataArr.length - 1]?.value;
      if (Array.isArray(items)) {
        for (const item of items) {
          if (!item || item._deleted || !Array.isArray(item.cells)) continue;
          const cells: Array<Array<PineTableCellSpec | null>> = item.cells.map((row: any) =>
            Array.isArray(row)
              ? row.map((cell: any): PineTableCellSpec | null => {
                  if (!cell || typeof cell !== 'object' || cell._merged) return null;
                  return {
                    text: cell.text !== undefined && cell.text !== null ? String(cell.text) : '',
                    textColor: normalizeColor(cell.text_color) ?? '#ececed',
                    bgColor: normalizeColor(cell.bgcolor) ?? '',
                    textHAlign:
                      cell.text_halign === 'left' || cell.text_halign === 'right'
                        ? cell.text_halign
                        : 'center',
                    textSize: mapPineSize(cell.text_size),
                  };
                })
              : [],
          );
          tables.push({
            position: String(item.position ?? 'top_right'),
            columns: isFiniteNum(item.columns) ? item.columns : 0,
            rows: isFiniteNum(item.rows) ? item.rows : cells.length,
            bgColor: normalizeColor(item.bgcolor) ?? 'rgba(20, 20, 24, 0.88)',
            frameColor: normalizeColor(item.frame_color) ?? 'rgba(255, 255, 255, 0.16)',
            frameWidth: isFiniteNum(item.frame_width) ? item.frame_width : 1,
            borderColor: normalizeColor(item.border_color) ?? 'rgba(255, 255, 255, 0.08)',
            borderWidth: isFiniteNum(item.border_width) ? item.border_width : 0,
            cells,
            merges: Array.isArray(item.merges) && item.merges.length > 0 ? item.merges : undefined,
          });
        }
      }
      continue;
    }

    if (style === 'linefill' || plotKey === '__linefills__') {
      const items = dataArr[dataArr.length - 1]?.value;
      if (Array.isArray(items)) {
        for (const item of items) {
          if (!item || item._deleted) continue;
          const line1 = toLineSpec(item.line1);
          const line2 = toLineSpec(item.line2);
          const color = normalizeColor(item.color);
          if (line1 && line2 && color) linefills.push({ line1, line2, color });
        }
      }
      continue;
    }

    if (style === 'drawing_polyline' || plotKey === '__polylines__') {
      const items = dataArr[dataArr.length - 1]?.value;
      if (Array.isArray(items)) {
        for (const item of items) {
          if (!item || item._deleted || !Array.isArray(item.points)) continue;
          const byTime = mapPineXLoc(item.xloc) === 'bar_time';
          const points: PinePolylinePointSpec[] = [];
          for (const pt of item.points) {
            if (!pt || !isFiniteNum(pt.price)) continue;
            // A point carries an index, a time or both; the polyline's xloc picks which one.
            if (byTime && isFiniteNum(pt.time)) points.push({ x: pt.time, xloc: 'bar_time', y: pt.price });
            else if (isFiniteNum(pt.index)) points.push({ x: pt.index, xloc: 'bar_index', y: pt.price });
            else if (isFiniteNum(pt.time)) points.push({ x: pt.time, xloc: 'bar_time', y: pt.price });
          }
          if (points.length < 2) continue;
          polylines.push({
            points,
            curved: Boolean(item.curved),
            closed: Boolean(item.closed),
            lineColor: normalizeColor(item.line_color) ?? '',
            fillColor: normalizeColor(item.fill_color) ?? '',
            lineStyle: mapPineLineStroke(item.line_style),
            lineWidth: isFiniteNum(item.line_width) ? Math.max(1, item.line_width) : 1,
            forceOverlay: Boolean(item.force_overlay),
          });
        }
      }
      continue;
    }

    // 2. Fill (deferred until all plot & hline series are indexed)
    if (style === 'fill') {
      pendingFills.push({ key: plotKey, entry });
      continue;
    }

    // 3. Background color (bgcolor)
    if (style === 'background') {
      const colors = new Array<string | null>(len).fill(null);
      let any = false;
      for (let i = 0; i < Math.min(len, dataArr.length); i++) {
        const pt = dataArr[i];
        if (!pt || pt.value === false || pt.value === null || pt.value === undefined) continue;
        const c = normalizeColor(pt.options?.color ?? opts.color);
        if (c) {
          colors[i] = c;
          any = true;
        }
      }
      if (any) bgColors.push({ colors: shiftSeries(colors, offset, null) });
      continue;
    }

    // 4. Bar color (barcolor)
    if (style === 'barcolor') {
      const colors = new Array<string | null>(len).fill(null);
      let any = false;
      for (let i = 0; i < Math.min(len, dataArr.length); i++) {
        const pt = dataArr[i];
        if (!pt || pt.value === false || pt.value === null || pt.value === undefined) continue;
        const c = normalizeColor(pt.options?.color ?? opts.color);
        if (c) {
          colors[i] = c;
          any = true;
        }
      }
      if (any) barColors.push({ colors: shiftSeries(colors, offset, null) });
      continue;
    }

    // 5. HLine
    if (style === 'hline') {
      const values = new Array<number | null>(len).fill(null);
      let lastValid: number | null = null;
      let lastColor: string | null = normalizeColor(opts.color);
      for (let i = 0; i < Math.min(len, dataArr.length); i++) {
        const pt = dataArr[i];
        const v = pt?.value;
        if (isFiniteNum(v)) {
          values[i] = v;
          lastValid = v;
          const c = normalizeColor(pt?.options?.color);
          if (c) lastColor = c;
        }
      }
      seriesByRef.set(plotKey, values);
      if (entry.title) seriesByRef.set(entry.title, values);
      if (entry._callsiteId) seriesByRef.set(entry._callsiteId, values);

      if (lastValid !== null) {
        hlines.push({
          value: lastValid,
          color: lastColor ?? '#787b86',
          style: mapPineLineStroke(opts.linestyle) === 'solid' ? 'solid' : 'dashed',
          label: entry.title && !entry.title.startsWith('#') ? String(entry.title) : undefined,
        });
      }
      continue;
    }

    // 6. Plotshape / Plotchar
    if (style === 'shape' || style === 'char') {
      const isChar = style === 'char';
      const condition = new Array<boolean>(len).fill(false);
      const values = new Array<number | null>(len).fill(null);
      const colors = new Array<string | null>(len).fill(null);
      const textColors = new Array<string | null>(len).fill(null);
      const texts = new Array<string | null>(len).fill(null);
      let anyActive = false;
      let hasText = false;

      const defaultColor = normalizeColor(opts.color) ?? '#2962ff';
      const defaultTextColor = normalizeColor(opts.textcolor) ?? defaultColor;
      const defaultLoc = mapPineLocation(opts.location);
      const defaultSize = mapPineSize(opts.size);
      const defaultShape: MarkerShape = isChar ? 'none' : mapPineShape(opts.shape);
      const defaultChar = isChar && opts.char ? String(opts.char) : '';
      const defaultText = opts.text ? String(opts.text) : '';

      for (let i = 0; i < Math.min(len, dataArr.length); i++) {
        const pt = dataArr[i];
        if (!pt) continue;
        const v = pt.value;
        const active =
          typeof v === 'boolean'
            ? v
            : isFiniteNum(v)
              ? v !== 0 || defaultLoc === 'absolute'
              : false;
        if (!active) continue;
        condition[i] = true;
        anyActive = true;
        if (isFiniteNum(v)) values[i] = v;
        colors[i] = normalizeColor(pt.options?.color) ?? defaultColor;
        textColors[i] = normalizeColor(pt.options?.textcolor) ?? defaultTextColor;
        const barChar = isChar ? String(pt.options?.char ?? defaultChar) : '';
        const barText = String(pt.options?.text ?? defaultText);
        const combined = [barChar, barText].filter(Boolean).join(' ').trim();
        if (combined) {
          texts[i] = combined;
          hasText = true;
        }
      }

      const shapeTitle =
        entry.title && !String(entry.title).startsWith('#') ? String(entry.title) : undefined;
      // Titled shapes stay listed as alert signals even when they never fired on these bars.
      const display = String(opts.display ?? '').toLowerCase();
      const offChart =
        display === 'none' ||
        display === 'data_window' ||
        display === 'status_line' ||
        (isChar && !defaultChar && !defaultText && !hasText);
      if (anyActive || defaultText || shapeTitle) {
        markers.push({
          title: shapeTitle,
          source: 'shape',
          offChart,
          condition: shiftSeries(condition, offset, false),
          text: defaultText || defaultChar,
          texts: hasText ? shiftSeries(texts, offset, null) : undefined,
          shape: defaultShape,
          color: defaultColor,
          colors: shiftSeries(colors, offset, null),
          textColors: shiftSeries(textColors, offset, null),
          position: defaultLoc === 'belowBar' || defaultLoc === 'bottom' ? 'belowBar' : 'aboveBar',
          location: defaultLoc,
          values: defaultLoc === 'absolute' ? shiftSeries(values, offset, null) : undefined,
          size: defaultSize,
          fontSize: pineSizeToFontSize(defaultSize),
          forceOverlay: Boolean(opts.force_overlay),
        });
      }
      continue;
    }

    // 7. Plotcandle / Plotbar (4-element [o, h, l, c] values)
    const isCandlePlot =
      style === 'candle' ||
      style === 'bar' ||
      dataArr.some((pt) => Array.isArray(pt?.value) && pt.value.length >= 4);

    if (isCandlePlot) {
      const open = new Array<number | null>(len).fill(null);
      const high = new Array<number | null>(len).fill(null);
      const low = new Array<number | null>(len).fill(null);
      const close = new Array<number | null>(len).fill(null);
      const colors = new Array<string | null>(len).fill(null);
      const wickColors = new Array<string | null>(len).fill(null);
      const borderColors = new Array<string | null>(len).fill(null);
      let any = false;

      for (let i = 0; i < Math.min(len, dataArr.length); i++) {
        const pt = dataArr[i];
        const v = pt?.value;
        if (Array.isArray(v) && v.length >= 4) {
          const [o, h, l, c] = v;
          if (isFiniteNum(o) && isFiniteNum(h) && isFiniteNum(l) && isFiniteNum(c)) {
            open[i] = o;
            high[i] = h;
            low[i] = l;
            close[i] = c;
            any = true;
          }
        }
        const barOpts = pt?.options ?? {};
        const col = normalizeColor(barOpts.color ?? opts.color);
        colors[i] = col;
        wickColors[i] = normalizeColor(barOpts.wickcolor ?? opts.wickcolor) ?? col;
        borderColors[i] = normalizeColor(barOpts.bordercolor ?? opts.bordercolor) ?? col;
      }

      if (any) {
        candlesOut.push({
          kind: style === 'bar' ? 'bar' : 'candle',
          key: `pc_${candlesOut.length}`,
          title: entry.title && !entry.title.startsWith('#') ? String(entry.title) : `Candle ${candlesOut.length + 1}`,
          open: shiftSeries(open, offset, null),
          high: shiftSeries(high, offset, null),
          low: shiftSeries(low, offset, null),
          close: shiftSeries(close, offset, null),
          colors: shiftSeries(colors, offset, null),
          wickColors: shiftSeries(wickColors, offset, null),
          borderColors: shiftSeries(borderColors, offset, null),
        });
      }
      continue;
    }

    // 8. Regular plot (line, linebr, stepline, circles, cross, area, columns, histogram)
    const rawValues = new Array<number | null>(len).fill(null);
    const rawColors = new Array<string | null>(len).fill(null);
    let firstValidColor: string | null = normalizeColor(opts.color);
    for (let i = 0; i < Math.min(len, dataArr.length); i++) {
      const pt = dataArr[i];
      const v = pt?.value;
      if (isFiniteNum(v)) {
        rawValues[i] = v;
      }
      const c = normalizeColor(pt?.options?.color ?? opts.color);
      rawColors[i] = c;
      if (!firstValidColor && c) firstValidColor = c;
    }
    const values = shiftSeries(rawValues, offset, null);
    const colors = shiftSeries(rawColors, offset, null);

    seriesByRef.set(plotKey, values);
    if (entry.title) seriesByRef.set(entry.title, values);
    if (entry._callsiteId) seriesByRef.set(entry._callsiteId, values);

    const plotStyle = mapPinePlotStyle(opts.style);
    const displayNone = isDisplayNone(opts.display);
    const idx = plots.length;
    const key = `s_${idx}`;
    const title =
      entry.title && !String(entry.title).startsWith('#')
        ? String(entry.title)
        : `Plot ${idx + 1}`;
    const fallbackColor = firstValidColor ?? DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length];

    if (plotStyle === 'columns' || plotStyle === 'histogram') {
      plots.push({
        kind: 'histogram',
        key,
        title,
        color: fallbackColor,
        upColor: fallbackColor,
        downColor: fallbackColor,
        baseValue: isFiniteNum(opts.histbase) ? opts.histbase : 0,
        values,
        colors,
        plotStyle,
        displayNone,
      });
    } else {
      plots.push({
        kind: 'line',
        key,
        title,
        color: fallbackColor,
        lineWidth: isFiniteNum(opts.linewidth) ? Math.max(1, opts.linewidth) : 1.5,
        style: 'solid',
        values,
        colors,
        plotStyle,
        displayNone,
      });
    }
  }

  // Resolve pending fill(p1, p2) entries
  for (const { entry } of pendingFills) {
    const opts = entry.options ?? {};
    const sA = seriesByRef.get(String(opts.plot1 ?? ''));
    const sB = seriesByRef.get(String(opts.plot2 ?? ''));
    if (!sA || !sB) continue;

    const dataArr: any[] = Array.isArray(entry.data) ? entry.data : [];
    const fillColors = new Array<string | null>(len).fill(null);
    let fallbackColor = normalizeColor(opts.color) ?? 'rgba(41, 98, 255, 0.15)';
    for (let i = 0; i < Math.min(len, dataArr.length); i++) {
      const c = normalizeColor(dataArr[i]?.options?.color ?? opts.color);
      fillColors[i] = c;
      if (c) fallbackColor = c;
    }

    areas.push({
      a: sA,
      b: sB,
      color: fallbackColor,
      opacity: 1,
      colors: fillColors,
    });
  }

  // Map alertcondition events (by title) and alert() calls (as one signal) to per-bar booleans.
  // Declared ones are listed even when they never fired on these bars.
  {
    const byTitle = new Map<string, boolean[]>();
    const series = (title: string): boolean[] => {
      let arr = byTitle.get(title);
      if (!arr) {
        arr = new Array<boolean>(len).fill(false);
        byTitle.set(title, arr);
      }
      return arr;
    };
    for (const title of alertDecls.conditionTitles) series(title);
    if (alertDecls.hasAlertCalls) series(ANY_ALERT_CALL_SIGNAL);
    for (const ev of Array.isArray(ctx.alerts) ? ctx.alerts : []) {
      if (!ev || (ev.type !== 'alertcondition' && ev.type !== 'alert')) continue;
      const title =
        ev.type === 'alert' ? ANY_ALERT_CALL_SIGNAL : String(ev.title || ev.id || 'Alert').trim();
      const arr = series(title);
      if (isFiniteNum(ev.bar_index) && ev.bar_index >= 0 && ev.bar_index < len) {
        arr[ev.bar_index] = true;
      }
    }
    for (const [title, condition] of byTitle.entries()) {
      alerts.push({ title, condition });
    }
  }

  // Map strategy trades (closedtrades + opentrades) into buy/sell markers
  if (ctx.strategy && typeof ctx.strategy === 'object') {
    const allTrades = [
      ...(Array.isArray(ctx.strategy.closedtrades) ? ctx.strategy.closedtrades : []),
      ...(Array.isArray(ctx.strategy.opentrades) ? ctx.strategy.opentrades : []),
    ];
    if (allTrades.length > 0) {
      const longEntryCond = new Array<boolean>(len).fill(false);
      const longEntryText = new Array<string | null>(len).fill(null);
      const shortEntryCond = new Array<boolean>(len).fill(false);
      const shortEntryText = new Array<string | null>(len).fill(null);
      const exitCond = new Array<boolean>(len).fill(false);
      const exitText = new Array<string | null>(len).fill(null);
      let hasLong = false;
      let hasShort = false;
      let hasExit = false;

      for (const tr of allTrades) {
        if (!tr || typeof tr !== 'object') continue;
        const entryIdx = tr.entry_bar_index;
        const size = Number(tr.size ?? 0);
        if (isFiniteNum(entryIdx) && entryIdx >= 0 && entryIdx < len) {
          if (size >= 0) {
            longEntryCond[entryIdx] = true;
            longEntryText[entryIdx] = String(tr.entry_id || 'Long');
            hasLong = true;
          } else {
            shortEntryCond[entryIdx] = true;
            shortEntryText[entryIdx] = String(tr.entry_id || 'Short');
            hasShort = true;
          }
        }
        const exitIdx = tr.exit_bar_index;
        if (isFiniteNum(exitIdx) && exitIdx >= 0 && exitIdx < len) {
          exitCond[exitIdx] = true;
          exitText[exitIdx] = String(tr.exit_id || 'Exit');
          hasExit = true;
        }
      }

      if (hasLong) {
        markers.push({
          condition: longEntryCond,
          text: 'Long',
          source: 'strategy',
          texts: longEntryText,
          shape: 'triangleUp',
          color: '#26a69a',
          position: 'belowBar',
          location: 'belowBar',
          fontSize: 10.5,
        });
      }
      if (hasShort) {
        markers.push({
          condition: shortEntryCond,
          text: 'Short',
          source: 'strategy',
          texts: shortEntryText,
          shape: 'triangleDown',
          color: '#ef5350',
          position: 'aboveBar',
          location: 'aboveBar',
          fontSize: 10.5,
        });
      }
      if (hasExit) {
        markers.push({
          condition: exitCond,
          text: 'Exit',
          source: 'strategy',
          texts: exitText,
          shape: 'xcross',
          color: '#ffb74d',
          position: 'aboveBar',
          location: 'aboveBar',
          fontSize: 10,
        });
      }
    }
  }

  const warnings: string[] = [];
  if (Array.isArray(ctx.warnings)) {
    for (const w of ctx.warnings) {
      if (typeof w === 'string' && w.trim()) warnings.push(w.trim());
    }
  }
  if (missingSymbols.size > 0) {
    warnings.push(`未获取到外部数据：${Array.from(missingSymbols).join(', ')}`);
  }

  const indMeta = ctx.indicator && typeof ctx.indicator === 'object'
    ? {
        title: typeof ctx.indicator.title === 'string' ? ctx.indicator.title : undefined,
        overlay: typeof ctx.indicator.overlay === 'boolean' ? ctx.indicator.overlay : undefined,
        format: typeof ctx.indicator.format === 'string' ? ctx.indicator.format : undefined,
      }
    : undefined;

  return {
    plots,
    candles: candlesOut.length > 0 ? candlesOut : undefined,
    areas,
    hlines,
    markers,
    bgColors: bgColors.length > 0 ? bgColors : undefined,
    barColors: barColors.length > 0 ? barColors : undefined,
    labels: labels.length > 0 ? labels : undefined,
    lines: lines.length > 0 ? lines : undefined,
    boxes: boxes.length > 0 ? boxes : undefined,
    tables: tables.length > 0 ? tables : undefined,
    linefills: linefills.length > 0 ? linefills : undefined,
    polylines: polylines.length > 0 ? polylines : undefined,
    inputs,
    alerts: alerts.length > 0 ? alerts : undefined,
    warnings: warnings.length > 0 ? warnings : undefined,
    indicatorMeta: indMeta,
  };
}

/** What `chart.bg_color` and `chart.fg_color` read in a script. */
export interface PineChartColors {
  bg: string;
  fg: string;
}

export interface ExecutePineOptions {
  securityFetcher?: SecurityKlinesFetcher;
  /** The chart's own colors, so scripts can match its theme. */
  chartColors?: PineChartColors;
  /** The last candle is closed (alerts judged on closed bars), whatever its timestamp suggests. */
  lastBarClosed?: boolean;
  /**
   * Keeps the run under this key so the next call whose candles only revise the last bar or
   * append bars recomputes just those bars. Calls with the same key must not overlap.
   */
  sessionKey?: string;
}

/** A finished run kept for incremental updates of one chart indicator. */
interface PineSession {
  /** Script, inputs, symbol and options the run used: anything else needs a full run. */
  key: string;
  pineTS: PineTS;
  ctx: any;
  /** Undoes what the last bar's run changed, before that bar is redone. */
  rollBack: (addsBars: boolean) => void;
  /** The provider's own candle array, updated in place. */
  candles: Candle[];
}

const PINE_SESSIONS = new Map<string, PineSession>();
const MAX_PINE_SESSIONS = 32;
/** More new bars than this at once (a reconnect catch-up) gets a full run. */
const MAX_TAIL_BARS = 64;

export function disposePineSession(sessionKey: string): void {
  PINE_SESSIONS.delete(sessionKey);
}

/** PineTS answers `chart.bg_color` / `chart.fg_color` with fixed dark colors; use the chart's. */
function useChartColors(pineTS: PineTS, colors: PineChartColors): void {
  const host = pineTS as any;
  const execute = host._executeIterations;
  host._executeIterations = function (this: unknown, ctx: any, ...rest: unknown[]) {
    Object.defineProperties(ctx.pine.chart, {
      bg_color: { configurable: true, get: () => colors.bg },
      fg_color: { configurable: true, get: () => colors.fg },
    });
    return execute.call(this, ctx, ...rest);
  };
}

function sameCandle(a: Candle, b: Candle): boolean {
  return (
    a.timestamp === b.timestamp &&
    a.open === b.open &&
    a.high === b.high &&
    a.low === b.low &&
    a.close === b.close &&
    a.volume === b.volume
  );
}

/** Bars appended after `prev` when `next` only revises its last bar or adds bars; -1 otherwise. */
function tailAppendCount(prev: Candle[], next: Candle[]): number {
  const n = prev.length;
  if (n === 0 || next.length < n || next.length - n > MAX_TAIL_BARS) return -1;
  if (next[n - 1].timestamp !== prev[n - 1].timestamp) return -1;
  for (let i = 0; i < n - 1; i++) {
    if (!sameCandle(prev[i], next[i])) return -1;
  }
  return next.length - n;
}

/**
 * Recomputes the last bar and any new ones. PineTS rolls back most variables and new drawings,
 * `rollBack` the rest; the plot points of the bar being redone are dropped here. Fired alerts are
 * kept: like TradingView in real time, an alert that fired on a tick stays fired for that bar.
 */
async function updatePineSession(session: PineSession, candles: Candle[]): Promise<boolean> {
  const own = session.candles;
  const n = own.length;
  const data: Array<{ openTime: number }> = (session.pineTS as any).data ?? [];
  const redoFrom = data[data.length - 1]?.openTime;
  if (data.length !== n || !isFiniteNum(redoFrom)) return false;

  own[n - 1] = candles[n - 1];
  for (let i = n; i < candles.length; i++) own.push(candles[i]);

  const ctx = session.ctx;
  for (const plot of Object.values<any>(ctx.plots ?? {})) {
    const pts: any[] | undefined = plot?.data;
    if (!Array.isArray(pts)) continue;
    while (pts.length > 0 && !(Number(pts[pts.length - 1]?.time) < redoFrom)) pts.pop();
  }
  session.rollBack(candles.length > n);
  const changed = await session.pineTS.updateTail(ctx);
  return changed && (session.pineTS as any).data?.length === candles.length;
}

export async function executePineScript(
  code: string,
  candles: Candle[],
  paramOverrides: Record<string, number | string | boolean> = {},
  symbol?: Partial<ScriptSymbolInfo>,
  options?: ExecutePineOptions,
): Promise<ScriptRunResponse> {
  const start = performance.now();
  try {
    const probe = getOrBuildProbe(code);

    if (candles.length === 0) {
      const elapsedMs = Math.max(0.01, Number((performance.now() - start).toFixed(2)));
      return {
        ok: true,
        result: {
          plots: [],
          areas: [],
          hlines: [],
          markers: [],
          inputs: probe.inputs,
          indicatorMeta: {
            title: probe.meta.title,
            overlay: probe.overlay,
          },
        },
        inputs: probe.inputs,
        elapsedMs,
      };
    }

    const runtimeOverrides = buildRuntimeOverrides(probe.inputsMeta, probe.inputs, paramOverrides);
    const cacheKey = `${probe.upgradedCode}\0${JSON.stringify(runtimeOverrides)}`;
    let ind = INDICATOR_CACHE.get(cacheKey);
    if (!ind) {
      ind = new Indicator(probe.upgradedCode, runtimeOverrides);
      ind.prepare();
      setBoundedCache(INDICATOR_CACHE, cacheKey, ind);
    }

    const symbolCtx = {
      ticker: symbol?.ticker ?? 'BTCUSDT',
      market: symbol?.market ?? '',
      exchange: symbol?.exchange ?? '',
      timeframe: symbol?.timeframe,
      instrument: symbol?.instrument,
    };
    const sessionKey = probe.usesRequest ? undefined : options?.sessionKey;
    if (options?.sessionKey && !sessionKey) PINE_SESSIONS.delete(options.sessionKey);
    const runKey = sessionKey
      ? `${cacheKey}\0${symbolCtx.ticker}\0${symbolCtx.market}\0${symbolCtx.exchange}\0${symbolCtx.timeframe ?? ''}\0${symbolCtx.instrument?.id ?? ''}\0${options?.lastBarClosed ? 1 : 0}\0${options?.chartColors?.bg ?? ''}\0${options?.chartColors?.fg ?? ''}`
      : '';

    let ctx: any;
    let missingSymbols: Set<string> = new Set();
    const session = sessionKey ? PINE_SESSIONS.get(sessionKey) : undefined;
    if (session) PINE_SESSIONS.delete(sessionKey!);
    if (session && session.key === runKey && tailAppendCount(session.candles, candles) >= 0) {
      try {
        if (await updatePineSession(session, candles)) {
          ctx = session.ctx;
          setBoundedCache(PINE_SESSIONS, sessionKey!, session, MAX_PINE_SESSIONS);
        }
      } catch {
        ctx = undefined;
      }
    }

    if (!ctx) {
      const own = sessionKey ? candles.slice() : candles;
      const provider = new ReticPineProvider(
        own,
        symbolCtx,
        options?.securityFetcher,
        { lastBarClosed: options?.lastBarClosed },
      );
      const pineTS = new PineTS(provider, provider.getTickerId(), provider.getPineTimeframe());
      pineTS.setAlertMode('all');
      if (options?.chartColors) useChartColors(pineTS, options.chartColors);
      const rollBack = sessionKey ? trackFormingBar(pineTS) : undefined;
      ctx = await pineTS.run(ind);
      missingSymbols = provider.missingSymbols;
      if (sessionKey && rollBack) {
        setBoundedCache(PINE_SESSIONS, sessionKey, { key: runKey, pineTS, ctx, rollBack, candles: own }, MAX_PINE_SESSIONS);
      }
    }

    const compiled = mapContextToCompiledResult(
      ctx as Record<string, any>,
      candles.length,
      probe.inputs,
      missingSymbols,
      probe.alertDecls,
    );
    const elapsedMs = Math.max(0.01, Number((performance.now() - start).toFixed(2)));
    return {
      ok: true,
      result: compiled,
      inputs: probe.inputs,
      elapsedMs,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: msg,
      line: extractErrorLine(err, code),
    };
  }
}
