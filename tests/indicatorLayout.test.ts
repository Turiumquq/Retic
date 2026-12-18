import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../electron/store.js';
import {
  createDefaultSlots,
  createDefaultState,
  DEFAULT_WATCHLIST,
} from '../src/shared/defaults.js';
import {
  cloneIndicatorInstance,
  cloneIndicatorsPreservingIds,
  COLLAPSED_SUB_PANE_HEIGHT,
  DEFAULT_SUB_PANE_HEIGHT,
  detachTabSlotIndicatorIds,
  getEffectiveIndicatorPaneType,
  hasVisibleOverlayVolume,
  isIndicatorVisibleOnTimeframe,
  isOverlayVolumeIndicator,
  MIN_SUB_PANE_HEIGHT,
  resolveAppliedSubPaneHeights,
  resolveIndicatorVisibility,
  resolveSharedIndicatorsFromLoaded,
  sanitizeIndicatorInstance,
  sanitizeIndicatorVisibility,
  sanitizePaneHeight,
  syncIndicatorsToTabs,
} from '../src/shared/indicatorLayoutUtils.js';
import {
  createTabFromTemplate,
  resolveTabsFromLoaded,
} from '../src/shared/tabUtils.js';
import type { IndicatorInstance, WorkspaceTab } from '../src/shared/types.js';

function makeIdFactory() {
  let seq = 0;
  return (prefix: string) => `${prefix}-test-${++seq}`;
}

function makeSubIndicator(
  instanceId: string,
  name: string,
  paneHeight?: number,
): IndicatorInstance {
  return {
    instanceId,
    kind: 'builtin',
    name,
    title: name,
    paneType: 'sub',
    paneHeight,
    params: { p0: 14 },
    visible: true,
  };
}

function makeOverlayIndicator(instanceId: string, name: string): IndicatorInstance {
  return {
    instanceId,
    kind: 'builtin',
    name,
    title: name,
    paneType: 'overlay',
    params: { p0: 20 },
    visible: true,
  };
}

