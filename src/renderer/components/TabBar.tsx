import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Pin,
  PinOff,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { TabAddIcon, TabCloseIcon, TabListIcon, TabPinIcon } from './TabBarIcons.js';
import { formatTimeframeLabel } from '../../shared/timeframeUtils.js';
import {
  getTabDisplayInfo,
  getVisibleSlotCount,
} from '../../shared/tabUtils.js';
import type { TabTransfer, WorkspaceTab } from '../../shared/types.js';
import { MAIN_WINDOW_ID, TAB_TRANSFER_MIME } from '../../shared/multiWindow.js';
import { useShallow } from 'zustand/react/shallow';
import { currentWindowId, useAppStore } from '../store/useAppStore.js';
import { getEffectivePrecision } from '../utils/watchlistUtils.js';
import { ContextMenu, type ContextMenuNode } from './ContextMenu.js';
import { SymbolIcon } from './SymbolIcon.js';
import { useDismiss } from '../utils/useDismiss.js';

function getTimeframeLabel(tf: string): string {
  return formatTimeframeLabel(tf);
}

export const TabBar: React.FC = () => {
  const {
    tabs,
    activeTabId,
    closedTabs,
    quotes,
    watchlistMeta,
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
    receiveTransferredTab,
    setSearchOpen,
  } = useAppStore(
    useShallow((s) => ({
      tabs: s.tabs,
      activeTabId: s.activeTabId,
      closedTabs: s.closedTabs,
      quotes: s.quotes,
      watchlistMeta: s.watchlistMeta,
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
      receiveTransferredTab: s.receiveTransferredTab,
      setSearchOpen: s.setSearchOpen,
    })),
  );

  const stripRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const overviewAnchorRef = useRef<HTMLDivElement | null>(null);
  const overviewInputRef = useRef<HTMLInputElement | null>(null);

  const [listOpen, setListOpen] = useState(false);
  useDismiss(listOpen, overviewAnchorRef, () => setListOpen(false));
  const [listAlignRight, setListAlignRight] = useState(false);
  const [listQuery, setListQuery] = useState('');
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    tabId: string;
  } | null>(null);
  const [draggedTabId, setDraggedTabId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<{
    id: string;
    pos: 'before' | 'after';
  } | null>(null);
  const [isMaximized, setIsMaximized] = useState(false);

  const labelMode = uiState.watchlistLabelMode ?? 'smart';

  /** A tab from another window is being dragged over this one. */
  const isForeignTabDrag = (e: React.DragEvent) =>
    !draggedTabId && Array.from(e.dataTransfer.types).includes(TAB_TRANSFER_MIME);

  /** Takes a tab dropped in from another window; the source window then drops it. */
  const acceptForeignTab = (
    e: React.DragEvent,
    targetId?: string,
    pos?: 'before' | 'after',
  ): boolean => {
    let transfer: TabTransfer;
    try {
      transfer = JSON.parse(e.dataTransfer.getData(TAB_TRANSFER_MIME)) as TabTransfer;
    } catch {
      return false;
    }
    if (!transfer?.tab || transfer.sourceWindowId === currentWindowId()) return false;
    // The main window always keeps at least one tab.
    if (transfer.sourceWindowId === MAIN_WINDOW_ID && transfer.sourceTabCount <= 1) return false;
    receiveTransferredTab(transfer.tab, targetId, pos);
    void window.tradingAPI?.notifyTabMoved?.(transfer.tab.id, transfer.sourceWindowId);
    return true;
  };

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

  // Ensure the active tab stays visible inside the horizontal strip
  useEffect(() => {
    const el = tabRefs.current.get(activeTabId);
    el?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  }, [activeTabId]);

  useEffect(() => {
    if (listOpen) {
      setListQuery('');
      setTimeout(() => overviewInputRef.current?.focus(), 20);
    }
  }, [listOpen]);

  const filteredOverviewTabs = useMemo(() => {
    const q = listQuery.trim().toLowerCase();
    if (!q) return tabs;
    return tabs.filter((tab) => {
      const visibleSlots = tab.slots.slice(0, getVisibleSlotCount(tab.layout));
      return visibleSlots.some(
        (s) =>
          s.instrument.name.toLowerCase().includes(q) ||
          s.instrument.symbol.toLowerCase().includes(q),
      );
    });
  }, [tabs, listQuery]);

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
    <div className="tab-bar" role="tablist" aria-label="品种窗口标签页">
      <div className="tab-bar-brand">
        {/* App logo: same artwork as resources/icon/icon-small.svg (the ≤24px glyph). */}
        <svg width="16" height="16" viewBox="0 0 64 64" aria-hidden="true">
          <rect x=".5" y=".5" width="63" height="63" rx="14" fill="#f4f4f5" stroke="#000" strokeOpacity=".08" />
          <path
            fill="#18181b"
            fillRule="evenodd"
            d="M13 11h21a13 13 0 0 1 0 26H24v16H13zM27 24a6 6 0 1 0 12 0a6 6 0 1 0-12 0z"
          />
          <path fill="#18181b" d="M30 42h12l10 11H40z" />
        </svg>
      </div>

      <div
        ref={stripRef}
        className="tab-strip no-drag"
        onDragOver={(e) => {
          // Empty strip space: a tab from another window lands at the end.
          if (e.defaultPrevented || !isForeignTabDrag(e)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
        }}
        onDrop={(e) => {
          if (e.defaultPrevented || draggedTabId) return;
          e.preventDefault();
          acceptForeignTab(e);
          setDragOver(null);
        }}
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
          const dragClass =
            dragOver?.id === tab.id
              ? dragOver.pos === 'before'
                ? 'drag-over-left'
                : 'drag-over-right'
              : '';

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
              className={`browser-tab ${isActive ? 'active' : ''} ${tab.pinned ? 'pinned' : ''} ${dragClass}`}
              draggable
              onClick={() => setActiveTab(tab.id)}
              onDoubleClick={() => {
                setActiveTab(tab.id);
                setSearchOpen(true);
              }}
              onMouseDown={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  closeTab(tab.id);
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setListOpen(false);
                setContextMenu({ x: e.clientX, y: e.clientY, tabId: tab.id });
              }}
              onDragStart={(e) => {
                setDraggedTabId(tab.id);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', tab.id);
                const transfer: TabTransfer = {
                  tab,
                  sourceWindowId: currentWindowId(),
                  sourceTabCount: tabs.length,
                };
                e.dataTransfer.setData(TAB_TRANSFER_MIME, JSON.stringify(transfer));
              }}
              onDragOver={(e) => {
                if (isForeignTabDrag(e)) {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  const rect = e.currentTarget.getBoundingClientRect();
                  const pos = e.clientX - rect.left < rect.width / 2 ? 'before' : 'after';
                  setDragOver({ id: tab.id, pos });
                  return;
                }
                if (!draggedTabId || draggedTabId === tab.id) return;
                const draggedTab = tabs.find((t) => t.id === draggedTabId);
                if (!draggedTab || Boolean(draggedTab.pinned) !== Boolean(tab.pinned)) {
                  return;
                }
                e.preventDefault();
                const rect = e.currentTarget.getBoundingClientRect();
                const pos =
                  e.clientX - rect.left < rect.width / 2 ? 'before' : 'after';
                setDragOver({ id: tab.id, pos });
              }}
              onDragLeave={() => {
                if (dragOver?.id === tab.id) setDragOver(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (!draggedTabId) {
                  acceptForeignTab(e, tab.id, dragOver?.pos ?? 'after');
                } else if (draggedTabId !== tab.id) {
                  const pos = dragOver?.pos ?? 'after';
                  reorderTabs(draggedTabId, tab.id, pos);
                }
                setDraggedTabId(null);
                setDragOver(null);
              }}
              onDragEnd={(e) => {
                setDraggedTabId(null);
                setDragOver(null);
                // Released outside every tab strip: tear the tab off into its own window.
                // The main process ignores it when the pointer is still over this window,
                // and a window that took the tab has already removed it here.
                if (e.dataTransfer.dropEffect !== 'none' || tabs.length <= 1) return;
                const tabId = tab.id;
                setTimeout(() => {
                  if (useAppStore.getState().tabs.some((t) => t.id === tabId)) {
                    void moveTabToNewWindow(tabId, { atCursor: true });
                  }
                }, 120);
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

      <div ref={overviewAnchorRef} className="dropdown-anchor no-drag">
        <button
          type="button"
          className={`tab-list-btn ${listOpen ? 'active' : ''}`}
          onClick={() => {
            if (!listOpen && overviewAnchorRef.current) {
              const rect = overviewAnchorRef.current.getBoundingClientRect();
              setListAlignRight(rect.left + 356 > window.innerWidth - 12);
            }
            setListOpen(!listOpen);
          }}
          aria-label="查看全部已打开标签页"
        >
          <TabListIcon />
        </button>

        {listOpen && (
          <>
            <div className={`dropdown-menu tab-overview-menu ${listAlignRight ? 'align-right' : ''}`}>
              {tabs.length >= 6 && (
                <div style={{ padding: '4px 4px 6px' }}>
                  <input
                    ref={overviewInputRef}
                    value={listQuery}
                    onChange={(e) => setListQuery(e.target.value)}
                    placeholder="筛选已打开标签页..."
                    style={{ width: '100%', padding: '5px 8px', fontSize: 'var(--ui-font-sm)' }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setListOpen(false);
                      } else if (e.key === 'Enter' && filteredOverviewTabs[0]) {
                        setActiveTab(filteredOverviewTabs[0].id);
                        setListOpen(false);
                      }
                    }}
                  />
                </div>
              )}

              <div className="tab-overview-list">
                {filteredOverviewTabs.length === 0 ? (
                  <div
                    style={{
                      padding: '16px 12px',
                      textAlign: 'center',
                      fontSize: 'var(--ui-font-sm)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    未找到匹配的标签页
                  </div>
                ) : (
                  filteredOverviewTabs.map((tab) => {
                    const isActive = tab.id === activeTabId;
                    const { instrument, tfLabel, splitBadge } = getTabDisplayInfo(
                      tab,
                      labelMode,
                    );
                    const quote = quotes[instrument.id];
                    const prec = getEffectivePrecision(
                      instrument,
                      watchlistMeta[instrument.id],
                    );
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
                        className={`dropdown-item tab-overview-row ${isActive ? 'active' : ''}`}
                        onClick={() => {
                          setActiveTab(tab.id);
                          setListOpen(false);
                        }}
                      >
                        <div className="tab-overview-main">
                          <SymbolIcon instrument={instrument} size={15} />
                          <div className="tab-overview-text">
                            <div className="tab-overview-name">
                              <span>{instrument.name}</span>
                              <span
                                className="mono"
                                style={{ fontSize: 'var(--ui-font-xs)', color: 'var(--text-muted)' }}
                              >
                                {instrument.symbol}
                              </span>
                              {splitBadge && (
                                <span className="market-badge">{splitBadge}</span>
                              )}
                              {tab.pinned && (
                                <TabPinIcon style={{ color: 'var(--accent-text)' }} />
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="tab-overview-right">
                          <span className="browser-tab-tf mono">{tfLabel}</span>
                          {quote && (
                            <span
                              className="mono"
                              style={{ fontSize: 'var(--ui-font-xs)', color: pctColor, whiteSpace: 'nowrap' }}
                            >
                              {quote.price.toFixed(prec)} ({pct >= 0 ? '+' : ''}
                              {pct.toFixed(2)}%)
                            </span>
                          )}
                          {!tab.pinned && tabs.length > 1 && (
                            <button
                              type="button"
                              className="wl-icon-btn"
                              style={{ width: 20, height: 20 }}
                              onClick={(e) => {
                                e.stopPropagation();
                                closeTab(tab.id);
                              }}
                            >
                              <TabCloseIcon />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="context-menu-sep" />

              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  createTab({ afterTabId: activeTabId });
                  setListOpen(false);
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span>新建标签页</span>
                </span>
                <span className="kbd-hint">Ctrl+T</span>
              </button>

              <button
                type="button"
                className="dropdown-item"
                disabled={closedTabs.length === 0}
                onClick={() => {
                  reopenClosedTab();
                  setListOpen(false);
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span>重新打开已关闭标签页</span>
                </span>
                <span className="kbd-hint">Ctrl+Shift+T</span>
              </button>
            </div>
          </>
        )}
      </div>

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
