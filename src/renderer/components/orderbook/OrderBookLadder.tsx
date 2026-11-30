import React, { useMemo, useState } from 'react';
import {
  aggregateOrderBookLevels,
  computeBookMetrics,
  computeCumulativeLevels,
  computeHoverSummary,
  formatBookPrice,
  formatBookVolume,
  type CumulativeBookLevel,
} from '../../../shared/orderBookUtils.js';
import type {
  Instrument,
  OrderBookSnapshot,
  Quote,
} from '../../../shared/types.js';

export type OrderBookLayoutMode = 'both' | 'bids' | 'asks';
export type OrderBookBarMode = 'cumulative' | 'single';

interface OrderBookLadderProps {
  instrument: Instrument;
  snapshot: OrderBookSnapshot;
  precision: number;
  activeQuote?: Quote;
  layoutMode: OrderBookLayoutMode;
  barMode: OrderBookBarMode;
  tickStep: number;
}

function getDecimalsFromStep(step: number, fallbackPrecision: number): number {
  if (!Number.isFinite(step) || step <= 0) return fallbackPrecision;
  if (step >= 1) return 0;
  const s = step.toFixed(8).replace(/0+$/, '');
  const dot = s.indexOf('.');
  return dot >= 0 ? Math.max(0, s.length - dot - 1) : 0;
}

