import { formatTimeframeLabel, isValidTimeframe } from './timeframeUtils.js';
import { cryptoPairSymbol } from './cryptoContract.js';
import {
  cloneIndicatorInstance,
  cloneIndicatorsPreservingIds,
  sanitizeIndicatorInstance,
} from './indicatorLayoutUtils.js';
import type {
  ChartSlotState,
  IndicatorInstance,
  Instrument,
  LayoutMode,
  PersistedState,
  WatchlistLabelMode,
  WorkspaceTab,
} from './types.js';

export type IdFactory = (prefix: string) => string;

const VALID_LAYOUTS = new Set<LayoutMode>(['1', '2h', '2v', '4']);

export function isValidLayoutMode(value: unknown): value is LayoutMode {
  return typeof value === 'string' && VALID_LAYOUTS.has(value as LayoutMode);
}

export function getVisibleSlotCount(layout: LayoutMode): number {
  return layout === '1' ? 1 : layout === '4' ? 4 : 2;
}

export function resolveActiveSlotIdForLayout(
  layout: LayoutMode,
  slots: ChartSlotState[],
  candidate?: unknown,
): string {
  const visibleCount = getVisibleSlotCount(layout);
  const visibleIds = slots.slice(0, visibleCount).map((s) => s.slotId);
  if (typeof candidate === 'string' && visibleIds.includes(candidate)) {
    return candidate;
  }
  return visibleIds[0] ?? slots[0]?.slotId ?? 'slot-1';
}

export function cloneIndicators(
  indicators: IndicatorInstance[],
  idFactory: IdFactory,
): IndicatorInstance[] {
  return indicators.map((ind) =>
    cloneIndicatorInstance(
      ind,
      idFactory(ind.kind === 'custom' ? 'cs' : ind.kind === 'fundamental' ? 'fn' : 'bi'),
    ),
  );
}

function sanitizeAreaSessionFilter(raw: unknown): ChartSlotState['areaSessionFilter'] {
  if (
    raw === 'all' ||
    raw === 'pre' ||
    raw === 'regular' ||
    raw === 'post' ||
    raw === 'overnight'
  ) {
    return raw;
  }
  return undefined;
}

/** Before the 分时 button existed, chartType 'area' meant the one-day 分时 view. */
function migrateIntraday(slot: Partial<ChartSlotState>): Pick<ChartSlotState, 'intraday' | 'chartType'> | null {
  if (typeof slot.intraday === 'boolean') return null;
  if (slot.chartType !== 'area') return null;
  return { intraday: true, chartType: 'candle_solid' };
}

export function cloneSlots(
  slots: ChartSlotState[],
  idFactory: IdFactory,
): ChartSlotState[] {
  return slots.map((slot) => ({
    ...slot,
    instrument: { ...slot.instrument },
    yAxisMode: slot.yAxisMode ?? 'normal',
    areaSessionFilter: sanitizeAreaSessionFilter(slot.areaSessionFilter),
    intraday: slot.intraday === true,
    indicators: cloneIndicators(slot.indicators ?? [], idFactory),
  }));
}

function isValidInstrument(raw: unknown): raw is Instrument {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Partial<Instrument>;
  return (
    typeof obj.id === 'string' &&
    obj.id.length > 0 &&
    typeof obj.symbol === 'string' &&
    obj.symbol.length > 0 &&
    typeof obj.name === 'string'
  );
}

export function normalizeSlots(
  rawSlots: unknown,
  fallbackSlots: ChartSlotState[],
): ChartSlotState[] {
  const source = Array.isArray(rawSlots) ? rawSlots : [];
  return fallbackSlots.map((defSlot, idx) => {
    const raw = source[idx];
    if (!raw || typeof raw !== 'object') {
      return {
        ...defSlot,
        instrument: { ...defSlot.instrument },
        yAxisMode: defSlot.yAxisMode ?? 'normal',
        indicators: defSlot.indicators.map((ind) => ({
          ...ind,
          params: { ...ind.params },
          dynamicPeriods: ind.dynamicPeriods ? [...ind.dynamicPeriods] : undefined,
          lineStyles: ind.lineStyles ? ind.lineStyles.map((ls) => ({ ...ls })) : undefined,
        })),
      };
    }
    const slotObj = raw as Partial<ChartSlotState>;
    return {
      ...defSlot,
      ...slotObj,
      slotId:
        typeof slotObj.slotId === 'string' && slotObj.slotId
          ? slotObj.slotId
          : defSlot.slotId,
      instrument: isValidInstrument(slotObj.instrument)
        ? { ...slotObj.instrument }
        : { ...defSlot.instrument },
      timeframe: isValidTimeframe(slotObj.timeframe)
        ? slotObj.timeframe
        : defSlot.timeframe,
      chartType: slotObj.chartType ?? defSlot.chartType,
      yAxisMode: slotObj.yAxisMode ?? 'normal',
      areaSessionFilter: sanitizeAreaSessionFilter(
        slotObj.areaSessionFilter ?? (slotObj as { lineSessionFilter?: unknown }).lineSessionFilter,
      ),
      intraday: slotObj.intraday === true,
      ...migrateIntraday(slotObj),
      indicators: Array.isArray(slotObj.indicators)
        ? slotObj.indicators
            .map((ind) => sanitizeIndicatorInstance(ind))
            .filter((ind): ind is IndicatorInstance => ind !== null)
        : defSlot.indicators,
    };
  });
}

