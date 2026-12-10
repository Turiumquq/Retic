export interface Point2D {
  x: number;
  y: number;
}

export interface BoundingBox {
  width: number;
  height: number;
}

export interface FibRatioItem {
  value: number;
  color: string;
  enabled: boolean;
}

export interface OhlcBarLike {
  timestamp?: number;
  open?: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.trim().replace('#', '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return hex;
}

export function clipRayToBounding(
  origin: Point2D,
  through: Point2D,
  bounding: BoundingBox,
): Point2D | null {
  const dx = through.x - origin.x;
  const dy = through.y - origin.y;
  if (Math.hypot(dx, dy) < 1e-6) return null;

  const w = Math.max(1, bounding.width);
  const h = Math.max(1, bounding.height);
  const eps = 1e-9;
  const candidates: number[] = [];

  if (Math.abs(dx) > eps) {
    for (const bx of [0, w]) {
      const t = (bx - origin.x) / dx;
      if (t >= 0) {
        const y = origin.y + t * dy;
        if (y >= -1e-6 && y <= h + 1e-6) {
          candidates.push(t);
        }
      }
    }
  }
  if (Math.abs(dy) > eps) {
    for (const by of [0, h]) {
      const t = (by - origin.y) / dy;
      if (t >= 0) {
        const x = origin.x + t * dx;
        if (x >= -1e-6 && x <= w + 1e-6) {
          candidates.push(t);
        }
      }
    }
  }

  if (candidates.length === 0) {
    // Fallback if origin is outside bounding and ray points further away
    const tScale = Math.max(w, h) / Math.hypot(dx, dy) * 2;
    return { x: origin.x + dx * tScale, y: origin.y + dy * tScale };
  }

  const maxT = Math.max(...candidates);
  return {
    x: origin.x + maxT * dx,
    y: origin.y + maxT * dy,
  };
}

export function clipLineToBounding(
  p0: Point2D,
  p1: Point2D,
  bounding: BoundingBox,
): [Point2D, Point2D] | null {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  if (Math.hypot(dx, dy) < 1e-6) return null;

  const w = Math.max(1, bounding.width);
  const h = Math.max(1, bounding.height);
  const eps = 1e-9;
  const intersections: Array<{ t: number; pt: Point2D }> = [];

  if (Math.abs(dx) > eps) {
    for (const bx of [0, w]) {
      const t = (bx - p0.x) / dx;
      const y = p0.y + t * dy;
      if (y >= -1e-4 && y <= h + 1e-4) {
        intersections.push({ t, pt: { x: bx, y: Math.max(0, Math.min(h, y)) } });
      }
    }
  }
  if (Math.abs(dy) > eps) {
    for (const by of [0, h]) {
      const t = (by - p0.y) / dy;
      const x = p0.x + t * dx;
      if (x >= -1e-4 && x <= w + 1e-4) {
        intersections.push({ t, pt: { x: Math.max(0, Math.min(w, x)), y: by } });
      }
    }
  }

  if (intersections.length >= 2) {
    intersections.sort((a, b) => a.t - b.t);
    return [intersections[0].pt, intersections[intersections.length - 1].pt];
  }

  const fwd = clipRayToBounding(p0, p1, bounding);
  const bwd = clipRayToBounding(p1, p0, bounding);
  if (fwd && bwd) return [bwd, fwd];
  return null;
}

export function computeTrendAngleDeg(p0: Point2D, p1: Point2D): number {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  if (Math.hypot(dx, dy) < 1e-9) return 0;
  return Math.atan2(-dy, dx) * (180 / Math.PI);
}

export interface LinearRegressionResult {
  slope: number;
  intercept: number;
  stdDev: number;
  pearsonR: number;
  startY: number;
  endY: number;
}

export function computeLinearRegression(
  closes: number[],
  startIdx: number,
  endIdx: number,
): LinearRegressionResult | null {
  if (closes.length < 2) return null;
  const lo = Math.max(0, Math.min(startIdx, endIdx));
  const hi = Math.min(closes.length - 1, Math.max(startIdx, endIdx));
  const n = hi - lo + 1;
  if (n < 2) return null;

  let sumX = 0;
  let sumY = 0;
  let sumXX = 0;
  let sumYY = 0;
  let sumXY = 0;
  let validCount = 0;

  for (let i = 0; i < n; i++) {
    const y = closes[lo + i];
    if (!Number.isFinite(y)) continue;
    sumX += i;
    sumY += y;
    sumXX += i * i;
    sumYY += y * y;
    sumXY += i * y;
    validCount += 1;
  }

  if (validCount < 2) return null;

  const meanX = sumX / validCount;
  const meanY = sumY / validCount;
  const sxx = sumXX - validCount * meanX * meanX;
  const syy = sumYY - validCount * meanY * meanY;
  const sxy = sumXY - validCount * meanX * meanY;

  const slope = Math.abs(sxx) > 1e-12 ? sxy / sxx : 0;
  const intercept = meanY - slope * meanX;

  let rss = 0;
  for (let i = 0; i < n; i++) {
    const y = closes[lo + i];
    if (!Number.isFinite(y)) continue;
    const pred = intercept + slope * i;
    const err = y - pred;
    rss += err * err;
  }
  const stdDev = Math.sqrt(rss / validCount);

  const denom = Math.sqrt(Math.max(0, sxx * syy));
  const pearsonR = denom > 1e-12 ? Math.max(-1, Math.min(1, sxy / denom)) : 0;

  return {
    slope,
    intercept,
    stdDev,
    pearsonR,
    startY: intercept,
    endY: intercept + slope * (n - 1),
  };
}

export interface AnchoredVwapPoint {
  index: number;
  vwap: number;
  upper1: number;
  lower1: number;
}

export function computeAnchoredVwap(
  bars: OhlcBarLike[],
  startIdx: number,
): AnchoredVwapPoint[] {
  if (bars.length === 0) return [];
  const start = Math.max(0, Math.min(bars.length - 1, Math.round(startIdx)));

  let hasPositiveVolume = false;
  for (let i = start; i < bars.length; i++) {
    if ((bars[i].volume ?? 0) > 0) {
      hasPositiveVolume = true;
      break;
    }
  }

  const out: AnchoredVwapPoint[] = [];
  let sumPV = 0;
  let sumV = 0;
  let sumP2V = 0;

  for (let i = start; i < bars.length; i++) {
    const bar = bars[i];
    const tp = (bar.high + bar.low + bar.close) / 3;
    if (!Number.isFinite(tp)) continue;
    const vol = hasPositiveVolume ? Math.max(bar.volume ?? 0, 1e-9) : 1;
    sumPV += tp * vol;
    sumV += vol;
    sumP2V += tp * tp * vol;
    const vwap = sumPV / sumV;
    const variance = Math.max(0, sumP2V / sumV - vwap * vwap);
    const std = Math.sqrt(variance);
    out.push({
      index: i,
      vwap,
      upper1: vwap + std,
      lower1: vwap - std,
    });
  }
  return out;
}

export interface VolumeProfileBin {
  low: number;
  high: number;
  mid: number;
  upVol: number;
  downVol: number;
  totalVol: number;
}

export interface VolumeProfileResult {
  minPrice: number;
  maxPrice: number;
  step: number;
  bins: VolumeProfileBin[];
  maxVol: number;
  pocIndex: number;
  pocPrice: number;
  vahPrice: number;
  valPrice: number;
}

export function computeVolumeProfile(
  bars: OhlcBarLike[],
  startIdx: number,
  endIdx: number,
  rowCount = 24,
): VolumeProfileResult | null {
  if (bars.length === 0) return null;
  const lo = Math.max(0, Math.min(startIdx, endIdx));
  const hi = Math.min(bars.length - 1, Math.max(startIdx, endIdx));
  if (lo > hi) return null;

  const rows = Math.max(4, Math.min(120, Math.round(rowCount)));
  let minPrice = Infinity;
  let maxPrice = -Infinity;
  let hasPositiveVolume = false;

  for (let i = lo; i <= hi; i++) {
    const b = bars[i];
    if (Number.isFinite(b.low) && b.low < minPrice) minPrice = b.low;
    if (Number.isFinite(b.high) && b.high > maxPrice) maxPrice = b.high;
    if ((b.volume ?? 0) > 0) hasPositiveVolume = true;
  }

  if (!Number.isFinite(minPrice) || !Number.isFinite(maxPrice)) return null;
  if (maxPrice - minPrice < 1e-9) {
    const pad = Math.max(1e-4, Math.abs(minPrice) * 0.005);
    minPrice -= pad;
    maxPrice += pad;
  }

  const step = (maxPrice - minPrice) / rows;
  const bins: VolumeProfileBin[] = [];
  for (let r = 0; r < rows; r++) {
    const low = minPrice + r * step;
    const high = low + step;
    bins.push({
      low,
      high,
      mid: (low + high) / 2,
      upVol: 0,
      downVol: 0,
      totalVol: 0,
    });
  }

  let totalVolume = 0;
  for (let i = lo; i <= hi; i++) {
    const b = bars[i];
    const vol = hasPositiveVolume ? Math.max(0, b.volume ?? 0) : 1;
    if (vol <= 0) continue;
    const isUp = b.close >= (b.open ?? b.close);
    const barLo = Math.min(b.low, b.high);
    const barHi = Math.max(b.low, b.high);
    const span = barHi - barLo;

    if (span < 1e-9) {
      const idx = Math.max(0, Math.min(rows - 1, Math.floor((b.close - minPrice) / step)));
      if (isUp) bins[idx].upVol += vol;
      else bins[idx].downVol += vol;
      bins[idx].totalVol += vol;
      totalVolume += vol;
      continue;
    }

    const startBin = Math.max(0, Math.min(rows - 1, Math.floor((barLo - minPrice) / step)));
    const endBin = Math.max(0, Math.min(rows - 1, Math.floor((barHi - minPrice) / step)));

    let overlapSum = 0;
    const overlaps: number[] = [];
    for (let r = startBin; r <= endBin; r++) {
      const ov = Math.max(0, Math.min(barHi, bins[r].high) - Math.max(barLo, bins[r].low));
      overlaps.push(ov);
      overlapSum += ov;
    }

    if (overlapSum <= 0) {
      const idx = startBin;
      if (isUp) bins[idx].upVol += vol;
      else bins[idx].downVol += vol;
      bins[idx].totalVol += vol;
    } else {
      for (let r = startBin; r <= endBin; r++) {
        const share = (overlaps[r - startBin] / overlapSum) * vol;
        if (isUp) bins[r].upVol += share;
        else bins[r].downVol += share;
        bins[r].totalVol += share;
      }
    }
    totalVolume += vol;
  }

  let pocIndex = 0;
  let maxVol = -1;
  for (let r = 0; r < rows; r++) {
    if (bins[r].totalVol > maxVol) {
      maxVol = bins[r].totalVol;
      pocIndex = r;
    }
  }

  // Value Area (70% of total volume expanding outward from POC)
  const targetVol = totalVolume * 0.7;
  let accVol = bins[pocIndex].totalVol;
  let vaLowIdx = pocIndex;
  let vaHighIdx = pocIndex;

  while (accVol < targetVol && (vaLowIdx > 0 || vaHighIdx < rows - 1)) {
    const nextLow = vaLowIdx > 0 ? bins[vaLowIdx - 1].totalVol : -1;
    const nextHigh = vaHighIdx < rows - 1 ? bins[vaHighIdx + 1].totalVol : -1;
    if (nextLow < 0 && nextHigh < 0) break;
    if (nextHigh >= nextLow) {
      vaHighIdx += 1;
      accVol += bins[vaHighIdx].totalVol;
    } else {
      vaLowIdx -= 1;
      accVol += bins[vaLowIdx].totalVol;
    }
  }

  return {
    minPrice,
    maxPrice,
    step,
    bins,
    maxVol: Math.max(0, maxVol),
    pocIndex,
    pocPrice: bins[pocIndex].mid,
    vahPrice: bins[vaHighIdx].high,
    valPrice: bins[vaLowIdx].low,
  };
}

export type PitchforkVariant = 'standard' | 'schiff' | 'modified_schiff' | 'inside';

export function computePitchforkLines(
  c0: Point2D,
  c1: Point2D,
  c2: Point2D,
  variant: PitchforkVariant,
): {
  origin: Point2D;
  medianThrough: Point2D;
  upperAnchor: Point2D;
  lowerAnchor: Point2D;
} {
  const mid12: Point2D = { x: (c1.x + c2.x) / 2, y: (c1.y + c2.y) / 2 };
  switch (variant) {
    case 'schiff':
      return {
        origin: { x: c0.x, y: (c0.y + c1.y) / 2 },
        medianThrough: mid12,
        upperAnchor: c1,
        lowerAnchor: c2,
      };
    case 'modified_schiff':
      return {
        origin: { x: (c0.x + c1.x) / 2, y: (c0.y + c1.y) / 2 },
        medianThrough: mid12,
        upperAnchor: c1,
        lowerAnchor: c2,
      };
    case 'inside':
      return {
        origin: { x: (c0.x + c1.x) / 2, y: (c0.y + c1.y) / 2 },
        medianThrough: c2,
        upperAnchor: c0,
        lowerAnchor: c1,
      };
    case 'standard':
    default:
      return {
        origin: c0,
        medianThrough: mid12,
        upperAnchor: c1,
        lowerAnchor: c2,
      };
  }
}

export function computeFibExtensionPrices(
  p0: number,
  p1: number,
  p2: number,
  levels: FibRatioItem[],
  reverse: boolean,
  logScale = false,
): Array<FibRatioItem & { price: number }> {
  const delta = p1 - p0;
  // Log spacing: the move is a ratio (p1 / p0) applied from p2.
  const useLog = logScale && p0 > 0 && p1 > 0 && p2 > 0;
  const logDelta = useLog ? Math.log(p1 / p0) : 0;
  const result: Array<FibRatioItem & { price: number }> = [];
  for (const lv of levels) {
    if (!lv.enabled || !Number.isFinite(lv.value)) continue;
    const sign = reverse ? -1 : 1;
    const price = useLog
      ? p2 * Math.exp(sign * logDelta * lv.value)
      : p2 + sign * delta * lv.value;
    result.push({
      value: lv.value,
      color: lv.color,
      enabled: lv.enabled,
      price,
    });
  }
  return result;
}

export function computeHarmonicRatio(
  pA: number,
  pB: number,
  pC: number,
  pD: number,
): number | null {
  const denom = Math.abs(pB - pA);
  if (denom <= 1e-12) return null;
  return Math.abs(pD - pC) / denom;
}

export function sampleQuadraticBezier(
  p0: Point2D,
  ctrl: Point2D,
  p1: Point2D,
  steps = 32,
): Point2D[] {
  const n = Math.max(4, Math.round(steps));
  const pts: Point2D[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    pts.push({
      x: u * u * p0.x + 2 * u * t * ctrl.x + t * t * p1.x,
      y: u * u * p0.y + 2 * u * t * ctrl.y + t * t * p1.y,
    });
  }
  return pts;
}

export function sampleCubicBezier(
  p0: Point2D,
  c1: Point2D,
  c2: Point2D,
  p1: Point2D,
  steps = 40,
): Point2D[] {
  const n = Math.max(4, Math.round(steps));
  const pts: Point2D[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    const u2 = u * u;
    const t2 = t * t;
    pts.push({
      x: u2 * u * p0.x + 3 * u2 * t * c1.x + 3 * u * t2 * c2.x + t2 * t * p1.x,
      y: u2 * u * p0.y + 3 * u2 * t * c1.y + 3 * u * t2 * c2.y + t2 * t * p1.y,
    });
  }
  return pts;
}

export function sampleEllipsePoints(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rotationRad = 0,
  steps = 64,
): Point2D[] {
  const n = Math.max(8, Math.round(steps));
  const safeRx = Math.max(0.5, rx);
  const safeRy = Math.max(0.5, ry);
  const cosR = Math.cos(rotationRad);
  const sinR = Math.sin(rotationRad);
  const pts: Point2D[] = [];
  for (let i = 0; i < n; i++) {
    const theta = (i / n) * Math.PI * 2;
    const lx = safeRx * Math.cos(theta);
    const ly = safeRy * Math.sin(theta);
    pts.push({
      x: cx + lx * cosR - ly * sinR,
      y: cy + lx * sinR + ly * cosR,
    });
  }
  return pts;
}

export function sampleFibSpiralPoints(
  origin: Point2D,
  refPt: Point2D,
  turns = 2.5,
  steps = 160,
): Point2D[] {
  const r0 = Math.hypot(refPt.x - origin.x, refPt.y - origin.y);
  if (!Number.isFinite(r0) || r0 < 1) return [];
  const phi = (1 + Math.sqrt(5)) / 2;
  const theta0 = Math.atan2(refPt.y - origin.y, refPt.x - origin.x);
  const startT = -Math.PI;
  const endT = turns * Math.PI * 2;
  const n = Math.max(24, Math.round(steps));
  const pts: Point2D[] = [];

  for (let i = 0; i <= n; i++) {
    const t = startT + ((endT - startT) * i) / n;
    const r = Math.min(4000, r0 * Math.pow(phi, (2 * t) / Math.PI));
    const angle = theta0 + t;
    pts.push({
      x: origin.x + r * Math.cos(angle),
      y: origin.y + r * Math.sin(angle),
    });
    if (r >= 4000) break;
  }
  return pts;
}

export function sampleSineWavePoints(
  c0: Point2D,
  c1: Point2D,
  bounding: BoundingBox,
  steps = 160,
): Point2D[] {
  const halfT = Math.max(4, Math.abs(c1.x - c0.x));
  const amp = (c1.y - c0.y) / 2;
  const centerY = (c0.y + c1.y) / 2;
  const w = Math.max(1, bounding.width);
  const n = Math.max(16, Math.round(steps));
  const pts: Point2D[] = [];

  for (let i = 0; i <= n; i++) {
    const x = (w * i) / n;
    const phase = ((x - c0.x) / halfT) * Math.PI - Math.PI / 2;
    pts.push({
      x,
      y: centerY - amp * Math.sin(phase),
    });
  }
  return pts;
}

export function computeRotatedRectCorners(
  c0: Point2D,
  c1: Point2D,
  c2: Point2D,
): [Point2D, Point2D, Point2D, Point2D] {
  const dx = c1.x - c0.x;
  const dy = c1.y - c0.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) {
    const w = c2.x - c0.x;
    const h = c2.y - c0.y;
    return [
      c0,
      { x: c0.x + w, y: c0.y },
      { x: c0.x + w, y: c0.y + h },
      { x: c0.x, y: c0.y + h },
    ];
  }
  const nx = -dy / len;
  const ny = dx / len;
  const proj = (c2.x - c0.x) * nx + (c2.y - c0.y) * ny;
  const ox = nx * proj;
  const oy = ny * proj;
  return [
    c0,
    c1,
    { x: c1.x + ox, y: c1.y + oy },
    { x: c0.x + ox, y: c0.y + oy },
  ];
}

