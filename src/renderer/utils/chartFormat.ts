import { parseTimeframe } from '../../shared/timeframeUtils.js';
import type { Timeframe, TimezoneId } from '../../shared/types.js';

const candleTimestampFormatters = new Map<string, Intl.DateTimeFormat>();

function getCandleTimestampFormatter(
  timezone: TimezoneId,
  showTime: boolean,
): Intl.DateTimeFormat {
  const key = `${timezone}|${showTime ? '1' : '0'}`;
  let fmt = candleTimestampFormatters.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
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
    candleTimestampFormatters.set(key, fmt);
  }
  return fmt;
}

/** Format candle timestamp in the configured timezone, showing time only for intraday timeframes. */
export function formatCandleTimestamp(
  timestamp: number,
  timeframe: Timeframe,
  timezone: TimezoneId,
): string {
  if (!Number.isFinite(timestamp)) return '--';

  const parsed = parseTimeframe(timeframe);
  const showTime = parsed ? parsed.unit === 'm' || parsed.unit === 'h' : true;

  const parts = getCandleTimestampFormatter(timezone, showTime).formatToParts(new Date(timestamp));
  let year = '';
  let month = '';
  let day = '';
  let hour = '';
  let minute = '';
  for (const part of parts) {
    switch (part.type) {
      case 'year':
        year = part.value;
        break;
      case 'month':
        month = part.value;
        break;
      case 'day':
        day = part.value;
        break;
      case 'hour':
        hour = part.value;
        break;
      case 'minute':
        minute = part.value;
        break;
    }
  }

  const dateStr = `${year}-${month}-${day}`;
  if (!showTime) return dateStr;
  return `${dateStr} ${hour}:${minute}`;
}

/**
 * 万 / 亿 with at most four significant digits: 46.75万, 263.0万, 6056万, 3.90亿.
 * Null below 1万.
 */
function formatCnUnits(value: number): string | null {
  if (value < 1e4) return null;
  const toUnit = (div: number, suffix: string) => {
    const x = value / div;
    const decimals = x >= 1000 ? 0 : x >= 100 ? 1 : 2;
    return { text: `${x.toFixed(decimals)}${suffix}`, rounded: Number(x.toFixed(decimals)) };
  };
  if (value < 1e8) {
    const wan = toUnit(1e4, '万');
    // 9999.6万 rounds up to 10000万: show it as 亿.
    if (wan.rounded < 1e4) return wan.text;
  }
  return toUnit(1e8, '亿').text;
}

/**
 * Volume in 万 / 亿 (four significant digits); plain integers below 1万, and two
 * decimals below 1 for fractional crypto volumes.
 */
export function formatVolumeCompact(vol: number): string {
  if (!Number.isFinite(vol) || vol <= 0) return '--';
  const cn = formatCnUnits(vol);
  if (cn) return cn;
  if (vol < 1) return vol.toFixed(2);
  return vol.toFixed(0);
}

/** Turnover in the same form as volume, or null when unavailable. */
export function formatTurnoverCompact(turnover?: number): string | null {
  if (typeof turnover !== 'number' || !Number.isFinite(turnover) || turnover <= 0) {
    return null;
  }
  return formatVolumeCompact(turnover);
}
