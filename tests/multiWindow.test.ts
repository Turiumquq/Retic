import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState } from '../src/shared/defaults.js';
import {
  MAIN_WINDOW_ID,
  mergeWindowSave,
  removeDetachedWindow,
  sanitizeDetachedWindows,
  stateForWindow,
  upsertDetachedWindow,
} from '../src/shared/multiWindow.js';
import type { PersistedState, WorkspaceTab } from '../src/shared/types.js';

function baseState(): PersistedState {
  return createDefaultState();
}

function tabWithId(state: PersistedState, id: string): WorkspaceTab {
  return { ...state.tabs[0], id };
}

describe('multiWindow', () => {
  it('main window save replaces top-level tabs and keeps detached windows', () => {
    const s = baseState();
    const detached = upsertDetachedWindow(s, {
      id: 'win-a',
      tabs: [tabWithId(s, 'tab-a')],
      activeTabId: 'tab-a',
    });
    const mainTabs = [tabWithId(s, 'tab-m1'), tabWithId(s, 'tab-m2')];
    const { next, shared } = mergeWindowSave(
      detached,
      { tabs: mainTabs, activeTabId: 'tab-m2', uiState: { ...s.uiState, watchlistOpen: false } },
      MAIN_WINDOW_ID,
    );
    assert.deepEqual(
      next.tabs.map((t) => t.id),
      ['tab-m1', 'tab-m2'],
    );
    assert.equal(next.activeTabId, 'tab-m2');
    assert.equal(next.uiState.watchlistOpen, false);
    assert.equal(next.detachedWindows?.[0].id, 'win-a');
    assert.deepEqual(shared, {});
  });

  it('detached save updates only its own entry, not main tabs or ui state', () => {
    const s = baseState();
    const withWin = upsertDetachedWindow(s, {
      id: 'win-a',
      tabs: [tabWithId(s, 'tab-a')],
      activeTabId: 'tab-a',
    });
    const { next } = mergeWindowSave(
      withWin,
      {
        tabs: [tabWithId(s, 'tab-a'), tabWithId(s, 'tab-b')],
        activeTabId: 'tab-b',
        uiState: { ...s.uiState, watchlistOpen: !s.uiState.watchlistOpen },
      },
      'win-a',
    );
    assert.deepEqual(next.tabs, s.tabs);
    assert.equal(next.uiState.watchlistOpen, s.uiState.watchlistOpen);
    assert.deepEqual(
      next.detachedWindows?.[0].tabs.map((t) => t.id),
      ['tab-a', 'tab-b'],
    );
    assert.equal(next.detachedWindows?.[0].activeTabId, 'tab-b');
  });

  it('shared fields are merged from any window and reported for broadcast', () => {
    const s = baseState();
    const drawings = { 'x__1d': [] };
    const { next, shared } = mergeWindowSave(s, { drawings }, 'win-gone');
    assert.equal(next.drawings, drawings);
    assert.deepEqual(Object.keys(shared), ['drawings']);
    // An unknown window never adds tabs.
    assert.equal(next.detachedWindows, s.detachedWindows);
  });

  it('stateForWindow serves the detached window its own tabs', () => {
    const s = baseState();
    const tab = { ...tabWithId(s, 'tab-a'), layout: '2h' as const };
    const withWin = upsertDetachedWindow(s, { id: 'win-a', tabs: [tab], activeTabId: 'tab-a' });
    const view = stateForWindow(withWin, 'win-a');
    assert.ok(view);
    assert.deepEqual(
      view.tabs.map((t) => t.id),
      ['tab-a'],
    );
    assert.equal(view.layout, '2h');
    assert.equal('detachedWindows' in view, false);
    assert.equal(stateForWindow(withWin, 'win-missing'), null);
    assert.equal(stateForWindow(withWin, MAIN_WINDOW_ID)?.tabs, s.tabs);
  });

  it('removeDetachedWindow drops the entry', () => {
    const s = baseState();
    const withWin = upsertDetachedWindow(s, {
      id: 'win-a',
      tabs: [tabWithId(s, 'tab-a')],
      activeTabId: 'tab-a',
    });
    assert.deepEqual(removeDetachedWindow(withWin, 'win-a').detachedWindows, []);
  });

  it('sanitizeDetachedWindows drops empty, duplicate and malformed entries', () => {
    const s = baseState();
    const fallback = { layout: s.layout, slots: s.slots };
    const out = sanitizeDetachedWindows(
      [
        { id: 'win-a', tabs: [tabWithId(s, 'tab-a')], activeTabId: 'missing', bounds: { x: 1, y: 2, width: 3, height: 4 } },
        { id: 'win-a', tabs: [tabWithId(s, 'tab-b')], activeTabId: 'tab-b' },
        { id: 'win-empty', tabs: [], activeTabId: '' },
        { id: MAIN_WINDOW_ID, tabs: [tabWithId(s, 'tab-c')], activeTabId: 'tab-c' },
        { tabs: [tabWithId(s, 'tab-d')] },
        null,
        { id: 'win-b', tabs: [tabWithId(s, 'tab-e')], activeTabId: 'tab-e', bounds: { x: 'bad' } },
      ],
      fallback,
    );
    assert.deepEqual(
      out.map((w) => w.id),
      ['win-a', 'win-b'],
    );
    assert.equal(out[0].activeTabId, 'tab-a');
    assert.deepEqual(out[0].bounds, { x: 1, y: 2, width: 3, height: 4, isMaximized: false });
    assert.equal(out[1].bounds, undefined);
    assert.deepEqual(sanitizeDetachedWindows('junk', fallback), []);
  });
});
