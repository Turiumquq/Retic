import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GripVertical, Lock, Trash2, Unlock } from 'lucide-react';
import {
  DRAWING_COLOR_PRESETS,
  DRAWING_TOOL_META,
  type DrawingConfig,
  type SelectedDrawingSnapshot,
} from '../engine/drawingConfig.js';

interface DrawingFloatingBarProps {
  snapshot: SelectedDrawingSnapshot;
  onPatchConfig: (patch: Partial<DrawingConfig>) => void;
  onToggleLock: () => void;
  onOpenSettings: () => void;
  onDelete: () => void;
}

const LINE_WIDTH_OPTIONS = [1, 1.5, 2, 3];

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
  return { x: Math.min(Math.max(pos.x, 0), maxX), y: Math.min(Math.max(pos.y, 0), maxY) };
}

export const DrawingFloatingBar: React.FC<DrawingFloatingBarProps> = ({
  snapshot,
  onPatchConfig,
  onToggleLock,
  onOpenSettings,
  onDelete,
}) => {
  const [openMenu, setOpenMenu] = useState<'color' | 'width' | null>(null);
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
    let last: { x: number; y: number } = { x: br.left - pr.left, y: br.top - pr.top };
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

  const stopAll = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  return (
    <div
      ref={barRef}
      className={`drawing-floating-bar ${pos ? 'is-placed' : ''}`}
      style={pos ? { left: pos.x, top: pos.y } : undefined}
      onMouseDown={stopAll}
      onClick={stopAll}
      onDoubleClick={stopAll}
    >
      <span
        className="dfb-grip"
        onPointerDown={onGripPointerDown}
        onDoubleClick={resetPos}
      >
        <GripVertical size={13} />
      </span>
      {/* Color swatch + popover */}
      <div style={{ position: 'relative' }}>
        <button
          className={`dfb-btn ${openMenu === 'color' ? 'active' : ''}`}
          onClick={() => setOpenMenu(openMenu === 'color' ? null : 'color')}
        >
          <span
            className="dfb-color-dot"
            style={{ backgroundColor: activeColor }}
          />
        </button>

        {openMenu === 'color' && (
          <div className="dfb-popover">
            <div className="dfb-swatch-grid">
              {DRAWING_COLOR_PRESETS.map((hex) => (
                <button
                  key={hex}
                  className={`dfb-swatch ${activeColor.toLowerCase() === hex.toLowerCase() ? 'active' : ''}`}
                  style={{ backgroundColor: hex }}
                  onClick={() => {
                    onPatchConfig({ color: hex });
                    setOpenMenu(null);
                  }}
                />
              ))}
            </div>
            <label className="dfb-custom-color">
              <span>自定义色</span>
              <input
                type="color"
                value={/^#[0-9a-fA-F]{6}$/.test(activeColor) ? activeColor : '#5e8bff'}
                onChange={(e) => onPatchConfig({ color: e.target.value })}
              />
            </label>
          </div>
        )}
      </div>

      {/* Line width dropdown */}
      <div style={{ position: 'relative' }}>
        <button
          className={`dfb-btn mono ${openMenu === 'width' ? 'active' : ''}`}
          onClick={() => setOpenMenu(openMenu === 'width' ? null : 'width')}
        >
          {activeWidth}px
        </button>

        {openMenu === 'width' && (
          <div className="dfb-popover width-menu">
            {LINE_WIDTH_OPTIONS.map((w) => (
              <button
                key={w}
                className={`dfb-width-opt mono ${activeWidth === w ? 'active' : ''}`}
                onClick={() => {
                  onPatchConfig({ lineWidth: w });
                  setOpenMenu(null);
                }}
              >
                <span className="dfb-width-preview" style={{ height: Math.max(1, w) }} />
                <span>{w}px</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Line style toggle */}
      <button
        className={`dfb-btn ${isDashed ? 'active' : ''}`}
        onClick={() =>
          onPatchConfig({ lineStyle: isDashed ? 'solid' : 'dashed' })
        }
      >
        {isDashed ? '虚线' : '实线'}
      </button>

      {/* Quick extendRight toggle for tools that support it */}
      {meta?.supportsExtend && (
        <button
          className={`dfb-btn ${cfg.extendRight ? 'active' : ''}`}
          onClick={() => onPatchConfig({ extendRight: !cfg.extendRight })}
        >
          向右延长
        </button>
      )}

      <div className="dfb-sep" />

      <button
        className="dfb-btn"
        onClick={onOpenSettings}
      >
        <span>设置</span>
      </button>

      <button
        className={`dfb-btn ${snapshot.lock ? 'active' : ''}`}
        onClick={onToggleLock}
      >
        {snapshot.lock ? <Lock size={13} /> : <Unlock size={13} />}
      </button>

      <button
        className="dfb-btn danger"
        onClick={onDelete}
        disabled={snapshot.lock}
      >
        <Trash2 size={13} />
      </button>
    </div>
  );
};
