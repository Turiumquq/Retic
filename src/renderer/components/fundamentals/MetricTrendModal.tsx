import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDownRight, ArrowUpRight, X } from 'lucide-react';
import type { CompanyFundamentals, EarningsForecastPeriod, Instrument } from '../../../shared/types.js';
import {
  buildSmoothLinePath,
  estimateSvgTextWidth,
  formatCompactPeriodLabel,
  formatMoney,
  formatSignedPercent,
  niceTightAxis,
  selectNonOverlappingTickIndices,
  selectNonOverlappingValueLabels,
  type LabelBox,
} from '../../../shared/fundamentalsUtils.js';
import { resolveInstrumentLabel } from '../../../shared/tabUtils.js';
import { useAppStore } from '../../store/useAppStore.js';
import { useBackdropDismiss } from '../../utils/useDismiss.js';
import { SymbolIcon } from '../SymbolIcon.js';
import { AnimatedNumber } from './AnimatedNumber.js';
import type { BentoAccentTone } from './BentoCard.js';
import { SegmentedControl } from './SegmentedControl.js';
import { useReducedMotion } from './useReducedMotion.js';

export type KpiMetricKey =
  | 'revenue'
  | 'netProfit'
  | 'grossMargin'
  | 'netMargin'
  | 'eps'
  | 'dividend';

type TrendRange = 'q8' | 'q12' | 'annual';

interface TrendPoint {
  label: string;
  fullLabel: string;
  value: number;
  yoy?: number;
  qoqPct?: number;
  qoqDiff?: number;
  isForecast: boolean;
  low?: number;
  high?: number;
  sourceTag?: string;
  analystCount?: number;
  revisionsUp?: number;
  revisionsDown?: number;
  predictType?: string;
}

interface MetricConfig {
  key: KpiMetricKey;
  label: string;
  color: string;
  accentTone: BentoAccentTone;
  isDiffChange?: boolean;
  supportsForecast: boolean;
}

const METRIC_CONFIGS: MetricConfig[] = [
  {
    key: 'revenue',
    label: '单季营收',
    color: 'var(--market-blue)',
    accentTone: 'blue',
    supportsForecast: true,
  },
  {
    key: 'netProfit',
    label: '单季净利',
    color: 'var(--up-color)',
    accentTone: 'up',
    supportsForecast: true,
  },
  {
    key: 'grossMargin',
    label: '毛利率',
    color: 'var(--amber)',
    accentTone: 'amber',
    isDiffChange: true,
    supportsForecast: false,
  },
  {
    key: 'netMargin',
    label: '净利率',
    color: 'var(--text-primary)',
    accentTone: 'neutral',
    isDiffChange: true,
    supportsForecast: false,
  },
  {
    key: 'eps',
    label: '每股收益 EPS',
    color: 'var(--market-blue)',
    accentTone: 'blue',
    supportsForecast: true,
  },
  {
    key: 'dividend',
    label: '每股分红',
    color: 'var(--amber)',
    accentTone: 'amber',
    supportsForecast: false,
  },
];

interface MetricTrendModalProps {
  open: boolean;
  initialMetric: KpiMetricKey;
  instrument: Instrument;
  fundamentals: CompanyFundamentals;
  unitMode: 'cn' | 'intl';
  onClose: () => void;
}

