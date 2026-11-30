import type { Chart } from 'klinecharts';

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
