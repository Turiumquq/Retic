import React, { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Pin,
  PinOff,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { TabAddIcon, TabCloseIcon, TabPinIcon } from './TabBarIcons.js';
import { formatTimeframeLabel } from '../../shared/timeframeUtils.js';
import {
  getTabDisplayInfo,
  getVisibleSlotCount,
} from '../../shared/tabUtils.js';
import type { TabDropAnswer, TabDropRequest, WorkspaceTab } from '../../shared/types.js';
import { useShallow } from 'zustand/react/shallow';
import { isMainWindow, useAppStore } from '../store/useAppStore.js';
import { ContextMenu, type ContextMenuNode } from './ContextMenu.js';
import { SymbolIcon } from './SymbolIcon.js';

/** How far the pointer may stray above or below the tab bar before a tab tears off. */
const TEAR_OFF_SLACK_PX = 24;
/** Pointer travel before a press on a tab becomes a drag. */
const DRAG_START_PX = 5;

interface TabPointerDrag {
  pointerId: number;
  tabId: string;
  startX: number;
  startY: number;
  /** pending: not moved far enough yet; reorder: within the bar; window: a window follows the pointer; idle: nothing more to do. */
  mode: 'pending' | 'reorder' | 'window' | 'idle';
  /** Pointer offset inside the pressed tab. */
  grabX: number;
  grabY: number;
}

function getTimeframeLabel(tf: string): string {
  return formatTimeframeLabel(tf);
}

export const TabBar: React.FC = () => {
  const {
    tabs,
    activeTabId,
    closedTabs,
    quotes,
    uiState,
    setActiveTab,
    createTab,
    duplicateTab,
    closeTab,
    closeOtherTabs,
    closeTabsToRight,
    reopenClosedTab,
    togglePinTab,
    reorderTabs,
    moveTabToNewWindow,
    removeTransferredTab,
    setSearchOpen,
  } = useAppStore(
    useShallow((s) => ({
      tabs: s.tabs,
      activeTabId: s.activeTabId,
      closedTabs: s.closedTabs,
      quotes: s.quotes,
      uiState: s.uiState,
      setActiveTab: s.setActiveTab,
      createTab: s.createTab,
      duplicateTab: s.duplicateTab,
      closeTab: s.closeTab,
      closeOtherTabs: s.closeOtherTabs,
      closeTabsToRight: s.closeTabsToRight,
      reopenClosedTab: s.reopenClosedTab,
      togglePinTab: s.togglePinTab,
      reorderTabs: s.reorderTabs,
      moveTabToNewWindow: s.moveTabToNewWindow,
      removeTransferredTab: s.removeTransferredTab,
      setSearchOpen: s.setSearchOpen,
    })),
  );

  const stripRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    tabId: string;
  } | null>(null);
  const [isMaximized, setIsMaximized] = useState(false);

  const labelMode = uiState.watchlistLabelMode ?? 'smart';

  const barRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<TabPointerDrag | null>(null);

  /**
   * Tab dragging, browser style: within the bar the tab reorders live; dragged
   * off it, the tab opens in a new window that follows the pointer (a window's
   * only tab moves the whole window); released over a tab bar, it joins it.
   * The bar holds pointer capture, so moves keep arriving outside the window.
   */
  const beginTabPointer = (e: React.PointerEvent<HTMLDivElement>, tabId: string) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('.browser-tab-close')) return;
    const rect = e.currentTarget.getBoundingClientRect();
    dragRef.current = {
      pointerId: e.pointerId,
      tabId,
      startX: e.clientX,
      startY: e.clientY,
      mode: 'pending',
      grabX: e.clientX - rect.left,
      grabY: e.clientY - rect.top,
    };

    const bar = barRef.current;
    const onMove = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d || ev.pointerId !== d.pointerId || !bar) return;
      // Button no longer held (the release happened where we could not see it).
      if (d.mode !== 'pending' && ev.buttons === 0) {
        finish(ev);
        return;
      }
      if (d.mode === 'window' || d.mode === 'idle') return;
      if (d.mode === 'pending') {
        if (Math.hypot(ev.clientX - d.startX, ev.clientY - d.startY) < DRAG_START_PX) return;
        d.mode = 'reorder';
        bar.setPointerCapture(d.pointerId);
        useAppStore.getState().setActiveTab(d.tabId);
      }
      const barRect = bar.getBoundingClientRect();
      const offBar =
        ev.clientY < barRect.top - TEAR_OFF_SLACK_PX ||
        ev.clientY > barRect.bottom + TEAR_OFF_SLACK_PX ||
        ev.clientX < 0 ||
        ev.clientX > window.innerWidth;
      if (offBar) {
        startWindowDrag(d, ev);
        return;
      }
      reorderUnderPointer(d.tabId, ev.clientX);
    };
    const finish = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d || ev.pointerId !== d.pointerId) return;
      // Moving the window under the pointer can drop capture while the button is
      // still held; the drag goes on until the release.
      if (ev.type === 'lostpointercapture' && d.mode === 'window') return;
      dragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      bar?.removeEventListener('lostpointercapture', finish);
      if (bar?.hasPointerCapture(d.pointerId)) bar.releasePointerCapture(d.pointerId);
      if (d.mode === 'window') void window.tradingAPI?.endWindowDrag?.();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    bar?.addEventListener('lostpointercapture', finish);
  };

  /** Moves the dragged tab past a neighbour once the pointer crosses that neighbour's middle. */
  const reorderUnderPointer = (draggedId: string, clientX: number) => {
    const list = useAppStore.getState().tabs;
    const from = list.findIndex((t) => t.id === draggedId);
    if (from === -1) return;
    for (let i = 0; i < list.length; i++) {
      if (i === from) continue;
      const r = tabRefs.current.get(list[i].id)?.getBoundingClientRect();
      if (!r || clientX < r.left || clientX >= r.right) continue;
      const mid = r.left + r.width / 2;
      if (i < from && clientX < mid) reorderTabs(draggedId, list[i].id, 'before');
      else if (i > from && clientX > mid) reorderTabs(draggedId, list[i].id, 'after');
      return;
    }
  };

  /** The pointer left the bar: tear the tab off, or move this window if it is the only tab. */
  const startWindowDrag = (d: TabPointerDrag, ev: PointerEvent) => {
    const api = window.tradingAPI;
    const state = useAppStore.getState();
    const tab = state.tabs.find((t) => t.id === d.tabId);
    d.mode = 'idle';
    if (!api || !tab) return;
    if (state.tabs.length > 1 && api.tearOffTab) {
      // In the new window the tab is the first one, at the strip's left edge.
      const strip = stripRef.current?.getBoundingClientRect();
      const barTop = barRef.current?.getBoundingClientRect().top ?? 0;
      const grab = { x: (strip?.left ?? 0) + d.grabX, y: d.grabY + (strip?.top ?? 0) - barTop };
      d.mode = 'window';
      void api.tearOffTab(tab, grab).then((opened) => {
        if (opened) removeTransferredTab(tab.id);
        else if (dragRef.current === d) d.mode = 'idle';
      });
    } else if (!isMainWindow() && api.startWindowDrag) {
      d.mode = 'window';
      void api.startWindowDrag(tab, { x: ev.clientX, y: ev.clientY });
    }
  };

  // While this window follows the pointer, a release over it ends the drag.
  useEffect(() => {
    const api = window.tradingAPI;
    let off: (() => void) | null = null;
    const stop = () => {
      off?.();
      off = null;
    };
    const unsubscribe = api?.onWindowDragState?.((dragging) => {
      stop();
      if (!dragging) return;
      const onMouse = (e: MouseEvent) => {
        if (e.type === 'mouseup' || e.buttons === 0) {
          stop();
          void api.endWindowDrag?.();
        }
      };
      window.addEventListener('mouseup', onMouse, true);
      window.addEventListener('mousemove', onMouse, true);
      off = () => {
        window.removeEventListener('mouseup', onMouse, true);
        window.removeEventListener('mousemove', onMouse, true);
      };
    });
    return () => {
      stop();
      unsubscribe?.();
    };
  }, []);

  // A dragged window was released over this window: take its tab if the
  // pointer is on the tab bar.
  useEffect(() => {
    return window.tradingAPI?.onTabDrop?.((req: TabDropRequest): TabDropAnswer => {
      const bar = barRef.current?.getBoundingClientRect();
      if (!bar || req.y < bar.top || req.y > bar.bottom + TEAR_OFF_SLACK_PX) return 'outside';
      let targetId: string | undefined;
      let pos: 'before' | 'after' = 'after';
      for (const [id, el] of tabRefs.current) {
        const r = el.getBoundingClientRect();
        if (req.x >= r.left && req.x < r.right) {
          targetId = id;
          pos = req.x - r.left < r.width / 2 ? 'before' : 'after';
          break;
        }
      }
      useAppStore.getState().receiveTransferredTab(req.tab, targetId, pos);
      return 'accepted';
    });
  }, []);

  useEffect(() => {
    let active = true;
    void window.tradingAPI?.isWindowMaximized?.().then((val) => {
      if (active && typeof val === 'boolean') setIsMaximized(val);
    });
    const unsubscribe = window.tradingAPI?.onWindowMaximizedChange?.((val) => {
      setIsMaximized(val);
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  // The strip opens at its left end; switching tabs later scrolls the new one into view.
  const stripScrolledOnceRef = useRef(false);
  useEffect(() => {
    if (!stripScrolledOnceRef.current) {
      stripScrolledOnceRef.current = true;
      return;
    }
    const el = tabRefs.current.get(activeTabId);
    el?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  }, [activeTabId]);

  const buildTabTooltip = (tab: WorkspaceTab): string => {
    // Tabs truncate; the tooltip only restates the full name, no prices or usage hints.
    const { instrument, tfLabel, splitBadge } = getTabDisplayInfo(tab, labelMode);
    if (tab.layout === '1') {
      return `${instrument.name} (${instrument.symbol}) · ${tfLabel}`;
    }
    const visibleSlots = tab.slots.slice(0, getVisibleSlotCount(tab.layout));
    return [
      `分屏 ${splitBadge}`,
      ...visibleSlots.map(
        (s) => `${s.instrument.name} (${s.instrument.symbol}) · ${getTimeframeLabel(s.timeframe)}`,
      ),
    ].join('\n');
  };

  const buildContextMenuNodes = (tabId: string): ContextMenuNode[] => {
    const targetIdx = tabs.findIndex((t) => t.id === tabId);
    const targetTab = targetIdx >= 0 ? tabs[targetIdx] : undefined;
    if (!targetTab) return [];

    const hasClosableOthers = tabs.some((t) => t.id !== targetTab.id && !t.pinned);
    const hasClosableRight = tabs.some(
      (t, idx) => idx > targetIdx && !t.pinned,
    );

    return [
      {
        type: 'item',
        key: 'switch-symbol',
        label: '切换品种...',
        icon: <Search size={13} />,
        rightHint: 'Ctrl+K',
        onClick: () => {
          setActiveTab(targetTab.id);
          setSearchOpen(true);
        },
      },
      {
        type: 'item',
        key: 'duplicate',
        label: '复制标签页',
        icon: <Copy size={13} />,
        onClick: () => {
          duplicateTab(targetTab.id);
        },
      },
      {
        type: 'item',
        key: 'new-window',
        label: '移到新窗口',
        disabled: tabs.length <= 1,
        onClick: () => void moveTabToNewWindow(targetTab.id, { atCursor: false }),
      },
      {
        type: 'item',
        key: 'pin',
        label: targetTab.pinned ? '取消固定标签页' : '固定标签页',
        icon: targetTab.pinned ? <PinOff size={13} /> : <Pin size={13} />,
        onClick: () => togglePinTab(targetTab.id),
      },
      { type: 'separator', key: 'sep-1' },
      {
        type: 'item',
        key: 'close',
        label: '关闭标签页',
        icon: <X size={13} />,
        rightHint: 'Ctrl+W',
        disabled: Boolean(targetTab.pinned) || tabs.length <= 1,
        onClick: () => closeTab(targetTab.id),
      },
      {
        type: 'item',
        key: 'close-others',
        label: '关闭其他标签页',
        disabled: !hasClosableOthers,
        onClick: () => closeOtherTabs(targetTab.id),
      },
      {
        type: 'item',
        key: 'close-right',
        label: '关闭右侧标签页',
        disabled: !hasClosableRight,
        onClick: () => closeTabsToRight(targetTab.id),
      },
      { type: 'separator', key: 'sep-2' },
      {
        type: 'item',
        key: 'reopen',
        label: '重新打开已关闭标签页',
        icon: <RotateCcw size={13} />,
        rightHint: 'Ctrl+Shift+T',
        disabled: closedTabs.length === 0,
        onClick: () => reopenClosedTab(),
      },
    ];
  };

  return (
    <div ref={barRef} className="tab-bar" role="tablist" aria-label="品种窗口标签页">
      <div className="tab-bar-brand">
        {/* App logo: same artwork as resources/icon/icon-small.svg (the ≤24px glyph). */}
        <svg width="16" height="16" viewBox="0 0 64 64" aria-hidden="true">
          <rect x=".5" y=".5" width="63" height="63" rx="14" fill="var(--brand-tile)" stroke="var(--brand-edge)" />
          <path
            fill="var(--brand-ink)"
            fillRule="evenodd"
            d="M13 11h21a13 13 0 0 1 0 26H24v16H13zM27 24a6 6 0 1 0 12 0a6 6 0 1 0-12 0z"
          />
          <path fill="var(--brand-ink)" d="M30 42h12l10 11H40z" />
        </svg>
      </div>

      <div
        ref={stripRef}
        className="tab-strip no-drag"
        onWheel={(e) => {
          const el = stripRef.current;
          if (!el || el.scrollWidth <= el.clientWidth) return;
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            el.scrollLeft += e.deltaY;
          }
        }}
      >
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          const { instrument, label, tfLabel, splitBadge } = getTabDisplayInfo(
            tab,
            labelMode,
          );
          const quote = quotes[instrument.id];
          const pct = quote?.changePercent ?? 0;
          const pctColor = !quote
            ? 'var(--text-muted)'
            : pct > 0
              ? 'var(--up-color)'
              : pct < 0
                ? 'var(--down-color)'
                : 'var(--text-secondary)';

          return (
            <div
              key={tab.id}
              ref={(node) => {
                if (node) {
                  tabRefs.current.set(tab.id, node);
                } else {
                  tabRefs.current.delete(tab.id);
                }
              }}
              role="tab"
              aria-selected={isActive}
              className={`browser-tab ${isActive ? 'active' : ''} ${tab.pinned ? 'pinned' : ''}`}
              onClick={() => setActiveTab(tab.id)}
              onDoubleClick={() => {
                setActiveTab(tab.id);
                setSearchOpen(true);
              }}
              onPointerDown={(e) => beginTabPointer(e, tab.id)}
              onMouseDown={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  closeTab(tab.id);
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setContextMenu({ x: e.clientX, y: e.clientY, tabId: tab.id });
              }}
            >
              <SymbolIcon instrument={instrument} size={14} />
              <span className="browser-tab-title" data-tip={buildTabTooltip(tab)} data-tip-overflow>{label}</span>

              {!tab.pinned && (
                <span className="browser-tab-tf mono">
                  {splitBadge ? `${splitBadge} ${tfLabel}` : tfLabel}
                </span>
              )}

              {!tab.pinned && quote && (
                <span className="browser-tab-pct mono" style={{ color: pctColor }}>
                  {pct >= 0 ? '+' : ''}
                  {pct.toFixed(2)}%
                </span>
              )}

              {tab.pinned && (
                <TabPinIcon style={{ color: 'var(--accent-text)', opacity: 0.85 }} />
              )}

              {!tab.pinned && tabs.length > 1 && (
                <button
                  type="button"
                  className="browser-tab-close"
                  onMouseDown={(e) => {
                    if (e.button !== 1) e.stopPropagation();
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(tab.id);
                  }}
                  aria-label="关闭标签页"
                >
                  <TabCloseIcon />
                </button>
              )}
            </div>
          );
        })}
      </div>

      <button
        type="button"
        className="tab-add-btn no-drag"
        onClick={() => createTab({ afterTabId: activeTabId })}
        aria-label="新建标签页"
      >
        <TabAddIcon />
      </button>

      <div className="tab-bar-drag-spacer" />

      <div className="window-controls no-drag">
        <button
          type="button"
          className="win-ctrl-btn"
          aria-label="最小化"
          onClick={() => void window.tradingAPI?.minimizeWindow?.()}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
            <path d="M1 5.5H9" stroke="currentColor" strokeWidth="1" shapeRendering="crispEdges" />
          </svg>
        </button>

        <button
          type="button"
          className="win-ctrl-btn"
          aria-label={isMaximized ? '向下还原' : '最大化'}
          onClick={() => {
            void window.tradingAPI?.toggleMaximizeWindow?.().then((val) => {
              if (typeof val === 'boolean') setIsMaximized(val);
            });
          }}
        >
          {isMaximized ? (
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
              <path
                d="M3.5 3.5V1.5H8.5V6.5H6.5"
                stroke="currentColor"
                strokeWidth="1"
                shapeRendering="crispEdges"
              />
              <rect
                x="1.5"
                y="3.5"
                width="5"
                height="5"
                stroke="currentColor"
                strokeWidth="1"
                shapeRendering="crispEdges"
              />
            </svg>
          ) : (
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
              <rect
                x="1.5"
                y="1.5"
                width="7"
                height="7"
                stroke="currentColor"
                strokeWidth="1"
                shapeRendering="crispEdges"
              />
            </svg>
          )}
        </button>

        <button
          type="button"
          className="win-ctrl-btn close"
          aria-label="关闭"
          onClick={() => void window.tradingAPI?.closeWindow?.()}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
            <path
              d="M1.5 1.5L8.5 8.5M8.5 1.5L1.5 8.5"
              stroke="currentColor"
              strokeWidth="1.1"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          nodes={buildContextMenuNodes(contextMenu.tabId)}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
};
