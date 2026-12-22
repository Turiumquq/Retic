import { createDefaultState } from '../../src/shared/defaults.js';
import type { Candle, Instrument, KlineRequestParams, PersistedState, SavedDrawing } from '../../src/shared/types.js';

const inst = (symbol: string): Instrument => ({
  id: `105.${symbol}`,
  symbol,
  name: symbol,
  market: 'US',
  source: 'eastmoney',
  secid: `105.${symbol}`,
  pricePrecision: 2,
  volumePrecision: 0,
});
const line = (id: string, value: number): SavedDrawing => ({
  id,
  name: 'horizontalStraightLine',
  points: [{ timestamp: Date.UTC(2026, 11, 21, 15), value }],
});

/** Same price range for every symbol and timeframe, so lines sit at the same height. */
function bars(params: KlineRequestParams): Candle[] {
  if (params.endTime !== undefined) return [];
  const min = { '1m': 1, '5m': 5, '15m': 15, '1h': 60, '1d': 1440 }[params.timeframe as string] ?? 5;
  const end = Date.UTC(2026, 11, 21, 20);
  return Array.from({ length: 300 }, (_, i) => {
    const close = 100 + Math.sin(i / 6) * 10;
    const open = 100 + Math.sin((i - 1) / 6) * 10;
    return {
      timestamp: end - (299 - i) * min * 60_000,
      open,
      close,
      high: Math.max(open, close) + 0.5,
      low: Math.min(open, close) - 0.5,
      volume: 1000,
    };
  });
}

const [A, B, C] = ['AAA', 'BBB', 'CCC'].map(inst);
const state: PersistedState = createDefaultState();
const list = [A, B, C];
state.watchlist = list;
state.watchlists = [{ ...state.watchlists![0], instruments: list }];
state.activeWatchlistId = state.watchlists[0].id;
const slot = { ...state.slots[0], instrument: A, timeframe: '5m' as const, indicators: [] };
state.slots = [slot];
state.tabs = [{ ...state.tabs![0], layout: '1', slots: [slot], activeSlotId: slot.slotId }];
state.activeTabId = state.tabs[0].id;
state.sharedIndicators = [];
state.settings = { ...state.settings, theme: 'light', usRegularHoursOnly: false, mt5Enabled: false, futuEnabled: false };
state.drawings = {
  [A.id]: [line('a1', 104), line('a2', 97)],
  [B.id]: [line('b1', 101)],
  [C.id]: [line('c1', 101)],
};

const e2e = {
  saved: structuredClone(state.drawings),
  /** Symbols whose bars are held back until `release()`. */
  hold: new Set<string>(),
  /** Symbols whose bars fail to load. */
  fail: new Set<string>(),
  waiting: [] as Array<() => void>,
  release() {
    e2e.hold.clear();
    for (const go of e2e.waiting.splice(0)) go();
  },
};

const api: Record<string, unknown> = {
  windowId: 'main',
  initialTheme: 'light',
  loadState: async () => state,
  saveState: async (patch: Partial<PersistedState>) => {
    if (patch.drawings) e2e.saved = structuredClone(patch.drawings);
  },
  saveStateSync: () => true,
  getKlines: async (params: KlineRequestParams) => {
    const { symbol } = params.instrument;
    if (e2e.hold.has(symbol)) await new Promise<void>((go) => e2e.waiting.push(go));
    if (e2e.fail.has(symbol)) throw new Error('offline');
    return bars(params);
  },
  // As reset for the US pre-open window: open / high / low back to 0.
  getQuotes: async () => ({
    [A.id]: {
      id: A.id, symbol: A.symbol, name: A.name, price: 50.89, prevClose: 50.89,
      change: 0, changePercent: 0, open: 0, high: 0, low: 0, volume: 0, updatedAt: Date.now(),
    },
  }),
  searchSymbols: async () => [],
  checkHealth: async () => [],
  isWindowMaximized: async () => false,
};
const offline = async () => {
  throw new Error('offline');
};
// Everything else: listeners return an unsubscribe function, data requests fail, calls do nothing.
(window as unknown as Record<string, unknown>).tradingAPI = new Proxy(api, {
  get: (target, key: string) => {
    if (key in target) return target[key];
    if (/^on[A-Z]/.test(key)) return () => () => {};
    return /^get[A-Z]/.test(key) ? offline : async () => null;
  },
});
(window as unknown as Record<string, unknown>).__e2e = e2e;
