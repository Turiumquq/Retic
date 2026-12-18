import type { Chart } from 'klinecharts';
import {
  BADGE_TEXT_COLOR,
  BADGE_TONE,
  deriveBadgeFill,
  type BadgeTone,
} from '../utils/badgeColor.js';

export interface TvYAxisConfig {
  /** Active instrument ticker shown in the left-attached last-price tag (e.g. XAUUSD, NVDA). */
  symbol: string;
  resolvedTheme: 'dark' | 'light';
  /** Whether to show visible-range 最高价 / 最低价 tags on the main price axis. */
  showHighLowAxisTags?: boolean;
}

export interface AxisBadgeInput {
  id: string;
  /** Lower number = higher priority (0 = lastPrice, 1 = high/low, 2 = indicator). */
  priority: number;
  /** Ideal Y coordinate in pane pixels. */
  idealY: number;
  /** Distance from anchor Y upward to the top edge of this badge. */
  topExtent: number;
  /** Distance from anchor Y downward to the bottom edge of this badge. */
  bottomExtent: number;
  /** Preferred push direction when colliding with a higher-priority badge. */
  preferDir?: 'up' | 'down' | 'nearest';
}

export interface AxisBadgeLayout {
  id: string;
  anchorY: number;
  top: number;
  bottom: number;
  height: number;
}

interface RGBColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

/**
 * Parse common CSS color strings (#rgb, #rrggbb, #rrggbbaa, rgb(), rgba()) into 0..255 RGB.
 */
export function parseCssColor(color: string | null | undefined): RGBColor | null {
  if (!color || typeof color !== 'string') return null;
  const s = color.trim().toLowerCase();
  if (!s || s === 'transparent' || s === 'none') return null;

  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
      if ([r, g, b].every(Number.isFinite)) return { r, g, b, a };
    } else if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      if ([r, g, b].every(Number.isFinite)) return { r, g, b, a };
    }
    return null;
  }

  const m = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/);
  if (m) {
    const r = Number(m[1]);
    const g = Number(m[2]);
    const b = Number(m[3]);
    const a = m[4] !== undefined ? Number(m[4]) : 1;
    if ([r, g, b, a].every(Number.isFinite)) return { r, g, b, a };
  }
  return null;
}

/**
 * Choose high-contrast foreground text color (#ffffff or #17181a) for a solid badge background.
 */
export function pickBadgeTextColor(bgColor: string | null | undefined): string {
  const rgb = parseCssColor(bgColor);
  if (!rgb) return '#ffffff';
  const toLinear = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const lum = 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b);
  return lum > 0.42 ? '#17181a' : '#ffffff';
}

function isOpaqueColor(color: string | null | undefined): boolean {
  if (!color || typeof color !== 'string') return false;
  const s = color.trim().toLowerCase();
  if (!s || s === 'transparent' || s === 'none') return false;
  const rgb = parseCssColor(s);
  if (rgb && rgb.a <= 0.01) return false;
  return true;
}

/**
 * Resolve vertical overlaps among Y-axis price badges while honoring priority order:
 * - Priority 0 (Last Price + Countdown) stays anchored at its exact price pixel.
 * - Priority 1 (最高价 / 最低价) stacks cleanly above / below Last Price when colliding.
 * - Priority 2 (Indicators) settles into the nearest free vertical slot without overlapping.
 */
export function layoutAxisBadges(
  items: AxisBadgeInput[],
  paneHeight: number,
  gap = 1,
): AxisBadgeLayout[] {
  if (!items.length || paneHeight <= 0) return [];

  const ordered = items
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => {
      if (a.item.priority !== b.item.priority) return a.item.priority - b.item.priority;
      if (a.item.idealY !== b.item.idealY) return a.item.idealY - b.item.idealY;
      return a.idx - b.idx;
    });

  // Placed intervals sorted ascending by top edge
  const placed: Array<{ top: number; bottom: number }> = [];
  const results: AxisBadgeLayout[] = [];

  const overlapsAny = (top: number, bottom: number): boolean => {
    for (const seg of placed) {
      if (top < seg.bottom + gap && bottom + gap > seg.top) return true;
    }
    return false;
  };

  const insertInterval = (top: number, bottom: number) => {
    placed.push({ top, bottom });
    placed.sort((a, b) => a.top - b.top);
  };

  const clampAnchor = (anchorY: number, topExtent: number, bottomExtent: number): number => {
    const minAnchor = topExtent;
    const maxAnchor = Math.max(minAnchor, paneHeight - bottomExtent);
    return Math.max(minAnchor, Math.min(maxAnchor, anchorY));
  };

  const findFreeAnchor = (
    idealAnchor: number,
    topExtent: number,
    bottomExtent: number,
    preferDir: 'up' | 'down' | 'nearest',
  ): number | null => {
    const totalH = topExtent + bottomExtent;
    if (totalH > paneHeight) return null;

    const clamped = clampAnchor(idealAnchor, topExtent, bottomExtent);
    if (!overlapsAny(clamped - topExtent, clamped + bottomExtent)) {
      return clamped;
    }

    // Search upward candidate: walk up past colliding intervals
    let upAnchor: number | null = clamped;
    for (let guard = 0; guard < placed.length + 2; guard++) {
      if (upAnchor === null) break;
      const top: number = upAnchor - topExtent;
      const bottom: number = upAnchor + bottomExtent;
      const hit = placed.find((seg) => top < seg.bottom + gap && bottom + gap > seg.top);
      if (!hit) break;
      const nextUp: number = hit.top - gap - bottomExtent;
      if (nextUp - topExtent < 0) {
        upAnchor = null;
        break;
      }
      upAnchor = nextUp;
    }

    // Search downward candidate: walk down past colliding intervals
    let downAnchor: number | null = clamped;
    for (let guard = 0; guard < placed.length + 2; guard++) {
      if (downAnchor === null) break;
      const top: number = downAnchor - topExtent;
      const bottom: number = downAnchor + bottomExtent;
      const hit = placed.find((seg) => top < seg.bottom + gap && bottom + gap > seg.top);
      if (!hit) break;
      const nextDown: number = hit.bottom + gap + topExtent;
      if (nextDown + bottomExtent > paneHeight) {
        downAnchor = null;
        break;
      }
      downAnchor = nextDown;
    }

    if (upAnchor === null && downAnchor === null) return null;
    if (preferDir === 'up') {
      if (upAnchor !== null) return upAnchor;
      return downAnchor;
    }
    if (preferDir === 'down') {
      if (downAnchor !== null) return downAnchor;
      return upAnchor;
    }
    if (upAnchor === null) return downAnchor;
    if (downAnchor === null) return upAnchor;
    return Math.abs(upAnchor - clamped) <= Math.abs(downAnchor - clamped) ? upAnchor : downAnchor;
  };

  for (const { item } of ordered) {
    const anchor = findFreeAnchor(
      item.idealY,
      item.topExtent,
      item.bottomExtent,
      item.preferDir ?? 'nearest',
    );
    if (anchor === null) continue;
    const top = Math.round(anchor - item.topExtent);
    const height = Math.round(item.topExtent + item.bottomExtent);
    const bottom = top + height;
    insertInterval(top, bottom);
    results.push({
      id: item.id,
      anchorY: Math.round(anchor),
      top,
      bottom,
      height,
    });
  }

  // Preserve monotonic visual price order among same-priority equal-height indicator
  // badges (e.g. EMA5=138.32 vs EMA20=138.51): higher price (smaller idealY) always
  // takes the higher vertical slot instead of inverting when pushed past a fixed badge.
  const inputById = new Map(items.map((it) => [it.id, it]));
  const indicatorLayouts = results.filter((r) => inputById.get(r.id)?.priority === 2);
  if (indicatorLayouts.length >= 2) {
    const bySlotTop = [...indicatorLayouts].sort((a, b) => a.top - b.top);
    const byIdealY = [...indicatorLayouts].sort(
      (a, b) => (inputById.get(a.id)?.idealY ?? 0) - (inputById.get(b.id)?.idealY ?? 0),
    );
    const allEqualHeight = bySlotTop.every((r) => r.height === bySlotTop[0].height);
    if (allEqualHeight) {
      const slots = bySlotTop.map((r) => ({ anchorY: r.anchorY, top: r.top, bottom: r.bottom }));
      for (let i = 0; i < byIdealY.length; i++) {
        byIdealY[i].anchorY = slots[i].anchorY;
        byIdealY[i].top = slots[i].top;
        byIdealY[i].bottom = slots[i].bottom;
      }
    }
  }

  return results;
}

