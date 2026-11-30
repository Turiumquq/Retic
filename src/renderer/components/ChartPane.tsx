import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  dispose,
  init,
  type Chart,
  type Crosshair,
  type KLineData,
  type Point,
} from 'klinecharts';
import {
  ArrowRightToLine,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  SkipForward,
  X,
} from 'lucide-react';
import {
  ChevronDownSmallIcon,
  ChevronRightSmallIcon,
  CodeIcon,
  EyeIcon,
  EyeOffIcon,
  RemoveIcon,
  SlidersIcon,
} from './IndicatorIcons.js';
import { useShallow } from 'zustand/react/shallow';
import {
  classifyUsSession,
  doesBarMatchUsSessionFilter,
  getUsTradingDayKey,
  isCloseStampedRthOnlySeries,
  isIntradayTimeframe,
  isUsSessionInstrument,
  resolveLineBaseline,
  sliceBarsToUsTradingDay,
  US_SESSION_FILTER_OPTIONS,
  US_SESSION_LABELS,
  type UsSessionFilter,
  type UsTradingSession,
} from '../../shared/sessionUtils.js';
import {
  getEffectiveIndicatorPaneType,
  hasVisibleOverlayVolume,
  isOverlayVolumeIndicator,
} from '../../shared/indicatorLayoutUtils.js';
import { formatTimeframeLabel } from '../../shared/timeframeUtils.js';
import { formatBarCountdown, isMarketTradingAt } from '../../shared/marketHours.js';
import type { Candle, ChartSlotState, IndicatorInstance, Timeframe } from '../../shared/types.js';

const LINE_CHART_TIMEFRAME: Timeframe = '1m';
import {
  applyChartViewportSettings,
  applyDrawingsOverlayState,
  applySubPaneLayoutOnChart,
  applyTimeRangePreset,
  applyVisibleRangePreset,
  buildChartStyles,
  captureSubPaneHeights,
  cleanupChartCustomRuntimes,
  exportChartDrawings,
  fitSingleDayLineChartViewport,
  getChartDrawingSnapshot,
  getIndicatorLegendValues,
  getLineChartVwapAtIndex,
  isChartYAxisAutoScale,
  LINE_ALL_DAY_MIN_BAR_SPACE_PX,
  LINE_SINGLE_DAY_RIGHT_OFFSET_PX,
  measureSubPaneRects,
  removeInProgressDrawings,
  resetChartYAxisAutoScale,
  restoreCandleBarSpace,
  restoreChartDrawings,
  setChartIndicatorWarmupBars,
  startInteractiveDrawing,
  syncIndicatorsOnChart,
  syncAxisExtremes,
  syncLineChartOverlay,
  syncUsSessionBackground,
  timeframeToPeriod,
  updateChartDrawing,
  type AxisExtremes,
  type DrawingEventCallbacks,
  type SubPaneRect,
} from '../engine/klineAdapter.js';
import {
  buildOverlayStylesPatch,
  type DrawingConfig,
  type SelectedDrawingSnapshot,
} from '../engine/drawingConfig.js';
import {
  BUILTIN_INDICATORS,
  resolveBuiltinCalcParams,
  resolveIndicatorLineStyles,
} from '../engine/builtins.js';
import { getDrawingKey, useAppStore } from '../store/useAppStore.js';
import {
  formatCandleTimestamp,
  formatTurnoverCompact,
  formatVolumeCompact,
} from '../utils/chartFormat.js';
import { getEffectivePrecision } from '../utils/watchlistUtils.js';
import { getKlineSnapshot, saveKlineSnapshot, snapshotIsBehind } from '../utils/klineSnapshot.js';
import { DrawingFloatingBar } from './DrawingFloatingBar.js';
import { FeedStatusDot } from './FeedStatusDot.js';
import { DrawingSettingsModal } from './DrawingSettingsModal.js';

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

