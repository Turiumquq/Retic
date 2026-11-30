import { parseTimeframe } from '../../shared/timeframeUtils.js';
import type { Timeframe, TimezoneId } from '../../shared/types.js';

/** Format candle timestamp in the configured timezone, showing time only for intraday timeframes. */
export function formatCandleTimestamp(
  timestamp: number,
  timeframe: Timeframe,
  timezone: TimezoneId,
): string {
  if (!Number.isFinite(timestamp)) return '--';

  const parsed = parseTimeframe(timeframe);
  const showTime = parsed ? parsed.unit === 'm' || parsed.unit === 'h' : true;

  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    ...(showTime
      ? {
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23' as const,
        }
      : {}),
  });

  const parts = fmt.formatToParts(new Date(timestamp));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';

  const dateStr = `${get('year')}-${get('month')}-${get('day')}`;
  if (!showTime) return dateStr;
  return `${dateStr} ${get('hour')}:${get('minute')}`;
}

/** Format bar volume compactly while preserving small crypto decimal volumes. */
export function formatVolumeCompact(vol: number): string {
  if (!Number.isFinite(vol) || vol <= 0) return '--';
  if (vol >= 1e8) return `${(vol / 1e8).toFixed(2)}亿`;
  if (vol >= 1e4) return `${(vol / 1e4).toFixed(2)}万`;
  if (vol >= 1000) return `${(vol / 1000).toFixed(1)}K`;
  if (vol < 1) return vol.toFixed(2);
  return vol.toFixed(0);
}

/** Format positive turnover compactly, returning null when unavailable. */
export function formatTurnoverCompact(turnover?: number): string | null {
  if (typeof turnover !== 'number' || !Number.isFinite(turnover) || turnover <= 0) {
    return null;
  }
  if (turnover >= 1e8) return `${(turnover / 1e8).toFixed(2)}亿`;
  if (turnover >= 1e4) return `${(turnover / 1e4).toFixed(2)}万`;
  if (turnover >= 1000) return `${(turnover / 1000).toFixed(1)}K`;
  return turnover.toFixed(2);
}