// ---------------------------------------------------------------------------
// Internal klinecharts v10 runtime interfaces (typed defensively)
// ---------------------------------------------------------------------------

interface BoundingLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface YAxisComponentLike {
  id: string;
  isFromZero: () => boolean;
  isInCandle: () => boolean;
  getRange: () => unknown;
  convertToNicePixel: (value: number) => number;
  convertFromPixel: (pixel: number) => number;
  valueToRealValue: (value: number, opt: { range: unknown }) => number;
  realValueToDisplayValue: (value: number, opt: { range: unknown }) => number;
  displayValueToText: (value: number, precision: number) => string;
}

interface IndicatorFigureLike {
  key: string;
  type?: 'line' | 'bar' | 'circle' | 'text' | string;
  styles?: (ctx: {
    data: { prev?: Record<string, unknown>; current?: Record<string, unknown>; next?: Record<string, unknown> };
    indicator: IndicatorLike;
    barSpace: unknown;
    defaultStyles: Record<string, unknown>;
  }) => Record<string, unknown> | undefined;
}

interface IndicatorLike {
  id: string;
  name: string;
  visible: boolean;
  yAxisId: string;
  series?: string;
  precision: number;
  shouldFormatBigNumber?: boolean;
  figures?: IndicatorFigureLike[];
  result?: Array<Record<string, unknown>>;
  styles?: Record<string, unknown> | null;
}

interface ChartStoreLike {
  getStyles: () => Record<string, any>;
  getDataList: () => Array<{ timestamp: number; open: number; high: number; low: number; close: number; volume?: number }>;
  getVisibleRange: () => { from: number; to: number; realFrom?: number; realTo?: number };
  getVisibleRangeHighLowPrice?: () => Array<{ x: number; price: number }>;
  getSymbol: () => { pricePrecision?: number } | null | undefined;
  getBarSpace: () => unknown;
  getCrosshair: () => { paneId?: string; x?: number; y?: number };
  getIndicatorsByPaneId: (paneId: string) => IndicatorLike[];
  getDecimalFold: () => { format: (text: string) => string };
  getThousandsSeparator: () => { format: (text: string) => string };
  getInnerFormatter: () => {
    formatBigNumber: (text: string) => string;
    formatExtendText: (params: { type: string; data: unknown; index: number }) => string;
  };
}

interface ViewLike {
  draw: (ctx: CanvasRenderingContext2D) => void;
}

interface YAxisWidgetLike {
  getPane: () => DrawPaneLike;
  getBounding: () => BoundingLike;
  getAxisComponent: () => YAxisComponentLike;
  updateMain: (ctx: CanvasRenderingContext2D) => void;
  updateOverlay: (ctx: CanvasRenderingContext2D) => void;
  _yAxis: YAxisComponentLike;
  _yAxisView?: ViewLike;
  _overlayYAxisView?: ViewLike;
}

interface MainWidgetLike {
  getPane: () => DrawPaneLike;
  getBounding: () => BoundingLike;
  updateMain: (ctx: CanvasRenderingContext2D) => void;
}

interface DrawPaneLike {
  getId: () => string;
  getChart: () => ChartInternalLike;
  getMainWidget: () => MainWidgetLike;
  getYAxisWidget: () => YAxisWidgetLike | null;
  getYAxisWidgets: () => YAxisWidgetLike[];
  getDefaultYAxisId: () => string | null;
  isDefaultYAxis: (id: string) => boolean;
  isManualYAxis: (id: string) => boolean;
  createYAxisWidget?: (...args: unknown[]) => YAxisWidgetLike;
  _createYAxisWidget?: (...args: unknown[]) => YAxisWidgetLike;
  createOrOverrideYAxis?: (...args: unknown[]) => unknown;
}

interface ChartInternalLike {
  id: string;
  getChartStore: () => ChartStoreLike;
  getDrawPanes: () => DrawPaneLike[];
  _createPane?: (...args: unknown[]) => DrawPaneLike;
  updatePane?: (level: number, paneId?: string) => void;
}

// ---------------------------------------------------------------------------
// Canvas drawing primitives
// ---------------------------------------------------------------------------

function makeFont(size: number, weight: string | number | undefined, family: string | undefined): string {
  const w = weight ?? 'normal';
  const f = family || 'sans-serif';
  return `${w} ${size}px ${f}`;
}

function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radii: [number, number, number, number],
): void {
  if (w <= 0 || h <= 0) return;
  const maxR = Math.min(w / 2, h / 2);
  const [tl, tr, br, bl] = radii.map((r) => Math.max(0, Math.min(maxR, r))) as [
    number,
    number,
    number,
    number,
  ];
  ctx.beginPath();
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  if (tr > 0) ctx.quadraticCurveTo(x + w, y, x + w, y + tr);
  else ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - br);
  if (br > 0) ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
  else ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + bl, y + h);
  if (bl > 0) ctx.quadraticCurveTo(x, y + h, x, y + h - bl);
  else ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + tl);
  if (tl > 0) ctx.quadraticCurveTo(x, y, x + tl, y);
  else ctx.lineTo(x, y);
  ctx.closePath();
  ctx.fill();
}

function strokeRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radii: [number, number, number, number],
  lineWidth: number,
): void {
  if (w <= 0 || h <= 0 || lineWidth <= 0) return;
  const half = lineWidth / 2;
  const ix = x + half;
  const iy = y + half;
  const iw = Math.max(0, w - lineWidth);
  const ih = Math.max(0, h - lineWidth);
  const maxR = Math.min(iw / 2, ih / 2);
  const [tl, tr, br, bl] = radii.map((r) => Math.max(0, Math.min(maxR, r))) as [
    number,
    number,
    number,
    number,
  ];
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.moveTo(ix + tl, iy);
  ctx.lineTo(ix + iw - tr, iy);
  if (tr > 0) ctx.quadraticCurveTo(ix + iw, iy, ix + iw, iy + tr);
  else ctx.lineTo(ix + iw, iy);
  ctx.lineTo(ix + iw, iy + ih - br);
  if (br > 0) ctx.quadraticCurveTo(ix + iw, iy + ih, ix + iw - br, iy + ih);
  else ctx.lineTo(ix + iw, iy + ih);
  ctx.lineTo(ix + bl, iy + ih);
  if (bl > 0) ctx.quadraticCurveTo(ix, iy + ih, ix, iy + ih - bl);
  else ctx.lineTo(ix, iy + ih);
  ctx.lineTo(ix, iy + tl);
  if (tl > 0) ctx.quadraticCurveTo(ix, iy, ix + tl, iy);
  else ctx.lineTo(ix, iy);
  ctx.closePath();
  ctx.stroke();
}

