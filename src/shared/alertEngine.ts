import type {
  AlertChangeTrigger,
  AlertCloseTrigger,
  AlertCondition,
  AlertConfirm,
  AlertDraft,
  AlertFilter,
  AlertIndicatorRef,
  AlertLogEntry,
  AlertNotify,
  AlertOperand,
  AlertPriceTrigger,
  AlertSeriesOp,
  BarAlertCondition,
  Instrument,
  PriceAlert,
  Timeframe,
} from './types.js';
import { parseTimeframe } from './timeframeUtils.js';
import { isMarketTradingAt } from './marketHours.js';

export const ALERT_COOLDOWN_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 60_000, label: '1 分钟' },
  { value: 300_000, label: '5 分钟' },
  { value: 900_000, label: '15 分钟' },
  { value: 3_600_000, label: '1 小时' },
];

export const DEFAULT_ALERT_COOLDOWN_MS = 300_000;

export const DEFAULT_ALERT_NOTIFY: AlertNotify = { toast: true, system: true, sound: true };

export const NOTIFY_LABELS: Record<keyof AlertNotify, string> = {
  toast: '弹窗',
  system: '系统通知',
  sound: '声音',
};

const DAY_MS = 86_400_000;

/** Expiry presets, in ms from now; 0 = never. */
export const ALERT_EXPIRY_PRESETS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0, label: '永不' },
  { value: DAY_MS, label: '1 天' },
  { value: 7 * DAY_MS, label: '1 周' },
  { value: 30 * DAY_MS, label: '1 个月' },
  { value: 90 * DAY_MS, label: '3 个月' },
];

export const FILTER_PRICE_OP_LABELS: Record<'gte' | 'lte', string> = {
  gte: '大于等于',
  lte: '小于等于',
};

export const PRICE_TRIGGER_LABELS: Record<AlertPriceTrigger, string> = {
  crossUp: '向上穿越',
  crossDown: '向下穿越',
  cross: '任一方向穿越',
  gte: '大于等于',
  lte: '小于等于',
};

export const CHANGE_TRIGGER_LABELS: Record<AlertChangeTrigger, string> = {
  up: '涨幅达到',
  down: '跌幅达到',
  either: '涨跌幅达到',
};

export const CLOSE_TRIGGER_LABELS: Record<AlertCloseTrigger, string> = {
  above: '收盘站上',
  below: '收盘跌破',
};

export const SERIES_OP_LABELS: Record<AlertSeriesOp, string> = {
  crossUp: '上穿',
  crossDown: '下穿',
  cross: '穿越',
  gt: '大于',
  lt: '小于',
  touch: '触碰',
};

export const CONFIRM_LABELS: Record<AlertConfirm, string> = {
  close: 'K 线收盘时',
  live: '实时',
};

const PRICE_TRIGGERS = Object.keys(PRICE_TRIGGER_LABELS) as AlertPriceTrigger[];
const SERIES_OPS = Object.keys(SERIES_OP_LABELS) as AlertSeriesOp[];
const CHANGE_TRIGGERS = Object.keys(CHANGE_TRIGGER_LABELS) as AlertChangeTrigger[];
const CLOSE_TRIGGERS = Object.keys(CLOSE_TRIGGER_LABELS) as AlertCloseTrigger[];

function positive(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0;
}

function optionalTime(n: unknown): number | undefined {
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
}

function normalizeInputs(raw: unknown): Record<string, number | string | boolean> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, number | string | boolean> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'number' ? Number.isFinite(v) : typeof v === 'string' || typeof v === 'boolean') {
      out[k] = v as number | string | boolean;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeIndicatorRef(raw: unknown): AlertIndicatorRef | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if ((r.source !== 'builtin' && r.source !== 'script') || typeof r.name !== 'string' || !r.name) return null;
  const ref: AlertIndicatorRef = { source: r.source, name: r.name };
  if (Array.isArray(r.calcParams)) {
    const params = r.calcParams.filter((n): n is number => typeof n === 'number' && Number.isFinite(n));
    if (params.length > 0) ref.calcParams = params;
  }
  const inputs = normalizeInputs(r.inputs);
  if (inputs) ref.inputs = inputs;
  if (typeof r.title === 'string' && r.title) ref.title = r.title;
  if (r.lineTitles && typeof r.lineTitles === 'object') {
    const titles: Record<string, string> = {};
    for (const [k, v] of Object.entries(r.lineTitles as Record<string, unknown>)) {
      if (typeof v === 'string') titles[k] = v;
    }
    ref.lineTitles = titles;
  }
  return ref;
}

