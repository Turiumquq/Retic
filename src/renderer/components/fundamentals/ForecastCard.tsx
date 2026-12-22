import React, { useState } from 'react';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import {
  currencySymbol,
  describeYoY,
  estimateNextReport,
  formatMoney,
  yearAgoPeriod,
} from '../../../shared/fundamentalsUtils.js';
import type { CompanyFundamentals, EarningsForecast } from '../../../shared/types.js';
import { BentoCard } from './BentoCard.js';

/** The same two colours as the revenue and profit chart of the full view. */
const SERIES = [
  { key: 'revenue', label: '营收', color: 'var(--seg-0)' },
  { key: 'netProfit', label: '净利润', color: 'var(--seg-3)' },
] as const;

function nextReport(
  data: CompanyFundamentals,
  forecast: EarningsForecast,
): { date?: string; countdown?: string } {
  if (!forecast.nextReportDate) return { date: estimateNextReport(data.periods) };
  const days = forecast.daysUntilReport;
  return {
    date: forecast.nextReportDate.slice(5),
    countdown:
      days === undefined || days < 0 ? undefined : days === 0 ? '今天' : `${days} 天后`,
  };
}

interface ForecastCardProps {
  data: CompanyFundamentals;
  unitMode: 'cn' | 'intl';
  staggerIndex: number;
  fastFade: boolean;
}

/** Revenue, profit and EPS of the next period over its history; hovering a period reads it out. */
export const ForecastCard: React.FC<ForecastCardProps> = ({
  data,
  unitMode,
  staggerIndex,
  fastFade,
}) => {
  const [hovered, setHovered] = useState<string | null>(null);
  const forecast = data.forecast;
  const outlook = forecast?.outlook;
  const upcoming = outlook?.periods.find((p) => p.forecast);
  if (!forecast || !outlook || !upcoming) return null;

  const { currency, periods } = outlook;
  const shown = periods.find((p) => p.label === hovered) ?? upcoming;
  const prev = yearAgoPeriod(periods, shown);
  const money = (n: number) => formatMoney(n, currency, unitMode).replace('-', '−');
  const eps = (n: number) => `${n < 0 ? '−' : ''}${currencySymbol(currency)}${Math.abs(n).toFixed(2)}`;
  const figures = [
    ...SERIES.map((s) => ({ ...s, format: money })),
    { key: 'eps' as const, label: outlook.adjustedEps ? '调整后 EPS' : 'EPS', color: '', format: eps },
  ].filter(({ key }) => periods.some((p) => p[key] !== undefined));

  const values = periods.flatMap((p) => [p.revenue ?? [], p.netProfit ?? []].flat());
  const top = Math.max(0, ...values);
  const range = top - Math.min(0, ...values) || 1;
  const next = nextReport(data, forecast);

  return (
    <BentoCard
      title={`${shown.label} ${shown.forecast ? (shown.guidance ?? '预期') : '实际'}`}
      staggerIndex={staggerIndex}
      fastFade={fastFade}
      headerRight={
        next.date && (
          <span className={`fund-side-note mono ${forecast.isApproaching ? 'soon' : ''}`}>
            下次财报 {next.date}
            {next.countdown && <span className="fund-fc-countdown"> · {next.countdown}</span>}
          </span>
        )
      }
    >
      <div className="fund-fc-figures">
        {figures.map(({ key, label, color, format }) => {
          const value = shown[key];
          const change = describeYoY(value, prev?.[key]);
          return (
            <div key={key}>
              <span>
                {color && <i style={{ background: color }} />}
                {label}
              </span>
              <b className="mono">{value === undefined ? '—' : format(value)}</b>
              <span className={`fund-side-change mono ${change?.up ? 'up' : 'down'}`}>
                {change &&
                  (change.up ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />)}
                {change?.text}
              </span>
            </div>
          );
        })}
      </div>
      {values.length > 0 && (
        <div className="fund-fc-bars" onMouseLeave={() => setHovered(null)}>
          {periods.map((p) => (
            <div
              key={p.label}
              className={`fund-fc-col ${p.forecast ? 'forecast' : ''} ${p === shown ? 'active' : ''}`}
              onMouseEnter={() => setHovered(p.label)}
            >
              <div className="fund-fc-lane">
                {SERIES.map(({ key, color }) => {
                  const value = p[key];
                  if (value === undefined) return null;
                  return (
                    <i
                      key={key}
                      className={value < 0 ? 'loss' : ''}
                      style={{
                        color,
                        marginTop: `calc(var(--lane) * ${(top - Math.max(value, 0)) / range})`,
                        height: `calc(var(--lane) * ${Math.abs(value) / range})`,
                      }}
                    />
                  );
                })}
              </div>
              <span>{p.label}</span>
            </div>
          ))}
        </div>
      )}
    </BentoCard>
  );
};
