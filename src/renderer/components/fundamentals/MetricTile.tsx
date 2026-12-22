import React from 'react';
import { ArrowDownRight, ArrowUpRight, Maximize2 } from 'lucide-react';
import { formatSignedPercent } from '../../../shared/fundamentalsUtils.js';
import { AnimatedNumber } from './AnimatedNumber.js';
import { BentoCard, type BentoAccentTone } from './BentoCard.js';
import { Sparkline } from './Sparkline.js';
import { useReducedMotion } from './useReducedMotion.js';

export interface MetricForecastPoint {
  value: number;
  displayValue: string;
  label?: string;
  tag?: string;
}

interface MetricTileProps {
  title: string;
  value: number | undefined;
  formatValue: (n: number) => string;
  yoy?: number;
  yoyLabel?: string;
  sparkValues?: number[];
  forecastPoint?: MetricForecastPoint;
  periodTag?: string;
  accentTone?: BentoAccentTone;
  staggerIndex?: number;
  fastFade?: boolean;
  refreshEpoch?: number;
  onClick?: () => void;
  /** Shown instead of the number when value is missing, e.g. 「未分红」. */
  emptyText?: string;
}

export const MetricTile: React.FC<MetricTileProps> = ({
  title,
  value,
  formatValue,
  yoy,
  yoyLabel = '同比',
  sparkValues = [],
  forecastPoint,
  periodTag,
  accentTone = 'blue',
  staggerIndex = 0,
  fastFade = false,
  refreshEpoch = 0,
  onClick,
  emptyText,
}) => {
  const reduced = useReducedMotion();

  const hasYoY = typeof yoy === 'number' && Number.isFinite(yoy);
  const yoyUp = hasYoY && yoy! > 0;
  const yoyDown = hasYoY && yoy! < 0;
  const yoyColor = !hasYoY
    ? 'var(--text-muted)'
    : yoyUp
      ? 'var(--up-color)'
      : yoyDown
        ? 'var(--down-color)'
        : 'var(--text-secondary)';

  const animateSpark = !reduced && !fastFade;

  return (
    <BentoCard
      title={title}
      periodTag={periodTag}
      accentTone={accentTone}
      staggerIndex={staggerIndex}
      fastFade={fastFade}
      clickable={Boolean(onClick)}
      onClick={onClick}
      headerRight={
        onClick ? (
          <span
            className="fund-metric-expand-hint"
            aria-hidden="true"
          >
            <Maximize2 size={10.5} />
          </span>
        ) : undefined
      }
      className={`fund-metric-full ${onClick ? 'fund-metric-clickable' : ''}`}
    >
      <div className="fund-metric-inner">
        <div className="fund-metric-main">
          <div className="fund-metric-value">
            <AnimatedNumber
              value={value}
              format={formatValue}
              skipAnimation={fastFade}
              refreshEpoch={refreshEpoch}
              placeholder={emptyText}
            />
          </div>
          {hasYoY && (
            <div
              className={`fund-metric-yoy mono ${animateSpark ? 'animate-yoy' : ''}`}
              style={{ color: yoyColor }}
            >
              {yoyUp ? (
                <ArrowUpRight size={12} className="fund-yoy-arrow" />
              ) : yoyDown ? (
                <ArrowDownRight size={12} className="fund-yoy-arrow" />
              ) : null}
              <span>
                {yoyLabel} {formatSignedPercent(yoy, 1)}
              </span>
            </div>
          )}
          {forecastPoint && (
            <div
              className="fund-metric-forecast-pill mono"
              data-tip={
                forecastPoint.tag
                  ? `${forecastPoint.tag}：${forecastPoint.displayValue}`
                  : undefined
              }
            >
              <span>{forecastPoint.label ?? '预测'}</span>
              <strong>{forecastPoint.displayValue}</strong>
            </div>
          )}
        </div>

        <Sparkline
          values={sparkValues}
          forecast={forecastPoint?.value}
          tone={accentTone}
          animate={animateSpark}
        />
      </div>
    </BentoCard>
  );
};