function normalizeOperand(raw: unknown): AlertOperand | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (o.type === 'price') return { type: 'price' };
  if (o.type === 'line' && typeof o.line === 'string' && o.line) return { type: 'line', line: o.line };
  if (o.type === 'value' && typeof o.value === 'number' && Number.isFinite(o.value)) {
    return { type: 'value', value: o.value };
  }
  return null;
}

function normalizeCondition(raw: Record<string, unknown>): AlertCondition | null {
  const cond = raw.condition as Record<string, unknown> | undefined;
  if (cond && typeof cond === 'object') {
    const confirm: AlertConfirm = cond.confirm === 'live' ? 'live' : 'close';
    if (cond.kind === 'indicator' && parseTimeframe(cond.timeframe)) {
      const indicator = normalizeIndicatorRef(cond.indicator);
      const left = normalizeOperand(cond.left);
      const right = normalizeOperand(cond.right);
      const op = SERIES_OPS.includes(cond.op as AlertSeriesOp) ? (cond.op as AlertSeriesOp) : null;
      if (!indicator || !left || !right || !op || left.type === 'value') return null;
      if (left.type !== 'line' && right.type !== 'line') return null;
      return { kind: 'indicator', timeframe: cond.timeframe as Timeframe, indicator, left, op, right, confirm };
    }
    if (cond.kind === 'signal' && parseTimeframe(cond.timeframe)) {
      if (typeof cond.scriptId !== 'string' || !cond.scriptId) return null;
      if (typeof cond.signal !== 'string' || !cond.signal) return null;
      const inputs = normalizeInputs(cond.inputs);
      return {
        kind: 'signal',
        timeframe: cond.timeframe as Timeframe,
        scriptId: cond.scriptId,
        ...(inputs ? { inputs } : {}),
        ...(typeof cond.scriptTitle === 'string' && cond.scriptTitle ? { scriptTitle: cond.scriptTitle } : {}),
        signal: cond.signal,
        confirm,
      };
    }
    if (cond.kind === 'price' && positive(cond.price)) {
      const trigger = PRICE_TRIGGERS.includes(cond.trigger as AlertPriceTrigger)
        ? (cond.trigger as AlertPriceTrigger)
        : 'cross';
      return { kind: 'price', trigger, price: cond.price };
    }
    if (cond.kind === 'change' && positive(cond.percent)) {
      const trigger = CHANGE_TRIGGERS.includes(cond.trigger as AlertChangeTrigger)
        ? (cond.trigger as AlertChangeTrigger)
        : 'either';
      return { kind: 'change', trigger, percent: cond.percent };
    }
    if (cond.kind === 'close' && positive(cond.price) && parseTimeframe(cond.timeframe)) {
      const trigger = CLOSE_TRIGGERS.includes(cond.trigger as AlertCloseTrigger)
        ? (cond.trigger as AlertCloseTrigger)
        : 'above';
      return { kind: 'close', trigger, price: cond.price, timeframe: cond.timeframe as Timeframe };
    }
    return null;
  }
  // Legacy shape: { price, direction: 'up' | 'down' } fired on reaching the price.
  if (positive(raw.price)) {
    return { kind: 'price', trigger: raw.direction === 'down' ? 'lte' : 'gte', price: raw.price };
  }
  return null;
}

