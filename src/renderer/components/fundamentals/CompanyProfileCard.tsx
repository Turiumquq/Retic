import React from 'react';
import type { CompanyFundamentals, Instrument } from '../../../shared/types.js';
import { formatProfileCategories } from '../../../shared/symbolIdentity.js';
import { SymbolIcon } from '../SymbolIcon.js';
import { useStockLogo } from '../../utils/stockLogos.js';
import { BentoCard } from './BentoCard.js';

interface CompanyProfileCardProps {
  instrument: Instrument;
  fundamentals: CompanyFundamentals;
  staggerIndex?: number;
  fastFade?: boolean;
  onRetry?: () => void;
}

export const CompanyProfileCard: React.FC<CompanyProfileCardProps> = ({
  instrument,
  fundamentals,
  staggerIndex = 0,
  fastFade = false,
  onRetry,
}) => {
  const { profile, moduleErrors } = fundamentals;
  const displayName = instrument.name || profile.name;
  const concepts = (profile.concepts ?? []).slice(0, 6);
  const brandColor = useStockLogo(instrument)?.brandColor;

  return (
    <BentoCard
      title="公司概况"
      periodTag={instrument.symbol}
      accentTone="blue"
      hero
      tint={brandColor}
      staggerIndex={staggerIndex}
      fastFade={fastFade}
      error={moduleErrors?.profile && !profile.name ? moduleErrors.profile : undefined}
      onRetry={onRetry}
      className="fund-area-profile"
    >
      <div className="fund-profile-body">
        <div className="fund-profile-head">
          <SymbolIcon instrument={instrument} size={42} />
          <div className="fund-profile-names">
            <div className="fund-profile-cn" data-tip={displayName} data-tip-overflow>
              {displayName}
            </div>
            {profile.enName && (
              <div className="fund-profile-en" data-tip={profile.enName} data-tip-overflow>
                {profile.enName}
              </div>
            )}
          </div>
        </div>

        {profile.description && (
          <p className="fund-profile-desc" data-tip={profile.description} data-tip-overflow>
            {profile.description}
          </p>
        )}

        <div className="fund-profile-facts">
          {profile.exchange && (
            <div className="fund-fact-item">
              <span className="fund-fact-label">交易所</span>
              <span className="fund-fact-val">{profile.exchange}</span>
            </div>
          )}
          {(() => {
            const categoryText = formatProfileCategories(profile).join(' · ');
            return categoryText ? (
              <div className="fund-fact-item">
                <span className="fund-fact-label">所属行业</span>
                <span className="fund-fact-val" data-tip={categoryText} data-tip-overflow>
                  {categoryText}
                </span>
              </div>
            ) : null;
          })()}
          {profile.founded && (
            <div className="fund-fact-item">
              <span className="fund-fact-label">成立年份</span>
              <span className="fund-fact-val mono">{profile.founded}</span>
            </div>
          )}
          {profile.chairman && (
            <div className="fund-fact-item">
              <span className="fund-fact-label">董事长</span>
              <span className="fund-fact-val" data-tip={profile.chairman} data-tip-overflow>
                {profile.chairman}
              </span>
            </div>
          )}
        </div>

        {concepts.length > 0 && (
          <div className="fund-concept-chips">
            {concepts.map((c) => (
              <span key={c} className="fund-concept-chip">
                {c}
              </span>
            ))}
          </div>
        )}
      </div>
    </BentoCard>
  );
};
