import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DividendRecord, FinancialPeriod, Instrument } from '../src/shared/types.js';
import {
  aggregateDividendsByYear,
  allocateWaffleCells,
  buildGrowthHeatmapData,
  computeSingleQuarterPeriods,
  formatCompactPeriodLabel,
  formatMoney,
  formatSignedPercent,
  normalizeCurrency,
  parseDividendExplain,
  squarify,
} from '../src/shared/fundamentalsUtils.js';
import {
  FundamentalsCache,
  parseCnDividendRows,
  parseCnFinancialRows,
  parseCnProfileRow,
  parseCnSegmentRows,
  parseCnValuationRow,
  parseHkDividendRows,
  parseHkFinancialRows,
  parseHkSegmentRows,
  parseUsDividendRows,
  parseUsFinancialRows,
  parseUsSegmentRows,
  parseUsValuationRow,
  resolveInstrumentSecucode,
  secidToSecucode,
} from '../electron/data/fundamentals.js';

describe('Company Fundamentals Data Layer & Utilities', () => {
  it('converts Eastmoney secid to SECUCODE across SH, SZ, BJ, HK, NASDAQ, NYSE, AMEX', () => {
    assert.equal(secidToSecucode('1.600519'), '600519.SH');
    assert.equal(secidToSecucode('0.300750'), '300750.SZ');
    assert.equal(secidToSecucode('0.835185'), '835185.BJ');
    assert.equal(secidToSecucode('0.430047'), '430047.BJ');
    assert.equal(secidToSecucode('0.920002'), '920002.BJ');
    assert.equal(secidToSecucode('116.00700'), '00700.HK');
    assert.equal(secidToSecucode('116.700'), '00700.HK');
    assert.equal(secidToSecucode('105.NVDA'), 'NVDA.O');
    assert.equal(secidToSecucode('106.KO'), 'KO.N');
    assert.equal(secidToSecucode('107.LODE'), 'LODE.A');
    assert.equal(secidToSecucode('invalid'), null);
    assert.equal(secidToSecucode('100.HSI'), null);

    const unsupported: Instrument = {
      id: 'BTCUSDT',
      symbol: 'BTCUSDT',
      name: 'Bitcoin',
      market: 'CRYPTO',
      source: 'binance',
    };
    assert.equal(resolveInstrumentSecucode(unsupported), null);

    const mt5Us: Instrument = {
      id: 'mt5:NVDA.NAS',
      symbol: 'NVDA.NAS',
      name: 'NVIDIA',
      market: 'US',
      source: 'mt5',
    };
    assert.equal(resolveInstrumentSecucode(mt5Us), 'NVDA.O');

    const mt5Arca: Instrument = {
      id: 'mt5:SOXL.ARC',
      symbol: 'SOXL.ARC',
      name: 'SOXL',
      market: 'US',
      source: 'mt5',
    };
    assert.equal(resolveInstrumentSecucode(mt5Arca), 'SOXL.A');
  });

  it('normalizes currencies and parses A/HK/US dividend explanation strings', () => {
    assert.equal(normalizeCurrency('人民币'), 'CNY');
    assert.equal(normalizeCurrency('港元'), 'HKD');
    assert.equal(normalizeCurrency('港币'), 'HKD');
    assert.equal(normalizeCurrency('美元'), 'USD');
    assert.equal(normalizeCurrency('USD'), 'USD');

    assert.deepEqual(parseDividendExplain('每1股派0.25美元股息', 'USD'), {
      perShare: 0.25,
      currency: 'USD',
    });
    assert.deepEqual(parseDividendExplain('每股派港币5.3元', 'HKD'), {
      perShare: 5.3,
      currency: 'HKD',
    });
    const cnDiv = parseDividendExplain('10派280.2423元(含税)', 'CNY');
    assert.equal(cnDiv.currency, 'CNY');
    assert.ok(Math.abs((cnDiv.perShare ?? 0) - 28.02423) < 1e-6);

    assert.deepEqual(parseDividendExplain('本年度不分配不转增', 'CNY'), {
      currency: 'CNY',
    });
  });

  it('computes single-quarter financials from cumulative YTD A-share & HK reports', () => {
    const cumRows: Array<Record<string, unknown>> = [
      // 2025
      {
        REPORT_DATE: '2025-03-31 00:00:00',
        REPORT_TYPE: '一季报',
        REPORT_DATE_NAME: '2025一季报',
        CURRENCY: 'CNY',
        TOTALOPERATEREVE: 514e8,
        TOTALOPERATEREVETZ: 10.5,
        MLR: 460e8,
        PARENTNETPROFIT: 268e8,
        PARENTNETPROFITTZ: 11.2,
        EPSJB: 21.3,
      },
      {
        REPORT_DATE: '2025-06-30 00:00:00',
        REPORT_TYPE: '中报',
        REPORT_DATE_NAME: '2025中报',
        CURRENCY: 'CNY',
        TOTALOPERATEREVE: 910e8,
        MLR: 810e8,
        PARENTNETPROFIT: 454e8,
        EPSJB: 36.1,
      },
      {
        REPORT_DATE: '2025-09-30 00:00:00',
        REPORT_TYPE: '三季报',
        REPORT_DATE_NAME: '2025三季报',
        CURRENCY: 'CNY',
        TOTALOPERATEREVE: 1309e8,
        MLR: 1172e8,
        PARENTNETPROFIT: 646e8,
        EPSJB: 51.5,
      },
      {
        REPORT_DATE: '2025-12-31 00:00:00',
        REPORT_TYPE: '年报',
        REPORT_DATE_NAME: '2025年报',
        CURRENCY: 'CNY',
        TOTALOPERATEREVE: 1720e8,
        MLR: 1539e8,
        PARENTNETPROFIT: 823e8,
        EPSJB: 65.6,
      },
      // 2026
      {
        REPORT_DATE: '2026-03-31 00:00:00',
        REPORT_TYPE: '一季报',
        REPORT_DATE_NAME: '2026一季报',
        CURRENCY: 'CNY',
        TOTALOPERATEREVE: 547e8,
        MLR: 484e8,
        PARENTNETPROFIT: 272e8,
        EPSJB: 21.7,
      },
      {
        REPORT_DATE: '2026-06-30 00:00:00',
        REPORT_TYPE: '中报',
        REPORT_DATE_NAME: '2026中报',
        CURRENCY: 'CNY',
        TOTALOPERATEREVE: 922e8,
        MLR: 812e8,
        PARENTNETPROFIT: 445e8,
        EPSJB: 35.5,
      },
      {
        REPORT_DATE: '2026-09-30 00:00:00',
        REPORT_TYPE: '三季报',
        REPORT_DATE_NAME: '2026三季报',
        CURRENCY: 'CNY',
        TOTALOPERATEREVE: 1332e8,
        MLR: 1173e8,
        PARENTNETPROFIT: 644e8,
        EPSJB: 51.5,
      },
    ];

    const parsed = parseCnFinancialRows(cumRows);
    assert.equal(parsed.currency, 'CNY');
    assert.equal(parsed.periods.length, 7);

    const q3_2026 = parsed.periods[parsed.periods.length - 1];
    assert.equal(q3_2026.label, '2026 Q3');
    assert.equal(q3_2026.periodType, 'Q');
    assert.equal(q3_2026.revenue, 410e8); // 1332 - 922
    assert.equal(q3_2026.netProfit, 199e8); // 644 - 445
    // 2025 Q3 single = 1309 - 910 = 399; YoY = (410 - 399) / 399 * 100
    assert.ok(Math.abs((q3_2026.revenueYoY ?? 0) - ((410 - 399) / 399) * 100) < 1e-6);

    const q4_2025 = parsed.periods.find((p) => p.label === '2025 Q4');
    assert.ok(q4_2025);
    assert.equal(q4_2025.revenue, 411e8); // 1720 - 1309
  });

  it('supports semi-annual HK fallback when Q1/Q3 are absent', () => {
    const semiAnnual: FinancialPeriod[] = [
      { reportDate: '2025-06-30', label: '2025年中报', periodType: 'H', revenue: 100, netProfit: 20, revenueYoY: 5 },
      { reportDate: '2025-12-31', label: '2025年年报', periodType: 'FY', revenue: 230, netProfit: 50 },
    ];
    const single = computeSingleQuarterPeriods(semiAnnual);
    assert.equal(single.length, 2);
    assert.equal(single[0].label, '2025 H1');
    assert.equal(single[0].revenue, 100);
    assert.equal(single[1].label, '2025 H2');
    assert.equal(single[1].revenue, 130);
    assert.equal(single[1].netProfit, 30);
  });

  it('parses HK financials without misusing _SQ prior-year columns as single-quarter', () => {
    const hkRows: Array<Record<string, unknown>> = [
      {
        REPORT_DATE: '2026-06-30 00:00:00',
        DATE_TYPE_CODE: '002',
        REPORT_TYPE: '2026年中报',
        CURRENCY: 'HKD',
        OPERATE_INCOME: 401243000000,
        OPERATE_INCOME_SQ: 364526000000, // prior year H1 — must NOT be used as single quarter
        GROSS_PROFIT: 229698000000,
        HOLDER_PROFIT: 114115000000,
        PE_TTM: 12.39,
        PB_TTM: 2.4,
        DIVIDEND_RATE: 1.42,
        TOTAL_MARKET_CAP: 3389737992251,
      },
      {
        REPORT_DATE: '2026-03-31 00:00:00',
        DATE_TYPE_CODE: '003',
        REPORT_TYPE: '2026年一季报',
        CURRENCY: 'HKD',
        OPERATE_INCOME: 196458000000,
        GROSS_PROFIT: 112000000000,
        HOLDER_PROFIT: 58093000000,
      },
    ];
    const parsed = parseHkFinancialRows(hkRows);
    assert.equal(parsed.periods.length, 2);
    assert.equal(parsed.periods[1].revenue, 401243000000 - 196458000000);
    assert.equal(parsed.snapshot.pe, 12.39);
    assert.equal(parsed.snapshot.marketCapCurrency, 'HKD');
    assert.equal(parsed.currency, 'CNY', 'statements come converted to yuan');
  });

  it('filters US DATE_TYPE cleanly between 单季报, 累计季报, and 年报', () => {
    const usRows: Array<Record<string, unknown>> = [
      {
        REPORT_DATE: '2026-10-25 00:00:00',
        DATE_TYPE: '单季报',
        REPORT_DATA_TYPE: '2027年 第三季报',
        CURRENCY: '美元',
        OPERATE_INCOME: 115844000000,
        OPERATE_INCOME_YOY: 103.2,
        GROSS_PROFIT: 86676000000,
        GROSS_PROFIT_RATIO: 74.82,
        PARENT_HOLDER_NETPROFIT: 65287000000,
        PARENT_HOLDER_NETPROFIT_YOY: 104.6,
        NET_PROFIT_RATIO: 56.35,
        BASIC_EPS: 2.71,
      },
      {
        REPORT_DATE: '2026-10-25 00:00:00',
        DATE_TYPE: '累计季报',
        REPORT_DATA_TYPE: '2027年 三季报',
        CURRENCY: '美元',
        OPERATE_INCOME: 293681000000,
        PARENT_HOLDER_NETPROFIT: 183297000000,
      },
      {
        REPORT_DATE: '2026-01-25 00:00:00',
        DATE_TYPE: '年报',
        REPORT_DATA_TYPE: '2026年 年报',
        CURRENCY: '美元',
        OPERATE_INCOME: 215938000000,
        PARENT_HOLDER_NETPROFIT: 120067000000,
      },
    ];

    const parsed = parseUsFinancialRows(usRows);
    assert.equal(parsed.currency, 'USD');
    assert.equal(parsed.periods.length, 1);
    assert.equal(parsed.periods[0].label, '2027年 第三季报');
    assert.equal(parsed.periods[0].revenue, 115844000000);
    assert.equal(parsed.cumulativePeriods.length, 1);
    assert.equal(parsed.cumulativePeriods[0].revenue, 293681000000);
    assert.equal(parsed.annualPeriods.length, 1);
    assert.equal(parsed.annualPeriods[0].revenue, 215938000000);
  });

  it('filters IS_TOTAL rows and normalizes segment ratios across CN/HK/US', () => {
    const cnSeg = parseCnSegmentRows([
      { REPORT_DATE: '2026-09-30 00:00:00', REPORT_NAME: '2026三季报', MAINOP_TYPE: '2', ITEM_NAME: '茅台酒', MAIN_BUSINESS_INCOME: 1129e8, MBI_RATIO: 0.8622 },
      { REPORT_DATE: '2026-09-30 00:00:00', REPORT_NAME: '2026三季报', MAINOP_TYPE: '2', ITEM_NAME: '系列酒', MAIN_BUSINESS_INCOME: 179e8, MBI_RATIO: 0.1372 },
      { REPORT_DATE: '2026-09-30 00:00:00', REPORT_NAME: '2026三季报', MAINOP_TYPE: '3', ITEM_NAME: '国内', MAIN_BUSINESS_INCOME: 1292e8, MBI_RATIO: 0.9868 },
      { REPORT_DATE: '2026-09-30 00:00:00', REPORT_NAME: '2026三季报', MAINOP_TYPE: '3', ITEM_NAME: '国外', MAIN_BUSINESS_INCOME: 16e8, MBI_RATIO: 0.0125 },
      { REPORT_DATE: '2026-09-30 00:00:00', REPORT_NAME: '2026三季报', MAINOP_TYPE: '2', ITEM_NAME: '合计', MAIN_BUSINESS_INCOME: 1308e8, MBI_RATIO: 1, IS_TOTAL: '1' },
    ]);
    assert.equal(cnSeg.byProduct.length, 2);
    assert.equal(cnSeg.byRegion.length, 2);
    assert.ok(Math.abs(cnSeg.byProduct.reduce((s, x) => s + x.ratio, 0) - 1) < 1e-6);

    const usSeg = parseUsSegmentRows(
      [
        { REPORT_DATE: '2026-07-26 00:00:00', REPORT_NAME: '2027财年中报', PRODUCT_NAME: '总计', MAIN_BUSINESS_INCOME: 1778e8, MBI_RATIO: 1, IS_TOTAL: '1' },
        { REPORT_DATE: '2026-07-26 00:00:00', REPORT_NAME: '2027财年中报', PRODUCT_NAME: '数据中心产品', MAIN_BUSINESS_INCOME: 1642e8, MBI_RATIO: 0.9237, IS_TOTAL: '0' },
        { REPORT_DATE: '2026-07-26 00:00:00', REPORT_NAME: '2027财年中报', PRODUCT_NAME: '边缘计算', MAIN_BUSINESS_INCOME: 136e8, MBI_RATIO: 0.0763, IS_TOTAL: '0' },
      ],
      [
        { REPORT_DATE: '2026-10-25 00:00:00', REPORT_NAME: '2027财年三季报', REGION_NAME: '总计', MAIN_BUSINESS_INCOME: 2936e8, MBI_RATIO: 1, IS_TOTAL: '1' },
        { REPORT_DATE: '2026-10-25 00:00:00', REPORT_NAME: '2027财年三季报', REGION_NAME: '美国', MAIN_BUSINESS_INCOME: 1967e8, MBI_RATIO: 0.67, IS_TOTAL: '0' },
        { REPORT_DATE: '2026-10-25 00:00:00', REPORT_NAME: '2027财年三季报', REGION_NAME: '其他', MAIN_BUSINESS_INCOME: 969e8, MBI_RATIO: 0.33, IS_TOTAL: '0' },
      ],
    );
    assert.equal(usSeg.byProduct.length, 2);
    assert.equal(usSeg.byRegion.length, 2);
    assert.equal(usSeg.reportName, '2027财年中报');
    assert.equal(usSeg.regionReportName, '2027财年三季报');

    const hkSeg = parseHkSegmentRows(
      [
        { REPORT_DATE: '2026-09-30 00:00:00', REPORT_NAME: '2026财年三季报', PRODUCT_NAME_SIMPLE: '合计', MAIN_BUSINESS_INCOME: 6085e8, MBI_RATIO: 1, IS_TOTAL: '1', CURRENCY: 'CNY' },
        { REPORT_DATE: '2026-09-30 00:00:00', REPORT_NAME: '2026财年三季报', PRODUCT_NAME_SIMPLE: '增值服务', MAIN_BUSINESS_INCOME: 2928e8, MBI_RATIO: 0.4812, IS_TOTAL: '0', CURRENCY: 'CNY' },
        { REPORT_DATE: '2026-09-30 00:00:00', REPORT_NAME: '2026财年三季报', PRODUCT_NAME_SIMPLE: '金融科技及企业服务', MAIN_BUSINESS_INCOME: 1838e8, MBI_RATIO: 0.302, IS_TOTAL: '0', CURRENCY: 'CNY' },
      ],
      [],
    );
    assert.equal(hkSeg.currency, 'CNY');
    assert.equal(hkSeg.segments.byProduct.length, 2);
  });

  it('lays out squarified treemap with non-overlapping bounds and conserved area', () => {
    const rects = squarify(
      [
        { id: 'a', name: 'A', value: 500, ratio: 0.5 },
        { id: 'b', name: 'B', value: 250, ratio: 0.25 },
        { id: 'c', name: 'C', value: 150, ratio: 0.15 },
        { id: 'd', name: 'D', value: 100, ratio: 0.1 },
        { id: 'zero', name: 'Zero', value: 0, ratio: 0 },
      ],
      400,
      200,
    );
    assert.equal(rects.length, 4);
    const totalArea = rects.reduce((s, r) => s + r.w * r.h, 0);
    assert.ok(Math.abs(totalArea - 400 * 200) < 1e-4);

    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      assert.ok(r.x >= -1e-6 && r.y >= -1e-6);
      assert.ok(r.x + r.w <= 400 + 1e-6 && r.y + r.h <= 200 + 1e-6);
      assert.ok(r.w > 0 && r.h > 0);
      for (let j = i + 1; j < rects.length; j++) {
        const o = rects[j];
        const overlapX = Math.max(0, Math.min(r.x + r.w, o.x + o.w) - Math.max(r.x, o.x));
        const overlapY = Math.max(0, Math.min(r.y + r.h, o.y + o.h) - Math.max(r.y, o.y));
        assert.ok(overlapX * overlapY < 1e-4, 'treemap rects must not overlap');
      }
    }

    assert.deepEqual(squarify([], 400, 200), []);
    assert.deepEqual(squarify([{ id: 'a', name: 'A', value: 10, ratio: 1 }], 0, 200), []);
  });

  it('allocates exactly 100 waffle cells and formats money & dividends accurately', () => {
    const cells = allocateWaffleCells([
      { name: '数据中心', value: 923, ratio: 0.923 },
      { name: '边缘计算', value: 77, ratio: 0.077 },
    ]);
    assert.equal(cells.length, 100);
    assert.equal(cells.filter((c) => c.name === '数据中心').length, 92);
    assert.equal(cells.filter((c) => c.name === '边缘计算').length, 8);

    assert.equal(formatMoney(133283652508.95, 'CNY', 'cn'), '¥1332.84亿');
    assert.equal(formatMoney(3744658000000, 'USD', 'intl'), '$3.74T');
    assert.equal(formatMoney(-37500000, 'USD', 'intl'), '-$37.5M');
    assert.equal(formatSignedPercent(12.34, 1), '+12.3%');
    assert.equal(formatCompactPeriodLabel({ reportDate: '2026-10-25', label: '2027年 第三季报', periodType: 'Q' }), '27Q3');

    const nowMs = Date.parse('2026-11-25T12:00:00+08:00');
    const divs: DividendRecord[] = [
      { exDate: '2026-12-02', perShare: 0.25, currency: 'USD', text: '每1股派0.25美元股息' },
      { exDate: '2026-09-10', perShare: 0.25, currency: 'USD', text: '每1股派0.25美元股息' },
      { exDate: '2025-09-11', perShare: 0.01, currency: 'USD', text: '每1股派0.01美元股息' },
    ];
    const agg = aggregateDividendsByYear(divs, nowMs);
    assert.equal(agg.years.length, 2);
    assert.equal(agg.years[1].year, '2026');
    assert.equal(agg.years[1].totalPerShare, 0.5);
    assert.ok(agg.nextExDate);
    assert.equal(agg.nextExDate.within30Days, true);
    assert.equal(agg.nextExDate.daysUntil, 7);

    const cnDivs = parseCnDividendRows(
      [{ EX_DIVIDEND_DATE: '2026-06-26 00:00:00', PRETAX_BONUS_RMB: 280.2423, IMPL_PLAN_PROFILE: '10派280.2423元(含税)', REPORT_DATE: '2025-12-31 00:00:00' }],
      nowMs,
    );
    const cnVal = parseCnValuationRow({ PE_TTM: 22.44, PB_MRQ: 6.8, TOTAL_MARKET_CAP: 18436e8, CLOSE_PRICE: 1474.84 }, cnDivs, nowMs);
    assert.ok(cnVal.dividendYield && cnVal.dividendYield > 1.8 && cnVal.dividendYield < 2.0);
    assert.equal(parseUsValuationRow({ PE_TTM: 16.55, PB: 14.04, DIVIDEND_RATE: 0.34, TOTAL_MARKET_CAP: 3744e9 }).pe, 16.55);
    assert.equal(parseHkDividendRows([{ EX_DIVIDEND_DATE: '2026-05-15', PLAN_EXPLAIN: '每股派港币5.3元', ASSIGN_PERIOD: '2025末期' }], nowMs)[0]?.perShare, 5.3);
    assert.equal(parseUsDividendRows([{ EX_DIVIDEND_DATE: '2026-12-02', PLAN_EXPLAIN: '每1股派0.25美元股息', ASSIGN_PERIOD: '2026季度分配' }], nowMs)[0]?.perShare, 0.25);

    const prof = parseCnProfileRow({ ORG_NAME: '贵州茅台酒股份有限公司', BLGAINIAN: '白酒,HS300_,核心资产', FOUND_DATE: '1999-11-20' }, { id: '1.600519', symbol: '600519', name: '贵州茅台', market: 'CN_A', source: 'eastmoney' });
    assert.deepEqual(prof.concepts, ['白酒', 'HS300', '核心资产']);

    const heatmap = buildGrowthHeatmapData([
      { reportDate: '2025-03-31', label: '2025 Q1', periodType: 'Q', revenueYoY: 10, netProfitYoY: 12, grossMargin: 88 },
      { reportDate: '2026-03-31', label: '2026 Q1', periodType: 'Q', revenueYoY: 6, netProfitYoY: 2, grossMargin: 90 },
    ]);
    assert.equal(heatmap.length, 3);
    assert.equal(heatmap[2].cells[1].value, 2);
  });

  it('persists and expires FundamentalsCache entries on disk', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antitrade-fund-'));
    try {
      const cache = new FundamentalsCache(tmpDir);
      const now = 1_795_000_000_000;
      cache.set({
        secucode: '600519.SH',
        currency: 'CNY',
        profile: { name: '贵州茅台' },
        snapshot: { pe: 22.4 },
        periods: [],
        segments: { reportName: '', byProduct: [], byRegion: [] },
        dividends: [],
        fetchedAt: now,
      });

      const cache2 = new FundamentalsCache(tmpDir);
      assert.equal(cache2.getFresh('600519.SH', 12 * 3600 * 1000, now + 3600 * 1000)?.profile.name, '贵州茅台');
      assert.equal(cache2.getFresh('600519.SH', 12 * 3600 * 1000, now + 13 * 3600 * 1000), null);

      const whole = cache2.getFresh('600519.SH', Infinity, now)!;
      cache2.set({ ...whole, partial: true });
      assert.ok(cache2.getFresh('600519.SH', 12 * 3600 * 1000, now + 20 * 60 * 1000));
      assert.equal(cache2.getFresh('600519.SH', 12 * 3600 * 1000, now + 40 * 60 * 1000), null);
      assert.equal(cache2.getStale('600519.SH')?.profile.name, '贵州茅台');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
