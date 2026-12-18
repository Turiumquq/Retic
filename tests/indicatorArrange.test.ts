import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  availableOrderMoves,
  duplicateIndicator,
  listSubPaneHosts,
  matchTimeframeVisibilityPreset,
  mergeTargets,
  moveIndicatorToPane,
  removeIndicatorFromList,
  reorderIndicator,
  resolveSubPaneHostId,
  timeframeVisibilityPreset,
} from '../src/shared/indicatorArrange.js';
import {
  isIndicatorVisibleOnTimeframe,
  sanitizeIndicatorInstance,
} from '../src/shared/indicatorLayoutUtils.js';
import type { IndicatorInstance } from '../src/shared/types.js';

function ind(
  instanceId: string,
  paneType: 'overlay' | 'sub',
  extra: Partial<IndicatorInstance> = {},
): IndicatorInstance {
  return {
    instanceId,
    kind: 'builtin',
    name: instanceId.toUpperCase(),
    title: instanceId.toUpperCase(),
    paneType,
    params: {},
    visible: true,
    ...extra,
  };
}

const ids = (list: IndicatorInstance[]) => list.map((x) => x.instanceId);

describe('indicator draw order', () => {
  const list = [ind('ma', 'overlay'), ind('macd', 'sub'), ind('boll', 'overlay'), ind('kdj', 'sub'), ind('rsi', 'sub')];

  it('moves sub-panes among sub-panes only', () => {
    assert.deepEqual(ids(reorderIndicator(list, 'rsi', 'up')), ['ma', 'macd', 'boll', 'rsi', 'kdj']);
    assert.deepEqual(ids(reorderIndicator(list, 'rsi', 'top')), ['ma', 'rsi', 'boll', 'macd', 'kdj']);
    assert.deepEqual(ids(reorderIndicator(list, 'macd', 'bottom')), ['ma', 'kdj', 'boll', 'rsi', 'macd']);
  });

  it('puts "top" of the main pane last, where it is drawn over the others', () => {
    assert.deepEqual(ids(reorderIndicator(list, 'ma', 'top')), ['boll', 'macd', 'ma', 'kdj', 'rsi']);
    assert.deepEqual(ids(reorderIndicator(list, 'ma', 'up')), ['boll', 'macd', 'ma', 'kdj', 'rsi']);
    assert.deepEqual(availableOrderMoves(list, 'boll'), ['down', 'bottom']);
  });

  it('returns the same list when the move changes nothing', () => {
    assert.equal(reorderIndicator(list, 'macd', 'up'), list);
    assert.deepEqual(availableOrderMoves(list, 'macd'), ['down', 'bottom']);
  });

  it('skips indicators hidden on the timeframe', () => {
    const hidden = { m: { enabled: false, min: 1, max: 59 } };
    const scoped = [ind('macd', 'sub'), ind('kdj', 'sub', { visibility: hidden }), ind('rsi', 'sub')];
    assert.equal(isIndicatorVisibleOnTimeframe(scoped[1], '5m'), false);
    assert.deepEqual(ids(reorderIndicator(scoped, 'rsi', 'up', { timeframe: '5m' })), ['rsi', 'kdj', 'macd']);
  });

  it('leaves background volume out of the main pane order', () => {
    const withVol = [ind('vol', 'sub', { name: 'VOL' }), ind('ma', 'overlay'), ind('boll', 'overlay')];
    assert.deepEqual(availableOrderMoves(withVol, 'vol', { volumeDisplayMode: 'overlay' }), []);
    assert.deepEqual(availableOrderMoves(withVol, 'boll', { volumeDisplayMode: 'overlay' }), ['down', 'bottom']);
  });
});

