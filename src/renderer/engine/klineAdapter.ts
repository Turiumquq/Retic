import {
  getSupportedIndicators,
  registerIndicator,
  registerYAxis,
  type AxisCreateRangeCallback,
  type AxisRange,
  type AxisTick,
  type Chart,
  type DeepPartial,
  type Indicator,
  type IndicatorFigure,
  type KLineData,
  type Overlay,
  type OverlayMode,
  type OverlayStyle,
  type PaneOptions,
  type Period,
  type Point,
  type Styles,
} from 'klinecharts';
import {
  COLLAPSED_SUB_PANE_HEIGHT,
  isIndicatorVisibleOnTimeframe,
  isOverlayVolumeIndicator,
  MIN_SUB_PANE_HEIGHT,
  resolveAppliedSubPaneHeights,
  sanitizePaneHeight,
} from '../../shared/indicatorLayoutUtils.js';
import { listSubPaneHosts, resolveSubPaneHostId } from '../../shared/indicatorArrange.js';
import { formatVolumeCompact } from '../utils/chartFormat.js';
import { parseCssColor, type ThemeLabChartOverrides } from '../utils/themeLab.js';
import { TRANSIENT_DRAWING_NAMES } from '../utils/drawingKeys.js';
import {
  AREA_AXIS_EDGE_PX,
  areaAxisBandFromRange,
  areaAxisLineValues,
  computeAreaAxisBand,
  computePercentageAxisRange,
  formatPercentageAxisText,
  isChartYAxisAutoScale,
  resetChartYAxisAutoScale,
  resolvePercentageAxisBasePrice,
  refreshPercentageAxisBase,
  type PercentageAxisHostLike,
} from './chartAxisUtils.js';
import {
  createOverlayRightClickHandler,
  DRAWING_TOOL_META,
  loadFibDefaults,
  loadPositionDefaults,
  normalizeDrawingConfig,
  type DrawingConfig,
  type SelectedDrawingSnapshot,
} from './drawingConfig.js';
import { registerAllCustomOverlays } from './overlays/index.js';
import { APP_FONT_STACK } from '../../shared/defaults.js';
import {
  classifyUsSeriesSessions,
  computeIntradayVwapSeries,
  getAreaTradingDayKey,
  US_SESSION_LABELS,
  type IntradaySessionTimeline,
  type UsTradingSession,
} from '../../shared/sessionUtils.js';
import { parseTimeframe, countBarsInRecentMonths } from '../../shared/timeframeUtils.js';
import type {
  AppSettings,
  Candle,
  CandleChartType,
  ColorScheme,
  CompanyFundamentals,
  CustomScript,
  IndicatorInstance,
  IndicatorLineStyleConfig,
  Instrument,
  SavedDrawing,
  Timeframe,
  VolumeDisplayMode,
  YAxisScaleMode,
} from '../../shared/types.js';
import { isCandleStyle } from '../../shared/types.js';
import {
  BUILTIN_INDICATORS,
  resolveBuiltinCalcParams,
  resolveIndicatorLineStyles,
} from './builtins.js';
import {
  computeFundamentalSeries,
  formatFundamentalAxisValue,
  formatFundamentalLegendValue,
  getFundamentalMeta,
  resolveFundamentalDisplayStyle,
  resolveFundamentalPeriodMode,
  type FundamentalDisplayStyle,
  type FundamentalIndicatorMeta,
  type FundamentalPeriodMode,
  type FundamentalSeriesResult,
} from './fundamentalIndicators.js';
import {
  detectScriptLanguage,
  executeScript,
  executeScriptAsync,
  type CompiledPlotResult,
  type ScriptRunResponse,
  type ScriptSymbolInfo,
} from './scriptEngine.js';
import { disposePineSession, type PineChartColors } from './pine/adapter.js';
import { createCalcQueue } from './pine/calcQueue.js';
import {
  drawBarColors,
  drawBgColors,
  drawPineBoxes,
  drawPineLabels,
  drawPineLinefills,
  drawPineLines,
  drawPinePolylines,
  drawPineTables,
  drawPlotCandles,
  drawRichMarkerShape,
  resolveColorWithAlpha,
  trimCompiledPlotResult,
} from './pine/renderer.js';
import { computeDefaultPositionPoints, constrainPositionPoints } from './overlays/overlayMath.js';

interface CustomRuntimeEntry {
  resolvedTheme: 'dark' | 'light';
  script: CustomScript;
  params: Record<string, number | string | boolean>;
  lineStyles?: IndicatorLineStyleConfig[];
  paneType: 'overlay' | 'sub';
  version: number;
  calcSeq: number;
  timeframe?: Timeframe;
  instrument?: Instrument;
  lastResponse?: ScriptRunResponse;
  compiled?: CompiledPlotResult;
  getSymbol?: () => Partial<ScriptSymbolInfo> | undefined;
  /** Has the chart calculate the script again. */
  recalc: () => void;
}

const customRuntimeMap = new Map<string, CustomRuntimeEntry>();

type CustomRows = Array<Record<string, number | null>>;

/** Script runs per chart indicator. Built-in indicators are cheap and always calculated. */
const scriptCalcQueue = createCalcQueue<CustomRows>({ maxShare: 0.05, maxGapMs: 15_000, lightMs: 10 });

const isPageVisible = () => document.visibilityState !== 'hidden';
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (isPageVisible()) scriptCalcQueue.resume();
  });
}

/** The chart's background and main text color (#rrggbb), including the user's own color settings. */
function readChartColors(resolvedTheme: 'dark' | 'light'): PineChartColors {
  const css = getComputedStyle(document.documentElement);
  const read = (name: string) => css.getPropertyValue(name).trim();
  const isDark = resolvedTheme === 'dark';
  const bg = read('--chart-bg') || read('--bg-surface') || (isDark ? '#141415' : '#ffffff');
  const fg = read('--text-primary') || (isDark ? '#ececed' : '#141518');
  return { bg: parseCssColor(bg).hex, fg: parseCssColor(fg).hex };
}

function dropCustomRuntime(runtimeKey: string): void {
  customRuntimeMap.delete(runtimeKey);
  scriptCalcQueue.drop(runtimeKey);
  disposePineSession(runtimeKey);
}

const FUNDAMENTAL_SUB_INDICATOR_NAME = 'ANTITRADE_FUNDAMENTAL_SUB';

export interface FundamentalFeedState {
  data?: CompanyFundamentals;
  loading?: boolean;
  unsupportedReason?: string;
  error?: string;
}

interface FundamentalRuntimeEntry {
  metricName: string;
  meta: FundamentalIndicatorMeta;
  periodMode: FundamentalPeriodMode;
  displayStyle: FundamentalDisplayStyle;
  color: string;
  lineWidth: number;
  lineStyle: 'solid' | 'dashed';
  resolvedTheme: 'dark' | 'light';
  colorScheme: ColorScheme;
  unitMode: 'cn' | 'intl';
  fundamentalsEntry?: FundamentalFeedState;
  computed?: FundamentalSeriesResult;
  version: number;
}

const fundamentalRuntimeMap = new Map<string, FundamentalRuntimeEntry>();

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.trim().replace('#', '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return hex;
}

export function timeframeToPeriod(tf: Timeframe): Period {
  const parsed = parseTimeframe(tf);
  if (!parsed) return { type: 'day', span: 1 };
  switch (parsed.unit) {
    case 'm':
      return { type: 'minute', span: parsed.span };
    case 'h':
      return { type: 'hour', span: parsed.span };
    case 'd':
      return { type: 'day', span: parsed.span };
    case 'w':
      return { type: 'week', span: parsed.span };
    case 'M':
      return { type: 'month', span: parsed.span };
  }
}

/** Axis price / time labels: secondary text, dark enough to read at 11px. */
export const DEFAULT_TICK_TEXT_COLOR = { dark: '#989898', light: '#505050' } as const;

export function getMarketUpDownColors(
  scheme: ColorScheme,
  isDark: boolean,
): { upColor: string; downColor: string } {
  if (scheme === 'intl') {
    return isDark
      ? { upColor: '#12b886', downColor: '#f23645' }
      : { upColor: '#00a86b', downColor: '#f23645' };
  }
  if (scheme === 'colorblind') {
    return isDark
      ? { upColor: '#3b82f6', downColor: '#f97316' }
      : { upColor: '#2563eb', downColor: '#ea580c' };
  }
  return isDark
    ? { upColor: '#f23645', downColor: '#12b886' }
    : { upColor: '#f23645', downColor: '#00a86b' };
}


export function buildChartStyles(
  settings: AppSettings,
  resolvedTheme: 'dark' | 'light',
  chartType: CandleChartType,
  /** The bar countdown is showing under the last price: draw both as one tag. */
  countdownShown = false,
  overrides?: ThemeLabChartOverrides,
  areaOptions?: { trend?: 'up' | 'down' | 'neutral'; live?: boolean },
): DeepPartial<Styles> {
  const isDark = resolvedTheme === 'dark';
  const baseMarket = getMarketUpDownColors(settings.colorScheme, isDark);
  const upColor = overrides?.upColor ?? baseMarket.upColor;
  const downColor = overrides?.downColor ?? baseMarket.downColor;
  const upBorderColor = overrides?.upBorderColor ?? upColor;
  const downBorderColor = overrides?.downBorderColor ?? downColor;
  const upWickColor = overrides?.upWickColor ?? upColor;
  const downWickColor = overrides?.downWickColor ?? downColor;
  // K-line parts switched off in Settings. bar.upColor / downColor stay the real
  // colors (measure tools and volume read them), so a hidden body is drawn as a
  // hollow candle and a hidden border takes the body color.
  const HIDDEN = 'rgba(0, 0, 0, 0)';
  // Only K-line kinds have these parts; OHLC bars / line / area ignore them.
  const partsApply = isCandleStyle(chartType);
  const showBody = !partsApply || settings.candleShowBody !== false;
  const showBorder = !partsApply || settings.candleShowBorder !== false;
  const showWick = !partsApply || settings.candleShowWick !== false;
  const borderOf = (border: string, body: string) =>
    showBorder ? border : showBody ? body : HIDDEN;
  const accentHex = isDark ? '#d4d4d8' : '#18181b';
  const monoFont = overrides?.fontFamily ?? APP_FONT_STACK.num;
  const sansFont = overrides?.fontFamily ?? APP_FONT_STACK.sans;
  const axisFontSize = overrides?.axisTextSize ?? 11;

  const gridColor =
    overrides?.gridColor ??
    (isDark ? 'rgba(255, 255, 255, 0.045)' : 'rgba(23, 24, 26, 0.06)');
  const sharedAxisLineColor =
    overrides?.axisLineColor ?? (isDark ? 'rgba(255, 255, 255, 0.08)' : '#e1e2e3');
  const sharedTickLineColor = isDark ? 'rgba(255, 255, 255, 0.09)' : '#d4d4d4';
  const sharedTickTextColor =
    overrides?.tickTextColor ?? DEFAULT_TICK_TEXT_COLOR[isDark ? 'dark' : 'light'];

  const yAxisLineColor = overrides?.yAxisLineColor ?? sharedAxisLineColor;
  const yAxisTickLineColor = overrides?.yAxisTickLineColor ?? sharedTickLineColor;
  const yAxisTickTextColor = overrides?.yAxisTickTextColor ?? sharedTickTextColor;
  const yAxisFont = overrides?.yAxisFont ?? monoFont;
  const yAxisSize = overrides?.yAxisSize ?? axisFontSize;
  const yAxisWeight = overrides?.yAxisWeight ?? 'normal';

  const xAxisLineColor = overrides?.xAxisLineColor ?? sharedAxisLineColor;
  const xAxisTickLineColor = overrides?.xAxisTickLineColor ?? sharedTickLineColor;
  const xAxisTickTextColor = overrides?.xAxisTickTextColor ?? sharedTickTextColor;
  const xAxisFont = overrides?.xAxisFont ?? monoFont;
  const xAxisSize = overrides?.xAxisSize ?? axisFontSize;
  const xAxisWeight = overrides?.xAxisWeight ?? 'normal';

  const separatorColor = overrides?.separatorColor ?? sharedAxisLineColor;
  const noChangeColor = overrides?.noChangeColor ?? (isDark ? '#68686d' : '#909193');

  const crosshairLineColor =
    overrides?.crosshairLineColor ?? (isDark ? '#535353' : '#a2a2a2');
  const defaultCrosshairBg =
    overrides?.crosshairTextBg ??
    (isDark ? '#2c2c30' : '#18181b');
  const defaultCrosshairColor = overrides?.crosshairTextColor ?? '#ffffff';
  const crosshairPriceBg = overrides?.crosshairPriceBg ?? defaultCrosshairBg;
  const crosshairPriceColor = overrides?.crosshairPriceColor ?? defaultCrosshairColor;
  const crosshairPriceFont = overrides?.crosshairPriceFont ?? yAxisFont;
  const crosshairPriceSize = overrides?.crosshairPriceSize ?? yAxisSize;
  const crosshairPriceWeight = overrides?.crosshairPriceWeight ?? 'normal';

  const crosshairTimeBg =
    overrides?.crosshairTimeBg ??
    overrides?.crosshairTextBg ??
    (isDark ? '#52525b' : '#8e8e93');
  const crosshairTimeColor =
    overrides?.crosshairTimeColor ??
    overrides?.crosshairTextColor ??
    '#ffffff';
  const crosshairTimeFont = overrides?.crosshairTimeFont ?? xAxisFont;
  const crosshairTimeSize = overrides?.crosshairTimeSize ?? 12.5;
  const crosshairTimeWeight = overrides?.crosshairTimeWeight ?? 'normal';
  const overlayTagBg = overrides?.overlayTagBg ?? overrides?.crosshairTimeBg ?? defaultCrosshairBg;
  const overlayTagColor =
    overrides?.overlayTagColor ?? overrides?.crosshairTimeColor ?? defaultCrosshairColor;

  const lastLineColor =
    overrides?.lastLineMode === 'follow'
      ? null
      : (overrides?.lastLineColor ?? null);
  const lastTagBg =
    overrides?.lastTagMode === 'follow'
      ? null
      : (overrides?.lastTagBg ?? null);
  const lastTagTextColor = overrides?.lastTagTextColor ?? '#ffffff';
  const lastTagBorderColor = overrides?.lastTagBorderColor ?? 'transparent';
  const lastTagBorderSize = overrides?.lastTagBorderColor ? 1 : 0;
  const lastPriceFont = overrides?.lastPriceFont ?? yAxisFont;
  const lastPriceSize = overrides?.lastPriceSize ?? yAxisSize;
  const lastPriceWeight = overrides?.lastPriceWeight ?? '600';
  const lastTagRadius = overrides?.lastTagRadius ?? 3;
  const lastTagPadX = overrides?.lastTagPadX ?? 7;
  const lastTagPadY = overrides?.lastTagPadY ?? 2;

  const countdownBg =
    overrides?.countdownMode === 'custom' && overrides.countdownBg
      ? overrides.countdownBg
      : null;
  const countdownTextColor = overrides?.countdownTextColor ?? '#ffffff';
  const countdownBorderColor =
    overrides?.countdownMode === 'custom' && overrides.countdownBorderColor
      ? overrides.countdownBorderColor
      : 'transparent';
  const countdownBorderSize =
    overrides?.countdownMode === 'custom' && overrides.countdownBorderColor ? 1 : 0;
  const countdownFont = overrides?.countdownFont ?? lastPriceFont;
  const countdownSize = overrides?.countdownSize ?? lastPriceSize;
  const countdownWeight = overrides?.countdownWeight ?? 'normal';
  const countdownGap = Math.max(0, Math.min(8, overrides?.countdownGap ?? 0));
  const countdownRadius = overrides?.countdownRadius ?? lastTagRadius;
  const countdownPadY = overrides?.countdownPadY ?? 2;
  const countdownJoined = countdownShown && countdownGap === 0;

  const tooltipTitleColor = isDark ? '#9c9ca0' : '#5f6062';
  const tooltipLegendColor = isDark ? '#ececed' : '#141518';
  const overlayColor = settings.drawingColor || accentHex;
  const overlayLineWidth = settings.drawingLineWidth || 1.5;
  const isLine = chartType === 'line';
  const isArea = chartType === 'area';
  const lineChartColor = overrides?.lineColor ?? accentHex;
  const areaTrend = areaOptions?.trend ?? 'neutral';
  const areaColor =
    areaTrend === 'up'
      ? upColor
      : areaTrend === 'down'
        ? downColor
        : isDark
          ? '#4c8dff'
          : '#2563eb';
  const areaLive = areaOptions?.live !== false;

  return {
    grid: {
      show: settings.showGridHorizontal || settings.showGridVertical,
      horizontal: {
        show: settings.showGridHorizontal,
        size: 1,
        color: gridColor,
        style: settings.gridLineStyle,
        dashedValue: [3, 3],
      },
      vertical: {
        show: settings.showGridVertical,
        size: 1,
        color: gridColor,
        style: settings.gridLineStyle,
        dashedValue: [3, 3],
      },
    },
    candle: {
      // Any K-line style draws with the style chosen in Settings.
      type: isLine
        ? 'area'
        : isCandleStyle(chartType)
          ? showBody
            ? settings.candleStyle ?? chartType
            : 'candle_stroke'
          : chartType,
      bar: {
        compareRule: 'current_open',
        upColor,
        downColor,
        noChangeColor,
        upBorderColor: borderOf(upBorderColor, upColor),
        downBorderColor: borderOf(downBorderColor, downColor),
        noChangeBorderColor: borderOf(noChangeColor, noChangeColor),
        upWickColor: showWick ? upWickColor : HIDDEN,
        downWickColor: showWick ? downWickColor : HIDDEN,
        noChangeWickColor: showWick ? noChangeColor : HIDDEN,
      },
      // klinecharts has no plain line type: the line chart is an area with no fill.
      area: isLine
        ? {
            lineSize: 1.5,
            lineColor: lineChartColor,
            value: 'close',
            smooth: false,
            backgroundColor: 'rgba(0, 0, 0, 0)',
            point: { show: false },
          }
        : {
            lineSize: 1.8,
            lineColor: areaColor,
            value: 'close',
            smooth: false,
            backgroundColor: [
              { offset: 0, color: hexToRgba(areaColor, 0.01) },
              { offset: 1, color: hexToRgba(areaColor, isDark ? 0.14 : 0.11) },
            ],
            point: {
              show: areaLive,
              color: areaColor,
              radius: 3,
              rippleColor: hexToRgba(areaColor, isDark ? 0.3 : 0.24),
              rippleRadius: 7,
              animation: settings.animationsEnabled !== false,
              animationDuration: 1600,
            },
          },
      priceMark: {
        show: settings.showLastPriceLine,
        high: { show: false },
        low: { show: false },
        last: {
          show: settings.showLastPriceLine,
          upColor,
          downColor,
          noChangeColor,
          line: {
            show: settings.showLastPriceLine,
            style: 'dashed',
            dashedValue: [2, 3],
            size: 1,
            color: lastLineColor,
          },
          text: {
            show: settings.showLastPriceLine,
            size: lastPriceSize,
            family: lastPriceFont,
            weight: lastPriceWeight,
            paddingLeft: lastTagPadX,
            paddingRight: lastTagPadX,
            paddingTop: lastTagPadY,
            paddingBottom: countdownJoined ? Math.max(1, lastTagPadY - 0.5) : lastTagPadY,
            borderStyle: 'solid',
            borderDashedValue: [],
            borderSize: lastTagBorderSize,
            borderColor: lastTagBorderColor,
            borderRadius: countdownJoined ? [lastTagRadius, lastTagRadius, 0, 0] : lastTagRadius,
            color: lastTagTextColor,
            backgroundColor: lastTagBg,
          },
          // Slot 0: optional transparent vertical gap spacer when countdownGap > 0.
          // Slot 1: bar countdown under the price tag while the market trades.
          extendTexts: [
            {
              show:
                settings.showLastPriceLine &&
                settings.showBarCountdown !== false &&
                countdownGap > 0,
              position: 'below_price',
              updateInterval: 0,
              style: 'fill',
              size: Math.max(1, countdownGap),
              family: countdownFont,
              weight: 'normal',
              color: 'transparent',
              backgroundColor: 'transparent',
              borderStyle: 'solid',
              borderDashedValue: [],
              borderSize: 0,
              borderColor: 'transparent',
              borderRadius: 0,
              paddingLeft: 0,
              paddingRight: 0,
              paddingTop: 0,
              paddingBottom: 0,
            },
            {
              show: settings.showLastPriceLine && settings.showBarCountdown !== false,
              position: 'below_price',
              updateInterval: 1000,
              style: 'fill',
              size: countdownSize,
              family: countdownFont,
              weight: countdownWeight,
              color: countdownTextColor,
              backgroundColor: countdownBg,
              borderStyle: 'solid',
              borderDashedValue: [],
              borderSize: countdownBorderSize,
              borderColor: countdownBorderColor,
              borderRadius: countdownJoined
                ? [0, 0, countdownRadius, countdownRadius]
                : countdownRadius,
              paddingLeft: lastTagPadX,
              paddingRight: lastTagPadX,
              paddingTop: countdownJoined ? Math.max(1, countdownPadY - 0.5) : countdownPadY,
              paddingBottom: countdownPadY,
            },
          ],
        },
      },
      tooltip: {
        showRule: 'none',
      },
    },
    indicator: {
      ohlc: {
        compareRule: 'current_open',
        upColor,
        downColor,
        noChangeColor,
      },
      bars: [
        {
          style: 'fill',
          borderStyle: 'solid',
          borderSize: 1,
          borderDashedValue: [2, 2],
          upColor: hexToRgba(upColor, isDark ? 0.65 : 0.72),
          downColor: hexToRgba(downColor, isDark ? 0.65 : 0.72),
          noChangeColor,
        },
      ],
      lines: [
        { style: 'solid', smooth: false, size: 1.4, dashedValue: [2, 2], color: isDark ? '#e0a629' : '#b45309' },
        { style: 'solid', smooth: false, size: 1.4, dashedValue: [2, 2], color: '#2962ff' },
        { style: 'solid', smooth: false, size: 1.4, dashedValue: [2, 2], color: '#a855f7' },
        { style: 'solid', smooth: false, size: 1.4, dashedValue: [2, 2], color: '#06b6d4' },
        { style: 'solid', smooth: false, size: 1.4, dashedValue: [2, 2], color: '#ec4899' },
      ],
      lastValueMark: {
        show: true,
        text: {
          show: true,
          style: 'fill',
          color: '#ffffff',
          size: yAxisSize,
          family: yAxisFont,
          weight: '600',
          borderStyle: 'solid',
          borderColor: 'transparent',
          borderSize: 0,
          borderDashedValue: [2, 2],
          paddingLeft: 6,
          paddingRight: 6,
          paddingTop: 2,
          paddingBottom: 2,
          borderRadius: 2,
        },
      },
      tooltip: {
        showRule: 'follow_cross',
        showType: 'standard',
        title: {
          show: true,
          showName: true,
          showParams: true,
          size: axisFontSize,
          family: monoFont,
          color: tooltipTitleColor,
        },
        legend: {
          size: axisFontSize,
          family: monoFont,
          color: tooltipLegendColor,
          defaultValue: '--',
        },
      },
    },
    xAxis: {
      show: true,
      axisLine: { show: true, color: xAxisLineColor, size: 1 },
      tickLine: { show: true, color: xAxisTickLineColor, size: 1, length: 3 },
      tickText: {
        show: true,
        color: xAxisTickTextColor,
        size: xAxisSize,
        family: xAxisFont,
        weight: xAxisWeight,
      },
    },
    yAxis: {
      show: true,
      axisLine: { show: true, color: yAxisLineColor, size: 1 },
      tickLine: { show: true, color: yAxisTickLineColor, size: 1, length: 3 },
      tickText: {
        show: true,
        color: yAxisTickTextColor,
        size: yAxisSize,
        family: yAxisFont,
        weight: yAxisWeight,
      },
    },
    separator: {
      size: 1,
      color: separatorColor,
      fill: true,
      activeBackgroundColor: hexToRgba(accentHex, 0.38),
    },
    crosshair: {
      show: true,
      horizontal: {
        show: true,
        line: {
          show: true,
          style: settings.crosshairStyle,
          dashedValue: [4, 3],
          size: 1,
          color: crosshairLineColor,
        },
        text: {
          show: true,
          style: 'fill',
          color: crosshairPriceColor,
          size: crosshairPriceSize,
          family: crosshairPriceFont,
          weight: crosshairPriceWeight,
          backgroundColor: crosshairPriceBg,
          borderSize: 0,
          borderColor: 'transparent',
          borderRadius: 4,
          paddingLeft: 5,
          paddingRight: 5,
          paddingTop: 2,
          paddingBottom: 2,
        },
      },
      vertical: {
        show: true,
        line: {
          show: true,
          style: settings.crosshairStyle,
          dashedValue: [4, 3],
          size: 1,
          color: crosshairLineColor,
        },
        text: {
          show: true,
          style: 'fill',
          color: crosshairTimeColor,
          size: crosshairTimeSize,
          family: crosshairTimeFont,
          weight: crosshairTimeWeight,
          backgroundColor: crosshairTimeBg,
          borderSize: 0,
          borderColor: 'transparent',
          borderRadius: 0,
          paddingLeft: 6,
          paddingRight: 6,
          paddingTop: 3,
          paddingBottom: 3,
        },
      },
    },
    overlay: {
      line: { color: overlayColor, size: overlayLineWidth },
      rect: {
        color: hexToRgba(overlayColor, 0.13),
        borderColor: overlayColor,
        borderSize: overlayLineWidth,
      },
      polygon: {
        color: hexToRgba(overlayColor, 0.13),
        borderColor: overlayColor,
        borderSize: overlayLineWidth,
      },
      circle: {
        color: hexToRgba(overlayColor, 0.13),
        borderColor: overlayColor,
        borderSize: overlayLineWidth,
      },
      text: {
        style: 'fill',
        color: overlayTagColor,
        backgroundColor: overlayTagBg,
        borderColor: 'transparent',
        borderSize: 0,
        borderRadius: 3,
        size: xAxisSize,
        family: xAxisFont,
        weight: '500',
        paddingLeft: 6,
        paddingRight: 6,
        paddingTop: 3,
        paddingBottom: 3,
      },
      // Anchor handles: hollow ring in the drawing colour; on hover it fills
      // and gains a soft halo.
      point: {
        color: isDark ? '#141415' : '#ffffff',
        borderColor: overlayColor,
        borderSize: 1.5,
        radius: 3.5,
        activeColor: overlayColor,
        activeBorderColor: hexToRgba(overlayColor, 0.28),
        activeBorderSize: 4,
        activeRadius: 4,
      },
    },
  };
}

