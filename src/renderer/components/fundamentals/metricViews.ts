import { currencySymbol, formatMoney } from '../../../shared/fundamentalsUtils.js';
import type { TimelineMetric } from '../../../shared/fundamentalsTimeline.js';

/** Every metric keeps one colour, in the sidebar and in the full view. */
export const METRIC_INFO: Record<TimelineMetric, { label: string; color: string }> = {
  revenue: { label: '营收', color: 'var(--seg-0)' },
  netProfit: { label: '净利润', color: 'var(--seg-3)' },
  grossMargin: { label: '毛利率', color: 'var(--seg-1)' },
  netMargin: { label: '净利率', color: 'var(--seg-4)' },
  eps: { label: '每股收益', color: 'var(--amber)' },
  dividend: { label: '每股分红', color: 'var(--seg-5)' },
};

export const METRICS = Object.keys(METRIC_INFO) as TimelineMetric[];

function formatEps(value: number, currency?: string): string {
  const symbol = currency ? currencySymbol(currency) : '';
  return `${value < 0 ? '−' : ''}${symbol}${Math.abs(value).toFixed(2)}`;
}

/** Two decimals, up to four for the small amounts paid per share. */
export function formatDividend(value: number, currency: string): string {
  const digits = value >= 1 ? value.toFixed(2) : value.toFixed(4).replace(/0{1,2}$/, '');
  return `${currencySymbol(currency)}${digits}`;
}

export function formatMetric(
  metric: TimelineMetric,
  value: number | undefined,
  currency: string,
  unitMode: 'cn' | 'intl',
): string {
  if (value === undefined) return '—';
  switch (metric) {
    case 'revenue':
    case 'netProfit':
      return formatMoney(value, currency, unitMode).replace('-', '−');
    case 'grossMargin':
    case 'netMargin':
      return `${value.toFixed(1)}%`.replace('-', '−');
    case 'eps':
      return formatEps(value, currency);
    case 'dividend':
      return formatDividend(value, currency);
  }
}

const UNITS: Record<'cn' | 'intl', Array<[number, string]>> = {
  cn: [
    [1e12, '万亿'],
    [1e8, '亿'],
    [1e4, '万'],
  ],
  intl: [
    [1e12, 'T'],
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'K'],
  ],
};

/** Three digits at most, without the currency: the label over a bar. */
export function formatBarLabel(
  metric: TimelineMetric,
  value: number,
  unitMode: 'cn' | 'intl',
): string {
  if (metric === 'eps') return formatEps(value);
  if (metric !== 'revenue' && metric !== 'netProfit') {
    return formatMetric(metric, value, '', unitMode);
  }
  const abs = Math.abs(value);
  const [size, unit] = UNITS[unitMode].find(([s]) => abs >= s) ?? [1, ''];
  const n = abs / size;
  return `${value < 0 ? '−' : ''}${n.toFixed(n >= 100 ? 0 : n >= 10 ? 1 : 2)}${unit}`;
}