function normalizeFilter(raw: unknown): AlertFilter | null {
  if (!raw || typeof raw !== 'object') return null;
  const f = raw as Record<string, unknown>;
  if (f.kind === 'price' && positive(f.price)) {
    return { kind: 'price', op: f.op === 'lte' ? 'lte' : 'gte', price: f.price };
  }
  if (f.kind === 'change' && positive(f.percent)) {
    const trigger = CHANGE_TRIGGERS.includes(f.trigger as AlertChangeTrigger)
      ? (f.trigger as AlertChangeTrigger)
      : 'either';
    return { kind: 'change', trigger, percent: f.percent };
  }
  return null;
}

function normalizeNotify(raw: unknown): AlertNotify | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const n = raw as Record<string, unknown>;
  return { toast: n.toast !== false, system: n.system !== false, sound: n.sound !== false };
}

/** Validates a persisted alert and migrates the legacy price-only shape. */
export function normalizeAlert(raw: unknown): PriceAlert | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const instrument = r.instrument as Instrument | undefined;
  if (typeof r.id !== 'string' || !instrument || typeof instrument.id !== 'string') return null;
  const condition = normalizeCondition(r);
  if (!condition) return null;
  const frequency = r.frequency === 'every' ? 'every' : 'once';
  return {
    id: r.id,
    instrument,
    condition,
    frequency,
    cooldownMs: positive(r.cooldownMs) ? r.cooldownMs : DEFAULT_ALERT_COOLDOWN_MS,
    createdAt: optionalTime(r.createdAt) ?? Date.now(),
    triggeredAt: optionalTime(r.triggeredAt),
    lastTriggeredAt: optionalTime(r.lastTriggeredAt) ?? optionalTime(r.triggeredAt),
    armed: r.armed === false ? false : undefined,
    lastBarTime: optionalTime(r.lastBarTime),
    firedBarTime: optionalTime(r.firedBarTime),
    filters: Array.isArray(r.filters)
      ? (r.filters.map(normalizeFilter).filter(Boolean) as AlertFilter[])
      : undefined,
    expiresAt: optionalTime(r.expiresAt),
    message: typeof r.message === 'string' && r.message.trim() ? r.message.trim() : undefined,
    notify: normalizeNotify(r.notify),
  };
}

export function normalizeAlerts(raw: unknown): PriceAlert[] {
  if (!Array.isArray(raw)) return [];
  const out: PriceAlert[] = [];
  for (const item of raw) {
    const a = normalizeAlert(item);
    if (a) out.push(a);
  }
  return out;
}

export type AlertStatus = 'live' | 'triggered' | 'expired';

/** A 'once' alert is finished after firing; any alert is finished once expired. */
export function alertStatus(a: PriceAlert, now = Date.now()): AlertStatus {
  if (a.frequency === 'once' && a.triggeredAt) return 'triggered';
  if (a.expiresAt !== undefined && now >= a.expiresAt) return 'expired';
  return 'live';
}

export function isAlertLive(a: PriceAlert, now = Date.now()): boolean {
  return alertStatus(a, now) === 'live';
}

/** Conditions judged on polled K lines of a timeframe rather than on live quotes. */
export function isBarCondition(cond: AlertCondition): cond is BarAlertCondition {
  return cond.kind === 'close' || cond.kind === 'indicator' || cond.kind === 'signal';
}

/** Price shown as a line on the chart (price and close conditions). */
export function alertLinePrice(a: PriceAlert): number | null {
  const c = a.condition;
  return c.kind === 'price' || c.kind === 'close' ? c.price : null;
}

export function withAlertPrice(cond: AlertCondition, price: number): AlertCondition {
  return cond.kind === 'price' || cond.kind === 'close' ? { ...cond, price } : cond;
}

/** Fresh alert from editor fields; runtime state cleared. */
export function createAlert(id: string, draft: AlertDraft, now: number): PriceAlert {
  return {
    id,
    instrument: draft.instrument,
    condition: draft.condition,
    frequency: draft.frequency,
    cooldownMs: draft.cooldownMs,
    createdAt: now,
    ...optionalDraftFields(draft),
  };
}

