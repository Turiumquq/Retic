import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Instrument } from '../src/shared/types.js';
import {
  aggregateDailyToPeriod,
  aggregateTo4h,
  fetchEmJsonWithRetry,
  getEastmoneyPushCooldownRemainingMs,
  parseEastmoneyKlineLine,
  resetEastmoneyCircuitsForTest,
  sanitizeEastmoneyQuoteRow,
} from '../electron/data/eastmoney.js';
import { parseBinanceKlineRow } from '../electron/data/binance.js';
import { parseGateKlineRow, toGatePair } from '../electron/data/gate.js';
import { parseCsvKlines } from '../electron/data/localCsv.js';
import {
  fetchTencentKlines,
  fetchTencentQuotes,
  parseTencent5DayMinutePayload,
  parseTencentKlineRow,
  parseTencentQuotePayload,
  secidToTencentCode,
  tencentUsSymbolCandidates,
} from '../electron/data/tencent.js';
import {
  fetchSinaQuotes,
  instrumentToSinaQuoteCode,
  isSinaIntradaySeriesStale,
  parseSinaFuturesRow,
  parseSinaJsonpArray,
  parseSinaQuotePayload,
  parseSinaUsExtendedSession,
  parseUsEasternTimestamp,
  secidToSinaFuturesCode,
  secidToSinaUsSymbol,
} from '../electron/data/sina.js';
import {
  FUTU_MARKET,
  instrumentToFutuSecurity,
  parseFutuKLine,
  parseFutuSnapshot,
  timeframeToFutuKLType,
} from '../electron/data/futu.js';
import {
  filterAndRankMt5Symbols,
  isMt5NativeTimeframe,
  mapMt5SymbolToInstrument,
  parseMt5Bar,
  resolveInstrumentToMt5Symbol,
  resolveMt5InstrumentToFallback,
} from '../electron/data/mt5.js';
import { resolveMt5TerminalPath } from '../electron/data/mt5Terminal.js';
import { resolveFutuOpenDPath } from '../electron/data/futuOpenD.js';

