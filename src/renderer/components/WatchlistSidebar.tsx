import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Columns2,
  Copy,
  Edit3,
  ExternalLink,
  Folder,
  FolderInput,
  FolderOpen,
  ListPlus,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import {
  AddSymbolIcon,
  MoreIcon,
  SessionOvernightIcon,
  SessionPostIcon,
  SessionPreIcon,
} from './WatchlistHeaderIcons.js';
import { ChevronDownSmallIcon } from './IndicatorIcons.js';
import {
  DEFAULT_UI_STATE,
  WATCHLIST_FLAG_COLORS,
} from '../../shared/defaults.js';
import { resolveInstrumentLabel, splitCryptoPair } from '../../shared/tabUtils.js';
import { getMarketStatusInfo } from '../../shared/marketHours.js';
import {
  getInstrumentCurrency,
  isVolumeComparisonCompatible,
} from '../../shared/symbolAnalytics.js';
import { isEtfInstrument, resolveSymbolIdentity } from '../../shared/symbolIdentity.js';
import type {
  ExtendedSessionKind,
  Instrument,
  WatchlistColumnKey,
  WatchlistFlag,
  WatchlistFolder,
  WatchlistGrouping,
  WatchlistLabelMode,
  WatchlistSortDir,
  WatchlistSortKey,
} from '../../shared/types.js';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../store/useAppStore.js';
import { loadThemeLabState, resolveUiFontScale } from '../utils/themeLab.js';
import {
  computeDayRangeBar,
  computeWatchlistColumnWidths,
  filterWatchlist,
  formatWatchlistVolume,
  getEffectivePrecision,
  getExtendedChangePercent,
  getUncategorizedInstruments,
  groupWatchlist,
  resolveWatchlistColumns,
  sortWatchlist,
} from '../utils/watchlistUtils.js';
import { ContextMenu, type ContextMenuNode } from './ContextMenu.js';
import { SymbolIcon } from './SymbolIcon.js';
import { useDismiss } from '../utils/useDismiss.js';
import { WatchlistItemModal } from './WatchlistItemModal.js';
import { SegmentedControl } from './fundamentals/SegmentedControl.js';
import { CompanySidebarPanel } from './fundamentals/CompanySidebarPanel.js';
import { OrderBookSidebarPanel } from './orderbook/OrderBookSidebarPanel.js';
import {
  SymbolPerformanceAndSeasonality,
  VolumeComparisonBar,
  useSymbolDailyAnalytics,
} from './SymbolDetailsAnalytics.js';

const EXT_SESSION_META: Record<
  ExtendedSessionKind,
  { label: string; Icon: React.FC<{ className?: string }> }
> = {
  pre: { label: '盘前', Icon: SessionPreIcon },
  post: { label: '盘后', Icon: SessionPostIcon },
  overnight: { label: '夜盘', Icon: SessionOvernightIcon },
};

function getDisplayLabel(item: Instrument, mode: WatchlistLabelMode): string {
  return resolveInstrumentLabel(item, mode);
}

const FLAG_ORDER: WatchlistFlag[] = ['red', 'orange', 'yellow', 'green', 'blue'];

const formatVol = formatWatchlistVolume;

const COLUMN_LABELS: Record<WatchlistColumnKey, string> = {
  price: '最新价',
  change: '涨跌',
  pct: '涨跌幅%',
  volume: '成交量',
  extended: '盘前盘后',
};

const GROUPING_OPTIONS: Array<{ val: WatchlistGrouping; label: string }> = [
  { val: 'none', label: '不分组' },
  { val: 'custom', label: '自定义分组' },
  { val: 'market', label: '按市场' },
];

const LABEL_MODE_OPTIONS: Array<{ val: WatchlistLabelMode; label: string }> = [
  { val: 'smart', label: '智能' },
  { val: 'symbol', label: '代码' },
  { val: 'name', label: '名称' },
];

const signedFixed = (v: number, digits: number) => `${v >= 0 ? '+' : ''}${v.toFixed(digits)}`;

const changeColor = (v: number | null | undefined) =>
  v == null
    ? 'var(--text-muted)'
    : v > 0
      ? 'var(--up-color)'
      : v < 0
        ? 'var(--down-color)'
        : 'var(--text-secondary)';

type ActiveMenuState =
  | { kind: 'symbol'; x: number; y: number; item: Instrument }
  | { kind: 'folder'; x: number; y: number; folder: WatchlistFolder; idx: number };