export function computeArrowHeadPoints(
  from: Point2D,
  to: Point2D,
  headLen = 12,
  spreadRad = Math.PI / 7,
): [Point2D, Point2D, Point2D] {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const left: Point2D = {
    x: to.x - headLen * Math.cos(angle - spreadRad),
    y: to.y - headLen * Math.sin(angle - spreadRad),
  };
  const right: Point2D = {
    x: to.x - headLen * Math.cos(angle + spreadRad),
    y: to.y - headLen * Math.sin(angle + spreadRad),
  };
  return [to, left, right];
}

export function computePositionMetrics(
  side: 'long' | 'short',
  entry: number,
  target: number,
  stop: number,
): {
  profitDiff: number;
  profitPct: number;
  riskDiff: number;
  riskPct: number;
  rr: number;
} {
  const sign = side === 'long' ? 1 : -1;
  const profitDiff = (target - entry) * sign;
  const riskDiff = (entry - stop) * sign;
  const denom = Math.abs(entry) > 1e-12 ? Math.abs(entry) : 1;
  const profitPct = (profitDiff / denom) * 100;
  const riskPct = (riskDiff / denom) * 100;
  const rr = Math.abs(riskDiff) > 1e-12 ? profitDiff / Math.abs(riskDiff) : 0;
  return { profitDiff, profitPct, riskDiff, riskPct, rr };
}

