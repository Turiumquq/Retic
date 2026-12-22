import React, { useState } from 'react';
import type { SegmentSlice } from '../../../shared/types.js';

const MAX_ROWS = 4;

interface SegmentMixProps {
  slices: SegmentSlice[];
}

/** Revenue mix as one stacked bar; hovering either side singles a slice out. */
export const SegmentMix: React.FC<SegmentMixProps> = ({ slices }) => {
  const [hovered, setHovered] = useState<number | null>(null);
  const shown = slices.filter((s) => s.ratio > 0);
  if (shown.length === 0) return <div className="fund-card-empty">暂无业务构成</div>;
  const dimmed = (idx: number) => (hovered !== null && hovered !== idx ? 'dimmed' : '');

  return (
    <div onMouseLeave={() => setHovered(null)}>
      <div className="fund-mix-bar" aria-hidden="true">
        {shown.map((slice, idx) => (
          <i
            key={slice.name}
            className={dimmed(idx)}
            style={{ flexGrow: slice.ratio, background: `var(--seg-${idx % 8})` }}
            onMouseEnter={() => setHovered(idx)}
          />
        ))}
      </div>
      <div className="fund-waffle-legend">
        {shown.slice(0, MAX_ROWS).map((slice, idx) => (
          <div
            key={slice.name}
            className={`fund-waffle-leg-row ${dimmed(idx)}`}
            onMouseEnter={() => setHovered(idx)}
          >
            <span className="fund-waffle-swatch" style={{ background: `var(--seg-${idx % 8})` }} />
            <span className="fund-waffle-leg-name" data-tip={slice.name} data-tip-overflow>
              {slice.name}
            </span>
            <span className="fund-waffle-leg-pct mono">{(slice.ratio * 100).toFixed(1)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
};
