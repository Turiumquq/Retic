import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Instrument } from '../src/shared/types.js';
import {
  formatProfileCategories,
  inferChineseSectorFromIndustry,
  isEtfInstrument,
  resolveSubheaderExchange,
  resolveSymbolIdentity,
} from '../src/shared/symbolIdentity.js';
import { parseCnProfileRow, parseHkOrUsProfileRow } from '../electron/data/fundamentals.js';

describe('Symbol Identity & Classification Subheader', () => {
  it('formats US stocks with English full name, exchange, and sector · industry', () => {
    const intc: Instrument = {
      id: '105.INTC',
      symbol: 'INTC',
      name: '英特尔',
      market: 'US',
      source: 'eastmoney',
      secid: '105.INTC',
      exchange: 'NASDAQ',
    };

    const profile = parseHkOrUsProfileRow(
      {
        ORG_NAME: '英特尔公司',
        ORG_EN_ABBR: 'Intel Corporation',
        BELONG_INDUSTRY: '半导体产品',
        BELONG_MARKET: '纳斯达克',
      },
      intc,
      '信息技术',
    );
    assert.equal(profile.sector, '信息技术');

    const id = resolveSymbolIdentity(intc, profile);
    assert.equal(id.fullName, 'Intel Corporation');
    assert.equal(id.exchange, 'NASDAQ');
    assert.deepEqual(id.categories, ['信息技术', '半导体产品']);
    assert.equal(id.canOpenFundamentals, true);
  });

  it('infers US sector from Chinese industry when profile.sector is absent', () => {
    assert.equal(inferChineseSectorFromIndustry('半导体产品'), '信息技术');
    assert.equal(inferChineseSectorFromIndustry('汽车制造商'), '非日常生活消费品');
    assert.equal(inferChineseSectorFromIndustry('综合性银行'), '金融');
    assert.equal(inferChineseSectorFromIndustry('多种金属与采矿'), '原材料');
    assert.equal(inferChineseSectorFromIndustry('互动媒体与服务'), '通讯服务');

    const cats = formatProfileCategories({ industry: '半导体产品' });
    assert.deepEqual(cats, ['信息技术', '半导体产品']);
  });

  it('formats CN_A stocks with Chinese legal name, Chinese exchange, and EM2016 sector · leaf', () => {
    const moutai: Instrument = {
      id: '1.600519',
      symbol: '600519',
      name: '贵州茅台',
      market: 'CN_A',
      source: 'eastmoney',
      secid: '1.600519',
      exchange: 'SH',
    };

    const profile = parseCnProfileRow(
      {
        ORG_NAME: '贵州茅台酒股份有限公司',
        ORG_NAME_EN: 'Kweichow Moutai Co.,Ltd.',
        EM2016: '食品饮料-饮料-白酒',
        BOARD_NAME_1LEVEL: '食品饮料',
      },
      moutai,
    );
    assert.equal(profile.sector, '食品饮料');

    const id = resolveSymbolIdentity(moutai, profile);
    assert.equal(id.fullName, '贵州茅台酒股份有限公司');
    assert.equal(id.exchange, '上交所');
    assert.deepEqual(id.categories, ['食品饮料', '白酒']);
    assert.equal(id.canOpenFundamentals, true);
  });

  it('formats HK stocks with top-level INDUSTRY_TYPE sector and BELONG_INDUSTRY', () => {
    const tencent: Instrument = {
      id: '116.00700',
      symbol: '00700',
      name: '腾讯控股',
      market: 'HK',
      source: 'eastmoney',
      secid: '116.00700',
      exchange: 'HKEX',
    };

    const profile = parseHkOrUsProfileRow(
      {
        ORG_NAME: '腾讯控股有限公司',
        ORG_EN_ABBR: 'Tencent Holdings Limited',
        BELONG_INDUSTRY: '软件服务',
        INDUSTRY_TYPE: '通讯服务-媒体与娱乐-互动媒体与服务-互动媒体与服务',
      },
      tencent,
    );
    assert.equal(profile.sector, '通讯服务');

    const id = resolveSymbolIdentity(tencent, profile);
    assert.equal(id.fullName, '腾讯控股有限公司');
    assert.equal(id.exchange, 'HKEX');
    assert.deepEqual(id.categories, ['通讯服务', '软件服务']);
    assert.equal(id.canOpenFundamentals, true);
  });

  it('handles ETFs and non-equity markets cleanly', () => {
    const qqq: Instrument = {
      id: '105.QQQ',
      symbol: 'QQQ',
      name: '纳斯达克100ETF-Invesco',
      market: 'US',
      source: 'eastmoney',
      secid: '105.QQQ',
      exchange: 'NASDAQ',
    };
    assert.equal(isEtfInstrument(qqq), true);
    const qqqId = resolveSymbolIdentity(qqq);
    assert.equal(qqqId.fullName, '纳斯达克100ETF-Invesco');
    assert.equal(qqqId.exchange, 'NASDAQ');
    assert.deepEqual(qqqId.categories, ['基金', 'ETF']);
    assert.equal(qqqId.canOpenFundamentals, false);

    const btc: Instrument = {
      id: 'BTCUSDT',
      symbol: 'BTCUSDT',
      name: 'Bitcoin / USDT',
      market: 'CRYPTO',
      source: 'binance',
      exchange: 'Binance',
    };
    assert.deepEqual(resolveSymbolIdentity(btc).categories, ['加密货币', '现货']);
    assert.deepEqual(
      resolveSymbolIdentity({ ...btc, id: 'BTCUSDT.P', symbol: 'BTCUSDT.P' }).categories,
      ['加密货币', '永续合约'],
    );
    assert.deepEqual(
      resolveSymbolIdentity({ ...btc, id: 'BTCUSDT_261225', symbol: 'BTCUSDT_261225' }).categories,
      ['加密货币', '交割合约'],
    );

    const xau: Instrument = {
      id: 'mt5:XAUUSD',
      symbol: 'XAUUSD',
      name: 'Gold vs US Dollar / Spot',
      market: 'FUTURES',
      source: 'mt5',
      exchange: 'MT5 · CFD',
    };
    assert.deepEqual(resolveSymbolIdentity(xau).categories, ['大宗商品', '贵金属']);

    const spx: Instrument = {
      id: '100.SPX',
      symbol: 'SPX',
      name: '标普500',
      market: 'INDEX',
      source: 'eastmoney',
      secid: '100.SPX',
      exchange: 'QQZS',
    };
    assert.equal(resolveSubheaderExchange(spx), '全球指数');
    assert.deepEqual(resolveSymbolIdentity(spx).categories, ['指数', '股票指数']);
  });
});
