import React, { useId } from 'react';
import { ArrowDownRight, ArrowUpRight, Maximize2 } from 'lucide-react';
import { formatSignedPercent } from '../../../shared/fundamentalsUtils.js';
import { AnimatedNumber } from './AnimatedNumber.js';
import { BentoCard, type BentoAccentTone } from './BentoCard.js';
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
  compact?: boolean;
  staggerIndex?: number;
  fastFade?: boolean;
  refreshEpoch?: number;
  onClick?: () => void;
  /** Shown instead of the number when value is missing, e.g. 「未分红」. */
  emptyText?: string;
}

function resolveSparkColor(accentTone: BentoAccentTone, latestVal: number): string {
  if (latestVal < 0) return 'var(--down-color)';
  switch (accentTone) {
    case 'up':
      return 'var(--up-color)';
    case 'down':
      return 'var(--down-color)';
    case 'amber':
      return 'var(--amber)';
    case 'blue':
    case 'neutral':
    default:
      return 'var(--market-blue)';
  }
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
  compact = false,
  staggerIndex = 0,
  fastFade = false,
  refreshEpoch = 0,
  onClick,
  emptyText,
}) => {
  const uid = useId().replace(/:/g, '');
  const gradId = `spark-grad-${uid}`;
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

  const recentSpark = sparkValues.slice(-8).filter((v) => Number.isFinite(v));
  const forecastVal =
    forecastPoint && Number.isFinite(forecastPoint.value)
      ? forecastPoint.value
      : undefined;
  const animateSpark = !reduced && !fastFade;

  let linePath = '';
  let areaPath = '';
  let lastX = 120;
  let lastY = 14;
  let forecastX: number | null = null;
  let forecastY: number | null = null;
  let strokeColor = 'var(--market-blue)';

  if (recentSpark.length > 0) {
    const scaleValues =
      forecastVal !== undefined ? [...recentSpark, forecastVal] : recentSpark;
    const min = Math.min(...scaleValues);
    const max = Math.max(...scaleValues);
    const range = max - min;
    const actualLen = recentSpark.length;
    const totalLen = actualLen + (forecastVal !== undefined ? 1 : 0);
    strokeColor = resolveSparkColor(accentTone, recentSpark[actualLen - 1]);

    const toY = (v: number) => (range < 1e-9 ? 14 : 24 - ((v - min) / range) * 20);

    const pts = recentSpark.map((v, i) => {
      const x = totalLen === 1 ? 120 : (i / (totalLen - 1)) * 120;
      return { x, y: toY(v) };
    });

    if (actualLen === 1) {
      const endX = forecastVal !== undefined ? pts[0].x : 120;
      linePath = `M 0 ${pts[0].y.toFixed(2)} L ${endX.toFixed(2)} ${pts[0].y.toFixed(2)}`;
      areaPath = `M 0 ${pts[0].y.toFixed(2)} L ${endX.toFixed(2)} ${pts[0].y.toFixed(2)} L ${endX.toFixed(2)} 28 L 0 28 Z`;
      lastX = endX;
      lastY = pts[0].y;
    } else {
      linePath = pts
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
        .join(' ');
      areaPath = `${linePath} L ${pts[actualLen - 1].x.toFixed(2)} 28 L ${pts[0].x.toFixed(2)} 28 Z`;
      lastX = pts[actualLen - 1].x;
      lastY = pts[actualLen - 1].y;
    }

    if (forecastVal !== undefined) {
      forecastX = 120;
      forecastY = toY(forecastVal);
    }
  }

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
      className={`${compact ? 'fund-metric-compact' : 'fund-metric-full'} ${onClick ? 'fund-metric-clickable' : ''}`}
    >
      <div className="fund-metric-inner">
        <div className="fund-metric-main">
          <div className={`fund-metric-value ${compact ? 'compact' : ''}`}>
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

        {recentSpark.length > 0 && (
          <div
            className={`fund-spark-line-wrap ${compact ? 'compact' : ''}`}
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 120 28"
              preserveAspectRatio="none"
              className="fund-spark-svg"
            >
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={strokeColor} stopOpacity={0.22} />
                  <stop offset="100%" stopColor={strokeColor} stopOpacity={0} />
                </linearGradient>
              </defs>
              <path
                d={areaPath}
                fill={`url(#${gradId})`}
                className={`fund-spark-area ${animateSpark ? 'animate' : ''}`}
              />
              <path
                d={linePath}
                fill="none"
                stroke={strokeColor}
                strokeWidth={1.75}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                pathLength={1}
                className={`fund-spark-path ${animateSpark ? 'animate' : ''}`}
              />
              {forecastX !== null && forecastY !== null && (
                <line
                  x1={lastX}
                  y1={lastY}
                  x2={forecastX}
                  y2={forecastY}
                  stroke="var(--amber)"
                  strokeWidth={1.6}
                  strokeDasharray="3 2.5"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              )}
            </svg>
            <span
              className={`fund-spark-dot ${animateSpark ? 'animate' : ''}`}
              style={{
                left: `${(lastX / 120) * 100}%`,
                top: `${(lastY / 28) * 100}%`,
                backgroundColor: strokeColor,
              }}
            />
            {forecastX !== null && forecastY !== null && (
              <span
                className={`fund-spark-dot fund-spark-dot-forecast ${animateSpark ? 'animate' : ''}`}
                style={{
                  left: `${(forecastX / 120) * 100}%`,
                  top: `${(forecastY / 28) * 100}%`,
                }}
              />
            )}
          </div>
        )}
      </div>
    </BentoCard>
  );
};
