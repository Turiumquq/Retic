import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import type { Instrument } from '../../shared/types.js';
import type { SimFill, SimStats } from '../utils/replay.js';
import { useBackdropDismiss } from '../utils/useDismiss.js';

export interface ReplaySummary {
  instrument: Instrument;
  precision: number;
  fills: SimFill[];
  stats: SimStats;
}

const pad = (n: number) => String(n).padStart(2, '0');

function formatFillTime(f: SimFill): string {
  const d = new Date(f.time);
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return f.dateOnly ? date : `${date} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function signed(v: number, digits: number): string {
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}`;
}

const tone = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : '');

/** Results of the simulated trades in one replay session. */
export const ReplaySummaryModal: React.FC<{ summary: ReplaySummary; onClose: () => void }> = ({
  summary,
  onClose,
}) => {
  const backdropDismiss = useBackdropDismiss();
  const { stats, fills, precision, instrument } = summary;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" {...backdropDismiss(onClose)}>
      <div className="modal-card replay-summary" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>回放交易 · {instrument.name || instrument.symbol}</span>
          <button type="button" className="tb-btn" onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </div>
        <div className="replay-summary-stats">
          <div>
            <span>总盈亏</span>
            <b className={`mono ${tone(stats.total)}`}>{signed(stats.total, precision)}</b>
          </div>
          <div>
            <span>胜率</span>
            <b className="mono">{stats.winRate === null ? '—' : `${(stats.winRate * 100).toFixed(0)}%`}</b>
          </div>
          <div>
            <span>平仓笔数</span>
            <b className="mono">{stats.closes}</b>
          </div>
          <div>
            <span>最大回撤</span>
            <b className="mono">{stats.maxDrawdown.toFixed(precision)}</b>
          </div>
        </div>
        <div className="modal-body replay-summary-body">
          <table className="replay-summary-table">
            <thead>
              <tr>
                <th>时间</th>
                <th>方向</th>
                <th className="num">数量</th>
                <th className="num">价格</th>
                <th className="num">平仓盈亏</th>
              </tr>
            </thead>
            <tbody>
              {fills.map((f, i) => (
                <tr key={i}>
                  <td className="mono">{formatFillTime(f)}</td>
                  <td className={f.side === 'buy' ? 'up' : 'down'}>{f.side === 'buy' ? '买入' : '卖出'}</td>
                  <td className="num mono">{f.qty}</td>
                  <td className="num mono">{f.price.toFixed(precision)}</td>
                  <td className={`num mono ${tone(f.realized ?? 0)}`}>
                    {f.realized === undefined ? '' : signed(f.realized, precision)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
