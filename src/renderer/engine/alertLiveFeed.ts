import type { Candle, Instrument, Timeframe } from '../../shared/types.js';

/** A symbol + timeframe that a live alert condition reads. */
export interface LiveSeries {
  key: string;
  instrument: Instrument;
  timeframe: Timeframe;
  fqt: 0 | 1 | 2;
}

export interface AlertLiveFeedOptions {
  subscribe: (subId: string, series: LiveSeries) => void;
  unsubscribe: (subId: string) => void;
  /** Judges the live alerts of a series on its bars, the forming one last. */
  judge: (key: string, bars: Candle[]) => Promise<void>;
  /** Asks for the exchange's own bars of a series: at the start and after each bar's end. */
  refresh: (key: string) => void;
  now?: () => number;
  /** Returns a function that cancels the timer. */
  setTimer?: (fn: () => void, ms: number) => () => void;
}

/** A series is judged at most this often. */
const MIN_GAP_MS = 1000;
/** Share of one core judging a series may use: heavy scripts are judged less often. */
const MAX_SHARE = 0.05;
/** Never less often than the periodic check. */
const MAX_GAP_MS = 15_000;
/** The exchange needs a moment to settle a bar that just ended. */
const BAR_END_DELAY_MS = 1500;
/** Fetched bars can lack the newest one (cache, a local clock running behind): ask again. */
const REFETCH_DELAY_MS = 2000;
const MAX_REFETCHES = 3;
/** A pushed bar older than this no longer overrides a fetched one. */
const PUSH_FRESH_MS = 5000;

interface FeedState {
  series: LiveSeries;
  subId: string;
  /** Null until the first fetch: pushes carry only the forming bar. */
  bars: Candle[] | null;
  pushed: { candle: Candle; at: number } | null;
  judging: boolean;
  dirty: boolean;
  lastEnd: number;
  gap: number;
  cancelJudge: (() => void) | null;
  cancelRefresh: (() => void) | null;
  refetches: number;
}

/** Bars with the forming one brought up to date from the stream. */
function mergePushed(bars: Candle[], pushed: Candle, fresh: boolean): Candle[] {
  const last = bars[bars.length - 1];
  if (pushed.timestamp < last.timestamp) return bars;
  if (pushed.timestamp > last.timestamp) return [...bars, pushed];
  return [
    ...bars.slice(0, -1),
    {
      ...(fresh ? pushed : last),
      high: Math.max(last.high, pushed.high),
      low: Math.min(last.low, pushed.low),
    },
  ];
}

/**
 * Keeps the bars that live alerts read up to date from the K line stream the charts use, and has
 * the alerts judged as bars change instead of waiting for the periodic check.
 */
export function createAlertLiveFeed(options: AlertLiveFeedOptions) {
  const now = options.now ?? (() => performance.now());
  const setTimer =
    options.setTimer ??
    ((fn: () => void, ms: number) => {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    });
  const states = new Map<string, FeedState>();
  const bySubId = new Map<string, FeedState>();

  const isCurrent = (s: FeedState) => states.get(s.series.key) === s;

  async function judge(s: FeedState): Promise<void> {
    if (!s.bars) return;
    s.judging = true;
    s.dirty = false;
    const startedAt = now();
    try {
      await options.judge(s.series.key, s.bars);
    } catch {
      // The next push or the periodic check tries again.
    } finally {
      s.judging = false;
      s.lastEnd = now();
      s.gap = Math.min(MAX_GAP_MS, Math.max(MIN_GAP_MS, (s.lastEnd - startedAt) / MAX_SHARE));
      if (s.dirty) requestJudge(s);
    }
  }

  function requestJudge(s: FeedState): void {
    s.dirty = true;
    if (!isCurrent(s) || !s.bars || s.judging || s.cancelJudge) return;
    const wait = s.lastEnd + s.gap - now();
    if (wait <= 0) {
      void judge(s);
      return;
    }
    s.cancelJudge = setTimer(() => {
      s.cancelJudge = null;
      void judge(s);
    }, wait);
  }

  function refreshIn(s: FeedState, ms: number): void {
    if (s.cancelRefresh) return;
    s.cancelRefresh = setTimer(() => {
      s.cancelRefresh = null;
      options.refresh(s.series.key);
    }, ms);
  }

  function stop(s: FeedState): void {
    s.cancelJudge?.();
    s.cancelRefresh?.();
    states.delete(s.series.key);
    bySubId.delete(s.subId);
    options.unsubscribe(s.subId);
  }

  return {
    /** Follows exactly these series. */
    sync(wanted: LiveSeries[]): void {
      const next = new Map(wanted.map((w) => [w.key, w]));
      for (const s of [...states.values()]) {
        if (next.get(s.series.key)?.fqt !== s.series.fqt) stop(s);
      }
      for (const series of next.values()) {
        if (states.has(series.key)) continue;
        const s: FeedState = {
          series,
          subId: `alert:${series.key}`,
          bars: null,
          pushed: null,
          judging: false,
          dirty: false,
          lastEnd: -Infinity,
          gap: 0,
          cancelJudge: null,
          cancelRefresh: null,
          refetches: 0,
        };
        states.set(series.key, s);
        bySubId.set(s.subId, s);
        options.subscribe(s.subId, series);
        options.refresh(series.key);
      }
    },

    /** Takes freshly fetched bars. They can end before what the stream already showed. */
    seed(key: string, bars: Candle[]): void {
      const s = states.get(key);
      if (!s || bars.length === 0) return;
      const last = bars[bars.length - 1];
      const newer = (s.bars ?? []).filter((b) => b.timestamp > last.timestamp);
      s.bars = [...bars, ...newer];
      if (s.pushed) s.bars = mergePushed(s.bars, s.pushed.candle, now() - s.pushed.at <= PUSH_FRESH_MS);
      if (s.bars.length > bars.length && s.refetches < MAX_REFETCHES) {
        s.refetches += 1;
        refreshIn(s, REFETCH_DELAY_MS);
      }
    },

    /** The bars of a followed series as they stand now. */
    bars(key: string): Candle[] | null {
      return states.get(key)?.bars ?? null;
    },

    onCandle(subId: string, candle: Candle): void {
      const s = bySubId.get(subId);
      if (!s) return;
      const previous = s.pushed?.candle ?? s.bars?.[s.bars.length - 1];
      if (previous && candle.timestamp < previous.timestamp) return;
      s.pushed = { candle, at: now() };
      if (previous && candle.timestamp > previous.timestamp) {
        s.refetches = 0;
        refreshIn(s, BAR_END_DELAY_MS);
      }
      if (!s.bars) return;
      if (candle.timestamp < s.bars[s.bars.length - 1].timestamp) return;
      s.bars = mergePushed(s.bars, candle, true);
      requestJudge(s);
    },

    /** The stream asked for a reload (another data source, a gap): its bars start over. */
    onReset(subId: string): void {
      const s = bySubId.get(subId);
      if (!s) return;
      s.bars = null;
      s.pushed = null;
      options.refresh(s.series.key);
    },
  };
}
