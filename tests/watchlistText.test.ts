import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Instrument, WatchlistCollection } from '../src/shared/types.js';
import {
  matchInstrument,
  parseWatchlistText,
  resolveWatchlistText,
  searchQueryFor,
  serializeWatchlistText,
  toTradingViewSymbol,
} from '../src/shared/watchlistText.js';

const inst = (id: string, symbol: string, exchange?: string): Instrument => ({
  id,
  symbol,
  name: symbol,
  market: 'US',
  source: 'eastmoney',
  exchange,
});

const aapl = inst('us-aapl', 'AAPL', 'NASDAQ');
const moutai = inst('sh-600519', '600519', 'SH');
const tencent = inst('hk-00700', '00700', 'HKEX');

describe('serializeWatchlistText', () => {
  it('writes ungrouped items first, then ###sections, mapping SH to SSE', () => {
    const col: WatchlistCollection = {
      id: 'wl',
      name: 'x',
      instruments: [aapl, moutai, tencent],
      folders: [{ id: 'f', name: '港股', instrumentIds: ['hk-00700'] }],
    };
    assert.equal(serializeWatchlistText(col), 'NASDAQ:AAPL,SSE:600519,###港股,HKEX:700');
  });
});

describe('toTradingViewSymbol', () => {
  const tv = (p: Partial<Instrument>) => {
    const r = toTradingViewSymbol({ id: 'x', symbol: 'X', name: 'x', market: 'US', source: 'eastmoney', ...p });
    return r.exchange ? `${r.exchange}:${r.symbol}` : r.symbol;
  };
  it('maps our exchanges and symbols to TradingView tickers', () => {
    const cases: Array<[Partial<Instrument>, string]> = [
      [{ symbol: '600519', market: 'CN_A', exchange: 'SH', secid: '1.600519' }, 'SSE:600519'],
      [{ symbol: '300750', market: 'CN_A', exchange: '深交所', secid: '0.300750' }, 'SZSE:300750'],
      [{ symbol: '000001', market: 'INDEX', exchange: 'SH', secid: '1.000001' }, 'SSE:000001'],
      [{ symbol: '00700', market: 'HK', exchange: 'HKEX', secid: '116.00700' }, 'HKEX:700'],
      [{ symbol: 'SOXL', exchange: 'AMEX', secid: '107.SOXL' }, 'AMEX:SOXL'],
      [{ symbol: 'SPX', market: 'INDEX', exchange: 'QQZS', secid: '100.SPX' }, 'SP:SPX'],
      [{ symbol: 'UDI', market: 'INDEX', exchange: 'QQZS', secid: '100.UDI' }, 'TVC:DXY'],
      [{ symbol: 'HSI', market: 'INDEX', exchange: 'HKEX', secid: '100.HSI' }, 'HSI:HSI'],
      [{ symbol: 'aum', market: 'FUTURES', exchange: 'SHFE', secid: '113.aum' }, 'SHFE:AU1!'],
      [{ symbol: 'GC00Y', market: 'FUTURES', exchange: 'COMEX', secid: '101.GC00Y' }, 'COMEX:GC1!'],
      [{ symbol: 'BTCUSDT.P', market: 'CRYPTO', source: 'gate', exchange: 'Gate.io' }, 'GATEIO:BTCUSDT.P'],
      [{ symbol: 'HYPEUSDT', market: 'CRYPTO', source: 'binance', exchange: 'Binance' }, 'BINANCE:HYPEUSDT'],
      [{ symbol: 'XAUUSD', market: 'FUTURES', source: 'mt5', exchange: 'MT5 · CFD' }, 'OANDA:XAUUSD'],
      [{ symbol: 'NAS100', market: 'INDEX', source: 'mt5', exchange: 'MT5' }, 'OANDA:NAS100USD'],
      [{ symbol: 'USDJPY', market: 'FOREX', source: 'mt5', exchange: 'FX' }, 'FX:USDJPY'],
      [{ symbol: 'GER40', market: 'INDEX', source: 'mt5', exchange: 'MT5 · CFD' }, 'GER40'],
      [{ symbol: 'EURUSD', market: 'FOREX', exchange: 'FX', secid: '119.EURUSD' }, 'FX:EURUSD'],
      [{ symbol: 'USDJPY', market: 'FOREX', exchange: 'FOREX', secid: '119.USDJPY' }, 'FX:USDJPY'],
      [{ symbol: 'HSI', market: 'HK', exchange: 'QQZS', secid: '100.HSI' }, 'HSI:HSI'],
    ];
    for (const [input, want] of cases) assert.equal(tv(input), want, JSON.stringify(input));
  });

  it('turns TradingView tickers back into our search queries', () => {
    assert.equal(searchQueryFor({ exchange: 'SP', symbol: 'SPX' }), 'SPX');
    assert.equal(searchQueryFor({ exchange: 'TVC', symbol: 'DXY' }), 'UDI');
    assert.equal(searchQueryFor({ exchange: 'SHFE', symbol: 'AU1!' }), 'aum');
    assert.equal(searchQueryFor({ exchange: 'COMEX', symbol: 'GC1!' }), 'GC00Y');
    assert.equal(searchQueryFor({ exchange: 'HKEX', symbol: '700' }), '00700');
    assert.equal(searchQueryFor({ exchange: 'OANDA', symbol: 'NAS100USD' }), 'NAS100');
    assert.equal(searchQueryFor({ exchange: 'NASDAQ', symbol: 'AAPL' }), 'AAPL');
  });
});

