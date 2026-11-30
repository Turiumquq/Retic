import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeLogoTicker } from '../electron/data/logos.js';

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