export function resolveTabsFromLoaded(
  loaded: Partial<PersistedState>,
  fallback: { layout: LayoutMode; slots: ChartSlotState[] },
): {
  tabs: WorkspaceTab[];
  activeTabId: string;
  layout: LayoutMode;
  slots: ChartSlotState[];
  activeSlotId: string;
} {
  let tabs: WorkspaceTab[] = [];

  if (Array.isArray(loaded.tabs) && loaded.tabs.length > 0) {
    const seenIds = new Set<string>();
    const parsed: WorkspaceTab[] = [];

    for (let idx = 0; idx < loaded.tabs.length; idx++) {
      const raw = loaded.tabs[idx];
      if (!raw || typeof raw !== 'object') continue;
      const tabObj = raw as Partial<WorkspaceTab>;
      let id =
        typeof tabObj.id === 'string' && tabObj.id.trim()
          ? tabObj.id.trim()
          : `tab-${idx + 1}`;
      while (seenIds.has(id)) {
        id = `${id}-${idx + 1}`;
      }
      seenIds.add(id);

      const layout: LayoutMode = isValidLayoutMode(tabObj.layout)
        ? tabObj.layout
        : fallback.layout;
      const slots = normalizeSlots(tabObj.slots, fallback.slots);
      const activeSlotId = resolveActiveSlotIdForLayout(
        layout,
        slots,
        tabObj.activeSlotId,
      );

      parsed.push({
        id,
        layout,
        slots,
        activeSlotId,
        pinned: Boolean(tabObj.pinned),
      });
    }

    if (parsed.length > 0) {
      const pinned = parsed.filter((t) => Boolean(t.pinned));
      const unpinned = parsed.filter((t) => !t.pinned);
      tabs = [...pinned, ...unpinned];
    }
  }

  if (tabs.length === 0) {
    const legacyLayout: LayoutMode = isValidLayoutMode(loaded.layout)
      ? loaded.layout
      : fallback.layout;
    const legacySlots = normalizeSlots(loaded.slots, fallback.slots);
    const legacyActiveSlotId = resolveActiveSlotIdForLayout(
      legacyLayout,
      legacySlots,
      legacySlots[0]?.slotId,
    );
    tabs = [
      {
        id: 'tab-1',
        layout: legacyLayout,
        slots: legacySlots,
        activeSlotId: legacyActiveSlotId,
      },
    ];
  }

  const activeTabId =
    typeof loaded.activeTabId === 'string' &&
    tabs.some((t) => t.id === loaded.activeTabId)
      ? loaded.activeTabId
      : tabs[0].id;
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];

  return {
    tabs,
    activeTabId: activeTab.id,
    layout: activeTab.layout,
    slots: activeTab.slots,
    activeSlotId: activeTab.activeSlotId,
  };
}

export function getTabActiveSlot(tab: WorkspaceTab): ChartSlotState {
  return tab.slots.find((s) => s.slotId === tab.activeSlotId) ?? tab.slots[0];
}

export function pickNextInstrumentForNewTab(
  tabs: WorkspaceTab[],
  watchlist: Instrument[],
  fallbackInstrument: Instrument,
): Instrument {
  const openedIds = new Set(tabs.map((tab) => getTabActiveSlot(tab).instrument.id));
  const next = watchlist.find((inst) => !openedIds.has(inst.id));
  return next ?? fallbackInstrument;
}

