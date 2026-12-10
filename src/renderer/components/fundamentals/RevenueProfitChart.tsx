import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  estimateSvgTextWidth,
  formatCompactPeriodLabel,
  formatMoney,
  formatSignedPercent,
  selectNonOverlappingTickIndices,
} from '../../../shared/fundamentalsUtils.js';
import type { FinancialPeriod } from '../../../shared/types.js';
import { BentoCard } from './BentoCard.js';
import { SegmentedControl } from './SegmentedControl.js';
import { useReducedMotion } from './useReducedMotion.js';

export type PeriodMode = 'single' | 'cumulative' | 'annual';

const NET_COLOR = 'var(--seg-3)';

/** Round axis bounds out to a "nice" step (1/2/2.5/5 × 10^n) with ~4 intervals. */
export function niceAxis(minV: number, maxV: number, target = 4): { lo: number; hi: number; ticks: number[] } {
  const lo0 = Math.min(0, minV);
  const hi0 = Math.max(0, maxV);
  const range = hi0 - lo0 || Math.abs(hi0) || 1;
  const raw = range / target;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const lo = Math.floor(lo0 / step) * step;
  const hi = Math.ceil(hi0 / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.abs(v) < step / 1e6 ? 0 : v);
  return { lo, hi: hi === lo ? lo + step : hi, ticks };
}

interface RevenueProfitChartProps {
  periods: FinancialPeriod[];
  cumulativePeriods?: FinancialPeriod[];
  annualPeriods?: FinancialPeriod[];
  currency: string;
  unitMode: 'cn' | 'intl';
  error?: string;
  onRetry?: () => void;
  staggerIndex?: number;
  fastFade?: boolean;
}

