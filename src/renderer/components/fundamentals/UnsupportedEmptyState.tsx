import React from 'react';
import { MARKET_LABELS } from '../../../shared/defaults.js';
import type { Instrument } from '../../../shared/types.js';

interface UnsupportedEmptyStateProps {
  instrument: Instrument;
  reason?: string;
}

export const UnsupportedEmptyState: React.FC<UnsupportedEmptyStateProps> = ({
  instrument,
  reason = '基本面数据仅支持 A股 / 港股 / 美股',
}) => {
  return (
    <div className="fund-empty-state">
      <div className="fund-empty-blocks" aria-hidden="true">
        <span className="feb-1" />
        <span className="feb-2" />
        <span className="feb-3" />
        <span className="feb-4" />
        <span className="feb-5" />
        <span className="feb-6" />
      </div>
      <div className="fund-empty-badge">
        <span className="mono">{instrument.symbol}</span>
        <span>·</span>
        <span>{MARKET_LABELS[instrument.market] ?? instrument.market}</span>
      </div>
      <div className="fund-empty-title">{reason}</div>
    </div>
  );
};