describe('Indicator Layout Persistence & Multi-Window Sync', () => {
  it('sanitizes paneHeight and preserves exact heights when container has sufficient room', () => {
    assert.equal(sanitizePaneHeight(undefined), undefined);
    assert.equal(sanitizePaneHeight(-10), undefined);
    assert.equal(sanitizePaneHeight(0), undefined);
    assert.equal(sanitizePaneHeight(12), MIN_SUB_PANE_HEIGHT);
    assert.equal(sanitizePaneHeight(148.6), 149);
    assert.equal(sanitizePaneHeight(1200), 800);

    const subs = [
      { instanceId: 'vol', paneHeight: 140 },
      { instanceId: 'macd', paneHeight: 115 },
      { instanceId: 'rsi', paneHeight: undefined },
    ];

    // Zero/unknown container height returns desired heights as-is
    const zeroMap = resolveAppliedSubPaneHeights(subs, 0);
    assert.equal(zeroMap.get('vol'), 140);
    assert.equal(zeroMap.get('macd'), 115);
    assert.equal(zeroMap.get('rsi'), DEFAULT_SUB_PANE_HEIGHT);

    // Tall container (800px) fits 140 + 115 + 100 = 355px cleanly without distortion
    const tallMap = resolveAppliedSubPaneHeights(subs, 800);
    assert.equal(tallMap.get('vol'), 140);
    assert.equal(tallMap.get('macd'), 115);
    assert.equal(tallMap.get('rsi'), DEFAULT_SUB_PANE_HEIGHT);
  });

  it('scales sub-pane heights proportionally with >= 30px floor in tight containers (e.g. 4-chart split)', () => {
    const subs = [
      { instanceId: 'vol', paneHeight: 160 },
      { instanceId: 'macd', paneHeight: 140 },
      { instanceId: 'kdj', paneHeight: 120 },
      { instanceId: 'rsi', paneHeight: 100 },
    ];
    // Tight 280px split pane
    const scaled = resolveAppliedSubPaneHeights(subs, 280);
    const values = Array.from(scaled.values());
    assert.equal(values.length, 4);
    for (const h of values) {
      assert.ok(h >= MIN_SUB_PANE_HEIGHT, `expected ${h} >= ${MIN_SUB_PANE_HEIGHT}`);
    }
    const total = values.reduce((a, b) => a + b, 0);
    // Available: 280 - 28 (xAxis) - 4 (separators) - 78 (minCandle) = 170
    assert.ok(total <= 170, `expected total ${total} <= 170`);
    assert.ok(scaled.get('vol')! >= scaled.get('rsi')!);
  });

  it('sizes sub panes from their share of the chart, keeping the split-view candle floor', () => {
    const subs = [
      { instanceId: 'kdj', paneRatio: 0.22, paneHeight: 187 },
      { instanceId: 'rsi', paneHeight: 69 },
    ];
    // The share wins over the legacy px height.
    const full = resolveAppliedSubPaneHeights(subs, 850);
    assert.equal(full.get('kdj'), 187);
    assert.equal(full.get('rsi'), 69);
    const half = resolveAppliedSubPaneHeights(subs, 425);
    assert.equal(half.get('kdj'), 94);
    // 60% floor: 425 - 28 (axis) - 2 (separators) - 255 (candles) = 140 for the sub panes.
    const split = resolveAppliedSubPaneHeights(
      [{ instanceId: 'kdj', paneRatio: 0.4 }, { instanceId: 'rsi', paneRatio: 0.2 }],
      425,
      { minCandleShare: 0.6 },
    );
    const total = (split.get('kdj') ?? 0) + (split.get('rsi') ?? 0);
    assert.ok(total <= 140, `expected ${total} <= 140`);
    assert.ok(split.get('kdj')! > split.get('rsi')!);
  });

  it('migrates legacy multi-tab state without sharedIndicators using activeTab activeSlot and syncs all tabs/slots', () => {
    const fallbackSlots = createDefaultSlots();
    const tab1Slots = createDefaultSlots();
    tab1Slots[0] = {
      ...tab1Slots[0],
      indicators: [makeOverlayIndicator('old-ma', 'MA')],
    };
    const activeTabSlots = createDefaultSlots();
    const userIndicators: IndicatorInstance[] = [
      makeOverlayIndicator('user-ema', 'EMA'),
      makeSubIndicator('user-vol', 'VOL', 155),
      makeSubIndicator('user-macd', 'MACD', 130),
    ];
    activeTabSlots[0] = {
      ...activeTabSlots[0],
      instrument: DEFAULT_WATCHLIST[5], // NVDA
      indicators: userIndicators,
    };
    // Secondary slots in legacy state still held stale defaults
    assert.notEqual(activeTabSlots[1].indicators[0].instanceId, 'user-ema');

    const tabs: WorkspaceTab[] = [
      { id: 'tab-1', layout: '1', slots: tab1Slots, activeSlotId: 'slot-1' },
      { id: 'tab-active', layout: '1', slots: activeTabSlots, activeSlotId: 'slot-1' },
    ];

    const resolvedTabs = resolveTabsFromLoaded(
      { tabs, activeTabId: 'tab-active' },
      { layout: '1', slots: fallbackSlots },
    );

    const synced = resolveSharedIndicatorsFromLoaded(
      { tabs, activeTabId: 'tab-active' },
      resolvedTabs,
      true,
    );

    assert.equal(synced.sharedIndicators.length, 3);
    assert.equal(synced.sharedIndicators[1].paneHeight, 155);
    assert.equal(synced.sharedIndicators[2].paneHeight, 130);

    // Every slot in every tab now mirrors activeTab's active slot indicators
    for (const tab of synced.tabs) {
      for (const slot of tab.slots) {
        assert.deepEqual(
          slot.indicators.map((i) => ({ id: i.instanceId, h: i.paneHeight })),
          [
            { id: 'user-ema', h: undefined },
            { id: 'user-vol', h: 155 },
            { id: 'user-macd', h: 130 },
          ],
        );
      }
    }

    // Explicit empty sharedIndicators: [] must be preserved (user intentionally cleared all)
    const cleared = resolveSharedIndicatorsFromLoaded(
      { tabs, activeTabId: 'tab-active', sharedIndicators: [] },
      resolvedTabs,
      true,
    );
    assert.equal(cleared.sharedIndicators.length, 0);
    assert.equal(cleared.tabs[0].slots[0].indicators.length, 0);
    assert.equal(cleared.tabs[1].slots[2].indicators.length, 0);

    // Independent mode preserves each tab/slot's own indicators
    const independent = resolveSharedIndicatorsFromLoaded(
      { tabs, activeTabId: 'tab-active' },
      resolvedTabs,
      false,
    );
    assert.equal(independent.tabs[0].slots[0].indicators[0].instanceId, 'old-ma');
    assert.equal(independent.tabs[1].slots[0].indicators[0].instanceId, 'user-ema');
  });

  it('clones, syncs, detaches IDs, and populates new tabs with templateIndicators across all slots', () => {
    const shared: IndicatorInstance[] = [
      makeOverlayIndicator('s-ema', 'EMA'),
      makeSubIndicator('s-vol', 'VOL', 172),
    ];

    const preserved = cloneIndicatorsPreservingIds(shared);
    assert.equal(preserved[1].paneHeight, 172);
    preserved[1].paneHeight = 99;
    assert.equal(shared[1].paneHeight, 172);

    const newTab = createTabFromTemplate({
      id: 'tab-new',
      instrument: DEFAULT_WATCHLIST[13],
      fallbackSlots: createDefaultSlots(),
      idFactory: makeIdFactory(),
      templateIndicators: shared,
      preserveIndicatorIds: true,
    });
    assert.equal(newTab.slots.length, 4);
    for (const slot of newTab.slots) {
      assert.equal(slot.indicators.length, 2);
      assert.equal(slot.indicators[0].instanceId, 's-ema');
      assert.equal(slot.indicators[1].instanceId, 's-vol');
      assert.equal(slot.indicators[1].paneHeight, 172);
    }

    const syncedTabs = syncIndicatorsToTabs(
      [
        {
          id: 'tab-a',
          layout: '2h',
          slots: createDefaultSlots(),
          activeSlotId: 'slot-1',
        },
        newTab,
      ],
      shared,
    );
    const detached = detachTabSlotIndicatorIds(
      syncedTabs,
      'tab-a',
      'slot-1',
      makeIdFactory(),
    );
    assert.equal(detached[0].slots[0].indicators[0].instanceId, 's-ema');
    assert.notEqual(detached[0].slots[1].indicators[0].instanceId, 's-ema');
    assert.notEqual(detached[1].slots[0].indicators[0].instanceId, 's-ema');
    assert.equal(detached[1].slots[0].indicators[1].paneHeight, 172);
  });

  it('round-trips paneHeight, visibility, sharedIndicators, and migrates legacy sync setting through LocalStore', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antitrade-ind-store-'));
    try {
      const store = new LocalStore(tmpDir);
      const state = createDefaultState();
      const customLayout: IndicatorInstance[] = [
        {
          ...makeOverlayIndicator('bi-ema-keep', 'EMA'),
          visibility: {
            m: { enabled: true, min: 1, max: 30 },
            h: { enabled: false, min: 1, max: 24 },
            d: { enabled: false, min: 1, max: 365 },
            w: { enabled: false, min: 1, max: 52 },
            M: { enabled: false, min: 1, max: 24 },
          },
        },
        makeSubIndicator('bi-vol-keep', 'VOL', 168),
        makeSubIndicator('bi-macd-keep', 'MACD', 124),
      ];
      state.sharedIndicators = customLayout;
      state.tabs = syncIndicatorsToTabs(state.tabs, customLayout);
      state.slots = state.tabs[0].slots;
      state.uiState.indicatorsCollapsed = true;
      // Simulate legacy persisted state with syncIndicatorsAcrossCharts: false
      (state.settings as unknown as Record<string, unknown>).syncIndicatorsAcrossCharts = false;

      store.saveState(state);

      // Simulate restart with a fresh LocalStore instance
      const reloaded = new LocalStore(tmpDir).loadState();
      assert.equal(reloaded.uiState.indicatorsCollapsed, true);
      assert.equal(
        'syncIndicatorsAcrossCharts' in (reloaded.settings as unknown as Record<string, unknown>),
        false,
      );
      assert.equal(reloaded.sharedIndicators?.length, 3);
      assert.equal(reloaded.sharedIndicators?.[0].visibility?.m?.max, 30);
      assert.equal(reloaded.sharedIndicators?.[0].visibility?.d?.enabled, false);
      assert.equal(reloaded.sharedIndicators?.[1].paneHeight, 168);
      assert.equal(reloaded.sharedIndicators?.[2].paneHeight, 124);
      for (const slot of reloaded.tabs[0].slots) {
        assert.equal(slot.indicators.length, 3);
        assert.equal(slot.indicators[0].visibility?.m?.max, 30);
        assert.equal(slot.indicators[1].paneHeight, 168);
        assert.equal(slot.indicators[2].paneHeight, 124);
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('sanitizes and evaluates timeframe visibility rules across built-in and custom timeframes', () => {
    // Full default visibility normalizes to undefined
    const defVis = resolveIndicatorVisibility(undefined);
    assert.equal(sanitizeIndicatorVisibility(defVis), undefined);

    // Inverted/out-of-range bounds clamp and swap cleanly
    const clamped = sanitizeIndicatorVisibility({
      m: { enabled: true, min: 60, max: 5 },
      h: { enabled: true, min: 1, max: 999 },
      d: { enabled: false, min: 1, max: 365 },
      w: { enabled: false, min: 1, max: 52 },
      M: { enabled: false, min: 1, max: 24 },
    });
    assert.ok(clamped);
    assert.deepEqual(clamped.m, { enabled: true, min: 5, max: 60 });
    assert.deepEqual(clamped.h, { enabled: true, min: 1, max: 24 });
    assert.equal(clamped.d?.enabled, false);

    const ind: IndicatorInstance = {
      ...makeOverlayIndicator('vis-1', 'EMA'),
      visibility: clamped,
    };
    assert.equal(isIndicatorVisibleOnTimeframe(ind, '1m'), false);
    assert.equal(isIndicatorVisibleOnTimeframe(ind, '5m'), true);
    assert.equal(isIndicatorVisibleOnTimeframe(ind, '15m'), true);
    assert.equal(isIndicatorVisibleOnTimeframe(ind, '2h'), true);
    assert.equal(isIndicatorVisibleOnTimeframe(ind, '1d'), false);
    assert.equal(isIndicatorVisibleOnTimeframe(ind, '3d'), false);
    assert.equal(isIndicatorVisibleOnTimeframe(ind, '1w'), false);

    // Unrestricted indicator shows everywhere
    const plain = makeOverlayIndicator('vis-2', 'MA');
    assert.equal(isIndicatorVisibleOnTimeframe(plain, '1m'), true);
    assert.equal(isIndicatorVisibleOnTimeframe(plain, '1d'), true);
  });

  it('computes effective pane type and visibility for overlay vs sub-pane VOL mode', () => {
    const vol = makeSubIndicator('vol-1', 'VOL', 140);
    const hiddenVol: IndicatorInstance = { ...vol, visible: false };
    const macd = makeSubIndicator('macd-1', 'MACD', 120);
    const ma = makeOverlayIndicator('ma-1', 'MA');
    const customVol: IndicatorInstance = {
      instanceId: 'cs-vol',
      kind: 'custom',
      name: 'VOL',
      title: 'VOL',
      paneType: 'sub',
      params: {},
      visible: true,
      scriptId: 'script-1',
    };

    assert.equal(isOverlayVolumeIndicator(vol, 'sub'), false);
    assert.equal(isOverlayVolumeIndicator(vol, undefined), false);
    assert.equal(isOverlayVolumeIndicator(vol, 'overlay'), true);
    assert.equal(isOverlayVolumeIndicator(macd, 'overlay'), false);
    assert.equal(isOverlayVolumeIndicator(customVol, 'overlay'), false);

    assert.equal(getEffectiveIndicatorPaneType(vol, 'sub'), 'sub');
    assert.equal(getEffectiveIndicatorPaneType(vol, 'overlay'), 'overlay');
    assert.equal(getEffectiveIndicatorPaneType(macd, 'overlay'), 'sub');
    assert.equal(getEffectiveIndicatorPaneType(ma, 'sub'), 'overlay');

    assert.equal(hasVisibleOverlayVolume([ma, vol, macd], 'sub'), false);
    assert.equal(hasVisibleOverlayVolume([ma, hiddenVol, macd], 'overlay'), false);
    assert.equal(hasVisibleOverlayVolume([ma, vol, macd], 'overlay'), true);
  });

  it('persists and sanitizes volumeDisplayMode through LocalStore', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antitrade-vol-mode-'));
    try {
      const store = new LocalStore(tmpDir);
      const state = createDefaultState();
      assert.equal(state.settings.volumeDisplayMode, 'sub');

      state.settings.volumeDisplayMode = 'overlay';
      store.saveState(state);
      assert.equal(new LocalStore(tmpDir).loadState().settings.volumeDisplayMode, 'overlay');

      state.settings.volumeDisplayMode = 'sub';
      store.saveState(state);
      assert.equal(new LocalStore(tmpDir).loadState().settings.volumeDisplayMode, 'sub');

      // Invalid persisted value falls back to 'sub'
      const rawPath = path.join(tmpDir, 'state.json');
      const parsed = JSON.parse(fs.readFileSync(rawPath, 'utf8'));
      parsed.settings.volumeDisplayMode = 'unexpected';
      fs.writeFileSync(rawPath, JSON.stringify(parsed), 'utf8');
      assert.equal(new LocalStore(tmpDir).loadState().settings.volumeDisplayMode, 'sub');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('allocates COLLAPSED_SUB_PANE_HEIGHT to collapsed sub-panes and frees height for expanded ones', () => {
    const subs = [
      { instanceId: 'vol', paneHeight: 140, paneCollapsed: true },
      { instanceId: 'macd', paneHeight: 160, paneCollapsed: false },
      { instanceId: 'rsi', paneHeight: 120 },
    ];
    const tall = resolveAppliedSubPaneHeights(subs, 800);
    assert.equal(tall.get('vol'), COLLAPSED_SUB_PANE_HEIGHT);
    assert.equal(tall.get('macd'), 160);
    assert.equal(tall.get('rsi'), 120);

    // Tight 280px container: available = 280 - 28 - 3 - 78 - 28 = 143px for expanded macd + rsi
    const tight = resolveAppliedSubPaneHeights(subs, 280);
    assert.equal(tight.get('vol'), COLLAPSED_SUB_PANE_HEIGHT);
    assert.ok((tight.get('macd') ?? 0) >= MIN_SUB_PANE_HEIGHT);
    assert.ok((tight.get('rsi') ?? 0) >= MIN_SUB_PANE_HEIGHT);
    assert.ok((tight.get('macd') ?? 0) + (tight.get('rsi') ?? 0) <= 143);
  });

  it('sanitizes, clones, and persists paneCollapsed only on sub-pane indicators', () => {
    const collapsedSub = sanitizeIndicatorInstance({
      instanceId: 'macd-1',
      kind: 'builtin',
      name: 'MACD',
      title: 'MACD',
      paneType: 'sub',
      paneHeight: 130,
      paneCollapsed: true,
      params: { p0: 12 },
      visible: true,
    });
    assert.equal(collapsedSub?.paneCollapsed, true);

    const collapsedOverlay = sanitizeIndicatorInstance({
      instanceId: 'ma-1',
      kind: 'builtin',
      name: 'MA',
      title: 'MA',
      paneType: 'overlay',
      paneCollapsed: true,
      params: { p0: 5 },
      visible: true,
    });
    assert.equal(collapsedOverlay?.paneCollapsed, undefined);

    const clonedSub = cloneIndicatorInstance(collapsedSub!);
    assert.equal(clonedSub.paneCollapsed, true);
    assert.equal(clonedSub.paneHeight, 130);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antitrade-collapse-store-'));
    try {
      const store = new LocalStore(tmpDir);
      const state = createDefaultState();
      const layout: IndicatorInstance[] = [
        makeOverlayIndicator('bi-ma-1', 'MA'),
        { ...makeSubIndicator('bi-vol-1', 'VOL', 150), paneCollapsed: true },
        makeSubIndicator('bi-macd-1', 'MACD', 120),
      ];
      state.sharedIndicators = layout;
      state.tabs = syncIndicatorsToTabs(state.tabs, layout);
      state.slots = state.tabs[0].slots;
      store.saveState(state);

      const reloaded = new LocalStore(tmpDir).loadState();
      assert.equal(reloaded.sharedIndicators?.[1].paneCollapsed, true);
      assert.equal(reloaded.sharedIndicators?.[1].paneHeight, 150);
      assert.equal(reloaded.sharedIndicators?.[2].paneCollapsed, undefined);
      assert.equal(reloaded.tabs[0].slots[0].indicators[1].paneCollapsed, true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
