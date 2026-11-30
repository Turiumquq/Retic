import fs from 'node:fs';
import path from 'node:path';
import type { StockLogo } from '../../src/shared/types.js';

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

interface LogoSource {
  variant: StockLogo['variant'];
  url: (ticker: string) => string;
}

// Both reachable from mainland China without a proxy (checked 2026-11).
// FMP serves full-colour logos; the nvstly set is white-on-transparent, so it
// is only a fallback and is drawn on a dark disc by the renderer.
const SOURCES: LogoSource[] = [
  {
    variant: 'color',
    url: (t) => `https://financialmodelingprep.com/image-stock/${encodeURIComponent(t)}.png`,
  },
  {
    variant: 'mono',
    url: (t) =>
      `https://cdn.jsdelivr.net/gh/nvstly/icons@main/ticker_icons/${encodeURIComponent(t.replace('-', '.'))}.png`,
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

  async get(symbol: string): Promise<StockLogo | null> {
    const ticker = normalizeLogoTicker(symbol);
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
    for (const src of SOURCES) {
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

    for (const src of SOURCES) {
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

function toLogo(bytes: Buffer, variant: StockLogo['variant']): StockLogo {
  return { dataUrl: `data:image/png;base64,${bytes.toString('base64')}`, variant };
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
