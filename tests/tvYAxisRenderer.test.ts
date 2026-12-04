import assert from 'node:assert/strict';
import test from 'node:test';
import {
  attachTradingViewYAxis,
  getVisibleRangeHighLow,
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

test('getVisibleRangeHighLow aligns with klinecharts realFrom/realTo and excludes off-screen left bars', () => {
  const dataList = [
    // Off-screen left bar (within [from, realFrom)) with lower low and higher high
    { timestamp: 1, open: 27100, high: 27500, low: 26988.01, close: 27050 },
    // Visible bars (within [realFrom, realTo))
    { timestamp: 2, open: 27050, high: 27369.36, low: 26988.63, close: 27200 },
    { timestamp: 3, open: 27200, high: 27300, low: 27100, close: 27197.23 },
  ];

  // 1. Candlestick mode prefers chartStore.getVisibleRangeHighLowPrice() directly
  const candleRes = getVisibleRangeHighLow(
    {
      getDataList: () => dataList,
      getVisibleRange: () => ({ from: 0, to: 3, realFrom: 1, realTo: 5 }),
      getVisibleRangeHighLowPrice: () => [
        { x: 100, price: 27369.36 },
        { x: 50, price: 26988.63 },
      ],
    },
    false,
  );
  assert.deepEqual(candleRes, { hi: 27369.36, lo: 26988.63 });

  // 2. Fallback scan (e.g. without getVisibleRangeHighLowPrice) uses [realFrom, realTo), not [from, to)
  const fallbackRes = getVisibleRangeHighLow(
    {
      getDataList: () => dataList,
      getVisibleRange: () => ({ from: 0, to: 3, realFrom: 1, realTo: 5 }),
    },
    false,
  );
  assert.deepEqual(fallbackRes, { hi: 27369.36, lo: 26988.63 });

  // 3. Area/line mode uses close within [realFrom, realTo)
  const lineRes = getVisibleRangeHighLow(
    {
      getDataList: () => dataList,
      getVisibleRange: () => ({ from: 0, to: 3, realFrom: 1, realTo: 5 }),
      getVisibleRangeHighLowPrice: () => [
        { x: 100, price: 27369.36 },
        { x: 50, price: 26988.63 },
      ],
    },
    true,
  );
  assert.deepEqual(lineRes, { hi: 27200, lo: 27197.23 });
});

test('attachTradingViewYAxis patches YAxisWidget recreated via pane.createYAxisWidget (e.g. % / log mode switch)', () => {
  const makeMockYAxisWidget = () => {
    let origMainCalls = 0;
    let origOverlayCalls = 0;
    const origUpdateMain = () => {
      origMainCalls++;
    };
    const origUpdateOverlay = () => {
      origOverlayCalls++;
    };
    return {
      updateMain: origUpdateMain,
      updateOverlay: origUpdateOverlay,
      origUpdateMain,
      origUpdateOverlay,
      getOrigMainCalls: () => origMainCalls,
      getOrigOverlayCalls: () => origOverlayCalls,
      _yAxis: { id: 'y_1' },
    };
  };

  const initialWidget = makeMockYAxisWidget();
  const createdWidgets: Array<ReturnType<typeof makeMockYAxisWidget>> = [];

  const pane = {
    getId: () => 'candle_pane',
    getYAxisWidgets: () => [initialWidget],
    getMainWidget: () => ({ updateMain: () => {} }),
    createYAxisWidget: () => {
      const w = makeMockYAxisWidget();
      createdWidgets.push(w);
      return w;
    },
  };
  const origCreate = pane.createYAxisWidget;

  const mockChart = {
    id: 'mock_chart',
    getDrawPanes: () => [pane],
  };

  const detach = attachTradingViewYAxis(
    mockChart as unknown as Parameters<typeof attachTradingViewYAxis>[0],
    {} as HTMLElement,
    () => ({ symbol: 'MSTR', resolvedTheme: 'light' }),
  );

  // Initial widget is patched
  assert.notEqual(initialWidget.updateMain, initialWidget.origUpdateMain);
  assert.notEqual(initialWidget.updateOverlay, initialWidget.origUpdateOverlay);

  // Switching Y-axis mode (normal -> percentage/logarithm) recreates the widget via pane.createYAxisWidget
  const created = pane.createYAxisWidget();
  assert.equal(created, createdWidgets[0]);
  assert.notEqual(created.updateMain, created.origUpdateMain);
  assert.notEqual(created.updateOverlay, created.origUpdateOverlay);

  // Detach restores original widget methods and pane.createYAxisWidget
  detach();
  created.updateMain();
  created.updateOverlay();
  assert.equal(created.getOrigMainCalls(), 1);
  assert.equal(created.getOrigOverlayCalls(), 1);
  assert.equal(pane.createYAxisWidget, origCreate);
  const afterDetach = pane.createYAxisWidget();
  assert.equal(afterDetach.updateMain, afterDetach.origUpdateMain);
  assert.equal(afterDetach.updateOverlay, afterDetach.origUpdateOverlay);
});

test('layoutAxisBadges separates multiple indicator badges sharing the exact same price as last price + countdown', () => {
  // Reproduces TSM case: last price 372.95 (+ countdown) and two MA/EMA values all at ~372.95
  const items: AxisBadgeInput[] = [
    { id: 'last_price', priority: 0, idealY: 220, topExtent: 10, bottomExtent: 28, preferDir: 'nearest' },
    { id: 'ind:ma5', priority: 2, idealY: 219.8, topExtent: 9.5, bottomExtent: 9.5, preferDir: 'nearest' },
    { id: 'ind:ma10', priority: 2, idealY: 220.0, topExtent: 9.5, bottomExtent: 9.5, preferDir: 'nearest' },
    { id: 'ind:ma20', priority: 2, idealY: 220.2, topExtent: 9.5, bottomExtent: 9.5, preferDir: 'nearest' },
  ];

  const layouts = layoutAxisBadges(items, 500, 2);
  assert.equal(layouts.length, 4);

  const sorted = [...layouts].sort((a, b) => a.top - b.top);
  for (let i = 1; i < sorted.length; i++) {
    assert.ok(
      sorted[i].top >= sorted[i - 1].bottom + 2,
      `Badge ${sorted[i].id} (top=${sorted[i].top}) overlaps or touches ${sorted[i - 1].id} (bottom=${sorted[i - 1].bottom})`,
    );
  }

  // Monotonic price order preserved across indicators
  const byId = Object.fromEntries(layouts.map((l) => [l.id, l]));
  assert.ok(byId['ind:ma5'].top < byId['ind:ma10'].top);
  assert.ok(byId['ind:ma10'].top < byId['ind:ma20'].top);
});
