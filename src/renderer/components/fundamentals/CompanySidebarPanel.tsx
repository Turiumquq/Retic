import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  aggregateDividendsByYear,
  formatCompactPeriodLabel,
  formatMoney,
  withRecentPeriods,
} from '../../../shared/fundamentalsUtils.js';
import { formatProfileCategories } from '../../../shared/symbolIdentity.js';
import { useAppStore } from '../../store/useAppStore.js';
import { SymbolIcon } from '../SymbolIcon.js';
import { useStockLogo } from '../../utils/stockLogos.js';
import { BentoCard } from './BentoCard.js';
import { EarningsForecastBanner } from './EarningsForecastBanner.js';
import { FundamentalsSkeleton } from './FundamentalsSkeleton.js';
import { MetricTile, type MetricForecastPoint } from './MetricTile.js';
import { MetricTrendModal, type KpiMetricKey } from './MetricTrendModal.js';
import { SegmentedControl } from './SegmentedControl.js';
import { UnsupportedEmptyState } from './UnsupportedEmptyState.js';
import { useSessionFastFade } from './useSessionFastFade.js';
import { WaffleChart } from './WaffleChart.js';

export const CompanySidebarPanel: React.FC = () => {
  const {
    slots,
    activeSlotId,
    fundamentalsById,
    loadCompanyFundamentals,
    setFundamentalsDrawerOpen,
  } = useAppStore(
    useShallow((s) => ({
      slots: s.slots,
      activeSlotId: s.activeSlotId,
      fundamentalsById: s.fundamentalsById,
      loadCompanyFundamentals: s.loadCompanyFundamentals,
      setFundamentalsDrawerOpen: s.setFundamentalsDrawerOpen,
    })),
  );

  const activeSlot = slots.find((s) => s.slotId === activeSlotId) ?? slots[0];
  const activeInst = activeSlot.instrument;
  const entry = fundamentalsById[activeInst.id];

  const [segMode, setSegMode] = useState<'product' | 'region'>('product');
  const [refreshEpoch, setRefreshEpoch] = useState(0);
  const [trendMetric, setTrendMetric] = useState<KpiMetricKey | null>(null);

  useEffect(() => {
    setTrendMetric(null);
    void loadCompanyFundamentals(activeInst);
  }, [activeInst, loadCompanyFundamentals]);

  const data = withRecentPeriods(entry?.data);
  const unitMode: 'cn' | 'intl' = activeInst.market === 'US' ? 'intl' : 'cn';
  const fastFade = useSessionFastFade(activeInst.id, Boolean(data), true);
  const brandColor = useStockLogo(activeInst)?.brandColor;

  useEffect(() => {
    if (!data) return;
    if (data.segments.byProduct.length === 0 && data.segments.byRegion.length > 0) {
      setSegMode('region');
    } else {
      setSegMode('product');
    }
  }, [data?.secucode]);

  const latestPeriod = data?.periods[data.periods.length - 1];
  const periodTag = latestPeriod ? formatCompactPeriodLabel(latestPeriod) : undefined;

  const divSummary = useMemo(
    () => (data ? aggregateDividendsByYear(data.dividends) : null),
    [data],
  );

  const handleRefresh = () => {
    setRefreshEpoch((e) => e + 1);
    void loadCompanyFundamentals(activeInst, true);
  };

  if (entry?.unsupportedReason) {
    return (
      <div className="fund-compact-scroll">
        <UnsupportedEmptyState instrument={activeInst} reason={entry.unsupportedReason} />
      </div>
    );
  }

  if (entry?.loading && !data) {
    return (
      <div className="fund-compact-scroll">
        <FundamentalsSkeleton variant="compact" />
      </div>
    );
  }

  if (entry?.error && !data) {
    return (
      <div className="fund-compact-scroll">
        <BentoCard
          title="公司基本面"
          error={entry.error}
          onRetry={handleRefresh}
          fastFade
        />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="fund-compact-scroll">
        <FundamentalsSkeleton variant="compact" />
      </div>
    );
  }

  const activeSlices =
    segMode === 'region' && data.segments.byRegion.length > 0
      ? data.segments.byRegion
      : data.segments.byProduct;

  const latestDiv = data.dividends[0];
  const nextQForecast = data.forecast?.quarterly[0];
  const revForecastPt: MetricForecastPoint | undefined =
    nextQForecast && typeof nextQForecast.revenue === 'number'
      ? {
          value: nextQForecast.revenue,
          displayValue: formatMoney(nextQForecast.revenue, data.currency, unitMode),
          label: nextQForecast.label,
          tag: nextQForecast.sourceTag,
        }
      : undefined;
  const netForecastPt: MetricForecastPoint | undefined =
    nextQForecast && typeof nextQForecast.netProfit === 'number'
      ? {
          value: nextQForecast.netProfit,
          displayValue: formatMoney(nextQForecast.netProfit, data.currency, unitMode),
          label: nextQForecast.label,
          tag: nextQForecast.sourceTag,
        }
      : undefined;
  const fetchedTime = new Date(data.fetchedAt).toLocaleTimeString('zh-CN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className="fund-compact-shell">
      <div className="fund-compact-scroll">
        <div className="fund-compact-root">
          {/* Compact Company Header */}
          <BentoCard
            hero
            tint={brandColor}
            accentTone="blue"
            staggerIndex={0}
            fastFade={fastFade}
          >
            <div className="fund-compact-company">
              <div className="fund-compact-company-top">
                <SymbolIcon instrument={activeInst} size={32} />
                <div className="fund-compact-company-meta">
                  <div
                    className="fund-compact-name"
                    data-tip={activeInst.name || data.profile.name}
                    data-tip-overflow
                  >
                    {activeInst.name || data.profile.name}
                  </div>
                  <div className="fund-compact-sub mono">
                    <span>{activeInst.symbol}</span>
                    {data.profile.exchange && <span>· {data.profile.exchange}</span>}
                  </div>
                </div>
                <button
                  type="button"
                  className="wl-icon-btn"
                  onClick={handleRefresh}
                  disabled={entry?.loading}
                >
                  <RefreshCw size={12.5} className={entry?.loading ? 'spin' : ''} />
                </button>
              </div>
              {(() => {
                const cats = formatProfileCategories(data.profile).join(' · ');
                return cats ? <div className="fund-compact-industry">{cats}</div> : null;
              })()}
            </div>
          </BentoCard>

          {/* 2x2 Core KPI Grid */}
          <div className="fund-compact-kpi-grid">
            <MetricTile
              title="单季营收"
              value={latestPeriod?.revenue}
              formatValue={(n) => formatMoney(n, data.currency, unitMode)}
              yoy={latestPeriod?.revenueYoY}
              sparkValues={data.periods.map((p) => p.revenue ?? 0)}
              forecastPoint={revForecastPt}
              periodTag={periodTag}
              accentTone="blue"
              compact
              staggerIndex={1}
              fastFade={fastFade}
              refreshEpoch={refreshEpoch}
              onClick={() => setTrendMetric('revenue')}
            />
            <MetricTile
              title="单季净利"
              value={latestPeriod?.netProfit}
              formatValue={(n) => formatMoney(n, data.currency, unitMode)}
              yoy={latestPeriod?.netProfitYoY}
              sparkValues={data.periods.map((p) => p.netProfit ?? 0)}
              forecastPoint={netForecastPt}
              periodTag={periodTag}
              accentTone="up"
              compact
              staggerIndex={2}
              fastFade={fastFade}
              refreshEpoch={refreshEpoch}
              onClick={() => setTrendMetric('netProfit')}
            />
            <MetricTile
              title="毛利率"
              value={latestPeriod?.grossMargin}
              formatValue={(n) => `${n.toFixed(1)}%`}
              sparkValues={data.periods.map((p) => p.grossMargin ?? 0)}
              periodTag={periodTag}
              accentTone="amber"
              compact
              staggerIndex={3}
              fastFade={fastFade}
              refreshEpoch={refreshEpoch}
              onClick={() => setTrendMetric('grossMargin')}
            />
            <MetricTile
              title="净利率"
              value={latestPeriod?.netMargin}
              formatValue={(n) => `${n.toFixed(1)}%`}
              sparkValues={data.periods.map((p) => p.netMargin ?? 0)}
              periodTag={periodTag}
              accentTone="neutral"
              compact
              staggerIndex={4}
              fastFade={fastFade}
              refreshEpoch={refreshEpoch}
              onClick={() => setTrendMetric('netMargin')}
            />
          </div>

          {data.forecast && (
            <EarningsForecastBanner
              forecast={data.forecast}
              currency={data.currency}
              unitMode={unitMode}
              compact
              staggerIndex={5}
              fastFade={fastFade}
              onOpenTrend={(m) => setTrendMetric(m)}
            />
          )}

          {/* Waffle 10x10 Business Mix */}
          <BentoCard
            title="业务占比"
            periodTag={
              segMode === 'region'
                ? data.segments.regionReportName || data.segments.reportName
                : data.segments.reportName
            }
            accentTone="blue"
            staggerIndex={5}
            fastFade={fastFade}
            error={data.moduleErrors?.segments}
            onRetry={handleRefresh}
            headerRight={
              data.segments.byProduct.length > 0 && data.segments.byRegion.length > 0 ? (
                <SegmentedControl
                  value={segMode}
                  onChange={setSegMode}
                  options={[
                    { value: 'product', label: '产品' },
                    { value: 'region', label: '地区' },
                  ]}
                />
              ) : undefined
            }
          >
            <WaffleChart
              slices={activeSlices}
              currency={data.currency}
              unitMode={unitMode}
              compact
              skipAnimation={fastFade}
            />
          </BentoCard>

          {/* Latest Dividend */}
          <BentoCard
            title="最近分红"
            accentTone="amber"
            staggerIndex={6}
            fastFade={fastFade}
            error={data.moduleErrors?.dividends}
            onRetry={handleRefresh}
          >
            {latestDiv ? (
              <div className="fund-compact-div">
                <div className="fund-compact-div-top">
                  <span className="fund-compact-div-main mono">
                    {typeof latestDiv.perShare === 'number'
                      ? `${latestDiv.currency} ${latestDiv.perShare.toFixed(latestDiv.perShare >= 1 ? 2 : 3)} / 股`
                      : latestDiv.text}
                  </span>
                  {typeof data.snapshot.dividendYield === 'number' && (
                    <span className="fund-compact-div-yield mono">
                      股息率 {data.snapshot.dividendYield.toFixed(2)}%
                    </span>
                  )}
                </div>
                <div className="fund-compact-div-sub">
                  <span>除息日 {latestDiv.exDate}</span>
                  {divSummary?.nextExDate?.within30Days && (
                    <span className="fund-ex-soon">
                      <span className="fund-breathe-dot" aria-hidden="true" />
                      <span>{divSummary.nextExDate.daysUntil}天后除息</span>
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="fund-card-empty">该公司近年未分红</div>
            )}
          </BentoCard>
        </div>
      </div>

      {/* Bottom Sticky CTA + Source */}
      <div className="fund-compact-footer">
        <button
          type="button"
          className="fund-expand-btn"
          onClick={() => setFundamentalsDrawerOpen(true)}
        >
          <span>展开完整视图</span>
        </button>
        <div className="fund-source-caption mono">
          数据来源：东方财富
          {data.forecast?.provider === 'nasdaq' ? ' / Nasdaq' : ''} · 更新于 {fetchedTime}
        </div>
      </div>

      <MetricTrendModal
        open={trendMetric !== null}
        initialMetric={trendMetric ?? 'revenue'}
        instrument={activeInst}
        fundamentals={data}
        unitMode={unitMode}
        onClose={() => setTrendMetric(null)}
      />
    </div>
  );
};
