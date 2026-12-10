import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Instrument, WatchlistCollection } from '../src/shared/types.js';
import {
  matchInstrument,
  parseWatchlistText,
  resolveWatchlistText,
  serializeWatchlistText,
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
    assert.equal(serializeWatchlistText(col), 'NASDAQ:AAPL,SSE:600519,###港股,HKEX:00700');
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
  it('maps exchange aliases and ignores leading zeros on numeric codes', () => {
    assert.equal(matchInstrument(moutai, { exchange: 'SSE', symbol: '600519' }), 2);
    assert.equal(matchInstrument(tencent, { exchange: 'HKEX', symbol: '700' }), 2);
    assert.equal(matchInstrument(aapl, { symbol: 'aapl' }), 1);
    assert.equal(matchInstrument(aapl, { exchange: 'NYSE', symbol: 'AAPL' }), 0);
  });
});

describe('resolveWatchlistText', () => {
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
