import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';
import { useDismiss } from '../utils/useDismiss.js';

export interface SelectOption<T extends string | number> {
  value: T;
  label: string;
  /** Color dot drawn before the label (e.g. accent presets). */
  swatch?: string;
}

interface Props<T extends string | number> {
  options: ReadonlyArray<SelectOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  className?: string;
  mono?: boolean;
}

const MENU_GAP = 4;

const Swatch: React.FC<{ color: string }> = ({ color }) => (
  <span className="select-box-swatch" style={{ background: color }} aria-hidden="true" />
);
const MENU_MAX_HEIGHT = 240;

/**
 * Collapsed single-choice picker: current value + chevron, options in a popover.
 * The popover is portalled and fixed-positioned so scroll containers (settings
 * pages, menus) never clip it; it opens upward when there is no room below.
 */
export function SelectBox<T extends string | number>({
  options,
  value,
  onChange,
  ariaLabel,
  className,
  mono = false,
}: Props<T>) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number } | null>(
    null,
  );
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  useDismiss(open, anchorRef, () => setOpen(false));
  const current = options.find((o) => o.value === value);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = btnRef.current?.getBoundingClientRect();
      if (!r) return;
      const need = Math.min(MENU_MAX_HEIGHT, options.length * 30 + 10);
      const below = window.innerHeight - r.bottom - MENU_GAP;
      setPos(
        below >= need || below >= r.top
          ? { left: r.left, width: r.width, top: r.bottom + MENU_GAP }
          : { left: r.left, width: r.width, bottom: window.innerHeight - r.top + MENU_GAP },
      );
    };
    place();
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && (e.target as Element).closest?.('.select-box-menu')) return;
      setOpen(false);
    };
    // Esc closes only this popover, not the dialog or menu that hosts it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open, options.length]);

  return (
    <div className={`select-box ${className ?? ''}`} ref={anchorRef}>
      <button
        ref={btnRef}
        type="button"
        className={`select-box-btn ${mono ? 'mono' : ''} ${open ? 'open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          const i = options.findIndex((o) => o.value === value);
          const next = options[(i + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length];
          if (next) onChange(next.value);
        }}
      >
        <span className="select-box-value">
          {current?.swatch && <Swatch color={current.swatch} />}
          {current?.label ?? ''}
        </span>
        <ChevronDown size={13} className="select-box-chevron" aria-hidden="true" />
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            className="dropdown-menu select-box-menu"
            role="listbox"
            data-popover-layer=""
            style={{
              position: 'fixed',
              left: pos.left,
              minWidth: pos.width,
              top: pos.top ?? 'auto',
              bottom: pos.bottom ?? 'auto',
            }}
          >
            {options.map((o) => (
              <button
                key={String(o.value)}
                type="button"
                role="option"
                aria-selected={o.value === value}
                className={`dropdown-item ${mono ? 'mono' : ''} ${o.value === value ? 'active' : ''}`}
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
              >
                <span className="select-box-option">
                  {o.swatch && <Swatch color={o.swatch} />}
                  {o.label}
                </span>
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
