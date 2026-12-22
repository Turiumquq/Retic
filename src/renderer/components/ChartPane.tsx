import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  dispose,
  init,
  type Chart,
  type Crosshair,
  type KLineData,
  type Point,
  utils as klineUtils,
} from 'klinecharts';
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import {
  ChevronDownSmallIcon,
  ChevronRightSmallIcon,
  EyeIcon,
  EyeOffIcon,
  MoreIcon,
  SlidersIcon,
} from './IndicatorIcons.js';
import {
  availableOrderMoves,
  listMergedGuests,
  matchTimeframeVisibilityPreset,
  mergeTargets,
  resolveSubPaneHostId,
  timeframeVisibilityPreset,
  type IndicatorOrderMove,
  type TimeframeVisibilityPreset,
} from '../../shared/indicatorArrange.js';
import { useShallow } from 'zustand/react/shallow';
import {
  alignBarsToSessionTimeline,
  buildIntradaySessionTimeline,
  classifyUsSession,
  doesBarMatchUsSessionFilter,
  getAreaTradingDayKey,
  isCloseStampedRthOnlySeries,
  isIntradayTimeframe,
  isUsSessionInstrument,
  resolveAreaBaseline,
  resolveSlotIndexForTimestamp,
  sliceBarsToTradingDay,
  US_SESSION_FILTER_OPTIONS,
  US_SESSION_LABELS,
  type IntradaySessionTimeline,
  type UsSessionFilter,
  type UsTradingSession,
} from '../../shared/sessionUtils.js';
import {
  getEffectiveIndicatorPaneType,
  hasVisibleOverlayVolume,
  isIndicatorVisibleOnTimeframe,
  isOverlayVolumeIndicator,
} from '../../shared/indicatorLayoutUtils.js';
import { formatTimeframeLabel, parseTimeframe } from '../../shared/timeframeUtils.js';
import { alertLinePrice, isAlertLive, withAlertPrice } from '../../shared/alertEngine.js';
import { AlertIcon } from './ToolbarIcons.js';
import {
  formatBarCountdown,
  isMarketTradingAt,
  shouldShowBarCountdown,
} from '../../shared/marketHours.js';
import type { AppSettings, Candle, ChartSlotState, IndicatorInstance } from '../../shared/types.js';

import {
  applyChartViewportSettings,
  applyDrawingsOverlayState,
  applySubPaneLayoutOnChart,
  candleTopGapFor,
  applyTimeRangePreset,
  applyVisibleRangePreset,
  AREA_SINGLE_DAY_RIGHT_OFFSET_PX,
  buildChartStyles,
  captureSubPaneHeights,
  cleanupChartCustomRuntimes,
  ensureYAxisSkipsHiddenIndicators,
  exportChartDrawings,
  fitFixedSessionAreaViewport,
  getAreaChartVwapAtIndex,
  getChartDrawingSnapshot,
  getIndicatorLegendValues,
  isChartYAxisAutoScale,
  measureSubPaneRects,
  removeInProgressDrawings,
  removeTransientDrawings,
  resetChartYAxisAutoScale,
  restoreCandleBarSpace,
  clearChartIndicatorResults,
  relayoutAfterQuickIndicators,
  restoreChartDrawings,
  setChartDrawingLock,
  setChartIndicatorWarmupBars,
  overlayRightClickedRecently,
  startInteractiveDrawing,
  syncAreaChartOverlay,
  syncAreaSessionXAxis,
  syncIndicatorsOnChart,
  applyIndicatorPrecisionOnChart,
  syncPercentageYAxisBaseline,
  refreshPercentageYAxisBase,
  syncUsSessionBackground,
  timeframeToPeriod,
  updateChartDrawing,
  type DrawingEventCallbacks,
  type SubPaneRect,
} from '../engine/klineAdapter.js';
import { attachAxisWheelZoomFix } from '../engine/chartAxisUtils.js';
import { attachTradingViewYAxis } from '../engine/tvYAxisRenderer.js';
import {
  buildOverlayStylesPatch,
  DRAWING_TOOL_META,
  saveFibDefaults,
  type DrawingConfig,
  type SelectedDrawingSnapshot,
} from '../engine/drawingConfig.js';
import {
  BUILTIN_INDICATORS,
  resolveBuiltinCalcParams,
  resolveIndicatorLineStyles,
} from '../engine/builtins.js';
import {
  FUNDAMENTAL_PERIOD_MODE_LABELS,
  getFundamentalMeta,
  resolveFundamentalPeriodMode,
} from '../engine/fundamentalIndicators.js';
import { getDrawingKey, useAppStore } from '../store/useAppStore.js';
import {
  formatCandleTimestamp,
  formatTurnoverCompact,
  formatVolumeCompact,
} from '../utils/chartFormat.js';
import { getEffectivePrecision } from '../utils/watchlistUtils.js';
import { LiveBarBuffer, mergeFetchedBars, placeOlderBar } from '../utils/liveBars.js';
import {
  getKlineSnapshot,
  resolveEmptyInitRetryDelayMs,
  saveKlineSnapshot,
  snapshotIsBehind,
  snapshotMissesBars,
} from '../utils/klineSnapshot.js';
import { loadThemeLabState, resolveActiveChartOverrides } from '../utils/themeLab.js';
import { DrawingFloatingBar } from './DrawingFloatingBar.js';
import { FeedStatusDot } from './FeedStatusDot.js';
import { ChartLoadingBar, useLoadingBarPhase } from './ChartLoadingBar.js';
import { ContextMenu, type ContextMenuNode } from './ContextMenu.js';
import { ChartEventMarks } from './ChartEventMarks.js';
import { SelectBox } from './SelectBox.js';
import { ReplaySummaryModal, type ReplaySummary } from './ReplaySummaryModal.js';
import {
  EMPTY_SIM,
  barCloseTime,
  replayIndexAtAnchor,
  replayIndexAtOrAfter,
  simFlatten,
  simOrder,
  simStats,
  simUnrealized,
  type SimState,
} from '../utils/replay.js';
import { DrawingSettingsModal } from './DrawingSettingsModal.js';
import { DrawingTextEditor } from './DrawingTextEditor.js';
import {
  buildDrawingTextFigure,
  hasInlineTextEditor,
  setDrawingTextEditing,
} from '../engine/overlays/textEditing.js';
import { clearOverlaySelection } from '../engine/overlays/overlayInteraction.js';

interface ChartPaneProps {
  tabId: string;
  slot: ChartSlotState;
  isActive: boolean;
  showActiveRing: boolean;
  canMaximize: boolean;
  isMaximized: boolean;
}

type ReplayUiState =
  | { phase: 'select' }
  | { phase: 'run'; index: number; total: number; playing: boolean };

const REPLAY_SPEEDS = [1, 2, 5, 10] as const;

interface HudBarInfo {
  dataIndex: number;
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  turnover?: number;
  prevClose: number;
}

const weekdayFormatters = new Map<string, Intl.DateTimeFormat>();
function crosshairWeekday(dateTimeFormat: Intl.DateTimeFormat, timestamp: number): string {
  const timeZone = dateTimeFormat.resolvedOptions().timeZone;
  let fmt = weekdayFormatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('zh-CN', { timeZone, weekday: 'short' });
    weekdayFormatters.set(timeZone, fmt);
  }
  return fmt.format(timestamp);
}

/**
 * Indicators drawn on the chart. In a split view a collapsed sub-pane is left off: its
 * title strip would cost the candles height. It is listed with the main pane's
 * indicators instead, where it can be expanded.
 */
/** Split views: the candle pane keeps at least this share of the chart's height. */
const SPLIT_MIN_CANDLE_SHARE = 0.6;
/** Split views: room above the highest bar for the HUD's two lines. */
const SPLIT_HUD_CLEARANCE_PX = 56;

function indicatorsOnChart(
  list: IndicatorInstance[],
  splitView: boolean,
  volumeDisplayMode: AppSettings['volumeDisplayMode'],
): IndicatorInstance[] {
  if (!splitView) return list;
  const byId = new Map(list.map((ind) => [ind.instanceId, ind]));
  return list.filter((ind) => {
    if (getEffectiveIndicatorPaneType(ind, volumeDisplayMode) !== 'sub') return true;
    const pane = byId.get(resolveSubPaneHostId(ind, list, volumeDisplayMode)) ?? ind;
    return !pane.paneCollapsed;
  });
}

