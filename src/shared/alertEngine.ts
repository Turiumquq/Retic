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

export const PRICE_TRIGGER_LABELS: Record<AlertPriceTrigger, string> = {
  crossUp: '向上穿越',
  crossDown: '向下穿越',
  cross: '任一方向穿越',
  gte: '大于等于',
  lte: '小于等于',
  enter: '进入通道',
  exit: '离开通道',
  inside: '在通道内',
  outside: '在通道外',
};

/** Price triggers that hold as a state (fire once while held), rather than happen at a crossing. */
export const PRICE_LEVEL_TRIGGERS: ReadonlyArray<AlertPriceTrigger> = ['gte', 'lte', 'inside', 'outside'];

export function isPriceChannel(trigger: AlertPriceTrigger): boolean {
  return trigger === 'enter' || trigger === 'exit' || trigger === 'inside' || trigger === 'outside';
}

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
  enter: '进入通道',
  exit: '离开通道',
  inside: '在通道内',
  outside: '在通道外',
  moveUp: '上涨',
  moveDown: '下跌',
  moveUpPct: '上涨 %',
  moveDownPct: '下跌 %',
};

export function isChannelOp(op: AlertSeriesOp): boolean {
  return op === 'enter' || op === 'exit' || op === 'inside' || op === 'outside';
}

export function isMoveOp(op: AlertSeriesOp): boolean {
  return op === 'moveUp' || op === 'moveDown' || op === 'moveUpPct' || op === 'moveDownPct';
}

/** Series ops that hold as a state on a bar (fire once while held) rather than happen on it. */
export function isLevelSeriesOp(op: AlertSeriesOp): boolean {
  return op === 'gt' || op === 'lt' || op === 'inside' || op === 'outside' || isMoveOp(op);
}

/** Most bars a moving op may look back over. */
export const MAX_MOVE_BARS = 500;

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
  if (o.type === 'line' && typeof o.line === 'string' && o.line) {
    if (o.indicator === undefined) return { type: 'line', line: o.line };
    const indicator = normalizeIndicatorRef(o.indicator);
    return indicator ? { type: 'line', line: o.line, indicator } : null;
  }
  if (o.type === 'value' && typeof o.value === 'number' && Number.isFinite(o.value)) {
    return { type: 'value', value: o.value };
  }
  return null;
}

/** Indicator conditions: each op's operands checked, every line resolvable to an indicator. */
function normalizeIndicatorCondition(cond: Record<string, unknown>, confirm: AlertConfirm): AlertCondition | null {
  const indicator = cond.indicator === undefined ? undefined : normalizeIndicatorRef(cond.indicator);
  if (indicator === null) return null;
  const left = normalizeOperand(cond.left);
  const right = normalizeOperand(cond.right);
  const op = SERIES_OPS.includes(cond.op as AlertSeriesOp) ? (cond.op as AlertSeriesOp) : null;
  if (!left || !right || !op || left.type === 'value') return null;
  const lower = isChannelOp(op) ? normalizeOperand(cond.lower) : undefined;
  if (lower === null) return null;
  const operands = [left, right, ...(lower ? [lower] : [])];
  if (operands.some((o) => o.type === 'line' && !o.indicator && !indicator)) return null;
  const out: Extract<AlertCondition, { kind: 'indicator' }> = {
    kind: 'indicator',
    timeframe: cond.timeframe as Timeframe,
    ...(indicator ? { indicator } : {}),
    left,
    op,
    right,
    confirm,
  };
  if (isMoveOp(op)) {
    const bars = cond.bars;
    if (right.type !== 'value' || !(right.value > 0)) return null;
    if (typeof bars !== 'number' || !Number.isInteger(bars) || bars < 1 || bars > MAX_MOVE_BARS) return null;
    out.bars = bars;
    return out;
  }
  if (!operands.some((o) => o.type === 'line')) return null;
  if (op === 'touch' && !(left.type === 'price' && right.type === 'line')) return null;
  if (lower) out.lower = lower;
  return out;
}

