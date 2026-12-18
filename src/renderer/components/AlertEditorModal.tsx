import React, { useEffect, useMemo, useRef, useState } from "react";
import { Trash2, X } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import type {
  AlertChangeTrigger,
  AlertCloseTrigger,
  AlertCondition,
  AlertConfirm,
  AlertFrequency,
  AlertIndicatorRef,
  AlertNotify,
  AlertOperand,
  AlertPriceTrigger,
  AlertSeriesOp,
  CustomScript,
  IndicatorInstance,
  Instrument,
  PriceAlert,
  Timeframe,
} from "../../shared/types.js";
import {
  ALERT_COOLDOWN_OPTIONS,
  ALERT_EXPIRY_PRESETS,
  CHANGE_TRIGGER_LABELS,
  CLOSE_TRIGGER_LABELS,
  CONFIRM_LABELS,
  DEFAULT_ALERT_COOLDOWN_MS,
  DEFAULT_ALERT_NOTIFY,
  MAX_MOVE_BARS,
  NOTIFY_LABELS,
  PRICE_LEVEL_TRIGGERS,
  PRICE_TRIGGER_LABELS,
  SERIES_OP_LABELS,
  defaultPriceTrigger,
  describeAlert,
  indicatorLabel,
  isChannelOp,
  isMoveOp,
  isPriceChannel,
  operandIndicator,
} from "../../shared/alertEngine.js";
import {
  BUILTIN_INDICATORS,
  resolveBuiltinCalcParams,
} from "../engine/builtins.js";
import {
  builtinLines,
  computeIndicator,
  defaultBuiltinParams,
  type IndicatorLineInfo,
} from "../engine/alertSeries.js";
import {
  formatTimeframeLabel,
  getAllTimeframes,
} from "../../shared/timeframeUtils.js";
import { resolveInstrumentLabel } from "../../shared/tabUtils.js";
import { useAppStore } from "../store/useAppStore.js";
import { useBackdropDismiss, useModalEscape } from "../utils/useDismiss.js";
import { getEffectivePrecision } from "../utils/watchlistUtils.js";
import { MultiSelectBox, SelectBox, type SelectOption } from "./SelectBox.js";
import { SymbolIcon } from "./SymbolIcon.js";
import { AlertTriggerIcon, type TriggerShape } from "./AlertTriggerIcon.js";

type Kind = AlertCondition["kind"];

/** One side of an indicator comparison: 'price', 'value' or an indicator choice key, plus its line / number. */
interface OperandDraft {
  key: string;
  line: string;
  text: string;
}

/** Editor fields of one condition: the main one or an extra "且" one. */
interface CondDraft {
  id: number;
  kind: Kind;
  priceTrigger: AlertPriceTrigger;
  changeTrigger: AlertChangeTrigger;
  closeTrigger: AlertCloseTrigger;
  /** Price, or a channel's first bound. */
  priceText: string;
  /** A price channel's second bound. */
  lowerText: string;
  percentText: string;
  timeframe: Timeframe;
  /** 指标: source, op, target (upper bound) and lower bound. */
  src: OperandDraft;
  op: AlertSeriesOp;
  tgt: OperandDraft;
  low: OperandDraft;
  /** Moving ops: amount and bars. */
  amountText: string;
  barsText: string;
  /** 脚本信号. */
  scriptId: string;
  signal: string;
}

interface Draft {
  instrument: Instrument;
  main: CondDraft;
  extras: CondDraft[];
  frequency: AlertFrequency;
  cooldownMs: number;
  /** Preset duration from now, or 'custom' (expiryText). */
  expiry: number | "custom";
  expiryText: string;
  message: string;
  notify: AlertNotify;
  /** When bar conditions (指标 / 脚本信号) are judged. */
  confirm: AlertConfirm;
}

/** An indicator the alert can read: one on the chart, a built-in with default params, or a script. */
interface IndicatorChoice {
  key: string;
  ref: AlertIndicatorRef;
  label: string;
}

function builtinChoice(name: string, calcParams: number[]): IndicatorChoice {
  const ref: AlertIndicatorRef = { source: "builtin", name, calcParams };
  return {
    key: `b:${name}:${calcParams.join(",")}`,
    ref,
    label: indicatorLabel(ref),
  };
}

function scriptChoice(
  script: CustomScript,
  inputs?: Record<string, number | string | boolean>,
): IndicatorChoice {
  const has = inputs && Object.keys(inputs).length > 0;
  const ref: AlertIndicatorRef = {
    source: "script",
    name: script.id,
    title: script.name,
    ...(has ? { inputs } : {}),
  };
  return {
    key: `s:${script.id}:${has ? JSON.stringify(inputs) : ""}`,
    ref,
    label: script.name,
  };
}

function choiceOfRef(
  ref: AlertIndicatorRef,
  scripts: CustomScript[],
): IndicatorChoice {
  if (ref.source === "builtin")
    return builtinChoice(
      ref.name,
      ref.calcParams ?? defaultBuiltinParams(ref.name),
    );
  const script = scripts.find((x) => x.id === ref.name);
  return script
    ? scriptChoice(script, ref.inputs)
    : {
        key: `s:${ref.name}:${ref.inputs ? JSON.stringify(ref.inputs) : ""}`,
        ref,
        label: ref.title ?? "自编指标",
      };
}