/**
 * Position size from account size and risk: the quantity whose loss at the
 * stop equals the risk budget, capped by what account × leverage can buy.
 * Amounts are in the account's currency; loss is positive.
 */
export function computePositionSize(input: {
  account: number;
  risk: number;
  riskUnit: 'percent' | 'amount';
  leverage: number;
  entry: number;
  target: number;
  stop: number;
}): { qty: number; riskAmount: number; profitAmount: number; lossAmount: number; capped: boolean } {
  const { account, risk, riskUnit, entry, target, stop } = input;
  const leverage = input.leverage > 0 ? input.leverage : 1;
  const riskAmount = Math.max(0, riskUnit === 'percent' ? (account * risk) / 100 : risk);
  const stopDist = Math.abs(entry - stop);
  let qty = stopDist > 1e-12 ? riskAmount / stopDist : 0;
  const maxQty = Math.abs(entry) > 1e-12 ? (account * leverage) / Math.abs(entry) : Infinity;
  const capped = qty > maxQty;
  if (capped) qty = Math.max(0, maxQty);
  return {
    qty,
    riskAmount,
    profitAmount: qty * Math.abs(target - entry),
    lossAmount: qty * stopDist,
    capped,
  };
}

/** Quantity text: whole units from 100 up, otherwise up to 4 significant digits. */
export function formatPositionQty(qty: number): string {
  if (!Number.isFinite(qty) || qty <= 0) return '0';
  if (qty >= 100) return Math.round(qty).toLocaleString('en-US');
  return String(Number(qty.toPrecision(4)));
}

