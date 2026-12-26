/**
 * Runs of one chart script, one at a time. klinecharts starts a calc on every tick without
 * waiting for the previous one; here at most one run is in flight and one waits, and the waiting
 * one uses the latest request when it starts. The incremental Pine session needs runs not to
 * overlap.
 *
 * It also keeps scripts from eating the CPU, by what their runs measurably cost:
 * - a script on screen gets at most `maxShare` of one core;
 * - a script nobody can see stops until it is shown again, unless its runs are light.
 * A request that is held back resolves at once with the last value: klinecharts redraws the chart
 * only after every indicator's calc has resolved, so waiting here would freeze the candles too.
 */
export interface CalcRequest<T> {
  run: () => T | Promise<T>;
  /** Changes when the last value no longer fits (new bar, other inputs): the script then runs at once. */
  key: () => string;
  visible: () => boolean;
  /** Stands in for the value when a run is held back and the last one no longer fits. */
  blank: () => T;
  /** Asks the chart for a new calc once a held-back run is due. */
  rerun: () => void;
}

export interface CalcQueueOptions {
  /** Share of one core a script may use, 0–1. */
  maxShare: number;
  maxGapMs: number;
  /** Scripts whose runs take no longer than this keep running while out of sight. */
  lightMs: number;
  now?: () => number;
  /** Returns a function that cancels the timer. */
  setTimer?: (fn: () => void, ms: number) => () => void;
}

interface QueueState<T> {
  running: Promise<unknown> | null;
  queued: Promise<T> | null;
  latest: CalcRequest<T> | null;
  /** Key of the last run; null makes the next one run at once. */
  lastKey: string | null;
  value: { key: string; rows: T } | null;
  lastEnd: number;
  /** Cost of the last two runs, newest first. */
  costs: number[];
  cancelTimer: (() => void) | null;
  /** Set while held back out of sight. */
  paused: CalcRequest<T> | null;
}

export function createCalcQueue<T>(options: CalcQueueOptions) {
  const now = options.now ?? (() => performance.now());
  const setTimer =
    options.setTimer ??
    ((fn: () => void, ms: number) => {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    });
  const states = new Map<string, QueueState<T>>();

  function stopTimer(s: QueueState<T>): void {
    s.cancelTimer?.();
    s.cancelTimer = null;
  }

  /** The value to answer with instead of running, or null when the script should run now. */
  function holdBack(s: QueueState<T>, request: CalcRequest<T>): { rows: T } | null {
    // The cheaper of the last two runs: a first full run, or one slowed by a download, does not
    // count against a script whose ticks are cheap.
    const cost = s.costs.length > 0 ? Math.min(...s.costs) : 0;
    const key = request.key();
    const held = () => ({ rows: s.value?.key === key ? s.value.rows : request.blank() });

    if (!request.visible() && cost > options.lightMs) {
      stopTimer(s);
      s.paused = request;
      s.lastKey = null;
      return held();
    }
    s.paused = null;

    if (key !== s.lastKey || s.costs.length < 2) return null;
    const gap = Math.min(options.maxGapMs, cost / options.maxShare - cost);
    const wait = s.lastEnd + gap - now();
    if (wait <= 0) return null;
    if (!s.cancelTimer) {
      s.cancelTimer = setTimer(() => {
        s.cancelTimer = null;
        (s.latest ?? request).rerun();
      }, wait);
    }
    return held();
  }

  function schedule(id: string, request: CalcRequest<T>): Promise<T> {
    let state = states.get(id);
    if (!state) {
      state = {
        running: null,
        queued: null,
        latest: null,
        lastKey: null,
        value: null,
        lastEnd: 0,
        costs: [],
        cancelTimer: null,
        paused: null,
      };
      states.set(id, state);
    }
    const s = state;
    s.latest = request;
    if (s.queued) return s.queued;

    let queued!: Promise<T>;
    queued = (async () => {
      // Always yield first: `s.queued` must hold this promise before the code below clears it.
      await (s.running ? s.running.catch(() => undefined) : undefined);
      if (s.queued === queued) s.queued = null;
      const latest = s.latest!;
      s.latest = null;
      const held = holdBack(s, latest);
      if (held) return held.rows;

      stopTimer(s);
      const key = latest.key();
      s.lastKey = key;
      const startedAt = now();
      const running = Promise.resolve().then(latest.run);
      s.running = running;
      try {
        const rows = await running;
        s.value = { key, rows };
        return rows;
      } catch (err) {
        s.value = null;
        throw err;
      } finally {
        if (s.running === running) s.running = null;
        s.lastEnd = now();
        s.costs = [s.lastEnd - startedAt, ...s.costs].slice(0, 2);
      }
    })();
    s.queued = queued;
    return queued;
  }

  /** Runs what was held back out of sight and can be seen again. */
  function resume(): void {
    for (const s of states.values()) {
      if (s.paused?.visible()) s.paused.rerun();
    }
  }

  function drop(id: string): void {
    const s = states.get(id);
    if (s) stopTimer(s);
    states.delete(id);
  }

  return { schedule, resume, drop };
}
