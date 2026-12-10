import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDefaultPositionPoints,
  computePositionMetrics,
  constrainPositionPoints,
} from '../src/renderer/engine/overlays/overlayMath.js';

const H = 3600_000;
const timestamps = Array.from({ length: 200 }, (_, i) => i * H);

describe('computeDefaultPositionPoints', () => {
  const base = {
    entryIndex: 150,
    entryValue: 100,
    timestamps,
    visibleBars: 100,
    priceTop: 110,
    priceBottom: 90,
  };

  it('puts a long target above and the stop below at 2:1', () => {
    const [entry, target, stop, edge] = computeDefaultPositionPoints({ ...base, side: 'long' });
    assert.deepEqual(entry, { timestamp: 150 * H, value: 100 });
    assert.ok(Math.abs(stop.value - 98.4) < 1e-9); // 8% of a 20 span
    assert.ok(Math.abs(target.value - 103.2) < 1e-9);
    assert.equal(target.timestamp, edge.timestamp);
    assert.equal(stop.timestamp, edge.timestamp);
    assert.equal(edge.value, 100);
    assert.equal(edge.timestamp, 163 * H); // 13% of 100 visible bars
    const m = computePositionMetrics('long', entry.value, target.value, stop.value);
    assert.ok(Math.abs(m.rr - 2) < 1e-9);
  });

  it('mirrors for a short', () => {
    const [, target, stop] = computeDefaultPositionPoints({ ...base, side: 'short' });
    assert.ok(target.value < 100 && stop.value > 100);
  });

  it('keeps at least 10 bars and extends past the last bar', () => {
    const pts = computeDefaultPositionPoints({ ...base, side: 'long', entryIndex: 199, visibleBars: 20 });
    assert.equal(pts[3].timestamp, 209 * H);
  });

  it('falls back to a span around the price when the viewport is flat', () => {
    const [, target] = computeDefaultPositionPoints({
      ...base,
      side: 'long',
      priceTop: 100,
      priceBottom: 100,
    });
    assert.ok(target.value > 100);
  });

  it('never puts a long stop at or below zero', () => {
    const [, , stop] = computeDefaultPositionPoints({
      ...base,
      side: 'long',
      entryValue: 0.5,
      priceTop: 30,
      priceBottom: 0,
    });
    assert.ok(stop.value > 0);
  });
});

describe('constrainPositionPoints', () => {
  const box = () => [
    { timestamp: 10, dataIndex: 1, value: 100 },
    { timestamp: 50, dataIndex: 5, value: 110 },
    { timestamp: 50, dataIndex: 5, value: 95 },
    { timestamp: 50, dataIndex: 5, value: 100 },
  ];

  it('stretches diagonally from the target or stop corner', () => {
    const pts = box();
    pts[1] = { timestamp: 70, dataIndex: 7, value: 112 };
    constrainPositionPoints(pts, 1);
    assert.deepEqual(pts[1], { timestamp: 70, dataIndex: 7, value: 112 });
    assert.deepEqual(pts[2], { timestamp: 70, dataIndex: 7, value: 95 });
    assert.deepEqual(pts[3], { timestamp: 70, dataIndex: 7, value: 100 });
  });

  it('moves the right edge in time only and carries both corners', () => {
    const pts = box();
    pts[3] = { timestamp: 70, dataIndex: 7, value: 130 };
    constrainPositionPoints(pts, 3);
    assert.deepEqual(pts[3], { timestamp: 70, dataIndex: 7, value: 100 });
    assert.equal(pts[1].timestamp, 70);
    assert.equal(pts[2].dataIndex, 7);
  });

  it('moves the left edge and entry level with the entry', () => {
    const pts = box();
    pts[0] = { timestamp: 20, dataIndex: 2, value: 101 };
    constrainPositionPoints(pts, 0);
    assert.equal(pts[1].timestamp, 50);
    assert.equal(pts[3].value, 101);
    assert.equal(pts[1].value, 110);
  });

  it('leaves 3-point drawings from before alone', () => {
    const pts = box().slice(0, 3);
    pts[1] = { timestamp: 40, dataIndex: 4, value: 112 };
    constrainPositionPoints(pts, 1);
    assert.equal(pts[1].timestamp, 40);
  });
});