/** The choice for an indicator on the chart; null for ones alerts cannot read. */
function choiceOfInstance(
  inst: IndicatorInstance,
  scripts: CustomScript[],
): IndicatorChoice | null {
  if (inst.kind === "builtin") {
    const meta = BUILTIN_INDICATORS.find((b) => b.name === inst.name);
    return meta
      ? builtinChoice(inst.name, resolveBuiltinCalcParams(meta, inst))
      : null;
  }
  if (inst.kind === "custom" && inst.scriptId) {
    const script = scripts.find((x) => x.id === inst.scriptId);
    return script ? scriptChoice(script, inst.params) : null;
  }
  return null;
}

/** Indicators of saved conditions first, then the active chart's, then every built-in and script. */
function indicatorChoices(
  saved: IndicatorChoice[],
  onChart: IndicatorInstance[],
  scripts: CustomScript[],
): IndicatorChoice[] {
  const out: IndicatorChoice[] = [];
  const seen = new Set<string>();
  const push = (c: IndicatorChoice) => {
    if (seen.has(c.key)) return;
    seen.add(c.key);
    out.push(c);
  };
  for (const c of saved) push(c);
  for (const inst of onChart) {
    const c = choiceOfInstance(inst, scripts);
    if (c) push(c);
  }
  for (const b of BUILTIN_INDICATORS)
    push(builtinChoice(b.name, [...b.defaultParams]));
  for (const script of scripts) push(scriptChoice(script));
  return out;
}

const MAX_EXTRAS = 4;
let condSeq = 0;

const KIND_OPTIONS: SelectOption<Kind>[] = [
  { value: "price", label: "价格" },
  { value: "change", label: "涨跌幅" },
  { value: "close", label: "K 线收盘" },
  { value: "indicator", label: "指标" },
  { value: "signal", label: "脚本信号" },
];

const CONFIRM_OPTIONS = (Object.keys(CONFIRM_LABELS) as AlertConfirm[]).map(
  (value) => ({
    value,
    label: CONFIRM_LABELS[value],
  }),
);

const FREQUENCY_OPTIONS: SelectOption<AlertFrequency>[] = [
  { value: "once", label: "仅一次" },
  { value: "every", label: "每次满足" },
];

function toOptions<T extends string>(
  labels: Record<T, string>,
): SelectOption<T>[] {
  return (Object.keys(labels) as T[]).map((value) => ({
    value,
    label: labels[value],
  }));
}

function withIcons<T extends string>(
  labels: Record<T, string>,
  shape: (v: T) => TriggerShape,
): SelectOption<T>[] {
  return toOptions(labels).map((o) => ({
    ...o,
    icon: <AlertTriggerIcon shape={shape(o.value)} />,
  }));
}

const PRICE_TRIGGER_OPTIONS = withIcons(PRICE_TRIGGER_LABELS, (v) => v);
/** An extra condition is a state that must hold when the main one fires. */
const PRICE_LEVEL_OPTIONS = PRICE_TRIGGER_OPTIONS.filter((o) =>
  PRICE_LEVEL_TRIGGERS.includes(o.value),
);
const CHANGE_TRIGGER_OPTIONS = withIcons(
  CHANGE_TRIGGER_LABELS,
  (v) => `change-${v}` as const,
);
const CLOSE_TRIGGER_OPTIONS = withIcons(
  CLOSE_TRIGGER_LABELS,
  (v) => `close-${v}` as const,
);
const EXPIRY_OPTIONS: SelectOption<number | "custom">[] = [
  ...ALERT_EXPIRY_PRESETS,
  { value: "custom", label: "自定义" },
];
const NOTIFY_OPTIONS = toOptions(NOTIFY_LABELS);