function optionalDraftFields(d: Partial<AlertDraft>): Partial<PriceAlert> {
  const out: Partial<PriceAlert> = {};
  if (d.filters && d.filters.length > 0) out.filters = d.filters;
  if (d.expiresAt !== undefined) out.expiresAt = d.expiresAt;
  if (d.message && d.message.trim()) out.message = d.message.trim();
  if (d.notify) out.notify = d.notify;
  return out;
}

/** Editor fields of an alert, without its runtime state. */
export function draftOfAlert(a: PriceAlert): AlertDraft {
  return {
    instrument: a.instrument,
    condition: a.condition,
    frequency: a.frequency,
    cooldownMs: a.cooldownMs,
    filters: a.filters,
    expiresAt: a.expiresAt,
    message: a.message,
    notify: a.notify,
  };
}

function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}

/** Same symbol and same condition: re-enabling one while the other is live would only duplicate it. */
export function sameAlertTarget(
  a: Pick<AlertDraft, 'instrument' | 'condition'>,
  b: Pick<AlertDraft, 'instrument' | 'condition'>,
): boolean {
  return a.instrument.id === b.instrument.id && stableJson(a.condition) === stableJson(b.condition);
}

/** Default days fired alerts stay in 最近触发 (and finished alerts in the list); 0 keeps them. */
export const DEFAULT_ALERT_LOG_DAYS = 7;
/** Hard cap so the state file cannot grow without bound, whatever the retention. */
export const ALERT_LOG_MAX = 500;

function expired(at: number, now: number, days: number): boolean {
  return days > 0 && now - at >= days * DAY_MS;
}

/** Newest first, within the retention days and at most ALERT_LOG_MAX entries. */
export function pruneAlertLog(log: AlertLogEntry[], now = Date.now(), days = DEFAULT_ALERT_LOG_DAYS): AlertLogEntry[] {
  const kept = log.filter((e) => !expired(e.at, now, days)).sort((x, y) => y.at - x.at);
  return kept.length > ALERT_LOG_MAX ? kept.slice(0, ALERT_LOG_MAX) : kept;
}

export function normalizeAlertLog(raw: unknown, now = Date.now(), days = DEFAULT_ALERT_LOG_DAYS): AlertLogEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: AlertLogEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const e = item as Partial<AlertLogEntry>;
    if (typeof e.id !== 'string' || typeof e.alertId !== 'string' || typeof e.at !== 'number') continue;
    // The stored alert carries the instrument and condition; normalize it like a saved alert.
    const alert = normalizeAlert({ id: e.alertId, createdAt: e.at, frequency: 'once', cooldownMs: 0, ...e.draft });
    if (!alert) continue;
    out.push({
      id: e.id,
      alertId: e.alertId,
      instrument: alert.instrument,
      timeframe: typeof e.timeframe === 'string' ? e.timeframe : undefined,
      title: typeof e.title === 'string' ? e.title : '',
      values: typeof e.values === 'string' ? e.values : '',
      at: e.at,
      barTime: typeof e.barTime === 'number' ? e.barTime : undefined,
      spark: e.spark && typeof e.spark === 'object' && Array.isArray(e.spark.main) ? e.spark : undefined,
      draft: draftOfAlert(alert),
    });
  }
  return pruneAlertLog(out, now, days);
}

/** Drops alerts that finished (fired once or expired) longer ago than the retention days. */
export function pruneFinishedAlerts(alerts: PriceAlert[], now = Date.now(), days = DEFAULT_ALERT_LOG_DAYS): PriceAlert[] {
  const kept = alerts.filter((a) => {
    const status = alertStatus(a, now);
    if (status === 'live') return true;
    const endedAt = status === 'triggered' ? a.triggeredAt! : a.expiresAt!;
    return !expired(endedAt, now, days);
  });
  return kept.length === alerts.length ? alerts : kept;
}

