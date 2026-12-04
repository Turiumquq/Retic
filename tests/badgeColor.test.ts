import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BADGE_TONE, deriveBadgeFill, rgbToOklch } from '../src/renderer/utils/badgeColor.js';

function hexToRgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function contrastWithWhite(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return 1.05 / (lum + 0.05);
}

// Line colors seen on the axis: EMA yellow / orange, VOL green, KDJ lilac / blue, up green.
const LINES = ['#eadb34', '#f59e0b', '#47b28c', '#c084fc', '#2962ff', '#009460'];

describe('badge fill derivation', () => {
  for (const theme of ['light', 'dark'] as const) {
    const tone = BADGE_TONE[theme];
    it(`gives every badge the same lightness (${theme})`, () => {
      for (const line of LINES) {
        const fill = deriveBadgeFill(hexToRgb(line), tone, line);
        const { l } = rgbToOklch(hexToRgb(fill));
        assert.ok(Math.abs(l - tone.lightness) < 0.01, `${line} → ${fill} has L=${l.toFixed(3)}`);
      }
    });

    it(`keeps white text readable (${theme})`, () => {
      for (const line of LINES) {
        const fill = deriveBadgeFill(hexToRgb(line), tone, line);
        assert.ok(contrastWithWhite(fill) >= 3.4, `${fill} vs white = ${contrastWithWhite(fill).toFixed(2)}`);
      }
    });
  }

  it('keeps the hue of the line', () => {
    for (const line of ['#f59e0b', '#2962ff', '#c084fc', '#47b28c']) {
      const before = rgbToOklch(hexToRgb(line)).h;
      const after = rgbToOklch(hexToRgb(deriveBadgeFill(hexToRgb(line), BADGE_TONE.light, line))).h;
      const diff = Math.min(Math.abs(before - after), 360 - Math.abs(before - after));
      assert.ok(diff < 3, `${line}: hue ${before.toFixed(1)} → ${after.toFixed(1)}`);
    }
  });

  it('caps chroma so vivid lines do not become loud blocks', () => {
    const fill = deriveBadgeFill(hexToRgb('#2962ff'), BADGE_TONE.light, '#2962ff');
    assert.ok(rgbToOklch(hexToRgb(fill)).c <= BADGE_TONE.light.maxChroma + 0.005);
  });

  it('leaves gray lines gray and passes unparseable colors through', () => {
    const gray = rgbToOklch(hexToRgb(deriveBadgeFill(hexToRgb('#8b8b8b'), BADGE_TONE.light, '#8b8b8b')));
    assert.ok(gray.c < 0.005);
    assert.equal(deriveBadgeFill(null, BADGE_TONE.light, 'var(--x)'), 'var(--x)');
  });
});
