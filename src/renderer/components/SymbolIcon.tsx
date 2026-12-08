import React, { useId } from 'react';
import type { Instrument } from '../../shared/types.js';
import { cryptoPairSymbol } from '../../shared/cryptoContract.js';
import { useStockLogo } from '../utils/stockLogos.js';

interface SymbolIconProps {
  instrument: Instrument;
  size?: number;
}

const FALLBACK_PALETTE = [
  '#2563eb',
  '#0d9488',
  '#d97706',
  '#dc2626',
  '#7c3aed',
  '#0284c7',
  '#059669',
  '#c2410c',
];

function hashCode(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

function extractCryptoBase(symbol: string): string {
  const clean = cryptoPairSymbol(symbol).replace(/[^A-Z0-9]/g, '');
  for (const suffix of ['USDT', 'USDC', 'BUSD', 'FDUSD', 'USD']) {
    if (clean.length > suffix.length && clean.endsWith(suffix)) {
      return clean.slice(0, -suffix.length);
    }
  }
  return clean;
}

const CRYPTO_COLORS: Record<string, { bg: string; fg?: string; text?: string }> = {
  XRP: { bg: '#23292f', text: 'XRP' },
  DOGE: { bg: '#c2a633', text: 'Ð' },
  ADA: { bg: '#0033ad', text: 'A' },
  TON: { bg: '#0098ea', text: 'T' },
  SUI: { bg: '#4da2ff', text: 'S' },
  AVAX: { bg: '#e84142', text: 'A' },
  LINK: { bg: '#2a5ada', text: '⬡' },
  DOT: { bg: '#e6007a', text: '●' },
  LTC: { bg: '#345d9d', text: 'Ł' },
  TRX: { bg: '#ef0027', text: 'T' },
  UNI: { bg: '#ff007a', text: 'U' },
  ARB: { bg: '#28a0f0', text: 'A' },
  OP: { bg: '#ff0420', text: 'OP' },
  ATOM: { bg: '#2e3148', text: '⚛' },
  NEAR: { bg: '#18181b', text: 'N' },
  APT: { bg: '#111827', text: 'AP' },
  PEPE: { bg: '#3d9941', text: 'P' },
  SHIB: { bg: '#ffa409', text: 'S' },
  BCH: { bg: '#0ac18e', text: '₿' },
};

const TAIWAN_INDEX_SYMBOLS = new Set([
  'TWII',
  'TAIEX',
  'TW50',
  'FTW50',
  'TWN',
  'TWOTCI',
  'TWSE',
  'TW100',
  'TW30',
  'TAIWAN',
]);

const TAIWAN_EXCHANGES = new Set(['TWSE', 'TPEX', 'TAIFEX']);

const TAIWAN_NAME_RE = /台湾|台灣|台指|台股|\btaiwan\b|\btaiex\b/i;

export function resolveMiniFlagCode(code: string): string {
  const upper = code.trim().toUpperCase();
  if (upper === 'CNH' || upper === 'TWD') return 'CNY';
  return upper;
}

export function resolveIndexFlagCode(
  instrument: Pick<Instrument, 'symbol' | 'name' | 'exchange'>,
): string {
  const sym = instrument.symbol.trim().toUpperCase();
  const cleanSym = sym.replace(/^\^/, '').split('.')[0];
  const exch = (instrument.exchange ?? '').trim().toUpperCase().replace(/^MT5\s*·\s*/, '');
  const name = instrument.name ?? '';

  if (
    cleanSym === 'HSI' ||
    cleanSym === 'HSTECH' ||
    cleanSym === 'HSCEI' ||
    cleanSym === 'HK50' ||
    exch === 'HKEX'
  ) {
    return 'HKD';
  }
  if (
    /^(000|399|899)/.test(cleanSym) ||
    exch === 'SH' ||
    exch === 'SZ' ||
    TAIWAN_INDEX_SYMBOLS.has(cleanSym) ||
    TAIWAN_EXCHANGES.has(exch) ||
    TAIWAN_NAME_RE.test(name)
  ) {
    return 'CNY';
  }
  if (cleanSym === 'N225' || cleanSym === 'JPN225') {
    return 'JPY';
  }
  if (cleanSym === 'FTSE' || cleanSym === 'UKX') {
    return 'GBP';
  }
  if (cleanSym === 'STOXX' || cleanSym === 'DAX' || cleanSym === 'GDAXI' || cleanSym === 'GER40') {
    return 'EUR';
  }
  return 'USD';
}

function starPoints(cx: number, cy: number, outerR: number, innerR: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const angle = ((-90 + i * 36) * Math.PI) / 180;
    const r = i % 2 === 0 ? outerR : innerR;
    pts.push(`${(cx + r * Math.cos(angle)).toFixed(2)},${(cy + r * Math.sin(angle)).toFixed(2)}`);
  }
  return pts.join(' ');
}

