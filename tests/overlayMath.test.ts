import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  clipLineToBounding,
  clipRayToBounding,
  computeAnchoredVwap,
  computeArrowHeadPoints,
  computeFibExtensionPrices,
  computeHarmonicRatio,
  computeLinearRegression,
  computePitchforkLines,
  computePositionMetrics,
  computePositionSize,
  formatPositionQty,
  computeRotatedRectCorners,
  computeTrendAngleDeg,
  computeVolumeProfile,
  formatCompactDuration,
  generateGhostCandles,
  resolvePointDataIndex,
  sampleCubicBezier,
  sampleEllipsePoints,
  sampleFibSpiralPoints,
  sampleQuadraticBezier,
  sampleSineWavePoints,
} from '../src/renderer/engine/overlays/overlayMath.js';

describe('Overlay Geometry & Quantitative Math Helpers', () => {
  it('clips rays and infinite lines cleanly to bounding box', () => {
    const box = { width: 800, height: 600 };

    const rayRight = clipRayToBounding({ x: 100, y: 100 }, { x: 200, y: 100 }, box);
    assert.deepEqual(rayRight, { x: 800, y: 100 });

    const rayDiag = clipRayToBounding({ x: 100, y: 100 }, { x: 200, y: 200 }, box);
    assert.deepEqual(rayDiag, { x: 600, y: 600 });

    assert.equal(clipRayToBounding({ x: 50, y: 50 }, { x: 50, y: 50 }, box), null);

    const line = clipLineToBounding({ x: 100, y: 100 }, { x: 200, y: 200 }, box);
    assert.ok(line);
    assert.deepEqual(line[0], { x: 0, y: 0 });
    assert.deepEqual(line[1], { x: 600, y: 600 });

    const vert = clipLineToBounding({ x: 250, y: 100 }, { x: 250, y: 300 }, box);
    assert.ok(vert);
    assert.deepEqual(vert[0], { x: 250, y: 0 });
    assert.deepEqual(vert[1], { x: 250, y: 600 });
  });

  it('computes trend angles accurately', () => {
    assert.ok(Math.abs(computeTrendAngleDeg({ x: 0, y: 100 }, { x: 100, y: 100 }) - 0) < 1e-9);
    assert.ok(Math.abs(computeTrendAngleDeg({ x: 0, y: 100 }, { x: 100, y: 0 }) - 45) < 1e-9);
    assert.ok(Math.abs(computeTrendAngleDeg({ x: 0, y: 0 }, { x: 100, y: 100 }) - (-45)) < 1e-9);
  });

  it('computes OLS linear regression with exact fit and noisy series', () => {
    const exact = [10, 12, 14, 16, 18];
    const regExact = computeLinearRegression(exact, 0, 4);
    assert.ok(regExact);
    assert.ok(Math.abs(regExact.slope - 2) < 1e-9);
    assert.ok(Math.abs(regExact.intercept - 10) < 1e-9);
    assert.ok(Math.abs(regExact.stdDev) < 1e-9);
    assert.ok(Math.abs(regExact.pearsonR - 1) < 1e-9);
    assert.ok(Math.abs(regExact.startY - 10) < 1e-9);
    assert.ok(Math.abs(regExact.endY - 18) < 1e-9);

    const noisy = [10, 13, 13, 17, 17];
    const regNoisy = computeLinearRegression(noisy, 0, 4);
    assert.ok(regNoisy);
    assert.ok(regNoisy.stdDev > 0);
    assert.ok(regNoisy.pearsonR > 0.8 && regNoisy.pearsonR < 1);
    assert.equal(computeLinearRegression([10], 0, 0), null);
  });

  it('computes Anchored VWAP and standard deviation bands accurately', () => {
    const bars = [
      { high: 12, low: 8, close: 10, volume: 100 }, // tp = 10
      { high: 22, low: 18, close: 20, volume: 100 }, // tp = 20 -> cum avg = 15
    ];
    const res = computeAnchoredVwap(bars, 0);
    assert.equal(res.length, 2);
    assert.ok(Math.abs(res[0].vwap - 10) < 1e-9);
    assert.ok(Math.abs(res[0].upper1 - 10) < 1e-9);
    assert.ok(Math.abs(res[1].vwap - 15) < 1e-9);
    assert.ok(Math.abs(res[1].upper1 - 20) < 1e-9);
    assert.ok(Math.abs(res[1].lower1 - 10) < 1e-9);

    // Zero-volume fallback uses equal weighting
    const zeroVol = [
      { high: 10, low: 10, close: 10, volume: 0 },
      { high: 20, low: 20, close: 20, volume: 0 },
    ];
    const resZero = computeAnchoredVwap(zeroVol, 0);
    assert.ok(Math.abs(resZero[1].vwap - 15) < 1e-9);
  });

  it('computes Volume Profile bins, POC, and 70% Value Area', () => {
    const bars = [
      { open: 100, high: 102, low: 98, close: 101, volume: 100 },
      { open: 101, high: 105, low: 100, close: 104, volume: 500 },
      { open: 104, high: 104, low: 102, close: 102, volume: 200 },
      { open: 102, high: 110, low: 101, close: 108, volume: 100 },
    ];
    const vp = computeVolumeProfile(bars, 0, 3, 24);
    assert.ok(vp);
    assert.equal(vp.bins.length, 24);
    assert.ok(vp.maxVol > 0);
    assert.ok(vp.valPrice <= vp.pocPrice && vp.pocPrice <= vp.vahPrice);
    const sumTotal = vp.bins.reduce((acc, b) => acc + b.totalVol, 0);
    assert.ok(Math.abs(sumTotal - 900) < 1e-6);
  });

  it('computes all 4 Pitchfork variants correctly', () => {
    const c0 = { x: 0, y: 100 };
    const c1 = { x: 40, y: 20 };
    const c2 = { x: 80, y: 80 };

    const std = computePitchforkLines(c0, c1, c2, 'standard');
    assert.deepEqual(std.origin, c0);
    assert.deepEqual(std.medianThrough, { x: 60, y: 50 });

    const schiff = computePitchforkLines(c0, c1, c2, 'schiff');
    assert.deepEqual(schiff.origin, { x: 0, y: 60 });

    const modSchiff = computePitchforkLines(c0, c1, c2, 'modified_schiff');
    assert.deepEqual(modSchiff.origin, { x: 20, y: 60 });

    const inside = computePitchforkLines(c0, c1, c2, 'inside');
    assert.deepEqual(inside.origin, { x: 20, y: 60 });
    assert.deepEqual(inside.medianThrough, c2);
  });

  it('computes Fib Extension prices and Harmonic ratios', () => {
    const levels = [
      { value: 0, color: '#787b86', enabled: true },
      { value: 0.618, color: '#009688', enabled: true },
      { value: 1.618, color: '#2962ff', enabled: true },
    ];
    const ext = computeFibExtensionPrices(100, 150, 120, levels, false);
    assert.equal(ext.length, 3);
    assert.equal(ext[0].price, 120);
    assert.ok(Math.abs(ext[1].price - 150.9) < 1e-9);
    assert.ok(Math.abs(ext[2].price - 200.9) < 1e-9);

    const ratio = computeHarmonicRatio(100, 200, 200, 138.2);
    assert.ok(ratio !== null && Math.abs(ratio - 0.618) < 1e-9);
    assert.equal(computeHarmonicRatio(100, 100, 100, 120), null);
  });

  it('computes Long and Short Position risk/reward metrics', () => {
    const longM = computePositionMetrics('long', 100, 130, 90);
    assert.equal(longM.profitDiff, 30);
    assert.equal(longM.riskDiff, 10);
    assert.ok(Math.abs(longM.profitPct - 30) < 1e-9);
    assert.ok(Math.abs(longM.rr - 3) < 1e-9);

    const shortM = computePositionMetrics('short', 100, 70, 115);
    assert.equal(shortM.profitDiff, 30);
    assert.equal(shortM.riskDiff, 15);
    assert.ok(Math.abs(shortM.rr - 2) < 1e-9);
  });

  it('sizes a position from account, risk and leverage', () => {
    // 1% of 10000 = 100 at risk, stop 10 away -> 10 units.
    const pct = computePositionSize({
      account: 10000, risk: 1, riskUnit: 'percent', leverage: 1, entry: 100, target: 130, stop: 90,
    });
    assert.ok(Math.abs(pct.qty - 10) < 1e-9);
    assert.ok(Math.abs(pct.profitAmount - 300) < 1e-9);
    assert.ok(Math.abs(pct.lossAmount - 100) < 1e-9);
    assert.equal(pct.capped, false);

    // 500 at risk with stop 1 away wants 500 units, but 10000 × 2 buys only 200.
    const capped = computePositionSize({
      account: 10000, risk: 500, riskUnit: 'amount', leverage: 2, entry: 100, target: 98, stop: 101,
    });
    assert.ok(Math.abs(capped.qty - 200) < 1e-9);
    assert.ok(Math.abs(capped.lossAmount - 200) < 1e-9);
    assert.equal(capped.capped, true);

    assert.equal(formatPositionQty(2.6874), '2.687');
    assert.equal(formatPositionQty(1234.5), '1,235');
  });

  it('samples curves, ellipses, spirals, sine waves, rotated rects, arrows, ghost bars, and indices', () => {
    const quad = sampleQuadraticBezier({ x: 0, y: 0 }, { x: 50, y: 100 }, { x: 100, y: 0 }, 16);
    assert.equal(quad.length, 17);
    assert.deepEqual(quad[0], { x: 0, y: 0 });
    assert.deepEqual(quad[16], { x: 100, y: 0 });

    const cubic = sampleCubicBezier({ x: 0, y: 0 }, { x: 30, y: 50 }, { x: 70, y: -50 }, { x: 100, y: 0 }, 20);
    assert.equal(cubic.length, 21);

    const ellipse = sampleEllipsePoints(100, 100, 40, 20, 0, 32);
    assert.equal(ellipse.length, 32);
    assert.ok(Math.abs(ellipse[0].x - 140) < 1e-9);

    const spiral = sampleFibSpiralPoints({ x: 200, y: 200 }, { x: 215, y: 200 }, 2, 80);
    assert.ok(spiral.length > 10);

    const sine = sampleSineWavePoints({ x: 100, y: 50 }, { x: 200, y: 150 }, { width: 800, height: 600 }, 64);
    assert.equal(sine.length, 65);

    const rectCorners = computeRotatedRectCorners({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 40 });
    assert.deepEqual(rectCorners, [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 40 },
      { x: 0, y: 40 },
    ]);

    const arrow = computeArrowHeadPoints({ x: 0, y: 0 }, { x: 100, y: 0 }, 10);
    assert.equal(arrow.length, 3);
    assert.deepEqual(arrow[0], { x: 100, y: 0 });

    const ghost = generateGhostCandles(100, 120, 12, 42);
    assert.equal(ghost.length, 12);
    assert.equal(ghost[11].close, 120);

    assert.equal(formatCompactDuration(45 * 60_000), '45分');
    assert.equal(formatCompactDuration(3 * 86_400_000 + 4 * 3_600_000), '3天 4时');

    const bars = [{ timestamp: 1000 }, { timestamp: 2000 }, { timestamp: 3000 }];
    assert.equal(resolvePointDataIndex({ timestamp: 1900 }, undefined, undefined, bars), 1);
    assert.equal(resolvePointDataIndex({ dataIndex: 2 }, undefined, undefined, bars), 2);
  });
});
