import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Bold, GripVertical, Italic, Lock, Settings, Trash2, Unlock } from 'lucide-react';
import { ColorPickerButton } from './ColorPickerButton.js';
import { ExtendRightIcon, FillColorIcon, LineColorIcon, TextColorIcon } from './DrawingBarIcons.js';
import { lineWidthChoices, StrokeGlyph } from './StrokeGlyph.js';
import {
  DRAWING_TOOL_META,
  type DrawingConfig,
  type SelectedDrawingSnapshot,
} from '../engine/drawingConfig.js';
import {
  DRAWING_TEXT_SIZES,
  defaultDrawingTextColor,
  defaultDrawingTextSize,
  hasInlineTextEditor,
} from '../engine/overlays/textEditing.js';

interface DrawingFloatingBarProps {
  snapshot: SelectedDrawingSnapshot;
  /** "Lock all drawings" is on: one drawing cannot be unlocked from here. */
  allLocked: boolean;
  onPatchConfig: (patch: Partial<DrawingConfig>) => void;
  onToggleLock: () => void;
  onOpenSettings: () => void;
  onDelete: () => void;
}

// Where the user dragged the bar to, relative to the chart pane. null = default top-centre.
type BarPos = { x: number; y: number } | null;
const POS_KEY = 'antitrade.drawingBarPos';

