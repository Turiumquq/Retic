import React, { useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  ChevronDown,
  Plus,
  Star,
  Trash2,
} from 'lucide-react';
import {
  CameraIcon,
  ChartAreaIcon,
  ChartCandleIcon,
  ChartLineIcon,
  ChartOhlcIcon,
  FocusExitIcon,
  FocusIcon,
  LayoutColumnsIcon,
  LayoutGridIcon,
  LayoutRowsIcon,
  LayoutSingleIcon,
  MoonIcon,
  RedoIcon,
  SettingsIcon,
  SidebarIcon,
  SunIcon,
  UndoIcon,
  AlertIcon,
  IndicatorIcon,
  ReplayIcon,
  SessionAllIcon,
  SessionOvernightIcon,
  SessionPostIcon,
  SessionPreIcon,
  SessionRegularIcon,
} from './ToolbarIcons.js';
import { AlertsMenu } from './AlertsMenu.js';
import {
  canonicalizeTimeframe,
  compareTimeframes,
  formatTimeframeLabel,
  groupTimeframesForMenu,
  isBuiltinTimeframe,
  TIMEFRAME_UNIT_LIMITS,
} from '../../shared/timeframeUtils.js';
import type {
  ChartKind,
  LayoutMode,
  Timeframe,
  TimeframeUnit,
  UsSessionFilter,
} from '../../shared/types.js';
import { chartKindOf } from '../../shared/types.js';
import {
  isUsSessionInstrument,
  US_SESSION_FILTER_OPTIONS,
} from '../../shared/sessionUtils.js';
import { getDrawingKey, useAppStore } from '../store/useAppStore.js';
import { getEffectivePrecision } from '../utils/watchlistUtils.js';
import { SymbolIcon } from './SymbolIcon.js';
import { useDismiss } from '../utils/useDismiss.js';

const CHART_KINDS: Array<{ kind: ChartKind; label: string; icon: React.ReactNode }> = [
  { kind: 'candle', label: 'K线', icon: <ChartCandleIcon /> },
  { kind: 'ohlc', label: '美国线', icon: <ChartOhlcIcon /> },
  { kind: 'line', label: '折线', icon: <ChartLineIcon /> },
  { kind: 'area', label: '面积', icon: <ChartAreaIcon /> },
];

const SESSION_ICONS: Record<UsSessionFilter, React.ReactNode> = {
  all: <SessionAllIcon />,
  pre: <SessionPreIcon />,
  regular: <SessionRegularIcon />,
  post: <SessionPostIcon />,
  overnight: <SessionOvernightIcon />,
};

/** 分时 menu order: single sessions first, 全天 last. */
const INTRADAY_SESSIONS = [
  ...US_SESSION_FILTER_OPTIONS.filter((o) => o.value !== 'all'),
  ...US_SESSION_FILTER_OPTIONS.filter((o) => o.value === 'all'),
].map((o) => ({ value: o.value, label: o.label, icon: SESSION_ICONS[o.value] }));

const LAYOUTS: Array<{ value: LayoutMode; label: string; icon: React.ReactNode }> = [
  { value: '1', label: '单图模式', icon: <LayoutSingleIcon /> },
  { value: '2h', label: '左右双图', icon: <LayoutColumnsIcon /> },
  { value: '2v', label: '上下双图', icon: <LayoutRowsIcon /> },
  { value: '4', label: '四图同屏', icon: <LayoutGridIcon /> },
];

