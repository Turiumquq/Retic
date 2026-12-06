import React, { useEffect, useRef, useState } from 'react';

/** Loads shorter than this never show the bar, so cache hits don't flash. */
const SHOW_DELAY_MS = 250;
/** Once visible, keep the bar up at least this long. */
const MIN_VISIBLE_MS = 300;
/** Length of the "fill to 100%" step; matches the CSS animation. */
const FINISH_MS = 160;
/** Fade-out after finishing; matches the CSS transition. */
const FADE_MS = 200;

export type LoadingBarPhase = 'idle' | 'running' | 'finish' | 'fade';

/**
 * Turns a raw `loading` flag into what the user should see: nothing for quick
 * loads, then `running` (bar sliding, old bars dimmed), then a short
 * `finish` → `fade` once data arrives.
 */
export function useLoadingBarPhase(active: boolean): LoadingBarPhase {
  const [phase, setPhase] = useState<LoadingBarPhase>('idle');
  const shownAtRef = useRef(0);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const show = () => {
      shownAtRef.current = performance.now();
      setPhase('running');
    };
    if (active) {
      if (phase === 'idle') timer = setTimeout(show, SHOW_DELAY_MS);
      // A new load started while the previous one was finishing.
      else if (phase !== 'running') show();
    } else if (phase === 'running') {
      const wait = Math.max(0, MIN_VISIBLE_MS - (performance.now() - shownAtRef.current));
      timer = setTimeout(() => setPhase('finish'), wait);
    } else if (phase === 'finish') {
      timer = setTimeout(() => setPhase('fade'), FINISH_MS);
    } else if (phase === 'fade') {
      timer = setTimeout(() => setPhase('idle'), FADE_MS);
    }
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [active, phase]);

  return phase;
}

/** 2px indeterminate progress line along the top edge of the chart. */
export const ChartLoadingBar: React.FC<{ phase: LoadingBarPhase }> = ({ phase }) => {
  if (phase === 'idle') return null;
  return (
    <div className={`chart-loading-bar is-${phase}`} role="progressbar" aria-label="加载中">
      <div className="chart-loading-bar-seg" />
      <div className="chart-loading-bar-fill" />
    </div>
  );
};
