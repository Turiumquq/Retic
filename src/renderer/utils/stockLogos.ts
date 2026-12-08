import { useEffect, useState } from 'react';
import type { Instrument, MarketCategory, StockLogo } from '../../shared/types.js';

// One request per symbol per session; the main process also caches on disk.
const resolved = new Map<string, StockLogo | null>();
const pending = new Map<string, Promise<StockLogo | null>>();

const LOGO_MARKETS = new Set<MarketCategory>(['US', 'CN_A', 'HK', 'CRYPTO']);

function logoKey(inst: Instrument): string {
  return `${inst.market}:${inst.symbol}`;
}

function loadLogo(inst: Instrument): Promise<StockLogo | null> {
  const key = logoKey(inst);
  let job = pending.get(key);
  if (!job) {
    const api = window.tradingAPI;
    job = (api?.getStockLogo ? api.getStockLogo(inst.symbol, inst.market) : Promise.resolve(null))
      .catch(() => null)
      .then((logo) => {
        resolved.set(key, logo);
        return logo;
      });
    pending.set(key, job);
  }
  return job;
}

export function wantsStockLogo(inst: Instrument): boolean {
  return LOGO_MARKETS.has(inst.market);
}

/** Real logo for US / A 股 / 港股 / 加密货币; null while loading or when none exists. */
export function useStockLogo(inst: Instrument): StockLogo | null {
  const enabled = wantsStockLogo(inst);
  const key = logoKey(inst);
  const [logo, setLogo] = useState<StockLogo | null>(() =>
    enabled ? (resolved.get(key) ?? null) : null,
  );

  useEffect(() => {
    if (!enabled) {
      setLogo(null);
      return;
    }
    if (resolved.has(key)) {
      setLogo(resolved.get(key) ?? null);
      return;
    }
    let alive = true;
    void loadLogo(inst).then((l) => {
      if (alive) setLogo(l);
    });
    return () => {
      alive = false;
    };
    // inst is captured through key; re-run only when the identity changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, key]);

  return logo;
}
