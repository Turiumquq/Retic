import type {
  DetachedWindowState,
  LayoutMode,
  ChartSlotState,
  PersistedState,
  WindowBounds,
} from './types.js';
import { resolveTabsFromLoaded } from './tabUtils.js';

export const MAIN_WINDOW_ID = 'main';

/** Drag data type for a tab moving between windows. */
export const TAB_TRANSFER_MIME = 'application/x-retic-tab';

/** Fields every window shares; a change in one window is pushed to the others. */
export const SHARED_STATE_KEYS = [
  'watchlist',
  'watchlists',
  'activeWatchlistId',
  'watchlistMeta',
  'watchlistGroups',
  'scripts',
  'drawings',
  'settings',
  'sharedIndicators',
  'alerts',
] as const satisfies readonly (keyof PersistedState)[];

export type SharedStateKey = (typeof SHARED_STATE_KEYS)[number];
export type SharedStatePatch = Partial<Pick<PersistedState, SharedStateKey>>;

/** Per-window fields: each window keeps its own tabs. */
const WINDOW_TAB_KEYS = ['tabs', 'activeTabId', 'layout', 'slots'] as const;

function pickShared(incoming: Partial<PersistedState>): SharedStatePatch {
  const patch: Record<string, unknown> = {};
  for (const key of SHARED_STATE_KEYS) {
    if (incoming[key] !== undefined) patch[key] = incoming[key];
  }
  return patch as SharedStatePatch;
}

/**
 * Folds one window's save into the full state. The main window owns the
 * top-level tabs and the sidebar/UI state; a detached window only updates its
 * own entry. A save from a window that is no longer listed keeps its shared
 * fields but not its tabs.
 */
export function mergeWindowSave(
  current: PersistedState,
  incoming: Partial<PersistedState>,
  windowId: string,
): { next: PersistedState; shared: SharedStatePatch } {
  const shared = pickShared(incoming);
  const next: PersistedState = { ...current, ...shared };

  if (windowId === MAIN_WINDOW_ID) {
    for (const key of WINDOW_TAB_KEYS) {
      if (incoming[key] !== undefined) (next as unknown as Record<string, unknown>)[key] = incoming[key];
    }
    if (incoming.uiState) next.uiState = incoming.uiState;
    return { next, shared };
  }

  const windows = current.detachedWindows ?? [];
  const idx = windows.findIndex((w) => w.id === windowId);
  if (idx !== -1 && Array.isArray(incoming.tabs) && incoming.tabs.length > 0) {
    const updated: DetachedWindowState = {
      ...windows[idx],
      tabs: incoming.tabs,
      activeTabId:
        typeof incoming.activeTabId === 'string' ? incoming.activeTabId : windows[idx].activeTabId,
    };
    next.detachedWindows = windows.map((w, i) => (i === idx ? updated : w));
  }
  return { next, shared };
}

/** The state a window loads: the main window's view, or a detached window's tabs. */
export function stateForWindow(state: PersistedState, windowId: string): PersistedState | null {
  const { detachedWindows, ...rest } = state;
  if (windowId === MAIN_WINDOW_ID) return rest;
  const win = (detachedWindows ?? []).find((w) => w.id === windowId);
  if (!win) return null;
  const active = win.tabs.find((t) => t.id === win.activeTabId) ?? win.tabs[0];
  return {
    ...rest,
    tabs: win.tabs,
    activeTabId: active.id,
    layout: active.layout,
    slots: active.slots,
  };
}

export function upsertDetachedWindow(
  state: PersistedState,
  win: DetachedWindowState,
): PersistedState {
  const windows = state.detachedWindows ?? [];
  const exists = windows.some((w) => w.id === win.id);
  return {
    ...state,
    detachedWindows: exists ? windows.map((w) => (w.id === win.id ? win : w)) : [...windows, win],
  };
}

export function removeDetachedWindow(state: PersistedState, windowId: string): PersistedState {
  const windows = state.detachedWindows ?? [];
  if (!windows.some((w) => w.id === windowId)) return state;
  return { ...state, detachedWindows: windows.filter((w) => w.id !== windowId) };
}

function sanitizeBounds(raw: unknown): WindowBounds | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const b = raw as Partial<WindowBounds>;
  const nums = [b.x, b.y, b.width, b.height];
  if (!nums.every((n) => typeof n === 'number' && Number.isFinite(n))) return undefined;
  return {
    x: Math.round(b.x as number),
    y: Math.round(b.y as number),
    width: Math.round(b.width as number),
    height: Math.round(b.height as number),
    isMaximized: Boolean(b.isMaximized),
  };
}

/** Drops malformed entries and windows without tabs; repairs tab lists. */
export function sanitizeDetachedWindows(
  raw: unknown,
  fallback: { layout: LayoutMode; slots: ChartSlotState[] },
): DetachedWindowState[] {
  if (!Array.isArray(raw)) return [];
  const out: DetachedWindowState[] = [];
  const seen = new Set<string>([MAIN_WINDOW_ID]);
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const w = item as Partial<DetachedWindowState>;
    if (typeof w.id !== 'string' || !w.id || seen.has(w.id)) continue;
    if (!Array.isArray(w.tabs) || w.tabs.length === 0) continue;
    seen.add(w.id);
    const resolved = resolveTabsFromLoaded({ tabs: w.tabs, activeTabId: w.activeTabId }, fallback);
    out.push({
      id: w.id,
      tabs: resolved.tabs,
      activeTabId: resolved.activeTabId,
      bounds: sanitizeBounds(w.bounds),
    });
  }
  return out;
}

export function makeDetachedWindowId(): string {
  return `win-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
