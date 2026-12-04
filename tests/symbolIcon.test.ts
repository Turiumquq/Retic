import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveIndexFlagCode, resolveMiniFlagCode } from '../src/renderer/components/SymbolIcon.js';

describe('resolveMiniFlagCode', () => {
  it('maps TWD and CNH to CNY (five-star red flag)', () => {
    assert.equal(resolveMiniFlagCode('TWD'), 'CNY');
    assert.equal(resolveMiniFlagCode('twd'), 'CNY');
    assert.equal(resolveMiniFlagCode('CNH'), 'CNY');
    assert.equal(resolveMiniFlagCode('CNY'), 'CNY');
  });

  it('preserves other currency codes', () => {
    assert.equal(resolveMiniFlagCode('USD'), 'USD');
    assert.equal(resolveMiniFlagCode('HKD'), 'HKD');
    assert.equal(resolveMiniFlagCode('JPY'), 'JPY');
  });
});

describe('resolveIndexFlagCode', () => {
  it('maps Taiwan indices to CNY (five-star red flag)', () => {
    assert.equal(
      resolveIndexFlagCode({ symbol: 'TWII', name: '台湾加权', exchange: 'QQZS' }),
      'CNY',
    );
    assert.equal(
      resolveIndexFlagCode({ symbol: '^TWII', name: 'TAIEX', exchange: 'TWSE' }),
      'CNY',
    );
    assert.equal(
      resolveIndexFlagCode({ symbol: 'TW50', name: 'FTSE Taiwan 50', exchange: 'MT5 · CFD' }),
      'CNY',
    );
    assert.equal(
      resolveIndexFlagCode({ symbol: 'CUSTOM_IDX', name: '台湾电子指数', exchange: 'QQZS' }),
      'CNY',
    );
    assert.equal(
      resolveIndexFlagCode({ symbol: 'TXF', name: '台指期', exchange: 'TAIFEX' }),
      'CNY',
    );
  });

  it('keeps existing index flag mappings intact', () => {
    assert.equal(
      resolveIndexFlagCode({ symbol: '000001', name: '上证指数', exchange: 'SH' }),
      'CNY',
    );
    assert.equal(
      resolveIndexFlagCode({ symbol: 'HSI', name: '恒生指数', exchange: 'HKEX' }),
      'HKD',
    );
    assert.equal(
      resolveIndexFlagCode({ symbol: 'HK50', name: 'Hong Kong 50', exchange: 'MT5' }),
      'HKD',
    );
    assert.equal(
      resolveIndexFlagCode({ symbol: 'N225', name: '日经225', exchange: 'QQZS' }),
      'JPY',
    );
    assert.equal(
      resolveIndexFlagCode({ symbol: 'JPN225', name: 'Japan 225', exchange: 'MT5' }),
      'JPY',
    );
    assert.equal(
      resolveIndexFlagCode({ symbol: 'DAX', name: '德国DAX', exchange: 'QQZS' }),
      'EUR',
    );
    assert.equal(
      resolveIndexFlagCode({ symbol: 'SPX', name: '标普500', exchange: 'QQZS' }),
      'USD',
    );
  });
});