const PERCENTAGE_BASELINE_MAP_SYMBOL = Symbol.for('antitrade.percentageYAxisBaselineMap');

function getPercentageYAxisBaselineMap(): Map<string, number> {
  const g = globalThis as unknown as Record<symbol, Map<string, number> | undefined>;
  let map = g[PERCENTAGE_BASELINE_MAP_SYMBOL];
  if (!map) {
    map = new Map<string, number>();
    g[PERCENTAGE_BASELINE_MAP_SYMBOL] = map;
  }
  return map;
}

const PERCENTAGE_Y_AXIS_CREATE_RANGE: AxisCreateRangeCallback = ({ chart, defaultRange }) => {
  const base = resolvePercentageAxisBasePrice(chart, getPercentageYAxisBaselineMap());
  if (base === null) return defaultRange;
  return computePercentageAxisRange(defaultRange, base);
};

let percentageYAxisRegistered = false;

/**
 * Override klinecharts' built-in `percentage` Y-axis so charts with an explicit
 * baseline (e.g. intraday area chart's previous close) display percentage change
 * relative to that baseline instead of the first visible bar's close.
 */
export function ensurePercentageYAxisRegistered(): void {
  if (percentageYAxisRegistered) return;
  percentageYAxisRegistered = true;
  registerYAxis({
    name: 'percentage',
    minSpan: () => Math.pow(10, -2),
    displayValueToText: formatPercentageAxisText,
    valueToRealValue: (value: number, { range }) =>
      range.range === 0
        ? range.realFrom
        : ((value - range.from) / range.range) * range.realRange + range.realFrom,
    realValueToValue: (value: number, { range }) =>
      range.realRange === 0
        ? range.from
        : ((value - range.realFrom) / range.realRange) * range.range + range.from,
    createRange: PERCENTAGE_Y_AXIS_CREATE_RANGE,
  });
}

/**
 * Ensure any live `percentage` Y-axis instance on `candle_pane` uses our
 * baseline-aware `createRange` and `displayValueToText` (klinecharts does NOT
 * recreate an axis in `overrideYAxis({ name: 'percentage' })` when its name is
 * already `'percentage'`, which otherwise leaves pre-existing/HMR axes stuck on
 * klinecharts' built-in first-visible-bar calculation).
 */
function upgradeLivePercentageYAxis(chart: Chart, forceRebuild: boolean): void {
  const axes = chart.getYAxes({ paneId: 'candle_pane' });
  let hasPercentage = false;
  let upgraded = false;
  for (const ax of axes) {
    if (ax.name !== 'percentage') continue;
    hasPercentage = true;
    const mutable = ax as unknown as {
      createRange?: AxisCreateRangeCallback;
      displayValueToText?: (value: number, precision: number) => string;
    };
    if (mutable.createRange !== PERCENTAGE_Y_AXIS_CREATE_RANGE) {
      mutable.createRange = PERCENTAGE_Y_AXIS_CREATE_RANGE;
      upgraded = true;
    }
    if (mutable.displayValueToText !== formatPercentageAxisText) {
      mutable.displayValueToText = formatPercentageAxisText;
      upgraded = true;
    }
  }
  if (hasPercentage && (forceRebuild || upgraded)) {
    chart.overrideYAxis({
      paneId: 'candle_pane',
      name: 'percentage',
      createRange: PERCENTAGE_Y_AXIS_CREATE_RANGE,
    });
  }
}

/**
 * Bind or clear a chart's percentage Y-axis baseline price (e.g. yesterday's close
 * for intraday area mode) and rebuild ticks immediately if currently in `%` mode.
 */
export function syncPercentageYAxisBaseline(
  chart: Chart,
  baselinePrice: number | null,
): void {
  ensurePercentageYAxisRegistered();
  const baselineMap = getPercentageYAxisBaselineMap();
  const next =
    typeof baselinePrice === 'number' && Number.isFinite(baselinePrice) && baselinePrice > 0
      ? baselinePrice
      : undefined;
  const prev = baselineMap.get(chart.id);
  const changed = prev !== next;
  if (changed) {
    if (next === undefined) {
      baselineMap.delete(chart.id);
    } else {
      baselineMap.set(chart.id, next);
    }
  }
  upgradeLivePercentageYAxis(chart, changed);
  if (changed && chart.getYAxes({ paneId: 'candle_pane' }).some((ax) => ax.name === AREA_PCT_Y_AXIS_NAME)) {
    chart.overrideYAxis({ paneId: 'candle_pane' });
  }
}

/**
 * Keep the `%` axis anchored to the first visible bar while scrolling/zooming.
 * klinecharts only rebuilds ticks when the price from/to changes, and a manually
 * scaled axis never recomputes its range, so the 0% price would otherwise go stale.
 */
export function refreshPercentageYAxisBase(chart: Chart): void {
  refreshPercentageAxisBase(
    chart as unknown as PercentageAxisHostLike,
    getPercentageYAxisBaselineMap(),
    ['percentage', AREA_PCT_Y_AXIS_NAME],
  );
}

export function applyYAxisScaleMode(chart: Chart, mode: YAxisScaleMode): void {
  ensurePercentageYAxisRegistered();
  chart.overrideYAxis({
    paneId: 'candle_pane',
    name: mode,
    ...(mode === 'percentage' ? { createRange: PERCENTAGE_Y_AXIS_CREATE_RANGE } : {}),
  });
  if (mode === 'percentage') {
    upgradeLivePercentageYAxis(chart, false);
  }
}

const HIDDEN_INDICATOR_RANGE_PATCHED = Symbol.for('antitrade.yAxisSkipsHiddenIndicators');

/**
 * klinecharts' Y-axis auto range counts every indicator on the pane, including
 * hidden ones, so a hidden long-period MA far from the visible bars squashes the
 * candles. Patch the shared Y-axis base class once so range calculation only
 * sees visible indicators (precision / tick formatting are untouched).
 */
export function ensureYAxisSkipsHiddenIndicators(chart: Chart): void {
  const axis = chart.getYAxes({ paneId: 'candle_pane' })[0] as object | undefined;
  if (!axis) return;
  let proto: object | null = Object.getPrototypeOf(axis);
  while (proto && !Object.prototype.hasOwnProperty.call(proto, 'createRangeImp')) {
    proto = Object.getPrototypeOf(proto);
  }
  if (!proto) return;
  const target = proto as Record<PropertyKey, unknown> & {
    createRangeImp: (this: object) => unknown;
  };
  if (target[HIDDEN_INDICATOR_RANGE_PATCHED]) return;
  const original = target.createRangeImp;
  target.createRangeImp = function (this: object) {
    const self = this as { _getIndicatorsByYAxisIds?: () => Array<{ visible?: boolean }> };
    const getAll = self._getIndicatorsByYAxisIds;
    if (typeof getAll !== 'function') return original.call(this);
    const hadOwn = Object.prototype.hasOwnProperty.call(self, '_getIndicatorsByYAxisIds');
    self._getIndicatorsByYAxisIds = () => getAll.call(self).filter((ind) => ind.visible !== false);
    try {
      return original.call(this);
    } finally {
      if (hadOwn) self._getIndicatorsByYAxisIds = getAll;
      else delete self._getIndicatorsByYAxisIds;
    }
  };
  target[HIDDEN_INDICATOR_RANGE_PATCHED] = true;
}

/** Y-axis template for the area (分时) chart: padded high/low, 4 equal bands. */
export const AREA_Y_AXIS_NAME = 'antitrade_area';
let areaYAxisRegistered = false;

interface AreaYAxisSelf {
  gap?: { top?: number; bottom?: number };
  getParent?: () => {
    getChart: () => {
      getChartStore: () => {
        getSymbol: () => { pricePrecision?: number } | null;
        getThousandsSeparator: () => { format: (text: string) => string };
        getDecimalFold: () => { format: (text: string) => string };
      };
    };
  };
}

/** Same band and lines as the price axis; `%` mode labels them as change vs the chart's baseline (prev close). */
export const AREA_PCT_Y_AXIS_NAME = 'antitrade_area_pct';

function createAreaBandRange(chart: Chart, defaultRange: AxisRange): AxisRange {
  if (chart.getDataList().length === 0) return defaultRange;
  // defaultRange already spans the visible closes; widen it to keep the VWAP line in view.
  const vwap = getAreaChartVwapExtent(chart);
  const lo = vwap ? Math.min(defaultRange.from, vwap.min) : defaultRange.from;
  const hi = vwap ? Math.max(defaultRange.to, vwap.max) : defaultRange.to;
  const band = computeAreaAxisBand(lo, hi);
  if (!band) return defaultRange;
  const range = band.to - band.from;
  return {
    from: band.from,
    to: band.to,
    range,
    realFrom: band.from,
    realTo: band.to,
    realRange: range,
    displayFrom: band.from,
    displayTo: band.to,
    displayRange: range,
  };
}

function areaAxisTicks(
  self: AreaYAxisSelf,
  range: AxisRange,
  height: number,
  label: (value: number, precision: number) => string,
): Array<{ value: number; text: string; coord: number }> {
  if (height <= 0 || !(range.range > 0)) return [];
  const band = areaAxisBandFromRange(range, height, self.gap ?? {});
  const store = self.getParent?.().getChart().getChartStore();
  const precision = store?.getSymbol()?.pricePrecision ?? 2;
  return areaAxisLineValues(band).map((value) => ({
    value,
    text: label(value, precision),
    coord: ((range.to - value) / range.range) * height,
  }));
}

function ensureAreaYAxisRegistered(): void {
  if (areaYAxisRegistered) return;
  areaYAxisRegistered = true;
  registerYAxis({
    name: AREA_Y_AXIS_NAME,
    createRange: ({ chart, defaultRange }) => createAreaBandRange(chart, defaultRange),
    // klinecharts calls this as a method of the axis, which carries the gap and the chart.
    createTicks: function (this: unknown, { range, bounding }) {
      const self = this as AreaYAxisSelf;
      const store = self.getParent?.().getChart().getChartStore();
      return areaAxisTicks(self, range, bounding.height, (value, precision) => {
        const raw = value.toFixed(precision);
        return store ? store.getDecimalFold().format(store.getThousandsSeparator().format(raw)) : raw;
      });
    },
  });
  registerYAxis({
    name: AREA_PCT_Y_AXIS_NAME,
    minSpan: () => Math.pow(10, -2),
    displayValueToText: formatPercentageAxisText,
    valueToRealValue: (value: number, { range }) =>
      range.range === 0
        ? range.realFrom
        : ((value - range.from) / range.range) * range.realRange + range.realFrom,
    realValueToValue: (value: number, { range }) =>
      range.realRange === 0
        ? range.from
        : ((value - range.realFrom) / range.realRange) * range.range + range.from,
    createRange: ({ chart, defaultRange }) => {
      const band = createAreaBandRange(chart, defaultRange);
      const base = resolvePercentageAxisBasePrice(chart, getPercentageYAxisBaselineMap());
      return base === null ? band : computePercentageAxisRange(band, base);
    },
    createTicks: function (this: unknown, { range, bounding }) {
      const self = this as AreaYAxisSelf;
      // Lines stay in price space; only their labels turn into % vs the 0% price.
      const base =
        range.realRange !== 0 && range.range !== 0
          ? range.from - (range.realFrom * range.range) / range.realRange
          : null;
      return areaAxisTicks(self, range, bounding.height, (value) =>
        base !== null && base > 0 ? formatPercentageAxisText(((value - base) / base) * 100) : '',
      );
    },
  });
}

export const DEFAULT_CANDLE_Y_AXIS_GAP = { top: 0.2, bottom: 0.1 } as const;
export const OVERLAY_VOLUME_CANDLE_Y_AXIS_GAP = { top: 0.16, bottom: 0.32 } as const;
export const VOL_OVERLAY_INDICATOR_NAME = 'ANTITRADE_VOL_OVERLAY';
export const VOL_OVERLAY_MAX_HEIGHT_RATIO = 0.2;

/**
 * Candle y-axis top gap that keeps the highest bar at least `minPx` below the pane's
 * top edge, clear of the HUD; never less than the default gap.
 */
export function candleTopGapFor(
  chart: Chart,
  minPx: number,
  hasOverlayVolume: boolean,
): number {
  const base = hasOverlayVolume ? OVERLAY_VOLUME_CANDLE_Y_AXIS_GAP : DEFAULT_CANDLE_Y_AXIS_GAP;
  const height = chart.getSize('candle_pane', 'main')?.height ?? 0;
  let top: number = base.top;
  if (minPx > 0 && height > minPx * 2) {
    // The axis pads the data range by `top` and `bottom` of it, so the gap in px is
    // top * height / (1 + top + bottom).
    const needed = (minPx * (1 + base.bottom)) / (height - minPx);
    top = Math.min(0.6, Math.max(base.top, Math.round(needed * 100) / 100));
  }
  return top;
}

export function applyChartViewportSettings(
  chart: Chart,
  settings: AppSettings,
  yAxisMode: YAxisScaleMode,
  rightOffsetOverride?: number,
  hasOverlayVolume = false,
  areaAxis = false,
): void {
  ensurePercentageYAxisRegistered();
  if (areaAxis) {
    // 分时 keeps its 4-band lines; `%` relabels them vs prev close, log does not apply to one day.
    ensureAreaYAxisRegistered();
    chart.overrideYAxis({
      paneId: 'candle_pane',
      name: yAxisMode === 'percentage' ? AREA_PCT_Y_AXIS_NAME : AREA_Y_AXIS_NAME,
      position: settings.yAxisPosition,
      gap: {
        top: AREA_AXIS_EDGE_PX,
        bottom: hasOverlayVolume ? OVERLAY_VOLUME_CANDLE_Y_AXIS_GAP.bottom : AREA_AXIS_EDGE_PX,
      },
    });
    chart.setOffsetRightDistance(rightOffsetOverride ?? settings.rightOffsetPx);
    chart.setTimezone(settings.timezone);
    return;
  }
  chart.overrideYAxis({
    paneId: 'candle_pane',
    name: yAxisMode,
    position: settings.yAxisPosition,
    gap: hasOverlayVolume ? OVERLAY_VOLUME_CANDLE_Y_AXIS_GAP : DEFAULT_CANDLE_Y_AXIS_GAP,
    ...(yAxisMode === 'percentage' ? { createRange: PERCENTAGE_Y_AXIS_CREATE_RANGE } : {}),
  });
  if (yAxisMode === 'percentage') {
    upgradeLivePercentageYAxis(chart, false);
  }
  chart.setOffsetRightDistance(rightOffsetOverride ?? settings.rightOffsetPx);
  chart.setTimezone(settings.timezone);
}

