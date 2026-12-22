import React, { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  formatCompactPeriodLabel,
  formatMoney,
  withRecentPeriods,
} from '../../../shared/fundamentalsUtils.js';
import { useAppStore } from '../../store/useAppStore.js';
import { useBackdropDismiss } from '../../utils/useDismiss.js';
import { SymbolIcon } from '../SymbolIcon.js';
import { BentoCard } from './BentoCard.js';
import { CompanyProfileCard } from './CompanyProfileCard.js';
import { DividendCard } from './DividendCard.js';
import { EarningsForecastBanner } from './EarningsForecastBanner.js';
import { FundamentalsSkeleton } from './FundamentalsSkeleton.js';
import { GrowthHeatmap } from './GrowthHeatmap.js';
import { MetricTile, type MetricForecastPoint } from './MetricTile.js';
import { MetricTrendModal, type KpiMetricKey } from './MetricTrendModal.js';
import { RevenueProfitChart } from './RevenueProfitChart.js';
import { RevenueTreemap } from './RevenueTreemap.js';
import { SegmentedControl } from './SegmentedControl.js';
import { UnsupportedEmptyState } from './UnsupportedEmptyState.js';
import { useSessionFastFade } from './useSessionFastFade.js';
import { ValuationCard } from './ValuationCard.js';
import { WaffleChart } from './WaffleChart.js';