/**
 * Applies editor fields to an existing alert and re-arms it. A full draft
 * (from the editor) replaces the optional fields; a partial patch (chart drag)
 * keeps them.
 */
export function reviseAlert(a: PriceAlert, patch: Partial<AlertDraft>): PriceAlert {
  const full = 'frequency' in patch;
  return {
    id: a.id,
    instrument: patch.instrument ?? a.instrument,
    condition: patch.condition ?? a.condition,
    frequency: patch.frequency ?? a.frequency,
    cooldownMs: patch.cooldownMs ?? a.cooldownMs,
    createdAt: a.createdAt,
    ...optionalDraftFields(full ? patch : { ...a, ...patch }),
  };
}

/** Whether every extra condition holds for this quote (true when there are none). */
export function filtersHold(filters: AlertFilter[] | undefined, quote: QuoteSample | undefined): boolean {
  if (!filters || filters.length === 0) return true;
  if (!quote || !positive(quote.price)) return false;
  return filters.every((f) => {
    if (f.kind === 'price') return f.op === 'gte' ? quote.price >= f.price : quote.price <= f.price;
    const cp = quote.changePercent;
    if (typeof cp !== 'number' || !Number.isFinite(cp)) return false;
    return f.trigger === 'up' ? cp >= f.percent : f.trigger === 'down' ? cp <= -f.percent : Math.abs(cp) >= f.percent;
  });
}

function inCooldown(a: PriceAlert, now: number): boolean {
  return (
    a.frequency === 'every' &&
    a.lastTriggeredAt !== undefined &&
    now - a.lastTriggeredAt < a.cooldownMs
  );
}

function fired(a: PriceAlert, now: number, extra: Partial<PriceAlert> = {}): PriceAlert {
  return {
    ...a,
    ...extra,
    lastTriggeredAt: now,
    triggeredAt: a.frequency === 'once' ? now : a.triggeredAt,
  };
}

/** Level conditions fire once while held, then wait until they stop holding. */
function evaluateLevel(a: PriceAlert, holds: boolean, now: number): { fire: boolean; next: PriceAlert } {
  const armed = a.armed !== false;
  if (!holds) {
    return armed ? { fire: false, next: a } : { fire: false, next: { ...a, armed: undefined } };
  }
  if (!armed || inCooldown(a, now)) return { fire: false, next: a };
  return { fire: true, next: fired(a, now, { armed: a.frequency === 'every' ? false : undefined }) };
}

export interface QuoteSample {
  price: number;
  changePercent?: number;
}

/**
 * Evaluates a price / change alert against the latest quote.
 * `prevPrice` is the previous quote seen for the instrument (crossing needs it).
 */
export function evaluateQuoteAlert(
  a: PriceAlert,
  prevPrice: number | undefined,
  quote: QuoteSample,
  now: number,
): { fire: boolean; next: PriceAlert } {
  if (!isAlertLive(a, now) || !positive(quote.price)) return { fire: false, next: a };
  const cond = a.condition;
  const ok = filtersHold(a.filters, quote);
  if (cond.kind === 'price') {
    const p = quote.price;
    if (cond.trigger === 'gte') return evaluateLevel(a, ok && p >= cond.price, now);
    if (cond.trigger === 'lte') return evaluateLevel(a, ok && p <= cond.price, now);
    if (!positive(prevPrice)) return { fire: false, next: a };
    const up = prevPrice < cond.price && p >= cond.price;
    const down = prevPrice > cond.price && p <= cond.price;
    const hit = cond.trigger === 'crossUp' ? up : cond.trigger === 'crossDown' ? down : up || down;
    if (!hit || !ok || inCooldown(a, now)) return { fire: false, next: a };
    return { fire: true, next: fired(a, now) };
  }
  if (cond.kind === 'change') {
    const cp = quote.changePercent;
    if (typeof cp !== 'number' || !Number.isFinite(cp)) return { fire: false, next: a };
    const holds =
      cond.trigger === 'up'
        ? cp >= cond.percent
        : cond.trigger === 'down'
          ? cp <= -cond.percent
          : Math.abs(cp) >= cond.percent;
    return evaluateLevel(a, ok && holds, now);
  }
  return { fire: false, next: a };
}