describe('parseWatchlistText', () => {
  it('accepts commas and newlines, sections and bare symbols', () => {
    assert.deepEqual(parseWatchlistText('﻿NASDAQ:AAPL,\n###Tech\r\nTSLA,,'), [
      { kind: 'symbol', exchange: 'NASDAQ', symbol: 'AAPL' },
      { kind: 'section', name: 'Tech' },
      { kind: 'symbol', symbol: 'TSLA' },
    ]);
  });
});

describe('matchInstrument', () => {
  it('matches by TradingView ticker and ignores leading zeros on numeric codes', () => {
    assert.equal(matchInstrument(moutai, { exchange: 'SSE', symbol: '600519' }), 2);
    assert.equal(matchInstrument(moutai, { exchange: 'SZSE', symbol: '600519' }), 0);
    assert.equal(matchInstrument(tencent, { exchange: 'HKEX', symbol: '700' }), 2);
    assert.equal(matchInstrument(aapl, { symbol: 'aapl' }), 1);
    assert.equal(matchInstrument(aapl, { exchange: 'NYSE', symbol: 'AAPL' }), 0);
  });
});

describe('resolveWatchlistText', () => {
  it('prefers the index over a same-named ETF when the file says TVC:DXY', async () => {
    const etf: Instrument = { ...inst('107.UDI', 'UDI', 'AMEX') };
    const idx: Instrument = { ...inst('100.UDI', 'UDI', 'QQZS'), market: 'INDEX' };
    const res = await resolveWatchlistText(parseWatchlistText('TVC:DXY'), [], async (q) =>
      q === 'UDI' ? [etf, idx] : [],
    );
    assert.deepEqual(res.instruments.map((i) => i.id), ['100.UDI']);
  });

  it('uses known instruments, falls back to search, reports misses and dedups', async () => {
    const searched: string[] = [];
    const res = await resolveWatchlistText(
      parseWatchlistText('NASDAQ:AAPL,###A股,SSE:600519,NASDAQ:AAPL,XXX:NOPE'),
      [aapl],
      async (q) => {
        searched.push(q);
        return q === '600519' ? [moutai] : [];
      },
    );
    assert.deepEqual(searched, ['600519', 'NOPE']);
    assert.deepEqual(res.instruments.map((i) => i.id), ['us-aapl', 'sh-600519']);
    assert.deepEqual(res.folders, [{ name: 'A股', instrumentIds: ['sh-600519'] }]);
    assert.deepEqual(res.missing, ['XXX:NOPE']);
  });
});
