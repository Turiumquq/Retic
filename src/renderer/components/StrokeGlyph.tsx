import React from 'react';

/**
 * Draws a line-style option itself: a stroke of that width or dash pattern.
 * Very wide strokes (highlighter) are capped so the glyph stays inside its box.
 */
export const StrokeGlyph: React.FC<{ width: number; dashed?: boolean; length?: number }> = ({
  width,
  dashed,
  length = 18,
}) => (
  <svg width={length} height="12" viewBox={`0 0 ${length} 12`} aria-hidden="true">
    <line
      x1="2"
      y1="6"
      x2={length - 2}
      y2="6"
      stroke="currentColor"
      strokeWidth={Math.min(width, 6)}
      strokeLinecap="round"
      strokeDasharray={dashed ? '3 3' : undefined}
    />
  </svg>
);

export const LINE_WIDTH_PRESETS = [1, 1.5, 2, 3, 4];

/** Width presets, plus the drawing's own width when it isn't one of them (e.g. 1.25, 14). */
export function lineWidthChoices(current: number | undefined): number[] {
  if (typeof current !== 'number' || !Number.isFinite(current) || LINE_WIDTH_PRESETS.includes(current)) {
    return LINE_WIDTH_PRESETS;
  }
  return [...LINE_WIDTH_PRESETS, current].sort((a, b) => a - b);
}
