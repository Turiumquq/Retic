import React, { useMemo, useState } from 'react';
import {
  buildGrowthHeatmapData,
  formatSignedPercent,
} from '../../../shared/fundamentalsUtils.js';
import type { FinancialPeriod } from '../../../shared/types.js';
import { BentoCard } from './BentoCard.js';
import { useReducedMotion } from './useReducedMotion.js';

interface GrowthHeatmapProps {
  periods: FinancialPeriod[];
  error?: string;
  onRetry?: () => void;
  staggerIndex?: number;
  fastFade?: boolean;
}

/** Moves at or past these sizes get the deepest tint: growth in %, margin in pp. */
const GROWTH_FULL_SCALE = 300;
const MARGIN_FULL_SCALE = 5;

/** Values that print as zero ("0.0", "0%") are drawn and signed as zero. */
function isShownAsZero(val: number, isMarginDelta: boolean): boolean {
  return Math.abs(val) < (isMarginDelta ? 0.05 : 0.5);
}

/**
 * A tint on a fixed scale (mildly compressed), so the same shade means the
 * same size of move on every stock and row. Text keeps one deep up/down colour
 * instead of flipping to white on darker cells.
 */
function heatCellStyle(val: number | undefined, isMarginDelta: boolean): React.CSSProperties {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    return {};
  }
  if (isShownAsZero(val, isMarginDelta)) {
    return { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' };
  }
  const full = isMarginDelta ? MARGIN_FULL_SCALE : GROWTH_FULL_SCALE;
  const t = Math.pow(Math.min(1, Math.abs(val) / full), 0.7);
  const pct = Math.round(8 + t * 44); // 8% .. 52% of the up/down color
  const baseColor = val > 0 ? 'var(--up-color)' : 'var(--down-color)';
  return {
    backgroundColor: `color-mix(in srgb, ${baseColor} ${pct}%, var(--bg-surface-2))`,
    color: `color-mix(in srgb, ${baseColor} var(--heat-ink-strength), var(--text-primary))`,
  };
}

function shortValueText(val: number | undefined, isMarginDelta: boolean): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '';
  if (isShownAsZero(val, isMarginDelta)) return isMarginDelta ? '0.0' : '0%';
  const sign = val > 0 ? '+' : val < 0 ? '−' : '';
  const abs = Math.abs(val);
  if (isMarginDelta) return `${sign}${abs.toFixed(1)}`;
  if (abs >= 1000) return `${sign}${(abs / 1000).toFixed(1)}k%`;
  if (abs >= 100) return `${sign}${abs.toFixed(0)}%`;
  return `${sign}${abs.toFixed(abs >= 10 ? 0 : 1)}%`;
}

export const GrowthHeatmap: React.FC<GrowthHeatmapProps> = ({
  periods,
  error,
  onRetry,
  staggerIndex = 10,
  fastFade = false,
}) => {
  const reduced = useReducedMotion();
  const rows = useMemo(() => buildGrowthHeatmapData(periods), [periods]);
  const [hovered, setHovered] = useState<{
    rowLabel: string;
    periodLabel: string;
    value?: number;
    isMarginDelta: boolean;
  } | null>(null);

  const colCount = rows[0]?.cells.length ?? 0;
  const animateCells = !reduced && !fastFade;

  return (
    <BentoCard
      title="增长热力格"
      accentTone="up"
      staggerIndex={staggerIndex}
      fastFade={fastFade}
      error={error}
      onRetry={onRetry}
      className="fund-area-heatmap"
      headerRight={
        hovered ? (
          <span className="fund-heat-readout mono">
            {hovered.periodLabel} · {hovered.rowLabel}{' '}
            <span
              style={{
                color:
                  typeof hovered.value !== 'number'
                    ? 'var(--text-muted)'
                    : Math.abs(hovered.value) < 0.05
                      ? 'var(--text-secondary)'
                      : hovered.value > 0
                        ? 'var(--up-color)'
                        : hovered.value < 0
                          ? 'var(--down-color)'
                          : 'var(--text-secondary)',
              }}
            >
              {hovered.isMarginDelta
                ? typeof hovered.value === 'number'
                  ? `${hovered.value > 0 ? '+' : ''}${hovered.value.toFixed(1)}pp`
                  : '--'
                : formatSignedPercent(hovered.value, 1)}
            </span>
          </span>
        ) : (
          <span className="fund-heat-hint">毛利率变化单位：百分点</span>
        )
      }
    >
      {colCount === 0 ? (
        <div className="fund-card-empty">暂无季度同比数据</div>
      ) : (
        <div
          className="fund-heatmap-wrap"
          onMouseLeave={() => setHovered(null)}
        >
          <div className="fund-heatmap-grid">
            {rows.map((row) => {
              const isMarginDelta = row.key === 'grossMarginDelta';
              return (
                <div key={row.key} className="fund-heatmap-row">
                  <div className="fund-heatmap-row-label">{row.label}</div>
                  <div
                    className="fund-heatmap-cells"
                    style={{ gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))` }}
                  >
                    {row.cells.map((cell, cIdx) => {
                      const valText = isMarginDelta
                        ? typeof cell.value === 'number'
                          ? `${cell.value > 0 ? '+' : ''}${cell.value.toFixed(1)}pp`
                          : '--'
                        : formatSignedPercent(cell.value, 1);
                      return (
                        <div
                          key={cell.reportDate}
                          className={`fund-heat-cell ${typeof cell.value === 'number' ? '' : 'empty'} ${animateCells ? 'animate' : ''}`}
                          style={{
                            ...heatCellStyle(cell.value, isMarginDelta),
                            ['--cell-delay' as string]: `${cIdx * 24}ms`,
                          }}
                          onMouseEnter={() =>
                            setHovered({
                              rowLabel: row.label,
                              periodLabel: cell.label,
                              value: cell.value,
                              isMarginDelta,
                            })
                          }
                          data-tip={`${cell.label} ${row.label}: ${valText}`}
                        >
                          <span className="fund-heat-val mono">
                            {shortValueText(cell.value, isMarginDelta)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            <div className="fund-heatmap-row fund-heatmap-axis-row">
              <div className="fund-heatmap-row-label" />
              <div
                className="fund-heatmap-cells"
                style={{ gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))` }}
              >
                {rows[0].cells.map((cell, idx) => (
                  <div key={cell.reportDate} className="fund-heat-col-label mono">
                    {colCount <= 8 ||
                    idx === 0 ||
                    idx === colCount - 1 ||
                    (idx % 2 === 0 && idx <= colCount - 3)
                      ? cell.label
                      : ''}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </BentoCard>
  );
};