/**
 * Computes visible-range High / Low values aligned with klinecharts' on-chart
 * CandleHighLowPriceView (which uses `[realFrom, realTo)` rather than `[from, to)`
 * so off-screen bars to the left of right-padded charts are excluded).
 */
export function getVisibleRangeHighLow(
  chartStore: Pick<ChartStoreLike, 'getDataList' | 'getVisibleRange' | 'getVisibleRangeHighLowPrice'>,
  isLine: boolean,
): { hi: number; lo: number } {
  let hi = -Infinity;
  let lo = Infinity;
  if (!isLine) {
    const hl = chartStore.getVisibleRangeHighLowPrice?.();
    if (hl && hl.length >= 2) {
      if (hl[0].price !== Number.MIN_SAFE_INTEGER) hi = hl[0].price;
      if (hl[1].price !== Number.MAX_SAFE_INTEGER) lo = hl[1].price;
      return { hi, lo };
    }
  }
  const dataList = chartStore.getDataList();
  const vis = chartStore.getVisibleRange();
  const from = Math.max(0, vis.realFrom ?? vis.from);
  const to = Math.min(dataList.length, vis.realTo ?? vis.to);
  for (let i = from; i < to; i++) {
    const bar = dataList[i];
    if (!bar) continue;
    const h = isLine ? bar.close : bar.high;
    const l = isLine ? bar.close : bar.low;
    if (h > hi) hi = h;
    if (l < lo) lo = l;
  }
  return { hi, lo };
}

function formatAxisNumber(
  value: number,
  precision: number,
  yAxis: YAxisComponentLike,
  chartStore: ChartStoreLike,
  shouldFormatBigNumber = false,
): string {
  const range = yAxis.getRange();
  let text = yAxis.displayValueToText(
    yAxis.realValueToDisplayValue(yAxis.valueToRealValue(value, { range }), { range }),
    precision,
  );
  if (shouldFormatBigNumber) {
    text = chartStore.getInnerFormatter().formatBigNumber(text);
  }
  return chartStore.getDecimalFold().format(chartStore.getThousandsSeparator().format(text));
}

function resolveCompareColor(
  prev: { close: number } | null,
  current: { open: number; close: number },
  lastStyles: Record<string, any>,
  explicitColor: unknown,
): string {
  if (typeof explicitColor === 'function') {
    const res = explicitColor({ prev, current, next: null });
    if (typeof res === 'string' && isOpaqueColor(res)) return res;
  }
  if (typeof explicitColor === 'string' && isOpaqueColor(explicitColor)) {
    return explicitColor;
  }
  const comparePrice =
    lastStyles.compareRule === 'current_open'
      ? current.open
      : (prev?.close ?? current.close);
  if (current.close > comparePrice) return lastStyles.upColor || '#26a69a';
  if (current.close < comparePrice) return lastStyles.downColor || '#ef5350';
  return lastStyles.noChangeColor || '#888888';
}

interface ExtremeTagTheme {
  bg: string;
  color: string;
  border: string;
  font: string;
  size: number;
  weight: string;
  chartBg: string;
}

type ExtremeTagThemeReader = (
  resolvedTheme: 'dark' | 'light',
  fallbackFont: string,
  fallbackSize: number,
) => ExtremeTagTheme;

function readExtremeTagTheme(
  hostEl: HTMLElement,
  resolvedTheme: 'dark' | 'light',
  fallbackFont: string,
  fallbackSize: number,
): ExtremeTagTheme {
  const cs = typeof getComputedStyle === 'function' ? getComputedStyle(hostEl) : null;
  const rawBg = cs?.getPropertyValue('--extreme-tag-bg').trim() ?? '';
  const rawColor = cs?.getPropertyValue('--extreme-tag-color').trim() ?? '';
  const rawBorder = cs?.getPropertyValue('--extreme-tag-border').trim() ?? '';
  const rawFont = cs?.getPropertyValue('--extreme-tag-font').trim() ?? '';
  const rawSize = cs ? parseFloat(cs.getPropertyValue('--extreme-tag-size').trim()) : Number.NaN;
  const rawWeight = cs?.getPropertyValue('--extreme-tag-weight').trim() ?? '';
  const chartBg =
    cs?.getPropertyValue('--chart-bg').trim() ||
    cs?.getPropertyValue('--bg-surface').trim() ||
    (resolvedTheme === 'dark' ? '#171719' : '#ffffff');

  const isDark = resolvedTheme === 'dark';
  return {
    bg: rawBg || (isDark ? '#303234' : '#e4e6e9'),
    color: rawColor || (isDark ? '#e1e3e5' : '#171719'),
    border: rawBorder || 'transparent',
    font: rawFont || fallbackFont,
    size: Number.isFinite(rawSize) && rawSize >= 9 ? rawSize : fallbackSize,
    weight: rawWeight || '500',
    chartBg,
  };
}

// ---------------------------------------------------------------------------
// Unified badge descriptors built per-pane on every frame
// ---------------------------------------------------------------------------

interface LastPriceBadgeDesc {
  kind: 'last';
  id: string;
  priceText: string;
  countdownText: string;
  symbolTag: string;
  bgColor: string;
  textColor: string;
  borderColor: string;
  borderSize: number;
  priceFont: string;
  priceSize: number;
  rowHeight: number;
  countdownBg: string;
  countdownTextColor: string;
  countdownBorderColor: string;
  countdownBorderSize: number;
  countdownFont: string;
  countdownSize: number;
  countdownGap: number;
  countdownHeight: number;
}

interface ExtremeBadgeDesc {
  kind: 'high' | 'low';
  id: string;
  priceText: string;
  leftLabel: string;
  bgColor: string;
  textColor: string;
  borderColor: string;
  font: string;
  size: number;
  rowHeight: number;
}

interface IndicatorBadgeDesc {
  kind: 'indicator';
  id: string;
  priceText: string;
  bgColor: string;
  textColor: string;
  font: string;
  size: number;
  rowHeight: number;
}

type AxisBadgeDesc = LastPriceBadgeDesc | ExtremeBadgeDesc | IndicatorBadgeDesc;

interface ResolvedPaneBadges {
  descs: Map<string, AxisBadgeDesc>;
  layouts: AxisBadgeLayout[];
  chartBg: string;
}

