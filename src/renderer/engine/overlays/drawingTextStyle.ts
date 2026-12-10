import type { OverlayFigure } from 'klinecharts';
import { DRAWING_TOOL_META } from '../drawingConfig.js';

function readTextStyle(extendData: unknown): { color?: string; size?: number; text?: string } {
  if (!extendData || typeof extendData !== 'object' || Array.isArray(extendData)) return {};
  const obj = extendData as Record<string, unknown>;
  return {
    color: typeof obj.textColor === 'string' && obj.textColor ? obj.textColor : undefined,
    size:
      typeof obj.textSize === 'number' && Number.isFinite(obj.textSize) && obj.textSize > 0
        ? obj.textSize
        : undefined,
    text: typeof obj.text === 'string' ? obj.text : undefined,
  };
}

function carriesText(attrs: unknown, text: string): boolean {
  const list = Array.isArray(attrs) ? attrs : [attrs];
  return list.some(
    (a) => a && typeof (a as { text?: unknown }).text === 'string' && (a as { text: string }).text.includes(text),
  );
}

/**
 * Gives the label that carries a drawing's own text the drawing's text color and
 * size (extendData.textColor / textSize). Other labels (prices, ratios) keep theirs.
 */
export function applyDrawingTextStyle(
  toolName: string,
  figures: OverlayFigure | OverlayFigure[],
  extendData: unknown,
): OverlayFigure | OverlayFigure[] {
  const style = readTextStyle(extendData);
  if (!style.color && !style.size) return figures;
  const text = style.text || DRAWING_TOOL_META[toolName]?.defaultText;
  if (!text) return figures;
  const patch = (f: OverlayFigure): OverlayFigure => {
    if (f.type !== 'text' || !carriesText(f.attrs, text)) return f;
    return {
      ...f,
      styles: {
        ...(f.styles ?? {}),
        ...(style.color ? { color: style.color } : {}),
        ...(style.size ? { size: style.size } : {}),
      },
    };
  };
  return Array.isArray(figures) ? figures.map(patch) : patch(figures);
}