export const TopToolbar: React.FC = () => {
  const {
    slots,
    activeSlotId,
    layout,
    uiState,
    activeQuote,
    settings,
    resolvedTheme,
    watchlistMeta,
    setSearchOpen,
    setIndicatorModalOpen,
    setSettingsOpen,
    openSettingsAt,
    updateAvailable,
    setWatchlistOpen,
    setSlotTimeframe,
    setSlotIntraday,
    addCustomTimeframe,
    removeCustomTimeframe,
    toggleFavoriteTimeframe,
    toggleFavoriteChartKind,
    setSlotChartType,
    setLayout,
    updateSettings,
    toggleFocusMode,
    dispatchScreenshot,
    replaySlotId,
    setReplaySlotId,
    drawingHistory,
    undoDrawings,
    redoDrawings,
  } = useAppStore(
    useShallow((s) => ({
      slots: s.slots,
      activeSlotId: s.activeSlotId,
      layout: s.layout,
      uiState: s.uiState,
      // Only the active instrument's quote: other ticks must not re-render the toolbar.
      activeQuote: (
        s.quotes[
          (s.slots.find((x) => x.slotId === s.activeSlotId) ?? s.slots[0]).instrument.id
        ]
      ),
      settings: s.settings,
      resolvedTheme: s.resolvedTheme,
      watchlistMeta: s.watchlistMeta,
      setSearchOpen: s.setSearchOpen,
      setIndicatorModalOpen: s.setIndicatorModalOpen,
      setSettingsOpen: s.setSettingsOpen,
      openSettingsAt: s.openSettingsAt,
      updateAvailable: s.updateCheck?.status === 'available',
      setWatchlistOpen: s.setWatchlistOpen,
      setSlotTimeframe: s.setSlotTimeframe,
      setSlotIntraday: s.setSlotIntraday,
      addCustomTimeframe: s.addCustomTimeframe,
      removeCustomTimeframe: s.removeCustomTimeframe,
      toggleFavoriteTimeframe: s.toggleFavoriteTimeframe,
      toggleFavoriteChartKind: s.toggleFavoriteChartKind,
      setSlotChartType: s.setSlotChartType,
      setLayout: s.setLayout,
      updateSettings: s.updateSettings,
      toggleFocusMode: s.toggleFocusMode,
      dispatchScreenshot: s.dispatchScreenshot,
      replaySlotId: s.replaySlotId,
      setReplaySlotId: s.setReplaySlotId,
      drawingHistory: s.drawingHistory,
      undoDrawings: s.undoDrawings,
      redoDrawings: s.redoDrawings,
    })),
  );

  const [tfMenuOpen, setTfMenuOpen] = useState(false);
  const [chartMenuOpen, setChartMenuOpen] = useState(false);
  const [sessionMenuOpen, setSessionMenuOpen] = useState(false);
  const sessionAnchorRef = useRef<HTMLDivElement | null>(null);
  useDismiss(sessionMenuOpen, sessionAnchorRef, () => setSessionMenuOpen(false));
  const [customSpanDraft, setCustomSpanDraft] = useState('3');
  const [customUnitDraft, setCustomUnitDraft] = useState<TimeframeUnit>('d');
  const [customTfError, setCustomTfError] = useState<string | null>(null);
  const tfAnchorRef = useRef<HTMLDivElement | null>(null);
  const chartAnchorRef = useRef<HTMLDivElement | null>(null);
  useDismiss(tfMenuOpen, tfAnchorRef, () => setTfMenuOpen(false));
  useDismiss(chartMenuOpen, chartAnchorRef, () => setChartMenuOpen(false));

  const activeSlot = slots.find((s) => s.slotId === activeSlotId) ?? slots[0];
  const currentKind = chartKindOf(activeSlot.chartType);
  const setKind = (kind: ChartKind) => {
    setSlotChartType(activeSlot.slotId, kind === 'candle' ? settings.candleStyle : kind);
  };
  // Pinned kinds, plus the current kind while it isn't pinned, so the bar always shows the state.
  const barKinds = CHART_KINDS.filter(
    (k) => (settings.favoriteChartKinds ?? []).includes(k.kind) || k.kind === currentKind,
  );
  const inst = activeSlot.instrument;
  const drawingKey = getDrawingKey(activeSlot);
  const history = drawingHistory[drawingKey];
  const canUndo = (history?.past.length ?? 0) > 0;
  const canRedo = (history?.future.length ?? 0) > 0;
  const replayActive = replaySlotId === activeSlot.slotId;
  const isAreaMode = activeSlot.intraday === true;
  const detailCardVisible =
    !uiState.focusMode && uiState.watchlistOpen && !uiState.watchlistDetailsCollapsed;
  const quote = activeQuote;
  const precision = getEffectivePrecision(inst, watchlistMeta[inst.id]);
  const pct = quote?.changePercent ?? 0;
  const quoteColor = !quote
    ? 'var(--text-muted)'
    : pct > 0
      ? 'var(--up-color)'
      : pct < 0
        ? 'var(--down-color)'
        : 'var(--text-secondary)';

  // 分时 sits in front of the timeframes; picking any timeframe or chart kind leaves it.
  const hasSessions = isUsSessionInstrument(inst);
  const sessionFilter: UsSessionFilter = activeSlot.areaSessionFilter ?? 'all';
  // US sessions show as their dial icon; markets without sessions read 分时.
  const sessionOpt = hasSessions
    ? INTRADAY_SESSIONS.find((o) => o.value === sessionFilter) ?? null
    : null;
  const shownTimeframe: Timeframe | null = isAreaMode ? null : activeSlot.timeframe;
  const pickTimeframe = (tf: Timeframe) => setSlotTimeframe(activeSlot.slotId, tf);
  const favList = [...settings.favoriteTimeframes].sort(compareTimeframes);
  const activeIsFavorite =
    shownTimeframe === null || settings.favoriteTimeframes.includes(shownTimeframe);
  const activeTfLabel = shownTimeframe ? formatTimeframeLabel(shownTimeframe) : '';
  const groupedSections = groupTimeframesForMenu(settings.customTimeframes ?? []);

  const handleAddCustomTimeframe = (e: React.FormEvent) => {
    e.preventDefault();
    const span = Number(customSpanDraft.trim());
    const limits = TIMEFRAME_UNIT_LIMITS[customUnitDraft];
    if (!Number.isInteger(span) || span < limits.min || span > limits.max) {
      setCustomTfError(`请输入 ${limits.min}~${limits.max} 的整数`);
      return;
    }
    const canonical = canonicalizeTimeframe(span, customUnitDraft);
    if (!canonical) {
      setCustomTfError(`请输入 ${limits.min}~${limits.max} 的整数`);
      return;
    }
    setCustomTfError(null);
    addCustomTimeframe(canonical);
    pickTimeframe(canonical);
    setTfMenuOpen(false);
  };

  return (
    <header className="top-toolbar">
      <div className="toolbar-group no-drag">
        <button
          className="symbol-pill"
          onClick={() => setSearchOpen(true)}
        >
          <SymbolIcon instrument={inst} size={16} />
          <span>{inst.name}</span>
          {inst.name !== inst.symbol && <span className="mono symbol-pill-code">{inst.symbol}</span>}
          {/* Price lives in the watchlist detail card; only repeat it here when
              that card is not on screen. */}
          {quote && !detailCardVisible && (
            <span className="mono" style={{ fontSize: 'var(--ui-font-sm)', color: quoteColor, marginLeft: 2 }}>
              {quote.price.toFixed(precision)}{' '}
              <span style={{ opacity: 0.9 }}>
                {pct >= 0 ? '+' : ''}
                {pct.toFixed(2)}%
              </span>
            </span>
          )}
        </button>

        <div className="toolbar-sep" />

        {/* 分时: one trading day as an area; US instruments pick the session here. */}
        <div className="dropdown-anchor" ref={sessionAnchorRef}>
          <div className="segmented-group">
            <button
              className={`tf-btn ${isAreaMode ? 'active' : ''}`}
              style={sessionOpt ? { display: 'inline-flex', alignItems: 'center', padding: '0 6px' } : undefined}
              aria-label={sessionOpt ? `分时 ${sessionOpt.label}` : undefined}
              data-tip={sessionOpt?.label}
              onClick={() => setSlotIntraday(activeSlot.slotId, true)}
            >
              {sessionOpt ? sessionOpt.icon : '分时'}
            </button>
            {hasSessions && (
              <button
                className={`tf-btn ${sessionMenuOpen ? 'active' : ''}`}
                style={{ display: 'inline-flex', alignItems: 'center', padding: '0 5px' }}
                aria-label="分时时段"
                onClick={() => {
                  setTfMenuOpen(false);
                  setChartMenuOpen(false);
                  setSessionMenuOpen(!sessionMenuOpen);
                }}
              >
                <ChevronDown size={12} />
              </button>
            )}
          </div>
          {sessionMenuOpen && hasSessions && (
            <div className="dropdown-menu" style={{ minWidth: 120 }}>
              {INTRADAY_SESSIONS.map((opt) => (
                <div
                  key={opt.value}
                  className={`dropdown-item tf-menu-row ${isAreaMode && sessionFilter === opt.value ? 'active' : ''}`}
                  onClick={() => {
                    setSlotIntraday(activeSlot.slotId, true, opt.value);
                    setSessionMenuOpen(false);
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                    <span style={{ display: 'inline-flex', width: 16 }}>{opt.icon}</span>
                    <span>{opt.label}</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Favorite Timeframes + Dropdown */}
        <div className="dropdown-anchor" ref={tfAnchorRef}>
          <div className="segmented-group" aria-label="周期切换">
            {favList.map((tf) => (
              <button
                key={tf}
                className={`tf-btn mono ${shownTimeframe === tf ? 'active' : ''}`}
                onClick={() => pickTimeframe(tf)}
              >
                {formatTimeframeLabel(tf)}
              </button>
            ))}
            {!activeIsFavorite && (
              <button
                className="tf-btn mono active"
                onClick={() => {
                  setChartMenuOpen(false);
                  setCustomTfError(null);
                  setTfMenuOpen(!tfMenuOpen);
                }}
              >
                {activeTfLabel}
              </button>
            )}
            <button
              className={`tf-btn ${tfMenuOpen ? 'active' : ''}`}
              style={{ display: 'inline-flex', alignItems: 'center', padding: '0 5px' }}
              aria-label="更多周期"
              onClick={() => {
                setChartMenuOpen(false);
                setSessionMenuOpen(false);
                setCustomTfError(null);
                setTfMenuOpen(!tfMenuOpen);
              }}
            >
              <ChevronDown size={12} />
            </button>
          </div>

          {tfMenuOpen && (
            <>
              <div className="dropdown-menu tf-dropdown-menu">
                <div className="tf-menu-scroll">
                  {groupedSections.map((group) => (
                    <div key={group.key} className="tf-menu-section">
                      <div className="tf-menu-section-header">{group.title}</div>
                      {group.items.map((item) => {
                        const isActive = shownTimeframe === item.value;
                        const isFav = settings.favoriteTimeframes.includes(item.value);
                        const isCustom = !isBuiltinTimeframe(item.value);
                        return (
                          <div
                            key={item.value}
                            className={`dropdown-item tf-menu-row ${isActive ? 'active' : ''}`}
                            onClick={() => {
                              pickTimeframe(item.value);
                              setTfMenuOpen(false);
                            }}
                          >
                            <div className="tf-menu-row-main">
                              <span>{item.fullLabel}</span>
                              <span className="tf-menu-code mono">{item.label}</span>
                            </div>
                            <div className="tf-menu-actions">
                              {isCustom && (
                                <button
                                  type="button"
                                  className="wl-icon-btn tf-menu-del-btn"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    removeCustomTimeframe(item.value);
                                  }}
                                >
                                  <Trash2 size={11} />
                                </button>
                              )}
                              <button
                                type="button"
                                className="wl-icon-btn"
                                style={{
                                  width: 20,
                                  height: 20,
                                  color: isFav ? 'var(--amber)' : 'var(--text-muted)',
                                }}
                                data-tip={isFav ? '取消外露到顶栏' : '固定到顶栏'}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleFavoriteTimeframe(item.value);
                                }}
                              >
                                <Star size={11} fill={isFav ? 'var(--amber)' : 'none'} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>

                <div className="tf-custom-creator">
                  <div className="tf-custom-header">
                    <span className="tf-custom-title">自定义周期</span>
                  </div>
                  <form className="tf-custom-form" onSubmit={handleAddCustomTimeframe}>
                    <input
                      type="number"
                      min={1}
                      max={TIMEFRAME_UNIT_LIMITS[customUnitDraft].max}
                      step={1}
                      className="tf-custom-num mono"
                      value={customSpanDraft}
                      onChange={(e) => {
                        setCustomSpanDraft(e.target.value);
                        if (customTfError) setCustomTfError(null);
                      }}
                      aria-label="自定义周期数值"
                    />
                    <select
                      className="tf-custom-unit"
                      value={customUnitDraft}
                      onChange={(e) => {
                        setCustomUnitDraft(e.target.value as TimeframeUnit);
                        if (customTfError) setCustomTfError(null);
                      }}
                      aria-label="自定义周期单位"
                    >
                      <option value="m">分钟</option>
                      <option value="h">小时</option>
                      <option value="d">日</option>
                      <option value="w">周</option>
                      <option value="M">月</option>
                    </select>
                    <button type="submit" className="tb-btn tb-btn-primary tf-custom-submit" aria-label="添加周期">
                      <Plus size={14} />
                    </button>
                  </form>
                  {customTfError && (
                    <div className="tf-custom-error">{customTfError}</div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="toolbar-sep" />

        {/* Chart kinds: pinned icons + full menu behind the chevron */}
        <div className="dropdown-anchor tb-kind-row" ref={chartAnchorRef}>
          {barKinds.map((ck) => (
            <button
              key={ck.kind}
              className={`tf-btn tb-kind-btn ${!isAreaMode && currentKind === ck.kind ? 'active' : ''}`}
              onClick={() => setKind(ck.kind)}
              aria-label={ck.label}
            >
              {ck.icon}
            </button>
          ))}
          <button
            className={`tf-btn tb-kind-btn ${chartMenuOpen ? 'active' : ''}`}
            onClick={() => {
              setTfMenuOpen(false);
              setSessionMenuOpen(false);
              setChartMenuOpen(!chartMenuOpen);
            }}
            aria-label="图表类型"
          >
            <ChevronDown size={12} />
          </button>

          {chartMenuOpen && (
            <div className="dropdown-menu" style={{ minWidth: 168 }}>
              {CHART_KINDS.map((ck) => {
                const isFav = (settings.favoriteChartKinds ?? []).includes(ck.kind);
                return (
                  <div
                    key={ck.kind}
                    className={`dropdown-item tf-menu-row ${!isAreaMode && currentKind === ck.kind ? 'active' : ''}`}
                    style={{ cursor: 'pointer' }}
                    onClick={() => {
                      setKind(ck.kind);
                      setChartMenuOpen(false);
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                      {ck.icon}
                      <span>{ck.label}</span>
                    </span>
                    <button
                      type="button"
                      className="wl-icon-btn"
                      style={{
                        width: 20,
                        height: 20,
                        color: isFav ? 'var(--amber)' : 'var(--text-muted)',
                      }}
                      data-tip={isFav ? '取消外露到顶栏' : '固定到顶栏'}
                      aria-label={isFav ? '取消外露到顶栏' : '固定到顶栏'}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleFavoriteChartKind(ck.kind);
                      }}
                    >
                      <Star size={11} fill={isFav ? 'var(--amber)' : 'none'} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>


        <div className="toolbar-sep" />

        <button
          className="tb-btn tb-btn-soft"
          onClick={() => setIndicatorModalOpen(true)}
        >
          <IndicatorIcon />
          指标
        </button>

        <AlertsMenu instrument={inst} />

        {!isAreaMode && (
          <button
            type="button"
            className={`tb-btn tb-btn-soft ${replayActive ? 'active' : ''}`}
            onClick={() => setReplaySlotId(replayActive ? null : activeSlot.slotId)}
          >
            <ReplayIcon />
            回放
          </button>
        )}

        <div className="toolbar-sep" />

        <button
          type="button"
          className="tb-btn"
          disabled={!canUndo}
          onClick={() => undoDrawings(drawingKey)}
          aria-label="撤回"
          data-tip="撤回 (Ctrl+Z)"
        >
          <UndoIcon />
        </button>
        <button
          type="button"
          className="tb-btn"
          disabled={!canRedo}
          onClick={() => redoDrawings(drawingKey)}
          aria-label="恢复"
          data-tip="恢复 (Ctrl+Y)"
        >
          <RedoIcon />
        </button>
      </div>

      <div className="toolbar-group no-drag">
        <div className="segmented-group">
          {LAYOUTS.map((l) => (
            <button
              key={l.value}
              className={`tf-btn ${layout === l.value ? 'active' : ''}`}
              style={{ display: 'inline-flex', alignItems: 'center', padding: '0 6px' }}
              onClick={() => setLayout(l.value)}
              aria-label={l.label}
              aria-pressed={layout === l.value}
            >
              {l.icon}
            </button>
          ))}
        </div>

        <button
          className="tb-btn"
          onClick={() => dispatchScreenshot(activeSlot.slotId)}
          aria-label="截图"
        >
          <CameraIcon />
        </button>

        <button
          className="tb-btn"
          onClick={() =>
            updateSettings({ theme: resolvedTheme === 'dark' ? 'light' : 'dark' })
          }
          aria-label={resolvedTheme === 'dark' ? '浅色主题' : '深色主题'}
        >
          {resolvedTheme === 'dark' ? <SunIcon /> : <MoonIcon />}
        </button>

        <button
          className={`tb-btn ${uiState.focusMode ? 'active' : ''}`}
          onClick={toggleFocusMode}
          aria-label="专注模式"
          aria-pressed={uiState.focusMode}
          data-tip="专注模式 (Ctrl+Shift+F)"
        >
          {uiState.focusMode ? <FocusExitIcon /> : <FocusIcon />}
        </button>

        {!uiState.focusMode && (
          <button
            className={`tb-btn ${uiState.watchlistOpen ? 'active' : ''}`}
            onClick={() => setWatchlistOpen(!uiState.watchlistOpen)}
            aria-label="自选栏"
            aria-pressed={uiState.watchlistOpen}
          >
            <SidebarIcon />
          </button>
        )}

        <button
          className={`tb-btn${updateAvailable ? ' has-update' : ''}`}
          onClick={() => (updateAvailable ? openSettingsAt('about') : setSettingsOpen(true))}
          aria-label={updateAvailable ? '设置（有新版本）' : '设置'}
        >
          <SettingsIcon />
        </button>
      </div>
    </header>
  );
};
