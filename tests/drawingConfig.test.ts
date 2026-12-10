import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_DRAWING_TOOL_NAMES,
  buildOverlayStylesPatch,
  computeFibLevelPrices,
  createOverlayRightClickHandler,
  DEFAULT_FIB_EXT_LEVELS,
  DEFAULT_FIB_LEVELS,
  DRAWING_TOOL_META,
  fibLevelColor,
  fillAlpha,
  normalizeDrawingConfig,
  type FibLevelItem,
} from '../src/renderer/engine/drawingConfig.js';
import { getPointEditFields } from '../src/renderer/engine/drawingConfig.js';

describe('Drawing Configuration & Fibonacci Math', () => {
  it('computes standard Fibonacci retracement prices accurately', () => {
    const sampleLevels: FibLevelItem[] = [
      { value: 0, color: '#787b86', enabled: true },
      { value: 0.382, color: '#ff9800', enabled: true },
      { value: 0.5, color: '#4caf50', enabled: true },
      { value: 0.618, color: '#009688', enabled: true },
      { value: 1, color: '#787b86', enabled: true },
      { value: 1.618, color: '#2962ff', enabled: false },
    ];

    const levels = computeFibLevelPrices(100, 200, sampleLevels, false);
    assert.equal(levels.length, 5);
    assert.equal(levels[0].price, 200);
    assert.ok(Math.abs(levels[1].price - 161.8) < 1e-9);
    assert.equal(levels[2].price, 150);
    assert.ok(Math.abs(levels[3].price - 138.2) < 1e-9);
    assert.equal(levels[4].price, 100);
  });

  it('supports reversed direction and custom extension ratios', () => {
    const customLevels: FibLevelItem[] = [
      { value: -0.272, color: '#a855f7', enabled: true },
      { value: 0, color: '#787b86', enabled: true },
      { value: 0.618, color: '#009688', enabled: true },
      { value: 1.618, color: '#2962ff', enabled: true },
    ];

    const reversed = computeFibLevelPrices(100, 200, customLevels, true);
    assert.equal(reversed.length, 4);
    assert.ok(Math.abs(reversed[0].price - 72.8) < 1e-9);
    assert.equal(reversed[1].price, 100);
    assert.ok(Math.abs(reversed[2].price - 161.8) < 1e-9);
    assert.ok(Math.abs(reversed[3].price - 261.8) < 1e-9);
  });

  it('normalizes legacy annotation strings and clamps opacity', () => {
    const legacy = normalizeDrawingConfig('simpleAnnotation', '前高阻力');
    assert.equal(legacy.text, '前高阻力');

    const clampedRect = normalizeDrawingConfig('rectBox', {
      fillOpacity: 1.5,
      color: '#ff0000',
      lineWidth: 2,
      lineStyle: 'dashed',
    });
    assert.equal(clampedRect.fillOpacity, 0.5);
    assert.equal(clampedRect.color, '#ff0000');

    const fib = normalizeDrawingConfig('fibonacciLine', {});
    assert.equal(fib.fibLevels?.length, DEFAULT_FIB_LEVELS.length);
    assert.equal(fib.fibShowPrices, true);
    assert.equal(fib.fibShowPercents, true);
    assert.equal(fib.fibShowTrendline, true);

    const stylePatch = buildOverlayStylesPatch(clampedRect);
    assert.deepEqual(stylePatch, {
      line: {
        color: '#ff0000',
        size: 2,
        style: 'dashed',
        dashedValue: [4, 4],
      },
    });
  });

  it('handles right-click on armed, mid-drawing, and finished overlays without locking drawing tools', () => {
    const removed: Array<{ id: string; silent: boolean }> = [];
    let changed = 0;
    let canceled = 0;
    const deleted: string[] = [];

    const handler = createOverlayRightClickHandler({
      removeOverlay: (id, silent) => {
        removed.push({ id, silent });
      },
      callbacks: {
        onChanged: () => {
          changed += 1;
        },
        onCanceled: () => {
          canceled += 1;
        },
        onDeleted: (id) => {
          deleted.push(id);
        },
      },
    });

    // 1. Armed (currentStep === 1): keep armed, do not remove or cancel
    let prevented = false;
    handler({
      overlay: { id: 'ov-1', currentStep: 1, lock: false },
      preventDefault: () => {
        prevented = true;
      },
    } as unknown as Parameters<typeof handler>[0]);
    assert.equal(prevented, true);
    assert.deepEqual(removed, []);
    assert.equal(canceled, 0);
    assert.equal(changed, 0);

    // 2. Mid-drawing (currentStep === 2): remove half-drawn shape silently and trigger onCanceled to re-arm
    prevented = false;
    handler({
      overlay: { id: 'ov-1', currentStep: 2, lock: false },
      preventDefault: () => {
        prevented = true;
      },
    } as unknown as Parameters<typeof handler>[0]);
    assert.equal(prevented, true);
    assert.deepEqual(removed, [{ id: 'ov-1', silent: true }]);
    assert.equal(canceled, 1);
    assert.equal(changed, 0);
    assert.deepEqual(deleted, []);

    // 3. Finished locked overlay: keep intact
    handler({
      overlay: { id: 'ov-locked', currentStep: -1, lock: true },
      preventDefault: () => {},
    } as unknown as Parameters<typeof handler>[0]);
    assert.deepEqual(removed, [{ id: 'ov-1', silent: true }]);
    assert.equal(changed, 0);

    // 4. Finished unlocked overlay: delete & persist
    handler({
      overlay: { id: 'ov-done', currentStep: -1, lock: false },
      preventDefault: () => {},
    } as unknown as Parameters<typeof handler>[0]);
    assert.deepEqual(removed, [
      { id: 'ov-1', silent: true },
      { id: 'ov-done', silent: false },
    ]);
    assert.deepEqual(deleted, ['ov-done']);
    assert.equal(changed, 1);
  });

  it('normalizes new TradingView tool configs and keeps full metadata coverage', () => {
    const fibExt = normalizeDrawingConfig('fibExtension', {});
    assert.equal(fibExt.fibLevels?.length, DEFAULT_FIB_EXT_LEVELS.length);
    assert.equal(fibExt.fibShowPrices, true);

    const longPos = normalizeDrawingConfig('longPosition', {});
    assert.equal(longPos.color, '#12b886');
    assert.equal(longPos.fillOpacity, 0.16);

    const highlighter = normalizeDrawingConfig('highlighter', {});
    assert.equal(highlighter.lineWidth, 14);
    assert.equal(highlighter.color, '#e0a629');

    const textNote = normalizeDrawingConfig('textNote', {});
    assert.equal(textNote.text, '文字标注');

    const reg = normalizeDrawingConfig('regressionTrend', {});
    assert.equal(reg.showMidline, true);

    assert.ok(ALL_DRAWING_TOOL_NAMES.length >= 80);
    for (const name of ALL_DRAWING_TOOL_NAMES) {
      const meta = DRAWING_TOOL_META[name];
      assert.ok(meta, `Missing metadata for ${name}`);
      assert.ok(meta.label.trim().length > 0, `Empty label for ${name}`);
      assert.ok(meta.pointLabels.length >= 1, `Empty pointLabels for ${name}`);
    }
  });
});

