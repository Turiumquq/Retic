import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCnEarningsForecast,
  parseCnAppointRows,
  parseCnPredictRows,
  parseCnProfitForecast,
  parseNasdaqEarningsForecast,
} from '../electron/data/fundamentals.js';
import {
  buildSmoothLinePath,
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
