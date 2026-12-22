import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  formatMoney,
  withRecentPeriods,
} from '../../../shared/fundamentalsUtils.js';
import { formatProfileCategories } from '../../../shared/symbolIdentity.js';
import { useAppStore } from '../../store/useAppStore.js';
import { SymbolIcon } from '../SymbolIcon.js';
import { useStockLogo } from '../../utils/stockLogos.js';
import { BentoCard } from './BentoCard.js';
import { ForecastCard } from './ForecastCard.js';
import { FundamentalsSkeleton } from './FundamentalsSkeleton.js';
import { MetricTrendModal, type KpiMetricKey } from './MetricTrendModal.js';
import { QuarterCard } from './QuarterCard.js';
import { SegmentedControl } from './SegmentedControl.js';
import { SegmentMix } from './SegmentMix.js';
import { SideFacts } from './SideFacts.js';
import { UnsupportedEmptyState } from './UnsupportedEmptyState.js';
import { useSessionFastFade } from './useSessionFastFade.js';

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

  const fetchedTime = new Date(data.fetchedAt).toLocaleTimeString('zh-CN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  });

  const { snapshot, segments } = data;
  const sources = [
    '东方财富',
    ...(activeInst.market === 'US' ? ['Nasdaq'] : []),
    ...(activeInst.market !== 'CN_A' && data.forecast?.outlook ? ['StockAnalysis'] : []),
  ];
  const segmentPeriod =
    segMode === 'region' ? segments.regionReportName || segments.reportName : segments.reportName;
  const subtitle = [activeInst.symbol, ...formatProfileCategories(data.profile)].join(' · ');
  const valuation = [
    [
      '市值',
      snapshot.marketCap &&
        formatMoney(snapshot.marketCap, snapshot.marketCapCurrency ?? data.currency, unitMode),
    ],
    ['PE', snapshot.pe?.toFixed(1).replace('-', '−')],
    ['PB', snapshot.pb?.toFixed(2).replace('-', '−')],
    ['股息率', snapshot.dividendYield !== undefined && `${snapshot.dividendYield.toFixed(2)}%`],
  ];

  return (
    <div className="fund-compact-shell">
      <div className="fund-compact-scroll">
        <div className="fund-compact-root">
          <BentoCard hero tint={brandColor} staggerIndex={0} fastFade={fastFade}>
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
                <div className="fund-compact-sub" data-tip={subtitle} data-tip-overflow>
                  {subtitle}
                </div>
              </div>
              <button
                type="button"
                className="wl-icon-btn"
                aria-label="刷新"
                onClick={handleRefresh}
                disabled={entry?.loading}
              >
                <RefreshCw size={12.5} className={entry?.loading ? 'spin' : ''} />
              </button>
            </div>
            <div className="fund-side-valuation">
              {valuation.map(([label, value]) => (
                <div key={label as string}>
                  <span>{label}</span>
                  <b className="mono">{value || '—'}</b>
                </div>
              ))}
            </div>
          </BentoCard>

          <QuarterCard
            data={data}
            unitMode={unitMode}
            staggerIndex={1}
            fastFade={fastFade}
            refreshEpoch={refreshEpoch}
            onRetry={handleRefresh}
            onOpenTrend={setTrendMetric}
          />

          <ForecastCard data={data} unitMode={unitMode} staggerIndex={2} fastFade={fastFade} />

          <BentoCard
            title="业务构成"
            staggerIndex={3}
            fastFade={fastFade}
            error={data.moduleErrors?.segments}
            onRetry={handleRefresh}
            headerRight={
              <>
                {segmentPeriod && <span className="fund-side-note fund-side-wide">{segmentPeriod}</span>}
                {segments.byProduct.length > 0 && segments.byRegion.length > 0 && (
                  <SegmentedControl
                    value={segMode}
                    onChange={setSegMode}
                    options={[
                      { value: 'product', label: '产品' },
                      { value: 'region', label: '地区' },
                    ]}
                  />
                )}
              </>
            }
          >
            <SegmentMix slices={activeSlices} />
          </BentoCard>

          <SideFacts data={data} instrument={activeInst} staggerIndex={4} fastFade={fastFade} />
        </div>
      </div>

      <div className="fund-compact-footer">
        <span className="fund-side-note">
          {sources.join(' / ')} · <span className="mono">{fetchedTime}</span>
        </span>
        <button
          type="button"
          className="fund-expand-btn"
          onClick={() => setFundamentalsDrawerOpen(true)}
        >
          完整视图
        </button>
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
