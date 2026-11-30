export type SeriesValue = number | null;
export type Series = SeriesValue[];
export type SeriesOrScalar = Series | Array<number | null | undefined> | number;

function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function toSeries(input: SeriesOrScalar, length?: number): Series {
  if (typeof input === 'number') {
    const n = length ?? 0;
    const val = Number.isFinite(input) ? input : null;
    return Array.from({ length: n }, () => val);
  }
  return input.map((v) => (isNum(v) ? v : null));
}

function binaryOp(
  a: SeriesOrScalar,
  b: SeriesOrScalar,
  fn: (x: number, y: number) => number,
): Series {
  const len = Array.isArray(a) ? a.length : Array.isArray(b) ? b.length : 0;
  const sa = toSeries(a, len);
  const sb = toSeries(b, len);
  const out: Series = new Array(len);
  for (let i = 0; i < len; i++) {
    const va = sa[i];
    const vb = sb[i];
    if (va === null || vb === null) {
      out[i] = null;
    } else {
      const res = fn(va, vb);
      out[i] = Number.isFinite(res) ? res : null;
    }
  }
  return out;
}

export const add = (a: SeriesOrScalar, b: SeriesOrScalar): Series => binaryOp(a, b, (x, y) => x + y);
export const sub = (a: SeriesOrScalar, b: SeriesOrScalar): Series => binaryOp(a, b, (x, y) => x - y);
export const mul = (a: SeriesOrScalar, b: SeriesOrScalar): Series => binaryOp(a, b, (x, y) => x * y);
export const div = (a: SeriesOrScalar, b: SeriesOrScalar): Series =>
  binaryOp(a, b, (x, y) => (y === 0 ? NaN : x / y));
export const max = (a: SeriesOrScalar, b: SeriesOrScalar): Series =>
  binaryOp(a, b, (x, y) => Math.max(x, y));
export const min = (a: SeriesOrScalar, b: SeriesOrScalar): Series =>
  binaryOp(a, b, (x, y) => Math.min(x, y));

export function abs(src: Array<number | null | undefined>): Series {
  return src.map((v) => (isNum(v) ? Math.abs(v) : null));
}

export function sma(src: Array<number | null | undefined>, length: number): Series {
  const n = Math.max(1, Math.floor(length));
  const len = src.length;
  const out: Series = new Array(len).fill(null);
  let sumVal = 0;
  let validCount = 0;

  for (let i = 0; i < len; i++) {
    const v = src[i];
    if (isNum(v)) {
      sumVal += v;
      validCount += 1;
    } else {
      sumVal = 0;
      validCount = 0;
      continue;
    }
    if (validCount > n) {
      const old = src[i - n];
      if (isNum(old)) {
        sumVal -= old;
        validCount -= 1;
      }
    }
    if (validCount === n) {
      out[i] = sumVal / n;
    }
  }
  return out;
}

export function ema(src: Array<number | null | undefined>, length: number): Series {
  const n = Math.max(1, Math.floor(length));
  const len = src.length;
  const out: Series = new Array(len).fill(null);
  const k = 2 / (n + 1);
  let prevEma: number | null = null;
  let seedSum = 0;
  let seedCount = 0;

  for (let i = 0; i < len; i++) {
    const v = src[i];
    if (!isNum(v)) {
      continue;
    }
    if (prevEma === null) {
      seedSum += v;
      seedCount += 1;
      if (seedCount === n) {
        prevEma = seedSum / n;
        out[i] = prevEma;
      }
    } else {
      prevEma = v * k + prevEma * (1 - k);
      out[i] = prevEma;
    }
  }
  return out;
}

export function rma(src: Array<number | null | undefined>, length: number): Series {
  const n = Math.max(1, Math.floor(length));
  const len = src.length;
  const out: Series = new Array(len).fill(null);
  const alpha = 1 / n;
  let prev: number | null = null;
  let seedSum = 0;
  let seedCount = 0;

  for (let i = 0; i < len; i++) {
    const v = src[i];
    if (!isNum(v)) continue;
    if (prev === null) {
      seedSum += v;
      seedCount += 1;
      if (seedCount === n) {
        prev = seedSum / n;
        out[i] = prev;
      }
    } else {
      prev = alpha * v + (1 - alpha) * prev;
      out[i] = prev;
    }
  }
  return out;
}

export function wma(src: Array<number | null | undefined>, length: number): Series {
  const n = Math.max(1, Math.floor(length));
  const len = src.length;
  const out: Series = new Array(len).fill(null);
  const denom = (n * (n + 1)) / 2;

  for (let i = n - 1; i < len; i++) {
    let weightedSum = 0;
    let ok = true;
    for (let j = 0; j < n; j++) {
      const v = src[i - j];
      if (!isNum(v)) {
        ok = false;
        break;
      }
      weightedSum += v * (n - j);
    }
    if (ok) out[i] = weightedSum / denom;
  }
  return out;
}

