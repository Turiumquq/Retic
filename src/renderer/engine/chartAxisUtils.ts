import type { AxisRange, Chart } from 'klinecharts';

/**
 * Format a percentage Y-axis value with explicit sign for positive values,
 * normalizing near-zero negative floats (`-0.00%`) to `0.00%`.
 */
export function formatPercentageAxisText(value: number): string {
  if (!Number.isFinite(value)) return '0.00%';
  const rounded = Number(value.toFixed(2));
  const safe = Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
  return `${safe > 0 ? '+' : ''}${safe.toFixed(2)}%`;
}

/**
 * Resolve the 0% reference price for the percentage Y-axis:
 * - When a chart has an explicit baseline registered (e.g. intraday area chart's
 *   previous close / session baseline), anchor 0% to that baseline.
 * - Otherwise (e.g. multi-day K-line charts), keep klinecharts' default of
 *   anchoring 0% to the first visible bar's close.
 */
export function resolvePercentageAxisBasePrice(
  chart: Pick<Chart, 'id' | 'getDataList' | 'getVisibleRange'>,
  baselineByChartId: ReadonlyMap<string, number>,
): number | null {
  const registered = baselineByChartId.get(chart.id);
  if (typeof registered === 'number' && Number.isFinite(registered) && registered > 0) {
    return registered;
  }
  const dataList = chart.getDataList();
  const visibleRange = chart.getVisibleRange();
  const firstVisible = dataList[visibleRange.from];
  if (
    firstVisible &&
    typeof firstVisible.close === 'number' &&
    Number.isFinite(firstVisible.close) &&
    firstVisible.close > 0
  ) {
    return firstVisible.close;
  }
  return null;
}

/**
 * Convert a price-space `defaultRange` into a percentage `AxisRange` anchored
 * at `basePrice` (`(price - basePrice) / basePrice * 100`).
 */
export function computePercentageAxisRange(
  defaultRange: AxisRange,
  basePrice: number,
): AxisRange {
  if (!Number.isFinite(basePrice) || basePrice <= 0) {
    return defaultRange;
  }
  let from = defaultRange.from;
  let to = defaultRange.to;
  if (from === to) {
    const span = Math.max(Math.abs(basePrice) * 1e-4, 1e-6);
    from -= span;
    to += span;
  }
  const range = to - from;
  const realFrom = ((from - basePrice) / basePrice) * 100;
  const realTo = ((to - basePrice) / basePrice) * 100;
  const realRange = realTo - realFrom;
  return {
    from,
    to,
    range,
    realFrom,
    realTo,
    realRange,
    displayFrom: realFrom,
    displayTo: realTo,
    displayRange: realRange,
  };
}

export interface PercentageAxisLike {
  name?: string;
  getRange: () => AxisRange;
  setRange?: (range: AxisRange) => void;
  getAutoCalcTickFlag?: () => boolean;
}

export interface PercentageAxisHostLike
  extends Pick<Chart, 'id' | 'getDataList' | 'getVisibleRange'> {
  getYAxes: (filter: { paneId: string }) => PercentageAxisLike[];
  overrideYAxis: (yAxis: { paneId: string }) => void;
}

/**
 * Keep `%` axes anchored to the current 0% price (first visible bar unless a
 * baseline is registered). klinecharts only rebuilds ticks when the price
 * from/to changes, and a manually scaled axis never recomputes its range, so
 * after scrolling the labels would otherwise stay on the old base.
 */
export function refreshPercentageAxisBase(
  chart: PercentageAxisHostLike,
  baselineByChartId: ReadonlyMap<string, number>,
  axisNames: readonly string[],
  paneId = 'candle_pane',
): void {
  let dirty = false;
  for (const axis of chart.getYAxes({ paneId })) {
    if (!axis.name || !axisNames.includes(axis.name)) continue;
    const base = resolvePercentageAxisBasePrice(chart, baselineByChartId);
    if (base === null) continue;
    const range = axis.getRange();
    const current =
      range.realRange !== 0 && range.range !== 0
        ? range.from - (range.realFrom * range.range) / range.realRange
        : null;
    if (current !== null && Math.abs(current - base) <= Math.abs(base) * 1e-9) continue;
    if (axis.getAutoCalcTickFlag?.() === false && range.range !== 0) {
      axis.setRange?.(computePercentageAxisRange(range, base));
    }
    dirty = true;
  }
  if (dirty) chart.overrideYAxis({ paneId });
}

