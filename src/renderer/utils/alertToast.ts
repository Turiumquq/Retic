import type { Candle, Instrument, PriceAlert, Timeframe } from '../../shared/types.js';
import {
  describeAlert,
  formatIndicatorValue,
  lineTitle,
  type BarFrame,
} from '../../shared/alertEngine.js';

/** Small trend picture for an alert card: the watched series, what it was compared to, and the trigger. */
export interface AlertSpark {
  /** Drawn in the neutral line color (price or the indicator line). */
  main: Array<number | null>;
  /** Draw `main` as bars (MACD 柱, VOL). */
  bars?: boolean;
  /** The other line, drawn in the accent color (EMA20, D…). */
  ref?: Array<number | null>;
  /** A fixed level, drawn as an accent dashed line. */
  level?: number;
  /** The trigger point: index into the arrays and its value. */
  dot: { index: number; value: number } | null;
}

export interface AlertToastItem {
  id: string;
  alertId: string;
  instrument: Instrument;
  timeframe?: Timeframe;
  /** Custom message, or the condition text. */
  title: string;
  /** The condition text when a custom message took the title. */
  detail?: string;
  /** Readings at the trigger, e.g. "K 86.4 · D 79.1 · J 101.0". */
  values: string;
  at: number;
  spark?: AlertSpark;
}

/** Bars shown in the card's trend picture. */
export const SPARK_BARS = 32;

function tail<T>(arr: T[] | undefined, end: number): T[] {
  if (!arr) return [];
  return arr.slice(Math.max(0, end + 1 - SPARK_BARS), end + 1);
}

function finite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** Readings and trend picture for an indicator / signal / close alert, at bar `index` of the frame. */
export function describeBarTrigger(
  alert: PriceAlert,
  frame: BarFrame,
  index: number,
  precision: number,
  output: { lines: Array<{ key: string; title: string; bar: boolean }>; values: Record<string, Array<number | null>> } | null,
): { values: string; spark: AlertSpark } {
  const cond = alert.condition;
  const close = frame.close[index];
  const price = finite(close) ? close.toFixed(precision) : '';
  const sparkIndex = Math.min(index, SPARK_BARS - 1);

  if (cond.kind === 'close') {
    return {
      values: price ? `收盘 ${price}` : '',
      spark: { main: tail(frame.close, index), level: cond.price, dot: { index: sparkIndex, value: cond.price } },
    };
  }
  if (cond.kind === 'signal') {
    return {
      values: price ? `现价 ${price}` : '',
      spark: { main: tail(frame.close, index), dot: finite(close) ? { index: sparkIndex, value: close } : null },
    };
  }
  if (cond.kind !== 'indicator') {
    return { values: price ? `现价 ${price}` : '', spark: { main: tail(frame.close, index), dot: null } };
  }

  const ref = cond.indicator;
  const lines = output?.lines ?? [];
  const usedKeys = [cond.left, cond.right].flatMap((o) => (o.type === 'line' ? [o.line] : []));
  const shown = lines.length <= 4 ? lines : lines.filter((l) => usedKeys.includes(l.key));
  const parts = shown
    .map((l) => {
      const v = output?.values[l.key]?.[index];
      return finite(v) ? `${l.title || lineTitle(ref, l.key)} ${formatIndicatorValue(v, precision)}` : null;
    })
    .filter((p): p is string => p !== null);
  if ((cond.left.type === 'price' || cond.right.type === 'price') && price) parts.unshift(`现价 ${price}`);

  const leftArr = tail(frame.left, index);
  const rightArr = tail(frame.right, index);
  const isBar = (o: typeof cond.left) => o.type === 'line' && lines.find((l) => l.key === o.line)?.bar === true;
  const at = (arr: Array<number | null>) => {
    const v = arr[arr.length - 1];
    return finite(v) ? { index: arr.length - 1, value: v } : null;
  };

  let spark: AlertSpark;
  if (cond.right.type === 'value') {
    const level = cond.right.value;
    const crossing = cond.op === 'crossUp' || cond.op === 'crossDown' || cond.op === 'cross';
    spark = {
      main: leftArr,
      bars: isBar(cond.left),
      level,
      dot: crossing ? { index: leftArr.length - 1, value: level } : at(leftArr),
    };
  } else if (cond.op === 'touch') {
    const lineArr = cond.left.type === 'price' ? rightArr : leftArr;
    spark = { main: tail(frame.close, index), ref: lineArr, dot: at(lineArr) };
  } else {
    spark = { main: leftArr, bars: isBar(cond.left), ref: rightArr, dot: at(leftArr) };
  }
  return { values: parts.join(' · '), spark };
}

/** Trend picture for a quote alert (price / change) from recent K lines. */
export function quoteSpark(alert: PriceAlert, candles: Candle[]): AlertSpark {
  const closes = candles.slice(-SPARK_BARS).map((c) => c.close);
  const cond = alert.condition;
  const level = cond.kind === 'price' ? cond.price : undefined;
  const last = closes[closes.length - 1];
  const dot =
    level !== undefined
      ? { index: closes.length - 1, value: level }
      : finite(last)
        ? { index: closes.length - 1, value: last }
        : null;
  return { main: closes, level, dot };
}

export function toastTitle(alert: PriceAlert, precision: number): { title: string; detail?: string } {
  const text = describeAlert(alert, precision, false);
  return alert.message ? { title: alert.message, detail: text } : { title: text };
}