export const ChartPane: React.FC<ChartPaneProps> = React.memo(({
  tabId,
  slot: storedSlot,
  isActive,
  showActiveRing,
  canMaximize,
  isMaximized,
}) => {
  // 分时 plots one trading day at 1m as an area, whatever chart kind is picked, and hides
  // main-pane overlay indicators (keeping its own prev-close baseline, VWAP line, and
  // sub-pane indicators). The stored timeframe, chart kind and indicators are left untouched.
  const slot = useMemo(() => {
    if (storedSlot.intraday !== true) return storedSlot;
    return {
      ...storedSlot,
      chartType: 'area' as const,
      timeframe: '1m' as const,
      indicators: storedSlot.indicators.filter((ind) => ind.paneType === 'sub'),
    };
  }, [storedSlot]);

  const hostRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<Chart | null>(null);
  const [chartInstance, setChartInstance] = useState<Chart | null>(null);
  const liveCbRef = useRef<((data: KLineData) => void) | null>(null);
  const slotRef = useRef(slot);
  slotRef.current = slot;

  const settings = useAppStore((s) => s.settings);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const uiState = useAppStore((s) => s.uiState);
  const updateUiState = useAppStore((s) => s.updateUiState);

  const resolvedTheme = useAppStore((s) => s.resolvedTheme);
  const resolvedThemeRef = useRef(resolvedTheme);
  resolvedThemeRef.current = resolvedTheme;

  const watchlistMeta = useAppStore((s) => s.watchlistMeta);
  const watchlistMetaRef = useRef(watchlistMeta);
  watchlistMetaRef.current = watchlistMeta;

  const drawingsMap = useAppStore((s) => s.drawings);
  const drawingsRef = useRef(drawingsMap);
  drawingsRef.current = drawingsMap;

  const scripts = useAppStore((s) => s.scripts);
  const scriptRevision = useAppStore((s) => s.scriptRevision);
  const activeDrawingTool = useAppStore((s) => s.activeDrawingTool);
  const magnetMode = useAppStore((s) => s.magnetMode);
  const stayInDrawingMode = useAppStore((s) => s.stayInDrawingMode);
  const stayInDrawingModeRef = useRef(stayInDrawingMode);
  stayInDrawingModeRef.current = stayInDrawingMode;
  const drawingsLocked = useAppStore((s) => s.drawingsLocked);
  const drawingsLockedRef = useRef(drawingsLocked);
  drawingsLockedRef.current = drawingsLocked;
  const drawingsVisible = useAppStore((s) => s.drawingsVisible);
  const drawingsVisibleRef = useRef(drawingsVisible);
  drawingsVisibleRef.current = drawingsVisible;
  const drawingCommand = useAppStore((s) => s.drawingCommand);
  const rangePresetCommand = useAppStore((s) => s.rangePresetCommand);
  const chartFocusCommand = useAppStore((s) => s.chartFocusCommand);
  const yAxisResetCommand = useAppStore((s) => s.yAxisResetCommand);
  const screenshotCommand = useAppStore((s) => s.screenshotCommand);
  const drawingRestoreCommand = useAppStore((s) => s.drawingRestoreCommand);
  const replaySlotId = useAppStore((s) => s.replaySlotId);
  const setReplaySlotId = useAppStore((s) => s.setReplaySlotId);
  const themeLabRev = useAppStore((s) => s.themeLabRev);
  const slotAlerts = useAppStore(
    useShallow((s) =>
      s.alerts.filter(
        (a) =>
          a.instrument.id === slot.instrument.id && isAlertLive(a) && alertLinePrice(a) !== null,
      ),
    ),
  );
  const updateAlert = useAppStore((s) => s.updateAlert);
  const removeAlert = useAppStore((s) => s.removeAlert);
  const openAlertEditor = useAppStore((s) => s.openAlertEditor);

  const setActiveSlot = useAppStore((s) => s.setActiveSlot);
  const setMaximizedSlotId = useAppStore((s) => s.setMaximizedSlotId);
  const toggleIndicatorVisibility = useAppStore((s) => s.toggleIndicatorVisibility);
  const toggleIndicatorPaneCollapsed = useAppStore(
    (s) => s.toggleIndicatorPaneCollapsed,
  );
  const removeIndicator = useAppStore((s) => s.removeIndicator);
  const reorderIndicator = useAppStore((s) => s.reorderIndicator);
  const moveIndicatorPane = useAppStore((s) => s.moveIndicatorPane);
  const duplicateIndicator = useAppStore((s) => s.duplicateIndicator);
  const updateIndicatorConfig = useAppStore((s) => s.updateIndicatorConfig);
  const toggleFavoriteIndicator = useAppStore((s) => s.toggleFavoriteIndicator);
  const favoriteIndicators = useAppStore((s) => s.settings.favoriteIndicators);
  const setEditingIndicator = useAppStore((s) => s.setEditingIndicator);
  const setActiveScriptId = useAppStore((s) => s.setActiveScriptId);
  const setEditorOpen = useAppStore((s) => s.setEditorOpen);
  const setActiveDrawingTool = useAppStore((s) => s.setActiveDrawingTool);
  const saveDrawingsForKey = useAppStore((s) => s.saveDrawingsForKey);
  const setSlotYAxisAuto = useAppStore((s) => s.setSlotYAxisAuto);
  const setSlotAreaSessionFilter = useAppStore((s) => s.setSlotAreaSessionFilter);
  const setSlotTimeframe = useAppStore((s) => s.setSlotTimeframe);
  const openSettingsAt = useAppStore((s) => s.openSettingsAt);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const showToast = useAppStore((s) => s.showToast);
  const areaQuotePrevClose = useAppStore((s) =>
    slot.intraday === true ? s.quotes[slot.instrument.id]?.prevClose : undefined,
  );
  const fundamentalsEntry = useAppStore((s) => s.fundamentalsById[slot.instrument.id]);
  const fundamentalsEntryRef = useRef(fundamentalsEntry);
  fundamentalsEntryRef.current = fundamentalsEntry;
  const loadCompanyFundamentals = useAppStore((s) => s.loadCompanyFundamentals);

  const [loading, setLoading] = useState(true);
  const loadingRef = useRef(loading);
  loadingRef.current = loading;
  const loadingPhase = useLoadingBarPhase(loading);
  const [emptySessionNotice, setEmptySessionNotice] = useState<UsSessionFilter | null>(null);
  const [emptyDataNotice, setEmptyDataNotice] = useState<
    'mt5_disabled' | 'timeframe_empty' | 'empty' | null
  >(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [dataRev, setDataRev] = useState(0);
  const [areaDayOffset, setAreaDayOffset] = useState(0);
  const [areaDayInfo, setAreaDayInfo] = useState<{
    dayKey: string | null;
    availableDays: string[];
    dayOffset: number;
    prevDayClose?: number;
    sameDayRthClose?: number;
    isLatestTradingDay?: boolean;
  }>({ dayKey: null, availableDays: [], dayOffset: 0 });
  const [drawRestartSeq, setDrawRestartSeq] = useState(0);
  const [hudBar, setHudBar] = useState<HudBarInfo | null>(null);
  const [canvasMenu, setCanvasMenu] = useState<{ x: number; y: number; price?: number } | null>(
    null,
  );
  const [alertMenu, setAlertMenu] = useState<{ x: number; y: number; alertId: string } | null>(
    null,
  );
  const [indicatorMenu, setIndicatorMenu] = useState<
    { x: number; y: number; instanceId: string } | null
  >(null);
  const [alertDrag, setAlertDrag] = useState<{ id: string; price: number } | null>(null);
  const [hoverTooltip, setHoverTooltip] = useState<{
    bar: HudBarInfo;
    x: number;
    y: number;
  } | null>(null);
  const indicatorsCollapsed = Boolean(uiState.indicatorsCollapsed);
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);
  const [editingOverlayId, setEditingOverlayId] = useState<string | null>(null);
  /** A text drawing whose text is being typed in place. */
  const [textEdit, setTextEdit] = useState<{
    id: string;
    isNew: boolean;
    /** Text before typing started: Esc puts it back. */
    initial: string;
  } | null>(null);
  const [drawingUiRev, setDrawingUiRev] = useState(0);
  const [yAxisAuto, setYAxisAuto] = useState(true);
  const [subPaneRects, setSubPaneRects] = useState<Record<string, SubPaneRect>>({});
  // Bumped on scroll / zoom / resize so price-anchored HTML (alert lines) re-measures.
  const [viewRev, setViewRev] = useState(0);
  const [replay, setReplay] = useState<ReplayUiState | null>(null);
  const replayUiRef = useRef(replay);
  replayUiRef.current = replay;
  const [replaySpeed, setReplaySpeed] = useState<number>(1);
  const [replayHoverX, setReplayHoverX] = useState<number | null>(null);
  /** While set, the data loader serves these bars (up to `index`) instead of the feed. */
  const replayDataRef = useRef<{ bars: KLineData[]; index: number } | null>(null);
  /** Close time to resume at after a timeframe switch mid-replay. */
  const pendingReplayAnchorRef = useRef<number | null>(null);
  /** Anchor of the last timeframe switch; reused while no bar has been stepped since. */
  const lastReplayAnchorRef = useRef<{ anchor: number; index: number } | null>(null);
  const [replayDate, setReplayDate] = useState('');
  const [sim, setSim] = useState<SimState>(EMPTY_SIM);
  const simRef = useRef(sim);
  simRef.current = sim;
  const [simQtyText, setSimQtyText] = useState('1');
  /** Realized + unrealized P&L after each replayed bar, for max drawdown. */
  const simEquityRef = useRef<number[]>([]);
  const [replaySummary, setReplaySummary] = useState<ReplaySummary | null>(null);
  const replayPressRef = useRef<{ x: number; y: number } | null>(null);

  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const pointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const splitView = canMaximize && !isMaximized;
  const splitViewRef = useRef(splitView);
  splitViewRef.current = splitView;
  /** Crosshair x on the chart, or null when it is off a bar (the HUD shows the latest). */
  const crosshairXRef = useRef<number | null>(null);
  const hostRectRef = useRef<DOMRect | null>(null);
  const hostSizeRef = useRef<{ width: number; height: number }>({ width: 600, height: 400 });
  const isPointerDownRef = useRef(false);
  const isPaneDraggingRef = useRef(false);
  const paneHeightsDirtyRef = useRef(false);
  const paneDragCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const viewRevRafRef = useRef<number | null>(null);
  const hudRafRef = useRef<number | null>(null);
  const pendingHudRef = useRef<HudBarInfo | null>(null);
  const lastHudKeyRef = useRef<string>('');
  const needsViewRevRef = useRef(false);
  const closeStampedRthOnlyRef = useRef(false);
  const yAxisAutoRef = useRef(true);
  const selectedOverlayIdRef = useRef(selectedOverlayId);
  selectedOverlayIdRef.current = selectedOverlayId;
  const editingOverlayIdRef = useRef(editingOverlayId);
  editingOverlayIdRef.current = editingOverlayId;
  const editingInitialRef = useRef<SelectedDrawingSnapshot | null>(null);

  const effectivePrecision = getEffectivePrecision(
    slot.instrument,
    watchlistMeta[slot.instrument.id],
  );
  const effectivePrecisionRef = useRef(effectivePrecision);
  effectivePrecisionRef.current = effectivePrecision;

  const isAreaChart = slot.intraday === true;
  const isUsSession = isUsSessionInstrument(slot.instrument);
  const isIntraday = isIntradayTimeframe(slot.timeframe);
  const isUsIntraday = isUsSession && isIntraday;
  const areaSessionFilter: UsSessionFilter = isUsSession ? (slot.areaSessionFilter ?? 'all') : 'all';
  const effectiveSessionFilter: UsSessionFilter = !isUsIntraday
    ? 'all'
    : isAreaChart
      ? areaSessionFilter
      : settings.usRegularHoursOnly
        ? 'regular'
        : 'all';
  const effectiveSessionFilterRef = useRef<UsSessionFilter>(effectiveSessionFilter);
  effectiveSessionFilterRef.current = effectiveSessionFilter;
  const isAreaChartRef = useRef(isAreaChart);
  isAreaChartRef.current = isAreaChart;
  // Prev close the area axis measures its % labels against (set once the baseline resolves).
  const areaEndInsetRef = useRef(AREA_SINGLE_DAY_RIGHT_OFFSET_PX);
  const areaDayOffsetRef = useRef(areaDayOffset);
  areaDayOffsetRef.current = areaDayOffset;
  const areaDayInfoRef = useRef(areaDayInfo);
  areaDayInfoRef.current = areaDayInfo;
  const areaTimelineStateRef = useRef<{
    timeline: IntradaySessionTimeline;
    firstSlot: number;
    lastSlot: number;
    closeStamped: boolean;
  } | null>(null);
  const rawAreaBarsCacheRef = useRef<{
    key: string;
    bars: Candle[];
    warmupByDay: Map<string, Candle[]>;
  } | null>(null);

  const loadSeqRef = useRef(0);
  const emptyRetryRef = useRef<{
    key: string;
    count: number;
    timer: ReturnType<typeof setTimeout> | null;
  }>({ key: '', count: 0, timer: null });
  const lastEmptyHealAtRef = useRef(0);
  /**
   * Set while a reload the user did not ask for runs (provider switch, gap too large
   * to fill): no dimming, and the view goes back to the bar it showed on the right
   * (null: it was following the latest bar, which a reload does anyway).
   */
  const quietReloadRef = useRef<{ rightTs: number | null } | null>(null);
  /** The next reload nonce bump came from the data side, not from the user. */
  const quietNextReloadRef = useRef(false);
  /** Identity of the series on the chart, to tell a new symbol or timeframe from a reload. */
  const loadedSeriesKeyRef = useRef<string | null>(null);
  /**
   * Call right before a series' first bars go in. Indicator values of the previous
   * symbol or timeframe are dropped (the price axis would span both until every
   * indicator recomputes), and the chart is laid out again as soon as the quick
   * indicators have their values instead of waiting for a slow script.
   */
  const beginSeries = (chart: Chart, key: string) => {
    if (loadedSeriesKeyRef.current !== key) clearChartIndicatorResults(chart);
    loadedSeriesKeyRef.current = key;
    relayoutAfterQuickIndicators(chart);
  };
  const reloadKeepingView = (chart: Chart) => {
    const list = chart.getDataList();
    const range = chart.getVisibleRange();
    const following = list.length === 0 || range.realTo >= list.length;
    quietReloadRef.current = {
      rightTs: following ? null : list[Math.max(0, Math.min(list.length - 1, range.realTo - 1))].timestamp,
    };
    chart.resetData();
  };
  const clearEmptyRetry = () => {
    if (emptyRetryRef.current.timer) {
      clearTimeout(emptyRetryRef.current.timer);
      emptyRetryRef.current.timer = null;
    }
  };
  const prevInstIdRef = useRef(slot.instrument.id);
  const prevPrecRef = useRef(effectivePrecision);
  const prevTfRef = useRef(slot.timeframe);
  const prevSessionFilterRef = useRef(effectiveSessionFilter);
  const prevIsAreaChartRef = useRef(isAreaChart);
  const prevAreaDayOffsetRef = useRef(areaDayOffset);
  const prevReloadNonceRef = useRef(reloadNonce);
  const lastScreenshotSeqRef = useRef(screenshotCommand?.seq ?? 0);
  const lastRangeSeqRef = useRef(rangePresetCommand?.seq ?? 0);
  const lastFocusSeqRef = useRef(chartFocusCommand?.seq ?? 0);
  const lastYAxisResetSeqRef = useRef(yAxisResetCommand?.seq ?? 0);
  const lastDrawingSeqRef = useRef(drawingCommand?.seq ?? 0);
  const lastRestoreSeqRef = useRef(drawingRestoreCommand?.seq ?? 0);
  const subId = `sub-${tabId}-${slot.slotId}`;

  const getActiveIndicators = (s: ChartSlotState): IndicatorInstance[] =>
    s.indicators.filter((ind) => isIndicatorVisibleOnTimeframe(ind, s.timeframe));

  // Last candle y-axis top gap set by syncCandleTopGap (null: the default was put back).
  const candleTopGapRef = useRef<number | null>(null);
  const syncCandleTopGap = () => {
    const chart = chartRef.current;
    if (!chart || isAreaChartRef.current) return;
    const top = candleTopGapFor(
      chart,
      splitViewRef.current ? SPLIT_HUD_CLEARANCE_PX : 0,
      hasVisibleOverlayVolume(
        getActiveIndicators(slotRef.current),
        settingsRef.current.volumeDisplayMode,
      ),
    );
    if (top === candleTopGapRef.current) return;
    candleTopGapRef.current = top;
    chart.overrideYAxis({ paneId: 'candle_pane', gap: { top } });
  };

  const syncSubPaneRects = () => {
    const chart = chartRef.current;
    if (!chart) return;
    syncCandleTopGap();
    const next = measureSubPaneRects(
      chart,
      getActiveIndicators(slotRef.current),
      settingsRef.current.volumeDisplayMode,
    );
    setSubPaneRects((prev) => {
      const prevKeys = Object.keys(prev);
      const nextKeys = Object.keys(next);
      if (prevKeys.length === nextKeys.length) {
        let same = true;
        for (const k of nextKeys) {
          const a = prev[k];
          const b = next[k];
          if (
            !a ||
            a.top !== b.top ||
            a.left !== b.left ||
            a.width !== b.width ||
            a.height !== b.height ||
            a.collapsed !== b.collapsed
          ) {
            same = false;
            break;
          }
        }
        if (same) return prev;
      }
      return next;
    });
  };

  const commitDraggedPaneHeights = () => {
    if (paneDragCommitTimerRef.current) {
      clearTimeout(paneDragCommitTimerRef.current);
      paneDragCommitTimerRef.current = null;
    }
    if (!paneHeightsDirtyRef.current) return;
    paneHeightsDirtyRef.current = false;
    isPaneDraggingRef.current = false;
    const chart = chartRef.current;
    if (!chart) return;
    const heights = captureSubPaneHeights(
      chart,
      getActiveIndicators(slotRef.current),
      settingsRef.current.volumeDisplayMode,
    );
    if (Object.keys(heights).length > 0) {
      useAppStore
        .getState()
        .updateIndicatorPaneHeights(
          slotRef.current.slotId,
          heights,
          hostRef.current?.clientHeight ?? 0,
        );
    }
  };

  const syncYAxisAutoState = (forceStoreSync = false) => {
    const chart = chartRef.current;
    if (!chart) return;
    const next = isChartYAxisAutoScale(chart);
    if (yAxisAutoRef.current !== next) {
      yAxisAutoRef.current = next;
      setYAxisAuto(next);
      setSlotYAxisAuto(slotRef.current.slotId, next);
    } else if (forceStoreSync) {
      setSlotYAxisAuto(slotRef.current.slotId, next);
    }
  };

  const handleResetYAxisAuto = () => {
    const chart = chartRef.current;
    if (!chart) return;
    resetChartYAxisAutoScale(chart);
    syncYAxisAutoState();
  };

  const persistCurrentDrawings = () => {
    const chart = chartRef.current;
    if (!chart) return;
    const key = getDrawingKey(slotRef.current);
    saveDrawingsForKey(key, exportChartDrawings(chart), slotRef.current.slotId);
  };

  const drawingCallbacksRef = useRef<DrawingEventCallbacks>({
    onChanged: () => {},
  });
  drawingCallbacksRef.current = {
    onChanged: () => {
      persistCurrentDrawings();
      setDrawingUiRev((n) => n + 1);
    },
    onDone: () => {
      if (stayInDrawingModeRef.current) {
        setDrawRestartSeq((n) => n + 1);
      } else {
        setActiveDrawingTool(null);
      }
    },
    onCanceled: () => {
      setDrawRestartSeq((n) => n + 1);
    },
    onSelected: (id) => {
      setSelectedOverlayId(id);
      setDrawingUiRev((n) => n + 1);
    },
    onDeselected: (id) => {
      setSelectedOverlayId((cur) => (cur === id ? null : cur));
    },
    onCreated: (id, name) => {
      if (hasInlineTextEditor(name)) openTextEdit(id, true);
    },
    onDoubleClick: (id) => {
      const chart = chartRef.current;
      if (!chart) return;
      const snap = getChartDrawingSnapshot(chart, id);
      if (snap && hasInlineTextEditor(snap.name)) {
        if (!snap.lock) openTextEdit(id, false);
      } else if (snap) {
        editingInitialRef.current = snap;
        setSelectedOverlayId(id);
        setEditingOverlayId(id);
      }
    },
    onDeleted: (id) => {
      setSelectedOverlayId((cur) => (cur === id ? null : cur));
      setEditingOverlayId((cur) => (cur === id ? null : cur));
      setTextEdit((cur) => (cur?.id === id ? null : cur));
    },
  };

  const stableDrawingCallbacks: DrawingEventCallbacks = {
    onChanged: () => drawingCallbacksRef.current.onChanged(),
    onDone: () => drawingCallbacksRef.current.onDone?.(),
    onCreated: (id, name) => drawingCallbacksRef.current.onCreated?.(id, name),
    onCanceled: () => drawingCallbacksRef.current.onCanceled?.(),
    onSelected: (id) => drawingCallbacksRef.current.onSelected?.(id),
    onDeselected: (id) => drawingCallbacksRef.current.onDeselected?.(id),
    onDoubleClick: (id) => drawingCallbacksRef.current.onDoubleClick?.(id),
    onDeleted: (id) => drawingCallbacksRef.current.onDeleted?.(id),
  };

  const makeHudKey = (info: HudBarInfo): string =>
    `${info.dataIndex}|${info.timestamp}|${info.open}|${info.high}|${info.low}|${info.close}|${info.volume}|${info.turnover ?? ''}|${info.prevClose}`;

  const commitHudBar = (info: HudBarInfo | null) => {
    if (hudRafRef.current !== null) {
      cancelAnimationFrame(hudRafRef.current);
      hudRafRef.current = null;
    }
    pendingHudRef.current = null;
    if (!info) {
      if (lastHudKeyRef.current !== '') {
        lastHudKeyRef.current = '';
        setHudBar(null);
      }
      return;
    }
    const key = makeHudKey(info);
    if (key === lastHudKeyRef.current) return;
    lastHudKeyRef.current = key;
    setHudBar(info);
  };

  const scheduleHudBar = (info: HudBarInfo) => {
    const key = makeHudKey(info);
    if (key === lastHudKeyRef.current && hudRafRef.current === null) return;
    pendingHudRef.current = info;
    if (hudRafRef.current !== null) return;
    hudRafRef.current = requestAnimationFrame(() => {
      hudRafRef.current = null;
      const next = pendingHudRef.current;
      pendingHudRef.current = null;
      if (!next) return;
      const nextKey = makeHudKey(next);
      if (nextKey === lastHudKeyRef.current) return;
      lastHudKeyRef.current = nextKey;
      setHudBar(next);
    });
  };

  const syncLastBarHud = (chart: Chart) => {
    const list = chart.getDataList();
    if (list.length === 0) {
      commitHudBar(null);
      return;
    }
    const lastIdx = list.length - 1;
    const last = list[lastIdx];
    const prevClose = list.length > 1 ? list[lastIdx - 1].close : last.open;
    commitHudBar({
      dataIndex: lastIdx,
      timestamp: last.timestamp,
      open: last.open,
      high: last.high,
      low: last.low,
      close: last.close,
      volume: last.volume ?? 0,
      turnover: last.turnover,
      prevClose,
    });
  };

  /**
   * After bars change: keep showing the bar under the crosshair (its values may have
   * changed, or it may now be a different bar if the view moved); the latest bar only
   * when the crosshair is off the chart.
   */
  const refreshHudAfterData = (chart: Chart) => {
    const x = crosshairXRef.current;
    const list = chart.getDataList();
    if (x === null || list.length === 0) {
      syncLastBarHud(chart);
      return;
    }
    const converted = chart.convertFromPixel([{ x }], { paneId: 'candle_pane' });
    const idx = (Array.isArray(converted) ? converted[0] : converted)?.dataIndex;
    if (typeof idx !== 'number' || !Number.isInteger(idx) || idx < 0 || idx >= list.length) {
      syncLastBarHud(chart);
      return;
    }
    const bar = list[idx];
    const info: HudBarInfo = {
      dataIndex: idx,
      timestamp: bar.timestamp,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
      volume: bar.volume ?? 0,
      turnover: bar.turnover,
      prevClose: idx > 0 ? list[idx - 1].close : bar.open,
    };
    commitHudBar(info);
    setHoverTooltip((cur) => (cur ? { ...cur, bar: info } : cur));
  };

  // Initialize Chart once per slot mount (NEVER put theme/settings in deps)
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const chart = init(el, {
      locale: 'zh-CN',
      styles: buildChartStyles(
        settingsRef.current,
        resolvedThemeRef.current,
        slotRef.current.chartType,
        false,
        resolveActiveChartOverrides(loadThemeLabState(), resolvedThemeRef.current),
      ),
    });
    if (!chart) return;
    chart.setLayoutOptions({ barSpaceLimit: { min: 1, max: 600 } }); // lowered by the single-day area fit
    chart.getDom()?.classList.add('chart-kline-root');
    ensureYAxisSkipsHiddenIndicators(chart);
    chartRef.current = chart;
    setChartInstance(chart);
    const detachAxisWheelFix = attachAxisWheelZoomFix(el, chart, syncYAxisAutoState);

    const scheduleViewRev = (force = false) => {
      if (!force && !needsViewRevRef.current) return;
      if (viewRevRafRef.current !== null) return;
      viewRevRafRef.current = requestAnimationFrame(() => {
        viewRevRafRef.current = null;
        setViewRev((n) => n + 1);
      });
    };

    const onCrosshair = (raw?: unknown) => {
      // While a new series loads the bars on screen are the old ones.
      if (loadingRef.current) return;
      const ch = raw as Crosshair | undefined;
      const list = chart.getDataList();
      if (list.length === 0) {
        commitHudBar(null);
        setHoverTooltip(null);
        return;
      }

      let idx = typeof ch?.dataIndex === 'number' ? ch.dataIndex : undefined;
      if (idx === undefined && typeof ch?.x === 'number') {
        const converted = chart.convertFromPixel(
          [{ x: ch.x }],
          { paneId: 'candle_pane' },
        );
        const pt = Array.isArray(converted) ? converted[0] : converted;
        idx = pt?.dataIndex;
      }

      if (typeof idx === 'number' && Number.isInteger(idx) && idx >= 0 && idx < list.length) {
        const bar = list[idx];
        const prev = idx > 0 && list[idx - 1] ? list[idx - 1].close : bar.open;
        const info: HudBarInfo = {
          dataIndex: idx,
          timestamp: bar.timestamp,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume ?? 0,
          turnover: bar.turnover,
          prevClose: prev,
        };
        if (typeof ch?.x === 'number') crosshairXRef.current = ch.x;
        if (isPointerDownRef.current) {
          scheduleHudBar(info);
        } else {
          commitHudBar(info);
          if (settingsRef.current.showHoverCard) {
            const ptr = pointerPosRef.current;
            const x = ptr?.x ?? (typeof ch?.x === 'number' ? ch.x : 0);
            const y = ptr?.y ?? (typeof ch?.y === 'number' ? ch.y : 60);
            setHoverTooltip({ bar: info, x, y });
          }
        }
      } else {
        crosshairXRef.current = null;
        setHoverTooltip(null);
        syncLastBarHud(chart);
      }
    };
    chart.subscribeAction('onCrosshairChange', onCrosshair);

    const onPaneDrag = () => {
      isPaneDraggingRef.current = true;
      paneHeightsDirtyRef.current = true;
      syncSubPaneRects();
      if (paneDragCommitTimerRef.current) {
        clearTimeout(paneDragCommitTimerRef.current);
      }
      paneDragCommitTimerRef.current = setTimeout(() => {
        commitDraggedPaneHeights();
      }, 260);
    };
    chart.subscribeAction('onPaneDrag', onPaneDrag);

    const onViewChange = () => {
      refreshPercentageYAxisBase(chart);
      scheduleViewRev();
    };
    chart.subscribeAction('onZoom', onViewChange);
    chart.subscribeAction('onScroll', onViewChange);
    chart.subscribeAction('onVisibleRangeChange', onViewChange);

    const onWindowPointerDone = () => {
      if (!isPointerDownRef.current && !isPaneDraggingRef.current) return;
      isPointerDownRef.current = false;
      commitDraggedPaneHeights();
      syncYAxisAutoState();
      syncSubPaneRects();
      scheduleViewRev();
    };
    const onBeforeUnloadCapture = () => {
      commitDraggedPaneHeights();
    };
    window.addEventListener('mouseup', onWindowPointerDone, true);
    window.addEventListener('pointerup', onWindowPointerDone, true);
    window.addEventListener('beforeunload', onBeforeUnloadCapture, true);

    // Main process switched provider or could not backfill a gap: reload the
    // whole series rather than stitching bars from two sources.
    const offReset = window.tradingAPI.onKlineReset(({ subId: incomingId }) => {
      if (incomingId !== subId || replayDataRef.current) return;
      quietNextReloadRef.current = true;
      setReloadNonce((n) => n + 1);
    });

    // Live bars are applied once per frame: a burst of ticks costs one chart update
    // and one React render instead of one each.
    const liveBuffer = new LiveBarBuffer<Candle>();
    let liveFlushRaf: number | null = null;
    let liveFlushTimer: ReturnType<typeof setTimeout> | null = null;
    const cancelLiveFlush = () => {
      if (liveFlushRaf !== null) cancelAnimationFrame(liveFlushRaf);
      if (liveFlushTimer !== null) clearTimeout(liveFlushTimer);
      liveFlushRaf = null;
      liveFlushTimer = null;
    };

    /** Writes a bar behind the last one in place, then re-feeds the last bar to redraw. */
    const applyOlderBar = (bar: KLineData): boolean => {
      const feed = liveCbRef.current;
      const list = chart.getDataList();
      const last = list[list.length - 1];
      if (!feed || !last || !placeOlderBar(list, bar)) return false;
      feed(last);
      return true;
    };

    /** Applies one live bar; true when the chart changed. */
    const applyLiveCandle = (candle: Candle): boolean => {
      const feed = liveCbRef.current;
      if (!feed) return false;
      if (chart.getDataList().length === 0) {
        // Live stream is already delivering ticks while history is still empty:
        // pull full history instead of dropping ticks forever.
        const now = Date.now();
        if (now - lastEmptyHealAtRef.current >= 2500) {
          lastEmptyHealAtRef.current = now;
          clearEmptyRetry();
          chart.resetData();
        }
        return false;
      }
      const curSlot = slotRef.current;
      const filter = effectiveSessionFilterRef.current;
      if (isAreaChartRef.current) {
        const curSettings = settingsRef.current;
        const cache = rawAreaBarsCacheRef.current;
        if (cache && cache.bars.length > 0) {
          const lastIdx = cache.bars.length - 1;
          if (cache.bars[lastIdx].timestamp === candle.timestamp) {
            cache.bars[lastIdx] = candle;
          } else if (candle.timestamp > cache.bars[lastIdx].timestamp) {
            cache.bars.push(candle);
          } else {
            placeOlderBar(cache.bars, candle);
          }
        }
        if (
          isUsSessionInstrument(curSlot.instrument) &&
          filter !== 'all' &&
          !doesBarMatchUsSessionFilter(candle.timestamp, curSlot.timeframe, filter)
        ) {
          return false;
        }
        if (areaDayOffsetRef.current > 0) return false;
        const activeDay = areaDayInfoRef.current.dayKey;
        const tickDay = getAreaTradingDayKey(
          candle.timestamp,
          curSlot.instrument,
          curSettings.timezone,
        );
        if (activeDay && tickDay !== activeDay) {
          // A late correction of the previous day's last bar is not a new day.
          if (tickDay < activeDay) return false;
          rawAreaBarsCacheRef.current = null;
          quietNextReloadRef.current = true;
          setReloadNonce((n) => n + 1);
          return false;
        }
        const tlState = areaTimelineStateRef.current;
        if (!tlState) {
          const list = chart.getDataList();
          if (candle.timestamp < list[list.length - 1].timestamp) return applyOlderBar(candle);
          feed(candle);
          return true;
        }
        const slotIdx = resolveSlotIndexForTimestamp(
          candle.timestamp,
          tlState.timeline,
          tlState.closeStamped,
        );
        if (slotIdx < 0 || slotIdx >= tlState.timeline.totalSlots) return false;
        if (slotIdx < tlState.lastSlot) {
          return applyOlderBar({ ...candle, timestamp: tlState.timeline.slotTimestamps[slotIdx] });
        }

        const dataList = chart.getDataList();
        const prevClose = dataList[dataList.length - 1]?.close ?? candle.close;
        if (slotIdx > tlState.lastSlot) {
          for (let gap = tlState.lastSlot + 1; gap < slotIdx; gap++) {
            feed({
              timestamp: tlState.timeline.slotTimestamps[gap],
              open: prevClose,
              high: prevClose,
              low: prevClose,
              close: prevClose,
              volume: 0,
            });
          }
          feed({
            ...candle,
            timestamp: tlState.timeline.slotTimestamps[slotIdx],
          });
          tlState.lastSlot = slotIdx;
          fitFixedSessionAreaViewport(chart, {
            totalSlots: tlState.timeline.totalSlots,
            lastSlot: slotIdx,
            endInset: areaEndInsetRef.current,
          });
        } else {
          feed({
            ...candle,
            timestamp: tlState.timeline.slotTimestamps[slotIdx],
          });
        }
        return true;
      }
      if (
        filter !== 'all' &&
        !doesBarMatchUsSessionFilter(candle.timestamp, curSlot.timeframe, filter)
      ) {
        return false;
      }
      const list = chart.getDataList();
      if (candle.timestamp < list[list.length - 1].timestamp) return applyOlderBar(candle);
      feed(candle);
      return true;
    };

    // A live bar that skips bars inside a session (a push lost to a network blip, or a
    // failed reconciliation upstream) leaves a hole the stream never fills. If it is
    // still there a little later, re-fetch the recent bars and merge them in place.
    let holeTimer: ReturnType<typeof setTimeout> | null = null;
    let lastHoleFetchAt = 0;
    const lastGapIsHole = (): boolean => {
      const spanMin = parseTimeframe(slotRef.current.timeframe)?.approxMinutes ?? 0;
      // Intraday only; daily bars skip weekends and holidays by design.
      if (spanMin <= 0 || spanMin > 60 || isAreaChartRef.current) return false;
      const list = chart.getDataList();
      if (list.length < 2) return false;
      const gap = list[list.length - 1].timestamp - list[list.length - 2].timestamp;
      const span = spanMin * 60_000;
      // Longer gaps are session breaks (overnight, lunch, an RTH-only filter).
      return gap > span * 1.5 && gap <= span * 10;
    };
    const fillHole = async () => {
      lastHoleFetchAt = Date.now();
      const cur = slotRef.current;
      const seq = loadSeqRef.current;
      let fresh: Candle[];
      try {
        fresh = await window.tradingAPI.getKlines({
          instrument: cur.instrument,
          timeframe: cur.timeframe,
          limit: 120,
          fqt: settingsRef.current.defaultFqt,
          sessionFilter: effectiveSessionFilterRef.current,
        });
      } catch {
        return;
      }
      const feed = liveCbRef.current;
      if (seq !== loadSeqRef.current || replayDataRef.current || chartRef.current !== chart || !feed) {
        return;
      }
      const list = chart.getDataList();
      const merged = mergeFetchedBars(list, fresh as KLineData[]);
      if (!merged || (merged.append.length === 0 && !merged.changedOlder)) return;
      const last = list[list.length - 1];
      if (merged.append.length > 0) {
        for (const bar of merged.append) feed(bar);
      } else if (last) {
        feed(last);
      }
      refreshHudAfterData(chart);
      setDataRev((n) => n + 1);
    };
    const checkForHole = () => {
      if (holeTimer !== null || Date.now() - lastHoleFetchAt < 60_000 || !lastGapIsHole()) return;
      // The data source reconciles a few seconds after a new bar; give it the first try.
      holeTimer = setTimeout(() => {
        holeTimer = null;
        void fillHole();
      }, 15_000);
    };

    const flushLive = () => {
      cancelLiveFlush();
      if (replayDataRef.current || !liveCbRef.current) {
        liveBuffer.clear();
        return;
      }
      let changed = false;
      for (const candle of liveBuffer.drain()) {
        if (applyLiveCandle(candle)) changed = true;
      }
      if (changed) {
        refreshHudAfterData(chart);
        setDataRev((n) => n + 1);
        checkForHole();
      }
    };

    const offLive = window.tradingAPI.onKlineUpdate(({ subId: incomingId, candle }) => {
      if (replayDataRef.current) return;
      if (incomingId !== subId || !liveCbRef.current) return;
      liveBuffer.add(candle);
      // The frame callback is the usual path; the timer keeps bars flowing while the
      // window is hidden and frames are paused.
      if (liveFlushRaf === null) liveFlushRaf = requestAnimationFrame(flushLive);
      if (liveFlushTimer === null) liveFlushTimer = setTimeout(flushLive, 250);
    });

    chart.setDataLoader({
      getBars: async ({ type, timestamp, callback }) => {
        const curSlot = slotRef.current;
        const curSettings = settingsRef.current;
        const isArea = isAreaChartRef.current;
        if (type === 'backward' || (isArea && type === 'forward')) {
          callback([], { forward: false, backward: false });
          return;
        }

        const replayData = replayDataRef.current;
        if (replayData) {
          ++loadSeqRef.current;
          if (type !== 'init') {
            callback([], { forward: false, backward: false });
            return;
          }
          setChartIndicatorWarmupBars(chart, []);
          callback(replayData.bars.slice(0, replayData.index + 1), {
            forward: false,
            backward: false,
          });
          setLoading(false);
          setEmptySessionNotice(null);
          setEmptyDataNotice(null);
          syncLastBarHud(chart);
          setDataRev((n) => n + 1);
          restoreChartDrawings(
            chart,
            drawingsRef.current[getDrawingKey(curSlot)] ?? [],
            stableDrawingCallbacks,
            { lockAll: drawingsLockedRef.current, visible: drawingsVisibleRef.current },
          );
          return;
        }

        const seq = ++loadSeqRef.current;
        const filter = effectiveSessionFilterRef.current;
        const quiet = type === 'init' ? quietReloadRef.current : null;
        if (type === 'init') {
          quietReloadRef.current = null;
          if (!quiet) setLoading(true);
          setEmptySessionNotice(null);
          setEmptyDataNotice(null);
        }

        try {
          if (isArea) {
            const isUs = isUsSessionInstrument(curSlot.instrument);
            const fetchLimit = isUs
              ? 3000
              : curSlot.instrument.market === 'CRYPTO'
                ? 2000
                : 1500;
            const cacheKey = `${curSlot.instrument.id}|${curSlot.timeframe}|all|${curSettings.defaultFqt}|${curSettings.cryptoProvider}`;
            let rawBars: Candle[];
            if (rawAreaBarsCacheRef.current?.key === cacheKey) {
              rawBars = rawAreaBarsCacheRef.current.bars;
            } else {
              rawBars = await window.tradingAPI.getKlines({
                instrument: curSlot.instrument,
                timeframe: curSlot.timeframe,
                limit: fetchLimit,
                fqt: curSettings.defaultFqt,
                sessionFilter: 'all',
              });
              if (seq !== loadSeqRef.current) {
                return;
              }
              if (rawBars.length > 0) {
                rawAreaBarsCacheRef.current = {
                  key: cacheKey,
                  bars: rawBars,
                  warmupByDay: new Map<string, Candle[]>(),
                };
              }
            }

            if (rawBars.length === 0) {
              areaTimelineStateRef.current = null;
              syncAreaSessionXAxis(chart, null);
              setChartIndicatorWarmupBars(chart, []);
              callback([], { forward: false, backward: false });
              const retryKey = `area|${curSlot.instrument.id}|${filter}`;
              const attempt =
                emptyRetryRef.current.key === retryKey ? emptyRetryRef.current.count : 0;
              const isMt5Disabled = curSlot.instrument.source === 'mt5' && !curSettings.mt5Enabled;
              const retryDelay =
                isMt5Disabled || attempt >= 2
                  ? null
                  : resolveEmptyInitRetryDelayMs(attempt, {
                      isLocal: curSlot.instrument.source === 'local',
                      hasSessionFilter: false,
                    });
              if (retryDelay !== null) {
                clearEmptyRetry();
                emptyRetryRef.current.key = retryKey;
                emptyRetryRef.current.count = attempt + 1;
                setLoading(true);
                setEmptySessionNotice(null);
                emptyRetryRef.current.timer = setTimeout(() => {
                  emptyRetryRef.current.timer = null;
                  if (seq === loadSeqRef.current && chartRef.current === chart) {
                    chart.resetData();
                  }
                }, retryDelay);
              } else {
                clearEmptyRetry();
                setLoading(false);
                if (curSlot.instrument.source === 'mt5' && !curSettings.mt5Enabled) {
                  setEmptyDataNotice('mt5_disabled');
                } else {
                  setEmptyDataNotice(isIntradayTimeframe(curSlot.timeframe) ? 'timeframe_empty' : 'empty');
                }
              }
              syncLastBarHud(chart);
              setDataRev((n) => n + 1);
              return;
            }

            clearEmptyRetry();
            emptyRetryRef.current.count = 0;

            const sliced = sliceBarsToTradingDay(rawBars, curSlot.instrument, {
              dayOffsetFromLatest: areaDayOffsetRef.current,
              maxWarmupBars: 250,
              timeframe: curSlot.timeframe,
              sessionFilter: filter,
              fallbackTimezone: curSettings.timezone,
            });
            const nextDayInfo = {
              dayKey: sliced.dayKey,
              availableDays: sliced.availableDays,
              dayOffset: sliced.dayOffset,
              prevDayClose: sliced.prevDayClose,
              sameDayRthClose: sliced.sameDayRthClose,
              isLatestTradingDay: sliced.isLatestTradingDay,
            };
            areaDayInfoRef.current = nextDayInfo;
            setAreaDayInfo(nextDayInfo);

            let warmupBars = sliced.warmupBars;
            if (
              warmupBars.length < 250 &&
              sliced.bars.length > 0 &&
              sliced.dayKey
            ) {
              const cachedWarmup = rawAreaBarsCacheRef.current?.warmupByDay.get(sliced.dayKey);
              if (cachedWarmup !== undefined) {
                warmupBars = cachedWarmup;
              } else {
                try {
                  const continuousPrior = await window.tradingAPI.getKlines({
                    instrument: curSlot.instrument,
                    timeframe: curSlot.timeframe,
                    limit: 250,
                    endTime: sliced.bars[0].timestamp,
                    fqt: curSettings.defaultFqt,
                    sessionFilter: 'all',
                  });
                  if (seq !== loadSeqRef.current) {
                    return;
                  }
                  const strictPrior = continuousPrior.filter(
                    (b) => b.timestamp < sliced.bars[0].timestamp,
                  );
                  if (strictPrior.length > warmupBars.length) {
                    warmupBars = strictPrior.slice(-250);
                  }
                  rawAreaBarsCacheRef.current?.warmupByDay.set(sliced.dayKey, warmupBars);
                } catch {
                  // Graceful fallback to sliced.warmupBars
                }
              }
            }

            if (sliced.bars.length === 0 || !sliced.dayKey) {
              areaTimelineStateRef.current = null;
              syncAreaSessionXAxis(chart, null);
              setChartIndicatorWarmupBars(chart, []);
              callback([], { forward: false, backward: false });
              setLoading(false);
              setEmptySessionNotice(filter !== 'all' ? filter : null);
              syncLastBarHud(chart);
              setDataRev((n) => n + 1);
              return;
            }

            const timeline = buildIntradaySessionTimeline({
              instrument: curSlot.instrument,
              dayKey: sliced.dayKey,
              sessionFilter: filter,
              hasOvernightBars: sliced.hasOvernightBars,
              hasExtendedBars: sliced.hasExtendedBars,
              fallbackTimezone: curSettings.timezone,
              stepMinutes: parseTimeframe(curSlot.timeframe)?.approxMinutes ?? 1,
            });
            const aligned = alignBarsToSessionTimeline(sliced.bars, timeline);
            areaTimelineStateRef.current = {
              timeline: aligned.timeline,
              firstSlot: aligned.firstSlot,
              lastSlot: aligned.lastSlot,
              closeStamped: aligned.closeStamped,
            };

            setChartIndicatorWarmupBars(chart, warmupBars);
            syncAreaSessionXAxis(chart, {
              timeline: aligned.timeline,
              displayTimezone: curSettings.timezone,
            });
            beginSeries(chart, `${curSlot.instrument.id}|${curSlot.timeframe}|area`);
            callback(aligned.bars, { forward: false, backward: false });
            setLoading(false);
            setEmptySessionNotice(null);
            setEmptyDataNotice(null);
            syncLastBarHud(chart);
            setDataRev((n) => n + 1);

            if (aligned.bars.length > 0) {
              const targetTotal = aligned.totalSlots;
              const targetLast = aligned.lastSlot;
              requestAnimationFrame(() => {
                if (chartRef.current === chart && isAreaChartRef.current) {
                  fitFixedSessionAreaViewport(chart, {
                    totalSlots: targetTotal,
                    lastSlot: targetLast,
                    endInset: areaEndInsetRef.current,
                  });
                  syncYAxisAutoState();
                }
              });
            }

            const drawKey = getDrawingKey(curSlot);
            const saved = drawingsRef.current[drawKey] ?? [];
            restoreChartDrawings(chart, saved, stableDrawingCallbacks, {
              lockAll: drawingsLockedRef.current,
              visible: drawingsVisibleRef.current,
            });
            return;
          }

          if (type === 'init') {
            areaTimelineStateRef.current = null;
            syncAreaSessionXAxis(chart, null);
            const emptyInfo = { dayKey: null, availableDays: [], dayOffset: 0 };
            areaDayInfoRef.current = emptyInfo;
            setAreaDayInfo(emptyInfo);
          }

          const initLimit = 500;
          const fetchBars = () =>
            window.tradingAPI.getKlines({
              instrument: curSlot.instrument,
              timeframe: curSlot.timeframe,
              limit: type === 'init' ? initLimit : 300,
              endTime: type === 'forward' ? (timestamp ?? undefined) : undefined,
              fqt: curSettings.defaultFqt,
              sessionFilter: filter,
            });
          const snapshotKey =
            type === 'init'
              ? `${curSlot.instrument.id}|${curSlot.timeframe}|${initLimit}|${curSettings.defaultFqt}|${filter}|${curSettings.cryptoProvider}`
              : null;
          const snapshot = snapshotKey ? getKlineSnapshot(snapshotKey, curSlot.timeframe) : null;

          let bars: Candle[];
          if (snapshot && snapshotKey) {
            // Draw the last copy at once; reload only if bars were added since.
            bars = snapshot;
            void fetchBars()
              .then((fresh) => {
                saveKlineSnapshot(snapshotKey, fresh);
                if (
                  seq === loadSeqRef.current &&
                  chartRef.current === chart &&
                  snapshotMissesBars(snapshot, fresh)
                ) {
                  reloadKeepingView(chart);
                  return;
                }
                if (
                  seq === loadSeqRef.current &&
                  chartRef.current === chart &&
                  snapshotIsBehind(snapshot, fresh)
                ) {
                  // Merge in place: a reload would jump the view and flash the chart.
                  const feed = liveCbRef.current;
                  const list = chart.getDataList();
                  const merged = feed ? mergeFetchedBars(list, fresh as KLineData[]) : null;
                  if (!merged) {
                    reloadKeepingView(chart);
                    return;
                  }
                  const last = list[list.length - 1];
                  if (merged.append.length > 0) {
                    for (const bar of merged.append) feed!(bar);
                  } else if (merged.changedOlder && last) {
                    feed!(last);
                  }
                  refreshHudAfterData(chart);
                  setDataRev((n) => n + 1);
                }
              })
              .catch(() => {
                // keep showing the snapshot; the live stream still updates it
              });
          } else {
            bars = await fetchBars();
            if (seq !== loadSeqRef.current) {
              // Never invoke a stale callback: klinecharts would overwrite fresh
              // bars from the newer request with an empty list.
              return;
            }
            if (snapshotKey) saveKlineSnapshot(snapshotKey, bars);
          }

          const anchor = pendingReplayAnchorRef.current;
          if (type === 'init' && anchor !== null) {
            // Timeframe switched mid-replay: resume at the same moment.
            pendingReplayAnchorRef.current = null;
            const full = await loadOlderBars(bars as KLineData[], anchor - 1);
            if (seq !== loadSeqRef.current) return;
            const idx = replayIndexAtAnchor(full, anchor, curSlot.timeframe);
            if (idx >= 0 && idx < full.length - 1) {
              replayDataRef.current = { bars: full, index: idx };
              lastReplayAnchorRef.current = { anchor, index: idx };
              setReplay({ phase: 'run', index: idx, total: full.length, playing: false });
              setChartIndicatorWarmupBars(chart, []);
              callback(full.slice(0, idx + 1), { forward: false, backward: false });
              setLoading(false);
              syncLastBarHud(chart);
              setDataRev((n) => n + 1);
              restoreChartDrawings(
                chart,
                drawingsRef.current[getDrawingKey(curSlot)] ?? [],
                stableDrawingCallbacks,
                { lockAll: drawingsLockedRef.current, visible: drawingsVisibleRef.current },
              );
              return;
            }
            showToast('该周期没有这一时刻之前的数据，已退出回放', 'info');
            setReplay(null);
            if (useAppStore.getState().replaySlotId === curSlot.slotId) setReplaySlotId(null);
          }

          const hasMoreOlder =
            type === 'init'
              ? bars.length >= 20
              : bars.length > 0 && (timestamp == null || bars[0].timestamp < timestamp);
          if (type === 'init') {
            setChartIndicatorWarmupBars(chart, []);
            beginSeries(chart, `${curSlot.instrument.id}|${curSlot.timeframe}|${filter}`);
          }
          callback(bars, { forward: hasMoreOlder, backward: false });
          if (quiet?.rightTs != null && bars.length > 0) {
            chart.scrollToTimestamp(quiet.rightTs);
          }

          if (type === 'init') {
            const retryKey = `${curSlot.instrument.id}|${curSlot.timeframe}|${filter}`;
            if (bars.length > 0) {
              clearEmptyRetry();
              emptyRetryRef.current.key = retryKey;
              emptyRetryRef.current.count = 0;
              setLoading(false);
              setEmptySessionNotice(null);
              setEmptyDataNotice(null);
            } else {
              const attempt =
                emptyRetryRef.current.key === retryKey ? emptyRetryRef.current.count : 0;
              const isMt5Disabled = curSlot.instrument.source === 'mt5' && !curSettings.mt5Enabled;
              const retryDelay =
                isMt5Disabled || attempt >= 2
                  ? null
                  : resolveEmptyInitRetryDelayMs(attempt, {
                      isLocal: curSlot.instrument.source === 'local',
                      hasSessionFilter: filter !== 'all',
                    });
              if (retryDelay !== null) {
                clearEmptyRetry();
                emptyRetryRef.current.key = retryKey;
                emptyRetryRef.current.count = attempt + 1;
                setLoading(true);
                setEmptySessionNotice(null);
                setEmptyDataNotice(null);
                emptyRetryRef.current.timer = setTimeout(() => {
                  emptyRetryRef.current.timer = null;
                  if (seq === loadSeqRef.current && chartRef.current === chart) {
                    chart.resetData();
                  }
                }, retryDelay);
              } else {
                clearEmptyRetry();
                setLoading(false);
                if (filter !== 'all') {
                  setEmptySessionNotice(filter);
                } else if (isMt5Disabled) {
                  setEmptyDataNotice('mt5_disabled');
                } else if (isIntradayTimeframe(curSlot.timeframe)) {
                  setEmptyDataNotice('timeframe_empty');
                } else {
                  setEmptyDataNotice('empty');
                }
              }
            }
            syncLastBarHud(chart);
            setDataRev((n) => n + 1);
            const drawKey = getDrawingKey(curSlot);
            const saved = drawingsRef.current[drawKey] ?? [];
            restoreChartDrawings(chart, saved, stableDrawingCallbacks, {
              lockAll: drawingsLockedRef.current,
              visible: drawingsVisibleRef.current,
            });
          } else {
            setDataRev((n) => n + 1);
          }
        } catch (err) {
          if (seq !== loadSeqRef.current) {
            return;
          }
          if (type === 'init') {
            console.warn('[chart] kline load failed, retrying', err);
            const retryKey = `err|${curSlot.instrument.id}|${curSlot.timeframe}|${filter}`;
            const attempt =
              emptyRetryRef.current.key === retryKey ? emptyRetryRef.current.count : 0;
            clearEmptyRetry();
            emptyRetryRef.current.key = retryKey;
            emptyRetryRef.current.count = attempt + 1;
            const retryDelay =
              attempt >= 2
                ? null
                : resolveEmptyInitRetryDelayMs(attempt, {
                    isLocal: false,
                    hasSessionFilter: false,
                  });
            if (retryDelay !== null) {
              emptyRetryRef.current.timer = setTimeout(() => {
                emptyRetryRef.current.timer = null;
                if (seq === loadSeqRef.current && chartRef.current === chart) {
                  chart.resetData();
                }
              }, retryDelay);
            } else {
              setLoading(false);
              setEmptyDataNotice(
                curSlot.instrument.source === 'mt5' && !curSettings.mt5Enabled
                  ? 'mt5_disabled'
                  : isIntradayTimeframe(curSlot.timeframe)
                    ? 'timeframe_empty'
                    : 'empty',
              );
            }
          }
          callback([], { forward: false, backward: false });
        }
      },
      subscribeBar: ({ callback }) => {
        liveBuffer.clear();
        cancelLiveFlush();
        liveCbRef.current = callback;
        const curSlot = slotRef.current;
        void window.tradingAPI.subscribeKline(
          subId,
          curSlot.instrument,
          curSlot.timeframe,
          settingsRef.current.defaultFqt,
          isAreaChartRef.current ? 'all' : effectiveSessionFilterRef.current,
        );
      },
      unsubscribeBar: () => {
        liveBuffer.clear();
        cancelLiveFlush();
        liveCbRef.current = null;
        void window.tradingAPI.unsubscribeKline(subId);
      },
    });

    const inst = slotRef.current.instrument;
    chart.setSymbol({
      ticker: inst.symbol,
      market: inst.market,
      exchange: inst.exchange ?? '',
      pricePrecision: getEffectivePrecision(inst, watchlistMetaRef.current[inst.id]),
      volumePrecision: inst.volumePrecision ?? 0,
    });
    chart.setPeriod(timeframeToPeriod(slotRef.current.timeframe));
    const initialIndicators = getActiveIndicators(slotRef.current);
    applyChartViewportSettings(
      chart,
      settingsRef.current,
      slotRef.current.yAxisMode ?? 'normal',
      undefined,
      hasVisibleOverlayVolume(
        initialIndicators,
        settingsRef.current.volumeDisplayMode,
      ),
      slotRef.current.intraday === true,
    );
    syncYAxisAutoState(true);

    syncIndicatorsOnChart(
      chart,
      indicatorsOnChart(
        initialIndicators,
        splitViewRef.current,
        settingsRef.current.volumeDisplayMode,
      ),
      useAppStore.getState().scripts,
      el.clientHeight,
      {
        volumeDisplayMode: settingsRef.current.volumeDisplayMode,
        resolvedTheme: resolvedThemeRef.current,
        colorScheme: settingsRef.current.colorScheme,
        timeframe: slotRef.current.timeframe,
        instrument: slotRef.current.instrument,
        fundamentalsEntry: fundamentalsEntryRef.current,
        unitMode: slotRef.current.instrument.market === 'US' ? 'intl' : 'cn',
        minCandleShare: splitViewRef.current ? SPLIT_MIN_CANDLE_SHARE : undefined,
      },
    );
    syncSubPaneRects();
    requestAnimationFrame(() => syncSubPaneRects());
    syncUsSessionBackground(chart, {
      enabled:
        isUsSessionInstrument(inst) &&
        isIntradayTimeframe(slotRef.current.timeframe) &&
        slotRef.current.intraday !== true &&
        settingsRef.current.showUsExtendedHoursBg !== false &&
        effectiveSessionFilterRef.current === 'all',
      resolvedTheme: resolvedThemeRef.current,
    });

    // Under the last-price tag: slot 0 is an optional vertical gap spacer (shown only when
    // countdownGap > 0), slot 1 is the bar countdown while the market trades.
    chart.setFormatter({
      // Crosshair time label carries the weekday: "2026-09-22 周二 14:35".
      formatDate: ({ dateTimeFormat, timestamp, template, type }) => {
        const text = klineUtils.formatDate(dateTimeFormat, timestamp, template);
        if (type !== 'crosshair' || !template.includes('DD')) return text;
        const dateLen = template.indexOf('DD') + 2;
        return `${text.slice(0, dateLen)} ${crosshairWeekday(dateTimeFormat, timestamp)}${text.slice(dateLen)}`;
      },
      formatExtendText: ({ data, index }) => {
        if (!data) return '';
        if (isAreaChartRef.current && areaDayOffsetRef.current > 0) return '';
        const cur = slotRef.current;
        const regularOnly =
          cur.intraday === true
            ? effectiveSessionFilterRef.current === 'regular'
            : Boolean(settingsRef.current.usRegularHoursOnly);
        const now = Date.now();
        if (
          !shouldShowBarCountdown(cur.instrument, cur.timeframe, data.timestamp, now, {
            usRegularOnly: regularOnly,
            closeStampedRthOnly: closeStampedRthOnlyRef.current,
          })
        ) {
          return '';
        }
        const text = formatBarCountdown(cur.timeframe, data.timestamp, now) ?? '';
        if (!text) return '';
        if (index === 0) return ' ';
        return text;
      },
    });

    let lastContainerHeight = el.clientHeight;
    let lastContainerWidth = el.clientWidth;
    hostSizeRef.current = { width: lastContainerWidth, height: lastContainerHeight };
    hostRectRef.current = el.getBoundingClientRect();
    const ro = new ResizeObserver(() => {
      chart.resize();
      const nextHeight = el.clientHeight;
      const nextWidth = el.clientWidth;
      hostSizeRef.current = { width: nextWidth, height: nextHeight };
      hostRectRef.current = el.getBoundingClientRect();
      if (
        isAreaChartRef.current &&
        nextWidth > 0 &&
        Math.abs(nextWidth - lastContainerWidth) >= 2
      ) {
        lastContainerWidth = nextWidth;
        const tlState = areaTimelineStateRef.current;
        if (tlState && chart.getDataList().length > 0) {
          fitFixedSessionAreaViewport(chart, {
            totalSlots: tlState.timeline.totalSlots,
            lastSlot: tlState.lastSlot,
            endInset: areaEndInsetRef.current,
          });
        }
      } else if (nextWidth > 0) {
        lastContainerWidth = nextWidth;
      }
      if (
        nextHeight > 0 &&
        Math.abs(nextHeight - lastContainerHeight) >= 2 &&
        !isPaneDraggingRef.current &&
        !paneHeightsDirtyRef.current
      ) {
        lastContainerHeight = nextHeight;
        applySubPaneLayoutOnChart(
          chart,
          getActiveIndicators(slotRef.current),
          nextHeight,
          settingsRef.current.volumeDisplayMode,
          slotRef.current.instrument.market === 'US' ? 'intl' : 'cn',
          splitViewRef.current ? SPLIT_MIN_CANDLE_SHARE : undefined,
        );
      } else if (nextHeight > 0) {
        lastContainerHeight = nextHeight;
      }
      syncSubPaneRects();
      scheduleViewRev(true);
      // The chart lays out its panes on a later frame; measure again once it has,
      // or the sub-pane legends stay at the old positions until the next data tick.
      requestAnimationFrame(() => {
        syncSubPaneRects();
        requestAnimationFrame(() => syncSubPaneRects());
      });
    });
    ro.observe(el);

    return () => {
      clearEmptyRetry();
      if (viewRevRafRef.current !== null) {
        cancelAnimationFrame(viewRevRafRef.current);
        viewRevRafRef.current = null;
      }
      if (hudRafRef.current !== null) {
        cancelAnimationFrame(hudRafRef.current);
        hudRafRef.current = null;
      }
      pendingHudRef.current = null;
      commitDraggedPaneHeights();
      window.removeEventListener('mouseup', onWindowPointerDone, true);
      window.removeEventListener('pointerup', onWindowPointerDone, true);
      window.removeEventListener('beforeunload', onBeforeUnloadCapture, true);
      detachAxisWheelFix();
      ro.disconnect();
      chart.unsubscribeAction('onCrosshairChange', onCrosshair);
      chart.unsubscribeAction('onPaneDrag', onPaneDrag);
      chart.unsubscribeAction('onZoom', onViewChange);
      chart.unsubscribeAction('onScroll', onViewChange);
      chart.unsubscribeAction('onVisibleRangeChange', onViewChange);
      offLive();
      if (holeTimer !== null) clearTimeout(holeTimer);
      offReset();
      cancelLiveFlush();
      liveBuffer.clear();
      liveCbRef.current = null;
      void window.tradingAPI.unsubscribeKline(subId);
      cleanupChartCustomRuntimes(chart);
      dispose(el);
      chartRef.current = null;
      setChartInstance(null);
    };
  }, [subId]);

  // Attach TradingView-style Y-axis badge renderer in a dedicated effect so HMR or
  // dynamic Y-axis recreations always stay attached without reinitializing chart data.
  useEffect(() => {
    const el = hostRef.current;
    if (!chartInstance || !el) return;
    return attachTradingViewYAxis(chartInstance, el, () => ({
      symbol: slotRef.current.instrument.symbol,
      resolvedTheme: resolvedThemeRef.current,
      showHighLowAxisTags: true,
    }));
  }, [chartInstance]);

  /** Where the "A" sits: bottom of the main pane's price axis, in line with its labels. */
  const axisBox = (() => {
    void dataRev;
    void viewRev;
    const chart = chartRef.current;
    if (!chart) return null;
    const pane = chart.getSize('candle_pane', 'main');
    const yAxis = chart.getSize('candle_pane', 'yAxis');
    if (!pane || !yAxis || yAxis.width < 28 || pane.height < 60) return null;
    const size = 18;
    const inset = 6;
    const axisOnLeft = settings.yAxisPosition === 'left';
    return {
      top: pane.top + pane.height - size - inset,
      left: axisOnLeft ? yAxis.left + yAxis.width - size - inset : yAxis.left + inset,
      size,
    };
  })();

  const chartDataList = (() => {
    void dataRev;
    return chartRef.current?.getDataList() ?? [];
  })();

  const eventMarksActive =
    settings.eventMarks !== false &&
    (slot.instrument.market === 'CN_A' ||
      slot.instrument.market === 'HK' ||
      slot.instrument.market === 'US');
  needsViewRevRef.current =
    slotAlerts.length > 0 ||
    eventMarksActive ||
    textEdit !== null ||
    replay?.phase === 'run' ||
    !yAxisAuto;

  const areaBaseline = isAreaChart
    ? resolveAreaBaseline(chartDataList, {
        instrument: slot.instrument,
        sessionFilter: effectiveSessionFilter,
        fallbackTimezone: settings.timezone,
        prevDayClose: areaDayInfo.prevDayClose,
        sameDayRthClose: areaDayInfo.sameDayRthClose,
        quotePrevClose: areaDayInfo.isLatestTradingDay ? areaQuotePrevClose : undefined,
      })
    : null;


  const areaTrend: 'up' | 'down' | 'neutral' = (() => {
    if (!isAreaChart || chartDataList.length === 0) return 'neutral';
    const latest = chartDataList[chartDataList.length - 1]?.close;
    const refPrice = areaBaseline?.price ?? chartDataList[0]?.open;
    if (!Number.isFinite(latest) || !Number.isFinite(refPrice)) return 'neutral';
    if (latest > refPrice) return 'up';
    if (latest < refPrice) return 'down';
    return 'neutral';
  })();

  // Re-checked every 30s so a session close hides the bar countdown and live pulsing dot.
  const [clockMs, setClockMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setClockMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const areaLive = (() => {
    if (!isAreaChart) return false;
    if (areaDayInfo.dayOffset !== 0 || !areaDayInfo.dayKey) return false;
    const nowDayKey = getAreaTradingDayKey(clockMs, slot.instrument, settings.timezone);
    if (nowDayKey !== areaDayInfo.dayKey) return false;
    if (isUsSession && effectiveSessionFilter !== 'all') {
      return doesBarMatchUsSessionFilter(clockMs, slot.timeframe, effectiveSessionFilter);
    }
    return isMarketTradingAt(slot.instrument, clockMs, { usRegularOnly: false }) !== false;
  })();
  areaEndInsetRef.current = areaLive ? AREA_SINGLE_DAY_RIGHT_OFFSET_PX : 0;

  // Mirrors the formatExtendText rule set up with the chart, so the price tag knows
  // whether to join with the countdown row underneath.
  const latestBarTs = chartDataList.length > 0 ? chartDataList[chartDataList.length - 1].timestamp : null;
  const chartCloseStampedRthOnly = useMemo(() => {
    void dataRev;
    if (!isUsSession) return false;
    const list = chartRef.current?.getDataList() ?? [];
    if (list.length === 0) return false;
    return isCloseStampedRthOnlySeries(list.slice(-40).map((b) => b.timestamp));
  }, [isUsSession, dataRev]);
  closeStampedRthOnlyRef.current = chartCloseStampedRthOnly;
  const countdownShown =
    settings.showLastPriceLine &&
    settings.showBarCountdown !== false &&
    !(isAreaChart && areaDayOffset > 0) &&
    shouldShowBarCountdown(slot.instrument, slot.timeframe, latestBarTs, clockMs, {
      usRegularOnly: isAreaChart
        ? effectiveSessionFilter === 'regular'
        : Boolean(settings.usRegularHoursOnly),
      closeStampedRthOnly: chartCloseStampedRthOnly,
    });

  // Apply chart styles dynamically without destroying chart data
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.setStyles(
      buildChartStyles(
        settings,
        resolvedTheme,
        slot.chartType,
        countdownShown,
        resolveActiveChartOverrides(loadThemeLabState(), resolvedTheme),
        isAreaChart ? { trend: areaTrend, live: areaLive } : undefined,
      ),
    );
  }, [
    settings,
    resolvedTheme,
    slot.chartType,
    countdownShown,
    themeLabRev,
    isAreaChart,
    areaTrend,
    areaLive,
  ]);

  // Fixed-session area mode locks zoom and horizontal scrolling so the full trading
  // session stays mapped edge-to-edge and unreached time remains blank on the right.
  useEffect(() => {
    chartRef.current?.setZoomEnabled(!isAreaChart);
    chartRef.current?.setScrollEnabled(!isAreaChart);
  }, [isAreaChart]);

  useEffect(() => {
    const chart = chartRef.current;
    const tlState = areaTimelineStateRef.current;
    if (!chart || !isAreaChart || !tlState || chart.getDataList().length === 0) return;
    fitFixedSessionAreaViewport(chart, {
      totalSlots: tlState.timeline.totalSlots,
      lastSlot: tlState.lastSlot,
      endInset: areaEndInsetRef.current,
    });
  }, [areaLive, isAreaChart]);

  // Sync area-chart overlay (baseline reference, intraday VWAP, high/low close markers)
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const labOverrides = resolveActiveChartOverrides(loadThemeLabState(), resolvedTheme);
    syncAreaChartOverlay(chart, {
      enabled: isAreaChart,
      instrument: slot.instrument,
      fallbackTimezone: settings.timezone,
      showVwap: settings.areaShowVwap !== false,
      baseline: areaBaseline,
      precision: effectivePrecision,
      yAxisPosition: settings.yAxisPosition,
      resolvedTheme,
      axisFontSize: labOverrides?.highLowSize ?? labOverrides?.axisTextSize,
      fontFamily: labOverrides?.highLowFont ?? labOverrides?.fontFamily,
      vwapColor: labOverrides?.areaVwapColor,
      baselineColor: labOverrides?.areaBaselineColor,
    });
  }, [
    isAreaChart,
    slot.instrument,
    settings.timezone,
    settings.areaShowVwap,
    settings.yAxisPosition,
    areaBaseline?.price,
    areaBaseline?.label,
    effectivePrecision,
    resolvedTheme,
    themeLabRev,
    dataRev,
  ]);

  const activeIndicators = useMemo(
    () => slot.indicators.filter((ind) => isIndicatorVisibleOnTimeframe(ind, slot.timeframe)),
    [slot.indicators, slot.timeframe],
  );

  const hasOverlayVolume = hasVisibleOverlayVolume(
    activeIndicators,
    settings.volumeDisplayMode,
  );

  // Anchor `%` Y-axis mode to the intraday baseline (prev close / session close) in area mode
  useEffect(() => {
    const chart = chartInstance ?? chartRef.current;
    if (!chart) return;
    syncPercentageYAxisBaseline(chart, isAreaChart ? (areaBaseline?.price ?? null) : null);
  }, [chartInstance, subId, isAreaChart, areaBaseline?.price, slot.yAxisMode]);

  // Apply axis position, right offset, and timezone dynamically
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    applyChartViewportSettings(
      chart,
      settings,
      slot.yAxisMode ?? 'normal',
      isAreaChart ? AREA_SINGLE_DAY_RIGHT_OFFSET_PX : undefined,
      hasOverlayVolume,
      isAreaChart,
    );
    // That reset the candle axis gap; put the HUD clearance back.
    candleTopGapRef.current = null;
    syncCandleTopGap();
    if (isAreaChart && areaTimelineStateRef.current) {
      const tlState = areaTimelineStateRef.current;
      syncAreaSessionXAxis(chart, {
        timeline: tlState.timeline,
        displayTimezone: settings.timezone,
      });
      if (chart.getDataList().length > 0) {
        fitFixedSessionAreaViewport(chart, {
          totalSlots: tlState.timeline.totalSlots,
          lastSlot: tlState.lastSlot,
          endInset: areaEndInsetRef.current,
        });
      }
    }
    syncSubPaneRects();
    requestAnimationFrame(() => syncSubPaneRects());
  }, [
    settings.yAxisPosition,
    settings.rightOffsetPx,
    settings.timezone,
    slot.yAxisMode,
    isAreaChart,
    hasOverlayVolume,
  ]);

  // Apply visible bar range presets
  useEffect(() => {
    const chart = chartRef.current;
    if (
      !chart ||
      !rangePresetCommand ||
      rangePresetCommand.slotId !== slot.slotId ||
      rangePresetCommand.seq === lastRangeSeqRef.current
    ) {
      return;
    }
    lastRangeSeqRef.current = rangePresetCommand.seq;
    if (isAreaChartRef.current) {
      const tlState = areaTimelineStateRef.current;
      if (tlState && chart.getDataList().length > 0) {
        fitFixedSessionAreaViewport(chart, {
          totalSlots: tlState.timeline.totalSlots,
          lastSlot: tlState.lastSlot,
          endInset: areaEndInsetRef.current,
        });
      }
      syncYAxisAutoState();
      return;
    }
    const { months } = rangePresetCommand;
    if (months) {
      const covered = applyTimeRangePreset(chart, months);
      if (!covered) {
        const label = months % 12 === 0 ? `${months / 12} 年` : `${months} 个月`;
        showToast(`已加载的历史不足 ${label}，已显示全部；向左拖动图表可加载更早数据`, 'info');
      }
    } else {
      applyVisibleRangePreset(chart, rangePresetCommand.bars);
    }
    syncYAxisAutoState();
  }, [rangePresetCommand, slot.slotId]);

  // Scroll to a fired alert's bar (最近触发). Switching symbol / timeframe reloads the
  // bars first, so wait until the loaded data changes and covers that time.
  useEffect(() => {
    const cmd = chartFocusCommand;
    if (!cmd || cmd.slotId !== slot.slotId || cmd.seq === lastFocusSeqRef.current) return;
    lastFocusSeqRef.current = cmd.seq;
    const signature = () => {
      const list = chartRef.current?.getDataList() ?? [];
      return list.length > 0 ? `${list.length}|${list[0].timestamp}|${list[list.length - 1].timestamp}` : '';
    };
    const start = signature();
    const switching = cmd.waitReload || start === '';
    let tries = 0;
    const timer = window.setInterval(() => {
      const chart = chartRef.current;
      const list = chart?.getDataList() ?? [];
      const covered =
        list.length > 0 && list[0].timestamp <= cmd.timestamp && list[list.length - 1].timestamp >= cmd.timestamp;
      const loaded = slotRef.current.instrument.id === cmd.instrumentId && (!switching || signature() !== start);
      if (chart && loaded && covered) {
        // That puts the bar at the right edge: pull it in a third so what followed shows too.
        chart.scrollToTimestamp(cmd.timestamp, 0);
        const width = chart.getSize()?.width ?? 0;
        if (width > 0) chart.scrollByDistance(-width / 3, 0);
        window.clearInterval(timer);
      } else if (++tries > 40) {
        window.clearInterval(timer);
      }
    }, 150);
    return () => window.clearInterval(timer);
  }, [chartFocusCommand, slot.slotId]);

  // Reset Y-axis auto-fit when triggered from BottomStatusBar
  useEffect(() => {
    const chart = chartRef.current;
    if (
      !chart ||
      !yAxisResetCommand ||
      yAxisResetCommand.slotId !== slot.slotId ||
      yAxisResetCommand.seq === lastYAxisResetSeqRef.current
    ) {
      return;
    }
    lastYAxisResetSeqRef.current = yAxisResetCommand.seq;
    handleResetYAxisAuto();
  }, [yAxisResetCommand, slot.slotId]);

  // Handle screenshot command
  useEffect(() => {
    const chart = chartRef.current;
    if (
      !chart ||
      !screenshotCommand ||
      screenshotCommand.slotId !== slot.slotId ||
      screenshotCommand.seq === lastScreenshotSeqRef.current
    ) {
      return;
    }
    lastScreenshotSeqRef.current = screenshotCommand.seq;
    const bgHex = resolvedThemeRef.current === 'dark' ? '#141415' : '#ffffff';
    const dataUrl = chart.getConvertPictureUrl(true, 'png', bgHex);
    const curSlot = slotRef.current;
    const fileName = `${curSlot.instrument.symbol}-${formatTimeframeLabel(curSlot.timeframe)}.png`;
    void window.tradingAPI
      .saveChartScreenshot(dataUrl, fileName)
      .catch((err) => {
        showToast(err instanceof Error ? err.message : '截图保存失败', 'error');
      });
  }, [screenshotCommand, slot.slotId, showToast]);

  // Sync symbol, precision, timeframe, session filter, area single-day mode, day offset, or forced reload
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const instChanged = prevInstIdRef.current !== slot.instrument.id;
    const precChanged = prevPrecRef.current !== effectivePrecision;
    const prevTf = prevTfRef.current;
    const tfChanged = prevTf !== slot.timeframe;
    const filterChanged = prevSessionFilterRef.current !== effectiveSessionFilter;
    const areaModeChanged = prevIsAreaChartRef.current !== isAreaChart;
    const dayOffsetChanged = prevAreaDayOffsetRef.current !== areaDayOffset;
    const reloadTriggered = prevReloadNonceRef.current !== reloadNonce;
    prevInstIdRef.current = slot.instrument.id;
    prevPrecRef.current = effectivePrecision;
    prevTfRef.current = slot.timeframe;
    prevSessionFilterRef.current = effectiveSessionFilter;
    prevIsAreaChartRef.current = isAreaChart;
    prevAreaDayOffsetRef.current = areaDayOffset;
    prevReloadNonceRef.current = reloadNonce;

    if (
      !instChanged &&
      !precChanged &&
      !tfChanged &&
      !filterChanged &&
      !areaModeChanged &&
      !dayOffsetChanged &&
      !reloadTriggered
    ) {
      return;
    }

    const replayData = replayDataRef.current;
    if (tfChanged && !instChanged && !filterChanged && !areaModeChanged && replayData) {
      // Keep replaying at the same moment on the new timeframe.
      const last = lastReplayAnchorRef.current;
      pendingReplayAnchorRef.current =
        last && last.index === replayData.index
          ? last.anchor
          : barCloseTime(replayData.bars[replayData.index].timestamp, prevTf);
      replayDataRef.current = null;
      setReplay((cur) => (cur && cur.phase === 'run' ? { ...cur, playing: false } : cur));
    } else if (
      (instChanged || tfChanged || filterChanged || areaModeChanged) &&
      (replayDataRef.current || replayUiRef.current)
    ) {
      pendingReplayAnchorRef.current = null;
      finishSimSession();
      replayDataRef.current = null;
      setReplay(null);
      setReplayHoverX(null);
      if (useAppStore.getState().replaySlotId === slot.slotId) setReplaySlotId(null);
    }

    if (instChanged || tfChanged || filterChanged || areaModeChanged || reloadTriggered) {
      clearEmptyRetry();
      emptyRetryRef.current.count = 0;
    }
    if (instChanged || tfChanged || filterChanged || areaModeChanged) {
      if (instChanged || tfChanged || areaModeChanged) {
        rawAreaBarsCacheRef.current = null;
      }
      if (areaModeChanged && !isAreaChart) {
        areaTimelineStateRef.current = null;
        restoreCandleBarSpace(chart);
        chart.setOffsetRightDistance(settingsRef.current.rightOffsetPx);
      }
      if (areaDayOffsetRef.current !== 0) {
        areaDayOffsetRef.current = 0;
        prevAreaDayOffsetRef.current = 0;
        setAreaDayOffset(0);
      }
      setSelectedOverlayId(null);
      setEditingOverlayId(null);
      setHoverTooltip(null);
      setEmptySessionNotice(null);
      setEmptyDataNotice(null);
      // The old bars stay on screen (dimmed) until the new series arrives;
      // never show their OHLC under the new symbol's name.
      if (instChanged || tfChanged) commitHudBar(null);
      if (instChanged) {
        resetChartYAxisAutoScale(chart);
        syncYAxisAutoState();
      }
    } else if (reloadTriggered) {
      rawAreaBarsCacheRef.current = null;
    }

    if (instChanged || precChanged) {
      chart.setSymbol({
        ticker: slot.instrument.symbol,
        market: slot.instrument.market,
        exchange: slot.instrument.exchange ?? '',
        pricePrecision: effectivePrecision,
        volumePrecision: slot.instrument.volumePrecision ?? 0,
      });
      applyIndicatorPrecisionOnChart(chart);
    }
    if (tfChanged) {
      chart.setPeriod(timeframeToPeriod(slot.timeframe));
    }
    if (instChanged || tfChanged || filterChanged || areaModeChanged || dayOffsetChanged) {
      quietReloadRef.current = null;
      quietNextReloadRef.current = false;
    }
    if (
      !instChanged &&
      !tfChanged &&
      (filterChanged || areaModeChanged || dayOffsetChanged || reloadTriggered)
    ) {
      // A reload asked for by the data side (provider switch, unfillable gap) keeps
      // the view; one from the user's own change starts fresh.
      const quiet = quietNextReloadRef.current;
      quietNextReloadRef.current = false;
      if (quiet && reloadTriggered && !filterChanged && !areaModeChanged && !dayOffsetChanged) {
        reloadKeepingView(chart);
      } else {
        chart.resetData();
      }
    }
  }, [
    slot.instrument.id,
    slot.instrument.symbol,
    slot.instrument.volumePrecision,
    effectivePrecision,
    slot.timeframe,
    effectiveSessionFilter,
    isAreaChart,
    areaDayOffset,
    reloadNonce,
  ]);

  const firstSettingsMountRef = useRef(true);
  useEffect(() => {
    if (firstSettingsMountRef.current) {
      firstSettingsMountRef.current = false;
      return;
    }
    setReloadNonce((n) => n + 1);
  }, [
    settings.defaultFqt,
    settings.cryptoProvider,
    settings.futuEnabled,
    settings.futuHost,
    settings.futuPort,
    settings.mt5Enabled,
    settings.mt5GatewayUrl,
  ]);

  const hasFundamentalIndicators = activeIndicators.some((i) => i.kind === 'fundamental');
  const fundamentalUnitMode: 'cn' | 'intl' =
    slot.instrument.market === 'US' ? 'intl' : 'cn';

  useEffect(() => {
    if (!hasFundamentalIndicators) return;
    void loadCompanyFundamentals(slot.instrument);
  }, [hasFundamentalIndicators, slot.instrument, loadCompanyFundamentals]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    syncIndicatorsOnChart(
      chart,
      indicatorsOnChart(activeIndicators, splitView, settings.volumeDisplayMode),
      scripts,
      hostRef.current?.clientHeight,
      {
        volumeDisplayMode: settings.volumeDisplayMode,
        resolvedTheme,
        colorScheme: settings.colorScheme,
        timeframe: slot.timeframe,
        instrument: slot.instrument,
        fundamentalsEntry,
        unitMode: fundamentalUnitMode,
        minCandleShare: splitView ? SPLIT_MIN_CANDLE_SHARE : undefined,
      },
    );
    syncSubPaneRects();
    requestAnimationFrame(() => syncSubPaneRects());
    // Older saves hold sub-pane heights in px; store them as shares of the full-size
    // chart they were set in, so split views scale them down instead of squeezing the
    // candles.
    const hostHeight = hostRef.current?.clientHeight ?? 0;
    if (!splitView && hostHeight > 0) {
      const legacy: Record<string, number> = {};
      for (const ind of activeIndicators) {
        if (
          ind.paneHeight !== undefined &&
          ind.paneRatio === undefined &&
          !ind.paneCollapsed &&
          getEffectiveIndicatorPaneType(ind, settings.volumeDisplayMode) === 'sub'
        ) {
          legacy[ind.instanceId] = ind.paneHeight;
        }
      }
      if (Object.keys(legacy).length > 0) {
        useAppStore.getState().updateIndicatorPaneHeights(slot.slotId, legacy, hostHeight);
      }
    }
  }, [
    activeIndicators,
    slot.timeframe,
    slot.instrument,
    splitView,
    scripts,
    scriptRevision,
    settings.volumeDisplayMode,
    resolvedTheme,
    settings.colorScheme,
    fundamentalsEntry,
    fundamentalUnitMode,
  ]);

  useEffect(() => {
    syncSubPaneRects();
  }, [dataRev]);

  const shouldShowSessionBg =
    isUsIntraday &&
    !isAreaChart &&
    settings.showUsExtendedHoursBg !== false &&
    effectiveSessionFilter === 'all';

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    syncUsSessionBackground(chart, {
      enabled: shouldShowSessionBg,
      resolvedTheme,
    });
  }, [shouldShowSessionBg, resolvedTheme]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    applyDrawingsOverlayState(chart, drawingsLocked, drawingsVisible);
    if (!drawingsVisible) {
      setSelectedOverlayId(null);
    }
    setDrawingUiRev((n) => n + 1);
  }, [drawingsLocked, drawingsVisible]);

  // Whatever dropped the selection, the chart drops it too, or its next click is ignored.
  useEffect(() => {
    if (selectedOverlayId === null && chartRef.current) clearOverlaySelection(chartRef.current);
  }, [selectedOverlayId]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    removeInProgressDrawings(chart);
    if (!isActive || !activeDrawingTool) return;

    startInteractiveDrawing(
      chart,
      activeDrawingTool,
      magnetMode,
      stableDrawingCallbacks,
    );
  }, [isActive, activeDrawingTool, magnetMode, drawRestartSeq]);

  useEffect(() => {
    const chart = chartRef.current;
    if (
      !chart ||
      !drawingCommand ||
      drawingCommand.slotId !== slot.slotId ||
      drawingCommand.seq === lastDrawingSeqRef.current
    ) {
      return;
    }
    lastDrawingSeqRef.current = drawingCommand.seq;

    if (drawingCommand.action === 'clear') {
      chart.removeOverlay({ paneId: 'candle_pane' });
      saveDrawingsForKey(getDrawingKey(slotRef.current), [], slotRef.current.slotId);
      setSelectedOverlayId(null);
      setEditingOverlayId(null);
    } else if (drawingCommand.action === 'cancelTool') {
      removeInProgressDrawings(chart);
    }
  }, [drawingCommand, slot.slotId]);

  // Undo / redo or another window replaced the saved drawings for some keys: redraw ours.
  useEffect(() => {
    const chart = chartRef.current;
    if (
      !chart ||
      !drawingRestoreCommand ||
      drawingRestoreCommand.seq === lastRestoreSeqRef.current
    ) {
      return;
    }
    lastRestoreSeqRef.current = drawingRestoreCommand.seq;
    if (drawingRestoreCommand.skipSlotId === slotRef.current.slotId) return;
    const key = getDrawingKey(slotRef.current);
    if (!drawingRestoreCommand.keys.includes(key)) return;
    restoreChartDrawings(
      chart,
      useAppStore.getState().drawings[key] ?? [],
      stableDrawingCallbacks,
      { lockAll: drawingsLockedRef.current, visible: drawingsVisibleRef.current },
    );
    setSelectedOverlayId(null);
    setEditingOverlayId(null);
    setDrawingUiRev((n) => n + 1);
    // Restoring also removed any drawing in progress; start the tool again.
    if (useAppStore.getState().activeDrawingTool) setDrawRestartSeq((n) => n + 1);
  }, [drawingRestoreCommand]);

  // ---- Bar replay ----
  /** Shows the trade summary (if any trades) and clears the simulated account. */
  function finishSimSession() {
    const s = simRef.current;
    if (s.fills.length > 0) {
      const data = replayDataRef.current;
      const last = data ? data.bars[data.index].close : s.fills[s.fills.length - 1].price;
      setReplaySummary({
        instrument: slotRef.current.instrument,
        precision: effectivePrecisionRef.current,
        fills: s.fills,
        stats: simStats(s, simEquityRef.current, last),
      });
    }
    setSim(EMPTY_SIM);
    simEquityRef.current = [];
  }

  /** Prepends older pages until the first bar is at or before `target` (max 20 pages). */
  async function loadOlderBars(bars: KLineData[], target: number): Promise<KLineData[]> {
    let out = bars;
    const cur = slotRef.current;
    const st = settingsRef.current;
    for (let page = 0; page < 20 && out.length > 0 && out[0].timestamp > target; page++) {
      const older = await window.tradingAPI.getKlines({
        instrument: cur.instrument,
        timeframe: cur.timeframe,
        limit: 300,
        endTime: out[0].timestamp,
        fqt: st.defaultFqt,
        sessionFilter: effectiveSessionFilterRef.current,
      });
      const fresh = older.filter((b) => b.timestamp < out[0].timestamp) as KLineData[];
      if (fresh.length === 0) break;
      out = [...fresh, ...out];
    }
    return out;
  }

  const exitReplay = () => {
    const wasServing = replayDataRef.current !== null || pendingReplayAnchorRef.current !== null;
    finishSimSession();
    replayDataRef.current = null;
    pendingReplayAnchorRef.current = null;
    lastReplayAnchorRef.current = null;
    setReplay(null);
    setReplayHoverX(null);
    if (wasServing) chartRef.current?.resetData();
  };

  const startReplayAt = (index: number, sourceBars?: KLineData[]) => {
    const chart = chartRef.current;
    if (!chart) return;
    const bars = sourceBars ?? replayDataRef.current?.bars ?? chart.getDataList().slice();
    if (bars.length < 2) return;
    if (index >= bars.length - 1) {
      showToast('请选择更早的 K 线', 'info');
      return;
    }
    const start = Math.max(0, index);
    finishSimSession();
    lastReplayAnchorRef.current = null;
    replayDataRef.current = { bars, index: start };
    setReplayHoverX(null);
    setReplay({ phase: 'run', index: start, total: bars.length, playing: false });
    chart.resetData();
  };

  /** Shows the next bar; false once the replay has reached the last loaded bar. */
  const stepReplay = (): boolean => {
    const chart = chartRef.current;
    const data = replayDataRef.current;
    if (!chart || !data || !liveCbRef.current) return false;
    if (data.index >= data.bars.length - 1) return false;
    data.index += 1;
    liveCbRef.current(data.bars[data.index]);
    const s = simRef.current;
    simEquityRef.current.push(s.realized + simUnrealized(s, data.bars[data.index].close));
    syncLastBarHud(chart);
    setDataRev((n) => n + 1);
    const nextIndex = data.index;
    setReplay((cur) => (cur && cur.phase === 'run' ? { ...cur, index: nextIndex } : cur));
    return nextIndex < data.bars.length - 1;
  };

  /** Goes back one bar (the chart is rebuilt from the replay copy). */
  const stepBackReplay = () => {
    const chart = chartRef.current;
    const data = replayDataRef.current;
    if (!chart || !data || data.index <= 0) return;
    data.index -= 1;
    simEquityRef.current.pop();
    const prevIndex = data.index;
    setReplay((cur) => (cur && cur.phase === 'run' ? { ...cur, index: prevIndex, playing: false } : cur));
    chart.resetData();
  };

  const startReplayAtDate = async (text: string) => {
    const chart = chartRef.current;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (!chart || !m) return;
    const target = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
    let bars = (replayDataRef.current?.bars ?? chart.getDataList().slice()) as KLineData[];
    if (bars.length === 0) return;
    if (bars[0].timestamp > target) {
      setLoading(true);
      try {
        bars = await loadOlderBars(bars, target);
      } catch {
        // keep what is loaded
      } finally {
        setLoading(false);
      }
    }
    let idx = replayIndexAtOrAfter(bars, target);
    if (idx < 0) {
      showToast('请选择更早的日期', 'info');
      return;
    }
    if (idx === 0 && bars[0].timestamp > target) {
      const d = new Date(bars[0].timestamp);
      showToast(`该周期最早到 ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, 'info');
      idx = 0;
    }
    startReplayAt(idx, bars);
  };

  const replayPrice = (): { price: number; time: number } | null => {
    const data = replayDataRef.current;
    if (!data) return null;
    const bar = data.bars[data.index];
    return { price: bar.close, time: bar.timestamp };
  };

  const placeSimOrder = (side: 'buy' | 'sell' | 'flat') => {
    const at = replayPrice();
    if (!at) return;
    const qty = Number(simQtyText);
    if (side !== 'flat' && !(qty > 0)) {
      showToast('请输入有效数量', 'info');
      return;
    }
    const dateOnly = /[dwM]$/.test(slotRef.current.timeframe);
    setSim((s) => {
      const next = side === 'flat' ? simFlatten(s, at.price, at.time) : simOrder(s, side, qty, at.price, at.time);
      if (next === s || !dateOnly) return next;
      const fills = next.fills.slice();
      fills[fills.length - 1] = { ...fills[fills.length - 1], dateOnly: true };
      return { ...next, fills };
    });
  };

  // The toolbar 回放 button owns the on/off state; this pane follows it.
  useEffect(() => {
    if (replaySlotId === slot.slotId) {
      if (!replayUiRef.current) setReplay({ phase: 'select' });
    } else if (replayUiRef.current || replayDataRef.current) {
      exitReplay();
    }
  }, [replaySlotId, slot.slotId]);

  useEffect(
    () => () => {
      if (useAppStore.getState().replaySlotId === slotRef.current.slotId) {
        useAppStore.getState().setReplaySlotId(null);
      }
    },
    [],
  );

  const replayPlaying = replay?.phase === 'run' && replay.playing;
  useEffect(() => {
    if (!replayPlaying) return;
    const timer = setInterval(() => {
      if (!stepReplay()) {
        setReplay((cur) => (cur && cur.phase === 'run' ? { ...cur, playing: false } : cur));
      }
    }, 1000 / replaySpeed);
    return () => clearInterval(timer);
  }, [replayPlaying, replaySpeed]);

  const replayStepRef = useRef({ stepReplay, stepBackReplay });
  replayStepRef.current = { stepReplay, stepBackReplay };

  // Replay keys on the active pane: Space play/pause, ← / → one bar, Esc exit.
  // Captured before the chart so its own arrow-key scrolling stays out of the way.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const ui = replayUiRef.current;
      if (!ui || !isActiveRef.current || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (document.querySelector('.modal-backdrop')) return;
      let handled = true;
      if (e.key === 'Escape') {
        // An armed drawing tool takes Esc first; the next Esc leaves replay.
        if (useAppStore.getState().activeDrawingTool) return;
        useAppStore.getState().setReplaySlotId(null);
      } else if (ui.phase !== 'run') {
        handled = false;
      } else if (e.key === ' ') {
        setReplay((cur) => (cur && cur.phase === 'run' ? { ...cur, playing: !cur.playing } : cur));
      } else if (e.key === 'ArrowRight') {
        setReplay((cur) => (cur && cur.phase === 'run' ? { ...cur, playing: false } : cur));
        replayStepRef.current.stepReplay();
      } else if (e.key === 'ArrowLeft') {
        replayStepRef.current.stepBackReplay();
      } else {
        handled = false;
      }
      if (handled) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  // Esc on the active pane clears a finished measure (other Esc handlers still run).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !isActiveRef.current) return;
      const chart = chartRef.current;
      if (chart && removeTransientDrawings(chart)) {
        setSelectedOverlayId(null);
        setDrawingUiRev((n) => n + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const pickReplayIndexAt = (x: number) => {
    const chart = chartRef.current;
    if (!chart) return;
    const converted = chart.convertFromPixel([{ x }], { paneId: 'candle_pane' });
    const pt = Array.isArray(converted) ? converted[0] : converted;
    const count = chart.getDataList().length;
    if (typeof pt?.dataIndex !== 'number' || count === 0) return;
    startReplayAt(Math.min(count - 1, Math.max(0, pt.dataIndex)));
  };

  // Delete / Backspace removes the currently selected unlocked drawing on active pane
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      if (!isActiveRef.current || !selectedOverlayIdRef.current || editingOverlayIdRef.current) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          target.closest('.cm-editor, [contenteditable="true"]'))
      ) {
        return;
      }
      const chart = chartRef.current;
      if (!chart) return;
      const snap = getChartDrawingSnapshot(chart, selectedOverlayIdRef.current);
      if (!snap || snap.lock) return;
      e.preventDefault();
      chart.removeOverlay({ id: snap.id });
      setSelectedOverlayId(null);
      persistCurrentDrawings();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const barDiffRaw = hudBar ? hudBar.close - hudBar.prevClose : 0;
  const barDiff =
    Math.abs(barDiffRaw) < Math.pow(10, -effectivePrecision) * 0.5 ? 0 : barDiffRaw;
  const barPctRaw =
    hudBar && hudBar.prevClose > 0
      ? ((hudBar.close - hudBar.prevClose) / hudBar.prevClose) * 100
      : 0;
  const barPct = Math.abs(barPctRaw) < 0.005 ? 0 : barPctRaw;
  const barColor = !hudBar
    ? 'var(--text-secondary)'
    : hudBar.close >= hudBar.open
      ? 'var(--up-color)'
      : 'var(--down-color)';
  const barChangeColor = !hudBar
    ? 'var(--text-secondary)'
    : barDiffRaw > 0
      ? 'var(--up-color)'
      : barDiffRaw < 0
        ? 'var(--down-color)'
        : 'var(--text-secondary)';

  const selectedSnapshot =
    chartRef.current && selectedOverlayId
      ? (() => {
          void drawingUiRev;
          return getChartDrawingSnapshot(chartRef.current, selectedOverlayId);
        })()
      : null;

  const editingSnapshot =
    chartRef.current && editingOverlayId
      ? (() => {
          void drawingUiRev;
          return getChartDrawingSnapshot(chartRef.current, editingOverlayId);
        })()
      : null;

  const openDrawingSettings = (id: string) => {
    const chart = chartRef.current;
    if (!chart) return;
    const snap = getChartDrawingSnapshot(chart, id);
    if (!snap) return;
    editingInitialRef.current = snap;
    setEditingOverlayId(id);
  };

  const handlePatchFloatingConfig = (patch: Partial<DrawingConfig>) => {
    const chart = chartRef.current;
    if (!chart || !selectedSnapshot) return;
    const nextCfg: DrawingConfig = { ...selectedSnapshot.extendData, ...patch };
    updateChartDrawing(chart, selectedSnapshot.id, {
      extendData: nextCfg,
      styles: buildOverlayStylesPatch(nextCfg),
    });
    saveFibDefaults(selectedSnapshot.name, nextCfg);
    persistCurrentDrawings();
    setDrawingUiRev((n) => n + 1);
  };

  const handleToggleOverlayLock = () => {
    const chart = chartRef.current;
    if (!chart || !selectedSnapshot) return;
    setChartDrawingLock(
      chart,
      selectedSnapshot.id,
      !selectedSnapshot.lock,
      drawingsLockedRef.current,
    );
    persistCurrentDrawings();
    setDrawingUiRev((n) => n + 1);
  };

  /** Hides the drawing's own text and lays an input over it. */
  function openTextEdit(id: string, isNew: boolean) {
    const chart = chartRef.current;
    if (!chart) return;
    setDrawingTextEditing(id, true);
    const snap = getChartDrawingSnapshot(chart, id);
    if (snap) updateChartDrawing(chart, id, { extendData: snap.extendData });
    setTextEdit({ id, isNew, initial: snap?.extendData.text ?? '' });
  }

  const closeTextEdit = (text: string | null) => {
    const chart = chartRef.current;
    const edit = textEdit;
    setTextEdit(null);
    if (!chart || !edit) return;
    setDrawingTextEditing(edit.id, false);
    const snap = getChartDrawingSnapshot(chart, edit.id);
    if (!snap) return;
    if (text === '' && edit.isNew) {
      chart.removeOverlay({ id: edit.id });
      setSelectedOverlayId((cur) => (cur === edit.id ? null : cur));
      persistCurrentDrawings();
      return;
    }
    const nextText = text || edit.initial;
    updateChartDrawing(chart, edit.id, { extendData: { ...snap.extendData, text: nextText } });
    persistCurrentDrawings();
    setDrawingUiRev((n) => n + 1);
  };

  /** Typed text goes to the drawing at once, so a bubble grows around it while typing. */
  const previewText = (text: string) => {
    const chart = chartRef.current;
    if (!chart || !textEdit) return;
    const snap = getChartDrawingSnapshot(chart, textEdit.id);
    if (!snap) return;
    updateChartDrawing(chart, textEdit.id, { extendData: { ...snap.extendData, text } });
  };

  const renderTextEditor = () => {
    const chart = chartRef.current;
    if (!chart || !textEdit) return null;
    void viewRev;
    const snap = getChartDrawingSnapshot(chart, textEdit.id);
    if (!snap || !hasInlineTextEditor(snap.name)) return null;
    const coords = chart.convertToPixel(snap.points, {
      paneId: 'candle_pane',
      absolute: true,
    }) as Array<{ x?: number; y?: number }>;
    if (coords.some((c) => typeof c.x !== 'number' || typeof c.y !== 'number')) return null;
    const cfg = snap.extendData;
    // klinecharts lays the figure's own styles over the overlay's and the chart's text styles.
    const textStyles = {
      ...chart.getStyles()?.overlay?.text,
      ...(snap.styles.text as object | undefined),
    } as { family?: string; weight?: string | number; paddingLeft?: number; paddingRight?: number; paddingTop?: number; paddingBottom?: number };
    const built = buildDrawingTextFigure(
      snap.name,
      coords as Array<{ x: number; y: number }>,
      cfg,
      cfg.color ?? '#5e8bff',
      textStyles.weight,
    );
    if (!built) return null;
    const figure = {
      ...built,
      styles: {
        paddingLeft: textStyles.paddingLeft,
        paddingRight: textStyles.paddingRight,
        paddingTop: textStyles.paddingTop,
        paddingBottom: textStyles.paddingBottom,
        ...built.styles,
      },
    };
    return (
      <DrawingTextEditor
        key={textEdit.id}
        figure={figure}
        initialText={textEdit.initial}
        placeholder={DRAWING_TOOL_META[snap.name]?.defaultText ?? ''}
        fontFamily={built.styles.family || textStyles.family || 'sans-serif'}
        fontWeight={built.styles.weight ?? textStyles.weight ?? 'normal'}
        onInput={previewText}
        onCommit={(text) => closeTextEdit(text)}
        onCancel={() => closeTextEdit(null)}
      />
    );
  };

  const handleDeleteSelectedOverlay = () => {
    const chart = chartRef.current;
    if (!chart || !selectedSnapshot || selectedSnapshot.lock) return;
    chart.removeOverlay({ id: selectedSnapshot.id });
    setSelectedOverlayId(null);
    persistCurrentDrawings();
  };

  const handlePreviewModal = (next: {
    extendData: DrawingConfig;
    points: Array<Partial<Point>>;
  }) => {
    const chart = chartRef.current;
    if (!chart || !editingOverlayId) return;
    updateChartDrawing(chart, editingOverlayId, {
      points: next.points,
      extendData: next.extendData,
      styles: buildOverlayStylesPatch(next.extendData),
    });
    setDrawingUiRev((n) => n + 1);
  };

  const handleConfirmModal = (next: {
    extendData: DrawingConfig;
    points: Array<Partial<Point>>;
  }) => {
    const chart = chartRef.current;
    if (chart && editingOverlayId) {
      updateChartDrawing(chart, editingOverlayId, {
        points: next.points,
        extendData: next.extendData,
        styles: buildOverlayStylesPatch(next.extendData),
      });
      persistCurrentDrawings();
    }
    editingInitialRef.current = null;
    setEditingOverlayId(null);
    setDrawingUiRev((n) => n + 1);
  };

  const handleCancelModal = () => {
    const chart = chartRef.current;
    const initial = editingInitialRef.current;
    if (chart && initial) {
      updateChartDrawing(chart, initial.id, {
        points: initial.points,
        extendData: initial.extendData,
        styles: buildOverlayStylesPatch(initial.extendData),
      });
    }
    editingInitialRef.current = null;
    setEditingOverlayId(null);
    setDrawingUiRev((n) => n + 1);
  };

  const hostW = hostSizeRef.current.width || 600;
  const hostH = hostSizeRef.current.height || 400;
  const tooltipCardWidth = 188;
  const tooltipTurnover = hoverTooltip
    ? formatTurnoverCompact(hoverTooltip.bar.turnover)
    : null;
  const tooltipCardHeight = tooltipTurnover ? 228 : 206;
  const hudTurnover = hudBar ? formatTurnoverCompact(hudBar.turnover) : null;
  const tooltipLeft = hoverTooltip
    ? hoverTooltip.x + 18 + tooltipCardWidth > hostW - 10
      ? Math.max(10, hoverTooltip.x - tooltipCardWidth - 18)
      : hoverTooltip.x + 18
    : 0;
  const tooltipTop = hoverTooltip
    ? Math.max(48, Math.min(hoverTooltip.y - 24, Math.max(48, hostH - tooltipCardHeight - 30)))
    : 0;

  const getPriceColor = (val: number, prevClose: number): string => {
    if (val > prevClose) return 'var(--up-color)';
    if (val < prevClose) return 'var(--down-color)';
    return 'var(--text-primary)';
  };

  const resolveBarSession = (ts: number): UsTradingSession | null => {
    if (!isUsIntraday || effectiveSessionFilter !== 'all') return null;
    const s = classifyUsSession(ts);
    if (s === 'regular') return null;
    if (s === 'post' && chartCloseStampedRthOnly) {
      return null;
    }
    return s;
  };
  const hudSession = hudBar && !isAreaChart ? resolveBarSession(hudBar.timestamp) : null;
  const hudVwap =
    chartRef.current && isAreaChart && settings.areaShowVwap !== false && hudBar
      ? getAreaChartVwapAtIndex(chartRef.current, hudBar.dataIndex)
      : null;
  const hudRefPrice =
    isAreaChart && areaBaseline ? areaBaseline.price : (hudBar?.prevClose ?? 0);
  const hudDiff = hudBar ? hudBar.close - hudRefPrice : 0;
  const hudDiffPct = hudRefPrice > 0 ? (hudDiff / hudRefPrice) * 100 : 0;
  const areaBarColor = !hudBar
    ? 'var(--text-secondary)'
    : hudDiff > 0
      ? 'var(--up-color)'
      : hudDiff < 0
        ? 'var(--down-color)'
        : 'var(--text-primary)';
  const rthOnly = Boolean(settings.usRegularHoursOnly);

  /** Price under a host-relative y inside the main pane, rounded to the symbol's precision. */
  const priceAtHostY = (y: number): number | null => {
    const chart = chartRef.current;
    const pane = chart?.getSize('candle_pane', 'main');
    if (!chart || !pane || y < pane.top || y > pane.top + pane.height) return null;
    const converted = chart.convertFromPixel([{ y }], { paneId: 'candle_pane', absolute: true });
    const value = (Array.isArray(converted) ? converted[0] : converted)?.value;
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
    return Number(value.toFixed(effectivePrecision));
  };

  /** Drag an alert line to change its price; a plain click opens the editor. */
  const startAlertDrag = (e: React.MouseEvent, alertId: string) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setActiveSlot(slot.slotId);
    const host = hostRef.current;
    if (!host) return;
    const startY = e.clientY;
    let moved = false;
    let latest: number | null = null;
    const onMove = (ev: MouseEvent) => {
      if (!moved && Math.abs(ev.clientY - startY) < 3) return;
      moved = true;
      const rect = host.getBoundingClientRect();
      const pane = chartRef.current?.getSize('candle_pane', 'main');
      if (!pane) return;
      const y = Math.min(pane.top + pane.height, Math.max(pane.top, ev.clientY - rect.top));
      const price = priceAtHostY(y);
      if (price === null) return;
      latest = price;
      setAlertDrag({ id: alertId, price });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.classList.remove('alert-line-dragging');
      setAlertDrag(null);
      const alert = useAppStore.getState().alerts.find((a) => a.id === alertId);
      if (!alert) return;
      if (!moved) {
        openAlertEditor({ alertId });
      } else if (latest !== null) {
        updateAlert(alertId, { condition: withAlertPrice(alert.condition, latest) });
      }
    };
    document.body.classList.add('alert-line-dragging');
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const canvasMenuNodes: ContextMenuNode[] = [];
  if (canvasMenu) {
    const menuDrawingCount = drawingsMap[getDrawingKey(slot)]?.length ?? 0;
    const sep = (key: string) => {
      if (canvasMenuNodes.length > 0) canvasMenuNodes.push({ type: 'separator', key });
    };
    canvasMenuNodes.push({
      type: 'item',
      key: 'reset-view',
      label: '重置图表视图',
      onClick: () => {
        const chart = chartRef.current;
        if (!chart) return;
        if (!isAreaChart) {
          restoreCandleBarSpace(chart);
          chart.scrollToRealTime();
        }
        handleResetYAxisAuto();
      },
    });
    if (!isAreaChart) {
      canvasMenuNodes.push({
        type: 'item',
        key: 'scroll-latest',
        label: '回到最新 K 线',
        onClick: () => chartRef.current?.scrollToRealTime(180),
      });
    }
    if (canvasMenu.price !== undefined) {
      const price = canvasMenu.price;
      const priceText = price.toFixed(effectivePrecision);
      sep('sep-price');
      canvasMenuNodes.push(
        {
          type: 'item',
          key: 'copy-price',
          label: `复制价格 ${priceText}`,
          onClick: () => {
            void navigator.clipboard.writeText(priceText);
          },
        },
        {
          type: 'item',
          key: 'alert',
          label: `在 ${priceText} 添加警报`,
          onClick: () => openAlertEditor({ instrument: slot.instrument, price }),
        },
      );
    }
    if (isUsIntraday && !isAreaChart) {
      sep('sep-rth');
      canvasMenuNodes.push({
        type: 'item',
        key: 'rth',
        label: '仅显示常规时段',
        checked: rthOnly,
        onClick: () => {
          updateSettings({ usRegularHoursOnly: !rthOnly });
        },
      });
    }
    if (menuDrawingCount > 0 || activeIndicators.length > 0) {
      sep('sep-remove');
      if (menuDrawingCount > 0) {
        canvasMenuNodes.push({
          type: 'item',
          key: 'remove-drawings',
          label: `移除 ${menuDrawingCount} 个绘图`,
          danger: true,
          onClick: () => {
            setActiveDrawingTool(null);
            useAppStore.getState().dispatchDrawingCommand(slot.slotId, 'clear');
          },
        });
      }
      if (activeIndicators.length > 0) {
        const ids = activeIndicators.map((ind) => ind.instanceId);
        canvasMenuNodes.push({
          type: 'item',
          key: 'remove-indicators',
          label: `移除 ${ids.length} 个指标`,
          danger: true,
          onClick: () => {
            for (const id of ids) removeIndicator(slot.slotId, id);
          },
        });
      }
    }
    sep('sep-settings');
    canvasMenuNodes.push({
      type: 'item',
      key: 'settings',
      label: '设置…',
      onClick: () => openSettingsAt('chart'),
    });
  }
  const alertMenuNodes: ContextMenuNode[] = alertMenu
    ? [
        {
          type: 'item',
          key: 'edit',
          label: '编辑',
          onClick: () => openAlertEditor({ alertId: alertMenu.alertId }),
        },
        {
          type: 'item',
          key: 'delete',
          label: '删除',
          danger: true,
          onClick: () => removeAlert(alertMenu.alertId),
        },
      ]
    : [];

  /** The indicator whose sub-pane `ind` is drawn in (itself unless merged into another). */
  const paneHostIdOf = (ind: IndicatorInstance) =>
    resolveSubPaneHostId(ind, activeIndicators, settings.volumeDisplayMode);
  const mergedGuestsOf = (hostId: string) =>
    listMergedGuests(activeIndicators, hostId, settings.volumeDisplayMode);

  const indicatorMenuNodes: ContextMenuNode[] = (() => {
    if (!indicatorMenu) return [];
    const ind = activeIndicators.find((x) => x.instanceId === indicatorMenu.instanceId);
    if (!ind) return [];
    const id = ind.instanceId;
    const vdm = settings.volumeDisplayMode;
    const timeframe = slot.timeframe;
    const scope = { volumeDisplayMode: vdm, timeframe };
    const paneType = getEffectiveIndicatorPaneType(ind, vdm);
    const isVol = ind.kind === 'builtin' && ind.name === 'VOL';
    const nodes: ContextMenuNode[] = [];

    if (ind.kind !== 'fundamental') {
      nodes.push(
        {
          type: 'item',
          key: 'alert',
          label: '添加警报…',
          onClick: () =>
            openAlertEditor({ instrument: slot.instrument, indicatorInstanceId: id }),
        },
        { type: 'separator', key: 'sep-alert' },
      );
    }

    const moves = availableOrderMoves(activeIndicators, id, scope);
    if (moves.length > 0) {
      const orderLabels: Array<[IndicatorOrderMove, string]> = [
        ['top', '置顶'],
        ['up', '上移'],
        ['down', '下移'],
        ['bottom', '置底'],
      ];
      nodes.push({
        type: 'submenu',
        key: 'order',
        label: '视觉顺序',
        items: orderLabels.map(([move, label]) => ({
          key: move,
          label,
          disabled: !moves.includes(move),
          onClick: () => reorderIndicator(slot.slotId, id, move, timeframe),
        })),
      });
    }

    if (!isVol && ind.kind !== 'fundamental') {
      const defaultPane =
        ind.kind === 'builtin'
          ? BUILTIN_INDICATORS.find((b) => b.name === ind.name)?.paneType
          : scripts.find((x) => x.id === ind.scriptId)?.paneType;
      const paneItems: Array<{ key: string; label: string; onClick: () => void }> = [];
      // Only indicators drawn on prices go to the main pane: others would squash the candles.
      if (paneType === 'sub' && defaultPane === 'overlay') {
        paneItems.push({
          key: 'main',
          label: '主图',
          onClick: () => moveIndicatorPane(slot.slotId, id, { kind: 'main' }, timeframe),
        });
      }
      if (paneType === 'overlay' || paneHostIdOf(ind) !== id) {
        paneItems.push({
          key: 'new',
          label: '新副图',
          onClick: () => moveIndicatorPane(slot.slotId, id, { kind: 'newPane' }, timeframe),
        });
      }
      for (const host of mergeTargets(activeIndicators, id, scope)) {
        paneItems.push({
          key: `merge-${host.instanceId}`,
          label: `并入 ${host.title}`,
          onClick: () =>
            moveIndicatorPane(
              slot.slotId,
              id,
              { kind: 'merge', hostId: host.instanceId },
              timeframe,
            ),
        });
      }
      if (paneItems.length > 0) {
        nodes.push({ type: 'submenu', key: 'pane', label: '移动到', items: paneItems });
      }
    }

    const visPreset = matchTimeframeVisibilityPreset(ind.visibility, timeframe);
    const presetLabels: Array<[TimeframeVisibilityPreset, string]> = [
      ['all', '所有周期'],
      ['currentAndAbove', '当前及以上'],
      ['currentAndBelow', '当前及以下'],
      ['currentOnly', '仅当前'],
    ];
    nodes.push({
      type: 'submenu',
      key: 'visibility',
      label: '时间周期可见性',
      items: [
        ...presetLabels.map(([preset, label]) => ({
          key: preset,
          label,
          active: visPreset === preset,
          onClick: () => {
            const rules = timeframeVisibilityPreset(preset, timeframe);
            if (rules === null) return;
            updateIndicatorConfig(slot.slotId, id, { visibility: rules ?? null });
          },
        })),
        {
          key: 'custom',
          label: '自定义…',
          active: visPreset === null,
          onClick: () =>
            setEditingIndicator({ slotId: slot.slotId, instanceId: id, tab: 'visibility' }),
        },
      ],
    });

    nodes.push({ type: 'separator', key: 'sep-edit' });
    if (paneType === 'sub') {
      const hostId = paneHostIdOf(ind);
      const host = activeIndicators.find((x) => x.instanceId === hostId) ?? ind;
      nodes.push({
        type: 'item',
        key: 'collapse',
        label: host.paneCollapsed ? '展开' : '收起',
        onClick: () => toggleIndicatorPaneCollapsed(slot.slotId, hostId),
      });
    }
    if (!isOverlayVolumeIndicator(ind, vdm)) {
      nodes.push({
        type: 'item',
        key: 'duplicate',
        label: '复制',
        onClick: () => duplicateIndicator(slot.slotId, id),
      });
    }
    if (ind.kind === 'custom' && ind.scriptId) {
      const scriptId = ind.scriptId;
      nodes.push({
        type: 'item',
        key: 'source',
        label: '源代码…',
        onClick: () => {
          setActiveScriptId(scriptId);
          setEditorOpen(true);
        },
      });
    }
    const favKey =
      ind.kind === 'custom' ? (ind.scriptId ? `custom:${ind.scriptId}` : '') : `${ind.kind}:${ind.name}`;
    if (favKey) {
      const isFav = (favoriteIndicators ?? []).includes(favKey);
      nodes.push({
        type: 'item',
        key: 'favorite',
        label: isFav ? '取消收藏' : '添加到收藏',
        onClick: () => toggleFavoriteIndicator(favKey),
      });
    }
    nodes.push(
      { type: 'separator', key: 'sep-remove' },
      {
        type: 'item',
        key: 'remove',
        label: '移除',
        danger: true,
        onClick: () => removeIndicator(slot.slotId, id),
      },
    );
    return nodes;
  })();

  const openIndicatorMenu = (
    ind: IndicatorInstance,
    at: { x: number; y: number },
  ) => {
    setActiveSlot(slot.slotId);
    setIndicatorMenu({ x: at.x, y: at.y, instanceId: ind.instanceId });
  };
  const indicatorContextMenu = (ind: IndicatorInstance) => (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    openIndicatorMenu(ind, { x: e.clientX, y: e.clientY });
  };

  const overlayIndicators: IndicatorInstance[] = [];
  /** Indicators that own a sub-pane; ones merged into them are listed in that pane. */
  const subIndicators: IndicatorInstance[] = [];
  /** Split view: collapsed sub-panes (with what is merged into them), listed with the main pane's indicators. */
  const foldedSubIndicators: IndicatorInstance[] = [];
  for (const ind of activeIndicators) {
    if (getEffectiveIndicatorPaneType(ind, settings.volumeDisplayMode) === 'overlay') {
      overlayIndicators.push(ind);
    } else if (paneHostIdOf(ind) !== ind.instanceId) {
      continue;
    } else if (splitView && ind.paneCollapsed) {
      foldedSubIndicators.push(ind, ...mergedGuestsOf(ind.instanceId));
    } else {
      subIndicators.push(ind);
    }
  }
  // The HUD stays inside the candle pane; a long indicator list scrolls there.
  let candlePaneBottom: number | null = null;
  for (const ind of subIndicators) {
    const top = subPaneRects[ind.instanceId]?.top;
    if (typeof top === 'number' && (candlePaneBottom === null || top < candlePaneBottom)) {
      candlePaneBottom = top;
    }
  }
  const hudMaxHeight = candlePaneBottom !== null ? Math.max(60, candlePaneBottom - 16) : undefined;
  const listedIndicatorCount = overlayIndicators.length + foldedSubIndicators.length;

  const getIndicatorMetaView = (ind: IndicatorInstance, isOverlayVol: boolean) => {
    if (ind.kind === 'fundamental') {
      const fMeta = getFundamentalMeta(ind.name);
      const paramVals: Array<string | number | boolean> = [];
      if (fMeta?.supportsPeriodMode) {
        const mode = resolveFundamentalPeriodMode(fMeta, ind);
        paramVals.push(FUNDAMENTAL_PERIOD_MODE_LABELS[mode]);
      }
      const color =
        ind.lineStyles?.[0]?.color || fMeta?.defaultColor || '#2962ff';
      return {
        paramVals,
        dotStyles: [{ color, size: 1.5, style: 'solid' as const }],
      };
    }
    const builtinMeta =
      ind.kind === 'builtin'
        ? BUILTIN_INDICATORS.find((b) => b.name === ind.name)
        : undefined;
    const paramVals = builtinMeta
      ? resolveBuiltinCalcParams(builtinMeta, ind)
      : Object.values(ind.params)
          .filter((v) => {
            if (typeof v === 'boolean') return false;
            if (typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v.trim())) return false;
            return v !== '';
          })
          .slice(0, 4);
    const dotCount = isOverlayVol
      ? 0
      : builtinMeta
        ? builtinMeta.variablePeriods
          ? paramVals.length
          : (builtinMeta.lineLabels?.length ?? 0)
        : (ind.lineStyles?.length ?? 0);
    const dotStyles =
      dotCount > 0 ? resolveIndicatorLineStyles(dotCount, ind.lineStyles) : [];
    return { paramVals, dotStyles };
  };

  const renderIndicatorActionButtons = (
    ind: IndicatorInstance,
    includeVisibility = true,
  ) => (
    <>
      {includeVisibility && (
        <button
          className="ind-chip-action"
          aria-label={ind.visible ? '隐藏' : '显示'}
          onClick={(e) => {
            e.stopPropagation();
            toggleIndicatorVisibility(slot.slotId, ind.instanceId);
          }}
        >
          {ind.visible ? <EyeIcon /> : <EyeOffIcon />}
        </button>
      )}
      <button
        className="ind-chip-action"
        aria-label="设置"
        onClick={(e) => {
          e.stopPropagation();
          setEditingIndicator({ slotId: slot.slotId, instanceId: ind.instanceId });
        }}
      >
        <SlidersIcon />
      </button>
      <button
        className={`ind-chip-action${indicatorMenu?.instanceId === ind.instanceId ? ' is-open' : ''}`}
        aria-label="更多"
        aria-haspopup="menu"
        onClick={(e) => {
          e.stopPropagation();
          const r = e.currentTarget.getBoundingClientRect();
          openIndicatorMenu(ind, { x: r.left, y: r.bottom + 4 });
        }}
      >
        <MoreIcon />
      </button>
    </>
  );

  return (
    <div
      className={`chart-pane ${splitView ? 'is-split' : ''} ${isActive && showActiveRing ? 'active-multi' : ''} ${
        replay?.phase === 'select' ? 'replay-selecting' : ''
      }`}
      onMouseDown={() => setActiveSlot(slot.slotId)}
    >
      <div
        className={`chart-canvas-host${loadingPhase === 'running' ? ' is-loading' : ''}`}
        ref={hostRef}
        onMouseEnter={(e) => {
          hostRectRef.current = e.currentTarget.getBoundingClientRect();
        }}
        onMouseMove={(e) => {
          if (isPointerDownRef.current) {
            syncYAxisAutoState();
            return;
          }
          if (!settingsRef.current.showHoverCard && replay?.phase !== 'select') {
            return;
          }
          const rect = hostRectRef.current ?? e.currentTarget.getBoundingClientRect();
          const relX = e.clientX - rect.left;
          pointerPosRef.current = {
            x: relX,
            y: e.clientY - rect.top,
          };
          if (replay?.phase === 'select') {
            setReplayHoverX(relX);
          }
        }}
        onMouseDownCapture={(e) => {
          // A finished measure is a one-off reading: the next click clears it. Runs
          // before the chart sees the press, so the click that ends a measure keeps it.
          if (e.button !== 0) return;
          const chart = chartRef.current;
          if (chart && removeTransientDrawings(chart)) {
            setSelectedOverlayId(null);
            setDrawingUiRev((n) => n + 1);
          }
        }}
        onMouseDown={(e) => {
          isPointerDownRef.current = true;
          hostRectRef.current = e.currentTarget.getBoundingClientRect();
          setHoverTooltip(null);
          replayPressRef.current = { x: e.clientX, y: e.clientY };
        }}
        onClick={(e) => {
          const press = replayPressRef.current;
          replayPressRef.current = null;
          if (replay?.phase !== 'select' || !press) return;
          if ((e.target as HTMLElement).closest('.replay-bar, button')) return;
          if (Math.abs(e.clientX - press.x) > 4 || Math.abs(e.clientY - press.y) > 4) return;
          const rect = e.currentTarget.getBoundingClientRect();
          pickReplayIndexAt(e.clientX - rect.left);
        }}
        onWheel={() => {
          requestAnimationFrame(() => syncYAxisAutoState());
        }}
        onDoubleClick={() => {
          requestAnimationFrame(() => syncYAxisAutoState());
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          // A drawing already used this right-click (kept armed / cancelled a half-drawn shape), or a tool is armed.
          if (overlayRightClickedRecently() || replay) return;
          if ((e.target as HTMLElement).closest('button, input, .chart-hud')) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const price = priceAtHostY(e.clientY - rect.top);
          setCanvasMenu({ x: e.clientX, y: e.clientY, price: price ?? undefined });
        }}
        onMouseLeave={() => {
          isPointerDownRef.current = false;
          crosshairXRef.current = null;
          setHoverTooltip(null);
          setReplayHoverX(null);
          if (chartRef.current) {
            syncLastBarHud(chartRef.current);
          }
        }}
      >
        {renderTextEditor()}

        {selectedSnapshot && !editingSnapshot && (
          <DrawingFloatingBar
            snapshot={selectedSnapshot}
            allLocked={drawingsLocked}
            onPatchConfig={handlePatchFloatingConfig}
            onToggleLock={handleToggleOverlayLock}
            onOpenSettings={() => openDrawingSettings(selectedSnapshot.id)}
            onDelete={handleDeleteSelectedOverlay}
          />
        )}

        {chartRef.current &&
          slotAlerts.length > 0 &&
          (() => {
            void viewRev;
            void dataRev;
            const chart = chartRef.current;
            const pane = chart.getSize('candle_pane', 'main');
            if (!pane) return null;
            return slotAlerts.map((a) => {
              const linePrice =
                alertDrag?.id === a.id ? alertDrag.price : (alertLinePrice(a) ?? 0);
              const c = chart.convertToPixel(
                { value: linePrice },
                { paneId: 'candle_pane', absolute: true },
              );
              const y = (Array.isArray(c) ? c[0] : c)?.y;
              if (typeof y !== 'number' || y < pane.top || y > pane.top + pane.height) {
                return null;
              }
              return (
                <div
                  key={a.id}
                  className={`chart-alert-line ${settings.yAxisPosition === 'left' ? 'axis-left' : ''} ${
                    alertDrag?.id === a.id ? 'dragging' : ''
                  } ${activeDrawingTool || replay ? 'passive' : ''}`}
                  style={{ top: Math.round(y), left: pane.left, width: pane.width }}
                  onMouseDown={(e) => startAlertDrag(e, a.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setAlertMenu({ x: e.clientX, y: e.clientY, alertId: a.id });
                  }}
                >
                  <span className="chart-alert-tag mono">
                    <AlertIcon />
                    {a.condition.kind === 'close' && (
                      <span>{formatTimeframeLabel(a.condition.timeframe)} 收盘</span>
                    )}
                    <span>{linePrice.toFixed(effectivePrecision)}</span>
                  </span>
                </div>
              );
            });
          })()}

        {chartRef.current && (
          <ChartEventMarks
            chart={chartRef.current}
            instrument={slot.instrument}
            timeframe={slot.timeframe}
            dataRev={dataRev}
            viewRev={viewRev}
          />
        )}

        {chartRef.current &&
          replay?.phase === 'run' &&
          sim.qty !== 0 &&
          (() => {
            void viewRev;
            void dataRev;
            const chart = chartRef.current;
            const pane = chart.getSize('candle_pane', 'main');
            if (!pane) return null;
            const c = chart.convertToPixel({ value: sim.avgPrice }, { paneId: 'candle_pane', absolute: true });
            const y = (Array.isArray(c) ? c[0] : c)?.y;
            if (typeof y !== 'number' || y < pane.top || y > pane.top + pane.height) return null;
            const last = replayDataRef.current?.bars[replayDataRef.current.index]?.close ?? sim.avgPrice;
            const pnl = simUnrealized(sim, last);
            return (
              <div
                className={`replay-position-line ${sim.qty > 0 ? 'long' : 'short'} ${
                  settings.yAxisPosition === 'left' ? 'axis-left' : ''
                }`}
                style={{ top: Math.round(y), left: pane.left, width: pane.width }}
              >
                <span className="replay-position-tag mono">
                  {sim.qty > 0 ? '多' : '空'} {Math.abs(sim.qty)} @ {sim.avgPrice.toFixed(effectivePrecision)}
                  <span className={pnl > 0 ? 'up' : pnl < 0 ? 'down' : ''}>
                    {pnl > 0 ? '+' : ''}
                    {pnl.toFixed(effectivePrecision)}
                  </span>
                </span>
              </div>
            );
          })()}

        {replay?.phase === 'select' && replayHoverX !== null && (
          <div className="replay-cursor-line" style={{ left: replayHoverX }} />
        )}

        {replay && (
          <div
            className="replay-bar"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            {replay.phase === 'select' ? (
              <>
                <span className="replay-bar-label">选择回放起点</span>
                <input
                  type="date"
                  className="replay-date mono"
                  aria-label="起点日期"
                  value={replayDate}
                  onChange={(e) => setReplayDate(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void startReplayAtDate(replayDate);
                  }}
                />
                <button
                  type="button"
                  className="dfb-btn"
                  disabled={!replayDate}
                  onClick={() => void startReplayAtDate(replayDate)}
                >
                  跳转
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="dfb-btn"
                  aria-label="上一根"
                  data-tip="上一根 (←)"
                  disabled={replay.index <= 0}
                  onClick={() => stepBackReplay()}
                >
                  <SkipBack size={14} />
                </button>
                <button
                  type="button"
                  className="dfb-btn"
                  aria-label={replay.playing ? '暂停' : '播放'}
                  data-tip={replay.playing ? '暂停 (空格)' : '播放 (空格)'}
                  disabled={replay.index >= replay.total - 1}
                  onClick={() => setReplay({ ...replay, playing: !replay.playing })}
                >
                  {replay.playing ? <Pause size={14} /> : <Play size={14} />}
                </button>
                <button
                  type="button"
                  className="dfb-btn"
                  aria-label="下一根"
                  data-tip="下一根 (→)"
                  disabled={replay.index >= replay.total - 1}
                  onClick={() => {
                    setReplay({ ...replay, playing: false });
                    stepReplay();
                  }}
                >
                  <SkipForward size={14} />
                </button>
                <SelectBox
                  variant="inline"
                  mono
                  className="replay-speed"
                  ariaLabel="回放速度"
                  options={REPLAY_SPEEDS.map((sp) => ({ value: sp, label: `${sp}x` }))}
                  value={replaySpeed}
                  onChange={setReplaySpeed}
                />
                <span className="replay-bar-progress mono">
                  {replay.index + 1}/{replay.total}
                </span>
                <div className="dfb-sep" />
                <input
                  className="replay-qty mono"
                  aria-label="数量"
                  inputMode="decimal"
                  value={simQtyText}
                  onChange={(e) => setSimQtyText(e.target.value)}
                />
                <button type="button" className="dfb-btn replay-buy" onClick={() => placeSimOrder('buy')}>
                  买入
                </button>
                <button type="button" className="dfb-btn replay-sell" onClick={() => placeSimOrder('sell')}>
                  卖出
                </button>
                {sim.qty !== 0 && (
                  <button type="button" className="dfb-btn" onClick={() => placeSimOrder('flat')}>
                    平仓
                  </button>
                )}
                {sim.fills.length > 0 &&
                  (() => {
                    const last = replayDataRef.current?.bars[replayDataRef.current.index]?.close ?? 0;
                    const pnl = sim.realized + simUnrealized(sim, last);
                    return (
                      <span className={`replay-pnl mono ${pnl > 0 ? 'up' : pnl < 0 ? 'down' : ''}`}>
                        {pnl > 0 ? '+' : ''}
                        {pnl.toFixed(effectivePrecision)}
                      </span>
                    );
                  })()}
                <div className="dfb-sep" />
                <button
                  type="button"
                  className="dfb-btn"
                  onClick={() => {
                    finishSimSession();
                    setReplay({ phase: 'select' });
                  }}
                >
                  重选起点
                </button>
              </>
            )}
            <button
              type="button"
              className="dfb-btn"
              aria-label="退出回放"
              onClick={() => setReplaySlotId(null)}
            >
              <X size={14} />
            </button>
          </div>
        )}

        {replaySummary &&
          createPortal(
            <ReplaySummaryModal summary={replaySummary} onClose={() => setReplaySummary(null)} />,
            document.body,
          )}

        {settings.showWatermark && (
          <div className="chart-watermark">
            <div className="chart-watermark-symbol mono">{slot.instrument.symbol}</div>
            <div className="chart-watermark-sub">
              {slot.instrument.name} · {formatTimeframeLabel(slot.timeframe)}
            </div>
          </div>
        )}

        {/* Multi-chart maximize/restore button */}
        {canMaximize && (
          <div className="pane-top-right-actions">
            <button
              className="pane-action-btn"
              onClick={(e) => {
                e.stopPropagation();
                setMaximizedSlotId(isMaximized ? null : slot.slotId);
              }}
            >
              {isMaximized ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
            </button>
          </div>
        )}

        {/* Price axis is scaled by hand: an "A" at its bottom restores auto. */}
        {axisBox && !yAxisAuto && (
          <button
            type="button"
            className="chart-axis-auto-btn"
            style={{
              top: axisBox.top,
              left: axisBox.left,
              width: axisBox.size,
              height: axisBox.size,
            }}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              handleResetYAxisAuto();
            }}
            aria-label="自动缩放价格轴"
          >
            A
          </button>
        )}

        {/* Floating Chart HUD */}
        <div className="chart-hud" style={{ maxHeight: hudMaxHeight }}>
          <div className="hud-top-row">
            <strong style={{ fontSize: 'var(--ui-font-size)', color: 'var(--text-primary)' }}>
              {slot.instrument.name}
            </strong>
            <span className="mono" style={{ fontSize: 'var(--axis-font-size)', color: 'var(--text-muted)' }}>
              {slot.instrument.symbol} · {formatTimeframeLabel(slot.timeframe)}
            </span>
            <FeedStatusDot instrument={slot.instrument} />
            {!isAreaChart && effectiveSessionFilter === 'regular' && (
              <span className="hud-rth-hint">仅常规时段</span>
            )}

            {hudBar && (
              <div className="hud-ohlc mono">
                <span className="hud-opt-time" style={{ color: 'var(--text-muted)' }}>
                  {formatCandleTimestamp(hudBar.timestamp, slot.timeframe, settings.timezone)}
                </span>
                {hudSession && (
                  <span className={`hud-session-badge ${hudSession}`}>
                    {US_SESSION_LABELS[hudSession]}
                  </span>
                )}
                {isAreaChart ? (
                  <>
                    <span>
                      价{' '}
                      <span style={{ color: areaBarColor, fontWeight: 600 }}>
                        {hudBar.close.toFixed(effectivePrecision)}
                      </span>
                    </span>
                    <span style={{ color: areaBarColor, fontWeight: 600 }}>
                      {hudDiff >= 0 ? '+' : ''}
                      {hudDiff.toFixed(effectivePrecision)} ({hudDiffPct >= 0 ? '+' : ''}
                      {hudDiffPct.toFixed(2)}%)
                    </span>
                    {hudVwap !== null && (
                      <span className="hud-opt-ohl" style={{ color: '#e5a93b' }}>
                        均 {hudVwap.toFixed(effectivePrecision)}
                      </span>
                    )}
                    <span className="hud-opt-vol" style={{ color: 'var(--text-muted)' }}>
                      量 {formatVolumeCompact(hudBar.volume)}
                    </span>
                    {hudTurnover && (
                      <span className="hud-opt-turnover" style={{ color: 'var(--text-muted)' }}>
                        额 {hudTurnover}
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    <span className="hud-opt-ohl">
                      开 <span style={{ color: barColor }}>{hudBar.open.toFixed(effectivePrecision)}</span>
                    </span>
                    <span className="hud-opt-ohl">
                      高 <span style={{ color: barColor }}>{hudBar.high.toFixed(effectivePrecision)}</span>
                    </span>
                    <span className="hud-opt-ohl">
                      低 <span style={{ color: barColor }}>{hudBar.low.toFixed(effectivePrecision)}</span>
                    </span>
                    <span>
                      收 <span style={{ color: barColor }}>{hudBar.close.toFixed(effectivePrecision)}</span>
                    </span>
                    <span style={{ color: barChangeColor, fontWeight: 600 }}>
                      {barDiff >= 0 ? '+' : ''}
                      {barDiff.toFixed(effectivePrecision)} ({barPct >= 0 ? '+' : ''}
                      {barPct.toFixed(2)}%)
                    </span>
                    <span className="hud-opt-vol" style={{ color: 'var(--text-muted)' }}>
                      量 {formatVolumeCompact(hudBar.volume)}
                    </span>
                    {hudTurnover && (
                      <span className="hud-opt-turnover" style={{ color: 'var(--text-muted)' }}>
                        额 {hudTurnover}
                      </span>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {isAreaChart && (
            <div
              className="area-session-bar"
              onMouseDown={(e) => e.stopPropagation()}
            >
              {areaDayInfo.dayKey && (
                <div className="area-day-nav" aria-label="切换交易日">
                  <button
                    type="button"
                    className="area-day-nav-btn"
                    aria-label="上一交易日"
                    disabled={areaDayInfo.dayOffset >= areaDayInfo.availableDays.length - 1}
                    onClick={(e) => {
                      e.stopPropagation();
                      setAreaDayOffset(areaDayInfo.dayOffset + 1);
                    }}
                  >
                    <ChevronLeft size={12} />
                  </button>
                  <span className="area-day-label mono">{areaDayInfo.dayKey}</span>
                  <button
                    type="button"
                    className="area-day-nav-btn"
                    aria-label="下一交易日"
                    disabled={areaDayInfo.dayOffset <= 0}
                    onClick={(e) => {
                      e.stopPropagation();
                      setAreaDayOffset(Math.max(0, areaDayInfo.dayOffset - 1));
                    }}
                  >
                    <ChevronRight size={12} />
                  </button>
                </div>
              )}

              <button
                type="button"
                className={`area-vwap-btn ${settings.areaShowVwap !== false ? 'active' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  updateSettings({ areaShowVwap: settings.areaShowVwap === false });
                }}
              >
                <span className="area-vwap-swatch" />
                <span>均价线</span>
              </button>
            </div>
          )}

          {listedIndicatorCount > 0 && (
            <button
              className="hud-ind-toggle"
              onClick={(e) => {
                e.stopPropagation();
                updateUiState({ indicatorsCollapsed: !indicatorsCollapsed });
              }}
            >
              {indicatorsCollapsed ? <ChevronRightSmallIcon /> : <ChevronDownSmallIcon />}
              <span>指标 {listedIndicatorCount}</span>
            </button>
          )}

          {!indicatorsCollapsed && listedIndicatorCount > 0 && (
            <div className="hud-ind-list">
              {overlayIndicators.map((ind) => {
                const isOverlayVol = isOverlayVolumeIndicator(
                  ind,
                  settings.volumeDisplayMode,
                );
                const { paramVals, dotStyles } = getIndicatorMetaView(ind, isOverlayVol);
                const legends =
                  !isOverlayVol && ind.visible && hudBar && chartRef.current
                    ? getIndicatorLegendValues(chartRef.current, ind.instanceId, hudBar.dataIndex)
                    : [];

                return (
                  <div
                    key={ind.instanceId}
                    className={`hud-ind-row ${!ind.visible ? 'hidden-ind' : ''}`}
                    onContextMenu={indicatorContextMenu(ind)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setEditingIndicator({ slotId: slot.slotId, instanceId: ind.instanceId });
                    }}
                  >
                    {isOverlayVol ? (
                      <span className="ind-hud-dots">
                        <span
                          className="ind-hud-dot"
                          style={{ backgroundColor: barColor }}
                        />
                      </span>
                    ) : (
                      dotStyles.length > 0 && (
                        <span className="ind-hud-dots">
                          {dotStyles.slice(0, 6).map((ds, i) => (
                            <span
                              key={i}
                              className="ind-hud-dot"
                              style={{ backgroundColor: ds.color }}
                            />
                          ))}
                        </span>
                      )
                    )}
                    <span>{ind.title}</span>
                    {isOverlayVol ? (
                      hudBar && (
                        <span className="mono" style={{ color: barColor, fontSize: 'var(--axis-font-size)' }}>
                          {formatVolumeCompact(hudBar.volume)}
                        </span>
                      )
                    ) : (
                      paramVals.length > 0 && (
                        <span className="mono" style={{ color: 'var(--text-muted)', fontSize: 'var(--axis-font-size)' }}>
                          {paramVals.join(', ')}
                        </span>
                      )
                    )}
                    {legends.length > 0 && (
                      <span className="sub-pane-legends mono">
                        {legends.map((item, li) => (
                          <span key={`${item.label}-${li}`} className="sub-pane-legend-item">
                            <span style={{ color: 'var(--text-muted)' }}>{item.label}</span>
                            <span style={{ color: item.color ?? 'var(--text-primary)' }}>
                              {item.value}
                            </span>
                          </span>
                        ))}
                      </span>
                    )}

                    <div className="hud-ind-actions">
                      {renderIndicatorActionButtons(ind, true)}
                    </div>
                  </div>
                );
              })}
              {foldedSubIndicators.map((ind) => {
                const { paramVals, dotStyles } = getIndicatorMetaView(ind, false);
                return (
                  <div
                    key={ind.instanceId}
                    className="hud-ind-row folded-sub"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleIndicatorPaneCollapsed(slot.slotId, paneHostIdOf(ind));
                    }}
                    onContextMenu={indicatorContextMenu(ind)}
                    onDoubleClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      className="sub-pane-collapse-btn"
                      aria-label="展开"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleIndicatorPaneCollapsed(slot.slotId, paneHostIdOf(ind));
                      }}
                    >
                      <ChevronRight size={12} />
                    </button>
                    {dotStyles.length > 0 && (
                      <span className="ind-hud-dots">
                        {dotStyles.slice(0, 6).map((ds, i) => (
                          <span
                            key={i}
                            className="ind-hud-dot"
                            style={{ backgroundColor: ds.color }}
                          />
                        ))}
                      </span>
                    )}
                    <span>{ind.title}</span>
                    {paramVals.length > 0 && (
                      <span className="mono" style={{ color: 'var(--text-muted)', fontSize: 'var(--axis-font-size)' }}>
                        {paramVals.join(', ')}
                      </span>
                    )}
                    <div className="hud-ind-actions">
                      {renderIndicatorActionButtons(ind, false)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Sub-pane floating header bars (anchored directly to each sub-pane) */}
        {subIndicators.map((host) => {
          const rect = subPaneRects[host.instanceId];
          if (!rect) return null;
          const isCollapsed = Boolean(host.paneCollapsed);
          const paneMembers = [host, ...mergedGuestsOf(host.instanceId)];
          const renderDots = (dotStyles: Array<{ color: string }>) =>
            dotStyles.length > 0 && (
              <span className="ind-hud-dots">
                {dotStyles.slice(0, 6).map((ds, i) => (
                  <span
                    key={i}
                    className="ind-hud-dot"
                    style={{ backgroundColor: ds.color }}
                  />
                ))}
              </span>
            );

          if (isCollapsed) {
            return (
              <div
                key={host.instanceId}
                className="sub-pane-hud collapsed"
                style={{
                  top: rect.top,
                  left: 0,
                  width: '100%',
                  height: rect.height,
                  paddingLeft: rect.left + 8,
                }}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleIndicatorPaneCollapsed(slot.slotId, host.instanceId);
                }}
                onContextMenu={indicatorContextMenu(host)}
              >
                <button
                  type="button"
                  className="sub-pane-collapse-btn"
                  aria-label="展开"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleIndicatorPaneCollapsed(slot.slotId, host.instanceId);
                  }}
                >
                  <ChevronRight size={12} />
                </button>
                {paneMembers.map((ind, idx) => {
                  const { paramVals, dotStyles } = getIndicatorMetaView(ind, false);
                  return (
                    <span
                      key={ind.instanceId}
                      className="sub-pane-collapsed-item"
                      onContextMenu={idx > 0 ? indicatorContextMenu(ind) : undefined}
                    >
                      {renderDots(dotStyles)}
                      <span>{ind.title}</span>
                      {paramVals.length > 0 && (
                        <span className="mono" style={{ color: 'var(--text-muted)', fontSize: 'var(--axis-font-size)' }}>
                          {paramVals.join(', ')}
                        </span>
                      )}
                    </span>
                  );
                })}
                <div className="sub-pane-actions">
                  {renderIndicatorActionButtons(host, false)}
                </div>
              </div>
            );
          }

          return (
            <div
              key={host.instanceId}
              className={`sub-pane-hud${paneMembers.length > 1 ? ' has-guests' : ''}`}
              style={{
                top: rect.top + 4,
                left: rect.left + 8,
                maxWidth: Math.max(120, rect.width - 16),
              }}
            >
              {paneMembers.map((ind, idx) => {
                const { paramVals, dotStyles } = getIndicatorMetaView(ind, false);
                const legends =
                  ind.visible && hudBar && chartRef.current
                    ? getIndicatorLegendValues(
                        chartRef.current,
                        ind.instanceId,
                        hudBar.dataIndex,
                      )
                    : [];
                return (
                  <div
                    key={ind.instanceId}
                    className={`sub-pane-chip${idx > 0 ? ' guest' : ''}${!ind.visible ? ' hidden-ind' : ''}`}
                    onMouseDown={(e) => e.stopPropagation()}
                    onContextMenu={indicatorContextMenu(ind)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setEditingIndicator({ slotId: slot.slotId, instanceId: ind.instanceId });
                    }}
                  >
                    {idx === 0 && (
                      <button
                        type="button"
                        className="sub-pane-collapse-btn"
                        aria-label="收起"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleIndicatorPaneCollapsed(slot.slotId, host.instanceId);
                        }}
                      >
                        <ChevronDownSmallIcon />
                      </button>
                    )}
                    {renderDots(dotStyles)}
                    <span style={{ flexShrink: 0 }}>{ind.title}</span>
                    {paramVals.length > 0 && (
                      <span
                        className="mono"
                        style={{ color: 'var(--text-muted)', fontSize: 'var(--axis-font-size)', flexShrink: 0 }}
                      >
                        {paramVals.join(', ')}
                      </span>
                    )}
                    {legends.length > 0 && (
                      <span className="sub-pane-legends mono">
                        {legends.map((item, li) => (
                          <span key={`${item.label}-${li}`} className="sub-pane-legend-item">
                            <span style={{ color: 'var(--text-muted)' }}>{item.label}</span>
                            <span style={{ color: item.color ?? 'var(--text-primary)' }}>
                              {item.value}
                            </span>
                          </span>
                        ))}
                      </span>
                    )}
                    <div className="sub-pane-actions">
                      {renderIndicatorActionButtons(ind, true)}
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}

        {settings.showHoverCard && hoverTooltip && !loading && !editingSnapshot && (
          <div
            className="kline-tooltip-card"
            style={{ left: tooltipLeft, top: tooltipTop, width: tooltipCardWidth }}
          >
            {(() => {
              const b = hoverTooltip.bar;
              const diff = b.close - b.prevClose;
              const pct = b.prevClose > 0 ? (diff / b.prevClose) * 100 : 0;
              const amp = b.prevClose > 0 ? ((b.high - b.low) / b.prevClose) * 100 : 0;
              const chgColor =
                diff > 0
                  ? 'var(--up-color)'
                  : diff < 0
                    ? 'var(--down-color)'
                    : 'var(--text-primary)';
              const hoverSession = isAreaChart ? null : resolveBarSession(b.timestamp);
              return (
                <>
                  <div className="kline-tooltip-time mono">
                    <span>
                      {formatCandleTimestamp(b.timestamp, slot.timeframe, settings.timezone)}
                    </span>
                    {hoverSession && (
                      <span className={`hud-session-badge ${hoverSession}`}>
                        {US_SESSION_LABELS[hoverSession]}
                      </span>
                    )}
                  </div>
                  <div className="kline-tooltip-grid">
                    <div className="kline-tooltip-row">
                      <span className="kline-tooltip-label">开盘</span>
                      <span
                        className="kline-tooltip-val mono"
                        style={{ color: getPriceColor(b.open, b.prevClose) }}
                      >
                        {b.open.toFixed(effectivePrecision)}
                      </span>
                    </div>
                    <div className="kline-tooltip-row">
                      <span className="kline-tooltip-label">最高</span>
                      <span
                        className="kline-tooltip-val mono"
                        style={{ color: getPriceColor(b.high, b.prevClose) }}
                      >
                        {b.high.toFixed(effectivePrecision)}
                      </span>
                    </div>
                    <div className="kline-tooltip-row">
                      <span className="kline-tooltip-label">最低</span>
                      <span
                        className="kline-tooltip-val mono"
                        style={{ color: getPriceColor(b.low, b.prevClose) }}
                      >
                        {b.low.toFixed(effectivePrecision)}
                      </span>
                    </div>
                    <div className="kline-tooltip-row">
                      <span className="kline-tooltip-label">收盘</span>
                      <span
                        className="kline-tooltip-val mono"
                        style={{ color: getPriceColor(b.close, b.prevClose) }}
                      >
                        {b.close.toFixed(effectivePrecision)}
                      </span>
                    </div>
                    <div className="kline-tooltip-row">
                      <span className="kline-tooltip-label">涨跌额</span>
                      <span className="kline-tooltip-val mono" style={{ color: chgColor }}>
                        {diff >= 0 ? '+' : ''}
                        {diff.toFixed(effectivePrecision)}
                      </span>
                    </div>
                    <div className="kline-tooltip-row">
                      <span className="kline-tooltip-label">涨跌幅</span>
                      <span className="kline-tooltip-val mono" style={{ color: chgColor }}>
                        {pct >= 0 ? '+' : ''}
                        {pct.toFixed(2)}%
                      </span>
                    </div>
                    <div className="kline-tooltip-row">
                      <span className="kline-tooltip-label">振幅</span>
                      <span className="kline-tooltip-val mono">
                        {amp.toFixed(2)}%
                      </span>
                    </div>
                    <div className="kline-tooltip-row">
                      <span className="kline-tooltip-label">成交量</span>
                      <span className="kline-tooltip-val mono">
                        {formatVolumeCompact(b.volume)}
                      </span>
                    </div>
                    {tooltipTurnover && (
                      <div className="kline-tooltip-row">
                        <span className="kline-tooltip-label">成交额</span>
                        <span className="kline-tooltip-val mono">
                          {tooltipTurnover}
                        </span>
                      </div>
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        )}

        <ChartLoadingBar phase={loadingPhase} />
        {!loading && emptySessionNotice && (
          <div className="chart-status-banner session-empty-banner">
            <span>
              当前数据源暂无「
              {US_SESSION_FILTER_OPTIONS.find((o) => o.value === emptySessionNotice)?.label ??
                emptySessionNotice}
              」时段数据
            </span>
            <button
              type="button"
              className="tb-btn tb-btn-primary"
              style={{ height: 22, padding: '0 8px' }}
              onClick={() => {
                if (isAreaChart) {
                  setSlotAreaSessionFilter(slot.slotId, 'all');
                } else {
                  updateSettings({ usRegularHoursOnly: false });
                }
              }}
            >
              切回全天
            </button>
            {isAreaChart && emptySessionNotice !== 'regular' && (
              <button
                type="button"
                className="tb-btn tb-btn-soft"
                style={{ height: 22, padding: '0 8px' }}
                onClick={() => {
                  setSlotAreaSessionFilter(slot.slotId, 'regular');
                }}
              >
                查看盘中
              </button>
            )}
          </div>
        )}
        {!loading && !emptySessionNotice && emptyDataNotice && (
          <div className="chart-status-banner session-empty-banner">
            <span>
              {emptyDataNotice === 'mt5_disabled'
                ? 'MT5 未启用'
                : emptyDataNotice === 'timeframe_empty'
                  ? '当前数据源暂无该周期数据'
                  : '暂无行情数据'}
            </span>
            {emptyDataNotice === 'mt5_disabled' ? (
              <button
                type="button"
                className="tb-btn tb-btn-primary"
                style={{ height: 22, padding: '0 8px' }}
                onClick={() => openSettingsAt('data')}
              >
                数据源设置
              </button>
            ) : emptyDataNotice === 'timeframe_empty' ? (
              <button
                type="button"
                className="tb-btn tb-btn-primary"
                style={{ height: 22, padding: '0 8px' }}
                onClick={() => setSlotTimeframe(slot.slotId, '1d')}
              >
                切到日线
              </button>
            ) : (
              <button
                type="button"
                className="tb-btn tb-btn-primary"
                style={{ height: 22, padding: '0 8px' }}
                onClick={() => setReloadNonce((n) => n + 1)}
              >
                重试
              </button>
            )}
          </div>
        )}
      </div>

      {canvasMenu && (
        <ContextMenu
          x={canvasMenu.x}
          y={canvasMenu.y}
          nodes={canvasMenuNodes}
          onClose={() => setCanvasMenu(null)}
        />
      )}

      {indicatorMenu && indicatorMenuNodes.length > 0 && (
        <ContextMenu
          key={`${indicatorMenu.instanceId}@${indicatorMenu.x},${indicatorMenu.y}`}
          x={indicatorMenu.x}
          y={indicatorMenu.y}
          nodes={indicatorMenuNodes}
          onClose={() => setIndicatorMenu(null)}
        />
      )}

      {alertMenu && (
        <ContextMenu
          x={alertMenu.x}
          y={alertMenu.y}
          nodes={alertMenuNodes}
          onClose={() => setAlertMenu(null)}
        />
      )}

      {editingSnapshot && (
        <DrawingSettingsModal
          snapshot={editingSnapshot}
          precision={effectivePrecision}
          bars={chartRef.current?.getDataList() ?? []}
          logScale={slot.yAxisMode === 'logarithm'}
          onPreview={handlePreviewModal}
          onConfirm={handleConfirmModal}
          onCancel={handleCancelModal}
        />
      )}
    </div>
  );
});