export { isChartYAxisAutoScale, resetChartYAxisAutoScale };

export function applyVisibleRangePreset(
  chart: Chart,
  barsCount: number,
  rightOffsetPx = 0,
  options?: {
    fillViewport?: boolean;
    maxBarSpace?: number;
    minTargetBars?: number;
    animateMs?: number;
  },
): void {
  const total = chart.getDataList().length;
  if (total === 0) return;
  const size = chart.getSize('candle_pane', 'main');
  const width = size?.width ?? 800;
  const targetBars = barsCount <= 0 ? total : Math.min(barsCount, total);
  const minBars = options?.minTargetBars ?? 12;
  const maxSpace = options?.maxBarSpace ?? 36;
  const pad = options?.fillViewport ? 8 : 20;
  const usableWidth = Math.max(120, width - Math.max(0, rightOffsetPx) - pad);
  const rawBarSpace = usableWidth / Math.max(minBars, targetBars);
  const clamped = Math.max(1, Math.min(maxSpace, rawBarSpace));
  chart.setBarSpace(clamped);
  resetChartYAxisAutoScale(chart);
  chart.scrollToRealTime(options?.animateMs ?? 160);
}

export const AREA_SINGLE_DAY_RIGHT_OFFSET_PX = 4;
const CANDLE_MIN_BAR_SPACE = 1;
const AREA_MIN_BAR_SPACE = 0.05;

interface AreaXAxisRuntime {
  timeline: IntradaySessionTimeline;
  displayTimezone: string;
}

const areaXAxisRuntimeMap = new Map<string, AreaXAxisRuntime>();
const areaXAxisInstalledCharts = new Set<string>();
const hhmmFormatters = new Map<string, Intl.DateTimeFormat>();

function formatHHmmInTimezone(timestampMs: number, timeZone: string): string {
  let fmt = hhmmFormatters.get(timeZone);
  if (!fmt) {
    try {
      fmt = new Intl.DateTimeFormat('en-GB', {
        timeZone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      });
    } catch {
      fmt = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'UTC',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      });
    }
    hhmmFormatters.set(timeZone, fmt);
  }
  return fmt.format(new Date(timestampMs));
}

/**
 * Configure (or clear) fixed full-session X-axis time ticks for intraday area mode,
 * rendering ticks across the entire session width including unreached blank future space.
 */
export function syncAreaSessionXAxis(
  chart: Chart,
  config: { timeline: IntradaySessionTimeline; displayTimezone: string } | null,
): void {
  if (!config) {
    areaXAxisRuntimeMap.delete(chart.id);
    if (areaXAxisInstalledCharts.has(chart.id)) {
      chart.overrideXAxis({
        createTicks: ({ defaultTicks }) => defaultTicks,
      });
      areaXAxisInstalledCharts.delete(chart.id);
    }
    return;
  }

  areaXAxisRuntimeMap.set(chart.id, config);
  areaXAxisInstalledCharts.add(chart.id);
  const chartId = chart.id;
  chart.overrideXAxis({
    createTicks: ({ bounding, defaultTicks }) => {
      const runtime = areaXAxisRuntimeMap.get(chartId);
      if (!runtime) return defaultTicks;
      const { timeline, displayTimezone } = runtime;
      const width = bounding.width;
      const totalSlots = timeline.totalSlots;
      if (width <= 0 || totalSlots <= 0 || timeline.anchorTicks.length === 0) {
        return defaultTicks;
      }

      const rawTicks: AxisTick[] = [];
      const minGapPx = 56;
      for (let i = 0; i < timeline.anchorTicks.length; i++) {
        const anchor = timeline.anchorTicks[i];
        const primaryText = formatHHmmInTimezone(anchor.timestamp, displayTimezone);
        const text =
          anchor.secondaryTimestamp !== undefined
            ? `${primaryText}/${formatHHmmInTimezone(anchor.secondaryTimestamp, displayTimezone)}`
            : primaryText;
        const halfLabelW = Math.max(16, text.length * 3.4);
        const slotCoord = ((anchor.slotIndex + 0.5) / totalSlots) * width;
        const coord = Math.max(halfLabelW + 4, Math.min(width - halfLabelW - 4, slotCoord));

        if (rawTicks.length > 0) {
          const prev = rawTicks[rawTicks.length - 1];
          const isLast = i === timeline.anchorTicks.length - 1;
          if (coord - prev.coord < minGapPx) {
            if (isLast && rawTicks.length >= 2) {
              // Prefer keeping the session-end label cleanly at the right edge
              rawTicks[rawTicks.length - 1] = { coord, value: anchor.timestamp, text };
            }
            continue;
          }
        }
        rawTicks.push({ coord, value: anchor.timestamp, text });
      }
      return rawTicks;
    },
  });
}

/**
 * Lock the intraday area chart to the full fixed session width (`totalSlots` 1m slots):
 * - Bar `firstSlot + i` sits at `(firstSlot + i + 0.5) / totalSlots * width`.
 * - Unreached future minutes `(lastSlot + 1 .. totalSlots - 1)` stay blank on the right.
 * - Existing points never stretch or shift as new minutes arrive.
 */
export function fitFixedSessionAreaViewport(
  chart: Chart,
  params: {
    totalSlots: number;
    lastSlot: number;
    endInset?: number;
  },
): void {
  const fit = () => {
    try {
      const dataLen = chart.getDataList().length;
      if (dataLen === 0 || params.totalSlots <= 0) return;
      const width = chart.getSize('candle_pane', 'main')?.width ?? 0;
      if (width <= 0) return;

      const totalSlots = Math.max(1, params.totalSlots);
      const clampedLastSlot = Math.max(0, Math.min(totalSlots - 1, params.lastSlot));
      const remainingSlots = Math.max(0, totalSlots - 1 - clampedLastSlot);
      const endInset = remainingSlots === 0 ? Math.max(0, params.endInset ?? 0) : 0;
      const barSpace = Math.min(
        600,
        Math.max(AREA_MIN_BAR_SPACE, (width - endInset) / totalSlots),
      );
      const offset = remainingSlots * barSpace + endInset;

      chart.setLayoutOptions({
        barSpaceLimit: { min: AREA_MIN_BAR_SPACE, max: 600 },
      });
      chart.setLeftMinVisibleBarCount(1);
      chart.setBarSpace(barSpace);
      chart.setOffsetRightDistance(offset);
      resetChartYAxisAutoScale(chart);
    } catch {
      // Chart was disposed before the deferred refit ran.
    }
  };
  fit();
  if (typeof requestAnimationFrame !== 'function') return;
  requestAnimationFrame(() => {
    fit();
    requestAnimationFrame(fit);
  });
}

/** Undo the fixed-session area fit when the pane returns to candles/OHLC/plain line. */
export function restoreCandleBarSpace(chart: Chart, barSpace = 8): void {
  syncAreaSessionXAxis(chart, null);
  chart.setLayoutOptions({ barSpaceLimit: { min: CANDLE_MIN_BAR_SPACE, max: 600 } });
  chart.setLeftMinVisibleBarCount(2);
  chart.setBarSpace(barSpace);
}

/** Fit the last `months` months of loaded data; returns false if history is too short. */
export function applyTimeRangePreset(chart: Chart, months: number): boolean {
  const list = chart.getDataList();
  if (list.length === 0) return true;
  const { bars, covered } = countBarsInRecentMonths(
    list.map((b) => b.timestamp),
    months,
  );
  applyVisibleRangePreset(chart, bars);
  return covered;
}

const MARKER_LABEL_GAP_PX = 4;

/**
 * Screen boxes of the high / low price texts the chart draws for the visible range
 * (klinecharts' own marks on candles, the line overlay's on the line chart), padded a
 * little, so script labels can stay clear of them.
 */
function getHighLowLabelBoxes(
  chart: Chart,
  ctx: CanvasRenderingContext2D,
  xAxis: { convertToPixel: (v: number) => number },
  yAxis: { convertToPixel: (v: number) => number },
  isLine: boolean,
): Array<{ left: number; right: number; top: number; bottom: number }> {
  const mark = chart.getStyles().candle.priceMark;
  if (!mark.show || (!mark.high.show && !mark.low.show)) return [];
  const dataList = chart.getDataList();
  const range = chart.getVisibleRange();
  const from = Math.max(0, range.realFrom);
  const to = Math.min(dataList.length, range.realTo);
  let hiIdx = -1;
  let loIdx = -1;
  for (let i = from; i < to; i++) {
    const bar = dataList[i];
    if (hiIdx < 0 || (isLine ? bar.close : bar.high) > (isLine ? dataList[hiIdx].close : dataList[hiIdx].high)) hiIdx = i;
    if (loIdx < 0 || (isLine ? bar.close : bar.low) < (isLine ? dataList[loIdx].close : dataList[loIdx].low)) loIdx = i;
  }
  const precision = chart.getSymbol()?.pricePrecision ?? 2;
  ctx.save();
  ctx.font = `500 11px ${APP_FONT_STACK.num}`;
  const boxes: Array<{ left: number; right: number; top: number; bottom: number }> = [];
  const add = (idx: number, isHigh: boolean) => {
    if (idx < 0) return;
    const bar = dataList[idx];
    const price = isLine ? bar.close : isHigh ? bar.high : bar.low;
    const x = xAxis.convertToPixel(idx);
    const y = yAxis.convertToPixel(price);
    const w = ctx.measureText(price.toFixed(precision)).width;
    // Candles print the text beside the point (either side), the line chart centres it.
    const reach = isLine ? w / 2 + 4 : w + 16;
    boxes.push(
      isHigh
        ? { left: x - reach, right: x + reach, top: y - 22, bottom: y + 2 }
        : { left: x - reach, right: x + reach, top: y - 2, bottom: y + 22 },
    );
  };
  if (mark.high.show) add(hiIdx, true);
  if (mark.low.show) add(loIdx, false);
  ctx.restore();
  return boxes;
}
const CUSTOM_SCRIPT_INDICATOR_NAME = 'ANTITRADE_CUSTOM_SCRIPT';

function makeRuntimeKey(chartId: string, instanceId: string): string {
  return `${chartId}::${instanceId}`;
}

function extractRuntimeKey(extendData: unknown): string | null {
  if (typeof extendData === 'string') {
    try {
      const parsed = JSON.parse(extendData) as { k?: unknown } | null;
      return typeof parsed?.k === 'string' && parsed.k ? parsed.k : null;
    } catch {
      return null;
    }
  }
  if (extendData && typeof extendData === 'object') {
    const k = (extendData as { k?: unknown }).k;
    return typeof k === 'string' && k ? k : null;
  }
  return null;
}

type GenericIndicatorCalc = Indicator['calc'];

const chartIndicatorWarmupMap = new Map<string, KLineData[]>();
const builtinOrigCalcMap = new Map<string, GenericIndicatorCalc>();
const chartBuiltinCalcWrapperMap = new Map<string, GenericIndicatorCalc>();
const WARMUP_CALC_WRAPPER_FLAG = '__antitradeWarmupCalc';

function filterValidWarmupBars(
  warmup: readonly KLineData[] | undefined,
  dataList: readonly KLineData[],
): readonly KLineData[] {
  if (!warmup || warmup.length === 0 || dataList.length === 0) return [];
  const firstTs = dataList[0].timestamp;
  return warmup[warmup.length - 1].timestamp < firstTs
    ? warmup
    : warmup.filter((b) => b.timestamp < firstTs);
}

/**
 * Store or clear chart-scoped warm-up bars used during indicator calculation
 * (e.g. for single-day line charts whose visible series is sliced to one day).
 */
/**
 * Empties every indicator's results. klinecharts keeps an indicator's last results
 * until its next calculation resolves and scales the price axis over them, so right
 * after a switch the old symbol's values (SPY's EMA at 700 on SNDK at 86) squash or
 * stretch the candles. All indicators recalculate when the new bars go in.
 */
export function clearChartIndicatorResults(chart: Chart): void {
  for (const indicator of chart.getIndicators()) {
    (indicator as unknown as { result: unknown[] }).result = [];
  }
}

/**
 * klinecharts redraws with new indicator values only once every indicator of the
 * batch has finished, a slow script included. Lays the chart out again once the
 * synchronous indicators are done (after the microtasks of the recalculation).
 */
export function relayoutAfterQuickIndicators(chart: Chart): void {
  setTimeout(() => {
    const layout = (chart as unknown as {
      layout?: (options: { measureWidth?: boolean; update?: boolean; buildYAxisTick?: boolean }) => void;
    }).layout;
    try {
      layout?.call(chart, { measureWidth: true, update: true, buildYAxisTick: true });
    } catch {
      // The chart was disposed meanwhile.
    }
  }, 0);
}

export function setChartIndicatorWarmupBars(
  chart: Chart,
  warmupBars: readonly Candle[],
): void {
  if (warmupBars.length === 0) {
    chartIndicatorWarmupMap.delete(chart.id);
    return;
  }
  chartIndicatorWarmupMap.set(
    chart.id,
    warmupBars.map((b) => ({
      timestamp: b.timestamp,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: b.volume,
      turnover: b.turnover,
    })),
  );
}

/**
 * Wrap an indicator's `calc` callback so it prepends chart-scoped warm-up bars
 * before computing and trims those leading entries from the returned series.
 */
export function wrapIndicatorCalcWithWarmup<D>(
  chartId: string,
  origCalc: Indicator<D>['calc'],
): Indicator<D>['calc'] {
  const wrapped: Indicator<D>['calc'] = (dataList, indicator) => {
    const validWarmup = filterValidWarmupBars(
      chartIndicatorWarmupMap.get(chartId),
      dataList,
    );
    if (validWarmup.length === 0) {
      return origCalc(dataList, indicator);
    }
    const combined = validWarmup.concat(dataList);
    const trim = (res: D[]): D[] =>
      Array.isArray(res) && res.length >= validWarmup.length
        ? res.slice(validWarmup.length)
        : res;
    const raw = origCalc(combined, indicator);
    if (raw && typeof (raw as PromiseLike<D[]>).then === 'function') {
      return (raw as Promise<D[]>).then(trim);
    }
    return trim(raw as D[]);
  };
  (wrapped as unknown as Record<string, unknown>)[WARMUP_CALC_WRAPPER_FLAG] = true;
  return wrapped;
}

function getWarmupWrappedBuiltinCalc(
  chartId: string,
  indicatorName: string,
  currentInd?: Indicator,
): GenericIndicatorCalc | undefined {
  let origCalc = builtinOrigCalcMap.get(indicatorName);
  if (
    !origCalc &&
    currentInd &&
    typeof currentInd.calc === 'function' &&
    !(currentInd.calc as unknown as Record<string, unknown>)[WARMUP_CALC_WRAPPER_FLAG]
  ) {
    origCalc = currentInd.calc as unknown as GenericIndicatorCalc;
    builtinOrigCalcMap.set(indicatorName, origCalc);
  }
  if (!origCalc) return undefined;

  const wrapperKey = makeRuntimeKey(chartId, indicatorName);
  let wrapped = chartBuiltinCalcWrapperMap.get(wrapperKey);
  if (!wrapped) {
    wrapped = wrapIndicatorCalcWithWarmup(chartId, origCalc);
    chartBuiltinCalcWrapperMap.set(wrapperKey, wrapped);
  }
  return wrapped;
}

export function cleanupChartCustomRuntimes(chart: Chart): void {
  sessionBgRuntimeMap.delete(chart.id);
  areaOverlayRuntimeMap.delete(chart.id);
  areaXAxisRuntimeMap.delete(chart.id);
  areaXAxisInstalledCharts.delete(chart.id);
  axisExtremesListeners.delete(chart.id);
  getPercentageYAxisBaselineMap().delete(chart.id);
  chartIndicatorWarmupMap.delete(chart.id);
  const prefix = `${chart.id}::`;
  for (const key of customRuntimeMap.keys()) {
    if (key.startsWith(prefix)) {
      dropCustomRuntime(key);
    }
  }
  for (const key of chartBuiltinCalcWrapperMap.keys()) {
    if (key.startsWith(prefix)) {
      chartBuiltinCalcWrapperMap.delete(key);
    }
  }
}

export const AREA_OVERLAY_INDICATOR_ID = '__area_chart_overlay__';
const AREA_OVERLAY_INDICATOR_NAME = 'ANTITRADE_AREA_OVERLAY';

export interface AreaOverlayRuntimeConfig {
  enabled: boolean;
  instrument: Pick<Instrument, 'market' | 'symbol' | 'secid'>;
  fallbackTimezone: string;
  showVwap: boolean;
  baseline: { price: number; label: string } | null;
  precision: number;
  yAxisPosition: 'left' | 'right';
  resolvedTheme: 'dark' | 'light';
  axisFontSize?: number;
  fontFamily?: string;
  vwapColor?: string;
  baselineColor?: string;
}

interface AreaOverlayRuntimeEntry extends AreaOverlayRuntimeConfig {
  ticker?: string;
  vwap: Array<number | null>;
  dayKeys: string[];
  lastDataSig: string;
}

const areaOverlayRuntimeMap = new Map<string, AreaOverlayRuntimeEntry>();

function refreshAreaOverlayCache(
  runtime: AreaOverlayRuntimeEntry,
  dataList: readonly KLineData[],
  ticker?: string,
): void {
  const resolvedTicker = ticker ?? runtime.ticker;
  const sig = `${getDataListSignature(dataList, resolvedTicker)}:${runtime.instrument.market}:${runtime.fallbackTimezone}`;
  if (sig === runtime.lastDataSig && runtime.vwap.length === dataList.length) {
    return;
  }
  const candles: Candle[] = dataList.map((d) => ({
    timestamp: d.timestamp,
    open: d.open,
    high: d.high,
    low: d.low,
    close: d.close,
    volume: d.volume ?? 0,
    turnover: d.turnover ?? 0,
  }));
  runtime.ticker = resolvedTicker;
  runtime.vwap = computeIntradayVwapSeries(candles, runtime.instrument, runtime.fallbackTimezone);
  runtime.dayKeys = candles.map((c) =>
    getAreaTradingDayKey(c.timestamp, runtime.instrument, runtime.fallbackTimezone),
  );
  runtime.lastDataSig = sig;
}

