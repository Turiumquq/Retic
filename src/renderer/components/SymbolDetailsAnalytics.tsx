import React, { useEffect, useMemo, useState } from 'react';
import {
  computeSymbolAnalytics,
  type SymbolAnalytics,
} from '../../shared/symbolAnalytics';
import type { Candle, Instrument } from '../../shared/types';
import { SymbolSeasonalityChart } from './SymbolSeasonalityChart';

interface CachedBars {
  fetchedAt: number;
  bars: Candle[];
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 40;
const dailyBarsCache = new Map<string, CachedBars>();

function getCachedDailyBars(id: string): Candle[] | null {
  const hit = dailyBarsCache.get(id);
  if (!hit) return null;
  if (Date.now() - hit.fetchedAt > CACHE_TTL_MS) {
    dailyBarsCache.delete(id);
    return null;
  }
  return hit.bars;
}

function setCachedDailyBars(id: string, bars: Candle[]): void {
  if (dailyBarsCache.size >= MAX_CACHE_ENTRIES && !dailyBarsCache.has(id)) {
    const oldestKey = dailyBarsCache.keys().next().value;
    if (oldestKey) dailyBarsCache.delete(oldestKey);
  }
  dailyBarsCache.set(id, { fetchedAt: Date.now(), bars });
}

export function useSymbolDailyAnalytics(
  instrument: Instrument | null,
  livePrice?: number | null,
  enabled = true,
): { analytics: SymbolAnalytics | null; loading: boolean } {
  const instId = instrument?.id ?? '';
  const [bars, setBars] = useState<Candle[] | null>(() =>
    instId ? getCachedDailyBars(instId) : null,
  );
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!instrument || !enabled) {
      setBars(null);
      setLoading(false);
      return;
    }

    const cached = getCachedDailyBars(instrument.id);
    if (cached) {
      setBars(cached);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setBars(null);
    setLoading(true);

    window.tradingAPI
      .getKlines({
        instrument,
        timeframe: '1d',
        limit: 1100,
        fqt: 1,
      })
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res) ? res : [];
        if (list.length > 0) {
          setCachedDailyBars(instrument.id, list);
        }
        setBars(list);
      })
      .catch(() => {
        if (!cancelled) setBars([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [instId, enabled]);

  const analytics = useMemo(() => {
    if (!bars || bars.length === 0) return null;
    return computeSymbolAnalytics(bars, { livePrice });
  }, [bars, livePrice]);

  return { analytics, loading };
}

interface VolumeComparisonBarProps {
  volume: number;
  avgVolume30: number;
  formatVol: (vol?: number) => string;
}

export const VolumeComparisonBar: React.FC<VolumeComparisonBarProps> = ({
  volume,
  avgVolume30,
  formatVol,
}) => {
  const total = volume + avgVolume30;
  const volPct = total > 0 ? Math.max(4, Math.min(96, (volume / total) * 100)) : 50;

  return (
    <div className="sd-vol-compare">
      <div className="sd-vol-head">
        <div className="sd-vol-col">
          <span className="sd-vol-label">成交量</span>
          <span className="sd-vol-val mono">{formatVol(volume)}</span>
        </div>
        <div className="sd-vol-col right">
          <span className="sd-vol-label">平均交易量 (30天)</span>
          <span className="sd-vol-val mono">{formatVol(avgVolume30)}</span>
        </div>
      </div>
      <div className="sd-vol-bar" aria-hidden="true">
        <div className="sd-vol-seg current" style={{ width: `${volPct}%` }} />
        <div className="sd-vol-seg avg" style={{ width: `${100 - volPct}%` }} />
      </div>
    </div>
  );
};

interface SymbolPerformanceAndSeasonalityProps {
  analytics: SymbolAnalytics | null;
  loading: boolean;
}

export const SymbolPerformanceAndSeasonality: React.FC<
  SymbolPerformanceAndSeasonalityProps
> = ({ analytics, loading }) => {
  if (loading && !analytics) {
    return (
      <div className="sd-analytics-wrap">
        <div className="sd-section-head">
          <span className="sd-section-title">表现</span>
        </div>
        <div className="sd-perf-grid">
          {['1W', '1M', '3M', '6M', 'YTD', '1Y'].map((key) => (
            <div key={key} className="sd-perf-card skeleton">
              <span className="sd-perf-val mono">--</span>
              <span className="sd-perf-label">{key}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (!analytics) return null;

  const hasPerf = analytics.performance.some((item) => item.pct !== null);
  const hasSeasonality = analytics.seasonality.length > 0;
  if (!hasPerf && !hasSeasonality) return null;

  return (
    <div className="sd-analytics-wrap">
      {hasPerf && (
        <div className="sd-perf-block">
          <div className="sd-section-head">
            <span className="sd-section-title">表现</span>
          </div>
          <div className="sd-perf-grid">
            {analytics.performance.map((item) => {
              const pct = item.pct;
              const tone =
                pct === null || Math.abs(pct) < 0.005
                  ? 'flat'
                  : pct > 0
                    ? 'up'
                    : 'down';
              return (
                <div key={item.key} className={`sd-perf-card ${tone}`}>
                  <span className="sd-perf-val mono">
                    {pct === null
                      ? '--'
                      : `${pct > 0 ? '+' : ''}${pct.toFixed(2)}%`}
                  </span>
                  <span className="sd-perf-label">{item.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {hasSeasonality && <SymbolSeasonalityChart series={analytics.seasonality} />}
    </div>
  );
};