function loadPos(): BarPos {
  try {
    const raw = window.localStorage.getItem(POS_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { x?: unknown; y?: unknown };
    return typeof v.x === 'number' && typeof v.y === 'number' ? { x: v.x, y: v.y } : null;
  } catch {
    return null;
  }
}

function savePos(pos: BarPos): void {
  try {
    if (pos) window.localStorage.setItem(POS_KEY, JSON.stringify(pos));
    else window.localStorage.removeItem(POS_KEY);
  } catch {
    // Storage unavailable: the position just won't persist.
  }
}

function clampPos(pos: { x: number; y: number }, bar: HTMLElement): { x: number; y: number } {
  const parent = bar.offsetParent as HTMLElement | null;
  if (!parent) return pos;
  const maxX = Math.max(0, parent.clientWidth - bar.offsetWidth);
  const maxY = Math.max(0, parent.clientHeight - bar.offsetHeight);
  return {
    x: Math.min(Math.max(pos.x, 0), maxX),
    y: Math.min(Math.max(pos.y, 0), maxY),
  };
}

export const DrawingFloatingBar: React.FC<DrawingFloatingBarProps> = ({
  snapshot,
  allLocked,
  onPatchConfig,
  onToggleLock,
  onOpenSettings,
  onDelete,
}) => {
  const [openMenu, setOpenMenu] = useState<'width' | 'style' | 'textSize' | null>(null);
  const [pos, setPos] = useState<BarPos>(loadPos);
  const barRef = useRef<HTMLDivElement | null>(null);

  // Keep a remembered position inside the pane (the pane may be smaller than when it was saved).
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!pos || !bar) return;
    const next = clampPos(pos, bar);
    if (next.x !== pos.x || next.y !== pos.y) setPos(next);
  }, [pos]);

  const onGripPointerDown = (e: React.PointerEvent<HTMLSpanElement>) => {
    const bar = barRef.current;
    const parent = bar?.offsetParent as HTMLElement | null;
    if (!bar || !parent || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setOpenMenu(null);
    const pr = parent.getBoundingClientRect();
    const br = bar.getBoundingClientRect();
    const dx = e.clientX - br.left;
    const dy = e.clientY - br.top;
    let last: { x: number; y: number } = {
      x: br.left - pr.left,
      y: br.top - pr.top,
    };
    const onMove = (ev: PointerEvent) => {
      last = clampPos({ x: ev.clientX - pr.left - dx, y: ev.clientY - pr.top - dy }, bar);
      setPos(last);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      savePos(last);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const resetPos = (e: React.MouseEvent) => {
    e.stopPropagation();
    setPos(null);
    savePos(null);
  };

  useEffect(() => {
    setOpenMenu(null);
  }, [snapshot.id]);

  useEffect(() => {
    if (!openMenu) return;
    const onOutside = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [openMenu]);

  const meta = DRAWING_TOOL_META[snapshot.name];
  const cfg = snapshot.extendData;
  const activeColor = cfg.color || '#5e8bff';
  const activeWidth = cfg.lineWidth ?? 1.5;
  const isDashed = cfg.lineStyle === 'dashed';
  const textColor = cfg.textColor || defaultDrawingTextColor(snapshot.name, cfg, activeColor);
  const hasTextSize = hasInlineTextEditor(snapshot.name);
  const textSize = cfg.textSize ?? defaultDrawingTextSize(snapshot.name, cfg);
  const iconSize = 18;

  const stopAll = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const toggleMenu = (menu: 'width' | 'style' | 'textSize') => setOpenMenu(openMenu === menu ? null : menu);

  return (
    <div
      ref={barRef}
      className={`drawing-floating-bar ${pos ? 'is-placed' : ''}`}
      style={pos ? { left: pos.x, top: pos.y } : undefined}
      onMouseDown={stopAll}
      onClick={stopAll}
      onDoubleClick={stopAll}
    >
      <span className="dfb-grip" onPointerDown={onGripPointerDown} onDoubleClick={resetPos}>
        <GripVertical size={16} />
      </span>

      {!meta?.textOnly && (
        <>
          <ColorPickerButton
            value={activeColor}
            fallback="#5e8bff"
            className="dfb-btn dfb-icon dfb-color-btn"
            ariaLabel={meta?.colorOnly ? '颜色' : '线条颜色'}
            onChange={(hex) => {
              setOpenMenu(null);
              onPatchConfig({ color: hex });
            }}
          >
            {meta?.colorOnly ? <FillColorIcon /> : <LineColorIcon />}
            <span className="dfb-color-bar" style={{ backgroundColor: activeColor }} />
          </ColorPickerButton>
        </>
      )}

      {meta?.supportsText && (
        <ColorPickerButton
          value={textColor}
          fallback={activeColor}
          className="dfb-btn dfb-icon dfb-color-btn"
          ariaLabel="文字颜色"
          onChange={(hex) => {
            setOpenMenu(null);
            onPatchConfig({ textColor: hex });
          }}
        >
          <TextColorIcon />
          <span className="dfb-color-bar" style={{ backgroundColor: textColor }} />
        </ColorPickerButton>
      )}

      {hasTextSize && (
        <div className="dfb-anchor">
          <button
            type="button"
            className={`dfb-btn ${openMenu === 'textSize' ? 'open' : ''}`}
            aria-label="字号"
            aria-haspopup="listbox"
            aria-expanded={openMenu === 'textSize'}
            onClick={() => toggleMenu('textSize')}
          >
            <span className="mono">{textSize}px</span>
          </button>

          {openMenu === 'textSize' && (
            <div className="dfb-popover dfb-menu" role="listbox" aria-label="字号">
              {DRAWING_TEXT_SIZES.map((s) => (
                <button
                  key={s}
                  type="button"
                  role="option"
                  aria-selected={textSize === s}
                  className={`dfb-menu-opt ${textSize === s ? 'active' : ''}`}
                  onClick={() => {
                    onPatchConfig({ textSize: s });
                    setOpenMenu(null);
                  }}
                >
                  <span className="mono">{s}px</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {hasTextSize && (
        <>
          <button
            type="button"
            className={`dfb-btn dfb-icon ${cfg.textBold ? 'active' : ''}`}
            aria-label="加粗"
            aria-pressed={Boolean(cfg.textBold)}
            onClick={() => onPatchConfig({ textBold: cfg.textBold ? undefined : true })}
          >
            <Bold size={iconSize} />
          </button>
          <button
            type="button"
            className={`dfb-btn dfb-icon ${cfg.textItalic ? 'active' : ''}`}
            aria-label="斜体"
            aria-pressed={Boolean(cfg.textItalic)}
            onClick={() => onPatchConfig({ textItalic: cfg.textItalic ? undefined : true })}
          >
            <Italic size={iconSize} />
          </button>
        </>
      )}

      {!meta?.textOnly && !meta?.colorOnly && (
        <>
          <div className="dfb-anchor">
            <button
              type="button"
              className={`dfb-btn ${openMenu === 'width' ? 'open' : ''}`}
              aria-label="线宽"
              aria-haspopup="listbox"
              aria-expanded={openMenu === 'width'}
              onClick={() => toggleMenu('width')}
            >
              <StrokeGlyph width={activeWidth} length={20} />
              <span className="mono">{activeWidth}px</span>
            </button>

            {openMenu === 'width' && (
              <div className="dfb-popover dfb-menu" role="listbox" aria-label="线宽">
                {lineWidthChoices(activeWidth).map((w) => (
                  <button
                    key={w}
                    type="button"
                    role="option"
                    aria-selected={activeWidth === w}
                    className={`dfb-menu-opt ${activeWidth === w ? 'active' : ''}`}
                    onClick={() => {
                      onPatchConfig({ lineWidth: w });
                      setOpenMenu(null);
                    }}
                  >
                    <StrokeGlyph width={w} length={32} />
                    <span className="mono">{w}px</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="dfb-anchor">
            <button
              type="button"
              className={`dfb-btn dfb-icon ${openMenu === 'style' ? 'open' : ''}`}
              aria-label="线型"
              aria-haspopup="listbox"
              aria-expanded={openMenu === 'style'}
              onClick={() => toggleMenu('style')}
            >
              <StrokeGlyph width={2} dashed={isDashed} length={22} />
            </button>

            {openMenu === 'style' && (
              <div className="dfb-popover dfb-menu" role="listbox" aria-label="线型">
                {([false, true] as const).map((dashed) => (
                  <button
                    key={String(dashed)}
                    type="button"
                    role="option"
                    aria-selected={isDashed === dashed}
                    className={`dfb-menu-opt ${isDashed === dashed ? 'active' : ''}`}
                    onClick={() => {
                      onPatchConfig({ lineStyle: dashed ? 'dashed' : 'solid' });
                      setOpenMenu(null);
                    }}
                  >
                    <StrokeGlyph width={2} dashed={dashed} length={32} />
                    <span>{dashed ? '虚线' : '实线'}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {meta?.supportsExtend && (
        <button
          type="button"
          className={`dfb-btn dfb-icon ${cfg.extendRight ? 'active' : ''}`}
          onClick={() => onPatchConfig({ extendRight: !cfg.extendRight })}
          aria-label="向右延长"
          aria-pressed={Boolean(cfg.extendRight)}
          data-tip="向右延长"
        >
          <ExtendRightIcon />
        </button>
      )}

      <div className="dfb-sep" />

      <button type="button" className="dfb-btn dfb-icon" onClick={onOpenSettings} aria-label="设置">
        <Settings size={iconSize} />
      </button>

      <button
        type="button"
        className={`dfb-btn dfb-icon ${snapshot.lock ? 'active' : ''}`}
        onClick={onToggleLock}
        disabled={allLocked && snapshot.lock}
        aria-label={snapshot.lock ? '解锁' : '锁定'}
        aria-pressed={snapshot.lock}
      >
        {snapshot.lock ? <Lock size={iconSize} /> : <Unlock size={iconSize} />}
      </button>

      <button
        type="button"
        className="dfb-btn dfb-icon danger"
        onClick={onDelete}
        disabled={snapshot.lock}
        aria-label="删除"
      >
        <Trash2 size={iconSize} />
      </button>
    </div>
  );
};