export function createTabFromTemplate(params: {
  id: string;
  instrument: Instrument;
  sourceTab?: WorkspaceTab;
  fallbackSlots: ChartSlotState[];
  idFactory: IdFactory;
  templateIndicators?: IndicatorInstance[];
  preserveIndicatorIds?: boolean;
}): WorkspaceTab {
  const {
    id,
    instrument,
    sourceTab,
    fallbackSlots,
    idFactory,
    templateIndicators,
    preserveIndicatorIds = false,
  } = params;
  const baseSlots = cloneSlots(sourceTab?.slots ?? fallbackSlots, idFactory);
  const sourceActive = sourceTab ? getTabActiveSlot(sourceTab) : baseSlots[0];
  const makeSlotIndicators = (rawIndicators: IndicatorInstance[]) =>
    preserveIndicatorIds
      ? cloneIndicatorsPreservingIds(rawIndicators)
      : cloneIndicators(rawIndicators, idFactory);

  const primaryIndicators = templateIndicators ?? sourceActive.indicators ?? [];
  const primarySlot: ChartSlotState = {
    ...baseSlots[0],
    slotId: 'slot-1',
    instrument: { ...instrument },
    timeframe: sourceActive.timeframe,
    chartType: sourceActive.chartType,
    yAxisMode: sourceActive.yAxisMode ?? 'normal',
    areaSessionFilter: sanitizeAreaSessionFilter(sourceActive.areaSessionFilter),
    intraday: sourceActive.intraday === true,
    indicators: makeSlotIndicators(primaryIndicators),
  };

  const secondarySlots = baseSlots.slice(1).map((slot) =>
    templateIndicators
      ? {
          ...slot,
          indicators: makeSlotIndicators(templateIndicators),
        }
      : slot,
  );

  return {
    id,
    layout: '1',
    slots: [primarySlot, ...secondarySlots],
    activeSlotId: 'slot-1',
    pinned: false,
  };
}

export function duplicateTab(
  sourceTab: WorkspaceTab,
  newId: string,
  idFactory: IdFactory,
): WorkspaceTab {
  return {
    id: newId,
    layout: sourceTab.layout,
    slots: cloneSlots(sourceTab.slots, idFactory),
    activeSlotId: sourceTab.activeSlotId,
    pinned: false,
  };
}

export function insertTab(
  tabs: WorkspaceTab[],
  newTab: WorkspaceTab,
  afterTabId?: string,
): WorkspaceTab[] {
  const pinnedCount = tabs.filter((t) => Boolean(t.pinned)).length;
  const next = [...tabs];

  if (afterTabId) {
    const idx = tabs.findIndex((t) => t.id === afterTabId);
    if (idx !== -1) {
      const rawPos = idx + 1;
      const insertAt = newTab.pinned
        ? Math.min(pinnedCount, rawPos)
        : Math.max(pinnedCount, rawPos);
      next.splice(insertAt, 0, newTab);
      return next;
    }
  }

  const insertAt = newTab.pinned ? pinnedCount : next.length;
  next.splice(insertAt, 0, newTab);
  return next;
}

export function closeTabInList(
  tabs: WorkspaceTab[],
  activeTabId: string,
  targetTabId: string,
): {
  tabs: WorkspaceTab[];
  activeTabId: string;
  closedTab: WorkspaceTab | null;
  blockedByPin?: boolean;
} {
  if (tabs.length <= 1) {
    return { tabs, activeTabId, closedTab: null };
  }
  const idx = tabs.findIndex((t) => t.id === targetTabId);
  if (idx === -1) {
    return { tabs, activeTabId, closedTab: null };
  }
  const target = tabs[idx];
  if (target.pinned) {
    return { tabs, activeTabId, closedTab: null, blockedByPin: true };
  }

  const nextTabs = tabs.filter((t) => t.id !== targetTabId);
  if (activeTabId !== targetTabId) {
    return { tabs: nextTabs, activeTabId, closedTab: target };
  }

  const nextIdx = Math.min(idx, nextTabs.length - 1);
  return {
    tabs: nextTabs,
    activeTabId: nextTabs[nextIdx].id,
    closedTab: target,
  };
}

export function closeOtherTabs(
  tabs: WorkspaceTab[],
  keepTabId: string,
): { tabs: WorkspaceTab[]; activeTabId: string; closedTabs: WorkspaceTab[] } {
  if (!tabs.some((t) => t.id === keepTabId)) {
    return {
      tabs,
      activeTabId: tabs[0]?.id ?? keepTabId,
      closedTabs: [],
    };
  }
  const nextTabs = tabs.filter((t) => t.id === keepTabId || Boolean(t.pinned));
  const closedTabs = tabs.filter((t) => t.id !== keepTabId && !t.pinned);
  return {
    tabs: nextTabs,
    activeTabId: keepTabId,
    closedTabs,
  };
}

export function closeTabsToRight(
  tabs: WorkspaceTab[],
  activeTabId: string,
  anchorTabId: string,
): { tabs: WorkspaceTab[]; activeTabId: string; closedTabs: WorkspaceTab[] } {
  const anchorIdx = tabs.findIndex((t) => t.id === anchorTabId);
  if (anchorIdx === -1) {
    return { tabs, activeTabId, closedTabs: [] };
  }
  const nextTabs = tabs.filter((t, idx) => idx <= anchorIdx || Boolean(t.pinned));
  const closedTabs = tabs.filter((t, idx) => idx > anchorIdx && !t.pinned);
  const stillHasActive = nextTabs.some((t) => t.id === activeTabId);
  return {
    tabs: nextTabs,
    activeTabId: stillHasActive ? activeTabId : anchorTabId,
    closedTabs,
  };
}