export const ChartPane: React.FC<ChartPaneProps> = ({
  tabId,
  slot: storedSlot,
  isActive,
  showActiveRing,
  canMaximize,
  isMaximized,
}) => {
  // The line chart is always 1m. A single US session (盘前/盘中/盘后/夜盘) is a fixed
  // intraday view with no main-pane indicators (its own 均价线 is drawn separately);
  // 全天 keeps them. The stored timeframe and indicators are left untouched.
  const slot = useMemo(() => {
    if (storedSlot.chartType !== 'line') return storedSlot;
    const singleSession =
      isUsSessionInstrument(storedSlot.instrument) &&
      (storedSlot.lineSessionFilter ?? 'all') !== 'all';
    return {
      ...storedSlot,
      timeframe: LINE_CHART_TIMEFRAME,
      indicators: singleSession
        ? storedSlot.indicators.filter((ind) => ind.paneType === 'sub')
        : storedSlot.indicators,
    };
  }, [storedSlot]);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<Chart | null>(null);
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
  const yAxisResetCommand = useAppStore((s) => s.yAxisResetCommand);
  const screenshotCommand = useAppStore((s) => s.screenshotCommand);
  const drawingRestoreCommand = useAppStore((s) => s.drawingRestoreCommand);
  const replaySlotId = useAppStore((s) => s.replaySlotId);
  const setReplaySlotId = useAppStore((s) => s.setReplaySlotId);
  const slotAlerts = useAppStore(
    useShallow((s) =>
      s.alerts.filter((a) => a.instrument.id === slot.instrument.id && !a.triggeredAt),
    ),
  );

  const setActiveSlot = useAppStore((s) => s.setActiveSlot);
  const setMaximizedSlotId = useAppStore((s) => s.setMaximizedSlotId);
  const toggleIndicatorVisibility = useAppStore((s) => s.toggleIndicatorVisibility);
  const toggleIndicatorPaneCollapsed = useAppStore(
    (s) => s.toggleIndicatorPaneCollapsed,
  );
  const removeIndicator = useAppStore((s) => s.removeIndicator);
  const setEditingIndicator = useAppStore((s) => s.setEditingIndicator);
  const setActiveScriptId = useAppStore((s) => s.setActiveScriptId);
  const setEditorOpen = useAppStore((s) => s.setEditorOpen);
  const setActiveDrawingTool = useAppStore((s) => s.setActiveDrawingTool);
  const saveDrawingsForKey = useAppStore((s) => s.saveDrawingsForKey);
  const setSlotYAxisAuto = useAppStore((s) => s.setSlotYAxisAuto);
  const setSlotLineSessionFilter = useAppStore((s) => s.setSlotLineSessionFilter);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const showToast = useAppStore((s) => s.showToast);
  const slotQuote = useAppStore((s) => s.quotes[slot.instrument.id]);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [emptySessionNotice, setEmptySessionNotice] = useState<UsSessionFilter | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [dataRev, setDataRev] = useState(0);
  const [lineDayOffset, setLineDayOffset] = useState(0);
  const [lineDayInfo, setLineDayInfo] = useState<{
    dayKey: string | null;
    availableDays: string[];
    dayOffset: number;
    prevDayClose?: number;
    sameDayRthClose?: number;
    isLatestTradingDay?: boolean;
  }>({ dayKey: null, availableDays: [], dayOffset: 0 });
  const [drawRestartSeq, setDrawRestartSeq] = useState(0);
  const [hudBar, setHudBar] = useState<HudBarInfo | null>(null);
  const [hoverTooltip, setHoverTooltip] = useState<{
    bar: HudBarInfo;
    x: number;
    y: number;
  } | null>(null);
  const indicatorsCollapsed = Boolean(uiState.indicatorsCollapsed);
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);
  const [editingOverlayId, setEditingOverlayId] = useState<string | null>(null);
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
  const replayPressRef = useRef<{ x: number; y: number } | null>(null);

  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const pointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const isPointerDownRef = useRef(false);
  const isPaneDraggingRef = useRef(false);
  const paneHeightsDirtyRef = useRef(false);
  const paneDragCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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
  const axisHighTagRef = useRef<HTMLDivElement | null>(null);
  const axisLowTagRef = useRef<HTMLDivElement | null>(null);

  const isLineChart = slot.chartType === 'line';
  const isUsSession = isUsSessionInstrument(slot.instrument);
  const isIntraday = isIntradayTimeframe(slot.timeframe);
  const isUsIntraday = isUsSession && isIntraday;
  const singleDayLineMode = isLineChart && isUsIntraday;
  const lineSessionFilter: UsSessionFilter = slot.lineSessionFilter ?? 'all';
  const effectiveSessionFilter: UsSessionFilter = !isUsIntraday
    ? 'all'
    : isLineChart
      ? lineSessionFilter
      : settings.usRegularHoursOnly
        ? 'regular'
        : 'all';
  const effectiveSessionFilterRef = useRef<UsSessionFilter>(effectiveSessionFilter);
  effectiveSessionFilterRef.current = effectiveSessionFilter;
  const singleDayLineModeRef = useRef(singleDayLineMode);
  /** Right-edge gap for the single-day line fit; set from `lineLive` below. */
  const lineEndInsetRef = useRef(LINE_SINGLE_DAY_RIGHT_OFFSET_PX);
  /** Narrowest bar spacing the single-day fit may use; set from `lineLocked` below. */
  const lineMinBarSpaceRef = useRef(0);
  singleDayLineModeRef.current = singleDayLineMode;
  const lineDayOffsetRef = useRef(lineDayOffset);
  lineDayOffsetRef.current = lineDayOffset;
  const lineDayInfoRef = useRef(lineDayInfo);
  lineDayInfoRef.current = lineDayInfo;
  const rawLineBarsCacheRef = useRef<{
    key: string;
    bars: Candle[];
    warmupByDay: Map<string, Candle[]>;
  } | null>(null);

  const loadSeqRef = useRef(0);
  const prevInstIdRef = useRef(slot.instrument.id);
  const prevPrecRef = useRef(effectivePrecision);
  const prevTfRef = useRef(slot.timeframe);
  const prevSessionFilterRef = useRef(effectiveSessionFilter);
  const prevSingleDayModeRef = useRef(singleDayLineMode);
  const prevIsLineChartRef = useRef(isLineChart);
  const prevLineDayOffsetRef = useRef(lineDayOffset);
  const prevReloadNonceRef = useRef(reloadNonce);
  const lastScreenshotSeqRef = useRef(screenshotCommand?.seq ?? 0);
  const lastRangeSeqRef = useRef(rangePresetCommand?.seq ?? 0);
  const lastYAxisResetSeqRef = useRef(yAxisResetCommand?.seq ?? 0);
  const lastDrawingSeqRef = useRef(drawingCommand?.seq ?? 0);
  const lastRestoreSeqRef = useRef(drawingRestoreCommand?.seq ?? 0);
  const subId = `sub-${tabId}-${slot.slotId}`;

  const syncSubPaneRects = () => {
    const chart = chartRef.current;
    if (!chart) return;
    const next = measureSubPaneRects(
      chart,
      slotRef.current.indicators,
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
      slotRef.current.indicators,
      settingsRef.current.volumeDisplayMode,
    );
    if (Object.keys(heights).length > 0) {
      useAppStore.getState().updateIndicatorPaneHeights(slotRef.current.slotId, heights);
    }
  };

  const syncYAxisAutoState = () => {
    const chart = chartRef.current;
    if (!chart) return;
    const next = isChartYAxisAutoScale(chart);
    if (yAxisAutoRef.current !== next) {
      yAxisAutoRef.current = next;
      setYAxisAuto(next);
    }
    setSlotYAxisAuto(slotRef.current.slotId, next);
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
    saveDrawingsForKey(key, exportChartDrawings(chart));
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
    onDoubleClick: (id) => {
      const chart = chartRef.current;
      if (!chart) return;
      const snap = getChartDrawingSnapshot(chart, id);
      if (snap) {
        editingInitialRef.current = snap;
        setSelectedOverlayId(id);
        setEditingOverlayId(id);
      }
    },
    onDeleted: (id) => {
      setSelectedOverlayId((cur) => (cur === id ? null : cur));
      setEditingOverlayId((cur) => (cur === id ? null : cur));
    },
  };

  const stableDrawingCallbacks: DrawingEventCallbacks = {
    onChanged: () => drawingCallbacksRef.current.onChanged(),
    onDone: () => drawingCallbacksRef.current.onDone?.(),
    onCanceled: () => drawingCallbacksRef.current.onCanceled?.(),
    onSelected: (id) => drawingCallbacksRef.current.onSelected?.(id),
    onDeselected: (id) => drawingCallbacksRef.current.onDeselected?.(id),
    onDoubleClick: (id) => drawingCallbacksRef.current.onDoubleClick?.(id),
    onDeleted: (id) => drawingCallbacksRef.current.onDeleted?.(id),
  };

  const syncLastBarHud = (chart: Chart) => {
    const list = chart.getDataList();
    if (list.length === 0) {
      setHudBar(null);
      return;
    }
    const lastIdx = list.length - 1;
    const last = list[lastIdx];
    const prev = list.length > 1 ? list[lastIdx - 1] : last;
    setHudBar({
      dataIndex: lastIdx,
      timestamp: last.timestamp,
      open: last.open,
      high: last.high,
      low: last.low,
      close: last.close,
      volume: last.volume ?? 0,
      turnover: last.turnover,
      prevClose: prev.close,
    });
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
      ),
    });
    if (!chart) return;
    chart.setLayoutOptions({ barSpaceLimit: { min: 1, max: 600 } }); // lowered by the single-day line fit
    chartRef.current = chart;

    const onCrosshair = (raw?: unknown) => {
      const ch = raw as Crosshair | undefined;
      const list = chart.getDataList();
      if (list.length === 0) {
        setHudBar(null);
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
        setHudBar(info);

        if (!isPointerDownRef.current) {
          const ptr = pointerPosRef.current;
          const x = ptr?.x ?? (typeof ch?.x === 'number' ? ch.x : 0);
          const y = ptr?.y ?? (typeof ch?.y === 'number' ? ch.y : 60);
          setHoverTooltip({ bar: info, x, y });
        }
      } else {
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

    const onViewChange = () => setViewRev((n) => n + 1);
    chart.subscribeAction('onZoom', onViewChange);
    chart.subscribeAction('onScroll', onViewChange);
    chart.subscribeAction('onVisibleRangeChange', onViewChange);

    const onWindowPointerDone = () => {
      isPointerDownRef.current = false;
      commitDraggedPaneHeights();
      syncYAxisAutoState();
      syncSubPaneRects();
      setViewRev((n) => n + 1);
    };
    const onBeforeUnloadCapture = () => {
      commitDraggedPaneHeights();
    };
    window.addEventListener('mouseup', onWindowPointerDone, true);
    window.addEventListener('pointerup', onWindowPointerDone, true);
    window.addEventListener('beforeunload', onBeforeUnloadCapture, true);

    const offLive = window.tradingAPI.onKlineUpdate(({ subId: incomingId, candle }) => {
      if (replayDataRef.current) return;
      if (incomingId === subId && liveCbRef.current && chart.getDataList().length > 0) {
        const curSlot = slotRef.current;
        const filter = effectiveSessionFilterRef.current;
        if (singleDayLineModeRef.current) {
          const cache = rawLineBarsCacheRef.current;
          if (cache && cache.bars.length > 0) {
            const lastIdx = cache.bars.length - 1;
            if (cache.bars[lastIdx].timestamp === candle.timestamp) {
              cache.bars[lastIdx] = candle;
            } else if (candle.timestamp > cache.bars[lastIdx].timestamp) {
              cache.bars.push(candle);
            }
          }
          if (
            filter !== 'all' &&
            !doesBarMatchUsSessionFilter(candle.timestamp, curSlot.timeframe, filter)
          ) {
            return;
          }
          if (lineDayOffsetRef.current > 0) return;
          const activeDay = lineDayInfoRef.current.dayKey;
          if (activeDay && getUsTradingDayKey(candle.timestamp) !== activeDay) {
            rawLineBarsCacheRef.current = null;
            setReloadNonce((n) => n + 1);
            return;
          }
          const prevLen = chart.getDataList().length;
          liveCbRef.current(candle);
          if (chart.getDataList().length > prevLen) {
            fitSingleDayLineChartViewport(chart, chart.getDataList().length, lineEndInsetRef.current, lineMinBarSpaceRef.current);
          }
          syncLastBarHud(chart);
          setDataRev((n) => n + 1);
          return;
        }
        if (
          filter !== 'all' &&
          !doesBarMatchUsSessionFilter(candle.timestamp, curSlot.timeframe, filter)
        ) {
          return;
        }
        liveCbRef.current(candle);
        syncLastBarHud(chart);
        setDataRev((n) => n + 1);
      }
    });

    chart.setDataLoader({
      getBars: async ({ type, timestamp, callback }) => {
        const curSlot = slotRef.current;
        const curSettings = settingsRef.current;
        const isSingleDay = singleDayLineModeRef.current;
        if (type === 'backward' || (isSingleDay && type === 'forward')) {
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
          setErrorMsg(null);
          setEmptySessionNotice(null);
          syncLastBarHud(chart);
          setDataRev((n) => n + 1);
          restoreChartDrawings(
            chart,
            drawingsRef.current[getDrawingKey(curSlot)] ?? [],
            stableDrawingCallbacks,
            { lock: drawingsLockedRef.current, visible: drawingsVisibleRef.current },
          );
          return;
        }

        const seq = ++loadSeqRef.current;
        const filter = effectiveSessionFilterRef.current;
        if (type === 'init') {
          setLoading(true);
          setErrorMsg(null);
          setEmptySessionNotice(null);
        }

        try {
          if (isSingleDay) {
            const cacheKey = `${curSlot.instrument.id}|${curSlot.timeframe}|all|${curSettings.defaultFqt}`;
            const fetchLimit =
              curSlot.timeframe === '1m' ? 3000 : curSlot.timeframe === '5m' ? 1500 : 1000;
            let rawBars: Candle[];
            if (rawLineBarsCacheRef.current?.key === cacheKey) {
              rawBars = rawLineBarsCacheRef.current.bars;
            } else {
              rawBars = await window.tradingAPI.getKlines({
                instrument: curSlot.instrument,
                timeframe: curSlot.timeframe,
                limit: fetchLimit,
                fqt: curSettings.defaultFqt,
                sessionFilter: 'all',
              });
              if (seq !== loadSeqRef.current) {
                callback([], { forward: false, backward: false });
                return;
              }
              rawLineBarsCacheRef.current = {
                key: cacheKey,
                bars: rawBars,
                warmupByDay: new Map<string, Candle[]>(),
              };
            }

            const sliced = sliceBarsToUsTradingDay(rawBars, lineDayOffsetRef.current, {
              maxWarmupBars: 250,
              timeframe: curSlot.timeframe,
              sessionFilter: filter,
            });
            const nextDayInfo = {
              dayKey: sliced.dayKey,
              availableDays: sliced.availableDays,
              dayOffset: sliced.dayOffset,
              prevDayClose: sliced.prevDayClose,
              sameDayRthClose: sliced.sameDayRthClose,
              isLatestTradingDay: sliced.isLatestTradingDay,
            };
            lineDayInfoRef.current = nextDayInfo;
            setLineDayInfo(nextDayInfo);

            let warmupBars = sliced.warmupBars;
            if (
              warmupBars.length < 250 &&
              sliced.bars.length > 0 &&
              sliced.dayKey
            ) {
              const cachedWarmup = rawLineBarsCacheRef.current?.warmupByDay.get(sliced.dayKey);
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
                    callback([], { forward: false, backward: false });
                    return;
                  }
                  const strictPrior = continuousPrior.filter(
                    (b) => b.timestamp < sliced.bars[0].timestamp,
                  );
                  if (strictPrior.length > warmupBars.length) {
                    warmupBars = strictPrior.slice(-250);
                  }
                  rawLineBarsCacheRef.current?.warmupByDay.set(sliced.dayKey, warmupBars);
                } catch {
                  // Graceful fallback to sliced.warmupBars
                }
              }
            }

            setChartIndicatorWarmupBars(chart, warmupBars);
            callback(sliced.bars, { forward: false, backward: false });
            setLoading(false);
            setEmptySessionNotice(
              sliced.bars.length === 0 && filter !== 'all' ? filter : null,
            );
            syncLastBarHud(chart);
            setDataRev((n) => n + 1);

            if (sliced.bars.length > 0) {
              const targetCount = sliced.bars.length;
              requestAnimationFrame(() => {
                if (chartRef.current === chart) {
                  chart.setOffsetRightDistance(LINE_SINGLE_DAY_RIGHT_OFFSET_PX);
                  fitSingleDayLineChartViewport(chart, targetCount, lineEndInsetRef.current, lineMinBarSpaceRef.current);
                  syncYAxisAutoState();
                }
              });
            }

            const drawKey = getDrawingKey(curSlot);
            const saved = drawingsRef.current[drawKey] ?? [];
            restoreChartDrawings(chart, saved, stableDrawingCallbacks, {
              lock: drawingsLockedRef.current,
              visible: drawingsVisibleRef.current,
            });
            return;
          }

          if (type === 'init') {
            const emptyInfo = { dayKey: null, availableDays: [], dayOffset: 0 };
            lineDayInfoRef.current = emptyInfo;
            setLineDayInfo(emptyInfo);
          }

          const initLimit =
            curSlot.chartType === 'line' && curSlot.timeframe === '1m' ? 1500 : 500;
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
                  snapshotIsBehind(snapshot, fresh)
                ) {
                  chart.resetData();
                }
              })
              .catch(() => {
                // keep showing the snapshot; the live stream still updates it
              });
          } else {
            bars = await fetchBars();
            if (seq !== loadSeqRef.current) {
              callback([], { forward: false, backward: false });
              return;
            }
            if (snapshotKey) saveKlineSnapshot(snapshotKey, bars);
          }

          const hasMoreOlder =
            type === 'init'
              ? bars.length >= 20
              : bars.length > 0 && (timestamp == null || bars[0].timestamp < timestamp);
          if (type === 'init') {
            setChartIndicatorWarmupBars(chart, []);
          }
          callback(bars, { forward: hasMoreOlder, backward: false });

          if (type === 'init') {
            setLoading(false);
            setEmptySessionNotice(bars.length === 0 && filter !== 'all' ? filter : null);
            syncLastBarHud(chart);
            setDataRev((n) => n + 1);
            const drawKey = getDrawingKey(curSlot);
            const saved = drawingsRef.current[drawKey] ?? [];
            restoreChartDrawings(chart, saved, stableDrawingCallbacks, {
              lock: drawingsLockedRef.current,
              visible: drawingsVisibleRef.current,
            });
          } else {
            setDataRev((n) => n + 1);
          }
        } catch (err) {
          if (type === 'init') {
            setLoading(false);
            setErrorMsg(err instanceof Error ? err.message : '行情加载失败');
          }
          callback([], { forward: false, backward: false });
        }
      },
      subscribeBar: ({ callback }) => {
        liveCbRef.current = callback;
        const curSlot = slotRef.current;
        void window.tradingAPI.subscribeKline(
          subId,
          curSlot.instrument,
          curSlot.timeframe,
          settingsRef.current.defaultFqt,
          singleDayLineModeRef.current ? 'all' : effectiveSessionFilterRef.current,
        );
      },
      unsubscribeBar: () => {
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
    applyChartViewportSettings(
      chart,
      settingsRef.current,
      slotRef.current.yAxisMode ?? 'normal',
      singleDayLineModeRef.current ? LINE_SINGLE_DAY_RIGHT_OFFSET_PX : undefined,
      hasVisibleOverlayVolume(
        slotRef.current.indicators,
        settingsRef.current.volumeDisplayMode,
      ),
    );
    syncYAxisAutoState();

    syncIndicatorsOnChart(
      chart,
      slotRef.current.indicators,
      useAppStore.getState().scripts,
      el.clientHeight,
      {
        volumeDisplayMode: settingsRef.current.volumeDisplayMode,
        resolvedTheme: resolvedThemeRef.current,
        colorScheme: settingsRef.current.colorScheme,
      },
    );
    syncSubPaneRects();
    requestAnimationFrame(() => syncSubPaneRects());
    syncUsSessionBackground(chart, {
      enabled:
        isUsSessionInstrument(inst) &&
        isIntradayTimeframe(slotRef.current.timeframe) &&
        slotRef.current.chartType !== 'line' &&
        settingsRef.current.showUsExtendedHoursBg !== false &&
        effectiveSessionFilterRef.current === 'all',
      resolvedTheme: resolvedThemeRef.current,
    });

    // Price-axis high / low tags: positioned on every redraw of the main pane.
    const AXIS_TAG_HALF_HEIGHT = 9;
    const placeAxisTag = (
      tag: HTMLDivElement | null,
      point: { price: number; y: number } | null,
      extremes: AxisExtremes,
    ) => {
      if (!tag) return;
      const main = chart.getSize('candle_pane', 'main');
      const axis = chart.getSize('candle_pane', 'yAxis');
      const hidden =
        !point ||
        !main ||
        !axis ||
        point.y < AXIS_TAG_HALF_HEIGHT ||
        point.y > extremes.paneHeight - AXIS_TAG_HALF_HEIGHT ||
        // The last-price tag already shows this price.
        (settingsRef.current.showLastPriceLine &&
          extremes.lastY !== null &&
          Math.abs(point.y - extremes.lastY) < AXIS_TAG_HALF_HEIGHT * 2);
      if (hidden) {
        tag.style.display = 'none';
        return;
      }
      const text = point.price.toFixed(effectivePrecisionRef.current);
      if (tag.textContent !== text) tag.textContent = text;
      tag.style.display = 'block';
      tag.style.left = `${axis.left}px`;
      tag.style.width = `${axis.width}px`;
      tag.style.top = `${main.top + point.y - AXIS_TAG_HALF_HEIGHT}px`;
    };
    syncAxisExtremes(chart, (extremes) => {
      placeAxisTag(axisHighTagRef.current, extremes.high, extremes);
      placeAxisTag(axisLowTagRef.current, extremes.low, extremes);
    });

    // Under the last-price tag: time left in the bar while the market trades; nothing
    // while it's closed or when the line chart shows a past trading day.
    chart.setFormatter({
      formatExtendText: ({ data }) => {
        if (!data) return '';
        if (singleDayLineModeRef.current && lineDayOffsetRef.current > 0) return '';
        const cur = slotRef.current;
        const regularOnly =
          cur.chartType === 'line'
            ? effectiveSessionFilterRef.current === 'regular'
            : Boolean(settingsRef.current.usRegularHoursOnly);
        const now = Date.now();
        const trading = isMarketTradingAt(cur.instrument, now, { usRegularOnly: regularOnly });
        if (trading === false) return '';
        return formatBarCountdown(cur.timeframe, data.timestamp, now) ?? '';
      },
    });

    let lastContainerHeight = el.clientHeight;
    let lastContainerWidth = el.clientWidth;
    const ro = new ResizeObserver(() => {
      chart.resize();
      const nextHeight = el.clientHeight;
      const nextWidth = el.clientWidth;
      if (
        singleDayLineModeRef.current &&
        nextWidth > 0 &&
        Math.abs(nextWidth - lastContainerWidth) >= 2
      ) {
        lastContainerWidth = nextWidth;
        const count = chart.getDataList().length;
        if (count > 0) {
          fitSingleDayLineChartViewport(chart, count, lineEndInsetRef.current, lineMinBarSpaceRef.current);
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
          slotRef.current.indicators,
          nextHeight,
          settingsRef.current.volumeDisplayMode,
        );
      } else if (nextHeight > 0) {
        lastContainerHeight = nextHeight;
      }
      syncSubPaneRects();
      setViewRev((n) => n + 1);
      // The chart lays out its panes on a later frame; measure again once it has,
      // or the sub-pane legends stay at the old positions until the next data tick.
      requestAnimationFrame(() => {
        syncSubPaneRects();
        requestAnimationFrame(() => syncSubPaneRects());
      });
    });
    ro.observe(el);

    return () => {
      commitDraggedPaneHeights();
      window.removeEventListener('mouseup', onWindowPointerDone, true);
      window.removeEventListener('pointerup', onWindowPointerDone, true);
      window.removeEventListener('beforeunload', onBeforeUnloadCapture, true);
      ro.disconnect();
      chart.unsubscribeAction('onCrosshairChange', onCrosshair);
      chart.unsubscribeAction('onPaneDrag', onPaneDrag);
      chart.unsubscribeAction('onZoom', onViewChange);
      chart.unsubscribeAction('onScroll', onViewChange);
      chart.unsubscribeAction('onVisibleRangeChange', onViewChange);
      offLive();
      syncAxisExtremes(chart, null);
      liveCbRef.current = null;
      void window.tradingAPI.unsubscribeKline(subId);
      cleanupChartCustomRuntimes(chart);
      dispose(el);
      chartRef.current = null;
    };
  }, [subId]);

  const chartDataList = (() => {
    void dataRev;
    return chartRef.current?.getDataList() ?? [];
  })();

  const lineBaseline = isLineChart
    ? resolveLineBaseline(chartDataList, {
        isUsSession,
        isIntraday,
        sessionFilter: effectiveSessionFilter,
        prevDayClose: singleDayLineMode ? lineDayInfo.prevDayClose : undefined,
        sameDayRthClose: singleDayLineMode ? lineDayInfo.sameDayRthClose : undefined,
        quotePrevClose:
          !singleDayLineMode || lineDayInfo.isLatestTradingDay
            ? slotQuote?.prevClose
            : undefined,
      })
    : null;

  const lineTrend: 'up' | 'down' | 'neutral' = (() => {
    if (!isLineChart || chartDataList.length === 0) return 'neutral';
    const latest = chartDataList[chartDataList.length - 1]?.close;
    const refPrice = lineBaseline?.price ?? chartDataList[0]?.open;
    if (!Number.isFinite(latest) || !Number.isFinite(refPrice)) return 'neutral';
    if (latest > refPrice) return 'up';
    if (latest < refPrice) return 'down';
    return 'neutral';
  })();

  // A single-day line is "live" only while the session it shows is still trading; once
  // it has ended (or an earlier day is shown) the pulsing end dot goes away and the line
  // runs straight into the price axis. Re-checked every 30s so a session close shows up
  // (the same clock decides whether the bar countdown is showing).
  const [clockMs, setClockMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setClockMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const lineLive =
    !singleDayLineMode ||
    (lineDayInfo.dayOffset === 0 &&
      lineDayInfo.dayKey !== null &&
      getUsTradingDayKey(clockMs) === lineDayInfo.dayKey &&
      (effectiveSessionFilter === 'all' ||
        doesBarMatchUsSessionFilter(clockMs, LINE_CHART_TIMEFRAME, effectiveSessionFilter)));
  lineEndInsetRef.current = lineLive ? LINE_SINGLE_DAY_RIGHT_OFFSET_PX : 0;


  // Mirrors the formatExtendText rule set up with the chart, so the price tag knows
  // whether to join with the countdown row underneath.
  const countdownShown =
    settings.showLastPriceLine &&
    settings.showBarCountdown !== false &&
    formatBarCountdown(slot.timeframe, clockMs, clockMs) !== null &&
    !(singleDayLineMode && lineDayOffset > 0) &&
    isMarketTradingAt(slot.instrument, clockMs, {
      usRegularOnly: isLineChart
        ? effectiveSessionFilter === 'regular'
        : Boolean(settings.usRegularHoursOnly),
    }) !== false;

  // Apply chart styles dynamically without destroying chart data
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.setStyles(
      buildChartStyles(
        settings,
        resolvedTheme,
        slot.chartType,
        lineTrend,
        lineLive,
        countdownShown,
      ),
    );
  }, [settings, resolvedTheme, slot.chartType, lineTrend, lineLive, countdownShown]);

  // The line chart is fitted to its data, so it never zooms. A single US session view
  // is fixed in place; 全天 (and non-US line charts) can still be dragged.
  const lineLocked = isLineChart && isUsIntraday && effectiveSessionFilter !== 'all';
  // 全天 keeps 1m bars wide enough for a label every couple of bars (latest at the right,
  // drag for earlier); a single session is squeezed to fit the pane.
  lineMinBarSpaceRef.current = lineLocked ? 0 : LINE_ALL_DAY_MIN_BAR_SPACE_PX;
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !singleDayLineModeRef.current) return;
    const count = chart.getDataList().length;
    if (count > 0) fitSingleDayLineChartViewport(chart, count, lineEndInsetRef.current, lineMinBarSpaceRef.current);
  }, [lineLive, lineLocked]);
  useEffect(() => {
    chartRef.current?.setZoomEnabled(!isLineChart);
    chartRef.current?.setScrollEnabled(!lineLocked);
  }, [isLineChart, lineLocked]);

  // Sync line-chart overlay (baseline reference, intraday VWAP, high/low markers)
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    syncLineChartOverlay(chart, {
      enabled: isLineChart,
      isIntraday,
      isUsSession,
      showVwap: settings.lineShowVwap !== false,
      showHighLowMark: settings.showHighLowMark,
      baseline: lineBaseline,
      precision: effectivePrecision,
      yAxisPosition: settings.yAxisPosition,
      resolvedTheme,
    });
  }, [
    isLineChart,
    isIntraday,
    isUsSession,
    settings.lineShowVwap,
    settings.showHighLowMark,
    settings.yAxisPosition,
    lineBaseline?.price,
    lineBaseline?.label,
    effectivePrecision,
    resolvedTheme,
    dataRev,
  ]);

  const hasOverlayVolume = hasVisibleOverlayVolume(
    slot.indicators,
    settings.volumeDisplayMode,
  );

  // Apply axis position, right offset, and timezone dynamically
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    applyChartViewportSettings(
      chart,
      settings,
      slot.yAxisMode ?? 'normal',
      singleDayLineMode ? LINE_SINGLE_DAY_RIGHT_OFFSET_PX : undefined,
      hasOverlayVolume,
    );
    syncSubPaneRects();
    requestAnimationFrame(() => syncSubPaneRects());
  }, [
    settings.yAxisPosition,
    settings.rightOffsetPx,
    settings.timezone,
    slot.yAxisMode,
    singleDayLineMode,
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
    if (singleDayLineModeRef.current) {
      const count = chart.getDataList().length;
      if (count > 0) {
        fitSingleDayLineChartViewport(chart, count, lineEndInsetRef.current, lineMinBarSpaceRef.current);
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
      .then((saved) => {
        if (saved) showToast(`图表截图已保存：${fileName}`, 'success');
      })
      .catch((err) => {
        showToast(err instanceof Error ? err.message : '截图保存失败', 'error');
      });
  }, [screenshotCommand, slot.slotId, showToast]);

  // Sync symbol, precision, timeframe, session filter, single-day mode, day offset, or forced reload
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const instChanged = prevInstIdRef.current !== slot.instrument.id;
    const precChanged = prevPrecRef.current !== effectivePrecision;
    const tfChanged = prevTfRef.current !== slot.timeframe;
    const filterChanged = prevSessionFilterRef.current !== effectiveSessionFilter;
    const singleDayChanged = prevSingleDayModeRef.current !== singleDayLineMode;
    const dayOffsetChanged = prevLineDayOffsetRef.current !== lineDayOffset;
    const reloadTriggered = prevReloadNonceRef.current !== reloadNonce;
    // Line and candle views keep separate drawings, so a chart-type switch reloads them.
    const lineModeChanged = prevIsLineChartRef.current !== isLineChart;
    prevIsLineChartRef.current = isLineChart;
    prevInstIdRef.current = slot.instrument.id;
    prevPrecRef.current = effectivePrecision;
    prevTfRef.current = slot.timeframe;
    prevSessionFilterRef.current = effectiveSessionFilter;
    prevSingleDayModeRef.current = singleDayLineMode;
    prevLineDayOffsetRef.current = lineDayOffset;
    prevReloadNonceRef.current = reloadNonce;

    if (
      !instChanged &&
      !precChanged &&
      !tfChanged &&
      !filterChanged &&
      !singleDayChanged &&
      !dayOffsetChanged &&
      !reloadTriggered &&
      !lineModeChanged
    ) {
      return;
    }

    if (
      (instChanged || tfChanged || filterChanged || singleDayChanged || lineModeChanged) &&
      (replayDataRef.current || replayUiRef.current)
    ) {
      replayDataRef.current = null;
      setReplay(null);
      setReplayHoverX(null);
      if (useAppStore.getState().replaySlotId === slot.slotId) setReplaySlotId(null);
    }

    if (instChanged || tfChanged || filterChanged || singleDayChanged) {
      if (instChanged || tfChanged || singleDayChanged) {
        rawLineBarsCacheRef.current = null;
      }
      if (singleDayChanged && !singleDayLineMode) {
        restoreCandleBarSpace(chart);
      }
      if (lineDayOffsetRef.current !== 0) {
        lineDayOffsetRef.current = 0;
        prevLineDayOffsetRef.current = 0;
        setLineDayOffset(0);
      }
      setSelectedOverlayId(null);
      setEditingOverlayId(null);
      setHoverTooltip(null);
      setEmptySessionNotice(null);
      if (instChanged) {
        resetChartYAxisAutoScale(chart);
        syncYAxisAutoState();
      }
    } else if (reloadTriggered) {
      rawLineBarsCacheRef.current = null;
    }

    if (instChanged || precChanged) {
      chart.setSymbol({
        ticker: slot.instrument.symbol,
        market: slot.instrument.market,
        exchange: slot.instrument.exchange ?? '',
        pricePrecision: effectivePrecision,
        volumePrecision: slot.instrument.volumePrecision ?? 0,
      });
    }
    if (tfChanged) {
      chart.setPeriod(timeframeToPeriod(slot.timeframe));
    }
    if (
      !instChanged &&
      !tfChanged &&
      (filterChanged || singleDayChanged || dayOffsetChanged || reloadTriggered || lineModeChanged)
    ) {
      chart.resetData();
    }
  }, [
    slot.instrument.id,
    slot.instrument.symbol,
    slot.instrument.volumePrecision,
    effectivePrecision,
    slot.timeframe,
    effectiveSessionFilter,
    singleDayLineMode,
    lineDayOffset,
    reloadNonce,
    isLineChart,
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

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    syncIndicatorsOnChart(
      chart,
      slot.indicators,
      scripts,
      hostRef.current?.clientHeight,
      {
        volumeDisplayMode: settings.volumeDisplayMode,
        resolvedTheme,
        colorScheme: settings.colorScheme,
      },
    );
    syncSubPaneRects();
    requestAnimationFrame(() => syncSubPaneRects());
  }, [
    slot.indicators,
    scripts,
    scriptRevision,
    settings.volumeDisplayMode,
    resolvedTheme,
    settings.colorScheme,
  ]);

  useEffect(() => {
    syncSubPaneRects();
  }, [dataRev]);

  // The line chart picks sessions with its own tabs instead of tinted bands.
  const shouldShowSessionBg =
    isUsIntraday &&
    !isLineChart &&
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
      saveDrawingsForKey(getDrawingKey(slotRef.current), []);
      setSelectedOverlayId(null);
      setEditingOverlayId(null);
    } else if (drawingCommand.action === 'cancelTool') {
      removeInProgressDrawings(chart);
    }
  }, [drawingCommand, slot.slotId]);

  // Undo / redo replaced the saved drawings for a key: redraw them if it is ours.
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
    const key = getDrawingKey(slotRef.current);
    if (drawingRestoreCommand.key !== key) return;
    restoreChartDrawings(
      chart,
      useAppStore.getState().drawings[key] ?? [],
      stableDrawingCallbacks,
      { lock: drawingsLockedRef.current, visible: drawingsVisibleRef.current },
    );
    setSelectedOverlayId(null);
    setEditingOverlayId(null);
    setDrawingUiRev((n) => n + 1);
    // Restoring also removed any drawing in progress; start the tool again.
    if (useAppStore.getState().activeDrawingTool) setDrawRestartSeq((n) => n + 1);
  }, [drawingRestoreCommand]);

  // ---- Bar replay ----
  const exitReplay = () => {
    const wasServing = replayDataRef.current !== null;
    replayDataRef.current = null;
    setReplay(null);
    setReplayHoverX(null);
    if (wasServing) chartRef.current?.resetData();
  };

  const startReplayAt = (index: number) => {
    const chart = chartRef.current;
    if (!chart) return;
    const bars = replayDataRef.current?.bars ?? chart.getDataList().slice();
    if (bars.length < 2) return;
    if (index >= bars.length - 1) {
      showToast('请选择更早的 K 线', 'info');
      return;
    }
    const start = Math.max(0, index);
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
    syncLastBarHud(chart);
    setDataRev((n) => n + 1);
    const nextIndex = data.index;
    setReplay((cur) => (cur && cur.phase === 'run' ? { ...cur, index: nextIndex } : cur));
    return nextIndex < data.bars.length - 1;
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

  // Shift+→ steps one bar while replaying on the active pane.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowRight' || !e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!isActiveRef.current || replayUiRef.current?.phase !== 'run') return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      e.preventDefault();
      stepReplay();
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

  const barPct =
    hudBar && hudBar.prevClose > 0
      ? ((hudBar.close - hudBar.prevClose) / hudBar.prevClose) * 100
      : 0;
  const barColor = !hudBar
    ? 'var(--text-secondary)'
    : hudBar.close >= hudBar.open
      ? 'var(--up-color)'
      : 'var(--down-color)';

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
    persistCurrentDrawings();
    setDrawingUiRev((n) => n + 1);
  };

  const handleToggleOverlayLock = () => {
    const chart = chartRef.current;
    if (!chart || !selectedSnapshot) return;
    updateChartDrawing(chart, selectedSnapshot.id, {
      lock: !selectedSnapshot.lock,
    });
    setDrawingUiRev((n) => n + 1);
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

  const hostW = hostRef.current?.clientWidth ?? 600;
  const hostH = hostRef.current?.clientHeight ?? 400;
  const tooltipCardWidth = 188;
  const tooltipTurnover = hoverTooltip
    ? formatTurnoverCompact(hoverTooltip.bar.turnover)
    : null;
  const tooltipCardHeight = tooltipTurnover ? 228 : 206;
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
    if (s === 'post') {
      const dataList = chartRef.current?.getDataList() ?? [];
      if (
        dataList.length > 0 &&
        isCloseStampedRthOnlySeries(dataList.map((b) => b.timestamp))
      ) {
        return null;
      }
    }
    return s;
  };
  const hudSession = hudBar && !isLineChart ? resolveBarSession(hudBar.timestamp) : null;
  const hudVwap =
    chartRef.current &&
    isLineChart &&
    isIntraday &&
    settings.lineShowVwap !== false &&
    hudBar
      ? getLineChartVwapAtIndex(chartRef.current, hudBar.dataIndex)
      : null;
  const hudRefPrice =
    isLineChart && lineBaseline ? lineBaseline.price : (hudBar?.prevClose ?? 0);
  const hudDiff = hudBar ? hudBar.close - hudRefPrice : 0;
  const hudDiffPct = hudRefPrice > 0 ? (hudDiff / hudRefPrice) * 100 : 0;
  const lineBarColor = !hudBar
    ? 'var(--text-secondary)'
    : hudDiff > 0
      ? 'var(--up-color)'
      : hudDiff < 0
        ? 'var(--down-color)'
        : 'var(--text-primary)';

  const overlayIndicators: IndicatorInstance[] = [];
  const subIndicators: IndicatorInstance[] = [];
  for (const ind of slot.indicators) {
    if (getEffectiveIndicatorPaneType(ind, settings.volumeDisplayMode) === 'overlay') {
      overlayIndicators.push(ind);
    } else {
      subIndicators.push(ind);
    }
  }

  const getIndicatorMetaView = (ind: IndicatorInstance, isOverlayVol: boolean) => {
    const builtinMeta =
      ind.kind === 'builtin'
        ? BUILTIN_INDICATORS.find((b) => b.name === ind.name)
        : undefined;
    const paramVals = builtinMeta
      ? resolveBuiltinCalcParams(builtinMeta, ind)
      : Object.values(ind.params);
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
        onClick={(e) => {
          e.stopPropagation();
          setEditingIndicator({ slotId: slot.slotId, instanceId: ind.instanceId });
        }}
      >
        <SlidersIcon />
      </button>
      {ind.kind === 'custom' && ind.scriptId && (
        <button
          className="ind-chip-action"
          onClick={(e) => {
            e.stopPropagation();
            setActiveScriptId(ind.scriptId!);
            setEditorOpen(true);
          }}
          data-tip="编辑代码"
        >
          <CodeIcon />
        </button>
      )}
      <button
        className="ind-chip-action del"
        onClick={(e) => {
          e.stopPropagation();
          removeIndicator(slot.slotId, ind.instanceId);
        }}
      >
        <RemoveIcon />
      </button>
    </>
  );

  return (
    <div
      className={`chart-pane ${isActive && showActiveRing ? 'active-multi' : ''} ${
        replay?.phase === 'select' ? 'replay-selecting' : ''
      }`}
      onMouseDown={() => setActiveSlot(slot.slotId)}
    >
      <div
        className="chart-canvas-host"
        ref={hostRef}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          pointerPosRef.current = {
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
          };
          if (replay?.phase === 'select') {
            setReplayHoverX(e.clientX - rect.left);
          }
          if (isPointerDownRef.current) {
            syncYAxisAutoState();
          }
        }}
        onMouseDown={(e) => {
          isPointerDownRef.current = true;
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
        onMouseLeave={() => {
          isPointerDownRef.current = false;
          setHoverTooltip(null);
          setReplayHoverX(null);
          if (chartRef.current) {
            syncLastBarHud(chartRef.current);
          }
        }}
      >
        {selectedSnapshot && !editingSnapshot && (
          <DrawingFloatingBar
            snapshot={selectedSnapshot}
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
              const c = chart.convertToPixel(
                { value: a.price },
                { paneId: 'candle_pane', absolute: true },
              );
              const y = (Array.isArray(c) ? c[0] : c)?.y;
              if (typeof y !== 'number' || y < pane.top || y > pane.top + pane.height) {
                return null;
              }
              return (
                <div
                  key={a.id}
                  className={`chart-alert-line ${settings.yAxisPosition === 'left' ? 'axis-left' : ''}`}
                  style={{ top: Math.round(y), left: pane.left, width: pane.width }}
                >
                  <span className="chart-alert-tag mono">
                    警报 {a.price.toFixed(effectivePrecision)}
                  </span>
                </div>
              );
            });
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
              <span className="replay-bar-label">选择回放起点</span>
            ) : (
              <>
                <button
                  type="button"
                  className="dfb-btn"
                  aria-label={replay.playing ? '暂停' : '播放'}
                  disabled={replay.index >= replay.total - 1}
                  onClick={() =>
                    setReplay({ ...replay, playing: !replay.playing })
                  }
                >
                  {replay.playing ? <Pause size={14} /> : <Play size={14} />}
                </button>
                <button
                  type="button"
                  className="dfb-btn"
                  aria-label="下一根"
                  data-tip="下一根 (Shift+→)"
                  disabled={replay.index >= replay.total - 1}
                  onClick={() => stepReplay()}
                >
                  <SkipForward size={14} />
                </button>
                <select
                  className="replay-speed mono"
                  value={replaySpeed}
                  onChange={(e) => setReplaySpeed(Number(e.target.value))}
                  aria-label="回放速度"
                >
                  {REPLAY_SPEEDS.map((sp) => (
                    <option key={sp} value={sp}>
                      {sp}x
                    </option>
                  ))}
                </select>
                <span className="replay-bar-progress mono">
                  {replay.index + 1}/{replay.total}
                </span>
                <div className="dfb-sep" />
                <button
                  type="button"
                  className="dfb-btn"
                  onClick={() => setReplay({ phase: 'select' })}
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

        {/* Bottom-right chart viewport actions: Auto price-scale + Scroll to latest */}
        <div
          className="chart-bottom-right-actions"
          style={{ right: settings.yAxisPosition === 'left' ? 16 : 78 }}
        >
          {!yAxisAuto && (
            <button
              type="button"
              className="chart-auto-scale-btn"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                handleResetYAxisAuto();
              }}
            >
              自动适配
            </button>
          )}
          <button
            type="button"
            className="chart-scroll-latest"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              chartRef.current?.scrollToRealTime(180);
            }}
            data-tip="回到最新 K 线"
          >
            <ArrowRightToLine size={13} />
          </button>
        </div>

        <div ref={axisHighTagRef} className="axis-extreme-tag" aria-hidden="true" />
        <div ref={axisLowTagRef} className="axis-extreme-tag" aria-hidden="true" />

        {/* Floating Chart HUD */}
        <div className="chart-hud">
          <div className="hud-top-row">
            <strong style={{ fontSize: 12.5, color: 'var(--text-primary)' }}>
              {slot.instrument.name}
            </strong>
            <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              {slot.instrument.symbol} · {formatTimeframeLabel(slot.timeframe)}
            </span>
            <FeedStatusDot instrument={slot.instrument} />

            {hudBar && (
              <div className="hud-ohlc mono">
                <span style={{ color: 'var(--text-muted)' }}>
                  {formatCandleTimestamp(hudBar.timestamp, slot.timeframe, settings.timezone)}
                </span>
                {hudSession && (
                  <span className={`hud-session-badge ${hudSession}`}>
                    {US_SESSION_LABELS[hudSession]}
                  </span>
                )}
                {isLineChart ? (
                  <>
                    <span>
                      价{' '}
                      <span style={{ color: lineBarColor, fontWeight: 600 }}>
                        {hudBar.close.toFixed(effectivePrecision)}
                      </span>
                    </span>
                    <span style={{ color: lineBarColor, fontWeight: 600 }}>
                      {hudDiff >= 0 ? '+' : ''}
                      {hudDiff.toFixed(effectivePrecision)} ({hudDiffPct >= 0 ? '+' : ''}
                      {hudDiffPct.toFixed(2)}%)
                    </span>
                    {hudVwap !== null && (
                      <span style={{ color: '#e5a93b' }}>
                        均 {hudVwap.toFixed(effectivePrecision)}
                      </span>
                    )}
                    <span style={{ color: 'var(--text-muted)' }}>
                      量 {formatVolumeCompact(hudBar.volume)}
                    </span>
                  </>
                ) : (
                  <>
                    <span>
                      开 <span style={{ color: barColor }}>{hudBar.open.toFixed(effectivePrecision)}</span>
                    </span>
                    <span>
                      高 <span style={{ color: barColor }}>{hudBar.high.toFixed(effectivePrecision)}</span>
                    </span>
                    <span>
                      低 <span style={{ color: barColor }}>{hudBar.low.toFixed(effectivePrecision)}</span>
                    </span>
                    <span>
                      收 <span style={{ color: barColor }}>{hudBar.close.toFixed(effectivePrecision)}</span>
                    </span>
                    <span style={{ color: barColor, fontWeight: 600 }}>
                      {barPct >= 0 ? '+' : ''}
                      {barPct.toFixed(2)}%
                    </span>
                    <span style={{ color: 'var(--text-muted)' }}>
                      量 {formatVolumeCompact(hudBar.volume)}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>

          {isLineChart && (
            <div
              className="line-session-bar"
              onMouseDown={(e) => e.stopPropagation()}
            >
              {isUsSession && (
                <div className="line-session-tabs" role="tablist" aria-label="折线图美股时段">
                  {US_SESSION_FILTER_OPTIONS.map((opt) => {
                    const active = lineSessionFilter === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        className={`line-session-btn ${opt.value} ${active ? 'active' : ''}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSlotLineSessionFilter(slot.slotId, opt.value);
                        }}
                      >
                        <span className="line-session-dot" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {singleDayLineMode && lineDayInfo.dayKey && (
                <div className="line-day-nav" aria-label="切换交易日">
                  <button
                    type="button"
                    className="line-day-nav-btn"
                    disabled={lineDayInfo.dayOffset >= lineDayInfo.availableDays.length - 1}
                    onClick={(e) => {
                      e.stopPropagation();
                      setLineDayOffset(lineDayInfo.dayOffset + 1);
                    }}
                  >
                    <ChevronLeft size={12} />
                  </button>
                  <span
                    className="line-day-label mono"
                  >
                    {lineDayInfo.dayKey}
                  </span>
                  <button
                    type="button"
                    className="line-day-nav-btn"
                    disabled={lineDayInfo.dayOffset <= 0}
                    onClick={(e) => {
                      e.stopPropagation();
                      setLineDayOffset(Math.max(0, lineDayInfo.dayOffset - 1));
                    }}
                  >
                    <ChevronRight size={12} />
                  </button>
                </div>
              )}

              {isIntraday && (
                <button
                  type="button"
                  className={`line-vwap-btn ${settings.lineShowVwap !== false ? 'active' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    updateSettings({ lineShowVwap: settings.lineShowVwap === false });
                  }}
                >
                  <span className="line-vwap-swatch" />
                  <span>均价线</span>
                </button>
              )}
            </div>
          )}

          {overlayIndicators.length > 0 && (
            <button
              className="hud-ind-toggle"
              onClick={(e) => {
                e.stopPropagation();
                updateUiState({ indicatorsCollapsed: !indicatorsCollapsed });
              }}
            >
              {indicatorsCollapsed ? <ChevronRightSmallIcon /> : <ChevronDownSmallIcon />}
              <span>指标 {overlayIndicators.length}</span>
            </button>
          )}

          {!indicatorsCollapsed && overlayIndicators.length > 0 && (
            <div className="hud-ind-list">
              {overlayIndicators.map((ind) => {
                const isOverlayVol = isOverlayVolumeIndicator(
                  ind,
                  settings.volumeDisplayMode,
                );
                const { paramVals, dotStyles } = getIndicatorMetaView(ind, isOverlayVol);

                return (
                  <div
                    key={ind.instanceId}
                    className={`hud-ind-row ${!ind.visible ? 'hidden-ind' : ''}`}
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
                        <span className="mono" style={{ color: barColor, fontSize: 11 }}>
                          {formatVolumeCompact(hudBar.volume)}
                        </span>
                      )
                    ) : (
                      paramVals.length > 0 && (
                        <span className="mono" style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                          {paramVals.join(', ')}
                        </span>
                      )
                    )}

                    <div className="hud-ind-actions">
                      {renderIndicatorActionButtons(ind, true)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Sub-pane floating header bars (anchored directly to each sub-pane) */}
        {subIndicators.map((ind) => {
          const rect = subPaneRects[ind.instanceId];
          if (!rect) return null;
          const isCollapsed = Boolean(ind.paneCollapsed);
          const { paramVals, dotStyles } = getIndicatorMetaView(ind, false);

          if (isCollapsed) {
            return (
              <div
                key={ind.instanceId}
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
                  toggleIndicatorPaneCollapsed(slot.slotId, ind.instanceId);
                }}
              >
                <button
                  type="button"
                  className="sub-pane-collapse-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleIndicatorPaneCollapsed(slot.slotId, ind.instanceId);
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
                  <span className="mono" style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                    {paramVals.join(', ')}
                  </span>
                )}
                <div className="sub-pane-actions">
                  {renderIndicatorActionButtons(ind, false)}
                </div>
              </div>
            );
          }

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
              className="sub-pane-hud"
              style={{
                top: rect.top + 4,
                left: rect.left + 8,
                maxWidth: Math.max(120, rect.width - 16),
              }}
            >
              <div
                className={`sub-pane-chip ${!ind.visible ? 'hidden-ind' : ''}`}
                onMouseDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  setEditingIndicator({ slotId: slot.slotId, instanceId: ind.instanceId });
                }}
              >
                <button
                  type="button"
                  className="sub-pane-collapse-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleIndicatorPaneCollapsed(slot.slotId, ind.instanceId);
                  }}
                >
                  <ChevronDownSmallIcon />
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
                <span style={{ flexShrink: 0 }}>{ind.title}</span>
                {paramVals.length > 0 && (
                  <span
                    className="mono"
                    style={{ color: 'var(--text-muted)', fontSize: 11, flexShrink: 0 }}
                  >
                    {paramVals.join(', ')}
                  </span>
                )}
                {legends.length > 0 && (
                  <span className="sub-pane-legends mono">
                    {legends.map((item, idx) => (
                      <span key={`${item.label}-${idx}`} className="sub-pane-legend-item">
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
              const hoverSession = isLineChart ? null : resolveBarSession(b.timestamp);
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

        {loading && (
          <div className="chart-status-banner">
            <RefreshCw size={12} className="spin" />
            <span>加载 {slot.instrument.symbol} 中...</span>
          </div>
        )}
        {!loading && errorMsg && (
          <div
            className="chart-status-banner"
            style={{ borderColor: 'var(--danger)', color: 'var(--danger-text)' }}
          >
            <span>加载失败：{errorMsg}</span>
            <button
              className="tb-btn tb-btn-primary"
              style={{ height: 22, padding: '0 8px' }}
              onClick={() => setReloadNonce((n) => n + 1)}
            >
              重试
            </button>
          </div>
        )}
        {!loading && !errorMsg && emptySessionNotice && (
          <div className="chart-status-banner line-empty-banner">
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
                setSlotLineSessionFilter(slot.slotId, 'all');
                if (!isLineChart) {
                  updateSettings({ usRegularHoursOnly: false });
                }
              }}
            >
              切回全天
            </button>
            <button
              type="button"
              className="tb-btn tb-btn-soft"
              style={{ height: 22, padding: '0 8px' }}
              onClick={() => {
                setSlotLineSessionFilter(slot.slotId, 'regular');
              }}
            >
              查看盘中
            </button>
          </div>
        )}
      </div>

      {editingSnapshot && (
        <DrawingSettingsModal
          snapshot={editingSnapshot}
          precision={effectivePrecision}
          bars={chartRef.current?.getDataList() ?? []}
          onPreview={handlePreviewModal}
          onConfirm={handleConfirmModal}
          onCancel={handleCancelModal}
          onSaveFibTemplate={() => showToast('已保存为斐波那契默认模板', 'success')}
        />
      )}
    </div>
  );
};