export interface ClosedBar {
  timestamp: number;
  close: number;
}

/**
 * Evaluates a close alert against the two most recent closed bars (oldest first).
 * Fires when the newest closed bar closes across the price; each bar is judged once.
 * The first evaluation after creation only records the bar.
 */
export function evaluateCloseAlert(
  a: PriceAlert,
  closed: ClosedBar[],
  now: number,
  quote?: QuoteSample,
): { fire: boolean; next: PriceAlert } {
  const cond = a.condition;
  if (cond.kind !== 'close' || !isAlertLive(a, now) || closed.length < 2) {
    return { fire: false, next: a };
  }
  const prev = closed[closed.length - 2];
  const last = closed[closed.length - 1];
  if (a.lastBarTime === undefined) return { fire: false, next: { ...a, lastBarTime: last.timestamp } };
  if (last.timestamp <= a.lastBarTime) return { fire: false, next: a };
  const next = { ...a, lastBarTime: last.timestamp };
  const hit =
    cond.trigger === 'above'
      ? prev.close <= cond.price && last.close > cond.price
      : prev.close >= cond.price && last.close < cond.price;
  if (!hit || !filtersHold(a.filters, quote) || inCooldown(a, now)) return { fire: false, next };
  return { fire: true, next: fired(next, now) };
}

/** Bars plus the series an indicator / signal alert compares, all index-aligned (oldest first). */
export interface BarFrame {
  times: number[];
  high: number[];
  low: number[];
  close: number[];
  /** Resolved operands: price → close, line → the line, value → constant. */
  left?: Array<number | null>;
  right?: Array<number | null>;
  /** Signal alerts: whether the signal is on at each bar. */
  signal?: boolean[];
}