export const RevenueProfitChart: React.FC<RevenueProfitChartProps> = ({
  periods,
  cumulativePeriods = [],
  annualPeriods = [],
  currency,
  unitMode,
  error,
  onRetry,
  staggerIndex = 7,
  fastFade = false,
}) => {
  const reduced = useReducedMotion();
  const [mode, setMode] = useState<PeriodMode>('single');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 560, h: 200 });

  useLayoutEffect(() => {
    const el = hostRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const nextW = Math.floor(el.clientWidth);
      const nextH = Math.floor(el.clientHeight);
      if (nextW > 40 && nextH > 40) {
        setSize((prev) =>
          prev.w === nextW && prev.h === nextH ? prev : { w: nextW, h: nextH },
        );
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const activeList = useMemo(() => {
    if (mode === 'cumulative' && cumulativePeriods.length > 0) return cumulativePeriods.slice(-12);
    if (mode === 'annual' && annualPeriods.length > 0) return annualPeriods.slice(-12);
    return periods.slice(-12);
  }, [mode, periods, cumulativePeriods, annualPeriods]);

  const { minVal, maxVal, yTicks } = useMemo(() => {
    let minV = 0;
    let maxV = 0;
    for (const p of activeList) {
      for (const v of [p.revenue, p.netProfit]) {
        if (typeof v === 'number' && Number.isFinite(v)) {
          minV = Math.min(minV, v);
          maxV = Math.max(maxV, v);
        }
      }
    }
    const axis = niceAxis(minV, maxV);
    return { minVal: axis.lo, maxVal: axis.hi, yTicks: axis.ticks };
  }, [activeList]);

  const maxYTickW = useMemo(() => {
    let best = 0;
    for (const tick of yTicks) {
      const label = tick === 0 ? '0' : formatMoney(tick, currency, unitMode);
      best = Math.max(best, estimateSvgTextWidth(label, 10));
    }
    return best;
  }, [yTicks, currency, unitMode]);

  const pad = { top: 14, right: 14, bottom: 26, left: Math.max(60, Math.ceil(maxYTickW) + 12) };
  const plotW = Math.max(80, size.w - pad.left - pad.right);
  const plotH = Math.max(60, size.h - pad.top - pad.bottom);
  const span = maxVal - minVal || 1;
  const zeroY = pad.top + ((maxVal - 0) / span) * plotH;

  const valToY = (v: number) => pad.top + ((maxVal - v) / span) * plotH;

  const n = Math.max(1, activeList.length);
  const slotW = plotW / n;
  const barW = Math.max(4, Math.min(18, slotW * 0.3));
  const barGap = Math.max(2, Math.min(4, slotW * 0.08));
  const animateBars = !reduced && !fastFade;

  const visibleXTickSet = useMemo(
    () =>
      selectNonOverlappingTickIndices(
        activeList.map((p, idx) => ({
          x: pad.left + idx * slotW + slotW / 2,
          width: estimateSvgTextWidth(formatCompactPeriodLabel(p), 10),
        })),
        6,
        hoverIdx,
      ),
    [activeList, pad.left, slotW, hoverIdx],
  );


  const hovered = hoverIdx !== null ? activeList[hoverIdx] : undefined;

  // Centre the tooltip over the hovered slot, clamped to the plot using its real width.
  const tipRef = useRef<HTMLDivElement | null>(null);
  const [tipW, setTipW] = useState(200);
  useLayoutEffect(() => {
    const w = tipRef.current?.offsetWidth;
    if (w && w !== tipW) setTipW(w);
  });
  const tipLeft =
    hoverIdx === null
      ? 0
      : Math.max(
          4,
          Math.min(size.w - tipW - 4, pad.left + hoverIdx * slotW + slotW / 2 - tipW / 2),
        );

  return (
    <BentoCard
      title="营收与净利润"
      accentTone="blue"
      staggerIndex={staggerIndex}
      fastFade={fastFade}
      error={error}
      onRetry={onRetry}
      className="fund-area-revprofit"
      headerRight={
        <div className="fund-revprofit-controls">
          <div className="fund-chart-legend">
            <span className="fund-legend-item">
              <span className="fund-legend-sq" style={{ backgroundColor: 'var(--seg-0)' }} />
              <span>营收</span>
            </span>
            <span className="fund-legend-item">
              <span className="fund-legend-sq" style={{ backgroundColor: NET_COLOR }} />
              <span>净利润</span>
            </span>
            <span className="fund-legend-item fund-legend-muted">
              <span className="fund-legend-sq" style={{ backgroundColor: NET_COLOR, opacity: 0.45 }} />
              <span>亏损</span>
            </span>
          </div>
          <SegmentedControl
            value={mode}
            onChange={(m) => {
              setHoverIdx(null);
              setMode(m);
            }}
            options={[
              { value: 'single', label: '单季', disabled: periods.length === 0 },
              { value: 'cumulative', label: '累计', disabled: cumulativePeriods.length === 0 },
              { value: 'annual', label: '年度', disabled: annualPeriods.length === 0 },
            ]}
          />
        </div>
      }
    >
      <div
        ref={hostRef}
        className="fund-revprofit-host"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {activeList.length === 0 ? (
          <div className="fund-card-empty">暂无财务周期数据</div>
        ) : (
          <>
            <svg width={size.w} height={size.h} className="fund-revprofit-svg">
              {/* Grid lines */}
              {yTicks.map((tick, i) => {
                const y = valToY(tick);
                const isZero = Math.abs(tick) < 1e-9;
                return (
                  <g key={i}>
                    <line
                      x1={pad.left}
                      y1={y}
                      x2={size.w - pad.right}
                      y2={y}
                      stroke={isZero ? 'var(--border-strong)' : 'var(--border-subtle)'}
                      strokeDasharray={isZero ? undefined : '2 3'}
                    />
                    <text
                      x={pad.left - 6}
                      y={y + 3.5}
                      textAnchor="end"
                      className="fund-axis-text mono"
                    >
                      {tick === 0 ? '0' : formatMoney(tick, currency, unitMode)}
                    </text>
                  </g>
                );
              })}

              {/* Grouped Bars */}
              {activeList.map((p, idx) => {
                const cx = pad.left + idx * slotW + slotW / 2;
                const revX = cx - barW - barGap / 2;
                const npX = cx + barGap / 2;
                const isDimmed = hoverIdx !== null && hoverIdx !== idx;

                const revVal = p.revenue ?? 0;
                const revY = revVal >= 0 ? valToY(revVal) : zeroY;
                const revH = Math.max(1, Math.abs(valToY(revVal) - zeroY));

                const npVal = p.netProfit ?? 0;
                const npY = npVal >= 0 ? valToY(npVal) : zeroY;
                const npH = Math.max(1, Math.abs(valToY(npVal) - zeroY));
                const npFill = NET_COLOR;
                const npOpacity = npVal < 0 ? 0.45 : 1;

                const showLabel = visibleXTickSet.has(idx);

                return (
                  <g
                    key={`${mode}-${p.reportDate}`}
                    className={`fund-bar-group ${isDimmed ? 'dimmed' : ''}`}
                    onMouseEnter={() => setHoverIdx(idx)}
                  >
                    {/* Invisible wider hit box */}
                    <rect
                      x={pad.left + idx * slotW}
                      y={pad.top}
                      width={slotW}
                      height={plotH}
                      fill="transparent"
                    />
                    {typeof p.revenue === 'number' && (
                      <rect
                        x={revX}
                        y={revY}
                        width={barW}
                        height={revH}
                        rx={2}
                        fill="var(--seg-0)"
                        className={animateBars ? 'fund-svg-bar-grow' : ''}
                        style={
                          {
                            transformOrigin: `${revX + barW / 2}px ${zeroY}px`,
                            '--bar-delay': `${idx * 20}ms`,
                          } as React.CSSProperties
                        }
                      />
                    )}
                    {typeof p.netProfit === 'number' && (
                      <rect
                        x={npX}
                        y={npY}
                        width={barW}
                        height={npH}
                        rx={2}
                        fill={npFill}
                        fillOpacity={npOpacity}
                        className={animateBars ? 'fund-svg-bar-grow' : ''}
                        style={
                          {
                            transformOrigin: `${npX + barW / 2}px ${zeroY}px`,
                            '--bar-delay': `${idx * 20 + 10}ms`,
                          } as React.CSSProperties
                        }
                      />
                    )}
                    {showLabel && (
                      <text
                        x={cx}
                        y={size.h - 7}
                        textAnchor="middle"
                        className="fund-axis-text mono"
                      >
                        {formatCompactPeriodLabel(p)}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>

            {hovered && hoverIdx !== null && (
              <div
                ref={tipRef}
                className="fund-tooltip"
                style={{ left: tipLeft, top: 8 }}
              >
                <div className="fund-tooltip-title">{hovered.label}</div>
                <div className="fund-tooltip-grid">
                  <span style={{ color: 'var(--seg-0)' }}>营收</span>
                  <span className="mono fund-tooltip-num">
                    {formatMoney(hovered.revenue, currency, unitMode)}
                  </span>
                  <span className="mono fund-tooltip-sub fund-tooltip-num">
                    {typeof hovered.revenueYoY === 'number'
                      ? `同比 ${formatSignedPercent(hovered.revenueYoY, 1)}`
                      : ''}
                  </span>

                  <span style={{ color: NET_COLOR }}>净利</span>
                  <span className="mono fund-tooltip-num">
                    {formatMoney(hovered.netProfit, currency, unitMode)}
                  </span>
                  <span className="mono fund-tooltip-sub fund-tooltip-num">
                    {typeof hovered.netProfitYoY === 'number'
                      ? `同比 ${formatSignedPercent(hovered.netProfitYoY, 1)}`
                      : ''}
                  </span>

                  <span>毛利率</span>
                  <span className="mono fund-tooltip-num">
                    {typeof hovered.grossMargin === 'number' ? `${hovered.grossMargin.toFixed(1)}%` : '--'}
                  </span>
                  <span />

                  <span>净利率</span>
                  <span className="mono fund-tooltip-num">
                    {typeof hovered.netMargin === 'number' ? `${hovered.netMargin.toFixed(1)}%` : '--'}
                  </span>
                  <span />
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </BentoCard>
  );
};
