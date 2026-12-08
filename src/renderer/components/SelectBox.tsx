import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { useDismiss } from '../utils/useDismiss.js';

export interface SelectOption<T extends string | number> {
  value: T;
  label: string;
  /** Color dot drawn before the label (e.g. accent presets). */
  swatch?: string;
  /** Diagram of the option itself (e.g. a trigger shape), drawn before the label. */
  icon?: React.ReactNode;
}

interface Props<T extends string | number> {
  options: ReadonlyArray<SelectOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  className?: string;
  mono?: boolean;
  /** 'inline': borderless text + chevron, for secondary option rows. */
  variant?: 'box' | 'inline';
  /** Size the button to its longest option instead of its container. */
  fit?: boolean;
}

const MENU_GAP = 4;

const Swatch: React.FC<{ color: string }> = ({ color }) => (
  <span className="select-box-swatch" style={{ background: color }} aria-hidden="true" />
);
const MENU_MAX_HEIGHT = 240;

type PopoverPos = { left: number; width: number; top?: number; bottom?: number };

/** Places the portalled menu under (or above) the button and closes it on scroll / Esc. */
function usePopover(
  open: boolean,
  close: () => void,
  btnRef: React.RefObject<HTMLButtonElement | null>,
  count: number,
): PopoverPos | null {
  const [pos, setPos] = useState<PopoverPos | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = btnRef.current?.getBoundingClientRect();
      if (!r) return;
      const need = Math.min(MENU_MAX_HEIGHT, count * 30 + 10);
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
      close();
    };
    // Esc closes only this popover, not the dialog or menu that hosts it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
    };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open, count, close, btnRef]);
  return pos;
}

function menuStyle(pos: PopoverPos): React.CSSProperties {
  return {
    position: 'fixed',
    left: pos.left,
    minWidth: pos.width,
    top: pos.top ?? 'auto',
    bottom: pos.bottom ?? 'auto',
  };
}

const OptionContent: React.FC<{ o: SelectOption<string | number> }> = ({ o }) => (
  <>
    {o.swatch && <Swatch color={o.swatch} />}
    {o.icon && <span className="select-box-icon">{o.icon}</span>}
    {o.label}
  </>
);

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
  variant = 'box',
  fit = false,
}: Props<T>) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, anchorRef, close);
  const pos = usePopover(open, close, btnRef, options.length);
  const current = options.find((o) => o.value === value);

  return (
    <div className={`select-box ${fit ? 'is-fit' : ''} ${className ?? ''}`} ref={anchorRef}>
      <button
        ref={btnRef}
        type="button"
        className={`select-box-btn ${variant === 'inline' ? 'inline' : ''} ${mono ? 'mono' : ''} ${open ? 'open' : ''}`}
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
        {fit ? (
          // Every option sits in one grid cell; only the current one is visible,
          // so the button is exactly as wide as the longest option.
          <span className="select-box-value select-box-fit">
            {options.map((o) => (
              <span key={String(o.value)} aria-hidden={o !== current || undefined}>
                <OptionContent o={o} />
              </span>
            ))}
          </span>
        ) : (
          <span className="select-box-value">
            {current && <OptionContent o={current} />}
          </span>
        )}
        <ChevronDown size={13} className="select-box-chevron" aria-hidden="true" />
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            className="dropdown-menu select-box-menu"
            role="listbox"
            data-popover-layer=""
            style={menuStyle(pos)}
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
                  <OptionContent o={o} />
                </span>
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}

interface MultiProps<T extends string> {
  options: ReadonlyArray<SelectOption<T>>;
  selected: ReadonlyArray<T>;
  onToggle: (value: T) => void;
  ariaLabel?: string;
  className?: string;
  variant?: 'box' | 'inline';
  /** Shown when nothing is selected. */
  emptyLabel?: string;
}

/** Collapsed multi-choice picker: the menu stays open while options are toggled. */
export function MultiSelectBox<T extends string>({
  options,
  selected,
  onToggle,
  ariaLabel,
  className,
  variant = 'box',
  emptyLabel = '无',
}: MultiProps<T>) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, anchorRef, close);
  const pos = usePopover(open, close, btnRef, options.length);
  const summary = options
    .filter((o) => selected.includes(o.value))
    .map((o) => o.label)
    .join('、');

  return (
    <div className={`select-box ${className ?? ''}`} ref={anchorRef}>
      <button
        ref={btnRef}
        type="button"
        className={`select-box-btn ${variant === 'inline' ? 'inline' : ''} ${open ? 'open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen(!open)}
      >
        <span className="select-box-value">{summary || emptyLabel}</span>
        <ChevronDown size={13} className="select-box-chevron" aria-hidden="true" />
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            className="dropdown-menu select-box-menu"
            role="listbox"
            aria-multiselectable="true"
            data-popover-layer=""
            style={menuStyle(pos)}
          >
            {options.map((o) => {
              const on = selected.includes(o.value);
              return (
                <button
                  key={o.value}
                  type="button"
                  role="option"
                  aria-selected={on}
                  className="dropdown-item select-box-check-item"
                  onClick={() => onToggle(o.value)}
                >
                  <span className="select-box-check" aria-hidden="true">
                    {on && <Check size={13} />}
                  </span>
                  <span className="select-box-option">
                    <OptionContent o={o} />
                  </span>
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}