export const MetricTrendModal: React.FC<MetricTrendModalProps> = ({
  open,
  initialMetric,
  instrument,
  fundamentals,
  unitMode,
  onClose,
}) => {
  const backdropDismiss = useBackdropDismiss();
  const watchlistLabelMode = useAppStore((s) => s.uiState.watchlistLabelMode ?? 'smart');
  const companyChipLabel = resolveInstrumentLabel(instrument, watchlistLabelMode);
  const reduced = useReducedMotion();
  const uid = useId().replace(/:/g, '');
  const gradId = `trend-area-${uid}`;
  const glowId = `trend-glow-${uid}`;
  const chartHostRef = useRef<HTMLDivElement | null>(null);

  const [range, setRange] = useState<TrendRange>('q8');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [openNonce, setOpenNonce] = useState(0);
  const [size, setSize] = useState({ w: 660, h: 264 });

  const metric = initialMetric;
  const activeCfg = METRIC_CONFIGS.find((c) => c.key === metric) ?? METRIC_CONFIGS[0];

  useEffect(() => {
    if (open) {
      setHoverIdx(null);
      setRange('q8');
      setOpenNonce((n) => n + 1);
    }
  }, [open, initialMetric]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  useLayoutEffect(() => {
    if (!open) return;
    const el = chartHostRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const nextW = Math.floor(el.clientWidth);
      const nextH = Math.floor(el.clientHeight);
      if (nextW > 120 && nextH > 80) {
        setSize((prev) =>
          prev.w === nextW && prev.h === nextH ? prev : { w: nextW, h: nextH },
        );
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, metric, range]);

  const handleHeroMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    el.style.setProperty('--my', `${e.clientY - rect.top}px`);
  }, []);

  const formatMetricValue = (v: number): string => {
    switch (metric) {
      case 'revenue':
      case 'netProfit':
        return formatMoney(v, fundamentals.currency, unitMode);
      case 'grossMargin':
      case 'netMargin':
        return `${v.toFixed(1)}%`;
      case 'eps':
        return `${v.toFixed(2)} ${fundamentals.currency}`;
      case 'dividend': {
        const digits =
          Math.abs(v) > 0 && Math.abs(v) < 0.01 ? 4 : Math.abs(v) >= 1 ? 2 : 3;
        return `${v.toFixed(digits)} ${fundamentals.currency}`;
      }
    }
  };

  const points = useMemo<TrendPoint[]>(() => {
    const out: TrendPoint[] = [];

    if (metric === 'dividend') {
      const sortedDivs = [...fundamentals.dividends]
        .filter(
          (d) =>
            typeof d.perShare === 'number' &&
            Number.isFinite(d.perShare) &&
            d.exDate,
        )
        .sort((a, b) => a.exDate.localeCompare(b.exDate))
        .slice(-16);

      for (let i = 0; i < sortedDivs.length; i++) {
        const d = sortedDivs[i];
        const val = d.perShare!;
        const prev = i > 0 ? sortedDivs[i - 1].perShare : undefined;
        out.push({
          label: d.exDate.slice(2, 7),
          fullLabel: `${d.exDate}${d.period ? ` (${d.period})` : ''}`,
          value: val,
          qoqPct:
            typeof prev === 'number' && prev !== 0
              ? ((val - prev) / Math.abs(prev)) * 100
              : undefined,
          isForecast: false,
        });
      }
      return out;
    }

    const baseList =
      range === 'annual' && (fundamentals.annualPeriods?.length ?? 0) > 0
        ? fundamentals.annualPeriods!
        : fundamentals.periods;
    const limit = range === 'q8' ? 8 : 12;
    const sliced = baseList.slice(-limit);

    const extractVal = (p: (typeof sliced)[number]): number | undefined => {
      switch (metric) {
        case 'revenue':
          return p.revenue;
        case 'netProfit':
          return p.netProfit;
        case 'grossMargin':
          return p.grossMargin;
        case 'netMargin':
          return p.netMargin;
        case 'eps':
          return p.eps;
      }
    };

    const validActuals = sliced.filter((p) => {
      const v = extractVal(p);
      return typeof v === 'number' && Number.isFinite(v);
    });

    for (let i = 0; i < validActuals.length; i++) {
      const p = validActuals[i];
      const val = extractVal(p)!;
      const prevVal = i > 0 ? extractVal(validActuals[i - 1]) : undefined;
      const yoy =
        metric === 'revenue'
          ? p.revenueYoY
          : metric === 'netProfit'
            ? p.netProfitYoY
            : undefined;

      out.push({
        label: formatCompactPeriodLabel(p),
        fullLabel: p.label,
        value: val,
        yoy,
        qoqPct:
          !activeCfg.isDiffChange && typeof prevVal === 'number' && prevVal !== 0
            ? ((val - prevVal) / Math.abs(prevVal)) * 100
            : undefined,
        qoqDiff:
          activeCfg.isDiffChange && typeof prevVal === 'number'
            ? val - prevVal
            : undefined,
        isForecast: false,
      });
    }

    const lastActualDate = validActuals[validActuals.length - 1]?.reportDate;
    const lastActualYm = lastActualDate ? lastActualDate.slice(0, 7) : undefined;
    const fcSource: EarningsForecastPeriod[] =
      range === 'annual'
        ? fundamentals.forecast?.annual ?? []
        : fundamentals.forecast?.quarterly ?? [];

    if (activeCfg.supportsForecast && fcSource.length > 0) {
      for (const fc of fcSource) {
        if (lastActualYm && fc.fiscalEnd && fc.fiscalEnd.slice(0, 7) <= lastActualYm) {
          continue;
        }
        const fcVal =
          metric === 'revenue'
            ? fc.revenue
            : metric === 'netProfit'
              ? fc.netProfit
              : fc.eps;
        if (typeof fcVal !== 'number' || !Number.isFinite(fcVal)) continue;

        const low =
          metric === 'revenue'
            ? fc.revenueLow
            : metric === 'netProfit'
              ? fc.netProfitLow
              : fc.epsLow;
        const high =
          metric === 'revenue'
            ? fc.revenueHigh
            : metric === 'netProfit'
              ? fc.netProfitHigh
              : fc.epsHigh;
        const yoy =
          metric === 'revenue'
            ? fc.revenueYoY
            : metric === 'netProfit'
              ? fc.netProfitYoY
              : undefined;

        const prevVal = out.length > 0 ? out[out.length - 1].value : undefined;
        out.push({
          label: fc.label,
          fullLabel: `${fc.label}${fc.fiscalEnd ? ` · ${fc.fiscalEnd}` : ''}`,
          value: fcVal,
          yoy,
          qoqPct:
            typeof prevVal === 'number' && prevVal !== 0
              ? ((fcVal - prevVal) / Math.abs(prevVal)) * 100
              : undefined,
          isForecast: true,
          low,
          high,
          sourceTag: fc.sourceTag,
          analystCount: fc.analystCount,
          revisionsUp: fc.revisionsUp,
          revisionsDown: fc.revisionsDown,
          predictType: fc.predictType,
        });
      }
    }

    return out;
  }, [metric, range, fundamentals, activeCfg.isDiffChange, activeCfg.supportsForecast]);

  const actualPoints = useMemo(() => points.filter((p) => !p.isForecast), [points]);
  const forecastPoints = useMemo(() => points.filter((p) => p.isForecast), [points]);

  const stats = useMemo(() => {
    if (actualPoints.length === 0) return null;
    let peak = actualPoints[0];
    let trough = actualPoints[0];
    let sum = 0;
    for (const p of actualPoints) {
      if (p.value > peak.value) peak = p;
      if (p.value < trough.value) trough = p;
      sum += p.value;
    }
    const first = actualPoints[0];
    const latest = actualPoints[actualPoints.length - 1];
    const spanChangePct =
      !activeCfg.isDiffChange && first.value !== 0
        ? ((latest.value - first.value) / Math.abs(first.value)) * 100
        : undefined;
    const spanChangeDiff = activeCfg.isDiffChange ? latest.value - first.value : undefined;
    return {
      first,
      latest,
      peak,
      trough,
      avgV: sum / actualPoints.length,
      spanChangePct,
      spanChangeDiff,
    };
  }, [actualPoints, activeCfg.isDiffChange]);

  if (!open) return null;

  // Axis bounds computed first so Y-axis padding & tick precision adapt to actual values
  const allValuesForScale: number[] = [];
  for (const pt of points) {
    allValuesForScale.push(pt.value);
    if (typeof pt.low === 'number' && Number.isFinite(pt.low)) allValuesForScale.push(pt.low);
    if (typeof pt.high === 'number' && Number.isFinite(pt.high)) allValuesForScale.push(pt.high);
  }
  const minVal = allValuesForScale.length > 0 ? Math.min(...allValuesForScale) : 0;
  const maxVal = allValuesForScale.length > 0 ? Math.max(...allValuesForScale) : 1;
  const axis = niceTightAxis(minVal, maxVal, 4);
  const axisStep =
    axis.ticks.length >= 2 ? Math.abs(axis.ticks[1] - axis.ticks[0]) : 1;

  const formatAxisTick = (v: number): string => {
    switch (metric) {
      case 'revenue':
      case 'netProfit':
        return v === 0 ? '0' : formatMoney(v, fundamentals.currency, unitMode);
      case 'grossMargin':
      case 'netMargin':
        return `${v.toFixed(1)}%`;
      case 'eps':
      case 'dividend':
        if (axisStep < 0.001) return v.toFixed(4);
        if (
          axisStep < 0.01 ||
          (metric === 'dividend' && Math.abs(v) > 0 && Math.abs(v) < 1)
        ) {
          return v.toFixed(3);
        }
        return Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2);
    }
  };

  // Chart geometry with dynamic left Y-tick gutter and horizontal endpoint inset
  const maxYTickW = Math.max(
    0,
    ...axis.ticks.map((t) => estimateSvgTextWidth(formatAxisTick(t), 10.5)),
  );
  const maxValLabelW = Math.max(
    0,
    ...points.map((pt) => estimateSvgTextWidth(formatAxisTick(pt.value), 10)),
  );
  const maxXLabelW = Math.max(
    0,
    ...points.map((pt) => estimateSvgTextWidth(pt.label, 10.5)),
  );

  const padL = Math.max(74, Math.ceil(maxYTickW) + 18);
  const padR = 16;
  const padT = 36;
  const padB = 34;
  const plotW = Math.max(120, size.w - padL - padR);
  const plotH = Math.max(80, size.h - padT - padB);
  const insetX =
    points.length <= 1
      ? 0
      : Math.min(
          Math.max(32, Math.ceil(Math.max(maxValLabelW, maxXLabelW) / 2) + 8),
          Math.floor(plotW * 0.18),
        );
  const innerPlotW = Math.max(40, plotW - insetX * 2);
  const span = axis.hi - axis.lo || 1;

  const toX = (i: number) =>
    points.length <= 1
      ? padL + plotW / 2
      : padL + insetX + (i / (points.length - 1)) * innerPlotW;
  const toY = (v: number) => padT + plotH - ((v - axis.lo) / span) * plotH;

  const coords = points.map((pt, i) => {
    const x = toX(i);
    const y = toY(pt.value);
    const lowY =
      typeof pt.low === 'number' && Number.isFinite(pt.low) ? toY(pt.low) : undefined;
    const highY =
      typeof pt.high === 'number' && Number.isFinite(pt.high) ? toY(pt.high) : undefined;
    const valText = formatAxisTick(pt.value);
    const valW = estimateSvgTextWidth(valText, 10);
    const rawLabelY =
      pt.isForecast && highY !== undefined ? Math.min(y - 11, highY - 7) : y - 11;
    const valLabelY = Math.max(26, rawLabelY);
    const valLabelX = Math.min(
      size.w - valW / 2 - 4,
      Math.max(padL + valW / 2 + 6, x),
    );
    return {
      ...pt,
      idx: i,
      x,
      y,
      lowY,
      highY,
      valText,
      valW,
      valLabelX,
      valLabelY,
    };
  });

  const actualCoords = coords.filter((c) => !c.isForecast);
  const forecastCoords = coords.filter((c) => c.isForecast);

  const actualLinePath = buildSmoothLinePath(actualCoords);
  const actualAreaPath =
    actualCoords.length >= 2
      ? `${actualLinePath} L ${actualCoords[actualCoords.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${actualCoords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : '';

  const forecastConnectorStart =
    actualCoords.length > 0 && forecastCoords.length > 0
      ? actualCoords[actualCoords.length - 1]
      : null;
  const forecastLinePoints = forecastConnectorStart
    ? [forecastConnectorStart, ...forecastCoords]
    : forecastCoords;
  const forecastLinePath = buildSmoothLinePath(forecastLinePoints);

  const hovered = hoverIdx !== null ? coords[hoverIdx] : undefined;
  const heroPoint = hovered ?? actualPoints[actualPoints.length - 1] ?? forecastPoints[0];
  const primaryFc = forecastPoints[0];
  const animKey = `${metric}-${range}-${openNonce}`;
  const animate = !reduced;

  const forecastBoundaryX =
    forecastCoords.length > 0
      ? forecastConnectorStart
        ? (forecastConnectorStart.x + forecastCoords[0].x) / 2
        : Math.max(padL, forecastCoords[0].x - insetX)
      : null;

  const fcZoneW = forecastBoundaryX !== null ? padL + plotW - forecastBoundaryX : 0;
  const fcWatermarkText = fcZoneW >= 72 ? '一致预期区间' : '预期';
  const fcWatermarkAnchor: 'start' | 'end' = fcZoneW >= 80 ? 'start' : 'end';
  const fcWatermarkX =
    forecastBoundaryX !== null
      ? fcWatermarkAnchor === 'start'
        ? forecastBoundaryX + 6
        : padL + plotW - 2
      : 0;
  const fcWatermarkW = estimateSvgTextWidth(fcWatermarkText, 9.5);

  const visibleXTickSet = selectNonOverlappingTickIndices(
    coords.map((c) => ({ x: c.x, width: estimateSvgTextWidth(c.label, 10.5) })),
    8,
    hoverIdx,
  );

  const valObstacles: LabelBox[] = [
    { x: 0, y: 0, w: padL + 2, h: size.h },
    { x: size.w - 3, y: 0, w: 20, h: size.h },
  ];
  if (forecastBoundaryX !== null) {
    const wmX =
      fcWatermarkAnchor === 'start' ? fcWatermarkX : fcWatermarkX - fcWatermarkW;
    valObstacles.push({ x: wmX - 4, y: 2, w: fcWatermarkW + 8, h: 12 });
  }

  const visibleValLabelSet = selectNonOverlappingValueLabels(
    coords.map((c, idx) => ({
      x: c.valLabelX,
      y: c.valLabelY,
      width: c.valW,
      height: 12,
      priority: c.isForecast
        ? 2
        : idx === 0 || idx === actualCoords.length - 1
          ? 1
          : 0,
    })),
    valObstacles,
    hoverIdx,
    8,
    3,
  );

  const renderHeroDelta = () => {
    if (!heroPoint) return null;
    const badges: React.ReactNode[] = [];
    if (typeof heroPoint.yoy === 'number' && Number.isFinite(heroPoint.yoy)) {
      const up = heroPoint.yoy > 0;
      const down = heroPoint.yoy < 0;
      badges.push(
        <span
          key="yoy"
          className={`fund-trend-delta-pill mono ${up ? 'up' : down ? 'down' : ''}`}
        >
          {up ? <ArrowUpRight size={12} /> : down ? <ArrowDownRight size={12} /> : null}
          <span>同比 {formatSignedPercent(heroPoint.yoy, 1)}</span>
        </span>,
      );
    }
    if (typeof heroPoint.qoqPct === 'number' && Number.isFinite(heroPoint.qoqPct)) {
      const up = heroPoint.qoqPct > 0;
      const down = heroPoint.qoqPct < 0;
      badges.push(
        <span
          key="qoq"
          className={`fund-trend-delta-pill mono ${up ? 'up' : down ? 'down' : ''}`}
        >
          <span>
            {range === 'annual' ? '较上期' : '环比'} {formatSignedPercent(heroPoint.qoqPct, 1)}
          </span>
        </span>,
      );
    }
    if (typeof heroPoint.qoqDiff === 'number' && Number.isFinite(heroPoint.qoqDiff)) {
      const up = heroPoint.qoqDiff > 0;
      const down = heroPoint.qoqDiff < 0;
      badges.push(
        <span
          key="qoq-diff"
          className={`fund-trend-delta-pill mono ${up ? 'up' : down ? 'down' : ''}`}
        >
          <span>
            环比 {heroPoint.qoqDiff > 0 ? '+' : ''}
            {heroPoint.qoqDiff.toFixed(1)} pct
          </span>
        </span>,
      );
    }
    return badges;
  };

  return createPortal(
    <div
      className="modal-backdrop fund-trend-backdrop"
      {...backdropDismiss(onClose)}
      role="dialog"
      aria-modal="true"
      aria-label={`${companyChipLabel} ${activeCfg.label} 多期趋势`}
    >
      <div
        className="modal-card fund-trend-modal"
        style={{ '--trend-accent': activeCfg.color } as React.CSSProperties}
        onClick={(e) => e.stopPropagation()}
        onMouseMove={handleHeroMouseMove}
      >
        <div className="bento-spotlight" aria-hidden="true" />

        {/* Single Clean Bento Header: Focused Metric Title + Range Toggle */}
        <div className="modal-header fund-trend-header">
          <div className="fund-trend-title-group">
            <span className={`bento-marker tone-${activeCfg.accentTone}`} aria-hidden="true" />
            <span className="fund-trend-title">{activeCfg.label}</span>
            <span className="fund-trend-company-chip">
              <SymbolIcon instrument={instrument} size={15} />
              <span className={companyChipLabel === instrument.symbol ? 'mono' : ''}>
                {companyChipLabel}
              </span>
            </span>
          </div>

          <div className="fund-trend-header-right">
            {metric !== 'dividend' ? (
              <SegmentedControl
                value={range}
                onChange={(next) => {
                  setRange(next);
                  setHoverIdx(null);
                }}
                ariaLabel="时间跨度"
                options={[
                  { value: 'q8', label: '近 8 季' },
                  { value: 'q12', label: '近 12 季' },
                  ...(fundamentals.annualPeriods && fundamentals.annualPeriods.length > 0
                    ? [{ value: 'annual' as TrendRange, label: '年度' }]
                    : []),
                ]}
              />
            ) : (
              <span className="bento-period-tag">历次除息</span>
            )}
            <button
              type="button"
              className="tb-btn"
              onClick={onClose}
              aria-label="关闭"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="fund-trend-body">
          {/* Dynamic Bento Hero Readout Strip */}
          {heroPoint && (
            <div className="fund-trend-hero">
              <div className="fund-trend-hero-left">
                <div className="fund-trend-hero-meta">
                  <span
                    className={`fund-trend-period-badge mono ${heroPoint.isForecast ? 'forecast' : ''}`}
                  >
                    {heroPoint.fullLabel}
                  </span>
                  {heroPoint.isForecast && (
                    <span className="fund-trend-fc-source">
                      <span>{heroPoint.predictType || heroPoint.sourceTag || '一致预期'}</span>
                    </span>
                  )}
                  <span className="fund-trend-hero-hint">
                    {hovered ? '当前定位期' : '最新已披露'}
                  </span>
                </div>

                <div className="fund-trend-hero-val-row">
                  <div className="fund-trend-hero-val mono">
                    {hovered ? (
                      <span>{formatMetricValue(heroPoint.value)}</span>
                    ) : (
                      <AnimatedNumber
                        value={heroPoint.value}
                        format={formatMetricValue}
                        skipAnimation={!animate}
                        refreshEpoch={openNonce}
                      />
                    )}
                  </div>
                  <div className="fund-trend-hero-deltas">{renderHeroDelta()}</div>
                </div>
              </div>

              {primaryFc && !heroPoint.isForecast && (
                <div className="fund-trend-hero-forecast">
                  <div className="fund-trend-hf-top mono">
                    <span>
                      下期预测 · {primaryFc.label} ({primaryFc.sourceTag ?? '预期'})
                    </span>
                  </div>
                  <div className="fund-trend-hf-val mono">
                    <strong>{formatMetricValue(primaryFc.value)}</strong>
                    {typeof primaryFc.low === 'number' && typeof primaryFc.high === 'number' && (
                      <span className="fund-trend-hf-range">
                        {formatAxisTick(primaryFc.low)} ~ {formatAxisTick(primaryFc.high)}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Smooth Animated SVG Chart */}
          <div
            ref={chartHostRef}
            className="fund-trend-chart-wrap"
            onMouseMove={(e) => {
              if (coords.length === 0) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const mx = e.clientX - rect.left;
              let bestIdx = 0;
              let bestDist = Infinity;
              for (let i = 0; i < coords.length; i++) {
                const dist = Math.abs(coords[i].x - mx);
                if (dist < bestDist) {
                  bestDist = dist;
                  bestIdx = i;
                }
              }
              setHoverIdx(bestIdx);
            }}
            onMouseLeave={() => setHoverIdx(null)}
          >
            {points.length === 0 ? (
              <div className="fund-trend-empty">暂无数据</div>
            ) : (
              <svg key={animKey} width={size.w} height={size.h} className="fund-trend-svg">
                <defs>
                  <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={activeCfg.color} stopOpacity={0.28} />
                    <stop offset="55%" stopColor={activeCfg.color} stopOpacity={0.08} />
                    <stop offset="100%" stopColor={activeCfg.color} stopOpacity={0} />
                  </linearGradient>
                  <filter id={glowId} x="-20%" y="-20%" width="140%" height="140%">
                    <feDropShadow
                      dx="0"
                      dy="2"
                      stdDeviation="2.5"
                      floodColor={activeCfg.color}
                      floodOpacity="0.28"
                    />
                  </filter>
                </defs>

                {/* Horizontal Gridlines & Y Ticks */}
                {axis.ticks.map((tick) => {
                  const y = toY(tick);
                  const isZero = tick === 0 && axis.lo < 0 && axis.hi > 0;
                  return (
                    <g key={tick}>
                      <line
                        x1={padL}
                        y1={y}
                        x2={padL + plotW}
                        y2={y}
                        className={`fund-trend-grid ${isZero ? 'zero' : ''}`}
                      />
                      <text
                        x={padL - 10}
                        y={y + 3.5}
                        textAnchor="end"
                        className="fund-trend-tick mono"
                      >
                        {formatAxisTick(tick)}
                      </text>
                    </g>
                  );
                })}

                {/* Forecast Horizon Shaded Backdrop */}
                {forecastBoundaryX !== null && (
                  <g className={animate ? 'fund-trend-forecast-reveal' : ''}>
                    <rect
                      x={forecastBoundaryX}
                      y={padT - 6}
                      width={Math.max(14, padL + plotW - forecastBoundaryX)}
                      height={plotH + 10}
                      rx={6}
                      className="fund-trend-forecast-zone"
                    />
                    <line
                      x1={forecastBoundaryX}
                      y1={padT - 6}
                      x2={forecastBoundaryX}
                      y2={padT + plotH}
                      className="fund-trend-forecast-divider"
                    />
                    <text
                      x={fcWatermarkX}
                      y={13}
                      textAnchor={fcWatermarkAnchor}
                      className="fund-trend-forecast-watermark mono"
                    >
                      {fcWatermarkText}
                    </text>
                  </g>
                )}

                {/* Area Fill */}
                {actualAreaPath && (
                  <path
                    d={actualAreaPath}
                    fill={`url(#${gradId})`}
                    className={animate ? 'fund-trend-area-reveal' : ''}
                  />
                )}

                {/* Smooth Actual Curve */}
                {actualLinePath && (
                  <path
                    d={actualLinePath}
                    fill="none"
                    stroke={activeCfg.color}
                    strokeWidth={2.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    filter={`url(#${glowId})`}
                    pathLength={1}
                    className={animate ? 'fund-trend-line-draw' : ''}
                  />
                )}

                {/* Dashed Forecast Continuation Curve */}
                {forecastLinePath && (
                  <path
                    d={forecastLinePath}
                    fill="none"
                    stroke="var(--amber)"
                    strokeWidth={2.2}
                    strokeDasharray="5 4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={animate ? 'fund-trend-forecast-reveal' : ''}
                  />
                )}

                {/* Vertical Crosshair Line */}
                {hovered && (
                  <line
                    x1={hovered.x}
                    y1={padT}
                    x2={hovered.x}
                    y2={padT + plotH}
                    className="fund-trend-crosshair"
                  />
                )}

                {/* Nodes, Whiskers & X-Axis Labels */}
                {coords.map((c, idx) => {
                  const isHover = hoverIdx === idx;
                  const isLatestActual =
                    !c.isForecast && idx === actualCoords.length - 1;
                  const showTick = visibleXTickSet.has(idx);
                  const showValLabel = visibleValLabelSet.has(idx);
                  const nodeStyle = animate
                    ? ({ '--node-delay': `${140 + idx * 26}ms` } as React.CSSProperties)
                    : undefined;

                  return (
                    <g key={`${c.label}-${idx}`}>
                      {/* Forecast Range Whisker */}
                      {c.isForecast && c.lowY !== undefined && c.highY !== undefined && (
                        <g
                          className={`fund-trend-whisker ${animate ? 'fund-trend-forecast-reveal' : ''}`}
                        >
                          <line x1={c.x} y1={c.highY} x2={c.x} y2={c.lowY} />
                          <line x1={c.x - 4.5} y1={c.highY} x2={c.x + 4.5} y2={c.highY} />
                          <line x1={c.x - 4.5} y1={c.lowY} x2={c.x + 4.5} y2={c.lowY} />
                        </g>
                      )}

                      {/* Active / Latest Halo Ring */}
                      {(isHover || (hoverIdx === null && isLatestActual)) && (
                        <circle
                          cx={c.x}
                          cy={c.y}
                          r={isHover ? 10 : 8}
                          fill={c.isForecast ? 'var(--amber)' : activeCfg.color}
                          fillOpacity={isHover ? 0.2 : 0.14}
                          className={animate ? 'fund-trend-node-halo' : ''}
                        />
                      )}

                      {/* Data Point Circle */}
                      {c.isForecast ? (
                        <circle
                          cx={c.x}
                          cy={c.y}
                          r={isHover ? 5.6 : 4.2}
                          fill="var(--bg-surface)"
                          stroke="var(--amber)"
                          strokeWidth={2.2}
                          className={animate ? 'fund-trend-forecast-reveal' : ''}
                        />
                      ) : (
                        <circle
                          cx={c.x}
                          cy={c.y}
                          r={isHover ? 5.6 : isLatestActual ? 4.4 : 3.4}
                          fill={activeCfg.color}
                          stroke="var(--bg-surface)"
                          strokeWidth={1.8}
                          style={nodeStyle}
                          className={animate ? 'fund-trend-node-pop' : ''}
                        />
                      )}

                      {/* Value Callout */}
                      {showValLabel && (
                        <text
                          x={c.valLabelX}
                          y={c.valLabelY}
                          textAnchor="middle"
                          className={`fund-trend-val-lbl mono ${c.isForecast ? 'forecast' : ''} ${isHover ? 'active' : ''}`}
                        >
                          {c.valText}
                        </text>
                      )}

                      {/* X-Axis Tick */}
                      {showTick && (
                        <text
                          x={c.x}
                          y={padT + plotH + 19}
                          textAnchor="middle"
                          className={`fund-trend-tick mono ${c.isForecast ? 'fund-tick-forecast' : ''} ${isHover ? 'active' : ''}`}
                        >
                          {c.label}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            )}

            {/* Glassmorphic Hover Tooltip */}
            {hovered && (
              <div
                className="fund-trend-tooltip mono"
                style={{
                  left:
                    hovered.x > size.w * 0.58
                      ? Math.max(padL + 4, hovered.x - 222)
                      : Math.min(size.w - 212, hovered.x + 18),
                  top: 10,
                }}
              >
                <div className="fund-tt-head">
                  <span>{hovered.fullLabel}</span>
                  {hovered.isForecast && (
                    <span className="fund-tt-badge-fc">
                      {hovered.sourceTag ?? '预测'}
                    </span>
                  )}
                </div>
                <div className="fund-tt-row">
                  <span>{activeCfg.label}</span>
                  <strong>{formatMetricValue(hovered.value)}</strong>
                </div>
                {typeof hovered.yoy === 'number' && Number.isFinite(hovered.yoy) && (
                  <div className="fund-tt-row">
                    <span>同比</span>
                    <strong
                      style={{
                        color:
                          hovered.yoy > 0
                            ? 'var(--up-color)'
                            : hovered.yoy < 0
                              ? 'var(--down-color)'
                              : undefined,
                      }}
                    >
                      {formatSignedPercent(hovered.yoy, 1)}
                    </strong>
                  </div>
                )}
                {typeof hovered.qoqPct === 'number' && Number.isFinite(hovered.qoqPct) && (
                  <div className="fund-tt-row">
                    <span>{range === 'annual' ? '较上期' : '环比'}</span>
                    <span>{formatSignedPercent(hovered.qoqPct, 1)}</span>
                  </div>
                )}
                {typeof hovered.qoqDiff === 'number' && Number.isFinite(hovered.qoqDiff) && (
                  <div className="fund-tt-row">
                    <span>环比变化</span>
                    <span>
                      {hovered.qoqDiff > 0 ? '+' : ''}
                      {hovered.qoqDiff.toFixed(1)} pct
                    </span>
                  </div>
                )}
                {hovered.isForecast &&
                  typeof hovered.low === 'number' &&
                  typeof hovered.high === 'number' && (
                    <div className="fund-tt-row">
                      <span>预测区间</span>
                      <span>
                        {formatAxisTick(hovered.low)} ~ {formatAxisTick(hovered.high)}
                      </span>
                    </div>
                  )}
                {hovered.isForecast && hovered.predictType && (
                  <div className="fund-tt-row">
                    <span>预告类型</span>
                    <span style={{ color: 'var(--amber)' }}>{hovered.predictType}</span>
                  </div>
                )}
                {hovered.isForecast && typeof hovered.analystCount === 'number' && (
                  <div className="fund-tt-row">
                    <span>机构预期</span>
                    <span>
                      {hovered.analystCount} 家
                      {typeof hovered.revisionsUp === 'number' ||
                      typeof hovered.revisionsDown === 'number'
                        ? ` (${hovered.revisionsUp ?? 0}↑ ${hovered.revisionsDown ?? 0}↓)`
                        : ''}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Bento Summary Stat Cards + Legend */}
          <div className="fund-trend-footer">
            {stats && (
              <div className="fund-trend-stats mono">
                <div
                  className={`fund-trend-stat ${animate ? 'fund-enter-stagger' : ''}`}
                  style={{ '--stagger-delay': '60ms' } as React.CSSProperties}
                >
                  <span>区间最高 · {stats.peak.label}</span>
                  <strong>{formatMetricValue(stats.peak.value)}</strong>
                </div>
                <div
                  className={`fund-trend-stat ${animate ? 'fund-enter-stagger' : ''}`}
                  style={{ '--stagger-delay': '100ms' } as React.CSSProperties}
                >
                  <span>区间最低 · {stats.trough.label}</span>
                  <strong>{formatMetricValue(stats.trough.value)}</strong>
                </div>
                <div
                  className={`fund-trend-stat ${animate ? 'fund-enter-stagger' : ''}`}
                  style={{ '--stagger-delay': '140ms' } as React.CSSProperties}
                >
                  <span>期间均值 ({actualPoints.length} 期)</span>
                  <strong>{formatMetricValue(stats.avgV)}</strong>
                </div>
                {primaryFc ? (
                  <div
                    className={`fund-trend-stat forecast ${animate ? 'fund-enter-stagger' : ''}`}
                    style={{ '--stagger-delay': '180ms' } as React.CSSProperties}
                  >
                    <span>
                      下期预测 ({primaryFc.label} · {primaryFc.sourceTag ?? '预期'})
                    </span>
                    <strong>{formatMetricValue(primaryFc.value)}</strong>
                  </div>
                ) : (
                  <div
                    className={`fund-trend-stat ${animate ? 'fund-enter-stagger' : ''}`}
                    style={{ '--stagger-delay': '180ms' } as React.CSSProperties}
                  >
                    <span>区间走势 ({stats.first.label} → {stats.latest.label})</span>
                    <strong>
                      {stats.spanChangePct !== undefined
                        ? formatSignedPercent(stats.spanChangePct, 1)
                        : stats.spanChangeDiff !== undefined
                          ? `${stats.spanChangeDiff > 0 ? '+' : ''}${stats.spanChangeDiff.toFixed(1)} pct`
                          : '--'}
                    </strong>
                  </div>
                )}
              </div>
            )}

            <div className="fund-trend-legend-row">
              <div className="fund-legend">
                <span className="fund-legend-item">
                  <i
                    className="fund-legend-sq"
                    style={{ backgroundColor: activeCfg.color, borderRadius: '50%' }}
                  />
                  <span>历史实际</span>
                </span>
                {forecastPoints.length > 0 && (
                  <span className="fund-legend-item">
                    <i className="fund-legend-dash" />
                    <span>财报预测（虚线 / 区间）</span>
                  </span>
                )}
              </div>
              {fundamentals.forecast?.nextReportDate && (
                <div className="fund-trend-next-date mono">
                  <span>
                    预计财报日：{fundamentals.forecast.nextReportDate}
                    {typeof fundamentals.forecast.daysUntilReport === 'number'
                      ? `（${fundamentals.forecast.daysUntilReport === 0 ? '今日' : `${fundamentals.forecast.daysUntilReport}天后`}）`
                      : ''}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};
