import type { AlertOperand, AlertSpark, Candle, Instrument, PriceAlert, Timeframe } from '../../shared/types.js';
import {
  conditionIndicators,
  describeAlert,
  formatIndicatorValue,
  indicatorRefKey,
  isChannelOp,
  isMoveOp,
  lineTitle,
  operandIndicator,
  type BarFrame,
} from '../../shared/alertEngine.js';

export type { AlertSpark } from '../../shared/types.js';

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

/** Lines and values of one computed indicator. */
interface OutputLike {
  lines: Array<{ key: string; title: string; bar: boolean }>;
  values: Record<string, Array<number | null>>;
}

/** Readings and trend picture for an indicator / signal / close alert, at bar `index` of the frame. */
export function describeBarTrigger(
  alert: PriceAlert,
  frame: BarFrame,
  index: number,
  precision: number,
  outputs: ReadonlyMap<string, OutputLike> | null,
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

  const operands = [cond.left, cond.right, ...(cond.lower ? [cond.lower] : [])];
  const parts: string[] = [];
  for (const ref of conditionIndicators(cond)) {
    const key = indicatorRefKey(ref);
    const output = outputs?.get(key);
    const lines = output?.lines ?? [];
    const used = operands.flatMap((o) => {
      const r = operandIndicator(cond, o);
      return o.type === 'line' && r && indicatorRefKey(r) === key ? [o.line] : [];
    });
    const shown = lines.length <= 4 ? lines : lines.filter((l) => used.includes(l.key));
    for (const l of shown) {
      const v = output?.values[l.key]?.[index];
      if (finite(v)) parts.push(`${l.title || lineTitle(ref, l.key)} ${formatIndicatorValue(v, precision)}`);
    }
  }
  if (operands.some((o) => o.type === 'price') && price) parts.unshift(`现价 ${price}`);

  const leftArr = tail(frame.left, index);
  const rightArr = tail(frame.right, index);
  const isBar = (o: AlertOperand) => {
    if (o.type !== 'line') return false;
    const ref = operandIndicator(cond, o);
    const output = ref ? outputs?.get(indicatorRefKey(ref)) : undefined;
    return output?.lines.find((l) => l.key === o.line)?.bar === true;
  };
  const at = (arr: Array<number | null>) => {
    const v = arr[arr.length - 1];
    return finite(v) ? { index: arr.length - 1, value: v } : null;
  };

  let spark: AlertSpark;
  if (isMoveOp(cond.op)) {
    spark = { main: leftArr, bars: isBar(cond.left), dot: at(leftArr) };
  } else if (isChannelOp(cond.op)) {
    // The bound nearer the value is the one it crossed or sits against.
    const lowerArr = tail(frame.lower, index);
    const v = leftArr[leftArr.length - 1];
    const hi = rightArr[rightArr.length - 1];
    const lo = lowerArr[lowerArr.length - 1];
    const nearLower = finite(v) && finite(hi) && finite(lo) && Math.abs(v - lo) < Math.abs(v - hi);
    const boundOp = nearLower ? cond.lower! : cond.right;
    const boundArr = nearLower ? lowerArr : rightArr;
    spark =
      boundOp.type === 'value'
        ? { main: leftArr, bars: isBar(cond.left), level: boundOp.value, dot: at(leftArr) }
        : { main: leftArr, bars: isBar(cond.left), ref: boundArr, dot: at(leftArr) };
  } else if (cond.right.type === 'value') {
    const level = cond.right.value;
    const crossing = cond.op === 'crossUp' || cond.op === 'crossDown' || cond.op === 'cross';
    spark = {
      main: leftArr,
      bars: isBar(cond.left),
      level,
      dot: crossing ? { index: leftArr.length - 1, value: level } : at(leftArr),
    };
  } else if (cond.op === 'touch') {
    spark = { main: tail(frame.close, index), ref: rightArr, dot: at(rightArr) };
  } else {
    spark = { main: leftArr, bars: isBar(cond.left), ref: rightArr, dot: at(leftArr) };
  }
  return { values: parts.join(' · '), spark };
}

/** Trend picture for a quote alert (price / change) from recent K lines. */
export function quoteSpark(alert: PriceAlert, candles: Candle[]): AlertSpark {
  const closes = candles.slice(-SPARK_BARS).map((c) => c.close);
  const cond = alert.condition;
  const level = cond.kind === 'price' && cond.lower === undefined ? cond.price : undefined;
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
