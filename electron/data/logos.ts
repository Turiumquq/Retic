import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { MarketCategory, StockLogo } from '../../src/shared/types.js';
import { cryptoPairSymbol } from '../../src/shared/cryptoContract.js';

/**
 * Normalise a US ticker for logo lookup.
 * - MT5 style "NVDA.NAS" / "EPHE.BAT" -> "NVDA" / "EPHE" (exchange suffix)
 * - Share classes "BRK.B" / "BRK/B" -> "BRK-B"
 */
export function normalizeLogoTicker(symbol: string): string | null {
  const s = symbol.trim().toUpperCase().replace('/', '.');
  if (!s) return null;
  const parts = s.split('.');
  let t = s;
  if (parts.length >= 2) {
    const last = parts[parts.length - 1];
    t = last.length === 1 ? `${parts[0]}-${last}` : parts[0];
  }
  return /^[A-Z0-9][A-Z0-9-]{0,9}$/.test(t) ? t : null;
}

/**
 * Lookup ticker for a stock, in the Yahoo-style form FMP uses:
 * A 股 `600519.SS` / `300750.SZ` / `830799.BJ`, 港股 `0700.HK`, 美股 `NVDA`.
 * It doubles as the cache file name, so it must stay filesystem-safe.
 */
export function logoTickerFor(symbol: string, market: MarketCategory = 'US'): string | null {
  const s = symbol.trim().toUpperCase();
  if (market === 'CN_A') {
    if (!/^\d{6}$/.test(s)) return null;
    if (/^[69]/.test(s)) return `${s}.SS`;
    if (/^[023]/.test(s)) return `${s}.SZ`;
    if (/^[48]/.test(s)) return `${s}.BJ`;
    return null;
  }
  if (market === 'HK') {
    if (!/^\d{1,5}$/.test(s)) return null;
    return `${String(Number(s)).padStart(4, '0')}.HK`;
  }
  if (market === 'US') return normalizeLogoTicker(s);
  if (market === 'CRYPTO') {
    const base = cryptoBaseAsset(s);
    return base ? `COIN-${base}` : null;
  }
  return null;
}

const CRYPTO_QUOTES = ['USDT', 'USDC', 'FDUSD', 'BUSD', 'USD', 'BTC', 'ETH'];

/**
 * Base asset of a crypto pair: `HYPEUSDT` / `HYPE_USDT` / `HYPE/USDT` -> `HYPE`.
 * Futures multiplier prefixes are dropped (`1000PEPEUSDT` -> `PEPE`).
 */
export function cryptoBaseAsset(symbol: string): string | null {
  const s = cryptoPairSymbol(symbol);
  const parts = s.split(/[_/\-:]/).filter(Boolean);
  let base = parts.length >= 2 ? parts[0] : s;
  if (parts.length < 2) {
    for (const q of CRYPTO_QUOTES) {
      if (base.length > q.length && base.endsWith(q)) {
        base = base.slice(0, -q.length);
        break;
      }
    }
  }
  base = base.replace(/^(1000000|1000|1M)(?=[A-Z])/, '');
  return /^[A-Z0-9]{1,15}$/.test(base) ? base : null;
}

interface LogoSource {
  variant: StockLogo['variant'];
  url: (ticker: string) => string;
  kind: 'stock' | 'coin';
  /** The nvstly set only covers US tickers. */
  usOnly?: boolean;
}

// Both reachable from mainland China without a proxy (checked 2026-11).
// FMP serves full-colour logos; the nvstly set is white-on-transparent, so it
// is only a fallback and is drawn on a dark disc by the renderer.
// Coin logos: OKX's mirror CDN, then CoinCap. Both are reachable without a
// proxy (checked 2026-12); Binance's and Gate's icon CDNs are not. FMP's
// `HYPEUSD`-style crypto images are not used: they can be a different coin
// sharing the ticker.
const coinOf = (t: string) => t.slice('COIN-'.length).toLowerCase();
const SOURCES: LogoSource[] = [
  {
    kind: 'stock',
    variant: 'color',
    url: (t) => `https://financialmodelingprep.com/image-stock/${encodeURIComponent(t)}.png`,
  },
  {
    kind: 'stock',
    variant: 'mono',
    usOnly: true,
    url: (t) =>
      `https://cdn.jsdelivr.net/gh/nvstly/icons@main/ticker_icons/${encodeURIComponent(t.replace('-', '.'))}.png`,
  },
  {
    kind: 'coin',
    variant: 'coin',
    url: (t) => `https://static.coinall.ltd/cdn/oksupport/asset/currency/icon/${coinOf(t)}.png`,
  },
  {
    kind: 'coin',
    variant: 'coin',
    url: (t) => `https://assets.coincap.io/assets/icons/${coinOf(t)}@2x.png`,
  },
];

