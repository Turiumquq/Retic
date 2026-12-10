import React, { useEffect, useMemo, useRef, useState } from "react";
import { Trash2, X } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import type {
  AlertChangeTrigger,
  AlertCloseTrigger,
  AlertCondition,
  AlertConfirm,
  AlertFilter,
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
  FILTER_PRICE_OP_LABELS,
  NOTIFY_LABELS,
  PRICE_TRIGGER_LABELS,
  SERIES_OP_LABELS,
  defaultPriceTrigger,
  describeAlert,
  indicatorLabel,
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

interface Draft {
  instrument: Instrument;
  kind: Kind;
  priceTrigger: AlertPriceTrigger;
  changeTrigger: AlertChangeTrigger;
  closeTrigger: AlertCloseTrigger;
  priceText: string;
  percentText: string;
  timeframe: Timeframe;
  frequency: AlertFrequency;
  cooldownMs: number;
  filters: FilterDraft[];
  /** Preset duration from now, or 'custom' (expiryText) / 'keep' (unchanged on edit). */
  expiry: number | "custom";
  expiryText: string;
  message: string;
  notify: AlertNotify;
  /** 指标: chosen indicator (IndicatorChoice.key), sides and op. */
  indicatorKey: string;
  /** 'price' or 'line:<key>'. */
  leftKey: string;
  op: AlertSeriesOp;
  /** 'value', 'price' or 'line:<key>'. */
  rightKey: string;
  valueText: string;
  confirm: AlertConfirm;
  /** 脚本信号: script and signal title. */
  scriptId: string;
  signal: string;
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

/** Indicators on the active chart first (with their params), then every built-in and script. */
function indicatorChoices(
  onChart: IndicatorInstance[],
  scripts: CustomScript[],
  extra?: IndicatorChoice,
): IndicatorChoice[] {
  const out: IndicatorChoice[] = [];
  const seen = new Set<string>();
  const push = (c: IndicatorChoice) => {
    if (seen.has(c.key)) return;
    seen.add(c.key);
    out.push(c);
  };
  if (extra) push(extra);
  for (const inst of onChart) {
    if (inst.kind === "builtin") {
      const meta = BUILTIN_INDICATORS.find((b) => b.name === inst.name);
      if (meta)
        push(builtinChoice(inst.name, resolveBuiltinCalcParams(meta, inst)));
    } else if (inst.kind === "custom" && inst.scriptId) {
      const script = scripts.find((x) => x.id === inst.scriptId);
      if (script) push(scriptChoice(script, inst.params));
    }
  }
  for (const b of BUILTIN_INDICATORS)
    push(builtinChoice(b.name, [...b.defaultParams]));
  for (const script of scripts) push(scriptChoice(script));
  return out;
}

const lineKey = (key: string) => `line:${key}`;

function operandOf(key: string, valueText: string): AlertOperand | null {
  if (key === "price") return { type: "price" };
  if (key.startsWith("line:")) return { type: "line", line: key.slice(5) };
  if (key === "value") {
    const value = Number(valueText.trim());
    return valueText.trim() !== "" && Number.isFinite(value)
      ? { type: "value", value }
      : null;
  }
  return null;
}

function operandKey(o: AlertOperand): string {
  return o.type === "line" ? lineKey(o.line) : o.type;
}

interface FilterDraft {
  key: number;
  kind: AlertFilter["kind"];
  op: "gte" | "lte";
  changeTrigger: AlertChangeTrigger;
  priceText: string;
  percentText: string;
}

const MAX_FILTERS = 3;
let filterSeq = 0;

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
const CHANGE_TRIGGER_OPTIONS = withIcons(
  CHANGE_TRIGGER_LABELS,
  (v) => `change-${v}` as const,
);
const CLOSE_TRIGGER_OPTIONS = withIcons(
  CLOSE_TRIGGER_LABELS,
  (v) => `close-${v}` as const,
);
const FILTER_OP_OPTIONS = withIcons(FILTER_PRICE_OP_LABELS, (v) => v);
const FILTER_KIND_OPTIONS: SelectOption<AlertFilter["kind"]>[] = [
  { value: "price", label: "价格" },
  { value: "change", label: "涨跌幅" },
];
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

function newFilter(
  current: number | undefined,
  precision: number,
): FilterDraft {
  return {
    key: ++filterSeq,
    kind: "price",
    op: "gte",
    changeTrigger: "up",
    priceText:
      current !== undefined && Number.isFinite(current)
        ? current.toFixed(precision)
        : "",
    percentText: "3",
  };
}

function filterDraftOf(f: AlertFilter, precision: number): FilterDraft {
  return {
    key: ++filterSeq,
    kind: f.kind,
    op: f.kind === "price" ? f.op : "gte",
    changeTrigger: f.kind === "change" ? f.trigger : "up",
    priceText: f.kind === "price" ? f.price.toFixed(precision) : "",
    percentText: f.kind === "change" ? String(f.percent) : "3",
  };
}

function filterFromDraft(f: FilterDraft): AlertFilter | string {
  if (f.kind === "change") {
    const percent = Number(f.percentText.trim());
    if (!Number.isFinite(percent) || percent <= 0) return "请输入有效幅度";
    return { kind: "change", trigger: f.changeTrigger, percent };
  }
  const price = Number(f.priceText.trim());
  if (!Number.isFinite(price) || price <= 0) return "请输入有效价格";
  return { kind: "price", op: f.op, price };
}

function expiryFromDraft(d: Draft, now: number): number | undefined | string {
  if (d.expiry === "custom") {
    const at = new Date(d.expiryText).getTime();
    if (!Number.isFinite(at) || at <= now) return "到期时间需晚于现在";
    return at;
  }
  return d.expiry > 0 ? now + d.expiry : undefined;
}

function newDraft(
  instrument: Instrument,
  timeframe: Timeframe,
  price: number | undefined,
  current: number | undefined,
  precision: number,
): Draft {
  const p = price ?? current;
  return {
    instrument,
    kind: "price",
    priceTrigger:
      price !== undefined ? defaultPriceTrigger(price, current) : "cross",
    changeTrigger: "either",
    closeTrigger:
      price !== undefined && current !== undefined && price < current
        ? "below"
        : "above",
    priceText:
      p !== undefined && Number.isFinite(p) ? p.toFixed(precision) : "",
    percentText: "5",
    timeframe,
    frequency: "once",
    cooldownMs: DEFAULT_ALERT_COOLDOWN_MS,
    filters: [],
    expiry: 0,
    expiryText: toLocalInput(Date.now() + 86_400_000),
    message: "",
    notify: { ...DEFAULT_ALERT_NOTIFY },
    indicatorKey: "",
    leftKey: "",
    op: "crossUp",
    rightKey: "value",
    valueText: "",
    confirm: "close",
    scriptId: "",
    signal: "",
  };
}

function draftFromAlert(
  a: PriceAlert,
  timeframe: Timeframe,
  precision: number,
  scripts: CustomScript[],
): Draft {
  const c = a.condition;
  const base = newDraft(
    a.instrument,
    timeframe,
    undefined,
    undefined,
    precision,
  );
  return {
    ...base,
    kind: c.kind,
    priceTrigger: c.kind === "price" ? c.trigger : base.priceTrigger,
    changeTrigger: c.kind === "change" ? c.trigger : base.changeTrigger,
    closeTrigger: c.kind === "close" ? c.trigger : base.closeTrigger,
    priceText:
      c.kind === "price" || c.kind === "close"
        ? c.price.toFixed(precision)
        : "",
    percentText: c.kind === "change" ? String(c.percent) : base.percentText,
    timeframe:
      c.kind === "price" || c.kind === "change" ? timeframe : c.timeframe,
    indicatorKey:
      c.kind === "indicator" ? choiceOfRef(c.indicator, scripts).key : "",
    leftKey: c.kind === "indicator" ? operandKey(c.left) : "",
    op: c.kind === "indicator" ? c.op : base.op,
    rightKey: c.kind === "indicator" ? operandKey(c.right) : base.rightKey,
    valueText:
      c.kind === "indicator" && c.right.type === "value"
        ? String(c.right.value)
        : "",
    confirm:
      c.kind === "indicator" || c.kind === "signal" ? c.confirm : base.confirm,
    scriptId: c.kind === "signal" ? c.scriptId : "",
    signal: c.kind === "signal" ? c.signal : "",
    frequency: a.frequency,
    cooldownMs: a.cooldownMs,
    filters: (a.filters ?? []).map((f) => filterDraftOf(f, precision)),
    expiry: a.expiresAt !== undefined ? "custom" : 0,
    expiryText:
      a.expiresAt !== undefined ? toLocalInput(a.expiresAt) : base.expiryText,
    message: a.message ?? "",
    notify: { ...(a.notify ?? DEFAULT_ALERT_NOTIFY) },
  };
}

/** What the chosen indicator / script outputs (lines, and signals for scripts). */
interface OutputInfo {
  lines: IndicatorLineInfo[];
  signals: string[];
}

function conditionFromDraft(
  d: Draft,
  choice: IndicatorChoice | undefined,
  output: OutputInfo | null,
  scripts: CustomScript[],
): AlertCondition | string {
  if (d.kind === "indicator") {
    if (!choice) return "请选择指标";
    if (!output) return "指标还在计算";
    const left = operandOf(d.leftKey, "");
    if (!left) return "请选择指标线";
    const right = operandOf(d.rightKey, d.valueText);
    if (!right) return "请输入数值";
    if (left.type !== "line" && right.type !== "line")
      return "至少选一条指标线";
    if (
      left.type === "line" &&
      right.type === "line" &&
      left.line === right.line
    )
      return "两边不能是同一条线";
    if (d.op === "touch" && !(left.type === "price" && right.type === "line"))
      return "触碰需要价格对一条线";
    const lineTitles: Record<string, string> = {};
    for (const l of output.lines) lineTitles[l.key] = l.title;
    return {
      kind: "indicator",
      timeframe: d.timeframe,
      indicator: { ...choice.ref, lineTitles },
      left,
      op: d.op,
      right,
      confirm: d.confirm,
    };
  }
  if (d.kind === "signal") {
    const script = scripts.find((x) => x.id === d.scriptId);
    if (!script) return "请选择脚本";
    if (!output) return "脚本还在计算";
    if (!d.signal || !output.signals.includes(d.signal)) return "请选择信号";
    return {
      kind: "signal",
      timeframe: d.timeframe,
      scriptId: script.id,
      scriptTitle: script.name,
      signal: d.signal,
      confirm: d.confirm,
    };
  }
  if (d.kind === "change") {
    const percent = Number(d.percentText.trim());
    if (!Number.isFinite(percent) || percent <= 0) return "请输入有效幅度";
    return { kind: "change", trigger: d.changeTrigger, percent };
  }
  const price = Number(d.priceText.trim());
  if (!Number.isFinite(price) || price <= 0) return "请输入有效价格";
  if (d.kind === "close")
    return {
      kind: "close",
      trigger: d.closeTrigger,
      price,
      timeframe: d.timeframe,
    };
  return { kind: "price", trigger: d.priceTrigger, price };
}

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
  /** Script outputs, computed on recent K lines: key = script|inputs|instrument|timeframe. */
  const [scriptOutput, setScriptOutput] = useState<{
    key: string;
    info: OutputInfo | null;
  } | null>(null);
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
      setDraft(
        newDraft(
          inst,
          timeframe,
          request.price,
          s.quotes[inst.id]?.price,
          precisionOf(inst),
        ),
      );
    }
    setError(null);
  }, [request, close]);

  // Focus and select the value so it can be typed over at once.
  useEffect(() => {
    if (!draft) return;
    const id = requestAnimationFrame(() => inputRef.current?.select());
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.seq, draft?.kind]);

  // Indicator choices: the active chart's indicators first, then all built-ins and scripts.
  const editingAlert = request?.alertId
    ? useAppStore.getState().alerts.find((a) => a.id === request.alertId)
    : undefined;
  const editingChoice =
    editingAlert?.condition.kind === "indicator"
      ? choiceOfRef(editingAlert.condition.indicator, scripts)
      : undefined;
  const activeIndicators =
    (slots.find((sl) => sl.slotId === activeSlotId) ?? slots[0])?.indicators ??
    [];
  const choices = useMemo(
    () => indicatorChoices(activeIndicators, scripts, editingChoice),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeIndicators, scripts, editingChoice?.key],
  );
  const choice =
    draft?.kind === "indicator"
      ? (choices.find((c) => c.key === draft.indicatorKey) ?? choices[0])
      : undefined;
  const scriptRef: AlertIndicatorRef | null =
    draft?.kind === "indicator" && choice?.ref.source === "script"
      ? choice.ref
      : draft?.kind === "signal" && draft.scriptId
        ? { source: "script", name: draft.scriptId }
        : null;
  const scriptKey =
    draft && scriptRef
      ? `${scriptRef.name}|${JSON.stringify(scriptRef.inputs ?? {})}|${draft.instrument.id}|${draft.timeframe}`
      : "";

  // Scripts must run to show their lines and signals: on recent K lines of this symbol and timeframe.
  useEffect(() => {
    if (!draft || !scriptRef || !scriptKey || scriptOutput?.key === scriptKey)
      return;
    const api = window.tradingAPI;
    if (!api) return;
    let cancelled = false;
    void (async () => {
      let info: OutputInfo | null = null;
      try {
        const bars = await api.getKlines({
          instrument: draft.instrument,
          timeframe: draft.timeframe,
          limit: 300,
          fqt: defaultFqt,
        });
        const out = await computeIndicator(
          scriptRef,
          bars ?? [],
          draft.instrument,
          scripts,
        );
        info = out
          ? { lines: out.lines, signals: Object.keys(out.signals) }
          : null;
      } catch {
        info = null;
      }
      if (!cancelled) setScriptOutput({ key: scriptKey, info });
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scriptKey]);

  const output: OutputInfo | null = useMemo(() => {
    if (draft?.kind === "indicator" && choice?.ref.source === "builtin") {
      return {
        lines: builtinLines(choice.ref.name, choice.ref.calcParams ?? []),
        signals: [],
      };
    }
    return scriptOutput && scriptOutput.key === scriptKey
      ? scriptOutput.info
      : null;
  }, [draft?.kind, choice, scriptOutput, scriptKey]);
  const outputLoading = Boolean(scriptKey) && scriptOutput?.key !== scriptKey;

  // Keep the picked lines / signal valid for the chosen indicator or script.
  useEffect(() => {
    if (!draft || !output) return;
    if (draft.kind === "indicator") {
      const keys = output.lines.map((l) => lineKey(l.key));
      const p: Partial<Draft> = {};
      if (choice && draft.indicatorKey !== choice.key)
        p.indicatorKey = choice.key;
      if (draft.leftKey !== "price" && !keys.includes(draft.leftKey))
        p.leftKey = keys[0] ?? "price";
      if (draft.rightKey.startsWith("line:") && !keys.includes(draft.rightKey))
        p.rightKey = "value";
      if (Object.keys(p).length > 0) setDraft((d) => (d ? { ...d, ...p } : d));
    } else if (
      draft.kind === "signal" &&
      !output.signals.includes(draft.signal) &&
      output.signals[0]
    ) {
      setDraft((d) => (d ? { ...d, signal: output.signals[0] } : d));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [output, draft?.kind]);

  // Esc closes only this dialog, after any open picker inside has closed.
  useModalEscape(Boolean(request), close);

  if (!request || !draft) return null;

  const patch = (p: Partial<Draft>) => {
    setDraft((d) => (d ? { ...d, ...p } : d));
    if (error) setError(null);
  };

  const precision = getEffectivePrecision(
    draft.instrument,
    watchlistMeta[draft.instrument.id],
  );
  const currentPrice = quotes[draft.instrument.id]?.price;

  const patchFilter = (key: number, p: Partial<FilterDraft>) =>
    patch({
      filters: draft.filters.map((f) => (f.key === key ? { ...f, ...p } : f)),
    });

  const switchInstrument = (id: string) => {
    const inst = instrumentOptions.find((i) => i.id === id);
    if (!inst || inst.id === draft.instrument.id) return;
    const prec = getEffectivePrecision(inst, watchlistMeta[inst.id]);
    const price = quotes[inst.id]?.price;
    const text =
      price !== undefined && Number.isFinite(price) ? price.toFixed(prec) : "";
    patch({
      instrument: inst,
      priceText: text,
      filters: draft.filters.map((f) =>
        f.kind === "price" ? { ...f, priceText: text } : f,
      ),
    });
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const condition = conditionFromDraft(draft, choice, output, scripts);
    if (typeof condition === "string") {
      setError(condition);
      return;
    }
    const filters: AlertFilter[] = [];
    for (const f of draft.filters) {
      const r = filterFromDraft(f);
      if (typeof r === "string") {
        setError(r);
        return;
      }
      filters.push(r);
    }
    const expiresAt = expiryFromDraft(draft, Date.now());
    if (typeof expiresAt === "string") {
      setError(expiresAt);
      return;
    }
    const fields = {
      instrument: draft.instrument,
      condition,
      frequency: draft.frequency,
      cooldownMs: draft.cooldownMs,
      filters,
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
  const isChange = draft.kind === "change";
  const isBarKind = draft.kind === "indicator" || draft.kind === "signal";
  const hasTimeframe = draft.kind === "close" || isBarKind;
  const lineOptions: SelectOption<string>[] = (output?.lines ?? []).map(
    (l) => ({ value: lineKey(l.key), label: l.title }),
  );
  const leftOptions: SelectOption<string>[] = [
    { value: "price", label: "价格" },
    ...lineOptions,
  ];
  const rightOptions: SelectOption<string>[] = [
    { value: "value", label: "数值" },
    ...(draft.leftKey !== "price" ? [{ value: "price", label: "价格" }] : []),
    ...lineOptions.filter((o) => o.value !== draft.leftKey),
  ];
  const opOptions: SelectOption<AlertSeriesOp>[] = (
    Object.keys(SERIES_OP_LABELS) as AlertSeriesOp[]
  )
    .filter((op) => op !== "touch" || draft.leftKey === "price")
    .map((op) => ({ value: op, label: SERIES_OP_LABELS[op] }));
  const indicatorOptions: SelectOption<string>[] = choices.map((c) => ({
    value: c.key,
    label: c.label,
  }));
  const scriptOptions: SelectOption<string>[] = scripts.map((x) => ({
    value: x.id,
    label: x.name,
  }));
  const signalOptions: SelectOption<string>[] = (output?.signals ?? []).map(
    (x) => ({ value: x, label: x }),
  );
  const pickKind = (kind: Kind) => {
    const p: Partial<Draft> = { kind };
    if (kind === "indicator" && !draft.indicatorKey && choices[0])
      p.indicatorKey = choices[0].key;
    if (kind === "signal" && !draft.scriptId && scripts[0])
      p.scriptId = scripts[0].id;
    patch(p);
  };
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
    const c = conditionFromDraft(draft, choice, output, scripts);
    if (typeof c === "string") return "";
    const fs = draft.filters
      .map(filterFromDraft)
      .filter((f): f is AlertFilter => typeof f !== "string");
    return describeAlert(
      {
        id: "",
        instrument: draft.instrument,
        condition: c,
        frequency: draft.frequency,
        cooldownMs: 0,
        createdAt: 0,
        filters: fs,
      },
      precision,
    );
  })();
  const notifySelected = (
    Object.keys(draft.notify) as (keyof AlertNotify)[]
  ).filter((k) => draft.notify[k]);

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
            <div className="alert-modal-stack">
              <SelectBox
                options={KIND_OPTIONS}
                value={draft.kind}
                onChange={pickKind}
                ariaLabel="条件"
              />
              {hasTimeframe && (
                <SelectBox
                  options={timeframeOptions}
                  value={draft.timeframe}
                  onChange={(timeframe) => patch({ timeframe })}
                  ariaLabel="周期"
                />
              )}
              {draft.kind === "price" && (
                <SelectBox
                  options={PRICE_TRIGGER_OPTIONS}
                  value={draft.priceTrigger}
                  onChange={(priceTrigger) => patch({ priceTrigger })}
                  ariaLabel="触发方式"
                />
              )}
              {draft.kind === "change" && (
                <SelectBox
                  options={CHANGE_TRIGGER_OPTIONS}
                  value={draft.changeTrigger}
                  onChange={(changeTrigger) => patch({ changeTrigger })}
                  ariaLabel="触发方式"
                />
              )}
              {draft.kind === "close" && (
                <SelectBox
                  options={CLOSE_TRIGGER_OPTIONS}
                  value={draft.closeTrigger}
                  onChange={(closeTrigger) => patch({ closeTrigger })}
                  ariaLabel="触发方式"
                />
              )}
              {draft.kind === "indicator" && (
                <>
                  <SelectBox
                    options={indicatorOptions}
                    value={choice?.key ?? ""}
                    onChange={(indicatorKey) => patch({ indicatorKey })}
                    ariaLabel="指标"
                  />
                  {output ? (
                    <>
                      <div className="alert-modal-row">
                        <SelectBox
                          options={leftOptions}
                          value={draft.leftKey || "price"}
                          onChange={(leftKey) =>
                            patch({
                              leftKey,
                              op:
                                draft.op === "touch" && leftKey !== "price"
                                  ? "crossUp"
                                  : draft.op,
                              rightKey:
                                draft.rightKey === leftKey ||
                                (leftKey === "price" &&
                                  draft.rightKey === "price")
                                  ? "value"
                                  : draft.rightKey,
                            })
                          }
                          ariaLabel="指标线"
                        />
                        <SelectBox
                          options={opOptions}
                          value={draft.op}
                          onChange={(op) => patch({ op })}
                          ariaLabel="触发方式"
                        />
                      </div>
                      <div className="alert-modal-row">
                        <SelectBox
                          options={rightOptions}
                          value={draft.rightKey}
                          onChange={(rightKey) => patch({ rightKey })}
                          ariaLabel="比较对象"
                        />
                        {draft.rightKey === "value" && (
                          <span className="alert-modal-input-wrap">
                            <input
                              ref={inputRef}
                              type="number"
                              step="any"
                              className="alert-modal-input mono"
                              value={draft.valueText}
                              onChange={(e) =>
                                patch({ valueText: e.target.value })
                              }
                              aria-label="数值"
                            />
                          </span>
                        )}
                      </div>
                    </>
                  ) : (
                    <span className="alert-modal-note">
                      {outputLoading ? "计算中" : "指标无法计算"}
                    </span>
                  )}
                </>
              )}
              {draft.kind === "signal" &&
                (scripts.length === 0 ? (
                  <span className="alert-modal-note">暂无脚本</span>
                ) : (
                  <>
                    <SelectBox
                      options={scriptOptions}
                      value={draft.scriptId}
                      onChange={(scriptId) => patch({ scriptId, signal: "" })}
                      ariaLabel="脚本"
                    />
                    {output && output.signals.length > 0 ? (
                      <SelectBox
                        options={signalOptions}
                        value={draft.signal}
                        onChange={(signal) => patch({ signal })}
                        ariaLabel="信号"
                      />
                    ) : (
                      <span className="alert-modal-note">
                        {outputLoading
                          ? "计算中"
                          : output
                            ? "这个脚本没有信号"
                            : "脚本无法运行"}
                      </span>
                    )}
                  </>
                ))}
              {!isBarKind && (
                <span className="alert-modal-input-wrap">
                  <input
                    ref={inputRef}
                    type="number"
                    step="any"
                    min="0"
                    className="alert-modal-input mono"
                    value={isChange ? draft.percentText : draft.priceText}
                    onChange={(e) =>
                      patch(
                        isChange
                          ? { percentText: e.target.value }
                          : { priceText: e.target.value },
                      )
                    }
                    aria-label={isChange ? "幅度" : "价格"}
                  />
                  {isChange && <span className="alert-modal-unit">%</span>}
                </span>
              )}
            </div>
          </div>

          {draft.filters.map((f) => (
            <div key={f.key} className="alert-modal-cond">
              <span className="alert-modal-label alert-modal-and">
                且
                <button
                  type="button"
                  className="row-del-btn"
                  aria-label="删除条件"
                  onClick={() =>
                    patch({
                      filters: draft.filters.filter((x) => x.key !== f.key),
                    })
                  }
                >
                  <Trash2 size={13} />
                </button>
              </span>
              <div className="alert-modal-stack">
                <SelectBox
                  options={FILTER_KIND_OPTIONS}
                  value={f.kind}
                  onChange={(kind) => patchFilter(f.key, { kind })}
                  ariaLabel="条件"
                />
                {f.kind === "price" ? (
                  <SelectBox
                    options={FILTER_OP_OPTIONS}
                    value={f.op}
                    onChange={(op) => patchFilter(f.key, { op })}
                    ariaLabel="比较方式"
                  />
                ) : (
                  <SelectBox
                    options={CHANGE_TRIGGER_OPTIONS}
                    value={f.changeTrigger}
                    onChange={(changeTrigger) =>
                      patchFilter(f.key, { changeTrigger })
                    }
                    ariaLabel="比较方式"
                  />
                )}
                <span className="alert-modal-input-wrap">
                  <input
                    type="number"
                    step="any"
                    min="0"
                    className="alert-modal-input mono"
                    value={f.kind === "change" ? f.percentText : f.priceText}
                    onChange={(e) =>
                      patchFilter(
                        f.key,
                        f.kind === "change"
                          ? { percentText: e.target.value }
                          : { priceText: e.target.value },
                      )
                    }
                    aria-label={f.kind === "change" ? "幅度" : "价格"}
                  />
                  {f.kind === "change" && (
                    <span className="alert-modal-unit">%</span>
                  )}
                </span>
              </div>
            </div>
          ))}

          {draft.filters.length < MAX_FILTERS && (
            <div className="alert-modal-opt">
              <span />
              <button
                type="button"
                className="alert-modal-add"
                onClick={() =>
                  patch({
                    filters: [
                      ...draft.filters,
                      newFilter(currentPrice, precision),
                    ],
                  })
                }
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
          {isBarKind && (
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