describe('getPointEditFields', () => {
  it('limits the 4-point position box to the fields that apply', () => {
    assert.deepEqual(getPointEditFields('longPosition', 4), ['both', 'price', 'price', 'time']);
    assert.deepEqual(getPointEditFields('shortPosition', 4), ['both', 'price', 'price', 'time']);
  });

  it('leaves older 3-point positions and other tools fully editable', () => {
    assert.deepEqual(getPointEditFields('longPosition', 3), ['both', 'both', 'both']);
    assert.deepEqual(getPointEditFields('segment', 2), ['both', 'both']);
  });
});

describe('background on/off', () => {
  it('defaults on and keeps the opacity while switched off', () => {
    const on = normalizeDrawingConfig('fibonacciLine', {});
    assert.equal(on.showFill, true);
    assert.equal(fillAlpha(on), 0.1);
    const off = normalizeDrawingConfig('fibonacciLine', { showFill: false, fillOpacity: 0.2 });
    assert.equal(off.fillOpacity, 0.2);
    assert.equal(fillAlpha(off), 0);
  });

  it('reads an old zero-opacity drawing as background off', () => {
    const cfg = normalizeDrawingConfig('rectBox', { fillOpacity: 0 });
    assert.equal(cfg.showFill, false);
    assert.equal(cfg.fillOpacity, 0.13);
  });

  it('gives volume profiles no switch', () => {
    const cfg = normalizeDrawingConfig('fixedRangeVolumeProfile', {});
    assert.equal(cfg.showFill, undefined);
    assert.equal(fillAlpha(cfg), 0.35);
  });
});