/** Area (分时) axis: data high/low padded 20% each side, split into 4 equal bands. */
export const AREA_AXIS_PAD_RATIO = 0.2;
export const AREA_AXIS_BANDS = 4;
/** Room (px) above the top line and below the bottom line so their labels are not cut off. */
export const AREA_AXIS_EDGE_PX = 10;

export function computeAreaAxisBand(
  low: number,
  high: number,
): { from: number; to: number } | null {
  if (!Number.isFinite(low) || !Number.isFinite(high)) return null;
  const lo = Math.min(low, high);
  const hi = Math.max(low, high);
  const span = hi - lo;
  const pad = span > 0 ? span * AREA_AXIS_PAD_RATIO : Math.max(Math.abs(hi) * 0.001, 1e-6);
  return { from: lo - pad, to: hi + pad };
}

/**
 * Recover the band inside a final axis range by undoing klinecharts' gap, which it adds
 * after `createRange` (a gap ≥ 1 is pixels, below 1 a share of the pane height).
 */
export function areaAxisBandFromRange(
  range: { from: number; range: number },
  height: number,
  gap: { top?: number; bottom?: number },
): { from: number; to: number } {
  const rate = (g = 0) => (g >= 1 ? g / Math.max(1, height) : g);
  const bandRange = range.range / (1 + rate(gap.top) + rate(gap.bottom));
  const from = range.from + bandRange * rate(gap.bottom);
  return { from, to: from + bandRange };
}

/** Grid line values from top to bottom (`AREA_AXIS_BANDS + 1` lines). */
export function areaAxisLineValues(band: { from: number; to: number }): number[] {
  const step = (band.to - band.from) / AREA_AXIS_BANDS;
  return Array.from({ length: AREA_AXIS_BANDS + 1 }, (_, i) => band.to - step * i);
}

export interface AutoScaleYAxisLike {
  id?: string;
  paneId?: string;
  getAutoCalcTickFlag?: () => boolean;
  setAutoCalcTickFlag?: (flag: boolean) => void;
}

export type ChartYAxisHostLike = Pick<Chart, 'getYAxes' | 'overrideYAxis'>;

/**
 * Returns true if the target pane's Y-axes are using automatic price scaling
 * (i.e. none has `_autoCalcTickFlag` flipped to false via manual Y-axis drag/zoom).
 */
export function isChartYAxisAutoScale(
  chart: ChartYAxisHostLike,
  paneId = 'candle_pane',
): boolean {
  const axes = chart.getYAxes({ paneId }) as AutoScaleYAxisLike[];
  if (!Array.isArray(axes) || axes.length === 0) return true;
  return axes.every((ax) => ax.getAutoCalcTickFlag?.() !== false);
}

/**
 * Re-enables automatic Y-axis range calculation and triggers an immediate axis
 * recalculation + layout pass for the target pane (or all non-X panes if omitted).
 */
export function resetChartYAxisAutoScale(
  chart: ChartYAxisHostLike,
  paneId?: string,
): void {
  const axes = chart.getYAxes(paneId ? { paneId } : {}) as AutoScaleYAxisLike[];
  const paneIds = new Set<string>();
  for (const ax of axes) {
    ax.setAutoCalcTickFlag?.(true);
    if (ax.paneId) paneIds.add(ax.paneId);
  }
  if (paneIds.size === 0) {
    paneIds.add(paneId ?? 'candle_pane');
  }
  for (const pid of paneIds) {
    chart.overrideYAxis({ paneId: pid });
  }
}

export interface AxisWheelBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type AxisWheelAction =
  | { kind: 'none' }
  | { kind: 'invert-y-axis' }
  | { kind: 'zoom-x-axis'; scale: number };

/**
 * Decide how a vertical wheel gesture over chart axes should be handled:
 * - klinecharts v10 computes Y-axis wheel zoom as `range * (1 + scale * 0.05)`,
 *   which expands the price span (zooming OUT) on wheel-up — the exact opposite
 *   of the main chart and TradingView. Inverting `deltaY` over the Y-axis strip
 *   aligns wheel-up = zoom in / wheel-down = zoom out across every pane.
 * - klinecharts ignores vertical wheel over the X-axis; map it to horizontal
 *   zoom in the same direction (wheel-up = zoom in, wheel-down = zoom out).
 */
