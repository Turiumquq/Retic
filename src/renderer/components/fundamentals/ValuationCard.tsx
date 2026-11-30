import React from 'react';
import { formatMoney } from '../../../shared/fundamentalsUtils.js';
import type { CompanyFundamentals } from '../../../shared/types.js';
import { AnimatedNumber } from './AnimatedNumber.js';
import { BentoCard } from './BentoCard.js';

interface ValuationCardProps {
  snapshot: CompanyFundamentals['snapshot'];
  currency: string;
  unitMode: 'cn' | 'intl';
  error?: string;
  onRetry?: () => void;
  staggerIndex?: number;
  fastFade?: boolean;
  refreshEpoch?: number;
}

export const ValuationCard: React.FC<ValuationCardProps> = ({
  snapshot,
  currency,
  unitMode,
  error,
  onRetry,
  staggerIndex = 6,
  fastFade = false,
  refreshEpoch = 0,
}) => {
  const capCurrency = snapshot.marketCapCurrency || currency;
  const hasPe = typeof snapshot.pe === 'number' && Number.isFinite(snapshot.pe);
  const hasPb = typeof snapshot.pb === 'number' && Number.isFinite(snapshot.pb);
  const hasCap = typeof snapshot.marketCap === 'number' && Number.isFinite(snapshot.marketCap);
  const allEmpty = !hasPe && !hasPb && !hasCap;

  return (
    <BentoCard
      title="估值快照"
      accentTone="neutral"
      staggerIndex={staggerIndex}
      fastFade={fastFade}
      error={error}
      onRetry={onRetry}
      className="fund-area-valuation"
    >
      {allEmpty ? (
        <div className="fund-card-empty">暂无估值数据</div>
      ) : (
        <div className="fund-valuation-list">
          {hasPe && (
            <div className="fund-val-item">
              <span className="fund-val-label">PE (TTM)</span>
              <span className="fund-val-num">
                <AnimatedNumber
                  value={snapshot.pe}
                  format={(n) => `${n.toFixed(1)}x`}
                  skipAnimation={fastFade}
                  refreshEpoch={refreshEpoch}
                />
              </span>
            </div>
          )}
          {hasPb && (
            <div className="fund-val-item">
              <span className="fund-val-label">PB (MRQ)</span>
              <span className="fund-val-num">
                <AnimatedNumber
                  value={snapshot.pb}
                  format={(n) => `${n.toFixed(2)}x`}
                  skipAnimation={fastFade}
                  refreshEpoch={refreshEpoch}
                />
              </span>
            </div>
          )}
          {hasCap && (
            <div className="fund-val-item">
              <span className="fund-val-label">总市值</span>
              <span className="fund-val-num">
                <AnimatedNumber
                  value={snapshot.marketCap}
                  format={(n) => formatMoney(n, capCurrency, unitMode)}
                  skipAnimation={fastFade}
                  refreshEpoch={refreshEpoch}
                />
              </span>
            </div>
          )}
        </div>
      )}
    </BentoCard>
  );
};
