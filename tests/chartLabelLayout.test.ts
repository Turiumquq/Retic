import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateSvgTextWidth,
  selectNonOverlappingTickIndices,
  selectNonOverlappingValueLabels,
} from '../src/shared/fundamentalsUtils.js';

describe('chart label layout helpers', () => {
  it('estimates ASCII, currency symbols, and CJK character widths sensibly', () => {
    const asciiW = estimateSvgTextWidth('$115.84B', 10);
    const hkW = estimateSvgTextWidth('HK$150.00B', 10);
    const cjkW = estimateSvgTextWidth('¥100.00亿', 10);
    const unitW = estimateSvgTextWidth('¥100.00万亿', 10);

    assert.ok(asciiW > 40);
    assert.ok(hkW > asciiW);
    assert.ok(cjkW > asciiW);
    assert.ok(unitW > cjkW);
  });

  it('keeps all X ticks when spacing is generous', () => {
    const items = Array.from({ length: 8 }, (_, i) => ({
      x: 110 + i * 70,
      width: 28,
    }));
    const kept = selectNonOverlappingTickIndices(items, 8);
    assert.equal(kept.size, 8);
  });

  it('prevents last-two X tick crowding on 12-quarter narrow layout', () => {
    const items = Array.from({ length: 12 }, (_, i) => ({
      x: 70 + i * 28,
      width: 26,
    }));
    const kept = selectNonOverlappingTickIndices(items, 6);
    assert.equal(kept.has(0), true);
    assert.equal(kept.has(11), true);
    assert.equal(kept.has(10), false);

    const sorted = Array.from(kept).sort((a, b) => a - b);
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = items[sorted[i]];
      const b = items[sorted[i + 1]];
      assert.ok(Math.abs(a.x - b.x) >= (a.width + b.width) / 2 + 6);
    }
  });

  it('always keeps hovered X tick and suppresses colliding neighbors', () => {
    const items = Array.from({ length: 12 }, (_, i) => ({
      x: 70 + i * 28,
      width: 26,
    }));
    const kept = selectNonOverlappingTickIndices(items, 6, 10);
    assert.equal(kept.has(10), true);
    assert.equal(kept.has(11), false);
    assert.equal(kept.has(9), false);
  });

  it('shows all 8 value labels when there are no collisions or obstacle hits', () => {
    const items = Array.from({ length: 8 }, (_, i) => ({
      x: 120 + i * 74,
      y: 160 - i * 10,
      width: 48,
      height: 12,
      priority: i === 0 || i === 7 ? 1 : 0,
    }));
    const obstacles = [
      { x: 0, y: 0, w: 80, h: 264 },
      { x: 740, y: 0, w: 20, h: 264 },
    ];
    const kept = selectNonOverlappingValueLabels(items, obstacles, null, 8, 3);
    assert.equal(kept.size, 8);
  });

  it('thins crowded 12-quarter value labels with zero pairwise or obstacle overlaps', () => {
    const items = Array.from({ length: 12 }, (_, i) => ({
      x: 112 + i * 44,
      y: 130,
      width: 52,
      height: 12,
      priority: i >= 10 ? 2 : i === 0 ? 1 : 0,
    }));
    const obstacles = [
      { x: 0, y: 0, w: 78, h: 264 },
      { x: 640, y: 0, w: 20, h: 264 },
    ];
    const kept = selectNonOverlappingValueLabels(items, obstacles, null, 8, 3);
    assert.equal(kept.has(0), true);
    assert.equal(kept.has(11), true);
    assert.equal(kept.has(10), false);

    const sorted = Array.from(kept).sort((a, b) => a - b);
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = items[sorted[i]];
      const b = items[sorted[i + 1]];
      const sepX = Math.abs(a.x - b.x);
      assert.ok(sepX >= 52 + 8);
    }
  });

  it('rejects a static value label that intersects an obstacle, while keeping hovered priority', () => {
    const items = [
      { x: 75, y: 120, width: 52, height: 12, priority: 1 },
      { x: 200, y: 120, width: 52, height: 12, priority: 0 },
      { x: 320, y: 20, width: 52, height: 12, priority: 2 },
    ];
    const obstacles = [
      { x: 0, y: 0, w: 80, h: 264 }, // collides with item 0
      { x: 300, y: 2, w: 70, h: 14 }, // collides with item 2
    ];
    const keptIdle = selectNonOverlappingValueLabels(items, obstacles, null, 8, 3);
    assert.equal(keptIdle.has(0), false);
    assert.equal(keptIdle.has(1), true);
    assert.equal(keptIdle.has(2), false);

    const keptHovered = selectNonOverlappingValueLabels(items, obstacles, 2, 8, 3);
    assert.equal(keptHovered.has(2), true);
  });
});