/** `YYYY-MM-DDTHH:mm` in local time, for datetime-local inputs. */
function toLocalInput(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function priceText(p: number | undefined, precision: number): string {
  return p !== undefined && Number.isFinite(p) ? p.toFixed(precision) : "";
}

function newCond(
  timeframe: Timeframe,
  price: number | undefined,
  current: number | undefined,
  precision: number,
): CondDraft {
  return {
    id: ++condSeq,
    kind: "price",
    priceTrigger:
      price !== undefined ? defaultPriceTrigger(price, current) : "cross",
    changeTrigger: "either",
    closeTrigger:
      price !== undefined && current !== undefined && price < current
        ? "below"
        : "above",
    priceText: priceText(price ?? current, precision),
    lowerText: "",
    percentText: "5",
    timeframe,
    src: { key: "", line: "", text: "" },
    op: "crossUp",
    tgt: { key: "value", line: "", text: "" },
    low: { key: "value", line: "", text: "" },
    amountText: "",
    barsText: "10",
    scriptId: "",
    signal: "",
  };
}

function operandDraftOf(
  cond: Extract<AlertCondition, { kind: "indicator" }>,
  o: AlertOperand,
  scripts: CustomScript[],
): OperandDraft {
  if (o.type === "value")
    return { key: "value", line: "", text: String(o.value) };
  if (o.type === "price") return { key: "price", line: "", text: "" };
  const ref = operandIndicator(cond, o);
  return {
    key: ref ? choiceOfRef(ref, scripts).key : "",
    line: o.line,
    text: "",
  };
}

function condDraftOf(
  c: AlertCondition,
  timeframe: Timeframe,
  precision: number,
  scripts: CustomScript[],
): CondDraft {
  const base = newCond(timeframe, undefined, undefined, precision);
  const d: CondDraft = { ...base, kind: c.kind };
  if (c.kind === "price") {
    d.priceTrigger = c.trigger;
    d.priceText = c.price.toFixed(precision);
    if (c.lower !== undefined) d.lowerText = c.lower.toFixed(precision);
  } else if (c.kind === "change") {
    d.changeTrigger = c.trigger;
    d.percentText = String(c.percent);
  } else if (c.kind === "close") {
    d.closeTrigger = c.trigger;
    d.priceText = c.price.toFixed(precision);
    d.timeframe = c.timeframe;
  } else if (c.kind === "indicator") {
    d.timeframe = c.timeframe;
    d.op = c.op;
    d.src = operandDraftOf(c, c.left, scripts);
    if (isMoveOp(c.op)) {
      d.amountText = c.right.type === "value" ? String(c.right.value) : "";
      d.barsText = String(c.bars ?? 10);
    } else {
      d.tgt = operandDraftOf(c, c.right, scripts);
      if (c.lower) d.low = operandDraftOf(c, c.lower, scripts);
    }
  } else {
    d.timeframe = c.timeframe;
    d.scriptId = c.scriptId;
    d.signal = c.signal;
  }
  return d;
}

function newDraft(
  instrument: Instrument,
  timeframe: Timeframe,
  price: number | undefined,
  current: number | undefined,
  precision: number,
): Draft {
  return {
    instrument,
    main: newCond(timeframe, price, current, precision),
    extras: [],
    frequency: "once",
    cooldownMs: DEFAULT_ALERT_COOLDOWN_MS,
    expiry: 0,
    expiryText: toLocalInput(Date.now() + 86_400_000),
    message: "",
    notify: { ...DEFAULT_ALERT_NOTIFY },
    confirm: "close",
  };
}

function draftFromAlert(
  a: PriceAlert,
  timeframe: Timeframe,
  precision: number,
  scripts: CustomScript[],
): Draft {
  const base = newDraft(
    a.instrument,
    timeframe,
    undefined,
    undefined,
    precision,
  );
  const confirmOf = [a.condition, ...(a.filters ?? [])].find(
    (c) => c.kind === "indicator" || c.kind === "signal",
  );
  return {
    ...base,
    main: condDraftOf(a.condition, timeframe, precision, scripts),
    extras: (a.filters ?? []).map((f) =>
      condDraftOf(f, timeframe, precision, scripts),
    ),
    frequency: a.frequency,
    cooldownMs: a.cooldownMs,
    expiry: a.expiresAt !== undefined ? "custom" : 0,
    expiryText:
      a.expiresAt !== undefined ? toLocalInput(a.expiresAt) : base.expiryText,
    message: a.message ?? "",
    notify: { ...(a.notify ?? DEFAULT_ALERT_NOTIFY) },
    confirm:
      confirmOf && (confirmOf.kind === "indicator" || confirmOf.kind === "signal")
        ? confirmOf.confirm
        : "close",
  };
}

/** Indicator choices a saved alert reads, so they stay pickable with their params. */
function savedChoices(
  a: PriceAlert | undefined,
  scripts: CustomScript[],
): IndicatorChoice[] {
  if (!a) return [];
  const out: IndicatorChoice[] = [];
  for (const c of [a.condition, ...(a.filters ?? [])]) {
    if (c.kind !== "indicator") continue;
    for (const o of [c.left, c.right, ...(c.lower ? [c.lower] : [])]) {
      const ref = operandIndicator(c, o);
      if (ref) out.push(choiceOfRef(ref, scripts));
    }
  }
  return out;
}

/** What a script outputs on this symbol and timeframe: undefined while computing, null when it can't run. */
interface OutputInfo {
  lines: IndicatorLineInfo[];
  signals: string[];
}
type OutputState = OutputInfo | null | undefined;

const isBarKind = (k: Kind) =>
  k === "close" || k === "indicator" || k === "signal";

function outputKey(choiceKey: string, instrumentId: string, tf: Timeframe) {
  return `${choiceKey}|${instrumentId}|${tf}`;
}

/** Resolves indicator choices to their lines (built-ins at once, scripts once computed). */
interface Resolver {
  choice: (key: string) => IndicatorChoice | undefined;
  output: (key: string, tf: Timeframe) => OutputState;
}

/** The line actually used: the picked one if the indicator still has it, else its first line. */
function effectiveLine(
  o: OperandDraft,
  tf: Timeframe,
  r: Resolver,
): string | undefined {
  const lines = r.output(o.key, tf)?.lines ?? [];
  return lines.some((l) => l.key === o.line) ? o.line : lines[0]?.key;
}

function numberOf(text: string): number | null {
  const v = Number(text.trim());
  return text.trim() !== "" && Number.isFinite(v) ? v : null;
}

function operandFromDraft(
  o: OperandDraft,
  tf: Timeframe,
  r: Resolver,
): AlertOperand | string {
  if (o.key === "price") return { type: "price" };
  if (o.key === "value") {
    const v = numberOf(o.text);
    return v === null ? "请输入数值" : { type: "value", value: v };
  }
  const choice = r.choice(o.key);
  if (!choice) return "请选择指标";
  const out = r.output(o.key, tf);
  if (out === undefined) return "指标还在计算";
  if (out === null) return "指标无法计算";
  const line = effectiveLine(o, tf, r);
  if (!line) return "这个指标没有可比较的线";
  const lineTitles: Record<string, string> = {};
  for (const l of out.lines) lineTitles[l.key] = l.title;
  return { type: "line", line, indicator: { ...choice.ref, lineTitles } };
}

function conditionFromDraft(
  d: CondDraft,
  confirm: AlertConfirm,
  r: Resolver,
  scripts: CustomScript[],
): AlertCondition | string {
  if (d.kind === "indicator") {
    const left = operandFromDraft(d.src, d.timeframe, r);
    if (typeof left === "string") return left;
    if (left.type === "value") return "请选择指标";
    if (isMoveOp(d.op)) {
      const amount = numberOf(d.amountText);
      if (amount === null || amount <= 0) return "请输入有效幅度";
      const bars = numberOf(d.barsText);
      if (bars === null || !Number.isInteger(bars) || bars < 1 || bars > MAX_MOVE_BARS)
        return `K 线根数需为 1–${MAX_MOVE_BARS}`;
      return {
        kind: "indicator",
        timeframe: d.timeframe,
        left,
        op: d.op,
        right: { type: "value", value: amount },
        bars,
        confirm,
      };
    }
    const right = operandFromDraft(d.tgt, d.timeframe, r);
    if (typeof right === "string") return right;
    const channel = isChannelOp(d.op);
    const lower = channel ? operandFromDraft(d.low, d.timeframe, r) : null;
    if (typeof lower === "string") return lower;
    const operands = [left, right, ...(lower ? [lower] : [])];
    if (!operands.some((o) => o.type === "line")) return "至少选一条指标线";
    if (d.op === "touch" && !(left.type === "price" && right.type === "line"))
      return "触碰需要价格对一条线";
    const same = (a: AlertOperand, b: AlertOperand) =>
      a.type === "line" &&
      b.type === "line" &&
      a.line === b.line &&
      JSON.stringify(a.indicator) === JSON.stringify(b.indicator);
    if (same(left, right) || (lower && (same(left, lower) || same(right, lower))))
      return "不能和自己比较";
    return {
      kind: "indicator",
      timeframe: d.timeframe,
      left,
      op: d.op,
      right,
      ...(lower ? { lower } : {}),
      confirm,
    };
  }
  if (d.kind === "signal") {
    const script = scripts.find((x) => x.id === d.scriptId);
    if (!script) return "请选择脚本";
    const out = r.output(scriptChoice(script).key, d.timeframe);
    if (out === undefined) return "脚本还在计算";
    // The picker shows the first signal until one is picked.
    const signal = out?.signals.includes(d.signal) ? d.signal : out?.signals[0];
    if (!signal) return "请选择信号";
    return {
      kind: "signal",
      timeframe: d.timeframe,
      scriptId: script.id,
      scriptTitle: script.name,
      signal,
      confirm,
    };
  }
  if (d.kind === "change") {
    const percent = numberOf(d.percentText);
    if (percent === null || percent <= 0) return "请输入有效幅度";
    return { kind: "change", trigger: d.changeTrigger, percent };
  }
  const price = numberOf(d.priceText);
  if (price === null || price <= 0) return "请输入有效价格";
  if (d.kind === "close")
    return {
      kind: "close",
      trigger: d.closeTrigger,
      price,
      timeframe: d.timeframe,
    };
  if (isPriceChannel(d.priceTrigger)) {
    const lower = numberOf(d.lowerText);
    if (lower === null || lower <= 0) return "请输入通道另一侧价格";
    if (lower === price) return "通道两侧价格不能相同";
    return {
      kind: "price",
      trigger: d.priceTrigger,
      price: Math.max(price, lower),
      lower: Math.min(price, lower),
    };
  }
  return { kind: "price", trigger: d.priceTrigger, price };
}

/** Script choices a condition draft needs computed. */
function scriptKeysOf(
  d: CondDraft,
  r: Pick<Resolver, "choice">,
  scripts: CustomScript[],
): string[] {
  if (d.kind === "signal") {
    const script = scripts.find((x) => x.id === d.scriptId);
    return script ? [scriptChoice(script).key] : [];
  }
  if (d.kind !== "indicator") return [];
  const ops = isMoveOp(d.op)
    ? [d.src]
    : isChannelOp(d.op)
      ? [d.src, d.tgt, d.low]
      : [d.src, d.tgt];
  return ops
    .map((o) => o.key)
    .filter((k) => r.choice(k)?.ref.source === "script");
}

interface CondFieldsProps {
  d: CondDraft;
  extra: boolean;
  patch: (p: Partial<CondDraft>) => void;
  resolver: Resolver;
  choices: IndicatorChoice[];
  scripts: CustomScript[];
  timeframeOptions: SelectOption<Timeframe>[];
  inputRef?: React.Ref<HTMLInputElement>;
}

/** Number field with an optional unit drawn inside its right edge. */
const NumberInput: React.FC<{
  value: string;
  onChange: (v: string) => void;
  label: string;
  unit?: string;
  min?: string;
  step?: string;
  inputRef?: React.Ref<HTMLInputElement>;
}> = ({ value, onChange, label, unit, min, step = "any", inputRef }) => (
  <span className="alert-modal-input-wrap">
    <input
      ref={inputRef}
      type="number"
      step={step}
      min={min}
      className={`alert-modal-input mono ${unit ? "has-unit" : ""}`}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
    />
    {unit && <span className="alert-modal-unit">{unit}</span>}
  </span>
);

/** Fields of one condition: kind and timeframe, then what the kind compares. */
const CondFields: React.FC<CondFieldsProps> = ({
  d,
  extra,
  patch,
  resolver,
  choices,
  scripts,
  timeframeOptions,
  inputRef,
}) => {
  const indicatorOptions: SelectOption<string>[] = choices.map((c) => ({
    value: c.key,
    label: c.label,
  }));
  const firstChoice = choices[0]?.key ?? "";

  const pickKind = (kind: Kind) => {
    const p: Partial<CondDraft> = { kind };
    if (kind === "indicator" && !d.src.key)
      p.src = { key: firstChoice, line: "", text: "" };
    if (kind === "signal" && !d.scriptId && scripts[0])
      p.scriptId = scripts[0].id;
    if (kind === "price" && extra && !PRICE_LEVEL_TRIGGERS.includes(d.priceTrigger))
      p.priceTrigger = "gte";
    patch(p);
  };

  /** Line picker of an indicator operand; hidden when the indicator has a single line. */
  const lineField = (o: OperandDraft, set: (o: OperandDraft) => void) => {
    if (o.key === "price" || o.key === "value") return null;
    const out = resolver.output(o.key, d.timeframe);
    if (out === undefined)
      return <span className="alert-modal-note">计算中</span>;
    if (out === null || out.lines.length === 0)
      return <span className="alert-modal-note">无法计算</span>;
    if (out.lines.length === 1) return null;
    return (
      <SelectBox
        options={out.lines.map((l) => ({ value: l.key, label: l.title }))}
        value={effectiveLine(o, d.timeframe, resolver) ?? ""}
        onChange={(line) => set({ ...o, line })}
        ariaLabel="指标线"
      />
    );
  };

  /** Target / bound picker: a number, the price, or a line of any indicator. */
  const targetRow = (
    o: OperandDraft,
    set: (o: OperandDraft) => void,
    label: string,
    ref?: React.Ref<HTMLInputElement>,
  ) => {
    const options: SelectOption<string>[] = [
      ...(d.src.key !== "price" ? [{ value: "value", label: "数值" }] : []),
      ...(d.src.key !== "price" ? [{ value: "price", label: "价格" }] : []),
      ...indicatorOptions,
    ];
    return (
      <div className="alert-modal-row">
        <SelectBox
          options={options}
          value={o.key}
          onChange={(key) => set({ key, line: "", text: o.text })}
          ariaLabel={label}
        />
        {o.key === "value" ? (
          <NumberInput
            value={o.text}
            onChange={(text) => set({ ...o, text })}
            label={label}
            inputRef={ref}
          />
        ) : (
          lineField(o, set)
        )}
      </div>
    );
  };

  const pickSource = (key: string) => {
    const p: Partial<CondDraft> = { src: { key, line: "", text: "" } };
    if (key === "price") {
      // Against the price, the other side must be a line.
      if (d.tgt.key === "value" || d.tgt.key === "price")
        p.tgt = { key: firstChoice, line: "", text: "" };
      if (d.low.key === "value" || d.low.key === "price")
        p.low = { key: firstChoice, line: "", text: "" };
    } else if (d.op === "touch") {
      p.op = "crossUp";
    }
    patch(p);
  };

  const opOptions: SelectOption<AlertSeriesOp>[] = (
    Object.keys(SERIES_OP_LABELS) as AlertSeriesOp[]
  )
    .filter((op) => op !== "touch" || d.src.key === "price")
    .map((op) => ({ value: op, label: SERIES_OP_LABELS[op] }));

  const timeframeField = isBarKind(d.kind) && (
    <SelectBox
      options={timeframeOptions}
      value={d.timeframe}
      onChange={(timeframe) => patch({ timeframe })}
      ariaLabel="周期"
    />
  );

  return (
    <div className="alert-modal-stack">
      <div className="alert-modal-row">
        <SelectBox
          options={KIND_OPTIONS}
          value={d.kind}
          onChange={pickKind}
          ariaLabel="条件"
        />
        {timeframeField}
      </div>

      {d.kind === "price" && (
        <>
          <SelectBox
            options={extra ? PRICE_LEVEL_OPTIONS : PRICE_TRIGGER_OPTIONS}
            value={d.priceTrigger}
            onChange={(priceTrigger) =>
              patch({
                priceTrigger,
                lowerText:
                  isPriceChannel(priceTrigger) && !d.lowerText
                    ? d.priceText
                    : d.lowerText,
              })
            }
            ariaLabel="触发方式"
          />
          <div className="alert-modal-row">
            <NumberInput
              value={d.priceText}
              onChange={(priceText) => patch({ priceText })}
              label="价格"
              min="0"
              inputRef={inputRef}
            />
            {isPriceChannel(d.priceTrigger) && (
              <NumberInput
                value={d.lowerText}
                onChange={(lowerText) => patch({ lowerText })}
                label="通道另一侧价格"
                min="0"
              />
            )}
          </div>
        </>
      )}

      {d.kind === "change" && (
        <div className="alert-modal-row">
          <SelectBox
            options={CHANGE_TRIGGER_OPTIONS}
            value={d.changeTrigger}
            onChange={(changeTrigger) => patch({ changeTrigger })}
            ariaLabel="触发方式"
          />
          <NumberInput
            value={d.percentText}
            onChange={(percentText) => patch({ percentText })}
            label="幅度"
            unit="%"
            min="0"
            inputRef={inputRef}
          />
        </div>
      )}

      {d.kind === "close" && (
        <div className="alert-modal-row">
          <SelectBox
            options={CLOSE_TRIGGER_OPTIONS}
            value={d.closeTrigger}
            onChange={(closeTrigger) => patch({ closeTrigger })}
            ariaLabel="触发方式"
          />
          <NumberInput
            value={d.priceText}
            onChange={(priceText) => patch({ priceText })}
            label="价格"
            min="0"
            inputRef={inputRef}
          />
        </div>
      )}

      {d.kind === "indicator" && (
        <>
          <div className="alert-modal-row">
            <SelectBox
              options={[{ value: "price", label: "价格" }, ...indicatorOptions]}
              value={d.src.key || firstChoice}
              onChange={pickSource}
              ariaLabel="数据源"
            />
            {lineField(d.src, (src) => patch({ src }))}
          </div>
          <SelectBox
            options={opOptions}
            value={d.op}
            onChange={(op) => patch({ op })}
            ariaLabel="触发方式"
          />
          {isMoveOp(d.op) ? (
            <div className="alert-modal-row">
              <NumberInput
                value={d.amountText}
                onChange={(amountText) => patch({ amountText })}
                label="幅度"
                unit={d.op === "moveUpPct" || d.op === "moveDownPct" ? "%" : undefined}
                min="0"
                inputRef={inputRef}
              />
              <NumberInput
                value={d.barsText}
                onChange={(barsText) => patch({ barsText })}
                label="K 线根数"
                unit="根内"
                min="1"
                step="1"
              />
            </div>
          ) : (
            <>
              {targetRow(d.tgt, (tgt) => patch({ tgt }), "比较对象", inputRef)}
              {isChannelOp(d.op) &&
                targetRow(d.low, (low) => patch({ low }), "通道另一侧")}
            </>
          )}
        </>
      )}

      {d.kind === "signal" &&
        (scripts.length === 0 ? (
          <span className="alert-modal-note">暂无脚本</span>
        ) : (
          (() => {
            const script = scripts.find((x) => x.id === d.scriptId);
            const out = script
              ? resolver.output(scriptChoice(script).key, d.timeframe)
              : null;
            return (
              <div className="alert-modal-row">
                <SelectBox
                  options={scripts.map((x) => ({ value: x.id, label: x.name }))}
                  value={d.scriptId}
                  onChange={(scriptId) => patch({ scriptId, signal: "" })}
                  ariaLabel="脚本"
                />
                {out && out.signals.length > 0 ? (
                  <SelectBox
                    options={out.signals.map((x) => ({ value: x, label: x }))}
                    value={out.signals.includes(d.signal) ? d.signal : out.signals[0]}
                    onChange={(signal) => patch({ signal })}
                    ariaLabel="信号"
                  />
                ) : (
                  <span className="alert-modal-note">
                    {out === undefined ? "计算中" : out ? "没有信号" : "无法运行"}
                  </span>
                )}
              </div>
            );
          })()
        ))}
    </div>
  );
};

/** Centered create / edit dialog, opened through `openAlertEditor` in the store. */
export const AlertEditorModal: React.FC = () => {
  const {
    request,
    close,
    addAlert,
    updateAlert,
    customTimeframes,
    watchlist,
    slots,
    activeSlotId,
    watchlistMeta,
    quotes,
    scripts,
    defaultFqt,
    labelMode,
  } = useAppStore(
    useShallow((s) => ({
      request: s.alertEditorRequest,
      close: s.closeAlertEditor,
      addAlert: s.addAlert,
      updateAlert: s.updateAlert,
      customTimeframes: s.settings.customTimeframes,
      watchlist: s.watchlist,
      slots: s.slots,
      activeSlotId: s.activeSlotId,
      watchlistMeta: s.watchlistMeta,
      quotes: s.quotes,
      scripts: s.scripts,
      defaultFqt: s.settings.defaultFqt,
      labelMode: s.uiState.watchlistLabelMode,
    })),
  );
  const backdropDismiss = useBackdropDismiss();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Script outputs on recent K lines, keyed by choice|symbol|timeframe. */
  const [scriptOutputs, setScriptOutputs] = useState<
    Record<string, OutputInfo | null>
  >({});
  const loadingRef = useRef(new Set<string>());
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Build the draft once per request.
  useEffect(() => {
    if (!request) {
      setDraft(null);
      return;
    }
    const s = useAppStore.getState();
    const activeSlot =
      s.slots.find((sl) => sl.slotId === s.activeSlotId) ?? s.slots[0];
    const timeframe = activeSlot?.timeframe ?? ("1h" as Timeframe);
    const precisionOf = (inst: Instrument) =>
      getEffectivePrecision(inst, s.watchlistMeta[inst.id]);
    const target = request.alertId
      ? s.alerts.find((a) => a.id === request.alertId)
      : undefined;
    if (target) {
      setEditingId(target.id);
      setDraft(
        draftFromAlert(
          target,
          timeframe,
          precisionOf(target.instrument),
          s.scripts,
        ),
      );
    } else {
      const inst = request.instrument ?? activeSlot?.instrument;
      if (!inst) {
        close();
        return;
      }
      setEditingId(null);
      const fresh = newDraft(
        inst,
        timeframe,
        request.price,
        s.quotes[inst.id]?.price,
        precisionOf(inst),
      );
      const onChart = request.indicatorInstanceId
        ? activeSlot?.indicators.find(
            (x) => x.instanceId === request.indicatorInstanceId,
          )
        : undefined;
      const picked = onChart ? choiceOfInstance(onChart, s.scripts) : null;
      if (picked) {
        fresh.main = {
          ...fresh.main,
          kind: "indicator",
          src: { key: picked.key, line: "", text: "" },
        };
      }
      setDraft(fresh);
    }
    setError(null);
  }, [request, close]);

  // Focus and select the main value so it can be typed over at once.
  useEffect(() => {
    if (!draft) return;
    const id = requestAnimationFrame(() => inputRef.current?.select());
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.seq, draft?.main.kind]);

  // Indicator choices: the saved alert's, the active chart's, then all built-ins and scripts.
  const editingAlert = request?.alertId
    ? useAppStore.getState().alerts.find((a) => a.id === request.alertId)
    : undefined;
  const saved = savedChoices(editingAlert, scripts);
  const savedKey = saved.map((c) => c.key).join("|");
  const activeIndicators =
    (slots.find((sl) => sl.slotId === activeSlotId) ?? slots[0])?.indicators ??
    [];
  const choices = useMemo(
    () => indicatorChoices(saved, activeIndicators, scripts),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeIndicators, scripts, savedKey],
  );
  const choiceMap = useMemo(
    () => new Map(choices.map((c) => [c.key, c])),
    [choices],
  );
  const instrumentId = draft?.instrument.id ?? "";

  const resolver: Resolver = useMemo(
    () => ({
      choice: (key) => {
        if (choiceMap.has(key)) return choiceMap.get(key);
        // Signal conditions read a script without inputs.
        if (key.startsWith("s:")) {
          const script = scripts.find((x) => `s:${x.id}:` === key);
          return script ? scriptChoice(script) : undefined;
        }
        return undefined;
      },
      output: (key, tf) => {
        const choice = choiceMap.get(key);
        if (choice?.ref.source === "builtin") {
          return {
            lines: builtinLines(choice.ref.name, choice.ref.calcParams ?? []),
            signals: [],
          };
        }
        const k = outputKey(key, instrumentId, tf);
        return k in scriptOutputs ? scriptOutputs[k] : undefined;
      },
    }),
    [choiceMap, scripts, scriptOutputs, instrumentId],
  );

  // Scripts must run to show their lines and signals: on recent K lines of this symbol and timeframe.
  const neededScripts = draft
    ? [draft.main, ...draft.extras].flatMap((c) =>
        scriptKeysOf(c, resolver, scripts).map((key) => ({
          key,
          tf: c.timeframe,
        })),
      )
    : [];
  const neededSig = neededScripts.map((n) => `${n.key}@${n.tf}`).join(",");
  useEffect(() => {
    const api = window.tradingAPI;
    if (!draft || !api) return;
    for (const { key, tf } of neededScripts) {
      const k = outputKey(key, draft.instrument.id, tf);
      if (k in scriptOutputs || loadingRef.current.has(k)) continue;
      const choice = resolver.choice(key);
      if (!choice) continue;
      loadingRef.current.add(k);
      const instrument = draft.instrument;
      void (async () => {
        let info: OutputInfo | null = null;
        try {
          const bars = await api.getKlines({
            instrument,
            timeframe: tf,
            limit: 300,
            fqt: defaultFqt,
          });
          const out = await computeIndicator(
            choice.ref,
            bars ?? [],
            instrument,
            scripts,
            tf,
          );
          info = out
            ? { lines: out.lines, signals: Object.keys(out.signals) }
            : null;
        } catch {
          info = null;
        }
        loadingRef.current.delete(k);
        setScriptOutputs((cur) => ({ ...cur, [k]: info }));
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [neededSig, instrumentId]);

  // Esc closes only this dialog, after any open picker inside has closed.
  useModalEscape(Boolean(request), close);

  if (!request || !draft) return null;

  const patch = (p: Partial<Draft>) => {
    setDraft((d) => (d ? { ...d, ...p } : d));
    if (error) setError(null);
  };
  const patchCond = (id: number, p: Partial<CondDraft>) => {
    setDraft((d) => {
      if (!d) return d;
      if (d.main.id === id) return { ...d, main: { ...d.main, ...p } };
      return {
        ...d,
        extras: d.extras.map((c) => (c.id === id ? { ...c, ...p } : c)),
      };
    });
    if (error) setError(null);
  };

  const precision = getEffectivePrecision(
    draft.instrument,
    watchlistMeta[draft.instrument.id],
  );
  const currentPrice = quotes[draft.instrument.id]?.price;

  const switchInstrument = (id: string) => {
    const inst = instrumentOptions.find((i) => i.id === id);
    if (!inst || inst.id === draft.instrument.id) return;
    const prec = getEffectivePrecision(inst, watchlistMeta[inst.id]);
    const text = priceText(quotes[inst.id]?.price, prec);
    const reprice = (c: CondDraft): CondDraft =>
      c.kind === "price" || c.kind === "close"
        ? { ...c, priceText: text, lowerText: c.lowerText ? text : "" }
        : c;
    patch({
      instrument: inst,
      main: reprice(draft.main),
      extras: draft.extras.map(reprice),
    });
  };

  const build = () => {
    const condition = conditionFromDraft(
      draft.main,
      draft.confirm,
      resolver,
      scripts,
    );
    if (typeof condition === "string") return condition;
    const filters: AlertCondition[] = [];
    for (const c of draft.extras) {
      const f = conditionFromDraft(c, draft.confirm, resolver, scripts);
      if (typeof f === "string") return f;
      filters.push(f);
    }
    return { condition, filters };
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const built = build();
    if (typeof built === "string") {
      setError(built);
      return;
    }
    const now = Date.now();
    let expiresAt: number | undefined;
    if (draft.expiry === "custom") {
      const at = new Date(draft.expiryText).getTime();
      if (!Number.isFinite(at) || at <= now) {
        setError("到期时间需晚于现在");
        return;
      }
      expiresAt = at;
    } else if (draft.expiry > 0) {
      expiresAt = now + draft.expiry;
    }
    const fields = {
      instrument: draft.instrument,
      condition: built.condition,
      frequency: draft.frequency,
      cooldownMs: draft.cooldownMs,
      filters: built.filters,
      expiresAt,
      message: draft.message,
      notify: draft.notify,
    };
    if (editingId) updateAlert(editingId, fields);
    else addAlert(fields);
    close();
  };

  const timeframeOptions: SelectOption<Timeframe>[] = getAllTimeframes(
    customTimeframes,
  ).map((tf) => ({
    value: tf,
    label: formatTimeframeLabel(tf),
  }));
  const conds = [draft.main, ...draft.extras];
  const hasConfirm = conds.some(
    (c) => c.kind === "indicator" || c.kind === "signal",
  );
  const seen = new Set<string>();
  const instrumentOptions = [
    draft.instrument,
    ...slots.map((s) => s.instrument),
    ...watchlist,
  ].filter((i) => {
    if (!i || seen.has(i.id)) return false;
    seen.add(i.id);
    return true;
  });
  const symbolOptions: SelectOption<string>[] = instrumentOptions.map((i) => ({
    value: i.id,
    label: resolveInstrumentLabel(i, labelMode),
    icon: <SymbolIcon instrument={i} size={16} />,
  }));
  const autoMessage = (() => {
    const built = build();
    if (typeof built === "string") return "";
    return describeAlert(
      {
        id: "",
        instrument: draft.instrument,
        condition: built.condition,
        frequency: draft.frequency,
        cooldownMs: 0,
        createdAt: 0,
        filters: built.filters,
      },
      precision,
    );
  })();
  const notifySelected = (
    Object.keys(draft.notify) as (keyof AlertNotify)[]
  ).filter((k) => draft.notify[k]);

  const addExtra = () => {
    const base = newCond(draft.main.timeframe, undefined, currentPrice, precision);
    patch({
      extras: [...draft.extras, { ...base, priceTrigger: "gte" }],
    });
  };

  const fieldsProps = {
    resolver,
    choices,
    scripts,
    timeframeOptions,
  };

  return (
    <div className="modal-backdrop" {...backdropDismiss(close)}>
      <form
        className="modal-card alert-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="alert-modal-title"
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span className="alert-modal-title">
            <span id="alert-modal-title">
              {editingId ? "编辑警报" : "创建警报"}
            </span>
            <SelectBox
              variant="inline"
              className="alert-modal-symbol"
              options={symbolOptions}
              value={draft.instrument.id}
              onChange={switchInstrument}
              ariaLabel="品种"
            />
          </span>
          <button
            type="button"
            className="tb-btn"
            onClick={close}
            aria-label="关闭"
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body alert-modal-body">
          <div className="alert-modal-cond">
            <span className="alert-modal-label">条件</span>
            <CondFields
              d={draft.main}
              extra={false}
              patch={(p) => patchCond(draft.main.id, p)}
              inputRef={inputRef}
              {...fieldsProps}
            />
          </div>

          {draft.extras.map((c) => (
            <div key={c.id} className="alert-modal-cond">
              <span className="alert-modal-label alert-modal-and">
                且
                <button
                  type="button"
                  className="row-del-btn"
                  aria-label="删除条件"
                  onClick={() =>
                    patch({
                      extras: draft.extras.filter((x) => x.id !== c.id),
                    })
                  }
                >
                  <Trash2 size={13} />
                </button>
              </span>
              <CondFields
                d={c}
                extra
                patch={(p) => patchCond(c.id, p)}
                {...fieldsProps}
              />
            </div>
          ))}

          {draft.extras.length < MAX_EXTRAS && (
            <div className="alert-modal-opt">
              <span />
              <button
                type="button"
                className="alert-modal-add"
                onClick={addExtra}
              >
                添加条件
              </button>
            </div>
          )}

          <div className="alert-modal-sep" />

          <div className="alert-modal-opt">
            <span className="alert-modal-label">触发</span>
            <SelectBox
              variant="inline"
              options={FREQUENCY_OPTIONS}
              value={draft.frequency}
              onChange={(frequency) => patch({ frequency })}
              ariaLabel="触发"
            />
          </div>
          {hasConfirm && (
            <div className="alert-modal-opt">
              <span className="alert-modal-label">判断时机</span>
              <SelectBox
                variant="inline"
                options={CONFIRM_OPTIONS}
                value={draft.confirm}
                onChange={(confirm) => patch({ confirm })}
                ariaLabel="判断时机"
              />
            </div>
          )}
          {draft.frequency === "every" && (
            <div className="alert-modal-opt">
              <span className="alert-modal-label">间隔至少</span>
              <SelectBox
                variant="inline"
                options={ALERT_COOLDOWN_OPTIONS}
                value={draft.cooldownMs}
                onChange={(cooldownMs) => patch({ cooldownMs })}
                ariaLabel="间隔至少"
              />
            </div>
          )}
          <div className="alert-modal-opt">
            <span className="alert-modal-label">到期时间</span>
            <span className="alert-modal-inline">
              <SelectBox
                variant="inline"
                options={EXPIRY_OPTIONS}
                value={draft.expiry}
                onChange={(expiry) => patch({ expiry })}
                ariaLabel="到期时间"
              />
              {draft.expiry === "custom" && (
                <input
                  type="datetime-local"
                  className="alert-modal-date mono"
                  value={draft.expiryText}
                  onChange={(e) => patch({ expiryText: e.target.value })}
                  aria-label="到期时间"
                />
              )}
            </span>
          </div>
          <div className="alert-modal-opt">
            <span className="alert-modal-label">消息</span>
            <input
              type="text"
              className="alert-modal-msg"
              value={draft.message}
              placeholder={autoMessage}
              maxLength={80}
              onChange={(e) => patch({ message: e.target.value })}
              aria-label="消息"
            />
          </div>
          <div className="alert-modal-opt">
            <span className="alert-modal-label">通知</span>
            <MultiSelectBox
              variant="inline"
              options={NOTIFY_OPTIONS}
              selected={notifySelected}
              onToggle={(k) =>
                patch({ notify: { ...draft.notify, [k]: !draft.notify[k] } })
              }
              ariaLabel="通知"
            />
          </div>
        </div>

        <div className="modal-footer alert-modal-foot">
          <span className="alert-modal-error" role="alert">
            {error}
          </span>
          <div className="modal-footer-actions">
            <button type="button" className="pill-btn" onClick={close}>
              取消
            </button>
            <button type="submit" className="tb-btn tb-btn-primary">
              {editingId ? "保存" : "创建"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