export const OrderBookLadder: React.FC<OrderBookLadderProps> = ({
  instrument,
  snapshot,
  precision,
  activeQuote,
  layoutMode,
  barMode,
  tickStep,
}) => {
  const [hoverTarget, setHoverTarget] = useState<{
    side: 'bid' | 'ask';
    index: number;
  } | null>(null);

  const isFiveLevel = snapshot.depthKind === 'l1_5';
  const maxLevels =
    layoutMode === 'both' ? (isFiveLevel ? 5 : 10) : isFiveLevel ? 5 : 20;

  const displayPrecision =
    snapshot.depthKind === 'l2'
      ? Math.max(0, Math.min(precision, getDecimalsFromStep(tickStep, precision)))
      : precision;

  const { bids, asks } = useMemo(() => {
    if (snapshot.depthKind === 'l2') {
      return {
        bids: aggregateOrderBookLevels(snapshot.bids, tickStep, 'bid', maxLevels),
        asks: aggregateOrderBookLevels(snapshot.asks, tickStep, 'ask', maxLevels),
      };
    }
    return {
      bids: snapshot.bids.slice(0, maxLevels),
      asks: snapshot.asks.slice(0, maxLevels),
    };
  }, [snapshot.bids, snapshot.asks, snapshot.depthKind, tickStep, maxLevels]);

  const bidCum = useMemo(
    () => computeCumulativeLevels(bids, maxLevels),
    [bids, maxLevels],
  );
  const askCum = useMemo(
    () => computeCumulativeLevels(asks, maxLevels),
    [asks, maxLevels],
  );
  const metrics = useMemo(
    () => computeBookMetrics(bids, asks, maxLevels),
    [bids, asks, maxLevels],
  );

  // Display asks highest -> lowest so Ask 1 sits right above the spread strip
  const asksDescending = useMemo(
    () =>
      askCum.rows
        .map((row, idx) => ({ row, origIdx: idx }))
        .reverse(),
    [askCum.rows],
  );

  const denom = useMemo(() => {
    if (layoutMode === 'both') {
      return barMode === 'cumulative'
        ? Math.max(bidCum.maxCumulative, askCum.maxCumulative, 1e-9)
        : Math.max(bidCum.maxSingle, askCum.maxSingle, 1e-9);
    }
    if (layoutMode === 'bids') {
      return barMode === 'cumulative'
        ? Math.max(bidCum.maxCumulative, 1e-9)
        : Math.max(bidCum.maxSingle, 1e-9);
    }
    return barMode === 'cumulative'
      ? Math.max(askCum.maxCumulative, 1e-9)
      : Math.max(askCum.maxSingle, 1e-9);
  }, [layoutMode, barMode, bidCum, askCum]);

  const hoverSummary = useMemo(() => {
    if (!hoverTarget) return null;
    const rows: CumulativeBookLevel[] =
      hoverTarget.side === 'bid' ? bidCum.rows : askCum.rows;
    return computeHoverSummary(rows, hoverTarget.index);
  }, [hoverTarget, bidCum.rows, askCum.rows]);

  const midPrice =
    metrics.bestBid !== null && metrics.bestAsk !== null
      ? (metrics.bestBid + metrics.bestAsk) / 2
      : metrics.bestBid ?? metrics.bestAsk ?? undefined;

  const lastPrice = snapshot.lastPrice ?? activeQuote?.price ?? midPrice;
  const prevClose = snapshot.prevClose ?? activeQuote?.prevClose;
  const priceDiff =
    lastPrice !== undefined && prevClose !== undefined && prevClose > 0
      ? lastPrice - prevClose
      : activeQuote?.change;
  const pricePct =
    lastPrice !== undefined && prevClose !== undefined && prevClose > 0
      ? ((lastPrice - prevClose) / prevClose) * 100
      : activeQuote?.changePercent;

  const lastToneClass =
    priceDiff === undefined || priceDiff === 0
      ? 'neutral'
      : priceDiff > 0
        ? 'up'
        : 'down';

  const hasAshareFlow =
    snapshot.outerVolume !== undefined && snapshot.innerVolume !== undefined;
  const volPrecision = instrument.volumePrecision;

  const renderLevelRow = (
    row: CumulativeBookLevel,
    origIdx: number,
    side: 'bid' | 'ask',
  ) => {
    const barVal = barMode === 'cumulative' ? row.cumulative : row.volume;
    const pct = Math.min(100, Math.max(2, (barVal / denom) * 100));
    const isHoveredRange =
      hoverTarget !== null &&
      hoverTarget.side === side &&
      origIdx <= hoverTarget.index;
    const isExactHover =
      hoverTarget !== null &&
      hoverTarget.side === side &&
      origIdx === hoverTarget.index;
    const priceText = formatBookPrice(row.price, displayPrecision);
    const volText = formatBookVolume(row.volume, snapshot.unitLabel, volPrecision);
    const cumText = formatBookVolume(
      barMode === 'cumulative' ? row.cumulative : row.notional,
      snapshot.unitLabel,
      volPrecision,
    );

    return (
      <div
        key={`${side}-${origIdx}-${row.price}`}
        className={`ob-row ${side} ${isFiveLevel ? 'has-level-col' : ''} ${isHoveredRange ? 'in-range' : ''} ${isExactHover ? 'is-hover' : ''}`}
        onMouseEnter={() => setHoverTarget({ side, index: origIdx })}
      >
        <div
          className={`ob-heat-bar ${side}`}
          style={{ width: `${pct.toFixed(1)}%` }}
          aria-hidden="true"
        />
        {isFiveLevel && (
          <span className="ob-cell-lvl">
            {side === 'ask' ? `卖${origIdx + 1}` : `买${origIdx + 1}`}
          </span>
        )}
        <span className={`ob-cell-price mono ${side}`}>{priceText}</span>
        <span className="ob-cell-vol mono">{volText}</span>
        <span className="ob-cell-cum mono">{cumText}</span>
      </div>
    );
  };

  return (
    <div className="ob-ladder-wrap">
      {/* Buy / Sell Imbalance Ratio Bar */}
      <div className="ob-imbalance-box">
        <div className="ob-imbalance-labels">
          <span className="ob-imb-buy mono">买 {metrics.bidRatio.toFixed(1)}%</span>
          {snapshot.depthKind === 'l1_5' && (
            <span className="ob-imb-weibi mono">
              委比{' '}
              <strong
                style={{
                  color:
                    metrics.imbalancePercent > 0
                      ? 'var(--up-color)'
                      : metrics.imbalancePercent < 0
                        ? 'var(--down-color)'
                        : 'var(--text-secondary)',
                }}
              >
                {metrics.imbalancePercent >= 0 ? '+' : ''}
                {metrics.imbalancePercent.toFixed(1)}%
              </strong>
            </span>
          )}
          <span className="ob-imb-sell mono">{metrics.askRatio.toFixed(1)}% 卖</span>
        </div>
        <div className="ob-imbalance-track" aria-hidden="true">
          <div
            className="ob-imbalance-fill-bid"
            style={{ width: `${metrics.bidRatio.toFixed(2)}%` }}
          />
          <div
            className="ob-imbalance-fill-ask"
            style={{ width: `${metrics.askRatio.toFixed(2)}%` }}
          />
        </div>

        {hasAshareFlow && (
          <div className="ob-ashare-stats">
            <div className="ob-ashare-stat">
              <span>委差</span>
              <strong
                className="mono"
                style={{
                  color:
                    metrics.imbalanceDiff > 0
                      ? 'var(--up-color)'
                      : metrics.imbalanceDiff < 0
                        ? 'var(--down-color)'
                        : 'var(--text-secondary)',
                }}
              >
                {metrics.imbalanceDiff > 0 ? '+' : metrics.imbalanceDiff < 0 ? '-' : ''}
                {formatBookVolume(Math.abs(metrics.imbalanceDiff), snapshot.unitLabel)}
              </strong>
            </div>
            <div className="ob-ashare-stat">
              <span>外盘</span>
              <strong className="mono" style={{ color: 'var(--up-color)' }}>
                {formatBookVolume(snapshot.outerVolume ?? 0, snapshot.unitLabel)}
              </strong>
            </div>
            <div className="ob-ashare-stat">
              <span>内盘</span>
              <strong className="mono" style={{ color: 'var(--down-color)' }}>
                {formatBookVolume(snapshot.innerVolume ?? 0, snapshot.unitLabel)}
              </strong>
            </div>
          </div>
        )}
      </div>

      {/* Column Headers */}
      <div className={`ob-col-head ${isFiveLevel ? 'has-level-col' : ''}`}>
        {isFiveLevel && <span>档位</span>}
        <span className="ob-head-price">价格</span>
        <span className="ob-head-right">
          数量{snapshot.unitLabel ? `(${snapshot.unitLabel})` : ''}
        </span>
        <span className="ob-head-right ob-head-cum">
          {barMode === 'cumulative' ? '累计' : '金额'}
        </span>
      </div>

      {/* Ladder Rows */}
      <div
        className="ob-ladder-body"
        onMouseLeave={() => setHoverTarget(null)}
      >
        {layoutMode !== 'bids' && (
          <div className="ob-side-list asks">
            {asksDescending.length === 0 ? (
              <div className="ob-empty-side">暂无卖盘挂单</div>
            ) : (
              asksDescending.map(({ row, origIdx }) =>
                renderLevelRow(row, origIdx, 'ask'),
              )
            )}
          </div>
        )}

        {/* Center Last Price & Spread Strip (also hosts fixed-height hover range summary) */}
        <div className="ob-center-strip">
          {hoverSummary ? (
            <div className="ob-hover-summary">
              <span className="ob-hover-tag">
                {hoverTarget?.side === 'bid' ? '买' : '卖'} 1~{hoverSummary.levelCount} 档
              </span>
              <span className="ob-hover-item mono">
                均价 <strong>{formatBookPrice(hoverSummary.vwap, displayPrecision)}</strong>
              </span>
              <span className="ob-hover-item mono">
                总量{' '}
                <strong>
                  {formatBookVolume(
                    hoverSummary.totalVolume,
                    snapshot.unitLabel,
                    volPrecision,
                  )}
                </strong>
              </span>
            </div>
          ) : (
            <>
              <div className={`ob-last-price mono ${lastToneClass}`}>
                <span>
                  {lastPrice !== undefined
                    ? formatBookPrice(lastPrice, displayPrecision)
                    : '--'}
                </span>
                {lastToneClass !== 'neutral' && (
                  <span className="ob-last-arrow">
                    {lastToneClass === 'up' ? '▲' : '▼'}
                  </span>
                )}
                {pricePct !== undefined && Number.isFinite(pricePct) && (
                  <span className="ob-last-pct">
                    {pricePct >= 0 ? '+' : ''}
                    {pricePct.toFixed(2)}%
                  </span>
                )}
              </div>
              <div className="ob-spread-meta mono">
                {metrics.spread !== null ? (
                  <>
                    <span className="ob-spread-label">点差</span>
                    <span>{formatBookPrice(metrics.spread, displayPrecision)}</span>
                    {metrics.spreadBps !== null && (
                      <span className="ob-spread-bps">
                        ({metrics.spreadBps < 10 ? metrics.spreadBps.toFixed(1) : Math.round(metrics.spreadBps)}bp)
                      </span>
                    )}
                  </>
                ) : (
                  <span className="ob-spread-label">点差 --</span>
                )}
              </div>
            </>
          )}
        </div>

        {layoutMode !== 'asks' && (
          <div className="ob-side-list bids">
            {bidCum.rows.length === 0 ? (
              <div className="ob-empty-side">暂无买盘挂单</div>
            ) : (
              bidCum.rows.map((row, idx) => renderLevelRow(row, idx, 'bid'))
            )}
          </div>
        )}
      </div>
    </div>
  );
};
