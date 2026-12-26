import React, { useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  aggregateOrderBookLevels,
  computeBookMetrics,
  computeCumulativeLevels,
  fitOrderBookLevels,
  holdLevelCount,
  orderBookSpareHeight,
  formatBookPrice,
  formatBookSpread,
  formatBookVolume,
  formatSpreadBps,
  type CumulativeBookLevel,
  type LevelCountHold,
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
  /** Too few levels to group: every price stays its own row. */
  thin: boolean;
  /** Receives the height left below the last row, so the section below can take it. */
  onSpareHeight?: (px: number) => void;
}

/** Rows kept per side when scrolling; local crypto books can hold thousands of levels. */
const MAX_SCROLL_LEVELS = 200;

/** Room for the "no orders" line, in rows. */
const EMPTY_SIDE_ROWS = 2;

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
  thin,
  onSpareHeight,
}) => {
  const isFiveLevel = snapshot.depthKind === 'l1_5';
  const fitMode = layoutMode === 'both' ? 'both' : 'single';

  // Up to as many levels as fit the panel; whatever is left under the last row goes
  // to the trades section below, so there is no gap and no scrollbar.
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [fittedLevels, setFittedLevels] = useState(() => fitOrderBookLevels(0, 0, 0, fitMode));
  const [rowHeight, setRowHeight] = useState(22);
  const spareRef = useRef(0);
  const onSpareRef = useRef(onSpareHeight);
  onSpareRef.current = onSpareHeight;
  const givesSpare = Boolean(onSpareHeight);
  const maxLevels = isFiveLevel ? 5 : fittedLevels;

  const displayPrecision = isFiveLevel
    ? precision
    : Math.max(0, Math.min(precision, getDecimalsFromStep(tickStep, precision)));

  // L2 books keep every level: the fitted count is what shows without scrolling,
  // and each side scrolls outward from the spread to reach the rest.
  const isScrollable = !isFiveLevel;
  const { bids, asks } = useMemo(() => {
    if (!isFiveLevel) {
      return {
        bids: aggregateOrderBookLevels(snapshot.bids, tickStep, 'bid', MAX_SCROLL_LEVELS, !thin),
        asks: aggregateOrderBookLevels(snapshot.asks, tickStep, 'ask', MAX_SCROLL_LEVELS, !thin),
      };
    }
    return {
      bids: snapshot.bids.slice(0, maxLevels),
      asks: snapshot.asks.slice(0, maxLevels),
    };
  }, [snapshot.bids, snapshot.asks, isFiveLevel, tickStep, thin, maxLevels]);

  const bidCum = useMemo(() => computeCumulativeLevels(bids, bids.length), [bids]);
  const askCum = useMemo(() => computeCumulativeLevels(asks, asks.length), [asks]);
  const metrics = useMemo(
    () => computeBookMetrics(bids, asks, Math.max(bids.length, asks.length)),
    [bids, asks],
  );

  // Bars scale to the levels in view before scrolling, so the default view reads
  // the same however deep the book is; deeper rows simply fill their bar.
  const denom = useMemo(() => {
    const inView = (rows: CumulativeBookLevel[]) => {
      const shown = rows.slice(0, maxLevels);
      if (shown.length === 0) return 0;
      return barMode === 'cumulative'
        ? shown[shown.length - 1].cumulative
        : Math.max(...shown.map((r) => r.volume));
    };
    const bidMax = layoutMode === 'asks' ? 0 : inView(bidCum.rows);
    const askMax = layoutMode === 'bids' ? 0 : inView(askCum.rows);
    return Math.max(bidMax, askMax, 1e-9);
  }, [layoutMode, barMode, bidCum, askCum, maxLevels]);

  const listKey = `${instrument.id}|${tickStep}`;

  // Each side is as tall as the levels it has, up to what fits.
  const askHold = useRef<LevelCountHold>({ key: '', peaks: [] });
  const bidHold = useRef<LevelCountHold>({ key: '', peaks: [] });
  const now = Date.now();
  const askNeeds = Math.max(
    holdLevelCount(askHold.current, listKey, asks.length, now),
    asks.length === 0 ? EMPTY_SIDE_ROWS : 0,
  );
  const bidNeeds = Math.max(
    holdLevelCount(bidHold.current, listKey, bids.length, now),
    bids.length === 0 ? EMPTY_SIDE_ROWS : 0,
  );
  const listHeight = (needs: number) => ({ height: Math.min(needs, maxLevels) * rowHeight });

  // Each scrollable side fades its outer edge while more levels lie beyond it. Worked out from
  // the row count: reading scrollHeight here would lay out the whole book on every push.
  const scrolled = useRef({ key: listKey, bid: 0, ask: 0 });
  if (scrolled.current.key !== listKey) scrolled.current = { key: listKey, bid: 0, ask: 0 };
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const moreBeyond = (side: 'bid' | 'ask') => {
    const [count, needs] = side === 'ask' ? [asks.length, askNeeds] : [bids.length, bidNeeds];
    const beyond = (count - Math.min(needs, maxLevels)) * rowHeight;
    return isScrollable && beyond - scrolled.current[side] > 1;
  };
  const onSideScroll = (side: 'bid' | 'ask') => (e: React.UIEvent<HTMLDivElement>) => {
    const before = moreBeyond(side);
    scrolled.current[side] = Math.abs(e.currentTarget.scrollTop);
    if (moreBeyond(side) !== before) redraw();
  };
  // A side hidden by the layout switch comes back unscrolled.
  const forgetScroll = useRef({
    bid: (el: HTMLDivElement | null) => {
      if (!el) scrolled.current.bid = 0;
    },
    ask: (el: HTMLDivElement | null) => {
      if (!el) scrolled.current.ask = 0;
    },
  }).current;

  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    if (!givesSpare) spareRef.current = 0;
    const measure = () => {
      const row = body.querySelector<HTMLElement>('.ob-row');
      const strip = body.querySelector<HTMLElement>('.ob-center-strip');
      const rowHeight = row?.offsetHeight || 22;
      const stripHeight = strip?.offsetHeight ?? 32;
      // Count the height already handed below, so giving it away doesn't change the fit.
      const available = body.clientHeight + spareRef.current;
      const levels = isFiveLevel
        ? 5
        : fitOrderBookLevels(available, rowHeight, stripHeight, fitMode);
      setFittedLevels(levels);
      setRowHeight(rowHeight);
      if (!onSpareRef.current) return;
      const rows =
        (layoutMode === 'bids' ? 0 : Math.min(askNeeds, levels)) +
        (layoutMode === 'asks' ? 0 : Math.min(bidNeeds, levels));
      const spare = orderBookSpareHeight(available, rowHeight, stripHeight, rows);
      if (spare !== spareRef.current) {
        spareRef.current = spare;
        onSpareRef.current(spare);
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(body);
    return () => ro.disconnect();
  }, [layoutMode, fitMode, isFiveLevel, givesSpare, askNeeds, bidNeeds]);

  const midPrice =
    metrics.bestBid !== null && metrics.bestAsk !== null
      ? (metrics.bestBid + metrics.bestAsk) / 2
      : metrics.bestBid ?? metrics.bestAsk ?? undefined;

  // A last trade outside the current best bid/ask is from an earlier session (e.g.
  // the regular close while the overnight book trades), so the book mid stands in.
  const rawLast = snapshot.lastPrice ?? activeQuote?.price;
  const lastIsStale =
    rawLast !== undefined &&
    metrics.bestBid !== null &&
    metrics.bestAsk !== null &&
    (rawLast < metrics.bestBid || rawLast > metrics.bestAsk);
  const lastPrice = rawLast === undefined || lastIsStale ? midPrice : rawLast;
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
        className={`ob-row ${side} ${isFiveLevel ? 'has-level-col' : ''}`}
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
      <div className="ob-ladder-body" ref={bodyRef}>
        {layoutMode !== 'bids' && (
          <div
            key={`ask|${listKey}`}
            ref={forgetScroll.ask}
            onScroll={isScrollable ? onSideScroll('ask') : undefined}
            className={`ob-side-list asks ${isScrollable ? 'scroll' : ''} ${moreBeyond('ask') ? 'more' : ''}`}
            style={listHeight(askNeeds)}
          >
            {askCum.rows.length === 0 ? (
              <div className="ob-empty-side">暂无卖盘挂单</div>
            ) : (
              askCum.rows.map((row, idx) => renderLevelRow(row, idx, 'ask'))
            )}
          </div>
        )}

        {/* Center Last Price & Spread Strip */}
        <div className="ob-center-strip">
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
                <span>{formatBookSpread(metrics.spread, displayPrecision)}</span>
                {metrics.spreadBps !== null && (
                  <span className="ob-spread-bps">
                    ({formatSpreadBps(metrics.spreadBps)}bp)
                  </span>
                )}
              </>
            ) : (
              <span className="ob-spread-label">点差 --</span>
            )}
          </div>
        </div>

        {layoutMode !== 'asks' && (
          <div
            key={`bid|${listKey}`}
            ref={forgetScroll.bid}
            onScroll={isScrollable ? onSideScroll('bid') : undefined}
            className={`ob-side-list bids ${isScrollable ? 'scroll' : ''} ${moreBeyond('bid') ? 'more' : ''}`}
            style={listHeight(bidNeeds)}
          >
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
