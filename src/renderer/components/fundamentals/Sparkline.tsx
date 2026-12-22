import React, { useId } from 'react';
import type { BentoAccentTone } from './BentoCard.js';

const TONE_COLORS: Record<BentoAccentTone, string> = {
  up: 'var(--up-color)',
  down: 'var(--down-color)',
  amber: 'var(--amber)',
  blue: 'var(--market-blue)',
  neutral: 'var(--market-blue)',
};

interface SparklineProps {
  values: number[];
  /** Next period's forecast, drawn as a dashed amber step to a hollow dot. */
  forecast?: number;
  tone?: BentoAccentTone;
  animate?: boolean;
}

/** The last eight values as a filled line; losses turn it to the down colour. */
export const Sparkline: React.FC<SparklineProps> = ({
  values,
  forecast,
  tone = 'blue',
  animate = false,
}) => {
  const gradId = `spark-grad-${useId().replace(/:/g, '')}`;
  const recent = values.slice(-8).filter((v) => Number.isFinite(v));
  if (recent.length === 0) return null;

  const forecastVal = Number.isFinite(forecast) ? forecast : undefined;
  const scaleValues = forecastVal !== undefined ? [...recent, forecastVal] : recent;
  const min = Math.min(...scaleValues);
  const range = Math.max(...scaleValues) - min;
  const latest = recent[recent.length - 1];
  const color = latest < 0 ? 'var(--down-color)' : TONE_COLORS[tone];

  const toY = (v: number) => (range < 1e-9 ? 14 : 24 - ((v - min) / range) * 20);
  const pts = recent.map((v, i) => ({
    x: scaleValues.length === 1 ? 120 : (i / (scaleValues.length - 1)) * 120,
    y: toY(v),
  }));
  // A single value still gets a flat line up to its dot.
  if (pts.length === 1) pts.unshift({ x: 0, y: pts[0].y });
  const last = pts[pts.length - 1];

  const linePath = pts
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
    .join(' ');
  const areaPath = `${linePath} L ${last.x.toFixed(2)} 28 L ${pts[0].x.toFixed(2)} 28 Z`;
  const animateClass = animate ? 'animate' : '';

  return (
    <div className="fund-spark-line-wrap" aria-hidden="true">
      <svg viewBox="0 0 120 28" preserveAspectRatio="none" className="fund-spark-svg">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.22} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <path d={areaPath} fill={`url(#${gradId})`} className={`fund-spark-area ${animateClass}`} />
        <path
          d={linePath}
          fill="none"
          stroke={color}
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          pathLength={1}
          className={`fund-spark-path ${animateClass}`}
        />
        {forecastVal !== undefined && (
          <line
            x1={last.x}
            y1={last.y}
            x2={120}
            y2={toY(forecastVal)}
            stroke="var(--amber)"
            strokeWidth={1.6}
            strokeDasharray="3 2.5"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      <span
        className={`fund-spark-dot ${animateClass}`}
        style={{
          left: `${(last.x / 120) * 100}%`,
          top: `${(last.y / 28) * 100}%`,
          backgroundColor: color,
        }}
      />
      {forecastVal !== undefined && (
        <span
          className={`fund-spark-dot fund-spark-dot-forecast ${animateClass}`}
          style={{ left: '100%', top: `${(toY(forecastVal) / 28) * 100}%` }}
        />
      )}
    </div>
  );
};
