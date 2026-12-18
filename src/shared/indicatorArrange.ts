import {
  getEffectiveIndicatorPaneType,
  INDICATOR_VISIBILITY_UNITS,
  isIndicatorVisibleOnTimeframe,
} from './indicatorLayoutUtils.js';
import { parseTimeframe, TIMEFRAME_UNIT_LIMITS } from './timeframeUtils.js';
import type {
  IndicatorInstance,
  IndicatorVisibility,
  Timeframe,
  TimeframeUnit,
  VolumeDisplayMode,
} from './types.js';

/**
 * Rearranging a chart's indicators from the indicator menu: draw order, which pane an
 * indicator sits in, copies, and timeframe visibility presets.
 *
 * Sub-pane order is the order of the pane owners ("hosts") in the list. An indicator
 * merged into another one's pane (`mergedInto`) is drawn there and has no pane of its own.
 */

type PaneTypeOf = (ind: IndicatorInstance) => 'overlay' | 'sub';

/**
 * What a rearrangement looks at: the volume display mode, and the chart's timeframe.
 * Indicators hidden on that timeframe are left where they are and skipped over.
 */
export interface ArrangeScope {
  volumeDisplayMode?: VolumeDisplayMode;
  timeframe?: Timeframe;
}

function inScope(
  list: ReadonlyArray<IndicatorInstance>,
  scope: ArrangeScope,
): IndicatorInstance[] {
  return scope.timeframe
    ? list.filter((x) => isIndicatorVisibleOnTimeframe(x, scope.timeframe))
    : [...list];
}

function paneTypeOf(volumeDisplayMode?: VolumeDisplayMode): PaneTypeOf {
  return (ind) => getEffectiveIndicatorPaneType(ind, volumeDisplayMode);
}

/**
 * The indicator whose sub-pane `ind` is drawn in: the one it is merged into when that
 * one is in `list` and owns a sub-pane, otherwise `ind` itself.
 */
export function resolveSubPaneHostId(
  ind: IndicatorInstance,
  list: ReadonlyArray<IndicatorInstance>,
  volumeDisplayMode?: VolumeDisplayMode,
): string {
  const hostId = ind.mergedInto;
  if (!hostId || hostId === ind.instanceId) return ind.instanceId;
  const host = list.find((x) => x.instanceId === hostId);
  if (
    !host ||
    host.mergedInto ||
    getEffectiveIndicatorPaneType(host, volumeDisplayMode) !== 'sub' ||
    getEffectiveIndicatorPaneType(ind, volumeDisplayMode) !== 'sub'
  ) {
    return ind.instanceId;
  }
  return host.instanceId;
}

/** Sub-pane indicators that own a pane, in pane order (top to bottom). */
export function listSubPaneHosts(
  list: ReadonlyArray<IndicatorInstance>,
  volumeDisplayMode?: VolumeDisplayMode,
): IndicatorInstance[] {
  const typeOf = paneTypeOf(volumeDisplayMode);
  return list.filter(
    (ind) =>
      typeOf(ind) === 'sub' && resolveSubPaneHostId(ind, list, volumeDisplayMode) === ind.instanceId,
  );
}

/** Indicators merged into `hostId`'s pane, in list order. */
export function listMergedGuests(
  list: ReadonlyArray<IndicatorInstance>,
  hostId: string,
  volumeDisplayMode?: VolumeDisplayMode,
): IndicatorInstance[] {
  return list.filter(
    (ind) =>
      ind.instanceId !== hostId &&
      resolveSubPaneHostId(ind, list, volumeDisplayMode) === hostId,
  );
}

export type IndicatorOrderMove = 'top' | 'up' | 'down' | 'bottom';

/**
 * Where `move` would put the item at `index` of `count`, or null when it is already
 * there. For sub-panes "top" is the pane nearest the candles; for main-pane indicators
 * "top" is drawn last, over the others.
 */
function orderTarget(index: number, count: number, move: IndicatorOrderMove): number | null {
  const target =
    move === 'top' ? 0 : move === 'bottom' ? count - 1 : move === 'up' ? index - 1 : index + 1;
  if (target < 0 || target >= count || target === index) return null;
  return target;
}

