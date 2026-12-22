import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCnEarningsForecast,
  buildCnOutlook,
  buildEpsOutlook,
  parseCnAnalysts,
  parseCnAppointRows,
  parseCnPredictRows,
  parseCnProfitForecast,
  parseHkAnalysts,
  parseNasdaqAnalysts,
  parseNasdaqEarningsForecast,
  parseStockAnalysisOutlook,
  parseUsFinancialRows,
  withOutlook,
} from '../electron/data/fundamentals.js';
import {
  buildSmoothLinePath,
  currencySymbol,
  describeYoY,
  estimateNextReport,
  fiscalQuarterLabel,
  yearAgoPeriod,
  niceTightAxis,
} from '../src/shared/fundamentalsUtils.js';
import type { FinancialPeriod } from '../src/shared/types.js';

describe('Earnings Forecast Parsers & Tight Axis', () => {
  it('parses Eastmoney CN institutional consensus & derives Q4E from Q3 YTD', () => {
    const cumulative: FinancialPeriod[] = [
      {
        reportDate: '2026-09-30',
        label: '2026 三季报',
        periodType: 'YTD',
        revenue: 130_000_000_000,
        netProfit: 60_000_000_000,
        eps: 48.0,
      },
    ];
    const parsed = parseCnProfitForecast(
      {
        pjtj: [{ COMPRE_RATING: '买入', RATING_ORG_NUM: 33 }],
        yctj_chart: [
          {
            YEAR: 2025,
            YEAR_MARK: 'A',
            EPS: 65.85,
            PARENT_NETPROFIT: 82_320_000_000,
            TOTAL_OPERATE_INCOME: 172_054_000_000,
          },
          {
            YEAR: 2026,
            YEAR_MARK: 'E',
            EPS: 66.85,
            PARENT_NETPROFIT: 83_581_000_000,
            PARENT_NETPROFIT_RATIO: 1.53,
            TOTAL_OPERATE_INCOME: 175_720_000_000,
            TOTAL_OPERATE_INCOME_RATIO: 2.13,
          },
          {
            YEAR: 2027,
            YEAR_MARK: 'E',
            EPS: 70.81,
            PARENT_NETPROFIT: 88_544_000_000,
            TOTAL_OPERATE_INCOME: 184_598_000_000,
          },
        ],
      },
      cumulative,
      '2026-09-30',
    );

    assert.equal(parsed.ratingText, '买入');
    assert.equal(parsed.ratingCount, 33);
    assert.equal(parsed.annual.length, 2);
    assert.equal(parsed.annual[0].label, '2026E');
    assert.equal(parsed.annual[1].label, '2027E');
    assert.equal(parsed.quarterly.length, 1);
    assert.equal(parsed.quarterly[0].label, '26Q4E');
    assert.equal(parsed.quarterly[0].sourceTag, '一致预期推算');
    assert.equal(parsed.quarterly[0].revenue, 45_720_000_000);
    assert.equal(parsed.quarterly[0].netProfit, 23_581_000_000);
    assert.ok(Math.abs((parsed.quarterly[0].eps ?? 0) - 18.85) < 1e-6);
  });

  it('parses CN official pre-announcements newer than latestActualDate and skips older ones', () => {
    const olderOnly = parseCnPredictRows(
      [
        {
          REPORT_DATE: '2024-12-31 00:00:00',
          PREDICT_FINANCE: '营业收入',
          PREDICT_AMT_LOWER: 173_800_000_000,
          PREDICT_AMT_UPPER: 173_800_000_000,
          ADD_AMP_LOWER: 15.44,
          ADD_AMP_UPPER: 15.44,
          PREDICT_TYPE: '略增',
        },
      ],
      '2026-09-30',
    );
    assert.equal(olderOnly, null);

    const active = parseCnPredictRows(
      [
        {
          REPORT_DATE: '2026-12-31 00:00:00',
          PREDICT_FINANCE: '归属于上市公司股东的净利润',
          PREDICT_AMT_LOWER: 84_000_000_000,
          PREDICT_AMT_UPPER: 86_000_000_000,
          ADD_AMP_LOWER: 10,
          ADD_AMP_UPPER: 14,
          PREDICT_TYPE: '预增',
        },
        {
          REPORT_DATE: '2026-12-31 00:00:00',
          PREDICT_FINANCE: '扣除非经常性损益后的净利润',
          PREDICT_AMT_LOWER: 80_000_000_000,
          PREDICT_AMT_UPPER: 82_000_000_000,
        },
      ],
      '2026-09-30',
    );
    assert.ok(active);
    assert.equal(active.label, '2026E');
    assert.equal(active.sourceTag, '业绩预告');
    assert.equal(active.predictType, '预增');
    assert.equal(active.netProfit, 85_000_000_000);
    assert.equal(active.netProfitLow, 84_000_000_000);
    assert.equal(active.netProfitHigh, 86_000_000_000);
    assert.equal(active.netProfitYoY, 12);
  });

  it('parses CN upcoming report appointment date and approaching status', () => {
    const nowMs = Date.parse('2026-11-26T08:00:00Z');
    const appoint = parseCnAppointRows(
      [
        {
          REPORT_TYPE_NAME: '2026年 三季报',
          APPOINT_PUBLISH_DATE: '2026-10-31 00:00:00',
          IS_PUBLISH: '1',
        },
        {
          REPORT_TYPE_NAME: '2026年 年报',
          FIRST_APPOINT_DATE: '2026-12-16 00:00:00',
          IS_PUBLISH: '0',
        },
      ],
      nowMs,
    );
    assert.equal(appoint.nextReportDate, '2026-12-16');
    assert.equal(appoint.nextReportName, '2026年 年报');
    assert.equal(appoint.daysUntilReport, 20);

    const combined = buildCnEarningsForecast({
      appointRows: [
        {
          REPORT_TYPE_NAME: '2026年 年报',
          FIRST_APPOINT_DATE: '2026-12-16 00:00:00',
          IS_PUBLISH: '0',
        },
      ],
      predictRows: [],
      profitPayload: null,
      cumulativePeriods: [],
      nowMs,
    });
    assert.ok(combined);
    assert.equal(combined.isApproaching, true);
  });

  it('parses Nasdaq US consensus EPS forecasts and upcoming earnings announcement dates', () => {
    const nowMs = Date.parse('2026-11-26T08:00:00Z');
    const parsed = parseNasdaqEarningsForecast(
      {
        data: {
          quarterlyForecast: {
            rows: [
              {
                fiscalEnd: 'Oct 2026',
                consensusEPSForecast: 2.47,
                highEPSForecast: 2.6,
                lowEPSForecast: 2.3,
                noOfEstimates: 12,
                up: 5,
                down: 1,
              },
              {
                fiscalEnd: 'Jan 2027',
                consensusEPSForecast: 2.87,
                highEPSForecast: 3.11,
                lowEPSForecast: 2.59,
                noOfEstimates: 15,
                up: 9,
                down: 3,
              },
            ],
          },
          yearlyForecast: {
            rows: [
              {
                fiscalEnd: 'Jan 2027',
                consensusEPSForecast: 9.45,
                highEPSForecast: 10.5,
                lowEPSForecast: 8.34,
                noOfEstimates: 13,
                up: 3,
                down: 2,
              },
            ],
          },
        },
      },
      {
        data: {
          announcement: 'Earnings announcement* for CRM: Dec 02, 2026',
        },
      },
      '2026-10-25',
      nowMs,
    );

    assert.ok(parsed);
    assert.equal(parsed.provider, 'nasdaq');
    assert.equal(parsed.nextReportDate, '2026-12-02');
    assert.equal(parsed.daysUntilReport, 6);
    assert.equal(parsed.isApproaching, true);
    assert.equal(parsed.quarterly.length, 1);
    assert.equal(parsed.quarterly[0].label, '27/01E');
    assert.equal(parsed.quarterly[0].eps, 2.87);
    assert.equal(parsed.quarterly[0].epsLow, 2.59);
    assert.equal(parsed.quarterly[0].epsHigh, 3.11);
    assert.equal(parsed.quarterly[0].analystCount, 15);
    assert.equal(parsed.annual.length, 1);
    assert.equal(parsed.annual[0].label, 'FY27/01E');
  });

  it('computes tight data-hugging bounds for high-baseline percentages', () => {
    const tight = niceTightAxis(72.4, 75.8, 4);
    assert.ok(tight.lo >= 68 && tight.lo <= 72.4);
    assert.ok(tight.hi >= 75.8 && tight.hi <= 78);
    assert.ok(tight.ticks.length >= 2);
  });

  it('builds monotone cubic spline SVG paths without NaN or overshoot', () => {
    assert.equal(buildSmoothLinePath([]), '');
    assert.equal(buildSmoothLinePath([{ x: 10, y: 20 }]), 'M 10.0 20.0');
    assert.equal(
      buildSmoothLinePath([
        { x: 0, y: 100 },
        { x: 50, y: 40 },
      ]),
      'M 0.0 100.0 L 50.0 40.0',
    );

    const curve = buildSmoothLinePath([
      { x: 0, y: 100 },
      { x: 40, y: 20 },
      { x: 80, y: 20 },
      { x: 120, y: 60 },
    ]);
    assert.ok(curve.startsWith('M 0.0 100.0 C '));
    assert.ok(!curve.includes('NaN'));
    // Flat plateau between (40,20) and (80,20) must remain flat at y=20 (no overshoot <20)
    const segs = curve.split(' C ').slice(1);
    assert.equal(segs.length, 3);
    assert.match(segs[1], /^[\d.]+ 20\.0, [\d.]+ 20\.0, 80\.0 20\.0$/);
  });
});

