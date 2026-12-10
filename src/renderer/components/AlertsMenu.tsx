import React, { useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ChevronRight, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { AlertLogEntry, Instrument, PriceAlert } from '../../shared/types.js';
import {
  alertStatus,
  describeAlertCondition,
  draftOfAlert,
  isAlertLive,
  isBarCondition,
  sameAlertTarget,
} from '../../shared/alertEngine.js';
import { formatTimeframeShort } from '../../shared/timeframeUtils.js';
import { useAppStore } from '../store/useAppStore.js';
import { getEffectivePrecision } from '../utils/watchlistUtils.js';
import { useDismiss } from '../utils/useDismiss.js';
import { AlertIcon } from './ToolbarIcons.js';
import { AlertSparkline } from './AlertToastStack.js';
import { SymbolIcon } from './SymbolIcon.js';

interface Props {
  instrument: Instrument;
}

/** Up to this many live alerts every symbol starts expanded; past it only the current one. */
const EXPAND_ALL_UP_TO = 8;

/** A股 / 港股 read best by name; elsewhere the code is shorter (BTCUSDT.P, NVDA). */
function shortLabel(inst: Instrument): string {
  return inst.market === 'CN_A' || inst.market === 'HK' ? inst.name || inst.symbol : inst.symbol || inst.name;
}

/** Condition text; bar conditions lead with their timeframe ("1h 收盘站上 51000.00"). */
function condText(a: PriceAlert, precision: number): string {
  return a.message ?? describeAlertCondition(a.condition, precision);
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** 13:37 today, 昨天 13:37, otherwise 12-08. */
function shortTime(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (ms >= today.getTime()) return hm;
  if (ms >= today.getTime() - 86_400_000) return `昨天 ${hm}`;
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Expired alerts never fired, so they have no log entry: list them with the fired ones. */
function expiredEntry(a: PriceAlert, precision: number): AlertLogEntry {
  return {
    id: `expired-${a.id}`,
    alertId: a.id,
    instrument: a.instrument,
    timeframe: isBarCondition(a.condition) ? a.condition.timeframe : undefined,
    title: a.message ?? describeAlertCondition(a.condition, precision, false),
    values: '',
    at: a.expiresAt ?? a.createdAt,
    draft: draftOfAlert(a),
  };
}

interface Group {
  instrument: Instrument;
  alerts: PriceAlert[];
}

/** Toolbar 警报: live alerts grouped by symbol, and 最近触发 pinned below. Editing happens in AlertEditorModal. */
export const AlertsMenu: React.FC<Props> = ({ instrument }) => {
  const {
    alerts,
    alertLog,
    alertLogSeenAt,
    watchlistMeta,
    activeSlotId,
    slots,
    removeAlert,
    reenableAlert,
    clearAlertHistory,
    markAlertLogSeen,
    openAlertEditor,
    setSlotInstrument,
    setSlotTimeframe,
    focusChartTime,
  } = useAppStore(
    useShallow((s) => ({
      alerts: s.alerts,
      alertLog: s.alertLog,
      alertLogSeenAt: s.alertLogSeenAt,
      watchlistMeta: s.watchlistMeta,
      activeSlotId: s.activeSlotId,
      slots: s.slots,
      removeAlert: s.removeAlert,
      reenableAlert: s.reenableAlert,
      clearAlertHistory: s.clearAlertHistory,
      markAlertLogSeen: s.markAlertLogSeen,
      openAlertEditor: s.openAlertEditor,
      setSlotInstrument: s.setSlotInstrument,
      setSlotTimeframe: s.setSlotTimeframe,
      focusChartTime: s.focusChartTime,
    })),
  );
  const [open, setOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  /** Symbols the user expanded or collapsed against the default. */
  const [flipped, setFlipped] = useState<Set<string>>(() => new Set());
  const anchorRef = useRef<HTMLDivElement | null>(null);
  useDismiss(open, anchorRef, () => setOpen(false));

  const now = Date.now();
  const precisionOf = (inst: Instrument) => getEffectivePrecision(inst, watchlistMeta[inst.id]);

  const live = alerts.filter((a) => isAlertLive(a, now)).sort((a, b) => a.createdAt - b.createdAt);
  // ↺ only when nothing live already watches the same thing.
  const isOn = (e: AlertLogEntry) => live.some((a) => a.id === e.alertId || sameAlertTarget(a, e.draft));
  const byId = new Map<string, Group>();
  for (const a of live) {
    const g = byId.get(a.instrument.id);
    if (g) g.alerts.push(a);
    else byId.set(a.instrument.id, { instrument: a.instrument, alerts: [a] });
  }
  // Current symbol first, the rest in the order their first alert was made.
  const groups = [...byId.values()].sort(
    (x, y) => Number(y.instrument.id === instrument.id) - Number(x.instrument.id === instrument.id),
  );
  const expandedByDefault = (id: string) => live.length <= EXPAND_ALL_UP_TO || id === instrument.id;
  const isExpanded = (id: string) => expandedByDefault(id) !== flipped.has(id);

  const recent = [
    ...alertLog,
    ...alerts
      .filter((a) => alertStatus(a, now) === 'expired')
      .map((a) => expiredEntry(a, precisionOf(a.instrument))),
  ].sort((x, y) => y.at - x.at);
  const unread = alertLog.some((e) => e.at > alertLogSeenAt);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) setFlipped(new Set());
    if (next && logOpen && unread) markAlertLogSeen();
  };

  const toggleLog = () => {
    const next = !logOpen;
    setLogOpen(next);
    if (next && unread) markAlertLogSeen();
  };

  const toggleGroup = (id: string) =>
    setFlipped((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const activeSlot = () => slots.find((sl) => sl.slotId === activeSlotId) ?? slots[0];

  const showSymbol = (inst: Instrument) => {
    const slot = activeSlot();
    if (slot && slot.instrument.id !== inst.id) setSlotInstrument(slot.slotId, inst);
  };

  const showEntry = (e: AlertLogEntry) => {
    const slot = activeSlot();
    if (!slot) return;
    const switchSymbol = slot.instrument.id !== e.instrument.id;
    const switchTf = e.timeframe !== undefined && slot.timeframe !== e.timeframe;
    if (switchSymbol) setSlotInstrument(slot.slotId, e.instrument);
    if (switchTf) setSlotTimeframe(slot.slotId, e.timeframe!);
    focusChartTime(slot.slotId, e.instrument.id, e.barTime ?? e.at, switchSymbol || switchTf);
    setOpen(false);
  };

  const edit = (alertId: string) => {
    setOpen(false);
    openAlertEditor({ alertId });
  };

  const rowActions = (a: PriceAlert) => (
    <span className="alerts-row-acts">
      <button
        type="button"
        className="wl-icon-btn alerts-icon-btn"
        aria-label="编辑警报"
        onClick={(e) => {
          e.stopPropagation();
          edit(a.id);
        }}
      >
        <Pencil size={13} />
      </button>
      <button
        type="button"
        className="wl-icon-btn alerts-icon-btn is-danger"
        aria-label="删除警报"
        onClick={(e) => {
          e.stopPropagation();
          removeAlert(a.id);
        }}
      >
        <Trash2 size={13} />
      </button>
    </span>
  );

  const onKey = (run: () => void) => (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') run();
  };

  return (
    <div className="dropdown-anchor" ref={anchorRef}>
      <button type="button" className={`tb-btn tb-btn-soft ${open ? 'active' : ''}`} onClick={toggle}>
        <span className="alerts-btn-icon">
          <AlertIcon />
          {unread && <span className="alerts-unread" />}
        </span>
        警报
      </button>

      {open && (
        <div className="dropdown-menu alerts-menu">
          <div className="alerts-head">
            <span className="alerts-head-title">警报</span>
            <button
              type="button"
              className="wl-icon-btn alerts-icon-btn"
              aria-label="添加警报"
              onClick={() => {
                setOpen(false);
                openAlertEditor({ instrument });
              }}
            >
              <Plus size={15} />
            </button>
          </div>

          <div className="alerts-scroll">
            {groups.length === 0 && <div className="alerts-empty">暂无警报</div>}
            {groups.map((g) => {
              const id = g.instrument.id;
              const label = shortLabel(g.instrument);
              // A symbol with one alert is one row: no group to open.
              if (g.alerts.length === 1) {
                const a = g.alerts[0];
                const text = condText(a, precisionOf(a.instrument));
                return (
                  <div
                    key={id}
                    role="button"
                    tabIndex={0}
                    className="alerts-row"
                    onClick={() => showSymbol(a.instrument)}
                    onKeyDown={onKey(() => showSymbol(a.instrument))}
                  >
                    <SymbolIcon instrument={a.instrument} size={18} />
                    <span className="alerts-row-name">{label}</span>
                    <span className="alerts-row-cond" data-tip-overflow data-tip={text}>
                      {text}
                    </span>
                    {rowActions(a)}
                  </div>
                );
              }
              const expanded = isExpanded(id);
              return (
                <React.Fragment key={id}>
                  <button
                    type="button"
                    className={`alerts-group ${expanded ? 'open' : ''}`}
                    aria-expanded={expanded}
                    onClick={() => toggleGroup(id)}
                  >
                    <SymbolIcon instrument={g.instrument} size={18} />
                    <span className="alerts-row-name">{label}</span>
                    <span className="alerts-group-count">{g.alerts.length}</span>
                    <ChevronRight size={14} className="alerts-chev" />
                  </button>
                  {expanded &&
                    g.alerts.map((a) => {
                      const text = condText(a, precisionOf(a.instrument));
                      return (
                        <div
                          key={a.id}
                          role="button"
                          tabIndex={0}
                          className="alerts-row is-child"
                          onClick={() => showSymbol(a.instrument)}
                          onKeyDown={onKey(() => showSymbol(a.instrument))}
                        >
                          <span className="alerts-row-cond" data-tip-overflow data-tip={text}>
                            {text}
                          </span>
                          {rowActions(a)}
                        </div>
                      );
                    })}
                </React.Fragment>
              );
            })}
          </div>

          {recent.length > 0 && (
            <div className={`alerts-foot ${logOpen ? 'open' : ''}`}>
              <div className="alerts-foot-head">
                <button type="button" className="alerts-fold" aria-expanded={logOpen} onClick={toggleLog}>
                  最近触发
                  <span className="alerts-group-count">{recent.length}</span>
                  {unread && <span className="alerts-unread is-inline" />}
                  <ChevronRight size={14} className="alerts-chev" />
                </button>
                {logOpen && (
                  <button type="button" className="alerts-clear" onClick={clearAlertHistory}>
                    清空
                  </button>
                )}
              </div>
              {logOpen && (
                <div className="alerts-log-list">
                  {recent.map((e) => {
                    const expired = e.id.startsWith('expired-');
                    return (
                      <div
                        key={e.id}
                        role="button"
                        tabIndex={0}
                        className="alerts-log"
                        onClick={() => showEntry(e)}
                        onKeyDown={onKey(() => showEntry(e))}
                      >
                        <span className="alerts-log-spark">
                          {e.spark && <AlertSparkline spark={e.spark} className="alerts-log-svg" />}
                        </span>
                        <span className="alerts-log-main">
                          <span className="alerts-log-sym">
                            <SymbolIcon instrument={e.instrument} size={16} />
                            <span className="alerts-row-name">{shortLabel(e.instrument)}</span>
                          </span>
                          <span className="alerts-log-cond" data-tip-overflow data-tip={e.title}>
                            {e.timeframe ? `${formatTimeframeShort(e.timeframe)} ${e.title}` : e.title}
                          </span>
                        </span>
                        <span className="alerts-log-side">
                          <span className="alerts-log-time">{expired ? '已过期' : shortTime(e.at, now)}</span>
                          {!isOn(e) && (
                            <button
                              type="button"
                              className="wl-icon-btn alerts-icon-btn"
                              aria-label="重新启用"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                reenableAlert(e);
                              }}
                            >
                              <RotateCcw size={13} />
                            </button>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
