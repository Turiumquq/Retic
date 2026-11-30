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
} from './ToolbarIcons.js';
import { AlertsMenu } from './AlertsMenu.js';
import {
  isIntradayTimeframe,
  isUsSessionInstrument,
} from '../../shared/sessionUtils.js';
import {
  canonicalizeTimeframe,
  compareTimeframes,
  formatTimeframeFullLabel,
  formatTimeframeLabel,
  groupTimeframesForMenu,
  isBuiltinTimeframe,
  TIMEFRAME_UNIT_LIMITS,
} from '../../shared/timeframeUtils.js';
import type {
  ChartKind,
  LayoutMode,
  TimeframeUnit,
} from '../../shared/types.js';
import { chartKindOf } from '../../shared/types.js';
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
    setWatchlistOpen,
    setSlotTimeframe,
    addCustomTimeframe,
    removeCustomTimeframe,
    toggleFavoriteTimeframe,
    toggleFavoriteChartKind,
    setSlotChartType,
    setSlotLineSessionFilter,
    setLayout,
    updateSettings,
    toggleFocusMode,
    dispatchScreenshot,
    showToast,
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
      setWatchlistOpen: s.setWatchlistOpen,
      setSlotTimeframe: s.setSlotTimeframe,
      addCustomTimeframe: s.addCustomTimeframe,
      removeCustomTimeframe: s.removeCustomTimeframe,
      toggleFavoriteTimeframe: s.toggleFavoriteTimeframe,
      toggleFavoriteChartKind: s.toggleFavoriteChartKind,
      setSlotChartType: s.setSlotChartType,
      setSlotLineSessionFilter: s.setSlotLineSessionFilter,
      setLayout: s.setLayout,
      updateSettings: s.updateSettings,
      toggleFocusMode: s.toggleFocusMode,
      dispatchScreenshot: s.dispatchScreenshot,
      showToast: s.showToast,
      replaySlotId: s.replaySlotId,
      setReplaySlotId: s.setReplaySlotId,
      drawingHistory: s.drawingHistory,
      undoDrawings: s.undoDrawings,
      redoDrawings: s.redoDrawings,
    })),
  );

  const [tfMenuOpen, setTfMenuOpen] = useState(false);
  const [chartMenuOpen, setChartMenuOpen] = useState(false);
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
  const isLineMode = activeSlot.chartType === 'line';
  const isUsSession = isUsSessionInstrument(inst);
  const isIntraday = isIntradayTimeframe(activeSlot.timeframe);
  const isRthActive = isLineMode
    ? activeSlot.lineSessionFilter === 'regular'
    : Boolean(settings.usRegularHoursOnly);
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

  const favList = [...settings.favoriteTimeframes].sort(compareTimeframes);
  const activeIsFavorite = settings.favoriteTimeframes.includes(activeSlot.timeframe);
  const activeTfLabel = formatTimeframeLabel(activeSlot.timeframe);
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
    const added = addCustomTimeframe(canonical);
    setSlotTimeframe(activeSlot.slotId, canonical);
    setTfMenuOpen(false);
    const label = formatTimeframeLabel(canonical);
    const full = formatTimeframeFullLabel(canonical);
    showToast(
      added ? `已添加并切换至 ${full} (${label})` : `已切换至 ${full} (${label})`,
      added ? 'success' : 'info',
    );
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
          {inst.name !== inst.symbol && (
            <span className="mono" style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>
              {inst.symbol}
            </span>
          )}
          {/* Price lives in the watchlist detail card; only repeat it here when
              that card is not on screen. */}
          {quote && !detailCardVisible && (
            <span className="mono" style={{ fontSize: 12, color: quoteColor, marginLeft: 2 }}>
              {quote.price.toFixed(precision)}{' '}
              <span style={{ opacity: 0.9 }}>
                {pct >= 0 ? '+' : ''}
                {pct.toFixed(2)}%
              </span>
            </span>
          )}
          <span className="kbd-hint">Ctrl K</span>
        </button>

        <div className="toolbar-sep" />

        {/* Favorite Timeframes + Dropdown (the line chart is fixed at 1m) */}
        {!isLineMode && (
        <div className="dropdown-anchor" ref={tfAnchorRef}>
          <div className="segmented-group" aria-label="周期切换">
            {favList.map((tf) => (
              <button
                key={tf}
                className={`tf-btn mono ${activeSlot.timeframe === tf ? 'active' : ''}`}
                onClick={() => setSlotTimeframe(activeSlot.slotId, tf)}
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
              onClick={() => {
                setChartMenuOpen(false);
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
                        const isActive = activeSlot.timeframe === item.value;
                        const isFav = settings.favoriteTimeframes.includes(item.value);
                        const isCustom = !isBuiltinTimeframe(item.value);
                        return (
                          <div
                            key={item.value}
                            className={`dropdown-item tf-menu-row ${isActive ? 'active' : ''}`}
                            style={{ cursor: 'pointer' }}
                            onClick={() => {
                              setSlotTimeframe(activeSlot.slotId, item.value);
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
        )}

        {!isLineMode && <div className="toolbar-sep" />}

        {/* Chart kinds: pinned icons + full menu behind the chevron */}
        <div className="dropdown-anchor tb-kind-row" ref={chartAnchorRef}>
          {barKinds.map((ck) => (
            <button
              key={ck.kind}
              className={`tf-btn tb-kind-btn ${currentKind === ck.kind ? 'active' : ''}`}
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
                    className={`dropdown-item tf-menu-row ${currentKind === ck.kind ? 'active' : ''}`}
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


        {/* US Session RTH Toggle on Main Toolbar */}
        {isUsSession && !isLineMode && <div className="toolbar-sep" />}
        {isUsSession && !isLineMode && (
          <button
            type="button"
            className={`tb-btn tb-btn-soft tb-session-switch ${isRthActive ? 'active' : ''}`}
            style={{ opacity: isIntraday ? 1 : 0.65 }}
            onClick={() => {
              const next = !isRthActive;
              if (isLineMode) {
                setSlotLineSessionFilter(activeSlot.slotId, next ? 'regular' : 'all');
              }
              updateSettings({ usRegularHoursOnly: next });
              if (next && !isIntraday) {
                setSlotTimeframe(activeSlot.slotId, '5m');
              }
            }}
          >
            常规
          </button>
        )}

        <div className="toolbar-sep" />

        <button
          className="tb-btn tb-btn-soft"
          onClick={() => setIndicatorModalOpen(true)}
        >
          <span>ƒx 指标</span>
        </button>

        <AlertsMenu instrument={inst} />

        {!isLineMode && (
          <button
            type="button"
            className={`tb-btn tb-btn-soft ${replayActive ? 'active' : ''}`}
            onClick={() => setReplaySlotId(replayActive ? null : activeSlot.slotId)}
          >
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
            >
              {l.icon}
            </button>
          ))}
        </div>

        <button
          className="tb-btn"
          onClick={() => dispatchScreenshot(activeSlot.slotId)}
        >
          <CameraIcon />
        </button>

        <button
          className="tb-btn"
          onClick={() =>
            updateSettings({ theme: resolvedTheme === 'dark' ? 'light' : 'dark' })
          }
        >
          {resolvedTheme === 'dark' ? <SunIcon /> : <MoonIcon />}
        </button>

        <button
          className={`tb-btn ${uiState.focusMode ? 'active' : ''}`}
          onClick={toggleFocusMode}
          data-tip="专注模式 (Ctrl+Shift+F)"
        >
          {uiState.focusMode ? <FocusExitIcon /> : <FocusIcon />}
        </button>

        {!uiState.focusMode && (
          <button
            className={`tb-btn ${uiState.watchlistOpen ? 'active' : ''}`}
            onClick={() => setWatchlistOpen(!uiState.watchlistOpen)}
          >
            <SidebarIcon />
          </button>
        )}

        <button
          className="tb-btn"
          onClick={() => setSettingsOpen(true)}
        >
          <SettingsIcon />
        </button>
      </div>
    </header>
  );
};