function ensureAreaOverlayIndicatorRegistered(): string {
  if (getSupportedIndicators().includes(AREA_OVERLAY_INDICATOR_NAME)) {
    return AREA_OVERLAY_INDICATOR_NAME;
  }

  registerIndicator<Record<string, number | null>, unknown, unknown>({
    name: AREA_OVERLAY_INDICATOR_NAME,
    shortName: '',
    series: 'normal',
    shouldOhlc: false,
    shouldFormatBigNumber: false,
    zLevel: 10,
    figures: [],
    shouldUpdate: () => ({ calc: true, draw: true }),
    calc: (dataList: KLineData[], indicator: Indicator<Record<string, number | null>>) => {
      const chartId = extractChartIdFromSessionExtendData(indicator.extendData);
      const runtime = chartId ? areaOverlayRuntimeMap.get(chartId) : undefined;
      if (runtime?.enabled) {
        refreshAreaOverlayCache(runtime, dataList, runtime.ticker);
      }
      return [];
    },
    draw: ({ ctx, chart, indicator, bounding, xAxis, yAxis }) => {
      if (!indicator.visible) return true;
      const chartId = extractChartIdFromSessionExtendData(indicator.extendData);
      const runtime = chartId ? areaOverlayRuntimeMap.get(chartId) : undefined;
      if (!runtime?.enabled) return true;

      const dataList = chart.getDataList();
      if (dataList.length === 0) return true;

      refreshAreaOverlayCache(runtime, dataList, chart.getSymbol()?.ticker);

      const visibleRange = chart.getVisibleRange();
      const from = Math.max(0, Math.floor(visibleRange.realFrom) - 1);
      const to = Math.min(dataList.length - 1, Math.ceil(visibleRange.realTo));
      if (from > to) return true;

      const isDark = runtime.resolvedTheme === 'dark';
      const labelFontSize = Math.max(11, runtime.axisFontSize ?? 11);
      const labelFontFamily = runtime.fontFamily || APP_FONT_STACK.num;

      ctx.save();
      ctx.beginPath();
      ctx.rect(bounding.left, bounding.top, bounding.width, bounding.height);
      ctx.clip();

      // 1. Baseline reference dashed line + pill tag (spans full session width including blank future)
      if (runtime.baseline && Number.isFinite(runtime.baseline.price)) {
        const rawY = yAxis.convertToPixel(runtime.baseline.price);
        if (
          Number.isFinite(rawY) &&
          rawY >= bounding.top - 2 &&
          rawY <= bounding.top + bounding.height + 2
        ) {
          const y = Math.round(rawY) + 0.5;
          ctx.save();
          ctx.strokeStyle =
            runtime.baselineColor ??
            (isDark ? 'rgba(162, 162, 162, 0.42)' : 'rgba(113, 115, 117, 0.42)');
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(bounding.left, y);
          ctx.lineTo(bounding.left + bounding.width, y);
          ctx.stroke();

          const tagText = `${runtime.baseline.label} ${runtime.baseline.price.toFixed(runtime.precision)}`;
          ctx.font = `500 ${labelFontSize}px ${labelFontFamily}`;
          const textW = ctx.measureText(tagText).width;
          const pillW = textW + 10;
          const pillH = labelFontSize + 6;
          const pillX =
            runtime.yAxisPosition === 'left'
              ? bounding.left + bounding.width - pillW - 6
              : bounding.left + 6;
          const pillY = Math.max(
            bounding.top + 4,
            Math.min(bounding.top + bounding.height - pillH - 4, y - pillH / 2),
          );
          ctx.setLineDash([]);
          ctx.fillStyle = isDark ? 'rgba(26, 26, 30, 0.9)' : 'rgba(255, 255, 255, 0.94)';
          ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(23, 24, 26, 0.14)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(pillX, pillY, pillW, pillH, 3);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = isDark ? '#b4b4ba' : '#535456';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(tagText, pillX + 5, pillY + pillH / 2 + 0.5);
          ctx.restore();
        }
      }

      // 2. Intraday VWAP average line
      if (runtime.showVwap && runtime.vwap.length === dataList.length) {
        ctx.save();
        ctx.setLineDash([]);
        ctx.strokeStyle =
          runtime.vwapColor ??
          (isDark ? 'rgba(245, 180, 65, 0.85)' : 'rgba(217, 119, 6, 0.85)');
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        let started = false;
        let prevDayKey: string | null = null;
        for (let i = from; i <= to; i++) {
          const val = runtime.vwap[i];
          const dKey = runtime.dayKeys[i];
          if (val === null || !Number.isFinite(val)) {
            started = false;
            prevDayKey = dKey;
            continue;
          }
          const x = xAxis.convertToPixel(i);
          const y = yAxis.convertToPixel(val);
          if (!started || (prevDayKey !== null && dKey !== prevDayKey)) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
          prevDayKey = dKey;
        }
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
      return true;
    },
  });

  return AREA_OVERLAY_INDICATOR_NAME;
}

export function syncAreaChartOverlay(
  chart: Chart,
  options: AreaOverlayRuntimeConfig,
): void {
  if (!options.enabled) {
    areaOverlayRuntimeMap.delete(chart.id);
    if (chart.getIndicators({ id: AREA_OVERLAY_INDICATOR_ID }).length > 0) {
      chart.removeIndicator({ id: AREA_OVERLAY_INDICATOR_ID });
    }
    return;
  }

  const regName = ensureAreaOverlayIndicatorRegistered();
  const prev = areaOverlayRuntimeMap.get(chart.id);
  const ticker = chart.getSymbol()?.ticker;
  const tickerChanged = prev !== undefined && prev.ticker !== ticker;
  const next: AreaOverlayRuntimeEntry = {
    ...options,
    ticker,
    vwap: tickerChanged ? [] : (prev?.vwap ?? []),
    dayKeys: tickerChanged ? [] : (prev?.dayKeys ?? []),
    lastDataSig: tickerChanged ? '' : (prev?.lastDataSig ?? ''),
  };
  refreshAreaOverlayCache(next, chart.getDataList(), ticker);
  areaOverlayRuntimeMap.set(chart.id, next);

  const extendData = JSON.stringify({
    chartId: chart.id,
    ticker: ticker ?? '',
    theme: options.resolvedTheme,
    showVwap: options.showVwap,
    baseline: options.baseline,
    precision: options.precision,
    yAxisPosition: options.yAxisPosition,
    axisFontSize: options.axisFontSize,
    fontFamily: options.fontFamily,
    vwapColor: options.vwapColor,
    baselineColor: options.baselineColor,
  });

  const exists = chart.getIndicators({ id: AREA_OVERLAY_INDICATOR_ID }).length > 0;
  if (!exists) {
    chart.createIndicator(
      {
        id: AREA_OVERLAY_INDICATOR_ID,
        name: regName,
        shortName: '',
        paneId: 'candle_pane',
        zLevel: 10,
        visible: true,
        extendData,
        createTooltipDataSource: SUPPRESS_OVERLAY_TOOLTIP,
      },
      true,
    );
  } else {
    chart.overrideIndicator({
      id: AREA_OVERLAY_INDICATOR_ID,
      name: regName,
      zLevel: 10,
      visible: true,
      extendData,
      createTooltipDataSource: SUPPRESS_OVERLAY_TOOLTIP,
    });
  }
}

export function getAreaChartVwapAtIndex(chart: Chart, dataIndex: number): number | null {
  const runtime = areaOverlayRuntimeMap.get(chart.id);
  if (!runtime?.enabled || !runtime.showVwap) return null;
  const dataList = chart.getDataList();
  refreshAreaOverlayCache(runtime, dataList, chart.getSymbol()?.ticker);
  if (dataIndex < 0 || dataIndex >= runtime.vwap.length) return null;
  const val = runtime.vwap[dataIndex];
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

/** Min/max of the area chart's VWAP over the visible bars, or null when it is hidden. */
function getAreaChartVwapExtent(chart: Chart): { min: number; max: number } | null {
  const runtime = areaOverlayRuntimeMap.get(chart.id);
  if (!runtime?.enabled || !runtime.showVwap) return null;
  const dataList = chart.getDataList();
  if (dataList.length === 0) return null;
  refreshAreaOverlayCache(runtime, dataList, chart.getSymbol()?.ticker);
  const visible = chart.getVisibleRange();
  const from = Math.max(0, Math.floor(visible.realFrom));
  const to = Math.min(runtime.vwap.length, Math.ceil(visible.realTo));
  let min = Infinity;
  let max = -Infinity;
  for (let i = from; i < to; i++) {
    const v = runtime.vwap[i];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return min <= max ? { min, max } : null;
}

export const US_SESSION_BG_INDICATOR_ID = '__us_session_bg__';
const US_SESSION_BG_INDICATOR_NAME = 'ANTITRADE_US_SESSION_BG';

interface SessionBgRuntimeEntry {
  enabled: boolean;
  resolvedTheme: 'dark' | 'light';
  sessions: UsTradingSession[];
  lastDataSig: string;
}

const sessionBgRuntimeMap = new Map<string, SessionBgRuntimeEntry>();

const SESSION_PALETTES: Record<
  'dark' | 'light',
  Record<
    Exclude<UsTradingSession, 'regular'>,
    { bg: string; strip: string; border: string; label: string }
  >
> = {
  dark: {
    pre: {
      bg: 'rgba(245, 166, 35, 0.085)',
      strip: 'rgba(245, 166, 35, 0.45)',
      border: 'rgba(245, 166, 35, 0.22)',
      label: 'rgba(245, 180, 70, 0.72)',
    },
    post: {
      bg: 'rgba(59, 130, 246, 0.09)',
      strip: 'rgba(59, 130, 246, 0.45)',
      border: 'rgba(59, 130, 246, 0.22)',
      label: 'rgba(96, 165, 250, 0.72)',
    },
    overnight: {
      bg: 'rgba(147, 112, 219, 0.075)',
      strip: 'rgba(167, 139, 250, 0.38)',
      border: 'rgba(167, 139, 250, 0.20)',
      label: 'rgba(167, 139, 250, 0.68)',
    },
  },
  light: {
    pre: {
      bg: 'rgba(217, 119, 6, 0.075)',
      strip: 'rgba(217, 119, 6, 0.45)',
      border: 'rgba(217, 119, 6, 0.22)',
      label: 'rgba(180, 83, 9, 0.75)',
    },
    post: {
      bg: 'rgba(37, 99, 235, 0.075)',
      strip: 'rgba(37, 99, 235, 0.45)',
      border: 'rgba(37, 99, 235, 0.22)',
      label: 'rgba(29, 78, 216, 0.75)',
    },
    overnight: {
      bg: 'rgba(124, 58, 237, 0.06)',
      strip: 'rgba(124, 58, 237, 0.38)',
      border: 'rgba(124, 58, 237, 0.20)',
      label: 'rgba(109, 40, 217, 0.72)',
    },
  },
};

function extractChartIdFromSessionExtendData(extendData: unknown): string | null {
  if (typeof extendData === 'string') {
    try {
      const parsed = JSON.parse(extendData) as { chartId?: unknown } | null;
      return typeof parsed?.chartId === 'string' && parsed.chartId ? parsed.chartId : null;
    } catch {
      return null;
    }
  }
  if (extendData && typeof extendData === 'object') {
    const id = (extendData as { chartId?: unknown }).chartId;
    return typeof id === 'string' && id ? id : null;
  }
  return null;
}

export function getDataListSignature(
  dataList: readonly KLineData[],
  ticker?: string,
): string {
  const len = dataList.length;
  if (len === 0) return ticker ? `${ticker}:0` : '';
  const first = dataList[0];
  const mid = dataList[len >> 1];
  const last = dataList[len - 1];
  return `${ticker ?? ''}|${len}|${first.timestamp}:${first.close}:${first.volume ?? 0}|${mid.timestamp}:${mid.close}|${last.timestamp}:${last.close}:${last.volume ?? 0}`;
}

function ensureUsSessionBgIndicatorRegistered(): string {
  if (getSupportedIndicators().includes(US_SESSION_BG_INDICATOR_NAME)) {
    return US_SESSION_BG_INDICATOR_NAME;
  }

  registerIndicator<Record<string, number | null>, unknown, unknown>({
    name: US_SESSION_BG_INDICATOR_NAME,
    shortName: '',
    series: 'normal',
    shouldOhlc: false,
    shouldFormatBigNumber: false,
    zLevel: -100,
    figures: [],
    shouldUpdate: () => ({ calc: true, draw: true }),
    calc: (dataList: KLineData[], indicator: Indicator<Record<string, number | null>>) => {
      const chartId = extractChartIdFromSessionExtendData(indicator.extendData);
      const runtime = chartId ? sessionBgRuntimeMap.get(chartId) : undefined;
      if (runtime?.enabled) {
        const sig = getDataListSignature(dataList);
        if (sig !== runtime.lastDataSig || runtime.sessions.length !== dataList.length) {
          runtime.sessions = classifyUsSeriesSessions(dataList.map((d) => d.timestamp));
          runtime.lastDataSig = sig;
        }
      }
      return [];
    },
    draw: ({ ctx, chart, indicator, bounding, xAxis }) => {
      if (!indicator.visible) return true;
      const chartId = extractChartIdFromSessionExtendData(indicator.extendData);
      const runtime = chartId ? sessionBgRuntimeMap.get(chartId) : undefined;
      if (!runtime?.enabled) return true;

      const dataList = chart.getDataList();
      if (dataList.length === 0) return true;

      const sig = getDataListSignature(dataList);
      if (sig !== runtime.lastDataSig || runtime.sessions.length !== dataList.length) {
        runtime.sessions = classifyUsSeriesSessions(dataList.map((d) => d.timestamp));
        runtime.lastDataSig = sig;
      }
      const sessions = runtime.sessions;
      if (sessions.length === 0) return true;

      const visibleRange = chart.getVisibleRange();
      const from = Math.max(0, Math.floor(visibleRange.realFrom) - 1);
      const to = Math.min(dataList.length - 1, Math.ceil(visibleRange.realTo));
      if (from > to) return true;

      const halfBar = chart.getBarSpace().halfBar;
      const getLeftEdge = (i: number): number =>
        i > 0
          ? (xAxis.convertToPixel(i - 1) + xAxis.convertToPixel(i)) / 2
          : xAxis.convertToPixel(i) - halfBar;
      const getRightEdge = (i: number): number =>
        i < dataList.length - 1
          ? (xAxis.convertToPixel(i) + xAxis.convertToPixel(i + 1)) / 2
          : xAxis.convertToPixel(i) + halfBar;

      const paletteMap = SESSION_PALETTES[runtime.resolvedTheme];
      const boundRight = bounding.left + bounding.width;

      ctx.save();
      ctx.beginPath();
      ctx.rect(bounding.left, bounding.top, bounding.width, bounding.height);
      ctx.clip();

      let idx = from;
      while (idx <= to) {
        const session = sessions[idx];
        if (session === 'regular') {
          idx += 1;
          continue;
        }
        const runStart = idx;
        while (idx + 1 <= to && sessions[idx + 1] === session) {
          idx += 1;
        }
        const runEnd = idx;
        idx += 1;

        const rawLeft = getLeftEdge(runStart);
        const rawRight = getRightEdge(runEnd);
        const clampedLeft = Math.max(bounding.left, rawLeft);
        const clampedRight = Math.min(boundRight, rawRight);
        const width = clampedRight - clampedLeft;
        if (width <= 0) continue;

        const palette = paletteMap[session];

        ctx.fillStyle = palette.bg;
        ctx.fillRect(clampedLeft, bounding.top, width, bounding.height);

        ctx.fillStyle = palette.strip;
        ctx.fillRect(clampedLeft, bounding.top + bounding.height - 2, width, 2);

        const drawLeftBoundary =
          runStart > 0 &&
          sessions[runStart - 1] === 'regular' &&
          rawLeft >= bounding.left &&
          rawLeft <= boundRight;
        const drawRightBoundary =
          runEnd < dataList.length - 1 &&
          sessions[runEnd + 1] === 'regular' &&
          rawRight >= bounding.left &&
          rawRight <= boundRight;

        if (drawLeftBoundary || drawRightBoundary) {
          ctx.save();
          ctx.strokeStyle = palette.border;
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          if (drawLeftBoundary) {
            const x = Math.round(rawLeft) + 0.5;
            ctx.moveTo(x, bounding.top);
            ctx.lineTo(x, bounding.top + bounding.height);
          }
          if (drawRightBoundary) {
            const x = Math.round(rawRight) + 0.5;
            ctx.moveTo(x, bounding.top);
            ctx.lineTo(x, bounding.top + bounding.height);
          }
          ctx.stroke();
          ctx.restore();
        }

        if (width >= 34) {
          ctx.font = `11px ${APP_FONT_STACK.sans}`;
          ctx.fillStyle = palette.label;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.fillText(
            US_SESSION_LABELS[session],
            (clampedLeft + clampedRight) / 2,
            bounding.top + bounding.height - 6,
          );
        }
      }

      ctx.restore();
      return true;
    },
  });

  return US_SESSION_BG_INDICATOR_NAME;
}

export function syncUsSessionBackground(
  chart: Chart,
  options: { enabled: boolean; resolvedTheme: 'dark' | 'light' },
): void {
  if (!options.enabled) {
    sessionBgRuntimeMap.delete(chart.id);
    if (chart.getIndicators({ id: US_SESSION_BG_INDICATOR_ID }).length > 0) {
      chart.removeIndicator({ id: US_SESSION_BG_INDICATOR_ID });
    }
    return;
  }

  const regName = ensureUsSessionBgIndicatorRegistered();
  const prev = sessionBgRuntimeMap.get(chart.id);
  sessionBgRuntimeMap.set(chart.id, {
    enabled: true,
    resolvedTheme: options.resolvedTheme,
    sessions: prev?.sessions ?? [],
    lastDataSig: prev?.lastDataSig ?? '',
  });

  const extendData = JSON.stringify({
    chartId: chart.id,
    theme: options.resolvedTheme,
  });

  const exists = chart.getIndicators({ id: US_SESSION_BG_INDICATOR_ID }).length > 0;
  if (!exists) {
    chart.createIndicator(
      {
        id: US_SESSION_BG_INDICATOR_ID,
        name: regName,
        shortName: '',
        paneId: 'candle_pane',
        zLevel: -100,
        visible: true,
        extendData,
        createTooltipDataSource: SUPPRESS_OVERLAY_TOOLTIP,
      },
      true,
    );
  } else {
    chart.overrideIndicator({
      id: US_SESSION_BG_INDICATOR_ID,
      name: regName,
      zLevel: -100,
      visible: true,
      extendData,
      createTooltipDataSource: SUPPRESS_OVERLAY_TOOLTIP,
    });
  }
}

/**
 * Indicator draw callbacks get the pane's bounding in chart coordinates, but
 * each pane paints on its own canvas, so y = 0 is the pane's top edge. Using
 * bounding.top as-is clips everything away in sub panes.
 */
function toPaneLocalBounding<T extends { top: number }>(bounding: T): T {
  return { ...bounding, top: 0 };
}

function ensureCustomIndicatorRegistered(): string {
  if (getSupportedIndicators().includes(CUSTOM_SCRIPT_INDICATOR_NAME)) {
    return CUSTOM_SCRIPT_INDICATOR_NAME;
  }

  registerIndicator<Record<string, number | null>, unknown, unknown>({
    name: CUSTOM_SCRIPT_INDICATOR_NAME,
    shortName: '自定义',
    series: 'normal',
    shouldOhlc: false,
    shouldFormatBigNumber: false,
    figures: [],
    shouldUpdate: () => ({ calc: true, draw: true }),
    calc: (dataList: KLineData[], indicator: Indicator<Record<string, number | null>>) => {
      const compute = (): CustomRows | Promise<CustomRows> => {
        const runtimeKey = extractRuntimeKey(indicator.extendData);
        const entry = runtimeKey ? customRuntimeMap.get(runtimeKey) : undefined;
        if (!entry) return dataList.map(() => ({}));

        indicator.shortName = entry.script.name;
        indicator.series = entry.paneType === 'overlay' ? 'price' : 'normal';

        const sepIdx = runtimeKey ? runtimeKey.indexOf('::') : -1;
        const chartId = sepIdx > 0 ? runtimeKey!.slice(0, sepIdx) : '';
        const validWarmup = chartId
          ? filterValidWarmupBars(chartIndicatorWarmupMap.get(chartId), dataList)
          : [];
        const warmupOffset = validWarmup.length;

        const toCandle = (d: KLineData): Candle => ({
          timestamp: d.timestamp,
          open: d.open,
          high: d.high,
          low: d.low,
          close: d.close,
          volume: d.volume ?? 0,
          turnover: d.turnover ?? 0,
        });
        const candles: Candle[] =
          warmupOffset > 0
            ? validWarmup.map(toCandle).concat(dataList.map(toCandle))
            : dataList.map(toCandle);

        const mySeq = ++entry.calcSeq;
        const symbolInfo: Partial<ScriptSymbolInfo> | undefined = {
          ...(entry.getSymbol?.() ?? {}),
          timeframe: entry.timeframe,
          instrument: entry.instrument,
        };

        const applyResponse = (res: ScriptRunResponse): Array<Record<string, number | null>> => {
          if (entry.calcSeq !== mySeq) {
            return dataList.map(() => ({}));
          }
          entry.lastResponse = res;

          if (!res.ok) {
            entry.compiled = undefined;
            indicator.figures = [];
            return dataList.map(() => ({}));
          }

          const trimmedResult = trimCompiledPlotResult(res.result, warmupOffset);
          entry.compiled = trimmedResult;
          indicator.shouldFormatBigNumber = trimmedResult.indicatorMeta?.format === 'volume';

          let calcLineIdx = 0;
          const figures: Array<IndicatorFigure<Record<string, number | null>>> = [];
          for (const plotSpec of trimmedResult.plots) {
            if (plotSpec.displayNone) continue;
            const overrideStyle =
              plotSpec.kind === 'line' ? entry.lineStyles?.[calcLineIdx++] : undefined;
            figures.push({
              key: plotSpec.key,
              title: `${plotSpec.title}: `,
              type: plotSpec.kind === 'histogram' ? 'bar' : 'line',
              baseValue: plotSpec.kind === 'histogram' ? plotSpec.baseValue : undefined,
              styles: () => ({
                color: overrideStyle?.color || plotSpec.color,
                size:
                  plotSpec.kind === 'line'
                    ? (overrideStyle?.size ?? plotSpec.lineWidth)
                    : 1,
              }),
            });
          }
          // Register internal high/low figures for plotcandle so klinecharts auto-scales sub-pane Y-axis,
          // plus a close legend figure (hidden from Y-axis label clutter).
          for (const cs of trimmedResult.candles ?? []) {
            figures.push(
              { key: `__scale_${cs.key}_h`, title: '', type: 'line', styles: () => ({ color: 'transparent', size: 0 }) },
              { key: `__scale_${cs.key}_l`, title: '', type: 'line', styles: () => ({ color: 'transparent', size: 0 }) },
            );
          }
          indicator.figures = figures;

          // Pre-detect plotcandle series that have non-zero bars so leading all-zero placeholder bars
          // (e.g. nz(oi, 0) before history starts) don't drag the Y-axis down to 0 and squash the candles.
          const candleHasNonZero = (trimmedResult.candles ?? []).map((cs) =>
            cs.close.some((v) => v !== null && v !== 0),
          );

          const out: Array<Record<string, number | null>> = new Array(dataList.length);
          for (let i = 0; i < dataList.length; i++) {
            const row: Record<string, number | null> = {};
            for (const p of trimmedResult.plots) {
              if (!p.displayNone) {
                row[p.key] = p.values[i] ?? null;
              }
            }
            const candlesList = trimmedResult.candles ?? [];
            for (let ci = 0; ci < candlesList.length; ci++) {
              const cs = candlesList[ci];
              const o = cs.open[i];
              const h = cs.high[i];
              const l = cs.low[i];
              const c = cs.close[i];
              const isFlatZero = candleHasNonZero[ci] && o === 0 && h === 0 && l === 0 && c === 0;
              row[`__scale_${cs.key}_h`] = isFlatZero ? null : (h ?? null);
              row[`__scale_${cs.key}_l`] = isFlatZero ? null : (l ?? null);
            }
            out[i] = row;
          }
          return out;
        };

        const lang = detectScriptLanguage(entry.script.code, entry.script.language);
        if (lang === 'pine') {
          return executeScriptAsync(entry.script.code, candles, entry.params, symbolInfo, {
            language: 'pine',
            sessionKey: runtimeKey ?? undefined,
            chartColors: readChartColors(entry.resolvedTheme),
          }).then(applyResponse);
        }

        const res = executeScript(entry.script.code, candles, entry.params, symbolInfo);
        return applyResponse(res);
      };
      const key = extractRuntimeKey(indicator.extendData);
      if (!key || !customRuntimeMap.has(key)) return compute();
      return scriptCalcQueue.schedule(key, {
        run: compute,
        key: () => {
          const latest = customRuntimeMap.get(key);
          return `${latest?.version}\0${dataList[0]?.timestamp}\0${dataList[dataList.length - 1]?.timestamp}\0${dataList.length}`;
        },
        visible: () => indicator.visible && isPageVisible(),
        blank: () => {
          // What the last run drew sits on bar positions that have moved since.
          const latest = customRuntimeMap.get(key);
          if (latest) latest.compiled = undefined;
          return dataList.map(() => ({}));
        },
        rerun: () => customRuntimeMap.get(key)?.recalc(),
      });
    },
    draw: ({ ctx, chart, indicator, bounding: paneBounding, xAxis, yAxis }) => {
      if (!indicator.visible) return true;
      const bounding = toPaneLocalBounding(paneBounding);
      const runtimeKey = extractRuntimeKey(indicator.extendData);
      const entry = runtimeKey ? customRuntimeMap.get(runtimeKey) : undefined;
      const compiled = entry?.compiled;
      if (!compiled) return true;

      const dataList = chart.getDataList();
      if (dataList.length === 0) return true;

      const visibleRange = chart.getVisibleRange();
      const from = Math.max(0, Math.floor(visibleRange.realFrom) - 1);
      const to = Math.min(dataList.length - 1, Math.ceil(visibleRange.realTo));
      if (from > to) return true;

      const barSpace = chart.getBarSpace();
      const barWidth = Math.max(1.5, Math.floor(barSpace.bar * 0.72));

      ctx.save();
      // The canvas can arrive with a dash left by an earlier figure (the dotted price line).
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.rect(bounding.left, bounding.top, bounding.width, bounding.height);
      ctx.clip();

      // 0. bgcolor strips
      drawBgColors(ctx, compiled.bgColors, from, to, bounding, xAxis, barSpace.bar);

      // 1. plotArea / fill() between seriesA and seriesB (supports per-bar dynamic color)
      for (const area of compiled.areas) {
        let segPointsA: Array<{ x: number; y: number }> = [];
        let segPointsB: Array<{ x: number; y: number }> = [];
        let segColor: string | null = null;

        const flushSegment = () => {
          if (segPointsA.length < 2) {
            segPointsA = [];
            segPointsB = [];
            segColor = null;
            return;
          }
          ctx.beginPath();
          ctx.moveTo(segPointsA[0].x, segPointsA[0].y);
          for (let k = 1; k < segPointsA.length; k++) {
            ctx.lineTo(segPointsA[k].x, segPointsA[k].y);
          }
          for (let k = segPointsB.length - 1; k >= 0; k--) {
            ctx.lineTo(segPointsB[k].x, segPointsB[k].y);
          }
          ctx.closePath();
          ctx.fillStyle = resolveColorWithAlpha(segColor ?? area.color, area.colors ? 1 : area.opacity);
          ctx.fill();
          segPointsA = [];
          segPointsB = [];
          segColor = null;
        };

        for (let i = from; i <= to; i++) {
          const va = area.a[i];
          const vb = area.b[i];
          const barColor = area.colors ? area.colors[i] : area.color;
          if (
            va === null ||
            vb === null ||
            !Number.isFinite(va) ||
            !Number.isFinite(vb) ||
            !barColor
          ) {
            flushSegment();
            continue;
          }
          const x = xAxis.convertToPixel(i);
          const ya = yAxis.convertToPixel(va);
          const yb = yAxis.convertToPixel(vb);
          if (segColor !== null && segColor !== barColor && segPointsA.length > 0) {
            // Overlap junction bar cleanly before flushing
            segPointsA.push({ x, y: ya });
            segPointsB.push({ x, y: yb });
            flushSegment();
          }
          segColor = barColor;
          segPointsA.push({ x, y: ya });
          segPointsB.push({ x, y: yb });
        }
        flushSegment();
      }

      // 2. hlines
      for (const hl of compiled.hlines) {
        const y = Math.round(yAxis.convertToPixel(hl.value)) + 0.5;
        if (y < bounding.top - 2 || y > bounding.top + bounding.height + 2) continue;
        ctx.save();
        ctx.beginPath();
        ctx.strokeStyle = resolveColorWithAlpha(hl.color);
        ctx.lineWidth = 1;
        if (hl.style === 'dashed') ctx.setLineDash([4, 4]);
        ctx.moveTo(bounding.left, y);
        ctx.lineTo(bounding.left + bounding.width, y);
        ctx.stroke();

        if (hl.label) {
          ctx.font = `10px ${APP_FONT_STACK.num}`;
          ctx.fillStyle = resolveColorWithAlpha(hl.color);
          ctx.textAlign = 'right';
          ctx.textBaseline = 'bottom';
          ctx.fillText(hl.label, bounding.left + bounding.width - 6, y - 2);
        }
        ctx.restore();
      }

      // 2.5. Pine boxes (box.new)
      drawPineBoxes(ctx, compiled.boxes, dataList, bounding, xAxis, yAxis, barSpace.bar);

      // 2.8. Pine plotcandle / plotbar
      drawPlotCandles(ctx, compiled.candles, from, to, xAxis, yAxis, barWidth);

      // 3. histograms & columns
      for (const p of compiled.plots) {
        if (p.kind !== 'histogram' || p.displayNone) continue;
        const baseY = yAxis.convertToPixel(p.baseValue);
        const isThinHist = p.plotStyle === 'histogram';
        const colW = isThinHist ? Math.max(1.5, Math.min(3, barWidth * 0.3)) : barWidth;
        for (let i = from; i <= to; i++) {
          const v = p.values[i];
          if (v === null || !Number.isFinite(v)) continue;
          const x = xAxis.convertToPixel(i);
          const y = yAxis.convertToPixel(v);
          const perBarColor = p.colors?.[i];
          ctx.fillStyle = resolveColorWithAlpha(
            perBarColor ?? (v >= p.baseValue ? p.upColor : p.downColor),
          );
          const topY = Math.min(y, baseY);
          const h = Math.max(1, Math.abs(baseY - y));
          ctx.fillRect(x - colW / 2, topY, colW, h);
        }
      }

      // 4. lines (supports per-bar dynamic color + Pine plot styles)
      let drawLineIdx = 0;
      for (const p of compiled.plots) {
        if (p.kind !== 'line' || p.displayNone) continue;
        const overrideStyle = entry.lineStyles?.[drawLineIdx++];
        const defaultColor = overrideStyle?.color || p.color;
        const lineWidth = overrideStyle?.size ?? p.lineWidth;
        const strokeStyle = overrideStyle?.style ?? p.style;
        const plotStyle = p.plotStyle ?? 'line';

        ctx.save();
        ctx.lineWidth = lineWidth;
        if (strokeStyle === 'dashed') ctx.setLineDash([5, 4]);

        if (plotStyle === 'circles' || plotStyle === 'cross') {
          const r = Math.max(2, lineWidth * 1.4);
          for (let i = from; i <= to; i++) {
            const v = p.values[i];
            if (v === null || !Number.isFinite(v)) continue;
            const c = resolveColorWithAlpha((overrideStyle?.color ? undefined : p.colors?.[i]) ?? defaultColor);
            const x = xAxis.convertToPixel(i);
            const y = yAxis.convertToPixel(v);
            if (plotStyle === 'circles') {
              ctx.fillStyle = c;
              ctx.beginPath();
              ctx.arc(x, y, r, 0, Math.PI * 2);
              ctx.fill();
            } else {
              ctx.strokeStyle = c;
              ctx.beginPath();
              ctx.moveTo(x - r, y);
              ctx.lineTo(x + r, y);
              ctx.moveTo(x, y - r);
              ctx.lineTo(x, y + r);
              ctx.stroke();
            }
          }
          ctx.restore();
          continue;
        }

        const isStep = plotStyle === 'stepline' || plotStyle === 'steplinebr';
        const hasDynamicColors = !overrideStyle?.color && Boolean(p.colors?.some((c) => c && c !== defaultColor));

        if (!hasDynamicColors) {
          ctx.strokeStyle = resolveColorWithAlpha(defaultColor);
          ctx.beginPath();
          let started = false;
          let prevY = 0;
          for (let i = from; i <= to; i++) {
            const v = p.values[i];
            if (v === null || !Number.isFinite(v)) {
              started = false;
              continue;
            }
            const x = xAxis.convertToPixel(i);
            const y = yAxis.convertToPixel(v);
            if (!started) {
              ctx.moveTo(x, y);
              started = true;
            } else {
              if (isStep) ctx.lineTo(x, prevY);
              ctx.lineTo(x, y);
            }
            prevY = y;
          }
          ctx.stroke();
        } else {
          let prevX = 0;
          let prevY = 0;
          let hasPrev = false;
          for (let i = from; i <= to; i++) {
            const v = p.values[i];
            if (v === null || !Number.isFinite(v)) {
              hasPrev = false;
              continue;
            }
            const x = xAxis.convertToPixel(i);
            const y = yAxis.convertToPixel(v);
            const segColor = resolveColorWithAlpha(p.colors?.[i] ?? defaultColor);
            if (hasPrev) {
              ctx.strokeStyle = segColor;
              ctx.beginPath();
              ctx.moveTo(prevX, prevY);
              if (isStep) ctx.lineTo(x, prevY);
              ctx.lineTo(x, y);
              ctx.stroke();
            }
            prevX = x;
            prevY = y;
            hasPrev = true;
          }
        }
        ctx.restore();
      }

      // 4.5. Pine lines (line.new)
      drawPineLinefills(ctx, compiled.linefills, dataList, bounding, xAxis, yAxis, barSpace.bar);
      drawPineLines(ctx, compiled.lines, dataList, bounding, xAxis, yAxis, barSpace.bar);
      drawPinePolylines(ctx, compiled.polylines, dataList, xAxis, yAxis, barSpace.bar);

      // 5. markers (plotMarker / plotLabel / plotshape / plotchar / strategy fills)
      const isLineSeries = chart.getStyles().candle.type === 'area';
      const extremeBoxes = entry.paneType === 'overlay'
        ? getHighLowLabelBoxes(chart, ctx, xAxis, yAxis, isLineSeries)
        : [];
      for (const m of compiled.markers) {
        if (m.offChart) continue;
        const firstLine = compiled.plots.find((p) => p.kind === 'line' && !p.displayNone);
        ctx.font = `600 ${m.fontSize ?? 11}px ${APP_FONT_STACK.num}`;
        const widthCache = new Map<string, number>();
        const halfWidthOf = (text: string): number => {
          let w = widthCache.get(text);
          if (w === undefined) {
            w = ctx.measureText(text).width / 2;
            widthCache.set(text, w);
          }
          return w;
        };
        const space = Math.max(0.05, barSpace.bar);
        let lastLabelRight = -Infinity;
        for (let i = 0; i <= to; i++) {
          if (!m.condition[i]) continue;
          const text = m.texts ? (m.texts[i] ?? '') : m.text;
          const halfWidth = text ? halfWidthOf(text) : 0;
          if (text) {
            const gridX = i * space;
            if (gridX - halfWidth < lastLabelRight + MARKER_LABEL_GAP_PX) continue;
            lastLabelRight = gridX + halfWidth;
          }
          if (i < from) continue;
          const x = xAxis.convertToPixel(i);
          const loc = m.location ?? m.position;
          let y: number;
          if (loc === 'absolute' && m.values && m.values[i] !== null && m.values[i] !== undefined) {
            y = yAxis.convertToPixel(m.values[i]!);
          } else if (loc === 'top') {
            y = bounding.top + 14;
          } else if (loc === 'bottom') {
            y = bounding.top + bounding.height - 14;
          } else {
            let anchorVal: number;
            if (entry.paneType === 'overlay' && isLineSeries) {
              const reach = Math.ceil(halfWidth / space);
              const lo = Math.max(0, i - reach);
              const hi = Math.min(dataList.length - 1, i + reach);
              anchorVal = dataList[i].close;
              for (let j = lo; j <= hi; j++) {
                const c = dataList[j].close;
                anchorVal = m.position === 'aboveBar' ? Math.max(anchorVal, c) : Math.min(anchorVal, c);
              }
            } else if (entry.paneType === 'overlay') {
              const bar = dataList[i];
              anchorVal = m.position === 'aboveBar' ? bar.high : bar.low;
            } else {
              const plotVal = firstLine?.values[i];
              anchorVal =
                typeof plotVal === 'number' && Number.isFinite(plotVal) ? plotVal : 50;
            }
            const basePx = yAxis.convertToPixel(anchorVal);
            const offset = m.shape === 'none' ? 5 : 14;
            y = m.position === 'aboveBar' ? basePx - offset : basePx + offset;
          }

          const textTop = m.position === 'aboveBar' ? y - 7 - (m.fontSize ?? 11) : y + 7;
          const textBottom = textTop + (m.fontSize ?? 11) + 2;
          if (
            text &&
            (x - halfWidth < bounding.left || x + halfWidth > bounding.left + bounding.width)
          ) {
            continue;
          }
          if (
            text &&
            extremeBoxes.some(
              (b) =>
                x + halfWidth > b.left &&
                x - halfWidth < b.right &&
                textBottom > b.top &&
                textTop < b.bottom,
            )
          ) {
            continue;
          }
          const barColor = m.colors?.[i] ?? m.color;
          const barTextColor = m.textColors?.[i] ?? barColor;
          drawRichMarkerShape(
            ctx,
            m.shape,
            x,
            y,
            barColor,
            barTextColor,
            text,
            m.position,
            m.fontSize,
            m.size,
          );
        }
      }

      // 6. Pine labels (label.new)
      drawPineLabels(
        ctx,
        compiled.labels,
        dataList,
        bounding,
        xAxis,
        yAxis,
        barSpace.bar,
        entry.paneType === 'overlay',
        isLineSeries,
        extremeBoxes,
      );

      // 7. Pine barcolor (overlay only)
      if (entry.paneType === 'overlay') {
        drawBarColors(ctx, compiled.barColors, dataList, from, to, xAxis, yAxis, barWidth);
      }

      // 8. Pine tables (table.new)
      drawPineTables(ctx, compiled.tables, bounding);

      ctx.restore();
      return true;
    },
  });

  return CUSTOM_SCRIPT_INDICATOR_NAME;
}

const SUPPRESS_OVERLAY_TOOLTIP = () => ({
  name: '',
  calcParamsText: '',
  legends: [],
  features: [],
});

interface VolOverlayExtendData {
  upColor?: string;
  downColor?: string;
  noChangeColor?: string;
  suppressed?: boolean;
}

function parseVolOverlayExtendData(extendData: unknown): VolOverlayExtendData {
  if (typeof extendData === 'string') {
    try {
      const parsed = JSON.parse(extendData) as VolOverlayExtendData | null;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  if (extendData && typeof extendData === 'object') {
    return extendData as VolOverlayExtendData;
  }
  return {};
}

function ensureVolOverlayIndicatorRegistered(): string {
  if (getSupportedIndicators().includes(VOL_OVERLAY_INDICATOR_NAME)) {
    return VOL_OVERLAY_INDICATOR_NAME;
  }

  registerIndicator<Record<string, number | null>, unknown, unknown>({
    name: VOL_OVERLAY_INDICATOR_NAME,
    shortName: '',
    series: 'normal',
    shouldOhlc: false,
    shouldFormatBigNumber: false,
    zLevel: -150,
    figures: [],
    shouldUpdate: () => ({ calc: false, draw: true }),
    calc: () => [],
    draw: ({ ctx, chart, indicator, bounding, xAxis }) => {
      if (!indicator.visible) return true;
      const cfg = parseVolOverlayExtendData(indicator.extendData);
      if (cfg.suppressed) return true;

      const dataList = chart.getDataList();
      if (dataList.length === 0) return true;

      const visibleRange = chart.getVisibleRange();
      const visFrom = Math.max(0, Math.floor(visibleRange.from));
      const visTo = Math.min(dataList.length - 1, Math.ceil(visibleRange.to));
      if (visFrom > visTo) return true;

      let maxVol = 0;
      for (let i = visFrom; i <= visTo; i++) {
        const vol = dataList[i]?.volume;
        if (typeof vol === 'number' && Number.isFinite(vol) && vol > maxVol) {
          maxVol = vol;
        }
      }
      if (maxVol <= 0) return true;

      const drawFrom = Math.max(0, visFrom - 1);
      const drawTo = Math.min(dataList.length - 1, visTo + 1);
      const barStyle = chart.getStyles()?.candle?.bar;
      const fallbackBar = typeof barStyle === 'object' && barStyle !== null ? barStyle : null;
      const upColor =
        cfg.upColor ||
        (fallbackBar?.upColor ? hexToRgba(fallbackBar.upColor, 0.24) : 'rgba(18, 184, 134, 0.24)');
      const downColor =
        cfg.downColor ||
        (fallbackBar?.downColor ? hexToRgba(fallbackBar.downColor, 0.24) : 'rgba(242, 54, 69, 0.24)');
      const noChangeColor =
        cfg.noChangeColor ||
        (fallbackBar?.noChangeColor
          ? hexToRgba(fallbackBar.noChangeColor, 0.24)
          : 'rgba(104, 104, 109, 0.24)');

      const barSpace = chart.getBarSpace();
      const barWidth = Math.max(1, barSpace.gapBar);
      const maxBarHeight = bounding.height * VOL_OVERLAY_MAX_HEIGHT_RATIO;
      const bottomY = bounding.top + bounding.height;

      ctx.save();
      ctx.beginPath();
      ctx.rect(bounding.left, bounding.top, bounding.width, bounding.height);
      ctx.clip();

      for (let i = drawFrom; i <= drawTo; i++) {
        const bar = dataList[i];
        const vol = bar?.volume;
        if (typeof vol !== 'number' || !Number.isFinite(vol) || vol <= 0) continue;
        const h = Math.min(maxBarHeight, Math.max(1, (vol / maxVol) * maxBarHeight));
        const x = xAxis.convertToPixel(i);
        ctx.fillStyle =
          bar.close > bar.open
            ? upColor
            : bar.close < bar.open
              ? downColor
              : noChangeColor;
        ctx.fillRect(x - barWidth / 2, bottomY - h, barWidth, h);
      }

      ctx.restore();
      return true;
    },
  });

  return VOL_OVERLAY_INDICATOR_NAME;
}

function ensureFundamentalIndicatorRegistered(): string {
  if (getSupportedIndicators().includes(FUNDAMENTAL_SUB_INDICATOR_NAME)) {
    return FUNDAMENTAL_SUB_INDICATOR_NAME;
  }

  registerIndicator<Record<string, number | null>, unknown, unknown>({
    name: FUNDAMENTAL_SUB_INDICATOR_NAME,
    shortName: '基本面',
    series: 'normal',
    shouldOhlc: false,
    shouldFormatBigNumber: false,
    figures: [],
    shouldUpdate: () => ({ calc: true, draw: true }),
    calc: (dataList: KLineData[], indicator: Indicator<Record<string, number | null>>) => {
      const runtimeKey = extractRuntimeKey(indicator.extendData);
      const entry = runtimeKey ? fundamentalRuntimeMap.get(runtimeKey) : undefined;
      if (!entry) return dataList.map(() => ({}));

      indicator.shortName = entry.meta.shortTitle;
      indicator.shouldFormatBigNumber = entry.meta.formatKind === 'money';
      indicator.precision = entry.meta.formatKind === 'money' ? 0 : 2;

      const candles = dataList.map((d) => ({
        timestamp: d.timestamp,
        close: d.close,
      }));
      const computed = computeFundamentalSeries(
        entry.metricName,
        candles,
        entry.fundamentalsEntry,
        entry.periodMode,
      );
      entry.computed = computed;

      indicator.figures =
        computed.status === 'ok'
          ? [
              {
                key: 'value',
                title: `${entry.meta.shortTitle}: `,
                type: entry.displayStyle === 'bar' ? 'bar' : 'line',
                baseValue: entry.displayStyle === 'bar' ? 0 : undefined,
                styles: () => ({
                  color: entry.color,
                  size: entry.lineWidth,
                }),
              },
            ]
          : [];

      const out: Array<Record<string, number | null>> = new Array(dataList.length);
      for (let i = 0; i < dataList.length; i++) {
        out[i] = { value: computed.values[i] ?? null };
      }
      return out;
    },
    draw: ({ ctx, chart, indicator, bounding: paneBounding, xAxis, yAxis }) => {
      if (!indicator.visible) return true;
      const bounding = toPaneLocalBounding(paneBounding);
      const runtimeKey = extractRuntimeKey(indicator.extendData);
      const entry = runtimeKey ? fundamentalRuntimeMap.get(runtimeKey) : undefined;
      const computed = entry?.computed;
      if (!entry || !computed) return true;

      const isDark = entry.resolvedTheme === 'dark';

      ctx.save();
      ctx.beginPath();
      ctx.rect(bounding.left, bounding.top, bounding.width, bounding.height);
      ctx.clip();

      if (computed.status !== 'ok') {
        const msg = computed.statusMessage ?? '暂无基本面数据';
        ctx.font = `12px ${APP_FONT_STACK.sans}`;
        ctx.fillStyle = isDark ? 'rgba(156, 156, 160, 0.72)' : 'rgba(95, 96, 98, 0.75)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(msg, bounding.left + bounding.width / 2, bounding.top + bounding.height / 2);
        ctx.restore();
        return true;
      }

      const dataList = chart.getDataList();
      if (dataList.length === 0) {
        ctx.restore();
        return true;
      }

      const visibleRange = chart.getVisibleRange();
      const from = Math.max(0, Math.floor(visibleRange.from) - 1);
      const to = Math.min(dataList.length - 1, Math.ceil(visibleRange.to) + 1);
      if (from > to) {
        ctx.restore();
        return true;
      }

      const barSpace = chart.getBarSpace();
      const { downColor } = getMarketUpDownColors(entry.colorScheme, isDark);

      const drawZeroLine = () => {
        const zeroY = Math.round(yAxis.convertToPixel(0)) + 0.5;
        if (zeroY < bounding.top || zeroY > bounding.top + bounding.height) return;
        ctx.save();
        ctx.beginPath();
        ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(23, 24, 26, 0.14)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.moveTo(bounding.left, zeroY);
        ctx.lineTo(bounding.left + bounding.width, zeroY);
        ctx.stroke();
        ctx.restore();
      };

      const hasNegative = computed.values.some((v) => typeof v === 'number' && v < 0);
      if (entry.meta.signed || hasNegative) {
        drawZeroLine();
      }

      const stepBlocks =
        entry.displayStyle === 'step'
          ? computed.blocks.filter((b) => !b.isEvent && b.endIdx < dataList.length)
          : [];
      if (stepBlocks.length > 0) {
        // Step line: each report holds its value from its period end to the next
        // one; a diamond marks every report with value / change / period above it.
        const pts = stepBlocks.map((b) => ({
          x: xAxis.convertToPixel(b.endIdx),
          y: yAxis.convertToPixel(b.value),
          blk: b,
        }));
        const endX = xAxis.convertToPixel(dataList.length - 1) + barSpace.halfBar;
        const left = bounding.left;
        const right = bounding.left + bounding.width;

        ctx.save();
        ctx.beginPath();
        ctx.strokeStyle = entry.color;
        ctx.lineWidth = Math.max(1.5, entry.lineWidth);
        ctx.lineJoin = 'miter';
        if (entry.lineStyle === 'dashed') ctx.setLineDash([5, 4]);
        pts.forEach((p, k) => {
          const sx = Math.round(p.x) + 0.5;
          if (k === 0) ctx.moveTo(sx, p.y);
          else ctx.lineTo(sx, p.y);
          const nx = k + 1 < pts.length ? Math.round(pts[k + 1].x) + 0.5 : endX;
          ctx.lineTo(nx, p.y);
        });
        ctx.stroke();
        ctx.restore();

        const textMain = isDark ? 'rgba(236, 236, 237, 0.92)' : 'rgba(20, 21, 24, 0.9)';
        const textSub = isDark ? 'rgba(156, 156, 160, 0.9)' : 'rgba(90, 96, 109, 0.9)';
        const LINE_H = 14;
        const showLabels = bounding.height >= 90;
        const fmtValue = (v: number) =>
          formatFundamentalLegendValue(v, entry.meta.formatKind, computed.currency, entry.unitMode, entry.meta.signed);
        const showChange = entry.meta.formatKind === 'money' || entry.meta.formatKind === 'eps';
        let lastLabelRight = -Infinity;

        pts.forEach((p, k) => {
          if (p.x < left - 80 || p.x > right + 80) return;
          const cx = Math.round(p.x) + 0.5;
          const cy = Math.round(p.y) + 0.5;
          // Halo + diamond
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(Math.PI / 4);
          ctx.fillStyle = hexToRgba(entry.color, isDark ? 0.28 : 0.2);
          ctx.fillRect(-7, -7, 14, 14);
          ctx.fillStyle = entry.color;
          ctx.fillRect(-4, -4, 8, 8);
          ctx.restore();

          if (!showLabels) return;
          const prev = k > 0 ? pts[k - 1].blk.value : null;
          const lines: Array<{ text: string; main: boolean }> = [{ text: fmtValue(p.blk.value), main: true }];
          if (showChange && prev !== null && prev !== 0) {
            const pct = ((p.blk.value - prev) / Math.abs(prev)) * 100;
            lines.push({ text: `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`, main: false });
          }
          lines.push({ text: p.blk.label, main: false });

          // The label sits right of the diamond, over (or under) its own flat
          // segment: the line never passes through that box.
          const segEnd = k + 1 < pts.length ? pts[k + 1].x : right;
          const lx = Math.max(cx + 9, lastLabelRight + 8);
          const maxW = Math.min(segEnd, right) - 6 - lx;
          const top = bounding.top + 20;
          const bottom = bounding.top + bounding.height - 2;
          const roomAbove = cy - 6 - top;
          const roomBelow = bottom - (cy + 6);
          const fit = (n: number) => n * LINE_H <= Math.max(roomAbove, roomBelow);
          while (lines.length > 1 && !fit(lines.length)) lines.splice(lines.length - 1, 1);
          if (!fit(lines.length)) return;
          const measure = (l: { text: string; main: boolean }) => {
            ctx.font = l.main ? `600 11px ${APP_FONT_STACK.num}` : `11px ${APP_FONT_STACK.num}`;
            return ctx.measureText(l.text).width;
          };
          while (lines.length > 0 && Math.max(...lines.map(measure)) > maxW) lines.splice(lines.length - 1, 1);
          if (lines.length === 0) return;
          const blockH = lines.length * LINE_H;
          const startY = blockH <= roomAbove ? cy - 6 - blockH : cy + 6;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          let w = 0;
          lines.forEach((l, i) => {
            w = Math.max(w, measure(l));
            ctx.fillStyle = l.main ? textMain : textSub;
            ctx.fillText(l.text, lx, startY + i * LINE_H + 1);
          });
          lastLabelRight = lx + w;
        });
      } else if (entry.displayStyle === 'bar' && computed.blocks.length > 0) {
        const baseY = yAxis.convertToPixel(0);
        const boundBottom = bounding.top + bounding.height;

        for (const blk of computed.blocks) {
          if (blk.endIdx < from || blk.startIdx > to) continue;

          let leftPx: number;
          let rightPx: number;
          if (blk.isEvent) {
            const cx = xAxis.convertToPixel(blk.startIdx);
            const w = Math.max(8, Math.min(22, barSpace.bar * 0.85));
            leftPx = cx - w / 2;
            rightPx = cx + w / 2;
          } else {
            const rawLeft =
              blk.startIdx > 0
                ? (xAxis.convertToPixel(blk.startIdx - 1) + xAxis.convertToPixel(blk.startIdx)) / 2
                : xAxis.convertToPixel(blk.startIdx) - barSpace.halfBar;
            const rawRight =
              blk.endIdx < dataList.length - 1
                ? (xAxis.convertToPixel(blk.endIdx) + xAxis.convertToPixel(blk.endIdx + 1)) / 2
                : xAxis.convertToPixel(blk.endIdx) + barSpace.halfBar;
            const spanW = rawRight - rawLeft;
            const inset = Math.min(3, Math.max(0.5, spanW * 0.05));
            leftPx = rawLeft + inset;
            rightPx = rawRight - inset;
            if (rightPx - leftPx < 2) {
              const cx = (rawLeft + rawRight) / 2;
              leftPx = cx - 1;
              rightPx = cx + 1;
            }
          }

          const valY = yAxis.convertToPixel(blk.value);
          const clampedBaseY = Math.max(bounding.top, Math.min(boundBottom, baseY));
          const topY = Math.min(valY, clampedBaseY);
          const botY = Math.max(valY, clampedBaseY);
          const barH = Math.max(1.5, botY - topY);
          const barW = Math.max(2, rightPx - leftPx);

          const isNeg = entry.meta.signed && blk.value < 0;
          const barColor = isNeg ? downColor : entry.color;

          // Subtle filled column body
          ctx.fillStyle = hexToRgba(barColor, isDark ? 0.32 : 0.24);
          ctx.fillRect(leftPx, topY, barW, barH);

          // Crisp border outline + accentuated edge at value level
          ctx.strokeStyle = hexToRgba(barColor, isDark ? 0.72 : 0.65);
          ctx.lineWidth = 1;
          ctx.strokeRect(
            Math.round(leftPx) + 0.5,
            Math.round(topY) + 0.5,
            Math.max(1, Math.round(barW) - 1),
            Math.max(1, Math.round(barH) - 1),
          );

          const capY = blk.value >= 0 ? topY : botY - 2;
          ctx.fillStyle = barColor;
          ctx.fillRect(leftPx, capY, barW, 2);

          // Compact period tag inside wide fiscal columns
          if (!blk.isEvent && barW >= 36 && bounding.height >= 44) {
            const visibleLeft = Math.max(bounding.left, leftPx);
            const visibleRight = Math.min(bounding.left + bounding.width, rightPx);
            if (visibleRight - visibleLeft >= 30) {
              ctx.font = `500 10px ${APP_FONT_STACK.num}`;
              ctx.fillStyle = isDark ? 'rgba(228, 228, 232, 0.68)' : 'rgba(45, 46, 48, 0.66)';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'bottom';
              const labelY = Math.min(boundBottom - 3, Math.max(bounding.top + 14, botY - 3));
              ctx.fillText(blk.label, (visibleLeft + visibleRight) / 2, labelY);
            }
          }
        }

        // Subtle dashed carry-forward guide after last reported fiscal block
        const lastBlk = computed.blocks[computed.blocks.length - 1];
        if (
          lastBlk &&
          !lastBlk.isEvent &&
          lastBlk.endIdx < dataList.length - 1 &&
          computed.latestValue !== null
        ) {
          const startX =
            (xAxis.convertToPixel(lastBlk.endIdx) + xAxis.convertToPixel(lastBlk.endIdx + 1)) / 2;
          const endX = xAxis.convertToPixel(dataList.length - 1) + barSpace.halfBar;
          if (endX > startX + 2) {
            const y = Math.round(yAxis.convertToPixel(computed.latestValue)) + 0.5;
            const guideColor =
              entry.meta.signed && computed.latestValue < 0 ? downColor : entry.color;
            ctx.save();
            ctx.beginPath();
            ctx.strokeStyle = hexToRgba(guideColor, 0.55);
            ctx.lineWidth = 1;
            ctx.setLineDash([4, 3]);
            ctx.moveTo(startX, y);
            ctx.lineTo(Math.min(bounding.left + bounding.width, endX), y);
            ctx.stroke();
            ctx.restore();
          }
        }
      } else {
        // Line / step-line mode with soft gradient fill
        const segments: Array<Array<{ x: number; y: number }>> = [];
        let current: Array<{ x: number; y: number }> = [];
        for (let i = from; i <= to; i++) {
          const v = computed.values[i];
          if (v === null || !Number.isFinite(v)) {
            if (current.length > 0) {
              segments.push(current);
              current = [];
            }
            continue;
          }
          current.push({
            x: xAxis.convertToPixel(i),
            y: yAxis.convertToPixel(v),
          });
        }
        if (current.length > 0) segments.push(current);

        const bottomPx = bounding.top + bounding.height;
        const grad = ctx.createLinearGradient(0, bounding.top, 0, bottomPx);
        grad.addColorStop(0, hexToRgba(entry.color, isDark ? 0.2 : 0.15));
        grad.addColorStop(1, hexToRgba(entry.color, 0.01));

        for (const seg of segments) {
          if (seg.length >= 2) {
            ctx.beginPath();
            ctx.moveTo(seg[0].x, bottomPx);
            for (const pt of seg) {
              ctx.lineTo(pt.x, pt.y);
            }
            ctx.lineTo(seg[seg.length - 1].x, bottomPx);
            ctx.closePath();
            ctx.fillStyle = grad;
            ctx.fill();
          }

          ctx.save();
          ctx.beginPath();
          ctx.strokeStyle = entry.color;
          ctx.lineWidth = entry.lineWidth;
          if (entry.lineStyle === 'dashed') ctx.setLineDash([5, 4]);
          ctx.moveTo(seg[0].x, seg[0].y);
          for (let k = 1; k < seg.length; k++) {
            ctx.lineTo(seg[k].x, seg[k].y);
          }
          ctx.stroke();
          ctx.restore();
        }

        // Report-date anchor dots for period-based line metrics (margins, etc.)
        if (computed.blocks.length > 0) {
          for (const blk of computed.blocks) {
            if (blk.endIdx < from || blk.endIdx > to) continue;
            const cx = xAxis.convertToPixel(blk.endIdx);
            const cy = yAxis.convertToPixel(blk.value);
            ctx.beginPath();
            ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
            ctx.fillStyle = entry.color;
            ctx.fill();
          }
        }
      }

      ctx.restore();
      return true;
    },
  });

  return FUNDAMENTAL_SUB_INDICATOR_NAME;
}

const EMPTY_SUB_PANE_TICKS = (): AxisTick[] => [];
const DEFAULT_SUB_PANE_TICKS = ({ defaultTicks }: { defaultTicks: AxisTick[] }): AxisTick[] =>
  defaultTicks;

export interface SubPaneRect {
  top: number;
  left: number;
  width: number;
  height: number;
  collapsed: boolean;
}

export interface IndicatorLegendItem {
  label: string;
  value: string;
  color?: string;
}

/**
 * Indicators on `chart` that own a sub-pane, in pane order. One merged into another
 * indicator's pane owns none (unless that indicator is not on the chart).
 */
function subPaneHostsOnChart(
  chart: Chart,
  indicators: IndicatorInstance[],
  volumeDisplayMode?: VolumeDisplayMode,
): IndicatorInstance[] {
  const existingIds = new Set(chart.getIndicators().map((ind) => ind.id));
  return listSubPaneHosts(
    indicators.filter((ind) => existingIds.has(ind.instanceId)),
    volumeDisplayMode,
  );
}

export function applySubPaneLayoutOnChart(
  chart: Chart,
  indicators: IndicatorInstance[],
  containerHeight?: number,
  volumeDisplayMode?: VolumeDisplayMode,
  unitMode: 'cn' | 'intl' = 'cn',
  minCandleShare?: number,
): void {
  const subIndicators = subPaneHostsOnChart(chart, indicators, volumeDisplayMode);
  if (subIndicators.length === 0) return;

  const effectiveContainerHeight = containerHeight ?? chart.getSize()?.height ?? 0;
  const targetHeights = resolveAppliedSubPaneHeights(subIndicators, effectiveContainerHeight, {
    minCandleShare,
  });

  subIndicators.forEach((ind, subIdx) => {
    const paneId = `sub_${ind.instanceId}`;
    const targetHeight = targetHeights.get(ind.instanceId);
    if (targetHeight === undefined) return;
    const rawOpts = chart.getPaneOptions(paneId);
    if (!rawOpts || Array.isArray(rawOpts)) return;
    const opts = rawOpts as PaneOptions;
    const targetOrder = subIdx + 1;
    const collapsed = Boolean(ind.paneCollapsed);

    if (collapsed) {
      if (
        opts.state !== 'minimize' ||
        opts.minHeight !== COLLAPSED_SUB_PANE_HEIGHT ||
        opts.dragEnabled !== false ||
        opts.order !== targetOrder
      ) {
        chart.setPaneOptions({
          id: paneId,
          state: 'minimize',
          minHeight: COLLAPSED_SUB_PANE_HEIGHT,
          dragEnabled: false,
          order: targetOrder,
        });
        chart.overrideYAxis({
          paneId,
          createTicks: EMPTY_SUB_PANE_TICKS,
        });
      }
      return;
    }

    const wasMinimized = opts.state !== 'normal';
    if (
      wasMinimized ||
      opts.minHeight !== MIN_SUB_PANE_HEIGHT ||
      opts.dragEnabled !== true ||
      Math.abs((opts.height ?? 0) - targetHeight) >= 1 ||
      opts.order !== targetOrder
    ) {
      chart.setPaneOptions({
        id: paneId,
        state: 'normal',
        minHeight: MIN_SUB_PANE_HEIGHT,
        height: targetHeight,
        dragEnabled: true,
        order: targetOrder,
      });
    }
    if (ind.kind === 'fundamental') {
      const meta = getFundamentalMeta(ind.name);
      if (meta) {
        chart.overrideYAxis({
          paneId,
          createTicks: ({ defaultTicks }) =>
            defaultTicks.map((t) => ({
              ...t,
              text: formatFundamentalAxisValue(Number(t.value), meta.formatKind, unitMode),
            })),
        });
      }
    } else if (wasMinimized) {
      chart.overrideYAxis({
        paneId,
        createTicks: DEFAULT_SUB_PANE_TICKS,
      });
    }
  });
}

export function captureSubPaneHeights(
  chart: Chart,
  indicators: IndicatorInstance[],
  volumeDisplayMode?: VolumeDisplayMode,
): Record<string, number> {
  const captured: Record<string, number> = {};
  for (const ind of subPaneHostsOnChart(chart, indicators, volumeDisplayMode)) {
    if (ind.paneCollapsed) continue;
    const paneId = `sub_${ind.instanceId}`;
    const rawOpts = chart.getPaneOptions(paneId);
    const opts = rawOpts && !Array.isArray(rawOpts) ? (rawOpts as PaneOptions) : null;
    const bounding = chart.getSize(paneId, 'root');
    const rawH =
      typeof opts?.height === 'number' && Number.isFinite(opts.height) && opts.height > 0
        ? opts.height
        : bounding?.height;
    const sanitized = sanitizePaneHeight(rawH);
    if (sanitized !== undefined) {
      captured[ind.instanceId] = sanitized;
    }
  }
  return captured;
}

export function measureSubPaneRects(
  chart: Chart,
  indicators: IndicatorInstance[],
  volumeDisplayMode?: VolumeDisplayMode,
): Record<string, SubPaneRect> {
  const rects: Record<string, SubPaneRect> = {};
  for (const ind of subPaneHostsOnChart(chart, indicators, volumeDisplayMode)) {
    const paneId = `sub_${ind.instanceId}`;
    const root = chart.getSize(paneId, 'root');
    if (!root || root.height <= 0) continue;
    const main = chart.getSize(paneId, 'main');
    rects[ind.instanceId] = {
      top: Math.round(root.top),
      left: Math.round(main?.left ?? 0),
      width: Math.round(main?.width ?? root.width),
      height: Math.round(root.height),
      collapsed: Boolean(ind.paneCollapsed),
    };
  }
  return rects;
}

export function getIndicatorLegendValues(
  chart: Chart,
  instanceId: string,
  dataIndex: number,
): IndicatorLegendItem[] {
  const ind = chart.getIndicators({ id: instanceId })[0];
  if (!ind || !ind.visible || !Array.isArray(ind.result)) return [];

  if (ind.name === FUNDAMENTAL_SUB_INDICATOR_NAME) {
    const runtimeKey = extractRuntimeKey(ind.extendData);
    const entry = runtimeKey ? fundamentalRuntimeMap.get(runtimeKey) : undefined;
    const computed = entry?.computed;
    if (!entry || !computed || computed.status !== 'ok') return [];
    const val =
      dataIndex >= 0 && dataIndex < computed.values.length
        ? (computed.values[dataIndex] ?? computed.latestValue)
        : computed.latestValue;
    if (typeof val !== 'number' || !Number.isFinite(val)) return [];
    const periodLabel =
      dataIndex >= 0 && dataIndex < computed.periodLabels.length
        ? (computed.periodLabels[dataIndex] ?? computed.latestLabel)
        : computed.latestLabel;
    const { downColor } = getMarketUpDownColors(
      entry.colorScheme,
      entry.resolvedTheme === 'dark',
    );
    const color = entry.meta.signed && val < 0 ? downColor : entry.color;
    return [
      {
        label: periodLabel || entry.meta.shortTitle,
        value: formatFundamentalLegendValue(
          val,
          entry.meta.formatKind,
          computed.currency,
          entry.unitMode,
          entry.meta.signed,
        ),
        color,
      },
    ];
  }

  if (dataIndex < 0 || dataIndex >= ind.result.length) return [];

  const row = (ind.result[dataIndex] ?? {}) as Record<string, unknown>;
  const prevRow = (dataIndex > 0 ? ind.result[dataIndex - 1] : null) as Record<string, unknown> | null;
  const nextRow = (dataIndex + 1 < ind.result.length ? ind.result[dataIndex + 1] : null) as Record<string, unknown> | null;
  const defaultIndStyles = chart.getStyles().indicator;
  const barSpace = chart.getBarSpace();
  const items: IndicatorLegendItem[] = [];
  let lineIdx = 0;

  for (const fig of ind.figures ?? []) {
    if (fig.key.startsWith('__scale_')) continue;
    const isLine = !fig.type || fig.type === 'line';
    const curLineIdx = isLine ? lineIdx++ : -1;
    const rawVal = row[fig.key];
    if (typeof rawVal !== 'number' || !Number.isFinite(rawVal)) continue;

    const rawLabel = (fig.title ?? fig.key).replace(/[:：\s]+$/g, '').trim();
    const label = !rawLabel
      ? fig.key.toUpperCase()
      : rawLabel.toUpperCase() === 'VOLUME'
        ? 'VOL'
        : rawLabel;

    let formatted: string;
    if (ind.shouldFormatBigNumber) {
      formatted =
        rawVal < 0
          ? `-${formatVolumeCompact(Math.abs(rawVal))}`
          : formatVolumeCompact(rawVal);
    } else {
      const prec = Math.max(0, Math.min(6, Number.isFinite(ind.precision) ? ind.precision : 2));
      formatted = rawVal.toFixed(prec);
    }

    let color: string | undefined;
    if (typeof fig.styles === 'function') {
      try {
        const styled = fig.styles({
          data: { prev: prevRow, current: row, next: nextRow },
          indicator: ind,
          barSpace,
          defaultStyles: defaultIndStyles,
        });
        if (typeof styled?.color === 'string' && styled.color.trim()) {
          color = styled.color;
        }
      } catch {
        // Ignore custom style probe errors and fall back below.
      }
    }
    if (!color && isLine && curLineIdx >= 0) {
      const indLineColor = ind.styles?.lines?.[curLineIdx]?.color;
      if (typeof indLineColor === 'string' && indLineColor.trim()) {
        color = indLineColor;
      } else if (defaultIndStyles.lines.length > 0) {
        color = defaultIndStyles.lines[curLineIdx % defaultIndStyles.lines.length]?.color;
      }
    }

    items.push({ label, value: formatted, color });
  }

  // Append clean close-value legend entries for custom plotcandle series
  if (ind.name === CUSTOM_SCRIPT_INDICATOR_NAME) {
    const runtimeKey = extractRuntimeKey(ind.extendData);
    const entry = runtimeKey ? customRuntimeMap.get(runtimeKey) : undefined;
    for (const cs of entry?.compiled?.candles ?? []) {
      const c = cs.close[dataIndex];
      const o = cs.open[dataIndex];
      if (typeof c !== 'number' || !Number.isFinite(c) || (c === 0 && o === 0)) continue;
      const formatted = ind.shouldFormatBigNumber
        ? c < 0
          ? `-${formatVolumeCompact(Math.abs(c))}`
          : formatVolumeCompact(c)
        : c.toFixed(2);
      items.push({
        label: cs.title,
        value: formatted,
        color: cs.colors[dataIndex] ?? undefined,
      });
    }
  }

  return items;
}

/**
 * Builtin oscillators ship with 4 decimals, which reads as noise on the axis and
 * widens every pane (the axis is sized for the widest label). Indicators measured
 * in price units follow the symbol's price precision; bounded oscillators get 2;
 * volume-based lines are whole numbers in compact form.
 */
const PRICE_UNIT_INDICATORS = new Set(['MACD', 'AO', 'DMA', 'MTM']);
const TWO_DECIMAL_INDICATORS = new Set([
  'KDJ', 'RSI', 'WR', 'CCI', 'BIAS', 'PSY', 'BRAR', 'DMI', 'CR', 'VR', 'ROC', 'TRIX',
]);
const VOLUME_UNIT_INDICATORS = new Set(['OBV', 'PVT', 'EMV']);

export function builtinIndicatorPrecision(
  name: string,
  pricePrecision: number,
): { precision: number; shouldFormatBigNumber?: boolean } | null {
  if (PRICE_UNIT_INDICATORS.has(name)) return { precision: pricePrecision };
  if (TWO_DECIMAL_INDICATORS.has(name)) return { precision: 2 };
  if (VOLUME_UNIT_INDICATORS.has(name)) return { precision: 0, shouldFormatBigNumber: true };
  return null;
}

/** Re-apply indicator precision after indicators sync or the symbol's precision changes. */
export function applyIndicatorPrecisionOnChart(chart: Chart): void {
  const pricePrecision = chart.getSymbol()?.pricePrecision ?? 2;
  for (const ind of chart.getIndicators()) {
    const next = builtinIndicatorPrecision(ind.name, pricePrecision);
    if (!next) continue;
    if (
      ind.precision === next.precision &&
      (next.shouldFormatBigNumber === undefined ||
        ind.shouldFormatBigNumber === next.shouldFormatBigNumber)
    ) {
      continue;
    }
    chart.overrideIndicator({ id: ind.id, name: ind.name, ...next });
  }
}

export function syncIndicatorsOnChart(
  chart: Chart,
  desired: IndicatorInstance[],
  scripts: CustomScript[],
  containerHeight?: number,
  options?: {
    volumeDisplayMode?: VolumeDisplayMode;
    resolvedTheme?: 'dark' | 'light';
    colorScheme?: ColorScheme;
    timeframe?: Timeframe;
    instrument?: Instrument;
    fundamentalsEntry?: FundamentalFeedState;
    unitMode?: 'cn' | 'intl';
    /** Smallest share of the chart's height the candle pane keeps (split views). */
    minCandleShare?: number;
  },
): Map<string, ScriptRunResponse> {
  const volumeDisplayMode = options?.volumeDisplayMode;
  const resolvedTheme = options?.resolvedTheme ?? 'dark';
  const colorScheme = options?.colorScheme ?? 'cn';
  const unitMode = options?.unitMode ?? 'cn';
  const filteredDesired = options?.timeframe
    ? desired.filter((d) => isIndicatorVisibleOnTimeframe(d, options.timeframe))
    : desired;
  const existing = chart.getIndicators();
  const existingById = new Map<string, Indicator>();
  for (const ind of existing) {
    existingById.set(ind.id, ind);
  }

  const desiredIds = new Set(filteredDesired.map((d) => d.instanceId));

  // Remove stale indicators and their chart-scoped custom/fundamental runtimes
  for (const ind of existing) {
    if (
      ind.id === US_SESSION_BG_INDICATOR_ID ||
      ind.id === AREA_OVERLAY_INDICATOR_ID ||
      ind.id === AXIS_EXTREMES_INDICATOR_ID
    ) {
      continue;
    }
    if (!desiredIds.has(ind.id)) {
      chart.removeIndicator({ id: ind.id });
      const rk = makeRuntimeKey(chart.id, ind.id);
      dropCustomRuntime(rk);
      fundamentalRuntimeMap.delete(rk);
    }
  }
  const chartPrefix = `${chart.id}::`;
  for (const key of customRuntimeMap.keys()) {
    if (key.startsWith(chartPrefix)) {
      const id = key.slice(chartPrefix.length);
      if (!desiredIds.has(id)) {
        dropCustomRuntime(key);
      }
    }
  }
  for (const key of fundamentalRuntimeMap.keys()) {
    if (key.startsWith(chartPrefix)) {
      const id = key.slice(chartPrefix.length);
      if (!desiredIds.has(id)) {
        fundamentalRuntimeMap.delete(key);
      }
    }
  }

  const results = new Map<string, ScriptRunResponse>();
  let renderedVisibleOverlayVol = false;
  const byId = new Map(filteredDesired.map((d) => [d.instanceId, d]));
  /** A sub-pane indicator's pane: its own, or the one it is merged into. */
  const subPaneOf = (inst: IndicatorInstance): IndicatorInstance =>
    byId.get(resolveSubPaneHostId(inst, filteredDesired, volumeDisplayMode)) ?? inst;
  const paneIdOf = (inst: IndicatorInstance): string =>
    inst.paneType === 'overlay' ? 'candle_pane' : `sub_${subPaneOf(inst).instanceId}`;
  const visibleOf = (inst: IndicatorInstance): boolean =>
    inst.paneType === 'sub' ? inst.visible && !subPaneOf(inst).paneCollapsed : inst.visible;
  /**
   * An indicator merged into another one's pane keeps its own scale, on an axis that is
   * not drawn: the pane's axis and value tags stay the pane owner's.
   */
  const guestAxisIdOf = (inst: IndicatorInstance): string | undefined =>
    inst.paneType === 'sub' && subPaneOf(inst) !== inst
      ? `merged_axis_${inst.instanceId}`
      : undefined;
  const ensureGuestAxis = (paneId: string, axisId: string) => {
    if (chart.getYAxes({ paneId, id: axisId }).length > 0) return;
    chart.createYAxis({ paneId, id: axisId, needWidget: false });
  };
  // Draw order within a pane follows the list: later ones are drawn over earlier ones.
  // Kept within [0, 1) so the chart's own layers (above 1, below 0) stay where they are.
  const zLevelOf = new Map(
    filteredDesired.map((d, i) => [d.instanceId, i / (filteredDesired.length + 1)]),
  );

  // Pane owners first: a merged indicator joins a pane its owner has made.
  const syncOrder = [
    ...filteredDesired.filter((d) => !guestAxisIdOf(d)),
    ...filteredDesired.filter((d) => guestAxisIdOf(d)),
  ];
  for (const inst of syncOrder) {
    if (isOverlayVolumeIndicator(inst, volumeDisplayMode)) {
      const regName = ensureVolOverlayIndicatorRegistered();
      const targetPaneId = 'candle_pane';
      const isDark = resolvedTheme === 'dark';
      const { upColor, downColor } = getMarketUpDownColors(colorScheme, isDark);
      const alpha = isDark ? 0.24 : 0.30;
      const suppressed = inst.visible ? renderedVisibleOverlayVol : false;
      if (inst.visible && !suppressed) {
        renderedVisibleOverlayVol = true;
      }
      const extendData = JSON.stringify({
        upColor: hexToRgba(upColor, alpha),
        downColor: hexToRgba(downColor, alpha),
        noChangeColor: hexToRgba(isDark ? '#68686d' : '#909193', alpha),
        suppressed,
      });

      const prev = existingById.get(inst.instanceId);
      if (prev && (prev.paneId !== targetPaneId || prev.name !== regName)) {
        chart.removeIndicator({ id: inst.instanceId });
      }

      const stillExists = chart.getIndicators({ id: inst.instanceId }).length > 0;
      if (!stillExists) {
        chart.createIndicator(
          {
            id: inst.instanceId,
            name: regName,
            shortName: '',
            paneId: targetPaneId,
            zLevel: -150,
            visible: inst.visible,
            extendData,
            createTooltipDataSource: SUPPRESS_OVERLAY_TOOLTIP,
          },
          true,
        );
      } else {
        chart.overrideIndicator({
          id: inst.instanceId,
          name: regName,
          shortName: '',
          zLevel: -150,
          visible: inst.visible,
          extendData,
          createTooltipDataSource: SUPPRESS_OVERLAY_TOOLTIP,
        });
      }
      continue;
    }

    if (inst.kind === 'builtin') {
      const meta = BUILTIN_INDICATORS.find((b) => b.name === inst.name);
      const calcParams = meta ? resolveBuiltinCalcParams(meta, inst) : [];
      const lineCount = meta?.variablePeriods
        ? calcParams.length
        : (meta?.lineLabels?.length ?? 0);
      const resolvedLines =
        lineCount > 0 ? resolveIndicatorLineStyles(lineCount, inst.lineStyles) : [];
      const indStyles =
        resolvedLines.length > 0
          ? {
              lines: resolvedLines.map((ls) => ({
                style: ls.style,
                smooth: false,
                size: ls.size,
                dashedValue: [4, 4],
                color: ls.color,
              })),
            }
          : undefined;
      const styleSig = JSON.stringify({ calcParams, lines: resolvedLines });
      const targetPaneId = paneIdOf(inst);
      const zLevel = zLevelOf.get(inst.instanceId) ?? 0;
      const guestAxisId = guestAxisIdOf(inst);

      const prev = existingById.get(inst.instanceId);
      if (
        prev &&
        (prev.paneId !== targetPaneId ||
          prev.name !== inst.name ||
          (guestAxisId !== undefined && prev.yAxisId !== guestAxisId))
      ) {
        chart.removeIndicator({ id: inst.instanceId });
      }
      if (guestAxisId) ensureGuestAxis(targetPaneId, guestAxisId);

      const tooltipOverride = SUPPRESS_OVERLAY_TOOLTIP;
      const effectiveVisible = visibleOf(inst);

      const stillExists = chart.getIndicators({ id: inst.instanceId }).length > 0;
      if (!stillExists) {
        chart.createIndicator(
          {
            id: inst.instanceId,
            name: inst.name,
            shortName: inst.name,
            paneId: targetPaneId,
            ...(guestAxisId ? { yAxisId: guestAxisId } : {}),
            calcParams,
            zLevel,
            visible: effectiveVisible,
            styles: indStyles,
            extendData: styleSig,
            createTooltipDataSource: tooltipOverride,
          },
          // Stack: a sub-pane may hold indicators merged into it; stale ones were removed above.
          true,
        );
        const created = chart.getIndicators({ id: inst.instanceId })[0];
        const wrappedCalc = getWarmupWrappedBuiltinCalc(chart.id, inst.name, created);
        if (wrappedCalc) {
          chart.overrideIndicator({
            id: inst.instanceId,
            name: inst.name,
            calc: wrappedCalc,
          });
        }
      } else {
        const curInd = chart.getIndicators({ id: inst.instanceId })[0];
        const wrappedCalc = getWarmupWrappedBuiltinCalc(chart.id, inst.name, curInd);
        if (curInd) {
          // Clear previous styles first so shorter lines arrays don't inherit old colors
          (curInd as { styles: unknown }).styles = null;
        }
        chart.overrideIndicator({
          id: inst.instanceId,
          name: inst.name,
          calcParams,
          zLevel,
          visible: effectiveVisible,
          styles: indStyles,
          extendData: styleSig,
          createTooltipDataSource: tooltipOverride,
          ...(wrappedCalc ? { calc: wrappedCalc } : {}),
        });
      }
      continue;
    }

    if (inst.kind === 'fundamental') {
      const meta = getFundamentalMeta(inst.name);
      const runtimeKey = makeRuntimeKey(chart.id, inst.instanceId);
      if (!meta) {
        chart.removeIndicator({ id: inst.instanceId });
        fundamentalRuntimeMap.delete(runtimeKey);
        continue;
      }

      const regName = ensureFundamentalIndicatorRegistered();
      const periodMode = resolveFundamentalPeriodMode(meta, inst);
      const displayStyle = resolveFundamentalDisplayStyle(meta, inst);
      const primaryStyle = inst.lineStyles?.[0];
      const color =
        typeof primaryStyle?.color === 'string' && primaryStyle.color.trim()
          ? primaryStyle.color.trim()
          : meta.defaultColor;
      const lineWidth =
        typeof primaryStyle?.size === 'number' &&
        Number.isFinite(primaryStyle.size) &&
        primaryStyle.size > 0
          ? primaryStyle.size
          : 1.5;
      const lineStyle: 'solid' | 'dashed' =
        primaryStyle?.style === 'dashed' ? 'dashed' : 'solid';

      const prevEntry = fundamentalRuntimeMap.get(runtimeKey);
      const nextVersion = (prevEntry?.version ?? 0) + 1;
      fundamentalRuntimeMap.set(runtimeKey, {
        metricName: meta.name,
        meta,
        periodMode,
        displayStyle,
        color,
        lineWidth,
        lineStyle,
        resolvedTheme,
        colorScheme,
        unitMode,
        fundamentalsEntry: options?.fundamentalsEntry,
        computed: prevEntry?.computed,
        version: nextVersion,
      });

      const targetPaneId = `sub_${inst.instanceId}`;
      const prev = existingById.get(inst.instanceId);
      if (prev && (prev.paneId !== targetPaneId || prev.name !== regName)) {
        chart.removeIndicator({ id: inst.instanceId });
      }

      const fundSig = JSON.stringify({
        k: runtimeKey,
        v: nextVersion,
        periodMode,
        displayStyle,
        color,
        lineWidth,
        lineStyle,
        unitMode,
        fetchedAt: options?.fundamentalsEntry?.data?.fetchedAt ?? 0,
        loading: Boolean(options?.fundamentalsEntry?.loading),
        unsupported: options?.fundamentalsEntry?.unsupportedReason ?? '',
        error: options?.fundamentalsEntry?.error ?? '',
      });
      const effectiveVisible = inst.visible && !inst.paneCollapsed;

      const stillExists = chart.getIndicators({ id: inst.instanceId }).length > 0;
      if (!stillExists) {
        chart.createIndicator(
          {
            id: inst.instanceId,
            name: regName,
            shortName: meta.shortTitle,
            paneId: targetPaneId,
            visible: effectiveVisible,
            extendData: fundSig,
            createTooltipDataSource: SUPPRESS_OVERLAY_TOOLTIP,
          },
          false,
        );
      } else {
        chart.overrideIndicator({
          id: inst.instanceId,
          name: regName,
          shortName: meta.shortTitle,
          visible: effectiveVisible,
          extendData: fundSig,
          createTooltipDataSource: SUPPRESS_OVERLAY_TOOLTIP,
        });
      }
      continue;
    }

    // Custom script indicator
    const script = scripts.find((s) => s.id === inst.scriptId);
    const runtimeKey = makeRuntimeKey(chart.id, inst.instanceId);
    if (!script) {
      chart.removeIndicator({ id: inst.instanceId });
      dropCustomRuntime(runtimeKey);
      continue;
    }

    const regName = ensureCustomIndicatorRegistered();
    const prevEntry = customRuntimeMap.get(runtimeKey);
    const nextVersion = (prevEntry?.version ?? 0) + 1;

    customRuntimeMap.set(runtimeKey, {
      resolvedTheme,
      script,
      params: inst.params,
      lineStyles: inst.lineStyles,
      paneType: inst.paneType,
      version: nextVersion,
      calcSeq: prevEntry?.calcSeq ?? 0,
      timeframe: options?.timeframe,
      instrument: options?.instrument,
      compiled: prevEntry?.compiled,
      lastResponse: prevEntry?.lastResponse,
      getSymbol: () => {
        const info = chart.getSymbol();
        if (!info) return undefined;
        return {
          ticker: info.ticker,
          market: typeof info.market === 'string' ? info.market : '',
          exchange: typeof info.exchange === 'string' ? info.exchange : '',
        };
      },
      recalc: () => chart.overrideIndicator({ id: inst.instanceId, name: regName }),
    });

    const targetPaneId = paneIdOf(inst);
    const zLevel = zLevelOf.get(inst.instanceId) ?? 0;
    const guestAxisId = guestAxisIdOf(inst);

    const prev = existingById.get(inst.instanceId);
    if (
      prev &&
      (prev.paneId !== targetPaneId ||
        (guestAxisId !== undefined && prev.yAxisId !== guestAxisId))
    ) {
      chart.removeIndicator({ id: inst.instanceId });
    }
    if (guestAxisId) ensureGuestAxis(targetPaneId, guestAxisId);

    const customSig = JSON.stringify({
      k: runtimeKey,
      v: nextVersion,
      params: inst.params,
      lineStyles: inst.lineStyles ?? null,
    });

    const tooltipOverride = SUPPRESS_OVERLAY_TOOLTIP;
    const effectiveVisible = visibleOf(inst);

    const stillExists = chart.getIndicators({ id: inst.instanceId }).length > 0;
    if (!stillExists) {
      chart.createIndicator(
        {
          id: inst.instanceId,
          name: regName,
          shortName: script.name,
          paneId: targetPaneId,
          ...(guestAxisId ? { yAxisId: guestAxisId } : {}),
          zLevel,
          visible: effectiveVisible,
          extendData: customSig,
          createTooltipDataSource: tooltipOverride,
        },
        true,
      );
    } else {
      chart.overrideIndicator({
        id: inst.instanceId,
        name: regName,
        shortName: script.name,
        zLevel,
        visible: effectiveVisible,
        extendData: customSig,
        createTooltipDataSource: tooltipOverride,
      });
    }

    const runtime = customRuntimeMap.get(runtimeKey);
    if (runtime?.lastResponse) {
      results.set(inst.instanceId, runtime.lastResponse);
    }
  }

  applySubPaneLayoutOnChart(
    chart,
    filteredDesired,
    containerHeight,
    volumeDisplayMode,
    unitMode,
    options?.minCandleShare,
  );
  applyIndicatorPrecisionOnChart(chart);

  return results;
}

let suppressOnRemoved = false;

export interface DrawingEventCallbacks {
  onChanged: () => void;
  onDone?: () => void;
  /** A drawing was just placed by the user. */
  onCreated?: (overlayId: string, name: string) => void;
  onCanceled?: () => void;
  onSelected?: (overlayId: string) => void;
  onDeselected?: (overlayId: string) => void;
  onDoubleClick?: (overlayId: string) => void;
  onDeleted?: (overlayId: string) => void;
}

export function ensureCustomOverlaysRegistered(): void {
  registerAllCustomOverlays();
}

let lastOverlayRightClickAt = 0;

/**
 * True right after a drawing tool used a right-click (kept armed or cancelled a
 * half-drawn shape), so the chart's own context menu stays closed for that click.
 */
export function overlayRightClickedRecently(now = Date.now()): boolean {
  return now - lastOverlayRightClickAt < 400;
}

function makeOverlayRightClickHandler(
  chart: Chart,
  callbacks: DrawingEventCallbacks,
) {
  const handle = createOverlayRightClickHandler({
    removeOverlay: (id) => {
      suppressOnRemoved = true;
      try {
        chart.removeOverlay({ id });
      } finally {
        suppressOnRemoved = false;
      }
    },
    callbacks,
  });
  return (ev: Parameters<typeof handle>[0]) => {
    const used = handle(ev);
    if (used) lastOverlayRightClickAt = Date.now();
    return used;
  };
}

export function getChartDrawingSnapshot(
  chart: Chart,
  id: string,
): SelectedDrawingSnapshot | null {
  const found = chart.getOverlays({ paneId: 'candle_pane', id })[0];
  if (!found || found.currentStep !== -1) return null;
  const defaultColor =
    found.styles?.line?.color || chart.getStyles()?.overlay?.line?.color || '#5e8bff';
  return {
    id: found.id,
    name: found.name,
    lock: Boolean(found.lock),
    points: (found.points ?? []).map((p) => ({
      timestamp: p.timestamp,
      dataIndex: p.dataIndex,
      value: p.value,
    })),
    extendData: normalizeDrawingConfig(found.name, found.extendData, defaultColor),
    styles:
      found.styles && typeof found.styles === 'object'
        ? (JSON.parse(JSON.stringify(found.styles)) as Record<string, unknown>)
        : {},
  };
}

export function updateChartDrawing(
  chart: Chart,
  id: string,
  patch: {
    points?: Array<Partial<Point>>;
    extendData?: DrawingConfig;
    styles?: DeepPartial<OverlayStyle>;
  },
): void {
  const existing = chart.getOverlays({ paneId: 'candle_pane', id })[0];
  if (!existing) return;

  // Reset extendData first so klinecharts' recursive merge() never merges new
  // or shorter fibLevels arrays onto old elements or leaves stale keys behind.
  if (patch.extendData !== undefined) {
    (existing as { extendData: unknown }).extendData = null;
  }

  const overridePayload: Record<string, unknown> = {
    id,
    paneId: 'candle_pane',
  };
  if (patch.points !== undefined) overridePayload.points = patch.points;
  if (patch.extendData !== undefined) overridePayload.extendData = patch.extendData;
  if (patch.styles !== undefined) overridePayload.styles = patch.styles;

  chart.overrideOverlay(overridePayload as Parameters<Chart['overrideOverlay']>[0]);
}

/**
 * Drawings the user locked one by one. An overlay's own `lock` is what klinecharts
 * enforces, which is also true while "lock all drawings" is on, so it cannot tell the two
 * apart when saving or when "lock all" is switched off again.
 */
const selfLockedOverlays = new WeakSet<object>();

/** Locks or unlocks one drawing; it stays locked regardless while `lockAll` is on. */
export function setChartDrawingLock(
  chart: Chart,
  id: string,
  lock: boolean,
  lockAll: boolean,
): void {
  const overlay = chart.getOverlays({ paneId: 'candle_pane', id })[0];
  if (!overlay) return;
  if (lock) selfLockedOverlays.add(overlay);
  else selfLockedOverlays.delete(overlay);
  chart.overrideOverlay({ id, paneId: 'candle_pane', lock: lock || lockAll });
}

export function applyDrawingsOverlayState(
  chart: Chart,
  lockAll: boolean,
  visible: boolean,
): void {
  chart.overrideOverlay({
    paneId: 'candle_pane',
    lock: lockAll,
    visible,
  });
  if (lockAll) return;
  for (const ov of chart.getOverlays({ paneId: 'candle_pane' })) {
    if (selfLockedOverlays.has(ov)) {
      chart.overrideOverlay({ id: ov.id, paneId: 'candle_pane', lock: true });
    }
  }
}

export function removeInProgressDrawings(chart: Chart): void {
  suppressOnRemoved = true;
  try {
    for (const ov of chart.getOverlays({ paneId: 'candle_pane' })) {
      // klinecharts uses currentStep === -1 for finished overlays; >= 1 means in progress
      if (ov.currentStep !== -1) {
        chart.removeOverlay({ id: ov.id });
      }
    }
  } finally {
    suppressOnRemoved = false;
  }
}

/**
 * Removes finished transient readings (the measure box). Returns whether any was there,
 * so the caller can clear a selection that pointed at it.
 */
export function removeTransientDrawings(chart: Chart): boolean {
  let removed = false;
  suppressOnRemoved = true;
  try {
    for (const ov of chart.getOverlays({ paneId: 'candle_pane' })) {
      if (ov.currentStep === -1 && TRANSIENT_DRAWING_NAMES.has(ov.name)) {
        chart.removeOverlay({ id: ov.id });
        removed = true;
      }
    }
  } finally {
    suppressOnRemoved = false;
  }
  return removed;
}

export function exportChartDrawings(chart: Chart): SavedDrawing[] {
  const overlays = chart.getOverlays({ paneId: 'candle_pane' });
  const saved: SavedDrawing[] = [];
  for (const ov of overlays) {
    if (ov.currentStep !== -1) continue;
    if (TRANSIENT_DRAWING_NAMES.has(ov.name)) continue;
    if (!ov.points || ov.points.length === 0) continue;
    const validPoints = ov.points.filter(
      (p) => typeof p.timestamp === 'number' && typeof p.value === 'number',
    );
    if (validPoints.length === 0) continue;
    saved.push({
      id: ov.id,
      name: ov.name,
      points: validPoints.map((p) => ({
        timestamp: p.timestamp,
        value: p.value,
      })),
      styles:
        ov.styles && typeof ov.styles === 'object'
          ? (JSON.parse(JSON.stringify(ov.styles)) as Record<string, unknown>)
          : undefined,
      extendData: typeof ov.extendData === 'function' ? undefined : ov.extendData,
      ...(selfLockedOverlays.has(ov) ? { lock: true } : {}),
    });
  }
  return saved;
}

/** Boxes saved with target / stop on the left edge get them on the right corners. */
function alignPositionCorners(name: string, points: SavedDrawing['points']): SavedDrawing['points'] {
  if ((name !== 'longPosition' && name !== 'shortPosition') || !points || points.length < 4) return points;
  const next = points.map((p) => ({ ...p }));
  constrainPositionPoints(next, 3);
  return next;
}

export function restoreChartDrawings(
  chart: Chart,
  drawings: SavedDrawing[],
  callbacks: DrawingEventCallbacks,
  options?: { lockAll?: boolean; visible?: boolean },
): void {
  ensureCustomOverlaysRegistered();
  suppressOnRemoved = true;
  try {
    chart.removeOverlay({ paneId: 'candle_pane' });
  } finally {
    suppressOnRemoved = false;
  }
  drawings = (drawings ?? []).filter((d) => !TRANSIENT_DRAWING_NAMES.has(d.name));
  if (drawings.length === 0) return;

  const lockAll = options?.lockAll ?? false;
  const visible = options?.visible ?? true;
  const onRightClick = makeOverlayRightClickHandler(chart, callbacks);

  chart.createOverlay(
    drawings.map((d) => ({
      id: d.id,
      name: d.name,
      paneId: 'candle_pane',
      lock: lockAll || d.lock === true,
      visible,
      points: alignPositionCorners(d.name, d.points),
      styles: d.styles as DeepPartial<OverlayStyle> | undefined,
      extendData: d.extendData,
      // Stack in drawing order (later on top) so a click where two drawings
      // overlap hits the upper one. Without this klinecharts raises whichever
      // drawing the mouse entered first and keeps it on top, letting a large
      // Fibonacci swallow a smaller drawing above it.
      fixedZLevel: true,
      onSelected: ({ overlay }) => callbacks.onSelected?.(overlay.id),
      onDeselected: ({ overlay }) => callbacks.onDeselected?.(overlay.id),
      onDoubleClick: ({ overlay }) => callbacks.onDoubleClick?.(overlay.id),
      onPressedMoveEnd: () => callbacks.onChanged(),
      onRemoved: ({ overlay }) => {
        if (!suppressOnRemoved) {
          callbacks.onDeleted?.(overlay.id);
          setTimeout(callbacks.onChanged, 0);
        }
      },
      onRightClick,
    })),
  );
  for (const d of drawings) {
    if (d.lock !== true) continue;
    const overlay = chart.getOverlays({ paneId: 'candle_pane', id: d.id })[0];
    if (overlay) selfLockedOverlays.add(overlay);
  }
}

/**
 * Long / short positions are placed with one click; size the box from the
 * viewport so it is visible and editable straight away.
 */
function fillDefaultPositionPoints(
  chart: Chart,
  overlayId: string,
  entry: Partial<Point> | undefined,
  side: 'long' | 'short',
): void {
  if (!entry || typeof entry.value !== 'number') return;
  const dataList = chart.getDataList();
  const timestamps = dataList.map((b) => b.timestamp);
  let entryIndex = typeof entry.dataIndex === 'number' ? entry.dataIndex : -1;
  if (entryIndex < 0 && typeof entry.timestamp === 'number') {
    const ts = entry.timestamp;
    entryIndex = timestamps.findIndex((t) => t >= ts);
  }
  if (entryIndex < 0) entryIndex = Math.max(0, dataList.length - 1);
  const range = chart.getVisibleRange();
  const height = chart.getSize('candle_pane', 'main')?.height ?? 0;
  const edges = chart.convertFromPixel(
    [
      { x: 0, y: 0 },
      { x: 0, y: height },
    ],
    { paneId: 'candle_pane' },
  ) as Array<Partial<Point>>;
  const points = computeDefaultPositionPoints({
    side,
    entryIndex,
    entryValue: entry.value,
    timestamps,
    visibleBars: Math.max(1, range.realTo - range.realFrom),
    priceTop: edges[0]?.value ?? entry.value,
    priceBottom: edges[1]?.value ?? entry.value,
  });
  chart.overrideOverlay({ id: overlayId, points });
}

const HIDDEN_POINT_STYLES = {
  radius: 0,
  borderSize: 0,
  activeRadius: 0,
  activeBorderSize: 0,
};

/** Drops the creation-time point override so the theme's handles apply again. */
function restoreOverlayPointStyles(overlay: Overlay): void {
  const live = overlay as { styles: DeepPartial<OverlayStyle> | null };
  if (!live.styles) return;
  delete live.styles.point;
  if (Object.keys(live.styles).length === 0) live.styles = null;
}

export function startInteractiveDrawing(
  chart: Chart,
  toolName: string,
  mode: OverlayMode,
  callbacks: DrawingEventCallbacks,
): void {
  ensureCustomOverlaysRegistered();
  const chartLineColor = chart.getStyles()?.overlay?.line?.color || '#5e8bff';
  const meta = DRAWING_TOOL_META[toolName];
  let extendData: DrawingConfig | undefined;
  if (meta) {
    const seed: DrawingConfig = {};
    let hasSeed = false;
    if (meta.defaultColor) {
      seed.color = meta.defaultColor;
      hasSeed = true;
    }
    if (meta.defaultLineWidth !== undefined) {
      seed.lineWidth = meta.defaultLineWidth;
      hasSeed = true;
    }
    if (meta.defaultFillOpacity !== undefined) {
      seed.fillOpacity = meta.defaultFillOpacity;
      hasSeed = true;
    }
    if (meta.defaultShowMidline !== undefined) {
      seed.showMidline = meta.defaultShowMidline;
      hasSeed = true;
    }
    if (meta.defaultText) {
      seed.text = meta.defaultText;
      hasSeed = true;
    }
    if (meta.isPosition) {
      Object.assign(seed, loadPositionDefaults());
      hasSeed = true;
    }
    if (meta.isFib) {
      extendData = normalizeDrawingConfig(
        toolName,
        { ...seed, ...loadFibDefaults(toolName) },
        chartLineColor,
      );
    } else if (hasSeed) {
      extendData = seed;
    }
  }
  const onRightClick = makeOverlayRightClickHandler(chart, callbacks);

  chart.createOverlay({
    name: toolName,
    paneId: 'candle_pane',
    mode,
    extendData,
    // klinecharts paints the point being placed as a hovered handle, which
    // sits right on the crosshair. Hide handles while drawing.
    styles: { point: HIDDEN_POINT_STYLES },
    onDrawEnd: ({ overlay }) => {
      restoreOverlayPointStyles(overlay);
      if (toolName === 'longPosition' || toolName === 'shortPosition') {
        fillDefaultPositionPoints(
          chart,
          overlay.id,
          overlay.points[0],
          toolName === 'longPosition' ? 'long' : 'short',
        );
      }
      callbacks.onChanged();
      callbacks.onSelected?.(overlay.id);
      callbacks.onDone?.();
      callbacks.onCreated?.(overlay.id, toolName);
    },
    fixedZLevel: true, // see restoreChartDrawings
    onSelected: ({ overlay }) => callbacks.onSelected?.(overlay.id),
    onDeselected: ({ overlay }) => callbacks.onDeselected?.(overlay.id),
    onDoubleClick: ({ overlay }) => callbacks.onDoubleClick?.(overlay.id),
    onPressedMoveEnd: () => {
      callbacks.onChanged();
    },
    onRemoved: ({ overlay }) => {
      if (!suppressOnRemoved) {
        callbacks.onDeleted?.(overlay.id);
        setTimeout(callbacks.onChanged, 0);
      }
    },
    onRightClick,
  });
}


// ---------------------------------------------------------------------------
// Price-axis high / low tags
// ---------------------------------------------------------------------------

export const AXIS_EXTREMES_INDICATOR_ID = '__axis_extremes__';
const AXIS_EXTREMES_INDICATOR_NAME = 'ANTITRADE_AXIS_EXTREMES';

/** Visible high / low and last close, as y pixels inside the main pane. */
export interface AxisExtremes {
  high: { price: number; y: number } | null;
  low: { price: number; y: number } | null;
  lastY: number | null;
  paneHeight: number;
}

const axisExtremesListeners = new Map<string, (extremes: AxisExtremes) => void>();

function ensureAxisExtremesIndicatorRegistered(): string {
  if (getSupportedIndicators().includes(AXIS_EXTREMES_INDICATOR_NAME)) {
    return AXIS_EXTREMES_INDICATOR_NAME;
  }
  registerIndicator<Record<string, number | null>, unknown, unknown>({
    name: AXIS_EXTREMES_INDICATOR_NAME,
    shortName: '',
    series: 'normal',
    shouldOhlc: false,
    shouldFormatBigNumber: false,
    figures: [],
    calc: () => [],
    // Draws nothing itself: it runs on every main-pane redraw (data, drag, zoom, axis
    // scaling), which is exactly when the HTML tags on the price axis need to move.
    draw: ({ chart, indicator, bounding, yAxis }) => {
      const chartId = extractChartIdFromSessionExtendData(indicator.extendData);
      const listener = chartId ? axisExtremesListeners.get(chartId) : undefined;
      if (!listener) return true;
      const dataList = chart.getDataList();
      const range = chart.getVisibleRange();
      const from = Math.max(0, range.from);
      const to = Math.min(dataList.length, range.to);
      const isLine = chart.getStyles().candle.type === 'area';
      let hi = -Infinity;
      let lo = Infinity;
      for (let i = from; i < to; i++) {
        const bar = dataList[i];
        const h = isLine ? bar.close : bar.high;
        const l = isLine ? bar.close : bar.low;
        if (h > hi) hi = h;
        if (l < lo) lo = l;
      }
      const last = dataList[dataList.length - 1];
      const toY = (price: number) => yAxis.convertToPixel(price);
      listener({
        high: Number.isFinite(hi) ? { price: hi, y: toY(hi) } : null,
        low: Number.isFinite(lo) && lo !== hi ? { price: lo, y: toY(lo) } : null,
        lastY: last ? toY(last.close) : null,
        paneHeight: bounding.height,
      });
      return true;
    },
  });
  return AXIS_EXTREMES_INDICATOR_NAME;
}

export function syncAxisExtremes(
  chart: Chart,
  listener: ((extremes: AxisExtremes) => void) | null,
): void {
  if (!listener) {
    axisExtremesListeners.delete(chart.id);
    if (chart.getIndicators({ id: AXIS_EXTREMES_INDICATOR_ID }).length > 0) {
      chart.removeIndicator({ id: AXIS_EXTREMES_INDICATOR_ID });
    }
    return;
  }
  axisExtremesListeners.set(chart.id, listener);
  if (chart.getIndicators({ id: AXIS_EXTREMES_INDICATOR_ID }).length > 0) return;
  chart.createIndicator(
    {
      id: AXIS_EXTREMES_INDICATOR_ID,
      name: ensureAxisExtremesIndicatorRegistered(),
      shortName: '',
      paneId: 'candle_pane',
      visible: true,
      extendData: JSON.stringify({ chartId: chart.id }),
      createTooltipDataSource: SUPPRESS_OVERLAY_TOOLTIP,
    },
    true,
  );
}
