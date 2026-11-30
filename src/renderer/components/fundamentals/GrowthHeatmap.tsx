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

/**
 * Color intensity is relative to the row's largest move (sqrt-compressed), so a
 * hyper-growth stock (+500%) still shows contrast between its quarters instead
 * of every cell hitting the darkest shade.
 */
function heatCellStyle(val: number | undefined, rowMaxAbs: number): React.CSSProperties {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    return {};
  }
  if (Math.abs(val) < 1e-6 || rowMaxAbs < 1e-9) {
    return { backgroundColor: 'var(--bg-subtle)' };
  }
  const t = Math.sqrt(Math.min(1, Math.abs(val) / rowMaxAbs));
  const pct = Math.round(14 + t * 58); // 14% .. 72% of the up/down color
  const baseColor = val > 0 ? 'var(--up-color)' : 'var(--down-color)';
  return {
    backgroundColor: `color-mix(in srgb, ${baseColor} ${pct}%, var(--bg-surface-2))`,
    color: pct >= 46 ? '#fff' : 'var(--text-secondary)',
  };
}

function shortValueText(val: number | undefined, isMarginDelta: boolean): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '';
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
              const rowMaxAbs = Math.max(
                0,
                ...row.cells.map((c) =>
                  typeof c.value === 'number' && Number.isFinite(c.value) ? Math.abs(c.value) : 0,
                ),
              );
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
                            ...heatCellStyle(cell.value, rowMaxAbs),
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
