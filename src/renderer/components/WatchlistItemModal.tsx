import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { Instrument, WatchlistItemMeta } from '../../shared/types.js';
import { useBackdropDismiss } from '../utils/useDismiss.js';
import { SelectBox } from './SelectBox.js';

interface WatchlistItemModalProps {
  instrument: Instrument | null;
  meta?: WatchlistItemMeta;
  onClose: () => void;
  onSave: (patch: Partial<WatchlistItemMeta>) => void;
}

/** SelectBox values must be defined; -1 stands for "auto" (no override). */
const AUTO_PRECISION = -1;

const PRECISION_OPTIONS: Array<{ label: string; value: number }> = [
  { label: '自动', value: AUTO_PRECISION },
  { label: '0', value: 0 },
  { label: '1', value: 1 },
  { label: '2', value: 2 },
  { label: '3', value: 3 },
  { label: '4', value: 4 },
  { label: '5', value: 5 },
  { label: '6', value: 6 },
];

export const WatchlistItemModal: React.FC<WatchlistItemModalProps> = ({
  instrument,
  meta,
  onClose,
  onSave,
}) => {
  const backdropDismiss = useBackdropDismiss();
  const [precision, setPrecision] = useState<number | undefined>(undefined);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!instrument) return;
    setPrecision(meta?.customPrecision);
    setNote(meta?.note ?? '');
  }, [instrument?.id, meta?.customPrecision, meta?.note]);

  // An open SelectBox handles its own Esc on `document` and stops it there.
  useEffect(() => {
    if (!instrument) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [instrument, onClose]);

  if (!instrument) return null;

  const handleSave = () => {
    onSave({
      customPrecision: precision,
      note: note.trim() || undefined,
    });
    onClose();
  };

  return (
    <div className="modal-backdrop" {...backdropDismiss(onClose)}>
      <div
        className="modal-card"
        style={{ width: 420, maxWidth: '92vw' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span>
            品种设置 — {instrument.name}{' '}
            <span className="mono" style={{ fontSize: 'var(--ui-font-sm)', color: 'var(--text-muted)' }}>
              {instrument.symbol}
            </span>
          </span>
          <button className="tb-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <div style={{ fontSize: 'var(--ui-font-sm)', color: 'var(--text-secondary)', marginBottom: 6 }}>
              价格小数位数
            </div>
            <SelectBox
              className="wl-precision-select"
              mono
              options={PRECISION_OPTIONS}
              value={precision ?? AUTO_PRECISION}
              onChange={(v) => setPrecision(v === AUTO_PRECISION ? undefined : v)}
              ariaLabel="价格小数位数"
            />
          </div>

          <div>
            <div style={{ fontSize: 'var(--ui-font-sm)', color: 'var(--text-secondary)', marginBottom: 6 }}>
              盯盘备注
            </div>
            <textarea
              rows={3}
              maxLength={80}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="备注"
              style={{ width: '100%', padding: '7px 9px', fontSize: 'var(--ui-font-size)', resize: 'none' }}
            />
          </div>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="pill-btn"
            onClick={() => {
              onSave({ customPrecision: undefined, note: undefined });
              onClose();
            }}
          >
            恢复默认
          </button>
          <div className="modal-footer-actions">
            <button type="button" className="pill-btn" onClick={onClose}>
              取消
            </button>
            <button type="button" className="tb-btn tb-btn-primary" onClick={handleSave}>
              保存
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