/** The ids whose order a move of `id` changes, top first, and its position among them. */
function orderGroup(
  all: ReadonlyArray<IndicatorInstance>,
  id: string,
  scope: ArrangeScope,
): { ids: string[]; index: number } | null {
  const { volumeDisplayMode } = scope;
  const list = inScope(all, scope);
  const ind = list.find((x) => x.instanceId === id);
  if (!ind) return null;
  const typeOf = paneTypeOf(volumeDisplayMode);
  if (typeOf(ind) === 'sub') {
    const ids = listSubPaneHosts(list, volumeDisplayMode).map((x) => x.instanceId);
    const hostId = resolveSubPaneHostId(ind, list, volumeDisplayMode);
    return { ids, index: ids.indexOf(hostId) };
  }
  if (isBackgroundVolume(ind, volumeDisplayMode)) return null;
  // Main-pane indicators draw in list order, so the last one is on top.
  const ids = list
    .filter((x) => typeOf(x) === 'overlay' && !isBackgroundVolume(x, volumeDisplayMode))
    .map((x) => x.instanceId)
    .reverse();
  return { ids, index: ids.indexOf(id) };
}

/** Volume drawn behind the candles: always at the back, so it has no draw order. */
function isBackgroundVolume(ind: IndicatorInstance, volumeDisplayMode?: VolumeDisplayMode): boolean {
  return (
    ind.kind === 'builtin' &&
    ind.name === 'VOL' &&
    getEffectiveIndicatorPaneType(ind, volumeDisplayMode) === 'overlay'
  );
}

/** Order moves that would change something for `id`. */
export function availableOrderMoves(
  list: ReadonlyArray<IndicatorInstance>,
  id: string,
  scope: ArrangeScope = {},
): IndicatorOrderMove[] {
  const group = orderGroup(list, id, scope);
  if (!group || group.index < 0) return [];
  return (['top', 'up', 'down', 'bottom'] as const).filter(
    (move) => orderTarget(group.index, group.ids.length, move) !== null,
  );
}

/** Puts the members of `ids` back into the slots they held in `list`, in `ids` order. */
function refill(
  list: ReadonlyArray<IndicatorInstance>,
  ids: string[],
): IndicatorInstance[] {
  const member = new Set(ids);
  const byId = new Map(list.map((x) => [x.instanceId, x]));
  let next = 0;
  return list.map((x) => (member.has(x.instanceId) ? byId.get(ids[next++])! : x));
}

/**
 * Moves `id` in draw order: among sub-panes (a merged indicator moves its whole pane)
 * or among the main pane's indicators. Returns `list` itself when nothing changes.
 */
export function reorderIndicator(
  list: IndicatorInstance[],
  id: string,
  move: IndicatorOrderMove,
  scope: ArrangeScope = {},
): IndicatorInstance[] {
  const group = orderGroup(list, id, scope);
  if (!group || group.index < 0) return list;
  const target = orderTarget(group.index, group.ids.length, move);
  if (target === null) return list;
  const ids = [...group.ids];
  const [moved] = ids.splice(group.index, 1);
  ids.splice(target, 0, moved);
  const typeOf = list.find((x) => x.instanceId === id);
  // Main-pane groups are listed top first; the list keeps them bottom first.
  const listOrder = typeOf && getEffectiveIndicatorPaneType(typeOf, scope.volumeDisplayMode) === 'sub'
    ? ids
    : ids.reverse();
  return refill(list, listOrder);
}

export type IndicatorPaneTarget =
  | { kind: 'main' }
  | { kind: 'newPane' }
  | { kind: 'merge'; hostId: string };

function withoutPaneFields(ind: IndicatorInstance): IndicatorInstance {
  const next = { ...ind, paneType: 'overlay' as const };
  delete next.paneHeight;
  delete next.paneRatio;
  delete next.paneCollapsed;
  delete next.mergedInto;
  return next;
}

/**
 * Indicators merged into `hostId` stop pointing at it before it leaves its pane. The
 * first of them takes the host's place in the list (and so the pane's position); the
 * others are merged into that one, so they stay together.
 */
