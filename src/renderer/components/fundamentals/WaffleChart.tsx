import React, { useMemo, useState } from 'react';
import { allocateWaffleCells, formatMoney } from '../../../shared/fundamentalsUtils.js';
import type { SegmentSlice } from '../../../shared/types.js';
import { useReducedMotion } from './useReducedMotion.js';

interface WaffleChartProps {
  slices: SegmentSlice[];
  currency: string;
  unitMode: 'cn' | 'intl';
  compact?: boolean;
  skipAnimation?: boolean;
}

export const WaffleChart: React.FC<WaffleChartProps> = ({
  slices,
  currency,
  unitMode,
  compact = false,
  skipAnimation = false,
}) => {
  const reduced = useReducedMotion();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const cells = useMemo(() => allocateWaffleCells(slices, 100), [slices]);
  const animateWave = !reduced && !skipAnimation;

  if (slices.length === 0 || cells.length === 0) {
    return <div className="fund-card-empty">暂无业务构成数据</div>;
  }

  const hoveredSlice = hoveredIdx !== null ? slices[hoveredIdx] : undefined;

  return (
    <div
      className={`fund-waffle-wrap ${compact ? 'compact' : 'full'}`}
      onMouseLeave={() => setHoveredIdx(null)}
    >
      <div className="fund-waffle-grid" role="img" aria-label="营收构成方格占比图">
        {cells.map((cell) => {
          const row = Math.floor(cell.index / 10);
          const col = cell.index % 10;
          const delayMs = animateWave ? (row + col) * 32 : 0;
          const isDimmed = hoveredIdx !== null && hoveredIdx !== cell.sliceIndex;
          const isHighlighted = hoveredIdx === cell.sliceIndex;
          const colorVar = `var(--seg-${cell.sliceIndex % 8})`;
          return (
            <div
              key={cell.index}
              className={`fund-waffle-cell ${animateWave ? 'animate' : ''} ${isDimmed ? 'dimmed' : ''} ${isHighlighted ? 'highlighted' : ''}`}
              style={
                {
                  backgroundColor: colorVar,
                  '--waffle-delay': `${delayMs}ms`,
                } as React.CSSProperties
              }
              onMouseEnter={() => setHoveredIdx(cell.sliceIndex)}
              data-tip={`${cell.name} ${(cell.ratio * 100).toFixed(1)}% · ${formatMoney(cell.value, currency, unitMode)}`}
            />
          );
        })}
      </div>

      <div className="fund-waffle-legend">
        {slices.slice(0, compact ? 4 : 6).map((slice, idx) => {
          const isDimmed = hoveredIdx !== null && hoveredIdx !== idx;
          return (
            <div
              key={slice.name}
              className={`fund-waffle-leg-row ${isDimmed ? 'dimmed' : ''}`}
              onMouseEnter={() => setHoveredIdx(idx)}
            >
              <span
                className="fund-waffle-swatch"
                style={{ backgroundColor: `var(--seg-${idx % 8})` }}
              />
              <span className="fund-waffle-leg-name" data-tip={slice.name} data-tip-overflow>
                {slice.name}
              </span>
              <span className="fund-waffle-leg-pct mono">
                {(slice.ratio * 100).toFixed(1)}%
              </span>
            </div>
          );
        })}
        {hoveredSlice && (
          <div className="fund-waffle-hover-info mono">
            {hoveredSlice.name} · {formatMoney(hoveredSlice.value, currency, unitMode)}
          </div>
        )}
      </div>
    </div>
  );
};