/** Share of the visible price span used as the default stop distance. */
export const POSITION_DEFAULT_RISK_RATIO = 0.08;
/** Default reward : risk. */
export const POSITION_DEFAULT_RR = 2;

/**
 * Points for a long / short position placed with one click at `entryIndex`:
 * [entry, target, stop, right edge]. Target and stop sit on the right corners;
 * the right edge sits on the entry price. Sizes follow the viewport:
 * the stop is 8% of the visible price span, the target twice that, and the
 * box is ~13% of the visible bars wide (at least 10).
 */
export function computeDefaultPositionPoints(input: {
  side: 'long' | 'short';
  entryIndex: number;
  entryValue: number;
  /** Bar timestamps of the loaded series, oldest first. */
  timestamps: readonly number[];
  visibleBars: number;
  priceTop: number;
  priceBottom: number;
}): Array<{ timestamp: number; value: number }> {
  const { side, entryIndex, entryValue, timestamps } = input;
  let span = Math.abs(input.priceTop - input.priceBottom);
  if (!(span > 0) || !Number.isFinite(span)) span = Math.abs(entryValue) * 0.05 || 1;
  const risk = span * POSITION_DEFAULT_RISK_RATIO;
  const reward = risk * POSITION_DEFAULT_RR;
  const dir = side === 'long' ? 1 : -1;
  const target = entryValue + dir * reward;
  // Keep a long's stop above zero on very low-priced symbols.
  const stop = side === 'long' ? Math.max(entryValue - risk, entryValue * 0.01) : entryValue + risk;

  const bars = Math.max(10, Math.round(Math.max(0, input.visibleBars) * 0.13));
  const n = timestamps.length;
  const interval = n >= 2 ? Math.max(1, timestamps[n - 1] - timestamps[n - 2]) : 60_000;
  const tsAt = (idx: number): number => {
    if (n === 0) return idx * interval;
    if (idx < 0) return timestamps[0] + idx * interval;
    if (idx < n) return timestamps[idx];
    return timestamps[n - 1] + (idx - (n - 1)) * interval;
  };
  const entryTs = tsAt(Math.round(entryIndex));
  const rightTs = tsAt(Math.round(entryIndex) + bars);
  return [
    { timestamp: entryTs, value: entryValue },
    { timestamp: rightTs, value: target },
    { timestamp: rightTs, value: stop },
    { timestamp: rightTs, value: entryValue },
  ];
}

