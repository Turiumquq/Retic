import React from 'react';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import {
  describeYoY,
  formatCompactPeriodLabel,
  formatMoney,
  yearAgoPeriod,
} from '../../../shared/fundamentalsUtils.js';
import { describePointChange, type Change } from '../../../shared/fundamentalsTimeline.js';
import type { CompanyFundamentals, FinancialPeriod } from '../../../shared/types.js';
import { AnimatedNumber } from './AnimatedNumber.js';
import { BentoCard } from './BentoCard.js';
import { METRIC_INFO } from './metricViews.js';
import { Sparkline } from './Sparkline.js';
import { useReducedMotion } from './useReducedMotion.js';

type RowKey = 'revenue' | 'netProfit' | 'grossMargin' | 'netMargin';

const ROWS: RowKey[] = ['revenue', 'netProfit', 'grossMargin', 'netMargin'];

/** Year-on-year change of one figure; margins move in percentage points. */
function changeOf(
  key: RowKey,
  period: FinancialPeriod,
  prev: FinancialPeriod | undefined,
): Change | undefined {
  const now = period[key];
  const before = prev?.[key];
  if (key === 'revenue') return describeYoY(now, before, period.revenueYoY);
  if (key === 'netProfit') return describeYoY(now, before, period.netProfitYoY);
  return describePointChange(now, before);
}

interface QuarterCardProps {
  data: CompanyFundamentals;
  unitMode: 'cn' | 'intl';
  staggerIndex: number;
  fastFade: boolean;
  refreshEpoch: number;
  onRetry: () => void;
  onOpenTrend: (metric: RowKey) => void;
}

/** The latest quarter as a table: figure, eight-quarter line, value and year-on-year change. */
export const QuarterCard: React.FC<QuarterCardProps> = ({
  data,
  unitMode,
  staggerIndex,
  fastFade,
  refreshEpoch,
  onRetry,
  onOpenTrend,
}) => {
  const reduced = useReducedMotion();
  const latest = data.periods[data.periods.length - 1];
  if (!latest) {
    return (
      <BentoCard
        title="单季财报"
        staggerIndex={staggerIndex}
        fastFade={fastFade}
        error={data.moduleErrors?.financials}
        onRetry={onRetry}
      >
        <div className="fund-card-empty">暂无财报</div>
      </BentoCard>
    );
  }

  // Some Hong Kong companies only report half-years.
  const label = formatCompactPeriodLabel(latest);
  const prev = yearAgoPeriod(data.periods, latest);
  const format = (key: RowKey) => (n: number) => {
    if (key === 'grossMargin' || key === 'netMargin') return `${n.toFixed(1)}%`;
    return formatMoney(n, data.currency, unitMode);
  };
  const next = data.forecast?.quarterly[0];

  return (
    <BentoCard
      title={`${label} ${label.includes('Q') ? '单季' : '财报'}`}
      staggerIndex={staggerIndex}
      fastFade={fastFade}
      headerRight={<span className="fund-side-note">同比</span>}
    >
      <div className="fund-side-rows">
        {ROWS.map((key) => {
          const change = changeOf(key, latest, prev);
          return (
            <button
              key={key}
              type="button"
              className="fund-side-row"
              onClick={() => onOpenTrend(key)}
            >
              <span className="fund-side-label">{METRIC_INFO[key].label}</span>
              <span className="fund-side-spark">
                <Sparkline
                  values={data.periods.flatMap((p) => p[key] ?? [])}
                  forecast={key === 'grossMargin' || key === 'netMargin' ? undefined : next?.[key]}
                  color={METRIC_INFO[key].color}
                  animate={!reduced && !fastFade}
                />
              </span>
              <span className="fund-side-figure">
                <AnimatedNumber
                  value={latest[key]}
                  format={format(key)}
                  skipAnimation={fastFade}
                  refreshEpoch={refreshEpoch}
                  className="fund-side-value"
                />
                {change && (
                  <span className={`fund-side-change mono ${change.up ? 'up' : 'down'}`}>
                    {change.up ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
                    {change.text}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </BentoCard>
  );
};