const CN_BIG_STAR = starPoints(-4.5, -1.8, 3.8, 1.45);
const CN_SMALL_STARS = [
  starPoints(1.2, -6.0, 1.2, 0.48),
  starPoints(3.4, -3.6, 1.2, 0.48),
  starPoints(3.4, -0.4, 1.2, 0.48),
  starPoints(1.2, 2.0, 1.2, 0.48),
];

function renderMiniFlag(code: string): React.ReactNode {
  const flagCode = resolveMiniFlagCode(code);
  switch (flagCode) {
    case 'USD':
      return (
        <>
          <rect x="-12" y="-12" width="24" height="24" fill="#b22234" />
          <rect x="-12" y="-8" width="24" height="3.2" fill="#ffffff" />
          <rect x="-12" y="-1.5" width="24" height="3.2" fill="#ffffff" />
          <rect x="-12" y="5" width="24" height="3.2" fill="#ffffff" />
          <rect x="-12" y="-12" width="12" height="11" fill="#3c3b6e" />
        </>
      );
    case 'EUR':
      return (
        <>
          <rect x="-12" y="-12" width="24" height="24" fill="#003399" />
          <circle cx="0" cy="0" r="6" fill="none" stroke="#ffcc00" strokeWidth="1.6" strokeDasharray="1.5 2.4" />
        </>
      );
    case 'GBP':
      return (
        <>
          <rect x="-12" y="-12" width="24" height="24" fill="#012169" />
          <path d="M-12 -12 L12 12 M12 -12 L-12 12" stroke="#ffffff" strokeWidth="3.6" />
          <path d="M-12 -12 L12 12 M12 -12 L-12 12" stroke="#c8102e" strokeWidth="1.6" />
          <path d="M0 -12 V12 M-12 0 H12" stroke="#ffffff" strokeWidth="5" />
          <path d="M0 -12 V12 M-12 0 H12" stroke="#c8102e" strokeWidth="2.8" />
        </>
      );
    case 'JPY':
      return (
        <>
          <rect x="-12" y="-12" width="24" height="24" fill="#ffffff" />
          <circle cx="0" cy="0" r="5.2" fill="#bc002d" />
        </>
      );
    case 'CNY':
      return (
        <>
          <rect x="-12" y="-12" width="24" height="24" fill="#de2910" />
          <polygon points={CN_BIG_STAR} fill="#ffde00" />
          {CN_SMALL_STARS.map((pts, i) => (
            <polygon key={i} points={pts} fill="#ffde00" />
          ))}
        </>
      );
    case 'HKD':
      return (
        <>
          <rect x="-12" y="-12" width="24" height="24" fill="#de2910" />
          <circle cx="0" cy="0" r="4.5" fill="#ffffff" opacity="0.9" />
          <circle cx="0" cy="0" r="1.8" fill="#de2910" />
        </>
      );
    case 'CHF':
      return (
        <>
          <rect x="-12" y="-12" width="24" height="24" fill="#d52b1e" />
          <rect x="-2" y="-6.5" width="4" height="13" fill="#ffffff" />
          <rect x="-6.5" y="-2" width="13" height="4" fill="#ffffff" />
        </>
      );
    case 'AUD':
    case 'NZD':
      return (
        <>
          <rect x="-12" y="-12" width="24" height="24" fill="#00008b" />
          <rect x="-12" y="-12" width="11" height="10" fill="#c8102e" />
          <circle cx="5" cy="3" r="1.6" fill="#ffffff" />
          <circle cx="6" cy="-5" r="1.3" fill="#ffffff" />
        </>
      );
    case 'CAD':
      return (
        <>
          <rect x="-12" y="-12" width="24" height="24" fill="#ffffff" />
          <rect x="-12" y="-12" width="6.5" height="24" fill="#ff0000" />
          <rect x="5.5" y="-12" width="6.5" height="24" fill="#ff0000" />
          <circle cx="0" cy="0" r="3.4" fill="#ff0000" />
        </>
      );
    default:
      return (
        <>
          <rect x="-12" y="-12" width="24" height="24" fill="#3f3f46" />
          <text x="0" y="3.5" textAnchor="middle" fill="#ffffff" fontSize="8" fontWeight="700">
            {flagCode.slice(0, 2)}
          </text>
        </>
      );
  }
}

