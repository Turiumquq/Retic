import React, { useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Trash2 } from 'lucide-react';
import type { Instrument } from '../../shared/types.js';
import { alertStatus, describeAlert, isAlertLive } from '../../shared/alertEngine.js';
import { useAppStore } from '../store/useAppStore.js';
import { getEffectivePrecision } from '../utils/watchlistUtils.js';
import { useDismiss } from '../utils/useDismiss.js';
import { AlertIcon } from './ToolbarIcons.js';

interface Props {
  instrument: Instrument;
}

/** Toolbar 警报: alert list. Creating and editing happen in AlertEditorModal. */
export const AlertsMenu: React.FC<Props> = ({ instrument }) => {
  const { alerts, watchlistMeta, removeAlert, clearTriggeredAlerts, openAlertEditor } = useAppStore(
    useShallow((s) => ({
      alerts: s.alerts,
      watchlistMeta: s.watchlistMeta,
      removeAlert: s.removeAlert,
      clearTriggeredAlerts: s.clearTriggeredAlerts,
      openAlertEditor: s.openAlertEditor,
    })),
  );
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement | null>(null);
  useDismiss(open, anchorRef, () => setOpen(false));

  const precisionOf = (inst: Instrument) => getEffectivePrecision(inst, watchlistMeta[inst.id]);
  const sorted = [...alerts].sort((a, b) => {
    const ac = a.instrument.id === instrument.id ? 0 : 1;
    const bc = b.instrument.id === instrument.id ? 0 : 1;
    if (ac !== bc) return ac - bc;
    const al = isAlertLive(a);
    if (al !== isAlertLive(b)) return al ? -1 : 1;
    return a.createdAt - b.createdAt;
  });
  const hasFinished = alerts.some((a) => !isAlertLive(a));

  const edit = (alertId: string) => {
    setOpen(false);
    openAlertEditor({ alertId });
  };

  return (
    <div className="dropdown-anchor" ref={anchorRef}>
      <button
        type="button"
        className={`tb-btn tb-btn-soft ${open ? 'active' : ''}`}
        onClick={() => setOpen(!open)}
      >
        <AlertIcon />
        警报
      </button>

      {open && (
        <div className="dropdown-menu alerts-menu">
          <div className="alerts-head">
            <span className="alerts-head-name" data-tip-overflow data-tip={instrument.name}>
              {instrument.name}
            </span>
            <button
              type="button"
              className="tb-btn tb-btn-soft"
              onClick={() => {
                setOpen(false);
                openAlertEditor({ instrument });
              }}
            >
              添加
            </button>
          </div>
          <div className="alerts-list">
            {sorted.length === 0 && <div className="alerts-empty">暂无警报</div>}
            {sorted.map((a) => {
              const status = alertStatus(a);
              const live = status === 'live';
              return (
                <div
                  key={a.id}
                  role="button"
                  tabIndex={0}
                  className={`alerts-row ${live ? '' : 'is-triggered'}`}
                  onClick={() => edit(a.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') edit(a.id);
                  }}
                >
                  <span className="alerts-row-name" data-tip-overflow data-tip={a.instrument.name}>
                    {a.instrument.name}
                  </span>
                  <span className="alerts-row-cond mono">
                    {a.message ?? describeAlert(a, precisionOf(a.instrument))}
                  </span>
                  {!live && <span className="alerts-row-state">{status === 'expired' ? '已过期' : '已触发'}</span>}
                  {live && a.frequency === 'every' && <span className="alerts-row-state">重复</span>}
                  <button
                    type="button"
                    className="wl-icon-btn tf-menu-del-btn alerts-row-del"
                    aria-label="删除警报"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeAlert(a.id);
                    }}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              );
            })}
          </div>
          {hasFinished && (
            <button type="button" className="alerts-clear" onClick={clearTriggeredAlerts}>
              清除已结束
            </button>
          )}
        </div>
      )}
    </div>
  );
};
