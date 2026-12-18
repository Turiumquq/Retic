import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  cryptoBaseAsset,
  isLightOnTransparentPng,
  LogoCache,
  logoBrandColor,
  logoTickerFor,
  normalizeLogoTicker,
  normalizeStockLogo,
} from '../electron/data/logos.js';

describe('normalizeLogoTicker', () => {
  it('keeps plain tickers', () => {
    assert.equal(normalizeLogoTicker('INTC'), 'INTC');
    assert.equal(normalizeLogoTicker(' aapl '), 'AAPL');
  });

  it('strips MT5 exchange suffixes', () => {
    assert.equal(normalizeLogoTicker('NVDA.NAS'), 'NVDA');
    assert.equal(normalizeLogoTicker('EPHE.BAT'), 'EPHE');
  });

  it('maps share classes to dash form', () => {
    assert.equal(normalizeLogoTicker('BRK.B'), 'BRK-B');
    assert.equal(normalizeLogoTicker('BRK/B'), 'BRK-B');
  });

  it('rejects junk', () => {
    assert.equal(normalizeLogoTicker(''), null);
    assert.equal(normalizeLogoTicker('../etc'), null);
  });
});

describe('logoTickerFor', () => {
  it('maps A 股 codes to their exchange suffix', () => {
    assert.equal(logoTickerFor('600519', 'CN_A'), '600519.SS');
    assert.equal(logoTickerFor('688981', 'CN_A'), '688981.SS');
    assert.equal(logoTickerFor('300750', 'CN_A'), '300750.SZ');
    assert.equal(logoTickerFor('000001', 'CN_A'), '000001.SZ');
    assert.equal(logoTickerFor('002594', 'CN_A'), '002594.SZ');
    assert.equal(logoTickerFor('830799', 'CN_A'), '830799.BJ');
  });

  it('uses four-digit 港股 codes', () => {
    assert.equal(logoTickerFor('00700', 'HK'), '0700.HK');
    assert.equal(logoTickerFor('09988', 'HK'), '9988.HK');
    assert.equal(logoTickerFor('1810', 'HK'), '1810.HK');
  });

  it('keeps US behaviour and rejects other markets or junk', () => {
    assert.equal(logoTickerFor('NVDA.NAS'), 'NVDA');
    assert.equal(logoTickerFor('BTCUSDT', 'FOREX'), null);
    assert.equal(logoTickerFor('../x', 'CN_A'), null);
    assert.equal(logoTickerFor('00700.HK', 'HK'), null);
  });
});

describe('crypto logos', () => {
  it('maps pairs to their base asset', () => {
    assert.equal(cryptoBaseAsset('HYPEUSDT'), 'HYPE');
    assert.equal(cryptoBaseAsset('HYPE_USDT'), 'HYPE');
    assert.equal(cryptoBaseAsset('eth/btc'), 'ETH');
    assert.equal(cryptoBaseAsset('1000PEPEUSDT'), 'PEPE');
    assert.equal(cryptoBaseAsset('BTCUSDC'), 'BTC');
    assert.equal(cryptoBaseAsset('../x'), null);
    assert.equal(logoTickerFor('HYPEUSDT', 'CRYPTO'), 'COIN-HYPE');
  });
});

