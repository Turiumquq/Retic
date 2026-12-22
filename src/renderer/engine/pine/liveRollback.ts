/**
 * PineTS reruns the forming bar on every tick after putting its variables back to where the bar
 * began, but it only does that for `Series` variables. What the discarded run left elsewhere stays:
 * the history of call results (`ta.highest(high, 9)[1]` then reads the previous tick, not the
 * previous bar), the contents of arrays, maps, matrices and objects, variables first set on that
 * bar, plots first drawn on it, changes to older drawings, and `ta.*` calls that only the discarded
 * run reached. This records those before the last bar runs.
 */

type Bag = Record<string, any>;
/** Puts one thing back. */
type Undo = () => void;

const SCOPES = ['const', 'var', 'let', 'params'];

const isObject = (v: unknown): v is Bag => typeof v === 'object' && v !== null;
const isSeries = (v: unknown): v is { data: any[]; varip?: boolean } =>
  isObject(v) && Array.isArray(v.data) && typeof v.get === 'function';

/** Copies plain arrays and objects (table cells, points); anything else is kept by reference. */
function clonePlain(v: any): any {
  if (Array.isArray(v)) return v.map(clonePlain);
  if (!isObject(v) || Object.getPrototypeOf(v) !== Object.prototype) return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clonePlain(x)]));
}

/** Copies the running state of a built-in function: plain values, buffers and small classes. */
function cloneState(v: any, copies = new Map<object, object>()): any {
  if (!isObject(v)) return v;
  const done = copies.get(v);
  if (done) return done;
  if (ArrayBuffer.isView(v)) return (v as Float64Array).slice();
  const copy: any = Array.isArray(v) ? [] : v instanceof Map ? new Map() : v instanceof Set ? new Set() : Object.create(Object.getPrototypeOf(v));
  copies.set(v, copy);
  if (v instanceof Map) for (const [k, x] of v) copy.set(k, cloneState(x, copies));
  else if (v instanceof Set) for (const x of v) copy.add(cloneState(x, copies));
  else if (Array.isArray(v)) for (const x of v) copy.push(cloneState(x, copies));
  else for (const k of Object.keys(v)) copy[k] = cloneState(v[k], copies);
  return copy;
}

function refill(target: any[], items: any[]): void {
  if (target.length === items.length && items.every((x, i) => Object.is(x, target[i]))) return;
  target.length = 0;
  for (const x of items) target.push(x);
}

/** Drops what was first set after `known` was taken; a varip outlives the discarded run. */
function forgetNew(vars: Bag, known: Set<string>): void {
  for (const key of Object.keys(vars)) {
    if (!known.has(key) && !vars[key]?.varip) delete vars[key];
  }
}

/** Variables and call histories of the script body or of one function call. */
function recordScope(scope: Bag, undo: Undo[]): void {
  for (const name of SCOPES) {
    const vars: Bag | undefined = scope[name];
    if (!vars) continue;
    const known = new Set(Object.keys(vars));
    const histories = Object.values(vars).filter(Array.isArray).map((h) => [h, h.length, h[h.length - 1]] as const);
    undo.push(() => {
      forgetNew(vars, known);
      for (const [h, length, last] of histories) {
        h.length = length;
        if (length > 0) h[length - 1] = last;
      }
    });
  }
}

/** The contents of a collection or object held by a `var`, and of everything inside it. */
function recordContents(value: unknown, seen: Set<unknown>, undo: Undo[]): void {
  if (!isObject(value) || seen.has(value)) return;
  seen.add(value);
  let inner: Iterable<unknown> = [];
  if (Array.isArray(value.array)) {
    const items = [...value.array];
    undo.push(() => refill(value.array, items));
    inner = items;
  } else if (value.map instanceof Map) {
    const entries = [...value.map];
    undo.push(() => {
      value.map.clear();
      for (const [k, v] of entries) value.map.set(k, v);
    });
    inner = entries.map(([, v]) => v);
  } else if (Array.isArray(value.matrix)) {
    const rows: any[][] = value.matrix.map((row: any[]) => [...row]);
    undo.push(() => {
      value.matrix = rows.map((row) => [...row]);
    });
    inner = rows.flat();
  } else if (isObject(value.__def__)) {
    const fields = Object.keys(value.__def__).map((k) => [k, value[k]] as const);
    undo.push(() => {
      for (const [k, v] of fields) value[k] = v;
    });
    inner = fields.map(([, v]) => v);
  }
  for (const v of inner) recordContents(v, seen, undo);
}