function collectIndicatorBadges(
  pane: DrawPaneLike,
  yAxis: YAxisComponentLike,
  chartStore: ChartStoreLike,
  tone: BadgeTone,
): Array<{ desc: IndicatorBadgeDesc; input: AxisBadgeInput }> {
  const styles = chartStore.getStyles();
  const indStyles = styles.indicator;
  const lastValMark = indStyles?.lastValueMark;
  if (lastValMark && lastValMark.show === false) return [];

  const dataList = chartStore.getDataList();
  const dataIndex = dataList.length - 1;
  if (dataIndex < 0) return [];

  const yAxisIds = new Set<string>([yAxis.id]);
  const defaultYAxisId = pane.getDefaultYAxisId();
  if (pane.isManualYAxis(yAxis.id) && defaultYAxisId) {
    yAxisIds.add(defaultYAxisId);
  }

  const isCandlePane = pane.getId() === 'candle_pane' && yAxis.isInCandle();
  const symbolPricePrecision = chartStore.getSymbol()?.pricePrecision ?? 2;
  const barSpace = chartStore.getBarSpace();
  const yTickText = styles.yAxis?.tickText ?? {};
  const badgeSize = Number(lastValMark?.text?.size ?? yTickText.size ?? 12);
  const badgeFamily = String(lastValMark?.text?.family ?? yTickText.family ?? 'monospace');
  const badgeWeight = '600';
  const badgeFont = makeFont(badgeSize, badgeWeight, badgeFamily);
  const rowHeight = Math.max(18, Math.round(badgeSize + 7));

  const indicators = chartStore
    .getIndicatorsByPaneId(pane.getId())
    .filter((ind) => ind.visible && !ind.id.startsWith('__') && yAxisIds.has(ind.yAxisId));

  const out: Array<{ desc: IndicatorBadgeDesc; input: AxisBadgeInput }> = [];

  for (const ind of indicators) {
    const figures = ind.figures;
    const result = ind.result;
    if (!Array.isArray(figures) || figures.length === 0 || !Array.isArray(result)) continue;
    const row = result[dataIndex];
    if (!row) continue;

    const lineStylesArr: Array<Record<string, any>> =
      (ind.styles as Record<string, any> | null)?.lines ?? indStyles?.lines ?? [];
    const barStylesArr: Array<Record<string, any>> =
      (ind.styles as Record<string, any> | null)?.bars ?? indStyles?.bars ?? [];
    const circleStylesArr: Array<Record<string, any>> =
      (ind.styles as Record<string, any> | null)?.circles ?? indStyles?.circles ?? [];

    let lineIdx = 0;
    let barIdx = 0;
    let circleIdx = 0;

    for (let fIdx = 0; fIdx < figures.length; fIdx++) {
      const fig = figures[fIdx];
      if (!fig || !fig.type || fig.type === 'text') continue;

      let defaultFigStyle: Record<string, any> = {};
      if (fig.type === 'line') {
        defaultFigStyle = lineStylesArr.length > 0 ? lineStylesArr[lineIdx % lineStylesArr.length] : {};
        lineIdx++;
      } else if (fig.type === 'bar') {
        const bs = barStylesArr.length > 0 ? barStylesArr[barIdx % barStylesArr.length] : {};
        defaultFigStyle = { ...bs, color: bs.noChangeColor ?? bs.upColor ?? '#2962ff' };
        barIdx++;
        // Skip histogram/bar figures overlaid directly on the candle price pane
        if (isCandlePane) continue;
      } else if (fig.type === 'circle') {
        const cs = circleStylesArr.length > 0 ? circleStylesArr[circleIdx % circleStylesArr.length] : {};
        defaultFigStyle = { ...cs, color: cs.noChangeColor ?? cs.upColor ?? '#2962ff' };
        circleIdx++;
      } else {
        continue;
      }

      const rawVal = row[fig.key];
      if (typeof rawVal !== 'number' || !Number.isFinite(rawVal)) continue;

      let figStyle = defaultFigStyle;
      if (typeof fig.styles === 'function') {
        try {
          const dyn = fig.styles({
            data: {
              prev: result[dataIndex - 1],
              current: row,
              next: result[dataIndex + 1],
            },
            indicator: ind,
            barSpace,
            defaultStyles: indStyles,
          });
          if (dyn) figStyle = { ...defaultFigStyle, ...dyn };
        } catch {
          // ignore dynamic figure style errors
        }
      }

      const bgColor = typeof figStyle.color === 'string' ? figStyle.color : '';
      if (!isOpaqueColor(bgColor)) continue;
      if (typeof figStyle.size === 'number' && figStyle.size <= 0) continue;

      const y = yAxis.convertToNicePixel(rawVal);
      if (!Number.isFinite(y)) continue;

      const precision =
        isCandlePane && (ind.series === 'price' || ind.name === 'ANTITRADE_CUSTOM_SCRIPT')
          ? symbolPricePrecision
          : ind.precision;
      const text = formatAxisNumber(
        rawVal,
        precision,
        yAxis,
        chartStore,
        Boolean(ind.shouldFormatBigNumber),
      );
      const id = `ind:${ind.id}:${fig.key}:${fIdx}`;
      out.push({
        desc: {
          kind: 'indicator',
          id,
          priceText: text,
          // Same hue as the line, shared lightness: every badge weighs the same and takes white text.
          bgColor: deriveBadgeFill(parseCssColor(bgColor), tone, bgColor),
          textColor: BADGE_TEXT_COLOR,
          font: badgeFont,
          size: badgeSize,
          rowHeight,
        },
        input: {
          id,
          priority: 2,
          idealY: y,
          topExtent: rowHeight / 2,
          bottomExtent: rowHeight / 2,
          preferDir: 'nearest',
        },
      });
    }
  }

  return out;
}