describe('Multi-market Data Adapters', () => {
  it('parses Eastmoney O-C-H-L kline format and CST timestamps accurately', () => {
    const bar = parseEastmoneyKlineLine(
      '2026-11-19,1442.00,1460.21,1464.99,1432.10,13292,1935971302.0,2.28',
    );
    if (!bar) assert.fail('Expected parsed Eastmoney bar');
    assert.equal(bar.open, 1442);
    assert.equal(bar.close, 1460.21);
    assert.equal(bar.high, 1464.99);
    assert.equal(bar.low, 1432.1);
    assert.equal(bar.volume, 13292);
    assert.equal(bar.timestamp, Date.parse('2026-11-19T00:00:00+08:00'));

    const intraday = parseEastmoneyKlineLine(
      '2026-11-25 11:00,1463.30,1462.99,1463.44,1461.04,309,45202979.00,0.16',
    );
    if (!intraday) assert.fail('Expected parsed intraday Eastmoney bar');
    assert.equal(intraday.timestamp, Date.parse('2026-11-25T11:00:00+08:00'));
  });

  it('aggregates 1h candles cleanly into 4h candles', () => {
    const base = Date.parse('2026-11-25T08:00:00+08:00');
    const hour = 3600 * 1000;
    const bars1h = [
      { timestamp: base, open: 100, high: 105, low: 98, close: 103, volume: 10 },
      { timestamp: base + hour, open: 103, high: 108, low: 101, close: 106, volume: 20 },
      { timestamp: base + 2 * hour, open: 106, high: 107, low: 97, close: 99, volume: 15 },
      { timestamp: base + 3 * hour, open: 99, high: 104, low: 99, close: 102, volume: 25 },
      { timestamp: base + 4 * hour, open: 102, high: 112, low: 101, close: 110, volume: 30 },
    ];
    const bars4h = aggregateTo4h(bars1h);
    assert.equal(bars4h.length, 2);
    assert.equal(bars4h[0].open, 100);
    assert.equal(bars4h[0].high, 108);
    assert.equal(bars4h[0].low, 97);
    assert.equal(bars4h[0].close, 102);
    assert.equal(bars4h[0].volume, 70);
    assert.equal(bars4h[1].open, 102);
    assert.equal(bars4h[1].close, 110);
  });

  it('sanitizes "-" quote values from Eastmoney', () => {
    const q = sanitizeEastmoneyQuoteRow({
      f12: '600519',
      f13: 1,
      f14: '贵州茅台',
      f2: '-',
      f3: '-',
      f4: '-',
      f5: '-',
      f18: 1460,
    });
    if (!q) assert.fail('Expected sanitized quote');
    assert.equal(q.id, '1.600519');
    assert.equal(q.price, 0);
    assert.equal(q.prevClose, 1460);
    assert.ok(Number.isFinite(q.changePercent));
  });

  it('parses Tencent codes, daily/minute klines, and quotes accurately', () => {
    assert.equal(secidToTencentCode('1.600519', 'CN_A'), 'sh600519');
    assert.equal(secidToTencentCode('0.300750', 'CN_A'), 'sz300750');
    assert.equal(secidToTencentCode('116.00700', 'HK'), 'hk00700');
    assert.equal(secidToTencentCode('105.NVDA', 'US'), 'usNVDA');
    assert.equal(secidToTencentCode('100.NDX', 'INDEX'), 'us.NDX');
    assert.equal(secidToTencentCode('119.EURUSD', 'FOREX'), 'whEURUSD');

    const daily = parseTencentKlineRow([
      '2026-11-19',
      '1442.00',
      '1460.21',
      '1464.99',
      '1432.10',
      '42692.00',
    ]);
    if (!daily) assert.fail('Expected Tencent daily bar');
    assert.equal(daily.open, 1442);
    assert.equal(daily.close, 1460.21);
    assert.equal(daily.high, 1464.99);
    assert.equal(daily.low, 1432.1);

    // Adjusted HK daily rows end with turnover in 10k HKD; A-share rows have none.
    const hkRow = ['2026-12-09', '346.600', '347.600', '350.400', '344.600', '18319543.000', {}, '0.200', '638150.519'];
    assert.equal(parseTencentKlineRow(hkRow, true)?.turnover, 6_381_505_190);
    assert.equal(parseTencentKlineRow(hkRow)?.turnover, undefined);
    assert.equal(daily.turnover, undefined);

    const m5 = parseTencentKlineRow([
      '202611251130',
      '1462.00',
      '1464.70',
      '1464.70',
      '1462.00',
      '324.00',
    ]);
    if (!m5) assert.fail('Expected Tencent 5m bar');
    assert.equal(m5.timestamp, Date.parse('2026-11-25T11:30:00+08:00'));

    const instMap = new Map<string, Instrument>([
      [
        'whEURUSD',
        {
          id: '119.EURUSD',
          symbol: 'EURUSD',
          name: '欧元兑美元',
          market: 'FOREX',
          source: 'eastmoney',
        },
      ],
    ]);
    const fxQuotes = parseTencentQuotePayload(
      'v_whEURUSD="310~欧元美元~EURUSD~1.0949~0~20261125113956~1.0964~1.0964~1.0967~1.0949~1.0949~1.0950~-0.0015~-0.14";',
      instMap,
    );
    assert.equal(fxQuotes['119.EURUSD']?.price, 1.0949);
    assert.equal(fxQuotes['119.EURUSD']?.changePercent, -0.14);
  });

  it('parses Sina Futures codes, JSONP klines, and quotes accurately', () => {
    assert.deepEqual(secidToSinaFuturesCode('113.rbm'), { scope: 'cn', symbol: 'RB0' });
    assert.deepEqual(secidToSinaFuturesCode('101.GC00Y'), { scope: 'global', symbol: 'GC' });

    const arr = parseSinaJsonpArray(
      '/*<script></script>*/ var([{"d":"2026-11-24","o":"3010","h":"3050","l":"3000","c":"3028","v":"500"}]);',
    );
    assert.equal(arr.length, 1);
    const bar = parseSinaFuturesRow(arr[0]);
    if (!bar) assert.fail('Expected Sina futures bar');
    assert.equal(bar.open, 3010);
    assert.equal(bar.close, 3028);

    const instMap = new Map<string, Instrument>([
      [
        'nf_RB0',
        {
          id: '113.rbm',
          symbol: 'rbm',
          name: '螺纹钢主连',
          market: 'FUTURES',
          source: 'eastmoney',
        },
      ],
      [
        'hf_GC',
        {
          id: '101.GC00Y',
          symbol: 'GC00Y',
          name: 'COMEX黄金',
          market: 'FUTURES',
          source: 'eastmoney',
        },
      ],
    ]);
    const q = parseSinaQuotePayload(
      'var hq_str_nf_RB0="螺纹钢连续,113000,3027,3075,3014,0,3068,3069,3068,0,3015,98,1399,1171532,980991";\n' +
        'var hq_str_hf_GC="3577.66,,3579.3,3579.6,3602.9,3561.1,11:40:38,3591.1,3586.9,0,2";',
      instMap,
    );
    assert.equal(q['113.rbm']?.price, 3068);
    assert.equal(q['101.GC00Y']?.price, 3577.66);
  });

  it('parses Binance & Gate.io kline rows accurately', () => {
    const bn = parseBinanceKlineRow([
      1795392000000,
      '61271.09',
      '64603.12',
      '60386.00',
      '61270.93',
      '27493.88',
      1795478399999,
      '1709255001.25',
    ]);
    if (!bn) assert.fail('Expected Binance bar');
    assert.equal(bn.open, 61271.09);
    assert.equal(bn.high, 64603.12);
    assert.equal(bn.low, 60386);
    assert.equal(bn.close, 61270.93);

    assert.equal(toGatePair('BTCUSDT'), 'BTC_USDT');
    const gate = parseGateKlineRow([
      '1795392000',
      '1242717086.39',
      '61272.3',
      '64593.8',
      '60383.5',
      '61275.8',
      '20035.68',
      'true',
    ]);
    if (!gate) assert.fail('Expected Gate bar');
    assert.equal(gate.timestamp, 1795392000000);
    assert.equal(gate.open, 61275.8);
    assert.equal(gate.high, 64593.8);
    assert.equal(gate.low, 60383.5);
    assert.equal(gate.close, 61272.3);
    assert.equal(gate.volume, 20035.68);
  });

  it('parses flexible local CSV OHLCV formats', () => {
    const csvWithHeader = [
      'date,open,high,low,close,volume',
      '2026/11/20,100,105,98,103,1200',
      '2026/11/19,98,101,97,100,900',
      '2026/11/20,100,105,98,104,1300',
    ].join('\n');
    const parsed = parseCsvKlines(csvWithHeader);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].close, 100);
    assert.equal(parsed[1].close, 104);

    const csvUnix = '1700000000,50,55,49,54,500\n1700086400,54,58,53,57,600';
    const parsedUnix = parseCsvKlines(csvUnix);
    assert.equal(parsedUnix.length, 2);
    assert.equal(parsedUnix[0].timestamp, 1700000000000);
  });

  it('parses Tencent 5-day HK minute payload with daily cumulative resets and 15m aggregation', () => {
    // Passed newest-first to verify ascending date sorting and per-day cumVol/cumAmt reset
    const days = [
      {
        date: '20261125',
        data: [
          '0930 340.00 1000 340000',
          '0931 341.00 1500 510500',
        ],
      },
      {
        date: '20261124',
        data: [
          '0930 335.00 2000 670000',
          '0935 336.50 2800 939200',
        ],
      },
    ];

    const bars1m = parseTencent5DayMinutePayload(days, '1m');
    assert.equal(bars1m.length, 4);
    assert.equal(bars1m[0].timestamp, Date.parse('2026-11-24T09:30:00+08:00'));
    assert.equal(bars1m[0].volume, 2000);
    assert.equal(bars1m[1].open, 335);
    assert.equal(bars1m[1].close, 336.5);
    assert.equal(bars1m[1].volume, 800);
    assert.equal(bars1m[2].timestamp, Date.parse('2026-11-25T09:30:00+08:00'));
    assert.equal(bars1m[2].open, 340);
    assert.equal(bars1m[2].volume, 1000);
    assert.equal(bars1m[3].open, 340);
    assert.equal(bars1m[3].close, 341);
    assert.equal(bars1m[3].volume, 500);

    const bars15m = parseTencent5DayMinutePayload(days, '15m');
    assert.equal(bars15m.length, 2);
    assert.equal(bars15m[0].open, 335);
    assert.equal(bars15m[0].close, 336.5);
    assert.equal(bars15m[0].volume, 2800);
    assert.equal(bars15m[1].open, 340);
    assert.equal(bars15m[1].close, 341);
    assert.equal(bars15m[1].volume, 1500);
  });

  it('parses US Eastern timestamps across EDT/EST and maps Sina US symbols', () => {
    assert.equal(
      parseUsEasternTimestamp('2026-09-30 14:00:00'),
      Date.parse('2026-09-30T18:00:00.000Z'),
    );
    assert.equal(
      parseUsEasternTimestamp('2026-11-24 16:00:00'),
      Date.parse('2026-11-24T21:00:00.000Z'),
    );

    assert.equal(secidToSinaUsSymbol('105.NVDA', 'US'), 'NVDA');
    assert.equal(secidToSinaUsSymbol('106.BRK_B', 'US'), 'BRK.B');
    assert.equal(secidToSinaUsSymbol('100.NDX', 'INDEX'), '.NDX');
    assert.equal(secidToSinaUsSymbol('100.HSI', 'INDEX'), null);
  });

  it('aggregates daily bars into Monday-aligned weekly and monthly candles', () => {
    const d1 = { timestamp: Date.parse('2026-11-20T00:00:00+08:00'), open: 100, high: 105, low: 99, close: 104, volume: 10, turnover: 1000 }; // Fri
    const d2 = { timestamp: Date.parse('2026-11-23T00:00:00+08:00'), open: 104, high: 110, low: 102, close: 108, volume: 20, turnover: 2100 }; // Mon
    const d3 = { timestamp: Date.parse('2026-11-25T00:00:00+08:00'), open: 108, high: 112, low: 106, close: 111, volume: 15, turnover: 1600 }; // Wed
    const d4 = { timestamp: Date.parse('2026-12-01T00:00:00+08:00'), open: 111, high: 115, low: 109, close: 114, volume: 25, turnover: 2800 }; // Tue (next month & next week)

    const weekly = aggregateDailyToPeriod([d3, d1, d4, d2], '1w');
    assert.equal(weekly.length, 3);
    assert.equal(weekly[0].timestamp, d1.timestamp);
    assert.equal(weekly[0].close, 104);
    assert.equal(weekly[1].timestamp, d3.timestamp);
    assert.equal(weekly[1].open, 104);
    assert.equal(weekly[1].high, 112);
    assert.equal(weekly[1].low, 102);
    assert.equal(weekly[1].close, 111);
    assert.equal(weekly[1].volume, 35);
    assert.equal(weekly[2].timestamp, d4.timestamp);

    const monthly = aggregateDailyToPeriod([d3, d1, d4, d2], '1M');
    assert.equal(monthly.length, 2);
    assert.equal(monthly[0].timestamp, d3.timestamp);
    assert.equal(monthly[0].open, 100);
    assert.equal(monthly[0].high, 112);
    assert.equal(monthly[0].low, 99);
    assert.equal(monthly[0].close, 111);
    assert.equal(monthly[0].volume, 45);
    assert.equal(monthly[1].timestamp, d4.timestamp);
    assert.equal(monthly[1].close, 114);
  });

  it('maps 122.* spot metals to Sina global symbols and maps Futu OpenD securities & payloads', () => {
    assert.deepEqual(secidToSinaFuturesCode('122.XAU'), { scope: 'global', symbol: 'XAU' });
    assert.deepEqual(secidToSinaFuturesCode('122.XAG'), { scope: 'global', symbol: 'XAG' });

    assert.deepEqual(
      instrumentToFutuSecurity({
        id: '116.00700',
        symbol: '00700',
        name: '腾讯控股',
        market: 'HK',
        source: 'eastmoney',
        secid: '116.00700',
      }),
      { market: FUTU_MARKET.HK, code: '00700' },
    );
    assert.deepEqual(
      instrumentToFutuSecurity({
        id: '100.HSI',
        symbol: 'HSI',
        name: '恒生指数',
        market: 'INDEX',
        source: 'eastmoney',
        secid: '100.HSI',
      }),
      { market: FUTU_MARKET.HK, code: '800000' },
    );
    assert.deepEqual(
      instrumentToFutuSecurity({
        id: '105.NVDA',
        symbol: 'NVDA',
        name: '英伟达',
        market: 'US',
        source: 'eastmoney',
        secid: '105.NVDA',
      }),
      { market: FUTU_MARKET.US, code: 'NVDA' },
    );
    assert.deepEqual(
      instrumentToFutuSecurity({
        id: '106.BRK_B',
        symbol: 'BRK_B',
        name: '伯克希尔',
        market: 'US',
        source: 'eastmoney',
        secid: '106.BRK_B',
      }),
      { market: FUTU_MARKET.US, code: 'BRK.B' },
    );
    assert.deepEqual(
      instrumentToFutuSecurity({
        id: '100.NDX',
        symbol: 'NDX',
        name: '纳斯达克100',
        market: 'INDEX',
        source: 'eastmoney',
        secid: '100.NDX',
      }),
      null,
    );
    assert.deepEqual(
      instrumentToFutuSecurity({
        id: '1.600519',
        symbol: '600519',
        name: '贵州茅台',
        market: 'CN_A',
        source: 'eastmoney',
        secid: '1.600519',
      }),
      { market: FUTU_MARKET.CN_SH, code: '600519' },
    );
    assert.deepEqual(
      instrumentToFutuSecurity({
        id: '0.300750',
        symbol: '300750',
        name: '宁德时代',
        market: 'CN_A',
        source: 'eastmoney',
        secid: '0.300750',
      }),
      { market: FUTU_MARKET.CN_SZ, code: '300750' },
    );

    assert.equal(
      instrumentToFutuSecurity({
        id: '101.GC00Y',
        symbol: 'GC00Y',
        name: 'COMEX黄金',
        market: 'FUTURES',
        source: 'eastmoney',
        secid: '101.GC00Y',
      }),
      null,
    );
    assert.equal(
      instrumentToFutuSecurity({
        id: '122.XAU',
        symbol: 'XAUUSD',
        name: '现货黄金',
        market: 'FUTURES',
        source: 'eastmoney',
        secid: '122.XAU',
      }),
      null,
    );
    assert.equal(
      instrumentToFutuSecurity({
        id: 'BTCUSDT',
        symbol: 'BTCUSDT',
        name: 'BTC',
        market: 'CRYPTO',
        source: 'binance',
      }),
      null,
    );
    assert.equal(
      instrumentToFutuSecurity({
        id: '119.EURUSD',
        symbol: 'EURUSD',
        name: 'EUR/USD',
        market: 'FOREX',
        source: 'eastmoney',
        secid: '119.EURUSD',
      }),
      null,
    );

    assert.equal(timeframeToFutuKLType('15m'), 7);
    assert.equal(timeframeToFutuKLType('4h'), 15);

    assert.equal(
      parseFutuKLine({ isBlank: true, time: '2026-11-25 10:00:00' }, FUTU_MARKET.HK),
      null,
    );
    const barWithLong = parseFutuKLine(
      {
        isBlank: false,
        timestamp: 1795582800,
        openPrice: 338.2,
        highPrice: 342.0,
        lowPrice: 337.0,
        closePrice: 340.6,
        volume: { toNumber: () => 123456 },
        turnover: 42000000,
      },
      FUTU_MARKET.HK,
    );
    if (!barWithLong) assert.fail('Expected Futu kline bar');
    assert.equal(barWithLong.timestamp, 1795582800000);
    assert.equal(barWithLong.volume, 123456);
    assert.equal(barWithLong.close, 340.6);

    const usBarFallback = parseFutuKLine(
      {
        isBlank: false,
        time: '2026-11-24 16:00:00',
        openPrice: 150,
        highPrice: 156,
        lowPrice: 149,
        closePrice: 155.38,
        volume: 90000,
      },
      FUTU_MARKET.US,
    );
    if (!usBarFallback) assert.fail('Expected US fallback Futu kline bar');
    assert.equal(usBarFallback.timestamp, Date.parse('2026-11-24T21:00:00.000Z'));

    const snap = parseFutuSnapshot(
      {
        basic: {
          curPrice: 155.38,
          lastClosePrice: 165.05,
          openPrice: 159.1,
          highPrice: 159.92,
          lowPrice: 150.5,
          volume: { toNumber: () => 386223648 },
          updateTimestamp: 1795554000,
        },
      },
      {
        id: '105.NVDA',
        symbol: 'NVDA',
        name: '英伟达',
        market: 'US',
        source: 'eastmoney',
      },
    );
    if (!snap) assert.fail('Expected parsed Futu snapshot');
    assert.equal(snap.price, 155.38);
    assert.equal(snap.volume, 386223648);
    assert.ok(Math.abs(snap.change - (155.38 - 165.05)) < 1e-9);
    assert.equal(snap.updatedAt, 1795554000000);
  });

  it('maps MT5 symbols, parses bars, and strictly excludes crypto and CN_A', () => {
    assert.equal(isMt5NativeTimeframe('2m'), true);
    assert.equal(isMt5NativeTimeframe('6h'), true);
    assert.equal(isMt5NativeTimeframe('12h'), true);
    assert.equal(isMt5NativeTimeframe('45m'), false);
    assert.equal(isMt5NativeTimeframe('3d'), false);

    assert.equal(parseMt5Bar(null), null);
    assert.equal(
      parseMt5Bar({ time: 0, open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 }),
      null,
    );
    const mt5Bar = parseMt5Bar({
      time: 1795590000,
      open: 2640.5,
      high: 2651.2,
      low: 2639.0,
      close: 2648.8,
      volume: 321,
    });
    if (!mt5Bar) assert.fail('Expected parsed MT5 bar');
    assert.equal(mt5Bar.timestamp, 1795590000000);
    assert.equal(mt5Bar.close, 2648.8);
    assert.equal(mt5Bar.volume, 321);

    const mappedInst = mapMt5SymbolToInstrument({
      symbol: 'XAUUSD',
      name: 'XAUUSD',
      description: 'Gold vs US Dollar / Spot',
      category: 'Precious Metal',
      market: 'FUTURES',
      path: 'Precious Metal\\XAUUSD',
      digits: 2,
      exchange: 'CFD',
    });
    assert.equal(mappedInst.id, 'mt5:XAUUSD');
    assert.equal(mappedInst.source, 'mt5');
    assert.equal(mappedInst.exchange, 'MT5 · CFD');
    assert.equal(mappedInst.pricePrecision, 2);

    const searchSample = [
      {
        symbol: 'EEM.NYS',
        name: 'EEM.NYS',
        description: 'iShares MSCI Emerging Markets ETF (US)',
        category: 'US Stock',
        market: 'US' as const,
        path: 'US Stock\\EEM.NYS',
        digits: 2,
        exchange: 'NYSE',
      },
      {
        symbol: 'NVDA.NAS',
        name: 'NVDA.NAS',
        description: 'NVIDIA',
        category: 'US Stock',
        market: 'US' as const,
        path: 'US Stock\\NVDA.NAS',
        digits: 2,
        exchange: 'NASDAQ',
      },
      {
        symbol: 'AAPL.NAS',
        name: 'AAPL.NAS',
        description: 'Apple',
        category: 'US Stock',
        market: 'US' as const,
        path: 'US Stock\\AAPL.NAS',
        digits: 2,
        exchange: 'NASDAQ',
      },
    ];
    const usBrowse = filterAndRankMt5Symbols(searchSample, '', 'US');
    assert.equal(usBrowse[0]?.symbol, 'NVDA.NAS');
    assert.equal(usBrowse[0]?.exchange, 'MT5 · NASDAQ');
    const zhSearch = filterAndRankMt5Symbols(searchSample, '英伟达', 'US');
    assert.equal(zhSearch[0]?.symbol, 'NVDA.NAS');
    const mt5KwSearch = filterAndRankMt5Symbols(searchSample, 'mt5 apple', 'ALL');
    assert.equal(mt5KwSearch[0]?.symbol, 'AAPL.NAS');

    const catalog = new Set([
      'XAUUSD',
      'EURUSD',
      'NAS100',
      'HK50',
      'NVDA.NAS',
      '0700.HKG',
      '9988.HKG',
    ]);

    assert.equal(
      resolveInstrumentToMt5Symbol(
        { id: 'BTCUSDT', symbol: 'BTCUSDT', name: 'Bitcoin', market: 'CRYPTO', source: 'binance' },
        catalog,
      ),
      null,
    );
    assert.equal(
      resolveInstrumentToMt5Symbol(
        { id: '1.600519', symbol: '600519', name: '贵州茅台', market: 'CN_A', source: 'eastmoney', secid: '1.600519' },
        catalog,
      ),
      null,
    );
    assert.equal(
      resolveInstrumentToMt5Symbol(
        { id: '101.GC00Y', symbol: 'GC00Y', name: 'COMEX黄金', market: 'FUTURES', source: 'eastmoney', secid: '101.GC00Y' },
        catalog,
      ),
      null,
    );
    assert.equal(
      resolveInstrumentToMt5Symbol(
        { id: '113.rbm', symbol: 'rbm', name: '螺纹钢主连', market: 'FUTURES', source: 'eastmoney', secid: '113.rbm' },
        catalog,
      ),
      null,
    );
    assert.equal(
      resolveInstrumentToMt5Symbol(
        { id: '122.XAU', symbol: 'XAUUSD', name: '现货黄金', market: 'FUTURES', source: 'eastmoney', secid: '122.XAU' },
        catalog,
      ),
      'XAUUSD',
    );
    assert.equal(
      resolveInstrumentToMt5Symbol(
        { id: '119.EURUSD', symbol: 'EURUSD', name: '欧元兑美元', market: 'FOREX', source: 'eastmoney', secid: '119.EURUSD' },
        catalog,
      ),
      'EURUSD',
    );
    const dxy = { id: '100.UDI', symbol: 'UDI', name: '美元指数', market: 'INDEX', source: 'eastmoney', secid: '100.UDI' } as const;
    assert.equal(resolveInstrumentToMt5Symbol(dxy, new Set(['EURUSD', 'USIDX'])), 'USIDX');
    assert.equal(resolveInstrumentToMt5Symbol(dxy, new Set(['DXY'])), 'DXY');
    assert.equal(resolveInstrumentToMt5Symbol(dxy, catalog), null);
    assert.equal(
      resolveInstrumentToMt5Symbol(
        { id: '100.NDX', symbol: 'NDX', name: '纳斯达克100', market: 'INDEX', source: 'eastmoney', secid: '100.NDX' },
        catalog,
      ),
      'NAS100',
    );
    assert.equal(
      resolveInstrumentToMt5Symbol(
        { id: '100.HSI', symbol: 'HSI', name: '恒生指数', market: 'INDEX', source: 'eastmoney', secid: '100.HSI' },
        catalog,
      ),
      'HK50',
    );
    assert.equal(
      resolveInstrumentToMt5Symbol(
        { id: '105.NVDA', symbol: 'NVDA', name: '英伟达', market: 'US', source: 'eastmoney', secid: '105.NVDA' },
        catalog,
      ),
      'NVDA.NAS',
    );
    assert.equal(
      resolveInstrumentToMt5Symbol(
        { id: '116.00700', symbol: '00700', name: '腾讯控股', market: 'HK', source: 'eastmoney', secid: '116.00700' },
        catalog,
      ),
      '0700.HKG',
    );
    assert.equal(
      resolveInstrumentToMt5Symbol(mappedInst, catalog),
      'XAUUSD',
    );
  });

  it('resolves MT5 terminal executable from explicit path, search roots, or returns null', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'antitrade-mt5-'));
    try {
      const emptyRoot = path.join(tmpRoot, 'empty');
      fs.mkdirSync(emptyRoot, { recursive: true });
      assert.equal(resolveMt5TerminalPath('', [emptyRoot]), null);

      const mt5Dir = path.join(tmpRoot, 'MetaTrader 5');
      fs.mkdirSync(mt5Dir, { recursive: true });
      const exePath = path.join(mt5Dir, 'terminal64.exe');
      fs.writeFileSync(exePath, '');

      assert.equal(resolveMt5TerminalPath(exePath, [emptyRoot]), path.resolve(exePath));
      assert.equal(resolveMt5TerminalPath('', [tmpRoot]), exePath);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('resolves Futu OpenD executable from explicit path, nested search roots, or returns null', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'antitrade-opend-'));
    try {
      const emptyRoot = path.join(tmpRoot, 'empty');
      fs.mkdirSync(emptyRoot, { recursive: true });
      assert.equal(resolveFutuOpenDPath('', [emptyRoot]), null);

      const nestedDir = path.join(tmpRoot, 'Futu_OpenD_9.0', 'Futu_OpenD_9.0_Windows');
      fs.mkdirSync(nestedDir, { recursive: true });
      const exePath = path.join(nestedDir, 'FutuOpenD.exe');
      fs.writeFileSync(exePath, '');

      assert.equal(resolveFutuOpenDPath(exePath, [emptyRoot]), path.resolve(exePath));
      assert.equal(resolveFutuOpenDPath('', [tmpRoot]), exePath);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('parses Sina US gb_* regular + extended-hours quotes and Futu pre/post/overnight snapshots', () => {
    assert.equal(parseSinaUsExtendedSession('Dec 01 05:54AM EST'), 'pre');
    assert.equal(parseSinaUsExtendedSession('Nov 30 07:59PM EST'), 'post');
    assert.equal(parseSinaUsExtendedSession('Nov 30 08:15PM EST'), 'overnight');
    assert.equal(parseSinaUsExtendedSession('Dec 01 12:10AM EST'), 'overnight');
    assert.equal(parseSinaUsExtendedSession('Nov 30 02:30PM EST'), null);

    const nvda: Instrument = {
      id: '105.NVDA',
      symbol: 'NVDA',
      name: '英伟达',
      market: 'US',
      source: 'eastmoney',
      secid: '105.NVDA',
    };
    assert.equal(instrumentToSinaQuoteCode(nvda), 'gb_nvda');

    const rawSina =
      'var hq_str_gb_nvda="英伟达,152.5500,1.37,2026-12-01 18:54:42,2.0600,147.3200,153.4670,146.8750,243.3700,124.5000,282857893,403933921,3676455000000,9.34,16.330000,0.00,0.00,0.00,0.00,24100000000,69,157.3500,3.15,4.80,Dec 01 05:54AM EST,Nov 30 04:00PM EST,150.4900,5597059,1,2026,42667814064.2477,158.0900,151.4185,869667127.6539,152.8700,152.5500,,";';
    const parsed = parseSinaQuotePayload(rawSina, new Map([['gb_nvda', nvda]]));
    const q = parsed['105.NVDA'];
    assert.ok(q);
    assert.equal(q.price, 152.55);
    assert.equal(q.prevClose, 150.49);
    assert.equal(q.change, 2.06);
    assert.equal(q.changePercent, 1.37);
    assert.ok(q.extendedQuote);
    assert.equal(q.extendedQuote.session, 'pre');
    assert.equal(q.extendedQuote.price, 157.35);
    assert.equal(q.extendedQuote.change, 4.8);
    assert.equal(q.extendedQuote.changePercent, 3.15);

    // Futu snapshot with preMarket / afterMarket / overnight
    const futuSnap = {
      basic: {
        curPrice: 152.55,
        lastClosePrice: 150.49,
        openPrice: 147.32,
        highPrice: 153.47,
        lowPrice: 146.88,
        volume: 282858208,
        preMarket: { price: 157.35, changeVal: 4.8, changeRate: 3.15, volume: 5597059 },
        afterMarket: { price: 153.1, changeVal: 0.55, changeRate: 0.36, volume: 1200000 },
        overnight: { price: 154.0, changeVal: 1.45, changeRate: 0.95, volume: 400000 },
      },
    };
    const preTimeUtc = Date.UTC(2026, 11, 1, 11, 0, 0); // 06:00 EST (pre)
    const rthTimeUtc = Date.UTC(2026, 11, 1, 16, 0, 0); // 11:00 EST (regular)
    const nightTimeUtc = Date.UTC(2026, 11, 1, 3, 0, 0); // 22:00 EST (overnight)

    const futuPre = parseFutuSnapshot(futuSnap, nvda, preTimeUtc);
    assert.equal(futuPre?.price, 152.55);
    assert.equal(futuPre?.extendedQuote?.session, 'pre');
    assert.equal(futuPre?.extendedQuote?.price, 157.35);

    const futuRth = parseFutuSnapshot(futuSnap, nvda, rthTimeUtc);
    assert.equal(futuRth?.extendedQuote, undefined);

    const futuNight = parseFutuSnapshot(futuSnap, nvda, nightTimeUtc);
    assert.equal(futuNight?.extendedQuote?.session, 'overnight');
    assert.equal(futuNight?.extendedQuote?.price, 154.0);
  });

  it('orders Tencent US exchange suffixes by secid prefix, skips 1-bar stubs, and uses kline/kline for unadjusted US/HK', async () => {
    assert.deepEqual(tencentUsSymbolCandidates('usNVDA', '105.NVDA'), [
      'usNVDA.OQ',
      'usNVDA.N',
      'usNVDA.AM',
      'usNVDA',
    ]);
    assert.deepEqual(tencentUsSymbolCandidates('usTSM', '106.TSM'), [
      'usTSM.N',
      'usTSM.OQ',
      'usTSM.AM',
      'usTSM',
    ]);
    assert.deepEqual(tencentUsSymbolCandidates('usSOXL', '107.SOXL'), [
      'usSOXL.AM',
      'usSOXL.OQ',
      'usSOXL.N',
      'usSOXL',
    ]);
    assert.deepEqual(tencentUsSymbolCandidates('us.NDX', '100.NDX'), ['us.NDX']);

    const origFetch = globalThis.fetch;
    const calledUrls: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes('usFOO.OQ')) {
        // Simulate Tencent returning a 1-bar stub for wrong exchange suffix
        return new Response(
          JSON.stringify({ data: { 'usFOO.OQ': { day: [['2026-12-07', '10', '11', '12', '9', '100']] } } }),
          { status: 200 },
        );
      }
      if (url.includes('usFOO.AM')) {
        return new Response(
          JSON.stringify({
            data: {
              'usFOO.AM': {
                qfqday: [
                  ['2026-12-04', '10', '11', '12', '9', '100'],
                  ['2026-12-07', '11', '12', '13', '10', '200'],
                ],
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('kline/kline') && url.includes('usTSM.N')) {
        return new Response(
          JSON.stringify({
            data: {
              'usTSM.N': {
                day: [
                  ['2026-12-04', '330', '335', '338', '328', '1000'],
                  ['2026-12-07', '335', '340', '342', '333', '1200'],
                ],
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ data: {} }), { status: 200 });
    }) as typeof fetch;

    try {
      // Unknown exchange hint tries .OQ (1-bar stub), .N (empty), then finds full series on .AM
      const bars = await fetchTencentKlines('FOO', '1d', 50, 1, 'US');
      assert.equal(bars.length, 2);
      assert.equal(bars[1].close, 12);

      // fqt=0 (不复权) on US stock routes to kline/kline with .N prioritized from 106.*
      calledUrls.length = 0;
      const rawBars = await fetchTencentKlines('106.TSM', '1d', 50, 0, 'US');
      assert.equal(rawBars.length, 2);
      assert.ok(calledUrls[0].includes('/kline/kline?param=usTSM.N'));
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('passes end date for Tencent historical paging and fails over across Tencent hosts on HTTP 501', async () => {
    const origFetch = globalThis.fetch;
    const seen: string[] = [];
    globalThis.fetch = (async (input: string | URL) => {
      const url = String(input);
      seen.push(url);
      if (url.startsWith('https://ifzq.gtimg.cn/')) {
        return new Response('<html>waf</html>', { status: 501 });
      }
      return new Response(
        JSON.stringify({
          data: {
            sz300750: {
              qfqday: [
                ['2024-04-18', '190', '192', '194', '189', '100'],
                ['2024-04-19', '192', '193', '195', '191', '120'],
                ['2024-04-22', '193', '195', '196', '192', '130'],
              ],
            },
          },
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    try {
      const endTs = Date.parse('2024-04-22T00:00:00+08:00');
      const bars = await fetchTencentKlines('0.300750', '1d', 50, 1, 'CN_A', endTs);
      assert.equal(bars.length, 2, 'strictly earlier than endTime');
      assert.equal(seen.length, 2, 'fails over from 501 host to mirror host');
      assert.ok(seen[0].includes('param=sz300750,day,,2024-04-22,52,qfq'));
      assert.ok(seen[1].startsWith('https://web.ifzq.gtimg.cn/'));
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('detects stale frozen Sina intraday series and maps MT5 instruments to free fallbacks', () => {
    const nowMs = Date.parse('2026-12-08T12:00:00Z');
    assert.equal(
      isSinaIntradaySeriesStale(
        [{ timestamp: Date.parse('2020-06-10T20:00:00Z'), open: 3189, high: 3190, low: 3188, close: 3189, volume: 0 }],
        nowMs,
      ),
      true,
    );
    assert.equal(
      isSinaIntradaySeriesStale(
        [{ timestamp: Date.parse('2026-12-07T21:00:00Z'), open: 7220, high: 7225, low: 7218, close: 7222, volume: 0 }],
        nowMs,
      ),
      false,
    );

    const fbXau = resolveMt5InstrumentToFallback({
      id: 'mt5:XAUUSD',
      symbol: 'XAUUSD',
      name: 'Gold',
      market: 'FUTURES',
      source: 'mt5',
      secid: 'XAUUSD',
    });
    assert.equal(fbXau?.id, 'mt5:XAUUSD');
    assert.equal(fbXau?.secid, '122.XAU');
    assert.equal(fbXau?.source, 'eastmoney');

    const fbFx = resolveMt5InstrumentToFallback({
      id: 'mt5:USDJPY',
      symbol: 'USDJPY',
      name: 'USDJPY',
      market: 'FOREX',
      source: 'mt5',
      secid: 'USDJPY',
    });
    assert.equal(fbFx?.secid, '119.USDJPY');

    const fbIdx = resolveMt5InstrumentToFallback({
      id: 'mt5:NAS100',
      symbol: 'NAS100',
      name: 'NAS100',
      market: 'INDEX',
      source: 'mt5',
      secid: 'NAS100',
    });
    assert.equal(fbIdx?.secid, '100.NDX');

    const fbNyse = resolveMt5InstrumentToFallback({
      id: 'mt5:TSM.NYS',
      symbol: 'TSM.NYS',
      name: 'TSM',
      market: 'US',
      source: 'mt5',
      secid: 'TSM.NYS',
    });
    assert.equal(fbNyse?.secid, '106.TSM');

    const fbHk = resolveMt5InstrumentToFallback({
      id: 'mt5:0700.HKG',
      symbol: '0700.HKG',
      name: 'Tencent',
      market: 'HK',
      source: 'mt5',
      secid: '0700.HKG',
    });
    assert.equal(fbHk?.secid, '116.00700');

    const fbNone = resolveMt5InstrumentToFallback({
      id: 'mt5:GER40',
      symbol: 'GER40',
      name: 'DAX',
      market: 'INDEX',
      source: 'mt5',
      secid: 'GER40',
    });
    assert.equal(fbNone, null);
  });

  it('uses progressive backoff and single-probe half-open recovery for Eastmoney push circuit', async () => {
    resetEastmoneyCircuitsForTest();
    const origFetch = globalThis.fetch;
    const origNow = Date.now;
    let fakeNow = 1_000_000;
    let calls = 0;
    let shouldFail = true;
    Date.now = () => fakeNow;
    globalThis.fetch = (async () => {
      calls += 1;
      if (shouldFail) throw new Error('socket closed');
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    try {
      // Two failures trip the breaker to 60s
      await assert.rejects(() => fetchEmJsonWithRetry('https://push2his.eastmoney.com/test', 1000));
      await assert.rejects(() => fetchEmJsonWithRetry('https://push2his.eastmoney.com/test', 1000));
      assert.equal(calls, 4); // 2 attempts each before trip
      assert.equal(getEastmoneyPushCooldownRemainingMs('push2his'), 60_000);

      // During cooldown, fails fast without invoking fetch
      await assert.rejects(() => fetchEmJsonWithRetry('https://push2his.eastmoney.com/test', 1000));
      assert.equal(calls, 4);

      // Advance past 60s: half-open probe makes only 1 attempt and backs off to 180s
      fakeNow += 61_000;
      await assert.rejects(() => fetchEmJsonWithRetry('https://push2his.eastmoney.com/test', 1000));
      assert.equal(calls, 5);
      assert.equal(getEastmoneyPushCooldownRemainingMs('push2his'), 180_000);

      // Advance past 180s and recover: resets breaker cleanly
      fakeNow += 181_000;
      shouldFail = false;
      const res = await fetchEmJsonWithRetry<{ ok: boolean }>('https://push2his.eastmoney.com/test', 1000);
      assert.equal(res.ok, true);
      assert.equal(getEastmoneyPushCooldownRemainingMs('push2his'), 0);

      // TimeoutError skips the 2nd retry attempt so failover happens promptly
      const beforeTimeoutCalls = calls;
      globalThis.fetch = (async () => {
        calls += 1;
        const err = new Error('timed out');
        err.name = 'TimeoutError';
        throw err;
      }) as typeof fetch;
      await assert.rejects(() => fetchEmJsonWithRetry('https://push2his.eastmoney.com/test', 1000));
      assert.equal(calls - beforeTimeoutCalls, 1);
    } finally {
      globalThis.fetch = origFetch;
      Date.now = origNow;
      resetEastmoneyCircuitsForTest();
    }
  });

  it('fans out Tencent and Sina quotes when multiple instruments map to the same upstream code', async () => {
    const origFetch = globalThis.fetch;
    const encoder = new TextEncoder();
    const nvda: Instrument = { id: '105.NVDA', symbol: 'NVDA', name: 'NVIDIA', market: 'US', source: 'eastmoney', secid: '105.NVDA' };
    const mt5Nvda: Instrument = { id: 'mt5:NVDA.NAS', symbol: 'NVDA.NAS', name: 'NVDA MT5', market: 'US', source: 'mt5', secid: '105.NVDA' };
    const xau: Instrument = { id: '122.XAU', symbol: 'XAU', name: 'Gold', market: 'FUTURES', source: 'eastmoney', secid: '122.XAU' };
    const mt5Xau: Instrument = { id: 'mt5:XAUUSD', symbol: 'XAUUSD', name: 'XAUUSD', market: 'FUTURES', source: 'mt5', secid: '122.XAU' };

    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('qt.gtimg.cn')) {
        const fields = Array(40).fill('0');
        fields[3] = '185.5';
        fields[4] = '180.0';
        fields[5] = '181.0';
        fields[31] = '5.5';
        fields[32] = '3.06';
        fields[33] = '186.0';
        fields[34] = '180.5';
        return new Response(encoder.encode(`v_usNVDA="${fields.join('~')}";`), { status: 200 });
      }
      return new Response(
        encoder.encode('var hq_str_hf_XAU="4680.5,0,4680.1,4680.9,4700.0,4650.0,10:00:00,4660.0,4665.0,100";'),
        { status: 200 },
      );
    }) as typeof fetch;

    try {
      const qq = await fetchTencentQuotes([nvda, mt5Nvda]);
      assert.equal(qq['105.NVDA']?.price, 185.5);
      assert.equal(qq['mt5:NVDA.NAS']?.price, 185.5);
      assert.equal(qq['mt5:NVDA.NAS']?.id, 'mt5:NVDA.NAS');

      const sina = await fetchSinaQuotes([xau, mt5Xau]);
      assert.equal(sina['122.XAU']?.price, 4680.5);
      assert.equal(sina['mt5:XAUUSD']?.price, 4680.5);
      assert.equal(sina['mt5:XAUUSD']?.id, 'mt5:XAUUSD');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
