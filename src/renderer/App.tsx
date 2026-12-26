import React, { useEffect, useState } from 'react';
import { TabBar } from './components/TabBar.js';
import { TopToolbar } from './components/TopToolbar.js';
import { LeftDrawingBar } from './components/LeftDrawingBar.js';
import { ChartGrid } from './components/ChartGrid.js';
import { BottomStatusBar } from './components/BottomStatusBar.js';
import { AppTooltip } from './components/AppTooltip.js';
import { WatchlistSidebar } from './components/WatchlistSidebar.js';
import { SymbolSearchModal } from './components/SymbolSearchModal.js';
import { IndicatorModal } from './components/IndicatorModal.js';
import { IndicatorParamsModal } from './components/IndicatorParamsModal.js';
import { ScriptEditorDrawer } from './components/ScriptEditorDrawer.js';
import { SettingsModal } from './components/SettingsModal.js';
import { AlertEditorModal } from './components/AlertEditorModal.js';
import { AlertToastStack } from './components/AlertToastStack.js';
import { QuickTimeframeModal } from './components/QuickTimeframeModal.js';
import { ThemeLabPanel } from './components/ThemeLabPanel.js';
import { FundamentalsDrawer } from './components/fundamentals/FundamentalsDrawer.js';
import { formatTimeframeLabel } from '../shared/timeframeUtils.js';
import { flushPendingPersist, getDrawingKey, startAlertLiveFeed, useAppStore } from './store/useAppStore.js';
import { applyThemeLabToDocument, loadThemeLabState } from './utils/themeLab.js';

