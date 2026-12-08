import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cryptoBaseAsset, logoTickerFor, normalizeLogoTicker } from '../electron/data/logos.js';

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
