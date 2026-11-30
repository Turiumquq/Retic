import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveInstrumentLabel, splitCryptoPair } from '../src/shared/tabUtils.js';
import type { Instrument } from '../src/shared/types.js';

const inst = (over: Partial<Instrument>): Instrument => ({
  id: 'x',
  symbol: 'X',
  name: 'X',
  market: 'CN_A',
  source: 'eastmoney',
  ...over,
});

describe('resolveInstrumentLabel (smart)', () => {
  it('uses Chinese names for domestic instruments', () => {
    assert.equal(resolveInstrumentLabel(inst({ symbol: '600519', name: '贵州茅台' })), '贵州茅台');
    assert.equal(
      resolveInstrumentLabel(inst({ symbol: 'RB0', name: '螺纹钢主连', market: 'FUTURES' })),
      '螺纹钢主连',
    );
  });

  it('falls back to the code for long English broker names', () => {
    assert.equal(
      resolveInstrumentLabel(
        inst({ symbol: 'XAUUSD', name: 'Gold vs US Dollar / Spot', market: 'FUTURES', source: 'mt5' }),
      ),
      'XAUUSD',
    );
  });

  it('keeps codes for US, crypto and forex, and honours explicit modes', () => {
    const nvda = inst({ symbol: 'NVDA', name: '英伟达', market: 'US' });
    assert.equal(resolveInstrumentLabel(nvda), 'NVDA');
    assert.equal(resolveInstrumentLabel(nvda, 'name'), '英伟达');
    assert.equal(resolveInstrumentLabel(inst({ symbol: '600519', name: '贵州茅台' }), 'symbol'), '600519');
  });
});

describe('splitCryptoPair', () => {
  it('splits common quote currencies', () => {
    assert.deepEqual(splitCryptoPair('BTCUSDT'), { base: 'BTC', quote: 'USDT' });
    assert.deepEqual(splitCryptoPair('ETHUSDC'), { base: 'ETH', quote: 'USDC' });
    assert.deepEqual(splitCryptoPair('HYPEUSD'), { base: 'HYPE', quote: 'USD' });
  });

  it('returns null for non-pairs', () => {
    assert.equal(splitCryptoPair('USDT'), null);
    assert.equal(splitCryptoPair('NVDA'), null);
  });
});