export const FundamentalsDrawer: React.FC = () => {
  const backdropDismiss = useBackdropDismiss();
  const {
    open,
    setOpen,
    slots,
    activeSlotId,
    fundamentalsById,
    loadCompanyFundamentals,
  } = useAppStore(
    useShallow((s) => ({
      open: s.fundamentalsDrawerOpen,
      setOpen: s.setFundamentalsDrawerOpen,
      slots: s.slots,
      activeSlotId: s.activeSlotId,
      fundamentalsById: s.fundamentalsById,
      loadCompanyFundamentals: s.loadCompanyFundamentals,
    })),
  );

  const activeSlot = slots.find((s) => s.slotId === activeSlotId) ?? slots[0];
  const activeInst = activeSlot.instrument;
  const entry = fundamentalsById[activeInst.id];

  const [unitMode, setUnitMode] = useState<'cn' | 'intl'>(() =>
    activeInst.market === 'US' ? 'intl' : 'cn',
  );
  const [waffleSegMode, setWaffleSegMode] = useState<'product' | 'region'>('product');
  const [refreshEpoch, setRefreshEpoch] = useState(0);
  const [trendMetric, setTrendMetric] = useState<KpiMetricKey | null>(null);

  useEffect(() => {
    setUnitMode(activeInst.market === 'US' ? 'intl' : 'cn');
    setTrendMetric(null);
  }, [activeInst.id, activeInst.market]);

  useEffect(() => {
    if (!open) {
      setTrendMetric(null);
      return;
    }
    void loadCompanyFundamentals(activeInst);
  }, [open, activeInst, loadCompanyFundamentals]);

  const data = withRecentPeriods(entry?.data);
  const fastFade = useSessionFastFade(activeInst.id, Boolean(data), open);

  useEffect(() => {
    if (!data) return;
    if (data.segments.byProduct.length === 0 && data.segments.byRegion.length > 0) {
      setWaffleSegMode('region');
    } else {
      setWaffleSegMode('product');
    }
  }, [data?.secucode]);

  if (!open) return null;

  const handleRefresh = () => {
    setRefreshEpoch((e) => e + 1);
    void loadCompanyFundamentals(activeInst, true);
  };

  const latest = data?.periods[data.periods.length - 1];
  const periodTag = latest ? formatCompactPeriodLabel(latest) : undefined;
  const fetchedTime = data
    ? new Date(data.fetchedAt).toLocaleTimeString('zh-CN', {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

  const waffleSlices = data
    ? waffleSegMode === 'region' && data.segments.byRegion.length > 0
      ? data.segments.byRegion
      : data.segments.byProduct
    : [];

  const nextQForecast = data?.forecast?.quarterly[0];
  const revForecastPt: MetricForecastPoint | undefined =
    data && nextQForecast && typeof nextQForecast.revenue === 'number'
      ? {
          value: nextQForecast.revenue,
          displayValue: formatMoney(nextQForecast.revenue, data.currency, unitMode),
          label: nextQForecast.label,
          tag: nextQForecast.sourceTag,
        }
      : undefined;
  const netForecastPt: MetricForecastPoint | undefined =
    data && nextQForecast && typeof nextQForecast.netProfit === 'number'
      ? {
          value: nextQForecast.netProfit,
          displayValue: formatMoney(nextQForecast.netProfit, data.currency, unitMode),
          label: nextQForecast.label,
          tag: nextQForecast.sourceTag,
        }
      : undefined;
  const epsForecastPt: MetricForecastPoint | undefined =
    data && nextQForecast && typeof nextQForecast.eps === 'number'
      ? {
          value: nextQForecast.eps,
          displayValue: `${nextQForecast.eps.toFixed(2)} ${data.currency}`,
          label: nextQForecast.label,
          tag: nextQForecast.sourceTag,
        }
      : undefined;

  return (
    <div
      className="fund-drawer-backdrop"
      {...backdropDismiss(() => setOpen(false))}
      role="dialog"
      aria-modal="true"
      aria-label="公司基本面完整视图"
    >
      <div
        className="fund-drawer-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="fund-drawer-header">
          <div className="fund-drawer-title-group">
            <SymbolIcon instrument={activeInst} size={22} />
            <span className="fund-drawer-name">
              {activeInst.name || data?.profile.name}
            </span>
            {activeInst.name !== activeInst.symbol && (
              <span className="fund-drawer-code mono">{activeInst.symbol}</span>
            )}
            {data?.profile.industry && (
              <span className="fund-drawer-industry">{data.profile.industry}</span>
            )}
          </div>

          <div className="fund-drawer-actions">
            {data && (
              <SegmentedControl
                value={unitMode}
                onChange={setUnitMode}
                ariaLabel="金额单位切换"
                options={[
                  { value: 'cn', label: '亿 / 万亿' },
                  { value: 'intl', label: 'B / M' },
                ]}
              />
            )}
            <button
              type="button"
              className="tb-btn tb-btn-soft"
              onClick={handleRefresh}
              aria-label="刷新"
              disabled={entry?.loading}
            >
              <RefreshCw size={13} className={entry?.loading ? 'spin' : ''} />
            </button>
            <button
              type="button"
              className="tb-btn"
              onClick={() => setOpen(false)}
              aria-label="关闭"
            >
              <X size={16} />
            </button>
          </div>
        </header>

        <div className="fund-drawer-body">
          {entry?.unsupportedReason ? (
            <div className="fund-drawer-center">
              <UnsupportedEmptyState instrument={activeInst} reason={entry.unsupportedReason} />
            </div>
          ) : entry?.loading && !data ? (
            <FundamentalsSkeleton variant="full" />
          ) : entry?.error && !data ? (
            <div className="fund-drawer-center">
              <BentoCard title="公司基本面" error={entry.error} onRetry={handleRefresh} fastFade />
            </div>
          ) : !data ? (
            <FundamentalsSkeleton variant="full" />
          ) : (
            <div className="fund-bento-grid">
              {data.forecast && (
                <EarningsForecastBanner
                  forecast={data.forecast}
                  currency={data.currency}
                  unitMode={unitMode}
                  fastFade={fastFade}
                  onOpenTrend={(m) => setTrendMetric(m)}
                />
              )}

              {/* Row 1-2: Profile (4x2) + 6 KPIs (6x2) + Valuation (2x2) */}
              <CompanyProfileCard
                instrument={activeInst}
                fundamentals={data}
                staggerIndex={0}
                fastFade={fastFade}
                onRetry={handleRefresh}
              />

              <div className="fund-area-kpis">
                <MetricTile
                  title="单季营收"
                  value={latest?.revenue}
                  formatValue={(n) => formatMoney(n, data.currency, unitMode)}
                  yoy={latest?.revenueYoY}
                  sparkValues={data.periods.map((p) => p.revenue ?? 0)}
                  forecastPoint={revForecastPt}
                  periodTag={periodTag}
                  accentTone="blue"
                  staggerIndex={1}
                  fastFade={fastFade}
                  refreshEpoch={refreshEpoch}
                  onClick={() => setTrendMetric('revenue')}
                />
                <MetricTile
                  title="单季净利"
                  value={latest?.netProfit}
                  formatValue={(n) => formatMoney(n, data.currency, unitMode)}
                  yoy={latest?.netProfitYoY}
                  sparkValues={data.periods.map((p) => p.netProfit ?? 0)}
                  forecastPoint={netForecastPt}
                  periodTag={periodTag}
                  accentTone="up"
                  staggerIndex={2}
                  fastFade={fastFade}
                  refreshEpoch={refreshEpoch}
                  onClick={() => setTrendMetric('netProfit')}
                />
                <MetricTile
                  title="毛利率"
                  value={latest?.grossMargin}
                  formatValue={(n) => `${n.toFixed(1)}%`}
                  sparkValues={data.periods.map((p) => p.grossMargin ?? 0)}
                  periodTag={periodTag}
                  accentTone="amber"
                  staggerIndex={3}
                  fastFade={fastFade}
                  refreshEpoch={refreshEpoch}
                  onClick={() => setTrendMetric('grossMargin')}
                />
                <MetricTile
                  title="净利率"
                  value={latest?.netMargin}
                  formatValue={(n) => `${n.toFixed(1)}%`}
                  sparkValues={data.periods.map((p) => p.netMargin ?? 0)}
                  periodTag={periodTag}
                  accentTone="neutral"
                  staggerIndex={4}
                  fastFade={fastFade}
                  refreshEpoch={refreshEpoch}
                  onClick={() => setTrendMetric('netMargin')}
                />
                <MetricTile
                  title="每股收益 EPS"
                  value={latest?.eps}
                  formatValue={(n) => `${n.toFixed(2)} ${data.currency}`}
                  sparkValues={data.periods.map((p) => p.eps ?? 0)}
                  forecastPoint={epsForecastPt}
                  periodTag={periodTag}
                  accentTone="blue"
                  staggerIndex={5}
                  fastFade={fastFade}
                  refreshEpoch={refreshEpoch}
                  onClick={() => setTrendMetric('eps')}
                />
                <MetricTile
                  title="股息率"
                  value={data.snapshot.dividendYield}
                  formatValue={(n) => `${n.toFixed(2)}%`}
                  sparkValues={data.dividends
                    .slice(0, 8)
                    .reverse()
                    .map((d) => d.perShare ?? 0)}
                  periodTag="TTM"
                  emptyText={data.dividends.length === 0 ? '未分红' : undefined}
                  accentTone="amber"
                  staggerIndex={6}
                  fastFade={fastFade}
                  refreshEpoch={refreshEpoch}
                  onClick={() => setTrendMetric('dividend')}
                />
              </div>

              <ValuationCard
                snapshot={data.snapshot}
                currency={data.currency}
                unitMode={unitMode}
                error={data.moduleErrors?.snapshot}
                onRetry={handleRefresh}
                staggerIndex={6}
                fastFade={fastFade}
                refreshEpoch={refreshEpoch}
              />

              {/* Row 3-4: Revenue & Profit (6x2) + Treemap (4x2) + Waffle (2x2) */}
              <RevenueProfitChart
                periods={data.periods}
                cumulativePeriods={data.cumulativePeriods}
                annualPeriods={data.annualPeriods}
                currency={data.currency}
                unitMode={unitMode}
                error={data.moduleErrors?.financials}
                onRetry={handleRefresh}
                staggerIndex={7}
                fastFade={fastFade}
              />

              <RevenueTreemap
                reportName={data.segments.reportName}
                regionReportName={data.segments.regionReportName}
                byProduct={data.segments.byProduct}
                byRegion={data.segments.byRegion}
                currency={data.segments.currency ?? data.currency}
                unitMode={unitMode}
                error={data.moduleErrors?.segments}
                onRetry={handleRefresh}
                staggerIndex={8}
                fastFade={fastFade}
              />

              <BentoCard
                title="营收占比"
                accentTone="blue"
                staggerIndex={9}
                fastFade={fastFade}
                error={data.moduleErrors?.segments}
                onRetry={handleRefresh}
                className="fund-area-waffle"
                headerRight={
                  data.segments.byProduct.length > 0 && data.segments.byRegion.length > 0 ? (
                    <SegmentedControl
                      value={waffleSegMode}
                      onChange={setWaffleSegMode}
                      options={[
                        { value: 'product', label: '产品' },
                        { value: 'region', label: '地区' },
                      ]}
                    />
                  ) : undefined
                }
              >
                <WaffleChart
                  slices={waffleSlices}
                  currency={data.segments.currency ?? data.currency}
                  unitMode={unitMode}
                  skipAnimation={fastFade}
                />
              </BentoCard>

              {/* Row 5: Growth Heatmap (8x1) + Dividend (4x1) */}
              <GrowthHeatmap
                periods={data.periods}
                error={data.moduleErrors?.financials}
                onRetry={handleRefresh}
                staggerIndex={10}
                fastFade={fastFade}
              />

              <DividendCard
                dividends={data.dividends}
                dividendYield={data.snapshot.dividendYield}
                error={data.moduleErrors?.dividends}
                onRetry={handleRefresh}
                staggerIndex={11}
                fastFade={fastFade}
                refreshEpoch={refreshEpoch}
              />
            </div>
          )}
        </div>

        {data && (
          <footer className="fund-drawer-footer mono">
            <span>
              数据来源：东方财富
              {activeInst.market === 'US' ? ' / Nasdaq' : ''}
              {activeInst.market !== 'CN_A' && data.forecast?.outlook ? ' / StockAnalysis' : ''} · 更新于{' '}
              {fetchedTime}
            </span>
          </footer>
        )}
      </div>

      {data && (
        <MetricTrendModal
          open={trendMetric !== null}
          initialMetric={trendMetric ?? 'revenue'}
          instrument={activeInst}
          fundamentals={data}
          unitMode={unitMode}
          onClose={() => setTrendMetric(null)}
        />
      )}
    </div>
  );
};
