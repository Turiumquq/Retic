/**
 * Runs of one chart indicator, one at a time. klinecharts starts a calc on every tick without
 * waiting for the previous one; here at most one run is in flight and one waits, and the waiting
 * one runs the latest request when it starts. The incremental Pine session needs runs not to
 * overlap.
 */
export interface CalcRequest<T> {
  run: () => T | Promise<T>;
  /**
   * Requests with the same key as the last run (a tick on the same bars of a script that must
   * rerun in full) wait until twice the last run's time has passed, within the queue's bounds.
   * null runs as soon as the previous run ends.
   */
  throttleKey: () => string | null;
}

export interface CalcQueueOptions {
  minGapMs: number;
  maxGapMs: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

interface QueueState<T> {
  running: Promise<unknown> | null;
  queued: Promise<T> | null;
  latest: CalcRequest<T> | null;
  lastKey: string | null;
  lastEnd: number;
  lastMs: number;
}

export function createCalcQueue<T>(options: CalcQueueOptions) {
  const now = options.now ?? (() => performance.now());
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const states = new Map<string, QueueState<T>>();

  function schedule(key: string, request: CalcRequest<T>): Promise<T> {
    let state = states.get(key);
    if (!state) {
      state = { running: null, queued: null, latest: null, lastKey: null, lastEnd: 0, lastMs: 0 };
      states.set(key, state);
    }
    const s = state;
    s.latest = request;
    if (s.queued) return s.queued;

    let queued!: Promise<T>;
    queued = (async () => {
      // Always yield first: `s.queued` must hold this promise before the code below clears it.
      await (s.running ? s.running.catch(() => undefined) : undefined);
      const throttleKey = s.latest!.throttleKey();
      if (throttleKey !== null && throttleKey === s.lastKey) {
        const gap = Math.min(options.maxGapMs, Math.max(options.minGapMs, s.lastMs * 2));
        const wait = s.lastEnd + gap - now();
        if (wait > 0) await sleep(wait);
      }

      if (s.queued === queued) s.queued = null;
      const latest = s.latest!;
      s.latest = null;
      s.lastKey = latest.throttleKey();
      const startedAt = now();
      const running = Promise.resolve().then(latest.run);
      s.running = running;
      try {
        return await running;
      } finally {
        if (s.running === running) s.running = null;
        s.lastEnd = now();
        s.lastMs = s.lastEnd - startedAt;
      }
    })();
    s.queued = queued;
    return queued;
  }

  function drop(key: string): void {
    states.delete(key);
  }

  return { schedule, drop };
}
