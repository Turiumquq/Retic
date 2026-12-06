import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseEastmoneySuggestRows } from '../electron/data/eastmoney.js';

type Row = Record<string, string>;
const row = (Code: string, Name: string, MktNum: string, Classify: string, SecurityTypeName = ''): Row => ({
  Code,
  Name,
  MktNum,
  Classify,
  SecurityTypeName,
});

const codes = (rows: Row[], q: string) => parseEastmoneySuggestRows(rows, q).map((i) => i.symbol);

describe('Eastmoney search filtering', () => {
  it('drops pinyin-only A-share and fund hits when the query is a ticker ("sndk")', () => {
    const rows = [
      row('SNDK', '闪迪', '105', 'UsStock', '美股'),
      row('SNDC', '二倍做多SNDK ETF-Corgi', '107', 'UsStock', '美股'),
      row('005929', '创金合信汇利纯债三年定开债A', '150', 'Fund', '基金'),
    ];
    assert.deepEqual(codes(rows, 'sndk'), ['SNDK', 'SNDC']);
  });

  it('drops unsupported markets and pinyin A-shares but keeps US ETFs for "amd"', () => {
    const rows = [
      row('831969', '埃蒙迪', '0', 'NEEQ', '三板'),
      row('AMD', '超威半导体', '105', 'UsStock', '美股'),
      row('7575', '安美得', '178', 'TWSE', '台股'),
      row('AMD', '美国超微公司AMD', '185', 'XETR', '德股'),
      row('002668', 'TCL智家', '0', 'AStock', '深A'),
      row('AMDD', '做空超威半导体ETF-Direxion', '105', 'UsStock', '美股'),
    ];
    assert.deepEqual(codes(rows, 'amd'), ['AMD', 'AMDD']);
  });

  it('keeps pinyin shorthand when nothing matches a ticker exactly ("gzmt")', () => {
    const rows = [row('600519', '贵州茅台', '1', 'AStock', '沪A')];
    const out = parseEastmoneySuggestRows(rows, 'gzmt');
    assert.equal(out.length, 1);
    assert.equal(out[0].market, 'CN_A');
    assert.equal(out[0].exchange, '上交所');
  });

  it('keeps A-shares matched by their code', () => {
    const rows = [row('600519', '贵州茅台', '1', 'AStock', '沪A')];
    assert.deepEqual(codes(rows, '600519'), ['600519']);
  });

  it('maps exchange ETFs, boards and CNY fixings instead of dropping them', () => {
    const out = parseEastmoneySuggestRows(
      [
        row('510300', '沪深300ETF', '1', 'Fund', '基金'),
        row('BK0957', '拼多多概念', '90', 'BK', '板块'),
        row('USDCNYC', '美元人民币中间价', '120', 'FOREX', '外汇'),
      ],
      'x',
    );
    assert.deepEqual(
      out.map((i) => [i.symbol, i.market]),
      [
        ['510300', 'CN_A'],
        ['BK0957', 'CN_A'],
        ['USDCNYC', 'FOREX'],
      ],
    );
  });
});