describe('fib style options', () => {
  it('fills defaults for label, trend line and log levels', () => {
    const cfg = normalizeDrawingConfig('fibonacciLine', {});
    assert.equal(cfg.fibLabelAlign, 'left');
    assert.equal(cfg.fibLabelVAlign, 'top');
    assert.equal(cfg.fibFontSize, 11);
    assert.equal(cfg.fibTrendWidth, 1);
    assert.equal(cfg.fibTrendStyle, 'dashed');
    assert.equal(cfg.fibLogScale, false);
    assert.equal(cfg.fibOneColor, undefined);
  });

  it('keeps saved values', () => {
    const cfg = normalizeDrawingConfig('fibExtension', {
      fibLabelAlign: 'center',
      fibLabelVAlign: 'bottom',
      fibFontSize: 14,
      fibOneColor: '#123456',
      fibTrendStyle: 'solid',
      fibLogScale: true,
    });
    assert.equal(cfg.fibLabelAlign, 'center');
    assert.equal(cfg.fibLabelVAlign, 'bottom');
    assert.equal(cfg.fibFontSize, 14);
    assert.equal(fibLevelColor(cfg, '#ff0000'), '#123456');
    assert.equal(cfg.fibTrendStyle, 'solid');
    assert.equal(cfg.fibLogScale, true);
  });

  it('spaces retracement levels by log price when asked', () => {
    const levels: FibLevelItem[] = [
      { value: 0, color: '#000', enabled: true },
      { value: 0.5, color: '#000', enabled: true },
      { value: 1, color: '#000', enabled: true },
    ];
    const lin = computeFibLevelPrices(100, 400, levels, false);
    const log = computeFibLevelPrices(100, 400, levels, false, true);
    assert.equal(lin[1].price, 250);
    assert.ok(Math.abs(log[1].price - 200) < 1e-9);
    assert.ok(Math.abs(log[0].price - 400) < 1e-9);
    assert.ok(Math.abs(log[2].price - 100) < 1e-9);
  });
});

describe('gann box, pitchfork and regression options', () => {
  it('defaults gann box levels and labels on, not reversed', () => {
    const cfg = normalizeDrawingConfig('gannBox', {});
    assert.equal(cfg.gannShowPrice, true);
    assert.equal(cfg.gannShowTime, true);
    assert.equal(cfg.gannShowLabels, true);
    assert.equal(cfg.gannReverse, false);
    assert.equal(normalizeDrawingConfig('gannBox', { gannShowTime: false }).gannShowTime, false);
  });

  it('keeps a pitchfork median stroke only when set', () => {
    assert.equal(normalizeDrawingConfig('pitchfork', {}).medianColor, undefined);
    const cfg = normalizeDrawingConfig('schiffPitchfork', {
      medianColor: '#ff0000',
      medianWidth: 3,
      medianStyle: 'dashed',
    });
    assert.equal(cfg.medianColor, '#ff0000');
    assert.equal(cfg.medianWidth, 3);
    assert.equal(cfg.medianStyle, 'dashed');
    assert.equal(normalizeDrawingConfig('rectBox', { medianColor: '#ff0000' }).medianColor, undefined);
  });

  it('defaults regression rails and Pearson R on', () => {
    const cfg = normalizeDrawingConfig('regressionTrend', { showLower: false });
    assert.equal(cfg.showUpper, true);
    assert.equal(cfg.showLower, false);
    assert.equal(cfg.showPearson, true);
  });
});