describe('Analysts and period helpers', () => {
  it('reads price targets and ratings from Nasdaq and Eastmoney', () => {
    const overview = { lowPriceTarget: 130, highPriceTarget: 350, priceTarget: 217.36, buy: 34, sell: 1, hold: 9 };
    assert.deepEqual(parseNasdaqAnalysts({ data: { consensusOverview: overview } }), {
      buy: 34, hold: 9, sell: 1, targetMean: 217.36,
    });
    assert.equal(parseNasdaqAnalysts({ data: { consensusOverview: null } }), undefined);
    assert.deepEqual(
      parseCnAnalysts({ pjtj: [{ RATING_BUY_NUM: 4, RATING_ADD_NUM: 2, RATING_NEUTRAL_NUM: 1, RATING_SALE_NUM: null }] }),
      { buy: 6, hold: 1, sell: 0 },
    );
    assert.equal(parseCnAnalysts({ pjtj: [{ RATING_BUY_NUM: null }] }), undefined);
  });

  it('keeps the latest HK rating per institution from the past half year', () => {
    const now = Date.parse('2026-12-22T00:00:00Z');
    const row = (org: string, date: string, rating: string, target: string | null) => ({
      ORG_CODE: org, PUBLISH_DATE: `${date} 00:00:00`, RATING_NAME: rating, TARGET_PRICE: target,
    });
    assert.deepEqual(
      parseHkAnalysts(
        [
          row('A', '2026-08-23', '买入', '51.0'),
          row('A', '2026-11-30', '买入', '44.0'),
          row('B', '2026-08-21', '中性', '31.0'),
          row('C', '2026-09-17', 'Underperform', null),
          row('D', '2026-05-12', '买入(Buy)', '99.0'),
          row('E', '2026-09-17', '', '80.0'),
        ],
        now,
      ),
      { buy: 1, hold: 1, sell: 1, targetMean: 37.5 },
    );
    assert.equal(parseHkAnalysts([], now), undefined);
  });

  const quarter = (reportDate: string, label: string, noticeDate?: string): FinancialPeriod => ({
    reportDate, label, noticeDate, periodType: 'Q',
  });
  // NVIDIA: the fiscal year runs ahead of the calendar and quarter ends drift.
  const nvda = [
    quarter('2025-10-26', '2026年 第三季报', '2026-12-09'),
    quarter('2026-01-25', '2026年 第四季报', '2026-02-25'),
    quarter('2026-04-26', '2027年 一季报', '2026-05-20'),
    quarter('2026-07-26', '2027年 第二季报', '2026-08-26'),
    quarter('2026-10-25', '2027年 第三季报', '2026-12-09'),
  ];

  it('names quarters after the fiscal year, reported or not', () => {
    assert.equal(fiscalQuarterLabel('2026-10-31', nvda), '27Q3');
    assert.equal(fiscalQuarterLabel('2027-01-31', nvda), '27Q4');
    assert.equal(fiscalQuarterLabel('2027-04-30', nvda), '28Q1');
    assert.equal(fiscalQuarterLabel('2027-04-30', []), '27/04');
    assert.equal(yearAgoPeriod(nvda, nvda[4]), nvda[0]);
    assert.equal(yearAgoPeriod(nvda, nvda[1]), undefined);
  });

  it('estimates the next report from the one a year earlier', () => {
    const at = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
    assert.equal(estimateNextReport(nvda, at('2026-12-22')), '约 2 月下旬');
    assert.equal(estimateNextReport(nvda, at('2027-03-10')), undefined, 'late: no guess in the past');
    assert.equal(estimateNextReport(nvda.slice(1), at('2026-12-22')), undefined);
    assert.equal(estimateNextReport([], at('2026-12-22')), undefined);
  });

  it('puts losses in words instead of a misleading percentage', () => {
    assert.deepEqual(describeYoY(110, 100), { text: '+10.0%', up: true });
    assert.deepEqual(describeYoY(90, 100), { text: '−10.0%', up: false });
    assert.deepEqual(describeYoY(-37.5, -119.4), { text: '亏损收窄 68.6%', up: true });
    assert.deepEqual(describeYoY(-20, -10), { text: '亏损扩大 100.0%', up: false });
    assert.deepEqual(describeYoY(5, -10), { text: '扭亏', up: true });
    assert.deepEqual(describeYoY(-5, 10), { text: '转亏', up: false });
    assert.equal(describeYoY(5, undefined), undefined);
  });
});

