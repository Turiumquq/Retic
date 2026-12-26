import React, { useState } from 'react';
import { waffleCells } from '../../../shared/fundamentalsUtils.js';
import type { SegmentSlice } from '../../../shared/types.js';

interface SegmentMixProps {
  slices: SegmentSlice[];
  maxRows?: number;
  /** Shows the amount of each slice, in this format. */
  formatValue?: (value: number) => string;
}

const colorOf = (index: number) => `var(--seg-${index % 8})`;

/** Revenue mix as a hundred squares, one per percent; hovering either side singles a slice out. */
export const SegmentMix: React.FC<SegmentMixProps> = ({ slices, maxRows = 5, formatValue }) => {
  const [hovered, setHovered] = useState<number | null>(null);
  const shown = slices.filter((s) => s.ratio > 0);
  if (shown.length === 0) return <div className="fund-card-empty">暂无业务构成</div>;
  const dimmed = (idx: number) => (hovered !== null && hovered !== idx ? 'dimmed' : '');

  return (
    <div className="fund-mix" onMouseLeave={() => setHovered(null)}>
      <div className="fund-waffle" aria-hidden="true">
        {waffleCells(shown.map((s) => s.ratio)).map((slice, i) => (
          <i
            key={i}
            className={dimmed(slice)}
            style={
              {
                background: colorOf(slice),
                '--delay': `${((i % 10) + Math.floor(i / 10)) * 14}ms`,
              } as React.CSSProperties
            }
            onMouseEnter={() => setHovered(slice)}
          />
        ))}
      </div>
      <div className="fund-waffle-legend">
        {shown.slice(0, maxRows).map((slice, idx) => (
          <div
            key={slice.name}
            className={`fund-waffle-leg-row ${dimmed(idx)}`}
            onMouseEnter={() => setHovered(idx)}
          >
            <span className="fund-waffle-swatch" style={{ background: colorOf(idx) }} />
            <span className="fund-waffle-leg-name" data-tip={slice.name} data-tip-overflow>
              {slice.name}
            </span>
            <span className="fund-waffle-leg-pct mono">{(slice.ratio * 100).toFixed(1)}%</span>
            {formatValue && (
              <span className="fund-mix-value mono">{formatValue(slice.value)}</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
