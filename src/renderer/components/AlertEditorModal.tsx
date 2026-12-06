import React, { useEffect, useRef, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import type {
  AlertChangeTrigger,
  AlertCloseTrigger,
  AlertCondition,
  AlertFilter,
  AlertFrequency,
  AlertNotify,
  AlertPriceTrigger,
  Instrument,
  PriceAlert,
  Timeframe,
} from '../../shared/types.js';
import {
  ALERT_COOLDOWN_OPTIONS,
  ALERT_EXPIRY_PRESETS,
  CHANGE_TRIGGER_LABELS,
  CLOSE_TRIGGER_LABELS,
  DEFAULT_ALERT_COOLDOWN_MS,
  DEFAULT_ALERT_NOTIFY,
  FILTER_PRICE_OP_LABELS,
  NOTIFY_LABELS,
  PRICE_TRIGGER_LABELS,
  defaultPriceTrigger,
  describeAlert,
} from '../../shared/alertEngine.js';
import { formatTimeframeLabel, getAllTimeframes } from '../../shared/timeframeUtils.js';
import { useAppStore } from '../store/useAppStore.js';
import { useBackdropDismiss } from '../utils/useDismiss.js';
import { getEffectivePrecision } from '../utils/watchlistUtils.js';
import { MultiSelectBox, SelectBox, type SelectOption } from './SelectBox.js';
import { SymbolIcon } from './SymbolIcon.js';
import { AlertTriggerIcon, type TriggerShape } from './AlertTriggerIcon.js';

type Kind = AlertCondition['kind'];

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
  expiry: number | 'custom';
  expiryText: string;
  message: string;
  notify: AlertNotify;
}

interface FilterDraft {
  key: number;
  kind: AlertFilter['kind'];
  op: 'gte' | 'lte';
  changeTrigger: AlertChangeTrigger;
  priceText: string;
  percentText: string;
}

const MAX_FILTERS = 3;
let filterSeq = 0;

const KIND_OPTIONS: SelectOption<Kind>[] = [
  { value: 'price', label: '价格' },
  { value: 'change', label: '涨跌幅' },
  { value: 'close', label: 'K 线收盘' },
];

const FREQUENCY_OPTIONS: SelectOption<AlertFrequency>[] = [
  { value: 'once', label: '仅一次' },
  { value: 'every', label: '每次满足' },
];

function toOptions<T extends string>(labels: Record<T, string>): SelectOption<T>[] {
  return (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));
}

function withIcons<T extends string>(labels: Record<T, string>, shape: (v: T) => TriggerShape): SelectOption<T>[] {
  return toOptions(labels).map((o) => ({ ...o, icon: <AlertTriggerIcon shape={shape(o.value)} /> }));
}

const PRICE_TRIGGER_OPTIONS = withIcons(PRICE_TRIGGER_LABELS, (v) => v);
const CHANGE_TRIGGER_OPTIONS = withIcons(CHANGE_TRIGGER_LABELS, (v) => `change-${v}` as const);
const CLOSE_TRIGGER_OPTIONS = withIcons(CLOSE_TRIGGER_LABELS, (v) => `close-${v}` as const);
const FILTER_OP_OPTIONS = withIcons(FILTER_PRICE_OP_LABELS, (v) => v);
const FILTER_KIND_OPTIONS: SelectOption<AlertFilter['kind']>[] = [
  { value: 'price', label: '价格' },
  { value: 'change', label: '涨跌幅' },
];
const EXPIRY_OPTIONS: SelectOption<number | 'custom'>[] = [
  ...ALERT_EXPIRY_PRESETS,
  { value: 'custom', label: '自定义' },
];
const NOTIFY_OPTIONS = toOptions(NOTIFY_LABELS);