describe('Earnings outlook', () => {
  /** The site's flat format: objects hold indexes into one array. */
  const flatten = (root: unknown): unknown[] => {
    const flat: unknown[] = [];
    const add = (v: unknown): number => {
      const at = flat.push(null) - 1;
      flat[at] = Array.isArray(v)
        ? v.map(add)
        : v && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, add(x)]))
          : v;
      return at;
    };
    add(root);
    return flat;
  };
  const page = (financial: string, quarterly: Record<string, unknown>, stats: unknown = {}) => ({
    nodes: [
      null,
      { data: flatten({ info: { curr: { financial } } }) },
      { data: flatten({ estimates: { stats: { quarterly: stats }, table: { quarterly } } }) },
    ],
  });
  const table = {
    dates: ['2025-07-27', '2025-10-26', '2026-01-25', '2026-04-26', '2026-07-26', '2026-10-25', '2027-01-31', '2027-04-30', '2027-07-31'],
    fiscalYear: ['2026', '2026', '2026', '2027', '2027', '2027', '2027', '2028', '2028'],
    fiscalQuarter: ['Q2', 'Q3', 'Q4', 'Q1', 'Q2', 'Q3', 'Q4', 'Q1', 'Q2'],
    lastDate: 5,
    revenue: [40, 57, 68, 81, 96, 115, 130, 147, '[PRO]'],
    netIncome: [20, 31, 42, 58, 59, 65, 68, 79, '[PRO]'],
    adjustedEps: [null, null, null, null, 2.22, 2.68, 2.87, 3.3, '[PRO]'],
  };
  const stats = { epsThis: { last: 1.62, this: 2.87 }, epsNext: { last: 1.87, this: 3.3 } };
  const actual = (revenue: number, netProfit: number): FinancialPeriod[] => [
    { reportDate: '2026-10-25', label: '2027年 第三季报', periodType: 'Q', revenue, netProfit },
  ];

  it('keeps five reported and the open forecast quarters, and drops subscriber figures', () => {
    const outlook = parseStockAnalysisOutlook(page('USD', table, stats));
    assert.deepEqual(
      outlook?.periods.map((p) => `${p.label}${p.forecast ? 'E' : ''}`),
      ['26Q3', '26Q4', '27Q1', '27Q2', '27Q3', '27Q4E', '28Q1E'],
    );
    assert.deepEqual(outlook?.periods.map((p) => p.eps), [undefined, 1.62, 1.87, 2.22, 2.68, 2.87, 3.3]);
    assert.equal(outlook?.periods[5].revenue, 130);
    assert.equal(outlook?.currency, 'USD');
  });

  it('drops a forecast for a quarter the company has since reported', () => {
    const outlook = parseStockAnalysisOutlook(page('USD', table, stats), '2027-01-31');
    assert.deepEqual(outlook?.periods.filter((p) => p.forecast).map((p) => p.label), ['28Q1']);
  });

  it('takes the year-ago quarters from the summary when the table stops short of them', () => {
    const outlook = parseStockAnalysisOutlook(
      page(
        'USD',
        {
          dates: ['2026-06-30', '2026-09-30', '2026-12-31', '2027-03-31'],
          fiscalYear: ['2026', '2026', '2026', '2027'],
          fiscalQuarter: ['Q2', 'Q3', 'Q4', 'Q1'],
          lastDate: 1,
          revenue: [57, 50, 51, 54],
          netIncome: [20, 15, 15, 16],
          adjustedEps: [6.1, 5.7, 5.8, 6.3],
        },
        {
          revenueThis: { last: 46 },
          epsThis: { last: 4.6 },
          revenueNext: { last: 49 },
          epsNext: { last: null },
        },
      ),
    );
    assert.deepEqual(
      outlook?.periods.map((p) => [p.label, p.reportDate, p.revenue, p.eps]),
      [
        ['25Q4', '2025-12-31', 46, 4.6],
        ['26Q1', '2026-03-31', 49, undefined],
        ['26Q2', '2026-06-30', 57, 6.1],
        ['26Q3', '2026-09-30', 50, 5.7],
        ['26Q4', '2026-12-31', 51, 5.8],
        ['27Q1', '2027-03-31', 54, 6.3],
      ],
    );
  });

  it('returns nothing for pages without estimates or with a broken layout', () => {
    assert.equal(parseStockAnalysisOutlook(null), undefined);
    assert.equal(parseStockAnalysisOutlook({ nodes: [{ data: flatten({ info: {} }) }] }), undefined);
    assert.equal(parseStockAnalysisOutlook({ nodes: [{ data: [{ estimates: 1 }, { table: 1 }] }] }), undefined);
  });

  it('adds revenue and profit to the quarterly forecasts when both sources agree', () => {
    const nasdaq = {
      isApproaching: false,
      annual: [],
      provider: 'nasdaq' as const,
      quarterly: [{ label: '27/01E', fiscalEnd: '2027-01-31', granularity: 'Q' as const, sourceTag: '一致预期', eps: 2.9 }],
    };
    const outlook = parseStockAnalysisOutlook(page('USD', table, stats));
    const merged = withOutlook(nasdaq, outlook, actual(115, 65));
    assert.deepEqual(merged?.quarterly.map((q) => [q.label, q.revenue, q.netProfit, q.eps]), [
      ['27/01E', 130, 68, 2.9],
      ['28Q1E', 147, 79, undefined],
    ]);
    assert.equal(merged?.quarterly[0].revenueYoY?.toFixed(1), '91.2');
    assert.equal(merged?.provider, 'nasdaq');
    assert.equal(nasdaq.quarterly.length, 1, 'input untouched');
  });

  it('leaves out figures the two sources define differently, but keeps the outlook', () => {
    const outlook = parseStockAnalysisOutlook(page('USD', table, stats));
    const merged = withOutlook(undefined, outlook, actual(700, 65));
    assert.deepEqual(merged?.quarterly.map((q) => [q.revenue, q.netProfit]), [[undefined, 68], [undefined, 79]]);
    assert.equal(merged?.outlook, outlook);
    assert.deepEqual(withOutlook(undefined, outlook, [])?.quarterly, []);
    assert.equal(withOutlook(undefined, undefined, []), undefined);
  });

  it('falls back to Nasdaq EPS, and builds the A-share outlook by year', () => {
    const eps = buildEpsOutlook(
      {
        isApproaching: false,
        annual: [],
        provider: 'nasdaq',
        quarterly: [{ label: '27/01E', fiscalEnd: '2027-01-31', granularity: 'Q', sourceTag: '', eps: 2.87 }],
      },
      [],
    );
    assert.deepEqual(eps?.periods, [{ label: '27/01', reportDate: '2027-01-31', forecast: true, eps: 2.87 }]);
    assert.equal(buildEpsOutlook(undefined, []), undefined);

    const cn = buildCnOutlook(
      [{ reportDate: '2025-12-31', label: '2025年报', periodType: 'FY', revenue: 172, netProfit: 82, eps: 65.7 }],
      [{ label: '2026E', fiscalEnd: '2026-12-31', granularity: 'FY', sourceTag: '', predictType: '预增', revenue: 176, netProfit: 84, eps: 66.9 }],
    );
    assert.deepEqual(cn?.periods.map((p) => [p.label, p.forecast, p.guidance, p.revenue]), [
      ['2025', false, undefined, 172],
      ['2026', true, '预增', 176],
    ]);
    assert.equal(buildCnOutlook([], []), undefined);
  });

  it('reads the reporting currency from the code of the latest report', () => {
    const parsed = parseUsFinancialRows([
      { REPORT_DATE: '2026-09-30 00:00:00', CURRENCY: '新台币', CURRENCY_ABBR: 'TWD', OPERATE_INCOME: 1 },
      { REPORT_DATE: '2016-09-30 00:00:00', CURRENCY: '卢布', CURRENCY_ABBR: 'RUB', OPERATE_INCOME: 1 },
    ]);
    assert.equal(parsed.currency, 'TWD');
    assert.equal(currencySymbol('TWD'), 'NT$');
    assert.equal(currencySymbol('KRW'), 'KRW ');
  });
});
