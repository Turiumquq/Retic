import type { LiveBatch, LiveItem } from '../src/shared/types.js';

/**
 * Live market data on its way to one window, at most one batch at a time.
 *
 * Every push costs the page a render. Sent one by one, pushes that arrive faster than the page
 * draws queue up in it without limit, and the window stays blank until they are worked off (seen
 * after a night in the background, 2026-12-23). So the next batch waits until the page has drawn
 * the last one, and meanwhile only the newest state of each bar, quote and order book is kept.
 */
export interface LivePusherOptions {
  send: (batch: LiveBatch) => void;
  /** Returns a function that cancels the timer. */
  setTimer?: (fn: () => void, ms: number) => () => void;
}

/** Rest between two batches, so live data never takes the whole page. */
export const LIVE_PUSH_GAP_MS = 100;

/** Across all windows and reloads, so a late receipt from an old page matches nothing. */
let lastSeq = 0;

/** Items with the same key replace each other. */
function itemKey(item: LiveItem): string {
  switch (item.channel) {
    case 'market:kline-update':
      return `${item.payload.subId}|bar|${item.payload.candle.timestamp}`;
    case 'market:kline-reset':
      return `${item.payload.subId}|reset`;
    case 'market:orderbook-update':
      return `${item.payload.subId}|book`;
    case 'market:quote-update':
      // A price-only quote updates the full one before it instead of standing in for it.
      return `quote|${item.payload.id}|${item.payload.priceOnly ? (item.payload.extendedSession ?? 'price') : 'full'}`;
  }
}

export function createLivePusher(options: LivePusherOptions) {
  const setTimer =
    options.setTimer ??
    ((fn: () => void, ms: number) => {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    });
  const pending = new Map<string, LiveItem>();
  /** The batch the page has not drawn yet. */
  let inFlight: number | null = null;
  let cancelTimer: (() => void) | null = null;

  function flush(): void {
    cancelTimer = null;
    if (inFlight !== null || pending.size === 0) return;
    const items = [...pending.values()];
    pending.clear();
    inFlight = ++lastSeq;
    options.send({ seq: inFlight, items });
  }

  function flushIn(ms: number): void {
    if (inFlight === null && !cancelTimer) cancelTimer = setTimer(flush, ms);
  }

  /** Forgets what still waits for a subscription: its id is reused for the next symbol. */
  function drop(subId: string): void {
    for (const key of [...pending.keys()]) if (key.startsWith(`${subId}|`)) pending.delete(key);
  }

  return {
    push(item: LiveItem): void {
      // The page reloads the whole series: bars from before that are void.
      if (item.channel === 'market:kline-reset') drop(item.payload.subId);
      const key = itemKey(item);
      // Newest last: a price-only quote must follow the full quote it was sent after.
      pending.delete(key);
      pending.set(key, item);
      // Not at once: a tick sends its bar and its quote one after the other.
      flushIn(0);
    },

    /** The page has drawn this batch. */
    received(seq: number): void {
      if (seq !== inFlight) return;
      inFlight = null;
      // Rests even with nothing waiting, so the next push cannot follow at once.
      flushIn(LIVE_PUSH_GAP_MS);
    },

    drop,

    /** The page is gone: nothing waits for its receipt. */
    reset(): void {
      cancelTimer?.();
      cancelTimer = null;
      pending.clear();
      inFlight = null;
    },
  };
}

export type LivePusher = ReturnType<typeof createLivePusher>;
