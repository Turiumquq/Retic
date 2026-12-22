type OverlayInfo = {
  overlay: { id: string } | null;
  figureType: string;
  figure?: { key?: string } | null;
};

type InteractionStore = {
  getHoverOverlayInfo: () => OverlayInfo;
  getClickOverlayInfo: () => OverlayInfo;
  setClickOverlayInfo: (
    info: OverlayInfo & { paneId: string; figureIndex: number },
    onSelected: () => void,
    onDeselected: () => void,
  ) => void;
};

function storeOf(chart: unknown): InteractionStore | null {
  return (chart as { getChartStore?: () => InteractionStore }).getChartStore?.() ?? null;
}

/** Whether klinecharts would show this overlay's handles: hovered or selected. */
export function handlesActive(chart: unknown, overlayId: string): boolean {
  const store = storeOf(chart);
  if (!store) return true;
  const hit = (info: OverlayInfo) => info.overlay?.id === overlayId && info.figureType !== 'none';
  return hit(store.getHoverOverlayInfo()) || hit(store.getClickOverlayInfo());
}

/** Whether this overlay is the clicked (selected) one; hover doesn't count. */
export function overlaySelected(chart: unknown, overlayId: string): boolean {
  const store = storeOf(chart);
  if (!store) return true;
  const info = store.getClickOverlayInfo();
  return info.overlay?.id === overlayId && info.figureType !== 'none';
}

/**
 * Makes klinecharts forget the clicked drawing. It remembers it by id, even after the
 * drawing is removed and recreated (timeframe switch, undo), and then reports no selection
 * when that drawing is clicked again.
 */
export function clearOverlaySelection(chart: unknown): void {
  const store = storeOf(chart);
  if (!store?.getClickOverlayInfo().overlay) return;
  const noop = () => {};
  store.setClickOverlayInfo(
    { paneId: 'candle_pane', overlay: null, figureType: 'none', figureIndex: -1, figure: null },
    noop,
    noop,
  );
}

/** Key of this overlay's figure under the pointer, if any. */
export function hoveredFigureKey(chart: unknown, overlayId: string): string | null {
  const info = storeOf(chart)?.getHoverOverlayInfo();
  if (!info || info.overlay?.id !== overlayId) return null;
  return info.figure?.key ?? null;
}
