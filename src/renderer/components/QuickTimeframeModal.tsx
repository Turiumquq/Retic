import React, { useEffect, useRef, useState } from 'react';
import {
  isBuiltinTimeframe,
  parseTimeframeInput,
} from '../../shared/timeframeUtils.js';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../store/useAppStore.js';
import { useBackdropDismiss } from '../utils/useDismiss.js';

interface QuickTimeframeModalProps {
  seed: string | null;
  onClose: () => void;
}

export const QuickTimeframeModal: React.FC<QuickTimeframeModalProps> = ({
  seed,
  onClose,
}) => {
  const backdropDismiss = useBackdropDismiss();
  const {
    slots,
    activeSlotId,
    settings,
    addCustomTimeframe,
    setSlotTimeframe,
    showToast,
  } = useAppStore(
    useShallow((s) => ({
      slots: s.slots,
      activeSlotId: s.activeSlotId,
      settings: s.settings,
      addCustomTimeframe: s.addCustomTimeframe,
      setSlotTimeframe: s.setSlotTimeframe,
      showToast: s.showToast,
    })),
  );

  const [rawInput, setRawInput] = useState(seed ?? '');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (seed === null) return;
    setRawInput(seed);
    const timer = setTimeout(() => {
      const el = inputRef.current;
      if (el) {
        el.focus();
        const len = el.value.length;
        el.setSelectionRange(len, len);
      }
    }, 10);
    return () => clearTimeout(timer);
  }, [seed]);

  if (seed === null) return null;

  const activeSlot = slots.find((s) => s.slotId === activeSlotId) ?? slots[0];
  const parsed = parseTimeframeInput(rawInput);
  const isBuiltin = parsed ? isBuiltinTimeframe(parsed.value) : false;
  const isSavedCustom = parsed
    ? (settings.customTimeframes ?? []).includes(parsed.value)
    : false;

  const statusText = !parsed
    ? null
    : isBuiltin
      ? '内置周期'
      : isSavedCustom
        ? '已保存'
        : '回车自动添加并切换';

  const commit = () => {
    if (!parsed) return;
    if (!isBuiltin) {
      const added = addCustomTimeframe(parsed.value);
      if (added) {
        showToast(
          `已添加并切换至 ${parsed.fullLabel} (${parsed.label})`,
          'success',
        );
      }
    }
    setSlotTimeframe(activeSlot.slotId, parsed.value);
    onClose();
  };

  return (
    <div className="modal-backdrop" {...backdropDismiss(onClose)}>
      <div
        className="modal-card quick-tf-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="quick-tf-header">
          <span>更改时间周期</span>
          <span className="kbd-hint">Esc</span>
        </div>

        <input
          ref={inputRef}
          type="text"
          className="quick-tf-input mono"
          value={rawInput}
          onChange={(e) => setRawInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            }
          }}
          placeholder="如 15、2h、3D、2W、3M"
          aria-label="快速输入时间周期"
        />

        {parsed ? (
          <button
            type="button"
            className="quick-tf-preview"
            onClick={commit}
          >
            <div className="quick-tf-preview-main">
              <span className="quick-tf-preview-name">{parsed.fullLabel}</span>
              <span className="tf-menu-code mono">{parsed.label}</span>
            </div>
            <div className="quick-tf-preview-meta">
              <span className="quick-tf-badge">{statusText}</span>
            </div>
          </button>
        ) : (
          <div className="quick-tf-hint">
            m = 分钟，M = 月
          </div>
        )}
      </div>
    </div>
  );
};
