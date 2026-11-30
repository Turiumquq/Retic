import React, { useMemo, useState } from 'react';
import { aggregateDividendsByYear } from '../../../shared/fundamentalsUtils.js';
import type { DividendRecord } from '../../../shared/types.js';
import { AnimatedNumber } from './AnimatedNumber.js';
import { BentoCard } from './BentoCard.js';
import { useReducedMotion } from './useReducedMotion.js';

interface DividendCardProps {
  dividends: DividendRecord[];
  dividendYield?: number;
  error?: string;
  onRetry?: () => void;
  staggerIndex?: number;
  fastFade?: boolean;
  refreshEpoch?: number;
}

export const DividendCard: React.FC<DividendCardProps> = ({
  dividends,
  dividendYield,
  error,
  onRetry,
  staggerIndex = 11,
  fastFade = false,
  refreshEpoch = 0,
}) => {
  const reduced = useReducedMotion();
  const { years, nextExDate } = useMemo(
    () => aggregateDividendsByYear(dividends),
    [dividends],
  );
  const [hoveredYear, setHoveredYear] = useState<string | null>(null);

  const maxTotal = Math.max(
    1e-9,
    ...years.map((y) => y.totalPerShare),
  );
  const animateBlocks = !reduced && !fastFade;
  const activeBar = years.find((y) => y.year === hoveredYear);

  return (
    <BentoCard
      title="股息分红"
      periodTag={years.length > 0 ? '近5年' : undefined}
      accentTone="amber"
      staggerIndex={staggerIndex}
      fastFade={fastFade}
      error={error}
      onRetry={onRetry}
      className="fund-area-dividend"
    >
      {dividends.length === 0 ? (
        <div className="fund-div-empty">
          <div className="fund-div-empty-art" aria-hidden="true">
            {[0.5, 0.25, 0.75, 0.35, 0.15].map((h, i) => (
              <span key={i} style={{ height: `${h * 100}%` }} />
            ))}
          </div>
          <div className="fund-div-empty-text">
            <span>该公司近年未分红</span>
          </div>
        </div>
      ) : (
        <div className="fund-div-layout">
          <div
            className="fund-div-bars"
            onMouseLeave={() => setHoveredYear(null)}
          >
            {years.map((yr, yIdx) => {
              const blockCount =
                yr.totalPerShare > 0
                  ? Math.max(1, Math.min(7, Math.round((yr.totalPerShare / maxTotal) * 7)))
                  : 1;
              const isDimmed = hoveredYear !== null && hoveredYear !== yr.year;
              return (
                <div
                  key={yr.year}
                  className={`fund-div-col ${isDimmed ? 'dimmed' : ''}`}
                  onMouseEnter={() => setHoveredYear(yr.year)}
                  data-tip={`${yr.year}: 每股 ${yr.totalPerShare.toFixed(3)} ${yr.currency} (${yr.count}次)`}
                >
                  <div className="fund-div-stack">
                    {Array.from({ length: blockCount }, (_, bIdx) => (
                      <span
                        key={bIdx}
                        className={`fund-div-block ${animateBlocks ? 'animate' : ''}`}
                        style={
                          {
                            '--div-delay': `${yIdx * 45 + bIdx * 35}ms`,
                          } as React.CSSProperties
                        }
                      />
                    ))}
                  </div>
                  <span className="fund-div-year mono">{yr.year.slice(2)}</span>
                </div>
              );
            })}
          </div>

          <div className="fund-div-meta">
            <div className="fund-div-yield-label">股息率 (TTM)</div>
            <div className="fund-div-yield-val">
              <AnimatedNumber
                value={dividendYield}
                format={(n) => `${n.toFixed(2)}%`}
                skipAnimation={fastFade}
                refreshEpoch={refreshEpoch}
              />
            </div>

            {activeBar ? (
              <div className="fund-div-ex mono">
                {activeBar.year} 派 {activeBar.totalPerShare.toFixed(activeBar.totalPerShare >= 1 ? 2 : 3)}{' '}
                {activeBar.currency}/股
              </div>
            ) : nextExDate ? (
              <div className="fund-div-ex">
                {nextExDate.within30Days && (
                  <span className="fund-breathe-dot" aria-hidden="true" />
                )}
                <span className="mono">下次除息 {nextExDate.exDate}</span>
              </div>
            ) : dividends[0] ? (
              <div className="fund-div-ex mono">
                最近除息 {dividends[0].exDate}
              </div>
            ) : null}
          </div>
        </div>
      )}
    </BentoCard>
  );
};
