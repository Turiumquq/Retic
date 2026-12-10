import React, { useEffect, useRef, useState } from 'react';
import { Search, Star, X } from 'lucide-react';
import { MARKET_LABELS } from '../../shared/defaults.js';
import type { Instrument, MarketCategory } from '../../shared/types.js';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../store/useAppStore.js';
import { SymbolIcon } from './SymbolIcon.js';
import { displayExchange } from '../utils/watchlistUtils.js';
import { useBackdropDismiss } from '../utils/useDismiss.js';

const MARKET_FILTERS: Array<{ key: MarketCategory | 'ALL'; label: string }> = [
  { key: 'ALL', label: '全市场' },
  { key: 'CN_A', label: 'A股' },
  { key: 'HK', label: '港股' },
  { key: 'US', label: '美股' },
  { key: 'FUTURES', label: '期货' },
  { key: 'FOREX', label: '外汇' },
  { key: 'CRYPTO', label: '加密货币' },
  { key: 'INDEX', label: '指数' },
  { key: 'LOCAL', label: '本地CSV' },
];

export const SymbolSearchModal: React.FC = () => {
  const backdropDismiss = useBackdropDismiss();
  const {
    searchOpen,
    setSearchOpen,
    activeSlotId,
    watchlist,
    setSlotInstrument,
    openInstrumentInNewTab,
    toggleWatchlist,
  } = useAppStore(
    useShallow((s) => ({
      searchOpen: s.searchOpen,
      setSearchOpen: s.setSearchOpen,
      activeSlotId: s.activeSlotId,
      watchlist: s.watchlist,
      setSlotInstrument: s.setSlotInstrument,
      openInstrumentInNewTab: s.openInstrumentInNewTab,
      toggleWatchlist: s.toggleWatchlist,
    })),
  );

  const [query, setQuery] = useState('');
  const [market, setMarket] = useState<MarketCategory | 'ALL'>('ALL');
  const [results, setResults] = useState<Instrument[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const requestIdRef = useRef(0);

  // Keep the keyboard-selected row visible while arrowing through results.
  useEffect(() => {
    const row = listRef.current?.querySelector<HTMLElement>(`[data-idx="${selectedIndex}"]`);
    row?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  useEffect(() => {
    if (!searchOpen) return;
    setSelectedIndex(0);
    setTimeout(() => inputRef.current?.focus(), 20);
  }, [searchOpen]);

  useEffect(() => {
    if (!searchOpen) return;
    let active = true;
    const reqId = ++requestIdRef.current;
    const delay = query.trim() ? 70 : 0;
    setLoading(true);

    const runSearch = async () => {
      try {
        const list = await window.tradingAPI.searchSymbols(query, market);
        if (active && requestIdRef.current === reqId) {
          setResults(list);
          setSelectedIndex(0);
        }
      } catch {
        if (active && requestIdRef.current === reqId) setResults([]);
      } finally {
        if (active && requestIdRef.current === reqId) setLoading(false);
      }
    };

    if (delay === 0) {
      void runSearch();
      return () => {
        active = false;
      };
    }

    const timer = setTimeout(() => {
      void runSearch();
    }, delay);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, market, searchOpen]);

  if (!searchOpen) return null;

  const selectInstrument = (inst: Instrument, inNewTab = false) => {
    if (inNewTab) {
      openInstrumentInNewTab(inst);
    } else {
      setSlotInstrument(activeSlotId, inst);
    }
    setSearchOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setSearchOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(results.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && results[selectedIndex]) {
      e.preventDefault();
      selectInstrument(results[selectedIndex], e.ctrlKey || e.metaKey);
    }
  };

  return (
    <div className="modal-backdrop" {...backdropDismiss(() => setSearchOpen(false))}>
      <div
        className="modal-card search-modal"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="search-modal-header">
          <Search size={16} className="search-modal-icon" />
          <input
            ref={inputRef}
            className="search-modal-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索代码或名称"
            spellCheck={false}
          />
          {loading && results.length > 0 && (
            <span
              className="search-modal-loading"
              style={{ fontSize: 'var(--ui-font-xs)', color: 'var(--text-muted)', flexShrink: 0 }}
            >
              搜索中…
            </span>
          )}
          <button
            className="tb-btn"
            onClick={() => setSearchOpen(false)}
            aria-label="关闭搜索"
          >
            <X size={16} />
          </button>
        </div>

        <div className="search-modal-filters">
          {MARKET_FILTERS.map((f) => (
            <button
              key={f.key}
              className={`pill-btn ${market === f.key ? 'active' : ''}`}
              onClick={() => {
                setMarket(f.key);
                inputRef.current?.focus();
              }}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="search-modal-results" ref={listRef}>
          {results.length === 0 ? (
            <div className="search-modal-empty">
              {loading
                ? '搜索中…'
                : query.trim()
                  ? `没有找到与“${query.trim()}”相关的品种`
                  : '输入代码或名称'}
            </div>
          ) : (
            results.map((inst, idx) => {
              const pinned = watchlist.some((w) => w.id === inst.id);
              const isSelected = idx === selectedIndex;
              const venue = displayExchange(inst);
              return (
                <div
                  key={inst.id}
                  data-idx={idx}
                  className={`search-result-row ${isSelected ? 'selected' : ''}`}
                  onClick={(e) => selectInstrument(inst, e.ctrlKey || e.metaKey)}
                  onMouseDown={(e) => {
                    if (e.button === 1) {
                      e.preventDefault();
                      selectInstrument(inst, true);
                    }
                  }}
                  onMouseMove={() => {
                    if (selectedIndex !== idx) setSelectedIndex(idx);
                  }}
                >
                  <SymbolIcon instrument={inst} size={30} />
                  <div className="search-result-main">
                    <span className="search-result-symbol">{inst.symbol}</span>
                    {inst.name && inst.name !== inst.symbol && (
                      <span className="search-result-name">{inst.name}</span>
                    )}
                  </div>
                  <span className="search-result-venue">
                    {market === 'ALL' && <span>{MARKET_LABELS[inst.market]}</span>}
                    {venue && <span className="search-result-exchange">{venue}</span>}
                  </span>
                  <button
                    className={`search-result-star ${pinned ? 'pinned' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleWatchlist(inst);
                    }}
                    aria-label={pinned ? '移出自选' : '加入自选'}
                  >
                    <Star size={16} fill={pinned ? 'currentColor' : 'none'} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