export function stdev(src: Array<number | null | undefined>, length: number): Series {
  const n = Math.max(1, Math.floor(length));
  const len = src.length;
  const out: Series = new Array(len).fill(null);
  const meanSeries = sma(src, n);

  for (let i = n - 1; i < len; i++) {
    const mean = meanSeries[i];
    if (mean === null) continue;
    let sq = 0;
    let ok = true;
    for (let j = 0; j < n; j++) {
      const v = src[i - j];
      if (!isNum(v)) {
        ok = false;
        break;
      }
      const d = v - mean;
      sq += d * d;
    }
    if (ok) out[i] = Math.sqrt(sq / n);
  }
  return out;
}

export function highest(src: Array<number | null | undefined>, length: number): Series {
  const n = Math.max(1, Math.floor(length));
  const len = src.length;
  const out: Series = new Array(len).fill(null);
  for (let i = 0; i < len; i++) {
    let maxVal = -Infinity;
    let has = false;
    const start = Math.max(0, i - n + 1);
    for (let j = start; j <= i; j++) {
      const v = src[j];
      if (isNum(v)) {
        if (v > maxVal) maxVal = v;
        has = true;
      }
    }
    out[i] = has ? maxVal : null;
  }
  return out;
}

export function lowest(src: Array<number | null | undefined>, length: number): Series {
  const n = Math.max(1, Math.floor(length));
  const len = src.length;
  const out: Series = new Array(len).fill(null);
  for (let i = 0; i < len; i++) {
    let minVal = Infinity;
    let has = false;
    const start = Math.max(0, i - n + 1);
    for (let j = start; j <= i; j++) {
      const v = src[j];
      if (isNum(v)) {
        if (v < minVal) minVal = v;
        has = true;
      }
    }
    out[i] = has ? minVal : null;
  }
  return out;
}

export function sum(src: Array<number | null | undefined>, length: number): Series {
  const n = Math.max(1, Math.floor(length));
  const len = src.length;
  const out: Series = new Array(len).fill(null);
  for (let i = n - 1; i < len; i++) {
    let acc = 0;
    let ok = true;
    for (let j = 0; j < n; j++) {
      const v = src[i - j];
      if (!isNum(v)) {
        ok = false;
        break;
      }
      acc += v;
    }
    if (ok) out[i] = acc;
  }
  return out;
}

export function shift(src: Array<number | null | undefined>, offset = 1): Series {
  const off = Math.floor(offset);
  const len = src.length;
  const out: Series = new Array(len).fill(null);
  for (let i = 0; i < len; i++) {
    const idx = i - off;
    if (idx >= 0 && idx < len) {
      const v = src[idx];
      out[i] = isNum(v) ? v : null;
    }
  }
  return out;
}

export function change(src: Array<number | null | undefined>, length = 1): Series {
  const off = Math.max(1, Math.floor(length));
  const prev = shift(src, off);
  return sub(src, prev);
}

export function roc(src: Array<number | null | undefined>, length = 10): Series {
  const off = Math.max(1, Math.floor(length));
  const len = src.length;
  const out: Series = new Array(len).fill(null);
  for (let i = off; i < len; i++) {
    const cur = src[i];
    const prev = src[i - off];
    if (isNum(cur) && isNum(prev) && prev !== 0) {
      out[i] = ((cur - prev) / prev) * 100;
    }
  }
  return out;
}

export function rsi(src: Array<number | null | undefined>, length = 14): Series {
  const n = Math.max(1, Math.floor(length));
  const len = src.length;
  const gains: Series = new Array(len).fill(null);
  const losses: Series = new Array(len).fill(null);

  for (let i = 1; i < len; i++) {
    const cur = src[i];
    const prev = src[i - 1];
    if (isNum(cur) && isNum(prev)) {
      const diff = cur - prev;
      gains[i] = diff > 0 ? diff : 0;
      losses[i] = diff < 0 ? -diff : 0;
    }
  }

  const avgGain = rma(gains, n);
  const avgLoss = rma(losses, n);
  const out: Series = new Array(len).fill(null);
  for (let i = 0; i < len; i++) {
    const g = avgGain[i];
    const l = avgLoss[i];
    if (g === null || l === null) continue;
    if (l === 0) {
      out[i] = g === 0 ? 50 : 100;
    } else {
      const rs = g / l;
      out[i] = 100 - 100 / (1 + rs);
    }
  }
  return out;
}

export function macd(
  src: Array<number | null | undefined>,
  fast = 12,
  slow = 26,
  signal = 9,
): { dif: Series; dea: Series; hist: Series } {
  const fastEma = ema(src, fast);
  const slowEma = ema(src, slow);
  const dif = sub(fastEma, slowEma);
  const dea = ema(dif, signal);
  const hist = sub(dif, dea);
  return { dif, dea, hist };
}

export function boll(
  src: Array<number | null | undefined>,
  length = 20,
  mult = 2,
): { upper: Series; mid: Series; lower: Series } {
  const mid = sma(src, length);
  const sd = stdev(src, length);
  const dev = mul(sd, mult);
  const upper = add(mid, dev);
  const lower = sub(mid, dev);
  return { upper, mid, lower };
}