export function togglePinTab(
  tabs: WorkspaceTab[],
  targetTabId: string,
): WorkspaceTab[] {
  const target = tabs.find((t) => t.id === targetTabId);
  if (!target) return tabs;

  const nextPinned = !target.pinned;
  const rest = tabs.filter((t) => t.id !== targetTabId);
  const pinnedTabs = rest.filter((t) => Boolean(t.pinned));
  const unpinnedTabs = rest.filter((t) => !t.pinned);

  return [...pinnedTabs, { ...target, pinned: nextPinned }, ...unpinnedTabs];
}

export function reorderTabs(
  tabs: WorkspaceTab[],
  draggedId: string,
  targetId: string,
  position: 'before' | 'after',
): WorkspaceTab[] {
  if (draggedId === targetId) return tabs;
  const dragged = tabs.find((t) => t.id === draggedId);
  const target = tabs.find((t) => t.id === targetId);
  if (!dragged || !target) return tabs;
  if (Boolean(dragged.pinned) !== Boolean(target.pinned)) return tabs;

  const without = tabs.filter((t) => t.id !== draggedId);
  const targetIdx = without.findIndex((t) => t.id === targetId);
  if (targetIdx === -1) return tabs;

  const insertIdx = position === 'before' ? targetIdx : targetIdx + 1;
  without.splice(insertIdx, 0, dragged);
  return without;
}

export function getAdjacentTabId(
  tabs: WorkspaceTab[],
  activeTabId: string,
  delta: 1 | -1,
): string {
  if (tabs.length === 0) return activeTabId;
  const idx = tabs.findIndex((t) => t.id === activeTabId);
  if (idx === -1) return tabs[0].id;
  const nextIdx = (idx + delta + tabs.length) % tabs.length;
  return tabs[nextIdx].id;
}

const CJK_RE = /[㐀-鿿]/;

/**
 * Label shown for an instrument in tabs and the watchlist.
 * 'smart': US stocks, crypto and forex use the code; everything else uses the
 * name only when it is Chinese. Long English broker names (e.g. MT5's
 * "Gold vs US Dollar / Spot") fall back to the much shorter code (XAUUSD).
 */
export function resolveInstrumentLabel(
  instrument: Instrument,
  labelMode: WatchlistLabelMode = 'smart',
): string {
  if (labelMode === 'symbol') return instrument.symbol;
  if (labelMode === 'name') return instrument.name;
  if (
    instrument.market === 'US' ||
    instrument.market === 'CRYPTO' ||
    instrument.market === 'FOREX'
  ) {
    return instrument.symbol;
  }
  return CJK_RE.test(instrument.name) ? instrument.name : instrument.symbol;
}

const CRYPTO_QUOTES = ['USDT', 'USDC', 'FDUSD', 'BUSD', 'USD'];

/**
 * Split a crypto pair code into base and quote ("BTCUSDT" -> BTC / USDT) so
 * the base can be emphasised and the quote de-emphasised. Returns null when
 * the label is not a recognisable pair.
 */
export function splitCryptoPair(label: string): { base: string; quote: string } | null {
  const upper = label.toUpperCase();
  const clean = cryptoPairSymbol(upper);
  // Contracts keep their suffix with the quote: BTCUSDT.P -> BTC / USDT.P.
  const contractSuffix = upper.startsWith(clean) ? upper.slice(clean.length) : '';
  for (const q of CRYPTO_QUOTES) {
    if (clean.length > q.length + 1 && clean.endsWith(q)) {
      const base = clean.slice(0, -q.length).replace(/[-_/]$/, '');
      return { base, quote: `${q}${contractSuffix}` };
    }
  }
  return null;
}

export function getTabDisplayInfo(
  tab: WorkspaceTab,
  labelMode: WatchlistLabelMode = 'smart',
): {
  activeSlot: ChartSlotState;
  instrument: Instrument;
  label: string;
  tfLabel: string;
  splitBadge: string | null;
} {
  const activeSlot = getTabActiveSlot(tab);
  const instrument = activeSlot.instrument;
  const label = resolveInstrumentLabel(instrument, labelMode);
  const tfLabel = activeSlot.intraday ? '分时' : formatTimeframeLabel(activeSlot.timeframe);
  const splitBadge =
    tab.layout === '4' ? '4图' : tab.layout !== '1' ? '2图' : null;

  return {
    activeSlot,
    instrument,
    label,
    tfLabel,
    splitBadge,
  };
}
