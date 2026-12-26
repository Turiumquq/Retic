import React, { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { smoothPath } from '../../../shared/fundamentalsUtils.js';
import type {
  ChangeBasis,
  TimelineMetric,
  TimelinePeriod,
} from '../../../shared/fundamentalsTimeline.js';
import { BentoCard } from './BentoCard.js';
import { formatBarLabel, formatMetric, METRIC_INFO } from './metricViews.js';
import { useReducedMotion } from './useReducedMotion.js';

const BASIS_LABEL: Record<ChangeBasis, string> = { yearAgo: '同比', previous: '环比' };

/** Margins of a company with hardly any revenue run into the thousands; those stop at the edge. */
const MARGIN_LIMIT = 100;
/** Narrowest column that still fits a growth figure, and the row names beside the columns. */
const COLUMN_WIDTH = 60;
const NAMES_WIDTH = 40;
/** Changes at or past these sizes get the deepest tint: growth in %, margins in points. */
const FULL_TINT = { growth: 300, points: 20 };

const isShare = (metric: TimelineMetric) => metric === 'grossMargin' || metric === 'netMargin';

/** Tint of a growth cell on a fixed scale, so that a shade means the same for every company. */
function tintOf(size: number, metric: TimelineMetric): string {
  const share = size / (isShare(metric) ? FULL_TINT.points : FULL_TINT.growth);
  // 「扭亏」 and 「转亏」 carry no size and count as the largest.
  return `${Math.round(9 + 38 * Math.min(1, Number.isNaN(share) ? 1 : share) ** 0.7)}%`;
}

/** Vertical position in percent from the top. Amounts start at zero, margins near their lowest. */
function scaleOf(values: number[], metric: TimelineMetric) {
  const limit = isShare(metric) ? MARGIN_LIMIT : Infinity;
  const clamp = (v: number) => Math.max(-limit, Math.min(limit, v));
  const shown = values.map(clamp);
  const lowest = Math.min(...shown);
  const top = Math.max(isShare(metric) ? -limit : 0, ...shown);
  const bottom =
    isShare(metric) && lowest > 0 ? Math.max(0, lowest - (top - lowest) * 0.8) : Math.min(0, lowest);
  const range = top - bottom || 1;
  return {
    hasLoss: bottom < 0,
    isOff: (v: number) => Math.abs(v) > limit,
    toY: (v: number) => ((top - clamp(v)) / range) * 100,
    baseY: ((top - Math.max(0, bottom)) / range) * 100,
  };
}

interface MetricStageProps {
  metric: TimelineMetric;
  timeline: TimelinePeriod[];
  currency: string;
  unitMode: 'cn' | 'intl';
  /** Growth rows below the chart. */
  bases: ChangeBasis[];
  fastFade: boolean;
}

/** One metric over time in its own colour, forecasts hollow, with its growth as a heat strip. */
export const MetricStage: React.FC<MetricStageProps> = ({
  metric,
  timeline,
  currency,
  unitMode,
  bases,
  fastFade,
}) => {
  const reduced = useReducedMotion();
  const gradientId = `stage-${useId().replace(/:/g, '')}`;
  const [hovered, setHovered] = useState<string | null>(null);
  const chartRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(Infinity);
  useLayoutEffect(() => {
    const body = chartRef.current?.parentElement;
    if (!body) return;
    const update = () => setWidth(body.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(body);
    return () => observer.disconnect();
  }, []);

  const columns = Math.max(4, Math.floor((width - NAMES_WIDTH) / COLUMN_WIDTH));
  // From the first period with a figure; later gaps (quarters without a dividend) stay.
  const periods = useMemo(() => {
    const has = (p: TimelinePeriod) => p.values[metric] !== undefined;
    return timeline
      .slice(timeline.findIndex(has))
      .filter((p) => !p.forecast || has(p))
      .slice(-columns);
  }, [timeline, metric, columns]);
  const { hasLoss, isOff, toY, baseY } = useMemo(
    () => scaleOf(periods.flatMap((p) => p.values[metric] ?? []), metric),
    [periods, metric],
  );

  const { label, color } = METRIC_INFO[metric];
  const active =
    periods.find((p) => p.reportDate === hovered) ?? periods.filter((p) => !p.forecast).at(-1);
  const isCurve = isShare(metric) || metric === 'eps';
  const rows = bases.filter((basis) => periods.some((p) => p.changes[basis][metric]));
  const points = periods.flatMap((p, i) => {
    const value = p.values[metric];
    return value === undefined
      ? []
      : [{ x: i + 0.5, y: toY(value), value, forecast: Boolean(p.forecast) }];
  });
  const reported = points.filter((p) => !p.forecast);
  const expected = points.filter((p) => p.forecast);
  const last = reported.at(-1);
  const line = smoothPath(reported);
  // Under a dip or a loss, where the line leaves room; above the point otherwise.
  const labelBelow = (i: number, value: number) => {
    if (!isCurve || isOff(value)) return value < 0;
    const around = [periods[i - 1], periods[i + 1]].flatMap((p) => p?.values[metric] ?? []);
    return (value < 0 || around.length === 2) && around.every((v) => toY(value) - toY(v) > 6);
  };

  return (
    <BentoCard
      hero
      tint={color}
      title={label}
      className="fund-stage"
      staggerIndex={2}
      fastFade={fastFade}
      headerRight={
        hovered &&
        active && (
          <span className="fund-stage-readout mono">
            {active.label} {active.forecast}
            <b>{formatMetric(metric, active.values[metric], currency, unitMode)}</b>
          </span>
        )
      }
    >
      <div
        key={`${metric}-${periods[0]?.reportDate}`}
        ref={chartRef}
        className={`fund-stage-chart ${hasLoss ? 'has-loss' : ''} ${hovered ? 'reading' : ''} ${reduced || fastFade ? '' : 'animate'}`}
        style={
          {
            color,
            '--names': `${NAMES_WIDTH}px`,
            '--columns': periods.length,
            '--rows': rows.length + 1,
          } as React.CSSProperties
        }
        onMouseLeave={() => setHovered(null)}
      >
        {periods.map((p, i) => (
          <div
            key={`band-${p.reportDate}`}
            className={`fund-stage-band ${p === active ? 'active' : ''}`}
            style={{ gridRow: '1 / -1', gridColumn: i + 2 }}
            onMouseEnter={() => setHovered(p.reportDate)}
          />
        ))}

        <div className="fund-stage-plot" aria-hidden="true">
          <i className="fund-stage-zero" style={{ top: `${baseY}%` }} />
          {isCurve && last && (
            <svg viewBox={`0 0 ${periods.length} 100`} preserveAspectRatio="none">
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="100" gradientUnits="userSpaceOnUse">
                  <stop offset="0" stopColor="currentColor" stopOpacity={hasLoss ? 0.28 : 0.38} />
                  <stop offset="1" stopColor="currentColor" stopOpacity={hasLoss ? 0.28 : 0.02} />
                </linearGradient>
              </defs>
              <path
                className="fund-stage-area"
                fill={`url(#${gradientId})`}
                d={`${line} L ${last.x} ${baseY} L ${reported[0].x} ${baseY} Z`}
              />
              <path className="fund-stage-line" d={line} />
              {expected.length > 0 && (
                <path className="fund-stage-line forecast" d={smoothPath([last, ...expected])} />
              )}
            </svg>
          )}
        </div>

        {periods.map((p, i) => {
          const value = p.values[metric];
          if (value === undefined) return null;
          const y = toY(value);
          const forecast = p.forecast ? 'forecast' : '';
          const emphasis = p === active ? 'active' : '';
          return (
            <div
              key={`lane-${p.reportDate}`}
              className={`fund-stage-lane ${emphasis}`}
              style={{ gridRow: 1, gridColumn: i + 2, '--delay': `${i * 22}ms` } as React.CSSProperties}
            >
              {!isCurve && (
                <i
                  className={`fund-stage-bar ${forecast} ${value < 0 ? 'loss' : ''}`}
                  style={{ top: `${Math.min(y, baseY)}%`, height: `${Math.abs(y - baseY)}%` }}
                />
              )}
              {isCurve && !isOff(value) && (
                <i className={`fund-stage-dot ${forecast}`} style={{ top: `${y}%` }} />
              )}
              <span
                className={`fund-stage-value mono ${labelBelow(i, value) ? 'below' : ''}`}
                style={{ top: `${y}%` }}
              >
                {formatBarLabel(metric, value, unitMode)}
              </span>
            </div>
          );
        })}

        {periods.map((p, i) => (
          <span
            key={`label-${p.reportDate}`}
            className={`fund-stage-period mono ${p === active ? 'active' : ''}`}
            style={{ gridRow: 2, gridColumn: i + 2 }}
          >
            {p.label}
            {p.forecast && 'E'}
          </span>
        ))}

        {rows.map((basis, row) => (
          <React.Fragment key={basis}>
            <span className="fund-stage-row-name" style={{ gridRow: row + 3, gridColumn: 1 }}>
              {BASIS_LABEL[basis]}
            </span>
            {periods.map((p, i) => {
              const change = p.changes[basis][metric];
              if (!change) return null;
              const size = parseFloat(change.text.replace(/^\D+/, ''));
              return (
                <span
                  key={p.reportDate}
                  className={`fund-stage-growth mono ${size === 0 ? '' : change.up ? 'up' : 'down'}`}
                  style={
                    {
                      gridRow: row + 3,
                      gridColumn: i + 2,
                      '--tint': tintOf(size, metric),
                    } as React.CSSProperties
                  }
                >
                  {change.text.replace('亏损', '')}
                </span>
              );
            })}
          </React.Fragment>
        ))}
      </div>
    </BentoCard>
  );
};
