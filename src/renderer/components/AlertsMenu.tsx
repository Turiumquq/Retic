import React, { useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Trash2 } from 'lucide-react';
import type { Instrument } from '../../shared/types.js';
import { useAppStore } from '../store/useAppStore.js';
import { getEffectivePrecision } from '../utils/watchlistUtils.js';
import { useDismiss } from '../utils/useDismiss.js';

interface Props {
  instrument: Instrument;
}

/** Toolbar 警报 button: add a price alert for the current symbol, list and remove alerts. */
export const AlertsMenu: React.FC<Props> = ({ instrument }) => {
  const { alerts, quotes, watchlistMeta, addAlert, removeAlert, clearTriggeredAlerts } =
    useAppStore(
      useShallow((s) => ({
        alerts: s.alerts,
        quotes: s.quotes,
        watchlistMeta: s.watchlistMeta,
        addAlert: s.addAlert,
        removeAlert: s.removeAlert,
        clearTriggeredAlerts: s.clearTriggeredAlerts,
      })),
    );
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const anchorRef = useRef<HTMLDivElement | null>(null);
  useDismiss(open, anchorRef, () => setOpen(false));

  const precision = getEffectivePrecision(instrument, watchlistMeta[instrument.id]);
  const currentPrice = quotes[instrument.id]?.price;
  const hasTriggered = alerts.some((a) => a.triggeredAt);
  // Current symbol first, then by creation time.
  const sorted = [...alerts].sort((a, b) => {
    const ac = a.instrument.id === instrument.id ? 0 : 1;
    const bc = b.instrument.id === instrument.id ? 0 : 1;
    if (ac !== bc) return ac - bc;
    if (Boolean(a.triggeredAt) !== Boolean(b.triggeredAt)) return a.triggeredAt ? 1 : -1;
    return a.createdAt - b.createdAt;
  });

  const toggle = () => {
    if (!open) {
      setDraft(
        currentPrice !== undefined && Number.isFinite(currentPrice)
          ? currentPrice.toFixed(precision)
          : '',
      );
      setError(null);
    }
    setOpen(!open);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const price = Number(draft.trim());
    if (!Number.isFinite(price) || price <= 0) {
      setError('请输入有效价格');
      return;
    }
    setError(null);
    addAlert(instrument, price);
  };

  return (
    <div className="dropdown-anchor" ref={anchorRef}>
      <button
        type="button"
        className={`tb-btn tb-btn-soft ${open ? 'active' : ''}`}
        onClick={toggle}
      >
        警报
      </button>

      {open && (
        <div className="dropdown-menu alerts-menu">
          <form className="alerts-form" onSubmit={submit}>
            <span className="alerts-form-name" data-tip-overflow data-tip={instrument.name}>
              {instrument.name}
            </span>
            <input
              type="number"
              step="any"
              className="alerts-form-input mono"
              value={draft}
              autoFocus
              onChange={(e) => {
                setDraft(e.target.value);
                if (error) setError(null);
              }}
              aria-label="警报价格"
            />
            <button type="submit" className="tb-btn tb-btn-primary alerts-form-submit">
              添加
            </button>
          </form>
          {error && <div className="tf-custom-error">{error}</div>}

          <div className="alerts-list">
            {sorted.length === 0 && <div className="alerts-empty">暂无警报</div>}
            {sorted.map((a) => {
              const p = getEffectivePrecision(a.instrument, watchlistMeta[a.instrument.id]);
              return (
                <div
                  key={a.id}
                  className={`alerts-row ${a.triggeredAt ? 'is-triggered' : ''}`}
                >
                  <span className="alerts-row-name" data-tip-overflow data-tip={a.instrument.name}>
                    {a.instrument.name}
                  </span>
                  <span className="alerts-row-cond mono">
                    {a.direction === 'up' ? '≥' : '≤'} {a.price.toFixed(p)}
                  </span>
                  {a.triggeredAt && <span className="alerts-row-state">已触发</span>}
                  <button
                    type="button"
                    className="wl-icon-btn tf-menu-del-btn alerts-row-del"
                    aria-label="删除警报"
                    onClick={() => removeAlert(a.id)}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              );
            })}
          </div>

          {hasTriggered && (
            <button type="button" className="alerts-clear" onClick={clearTriggeredAlerts}>
              清除已触发
            </button>
          )}
        </div>
      )}
    </div>
  );
};