const MISS_TTL_MS = 3 * 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;
const MAX_BYTES = 512 * 1024;

/**
 * Downloads each ticker's logo once and keeps it on disk (userdata/logos), so
 * after the first fetch logos work offline and no request is repeated.
 * Misses are remembered for a few days to avoid hammering the sources.
 */
export class LogoCache {
  private readonly dir: string;
  private readonly memory = new Map<string, StockLogo | null>();
  private readonly inflight = new Map<string, Promise<StockLogo | null>>();

  constructor(userDataDir: string) {
    this.dir = path.join(userDataDir, 'logos');
    fs.mkdirSync(this.dir, { recursive: true });
  }

  async get(symbol: string, market: MarketCategory = 'US'): Promise<StockLogo | null> {
    const ticker = logoTickerFor(symbol, market);
    if (!ticker) return null;
    if (this.memory.has(ticker)) return this.memory.get(ticker) ?? null;
    let job = this.inflight.get(ticker);
    if (!job) {
      job = this.resolve(ticker).finally(() => this.inflight.delete(ticker));
      this.inflight.set(ticker, job);
    }
    const result = await job;
    this.memory.set(ticker, result);
    return result;
  }

  private async resolve(ticker: string): Promise<StockLogo | null> {
    const kind = ticker.startsWith('COIN-') ? 'coin' : 'stock';
    const sources = SOURCES.filter((s) => s.kind === kind);
    for (const src of sources) {
      const file = path.join(this.dir, `${ticker}.${src.variant}.png`);
      if (fs.existsSync(file)) return toLogo(fs.readFileSync(file), src.variant);
    }

    const missFile = path.join(this.dir, `${ticker}.miss`);
    try {
      const age = Date.now() - fs.statSync(missFile).mtimeMs;
      if (age < MISS_TTL_MS) return null;
    } catch {
      // no miss marker
    }

    const isUs = kind === 'stock' && !ticker.includes('.');
    for (const src of sources) {
      if (src.usOnly && !isUs) continue;
      const bytes = await fetchPng(src.url(ticker));
      if (bytes) {
        try {
          fs.writeFileSync(path.join(this.dir, `${ticker}.${src.variant}.png`), bytes);
          fs.rmSync(missFile, { force: true });
        } catch {
          // cache write failure is non-fatal
        }
        return toLogo(bytes, src.variant);
      }
    }

    try {
      fs.writeFileSync(missFile, '');
    } catch {
      // ignore
    }
    return null;
  }
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

interface DecodedPng {
  width: number;
  height: number;
  rgba: Uint8Array;
}

function decodePng(bytes: Buffer): DecodedPng | null {
  if (
    bytes.length < 33 ||
    bytes[0] !== 0x89 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x4e ||
    bytes[3] !== 0x47
  ) {
    return null;
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  const bitDepth = bytes[24];
  const colorType = bytes[25];
  const interlace = bytes[28];
  if (
    width === 0 ||
    height === 0 ||
    width > 2048 ||
    height > 2048 ||
    bitDepth !== 8 ||
    interlace !== 0
  ) {
    return null;
  }
  if (colorType !== 6 && colorType !== 4 && colorType !== 3 && colorType !== 2) {
    return null;
  }

  const idats: Buffer[] = [];
  let palette: Buffer | null = null;
  let trns: Buffer | null = null;
  let off = 8;
  while (off + 12 <= bytes.length) {
    const len = bytes.readUInt32BE(off);
    if (off + 12 + len > bytes.length) break;
    const type = bytes.toString('ascii', off + 4, off + 8);
    const data = bytes.subarray(off + 8, off + 8 + len);
    if (type === 'IDAT') idats.push(data);
    else if (type === 'PLTE') palette = data;
    else if (type === 'tRNS') trns = data;
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (idats.length === 0) return null;
  if (colorType === 3 && !palette) return null;

  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : 1;
  const stride = width * bpp;
  let raw: Buffer;
  try {
    raw = zlib.inflateSync(Buffer.concat(idats));
  } catch {
    return null;
  }
  if (raw.length < height * (stride + 1)) return null;

  const recon = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const rowOff = y * stride;
    const srcOff = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x++) {
      const v = raw[srcOff + x];
      const a = x >= bpp ? recon[rowOff + x - bpp] : 0;
      const b = y > 0 ? recon[rowOff - stride + x] : 0;
      const c = x >= bpp && y > 0 ? recon[rowOff - stride + x - bpp] : 0;
      let val = v;
      if (filter === 1) val = v + a;
      else if (filter === 2) val = v + b;
      else if (filter === 3) val = v + ((a + b) >> 1);
      else if (filter === 4) val = v + paethPredictor(a, b, c);
      recon[rowOff + x] = val & 0xff;
    }
  }

  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const p = i * bpp;
    const q = i * 4;
    if (colorType === 6) {
      rgba[q] = recon[p];
      rgba[q + 1] = recon[p + 1];
      rgba[q + 2] = recon[p + 2];
      rgba[q + 3] = recon[p + 3];
    } else if (colorType === 2) {
      rgba[q] = recon[p];
      rgba[q + 1] = recon[p + 1];
      rgba[q + 2] = recon[p + 2];
      rgba[q + 3] = 255;
    } else if (colorType === 4) {
      rgba[q] = rgba[q + 1] = rgba[q + 2] = recon[p];
      rgba[q + 3] = recon[p + 1];
    } else if (palette) {
      const idx = recon[p];
      if (idx * 3 + 2 < palette.length) {
        rgba[q] = palette[idx * 3];
        rgba[q + 1] = palette[idx * 3 + 1];
        rgba[q + 2] = palette[idx * 3 + 2];
      }
      rgba[q + 3] = trns && idx < trns.length ? trns[idx] : 255;
    }
  }
  return { width, height, rgba };
}