export function resolveAxisWheelAction(
  point: { x: number; y: number },
  layout: {
    yAxisStrip: AxisWheelBox | null;
    xAxisBox: AxisWheelBox | null;
    xAxisMain: AxisWheelBox | null;
  },
  wheel: { deltaX: number; deltaY: number; deltaMode?: number },
): AxisWheelAction {
  if (!Number.isFinite(wheel.deltaY) || wheel.deltaY === 0) return { kind: 'none' };
  if (Math.abs(wheel.deltaX) > Math.abs(wheel.deltaY)) return { kind: 'none' };

  const xAxisTop = layout.xAxisBox ? layout.xAxisBox.top : Infinity;
  const yStrip = layout.yAxisStrip;
  if (
    yStrip &&
    yStrip.width > 0 &&
    point.x >= yStrip.left &&
    point.x <= yStrip.left + yStrip.width &&
    point.y >= 0 &&
    point.y < xAxisTop
  ) {
    return { kind: 'invert-y-axis' };
  }

  const xBox = layout.xAxisBox;
  const xMain = layout.xAxisMain ?? xBox;
  if (
    xBox &&
    xMain &&
    xBox.height > 0 &&
    point.y >= xBox.top &&
    point.y <= xBox.top + xBox.height &&
    point.x >= xMain.left &&
    point.x <= xMain.left + xMain.width
  ) {
    let norm = -(wheel.deltaY / 100);
    if (wheel.deltaMode === 1) norm *= 32; // DOM_DELTA_LINE
    else if (wheel.deltaMode === 2) norm *= 120; // DOM_DELTA_PAGE
    const step = Math.sign(norm) * Math.min(1, Math.abs(norm));
    return { kind: 'zoom-x-axis', scale: Math.max(0.5, 1 + step * 0.1) };
  }

  return { kind: 'none' };
}

const INVERTED_Y_WHEEL_MARK = Symbol('antitrade.invertedYWheel');

/**
 * Attach a capture-phase wheel listener to the chart host element that fixes
 * klinecharts' inverted Y-axis wheel direction and enables consistent X-axis
 * wheel zooming. Returns a cleanup function.
 */
export function attachAxisWheelZoomFix(
  hostEl: HTMLElement,
  chart: Chart,
  onAxisZoom?: () => void,
): () => void {
  const onWheelCapture = (ev: WheelEvent) => {
    if ((ev as unknown as Record<symbol, boolean>)[INVERTED_Y_WHEEL_MARK]) return;
    const rect = hostEl.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;

    const action = resolveAxisWheelAction(
      { x, y },
      {
        yAxisStrip: chart.getSize('candle_pane', 'yAxis'),
        xAxisBox: chart.getSize('x_axis_pane', 'root'),
        xAxisMain: chart.getSize('x_axis_pane', 'main'),
      },
      { deltaX: ev.deltaX, deltaY: ev.deltaY, deltaMode: ev.deltaMode },
    );

    if (action.kind === 'invert-y-axis') {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      const synthetic = new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        clientX: ev.clientX,
        clientY: ev.clientY,
        screenX: ev.screenX,
        screenY: ev.screenY,
        deltaX: ev.deltaX,
        deltaY: -ev.deltaY,
        deltaZ: ev.deltaZ,
        deltaMode: ev.deltaMode,
        ctrlKey: ev.ctrlKey,
        shiftKey: ev.shiftKey,
        altKey: ev.altKey,
        metaKey: ev.metaKey,
      });
      (synthetic as unknown as Record<symbol, boolean>)[INVERTED_Y_WHEEL_MARK] = true;
      (ev.target ?? hostEl).dispatchEvent(synthetic);
      if (onAxisZoom) requestAnimationFrame(onAxisZoom);
      return;
    }

    if (action.kind === 'zoom-x-axis') {
      if (!chart.isZoomEnabled()) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      chart.zoomAtCoordinate(action.scale, { x, y });
      if (onAxisZoom) requestAnimationFrame(onAxisZoom);
    }
  };

  hostEl.addEventListener('wheel', onWheelCapture, { capture: true, passive: false });
  return () => {
    hostEl.removeEventListener('wheel', onWheelCapture, { capture: true });
  };
}