function buildPaneBadges(
  pane: DrawPaneLike,
  yAxisWidget: YAxisWidgetLike,
  hostEl: HTMLElement,
  config: TvYAxisConfig,
  getExtremeTheme?: ExtremeTagThemeReader,
): ResolvedPaneBadges {
  const yAxis = yAxisWidget.getAxisComponent();
  const bounding = yAxisWidget.getBounding();
  const chartStore = pane.getChart().getChartStore();
  const styles = chartStore.getStyles();
  const yTickText = styles.yAxis?.tickText ?? {};
  const fallbackFont = String(yTickText.family ?? 'monospace');
  const fallbackSize = Number(yTickText.size ?? 12);
  const extremeTheme = getExtremeTheme
    ? getExtremeTheme(config.resolvedTheme, fallbackFont, fallbackSize)
    : readExtremeTagTheme(hostEl, config.resolvedTheme, fallbackFont, fallbackSize);

  const descs = new Map<string, AxisBadgeDesc>();
  const inputs: AxisBadgeInput[] = [];

  const isCandleAxis =
    (pane.isDefaultYAxis(yAxis.id) || pane.isManualYAxis(yAxis.id)) && yAxis.isInCandle();

  if (isCandleAxis) {
    const dataList = chartStore.getDataList();
    const precision = chartStore.getSymbol()?.pricePrecision ?? 2;
    const priceMark = styles.candle?.priceMark;
    const lastStyles = priceMark?.last;
    const lastTextStyles = lastStyles?.text;
    const lastBar = dataList[dataList.length - 1];

    // 1. Last price + optional bar countdown (Priority 0)
    if (priceMark?.show && lastStyles?.show && lastTextStyles?.show && lastBar) {
      const prevBar = dataList[dataList.length - 2] ?? null;
      const priceY = yAxis.convertToNicePixel(lastBar.close);
      const bgColor = resolveCompareColor(prevBar, lastBar, lastStyles, lastTextStyles.backgroundColor);
      const priceText = formatAxisNumber(lastBar.close, precision, yAxis, chartStore, false);
      const priceSize = Number(lastTextStyles.size ?? fallbackSize);
      const priceWeight =
        lastTextStyles.weight && lastTextStyles.weight !== 'normal' ? lastTextStyles.weight : '600';
      const priceFamily = String(lastTextStyles.family ?? fallbackFont);
      const padTop = Number(lastTextStyles.paddingTop ?? 2);
      const padBottom = Number(lastTextStyles.paddingBottom ?? 2);
      const rowHeight = Math.max(19, Math.round(priceSize + padTop + padBottom + 3));

      // Check countdown extendText slot 1 (and optional gap spacer slot 0)
      const extendTexts: Array<Record<string, any>> = Array.isArray(lastStyles.extendTexts)
        ? lastStyles.extendTexts
        : [];
      const spacerSlot = extendTexts[0];
      const cdSlot = extendTexts[1] ?? extendTexts[0];
      let countdownText = '';
      if (cdSlot?.show) {
        const cdIdx = extendTexts[1] ? 1 : 0;
        countdownText = chartStore.getInnerFormatter().formatExtendText({
          type: 'last_price',
          data: lastBar,
          index: cdIdx,
        });
      }
      const hasCountdown = countdownText.trim().length > 0;
      const countdownGap =
        hasCountdown && spacerSlot?.show && extendTexts.length > 1
          ? Math.max(0, Math.round(Number(spacerSlot.size ?? 0)))
          : 0;
      const cdSize = Number(cdSlot?.size ?? priceSize);
      const cdWeight = cdSlot?.weight ?? 'normal';
      const cdFamily = String(cdSlot?.family ?? priceFamily);
      const cdPadY = Number(cdSlot?.paddingBottom ?? 2);
      const countdownHeight = hasCountdown
        ? countdownGap > 0
          ? Math.max(16, Math.round(cdSize + cdPadY * 2 + 2))
          : Math.max(15, Math.round(cdSize + cdPadY + 2))
        : 0;
      const countdownBg = hasCountdown
        ? resolveCompareColor(prevBar, lastBar, lastStyles, cdSlot?.backgroundColor)
        : bgColor;

      const textColor =
        typeof lastTextStyles.color === 'string' && isOpaqueColor(lastTextStyles.color)
          ? lastTextStyles.color
          : pickBadgeTextColor(bgColor);
      const countdownTextColor =
        typeof cdSlot?.color === 'string' && isOpaqueColor(cdSlot.color)
          ? cdSlot.color
          : pickBadgeTextColor(countdownBg);

      const desc: LastPriceBadgeDesc = {
        kind: 'last',
        id: 'last_price',
        priceText,
        countdownText: hasCountdown ? countdownText : '',
        symbolTag: config.symbol || '',
        bgColor,
        textColor,
        borderColor: String(lastTextStyles.borderColor ?? 'transparent'),
        borderSize: Number(lastTextStyles.borderSize ?? 0),
        priceFont: makeFont(priceSize, priceWeight, priceFamily),
        priceSize,
        rowHeight,
        countdownBg,
        countdownTextColor,
        countdownBorderColor: String(cdSlot?.borderColor ?? 'transparent'),
        countdownBorderSize: Number(cdSlot?.borderSize ?? 0),
        countdownFont: makeFont(cdSize, cdWeight, cdFamily),
        countdownSize: cdSize,
        countdownGap,
        countdownHeight,
      };
      descs.set(desc.id, desc);
      inputs.push({
        id: desc.id,
        priority: 0,
        idealY: priceY,
        topExtent: rowHeight / 2,
        bottomExtent: rowHeight / 2 + (hasCountdown ? countdownGap + countdownHeight : 0),
        preferDir: 'nearest',
      });
    }

    // 2. Visible-range High / Low tags (Priority 1)
    if (config.showHighLowAxisTags !== false && dataList.length > 0) {
      const isLine = styles.candle?.type === 'area';
      const { hi, lo } = getVisibleRangeHighLow(chartStore, isLine);
      const extRowH = Math.max(19, Math.round(extremeTheme.size + 7));
      const extFont = makeFont(extremeTheme.size, extremeTheme.weight, extremeTheme.font);

      if (Number.isFinite(hi)) {
        const hiY = yAxis.convertToNicePixel(hi);
        if (hiY >= -extRowH && hiY <= bounding.height + extRowH) {
          const desc: ExtremeBadgeDesc = {
            kind: 'high',
            id: 'vis_high',
            priceText: formatAxisNumber(hi, precision, yAxis, chartStore, false),
            leftLabel: '最高价',
            bgColor: extremeTheme.bg,
            textColor: extremeTheme.color,
            borderColor: extremeTheme.border,
            font: extFont,
            size: extremeTheme.size,
            rowHeight: extRowH,
          };
          descs.set(desc.id, desc);
          inputs.push({
            id: desc.id,
            priority: 1,
            idealY: hiY,
            topExtent: extRowH / 2,
            bottomExtent: extRowH / 2,
            preferDir: 'up',
          });
        }
      }

      if (Number.isFinite(lo) && lo !== hi) {
        const loY = yAxis.convertToNicePixel(lo);
        if (loY >= -extRowH && loY <= bounding.height + extRowH) {
          const desc: ExtremeBadgeDesc = {
            kind: 'low',
            id: 'vis_low',
            priceText: formatAxisNumber(lo, precision, yAxis, chartStore, false),
            leftLabel: '最低价',
            bgColor: extremeTheme.bg,
            textColor: extremeTheme.color,
            borderColor: extremeTheme.border,
            font: extFont,
            size: extremeTheme.size,
            rowHeight: extRowH,
          };
          descs.set(desc.id, desc);
          inputs.push({
            id: desc.id,
            priority: 1,
            idealY: loY,
            topExtent: extRowH / 2,
            bottomExtent: extRowH / 2,
            preferDir: 'down',
          });
        }
      }
    }
  }

  // 3. All visible indicators sharing this Y-axis (Priority 2)
  const indEntries = collectIndicatorBadges(
    pane,
    yAxis,
    chartStore,
    BADGE_TONE[config.resolvedTheme],
  );
  for (const { desc, input } of indEntries) {
    // Only show indicator badges whose true value falls inside or very close to the visible Y viewport
    if (input.idealY < -desc.rowHeight || input.idealY > bounding.height + desc.rowHeight) continue;
    descs.set(desc.id, desc);
    inputs.push(input);
  }

  const layouts = layoutAxisBadges(inputs, bounding.height, 2);
  return { descs, layouts, chartBg: extremeTheme.chartBg };
}

function computeAxisTextX(
  yAxis: YAxisComponentLike,
  bounding: BoundingLike,
  styles: Record<string, any>,
): { isRightAxis: boolean; axisLineW: number; tickTextX: number } {
  const isRightAxis = yAxis.isFromZero();
  const yAxisStyles = styles.yAxis ?? {};
  const axisLineW = yAxisStyles.axisLine?.show ? Number(yAxisStyles.axisLine.size ?? 1) : 0;
  const tickLineW = yAxisStyles.tickLine?.show ? Number(yAxisStyles.tickLine.length ?? 3) : 0;
  const marginStart = Number(yAxisStyles.tickText?.marginStart ?? 4);
  const marginEnd = Number(yAxisStyles.tickText?.marginEnd ?? 4);

  if (isRightAxis) {
    return {
      isRightAxis: true,
      axisLineW,
      tickTextX: axisLineW + tickLineW + marginStart,
    };
  }
  return {
    isRightAxis: false,
    axisLineW,
    tickTextX: bounding.width - axisLineW - tickLineW - marginEnd,
  };
}

function drawAlignedAxisText(
  ctx: CanvasRenderingContext2D,
  text: string,
  yCenter: number,
  isRightAxis: boolean,
  tickTextX: number,
  boxX: number,
  boxW: number,
): void {
  const textW = ctx.measureText(text).width;
  ctx.textBaseline = 'middle';
  if (isRightAxis) {
    const maxRight = boxX + boxW - 3;
    const x = tickTextX + textW <= maxRight ? tickTextX : Math.max(boxX + 3, maxRight - textW);
    ctx.textAlign = 'left';
    ctx.fillText(text, x, yCenter);
  } else {
    const minLeft = boxX + 3;
    const x = tickTextX - textW >= minLeft ? tickTextX : Math.min(boxX + boxW - 3, minLeft + textW);
    ctx.textAlign = 'right';
    ctx.fillText(text, x, yCenter);
  }
}

type PaneBadgeResolver = (
  pane: DrawPaneLike,
  yAxisWidget: YAxisWidgetLike,
  config: TvYAxisConfig,
) => ResolvedPaneBadges;

