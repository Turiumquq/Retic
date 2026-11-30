import type {
  ChartSlotState,
  IndicatorInstance,
  IndicatorLineStyleConfig,
  LayoutMode,
  PersistedState,
  VolumeDisplayMode,
  WorkspaceTab,
} from './types.js';

export function isOverlayVolumeIndicator(
  ind: Pick<IndicatorInstance, 'kind' | 'name'>,
  volumeDisplayMode?: VolumeDisplayMode,
): boolean {
  return volumeDisplayMode === 'overlay' && ind.kind === 'builtin' && ind.name === 'VOL';
}

export function getEffectiveIndicatorPaneType(
  ind: Pick<IndicatorInstance, 'kind' | 'name' | 'paneType'>,
  volumeDisplayMode?: VolumeDisplayMode,
): 'overlay' | 'sub' {
  return isOverlayVolumeIndicator(ind, volumeDisplayMode) ? 'overlay' : ind.paneType;
}

export function hasVisibleOverlayVolume(
  indicators: ReadonlyArray<Pick<IndicatorInstance, 'kind' | 'name' | 'visible'>>,
  volumeDisplayMode?: VolumeDisplayMode,
): boolean {
  return indicators.some((ind) => ind.visible && isOverlayVolumeIndicator(ind, volumeDisplayMode));
}

export const DEFAULT_SUB_PANE_HEIGHT = 100;
export const MIN_SUB_PANE_HEIGHT = 30;
export const MAX_SUB_PANE_HEIGHT = 800;
export const COLLAPSED_SUB_PANE_HEIGHT = 28;

export function sanitizePaneHeight(raw: unknown): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
    return undefined;
  }
  return Math.max(MIN_SUB_PANE_HEIGHT, Math.min(MAX_SUB_PANE_HEIGHT, Math.round(raw)));
}

function sanitizeLineStyles(raw: unknown): IndicatorLineStyleConfig[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: IndicatorLineStyleConfig[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<IndicatorLineStyleConfig>;
    if (typeof obj.color !== 'string' || !obj.color.trim()) continue;
    const size =
      typeof obj.size === 'number' && Number.isFinite(obj.size) && obj.size > 0
        ? obj.size
        : 1.5;
    const style: 'solid' | 'dashed' = obj.style === 'dashed' ? 'dashed' : 'solid';
    out.push({ color: obj.color.trim(), size, style });
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeParams(raw: unknown): Record<string, number | string | boolean> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, number | string | boolean> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (
      (typeof val === 'number' && Number.isFinite(val)) ||
      typeof val === 'string' ||
      typeof val === 'boolean'
    ) {
      out[key] = val;
    }
  }
  return out;
}

export function sanitizeIndicatorInstance(raw: unknown): IndicatorInstance | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<IndicatorInstance>;
  if (typeof obj.instanceId !== 'string' || !obj.instanceId.trim()) return null;
  if (obj.kind !== 'builtin' && obj.kind !== 'custom') return null;
  if (typeof obj.name !== 'string' || !obj.name.trim()) return null;
  if (obj.paneType !== 'overlay' && obj.paneType !== 'sub') return null;

  const paneHeight = obj.paneType === 'sub' ? sanitizePaneHeight(obj.paneHeight) : undefined;
  const dynamicPeriods = Array.isArray(obj.dynamicPeriods)
    ? obj.dynamicPeriods.filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
    : undefined;
  const lineStyles = sanitizeLineStyles(obj.lineStyles);

  const sanitized: IndicatorInstance = {
    instanceId: obj.instanceId.trim(),
    kind: obj.kind,
    name: obj.name.trim(),
    title: typeof obj.title === 'string' && obj.title.trim() ? obj.title : obj.name.trim(),
    paneType: obj.paneType,
    params: sanitizeParams(obj.params),
    visible: typeof obj.visible === 'boolean' ? obj.visible : true,
  };

  if (typeof obj.paneId === 'string' && obj.paneId.trim()) {
    sanitized.paneId = obj.paneId.trim();
  }
  if (paneHeight !== undefined) {
    sanitized.paneHeight = paneHeight;
  }
  if (obj.paneType === 'sub' && obj.paneCollapsed === true) {
    sanitized.paneCollapsed = true;
  }
  if (dynamicPeriods !== undefined) {
    sanitized.dynamicPeriods = [...dynamicPeriods];
  }
  if (lineStyles !== undefined) {
    sanitized.lineStyles = lineStyles;
  }
  if (typeof obj.scriptId === 'string' && obj.scriptId.trim()) {
    sanitized.scriptId = obj.scriptId.trim();
  }

  return sanitized;
}

