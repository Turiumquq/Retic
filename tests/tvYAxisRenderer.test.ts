import assert from 'node:assert/strict';
import test from 'node:test';
import {
  layoutAxisBadges,
  parseCssColor,
  pickBadgeTextColor,
  type AxisBadgeInput,
} from '../src/renderer/engine/tvYAxisRenderer.js';

test('parseCssColor & pickBadgeTextColor select crisp high-contrast text colors', () => {
  assert.deepEqual(parseCssColor('#2962ff'), { r: 41, g: 98, b: 255, a: 1 });
  assert.deepEqual(parseCssColor('rgba(220, 231, 247, 0.9)'), { r: 220, g: 231, b: 247, a: 0.9 });
  assert.equal(parseCssColor('transparent'), null);

  // Dark/saturated indicator & price backgrounds -> white text
  assert.equal(pickBadgeTextColor('#2962ff'), '#ffffff');
  assert.equal(pickBadgeTextColor('#089981'), '#ffffff');
  assert.equal(pickBadgeTextColor('#ef4444'), '#ffffff');
  assert.equal(pickBadgeTextColor('#a855f7'), '#ffffff');

  // Bright yellow / pale ice-blue backgrounds -> dark ink text
  assert.equal(pickBadgeTextColor('#facc15'), '#111827');
  assert.equal(pickBadgeTextColor('#dce7f7'), '#111827');
  assert.equal(pickBadgeTextColor('#22d3ee'), '#111827');
});

test('layoutAxisBadges keeps Last Price anchored and stacks 最高价 above / 最低价 below without overlap', () => {
  const items: AxisBadgeInput[] = [
    // Last price + countdown (10px up, 28px down) at y = 100
    { id: 'last_price', priority: 0, idealY: 100, topExtent: 10, bottomExtent: 28, preferDir: 'nearest' },
    // 最高价 very close above last price at y = 96 -> should push cleanly above last_price.top (90)
    { id: 'vis_high', priority: 1, idealY: 96, topExtent: 10, bottomExtent: 10, preferDir: 'up' },
    // 最低价 close below last price at y = 120 -> should push cleanly below last_price.bottom (128)
    { id: 'vis_low', priority: 1, idealY: 120, topExtent: 10, bottomExtent: 10, preferDir: 'down' },
    // EMA line right at y = 105 -> should find nearest free slot without overlapping any of the 3
    { id: 'ind:ema20', priority: 2, idealY: 105, topExtent: 10, bottomExtent: 10, preferDir: 'nearest' },
  ];

  const layouts = layoutAxisBadges(items, 400, 1);
  assert.equal(layouts.length, 4);

  const byId = Object.fromEntries(layouts.map((l) => [l.id, l]));
  // Last price stays anchored at y = 100 (top = 90, bottom = 128)
  assert.equal(byId.last_price.anchorY, 100);
  assert.equal(byId.last_price.top, 90);
  assert.equal(byId.last_price.bottom, 128);

  // 最高价 sits cleanly above last_price (bottom <= 89)
  assert.ok(byId.vis_high.bottom <= byId.last_price.top - 1);
  // 最低价 sits cleanly below last_price (top >= 129)
  assert.ok(byId.vis_low.top >= byId.last_price.bottom + 1);

  // Zero pairwise overlaps across all 4 badges
  const sorted = [...layouts].sort((a, b) => a.top - b.top);
  for (let i = 1; i < sorted.length; i++) {
    assert.ok(
      sorted[i].top >= sorted[i - 1].bottom + 1,
      `Badge ${sorted[i].id} (${sorted[i].top}) overlaps ${sorted[i - 1].id} (${sorted[i - 1].bottom})`,
    );
  }
});

test('layoutAxisBadges clamps badges cleanly within pane height', () => {
  const items: AxisBadgeInput[] = [
    { id: 'last_price', priority: 0, idealY: 395, topExtent: 10, bottomExtent: 26, preferDir: 'nearest' },
    { id: 'vis_high', priority: 1, idealY: 2, topExtent: 10, bottomExtent: 10, preferDir: 'up' },
  ];
  const layouts = layoutAxisBadges(items, 400, 1);
  const byId = Object.fromEntries(layouts.map((l) => [l.id, l]));
  assert.ok(byId.last_price.bottom <= 400);
  assert.ok(byId.vis_high.top >= 0);
});

test('layoutAxisBadges preserves monotonic price order among colliding indicator badges', () => {
  // Reproduces SOXX case: last_price blocks below, EMA20 (higher price, smaller y=266)
  // and EMA5 (lower price, larger y=270) both squeeze above last_price -> EMA20 must stay above EMA5.
  const items: AxisBadgeInput[] = [
    { id: 'last_price', priority: 0, idealY: 290, topExtent: 10, bottomExtent: 10, preferDir: 'nearest' },
    { id: 'ind:ema20', priority: 2, idealY: 266, topExtent: 10, bottomExtent: 10, preferDir: 'nearest' },
    { id: 'ind:ema5', priority: 2, idealY: 270, topExtent: 10, bottomExtent: 10, preferDir: 'nearest' },
  ];
  const layouts = layoutAxisBadges(items, 500, 1);
  const byId = Object.fromEntries(layouts.map((l) => [l.id, l]));
  assert.ok(
    byId['ind:ema20'].top < byId['ind:ema5'].top,
    `Expected higher price ema20 (${byId['ind:ema20'].top}) above lower price ema5 (${byId['ind:ema5'].top})`,
  );
  assert.ok(byId['ind:ema5'].bottom <= byId.last_price.top - 1);
});