function drawTvYAxisMain(
  ctx: CanvasRenderingContext2D,
  widget: YAxisWidgetLike,
  hostEl: HTMLElement,
  config: TvYAxisConfig,
  resolveBadges?: PaneBadgeResolver,
): void {
  const pane = widget.getPane();
  const yAxis = widget.getAxisComponent();
  const bounding = widget.getBounding();
  const chartStore = pane.getChart().getChartStore();
  const styles = chartStore.getStyles();

  const { descs, layouts, chartBg } = resolveBadges
    ? resolveBadges(pane, widget, config)
    : buildPaneBadges(pane, widget, hostEl, config);
  if (layouts.length === 0) return;

  const { isRightAxis, axisLineW, tickTextX } = computeAxisTextX(yAxis, bounding, styles);

  // Draw lowest priority first so Last Price always paints cleanly on top
  const drawOrder = [...layouts].sort((a, b) => {
    const pa = descs.get(a.id)?.kind === 'last' ? 2 : descs.get(a.id)?.kind === 'indicator' ? 0 : 1;
    const pb = descs.get(b.id)?.kind === 'last' ? 2 : descs.get(b.id)?.kind === 'indicator' ? 0 : 1;
    return pa - pb;
  });

  ctx.save();
  for (const lay of drawOrder) {
    const desc = descs.get(lay.id);
    if (!desc) continue;

    if (desc.kind === 'indicator') {
      const seam = axisLineW;
      const boxX = isRightAxis ? seam : 0;
      const boxW = Math.max(1, bounding.width - seam);
      const radii: [number, number, number, number] = isRightAxis ? [2, 0, 0, 2] : [0, 2, 2, 0];

      ctx.fillStyle = desc.bgColor;
      fillRoundedRect(ctx, boxX, lay.top, boxW, lay.height, radii);

      ctx.font = desc.font;
      ctx.fillStyle = desc.textColor;
      drawAlignedAxisText(ctx, desc.priceText, lay.top + lay.height / 2 + 0.5, isRightAxis, tickTextX, boxX, boxW);
      continue;
    }

    if (desc.kind === 'high' || desc.kind === 'low') {
      // Paired with left tag (最高价 / 最低价): keep a crisp 1px seam between left tag and right full-width box
      const seam = Math.max(1, axisLineW);
      const boxX = isRightAxis ? seam : 0;
      const boxW = Math.max(1, bounding.width - seam);

      // Clean 1px seam divider in chart background color
      ctx.fillStyle = chartBg;
      ctx.fillRect(isRightAxis ? 0 : bounding.width - seam, lay.top, seam, lay.height);

      ctx.fillStyle = desc.bgColor;
      fillRoundedRect(ctx, boxX, lay.top, boxW, lay.height, [0, 0, 0, 0]);
      if (isOpaqueColor(desc.borderColor)) {
        ctx.strokeStyle = desc.borderColor;
        strokeRoundedRect(ctx, boxX, lay.top, boxW, lay.height, [0, 0, 0, 0], 1);
      }

      ctx.font = desc.font;
      ctx.fillStyle = desc.textColor;
      drawAlignedAxisText(ctx, desc.priceText, lay.top + lay.height / 2 + 0.5, isRightAxis, tickTextX, boxX, boxW);
      continue;
    }

    if (desc.kind !== 'last') continue;

    // Last Price (+ optional Countdown)
    const hasLeftSymbol = Boolean(desc.symbolTag);
    const seam = hasLeftSymbol ? Math.max(1, axisLineW) : axisLineW;
    const boxX = isRightAxis ? seam : 0;
    const boxW = Math.max(1, bounding.width - seam);

    if (hasLeftSymbol) {
      // Clean 1px seam divider beside the left symbol tag (height matches price row)
      ctx.fillStyle = chartBg;
      ctx.fillRect(isRightAxis ? 0 : bounding.width - seam, lay.top, seam, desc.rowHeight);
    }

    const hasCd = desc.countdownText.length > 0 && desc.countdownHeight > 0;
    const joinedCd = hasCd && desc.countdownGap === 0 && desc.countdownBg === desc.bgColor;

    if (joinedCd) {
      // Single unified full-width solid pill spanning price + countdown
      const totalH = desc.rowHeight + desc.countdownHeight;
      const radii: [number, number, number, number] = hasLeftSymbol
        ? isRightAxis
          ? [0, 0, 0, 2]
          : [0, 0, 2, 0]
        : isRightAxis
          ? [2, 0, 0, 2]
          : [0, 2, 2, 0];

      ctx.fillStyle = desc.bgColor;
      fillRoundedRect(ctx, boxX, lay.top, boxW, totalH, radii);
      if (desc.borderSize > 0 && isOpaqueColor(desc.borderColor)) {
        ctx.strokeStyle = desc.borderColor;
        strokeRoundedRect(ctx, boxX, lay.top, boxW, totalH, radii, desc.borderSize);
      }

      ctx.font = desc.priceFont;
      ctx.fillStyle = desc.textColor;
      drawAlignedAxisText(
        ctx,
        desc.priceText,
        lay.top + desc.rowHeight / 2 + 0.5,
        isRightAxis,
        tickTextX,
        boxX,
        boxW,
      );

      ctx.font = desc.countdownFont;
      ctx.fillStyle = desc.countdownTextColor;
      ctx.globalAlpha = 0.92;
      drawAlignedAxisText(
        ctx,
        desc.countdownText,
        lay.top + desc.rowHeight + desc.countdownHeight / 2 - 0.5,
        isRightAxis,
        tickTextX,
        boxX,
        boxW,
      );
      ctx.globalAlpha = 1;
    } else {
      // Price row box (full width)
      const priceRadii: [number, number, number, number] = hasLeftSymbol
        ? [0, 0, 0, 0]
        : isRightAxis
          ? [2, 0, 0, 2]
          : [0, 2, 2, 0];
      ctx.fillStyle = desc.bgColor;
      fillRoundedRect(ctx, boxX, lay.top, boxW, desc.rowHeight, priceRadii);
      if (desc.borderSize > 0 && isOpaqueColor(desc.borderColor)) {
        ctx.strokeStyle = desc.borderColor;
        strokeRoundedRect(ctx, boxX, lay.top, boxW, desc.rowHeight, priceRadii, desc.borderSize);
      }
      ctx.font = desc.priceFont;
      ctx.fillStyle = desc.textColor;
      drawAlignedAxisText(
        ctx,
        desc.priceText,
        lay.top + desc.rowHeight / 2 + 0.5,
        isRightAxis,
        tickTextX,
        boxX,
        boxW,
      );

      // Separate countdown box when countdownGap > 0 or custom countdownBg
      if (hasCd) {
        const cdTop = lay.top + desc.rowHeight + desc.countdownGap;
        const cdRadii: [number, number, number, number] = isRightAxis ? [2, 0, 0, 2] : [0, 2, 2, 0];
        ctx.fillStyle = desc.countdownBg;
        fillRoundedRect(ctx, boxX, cdTop, boxW, desc.countdownHeight, cdRadii);
        if (desc.countdownBorderSize > 0 && isOpaqueColor(desc.countdownBorderColor)) {
          ctx.strokeStyle = desc.countdownBorderColor;
          strokeRoundedRect(
            ctx,
            boxX,
            cdTop,
            boxW,
            desc.countdownHeight,
            cdRadii,
            desc.countdownBorderSize,
          );
        }
        ctx.font = desc.countdownFont;
        ctx.fillStyle = desc.countdownTextColor;
        drawAlignedAxisText(
          ctx,
          desc.countdownText,
          cdTop + desc.countdownHeight / 2 + 0.5,
          isRightAxis,
          tickTextX,
          boxX,
          boxW,
        );
      }
    }
  }
  ctx.restore();
}

/**
 * Draw the attached chart-edge label tags immediately beside the Y-axis border on candle_pane:
 * - XAUUSD (symbol ticker paired with the last-price box)
 * - 最高价 / 最低价 (paired with the visible-high / visible-low price boxes)
 */
