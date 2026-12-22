import React from 'react';
import { aggregateDividendsByYear, currencySymbol } from '../../../shared/fundamentalsUtils.js';
import type { CompanyFundamentals, Instrument } from '../../../shared/types.js';
import { useAppStore } from '../../store/useAppStore.js';
import { BentoCard } from './BentoCard.js';

interface SideFactsProps {
  data: CompanyFundamentals;
  instrument: Instrument;
  staggerIndex: number;
  fastFade: boolean;
}

/** Analyst target and latest dividend, one line each. */
export const SideFacts: React.FC<SideFactsProps> = ({
  data,
  instrument,
  staggerIndex,
  fastFade,
}) => {
  const price = useAppStore((s) => s.quotes[instrument.id]?.price);
  const { analysts } = data;
  const dividend = data.dividends[0];
  const dividendError = !dividend && Boolean(data.moduleErrors?.dividends);
  if (!analysts && !dividend && !dividendError) return null;

  const target = analysts?.targetMean;
  const gap = target !== undefined && price ? (target / price - 1) * 100 : undefined;
  const ratings =
    analysts &&
    `${analysts.buy + analysts.hold + analysts.sell} 家中 ${analysts.buy} 家买入`;
  const nextEx = aggregateDividendsByYear(data.dividends).nextExDate;
  const exSoon = nextEx?.within30Days && nextEx.exDate === dividend?.exDate ? nextEx : undefined;

  return (
    <BentoCard staggerIndex={staggerIndex} fastFade={fastFade}>
      <div className="fund-side-facts">
        {analysts && (
          <div>
            <span>{target === undefined ? '机构评级' : '目标价'}</span>
            <small className="mono">{target !== undefined && ratings}</small>
            {target === undefined ? (
              <span className="mono">{ratings}</span>
            ) : (
              <b className="mono">
                {currencySymbol(instrument.market === 'HK' ? 'HKD' : 'USD')}
                {target.toFixed(target >= 1000 ? 0 : 2)}
              </b>
            )}
            {gap !== undefined && (
              <span className={`mono ${gap >= 0 ? 'up' : 'down'}`}>
                {gap >= 0 ? '+' : '−'}
                {Math.abs(gap).toFixed(0)}%
              </span>
            )}
          </div>
        )}
        {dividendError && (
          <div>
            <span>分红</span>
            <small />
            <span>获取失败</span>
          </div>
        )}
        {dividend && (
          <div>
            <span>分红</span>
            <small className="mono">
              {exSoon && <span className="fund-breathe-dot" aria-hidden="true" />}
              除息 {dividend.exDate}
              {exSoon && ` · ${exSoon.daysUntil === 0 ? '今天' : `${exSoon.daysUntil} 天后`}`}
            </small>
            {typeof dividend.perShare === 'number' && (
              <b className="mono">
                {currencySymbol(dividend.currency)}
                {dividend.perShare.toFixed(dividend.perShare >= 1 ? 2 : 3)}
              </b>
            )}
          </div>
        )}
      </div>
    </BentoCard>
  );
};