function at(series: Array<number | null> | undefined, i: number): number | null {
  const v = series?.[i];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/**
 * Evaluates an indicator / signal alert on the newest bar of the frame.
 * 'close' frames hold only closed bars and judge each bar once; the first
 * evaluation after creation only records the bar for crossing-type ops.
 * 'live' frames end with the forming bar and fire at most once per bar.
 */
export function evaluateBarAlert(
  a: PriceAlert,
  frame: BarFrame,
  now: number,
  quote?: QuoteSample,
): { fire: boolean; next: PriceAlert } {
  const cond = a.condition;
  const n = frame.times.length;
  const none = { fire: false, next: a };
  if ((cond.kind !== 'indicator' && cond.kind !== 'signal') || !isAlertLive(a, now) || n < 2) return none;
  const i = n - 1;
  const t = frame.times[i];
  const live = cond.confirm === 'live';
  const level = cond.kind === 'indicator' && (cond.op === 'gt' || cond.op === 'lt');
  let next = a;
  if (live) {
    if (a.firedBarTime === t) return none;
  } else {
    if (a.lastBarTime !== undefined && t <= a.lastBarTime) return none;
    next = { ...a, lastBarTime: t };
    if (a.lastBarTime === undefined && !level) return { fire: false, next };
  }
  const ok = filtersHold(a.filters, quote);
  const mark = live ? { firedBarTime: t } : {};

  if (cond.kind === 'indicator' && level) {
    const l = at(frame.left, i);
    const r = at(frame.right, i);
    const holds = l !== null && r !== null && (cond.op === 'gt' ? l > r : l < r);
    const res = evaluateLevel(next, ok && holds, now);
    return res.fire ? { fire: true, next: { ...res.next, ...mark } } : res;
  }

  let hit = false;
  if (cond.kind === 'signal') {
    hit = frame.signal?.[i] === true;
  } else if (cond.op === 'touch') {
    const lineSide = cond.left.type === 'line' && cond.right.type === 'price' ? frame.left : frame.right;
    const v = at(lineSide, i);
    hit = v !== null && frame.low[i] <= v && v <= frame.high[i];
  } else {
    const l = at(frame.left, i);
    const r = at(frame.right, i);
    const lp = at(frame.left, i - 1);
    const rp = at(frame.right, i - 1);
    if (l !== null && r !== null && lp !== null && rp !== null) {
      const up = lp <= rp && l > r;
      const down = lp >= rp && l < r;
      hit = cond.op === 'crossUp' ? up : cond.op === 'crossDown' ? down : up || down;
    }
  }
  if (!hit || !ok || inCooldown(a, now)) return { fire: false, next };
  return { fire: true, next: fired(next, now, mark) };
}

const SCAN_STEP_MS = 5 * 60_000;

/**
 * Exact end of a bar stamped at its period start, or null when it can't be told
 * from the bar alone (multi-day / multi-week bars grouped by trading days).
 */
function barPeriodEnd(timestamp: number, timeframe: Timeframe, crypto: boolean): number | null {
  const tf = parseTimeframe(timeframe);
  if (!tf) return null;
  switch (tf.unit) {
    case 'm':
      return timestamp + tf.span * 60_000;
    case 'h':
      return timestamp + tf.span * 3_600_000;
    case 'd':
      return tf.span === 1 || crypto ? timestamp + tf.span * DAY_MS : null;
    case 'w':
      return tf.span === 1 || crypto ? timestamp + tf.span * 7 * DAY_MS : null;
    case 'M': {
      // Stamped at local midnight (within 14h of UTC midnight), so +14h gives the local date.
      const d = new Date(timestamp + 14 * 3_600_000);
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth();
      const days = (Date.UTC(y, m + tf.span, 1) - Date.UTC(y, m, 1)) / DAY_MS;
      return timestamp + days * DAY_MS;
    }
    default:
      return null;
  }
}

/**
 * Bars whose period has finished; the forming bar is dropped. Every bar but the
 * newest is finished. The newest is finished once its period end has passed or,
 * for markets with known hours, once no trading is left before that end (A 股日线
 * after 15:00, 周线 on Friday evening).
 */
export function closedBarsOf<T extends ClosedBar>(
  bars: T[],
  timeframe: Timeframe,
  now: number,
  instrument?: Pick<Instrument, 'market' | 'symbol' | 'secid'>,
): T[] {
  const tf = parseTimeframe(timeframe);
  if (!tf || bars.length === 0) return [];
  const sorted = [...bars].sort((a, b) => a.timestamp - b.timestamp);
  const last = sorted[sorted.length - 1];
  const crypto = instrument?.market === 'CRYPTO';
  const end = barPeriodEnd(last.timestamp, timeframe, crypto);
  let lastClosed = end !== null && end <= now;
  if (!lastClosed && end !== null && instrument && !crypto && now >= last.timestamp) {
    const usRegularOnly = tf.unit === 'd' || tf.unit === 'w' || tf.unit === 'M';
    let tradingLeft: boolean | null = false;
    for (let t = now; t < end; t += SCAN_STEP_MS) {
      const open = isMarketTradingAt(instrument, t, { usRegularOnly });
      if (open !== false) {
        tradingLeft = open;
        break;
      }
    }
    lastClosed = tradingLeft === false;
  }
  return lastClosed ? sorted : sorted.slice(0, -1);
}

/** How often a close alert's timeframe is polled. */
export function closePollIntervalMs(timeframe: Timeframe): number {
  const tf = parseTimeframe(timeframe);
  const spanMs = (tf?.approxMinutes ?? 60) * 60_000;
  return Math.min(300_000, Math.max(15_000, Math.round(spanMs / 4)));
}

function fmt(n: number, precision: number): string {
  return n.toFixed(precision);
}

/** Indicator readings: up to 4 decimals, trailing zeros dropped. */
/** Readable indicator value: price precision (at least 2) from 1 up, 4 places below 1; no trailing zeros. */
export function formatIndicatorValue(v: number, precision = 2): string {
  const places = Math.abs(v) >= 1 ? Math.max(2, precision) : Math.max(4, precision);
  return String(Number(v.toFixed(Math.min(places, 10))));
}

/** "KDJ(9,3,3)" for built-ins, the script name for scripts. */
export function indicatorLabel(ref: AlertIndicatorRef): string {
  if (ref.source === 'script') return ref.title ?? '自编指标';
  return ref.calcParams && ref.calcParams.length > 0 ? `${ref.name}(${ref.calcParams.join(',')})` : ref.name;
}

export function lineTitle(ref: AlertIndicatorRef, line: string): string {
  return ref.lineTitles?.[line] ?? line.toUpperCase();
}

/** A line title that already names its indicator (MA5, EMA20, RSI6) needs no prefix. */
function lineNamesIndicator(ref: AlertIndicatorRef, title: string): boolean {
  return ref.source === 'builtin' && title.toUpperCase().startsWith(ref.name.toUpperCase());
}

/** e.g. "KDJ(9,3,3) J 上穿 100"、"价格触碰 EMA20"、"KDJ(9,3,3) K 上穿 D". */
function describeIndicatorCondition(cond: Extract<AlertCondition, { kind: 'indicator' }>, precision: number): string {
  const ref = cond.indicator;
  let prefixed = false;
  const side = (o: AlertOperand): string => {
    if (o.type === 'price') return '价格';
    if (o.type === 'value') return formatIndicatorValue(o.value);
    const title = lineTitle(ref, o.line);
    if (prefixed || lineNamesIndicator(ref, title)) return title;
    prefixed = true;
    return `${indicatorLabel(ref)} ${title}`;
  };
  const op = SERIES_OP_LABELS[cond.op];
  const left = side(cond.left);
  const right = cond.right.type === 'value' && cond.left.type === 'price' ? fmt(cond.right.value, precision) : side(cond.right);
  return cond.left.type === 'price' ? `价格${op} ${right}` : `${left} ${op} ${right}`;
}

/**
 * One-line condition text, e.g. "向上穿越 123.45"、"1h 收盘站上 10.20"、"涨幅达到 5%"、
 * "15m KDJ(9,3,3) J 上穿 100". `withTimeframe` false drops the timeframe prefix.
 */
export function describeAlertCondition(cond: AlertCondition, precision: number, withTimeframe = true): string {
  if (cond.kind === 'price') return `${PRICE_TRIGGER_LABELS[cond.trigger]} ${fmt(cond.price, precision)}`;
  if (cond.kind === 'change') return `${CHANGE_TRIGGER_LABELS[cond.trigger]} ${cond.percent}%`;
  const tf = withTimeframe ? `${parseTimeframe(cond.timeframe)?.label ?? cond.timeframe} ` : '';
  if (cond.kind === 'close') return `${tf}${CLOSE_TRIGGER_LABELS[cond.trigger]} ${fmt(cond.price, precision)}`;
  if (cond.kind === 'indicator') return `${tf}${describeIndicatorCondition(cond, precision)}`;
  return `${tf}${cond.scriptTitle ?? '自编指标'}：${cond.signal}`;
}

export function describeAlertFilter(f: AlertFilter, precision: number): string {
  if (f.kind === 'price') return `价格${FILTER_PRICE_OP_LABELS[f.op]} ${fmt(f.price, precision)}`;
  return `${CHANGE_TRIGGER_LABELS[f.trigger]} ${f.percent}%`;
}

/** Main condition plus every extra condition, joined with "且". */
export function describeAlert(a: PriceAlert, precision: number, withTimeframe = true): string {
  return [
    describeAlertCondition(a.condition, precision, withTimeframe),
    ...(a.filters ?? []).map((f) => describeAlertFilter(f, precision)),
  ].join(' 且 ');
}

/** Default price trigger for a price picked relative to the current quote. */
export function defaultPriceTrigger(price: number, current: number | undefined): AlertPriceTrigger {
  if (!positive(current) || price === current) return 'cross';
  return price > current ? 'crossUp' : 'crossDown';
}