function drawTvCandleLeftTags(
  ctx: CanvasRenderingContext2D,
  mainWidget: MainWidgetLike,
  pane: DrawPaneLike,
  hostEl: HTMLElement,
  config: TvYAxisConfig,
  resolveBadges?: PaneBadgeResolver,
): void {
  const yAxisWidget = pane.getYAxisWidget();
  if (!yAxisWidget) return;
  const yAxis = yAxisWidget.getAxisComponent();
  if (!yAxis.isInCandle()) return;

  const { descs, layouts } = resolveBadges
    ? resolveBadges(pane, yAxisWidget, config)
    : buildPaneBadges(pane, yAxisWidget, hostEl, config);
  if (layouts.length === 0) return;

  const mainBounding = mainWidget.getBounding();
  const isRightAxis = yAxis.isFromZero();

  // Draw High/Low tags first, then Symbol tag on top
  const ordered = layouts.filter((lay) => {
    const d = descs.get(lay.id);
    return d && (d.kind === 'last' || d.kind === 'high' || d.kind === 'low');
  });
  ordered.sort((a, b) => {
    const pa = descs.get(a.id)?.kind === 'last' ? 1 : 0;
    const pb = descs.get(b.id)?.kind === 'last' ? 1 : 0;
    return pa - pb;
  });

  ctx.save();
  for (const lay of ordered) {
    const desc = descs.get(lay.id);
    if (!desc) continue;

    let label = '';
    let bgColor = '';
    let textColor = '';
    let borderColor = 'transparent';
    let font = '';
    let rowH = 20;

    if (desc.kind === 'last') {
      if (!desc.symbolTag) continue;
      label = desc.symbolTag;
      bgColor = desc.bgColor;
      textColor = desc.textColor;
      borderColor = desc.borderSize > 0 ? desc.borderColor : 'transparent';
      font = desc.priceFont;
      rowH = desc.rowHeight;
    } else if (desc.kind === 'high' || desc.kind === 'low') {
      label = desc.leftLabel;
      bgColor = desc.bgColor;
      textColor = desc.textColor;
      borderColor = desc.borderColor;
      font = desc.font;
      rowH = desc.rowHeight;
    } else {
      continue;
    }

    ctx.font = font;
    const textW = ctx.measureText(label).width;
    const padX = 7;
    const tagW = Math.ceil(textW + padX * 2);
    const tagX = isRightAxis ? Math.round(mainBounding.width - tagW) : 0;
    const radii: [number, number, number, number] = isRightAxis ? [3, 0, 0, 3] : [0, 3, 3, 0];

    ctx.fillStyle = bgColor;
    fillRoundedRect(ctx, tagX, lay.top, tagW, rowH, radii);
    if (isOpaqueColor(borderColor)) {
      ctx.strokeStyle = borderColor;
      strokeRoundedRect(ctx, tagX, lay.top, tagW, rowH, radii, 1);
    }

    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, tagX + tagW / 2, lay.top + rowH / 2 + 0.5);
  }
  ctx.restore();
}

/**
 * Draw the full-width crosshair horizontal price label across the entire Y-axis width.
 */
