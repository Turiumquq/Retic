import React from 'react';
import { CalendarClock } from 'lucide-react';
import type { EarningsForecast } from '../../../shared/types.js';
import { formatMoney, formatSignedPercent } from '../../../shared/fundamentalsUtils.js';
import { BentoCard } from './BentoCard.js';
import type { KpiMetricKey } from './MetricTrendModal.js';

interface EarningsForecastBannerProps {
  forecast: EarningsForecast;
  currency: string;
  unitMode: 'cn' | 'intl';
  compact?: boolean;
  staggerIndex?: number;
  fastFade?: boolean;
  onOpenTrend: (metric: KpiMetricKey) => void;
}

export const EarningsForecastBanner: React.FC<EarningsForecastBannerProps> = ({
  forecast,
  currency,
  unitMode,
  compact = false,
  staggerIndex = 0,
  fastFade = false,
  onOpenTrend,
}) => {
  const primary = forecast.quarterly[0] ?? forecast.annual[0];
  const hasForecastValues =
    primary &&
    (primary.eps !== undefined ||
      primary.revenue !== undefined ||
      primary.netProfit !== undefined);

  if (!forecast.nextReportDate && !hasForecastValues) {
    return null;
  }

  const trendTarget: KpiMetricKey =
    primary?.eps !== undefined
      ? 'eps'
      : primary?.revenue !== undefined
        ? 'revenue'
        : 'netProfit';

  const countdownText =
    typeof forecast.daysUntilReport === 'number'
      ? forecast.daysUntilReport === 0
        ? '今日发布'
        : `${forecast.daysUntilReport} 天后`
      : undefined;

  if (compact) {
    return (
      <BentoCard
        title={forecast.isApproaching ? '临近财报预测' : '财报预期'}
        periodTag={countdownText ?? primary?.label}
        accentTone={forecast.isApproaching ? 'amber' : 'blue'}
        staggerIndex={staggerIndex}
        fastFade={fastFade}
        clickable={Boolean(primary)}
        onClick={primary ? () => onOpenTrend(trendTarget) : undefined}
        className={forecast.isApproaching ? 'fund-forecast-compact approaching' : 'fund-forecast-compact'}
      >
        <div className="fund-forecast-compact-body">
          {forecast.nextReportDate && (
            <div className="fund-forecast-compact-date mono">
              <CalendarClock size={12} />
              <span>
                {forecast.nextReportDate}
                {forecast.nextReportName ? ` · ${forecast.nextReportName}` : ''}
              </span>
            </div>
          )}

          {primary && (
            <div className="fund-forecast-compact-vals mono">
              <span className="fund-forecast-chip">
                {primary.label} · {primary.predictType || primary.sourceTag}
              </span>
              {typeof primary.eps === 'number' && (
                <span>
                  EPS <strong>{primary.eps.toFixed(2)}</strong> {currency}
                </span>
              )}
              {typeof primary.revenue === 'number' && (
                <span>
                  营收 <strong>{formatMoney(primary.revenue, currency, unitMode)}</strong>
                </span>
              )}
              {typeof primary.netProfit === 'number' && (
                <span>
                  净利 <strong>{formatMoney(primary.netProfit, currency, unitMode)}</strong>
                </span>
              )}
            </div>
          )}
        </div>
      </BentoCard>
    );
  }

  return (
    <div
      className={`fund-forecast-banner ${forecast.isApproaching ? 'approaching' : ''} ${fastFade ? 'fund-enter-fast' : 'fund-enter-stagger'}`}
      style={{ '--stagger-delay': '15ms' } as React.CSSProperties}
    >
      <div className="fund-forecast-left">
        <div className={`fund-forecast-status ${forecast.isApproaching ? 'approaching' : ''}`}>
          <CalendarClock size={13.5} />
          <span>
            {forecast.isApproaching
              ? countdownText
                ? `临近财报 · ${countdownText}`
                : '最新业绩预告'
              : '财报盈利预期'}
          </span>
        </div>

        {forecast.nextReportDate && (
          <span className="fund-forecast-date mono">
            预计披露 {forecast.nextReportDate}
            {forecast.nextReportName ? `（${forecast.nextReportName}）` : ''}
          </span>
        )}

        {primary && (
          <span className="fund-forecast-tag mono">
            {primary.label} · {primary.predictType || primary.sourceTag}
          </span>
        )}
      </div>

      <div className="fund-forecast-metrics mono">
        {primary && typeof primary.eps === 'number' && (
          <button
            type="button"
            className="fund-forecast-metric-item"
            onClick={() => onOpenTrend('eps')}
          >
            <span className="lbl">预测 EPS</span>
            <strong>
              {primary.eps.toFixed(2)} {currency}
            </strong>
            {typeof primary.epsLow === 'number' &&
              typeof primary.epsHigh === 'number' && (
                <span className="sub">
                  ({primary.epsLow.toFixed(2)}~{primary.epsHigh.toFixed(2)})
                </span>
              )}
          </button>
        )}

        {primary && typeof primary.revenue === 'number' && (
          <button
            type="button"
            className="fund-forecast-metric-item"
            onClick={() => onOpenTrend('revenue')}
          >
            <span className="lbl">预测营收</span>
            <strong>{formatMoney(primary.revenue, currency, unitMode)}</strong>
            {typeof primary.revenueYoY === 'number' && (
              <span className="sub">同比 {formatSignedPercent(primary.revenueYoY, 1)}</span>
            )}
          </button>
        )}

        {primary && typeof primary.netProfit === 'number' && (
          <button
            type="button"
            className="fund-forecast-metric-item"
            onClick={() => onOpenTrend('netProfit')}
          >
            <span className="lbl">预测净利</span>
            <strong>{formatMoney(primary.netProfit, currency, unitMode)}</strong>
            {typeof primary.netProfitYoY === 'number' && (
              <span className="sub">同比 {formatSignedPercent(primary.netProfitYoY, 1)}</span>
            )}
          </button>
        )}

        {primary && typeof primary.analystCount === 'number' && (
          <span className="fund-forecast-meta">
            {primary.analystCount} 家机构
            {typeof primary.revisionsUp === 'number' ||
            typeof primary.revisionsDown === 'number'
              ? ` · 4周 ${primary.revisionsUp ?? 0}↑ ${primary.revisionsDown ?? 0}↓`
              : ''}
          </span>
        )}

        {forecast.ratingText && (
          <span className="fund-forecast-meta">综合评级 {forecast.ratingText}</span>
        )}

        {primary && (
          <button
            type="button"
            className="fund-forecast-cta"
            onClick={() => onOpenTrend(trendTarget)}
          >
            <span>查看预测折线</span>
          </button>
        )}
      </div>
    </div>
  );
};