/**
 * Keeps a 4-point position box rectangular while one anchor is dragged.
 * Target and stop sit on the box's right corners, so dragging either one
 * stretches the box diagonally: its price sets the level, its time sets the
 * right edge (which the other corner and the right-edge handle follow). The
 * right-edge handle stays on the entry line; the entry moves the left edge.
 */
export function constrainPositionPoints(
  points: Array<{ timestamp?: number; dataIndex?: number; value?: number }>,
  movedIndex: number,
): void {
  if (points.length < 4) return;
  const right = movedIndex === 1 || movedIndex === 2 ? points[movedIndex] : points[3];
  for (const i of [1, 2, 3]) {
    if (points[i] === right) continue;
    points[i].timestamp = right.timestamp;
    points[i].dataIndex = right.dataIndex;
  }
  points[3].value = points[0].value;
}

export function generateGhostCandles(
  p0Val: number,
  p1Val: number,
  count: number,
  seed: number,
): Array<{ open: number; high: number; low: number; close: number }> {
  const n = Math.max(2, Math.min(80, Math.round(count)));
  const span = p1Val - p0Val;
  const stepDrift = span / n;
  const volatility = Math.max(Math.abs(span) * 0.14, Math.abs(p0Val) * 0.004, 1e-6);

  let state = (Math.abs(Math.round(seed)) % 2147483646) + 1;
  const nextRand = () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };

  const bars: Array<{ open: number; high: number; low: number; close: number }> = [];
  let cur = p0Val;
  for (let i = 0; i < n; i++) {
    const isLast = i === n - 1;
    const open = cur;
    const noise = (nextRand() - 0.5) * volatility;
    const close = isLast ? p1Val : open + stepDrift + noise;
    const wickUp = nextRand() * volatility * 0.65;
    const wickDown = nextRand() * volatility * 0.65;
    const high = Math.max(open, close) + wickUp;
    const low = Math.min(open, close) - wickDown;
    bars.push({ open, high, low, close });
    cur = close;
  }
  return bars;
}