function drawTvCrosshairYLabel(
  ctx: CanvasRenderingContext2D,
  widget: YAxisWidgetLike,
): void {
  const pane = widget.getPane();
  const chartStore = pane.getChart().getChartStore();
  const crosshair = chartStore.getCrosshair();
  if (typeof crosshair.paneId !== 'string' || crosshair.paneId !== pane.getId()) return;
  if (typeof crosshair.y !== 'number' || !Number.isFinite(crosshair.y)) return;

  const styles = chartStore.getStyles();
  const chStyles = styles.crosshair;
  const hStyles = chStyles?.horizontal;
  const textStyles = hStyles?.text;
  if (!chStyles?.show || !hStyles?.show || !textStyles?.show) return;

  const yAxis = widget.getAxisComponent();
  const bounding = widget.getBounding();
  const value = yAxis.convertFromPixel(crosshair.y);
  if (!Number.isFinite(value)) return;

  let precision = 2;
  let shouldFormatBigNumber = false;
  if (yAxis.isInCandle()) {
    precision = chartStore.getSymbol()?.pricePrecision ?? 2;
  } else {
    let yAxisId = yAxis.id;
    if (pane.isManualYAxis(yAxisId)) {
      yAxisId = pane.getDefaultYAxisId() ?? yAxisId;
    }
    precision = 0;
    const inds = chartStore
      .getIndicatorsByPaneId(pane.getId())
      .filter((ind) => ind.yAxisId === yAxisId);
    for (const ind of inds) {
      precision = Math.max(ind.precision, precision);
      if (ind.shouldFormatBigNumber) shouldFormatBigNumber = true;
    }
  }

  const text = formatAxisNumber(value, precision, yAxis, chartStore, shouldFormatBigNumber);
  const { isRightAxis, axisLineW, tickTextX } = computeAxisTextX(yAxis, bounding, styles);
  const seam = axisLineW;
  const boxX = isRightAxis ? seam : 0;
  const boxW = Math.max(1, bounding.width - seam);

  const fontSize = Number(textStyles.size ?? 12);
  const padTop = Number(textStyles.paddingTop ?? 2);
  const padBottom = Number(textStyles.paddingBottom ?? 2);
  const boxH = Math.max(19, Math.round(fontSize + padTop + padBottom + 3));
  const top = Math.round(Math.max(0, Math.min(bounding.height - boxH, crosshair.y - boxH / 2)));
  const radii: [number, number, number, number] = isRightAxis ? [2, 0, 0, 2] : [0, 2, 2, 0];

  ctx.save();
  ctx.fillStyle = textStyles.backgroundColor || '#3f4143';
  fillRoundedRect(ctx, boxX, top, boxW, boxH, radii);
  if (Number(textStyles.borderSize ?? 0) > 0 && isOpaqueColor(textStyles.borderColor)) {
    ctx.strokeStyle = textStyles.borderColor;
    strokeRoundedRect(ctx, boxX, top, boxW, boxH, radii, Number(textStyles.borderSize));
  }

  ctx.font = makeFont(fontSize, textStyles.weight ?? '500', textStyles.family);
  ctx.fillStyle = textStyles.color || '#ffffff';
  drawAlignedAxisText(ctx, text, top + boxH / 2 + 0.5, isRightAxis, tickTextX, boxX, boxW);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Public lifecycle attachment per Chart instance
// ---------------------------------------------------------------------------

/**
 * Attach TradingView-style full-width Y-axis badges (Last Price + Countdown + Symbol Tag,
 * Visible High/Low tags, all visible Overlay & Sub-pane Indicator values, and full-width
 * Crosshair Y-axis label) directly into klinecharts v10's native 60fps canvas pipeline.
 */
export function attachTradingViewYAxis(
  chart: Chart,
  hostEl: HTMLElement,
  getConfig: () => TvYAxisConfig,
): () => void {
  const internal = chart as unknown as ChartInternalLike;
  const patchedYAxisWidgets = new WeakSet<object>();
  const patchedMainWidgets = new WeakSet<object>();
  const patchedPanes = new WeakSet<object>();
  const restorers: Array<() => void> = [];

  // Cache CSS variable reads from getComputedStyle so canvas redraws during drag
  // never trigger synchronous style recalculation / layout thrashing.
  let extremeThemeCache: { key: string; value: ExtremeTagTheme } | null = null;
  const getExtremeTheme: ExtremeTagThemeReader = (resolvedTheme, fallbackFont, fallbackSize) => {
    const key = `${resolvedTheme}|${fallbackFont}|${fallbackSize}`;
    if (extremeThemeCache && extremeThemeCache.key === key) {
      return extremeThemeCache.value;
    }
    const value = readExtremeTagTheme(hostEl, resolvedTheme, fallbackFont, fallbackSize);
    extremeThemeCache = { key, value };
    return value;
  };

  if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined' && document.documentElement) {
    const themeObserver = new MutationObserver(() => {
      extremeThemeCache = null;
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'style'],
    });
    restorers.push(() => themeObserver.disconnect());
  }

  // Share candle_pane badge layout between drawTvCandleLeftTags and drawTvYAxisMain
  // within the same animation frame, clearing on the next macrotask.
  let candleBadgeCache: {
    yAxisWidget: YAxisWidgetLike;
    rangeRef: unknown;
    height: number;
    symbol: string;
    resolvedTheme: 'dark' | 'light';
    showHighLow: boolean;
    result: ResolvedPaneBadges;
  } | null = null;
  let badgeCacheClearTimer: ReturnType<typeof setTimeout> | null = null;
  const resolveBadges: PaneBadgeResolver = (pane, yAxisWidget, config) => {
    if (pane.getId() === 'candle_pane') {
      const yAxis = yAxisWidget.getAxisComponent();
      const rangeRef = yAxis.getRange();
      const height = yAxisWidget.getBounding().height;
      const showHighLow = config.showHighLowAxisTags !== false;
      if (
        candleBadgeCache &&
        candleBadgeCache.yAxisWidget === yAxisWidget &&
        candleBadgeCache.rangeRef === rangeRef &&
        candleBadgeCache.height === height &&
        candleBadgeCache.symbol === config.symbol &&
        candleBadgeCache.resolvedTheme === config.resolvedTheme &&
        candleBadgeCache.showHighLow === showHighLow
      ) {
        return candleBadgeCache.result;
      }
      const result = buildPaneBadges(pane, yAxisWidget, hostEl, config, getExtremeTheme);
      candleBadgeCache = {
        yAxisWidget,
        rangeRef,
        height,
        symbol: config.symbol,
        resolvedTheme: config.resolvedTheme,
        showHighLow,
        result,
      };
      if (badgeCacheClearTimer === null) {
        badgeCacheClearTimer = setTimeout(() => {
          badgeCacheClearTimer = null;
          candleBadgeCache = null;
        }, 0);
      }
      return result;
    }
    return buildPaneBadges(pane, yAxisWidget, hostEl, config, getExtremeTheme);
  };
  restorers.push(() => {
    if (badgeCacheClearTimer !== null) {
      clearTimeout(badgeCacheClearTimer);
      badgeCacheClearTimer = null;
    }
    candleBadgeCache = null;
    extremeThemeCache = null;
  });

  const patchYAxisWidget = (widget: YAxisWidgetLike | null | undefined) => {
    if (!widget || patchedYAxisWidgets.has(widget)) return;
    patchedYAxisWidgets.add(widget);

    const origUpdateMain = widget.updateMain.bind(widget);
    const origUpdateOverlay = widget.updateOverlay.bind(widget);

    widget.updateMain = (ctx: CanvasRenderingContext2D) => {
      if (widget._yAxisView) {
        widget._yAxisView.draw(ctx);
      } else {
        origUpdateMain(ctx);
      }
      drawTvYAxisMain(ctx, widget, hostEl, getConfig(), resolveBadges);
    };

    widget.updateOverlay = (ctx: CanvasRenderingContext2D) => {
      const pane = widget.getPane();
      if (widget._overlayYAxisView && pane.isDefaultYAxis(widget._yAxis.id)) {
        widget._overlayYAxisView.draw(ctx);
      }
      drawTvCrosshairYLabel(ctx, widget);
    };

    restorers.push(() => {
      widget.updateMain = origUpdateMain;
      widget.updateOverlay = origUpdateOverlay;
    });
  };

  const patchPane = (pane: DrawPaneLike | null | undefined) => {
    if (!pane || patchedPanes.has(pane)) return;
    if (pane.getId() === 'x_axis_pane') return;
    patchedPanes.add(pane);

    for (const yw of pane.getYAxisWidgets()) {
      patchYAxisWidget(yw);
    }

    // klinecharts v10 recreates YAxisWidget via `pane.createYAxisWidget(...)` whenever
    // the Y-axis mode changes (e.g. normal <-> percentage <-> logarithm). Intercept both
    // the public v10 method and any underscore variant so recreated widgets stay patched.
    if (typeof pane.createYAxisWidget === 'function') {
      const origCreateYW = pane.createYAxisWidget;
      pane.createYAxisWidget = function (...args: unknown[]) {
        const yw = origCreateYW.apply(pane, args);
        patchYAxisWidget(yw);
        return yw;
      };
      restorers.push(() => {
        pane.createYAxisWidget = origCreateYW;
      });
    } else if (typeof pane._createYAxisWidget === 'function') {
      const origCreateYW = pane._createYAxisWidget;
      pane._createYAxisWidget = function (...args: unknown[]) {
        const yw = origCreateYW.apply(pane, args);
        patchYAxisWidget(yw);
        return yw;
      };
      restorers.push(() => {
        pane._createYAxisWidget = origCreateYW;
      });
    }

    // Belt-and-suspenders: also re-verify widgets right after `createOrOverrideYAxis`
    if (typeof pane.createOrOverrideYAxis === 'function') {
      const origCreateOrOverride = pane.createOrOverrideYAxis;
      pane.createOrOverrideYAxis = function (...args: unknown[]) {
        const res = origCreateOrOverride.apply(pane, args);
        for (const yw of pane.getYAxisWidgets()) {
          patchYAxisWidget(yw);
        }
        return res;
      };
      restorers.push(() => {
        pane.createOrOverrideYAxis = origCreateOrOverride;
      });
    }

    if (pane.getId() === 'candle_pane') {
      const mainWidget = pane.getMainWidget();
      if (mainWidget && !patchedMainWidgets.has(mainWidget)) {
        patchedMainWidgets.add(mainWidget);
        const origMainUpdate = mainWidget.updateMain.bind(mainWidget);
        mainWidget.updateMain = (ctx: CanvasRenderingContext2D) => {
          // O(1) WeakSet check guarantees recreated YAxisWidgets are patched before their draw pass
          for (const yw of pane.getYAxisWidgets()) {
            patchYAxisWidget(yw);
          }
          origMainUpdate(ctx);
          const config = getConfig();
          drawTvCandleLeftTags(ctx, mainWidget, pane, hostEl, config, resolveBadges);
        };
        restorers.push(() => {
          mainWidget.updateMain = origMainUpdate;
        });
      }
    }
  };

  // Patch existing panes immediately
  if (typeof internal.getDrawPanes === 'function') {
    for (const pane of internal.getDrawPanes()) {
      patchPane(pane);
    }
  }

  // Intercept dynamically added sub-panes (MACD, RSI, VOL, custom scripts, etc.)
  if (typeof internal._createPane === 'function') {
    const origCreatePane = internal._createPane.bind(internal);
    internal._createPane = (...args: unknown[]) => {
      const pane = origCreatePane(...args);
      patchPane(pane);
      return pane;
    };
    restorers.push(() => {
      internal._createPane = origCreatePane;
    });
  }

  // Repaint immediately so live re-attachments (e.g. HMR) take effect right away
  try {
    internal.updatePane?.(4);
  } catch {
    // ignore if chart layout is not yet ready
  }

  return () => {
    for (let i = restorers.length - 1; i >= 0; i--) {
      try {
        restorers[i]();
      } catch {
        // ignore cleanup errors on disposed charts
      }
    }
  };
}
