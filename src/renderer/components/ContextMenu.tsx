import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronRight, X } from 'lucide-react';
import { WATCHLIST_FLAG_COLORS } from '../../shared/defaults.js';
import type { WatchlistFlag } from '../../shared/types.js';

export type ContextMenuNode =
  | {
      type: 'item';
      key: string;
      label: string;
      icon?: React.ReactNode;
      danger?: boolean;
      disabled?: boolean;
      rightHint?: string;
      /** Toggle item: shows a check mark while on. */
      checked?: boolean;
      onClick: () => void;
    }
  | {
      type: 'separator';
      key: string;
    }
  | {
      type: 'flags';
      key: string;
      activeFlag?: WatchlistFlag;
      onSelect: (flag: WatchlistFlag | undefined) => void;
    }
  | {
      type: 'submenu';
      key: string;
      label: string;
      icon?: React.ReactNode;
      items: Array<{
        key: string;
        label: string;
        active?: boolean;
        disabled?: boolean;
        onClick: () => void;
      }>;
    };

interface ContextMenuProps {
  x: number;
  y: number;
  nodes: ContextMenuNode[];
  onClose: () => void;
}

const FLAG_ORDER: WatchlistFlag[] = ['red', 'orange', 'yellow', 'green', 'blue'];

export const ContextMenu: React.FC<ContextMenuProps> = ({ x, y, nodes, onClose }) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [expandedSub, setExpandedSub] = useState<string | null>(null);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
    const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
    setPos({
      left: Math.min(Math.max(8, x), maxLeft),
      top: Math.min(Math.max(8, y), maxTop),
    });
  }, [x, y, expandedSub, nodes.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onBlur = () => onClose();
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', onBlur);
    };
  }, [onClose]);

  // Portal to <body>: rendered inside the title bar it would inherit
  // -webkit-app-region: drag, turning clicks into window drags and right-clicks
  // into the native system menu.
  return createPortal(
    <>
      <div
        className="no-drag"
        style={{ position: 'fixed', inset: 0, zIndex: 199 }}
        onMouseDown={(e) => {
          e.stopPropagation();
          onClose();
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }}
      />
      <div
        ref={menuRef}
        className="context-menu no-drag"
        style={{ left: pos.left, top: pos.top }}
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.preventDefault()}
      >
        {nodes.map((node) => {
          if (node.type === 'separator') {
            return <div key={node.key} className="context-menu-sep" />;
          }

          if (node.type === 'flags') {
            return (
              <div key={node.key} className="flag-dots-row">
                <span style={{ fontSize: 'var(--ui-font-xs)', color: 'var(--text-muted)', marginRight: 4 }}>
                  旗标
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  {FLAG_ORDER.map((flag) => {
                    const meta = WATCHLIST_FLAG_COLORS[flag];
                    const active = node.activeFlag === flag;
                    return (
                      <button
                        key={flag}
                        className={`flag-dot-btn ${active ? 'active' : ''}`}
                        style={{ backgroundColor: meta.color }}
                        onClick={() => {
                          node.onSelect(active ? undefined : flag);
                          onClose();
                        }}
                      />
                    );
                  })}
                  {node.activeFlag && (
                    <button
                      className="wl-icon-btn"
                      style={{ width: 18, height: 18 }}
                      onClick={() => {
                        node.onSelect(undefined);
                        onClose();
                      }}
                    >
                      <X size={11} />
                    </button>
                  )}
                </div>
              </div>
            );
          }

          if (node.type === 'submenu') {
            const isOpen = expandedSub === node.key;
            return (
              <div key={node.key}>
                <button
                  className="context-menu-item"
                  onClick={() => setExpandedSub(isOpen ? null : node.key)}
                >
                  <span className="context-menu-label">
                    <span>{node.label}</span>
                  </span>
                  <ChevronRight
                    size={13}
                    style={{
                      color: 'var(--text-muted)',
                      transform: isOpen ? 'rotate(90deg)' : 'none',
                      transition: 'transform 0.12s ease',
                    }}
                  />
                </button>
                {isOpen && (
                  <div className="context-menu-sub">
                    {node.items.map((sub) => (
                      <button
                        key={sub.key}
                        className="context-menu-item"
                        style={{ padding: '5px 8px', fontSize: 'var(--ui-font-sm)' }}
                        disabled={sub.disabled}
                        onClick={() => {
                          sub.onClick();
                          onClose();
                        }}
                      >
                        <span>{sub.label}</span>
                        {sub.active && <Check size={12} color="var(--accent-text)" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          }

          return (
            <button
              key={node.key}
              className={`context-menu-item ${node.danger ? 'danger' : ''}`}
              disabled={node.disabled}
              onClick={() => {
                node.onClick();
                onClose();
              }}
            >
              <span className="context-menu-label">
                <span>{node.label}</span>
              </span>
              {node.rightHint && (
                <span className="mono" style={{ fontSize: 'var(--ui-font-xs)', color: 'var(--text-muted)' }}>
                  {node.rightHint}
                </span>
              )}
              {node.checked && <Check size={12} color="var(--accent-text)" />}
            </button>
          );
        })}
      </div>
    </>,
    document.body,
  );
};
