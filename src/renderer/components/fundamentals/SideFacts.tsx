import React from 'react';
import { aggregateDividendsByYear, currencySymbol } from '../../../shared/fundamentalsUtils.js';
import type { AnalystView, CompanyFundamentals, Instrument } from '../../../shared/types.js';
import { useAppStore } from '../../store/useAppStore.js';
import { BentoCard } from './BentoCard.js';
import { formatDividend } from './metricViews.js';

const RATINGS = [
  { key: 'buy', label: '买入' },
  { key: 'hold', label: '持有' },
  { key: 'sell', label: '卖出' },
] as const;

/** Lowest to highest target as a scale, with the mean and the current price on it. */
const TargetScale: React.FC<{
  low: number;
  mean: number;
  high: number;
  price?: number;
  format: (n: number) => string;
}> = ({ low, mean, high, price, format }) => {
  const from = Math.min(low, price ?? low);
  const to = Math.max(high, price ?? high);
  const at = (n: number) => ((n - from) / (to - from || 1)) * 100;
  // Labels lean inwards near the edges.
  const label = (n: number): React.CSSProperties => ({
    left: `${at(n)}%`,
    transform: `translateX(-${at(n)}%)`,
  });
  return (
    <div className="fund-target-scale mono">
      <div className="fund-target-label">
        {price !== undefined && <span style={label(price)}>现价 {format(price)}</span>}
      </div>
      <div className="fund-target-track">
        <i className="range" style={{ left: `${at(low)}%`, right: `${100 - at(high)}%` }} />
        {price !== undefined && <i className="price" style={{ left: `${at(price)}%` }} />}
        <i className="mean" style={{ left: `${at(mean)}%` }} />
      </div>
      <div className="fund-target-label">
        <span style={label(low)}>{format(low)}</span>
        <span style={label(high)}>{format(high)}</span>
      </div>
    </div>
  );
};

const RatingBar: React.FC<{ analysts: AnalystView }> = ({ analysts }) => {
  const shown = RATINGS.filter(({ key }) => analysts[key] > 0);
  return (
    <div className="fund-rating mono">
      <div className="fund-rating-bar" aria-hidden="true">
        {shown.map(({ key }) => (
          <i key={key} className={key} style={{ flexGrow: analysts[key] }} />
        ))}
      </div>
      <div className="fund-rating-legend">
        {shown.map(({ key, label }) => (
          <span key={key}>
            <i className={key} />
            {label} <b>{analysts[key]}</b>
          </span>
        ))}
      </div>
    </div>
  );
};

interface SideFactsProps {
  /** Ratings as a line of text instead of a bar. */
  compact?: boolean;
  data: CompanyFundamentals;
  instrument: Instrument;
  staggerIndex: number;
  fastFade: boolean;
}

/** What analysts think the share is worth, and the latest dividend. */
export const SideFacts: React.FC<SideFactsProps> = ({
  compact = false,
  data,
  instrument,
  staggerIndex,
  fastFade,
}) => {
  const price = useAppStore((s) => s.quotes[instrument.id]?.price) || undefined;
  const { analysts } = data;
  const dividend = data.dividends[0];
  const dividendError = !dividend && Boolean(data.moduleErrors?.dividends);
  if (!analysts && !dividend && !dividendError) return null;

  const target = analysts?.targetMean;
  const gap = target !== undefined && price ? (target / price - 1) * 100 : undefined;
  const nextEx = aggregateDividendsByYear(data.dividends).nextExDate;
  const exSoon = nextEx?.within30Days && nextEx.exDate === dividend?.exDate ? nextEx : undefined;
  const symbol = currencySymbol(instrument.market === 'HK' ? 'HKD' : 'USD');
  const format = (n: number) => `${symbol}${n.toFixed(n >= 1000 ? 0 : 2)}`;

  return (
    <BentoCard
      title={
        analysts && (
          <>
            {target === undefined ? '机构评级' : '目标价'}
            {compact && target !== undefined && (
              <span className="fund-side-note fund-title-note fund-side-wide">
                {analysts.buy + analysts.hold + analysts.sell} 家中 {analysts.buy} 家买入
              </span>
            )}
          </>
        )
      }
      staggerIndex={staggerIndex}
      fastFade={fastFade}
      headerRight={
        target !== undefined && (
          <span className="fund-target-figure mono">
            {gap !== undefined && (
              <span className={gap >= 0 ? 'up' : 'down'}>
                {gap >= 0 ? '+' : '−'}
                {Math.abs(gap).toFixed(0)}%
              </span>
            )}
            <b>{format(target)}</b>
          </span>
        )
      }
    >
      <div className="fund-side-facts">
        {analysts?.targetLow !== undefined &&
          analysts.targetHigh !== undefined &&
          target !== undefined && (
            <TargetScale
              low={analysts.targetLow}
              mean={target}
              high={analysts.targetHigh}
              price={price}
              format={format}
            />
          )}
        {analysts && !(compact && target !== undefined) && <RatingBar analysts={analysts} />}
        {(dividend || dividendError) && (
          <div className="fund-side-line">
            <span>分红</span>
            {dividend ? (
              <>
                <small className="mono">
                  {exSoon && <span className="fund-breathe-dot" aria-hidden="true" />}
                  除息 {dividend.exDate}
                  {exSoon && ` · ${exSoon.daysUntil === 0 ? '今天' : `${exSoon.daysUntil} 天后`}`}
                </small>
                {typeof dividend.perShare === 'number' && (
                  <b className="mono">{formatDividend(dividend.perShare, dividend.currency)}</b>
                )}
              </>
            ) : (
              <span>获取失败</span>
            )}
          </div>
        )}
      </div>
    </BentoCard>
  );
};