function makeTestRgbaPng(
  width: number,
  height: number,
  pixel: (x: number, y: number) => [number, number, number, number],
): Buffer {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowOff = y * (1 + width * 4);
    raw[rowOff] = 0; // filter None
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixel(x, y);
      const p = rowOff + 1 + x * 4;
      raw[p] = r;
      raw[p + 1] = g;
      raw[p + 2] = b;
      raw[p + 3] = a;
    }
  }
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[i] = c >>> 0;
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    let crc = 0xffffffff;
    for (const byte of body) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 0);
    return Buffer.concat([len, body, crcBuf]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

describe('isLightOnTransparentPng & dark-disc promotion', () => {
  it('flags white glyphs on transparent background as light-on-transparent', () => {
    const whiteOnTrans = makeTestRgbaPng(10, 10, (x, y) =>
      x >= 3 && x <= 6 && y >= 3 && y <= 6 ? [255, 255, 255, 255] : [0, 0, 0, 0],
    );
    assert.equal(isLightOnTransparentPng(whiteOnTrans), true);
  });

  it('does NOT flag dark artwork on transparent background or opaque white-background logos', () => {
    const darkOnTrans = makeTestRgbaPng(10, 10, (x, y) =>
      x >= 3 && x <= 6 && y >= 3 && y <= 6 ? [20, 90, 200, 255] : [0, 0, 0, 0],
    );
    assert.equal(isLightOnTransparentPng(darkOnTrans), false);

    const opaqueWhiteCard = makeTestRgbaPng(10, 10, (x, y) =>
      x >= 4 && x <= 5 && y >= 4 && y <= 5 ? [20, 20, 20, 255] : [255, 255, 255, 255],
    );
    assert.equal(isLightOnTransparentPng(opaqueWhiteCard), false);
  });

  it('promotes cached color logos with white-on-transparent PNGs to dark variant', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'retic-logo-test-'));
    try {
      const cache = new LogoCache(dir);
      const whiteOnTrans = makeTestRgbaPng(10, 10, (x, y) =>
        x >= 3 && x <= 6 && y >= 3 && y <= 6 ? [255, 255, 255, 255] : [0, 0, 0, 0],
      );
      fs.writeFileSync(path.join(dir, 'logos', 'QQQ.color.png'), whiteOnTrans);
      const logo = await cache.get('QQQ', 'US');
      assert.equal(logo?.variant, 'dark');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('logoBrandColor', () => {
  it('takes the single hue of a one-colour mark', () => {
    const nvdaLike = makeTestRgbaPng(20, 20, (x) =>
      x < 12 ? [118, 185, 0, 255] : [0, 0, 0, 0],
    );
    assert.equal(logoBrandColor(nvdaLike), '#76b900');
  });

  it('returns null for black, white or grey artwork', () => {
    const mono = makeTestRgbaPng(20, 20, (x, y) =>
      (x + y) % 3 === 0 ? [20, 20, 20, 255] : [255, 255, 255, 255],
    );
    assert.equal(logoBrandColor(mono), null);
  });

  it('picks the blue of a balanced multi-colour mark', () => {
    // Four equal quadrants like Microsoft's logo.
    const quad = makeTestRgbaPng(20, 20, (x, y) => {
      if (x < 10 && y < 10) return [242, 80, 34, 255];
      if (y < 10) return [127, 186, 0, 255];
      if (x < 10) return [0, 164, 239, 255];
      return [255, 185, 0, 255];
    });
    assert.equal(logoBrandColor(quad), '#00a4ef');
  });

  it('keeps a small accent on an otherwise black wordmark', () => {
    const intelLike = makeTestRgbaPng(40, 40, (x, y) => {
      if (x >= 30 && x <= 33 && y <= 3) return [0, 104, 181, 255];
      return y > 10 && y < 30 && x % 3 !== 0 ? [10, 10, 10, 255] : [0, 0, 0, 0];
    });
    assert.equal(logoBrandColor(intelLike), '#0068b5');
  });

  it('is attached to cached logos', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'retic-logo-test-'));
    try {
      const cache = new LogoCache(dir);
      const green = makeTestRgbaPng(10, 10, () => [118, 185, 0, 255]);
      fs.writeFileSync(path.join(dir, 'logos', 'NVDA.color.png'), green);
      const logo = await cache.get('NVDA', 'US');
      assert.equal(logo?.brandColor, '#76b900');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('normalizeStockLogo', () => {
  const pngDims = (dataUrl: string) => {
    const b = Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64');
    return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), buf: b };
  };

  it('crops circular emblems inside neutral cards and promotes them to coin', () => {
    // 60x60 neutral #f0f3fa card with a 30x30 filled circle in the centre (like 600519.SS)
    const card = makeTestRgbaPng(60, 60, (x, y) => {
      const d = Math.hypot(x - 29.5, y - 29.5);
      return d <= 14.5 ? [200, 20, 40, 255] : [240, 243, 250, 255];
    });
    const out = normalizeStockLogo(card, 'color');
    assert.equal(out.variant, 'coin');
    const { w, h } = pngDims(out.dataUrl);
    assert.ok(w <= 32 && h <= 32, `expected tight crop <=32px, got ${w}x${h}`);
  });

  it('strips bloated neutral card margins and radial-fits standalone logos', () => {
    // 100x100 white card with a small 24x28 dark glyph in the centre (like AAPL)
    const card = makeTestRgbaPng(100, 100, (x, y) =>
      x >= 38 && x <= 61 && y >= 36 && y <= 63 ? [20, 20, 20, 255] : [255, 255, 255, 255],
    );
    const out = normalizeStockLogo(card, 'color');
    assert.equal(out.variant, 'color');
    const { w, h } = pngDims(out.dataUrl);
    assert.ok(w < 60 && h < 60, `expected trimmed square <60px, got ${w}x${h}`);
    assert.equal(w, h);
  });

  it('promotes coloured brand cards to coin without adding a white ring', () => {
    const blueCard = makeTestRgbaPng(40, 40, (x, y) =>
      x >= 10 && x <= 29 && y >= 15 && y <= 24 ? [255, 255, 255, 255] : [52, 88, 176, 255],
    );
    const out = normalizeStockLogo(blueCard, 'color');
    assert.equal(out.variant, 'coin');
  });

  it('does not treat an open C/G ring as a filled circle coin', () => {
    const openRing = makeTestRgbaPng(60, 60, (x, y) => {
      const dx = x - 29.5;
      const dy = y - 29.5;
      const d = Math.hypot(dx, dy);
      const inMouth = dx > 0 && Math.abs(dy) < dx * 0.6;
      return d >= 14 && d <= 22 && !inMouth ? [66, 133, 244, 255] : [0, 0, 0, 0];
    });
    const out = normalizeStockLogo(openRing, 'color');
    assert.equal(out.variant, 'color');
  });

  it('optically centres asymmetric emblems with protruding stems instead of raw bounding-box midpoint', () => {
    // 80x80 transparent canvas with a heavy 30x28 body (y=36..63) and a small 6x12 top leaf (y=24..35)
    const appleLike = makeTestRgbaPng(80, 80, (x, y) => {
      const inBody = x >= 25 && x <= 54 && y >= 36 && y <= 63;
      const inLeaf = x >= 41 && x <= 46 && y >= 24 && y <= 35;
      return inBody || inLeaf ? [20, 20, 20, 255] : [0, 0, 0, 0];
    });
    const out = normalizeStockLogo(appleLike, 'color');
    assert.equal(out.variant, 'color');
    const { w, h, buf } = pngDims(out.dataUrl);
    // Decode filter-0 IDAT from normalizeStockLogo output and verify top margin < bottom margin (body lifted)
    const idats: Buffer[] = [];
    let off = 8;
    while (off + 12 <= buf.length) {
      const len = buf.readUInt32BE(off);
      const type = buf.toString('ascii', off + 4, off + 8);
      if (type === 'IDAT') idats.push(buf.subarray(off + 8, off + 8 + len));
      if (type === 'IEND') break;
      off += 12 + len;
    }
    const raw = zlib.inflateSync(Buffer.concat(idats));
    const stride = 1 + w * 4;
    let minY = h;
    let maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (raw[y * stride + 1 + x * 4 + 3] >= 24) {
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    const topMargin = minY;
    const bottomMargin = h - 1 - maxY;
    assert.ok(topMargin < bottomMargin, `expected optical lift (top ${topMargin} < bottom ${bottomMargin})`);
  });
});