export function cloneIndicatorInstance(
  ind: IndicatorInstance,
  newInstanceId?: string,
): IndicatorInstance {
  const paneHeight = ind.paneType === 'sub' ? sanitizePaneHeight(ind.paneHeight) : undefined;
  const cloned: IndicatorInstance = {
    ...ind,
    instanceId: newInstanceId ?? ind.instanceId,
    params: { ...(ind.params ?? {}) },
    dynamicPeriods: ind.dynamicPeriods ? [...ind.dynamicPeriods] : undefined,
    lineStyles: ind.lineStyles ? ind.lineStyles.map((ls) => ({ ...ls })) : undefined,
  };
  if (paneHeight !== undefined) {
    cloned.paneHeight = paneHeight;
  } else {
    delete cloned.paneHeight;
  }
  if (ind.paneType === 'sub' && ind.paneCollapsed === true) {
    cloned.paneCollapsed = true;
  } else {
    delete cloned.paneCollapsed;
  }
  return cloned;
}

export function cloneIndicatorsPreservingIds(
  indicators: IndicatorInstance[],
): IndicatorInstance[] {
  return indicators.map((ind) => cloneIndicatorInstance(ind));
}

export function syncIndicatorsToTabs(
  tabs: WorkspaceTab[],
  indicators: IndicatorInstance[],
): WorkspaceTab[] {
  return tabs.map((tab) => ({
    ...tab,
    slots: tab.slots.map((slot) => ({
      ...slot,
      indicators: cloneIndicatorsPreservingIds(indicators),
    })),
  }));
}

export function detachTabSlotIndicatorIds(
  tabs: WorkspaceTab[],
  activeTabId: string,
  activeSlotId: string,
  idFactory: (prefix: string) => string,
): WorkspaceTab[] {
  return tabs.map((tab) => ({
    ...tab,
    slots: tab.slots.map((slot) => {
      if (tab.id === activeTabId && slot.slotId === activeSlotId) {
        return {
          ...slot,
          indicators: cloneIndicatorsPreservingIds(slot.indicators),
        };
      }
      return {
        ...slot,
        indicators: slot.indicators.map((ind) =>
          cloneIndicatorInstance(ind, idFactory(ind.kind === 'custom' ? 'cs' : 'bi')),
        ),
      };
    }),
  }));
}

export function resolveSharedIndicatorsFromLoaded(
  loaded: Partial<PersistedState>,
  resolvedTabs: {
    tabs: WorkspaceTab[];
    activeTabId: string;
    layout: LayoutMode;
    slots: ChartSlotState[];
    activeSlotId: string;
  },
  syncEnabled: boolean,
): {
  sharedIndicators: IndicatorInstance[];
  tabs: WorkspaceTab[];
  slots: ChartSlotState[];
} {
  let sharedIndicators: IndicatorInstance[];
  if (Array.isArray(loaded.sharedIndicators)) {
    sharedIndicators = loaded.sharedIndicators
      .map((item) => sanitizeIndicatorInstance(item))
      .filter((item): item is IndicatorInstance => item !== null);
  } else {
    const activeTab =
      resolvedTabs.tabs.find((t) => t.id === resolvedTabs.activeTabId) ??
      resolvedTabs.tabs[0];
    const activeSlot =
      activeTab?.slots.find((s) => s.slotId === activeTab.activeSlotId) ??
      activeTab?.slots[0];
    sharedIndicators = (activeSlot?.indicators ?? [])
      .map((item) => sanitizeIndicatorInstance(item))
      .filter((item): item is IndicatorInstance => item !== null);
  }

  if (syncEnabled) {
    const syncedTabs = syncIndicatorsToTabs(resolvedTabs.tabs, sharedIndicators);
    const activeTab =
      syncedTabs.find((t) => t.id === resolvedTabs.activeTabId) ?? syncedTabs[0];
    return {
      sharedIndicators,
      tabs: syncedTabs,
      slots: activeTab ? activeTab.slots : resolvedTabs.slots,
    };
  }

  return {
    sharedIndicators,
    tabs: resolvedTabs.tabs,
    slots: resolvedTabs.slots,
  };
}

