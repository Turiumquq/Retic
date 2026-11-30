import React from 'react';
import { MARKET_LABELS } from '../../../shared/defaults.js';
import type { Instrument, OrderBookSnapshot } from '../../../shared/types.js';
import { displayExchange } from '../../utils/watchlistUtils.js';
import { SymbolIcon } from '../SymbolIcon.js';

interface OrderBookHeaderProps {
  instrument: Instrument;
  snapshot: OrderBookSnapshot | null;
  loading: boolean;
}

export const OrderBookHeader: React.FC<OrderBookHeaderProps> = ({
  instrument,
  snapshot,
  loading,
}) => {
  const venue = displayExchange(instrument) || MARKET_LABELS[instrument.market];
  const isWs = snapshot?.transport === 'ws';

  return (
    <div className="ob-header">
      <div className="ob-header-left">
        <SymbolIcon instrument={instrument} size={22} />
        <div className="ob-header-titles">
          <div className="ob-header-name" data-tip={instrument.name} data-tip-overflow>
            <span>{instrument.name}</span>
            {instrument.name !== instrument.symbol && (
              <span className="ob-header-sym mono">{instrument.symbol}</span>
            )}
          </div>
          <div className="ob-header-sub">
            <span>{venue}</span>
            {snapshot && !snapshot.sourceLabel.includes(venue) && (
              <>
                <span aria-hidden="true">·</span>
                <span className="ob-source-badge">{snapshot.sourceLabel}</span>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="ob-header-right">
        {snapshot ? (
          <span
            className={`ob-status-pill ${isWs ? 'is-ws' : 'is-poll'}`}
          >
            <span className="ob-status-dot" />
            <span>{isWs ? '实时推' : '快照'}</span>
          </span>
        ) : loading ? (
          <span className="ob-status-pill is-loading">连接中</span>
        ) : null}
      </div>
    </div>
  );
};
