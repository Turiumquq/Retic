import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  aggregateOrderBookLevels,
  computeTickSteps,
  filterUsableTickSteps,
  holdLevelCount,
  type LevelCountHold,
} from '../../../shared/orderBookUtils.js';
import type { OrderBookSnapshot, OrderBookUpdate } from '../../../shared/types.js';
import { useAppStore } from '../../store/useAppStore.js';
import { getEffectivePrecision } from '../../utils/watchlistUtils.js';
import { OrderBookBboCard } from './OrderBookBboCard.js';
import { OrderBookHeader } from './OrderBookHeader.js';
import {
  OrderBookLadder,
  type OrderBookBarMode,
  type OrderBookLayoutMode,
} from './OrderBookLadder.js';
import { RecentTradesSection } from './RecentTradesSection.js';

const SIDEBAR_ORDERBOOK_SUB_ID = 'sidebar-orderbook';
const MIN_GROUPED_LEVELS = 5;

// Price grouping picked per instrument, kept across instrument and tab switches and restarts.
const TICK_STEP_STORAGE_KEY = 'retic.orderBookTickStep';

function loadTickStepMemory(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(TICK_STEP_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

const tickStepMemory = loadTickStepMemory();

function rememberTickStep(instrumentId: string, step: number): void {
  tickStepMemory[instrumentId] = step;
  try {
    window.localStorage.setItem(TICK_STEP_STORAGE_KEY, JSON.stringify(tickStepMemory));
  } catch {
    // storage full or unavailable: keep the in-memory choice
  }
}

function formatTickOption(step: number): string {
  if (step >= 1) return String(step);
  return step.toFixed(8).replace(/0+$/, '').replace(/\.$/, '');
}

const LayoutGlyph: React.FC<{ mode: OrderBookLayoutMode }> = ({ mode }) => {
  if (mode === 'both') {
    return (
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        <rect x="1" y="1.5" width="10" height="2" rx="0.5" fill="var(--down-color)" />
        <rect x="1" y="4.5" width="7" height="1.5" rx="0.5" fill="var(--down-color)" opacity="0.7" />
        <rect x="1" y="7" width="7" height="1.5" rx="0.5" fill="var(--up-color)" opacity="0.7" />
        <rect x="1" y="9.2" width="10" height="2" rx="0.5" fill="var(--up-color)" />
      </svg>
    );
  }
  if (mode === 'bids') {
    return (
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        <rect x="1" y="1.5" width="10" height="2" rx="0.5" fill="var(--up-color)" />
        <rect x="1" y="5" width="8" height="2" rx="0.5" fill="var(--up-color)" opacity="0.8" />
        <rect x="1" y="8.5" width="6" height="2" rx="0.5" fill="var(--up-color)" opacity="0.6" />
      </svg>
    );
  }
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <rect x="1" y="1.5" width="10" height="2" rx="0.5" fill="var(--down-color)" />
      <rect x="1" y="5" width="8" height="2" rx="0.5" fill="var(--down-color)" opacity="0.8" />
      <rect x="1" y="8.5" width="6" height="2" rx="0.5" fill="var(--down-color)" opacity="0.6" />
    </svg>
  );
};

export const OrderBookSidebarPanel: React.FC = () => {
  const {
    slots,
    activeSlotId,
    quotes,
    watchlistMeta,
    openSettingsAt,
  } = useAppStore(
    useShallow((s) => ({
      slots: s.slots,
      activeSlotId: s.activeSlotId,
      quotes: s.quotes,
      watchlistMeta: s.watchlistMeta,
      openSettingsAt: s.openSettingsAt,
    })),
  );

  const activeSlot = slots.find((s) => s.slotId === activeSlotId) ?? slots[0];
  const activeInst = activeSlot.instrument;
  const activeQuote = quotes[activeInst.id];
  const precision = getEffectivePrecision(activeInst, watchlistMeta[activeInst.id]);

  const [status, setStatus] = useState<'loading' | 'ready' | 'unsupported' | 'error'>('loading');
  const [snapshot, setSnapshot] = useState<OrderBookSnapshot | null>(null);
  const [unsupportedInfo, setUnsupportedInfo] = useState<{
    reason: string;
    hint?: string;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryEpoch, setRetryEpoch] = useState(0);

  const [layoutMode, setLayoutMode] = useState<OrderBookLayoutMode>('both');
  const [barMode, setBarMode] = useState<OrderBookBarMode>('cumulative');
  const [tradesCollapsed, setTradesCollapsed] = useState(false);
  const [tradesExtra, setTradesExtra] = useState(0);

  const refPrice = snapshot?.lastPrice ?? activeQuote?.price ?? snapshot?.bids[0]?.price;
  const tickSteps = useMemo(
    () => computeTickSteps(precision, refPrice),
    [precision, refPrice],
  );
  const [selectedTickStep, setSelectedTickStep] = useState<number>(
    () => tickStepMemory[activeInst.id] ?? tickSteps[0],
  );

  useEffect(() => {
    setSelectedTickStep(tickStepMemory[activeInst.id] ?? tickSteps[0]);
  }, [activeInst.id, tickSteps[0]]);

  useEffect(() => {
    setStatus('loading');
    setSnapshot(null);
    setUnsupportedInfo(null);
    setErrorMsg(null);
    // The next book measures from scratch.
    setTradesExtra(0);

    const api = window.tradingAPI;
    if (!api?.subscribeOrderBook || !api?.onOrderBookUpdate) {
      setStatus('error');
      setErrorMsg('当前环境不支持盘口订阅接口');
      return;
    }

    // While the window is minimized only the newest book is kept, and drawn once it is back.
    let unseen: OrderBookUpdate | null = null;
    const apply = (payload: OrderBookUpdate) => {
      if (payload.subId !== SIDEBAR_ORDERBOOK_SUB_ID) return;
      if (document.visibilityState === 'hidden') {
        unseen = payload;
        return;
      }
      if (payload.status === 'ready') {
        if (payload.snapshot.instrumentId !== activeInst.id) return;
        setSnapshot(payload.snapshot);
        setStatus('ready');
        setErrorMsg(null);
      } else if (payload.status === 'unsupported') {
        setUnsupportedInfo({ reason: payload.reason, hint: payload.hint });
        setStatus('unsupported');
      } else if (payload.status === 'error') {
        setErrorMsg(payload.message);
        setStatus('error');
      }
    };
    const onVisible = () => {
      const latest = unseen;
      unseen = null;
      if (latest) apply(latest);
    };
    const offUpdate = api.onOrderBookUpdate(apply);
    document.addEventListener('visibilitychange', onVisible);

    void api.subscribeOrderBook(SIDEBAR_ORDERBOOK_SUB_ID, activeInst);

    return () => {
      offUpdate();
      document.removeEventListener('visibilitychange', onVisible);
      void api.unsubscribeOrderBook(SIDEBAR_ORDERBOOK_SUB_ID);
    };
  }, [activeInst, retryEpoch]);

  // Rows a side at the native tick, counted only as far as needed to tell a thin book:
  // one that merging prices would leave with fewer than MIN_GROUPED_LEVELS.
  const depthHold = useRef<LevelCountHold>({ key: '', peaks: [] });
  const depth = useMemo(() => {
    if (!snapshot) return 0;
    const count = (side: 'bid' | 'ask') =>
      aggregateOrderBookLevels(
        side === 'bid' ? snapshot.bids : snapshot.asks,
        tickSteps[0],
        side,
        MIN_GROUPED_LEVELS + 1,
        false,
      ).length;
    return holdLevelCount(
      depthHold.current,
      activeInst.id,
      Math.max(count('bid'), count('ask')),
      Date.now(),
    );
  }, [snapshot, tickSteps, activeInst.id]);
  const thin = depth <= MIN_GROUPED_LEVELS;
  const oneLevel = depth <= 1;

  const effectiveStep =
    !thin && tickSteps.includes(selectedTickStep) ? selectedTickStep : tickSteps[0];
  // One-level feeds with trades keep the ladder, so losing the second level changes nothing else.
  const showLadder =
    snapshot !== null && (snapshot.depthKind !== 'bbo' || Boolean(snapshot.supportsTrades));

  // Hide grouping steps the available depth cannot fill (they collapse into 1–2 rows).
  const tickOptions = useMemo(() => {
    if (!snapshot || snapshot.depthKind !== 'l2') return tickSteps;
    const usable = filterUsableTickSteps(tickSteps, snapshot.bids, snapshot.asks, MIN_GROUPED_LEVELS);
    return usable.includes(effectiveStep)
      ? usable
      : [...usable, effectiveStep].sort((a, b) => a - b);
  }, [tickSteps, snapshot, effectiveStep]);

  return (
    <div className="ob-panel-shell">
      <OrderBookHeader
        instrument={activeInst}
        snapshot={snapshot}
        loading={status === 'loading'}
      />

      {status === 'loading' && !snapshot && (
        <div className="ob-skeleton-wrap" aria-busy="true">
          <div className="ob-skel-bar" style={{ height: 22 }} />
          <div className="ob-skel-rows">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div key={`ask-${idx}`} className="ob-skel-row" />
            ))}
          </div>
          <div className="ob-skel-bar" style={{ height: 30 }} />
          <div className="ob-skel-rows">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div key={`bid-${idx}`} className="ob-skel-row" />
            ))}
          </div>
        </div>
      )}

      {status === 'unsupported' && unsupportedInfo && (
        <div className="ob-state-card">
          <div className="ob-state-title">{unsupportedInfo.reason}</div>
          {unsupportedInfo.hint && (
            <div className="ob-state-hint">{unsupportedInfo.hint}</div>
          )}
          <button
            type="button"
            className="pill-btn ob-state-btn"
            onClick={() => openSettingsAt('data')}
          >
            <span>数据源设置</span>
          </button>
        </div>
      )}

      {status === 'error' && !snapshot && (
        <div className="ob-state-card">
          <div className="ob-state-title">盘口加载失败</div>
          <div className="ob-state-hint">{errorMsg || '连接超时'}</div>
          <button
            type="button"
            className="pill-btn ob-state-btn"
            onClick={() => setRetryEpoch((n) => n + 1)}
          >
            <span>重新连接</span>
          </button>
        </div>
      )}

      {snapshot && !showLadder && (
        <div className="ob-scroll-area">
          <OrderBookBboCard
            instrument={activeInst}
            snapshot={snapshot}
            precision={precision}
            activeQuote={activeQuote}
            onOpenDataSettings={() => openSettingsAt('data')}
          />
        </div>
      )}

      {snapshot && showLadder && (
        <>
          {!oneLevel && (
            <div className="ob-controls-bar">
              <div className="ob-layout-switch" role="group" aria-label="盘口方向视图">
                {(['both', 'bids', 'asks'] as OrderBookLayoutMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={`ob-ctrl-icon-btn ${layoutMode === mode ? 'active' : ''}`}
                    onClick={() => setLayoutMode(mode)}
                    data-tip={
                      mode === 'both'
                        ? '双边'
                        : mode === 'bids'
                          ? '仅看买盘'
                          : '仅看卖盘'
                    }
                  >
                    <LayoutGlyph mode={mode} />
                  </button>
                ))}
              </div>

              <div className="ob-controls-right">
                <div className="ob-bar-mode-switch" role="group" aria-label="深度条基准">
                  <button
                    type="button"
                    className={`ob-mini-tab ${barMode === 'cumulative' ? 'active' : ''}`}
                    onClick={() => setBarMode('cumulative')}
                  >
                    累计
                  </button>
                  <button
                    type="button"
                    className={`ob-mini-tab ${barMode === 'single' ? 'active' : ''}`}
                    onClick={() => setBarMode('single')}
                  >
                    单档
                  </button>
                </div>

                {snapshot.depthKind !== 'l1_5' && !thin && (
                  <select
                    className="ob-tick-select mono"
                    value={effectiveStep}
                    onChange={(e) => {
                      const step = Number(e.target.value);
                      setSelectedTickStep(step);
                      rememberTickStep(activeInst.id, step);
                    }}
                    aria-label="价格聚合精度"
                  >
                    {tickOptions.map((step) => (
                      <option key={step} value={step}>
                        {formatTickOption(step)}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          )}

          <OrderBookLadder
            instrument={activeInst}
            snapshot={snapshot}
            precision={precision}
            activeQuote={activeQuote}
            layoutMode={oneLevel ? 'both' : layoutMode}
            barMode={oneLevel ? 'single' : barMode}
            tickStep={effectiveStep}
            thin={thin}
            onSpareHeight={
              snapshot.supportsTrades && !tradesCollapsed ? setTradesExtra : undefined
            }
          />

          {snapshot.supportsTrades && (
            <RecentTradesSection
              trades={snapshot.trades ?? []}
              precision={precision}
              unitLabel={snapshot.unitLabel}
              volumePrecision={activeInst.volumePrecision}
              collapsed={tradesCollapsed}
              onToggleCollapsed={() => {
                // The ladder re-measures from scratch when the section opens or closes.
                setTradesExtra(0);
                setTradesCollapsed((v) => !v);
              }}
              extraHeight={tradesExtra}
            />
          )}
        </>
      )}
    </div>
  );
};
