import React, { useMemo } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import {
  formatBookPrice,
  formatBookVolume,
} from '../../../shared/orderBookUtils.js';
import type { TradeTick } from '../../../shared/types.js';

interface RecentTradesSectionProps {
  trades: TradeTick[];
  precision: number;
  unitLabel: string;
  volumePrecision?: number;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  /** Extra height taken from the order book above (its unused space). */
  extraHeight?: number;
}

function formatTickTime(tick: TradeTick): string {
  if (tick.timeText) return tick.timeText;
  const d = new Date(tick.time);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export const RecentTradesSection: React.FC<RecentTradesSectionProps> = ({
  trades,
  precision,
  unitLabel,
  volumePrecision,
  collapsed,
  onToggleCollapsed,
  extraHeight = 0,
}) => {
  const medianVol = useMemo(() => {
    if (trades.length < 4) return 0;
    const sorted = trades.map((t) => t.volume).sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)] ?? 0;
  }, [trades]);

  return (
    <div
      className={`ob-trades-section ${collapsed ? 'is-collapsed' : ''}`}
      style={
        extraHeight > 0 && !collapsed
          ? ({ '--ob-trades-extra': `${extraHeight}px` } as React.CSSProperties)
          : undefined
      }
    >
      <button
        type="button"
        className="ob-trades-head"
        onClick={onToggleCollapsed}
      >
        <div className="ob-trades-head-left">
          <span>逐笔成交</span>
          {trades.length > 0 && (
            <span className="ob-trades-count mono">{trades.length}</span>
          )}
        </div>
        {collapsed ? (
          <ChevronUp size={13} color="var(--text-muted)" />
        ) : (
          <ChevronDown size={13} color="var(--text-muted)" />
        )}
      </button>

      {!collapsed && (
        <div className="ob-trades-body">
          <div className="ob-trades-cols">
            <span>时间</span>
            <span className="ob-head-right">价格</span>
            <span className="ob-head-right">
              数量{unitLabel ? `(${unitLabel})` : ''}
            </span>
          </div>

          {trades.length === 0 ? (
            <div className="ob-trades-empty">暂无最近成交明细</div>
          ) : (
            <div className="ob-trades-list">
              {trades.slice(0, 40).map((tick) => {
                const priceText = formatBookPrice(tick.price, precision);
                const volText = formatBookVolume(
                  tick.volume,
                  unitLabel,
                  volumePrecision,
                );
                const isWhale = medianVol > 0 && tick.volume >= medianVol * 3;
                const sideClass =
                  tick.side === 'buy'
                    ? 'buy'
                    : tick.side === 'sell'
                      ? 'sell'
                      : 'neutral';

                return (
                  <div
                    key={tick.id}
                    className={`ob-trade-row ${isWhale ? 'is-whale' : ''}`}
                  >
                    <span className="ob-trade-time mono">
                      {formatTickTime(tick)}
                    </span>
                    <span className={`ob-trade-price mono ${sideClass}`}>
                      {priceText}
                    </span>
                    <span className="ob-trade-vol mono">
                      {volText}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
