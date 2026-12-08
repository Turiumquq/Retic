import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { formatCssColor, parseCssColor } from '../utils/themeLab.js';
import { useDismiss } from '../utils/useDismiss.js';

/** Grays on top, then hue columns from light (top) to dark (bottom). */
export const COLOR_PICKER_PALETTE: string[][] = [
  ['#ffffff', '#d1d4dc', '#b2b5be', '#9598a1', '#787b86', '#5d606b', '#434651', '#2a2e39', '#131722', '#000000'],
  ['#fccbcd', '#ffe0b2', '#fff9c4', '#c8e6c9', '#b2dfdb', '#b2ebf2', '#bbd9fb', '#c5cae9', '#e1bee7', '#f8bbd0'],
  ['#faa1a4', '#ffcc80', '#fff59d', '#a5d6a7', '#80cbc4', '#80deea', '#90bff9', '#9fa8da', '#ce93d8', '#f48fb1'],
  ['#f77c80', '#ffb74d', '#fff176', '#81c784', '#4db6ac', '#4dd0e1', '#5b9cf6', '#7986cb', '#ba68c8', '#f06292'],
  ['#f23645', '#ff9800', '#ffeb3b', '#4caf50', '#089981', '#00bcd4', '#2962ff', '#3f51b5', '#9c27b0', '#e91e63'],
  ['#b22833', '#f57c00', '#fbc02d', '#388e3c', '#056656', '#0097a7', '#1e53e5', '#303f9f', '#7b1fa2', '#c2185b'],
  ['#801922', '#e65100', '#f57f17', '#1b5e20', '#00332a', '#006064', '#0c3299', '#1a237e', '#4a148c', '#880e4f'],
];

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const HEX_INPUT_RE = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const POPOVER_WIDTH = 236;

interface ColorPickerButtonProps {
  /** Any CSS color (hex / hex8 / rgb / rgba). */
  value: string;
  onChange: (color: string) => void;
  /** Keep the current opacity when a new hue is picked; output becomes rgba when alpha < 1. */
  supportsAlpha?: boolean;
  className?: string;
  ariaLabel?: string;
  fallback?: string;
  /** Custom trigger content; without it the button itself is filled with the color. */
  children?: ReactNode;
}

/**
 * Preset-first color picker: a palette grid, plus a hex field and the system
 * picker for anything outside the palette.
 */
export function ColorPickerButton({
  value,
  onChange,
  supportsAlpha = false,
  className = 'ind-color-swatch-btn',
  ariaLabel = '颜色',
  fallback = '#2962ff',
  children,
}: ColorPickerButtonProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const nativeRef = useRef<HTMLInputElement>(null);

  const parsed = parseCssColor(value || '');
  const hex = HEX_RE.test(parsed.hex) ? parsed.hex.toLowerCase() : fallback.toLowerCase();
  const alpha = supportsAlpha ? parsed.alpha : 1;
  const emit = (nextHex: string) => onChange(formatCssColor(nextHex.toLowerCase(), alpha));

  const [draft, setDraft] = useState(hex.toUpperCase());
  useEffect(() => setDraft(hex.toUpperCase()), [hex, open]);

  // The popover is portaled to <body> so modals with overflow:hidden can't clip it;
  // treat both the button and the popover as "inside" for outside-click dismissal.
  const containerRef = useRef<HTMLElement | null>(null);
  containerRef.current = {
    contains: (node: Node) =>
      Boolean(anchorRef.current?.contains(node) || popoverRef.current?.contains(node)),
  } as HTMLElement;
  useDismiss(open, containerRef, () => setOpen(false));

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const btn = buttonRef.current;
      if (!btn) return;
      const r = btn.getBoundingClientRect();
      const popH = popoverRef.current?.offsetHeight ?? 260;
      const left = Math.max(8, Math.min(r.left, window.innerWidth - POPOVER_WIDTH - 8));
      const below = r.bottom + 6;
      const top = below + popH > window.innerHeight - 8 ? Math.max(8, r.top - popH - 6) : below;
      setPos({ left, top });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  const pick = (next: string) => {
    emit(next);
    setOpen(false);
  };

  const commitDraft = () => {
    const m = draft.trim().match(HEX_INPUT_RE);
    if (!m) {
      setDraft(hex.toUpperCase());
      return;
    }
    const body = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
    const next = `#${body.toLowerCase()}`;
    if (next !== hex) emit(next);
    setDraft(next.toUpperCase());
  };

  return (
    <div ref={anchorRef} style={{ display: 'inline-flex', flexShrink: 0 }}>
      <button
        ref={buttonRef}
        type="button"
        className={`${className}${open ? ' is-open' : ''}`}
        style={children ? undefined : { backgroundColor: value || hex }}
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {children}
      </button>
      {open &&
        createPortal(
          <div
            ref={popoverRef}
            className="color-picker-popover"
            data-popover-layer=""
            style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, width: POPOVER_WIDTH }}
          >
            <div className="color-picker-grid">
              {COLOR_PICKER_PALETTE.flat().map((cell) => (
                <button
                  key={cell}
                  type="button"
                  aria-label={cell}
                  className={`color-picker-cell ${hex === cell ? 'active' : ''}`}
                  style={{ backgroundColor: cell }}
                  onClick={() => pick(cell)}
                />
              ))}
            </div>
            <div className="color-picker-footer">
              <button
                type="button"
                className="color-picker-custom"
                onClick={() => nativeRef.current?.click()}
              >
                <span className="color-picker-custom-chip" style={{ backgroundColor: hex }} />
                自定义
              </button>
              <input
                type="text"
                className="color-picker-hex mono"
                value={draft}
                maxLength={7}
                spellCheck={false}
                aria-label="色值"
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commitDraft}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitDraft();
                  }
                }}
              />
              <input
                ref={nativeRef}
                type="color"
                className="color-picker-native"
                value={hex}
                onChange={(e) => emit(e.target.value)}
                tabIndex={-1}
              />
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