function releaseGuests(
  list: IndicatorInstance[],
  hostId: string,
  volumeDisplayMode?: VolumeDisplayMode,
): IndicatorInstance[] {
  const guests = listMergedGuests(list, hostId, volumeDisplayMode);
  if (guests.length === 0) return list;
  const host = list.find((x) => x.instanceId === hostId);
  const [heir, ...rest] = guests;
  const restIds = new Set(rest.map((x) => x.instanceId));
  const heirNext: IndicatorInstance = { ...heir };
  delete heirNext.mergedInto;
  if (host?.paneCollapsed) heirNext.paneCollapsed = true;
  if (host?.paneRatio !== undefined && heirNext.paneRatio === undefined) {
    heirNext.paneRatio = host.paneRatio;
  }
  const out: IndicatorInstance[] = [];
  for (const x of list) {
    if (x.instanceId === heir.instanceId) continue;
    if (x.instanceId === hostId) out.push(heirNext);
    out.push(restIds.has(x.instanceId) ? { ...x, mergedInto: heir.instanceId } : x);
  }
  return out;
}

/** Removes `id`; indicators merged into its pane keep the pane. */
export function removeIndicatorFromList(
  list: IndicatorInstance[],
  id: string,
  volumeDisplayMode?: VolumeDisplayMode,
): IndicatorInstance[] {
  return releaseGuests(list, id, volumeDisplayMode).filter((x) => x.instanceId !== id);
}

/**
 * Panes `id` could be merged into: the nearest expanded sub-pane above and below its own
 * (collapsed ones in between are passed over).
 */
export function mergeTargets(
  all: ReadonlyArray<IndicatorInstance>,
  id: string,
  scope: ArrangeScope = {},
): IndicatorInstance[] {
  const { volumeDisplayMode } = scope;
  const list = inScope(all, scope);
  const ind = list.find((x) => x.instanceId === id);
  if (!ind || ind.kind === 'fundamental') return [];
  if (getEffectiveIndicatorPaneType(ind, volumeDisplayMode) !== 'sub') return [];
  const ownId = resolveSubPaneHostId(ind, list, volumeDisplayMode);
  const hosts = listSubPaneHosts(list, volumeDisplayMode).filter(
    (h) => h.instanceId === ownId || !h.paneCollapsed,
  );
  const at = hosts.findIndex((h) => h.instanceId === ownId);
  if (at < 0) return [];
  return [hosts[at - 1], hosts[at + 1]].filter(
    (h): h is IndicatorInstance => h !== undefined && h.kind !== 'fundamental',
  );
}

/**
 * Moves `id` to the main pane, to a pane of its own, or into another indicator's pane.
 * Returns `list` itself when the move does not apply.
 */
export function moveIndicatorToPane(
  list: IndicatorInstance[],
  id: string,
  target: IndicatorPaneTarget,
  scope: ArrangeScope = {},
): IndicatorInstance[] {
  const { volumeDisplayMode } = scope;
  const ind = list.find((x) => x.instanceId === id);
  if (!ind) return list;
  const type = getEffectiveIndicatorPaneType(ind, volumeDisplayMode);

  if (target.kind === 'main') {
    if (type === 'overlay') return list;
    const released = releaseGuests(list, id, volumeDisplayMode);
    return released.map((x) => (x.instanceId === id ? withoutPaneFields(x) : x));
  }

  if (target.kind === 'newPane') {
    if (type === 'sub' && resolveSubPaneHostId(ind, list, volumeDisplayMode) === id) return list;
    const next: IndicatorInstance = { ...ind, paneType: 'sub' };
    delete next.mergedInto;
    delete next.paneCollapsed;
    const rest = list.filter((x) => x.instanceId !== id);
    if (type === 'sub') {
      // Leaving a merged pane: the new pane goes right below it.
      const hostAt = rest.findIndex((x) => x.instanceId === ind.mergedInto);
      rest.splice(hostAt + 1, 0, next);
      return rest;
    }
    delete next.paneHeight;
    delete next.paneRatio;
    return [...rest, next];
  }

  if (!mergeTargets(list, id, scope).some((h) => h.instanceId === target.hostId)) {
    return list;
  }
  const released = list.map((x) =>
    // Indicators merged into `id` follow it into the new pane.
    x.mergedInto === id ? { ...x, mergedInto: target.hostId } : x,
  );
  return released.map((x) => {
    if (x.instanceId !== id) return x;
    const next: IndicatorInstance = { ...x, paneType: 'sub', mergedInto: target.hostId };
    delete next.paneCollapsed;
    return next;
  });
}

