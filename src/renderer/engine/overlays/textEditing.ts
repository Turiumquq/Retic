import { resolveDrawingTextFont, type DrawingConfig } from '../drawingConfig.js';
import type { Point2D } from './overlayMath.js';

/** The text figure of a text-bearing drawing, shared by its overlay and the inline editor. */
export interface DrawingTextFigure {
  /** The overlay draws the box (with its tail) itself; the text figure only sets the padding. */
  framed?: boolean;
  attrs: {
    x: number;
    y: number;
    text: string;
    align: 'left' | 'center';
    baseline: 'middle' | 'bottom';
  };
  styles: {
    style: 'fill' | 'stroke_fill';
    color: string;
    size: number;
    weight?: string;
    family?: string;
    backgroundColor: string;
    borderColor?: string;
    borderSize: number;
    borderRadius?: number;
    paddingLeft?: number;
    paddingRight?: number;
    paddingTop?: number;
    paddingBottom?: number;
  };
}

type TextFigureBuilder = (coords: Point2D[], cfg: DrawingConfig, color: string) => DrawingTextFigure;

/** Filled label box of the annotation tools: white text on the drawing's color. */
const label = (color: string) => ({
  style: 'fill' as const,
  color: '#ffffff',
  backgroundColor: color,
  borderSize: 0,
  borderRadius: 4,
  size: 13,
  paddingLeft: 8,
  paddingRight: 8,
  paddingTop: 4,
  paddingBottom: 4,
});

/** Colored text with no box, or a box in `textBackground` when one is set. */
const plain = (color: string, size: number, background?: string) => ({
  style: 'fill' as const,
  color,
  backgroundColor: background ?? 'transparent',
  borderSize: 0,
  size,
  ...(background
    ? { borderRadius: 3, paddingLeft: 6, paddingRight: 6, paddingTop: 3, paddingBottom: 3 }
    : {}),
});

/** Text of a bubble the overlay outlines itself (box and tail as one shape). */
const framedText = (color: string) => ({
  ...label(color),
  color,
  backgroundColor: 'transparent',
});

/** Speech bubble whose tail tip is the anchor: box up and to the right of it. */
export const SPEECH_BUBBLE = { offsetX: 6, lift: 10, tailWidth: 10 };

/** Note pin: teardrop head above the anchor, label beside the head. */
export const NOTE_PIN = { head: 14, radius: 6 };

/** Signpost: stem from the anchor up to the label. */
export const SIGNPOST_STEM = 30;

export const DRAWING_TEXT_FIGURES: Record<string, TextFigureBuilder> = {
  textNote: ([c0], cfg, color) => ({
    attrs: { x: c0.x, y: c0.y, text: cfg.text ?? '', align: 'left', baseline: 'middle' },
    styles: plain(color, Math.max(12, Math.round((cfg.lineWidth ?? 1.5) * 8)), cfg.textBackground),
  }),
  simpleAnnotation: ([c0], cfg, color) => ({
    attrs: {
      x: c0.x - SPEECH_BUBBLE.offsetX,
      y: c0.y - SPEECH_BUBBLE.lift,
      text: cfg.text ?? '',
      align: 'left',
      baseline: 'bottom',
    },
    styles: framedText(color),
    framed: true,
  }),
  notePin: ([c0], cfg, color) => ({
    attrs: {
      x: c0.x + NOTE_PIN.radius + 5,
      y: c0.y - NOTE_PIN.head,
      text: cfg.text ?? '',
      align: 'left',
      baseline: 'middle',
    },
    styles: plain(color, 13, cfg.textBackground),
  }),
  signpost: ([c0], cfg, color) => ({
    attrs: { x: c0.x, y: c0.y - SIGNPOST_STEM, text: cfg.text ?? '', align: 'center', baseline: 'bottom' },
    styles: framedText(color),
    framed: true,
  }),
  callout: ([c0, c1], cfg, color) => {
    const p = c1 ?? { x: c0.x + 40, y: c0.y - 40 };
    return {
      attrs: { x: p.x, y: p.y, text: cfg.text ?? '', align: 'center', baseline: 'middle' },
      styles: framedText(color),
      framed: true,
    };
  },
};

/** Font sizes offered for a drawing's text. */
export const DRAWING_TEXT_SIZES = [11, 12, 14, 16, 20, 24, 28, 32, 40];

/** The tool's text figure with the drawing's own text color and size applied. */
export function buildDrawingTextFigure(
  name: string,
  coords: Point2D[],
  cfg: DrawingConfig,
  color: string,
  baseWeight?: string | number,
): DrawingTextFigure | null {
  const build = DRAWING_TEXT_FIGURES[name];
  if (!build) return null;
  const fig = build(coords, cfg, color);
  if (cfg.textColor) fig.styles.color = cfg.textColor;
  if (cfg.textSize) fig.styles.size = cfg.textSize;
  Object.assign(fig.styles, resolveDrawingTextFont(cfg, baseWeight));
  return fig;
}

/** The text size the drawing shows when none is set. */
export function defaultDrawingTextSize(name: string, cfg: DrawingConfig): number {
  const fig = DRAWING_TEXT_FIGURES[name]?.([{ x: 0, y: 0 }], { ...cfg, textSize: undefined }, '#000');
  return fig?.styles.size ?? 12;
}

/** The text color a drawing shows when none is set. */
export function defaultDrawingTextColor(name: string, cfg: DrawingConfig, color: string): string {
  const build = DRAWING_TEXT_FIGURES[name === 'priceLabel' ? 'simpleAnnotation' : name];
  return build ? build([{ x: 0, y: 0 }], { ...cfg, textColor: undefined }, color).styles.color : color;
}

export function hasInlineTextEditor(toolName: string): boolean {
  return toolName in DRAWING_TEXT_FIGURES;
}

const editingIds = new Set<string>();

/** While an overlay's text is being typed, the overlay leaves its text out; the editor draws it. */
export function setDrawingTextEditing(id: string, editing: boolean): void {
  if (editing) editingIds.add(id);
  else editingIds.delete(id);
}

export function isDrawingTextEditing(id: string): boolean {
  return editingIds.has(id);
}
