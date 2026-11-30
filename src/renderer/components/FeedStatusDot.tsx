import React, { useEffect, useState } from 'react';
import type { Instrument } from '../../shared/types.js';
import { useAppStore } from '../store/useAppStore.js';

export type FeedState = 'live' | 'stale' | 'waiting' | 'local';

const STATE_LABEL: Record<FeedState, string> = {
  live: '实时',
  stale: '无更新',
  waiting: '等待数据',
  local: '本地数据',
};

function formatAge(ms: number): string {
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec} 秒前`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} 分钟前`;
  const hr = Math.round(min / 60);
  if (hr < 48) return `${hr} 小时前`;
  return `${Math.round(hr / 24)} 天前`;
}

/** Re-render every `intervalMs` so the freshness check stays current. */
function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/**
 * A dot whose colour reflects how fresh the quote for `instrument` really is,
 * instead of a hard-coded "connected" indicator.
 */
export const FeedStatusDot: React.FC<{ instrument: Instrument; className?: string }> = ({
  instrument,
  className,
}) => {
  const updatedAt = useAppStore((s) => s.quotes[instrument.id]?.updatedAt);
  const refreshMs = useAppStore((s) => s.settings.quoteRefreshMs);
  const now = useNow(5000);

  let state: FeedState;
  if (instrument.source === 'local') state = 'local';
  else if (!updatedAt) state = 'waiting';
  else state = now - updatedAt <= Math.max(15_000, refreshMs * 3) ? 'live' : 'stale';

  const title =
    updatedAt && state !== 'waiting'
      ? `${STATE_LABEL[state]} · 最近更新 ${formatAge(Math.max(0, now - updatedAt))}`
      : STATE_LABEL[state];

  return (
    <span
      className={`feed-dot feed-${state}${className ? ` ${className}` : ''}`}
      data-tip={title}
      aria-label={title}
    />
  );
};