/** A copy of `id` with a new instanceId, placed right after it (in the same pane). */
export function duplicateIndicator(
  list: IndicatorInstance[],
  id: string,
  newInstanceId: string,
): IndicatorInstance[] {
  const at = list.findIndex((x) => x.instanceId === id);
  if (at < 0) return list;
  const src = list[at];
  const copy: IndicatorInstance = {
    ...src,
    instanceId: newInstanceId,
    params: { ...src.params },
    dynamicPeriods: src.dynamicPeriods ? [...src.dynamicPeriods] : undefined,
    lineStyles: src.lineStyles ? src.lineStyles.map((ls) => ({ ...ls })) : undefined,
    visibility: src.visibility ? structuredCloneVisibility(src.visibility) : undefined,
  };
  if (copy.dynamicPeriods === undefined) delete copy.dynamicPeriods;
  if (copy.lineStyles === undefined) delete copy.lineStyles;
  if (copy.visibility === undefined) delete copy.visibility;
  const out = [...list];
  out.splice(at + 1, 0, copy);
  return out;
}

function structuredCloneVisibility(vis: IndicatorVisibility): IndicatorVisibility {
  const out: IndicatorVisibility = {};
  for (const [unit, range] of Object.entries(vis) as Array<[TimeframeUnit, IndicatorVisibility[TimeframeUnit]]>) {
    if (range) out[unit] = { ...range };
  }
  return out;
}

export type TimeframeVisibilityPreset = 'all' | 'currentAndAbove' | 'currentAndBelow' | 'currentOnly';

/**
 * The visibility rules for a preset relative to `timeframe`: every timeframe, this one
 * and longer ones, this one and shorter ones, or this one alone. `undefined` = every
 * timeframe (no rules); null when `timeframe` is not one the rules can express.
 */
export function timeframeVisibilityPreset(
  preset: TimeframeVisibilityPreset,
  timeframe: Timeframe,
): IndicatorVisibility | undefined | null {
  if (preset === 'all') return undefined;
  const parsed = parseTimeframe(timeframe);
  if (!parsed) return null;
  const unitAt = INDICATOR_VISIBILITY_UNITS.indexOf(parsed.unit);
  if (unitAt < 0) return null;
  const out: IndicatorVisibility = {};
  INDICATOR_VISIBILITY_UNITS.forEach((unit, i) => {
    const limits = TIMEFRAME_UNIT_LIMITS[unit];
    if (i === unitAt) {
      const min = preset === 'currentAndBelow' ? limits.min : parsed.span;
      const max = preset === 'currentAndAbove' ? limits.max : parsed.span;
      out[unit] = { enabled: true, min, max };
    } else {
      const enabled = preset === 'currentAndAbove' ? i > unitAt : preset === 'currentAndBelow' ? i < unitAt : false;
      out[unit] = { enabled, min: limits.min, max: limits.max };
    }
  });
  return out;
}

/** Which preset `visibility` is, relative to `timeframe`; null for custom rules. */
export function matchTimeframeVisibilityPreset(
  visibility: IndicatorVisibility | undefined,
  timeframe: Timeframe,
): TimeframeVisibilityPreset | null {
  if (!visibility || Object.keys(visibility).length === 0) return 'all';
  for (const preset of ['currentAndAbove', 'currentAndBelow', 'currentOnly'] as const) {
    const rules = timeframeVisibilityPreset(preset, timeframe);
    if (!rules) continue;
    const same = INDICATOR_VISIBILITY_UNITS.every((unit) => {
      const a = rules[unit];
      const b = visibility[unit] ?? {
        enabled: true,
        min: TIMEFRAME_UNIT_LIMITS[unit].min,
        max: TIMEFRAME_UNIT_LIMITS[unit].max,
      };
      if (!a) return false;
      if (!a.enabled && !b.enabled) return true;
      return a.enabled === b.enabled && a.min === b.min && a.max === b.max;
    });
    if (same) return preset;
  }
  return null;
}