describe('indicator panes', () => {
  it('merges into an adjacent expanded sub-pane and moves with it', () => {
    const list = [ind('macd', 'sub'), ind('kdj', 'sub'), ind('rsi', 'sub', { paneCollapsed: true })];
    assert.deepEqual(ids(mergeTargets(list, 'kdj')), ['macd']);
    assert.deepEqual(ids(mergeTargets(list, 'rsi')), ['kdj']);
    const merged = moveIndicatorToPane(list, 'kdj', { kind: 'merge', hostId: 'macd' });
    assert.equal(resolveSubPaneHostId(merged[1], merged), 'macd');
    assert.deepEqual(ids(listSubPaneHosts(merged)), ['macd', 'rsi']);
    // Moving the guest moves the whole pane.
    assert.deepEqual(ids(reorderIndicator(merged, 'kdj', 'down')), ['rsi', 'kdj', 'macd']);
  });

  it('passes over collapsed panes when looking for a neighbour', () => {
    const list = [ind('macd', 'sub'), ind('rsi', 'sub', { paneCollapsed: true }), ind('ema', 'sub')];
    assert.deepEqual(ids(mergeTargets(list, 'ema')), ['macd']);
  });

  it('refuses merging into a pane that is not adjacent', () => {
    const list = [ind('macd', 'sub'), ind('kdj', 'sub'), ind('rsi', 'sub')];
    assert.equal(moveIndicatorToPane(list, 'rsi', { kind: 'merge', hostId: 'macd' }), list);
  });

  it('gives a merged indicator its own pane right below the one it leaves', () => {
    const list = [ind('macd', 'sub'), ind('rsi', 'sub'), ind('kdj', 'sub', { mergedInto: 'macd' })];
    assert.deepEqual(
      ids(moveIndicatorToPane(list, 'kdj', { kind: 'newPane' })),
      ['macd', 'kdj', 'rsi'],
    );
  });

  it('drops pane sizes when moving to the main pane and keeps them for a new pane', () => {
    const list = [ind('ma', 'sub', { paneHeight: 120, paneRatio: 0.2, paneCollapsed: true })];
    const main = moveIndicatorToPane(list, 'ma', { kind: 'main' })[0];
    assert.equal(main.paneType, 'overlay');
    assert.equal(main.paneHeight, undefined);
    assert.equal(main.paneRatio, undefined);
    assert.equal(main.paneCollapsed, undefined);
    const back = moveIndicatorToPane([main], 'ma', { kind: 'newPane' })[0];
    assert.equal(back.paneType, 'sub');
  });

  it('keeps a pane for what was merged into an indicator that leaves it', () => {
    const list = [
      ind('macd', 'sub', { paneRatio: 0.25, paneCollapsed: true }),
      ind('kdj', 'sub', { mergedInto: 'macd' }),
      ind('rsi', 'sub', { mergedInto: 'macd' }),
    ];
    const out = removeIndicatorFromList(list, 'macd');
    assert.deepEqual(ids(out), ['kdj', 'rsi']);
    assert.equal(out[0].mergedInto, undefined);
    assert.equal(out[0].paneRatio, 0.25);
    assert.equal(out[0].paneCollapsed, true);
    assert.equal(out[1].mergedInto, 'kdj');
  });

  it('treats a merge into a missing indicator as a pane of its own', () => {
    const lone = ind('kdj', 'sub', { mergedInto: 'gone' });
    assert.equal(resolveSubPaneHostId(lone, [lone]), 'kdj');
  });

  it('persists mergedInto for sub-pane indicators only', () => {
    assert.equal(sanitizeIndicatorInstance(ind('kdj', 'sub', { mergedInto: 'macd' }))?.mergedInto, 'macd');
    assert.equal(sanitizeIndicatorInstance(ind('ma', 'overlay', { mergedInto: 'macd' }))?.mergedInto, undefined);
  });

  it('duplicates right after the source with a new id', () => {
    const list = [ind('ma', 'overlay', { params: { p: 5 } }), ind('macd', 'sub')];
    const out = duplicateIndicator(list, 'ma', 'ma2');
    assert.deepEqual(ids(out), ['ma', 'ma2', 'macd']);
    assert.deepEqual(out[1].params, { p: 5 });
    assert.notEqual(out[1].params, out[0].params);
  });
});

describe('timeframe visibility presets', () => {
  it('builds and recognizes each preset', () => {
    for (const preset of ['currentAndAbove', 'currentAndBelow', 'currentOnly'] as const) {
      const rules = timeframeVisibilityPreset(preset, '15m');
      assert.ok(rules);
      assert.equal(matchTimeframeVisibilityPreset(rules, '15m'), preset);
      const probe = { visibility: rules };
      assert.equal(isIndicatorVisibleOnTimeframe(probe, '15m'), true);
      assert.equal(isIndicatorVisibleOnTimeframe(probe, '5m'), preset === 'currentAndBelow');
      assert.equal(isIndicatorVisibleOnTimeframe(probe, '1h'), preset === 'currentAndAbove');
    }
    assert.equal(timeframeVisibilityPreset('all', '15m'), undefined);
    assert.equal(matchTimeframeVisibilityPreset(undefined, '15m'), 'all');
  });

  it('reports custom rules as no preset', () => {
    const rules = { m: { enabled: true, min: 3, max: 30 } };
    assert.equal(matchTimeframeVisibilityPreset(rules, '15m'), null);
  });
});
