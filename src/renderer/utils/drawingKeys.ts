import type { SavedDrawing } from '../../shared/types.js';
import { parseTimeframe } from '../../shared/timeframeUtils.js';

/**
 * Tools whose result is a one-off reading, not a drawing: never saved, and cleared on
 * the next click, Esc, or a change of symbol or timeframe.
 */
export const TRANSIENT_DRAWING_NAMES: ReadonlySet<string> = new Set(['measureRange']);

/**
 * Drawings used to be saved per symbol and timeframe (`<instrumentId>__<timeframe>`).
 * They are now saved per symbol, so a drawing made on 15m also shows on 1m. Old keys
 * are folded into their symbol's key; drawings keep their order and duplicates (same
 * id) are dropped, as are transient tools saved by older versions.
 */
export function mergeDrawingsAcrossTimeframes(
  drawings: Record<string, SavedDrawing[]>,
): Record<string, SavedDrawing[]> {
  const out: Record<string, SavedDrawing[]> = {};
  const seen = new Map<string, Set<string>>();
  const add = (key: string, list: SavedDrawing[]) => {
    if (!Array.isArray(list)) return;
    const ids = seen.get(key) ?? new Set<string>();
    seen.set(key, ids);
    const target = (out[key] ??= []);
    for (const d of list) {
      if (!d || ids.has(d.id) || TRANSIENT_DRAWING_NAMES.has(d.name)) continue;
      ids.add(d.id);
      target.push(d);
    }
  };
  // Symbol keys first, so their drawings stay ahead of any folded in from old keys.
  const entries = Object.entries(drawings ?? {});
  for (const [key, list] of entries) {
    if (symbolKeyOf(key) === key) add(key, list);
  }
  for (const [key, list] of entries) {
    const symbolKey = symbolKeyOf(key);
    if (symbolKey !== key) add(symbolKey, list);
  }
  for (const key of Object.keys(out)) {
    if (out[key].length === 0) delete out[key];
  }
  return out;
}

/** `<instrumentId>__<timeframe>` → `<instrumentId>`; any other key is returned as is. */
function symbolKeyOf(key: string): string {
  const at = key.lastIndexOf('__');
  if (at <= 0) return key;
  return parseTimeframe(key.slice(at + 2)) ? key.slice(0, at) : key;
}
