import React from 'react';
import {
  computeBookMetrics,
  formatBookPrice,
  formatBookVolume,
} from '../../../shared/orderBookUtils.js';
import type {
  Instrument,
  OrderBookSnapshot,
  Quote,
} from '../../../shared/types.js';

interface OrderBookBboCardProps {
  instrument: Instrument;
  snapshot: OrderBookSnapshot;
  precision: number;
  activeQuote?: Quote;
  onOpenDataSettings: () => void;
}

export const OrderBookBboCard: React.FC<OrderBookBboCardProps> = ({
  instrument,
  snapshot,
  precision,
  activeQuote,
  onOpenDataSettings,
}) => {
  const bestBid = snapshot.bids[0];
  const bestAsk = snapshot.asks[0];
  const metrics = computeBookMetrics(snapshot.bids, snapshot.asks, 1);
  const lastPrice = snapshot.lastPrice ?? activeQuote?.price;
  const prevClose = snapshot.prevClose ?? activeQuote?.prevClose;
  const pct =
    lastPrice !== undefined && prevClose !== undefined && prevClose > 0
      ? ((lastPrice - prevClose) / prevClose) * 100
      : activeQuote?.changePercent;

  const isEquityFree =
    snapshot.source === 'tencent' &&
    (instrument.market === 'HK' || instrument.market === 'US');

  const bidPriceText = bestBid ? formatBookPrice(bestBid.price, precision) : '--';
  const askPriceText = bestAsk ? formatBookPrice(bestAsk.price, precision) : '--';
  const sizeText = (volume: number) =>
    `${formatBookVolume(volume, snapshot.unitLabel, instrument.volumePrecision)}${snapshot.unitLabel ? ` ${snapshot.unitLabel}` : ''}`;

  const spreadText =
    metrics.spread !== null
      ? `${formatBookPrice(metrics.spread, precision)}${
          metrics.spreadBps !== null
            ? ` · ${metrics.spreadBps < 10 ? metrics.spreadBps.toFixed(1) : Math.round(metrics.spreadBps)} bps`
            : ''
        }`
      : '--';

  const pctClass =
    pct === undefined || !Number.isFinite(pct) || pct === 0 ? '' : pct > 0 ? 'up' : 'down';

  // Asks sit above bids, matching the depth ladder.
  const sides = [
    { key: 'ask', label: '卖一', level: bestAsk, text: askPriceText },
    { key: 'bid', label: '买一', level: bestBid, text: bidPriceText },
  ] as const;

  return (
    <div className="ob-bbo-root">
      <div className="ob-bbo-quotes">
        {sides.map(({ key, label, level, text }) => (
          <div key={key} className={`ob-bbo-row ${key}`}>
            <span className="ob-bbo-label">{label}</span>
            <span className="ob-bbo-size mono">
              {level && level.volume > 0 ? sizeText(level.volume) : ''}
            </span>
            <span className="ob-bbo-price mono">{text}</span>
          </div>
        ))}
      </div>

      <dl className="ob-bbo-stats">
        <div>
          <dt>点差</dt>
          <dd className="mono">{spreadText}</dd>
        </div>
        <div>
          <dt>中间价</dt>
          <dd className="mono">
            {bestBid && bestAsk
              ? formatBookPrice((bestBid.price + bestAsk.price) / 2, precision)
              : '--'}
          </dd>
        </div>
        {lastPrice !== undefined && (
          <div>
            <dt>最新</dt>
            <dd className="mono">
              {formatBookPrice(lastPrice, precision)}
              {pct !== undefined && Number.isFinite(pct) && (
                <span className={`ob-bbo-pct ${pctClass}`}>
                  {`${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`}
                </span>
              )}
            </dd>
          </div>
        )}
        {prevClose !== undefined && prevClose > 0 && (
          <div>
            <dt>昨收</dt>
            <dd className="mono">{formatBookPrice(prevClose, precision)}</dd>
          </div>
        )}
        {activeQuote?.high !== undefined && activeQuote?.low !== undefined && (
          <div>
            <dt>日内</dt>
            <dd className="mono">
              {formatBookPrice(activeQuote.low, precision)} – {formatBookPrice(activeQuote.high, precision)}
            </dd>
          </div>
        )}
      </dl>

      {isEquityFree ? (
        <p className="ob-bbo-note">
          免费源仅一档报价 ·{' '}
          <button type="button" className="ob-inline-link" onClick={onOpenDataSettings}>
            接入富途 OpenD
          </button>
        </p>
      ) : snapshot.source === 'mt5' ? (
        <p className="ob-bbo-note">券商未开通 DOM，仅一档报价</p>
      ) : null}
    </div>
  );
};