export const SymbolIcon: React.FC<SymbolIconProps> = ({ instrument, size = 18 }) => {
  const uid = useId().replace(/:/g, '');
  const sym = instrument.symbol.toUpperCase();
  const logo = useStockLogo(instrument);

  // Real logo (US / A 股 / 港股 / crypto), downloaded once and cached locally.
  // Until it arrives, or if none exists, the drawn badge below is used.
  if (logo) {
    return (
      <span
        className={`symbol-logo ${logo.variant}`}
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        <img src={logo.dataUrl} alt="" draggable={false} />
      </span>
    );
  }

  const wrap = (content: React.ReactNode) => (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      style={{ flexShrink: 0, display: 'block', borderRadius: '50%' }}
      aria-hidden="true"
    >
      {content}
    </svg>
  );

  // 1. Crypto
  if (instrument.market === 'CRYPTO' || instrument.source === 'binance' || instrument.source === 'gate') {
    const coin = extractCryptoBase(sym);
    if (coin === 'BTC') {
      return wrap(
        <>
          <circle cx="12" cy="12" r="11.5" fill="#f7931a" />
          <text
            x="12"
            y="16.5"
            textAnchor="middle"
            fill="#ffffff"
            fontSize="14.5"
            fontWeight="800"
            fontFamily="Arial, sans-serif"
          >
            ₿
          </text>
        </>,
      );
    }
    if (coin === 'ETH') {
      return wrap(
        <>
          <circle cx="12" cy="12" r="11.5" fill="#627eea" />
          <polygon points="12,4.5 7.2,12.2 12,15 16.8,12.2" fill="#ffffff" opacity="0.92" />
          <polygon points="12,16.1 7.2,13.3 12,19.8 16.8,13.3" fill="#ffffff" opacity="0.78" />
        </>,
      );
    }
    if (coin === 'SOL') {
      const gradId = `sol-${uid}`;
      return wrap(
        <>
          <defs>
            <linearGradient id={gradId} x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#9945ff" />
              <stop offset="100%" stopColor="#14f195" />
            </linearGradient>
          </defs>
          <circle cx="12" cy="12" r="11.5" fill="#18181b" />
          <polygon points="7,8.5 16.5,8.5 18,6.7 8.5,6.7" fill={`url(#${gradId})`} />
          <polygon points="8.5,12.9 18,12.9 16.5,11.1 7,11.1" fill={`url(#${gradId})`} />
          <polygon points="7,17.3 16.5,17.3 18,15.5 8.5,15.5" fill={`url(#${gradId})`} />
        </>,
      );
    }
    if (coin === 'BNB') {
      return wrap(
        <>
          <circle cx="12" cy="12" r="11.5" fill="#f3ba2f" />
          <polygon points="12,5.5 15,8.5 12,11.5 9,8.5" fill="#ffffff" />
          <polygon points="12,12.5 15,15.5 12,18.5 9,15.5" fill="#ffffff" />
          <polygon points="6.5,12 8.7,9.8 8.7,14.2" fill="#ffffff" />
          <polygon points="17.5,12 15.3,9.8 15.3,14.2" fill="#ffffff" />
        </>,
      );
    }
    const preset = CRYPTO_COLORS[coin];
    const bg = preset?.bg ?? FALLBACK_PALETTE[hashCode(coin) % FALLBACK_PALETTE.length];
    const txt = preset?.text ?? coin.slice(0, 2);
    return wrap(
      <>
        <circle cx="12" cy="12" r="11.5" fill={bg} />
        <text
          x="12"
          y="15.3"
          textAnchor="middle"
          fill="#ffffff"
          fontSize={txt.length >= 3 ? '7.5' : txt.length === 2 ? '9.5' : '12'}
          fontWeight="700"
          fontFamily="var(--font-sans)"
        >
          {txt}
        </text>
      </>,
    );
  }

  // 2. Forex Dual Flag Badge
  if (instrument.market === 'FOREX' && sym.length >= 6) {
    const base = sym.slice(0, 3);
    const quote = sym.slice(3, 6);
    const clipA = `fxa-${uid}`;
    const clipB = `fxb-${uid}`;
    return wrap(
      <>
        <defs>
          <clipPath id={clipA}>
            <circle cx="9" cy="9" r="7" />
          </clipPath>
          <clipPath id={clipB}>
            <circle cx="15" cy="15" r="7" />
          </clipPath>
        </defs>
        {/* Clip on an untransformed group: a clipPath on the transformed group
            would be evaluated in the flag's local coordinates and miss the flag. */}
        <g clipPath={`url(#${clipA})`}>
          <g transform="translate(9,9) scale(0.62)">{renderMiniFlag(base)}</g>
        </g>
        <circle cx="9" cy="9" r="7" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="0.9" />
        <g clipPath={`url(#${clipB})`}>
          <g transform="translate(15,15) scale(0.62)">{renderMiniFlag(quote)}</g>
        </g>
        <circle cx="15" cy="15" r="7" fill="none" stroke="rgba(0,0,0,0.45)" strokeWidth="1.2" />
      </>,
    );
  }

  // 3. Indices (Country / Region Circular Flag Badges)
  if (instrument.market === 'INDEX') {
    const clip = `idx-${uid}`;
    const flagCode = resolveIndexFlagCode(instrument);
    return wrap(
      <>
        <defs>
          <clipPath id={clip}>
            <circle cx="12" cy="12" r="11.2" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clip})`}>
          <g transform="translate(12,12)">{renderMiniFlag(flagCode)}</g>
        </g>
        <circle cx="12" cy="12" r="11.2" fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="0.8" />
      </>,
    );
  }

  // 4. Iconic US / Global Tech Stocks
  if (sym === 'INTC') {
    return wrap(
      <>
        <circle cx="12" cy="12" r="11.5" fill="#0068b5" />
        <text
          x="12"
          y="14.6"
          textAnchor="middle"
          fill="#ffffff"
          fontSize="7.4"
          fontWeight="700"
          letterSpacing="-0.2"
          fontFamily="'Inter Variable', Arial, sans-serif"
        >
          intel
        </text>
      </>,
    );
  }
  if (sym === 'NVDA') {
    return wrap(
      <>
        <circle cx="12" cy="12" r="11.5" fill="#76b900" />
        <path
          d="M5.5 12.2c2.2-3.4 6.2-4.6 9.8-2.6 2.1 1.2 3.1 3.3 2.5 5.2-1.5 1.8-4 2.5-6.6 1.9-2.2-.5-3.4-2.1-3-3.7.4-1.5 1.9-2.3 3.5-1.9 1.2.3 2 1.2 1.8 2.2-.2.8-1 1.3-1.9 1.1"
          fill="none"
          stroke="#ffffff"
          strokeWidth="1.65"
          strokeLinecap="round"
        />
      </>,
    );
  }
  if (sym === 'AAPL') {
    return wrap(
      <>
        <circle cx="12" cy="12" r="11.5" fill="#27272a" />
        <path
          d="M14.7 12.6c0-1.7 1.4-2.6 1.5-2.6-.8-1.2-2.1-1.4-2.6-1.4-1.1-.1-2.1.6-2.7.6-.6 0-1.4-.6-2.3-.6-1.2 0-2.3.7-2.9 1.8-1.3 2.2-.3 5.4.9 7.2.6.9 1.3 1.8 2.3 1.8.9 0 1.3-.6 2.4-.6 1.1 0 1.4.6 2.4.6 1 0 1.6-.9 2.2-1.8.7-1 1-2 1-2-.1-.1-1.9-.7-2.2-3z"
          fill="#ffffff"
        />
        <path d="M13 7.5c.5-.6.8-1.4.7-2.2-.7 0-1.6.5-2.1 1.1-.4.5-.8 1.3-.7 2.1.8.1 1.6-.4 2.1-1z" fill="#ffffff" />
      </>,
    );
  }
  if (sym === 'MSFT') {
    return wrap(
      <>
        <circle cx="12" cy="12" r="11.5" fill="#18181b" />
        <rect x="6.5" y="6.5" width="5" height="5" fill="#f25022" />
        <rect x="12.5" y="6.5" width="5" height="5" fill="#7fba00" />
        <rect x="6.5" y="12.5" width="5" height="5" fill="#00a4ef" />
        <rect x="12.5" y="12.5" width="5" height="5" fill="#ffb900" />
      </>,
    );
  }
  if (sym === 'TSLA') {
    return wrap(
      <>
        <circle cx="12" cy="12" r="11.5" fill="#e31937" />
        <path d="M6.5 8.5c3.5-.9 7.5-.9 11 0l-.5 1.4c-1.5-.3-2.9-.4-4.2-.4v8.2h-1.6V9.5c-1.3 0-2.7.1-4.2.4z" fill="#ffffff" />
      </>,
    );
  }
  if (sym === 'GOOGL' || sym === 'GOOG') {
    return wrap(
      <>
        <circle cx="12" cy="12" r="11.5" fill="#ffffff" stroke="rgba(128,128,128,0.25)" strokeWidth="0.8" />
        <path d="M17.5 12.2c0-.4 0-.8-.1-1.2H12v2.4h3.1c-.1.7-.6 1.4-1.3 1.8v1.6h2.1c1.2-1.1 1.6-2.8 1.6-4.6z" fill="#4285f4" />
        <path d="M12 17.8c1.6 0 2.9-.5 3.9-1.4l-2.1-1.6c-.5.4-1.1.6-1.8.6-1.4 0-2.6-.9-3-2.2H6.8v1.7c1 2 3 2.9 5.2 2.9z" fill="#34a853" />
        <path d="M9 13.2c-.1-.4-.2-.8-.2-1.2s.1-.8.2-1.2V9.1H6.8C6.3 10 6 11 6 12s.3 2 .8 2.9z" fill="#fbbc05" />
        <path d="M12 8.6c.9 0 1.6.3 2.2.9l1.7-1.7C14.9 6.8 13.6 6.2 12 6.2c-2.2 0-4.2 1-5.2 2.9L9 10.8c.4-1.3 1.6-2.2 3-2.2z" fill="#ea4335" />
      </>,
    );
  }
  if (sym === 'AMZN') {
    return wrap(
      <>
        <circle cx="12" cy="12" r="11.5" fill="#18181b" />
        <text x="12" y="13.5" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="700">
          a
        </text>
        <path d="M7 15.8c3.2 1.8 6.8 1.8 10 0" fill="none" stroke="#ff9900" strokeWidth="1.6" strokeLinecap="round" />
      </>,
    );
  }
  if (sym === 'META') {
    return wrap(
      <>
        <circle cx="12" cy="12" r="11.5" fill="#0668e1" />
        <path
          d="M8 14.5c-1.5 0-2.3-1.2-2.3-2.6 0-1.6 1.1-3.4 2.6-3.4 1.2 0 2.2 1.1 3.7 3.5 1.5-2.4 2.5-3.5 3.7-3.5 1.5 0 2.6 1.8 2.6 3.4 0 1.4-.8 2.6-2.3 2.6-1.2 0-2.1-.9-3.1-2.5l-.9-1.4-.9 1.4c-1 1.6-1.9 2.5-3.1 2.5z"
          fill="none"
          stroke="#ffffff"
          strokeWidth="1.6"
        />
      </>,
    );
  }

  // 6. Commodities & Futures
  if (instrument.market === 'FUTURES') {
    const nm = instrument.name;
    if (sym.includes('AU') || sym.startsWith('GC') || sym.startsWith('XAU') || nm.includes('金')) {
      const gid = `au-${uid}`;
      return wrap(
        <>
          <defs>
            <linearGradient id={gid} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#fde047" />
              <stop offset="100%" stopColor="#b45309" />
            </linearGradient>
          </defs>
          <circle cx="12" cy="12" r="11.5" fill={`url(#${gid})`} />
          <text x="12" y="15.5" textAnchor="middle" fill="#1c1917" fontSize="10" fontWeight="800">
            Au
          </text>
        </>,
      );
    }
    if (sym.includes('AG') || sym.startsWith('SI') || sym.startsWith('XAG') || nm.includes('银')) {
      return wrap(
        <>
          <circle cx="12" cy="12" r="11.5" fill="#94a3b8" />
          <text x="12" y="15.5" textAnchor="middle" fill="#0f172a" fontSize="10" fontWeight="800">
            Ag
          </text>
        </>,
      );
    }
    if (sym.startsWith('SC') || sym.startsWith('CL') || sym.startsWith('BRN') || nm.includes('油')) {
      return wrap(
        <>
          <circle cx="12" cy="12" r="11.5" fill="#27272a" />
          <path d="M12 5.5C12 5.5 7.5 11 7.5 14a4.5 4.5 0 0 0 9 0C16.5 11 12 5.5 12 5.5z" fill="#f59e0b" />
        </>,
      );
    }
    const ch = nm.trim().slice(0, 1) || sym.slice(0, 2);
    const bg = sym.startsWith('RB') || nm.includes('钢') ? '#475569' : '#b45309';
    return wrap(
      <>
        <circle cx="12" cy="12" r="11.5" fill={bg} />
        <text x="12" y="15.7" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="700">
          {ch}
        </text>
      </>,
    );
  }

  // 7. Local CSV
  if (instrument.market === 'LOCAL' || instrument.source === 'local') {
    return wrap(
      <>
        <circle cx="12" cy="12" r="11.5" fill="#0f766e" />
        <polyline
          points="6,15 10,11 13,13.5 18,8"
          fill="none"
          stroke="#ffffff"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </>,
    );
  }

  // 8. Universal Deterministic Fallback
  const bg = FALLBACK_PALETTE[hashCode(sym) % FALLBACK_PALETTE.length];
  const hasCjk = /[\u4e00-\u9fa5]/.test(instrument.name);
  // US tickers are what people recognise; a Chinese translation's first
  // character (e.g. 英 for Intel) says nothing, so use the ticker's letter.
  const label =
    instrument.market === 'US'
      ? sym.replace(/[^A-Z0-9]/g, '').slice(0, 1) || sym.slice(0, 1)
      : hasCjk
        ? instrument.name.trim().slice(0, 1)
        : sym.slice(0, 2);
  return wrap(
    <>
      <circle cx="12" cy="12" r="11.5" fill={bg} />
      <text
        x="12"
        y="15.5"
        textAnchor="middle"
        fill="#ffffff"
        fontSize={label.length === 1 ? '11' : '9.5'}
        fontWeight="700"
        fontFamily="var(--font-sans)"
      >
        {label}
      </text>
    </>,
  );
};
