import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { OverlayFigure } from 'klinecharts';
import { applyDrawingTextStyle } from '../src/renderer/engine/overlays/drawingTextStyle.js';
import { normalizeDrawingConfig } from '../src/renderer/engine/drawingConfig.js';

const st = (f: OverlayFigure) => (f.styles ?? {}) as Record<string, unknown>;

const line: OverlayFigure = { type: 'line', attrs: { coordinates: [] }, styles: { color: '#111' } };
const note: OverlayFigure = {
  type: 'text',
  attrs: { x: 0, y: 0, text: '盈亏比 2.00 · 突破' },
  styles: { color: '#111', size: 11 },
};
const price: OverlayFigure = { type: 'text', attrs: { x: 0, y: 0, text: '123.45' }, styles: { size: 11 } };

describe('drawing text style', () => {
  it('styles only the label carrying the drawing text', () => {
    const out = applyDrawingTextStyle('segment', [line, note, price], {
      text: '突破',
      textColor: '#f00',
      textSize: 16,
    }) as OverlayFigure[];
    assert.deepEqual(out[0], line);
    assert.equal(st(out[1]).color, '#f00');
    assert.equal(st(out[1]).size, 16);
    assert.deepEqual(out[2], price);
  });

  it('leaves figures untouched without a text style', () => {
    const figs = [line, note];
    assert.equal(applyDrawingTextStyle('segment', figs, { text: '突破' }), figs);
  });

  it('matches the default text of text tools', () => {
    const def: OverlayFigure = { type: 'text', attrs: { x: 0, y: 0, text: '文字标注' } };
    const out = applyDrawingTextStyle('textNote', def, { text: '', textSize: 20 }) as OverlayFigure;
    assert.equal(st(out).size, 20);
  });

  it('keeps text color and size through normalization', () => {
    const cfg = normalizeDrawingConfig('segment', { textColor: '#0f0', textSize: 14 });
    assert.equal(cfg.textColor, '#0f0');
    assert.equal(cfg.textSize, 14);
    assert.equal(normalizeDrawingConfig('segment', { textSize: -1 }).textSize, undefined);
  });
});