/** A condition object (main or extra), or null when it is not a valid one. */
function normalizeConditionValue(cond: Record<string, unknown>): AlertCondition | null {
  const confirm: AlertConfirm = cond.confirm === 'live' ? 'live' : 'close';
  if (cond.kind === 'indicator' && parseTimeframe(cond.timeframe)) {
    return normalizeIndicatorCondition(cond, confirm);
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
    if (!isPriceChannel(trigger)) return { kind: 'price', trigger, price: cond.price };
    if (!positive(cond.lower) || cond.lower === cond.price) return null;
    return {
      kind: 'price',
      trigger,
      price: Math.max(cond.price, cond.lower),
      lower: Math.min(cond.price, cond.lower),
    };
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

function normalizeCondition(raw: Record<string, unknown>): AlertCondition | null {
  const cond = raw.condition as Record<string, unknown> | undefined;
  if (cond && typeof cond === 'object') return normalizeConditionValue(cond);
  // Legacy shape: { price, direction: 'up' | 'down' } fired on reaching the price.
  if (positive(raw.price)) {
    return { kind: 'price', trigger: raw.direction === 'down' ? 'lte' : 'gte', price: raw.price };
  }
  return null;
}

/** Extra conditions; the old price filter `{ kind: 'price', op }` reads as a reach trigger. */
function normalizeFilter(raw: unknown): AlertFilter | null {
  if (!raw || typeof raw !== 'object') return null;
  const f = raw as Record<string, unknown>;
  if (f.kind === 'price' && f.trigger === undefined && (f.op === 'gte' || f.op === 'lte')) {
    return positive(f.price) ? { kind: 'price', trigger: f.op, price: f.price } : null;
  }
  return normalizeConditionValue(f);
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

/** Price shown as a line on the chart (single-price price and close conditions). */
export function alertLinePrice(a: PriceAlert): number | null {
  const c = a.condition;
  if (c.kind === 'price') return isPriceChannel(c.trigger) ? null : c.price;
  return c.kind === 'close' ? c.price : null;
}

export function withAlertPrice(cond: AlertCondition, price: number): AlertCondition {
  if (cond.kind === 'price' && isPriceChannel(cond.trigger)) return cond;
  return cond.kind === 'price' || cond.kind === 'close' ? { ...cond, price } : cond;
}

/** Stable identity of an indicator computation (title / line names left out). */
export function indicatorRefKey(ref: AlertIndicatorRef): string {
  return stableJson({ source: ref.source, name: ref.name, calcParams: ref.calcParams, inputs: ref.inputs });
}

/** The indicator a line operand reads. */
export function operandIndicator(
  cond: Extract<AlertCondition, { kind: 'indicator' }>,
  o: AlertOperand,
): AlertIndicatorRef | undefined {
  return o.type === 'line' ? (o.indicator ?? cond.indicator) : undefined;
}

/** Every distinct indicator a condition reads, in operand order. */
export function conditionIndicators(cond: AlertCondition): AlertIndicatorRef[] {
  if (cond.kind !== 'indicator') return [];
  const out: AlertIndicatorRef[] = [];
  const seen = new Set<string>();
  for (const o of [cond.left, cond.right, ...(cond.lower ? [cond.lower] : [])]) {
    const ref = operandIndicator(cond, o);
    if (!ref) continue;
    const key = indicatorRefKey(ref);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ref);
  }
  return out;
}

/** Bar timeframes an alert reads: its main condition's, then its extra conditions'. */
export function alertBarConditions(a: Pick<PriceAlert, 'condition' | 'filters'>): BarAlertCondition[] {
  return [a.condition, ...(a.filters ?? [])].filter(isBarCondition);
}

/** Identity of one extra condition of an alert, for caching its latest bar reading. */
export function filterKey(alertId: string, f: AlertFilter): string {
  return `${alertId}|${stableJson(f)}`;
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

/** What extra conditions are judged on. */
export interface FilterContext {
  quote?: QuoteSample;
  /** Previous quote price, for crossing-type price conditions. */
  prevPrice?: number;
  /** Latest bar reading of a bar-kind extra condition; undefined while not read yet. */
  barHit?: (f: BarAlertCondition) => boolean | undefined;
}

/** Whether a price / change condition holds or happened for this quote. `level`: it is a state. */
export function quoteConditionHit(
  cond: Extract<AlertCondition, { kind: 'price' | 'change' }>,
  prevPrice: number | undefined,
  quote: QuoteSample | undefined,
): { hit: boolean; level: boolean } {
  if (cond.kind === 'change') {
    const cp = quote?.changePercent;
    if (typeof cp !== 'number' || !Number.isFinite(cp)) return { hit: false, level: true };
    const hit =
      cond.trigger === 'up' ? cp >= cond.percent : cond.trigger === 'down' ? cp <= -cond.percent : Math.abs(cp) >= cond.percent;
    return { hit, level: true };
  }
  const level = PRICE_LEVEL_TRIGGERS.includes(cond.trigger);
  if (!quote || !positive(quote.price)) return { hit: false, level };
  const p = quote.price;
  const hi = cond.price;
  const lo = cond.lower ?? cond.price;
  const inside = (v: number) => v >= lo && v <= hi;
  switch (cond.trigger) {
    case 'gte':
      return { hit: p >= hi, level };
    case 'lte':
      return { hit: p <= hi, level };
    case 'inside':
      return { hit: inside(p), level };
    case 'outside':
      return { hit: !inside(p), level };
    default:
      break;
  }
  if (!positive(prevPrice)) return { hit: false, level };
  if (cond.trigger === 'enter') return { hit: !inside(prevPrice) && inside(p), level };
  if (cond.trigger === 'exit') return { hit: inside(prevPrice) && !inside(p), level };
  const up = prevPrice < hi && p >= hi;
  const down = prevPrice > hi && p <= hi;
  return { hit: cond.trigger === 'crossUp' ? up : cond.trigger === 'crossDown' ? down : up || down, level };
}

/** Whether every extra condition holds (true when there are none). */
export function filtersHold(filters: AlertFilter[] | undefined, ctx: FilterContext = {}): boolean {
  if (!filters || filters.length === 0) return true;
  return filters.every((f) =>
    isBarCondition(f) ? ctx.barHit?.(f) === true : quoteConditionHit(f, ctx.prevPrice, ctx.quote).hit,
  );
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
  barHit?: FilterContext['barHit'],
): { fire: boolean; next: PriceAlert } {
  if (!isAlertLive(a, now) || !positive(quote.price)) return { fire: false, next: a };
  const cond = a.condition;
  if (cond.kind !== 'price' && cond.kind !== 'change') return { fire: false, next: a };
  if (cond.kind === 'change') {
    const cp = quote.changePercent;
    if (typeof cp !== 'number' || !Number.isFinite(cp)) return { fire: false, next: a };
  }
  const ok = filtersHold(a.filters, { quote, prevPrice, barHit });
  const { hit, level } = quoteConditionHit(cond, prevPrice, quote);
  if (level) return evaluateLevel(a, ok && hit, now);
  if (!hit || !ok || inCooldown(a, now)) return { fire: false, next: a };
  return { fire: true, next: fired(a, now) };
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
  ctx?: FilterContext,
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
  if (!hit || !filtersHold(a.filters, ctx) || inCooldown(a, now)) return { fire: false, next };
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
  /** Channel ops: the lower bound. */
  lower?: Array<number | null>;
  /** Signal alerts: whether the signal is on at each bar. */
  signal?: boolean[];
}

function at(series: Array<number | null> | undefined, i: number): number | null {
  const v = series?.[i];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/**
 * Whether a bar condition happened (crossings, signals) or holds (levels) at bar
 * `i` of its frame. Close conditions read `frame.close`.
 */
export function barConditionHit(cond: BarAlertCondition, frame: BarFrame, i: number): boolean {
  if (i < 0 || i >= frame.times.length) return false;
  if (cond.kind === 'signal') return frame.signal?.[i] === true;
  if (cond.kind === 'close') {
    if (i < 1) return false;
    const prev = frame.close[i - 1];
    const last = frame.close[i];
    return cond.trigger === 'above' ? prev <= cond.price && last > cond.price : prev >= cond.price && last < cond.price;
  }
  const op = cond.op;
  if (op === 'touch') {
    const v = at(frame.right, i);
    return v !== null && frame.low[i] <= v && v <= frame.high[i];
  }
  if (isMoveOp(op)) {
    const n = cond.bars ?? 1;
    const amount = cond.right.type === 'value' ? cond.right.value : NaN;
    const now = at(frame.left, i);
    const then = at(frame.left, i - n);
    if (now === null || then === null || !(amount > 0)) return false;
    if (op === 'moveUp') return now - then >= amount;
    if (op === 'moveDown') return then - now >= amount;
    if (then === 0) return false;
    const pct = ((now - then) / Math.abs(then)) * 100;
    return op === 'moveUpPct' ? pct >= amount : -pct >= amount;
  }
  if (isChannelOp(op)) {
    const inside = (k: number): boolean | null => {
      const v = at(frame.left, k);
      const a = at(frame.right, k);
      const b = at(frame.lower, k);
      if (v === null || a === null || b === null) return null;
      return v >= Math.min(a, b) && v <= Math.max(a, b);
    };
    const cur = inside(i);
    if (cur === null) return false;
    if (op === 'inside') return cur;
    if (op === 'outside') return !cur;
    const prev = inside(i - 1);
    if (prev === null) return false;
    return op === 'enter' ? !prev && cur : prev && !cur;
  }
  const l = at(frame.left, i);
  const r = at(frame.right, i);
  if (l === null || r === null) return false;
  if (op === 'gt') return l > r;
  if (op === 'lt') return l < r;
  const lp = at(frame.left, i - 1);
  const rp = at(frame.right, i - 1);
  if (lp === null || rp === null) return false;
  const up = lp <= rp && l > r;
  const down = lp >= rp && l < r;
  return op === 'crossUp' ? up : op === 'crossDown' ? down : up || down;
}

/**
 * Evaluates an indicator / signal alert on the newest bar of the frame.
 * 'close' frames hold only closed bars and judge each bar once; the first
 * evaluation after creation only records the bar for crossing-type ops.
 * 'live' frames end with the forming bar and fire at most once per bar. `settled`: the frame
 * holds the exchange's own bars, so a bar that ended since the last such frame has its final
 * values; one that was being watched is judged once more, for a hit in its last moments.
 * `bar` is the index that fired.
 */
export function evaluateBarAlert(
  a: PriceAlert,
  frame: BarFrame,
  now: number,
  ctx?: FilterContext,
  settled = false,
): { fire: boolean; next: PriceAlert; bar?: number } {
  const cond = a.condition;
  const n = frame.times.length;
  const none = { fire: false, next: a };
  if ((cond.kind !== 'indicator' && cond.kind !== 'signal') || !isAlertLive(a, now) || n < 2) return none;
  const i = n - 1;
  const t = frame.times[i];
  const live = cond.confirm === 'live';
  const level = cond.kind === 'indicator' && isLevelSeriesOp(cond.op);
  let next = a;
  if (live) {
    // Fetched bars can be older than what the stream already showed: that bar had its turn.
    if (t < Math.max(a.firedBarTime ?? 0, a.lastBarTime ?? 0)) return none;
    if (settled && t !== a.lastBarTime) {
      next = { ...a, lastBarTime: t };
      const ended = frame.times[i - 1];
      if (
        !level &&
        a.lastBarTime === ended &&
        a.firedBarTime !== ended &&
        a.firedBarTime !== t &&
        barConditionHit(cond, frame, i - 1) &&
        filtersHold(a.filters, ctx) &&
        !inCooldown(a, now)
      ) {
        return { fire: true, next: fired(next, now, { firedBarTime: ended }), bar: i - 1 };
      }
    }
    if (a.firedBarTime === t) return { fire: false, next };
  } else {
    if (a.lastBarTime !== undefined && t <= a.lastBarTime) return none;
    next = { ...a, lastBarTime: t };
    if (a.lastBarTime === undefined && !level) return { fire: false, next };
  }
  const ok = filtersHold(a.filters, ctx);
  const mark = live ? { firedBarTime: t } : {};
  const hit = barConditionHit(cond, frame, i);

  if (level) {
    const res = evaluateLevel(next, ok && hit, now);
    return res.fire ? { fire: true, next: { ...res.next, ...mark }, bar: i } : res;
  }
  if (!hit || !ok || inCooldown(a, now)) return { fire: false, next };
  return { fire: true, next: fired(next, now, mark), bar: i };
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
  const prefixed = new Set<string>();
  const side = (o: AlertOperand): string => {
    if (o.type === 'price') return '价格';
    if (o.type === 'value') return formatIndicatorValue(o.value);
    const ref = operandIndicator(cond, o);
    if (!ref) return o.line.toUpperCase();
    const title = lineTitle(ref, o.line);
    const key = indicatorRefKey(ref);
    if (prefixed.has(key) || lineNamesIndicator(ref, title)) return title;
    prefixed.add(key);
    return `${indicatorLabel(ref)} ${title}`;
  };
  // Against the price, a plain number is a price: shown at price precision.
  const bound = (o: AlertOperand): string =>
    o.type === 'value' && cond.left.type === 'price' ? fmt(o.value, precision) : side(o);
  const left = side(cond.left);
  const joint = cond.left.type === 'price' ? '' : ' ';
  if (isMoveOp(cond.op)) {
    const amount = cond.right.type === 'value' ? cond.right.value : 0;
    const up = cond.op === 'moveUp' || cond.op === 'moveUpPct';
    const pct = cond.op === 'moveUpPct' || cond.op === 'moveDownPct';
    const value = pct ? `${formatIndicatorValue(amount)}%` : cond.left.type === 'price' ? fmt(amount, precision) : formatIndicatorValue(amount);
    return `${left} ${cond.bars ?? 1} 根内${up ? '上涨' : '下跌'} ${value}`;
  }
  const op = SERIES_OP_LABELS[cond.op];
  if (isChannelOp(cond.op) && cond.lower) {
    return `${left}${joint}${op} ${bound(cond.lower)} ~ ${bound(cond.right)}`;
  }
  return `${left}${joint}${op} ${bound(cond.right)}`;
}

function describePriceCondition(cond: Extract<AlertCondition, { kind: 'price' }>, precision: number): string {
  const label = PRICE_TRIGGER_LABELS[cond.trigger];
  if (isPriceChannel(cond.trigger) && cond.lower !== undefined) {
    return `${label} ${fmt(cond.lower, precision)} ~ ${fmt(cond.price, precision)}`;
  }
  return `${label} ${fmt(cond.price, precision)}`;
}

/**
 * One-line condition text, e.g. "向上穿越 123.45"、"1h 收盘站上 10.20"、"涨幅达到 5%"、
 * "15m KDJ(9,3,3) J 上穿 100". `withTimeframe` false drops the timeframe prefix.
 */
export function describeAlertCondition(cond: AlertCondition, precision: number, withTimeframe = true): string {
  if (cond.kind === 'price') return describePriceCondition(cond, precision);
  if (cond.kind === 'change') return `${CHANGE_TRIGGER_LABELS[cond.trigger]} ${cond.percent}%`;
  const tf = withTimeframe ? `${parseTimeframe(cond.timeframe)?.label ?? cond.timeframe} ` : '';
  if (cond.kind === 'close') return `${tf}${CLOSE_TRIGGER_LABELS[cond.trigger]} ${fmt(cond.price, precision)}`;
  if (cond.kind === 'indicator') return `${tf}${describeIndicatorCondition(cond, precision)}`;
  return `${tf}${cond.scriptTitle ?? '自编指标'}：${cond.signal}`;
}

/**
 * An extra condition's text: price ones name the price ("价格大于等于 9.00"); a bar
 * one names its timeframe unless it shares the main condition's.
 */
export function describeAlertFilter(f: AlertFilter, precision: number, mainTimeframe?: Timeframe): string {
  if (f.kind === 'price') return `价格${describePriceCondition(f, precision)}`;
  return describeAlertCondition(f, precision, isBarCondition(f) && f.timeframe !== mainTimeframe);
}

/** Main condition plus every extra condition, joined with "且". */
export function describeAlert(a: PriceAlert, precision: number, withTimeframe = true): string {
  const mainTf = isBarCondition(a.condition) ? a.condition.timeframe : undefined;
  return [
    describeAlertCondition(a.condition, precision, withTimeframe),
    ...(a.filters ?? []).map((f) => describeAlertFilter(f, precision, mainTf)),
  ].join(' 且 ');
}

/** Default price trigger for a price picked relative to the current quote. */
export function defaultPriceTrigger(price: number, current: number | undefined): AlertPriceTrigger {
  if (!positive(current) || price === current) return 'cross';
  return price > current ? 'crossUp' : 'crossDown';
}
