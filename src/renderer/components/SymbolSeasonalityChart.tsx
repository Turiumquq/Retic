import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { SeasonalityPoint, SeasonalityYearSeries } from '../../shared/symbolAnalytics';

const YEAR_PALETTE = ['#2962ff', '#00b876', '#f59e0b'] as const;
const QUARTER_TICKS = [
  { x: 0, label: '1月' },
  { x: 0.25, label: '4月' },
  { x: 0.5, label: '7月' },
  { x: 0.75, label: '10月' },
] as const;

const CHART_HEIGHT = 132;
const PAD_TOP = 10;
const PAD_BOTTOM = 20;
const PAD_LEFT = 2;
const PAD_RIGHT = 40;

function formatSignedPct(v: number, digits = 1): string {
  const sign = v > 0 ? '+' : '';
  return `${sign}${v.toFixed(digits)}%`;
}

function formatAxisPct(v: number): string {
  if (Math.abs(v) < 0.05) return '0%';
  const abs = Math.abs(v);
  const sign = v > 0 ? '+' : '-';
  if (abs >= 100) return `${sign}${Math.round(abs)}%`;
  if (abs >= 10) return `${sign}${abs.toFixed(0)}%`;
  return `${sign}${abs.toFixed(1)}%`;
}

function findNearestPoint(
  points: SeasonalityPoint[],
  targetX: number,
): SeasonalityPoint | null {
  if (points.length === 0) return null;
  const last = points[points.length - 1];
  // Don't snap an incomplete current-year line to dates far in the future.
  if (targetX > last.x + 0.035) return null;

  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].x < targetX) lo = mid + 1;
    else hi = mid;
  }
  const cand = points[lo];
  const prev = lo > 0 ? points[lo - 1] : null;
  if (!prev) return cand;
  return Math.abs(prev.x - targetX) <= Math.abs(cand.x - targetX) ? prev : cand;
}

function xToApproxDateLabel(x: number): string {
  const dayOfYear = Math.round(Math.max(0, Math.min(1, x)) * 364);
  const d = new Date(Date.UTC(2025, 0, 1 + dayOfYear));
  const m = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  return `${m}月${day}日`;
}

interface SymbolSeasonalityChartProps {
  series: SeasonalityYearSeries[];
}

