import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import {
  buildTimeline,
  type TimelineMetric,
  type TimelineMode,
} from '../../../shared/fundamentalsTimeline.js';
import type { CompanyFundamentals } from '../../../shared/types.js';
import { BentoCard } from './BentoCard.js';
import { MetricStage } from './MetricStage.js';
import { formatMetric, METRIC_INFO, METRICS } from './metricViews.js';
import { SegmentedControl } from './SegmentedControl.js';
import { Sparkline } from './Sparkline.js';
import { useReducedMotion } from './useReducedMotion.js';

const MODE_LABEL: Record<TimelineMode, string> = {
  single: '单季',
  cumulative: '累计',
  annual: '年度',
};

interface FinancialBoardProps {
  /** Full history, so that the oldest shown periods still have a year-ago figure. */
  data: CompanyFundamentals;
  unitMode: 'cn' | 'intl';
  metric: TimelineMetric;
  onMetricChange: (metric: TimelineMetric) => void;
  onRetry: () => void;
  fastFade: boolean;
}

/** A tile per metric for the latest report; the chosen one is charted below on its own. */
export const FinancialBoard: React.FC<FinancialBoardProps> = ({
  data,
  unitMode,
  metric,
  onMetricChange,
  onRetry,
  fastFade,
}) => {
  const reduced = useReducedMotion();
  const [mode, setMode] = useState<TimelineMode>('single');
  useEffect(() => setMode('single'), [data.secucode]);

  const timeline = useMemo(() => buildTimeline(data, mode), [data, mode]);
  const latest = timeline.filter((p) => !p.forecast).at(-1);
  const metrics = METRICS.filter((m) => timeline.some((p) => !p.forecast && p.values[m] !== undefined));
  if (!latest || metrics.length === 0) {
    return (
      <BentoCard
        title="财报"
        className="fund-stage"
        error={data.moduleErrors?.financials}
        onRetry={onRetry}
        fastFade={fastFade}
      >
        <div className="fund-card-empty">暂无财报</div>
      </BentoCard>
    );
  }

  const current = metrics.includes(metric) ? metric : metrics[0];
  // Few companies pay every quarter, so the tile shows the last payment instead of a gap.
  const lastDividend = mode === 'single' ? data.dividends.find((d) => d.perShare) : undefined;
  // Some Hong Kong companies only report half-years.
  const period = mode === 'single' && !latest.label.includes('Q') ? '半年' : MODE_LABEL[mode];

  return (
    <>
      <div className="fund-page-bar">
        <h2>
          {latest.label} {period}
        </h2>
        <SegmentedControl
          value={mode}
          onChange={setMode}
          ariaLabel="报告口径"
          options={[
            { value: 'single', label: '单季' },
            { value: 'cumulative', label: '累计', disabled: !data.cumulativePeriods?.length },
            { value: 'annual', label: '年度', disabled: !data.annualPeriods?.length },
          ]}
        />
      </div>

      <div className="fund-tiles" role="tablist" aria-label="指标">
        {metrics.map((m, i) => {
          const change = latest.changes.yearAgo[m];
          const dividend = m === 'dividend' ? lastDividend : undefined;
          return (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={m === current}
              className={`bento-card fund-tile ${m === current ? 'active' : ''} ${fastFade ? 'fund-enter-fast' : 'fund-enter-stagger'}`}
              style={
                {
                  '--tone': METRIC_INFO[m].color,
                  '--stagger-delay': `${i * 30}ms`,
                } as React.CSSProperties
              }
              onClick={() => onMetricChange(m)}
            >
              <span className="fund-tile-name">{METRIC_INFO[m].label}</span>
              <b className="fund-metric-value mono">
                {formatMetric(m, dividend?.perShare ?? latest.values[m], data.currency, unitMode)}
              </b>
              <span className="fund-tile-change">
                {dividend && <>除息 {dividend.exDate}</>}
                {change && (
                  <>
                    同比
                    <span className={`mono ${change.up ? 'up' : 'down'}`}>
                      {change.up ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
                      {change.text}
                    </span>
                  </>
                )}
              </span>
              <Sparkline
                key={mode}
                values={timeline.flatMap((p) => (p.forecast ? [] : (p.values[m] ?? [])))}
                forecast={timeline.find((p) => p.forecast)?.values[m]}
                color={METRIC_INFO[m].color}
                animate={!reduced && !fastFade}
              />
            </button>
          );
        })}
      </div>

      <MetricStage
        metric={current}
        timeline={timeline}
        currency={data.currency}
        unitMode={unitMode}
        // Years and year-to-date figures only compare with the year before.
        bases={mode === 'single' ? ['yearAgo', 'previous'] : ['yearAgo']}
        fastFade={fastFade}
      />
    </>
  );
};