/** `YYYY-MM-DDTHH:mm` in local time, for datetime-local inputs. */
function toLocalInput(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function newFilter(current: number | undefined, precision: number): FilterDraft {
  return {
    key: ++filterSeq,
    kind: 'price',
    op: 'gte',
    changeTrigger: 'up',
    priceText: current !== undefined && Number.isFinite(current) ? current.toFixed(precision) : '',
    percentText: '3',
  };
}

function filterDraftOf(f: AlertFilter, precision: number): FilterDraft {
  return {
    key: ++filterSeq,
    kind: f.kind,
    op: f.kind === 'price' ? f.op : 'gte',
    changeTrigger: f.kind === 'change' ? f.trigger : 'up',
    priceText: f.kind === 'price' ? f.price.toFixed(precision) : '',
    percentText: f.kind === 'change' ? String(f.percent) : '3',
  };
}

function filterFromDraft(f: FilterDraft): AlertFilter | string {
  if (f.kind === 'change') {
    const percent = Number(f.percentText.trim());
    if (!Number.isFinite(percent) || percent <= 0) return '请输入有效幅度';
    return { kind: 'change', trigger: f.changeTrigger, percent };
  }
  const price = Number(f.priceText.trim());
  if (!Number.isFinite(price) || price <= 0) return '请输入有效价格';
  return { kind: 'price', op: f.op, price };
}

function expiryFromDraft(d: Draft, now: number): number | undefined | string {
  if (d.expiry === 'custom') {
    const at = new Date(d.expiryText).getTime();
    if (!Number.isFinite(at) || at <= now) return '到期时间需晚于现在';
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
    kind: 'price',
    priceTrigger: price !== undefined ? defaultPriceTrigger(price, current) : 'cross',
    changeTrigger: 'either',
    closeTrigger: price !== undefined && current !== undefined && price < current ? 'below' : 'above',
    priceText: p !== undefined && Number.isFinite(p) ? p.toFixed(precision) : '',
    percentText: '5',
    timeframe,
    frequency: 'once',
    cooldownMs: DEFAULT_ALERT_COOLDOWN_MS,
    filters: [],
    expiry: 0,
    expiryText: toLocalInput(Date.now() + 86_400_000),
    message: '',
    notify: { ...DEFAULT_ALERT_NOTIFY },
  };
}

function draftFromAlert(a: PriceAlert, timeframe: Timeframe, precision: number): Draft {
  const c = a.condition;
  const base = newDraft(a.instrument, timeframe, undefined, undefined, precision);
  return {
    ...base,
    kind: c.kind,
    priceTrigger: c.kind === 'price' ? c.trigger : base.priceTrigger,
    changeTrigger: c.kind === 'change' ? c.trigger : base.changeTrigger,
    closeTrigger: c.kind === 'close' ? c.trigger : base.closeTrigger,
    priceText: c.kind === 'change' ? '' : c.price.toFixed(precision),
    percentText: c.kind === 'change' ? String(c.percent) : base.percentText,
    timeframe: c.kind === 'close' ? c.timeframe : timeframe,
    frequency: a.frequency,
    cooldownMs: a.cooldownMs,
    filters: (a.filters ?? []).map((f) => filterDraftOf(f, precision)),
    expiry: a.expiresAt !== undefined ? 'custom' : 0,
    expiryText: a.expiresAt !== undefined ? toLocalInput(a.expiresAt) : base.expiryText,
    message: a.message ?? '',
    notify: { ...(a.notify ?? DEFAULT_ALERT_NOTIFY) },
  };
}

function conditionFromDraft(d: Draft): AlertCondition | string {
  if (d.kind === 'change') {
    const percent = Number(d.percentText.trim());
    if (!Number.isFinite(percent) || percent <= 0) return '请输入有效幅度';
    return { kind: 'change', trigger: d.changeTrigger, percent };
  }
  const price = Number(d.priceText.trim());
  if (!Number.isFinite(price) || price <= 0) return '请输入有效价格';
  if (d.kind === 'close') return { kind: 'close', trigger: d.closeTrigger, price, timeframe: d.timeframe };
  return { kind: 'price', trigger: d.priceTrigger, price };
}

/** Centered create / edit dialog, opened through `openAlertEditor` in the store. */
export const AlertEditorModal: React.FC = () => {
  const { request, close, addAlert, updateAlert, customTimeframes, watchlist, slots, watchlistMeta, quotes } =
    useAppStore(
      useShallow((s) => ({
        request: s.alertEditorRequest,
        close: s.closeAlertEditor,
        addAlert: s.addAlert,
        updateAlert: s.updateAlert,
        customTimeframes: s.settings.customTimeframes,
        watchlist: s.watchlist,
        slots: s.slots,
        watchlistMeta: s.watchlistMeta,
        quotes: s.quotes,
      })),
    );
  const backdropDismiss = useBackdropDismiss();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Build the draft once per request.
  useEffect(() => {
    if (!request) {
      setDraft(null);
      return;
    }
    const s = useAppStore.getState();
    const activeSlot = s.slots.find((sl) => sl.slotId === s.activeSlotId) ?? s.slots[0];
    const timeframe = activeSlot?.timeframe ?? ('1h' as Timeframe);
    const precisionOf = (inst: Instrument) => getEffectivePrecision(inst, s.watchlistMeta[inst.id]);
    const target = request.alertId ? s.alerts.find((a) => a.id === request.alertId) : undefined;
    if (target) {
      setEditingId(target.id);
      setDraft(draftFromAlert(target, timeframe, precisionOf(target.instrument)));
    } else {
      const inst = request.instrument ?? activeSlot?.instrument;
      if (!inst) {
        close();
        return;
      }
      setEditingId(null);
      setDraft(newDraft(inst, timeframe, request.price, s.quotes[inst.id]?.price, precisionOf(inst)));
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

  useEffect(() => {
    if (!request) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [request, close]);

  if (!request || !draft) return null;

  const patch = (p: Partial<Draft>) => {
    setDraft((d) => (d ? { ...d, ...p } : d));
    if (error) setError(null);
  };

  const precision = getEffectivePrecision(draft.instrument, watchlistMeta[draft.instrument.id]);
  const currentPrice = quotes[draft.instrument.id]?.price;

  const patchFilter = (key: number, p: Partial<FilterDraft>) =>
    patch({ filters: draft.filters.map((f) => (f.key === key ? { ...f, ...p } : f)) });

  const switchInstrument = (id: string) => {
    const inst = instrumentOptions.find((i) => i.id === id);
    if (!inst || inst.id === draft.instrument.id) return;
    const prec = getEffectivePrecision(inst, watchlistMeta[inst.id]);
    const price = quotes[inst.id]?.price;
    const text = price !== undefined && Number.isFinite(price) ? price.toFixed(prec) : '';
    patch({
      instrument: inst,
      priceText: text,
      filters: draft.filters.map((f) => (f.kind === 'price' ? { ...f, priceText: text } : f)),
    });
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const condition = conditionFromDraft(draft);
    if (typeof condition === 'string') {
      setError(condition);
      return;
    }
    const filters: AlertFilter[] = [];
    for (const f of draft.filters) {
      const r = filterFromDraft(f);
      if (typeof r === 'string') {
        setError(r);
        return;
      }
      filters.push(r);
    }
    const expiresAt = expiryFromDraft(draft, Date.now());
    if (typeof expiresAt === 'string') {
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

  const timeframeOptions: SelectOption<Timeframe>[] = getAllTimeframes(customTimeframes).map((tf) => ({
    value: tf,
    label: formatTimeframeLabel(tf),
  }));
  const isChange = draft.kind === 'change';
  const seen = new Set<string>();
  const instrumentOptions = [draft.instrument, ...slots.map((s) => s.instrument), ...watchlist].filter((i) => {
    if (!i || seen.has(i.id)) return false;
    seen.add(i.id);
    return true;
  });
  const symbolOptions: SelectOption<string>[] = instrumentOptions.map((i) => ({
    value: i.id,
    label: i.symbol,
    icon: <SymbolIcon instrument={i} size={16} />,
  }));
  const autoMessage = (() => {
    const c = conditionFromDraft(draft);
    if (typeof c === 'string') return '';
    const fs = draft.filters.map(filterFromDraft).filter((f): f is AlertFilter => typeof f !== 'string');
    return describeAlert(
      { id: '', instrument: draft.instrument, condition: c, frequency: draft.frequency, cooldownMs: 0, createdAt: 0, filters: fs },
      precision,
    );
  })();
  const notifySelected = (Object.keys(draft.notify) as (keyof AlertNotify)[]).filter((k) => draft.notify[k]);

  return (
    <div className="modal-backdrop" {...backdropDismiss(close)}>
      <form className="modal-card alert-modal" onSubmit={submit} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header alert-modal-head">
          <span className="alert-modal-title">
            {editingId ? '编辑警报' : '创建警报'}
            <SelectBox
              variant="inline"
              className="alert-modal-symbol"
              options={symbolOptions}
              value={draft.instrument.id}
              onChange={switchInstrument}
              ariaLabel="品种"
            />
          </span>
          <button type="button" className="tb-btn" onClick={close} aria-label="关闭">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body alert-modal-body">
          <div className="alert-modal-cond">
            <span className="alert-modal-label">条件</span>
            <div className="alert-modal-stack">
              <SelectBox options={KIND_OPTIONS} value={draft.kind} onChange={(kind) => patch({ kind })} ariaLabel="条件" />
              {draft.kind === 'close' && (
                <SelectBox
                  options={timeframeOptions}
                  value={draft.timeframe}
                  onChange={(timeframe) => patch({ timeframe })}
                  ariaLabel="周期"
                />
              )}
              {draft.kind === 'price' && (
                <SelectBox
                  options={PRICE_TRIGGER_OPTIONS}
                  value={draft.priceTrigger}
                  onChange={(priceTrigger) => patch({ priceTrigger })}
                  ariaLabel="触发方式"
                />
              )}
              {draft.kind === 'change' && (
                <SelectBox
                  options={CHANGE_TRIGGER_OPTIONS}
                  value={draft.changeTrigger}
                  onChange={(changeTrigger) => patch({ changeTrigger })}
                  ariaLabel="触发方式"
                />
              )}
              {draft.kind === 'close' && (
                <SelectBox
                  options={CLOSE_TRIGGER_OPTIONS}
                  value={draft.closeTrigger}
                  onChange={(closeTrigger) => patch({ closeTrigger })}
                  ariaLabel="触发方式"
                />
              )}
              <span className="alert-modal-input-wrap">
                <input
                  ref={inputRef}
                  type="number"
                  step="any"
                  min="0"
                  className="alert-modal-input mono"
                  value={isChange ? draft.percentText : draft.priceText}
                  onChange={(e) =>
                    patch(isChange ? { percentText: e.target.value } : { priceText: e.target.value })
                  }
                  aria-label={isChange ? '幅度' : '价格'}
                />
                {isChange && <span className="alert-modal-unit">%</span>}
              </span>
            </div>
          </div>

          {draft.filters.map((f) => (
            <div key={f.key} className="alert-modal-cond">
              <span className="alert-modal-label alert-modal-and">
                且
                <button
                  type="button"
                  className="wl-icon-btn tf-menu-del-btn"
                  aria-label="删除条件"
                  onClick={() => patch({ filters: draft.filters.filter((x) => x.key !== f.key) })}
                >
                  <Trash2 size={12} />
                </button>
              </span>
              <div className="alert-modal-stack">
                <SelectBox
                  options={FILTER_KIND_OPTIONS}
                  value={f.kind}
                  onChange={(kind) => patchFilter(f.key, { kind })}
                  ariaLabel="条件"
                />
                {f.kind === 'price' ? (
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
                    onChange={(changeTrigger) => patchFilter(f.key, { changeTrigger })}
                    ariaLabel="比较方式"
                  />
                )}
                <span className="alert-modal-input-wrap">
                  <input
                    type="number"
                    step="any"
                    min="0"
                    className="alert-modal-input mono"
                    value={f.kind === 'change' ? f.percentText : f.priceText}
                    onChange={(e) =>
                      patchFilter(
                        f.key,
                        f.kind === 'change' ? { percentText: e.target.value } : { priceText: e.target.value },
                      )
                    }
                    aria-label={f.kind === 'change' ? '幅度' : '价格'}
                  />
                  {f.kind === 'change' && <span className="alert-modal-unit">%</span>}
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
                onClick={() => patch({ filters: [...draft.filters, newFilter(currentPrice, precision)] })}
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
          {draft.frequency === 'every' && (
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
              {draft.expiry === 'custom' && (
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
              onToggle={(k) => patch({ notify: { ...draft.notify, [k]: !draft.notify[k] } })}
              ariaLabel="通知"
            />
          </div>
        </div>

        <div className="modal-footer alert-modal-foot">
          {error && <span className="alert-modal-error">{error}</span>}
          <button type="button" className="pill-btn" onClick={close}>
            取消
          </button>
          <button type="submit" className="tb-btn tb-btn-primary">
            {editingId ? '保存' : '创建'}
          </button>
        </div>
      </form>
    </div>
  );
};
