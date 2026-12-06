/**
 * Axis badge fills derived from an indicator's line color.
 *
 * A line color is picked to read as a 1–2px stroke; used as-is for a solid
 * badge, light hues (yellow, lilac) look washed out and dark ones (blue) heavy,
 * so a column of badges never sits together. Badges keep the line's hue and
 * chroma, and only their perceptual lightness (OKLCH L) is pulled into a narrow
 * band: light lines darken enough to take white text, dark ones lift a little.
 * A wide band keeps colors vivid; pinning one exact L turns yellow into brown.
 */

export interface BadgeTone {
  /** OKLCH lightness band for badge fills, 0–1. */
  minLightness: number;
  maxLightness: number;
  /** Upper bound on OKLCH chroma, so vivid lines do not become loud blocks. */
  maxChroma: number;
}

export const BADGE_TONE: Record<'light' | 'dark', BadgeTone> = {
  light: { minLightness: 0.6, maxLightness: 0.66, maxChroma: 0.26 },
  dark: { minLightness: 0.58, maxLightness: 0.66, maxChroma: 0.26 },
};

export const BADGE_TEXT_COLOR = '#ffffff';

interface Rgb {
  r: number;
  g: number;
  b: number;
}

const srgbToLinear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

const linearToSrgb = (c: number) => {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, v)) * 255);
};

export function rgbToOklch({ r, g, b }: Rgb): { l: number; c: number; h: number } {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const h = (Math.atan2(B, A) * 180) / Math.PI;
  return { l: L, c: Math.hypot(A, B), h: h < 0 ? h + 360 : h };
}

/** Linear sRGB for an OKLCH color; components may fall outside 0–1 (out of gamut). */
function oklchToLinear(l: number, c: number, h: number): [number, number, number] {
  const rad = (h * Math.PI) / 180;
  const A = c * Math.cos(rad);
  const B = c * Math.sin(rad);
  const l3 = (l + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m3 = (l - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s3 = (l - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3,
    -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
    -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3,
  ];
}

const inGamut = (rgb: [number, number, number]) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4);

const toHex = (rgb: [number, number, number]) =>
  `#${rgb.map((v) => linearToSrgb(v).toString(16).padStart(2, '0')).join('')}`;

/**
 * Badge fill for a line color: same hue, lightness clamped to the band, chroma capped and
 * then reduced until the color fits in sRGB. Unparseable input is returned as-is.
 */
export function deriveBadgeFill(rgb: Rgb | null, tone: BadgeTone, fallback: string): string {
  if (!rgb) return fallback;
  const { l, c, h } = rgbToOklch(rgb);
  const lightness = Math.min(tone.maxLightness, Math.max(tone.minLightness, l));
  let chroma = Math.min(c, tone.maxChroma);
  // Near-gray lines have no meaningful hue: keep them gray at the shared lightness.
  if (c < 0.02) chroma = 0;
  while (chroma > 0) {
    const lin = oklchToLinear(lightness, chroma, h);
    if (inGamut(lin)) return toHex(lin);
    chroma -= 0.002;
  }
  return toHex(oklchToLinear(lightness, 0, h));
}
