import React from 'react';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import {
  describeYoY,
  formatCompactPeriodLabel,
  formatMoney,
  yearAgoPeriod,
} from '../../../shared/fundamentalsUtils.js';
import type { CompanyFundamentals, FinancialPeriod } from '../../../shared/types.js';
import { AnimatedNumber } from './AnimatedNumber.js';
import { BentoCard, type BentoAccentTone } from './BentoCard.js';
import type { KpiMetricKey } from './MetricTrendModal.js';
import { Sparkline } from './Sparkline.js';
import { useReducedMotion } from './useReducedMotion.js';

type RowKey = 'revenue' | 'netProfit' | 'grossMargin' | 'netMargin';

const ROWS: Array<{ key: RowKey; label: string; tone: BentoAccentTone }> = [
  { key: 'revenue', label: '营收', tone: 'blue' },
  { key: 'netProfit', label: '净利润', tone: 'up' },
  { key: 'grossMargin', label: '毛利率', tone: 'amber' },
  { key: 'netMargin', label: '净利率', tone: 'neutral' },
];

/** Year-on-year change of one figure; margins move in percentage points. */
function changeOf(
  key: RowKey,
  period: FinancialPeriod,
  prev: FinancialPeriod | undefined,
): { text: string; up: boolean } | undefined {
  const now = period[key];
  const before = prev?.[key];
  if (key === 'revenue') return describeYoY(now, before, period.revenueYoY);
  if (key === 'netProfit') return describeYoY(now, before, period.netProfitYoY);
  if (now === undefined || before === undefined) return undefined;
  const diff = now - before;
  return { text: `${diff >= 0 ? '+' : '−'}${Math.abs(diff).toFixed(1)}pt`, up: diff >= 0 };
}

interface QuarterCardProps {
  data: CompanyFundamentals;
  unitMode: 'cn' | 'intl';
  staggerIndex: number;
  fastFade: boolean;
  refreshEpoch: number;
  onRetry: () => void;
  onOpenTrend: (metric: KpiMetricKey) => void;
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
        {ROWS.map(({ key, label: name, tone }) => {
          const change = changeOf(key, latest, prev);
          return (
            <button
              key={key}
              type="button"
              className="fund-side-row"
              onClick={() => onOpenTrend(key)}
            >
              <span className="fund-side-label">{name}</span>
              <span className="fund-side-spark">
                <Sparkline
                  values={data.periods.flatMap((p) => p[key] ?? [])}
                  forecast={key === 'grossMargin' || key === 'netMargin' ? undefined : next?.[key]}
                  tone={tone}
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