export function atr(
  high: Array<number | null | undefined>,
  low: Array<number | null | undefined>,
  close: Array<number | null | undefined>,
  length = 14,
): Series {
  const len = Math.min(high.length, low.length, close.length);
  const tr: Series = new Array(len).fill(null);
  for (let i = 0; i < len; i++) {
    const h = high[i];
    const l = low[i];
    if (!isNum(h) || !isNum(l)) continue;
    if (i === 0) {
      tr[i] = h - l;
    } else {
      const pc = close[i - 1];
      if (!isNum(pc)) {
        tr[i] = h - l;
      } else {
        tr[i] = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
      }
    }
  }
  return rma(tr, length);
}

export function kdj(
  high: Array<number | null | undefined>,
  low: Array<number | null | undefined>,
  close: Array<number | null | undefined>,
  n = 9,
  m1 = 3,
  m2 = 3,
): { k: Series; d: Series; j: Series } {
  const len = Math.min(high.length, low.length, close.length);
  const hh = highest(high, n);
  const ll = lowest(low, n);
  const k: Series = new Array(len).fill(null);
  const d: Series = new Array(len).fill(null);
  const j: Series = new Array(len).fill(null);

  let prevK = 50;
  let prevD = 50;
  const w1 = Math.max(1, m1);
  const w2 = Math.max(1, m2);

  for (let i = 0; i < len; i++) {
    const c = close[i];
    const hi = hh[i];
    const lo = ll[i];
    if (!isNum(c) || hi === null || lo === null) continue;
    const rsv = hi === lo ? 50 : ((c - lo) / (hi - lo)) * 100;
    const curK = ((w1 - 1) / w1) * prevK + (1 / w1) * rsv;
    const curD = ((w2 - 1) / w2) * prevD + (1 / w2) * curK;
    const curJ = 3 * curK - 2 * curD;
    k[i] = curK;
    d[i] = curD;
    j[i] = curJ;
    prevK = curK;
    prevD = curD;
  }

  return { k, d, j };
}

export function crossOver(a: SeriesOrScalar, b: SeriesOrScalar): boolean[] {
  const len = Array.isArray(a) ? a.length : Array.isArray(b) ? b.length : 0;
  const sa = toSeries(a, len);
  const sb = toSeries(b, len);
  const out = new Array<boolean>(len).fill(false);
  for (let i = 1; i < len; i++) {
    const a0 = sa[i - 1];
    const b0 = sb[i - 1];
    const a1 = sa[i];
    const b1 = sb[i];
    if (a0 !== null && b0 !== null && a1 !== null && b1 !== null) {
      out[i] = a0 <= b0 && a1 > b1;
    }
  }
  return out;
}

export function crossUnder(a: SeriesOrScalar, b: SeriesOrScalar): boolean[] {
  const len = Array.isArray(a) ? a.length : Array.isArray(b) ? b.length : 0;
  const sa = toSeries(a, len);
  const sb = toSeries(b, len);
  const out = new Array<boolean>(len).fill(false);
  for (let i = 1; i < len; i++) {
    const a0 = sa[i - 1];
    const b0 = sb[i - 1];
    const a1 = sa[i];
    const b1 = sb[i];
    if (a0 !== null && b0 !== null && a1 !== null && b1 !== null) {
      out[i] = a0 >= b0 && a1 < b1;
    }
  }
  return out;
}

export function rising(src: Array<number | null | undefined>, length = 1): boolean[] {
  const n = Math.max(1, Math.floor(length));
  const len = src.length;
  const out = new Array<boolean>(len).fill(false);
  for (let i = n; i < len; i++) {
    let ok = true;
    for (let k = 0; k < n; k++) {
      const cur = src[i - k];
      const prev = src[i - k - 1];
      if (!isNum(cur) || !isNum(prev) || cur <= prev) {
        ok = false;
        break;
      }
    }
    out[i] = ok;
  }
  return out;
}

export function falling(src: Array<number | null | undefined>, length = 1): boolean[] {
  const n = Math.max(1, Math.floor(length));
  const len = src.length;
  const out = new Array<boolean>(len).fill(false);
  for (let i = n; i < len; i++) {
    let ok = true;
    for (let k = 0; k < n; k++) {
      const cur = src[i - k];
      const prev = src[i - k - 1];
      if (!isNum(cur) || !isNum(prev) || cur >= prev) {
        ok = false;
        break;
      }
    }
    out[i] = ok;
  }
  return out;
}

export const ta = {
  sma,
  ema,
  wma,
  rma,
  stdev,
  highest,
  lowest,
  sum,
  shift,
  change,
  roc,
  rsi,
  macd,
  boll,
  atr,
  kdj,
  crossOver,
  crossUnder,
  rising,
  falling,
  add,
  sub,
  mul,
  div,
  max,
  min,
  abs,
};
