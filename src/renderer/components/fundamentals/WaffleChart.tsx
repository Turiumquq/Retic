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
  const [tipSlice, setTipSlice] = useState<number | null>(null);

  const tipCell = tipSlice === null ? undefined : cells.find((c) => c.sliceIndex === tipSlice);
  const tipRows = useMemo(() => {
    let last = 0;
    for (const c of cells) {
      if (c.sliceIndex === tipSlice) last = Math.max(last, Math.floor(c.index / 10));
    }
    return { last };
  }, [cells, tipSlice]);

  if (slices.length === 0 || cells.length === 0) {
    return <div className="fund-card-empty">暂无业务构成数据</div>;
  }

  return (
    <div
      className={`fund-waffle-wrap ${compact ? 'compact' : 'full'}`}
      onMouseLeave={() => {
        setHoveredIdx(null);
        setTipSlice(null);
      }}
    >
      <div className="fund-waffle-stage" onMouseLeave={() => setTipSlice(null)}>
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
              onMouseEnter={() => {
                setHoveredIdx(cell.sliceIndex);
                setTipSlice(cell.sliceIndex);
              }}
            />
          );
        })}
      </div>
        {/* One persistent tooltip for the whole grid: moving between cells of the
            same slice changes nothing, moving to another slice only swaps text. */}
        {tipCell && (
          <div
            className="fund-waffle-tip-anchor"
            style={{ top: `calc(${tipRows.last + 1} * 10% + 4px)` }}
          >
            <div className="fund-tooltip">
              <div className="fund-tooltip-title">{tipCell.name}</div>
              <div className="fund-tooltip-row mono">
                {(tipCell.ratio * 100).toFixed(1)}% · {formatMoney(tipCell.value, currency, unitMode)}
              </div>
            </div>
          </div>
        )}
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
      </div>
    </div>
  );
};