export const SymbolSeasonalityChart: React.FC<SymbolSeasonalityChartProps> = ({ series }) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(280);
  const [hiddenYears, setHiddenYears] = useState<Record<number, boolean>>({});
  const [hoverX, setHoverX] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 40) setWidth(w);
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const coloredSeries = useMemo(
    () =>
      series.map((s, idx) => ({
        ...s,
        color: YEAR_PALETTE[idx % YEAR_PALETTE.length],
        strokeWidth: s.isCurrent ? 2.1 : idx === 1 ? 1.35 : 1.2,
      })),
    [series],
  );

  const visibleSeries = useMemo(
    () => coloredSeries.filter((s) => !hiddenYears[s.year]),
    [coloredSeries, hiddenYears],
  );

  const toggleYear = (year: number) => {
    setHiddenYears((prev) => {
      const next = { ...prev, [year]: !prev[year] };
      // Prevent hiding every single series at once
      const remaining = coloredSeries.filter((s) => !next[s.year]).length;
      if (remaining === 0) return prev;
      return next;
    });
  };

  const plotW = Math.max(60, width - PAD_LEFT - PAD_RIGHT);
  const plotH = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

  const { minY, maxY } = useMemo(() => {
    let lo = 0;
    let hi = 0;
    for (const s of visibleSeries) {
      for (const pt of s.points) {
        if (pt.pct < lo) lo = pt.pct;
        if (pt.pct > hi) hi = pt.pct;
      }
    }
    const rawSpan = Math.max(hi - lo, 4);
    const pad = rawSpan * 0.1;
    return { minY: lo - pad, maxY: hi + pad };
  }, [visibleSeries]);

  const mapX = (x: number) => PAD_LEFT + x * plotW;
  const mapY = (pct: number) => {
    const span = maxY - minY || 1;
    return PAD_TOP + ((maxY - pct) / span) * plotH;
  };

  const zeroY = mapY(0);

  // Build SVG polyline path strings (oldest year first so current year sits on top)
  const paths = useMemo(
    () =>
      [...visibleSeries].reverse().map((s) => {
        const d = s.points
          .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${mapX(pt.x).toFixed(1)},${mapY(pt.pct).toFixed(1)}`)
          .join('');
        const last = s.points[s.points.length - 1];
        return {
          ...s,
          d,
          endX: mapX(last.x),
          endY: mapY(last.pct),
        };
      }),
    [visibleSeries, plotW, plotH, minY, maxY],
  );

  // Hover readout
  const hoverItems = useMemo(() => {
    if (hoverX === null) return null;
    const rows = visibleSeries
      .map((s) => {
        const pt = findNearestPoint(s.points, hoverX);
        if (!pt) return null;
        return {
          year: s.year,
          color: s.color,
          isCurrent: s.isCurrent,
          pt,
          cx: mapX(pt.x),
          cy: mapY(pt.pct),
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);
    if (rows.length === 0) return null;
    const refPt = rows[0].pt;
    const dateLabel =
      Math.abs(refPt.x - hoverX) < 0.025
        ? `${refPt.month}月${refPt.day}日`
        : xToApproxDateLabel(hoverX);
    return {
      lineX: mapX(hoverX),
      dateLabel,
      rows,
    };
  }, [hoverX, visibleSeries, plotW, plotH, minY, maxY]);

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = e.clientX - rect.left - PAD_LEFT;
    const norm = Math.max(0, Math.min(1, relX / plotW));
    setHoverX(norm);
  };

  const showTopTick = zeroY - PAD_TOP > 16;
  const showBottomTick = PAD_TOP + plotH - zeroY > 16;

  return (
    <div className="sd-seasonality-block">
      <div className="sd-section-head">
        <span className="sd-section-title">季节性</span>
        <div className="sd-season-legend">
          {coloredSeries.map((s) => {
            const hidden = Boolean(hiddenYears[s.year]);
            return (
              <button
                key={s.year}
                type="button"
                className={`sd-season-pill ${hidden ? 'muted' : ''}`}
                onClick={() => toggleYear(s.year)}
              >
                <span className="sd-season-dot" style={{ background: s.color }} />
                <span className="mono">{s.year}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="sd-season-chart-wrap" ref={wrapRef}>
        <svg
          width={width}
          height={CHART_HEIGHT}
          className="sd-season-svg"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverX(null)}
        >
          {/* Vertical dashed quarter guides */}
          {QUARTER_TICKS.slice(1).map((q) => {
            const gx = mapX(q.x);
            return (
              <line
                key={q.label}
                x1={gx}
                x2={gx}
                y1={PAD_TOP}
                y2={PAD_TOP + plotH}
                className="sd-season-grid"
              />
            );
          })}

          {/* 0% horizontal baseline */}
          <line
            x1={PAD_LEFT}
            x2={PAD_LEFT + plotW}
            y1={zeroY}
            y2={zeroY}
            className="sd-season-zero"
          />

          {/* Multi-year curves */}
          {paths.map((s) => (
            <g key={s.year}>
              <path
                d={s.d}
                fill="none"
                stroke={s.color}
                strokeWidth={s.strokeWidth}
                strokeLinejoin="round"
                strokeLinecap="round"
                opacity={s.isCurrent ? 1 : 0.85}
              />
              {s.isCurrent && !hoverItems && (
                <circle
                  cx={s.endX}
                  cy={s.endY}
                  r={3}
                  fill={s.color}
                  className="sd-season-end-dot"
                />
              )}
            </g>
          ))}

          {/* Interactive hover crosshair & dots */}
          {hoverItems && (
            <g>
              <line
                x1={hoverItems.lineX}
                x2={hoverItems.lineX}
                y1={PAD_TOP}
                y2={PAD_TOP + plotH}
                className="sd-season-crosshair"
              />
              {hoverItems.rows.map((r) => (
                <circle
                  key={r.year}
                  cx={r.cx}
                  cy={r.cy}
                  r={r.isCurrent ? 3.5 : 2.8}
                  fill={r.color}
                  className="sd-season-end-dot"
                />
              ))}
            </g>
          )}

          {/* Right Y-axis % scale labels */}
          {showTopTick && (
            <text
              x={width - 2}
              y={PAD_TOP + 4}
              textAnchor="end"
              className="sd-season-axis-text mono"
            >
              {formatAxisPct(maxY)}
            </text>
          )}
          <text
            x={width - 2}
            y={zeroY + 3.5}
            textAnchor="end"
            className="sd-season-axis-text mono"
          >
            0%
          </text>
          {showBottomTick && (
            <text
              x={width - 2}
              y={PAD_TOP + plotH + 3}
              textAnchor="end"
              className="sd-season-axis-text mono"
            >
              {formatAxisPct(minY)}
            </text>
          )}

          {/* Bottom quarter labels */}
          {QUARTER_TICKS.map((q, idx) => (
            <text
              key={q.label}
              x={mapX(q.x)}
              y={CHART_HEIGHT - 4}
              textAnchor={idx === 0 ? 'start' : 'middle'}
              className="sd-season-axis-text"
            >
              {q.label}
            </text>
          ))}
        </svg>

        {hoverItems && (
          <div
            className="sd-season-tooltip"
            style={
              hoverItems.lineX > plotW * 0.52
                ? { left: Math.max(4, hoverItems.lineX - 140) }
                : { left: Math.min(Math.max(4, width - 138), hoverItems.lineX + 10) }
            }
          >
            <div className="sd-season-tip-date">{hoverItems.dateLabel}</div>
            {hoverItems.rows.map((r) => (
              <div key={r.year} className="sd-season-tip-row">
                <span className="sd-season-tip-year">
                  <span className="sd-season-dot" style={{ background: r.color }} />
                  <span className="mono">{r.year}</span>
                </span>
                <span className="mono sd-season-tip-val">{formatSignedPct(r.pt.pct, 2)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
