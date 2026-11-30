import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultSlots, DEFAULT_WATCHLIST } from '../src/shared/defaults.js';
import {
  closeOtherTabs,
  closeTabInList,
  closeTabsToRight,
  createTabFromTemplate,
  duplicateTab,
  getAdjacentTabId,
  getTabDisplayInfo,
  insertTab,
  pickNextInstrumentForNewTab,
  reorderTabs,
  resolveTabsFromLoaded,
  togglePinTab,
} from '../src/shared/tabUtils.js';
import type { WorkspaceTab } from '../src/shared/types.js';

function makeIdFactory() {
  let seq = 0;
  return (prefix: string) => `${prefix}-test-${++seq}`;
}

function makeTab(id: string, instIdx: number, pinned = false): WorkspaceTab {
  const slots = createDefaultSlots();
  slots[0] = {
    ...slots[0],
    instrument: DEFAULT_WATCHLIST[instIdx],
  };
  return {
    id,
    layout: '1',
    slots,
    activeSlotId: 'slot-1',
    pinned,
  };
}

describe('Tab Utilities', () => {
  it('migrates legacy state without tabs into a single tab preserving layout and slots', () => {
    const legacySlots = createDefaultSlots();
    legacySlots[0] = {
      ...legacySlots[0],
      instrument: DEFAULT_WATCHLIST[5], // NVDA
      timeframe: '4h',
    };
    const fallbackSlots = createDefaultSlots();

    const resolved = resolveTabsFromLoaded(
      { layout: '2h', slots: legacySlots },
      { layout: '1', slots: fallbackSlots },
    );

    assert.equal(resolved.tabs.length, 1);
    assert.equal(resolved.activeTabId, 'tab-1');
    assert.equal(resolved.layout, '2h');
    assert.equal(resolved.activeSlotId, 'slot-1');
    assert.equal(resolved.slots[0].instrument.symbol, 'NVDA');
    assert.equal(resolved.slots[0].timeframe, '4h');
  });

  it('sanitizes corrupt tabs, deduplicates IDs, normalizes activeSlotId, and orders pinned first', () => {
    const fallbackSlots = createDefaultSlots();
    const t1 = makeTab('dup', 0, false);
    const t2 = makeTab('dup', 5, true);
    t2.layout = '1';
    t2.activeSlotId = 'slot-3'; // invalid for layout '1'

    const resolved = resolveTabsFromLoaded(
      {
        tabs: [null as unknown as WorkspaceTab, t1, t2],
        activeTabId: 'missing-id',
      },
      { layout: '1', slots: fallbackSlots },
    );

    assert.equal(resolved.tabs.length, 2);
    assert.equal(resolved.tabs[0].pinned, true);
    assert.equal(resolved.tabs[0].activeSlotId, 'slot-1');
    assert.notEqual(resolved.tabs[0].id, resolved.tabs[1].id);
    assert.equal(resolved.activeTabId, resolved.tabs[0].id);
  });

  it('picks the next unopened watchlist instrument for a new tab and falls back cleanly', () => {
    const tabs = [makeTab('t1', 0), makeTab('t2', 1)];
    const picked = pickNextInstrumentForNewTab(
      tabs,
      DEFAULT_WATCHLIST.slice(0, 4),
      DEFAULT_WATCHLIST[0],
    );
    assert.equal(picked.id, DEFAULT_WATCHLIST[2].id);

    const fallback = pickNextInstrumentForNewTab(
      [makeTab('t1', 0), makeTab('t2', 1)],
      DEFAULT_WATCHLIST.slice(0, 2),
      DEFAULT_WATCHLIST[5],
    );
    assert.equal(fallback.id, DEFAULT_WATCHLIST[5].id);
  });

  it('creates a new tab from template with deep-cloned indicators and isolated state', () => {
    const source = makeTab('t1', 0);
    source.layout = '2h';
    source.activeSlotId = 'slot-2';
    source.slots[1] = {
      ...source.slots[1],
      timeframe: '15m',
      chartType: 'area',
      yAxisMode: 'logarithm',
      indicators: [
        {
          instanceId: 'orig-ind',
          kind: 'builtin',
          name: 'EMA',
          title: 'EMA',
          paneType: 'overlay',
          params: { p0: 20 },
          dynamicPeriods: [20],
          lineStyles: [{ color: '#2962ff', size: 2, style: 'solid' }],
          visible: true,
        },
      ],
    };

    const created = createTabFromTemplate({
      id: 't-new',
      instrument: DEFAULT_WATCHLIST[12],
      sourceTab: source,
      fallbackSlots: createDefaultSlots(),
      idFactory: makeIdFactory(),
    });

    assert.equal(created.layout, '1');
    assert.equal(created.activeSlotId, 'slot-1');
    assert.equal(created.slots[0].instrument.id, DEFAULT_WATCHLIST[12].id);
    assert.equal(created.slots[0].timeframe, '15m');
    assert.equal(created.slots[0].chartType, 'area');
    assert.equal(created.slots[0].yAxisMode, 'logarithm');
    assert.notEqual(created.slots[0].indicators[0].instanceId, 'orig-ind');

    // Mutate created indicator config and verify source is untouched
    created.slots[0].indicators[0].params.p0 = 99;
    created.slots[0].indicators[0].dynamicPeriods![0] = 99;
    created.slots[0].indicators[0].lineStyles![0].color = '#000000';
    assert.equal(source.slots[1].indicators[0].params.p0, 20);
    assert.equal(source.slots[1].indicators[0].dynamicPeriods![0], 20);
    assert.equal(source.slots[1].indicators[0].lineStyles![0].color, '#2962ff');
  });

  it('duplicates a tab preserving layout and activeSlotId while unpinning and cloning IDs', () => {
    const source = makeTab('t1', 0, true);
    source.layout = '4';
    source.activeSlotId = 'slot-3';
    const dup = duplicateTab(source, 't-dup', makeIdFactory());

    assert.equal(dup.id, 't-dup');
    assert.equal(dup.layout, '4');
    assert.equal(dup.activeSlotId, 'slot-3');
    assert.equal(dup.pinned, false);
    assert.notEqual(
      dup.slots[0].indicators[0].instanceId,
      source.slots[0].indicators[0].instanceId,
    );
  });

  it('respects pinned boundary when inserting, pinning, and reordering tabs', () => {
    const p1 = makeTab('p1', 0, true);
    const u1 = makeTab('u1', 5, false);
    const u2 = makeTab('u2', 12, false);

    const inserted = insertTab([p1, u1, u2], makeTab('u3', 3, false), 'p1');
    assert.deepEqual(
      inserted.map((t) => t.id),
      ['p1', 'u3', 'u1', 'u2'],
    );

    const pinnedU2 = togglePinTab(inserted, 'u2');
    assert.deepEqual(
      pinnedU2.map((t) => `${t.id}:${Boolean(t.pinned)}`),
      ['p1:true', 'u2:true', 'u3:false', 'u1:false'],
    );

    const unpinnedP1 = togglePinTab(pinnedU2, 'p1');
    assert.deepEqual(
      unpinnedP1.map((t) => `${t.id}:${Boolean(t.pinned)}`),
      ['u2:true', 'p1:false', 'u3:false', 'u1:false'],
    );

    // Cross-boundary reorder is ignored
    const crossBlocked = reorderTabs(unpinnedP1, 'u1', 'u2', 'before');
    assert.equal(crossBlocked, unpinnedP1);

    // Same-zone reorder succeeds
    const reordered = reorderTabs(unpinnedP1, 'u1', 'p1', 'before');
    assert.deepEqual(
      reordered.map((t) => t.id),
      ['u2', 'u1', 'p1', 'u3'],
    );
  });

  it('handles closing tabs, closing others/right, and pinned/last-tab protection', () => {
    const single = [makeTab('only', 0)];
    assert.equal(closeTabInList(single, 'only', 'only').closedTab, null);

    const tabs = [
      makeTab('p1', 0, true),
      makeTab('t2', 1, false),
      makeTab('t3', 5, false),
      makeTab('t4', 12, false),
    ];

    // Cannot close pinned
    const pinBlock = closeTabInList(tabs, 't2', 'p1');
    assert.equal(pinBlock.closedTab, null);
    assert.equal(pinBlock.blockedByPin, true);

    // Closing middle active tab selects right neighbor
    const closeMid = closeTabInList(tabs, 't3', 't3');
    assert.equal(closeMid.activeTabId, 't4');
    assert.deepEqual(
      closeMid.tabs.map((t) => t.id),
      ['p1', 't2', 't4'],
    );

    // Closing last active tab selects left neighbor
    const closeEnd = closeTabInList(closeMid.tabs, 't4', 't4');
    assert.equal(closeEnd.activeTabId, 't2');

    // Close others keeps pinned + target
    const others = closeOtherTabs(tabs, 't3');
    assert.deepEqual(
      others.tabs.map((t) => t.id),
      ['p1', 't3'],
    );
    assert.equal(others.closedTabs.length, 2);
    assert.equal(others.activeTabId, 't3');

    // Close right preserves pinned tabs to the right and selects anchor if active closed
    const withPinnedRight = [
      makeTab('t1', 0, false),
      makeTab('t2', 1, false),
      makeTab('t3', 5, false),
    ];
    const right = closeTabsToRight(withPinnedRight, 't3', 't1');
    assert.deepEqual(
      right.tabs.map((t) => t.id),
      ['t1'],
    );
    assert.equal(right.activeTabId, 't1');
    assert.equal(right.closedTabs.length, 2);
  });

  it('cycles adjacent tabs and builds display metadata accurately', () => {
    const tabs = [makeTab('t1', 0), makeTab('t2', 5), makeTab('t3', 12)];
    tabs[1].layout = '4';
    assert.equal(getAdjacentTabId(tabs, 't3', 1), 't1');
    assert.equal(getAdjacentTabId(tabs, 't1', -1), 't3');

    const cnInfo = getTabDisplayInfo(tabs[0], 'smart');
    assert.equal(cnInfo.label, '贵州茅台');
    assert.equal(cnInfo.tfLabel, '1D');
    assert.equal(cnInfo.splitBadge, null);

    const usInfo = getTabDisplayInfo(tabs[1], 'smart');
    assert.equal(usInfo.label, 'NVDA');
    assert.equal(usInfo.splitBadge, '4图');

    const nameModeInfo = getTabDisplayInfo(tabs[1], 'name');
    assert.equal(nameModeInfo.label, '英伟达');
  });
});