export const App: React.FC = () => {
  const initialized = useAppStore((s) => s.initialized);
  const settings = useAppStore((s) => s.settings);
  const uiState = useAppStore((s) => s.uiState);
  const resolvedTheme = useAppStore((s) => s.resolvedTheme);
  const toast = useAppStore((s) => s.toast);
  const slots = useAppStore((s) => s.slots);
  const activeSlotId = useAppStore((s) => s.activeSlotId);

  const initApp = useAppStore((s) => s.initApp);
  const setResolvedTheme = useAppStore((s) => s.setResolvedTheme);
  const applyLiveQuote = useAppStore((s) => s.applyLiveQuote);
  const setSearchOpen = useAppStore((s) => s.setSearchOpen);
  const setIndicatorModalOpen = useAppStore((s) => s.setIndicatorModalOpen);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const setThemeLabOpen = useAppStore((s) => s.setThemeLabOpen);
  const setEditingIndicator = useAppStore((s) => s.setEditingIndicator);
  const setActiveDrawingTool = useAppStore((s) => s.setActiveDrawingTool);
  const setWatchlistOpen = useAppStore((s) => s.setWatchlistOpen);
  const setFundamentalsDrawerOpen = useAppStore((s) => s.setFundamentalsDrawerOpen);
  const setEditorOpen = useAppStore((s) => s.setEditorOpen);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const toggleFocusMode = useAppStore((s) => s.toggleFocusMode);
  const setMaximizedSlotId = useAppStore((s) => s.setMaximizedSlotId);
  const createTab = useAppStore((s) => s.createTab);
  const closeTab = useAppStore((s) => s.closeTab);
  const reopenClosedTab = useAppStore((s) => s.reopenClosedTab);
  const switchAdjacentTab = useAppStore((s) => s.switchAdjacentTab);
  const switchTabByIndex = useAppStore((s) => s.switchTabByIndex);

  const activeSlot = slots.find((s) => s.slotId === activeSlotId) ?? slots[0];
  const [quickTfSeed, setQuickTfSeed] = useState<string | null>(null);

  useEffect(() => {
    void initApp();
  }, [initApp]);

  // Live indicator / script alerts are judged as prices move.
  useEffect(() => startAlertLiveFeed(), []);

  // Bar alerts poll K lines (for live ones, a check on the stream); quote alerts also poll here
  // when the watchlist refresh is off (focus mode hides the sidebar, or refresh set to manual).
  useEffect(() => {
    const tick = () => {
      const s = useAppStore.getState();
      if (!s.initialized || s.alerts.length === 0) return;
      const watchlistPolling = !s.uiState.focusMode && s.settings.quoteRefreshMs > 0;
      void s.pollAlerts(!watchlistPolling);
    };
    const timer = setInterval(tick, 15_000);
    return () => clearInterval(timer);
  }, []);

  // Looks for a new release a little after start and then twice a day; a newer one puts
  // a dot on the settings button.
  useEffect(() => {
    const api = window.tradingAPI;
    if (!api?.checkForUpdate || (api.windowId && api.windowId !== 'main')) return;
    const run = async () => {
      const result = await api.checkForUpdate!();
      const s = useAppStore.getState();
      if (result.status !== 'error') s.setUpdateCheck(result);
    };
    const first = setTimeout(() => void run(), 15_000);
    const timer = setInterval(() => void run(), 12 * 60 * 60 * 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);

  // Clicking a Windows alert notification opens its symbol in the active chart.
  useEffect(() => {
    const off = window.tradingAPI?.onAlertNotificationClick?.((instrument) => {
      const s = useAppStore.getState();
      s.setSlotInstrument(s.activeSlotId, instrument);
    });
    return () => off?.();
  }, []);

  useEffect(() => {
    const onBeforeUnload = () => flushPendingPersist();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  // Keep native window title synced with active tab's primary symbol
  useEffect(() => {
    if (!activeSlot) return;
    const { instrument, timeframe } = activeSlot;
    document.title = `${instrument.name} (${instrument.symbol}) · ${formatTimeframeLabel(timeframe)} — Retic`;
  }, [
    activeSlot?.instrument.id,
    activeSlot?.instrument.name,
    activeSlot?.instrument.symbol,
    activeSlot?.timeframe,
  ]);

  // Resolve theme mode ('dark' | 'light' | 'system') and sync Electron window frame
  useEffect(() => {
    if (!initialized) return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const next: 'dark' | 'light' =
        settings.theme === 'system'
          ? media.matches
            ? 'dark'
            : 'light'
          : settings.theme;
      setResolvedTheme(next);
      document.documentElement.dataset.theme = next;
      document.documentElement.style.removeProperty('background');
      document.documentElement.style.removeProperty('color');
      applyThemeLabToDocument(loadThemeLabState(), next);
      void window.tradingAPI?.setWindowTheme?.(next);
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [initialized, settings.theme, setResolvedTheme]);

  // Sync appearance tokens onto <html> dataset
  useEffect(() => {
    const ds = document.documentElement.dataset;
    ds.density = settings.density || 'comfortable';
    ds.scale = String(settings.uiScale || 100);
    ds.colorScheme = settings.colorScheme || 'cn';
    ds.motion = settings.animationsEnabled === false ? 'reduced' : 'full';
  }, [
    settings.density,
    settings.uiScale,
    settings.colorScheme,
    settings.animationsEnabled,
  ]);

  // Shared data another window changed.
  useEffect(() => {
    return window.tradingAPI?.onSharedStateChanged?.((patch) => {
      if (useAppStore.getState().initialized) useAppStore.getState().applyRemoteShared(patch);
    });
  }, []);

  useEffect(() => {
    if (!window.tradingAPI?.onQuoteUpdate) return;
    return window.tradingAPI.onQuoteUpdate((quote) => {
      applyLiveQuote(quote);
    });
  }, [applyLiveQuote]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
      const key = e.key.toLowerCase();

      if (mod && key === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      } else if (mod && e.shiftKey && key === 't') {
        e.preventDefault();
        reopenClosedTab();
      } else if (mod && !e.shiftKey && key === 't') {
        e.preventDefault();
        createTab({ afterTabId: useAppStore.getState().activeTabId });
      } else if (mod && !e.shiftKey && key === 'w') {
        e.preventDefault();
        closeTab(useAppStore.getState().activeTabId);
      } else if (mod && (key === 'tab' || key === 'pagedown' || key === 'pageup')) {
        e.preventDefault();
        const delta: 1 | -1 =
          key === 'pageup' || (key === 'tab' && e.shiftKey) ? -1 : 1;
        switchAdjacentTab(delta);
      } else if (mod && !e.shiftKey && /^[1-9]$/.test(e.key)) {
        e.preventDefault();
        switchTabByIndex(Number(e.key) - 1);
      } else if (mod && e.key === '\\') {
        e.preventDefault();
        const cur = useAppStore.getState();
        if (cur.uiState.focusMode) {
          toggleFocusMode();
          setWatchlistOpen(true);
        } else {
          setWatchlistOpen(!cur.uiState.watchlistOpen);
        }
      } else if (mod && key === 'j') {
        e.preventDefault();
        setEditorOpen(!useAppStore.getState().editorOpen);
      } else if (mod && e.key === ',') {
        e.preventDefault();
        setSettingsOpen(true);
      } else if (mod && (key === 'z' || key === 'y')) {
        // Inputs and the script editor keep their own text undo.
        const targetEl = e.target instanceof HTMLElement ? e.target : null;
        const isEditable = Boolean(
          targetEl &&
            (targetEl.tagName === 'INPUT' ||
              targetEl.tagName === 'TEXTAREA' ||
              targetEl.isContentEditable ||
              targetEl.closest('.cm-editor')),
        );
        const cur = useAppStore.getState();
        if (isEditable || document.querySelector('.modal-backdrop')) return;
        e.preventDefault();
        const slot = cur.slots.find((s) => s.slotId === cur.activeSlotId) ?? cur.slots[0];
        if (!slot) return;
        const drawingKey = getDrawingKey(slot);
        if (key === 'z' && !e.shiftKey) cur.undoDrawings(drawingKey);
        else cur.redoDrawings(drawingKey);
      } else if (mod && e.shiftKey && key === 'f') {
        e.preventDefault();
        toggleFocusMode();
      } else if (mod && e.shiftKey && key === 'p') {
        e.preventDefault();
        setThemeLabOpen(!useAppStore.getState().themeLabOpen);
      } else if (e.altKey && !mod && key === 'd') {
        e.preventDefault();
        updateSettings({ theme: resolvedTheme === 'dark' ? 'light' : 'dark' });
      } else if (e.altKey && !mod) {
        const targetEl = e.target instanceof HTMLElement ? e.target : null;
        const isEditable =
          targetEl &&
          (targetEl.tagName === 'INPUT' ||
            targetEl.tagName === 'TEXTAREA' ||
            targetEl.isContentEditable);
        const cur = useAppStore.getState();
        // Behind an open dialog the chart isn't being used, so the tool stays as it is.
        const hasOpenModal =
          cur.searchOpen ||
          cur.indicatorModalOpen ||
          cur.settingsOpen ||
          cur.fundamentalsDrawerOpen ||
          cur.editingIndicator !== null ||
          Boolean(document.querySelector('.modal-backdrop'));
        if (!isEditable && !hasOpenModal) {
          const drawingShortcutMap: Record<string, string> = {
            t: 'segment',
            h: 'horizontalStraightLine',
            j: 'horizontalRayLine',
            v: 'verticalStraightLine',
            c: 'crossLine',
            r: 'rectBox',
            f: 'fibonacciLine',
            m: 'measureRange',
          };
          const mappedTool = drawingShortcutMap[key];
          if (mappedTool) {
            e.preventDefault();
            setActiveDrawingTool(cur.activeDrawingTool === mappedTool ? null : mappedTool);
          }
        }
      } else if (
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey &&
        /^[1-9]$/.test(e.key)
      ) {
        const targetEl = e.target instanceof HTMLElement ? e.target : null;
        const isEditable = Boolean(
          targetEl &&
            (targetEl.tagName === 'INPUT' ||
              targetEl.tagName === 'TEXTAREA' ||
              targetEl.tagName === 'SELECT' ||
              targetEl.isContentEditable ||
              targetEl.closest('.cm-editor')),
        );
        const cur = useAppStore.getState();
        const hasOpenModal =
          cur.searchOpen ||
          cur.indicatorModalOpen ||
          cur.settingsOpen ||
          cur.fundamentalsDrawerOpen ||
          cur.editingIndicator !== null ||
          Boolean(document.querySelector('.modal-backdrop'));
        if (!isEditable && !hasOpenModal) {
          e.preventDefault();
          setQuickTfSeed(e.key);
        }
      } else if (e.key === 'Escape') {
        // One layer per press: dialogs, then the armed drawing tool, then the maximized pane.
        const cur = useAppStore.getState();
        const hadModal =
          cur.searchOpen ||
          cur.indicatorModalOpen ||
          cur.settingsOpen ||
          cur.fundamentalsDrawerOpen ||
          cur.editingIndicator !== null ||
          Boolean(document.querySelector('.modal-backdrop'));

        if (hadModal) {
          setSearchOpen(false);
          setIndicatorModalOpen(false);
          setSettingsOpen(false);
          setFundamentalsDrawerOpen(false);
          setEditingIndicator(null);
          setQuickTfSeed(null);
        } else if (cur.activeDrawingTool !== null) {
          setActiveDrawingTool(null);
        } else if (cur.maximizedSlotId) {
          setMaximizedSlotId(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    resolvedTheme,
    setSearchOpen,
    setIndicatorModalOpen,
    setSettingsOpen,
    setThemeLabOpen,
    setEditingIndicator,
    setActiveDrawingTool,
    setWatchlistOpen,
    setEditorOpen,
    setFundamentalsDrawerOpen,
    updateSettings,
    toggleFocusMode,
    setMaximizedSlotId,
    createTab,
    closeTab,
    reopenClosedTab,
    switchAdjacentTab,
    switchTabByIndex,
  ]);

  if (!initialized) {
    return (
      <div
        className="app-shell"
        style={{ alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}
      >
        正在加载 Retic...
      </div>
    );
  }

  return (
    <div className="app-shell">
      <TabBar />
      <TopToolbar />
      <div className="workspace-body">
        {!uiState.focusMode && <LeftDrawingBar />}
        <div className="center-column">
          <ChartGrid />
          {!uiState.focusMode && <BottomStatusBar />}
          {!uiState.focusMode && <ScriptEditorDrawer />}
        </div>
        {!uiState.focusMode && <WatchlistSidebar />}
      </div>

      <SymbolSearchModal />
      <IndicatorModal />
      <IndicatorParamsModal />
      <SettingsModal />
      <AlertEditorModal />
      <FundamentalsDrawer />
      <ThemeLabPanel />
      <QuickTimeframeModal seed={quickTfSeed} onClose={() => setQuickTfSeed(null)} />

      <AppTooltip />
      <AlertToastStack />

      {toast && (
        <div className={`app-toast ${toast.tone}`}>
          <span>{toast.text}</span>
          {toast.action && (
            <button type="button" className="app-toast-action" onClick={toast.action.run}>
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default App;
