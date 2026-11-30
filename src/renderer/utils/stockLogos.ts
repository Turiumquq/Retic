import { useEffect, useState } from 'react';
import type { Instrument, StockLogo } from '../../shared/types.js';

// One request per symbol per session; the main process also caches on disk.
const resolved = new Map<string, StockLogo | null>();
const pending = new Map<string, Promise<StockLogo | null>>();

function loadLogo(symbol: string): Promise<StockLogo | null> {
  let job = pending.get(symbol);
  if (!job) {
    const api = window.tradingAPI;
    job = (api?.getStockLogo ? api.getStockLogo(symbol) : Promise.resolve(null))
      .catch(() => null)
      .then((logo) => {
        resolved.set(symbol, logo);
        return logo;
      });
    pending.set(symbol, job);
  }
  return job;
}

export function wantsStockLogo(inst: Instrument): boolean {
  return inst.market === 'US';
}

/** Real company logo for US stocks; null while loading or when none exists. */
export function useStockLogo(inst: Instrument): StockLogo | null {
  const enabled = wantsStockLogo(inst);
  const symbol = inst.symbol;
  const [logo, setLogo] = useState<StockLogo | null>(() =>
    enabled ? (resolved.get(symbol) ?? null) : null,
  );

  useEffect(() => {
    if (!enabled) {
      setLogo(null);
      return;
    }
    if (resolved.has(symbol)) {
      setLogo(resolved.get(symbol) ?? null);
      return;
    }
    let alive = true;
    void loadLogo(symbol).then((l) => {
      if (alive) setLogo(l);
    });
    return () => {
      alive = false;
    };
  }, [enabled, symbol]);

  return logo;
}
