import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cryptoBaseAsset, rankSearchResults, searchMatchTier } from '../electron/data/searchRank.js';
import type { Instrument } from '../src/shared/types.js';

function crypto(symbol: string, name: string): Instrument {
  return { id: symbol, symbol, name, market: 'CRYPTO', source: 'gate', exchange: 'Gate.io' };
}

function stock(symbol: string, name: string, market: Instrument['market'] = 'US'): Instrument {
  return { id: `x.${symbol}`, symbol, name, market, source: 'eastmoney' };
}

describe('search ranking', () => {
  it('puts the listed ticker above crypto pairs and derivatives for "amd"', () => {
    // Provider order as it came back before ranking (crypto first).
    const merged = [
      crypto('AMD3LUSDT', 'AMD3xLong / USDT'),
      crypto('AMDGUSDT', 'Advanced Micro Devices / USDT'),
      crypto('AMDONUSDT', 'AMD Ondo Tokenized / USDT'),
      crypto('AMD3SUSDT', 'AMD3xShort / USDT'),
      stock('831969', '埃蒙迪', 'CN_A'),
      stock('AMD', '超威半导体'),
      stock('AMDL', '两倍做多超威半导体ETF'),
      { ...stock('AMD.NAS', 'Advanced Micro Devices'), id: 'mt5.AMD', source: 'mt5' as Instrument['source'] },
    ];
    const ranked = rankSearchResults(merged, 'amd').map((i) => i.id);
    assert.deepEqual(ranked, [
      'x.AMD', // exact listed ticker
      'mt5.AMD', // same ticker as a broker CFD
      'x.AMDL', // ticker prefix
      'AMDGUSDT', // crypto spot prefix
      'x.831969', // name / pinyin match
      'AMD3LUSDT', // leveraged / tokenized last
      'AMDONUSDT',
      'AMD3SUSDT',
    ]);
  });

  it('ranks the spot pair first when the query is a coin', () => {
    const merged = [
      crypto('BTC3LUSDT', 'BTC3xLong / USDT'),
      crypto('BTCDOMUSDT', 'BTC Dominance / USDT'),
      crypto('BTCUSDT', 'Bitcoin / USDT'),
    ];
    assert.deepEqual(
      rankSearchResults(merged, 'btc').map((i) => i.id),
      ['BTCUSDT', 'BTCDOMUSDT', 'BTC3LUSDT'],
    );
  });

  it('does not treat unrelated suffixes as derivatives', () => {
    assert.equal(searchMatchTier(crypto('JUPUSDT', 'Jupiter / USDT'), 'jup'), 1);
    assert.equal(searchMatchTier(crypto('ETHUSDT', 'Ethereum / USDT'), 'eth'), 1);
  });

  it('strips the quote asset from crypto symbols', () => {
    assert.equal(cryptoBaseAsset('AMD3LUSDT'), 'AMD3L');
    assert.equal(cryptoBaseAsset('ETHBTC'), 'ETH');
    assert.equal(cryptoBaseAsset('BTCFDUSD'), 'BTC');
  });

  it('keeps provider order when the query is empty', () => {
    const merged = [crypto('BTCUSDT', 'Bitcoin / USDT'), stock('AAPL', '苹果')];
    assert.deepEqual(rankSearchResults(merged, '  '), merged);
  });
});
