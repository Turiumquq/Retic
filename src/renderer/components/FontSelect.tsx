import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';
import { useDismiss } from '../utils/useDismiss.js';
import { fontDisplayName, loadLocalFontFamilies } from '../utils/localFonts.js';

interface FontSelectProps {
  /** Installed family name; '' is the chart's own font. */
  value: string;
  /** Label for a saved value that is not a family name (older preset keys). */
  valueLabel?: string;
  onChange: (family: string) => void;
}

const MENU_WIDTH = 248;
const MENU_HEIGHT = 320;
const GAP = 4;

/** Font picker over the installed fonts: search field on top, each font shown in itself. */
export const FontSelect: React.FC<FontSelectProps> = ({ value, valueLabel, onChange }) => {
  const [open, setOpen] = useState(false);
  const [families, setFamilies] = useState<string[] | null>(null);
  const [query, setQuery] = useState('');
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, anchorRef, close);

  // Reading the system list takes a moment the first time: start when the picker shows up.
  useEffect(() => {
    if (families) return;
    let alive = true;
    void loadLocalFontFamilies().then((list) => {
      if (alive) setFamilies(list);
    });
    return () => {
      alive = false;
    };
  }, [families]);

  useLayoutEffect(() => {
    if (!open) return;
    setQuery('');
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.min(r.left, window.innerWidth - MENU_WIDTH - 8);
    const below = window.innerHeight - r.bottom - GAP;
    setPos({ left, top: below >= MENU_HEIGHT ? r.bottom + GAP : Math.max(8, r.top - GAP - MENU_HEIGHT) });
  }, [open]);

  // Bring the current font into view once the list is there.
  useLayoutEffect(() => {
    if (!open || !families) return;
    listRef.current?.querySelector('.active')?.scrollIntoView({ block: 'center' });
  }, [open, families]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!families) return [];
    if (!q) return families;
    return families.filter(
      (f) => f.toLowerCase().includes(q) || fontDisplayName(f).toLowerCase().includes(q),
    );
  }, [families, query]);

  const pick = (family: string) => {
    onChange(family);
    setOpen(false);
  };

  const label = value ? valueLabel ?? fontDisplayName(value) : '默认';

  return (
    <div className="select-box font-select" ref={anchorRef}>
      <button
        ref={btnRef}
        type="button"
        className={`select-box-btn ${open ? 'open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="字体"
        onClick={() => setOpen(!open)}
      >
        <span className="select-box-value">{label}</span>
        <ChevronDown size={13} className="select-box-chevron" aria-hidden="true" />
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            className="dropdown-menu font-select-menu"
            data-popover-layer=""
            style={{ position: 'fixed', left: pos.left, top: pos.top, width: MENU_WIDTH, height: MENU_HEIGHT }}
          >
            <label className="font-select-search">
              <Search size={14} aria-hidden="true" />
              <input
                autoFocus
                value={query}
                placeholder="搜索字体"
                aria-label="搜索字体"
                spellCheck={false}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && shown[0]) pick(shown[0]);
                }}
              />
            </label>
            <div className="font-select-list" role="listbox" aria-label="字体" ref={listRef}>
              {!query && (
                <FontOption family="" label="默认" active={!value} onPick={pick} />
              )}
              {shown.map((f) => (
                <FontOption key={f} family={f} label={fontDisplayName(f)} active={f === value} onPick={pick} />
              ))}
              {!families && <div className="font-select-empty">加载中</div>}
              {families && shown.length === 0 && <div className="font-select-empty">无匹配字体</div>}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};

const FontOption: React.FC<{
  family: string;
  label: string;
  active: boolean;
  onPick: (family: string) => void;
}> = ({ family, label, active, onPick }) => (
  <button
    type="button"
    role="option"
    aria-selected={active}
    className={`dropdown-item ${active ? 'active' : ''}`}
    style={family ? { fontFamily: `"${family}"` } : undefined}
    onClick={() => onPick(family)}
  >
    <span className="font-select-name">{label}</span>
    {active && <Check size={14} aria-hidden="true" />}
  </button>
);
