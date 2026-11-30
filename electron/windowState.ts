import fs from 'node:fs';
import path from 'node:path';

export interface WindowBoundsState {
  x?: number;
  y?: number;
  width: number;
  height: number;
  isMaximized: boolean;
}

export interface DisplayWorkArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const DEFAULT_WINDOW_STATE: WindowBoundsState = {
  width: 1480,
  height: 920,
  isMaximized: false,
};

const MIN_WINDOW_WIDTH = 1024;
const MIN_WINDOW_HEIGHT = 640;

/**
 * Returns true if at least a 100x80 region of `bounds` intersects any display workArea,
 * ensuring restored windows never end up stranded off-screen after monitor changes.
 */
export function isBoundsVisibleOnDisplays(
  bounds: { x: number; y: number; width: number; height: number },
  displays: DisplayWorkArea[],
): boolean {
  if (displays.length === 0) return true;
  const minOverlapW = Math.min(100, bounds.width);
  const minOverlapH = Math.min(80, bounds.height);
  for (const d of displays) {
    const overlapW =
      Math.min(bounds.x + bounds.width, d.x + d.width) - Math.max(bounds.x, d.x);
    const overlapH =
      Math.min(bounds.y + bounds.height, d.y + d.height) - Math.max(bounds.y, d.y);
    if (overlapW >= minOverlapW && overlapH >= minOverlapH) {
      return true;
    }
  }
  return false;
}

export function loadWindowState(
  filePath: string,
  displays: DisplayWorkArea[] = [],
): WindowBoundsState {
  try {
    if (!fs.existsSync(filePath)) {
      return { ...DEFAULT_WINDOW_STATE };
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<WindowBoundsState> | null;
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_WINDOW_STATE };
    }

    const width =
      typeof parsed.width === 'number' && Number.isFinite(parsed.width)
        ? Math.max(MIN_WINDOW_WIDTH, Math.round(parsed.width))
        : DEFAULT_WINDOW_STATE.width;
    const height =
      typeof parsed.height === 'number' && Number.isFinite(parsed.height)
        ? Math.max(MIN_WINDOW_HEIGHT, Math.round(parsed.height))
        : DEFAULT_WINDOW_STATE.height;
    const isMaximized = Boolean(parsed.isMaximized);

    const hasCoords =
      typeof parsed.x === 'number' &&
      Number.isFinite(parsed.x) &&
      typeof parsed.y === 'number' &&
      Number.isFinite(parsed.y);

    if (hasCoords) {
      const x = Math.round(parsed.x as number);
      const y = Math.round(parsed.y as number);
      if (isBoundsVisibleOnDisplays({ x, y, width, height }, displays)) {
        return { x, y, width, height, isMaximized };
      }
    }

    return { width, height, isMaximized };
  } catch {
    return { ...DEFAULT_WINDOW_STATE };
  }
}

export function saveWindowState(filePath: string, state: WindowBoundsState): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const normalized: WindowBoundsState = {
    width: Math.max(MIN_WINDOW_WIDTH, Math.round(state.width)),
    height: Math.max(MIN_WINDOW_HEIGHT, Math.round(state.height)),
    isMaximized: Boolean(state.isMaximized),
  };
  if (typeof state.x === 'number' && Number.isFinite(state.x)) {
    normalized.x = Math.round(state.x);
  }
  if (typeof state.y === 'number' && Number.isFinite(state.y)) {
    normalized.y = Math.round(state.y);
  }
  const tmpFile = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(normalized, null, 2), 'utf8');
  fs.renameSync(tmpFile, filePath);
}
