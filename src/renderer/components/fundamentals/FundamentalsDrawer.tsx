import React, { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { formatMoney } from '../../../shared/fundamentalsUtils.js';
import { formatProfileCategories } from '../../../shared/symbolIdentity.js';
import type { CompanyFundamentals } from '../../../shared/types.js';
import { useAppStore } from '../../store/useAppStore.js';
import { useStockLogo } from '../../utils/stockLogos.js';
import { useBackdropDismiss } from '../../utils/useDismiss.js';
import { SymbolIcon } from '../SymbolIcon.js';
import { BentoCard } from './BentoCard.js';
import { FinancialBoard } from './FinancialBoard.js';
import { ForecastCard } from './ForecastCard.js';
import { FundamentalsSkeleton } from './FundamentalsSkeleton.js';
import { SegmentedControl } from './SegmentedControl.js';
import { SegmentMix } from './SegmentMix.js';
import { SideFacts } from './SideFacts.js';
import { UnsupportedEmptyState } from './UnsupportedEmptyState.js';
import { useSessionFastFade } from './useSessionFastFade.js';

function valuationOf(
  { snapshot, currency }: CompanyFundamentals,
  unitMode: 'cn' | 'intl',
): Array<[string, string | undefined]> {
  const { marketCap, marketCapCurrency, pe, pb, dividendYield } = snapshot;
  return [
    [
      '市值',
      marketCap === undefined
        ? undefined
        : formatMoney(marketCap, marketCapCurrency ?? currency, unitMode),
    ],
    ['PE', pe?.toFixed(1).replace('-', '−')],
    ['PB', pb?.toFixed(2).replace('-', '−')],
    ['股息率', dividendYield === undefined ? undefined : `${dividendYield.toFixed(2)}%`],
  ];
}

export const FundamentalsDrawer: React.FC = () => {
  const {
    open,
    setOpen,
    metric,
    setMetric,
    slots,
    activeSlotId,
    fundamentalsById,
    loadCompanyFundamentals,
  } = useAppStore(
    useShallow((s) => ({
      open: s.fundamentalsDrawerOpen,
      setOpen: s.setFundamentalsDrawerOpen,
      metric: s.fundamentalsMetric,
      setMetric: s.setFundamentalsMetric,
      slots: s.slots,
      activeSlotId: s.activeSlotId,
      fundamentalsById: s.fundamentalsById,
      loadCompanyFundamentals: s.loadCompanyFundamentals,
    })),
  );
  const backdropDismiss = useBackdropDismiss();
  const activeSlot = slots.find((s) => s.slotId === activeSlotId) ?? slots[0];
  const activeInst = activeSlot.instrument;
  const entry = fundamentalsById[activeInst.id];
  const data = entry?.data;

  const [unitMode, setUnitMode] = useState<'cn' | 'intl'>(
    activeInst.market === 'US' ? 'intl' : 'cn',
  );
  const [segMode, setSegMode] = useState<'product' | 'region'>('product');
  const fastFade = useSessionFastFade(activeInst.id, Boolean(data), open);
  const brandColor = useStockLogo(activeInst)?.brandColor;

  useEffect(() => {
    setUnitMode(activeInst.market === 'US' ? 'intl' : 'cn');
    setSegMode('product');
  }, [activeInst.id, activeInst.market]);

  useEffect(() => {
    if (open) void loadCompanyFundamentals(activeInst);
  }, [open, activeInst, loadCompanyFundamentals]);

  if (!open) return null;

  const handleRefresh = () => void loadCompanyFundamentals(activeInst, true);

  const renderBody = () => {
    if (entry?.unsupportedReason) {
      return (
        <div className="fund-drawer-center">
          <UnsupportedEmptyState instrument={activeInst} reason={entry.unsupportedReason} />
        </div>
      );
    }
    if (entry?.error && !data) {
      return (
        <div className="fund-drawer-center">
          <BentoCard title="公司基本面" error={entry.error} onRetry={handleRefresh} fastFade />
        </div>
      );
    }
    if (!data) return <FundamentalsSkeleton variant="full" />;

    const { segments, profile } = data;
    const byRegion =
      segments.byRegion.length > 0 && (segMode === 'region' || segments.byProduct.length === 0);
    const segmentPeriod = byRegion
      ? segments.regionReportName || segments.reportName
      : segments.reportName;
    const facts = [
      ['成立', profile.founded && `${profile.founded} 年`],
      ['董事长', profile.chairman],
      ['概念', profile.concepts?.slice(0, 6).join('、')],
    ].filter(([, value]) => value);

    return (
      <div className="fund-page">
        <FinancialBoard
          data={data}
          unitMode={unitMode}
          metric={metric}
          onMetricChange={setMetric}
          onRetry={handleRefresh}
          fastFade={fastFade}
        />
        <BentoCard
          title="业务构成"
          className="fund-page-mix"
          staggerIndex={3}
          fastFade={fastFade}
          error={data.moduleErrors?.segments}
          onRetry={handleRefresh}
          headerRight={
            <>
              {segmentPeriod && <span className="fund-side-note">{segmentPeriod}</span>}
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
          <SegmentMix
            slices={byRegion ? segments.byRegion : segments.byProduct}
            maxRows={6}
            formatValue={(n) => formatMoney(n, segments.currency ?? data.currency, unitMode)}
          />
        </BentoCard>
        <div className="fund-page-foot">
          <ForecastCard
            data={data}
            unitMode={unitMode}
            staggerIndex={4}
            fastFade={fastFade}
            onRetry={handleRefresh}
          />
          <SideFacts data={data} instrument={activeInst} staggerIndex={5} fastFade={fastFade} />
          {(profile.description || facts.length > 0) && (
            <BentoCard title="公司简介" staggerIndex={6} fastFade={fastFade}>
              {profile.description && (
                <p className="fund-profile-desc" data-tip={profile.description} data-tip-overflow>
                  {profile.description}
                </p>
              )}
              <dl className="fund-profile-facts">
                {facts.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </BentoCard>
          )}
        </div>
      </div>
    );
  };

  const name = activeInst.name || data?.profile.name || activeInst.symbol;
  const subtitle = [
    name === activeInst.symbol ? undefined : activeInst.symbol,
    ...(data ? [data.profile.enName, ...formatProfileCategories(data.profile), data.profile.exchange] : []),
  ].filter(Boolean);
  const sources = [
    '东方财富',
    ...(activeInst.market !== 'CN_A' && data?.forecast ? ['StockAnalysis'] : []),
  ];

  return (
    <div
      className="fund-drawer-backdrop"
      {...backdropDismiss(() => setOpen(false))}
      role="dialog"
      aria-modal="true"
      aria-label="公司基本面完整视图"
    >
      <div className="fund-drawer-sheet" onClick={(e) => e.stopPropagation()}>
        <header
          className="fund-drawer-header bento-hero"
          style={
            brandColor
              ? ({
                  '--bento-tint': brandColor,
                  '--bento-tint-mix': 'var(--bento-tint-strength)',
                } as React.CSSProperties)
              : undefined
          }
        >
          <SymbolIcon instrument={activeInst} size={40} />
          <div className="fund-drawer-title-group">
            <div className="fund-drawer-name">{name}</div>
            <div className="fund-drawer-code" data-tip={subtitle.join(' · ')} data-tip-overflow>
              {subtitle.join(' · ')}
            </div>
          </div>
          {data && (
            <dl className="fund-drawer-valuation">
              {valuationOf(data, unitMode).map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd className="mono">{value ?? '—'}</dd>
                </div>
              ))}
            </dl>
          )}
          <div className="fund-drawer-actions">
            {data && (
              <SegmentedControl
                value={unitMode}
                onChange={setUnitMode}
                ariaLabel="金额单位"
                options={[
                  { value: 'cn', label: '亿' },
                  { value: 'intl', label: 'B' },
                ]}
              />
            )}
            <button
              type="button"
              className="tb-btn"
              onClick={handleRefresh}
              aria-label="刷新"
              disabled={entry?.loading}
            >
              <RefreshCw size={14} className={entry?.loading ? 'spin' : ''} />
            </button>
            <button type="button" className="tb-btn" onClick={() => setOpen(false)} aria-label="关闭">
              <X size={16} />
            </button>
          </div>
        </header>

        <div className="fund-drawer-body">{renderBody()}</div>

        {data && (
          <footer className="fund-drawer-footer">
            {sources.join(' / ')} ·{' '}
            <span className="mono">
              {new Date(data.fetchedAt).toLocaleTimeString('zh-CN', {
                hour12: false,
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          </footer>
        )}
      </div>
    </div>
  );
};