export const WatchlistSidebar: React.FC = () => {
  const {
    watchlist,
    watchlists,
    activeWatchlistId,
    watchlistMeta,
    uiState,
    quotes,
    slots,
    activeSlotId,
    settings,
    setSlotInstrument,
    openInstrumentInSlot,
    openInstrumentInNewTab,
    addToWatchlist,
    removeFromWatchlist,
    updateWatchlistMeta,
    reorderWatchlistItems,
    setActiveWatchlist,
    createWatchlist,
    renameWatchlist,
    deleteWatchlist,
    addInstrumentToOtherWatchlist,
    createFolder,
    renameFolder,
    deleteFolder,
    toggleFolderCollapsed,
    toggleCollapsedGroup,
    moveFolder,
    moveInstrumentFolder,
    refreshQuotes,
    setSearchOpen,
    updateUiState,
    sidebarTab,
    setSidebarTab,
    themeLabRev,
    fundamentalsById,
    loadCompanyFundamentals,
    setFundamentalsDrawerOpen,
  } = useAppStore(
    useShallow((s) => ({
      watchlist: s.watchlist,
      watchlists: s.watchlists,
      activeWatchlistId: s.activeWatchlistId,
      watchlistMeta: s.watchlistMeta,
      uiState: s.uiState,
      quotes: s.quotes,
      slots: s.slots,
      activeSlotId: s.activeSlotId,
      settings: s.settings,
      setSlotInstrument: s.setSlotInstrument,
      openInstrumentInSlot: s.openInstrumentInSlot,
      openInstrumentInNewTab: s.openInstrumentInNewTab,
      addToWatchlist: s.addToWatchlist,
      removeFromWatchlist: s.removeFromWatchlist,
      updateWatchlistMeta: s.updateWatchlistMeta,
      reorderWatchlistItems: s.reorderWatchlistItems,
      setActiveWatchlist: s.setActiveWatchlist,
      createWatchlist: s.createWatchlist,
      renameWatchlist: s.renameWatchlist,
      deleteWatchlist: s.deleteWatchlist,
      addInstrumentToOtherWatchlist: s.addInstrumentToOtherWatchlist,
      createFolder: s.createFolder,
      renameFolder: s.renameFolder,
      deleteFolder: s.deleteFolder,
      toggleFolderCollapsed: s.toggleFolderCollapsed,
      toggleCollapsedGroup: s.toggleCollapsedGroup,
      moveFolder: s.moveFolder,
      moveInstrumentFolder: s.moveInstrumentFolder,
      refreshQuotes: s.refreshQuotes,
      setSearchOpen: s.setSearchOpen,
      updateUiState: s.updateUiState,
      sidebarTab: s.sidebarTab,
      setSidebarTab: s.setSidebarTab,
      themeLabRev: s.themeLabRev,
      fundamentalsById: s.fundamentalsById,
      loadCompanyFundamentals: s.loadCompanyFundamentals,
      setFundamentalsDrawerOpen: s.setFundamentalsDrawerOpen,
    })),
  );

  const activeCollection = useMemo(
    () => watchlists.find((w) => w.id === activeWatchlistId) ?? watchlists[0],
    [watchlists, activeWatchlistId],
  );
  const collectionInstruments = activeCollection?.instruments ?? watchlist;
  const folders = activeCollection?.folders ?? [];

  const [listDropdownOpen, setListDropdownOpen] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [renamingListId, setRenamingListId] = useState<string | null>(null);
  const listAnchorRef = useRef<HTMLDivElement | null>(null);
  useDismiss(listDropdownOpen, listAnchorRef, () => {
    setListDropdownOpen(false);
    setRenamingListId(null);
    setCreating(null);
  });
  const [renameListText, setRenameListText] = useState('');

  const [flagFilter, setFlagFilter] = useState<WatchlistFlag | 'ALL'>('ALL');
  /** Which "新建…" row of the list dropdown is being typed into. */
  const [creating, setCreating] = useState<'list' | 'folder' | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
  const settingsAnchorRef = useRef<HTMLDivElement | null>(null);
  useDismiss(settingsMenuOpen, settingsAnchorRef, () => setSettingsMenuOpen(false));
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameFolderText, setRenameFolderText] = useState('');

  const [sortKey, setSortKey] = useState<WatchlistSortKey>('custom');
  const [sortDir, setSortDir] = useState<WatchlistSortDir>('desc');

  const [flashMap, setFlashMap] = useState<Record<string, 'up' | 'down'>>({});
  const prevPriceRef = useRef<Record<string, number>>({});

  // Resizable sidebar width
  const sidebarRef = useRef<HTMLElement | null>(null);
  const [resizingWidth, setResizingWidth] = useState<number | null>(null);
  const widthRef = useRef(uiState.watchlistWidth);
  widthRef.current = resizingWidth ?? uiState.watchlistWidth;

  // Resizable bottom symbol-details height (drag divider up/down to split watchlist height)
  const detailsCardRef = useRef<HTMLDivElement | null>(null);
  const [resizingDetailsH, setResizingDetailsH] = useState<number | null>(null);
  const detailsHRef = useRef<number | undefined>(uiState.watchlistDetailsHeight);
  detailsHRef.current = resizingDetailsH ?? uiState.watchlistDetailsHeight;

  // Horizontal scroll / drag-to-pan state for narrow widths or extra columns
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const didPanRef = useRef(false);
  const [canPanX, setCanPanX] = useState(false);
  const [isPanningX, setIsPanningX] = useState(false);

  // Drag-and-drop state
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverRow, setDragOverRow] = useState<{
    id: string;
    pos: 'before' | 'after';
  } | null>(null);
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);

  // Right-click menu & item settings modal
  const [contextMenu, setContextMenu] = useState<ActiveMenuState | null>(null);
  const [editingItem, setEditingItem] = useState<Instrument | null>(null);


  // Configurable quote refresh interval
  useEffect(() => {
    const ms = settings.quoteRefreshMs;
    if (!ms || ms <= 0) return;
    const timer = setInterval(() => {
      void refreshQuotes();
    }, ms);
    return () => clearInterval(timer);
  }, [refreshQuotes, settings.quoteRefreshMs]);

  // Price flash detection
  useEffect(() => {
    if (!settings.priceFlashEnabled) {
      for (const [id, q] of Object.entries(quotes)) {
        prevPriceRef.current[id] = q.price;
      }
      return;
    }

    const nextFlashes: Record<string, 'up' | 'down'> = {};
    for (const [id, q] of Object.entries(quotes)) {
      const prev = prevPriceRef.current[id];
      if (typeof prev === 'number' && prev !== q.price) {
        nextFlashes[id] = q.price > prev ? 'up' : 'down';
      }
      prevPriceRef.current[id] = q.price;
    }
    if (Object.keys(nextFlashes).length > 0) {
      setFlashMap((cur) => ({ ...cur, ...nextFlashes }));
      const t = setTimeout(() => {
        setFlashMap((cur) => {
          const copy = { ...cur };
          for (const id of Object.keys(nextFlashes)) delete copy[id];
          return copy;
        });
      }, 650);
      return () => clearTimeout(t);
    }
  }, [quotes, settings.priceFlashEnabled]);

  const anyFlagged = useMemo(
    () => collectionInstruments.some((item) => Boolean(watchlistMeta[item.id]?.flag)),
    [collectionInstruments, watchlistMeta],
  );

  useEffect(() => {
    if (!anyFlagged && flagFilter !== 'ALL') {
      setFlagFilter('ALL');
    }
  }, [anyFlagged, flagFilter]);

  const activeSlot = slots.find((s) => s.slotId === activeSlotId) ?? slots[0];
  const activeInst = activeSlot.instrument;
  const activeMeta = watchlistMeta[activeInst.id];
  const activeInWatchlist = collectionInstruments.some((w) => w.id === activeInst.id);
  const activeQuoteForHook = quotes[activeInst.id];
  const [statusClock, setStatusClock] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setStatusClock(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const detailsVisible = Boolean(
    uiState.watchlistOpen && sidebarTab === 'watchlist' && !uiState.watchlistDetailsCollapsed,
  );
  const { analytics: dailyAnalytics, loading: dailyAnalyticsLoading } = useSymbolDailyAnalytics(
    activeInst,
    activeQuoteForHook?.price,
    detailsVisible,
  );
  const activeFundamentalsEntry = fundamentalsById[activeInst.id];
  const activeIdentity = useMemo(
    () => resolveSymbolIdentity(activeInst, activeFundamentalsEntry?.data?.profile),
    [activeInst, activeFundamentalsEntry?.data?.profile],
  );
  useEffect(() => {
    if (!detailsVisible) return;
    if (
      activeInst.market !== 'CN_A' &&
      activeInst.market !== 'HK' &&
      activeInst.market !== 'US'
    ) {
      return;
    }
    if (isEtfInstrument(activeInst)) return;
    void loadCompanyFundamentals(activeInst);
  }, [detailsVisible, activeInst, loadCompanyFundamentals]);

  const filterActive = flagFilter !== 'ALL';

  const visibleById = useMemo(() => {
    const filtered = filterWatchlist(collectionInstruments, watchlistMeta, {
      tab: 'ALL',
      flagFilter,
      query: '',
    });
    const map = new Map<string, Instrument>();
    for (const item of filtered) map.set(item.id, item);
    return map;
  }, [collectionInstruments, watchlistMeta, flagFilter]);

  const uncategorizedItems = useMemo(() => {
    if (!activeCollection) return [];
    const base = getUncategorizedInstruments(activeCollection).filter((item) =>
      visibleById.has(item.id),
    );
    return sortWatchlist(base, watchlistMeta, quotes, sortKey, sortDir);
  }, [activeCollection, visibleById, watchlistMeta, quotes, sortKey, sortDir]);

  const folderEntries = useMemo(() => {
    return folders.map((folder, idx) => {
      const raw = folder.instrumentIds
        .map((id) => visibleById.get(id))
        .filter((item): item is Instrument => Boolean(item));
      const sorted = sortWatchlist(raw, watchlistMeta, quotes, sortKey, sortDir);
      return { folder, idx, items: sorted };
    });
  }, [folders, visibleById, watchlistMeta, quotes, sortKey, sortDir]);

  const grouping: WatchlistGrouping = uiState.watchlistGrouping ?? 'custom';
  // Rows reorder by drag in list order only (not while sorted by a column or bucketed by market).
  const canReorder = sortKey === 'custom' && grouping !== 'market';
  const columns = useMemo(
    () => resolveWatchlistColumns(uiState),
    [uiState.watchlistColumns, uiState.watchlistShowChange],
  );
  const showLogo = uiState.watchlistShowLogo !== false;

  // 不分组 / 按市场: every visible item regardless of folder, in list order.
  const flatItems = useMemo(() => {
    if (grouping === 'custom') return [];
    const base = collectionInstruments.filter((item) => visibleById.has(item.id));
    return sortWatchlist(base, watchlistMeta, quotes, sortKey, sortDir);
  }, [grouping, collectionInstruments, visibleById, watchlistMeta, quotes, sortKey, sortDir]);

  const marketBuckets = useMemo(
    () => (grouping === 'market' ? groupWatchlist(flatItems, watchlistMeta, 'market', []) : []),
    [grouping, flatItems, watchlistMeta],
  );
  const collapsedGroupKeys = useMemo(
    () => new Set(uiState.collapsedGroups ?? []),
    [uiState.collapsedGroups],
  );
  const wlFontScale = useMemo(() => {
    const labSize = loadThemeLabState().fonts.uiFontSize;
    const baseSize =
      labSize ?? (settings.uiScale === 90 ? 12 : settings.uiScale === 110 ? 13 : 12.5);
    const smPx = parseFloat(resolveUiFontScale(baseSize).sm);
    return Number.isFinite(smPx) && smPx > 12 ? smPx / 12 : 1;
  }, [settings.uiScale, themeLabRev]);
  const colWidths = useMemo(
    () =>
      computeWatchlistColumnWidths(
        Array.from(visibleById.values()),
        watchlistMeta,
        quotes,
        columns,
        wlFontScale,
      ),
    [visibleById, watchlistMeta, quotes, columns, wlFontScale],
  );

  useEffect(() => {
    const el = tableScrollRef.current;
    if (!el) return;
    const sync = () => {
      setCanPanX(el.scrollWidth > el.clientWidth + 1);
    };
    sync();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [colWidths.tableMinWidth, resizingWidth, uiState.watchlistWidth, sidebarTab]);

  const handleManualRefresh = async () => {
    await refreshQuotes();
  };

  const handleSortClick = (key: WatchlistSortKey) => {
    if (sortKey !== key) {
      setSortKey(key);
      setSortDir(key === 'symbol' ? 'asc' : 'desc');
    } else if (
      (key === 'symbol' && sortDir === 'asc') ||
      (key !== 'symbol' && sortDir === 'desc')
    ) {
      setSortDir(key === 'symbol' ? 'desc' : 'asc');
    } else {
      setSortKey('custom');
      setSortDir('desc');
    }
  };

  const renderSortIcon = (key: WatchlistSortKey) => {
    if (sortKey !== key) return null;
    return sortDir === 'asc' ? <ArrowUp size={10} /> : <ArrowDown size={10} />;
  };

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = uiState.watchlistWidth;
    document.body.classList.add('wl-resizing');

    const onMove = (mv: MouseEvent) => {
      const maxW = Math.min(560, Math.max(360, Math.floor(window.innerWidth * 0.55)));
      const next = Math.max(200, Math.min(maxW, startW + (startX - mv.clientX)));
      setResizingWidth(next);
    };
    const cleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', cleanup);
      window.removeEventListener('blur', cleanup);
      document.body.classList.remove('wl-resizing');
      const finalW = widthRef.current;
      setResizingWidth(null);
      updateUiState({ watchlistWidth: finalW });
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', cleanup);
    window.addEventListener('blur', cleanup);
  };

  const startDetailsResize = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startY = e.clientY;
    const startH =
      detailsCardRef.current?.getBoundingClientRect().height ??
      uiState.watchlistDetailsHeight ??
      196;
    detailsHRef.current = Math.round(startH);
    document.body.classList.add('wl-resizing-y');

    const onMove = (mv: MouseEvent) => {
      const sidebarH = sidebarRef.current?.clientHeight ?? window.innerHeight - 100;
      const maxH = Math.max(240, Math.floor(sidebarH - 140));
      const next = Math.round(Math.max(84, Math.min(maxH, startH + (startY - mv.clientY))));
      detailsHRef.current = next;
      setResizingDetailsH(next);
    };
    const cleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', cleanup);
      window.removeEventListener('blur', cleanup);
      document.body.classList.remove('wl-resizing-y');
      const finalH = detailsHRef.current;
      setResizingDetailsH(null);
      if (typeof finalH === 'number' && Number.isFinite(finalH)) {
        updateUiState({ watchlistDetailsHeight: finalH });
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', cleanup);
    window.addEventListener('blur', cleanup);
  };

  const handleTableMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const el = tableScrollRef.current;
    if (!el) return;
    const target = e.target as HTMLElement | null;
    if (!target || target.closest('input, textarea, select')) return;

    // One gesture, two meanings: mostly-vertical moves on a row reorder it,
    // mostly-horizontal moves pan the table when it is wider than the sidebar.
    const rowEl = target.closest<HTMLElement>('[data-wl-row-id]');
    const dragId = canReorder && rowEl ? rowEl.dataset.wlRowId ?? null : null;
    const canPan = el.scrollWidth > el.clientWidth + 1;
    if (!dragId && !canPan) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const startScrollLeft = el.scrollLeft;
    let mode: 'pan' | 'drag' | null = null;
    let lastX = startX;
    let lastY = startY;
    let overRow: { id: string; pos: 'before' | 'after' } | null = null;
    let overFolder: string | null = null;
    let raf = 0;

    const updateDropTarget = () => {
      const hit = document.elementFromPoint(lastX, lastY) as HTMLElement | null;
      const hitRow = hit?.closest<HTMLElement>('[data-wl-row-id]');
      const hitFolder = hit?.closest<HTMLElement>('[data-wl-folder-id]');
      overRow = null;
      overFolder = null;
      if (hitRow && hitRow.dataset.wlRowId && hitRow.dataset.wlRowId !== dragId) {
        const rect = hitRow.getBoundingClientRect();
        overRow = {
          id: hitRow.dataset.wlRowId,
          pos: lastY - rect.top < rect.height / 2 ? 'before' : 'after',
        };
      } else if (hitFolder && hitFolder.dataset.wlFolderId) {
        overFolder = hitFolder.dataset.wlFolderId;
      }
      setDragOverRow(overRow);
      setDragOverFolderId(overFolder);
    };

    // Auto-scroll while the pointer sits near the top/bottom edge of the list.
    const autoScroll = () => {
      raf = 0;
      if (mode !== 'drag') return;
      const rect = el.getBoundingClientRect();
      const edge = 28;
      let dy = 0;
      if (lastY < rect.top + edge) dy = -Math.ceil((rect.top + edge - lastY) / 3);
      else if (lastY > rect.bottom - edge) dy = Math.ceil((lastY - (rect.bottom - edge)) / 3);
      if (dy !== 0) {
        el.scrollTop += dy;
        updateDropTarget();
        raf = requestAnimationFrame(autoScroll);
      }
    };

    const onMove = (mv: MouseEvent) => {
      lastX = mv.clientX;
      lastY = mv.clientY;
      const dx = mv.clientX - startX;
      const dy = mv.clientY - startY;
      if (!mode) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 4) return;
        if (dragId && (Math.abs(dy) >= Math.abs(dx) || !canPan)) {
          mode = 'drag';
          setDraggedId(dragId);
          document.body.classList.add('wl-row-dragging');
        } else if (canPan) {
          mode = 'pan';
          setIsPanningX(true);
        } else {
          return;
        }
        didPanRef.current = true;
      }
      if (mode === 'pan') {
        el.scrollLeft = startScrollLeft - dx;
      } else {
        updateDropTarget();
        if (!raf) raf = requestAnimationFrame(autoScroll);
      }
    };

    const onUp = (ev: Event) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('blur', onUp);
      if (raf) cancelAnimationFrame(raf);
      if (mode === 'drag' && dragId && ev.type === 'mouseup') {
        if (overRow) reorderWatchlistItems(dragId, overRow.id, overRow.pos, grouping === 'none');
        else if (overFolder) moveInstrumentFolder(dragId, overFolder);
      }
      if (mode === 'drag') {
        document.body.classList.remove('wl-row-dragging');
        setDraggedId(null);
        setDragOverRow(null);
        setDragOverFolderId(null);
      }
      if (mode === 'pan') setIsPanningX(false);
      if (mode) {
        window.setTimeout(() => {
          didPanRef.current = false;
        }, 0);
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('blur', onUp);
  };

  const handleTableWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = tableScrollRef.current;
    if (!el || el.scrollWidth <= el.clientWidth + 1) return;
    if (e.shiftKey && Math.abs(e.deltaY) > 0 && Math.abs(e.deltaX) === 0) {
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    }
  };

  const copyText = (text: string) => {
    void navigator.clipboard?.writeText(text);
  };

  const buildSymbolMenuNodes = (item: Instrument): ContextMenuNode[] => {
    const meta = watchlistMeta[item.id];
    const q = quotes[item.id];
    const prec = getEffectivePrecision(item, meta);
    const currentFolder = folders.find((f) => f.instrumentIds.includes(item.id));
    const otherLists = watchlists.filter((w) => w.id !== activeCollection?.id);

    const nodes: ContextMenuNode[] = [
      {
        type: 'item',
        key: 'open-current',
        label: '在当前图表打开',
        rightHint: activeSlot.slotId.replace('slot-', '#'),
        onClick: () => setSlotInstrument(activeSlot.slotId, item),
      },
      {
        type: 'item',
        key: 'open-new-tab',
        label: '在新标签页中打开',
        icon: <Plus size={13} />,
        rightHint: '中键',
        onClick: () => openInstrumentInNewTab(item),
      },
      {
        type: 'item',
        key: 'open-orderbook',
        label: '查看盘口深度',
        icon: <BookOpen size={13} />,
        onClick: () => {
          setSlotInstrument(activeSlot.slotId, item);
          setSidebarTab('orderbook');
        },
      },
      {
        type: 'submenu',
        key: 'open-split',
        label: '在分屏中打开',
        icon: <Columns2 size={13} />,
        items: slots.map((s, idx) => ({
          key: s.slotId,
          label: `图表 ${idx + 1} · ${s.instrument.symbol}`,
          active: s.instrument.id === item.id,
          onClick: () => openInstrumentInSlot(idx, item),
        })),
      },
      { type: 'separator', key: 'sep-1' },
      {
        type: 'item',
        key: 'toggle-pin',
        label: meta?.pinned ? '取消置顶' : '置顶品种',
        icon: meta?.pinned ? <PinOff size={13} /> : <Pin size={13} />,
        onClick: () => updateWatchlistMeta(item.id, { pinned: !meta?.pinned }),
      },
      {
        type: 'flags',
        key: 'flags',
        activeFlag: meta?.flag,
        onSelect: (flag) => updateWatchlistMeta(item.id, { flag }),
      },
      {
        type: 'submenu',
        key: 'move-folder',
        label: '移动到分类文件夹',
        icon: <FolderInput size={13} />,
        items: [
          ...folders.map((f) => ({
            key: `fld:${f.id}`,
            label: f.name,
            active: currentFolder?.id === f.id,
            onClick: () => moveInstrumentFolder(item.id, f.id),
          })),
          {
            key: 'fld:top',
            label: '移出文件夹',
            active: !currentFolder,
            onClick: () => moveInstrumentFolder(item.id, null),
          },
        ],
      },
    ];

    if (otherLists.length > 0) {
      nodes.push({
        type: 'submenu',
        key: 'add-other-wl',
        label: '添加到其他自选表',
        icon: <ListPlus size={13} />,
        items: otherLists.map((wl) => ({
          key: `wl:${wl.id}`,
          label: wl.name,
          active: wl.instruments.some((x) => x.id === item.id),
          onClick: () => {
            addInstrumentToOtherWatchlist(wl.id, item);
          },
        })),
      });
    }

    nodes.push(
      {
        type: 'item',
        key: 'edit-meta',
        label: '小数精度与备注...',
        icon: <SlidersHorizontal size={13} />,
        onClick: () => setEditingItem(item),
      },
      { type: 'separator', key: 'sep-2' },
      {
        type: 'item',
        key: 'copy-symbol',
        label: '复制品种代码',
        icon: <Copy size={13} />,
        rightHint: item.symbol,
        onClick: () => copyText(item.symbol),
      },
      {
        type: 'item',
        key: 'copy-quote',
        label: '复制名称与报价',
        icon: <Copy size={13} />,
        onClick: () => {
          const line = q
            ? `${item.name} (${item.symbol}) ${q.price.toFixed(prec)} (${q.changePercent >= 0 ? '+' : ''}${q.changePercent.toFixed(2)}%)`
            : `${item.name} (${item.symbol})`;
          copyText(line);
        },
      },
      {
        type: 'item',
        key: 'refresh-one',
        label: '立即刷新行情',
        icon: <RefreshCw size={13} />,
        onClick: () => void handleManualRefresh(),
      },
      { type: 'separator', key: 'sep-3' },
      {
        type: 'item',
        key: 'delete',
        label: '从当前自选表移除',
        icon: <Trash2 size={13} />,
        danger: true,
        onClick: () => removeFromWatchlist(item.id),
      },
    );

    return nodes;
  };

  const buildFolderMenuNodes = (
    folder: WatchlistFolder,
    idx: number,
  ): ContextMenuNode[] => [
    {
      type: 'item',
      key: 'toggle',
      label: folder.collapsed ? '展开分类' : '收起分类',
      icon: folder.collapsed ? <FolderOpen size={13} /> : <Folder size={13} />,
      onClick: () => toggleFolderCollapsed(folder.id),
    },
    {
      type: 'item',
      key: 'rename',
      label: '重命名分类',
      icon: <Edit3 size={13} />,
      onClick: () => {
        setRenamingFolderId(folder.id);
        setRenameFolderText(folder.name);
      },
    },
    {
      type: 'item',
      key: 'move-up',
      label: '上移分类',
      icon: <ChevronUp size={13} />,
      disabled: idx === 0,
      onClick: () => moveFolder(folder.id, 'up'),
    },
    {
      type: 'item',
      key: 'move-down',
      label: '下移分类',
      icon: <ChevronDown size={13} />,
      disabled: idx >= folders.length - 1,
      onClick: () => moveFolder(folder.id, 'down'),
    },
    { type: 'separator', key: 'sep-f1' },
    {
      type: 'item',
      key: 'del-keep',
      label: '解散分类',
      icon: <Trash2 size={13} />,
      onClick: () => deleteFolder(folder.id, false),
    },
    {
      type: 'item',
      key: 'del-all',
      label: '删除分类及组内品种',
      icon: <Trash2 size={13} />,
      danger: true,
      onClick: () => deleteFolder(folder.id, true),
    },
  ];

  if (!uiState.watchlistOpen) return null;

  const renderRow = (item: Instrument) => {
    const q = quotes[item.id];
    const meta = watchlistMeta[item.id];
    const isSelected = activeInst.id === item.id;
    const precision = getEffectivePrecision(item, meta);
    const pct = q?.changePercent ?? 0;
    const color = !q
      ? 'var(--text-muted)'
      : pct > 0
        ? 'var(--up-color)'
        : pct < 0
          ? 'var(--down-color)'
          : 'var(--text-secondary)';
    const flash = settings.priceFlashEnabled ? flashMap[item.id] : undefined;
    const flashClass = flash === 'up' ? 'flash-up' : flash === 'down' ? 'flash-down' : '';
    const dragClass =
      dragOverRow?.id === item.id
        ? dragOverRow.pos === 'before'
          ? 'drag-over-top'
          : 'drag-over-bottom'
        : '';

    const flagColor = meta?.flag ? WATCHLIST_FLAG_COLORS[meta.flag]?.color : undefined;
    const labelMode: WatchlistLabelMode = uiState.watchlistLabelMode ?? 'smart';
    const displayLabel = getDisplayLabel(item, labelMode);
    const changeAmt = q ? q.change : 0;
    const signedChange = q
      ? `${changeAmt >= 0 ? '+' : ''}${changeAmt.toFixed(precision)}`
      : '--';

    return (
      <div
        key={item.id}
        className={`wl-row ${isSelected ? 'active' : ''} ${flashClass} ${dragClass} ${draggedId === item.id ? 'wl-row-dragged' : ''}`}
        data-wl-row-id={item.id}
        onClick={(e) => {
          if (e.ctrlKey || e.metaKey) {
            openInstrumentInNewTab(item);
          } else {
            setSlotInstrument(activeSlot.slotId, item);
          }
        }}
        onMouseDown={(e) => {
          if (e.button === 1) {
            e.preventDefault();
            openInstrumentInNewTab(item);
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setContextMenu({ kind: 'symbol', x: e.clientX, y: e.clientY, item });
        }}
      >
        {flagColor && (
          <span
            className="wl-flag-ribbon"
            style={{ borderColor: `${flagColor} transparent transparent transparent` }}
          />
        )}

        <div className="wl-sym-cell">
          {showLogo && <SymbolIcon instrument={item} size={18} />}
          {(() => {
            const pair =
              item.market === 'CRYPTO' && displayLabel === item.symbol
                ? splitCryptoPair(displayLabel)
                : null;
            return pair ? (
              <span className="wl-sym-label" data-tip-overflow data-tip={displayLabel}>
                {pair.base}
                <span className="wl-sym-quote">{pair.quote}</span>
              </span>
            ) : (
              <span className="wl-sym-label" data-tip-overflow data-tip={displayLabel}>
                {displayLabel}
              </span>
            );
          })()}
          {meta?.pinned && (
            <Pin size={9.5} style={{ color: 'var(--accent-text)', flexShrink: 0 }} />
          )}
          {meta?.note && (
            <StickyNote size={9.5} style={{ color: 'var(--amber)', flexShrink: 0 }} />
          )}
        </div>

        {columns.map((key) => {
          switch (key) {
            case 'price':
              return (
                <div
                  key={key}
                  className="wl-num mono wl-col-price"
                  style={{ color: q ? 'var(--text-primary)' : 'var(--text-muted)' }}
                >
                  {q ? q.price.toFixed(precision) : '--'}
                </div>
              );
            case 'change':
              return (
                <div key={key} className="wl-num mono wl-col-chg" style={{ color }}>
                  {signedChange}
                </div>
              );
            case 'pct':
              return (
                <div key={key} className="wl-pct mono wl-col-pct" style={{ color }}>
                  {q ? `${signedFixed(pct, 2)}%` : '--'}
                </div>
              );
            case 'volume':
              return (
                <div
                  key={key}
                  className="wl-num mono wl-col-volume"
                  style={{ color: q?.volume ? 'var(--text-secondary)' : 'var(--text-muted)' }}
                >
                  {formatWatchlistVolume(q?.volume)}
                </div>
              );
            case 'extended': {
              const ext = getExtendedChangePercent(item, q);
              return (
                <div key={key} className="wl-pct mono wl-col-extended" style={{ color: changeColor(ext) }}>
                  {ext === null ? '--' : `${signedFixed(ext, 2)}%`}
                </div>
              );
            }
          }
        })}
      </div>
    );
  };

  // Active Symbol Details
  const activeQuote = quotes[activeInst.id];
  const activePrec = getEffectivePrecision(activeInst, activeMeta);
  const activePct = activeQuote?.changePercent ?? 0;
  const activeColor = !activeQuote
    ? 'var(--text-secondary)'
    : activePct > 0
      ? 'var(--up-color)'
      : activePct < 0
        ? 'var(--down-color)'
        : 'var(--text-secondary)';
  const activeBg = !activeQuote
    ? 'var(--bg-subtle)'
    : activePct > 0
      ? 'var(--up-soft)'
      : activePct < 0
        ? 'var(--down-soft)'
        : 'var(--bg-subtle)';
  const dayLow = activeQuote?.low ?? activeQuote?.price ?? 0;
  const dayHigh = activeQuote?.high ?? activeQuote?.price ?? 0;
  const rangeBar = activeQuote
    ? computeDayRangeBar(activeQuote.prevClose, dayLow, dayHigh, activeQuote.price)
    : null;
  const activeExtQuote =
    activeInst.market === 'US' && activeQuote?.extendedQuote && activeQuote.extendedQuote.price > 0
      ? activeQuote.extendedQuote
      : undefined;
  const extChgRaw = activeExtQuote?.change ?? 0;
  const extChg =
    Math.abs(extChgRaw) < Math.pow(10, -activePrec) * 0.5 ? 0 : extChgRaw;
  const extPctRaw = activeExtQuote?.changePercent ?? 0;
  const extPct = Math.abs(extPctRaw) < 0.005 ? 0 : extPctRaw;
  const extColor =
    extChgRaw > 0
      ? 'var(--up-color)'
      : extChgRaw < 0
        ? 'var(--down-color)'
        : 'var(--text-secondary)';
  const extBg =
    extChgRaw > 0
      ? 'var(--up-soft)'
      : extChgRaw < 0
        ? 'var(--down-soft)'
        : 'var(--bg-subtle)';
  const activeCurrency = getInstrumentCurrency(activeInst);
  const rawMarketStatus = getMarketStatusInfo(activeInst, statusClock);
  const displayMarketStatus =
    rawMarketStatus &&
    activeExtQuote &&
    (rawMarketStatus.kind === 'pre' ||
      rawMarketStatus.kind === 'post' ||
      rawMarketStatus.kind === 'overnight')
      ? { kind: 'closed' as const, label: '盘中已收盘' }
      : rawMarketStatus;
  const activeVol = activeQuote?.volume ?? 0;
  const hasVolCompare = isVolumeComparisonCompatible(activeVol, dailyAnalytics?.avgVolume30);

  return (
    <aside
      ref={sidebarRef}
      className="watchlist-sidebar"
      style={{ width: resizingWidth ?? uiState.watchlistWidth }}
    >
      <div
        className={`wl-resizer ${resizingWidth !== null ? 'dragging' : ''}`}
        onMouseDown={startResize}
        onDoubleClick={() =>
          updateUiState({ watchlistWidth: DEFAULT_UI_STATE.watchlistWidth })
        }
      />

      <div className="wl-mode-tabs">
        <SegmentedControl
          value={sidebarTab}
          onChange={setSidebarTab}
          size="md"
          fullWidth
          ariaLabel="侧栏视图切换"
          options={[
            { value: 'watchlist', label: '行情' },
            { value: 'orderbook', label: '盘口' },
            { value: 'company', label: '公司' },
          ]}
        />
      </div>

      {sidebarTab === 'company' ? (
        <CompanySidebarPanel />
      ) : sidebarTab === 'orderbook' ? (
        <OrderBookSidebarPanel />
      ) : (
        <>
      {/* Single Clean Header with Multi-Watchlist Switcher */}
      <div className="wl-header">
        <div className="dropdown-anchor" ref={listAnchorRef} style={{ minWidth: 0, flex: 1 }}>
          <button
            className="wl-switcher-btn"
            onClick={() => setListDropdownOpen(!listDropdownOpen)}
          >
            <span
              style={{
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {activeCollection?.name ?? '主自选'}
            </span>
            <span style={{ display: 'inline-flex', color: 'var(--text-muted)' }}>
              <ChevronDownSmallIcon />
            </span>
          </button>

          {listDropdownOpen && (
            <>
              <div className="dropdown-menu" style={{ minWidth: 236, zIndex: 120 }}>
                {watchlists.map((wl) => {
                  const isCurrent = wl.id === activeCollection?.id;
                  return (
                    <div
                      key={wl.id}
                      className={`dropdown-item ${isCurrent ? 'active' : ''}`}
                      style={{ cursor: 'pointer', padding: '5px 8px' }}
                      onClick={() => {
                        if (renamingListId === wl.id) return;
                        setActiveWatchlist(wl.id);
                        setListDropdownOpen(false);
                      }}
                    >
                      {renamingListId === wl.id ? (
                        <input
                          autoFocus
                          value={renameListText}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setRenameListText(e.target.value)}
                          onBlur={() => {
                            if (renameListText.trim()) renameWatchlist(wl.id, renameListText);
                            setRenamingListId(null);
                          }}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter' && renameListText.trim()) {
                              renameWatchlist(wl.id, renameListText);
                              setRenamingListId(null);
                            } else if (e.key === 'Escape') {
                              setRenamingListId(null);
                            }
                          }}
                          style={{ flex: 1, padding: '2px 6px', fontSize: 'var(--ui-font-sm)' }}
                        />
                      ) : (
                        <>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                            {isCurrent && <Check size={12} color="var(--accent-text)" />}
                            <span
                              style={{
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {wl.name}
                            </span>
                          </span>
                          <div
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              className="wl-icon-btn"
                              style={{ width: 20, height: 20 }}
                              onClick={() => {
                                setRenamingListId(wl.id);
                                setRenameListText(wl.name);
                              }}
                            >
                              <Edit3 size={11} />
                            </button>
                            <button
                              className="wl-icon-btn"
                              style={{ width: 20, height: 20 }}
                              data-tip="复制为新自选表"
                              onClick={() => {
                                createWatchlist(`${wl.name} 副本`, wl.id);
                                setListDropdownOpen(false);
                              }}
                            >
                              <Copy size={11} />
                            </button>
                            {watchlists.length > 1 && (
                              <button
                                className="wl-icon-btn danger-hover"
                                style={{ width: 20, height: 20 }}
                                onClick={() => deleteWatchlist(wl.id)}
                              >
                                <Trash2 size={11} />
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}

                <div className="context-menu-sep" />

                {creating === 'list' ? (
                  <input
                    autoFocus
                    className="wl-menu-input"
                    value={newListName}
                    onChange={(e) => setNewListName(e.target.value)}
                    placeholder="自选表名称"
                    onBlur={() => setCreating(null)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newListName.trim()) {
                        createWatchlist(newListName);
                        setNewListName('');
                        setCreating(null);
                        setListDropdownOpen(false);
                      } else if (e.key === 'Escape') {
                        setCreating(null);
                      }
                    }}
                  />
                ) : (
                  <button className="dropdown-item" onClick={() => setCreating('list')}>
                    新建自选表
                  </button>
                )}
                {creating === 'folder' ? (
                  <input
                    autoFocus
                    className="wl-menu-input"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder="分组名称"
                    onBlur={() => setCreating(null)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newFolderName.trim()) {
                        createFolder(newFolderName);
                        setNewFolderName('');
                        setCreating(null);
                        setListDropdownOpen(false);
                      } else if (e.key === 'Escape') {
                        setCreating(null);
                      }
                    }}
                  />
                ) : (
                  <button className="dropdown-item" onClick={() => setCreating('folder')}>
                    新建分组
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        <div className="wl-header-actions">
          <button
            className="wl-icon-btn wl-head-btn"
            aria-label="添加品种"
            onClick={() => setSearchOpen(true)}
          >
            <AddSymbolIcon />
          </button>
          <div className="dropdown-anchor" ref={settingsAnchorRef}>
            <button
              className={`wl-icon-btn wl-head-btn ${settingsMenuOpen ? 'active' : ''}`}
              aria-label="列表设置"
              aria-expanded={settingsMenuOpen}
              onClick={() => setSettingsMenuOpen(!settingsMenuOpen)}
            >
              <MoreIcon />
            </button>
            {settingsMenuOpen && (
              <div className="dropdown-menu align-right wl-settings-menu">
                <div className="wl-settings-section">分组</div>
                {GROUPING_OPTIONS.map((opt) => {
                  const selected = grouping === opt.val;
                  return (
                    <button
                      key={opt.val}
                      className="dropdown-item wl-settings-item"
                      role="menuitemradio"
                      aria-checked={selected}
                      onClick={() => updateUiState({ watchlistGrouping: opt.val })}
                    >
                      <span className="wl-settings-check">{selected && <Check size={13} />}</span>
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
                <div className="context-menu-sep" />
                <div className="wl-settings-section">列</div>
                {(Object.keys(COLUMN_LABELS) as WatchlistColumnKey[]).map((key) => {
                  const on = columns.includes(key);
                  return (
                    <button
                      key={key}
                      className="dropdown-item wl-settings-item"
                      role="menuitemcheckbox"
                      aria-checked={on}
                      onClick={() =>
                        updateUiState({
                          watchlistColumns: on
                            ? columns.filter((k) => k !== key)
                            : [...columns, key],
                        })
                      }
                    >
                      <span className="wl-settings-check">{on && <Check size={13} />}</span>
                      <span>{COLUMN_LABELS[key]}</span>
                    </button>
                  );
                })}
                <div className="context-menu-sep" />
                <div className="wl-settings-section">商品显示</div>
                <button
                  className="dropdown-item wl-settings-item"
                  role="menuitemcheckbox"
                  aria-checked={showLogo}
                  onClick={() => updateUiState({ watchlistShowLogo: !showLogo })}
                >
                  <span className="wl-settings-check">{showLogo && <Check size={13} />}</span>
                  <span>Logo</span>
                </button>
                {LABEL_MODE_OPTIONS.map((opt) => {
                  const selected = (uiState.watchlistLabelMode ?? 'smart') === opt.val;
                  return (
                    <button
                      key={opt.val}
                      className="dropdown-item wl-settings-item"
                      role="menuitemradio"
                      aria-checked={selected}
                      onClick={() => updateUiState({ watchlistLabelMode: opt.val })}
                    >
                      <span className="wl-settings-check">{selected && <Check size={13} />}</span>
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Minimal Flag Filter Strip (shown only when flagged items exist) */}
      {anyFlagged && (
        <div className="wl-flag-strip">
          <span>旗标筛选</span>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            {FLAG_ORDER.map((flag) => (
              <button
                key={flag}
                className={`flag-dot-btn ${flagFilter === flag ? 'active' : ''}`}
                style={{
                  width: 11,
                  height: 11,
                  backgroundColor: WATCHLIST_FLAG_COLORS[flag].color,
                }}
                onClick={() => setFlagFilter(flagFilter === flag ? 'ALL' : flag)}
              />
            ))}
            {flagFilter !== 'ALL' && (
              <button
                className="wl-icon-btn"
                style={{ width: 16, height: 16 }}
                onClick={() => setFlagFilter('ALL')}
              >
                <X size={10} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Unified Scroll Viewport (Sticky Header + Watchlist Tree Body) */}
      <div
        ref={tableScrollRef}
        className={`wl-table-scroll ${canPanX ? 'wl-pan-ready' : ''} ${isPanningX ? 'wl-panning' : ''}`}
        onMouseDown={handleTableMouseDown}
        onWheel={handleTableWheel}
        onClickCapture={(e) => {
          if (didPanRef.current) {
            e.preventDefault();
            e.stopPropagation();
            didPanRef.current = false;
          }
        }}
      >
        <div
          className="wl-table-inner"
          style={
            {
              '--wl-col-price': `${colWidths.price}px`,
              '--wl-col-chg': `${colWidths.change}px`,
              '--wl-col-pct': `${colWidths.pct}px`,
              '--wl-col-volume': `${colWidths.volume}px`,
              '--wl-col-extended': `${colWidths.extended}px`,
              '--wl-table-min-w': `${colWidths.tableMinWidth}px`,
            } as React.CSSProperties
          }
        >
          {/* Sortable 4-Column TradingView Header */}
          <div className="wl-table-head">
            <div className="wl-col-sym">
              <button
                className={`wl-sort-btn ${sortKey === 'symbol' ? 'active' : ''}`}
                onClick={() => handleSortClick('symbol')}
              >
                <span>商品</span>
                {renderSortIcon('symbol')}
              </button>
            </div>
            {columns.map((key) => {
              const sortable: WatchlistSortKey | null =
                key === 'price' ? 'price' : key === 'pct' ? 'changePercent' : null;
              const colClass =
                key === 'change' ? 'wl-col-chg' : key === 'volume' ? 'wl-col-volume' : key === 'extended' ? 'wl-col-extended' : `wl-col-${key}`;
              const label = key === 'pct' ? '涨跌%' : key === 'extended' ? '盘前后%' : COLUMN_LABELS[key];
              return (
                <div key={key} className={`${colClass} wl-head-right`}>
                  {sortable ? (
                    <button
                      className={`wl-sort-btn ${sortKey === sortable ? 'active' : ''}`}
                      onClick={() => handleSortClick(sortable)}
                    >
                      <span>{label}</span>
                      {renderSortIcon(sortable)}
                    </button>
                  ) : (
                    label
                  )}
                </div>
              );
            })}
          </div>

          {/* Watchlist Tree Body (Uncategorized + Collapsible Category Folders) */}
          <div className="wl-list">
        {visibleById.size === 0 && folders.length === 0 ? (
          <div
            style={{
              padding: 28,
              textAlign: 'center',
              color: 'var(--text-muted)',
              fontSize: 'var(--ui-font-sm)',
            }}
          >
            暂无品种
          </div>
        ) : (
          grouping === 'none' ? (
            flatItems.length > 0 ? (
              flatItems.map(renderRow)
            ) : (
              <div className="wl-empty">无匹配品种</div>
            )
          ) : grouping === 'market' ? (
            marketBuckets.length > 0 ? (
              marketBuckets.map((bucket) => {
                const isCollapsed = !filterActive && collapsedGroupKeys.has(bucket.key);
                return (
                  <div key={bucket.key}>
                    <div
                      className="wl-folder-row"
                      onClick={() => toggleCollapsedGroup(bucket.key)}
                    >
                      <div className="wl-folder-title">
                        {isCollapsed ? (
                          <ChevronRight size={13} color="var(--text-muted)" />
                        ) : (
                          <ChevronDown size={13} color="var(--text-muted)" />
                        )}
                        <span>{bucket.label}</span>
                      </div>
                    </div>
                    {!isCollapsed && (
                      <div className="wl-folder-children">{bucket.items.map(renderRow)}</div>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="wl-empty">无匹配品种</div>
            )
          ) : (
          <>
            {uncategorizedItems.map(renderRow)}

            {folderEntries.map(({ folder, idx, items }) => {
              if (filterActive && items.length === 0) return null;
              const isCollapsed = filterActive ? false : Boolean(folder.collapsed);
              const isDragTarget = dragOverFolderId === folder.id;

              return (
                <div key={folder.id}>
                  <div
                    className={`wl-folder-row ${isDragTarget ? 'drag-over' : ''}`}
                    data-wl-folder-id={folder.id}
                    onClick={() => toggleFolderCollapsed(folder.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setContextMenu({
                        kind: 'folder',
                        x: e.clientX,
                        y: e.clientY,
                        folder,
                        idx,
                      });
                    }}
                  >
                    <div className="wl-folder-title">
                      {isCollapsed ? (
                        <ChevronRight size={13} color="var(--text-muted)" />
                      ) : (
                        <ChevronDown size={13} color="var(--text-muted)" />
                      )}

                      {renamingFolderId === folder.id ? (
                        <input
                          autoFocus
                          value={renameFolderText}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setRenameFolderText(e.target.value)}
                          onBlur={() => {
                            if (renameFolderText.trim()) {
                              renameFolder(folder.id, renameFolderText);
                            }
                            setRenamingFolderId(null);
                          }}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter' && renameFolderText.trim()) {
                              renameFolder(folder.id, renameFolderText);
                              setRenamingFolderId(null);
                            } else if (e.key === 'Escape') {
                              setRenamingFolderId(null);
                            }
                          }}
                          style={{ width: 110, padding: '1px 5px', fontSize: 'var(--ui-font-sm)' }}
                        />
                      ) : (
                        <span
                          style={{
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {folder.name}
                        </span>
                      )}

                    </div>

                    <div
                      className="wl-folder-actions"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        className="wl-icon-btn"
                        style={{ width: 20, height: 20 }}
                        onClick={() => {
                          setRenamingFolderId(folder.id);
                          setRenameFolderText(folder.name);
                        }}
                      >
                        <Edit3 size={11} />
                      </button>
                      <button
                        className="wl-icon-btn"
                        style={{ width: 20, height: 20 }}
                        onClick={() => deleteFolder(folder.id, false)}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>

                  {!isCollapsed && (
                    <div className="wl-folder-children">
                      {items.length === 0 ? (
                        <div
                          style={{
                            padding: '7px 10px',
                            fontSize: 'var(--ui-font-xs)',
                            color: 'var(--text-muted)',
                            borderBottom: '1px solid var(--border-row)',
                          }}
                        >
                          空分类
                        </div>
                      ) : (
                        items.map(renderRow)
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {filterActive && visibleById.size === 0 && (
              <div
                style={{
                  padding: 24,
                  textAlign: 'center',
                  color: 'var(--text-muted)',
                  fontSize: 'var(--ui-font-sm)',
                }}
              >
                无匹配品种
              </div>
            )}
          </>
          )
        )}
          </div>
        </div>
      </div>

      {/* Collapsible & Resizable Bottom Symbol Details Strip */}
      <div
        ref={detailsCardRef}
        className={`symbol-details-card ${uiState.watchlistDetailsCollapsed ? 'collapsed' : ''} ${!uiState.watchlistDetailsCollapsed && (resizingDetailsH ?? uiState.watchlistDetailsHeight) ? 'has-custom-height' : ''}`}
        style={
          !uiState.watchlistDetailsCollapsed && (resizingDetailsH ?? uiState.watchlistDetailsHeight)
            ? { height: resizingDetailsH ?? uiState.watchlistDetailsHeight }
            : undefined
        }
      >
        {!uiState.watchlistDetailsCollapsed && (
          <div
            className={`sd-resizer ${resizingDetailsH !== null ? 'dragging' : ''}`}
            onMouseDown={startDetailsResize}
            onDoubleClick={() => updateUiState({ watchlistDetailsHeight: undefined })}
            aria-label="调整自选列表与详情区高度"
          />
        )}
        <div
          className="symbol-details-head"
          onClick={() =>
            updateUiState({
              watchlistDetailsCollapsed: !uiState.watchlistDetailsCollapsed,
            })
          }
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
            <SymbolIcon instrument={activeInst} size={uiState.watchlistDetailsCollapsed ? 18 : 24} />
            <strong
              style={{
                fontSize: 'var(--ui-font-size)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {activeInst.name}
            </strong>
            <span className="mono" style={{ fontSize: 'var(--ui-font-xs)', color: 'var(--text-muted)' }}>
              {activeInst.symbol}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            {uiState.watchlistDetailsCollapsed && activeQuote && (
              <>
                <span className="mono" style={{ fontSize: 'var(--ui-font-sm)', fontWeight: 600, color: activeColor }}>
                  {activeQuote.price.toFixed(activePrec)}
                </span>
                <span
                  className="pct-pill mono"
                  style={{ height: 18, minWidth: 48, color: activeColor, background: activeBg }}
                >
                  {activePct >= 0 ? '+' : ''}
                  {activePct.toFixed(2)}%
                </span>
              </>
            )}
            {uiState.watchlistDetailsCollapsed ? (
              <ChevronUp size={13} color="var(--text-muted)" />
            ) : (
              <ChevronDown size={13} color="var(--text-muted)" />
            )}
          </div>
        </div>

        {!uiState.watchlistDetailsCollapsed && (
          <div className="symbol-details-body">
            <div className="sd-identity">
              <div className="sd-identity-name-row">
                {activeIdentity.canOpenFundamentals ? (
                  <button
                    type="button"
                    className="sd-fullname-btn"
                    data-tip={`${activeIdentity.fullName} · 查看公司基本面`}
                    onClick={() => setFundamentalsDrawerOpen(true)}
                  >
                    <span className="sd-fullname-text">{activeIdentity.fullName}</span>
                    <ExternalLink size={11.5} className="sd-fullname-icon" aria-hidden="true" />
                  </button>
                ) : (
                  <span
                    className="sd-fullname-text"
                    data-tip={activeIdentity.fullName}
                    data-tip-overflow
                  >
                    {activeIdentity.fullName}
                  </span>
                )}
                {activeIdentity.exchange && (
                  <>
                    <span className="sd-identity-dot" aria-hidden="true">·</span>
                    <span className="sd-identity-exchange">{activeIdentity.exchange}</span>
                  </>
                )}
              </div>
              {activeIdentity.categories.length > 0 ? (
                <div
                  className="sd-identity-cats"
                  data-tip={activeIdentity.categories.join(' · ')}
                  data-tip-overflow
                >
                  {activeIdentity.categories.join(' · ')}
                </div>
              ) : activeIdentity.canOpenFundamentals && activeFundamentalsEntry?.loading ? (
                <div className="sd-identity-cats-skeleton" aria-hidden="true" />
              ) : null}
            </div>

            <div className="sd-price-block">
              <div className="sd-price-row">
                <div className="sd-price-left">
                  <span className="sd-main-price mono" style={{ color: activeColor }}>
                    {activeQuote ? activeQuote.price.toFixed(activePrec) : '--'}
                  </span>
                  {activeCurrency && <span className="sd-currency mono">{activeCurrency}</span>}
                </div>
                <div className="sd-main-delta">
                  <span className="sd-main-chg mono" style={{ color: activeColor }}>
                    {activeQuote
                      ? `${activeQuote.change >= 0 ? '+' : ''}${activeQuote.change.toFixed(activePrec)}`
                      : '--'}
                  </span>
                  <span className="pct-pill mono sd-main-pct" style={{ color: activeColor, background: activeBg }}>
                    {activeQuote ? `${activePct >= 0 ? '+' : ''}${activePct.toFixed(2)}%` : '--'}
                  </span>
                </div>
              </div>
              {displayMarketStatus && (
                <div className={`sd-status-row ${displayMarketStatus.kind}`}>
                  <span className="sd-status-dot" />
                  <span>{displayMarketStatus.label}</span>
                </div>
              )}
            </div>

            {activeExtQuote && (() => {
              const meta = EXT_SESSION_META[activeExtQuote.session];
              const SessionIcon = meta.Icon;
              return (
                <div className={`sd-ext-row ${activeExtQuote.session}`}>
                  <div className="sd-ext-left">
                    <span className={`sd-ext-session ${activeExtQuote.session}`}>
                      <SessionIcon className="sd-ext-icon" />
                      <span>{meta.label}</span>
                    </span>
                    <span className="sd-ext-price mono">
                      {activeExtQuote.price.toFixed(activePrec)}
                    </span>
                  </div>
                  <div className="sd-ext-delta">
                    <span className="sd-ext-chg mono" style={{ color: extColor }}>
                      {extChg >= 0 ? '+' : ''}
                      {extChg.toFixed(activePrec)}
                    </span>
                    <span
                      className="sd-ext-pct mono"
                      style={{ color: extColor, background: extBg }}
                    >
                      {extPct >= 0 ? '+' : ''}
                      {extPct.toFixed(2)}%
                    </span>
                  </div>
                </div>
              );
            })()}

            {activeMeta?.note && (
              <div className="sd-note">
                {activeMeta.note}
              </div>
            )}

            {activeQuote && (
              <>
                <div className="sd-range-wrap">
                  <div className="sd-range-labels">
                    <span className="mono">低 {dayLow.toFixed(activePrec)}</span>
                    <span className="sd-range-mid">昨收</span>
                    <span className="mono sd-range-hi">高 {dayHigh.toFixed(activePrec)}</span>
                  </div>
                  {rangeBar && (
                    <div className="range-track">
                      {/* Day range, split at the previous close */}
                      {rangeBar.lowPos < 50 && (
                        <div
                          className="range-seg down"
                          style={{
                            left: `${rangeBar.lowPos}%`,
                            width: `${Math.min(50, rangeBar.highPos) - rangeBar.lowPos}%`,
                          }}
                        />
                      )}
                      {rangeBar.highPos > 50 && (
                        <div
                          className="range-seg up"
                          style={{
                            left: `${Math.max(50, rangeBar.lowPos)}%`,
                            width: `${rangeBar.highPos - Math.max(50, rangeBar.lowPos)}%`,
                          }}
                        />
                      )}
                      {/* Today's move: previous close -> current price */}
                      <div
                        className={`range-move ${rangeBar.pricePos >= 50 ? 'up' : 'down'}`}
                        style={{
                          left: `${Math.min(50, rangeBar.pricePos)}%`,
                          width: `${Math.abs(rangeBar.pricePos - 50)}%`,
                        }}
                      />
                      <div className="range-center" />
                      <div
                        className={`range-thumb ${rangeBar.pricePos >= 50 ? 'up' : 'down'}`}
                        style={{ left: `${rangeBar.pricePos}%` }}
                      />
                    </div>
                  )}
                </div>

                {hasVolCompare ? (
                  <>
                    <div className="sd-stats-strip">
                      <div className="sd-strip-cell">
                        <span className="sd-stat-label">今开</span>
                        <span className="sd-stat-val mono">
                          {(activeQuote.open ?? activeQuote.prevClose).toFixed(activePrec)}
                        </span>
                      </div>
                      <div className="sd-strip-cell center">
                        <span className="sd-stat-label">昨收</span>
                        <span className="sd-stat-val mono">
                          {activeQuote.prevClose.toFixed(activePrec)}
                        </span>
                      </div>
                      <div className="sd-strip-cell right">
                        <span className="sd-stat-label">振幅</span>
                        <span className="sd-stat-val mono">
                          {activeQuote.prevClose > 0 && dayHigh >= dayLow
                            ? `${(((dayHigh - dayLow) / activeQuote.prevClose) * 100).toFixed(2)}%`
                            : '--'}
                        </span>
                      </div>
                    </div>
                    <VolumeComparisonBar
                      volume={activeVol}
                      avgVolume30={dailyAnalytics!.avgVolume30!}
                      formatVol={formatVol}
                    />
                  </>
                ) : (
                  <div className="sd-stats-grid">
                    <div className="sd-stat-item">
                      <span className="sd-stat-label">今开</span>
                      <span className="sd-stat-val mono">
                        {(activeQuote.open ?? activeQuote.prevClose).toFixed(activePrec)}
                      </span>
                    </div>
                    <div className="sd-stat-item">
                      <span className="sd-stat-label">昨收</span>
                      <span className="sd-stat-val mono">
                        {activeQuote.prevClose.toFixed(activePrec)}
                      </span>
                    </div>
                    <div className="sd-stat-item">
                      <span className="sd-stat-label">成交量</span>
                      <span className="sd-stat-val mono">{formatVol(activeQuote.volume)}</span>
                    </div>
                    <div className="sd-stat-item">
                      <span className="sd-stat-label">振幅</span>
                      <span className="sd-stat-val mono">
                        {activeQuote.prevClose > 0 && dayHigh >= dayLow
                          ? `${(((dayHigh - dayLow) / activeQuote.prevClose) * 100).toFixed(2)}%`
                          : '--'}
                      </span>
                    </div>
                  </div>
                )}
              </>
            )}

            <SymbolPerformanceAndSeasonality
              analytics={dailyAnalytics}
              loading={dailyAnalyticsLoading}
            />

            {!activeInWatchlist && (
              <button
                className="pill-btn"
                style={{ justifyContent: 'center', fontSize: 'var(--ui-font-sm)' }}
                onClick={() => addToWatchlist(activeInst)}
              >
                <span>加入当前自选表</span>
              </button>
            )}
          </div>
        )}
      </div>

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          nodes={
            contextMenu.kind === 'symbol'
              ? buildSymbolMenuNodes(contextMenu.item)
              : buildFolderMenuNodes(contextMenu.folder, contextMenu.idx)
          }
          onClose={() => setContextMenu(null)}
        />
      )}

      <WatchlistItemModal
        instrument={editingItem}
        meta={editingItem ? watchlistMeta[editingItem.id] : undefined}
        onClose={() => setEditingItem(null)}
        onSave={(patch) => {
          if (editingItem) updateWatchlistMeta(editingItem.id, patch);
        }}
      />
        </>
      )}
    </aside>
  );
};