/** Every drawing on the chart: which ones exist and how each one looks. */
function recordDrawings(helper: Bag, undo: Undo[]): void {
  for (const [list, drawings] of Object.entries(helper)) {
    if (!Array.isArray(drawings)) continue;
    const items = drawings.map((d) => [d, isObject(d) ? Object.entries(d).map(([k, v]) => [k, clonePlain(v)] as const) : []] as const);
    undo.push(() => {
      helper[list] = items.map(([d]) => d);
      for (const [d, fields] of items) for (const [k, v] of fields) d[k] = clonePlain(v);
    });
  }
}

function recordState(ctx: any): Undo[] {
  const undo: Undo[] = [];
  const calls: Map<string, Bag> = ctx.lctx;
  const scopes: Bag[] = [ctx, ...calls.values()];
  const known = new Set(scopes);
  undo.push(() => {
    for (const call of calls.values()) {
      if (!known.has(call)) for (const name of SCOPES) forgetNew(call[name] ?? {}, new Set());
    }
  });
  const plots: Bag = ctx.plots;
  const knownPlots = new Set(Object.keys(plots));
  undo.push(() => forgetNew(plots, knownPlots));
  const held: unknown[] = [];
  const kept = new Set<unknown>();
  for (const scope of scopes) {
    recordScope(scope, undo);
    for (const v of Object.values(scope.var ?? {})) {
      if (!isSeries(v)) continue;
      const value = v.data[v.data.length - 1];
      // A varip keeps what the discarded run did to it.
      if (v.varip) recordContents(value, kept, []);
      else held.push(value);
    }
  }
  for (const value of held) recordContents(value, kept, undo);
  for (const helper of ctx._drawingHelpers ?? []) recordDrawings(helper, undo);
  return undo;
}

/**
 * Call before `run()`. The returned function puts back what the last bar's run changed; call it
 * right before `updateTail()`, with whether that adds bars.
 */
export function trackFormingBar(pineTS: object): (addsBars: boolean) => void {
  const engine = pineTS as any;
  const execute = engine._executeIterations;
  let bar = -1;
  let undo: Undo[] = [];
  /** `ta.*` states as they were before the last bar, by call. */
  const before = new Map<string, unknown>();
  let states: Bag | undefined;
  let onLastBar = false;
  engine._executeIterations = function (ctx: any, fn: unknown, start: number, end: number) {
    // The last bar always runs on its own; ticks on the same bar start from the same record.
    onLastBar = end === engine.data.length && start === end - 1;
    if (onLastBar && start !== bar) {
      bar = start;
      undo = recordState(ctx);
      before.clear();
      if (!states) {
        states = ctx.taState as Bag;
        ctx.taState = new Proxy(states, {
          get(target, key: string) {
            if (onLastBar && !before.has(key)) before.set(key, cloneState(target[key]));
            return target[key];
          },
        });
      }
    }
    return execute.call(engine, ctx, fn, start, end);
  };
  return (addsBars) => {
    for (const put of undo) put();
    // These recompute the same bar correctly on their own. But a call reached only on a discarded
    // tick would count that tick as a bar, so the run that closes the bar starts from the copies.
    if (!addsBars || !states) return;
    for (const [key, state] of before) {
      if (state === undefined) delete states[key];
      else states[key] = state;
    }
    before.clear();
  };
}