export function formatCompactDuration(ms: number): string {
  const absMs = Math.abs(ms);
  if (!Number.isFinite(absMs) || absMs < 60_000) {
    const secs = Math.round(absMs / 1000);
    return `${secs}秒`;
  }
  const totalMinutes = Math.round(absMs / 60_000);
  if (totalMinutes < 60) {
    return `${totalMinutes}分`;
  }
  const totalHours = Math.floor(totalMinutes / 60);
  const remMinutes = totalMinutes % 60;
  if (totalHours < 24) {
    return remMinutes > 0 ? `${totalHours}时 ${remMinutes}分` : `${totalHours}时`;
  }
  const totalDays = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  if (totalDays < 30) {
    return remHours > 0 ? `${totalDays}天 ${remHours}时` : `${totalDays}天`;
  }
  const months = Math.floor(totalDays / 30);
  const remDays = totalDays % 30;
  return remDays > 0 ? `${months}月 ${remDays}天` : `${months}月`;
}

export function resolvePointDataIndex(
  point: { dataIndex?: number; timestamp?: number } | undefined,
  coord: Point2D | undefined,
  xAxis: { convertFromPixel: (px: number) => number } | null | undefined,
  dataList: Array<{ timestamp: number }>,
): number {
  if (
    point &&
    typeof point.dataIndex === 'number' &&
    Number.isFinite(point.dataIndex)
  ) {
    return Math.round(point.dataIndex);
  }
  if (
    point &&
    typeof point.timestamp === 'number' &&
    Number.isFinite(point.timestamp) &&
    dataList.length > 0
  ) {
    const target = point.timestamp;
    let lo = 0;
    let hi = dataList.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (dataList[mid].timestamp < target) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    if (lo > 0) {
      const dLo = Math.abs(dataList[lo].timestamp - target);
      const dPrev = Math.abs(dataList[lo - 1].timestamp - target);
      return dPrev <= dLo ? lo - 1 : lo;
    }
    return lo;
  }
  if (coord && xAxis) {
    const idx = xAxis.convertFromPixel(coord.x);
    if (Number.isFinite(idx)) return Math.round(idx);
  }
  return 0;
}