const PNG_CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  let crc = 0xffffffff;
  for (const byte of body) crc = PNG_CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 0);
  return Buffer.concat([len, body, crcBuf]);
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function encodePng(width: number, height: number, rgba: Uint8Array): Buffer {
  const raw = Buffer.alloc(height * (1 + width * 4));
  const rowBytes = width * 4;
  for (let y = 0; y < height; y++) {
    raw[y * (1 + rowBytes)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * rowBytes, rowBytes).copy(
      raw,
      y * (1 + rowBytes) + 1,
    );
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    PNG_SIG,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function isLightArtwork(rgba: Uint8Array, totalPixels: number, extBg?: Uint8Array): boolean {
  let opaque = 0;
  let lumSum = 0;
  let dark = 0;
  for (let i = 0; i < totalPixels; i++) {
    if (extBg && extBg[i]) continue;
    const q = i * 4;
    if (rgba[q + 3] < 32) continue;
    opaque += 1;
    const lum = (0.299 * rgba[q] + 0.587 * rgba[q + 1] + 0.114 * rgba[q + 2]) / 255;
    lumSum += lum;
    if (lum < 0.55) dark += 1;
  }
  if (opaque === 0) return false;
  const opaqueRatio = opaque / totalPixels;
  const meanLum = lumSum / opaque;
  const darkRatio = dark / opaque;
  return opaqueRatio < 0.92 && meanLum >= 0.8 && darkRatio < 0.25;
}

/**
 * Detects PNGs drawn with light/white artwork on a transparent background
 * (e.g. FMP's Invesco QQQ, Direxion SOXL, Amazon logos), which would vanish
 * on a light disc. Safe and fast: returns false on unsupported or malformed buffers.
 */
export function isLightOnTransparentPng(bytes: Buffer): boolean {
  if (bytes.length < 33) return false;
  const colorType = bytes[25];
  if (colorType !== 6 && colorType !== 4 && colorType !== 3) return false;
  if (colorType === 3 && !bytes.includes('tRNS')) return false;
  const img = decodePng(bytes);
  if (!img || img.width > 1024 || img.height > 1024) return false;
  return isLightArtwork(img.rgba, img.width * img.height);
}

function floodExteriorBg(
  rgba: Uint8Array,
  w: number,
  h: number,
  bgR: number,
  bgG: number,
  bgB: number,
): Uint8Array {
  const extBg = new Uint8Array(w * h);
  const visited = new Uint8Array(w * h);
  const queue: number[] = [];
  const isBgColor = (idx: number) => {
    const q = idx * 4;
    if (rgba[q + 3] < 24) return true;
    return (
      Math.abs(rgba[q] - bgR) <= 18 &&
      Math.abs(rgba[q + 1] - bgG) <= 18 &&
      Math.abs(rgba[q + 2] - bgB) <= 18
    );
  };
  const tryPush = (idx: number) => {
    if (!visited[idx] && isBgColor(idx)) {
      visited[idx] = 1;
      extBg[idx] = 1;
      queue.push(idx);
    }
  };
  for (let x = 0; x < w; x++) {
    tryPush(x);
    tryPush((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    tryPush(y * w);
    tryPush(y * w + (w - 1));
  }
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    const cx = cur % w;
    const cy = (cur / w) | 0;
    if (cx > 0) tryPush(cur - 1);
    if (cx + 1 < w) tryPush(cur + 1);
    if (cy > 0) tryPush(cur - w);
    if (cy + 1 < h) tryPush(cur + w);
  }
  return extBg;
}

function isClosedCircleEmblem(
  rgba: Uint8Array,
  extBg: Uint8Array,
  w: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
): boolean {
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  if (bw < 16 || Math.max(bw, bh) / Math.min(bw, bh) > 1.12) return false;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const R = (bw + bh) / 4;
  const secTot = new Int32Array(8);
  const secFg = new Int32Array(8);
  let outTot = 0;
  let outFg = 0;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy) / R;
      const idx = y * w + x;
      const fg = !extBg[idx] && rgba[idx * 4 + 3] >= 24;
      if (d >= 0.85 && d <= 0.98) {
        const ang = (Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI);
        const sec = Math.min(7, Math.floor(ang * 8));
        secTot[sec] += 1;
        if (fg) secFg[sec] += 1;
      } else if (d >= 1.07) {
        outTot += 1;
        if (fg) outFg += 1;
      }
    }
  }
  let totFg = 0;
  let totAll = 0;
  for (let s = 0; s < 8; s++) {
    if (secTot[s] === 0 || secFg[s] / secTot[s] < 0.85) return false;
    totFg += secFg[s];
    totAll += secTot[s];
  }
  return totAll > 0 && totFg / totAll >= 0.92 && (outTot === 0 || outFg / outTot < 0.04);
}

