import type { Candle } from '../../src/shared/types.js';

function parseFlexibleTimestamp(raw: string): number {
  const s = raw.trim().replace(/^["']|["']$/g, '');
  if (!s) return NaN;

  // Unix timestamp in seconds or milliseconds
  if (/^\d+(\.\d+)?$/.test(s)) {
    const num = Number(s);
    if (!Number.isFinite(num)) return NaN;
    return num < 1e12 ? Math.round(num * 1000) : Math.round(num);
  }

  // Normalize YYYY/MM/DD to YYYY-MM-DD
  const normalized = s.replace(/\//g, '-');
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(normalized)) {
    const [y, m, d] = normalized.split('-');
    return Date.parse(`${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}T00:00:00+08:00`);
  }
  if (/^\d{4}-\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2}(:\d{2})?$/.test(normalized)) {
    const [datePart, timePart] = normalized.split(/\s+/);
    const [y, m, d] = datePart.split('-');
    const [hh, mm, ss = '00'] = timePart.split(':');
    return Date.parse(
      `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}T${hh.padStart(2, '0')}:${mm.padStart(2, '0')}:${ss.padStart(2, '0')}+08:00`,
    );
  }

  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? parsed : NaN;
}

export function parseCsvKlines(csvText: string): Candle[] {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) return [];

  const firstCols = lines[0].split(',').map((c) => c.trim().toLowerCase());
  const hasHeader = firstCols.some((c) =>
    ['time', 'date', 'datetime', 'timestamp', 'open', 'close', 'high', 'low', '日期', '时间', '开盘', '收盘'].some(
      (kw) => c.includes(kw),
    ),
  );

  let idxTime = 0;
  let idxOpen = 1;
  let idxHigh = 2;
  let idxLow = 3;
  let idxClose = 4;
  let idxVol = 5;
  let startRow = 0;

  if (hasHeader) {
    startRow = 1;
    const findCol = (aliases: string[], fallback: number): number => {
      const idx = firstCols.findIndex((c) => aliases.some((a) => c === a || c.includes(a)));
      return idx !== -1 ? idx : fallback;
    };
    idxTime = findCol(['timestamp', 'datetime', 'date', 'time', '时间', '日期'], 0);
    idxOpen = findCol(['open', '开盘'], 1);
    idxHigh = findCol(['high', '最高'], 2);
    idxLow = findCol(['low', '最低'], 3);
    idxClose = findCol(['close', '收盘'], 4);
    idxVol = findCol(['volume', 'vol', '成交量'], 5);
  }

  const dedup = new Map<number, Candle>();
  for (let i = startRow; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    if (cols.length < 5) continue;

    const timestamp = parseFlexibleTimestamp(cols[idxTime] ?? '');
    const open = Number(cols[idxOpen]);
    const high = Number(cols[idxHigh]);
    const low = Number(cols[idxLow]);
    const close = Number(cols[idxClose]);
    const volume = cols[idxVol] !== undefined ? Number(cols[idxVol]) : 0;

    if (
      !Number.isFinite(timestamp) ||
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close)
    ) {
      continue;
    }

    dedup.set(timestamp, {
      timestamp,
      open,
      high,
      low,
      close,
      volume: Number.isFinite(volume) ? volume : 0,
    });
  }

  return Array.from(dedup.values()).sort((a, b) => a.timestamp - b.timestamp);
}