export function resolveAppliedSubPaneHeights(
  subIndicators: Array<{ instanceId: string; paneHeight?: number; paneCollapsed?: boolean }>,
  containerHeight: number,
): Map<string, number> {
  const result = new Map<string, number>();
  if (subIndicators.length === 0) return result;

  const expanded: Array<{ instanceId: string; desired: number }> = [];
  let collapsedCount = 0;

  for (const ind of subIndicators) {
    if (ind.paneCollapsed) {
      result.set(ind.instanceId, COLLAPSED_SUB_PANE_HEIGHT);
      collapsedCount += 1;
    } else {
      expanded.push({
        instanceId: ind.instanceId,
        desired: sanitizePaneHeight(ind.paneHeight) ?? DEFAULT_SUB_PANE_HEIGHT,
      });
    }
  }

  if (expanded.length === 0) return result;

  if (!Number.isFinite(containerHeight) || containerHeight <= 0) {
    for (const item of expanded) {
      result.set(item.instanceId, item.desired);
    }
    return result;
  }

  const xAxisReserve = 28;
  const separatorReserve = subIndicators.length;
  const minCandleHeight = Math.min(120, Math.max(60, Math.round(containerHeight * 0.28)));
  const collapsedReserve = collapsedCount * COLLAPSED_SUB_PANE_HEIGHT;
  const maxSubTotal = Math.max(
    expanded.length * MIN_SUB_PANE_HEIGHT,
    containerHeight - xAxisReserve - separatorReserve - minCandleHeight - collapsedReserve,
  );

  const desiredTotal = expanded.reduce((acc, item) => acc + item.desired, 0);
  if (desiredTotal <= maxSubTotal) {
    for (const item of expanded) {
      result.set(item.instanceId, item.desired);
    }
    return result;
  }

  const extraBudget = Math.max(0, maxSubTotal - expanded.length * MIN_SUB_PANE_HEIGHT);
  const extras = expanded.map((item) => Math.max(0, item.desired - MIN_SUB_PANE_HEIGHT));
  const totalExtra = extras.reduce((acc, e) => acc + e, 0);

  if (extraBudget <= 0 || totalExtra <= 0) {
    for (const item of expanded) {
      result.set(item.instanceId, MIN_SUB_PANE_HEIGHT);
    }
    return result;
  }

  const ratio = extraBudget / totalExtra;
  const exactExtras = extras.map((e) => e * ratio);
  const floored = exactExtras.map((v) => Math.floor(v));
  let remainder = Math.floor(extraBudget) - floored.reduce((acc, v) => acc + v, 0);

  const order = exactExtras
    .map((v, idx) => ({ idx, frac: v - floored[idx] }))
    .sort((a, b) => b.frac - a.frac);
  for (let k = 0; k < order.length && remainder > 0; k++) {
    floored[order[k].idx] += 1;
    remainder -= 1;
  }

  expanded.forEach((item, idx) => {
    result.set(item.instanceId, MIN_SUB_PANE_HEIGHT + floored[idx]);
  });
  return result;
}