const HUE_BINS = 36;

/**
 * Picks a logo's brand colour from its saturated pixels, or null when the
 * artwork is black/white/grey (e.g. QQQ, AAPL). Hues are binned, neighbouring
 * bins joined into clusters, and the largest cluster wins. Multi-colour marks
 * with no dominant cluster (Google's G, Microsoft's four squares) take their
 * blue, which is both companies' primary brand colour.
 */
function brandColorOf(rgba: Uint8Array, total: number): string | null {
  const weight = new Float64Array(HUE_BINS);
  const sumR = new Float64Array(HUE_BINS);
  const sumG = new Float64Array(HUE_BINS);
  const sumB = new Float64Array(HUE_BINS);
  let opaque = 0;
  let chroma = 0;
  for (let i = 0; i < total; i++) {
    const q = i * 4;
    if (rgba[q + 3] < 128) continue;
    opaque += 1;
    const r = rgba[q];
    const g = rgba[q + 1];
    const b = rgba[q + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    if (max < 50 || d / max < 0.3) continue;
    let h: number;
    if (max === r) h = ((g - b) / d + 6) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    const bin = Math.min(HUE_BINS - 1, Math.floor((h / 6) * HUE_BINS));
    const wt = d / max;
    weight[bin] += wt;
    sumR[bin] += r * wt;
    sumG[bin] += g * wt;
    sumB[bin] += b * wt;
    chroma += 1;
  }
  if (opaque === 0 || chroma < Math.max(8, opaque * 0.012)) return null;

  let totalWeight = 0;
  for (let i = 0; i < HUE_BINS; i++) totalWeight += weight[i];
  // Antialiased edges leave thin bridges between hues; drop them before clustering.
  const live = (i: number) => weight[i] >= totalWeight * 0.015;
  let start = -1;
  for (let i = 0; i < HUE_BINS; i++) {
    if (!live(i)) {
      start = i;
      break;
    }
  }
  if (start < 0) return null; // every hue present: no usable brand colour

  interface Cluster {
    w: number;
    r: number;
    g: number;
    b: number;
  }
  const clusters: Cluster[] = [];
  let cur: Cluster | null = null;
  for (let k = 1; k <= HUE_BINS; k++) {
    const i = (start + k) % HUE_BINS;
    if (live(i)) {
      cur ??= { w: 0, r: 0, g: 0, b: 0 };
      cur.w += weight[i];
      cur.r += sumR[i];
      cur.g += sumG[i];
      cur.b += sumB[i];
    } else if (cur) {
      clusters.push(cur);
      cur = null;
    }
  }
  if (clusters.length === 0) return null;
  clusters.sort((a, b) => b.w - a.w);
  const kept = clusters.reduce((s, c) => s + c.w, 0);
  const significant = clusters.filter((c) => c.w >= kept * 0.12);
  let pick = clusters[0];
  if (pick.w < kept * 0.55 && significant.length >= 3) {
    const blue = significant.find((c) => {
      const r = c.r / c.w;
      const g = c.g / c.w;
      const b = c.b / c.w;
      return b > r && b >= g;
    });
    if (blue) pick = blue;
  }
  const hex = (v: number) =>
    Math.round(Math.max(0, Math.min(255, v)))
      .toString(16)
      .padStart(2, '0');
  return `#${hex(pick.r / pick.w)}${hex(pick.g / pick.w)}${hex(pick.b / pick.w)}`;
}

/** Brand colour of a PNG logo; null for monochrome or unreadable images. */
export function logoBrandColor(bytes: Buffer): string | null {
  const img = decodePng(bytes);
  return img ? brandColorOf(img.rgba, img.width * img.height) : null;
}

const RADIAL_FIT_FILL = 0.92;
const OPTICAL_COM_WEIGHT = 0.5;

/**
 * Normalises stock logos so circular emblems (e.g. 600519.SS, AVGO) and
 * full-bleed coloured cards (e.g. 0700.HK, 600928.SS) fill the disc cleanly,
 * while standalone graphics strip bloated white/light-grey card margins and
 * scale snugly inside the circular frame without clipping corners.
 */
export function normalizeStockLogo(bytes: Buffer, variant: StockLogo['variant']): StockLogo {
  if (variant === 'coin') {
    return { dataUrl: `data:image/png;base64,${bytes.toString('base64')}`, variant: 'coin' };
  }
  const img = decodePng(bytes);
  if (!img) {
    return { dataUrl: `data:image/png;base64,${bytes.toString('base64')}`, variant };
  }

  const { width: w, height: h, rgba } = img;
  const total = w * h;
  let transCount = 0;
  for (let i = 0; i < total; i++) {
    if (rgba[i * 4 + 3] < 24) transCount += 1;
  }
  const transRatio = transCount / total;
  const px = (x: number, y: number) => {
    const q = (y * w + x) * 4;
    return [rgba[q], rgba[q + 1], rgba[q + 2], rgba[q + 3]] as const;
  };
  const corners = [px(0, 0), px(w - 1, 0), px(0, h - 1), px(w - 1, h - 1)];
  const transCorners = corners.every((c) => c[3] < 32);
  const hasTransBg = transCorners || transRatio >= 0.05;
  const c0 = corners[0];
  const sameCorners =
    !hasTransBg &&
    corners.every(
      (c) =>
        c[3] >= 200 &&
        Math.abs(c[0] - c0[0]) <= 14 &&
        Math.abs(c[1] - c0[1]) <= 14 &&
        Math.abs(c[2] - c0[2]) <= 14,
    );
  const bgLum = (0.299 * c0[0] + 0.587 * c0[1] + 0.114 * c0[2]) / 255;
  const bgSat = (Math.max(c0[0], c0[1], c0[2]) - Math.min(c0[0], c0[1], c0[2])) / 255;
  const isNeutralLightBg = sameCorners && bgLum >= 0.88 && bgSat <= 0.08;

  // Coloured brand cards (e.g. 0700.HK, 600928.SS, 0150.HK) and full-bleed
  // artwork already carry their own backdrop: render edge-to-edge in the disc.
  if (variant === 'color' && !hasTransBg && !isNeutralLightBg) {
    return { dataUrl: `data:image/png;base64,${bytes.toString('base64')}`, variant: 'coin' };
  }

  let extBg: Uint8Array;
  if (hasTransBg) {
    extBg = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
      if (rgba[i * 4 + 3] < 24) extBg[i] = 1;
    }
  } else {
    extBg = floodExteriorBg(rgba, w, h, c0[0], c0[1], c0[2]);
  }

  let minX = w;
  let maxX = -1;
  let minY = h;
  let maxY = -1;
  let sumX = 0;
  let sumY = 0;
  let mass = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const a = rgba[idx * 4 + 3];
      if (extBg[idx] || a < 24) continue;
      const wt = a / 255;
      sumX += x * wt;
      sumY += y * wt;
      mass += wt;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < minX) {
    return { dataUrl: `data:image/png;base64,${bytes.toString('base64')}`, variant };
  }

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;

  if (variant === 'color' && isClosedCircleEmblem(rgba, extBg, w, minX, maxX, minY, maxY)) {
    const side = Math.max(bw, bh);
    const out = new Uint8Array(side * side * 4);
    const ox = Math.floor((side - bw) / 2);
    const oy = Math.floor((side - bh) / 2);
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const si = ((minY + y) * w + (minX + x)) * 4;
        const di = ((oy + y) * side + (ox + x)) * 4;
        out[di] = rgba[si];
        out[di + 1] = rgba[si + 1];
        out[di + 2] = rgba[si + 2];
        out[di + 3] = rgba[si + 3];
      }
    }
    const png = encodePng(side, side, out);
    return { dataUrl: `data:image/png;base64,${png.toString('base64')}`, variant: 'coin' };
  }

  // Blend bounding-box midpoint with pixel mass centroid so emblems with stems/tails
  // (e.g. AAPL, TSLA, NVDA) sit optically centred inside the circular border.
  const bx = (minX + maxX) / 2;
  const by = (minY + maxY) / 2;
  const cx = mass > 0 ? bx * (1 - OPTICAL_COM_WEIGHT) + (sumX / mass) * OPTICAL_COM_WEIGHT : bx;
  const cy = mass > 0 ? by * (1 - OPTICAL_COM_WEIGHT) + (sumY / mass) * OPTICAL_COM_WEIGHT : by;
  let maxR = 1;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const idx = y * w + x;
      if (extBg[idx] || rgba[idx * 4 + 3] < 24) continue;
      const d = Math.hypot(x - cx, y - cy);
      if (d > maxR) maxR = d;
    }
  }
  const side = Math.max(bw, bh, Math.ceil((maxR * 2) / RADIAL_FIT_FILL));
  const out = new Uint8Array(side * side * 4);
  const ox = Math.round((side - 1) / 2 - (cx - minX));
  const oy = Math.round((side - 1) / 2 - (cy - minY));
  for (let y = 0; y < bh; y++) {
    const ny = oy + y;
    if (ny < 0 || ny >= side) continue;
    for (let x = 0; x < bw; x++) {
      const nx = ox + x;
      if (nx < 0 || nx >= side) continue;
      const idx = (minY + y) * w + (minX + x);
      if (extBg[idx]) continue;
      const si = idx * 4;
      const di = (ny * side + nx) * 4;
      out[di] = rgba[si];
      out[di + 1] = rgba[si + 1];
      out[di + 2] = rgba[si + 2];
      out[di + 3] = rgba[si + 3];
    }
  }

  const effectiveVariant: StockLogo['variant'] =
    variant === 'color' && isLightArtwork(rgba, total, extBg) ? 'dark' : variant;
  const png = encodePng(side, side, out);
  return {
    dataUrl: `data:image/png;base64,${png.toString('base64')}`,
    variant: effectiveVariant,
  };
}

function toLogo(bytes: Buffer, variant: StockLogo['variant']): StockLogo {
  const logo = normalizeStockLogo(bytes, variant);
  const brandColor = logoBrandColor(bytes);
  return brandColor ? { ...logo, brandColor } : logo;
}

async function fetchPng(url: string): Promise<Buffer | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) return null;
    const type = res.headers.get('content-type') ?? '';
    if (!type.startsWith('image/')) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    // PNG signature + sane size
    if (buf.length < 100 || buf.length > MAX_BYTES) return null;
    if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return null;
    return buf;
  } catch {
    return null;
  }
}
