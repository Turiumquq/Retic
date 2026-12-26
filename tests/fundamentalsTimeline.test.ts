import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildTimeline, isForecastEpsComparable } from '../src/shared/fundamentalsTimeline.js';
import { smoothPath, waffleCells } from '../src/shared/fundamentalsUtils.js';
import type { CompanyFundamentals, FinancialPeriod } from '../src/shared/types.js';

const quarter = (reportDate: string, label: string, rest: Partial<FinancialPeriod>): FinancialPeriod => ({
  reportDate,
  label,
  periodType: 'Q',
  ...rest,
});

function company(overrides: Partial<CompanyFundamentals> = {}): CompanyFundamentals {
  return {
    secucode: 'TEST.O',
    currency: 'USD',
    profile: { name: 'Test' },
    snapshot: {},
    periods: [
      quarter('2025-09-30', '2025 Q3', { revenue: 80, netProfit: -10, netMargin: -12.5, eps: 1 }),
      quarter('2025-12-31', '2025 Q4', { revenue: 100, netProfit: 20, netMargin: 20, eps: 2 }),
      quarter('2026-03-31', '2026 Q1', { revenue: 100, netProfit: 25, netMargin: 25, eps: 2.2 }),
      quarter('2026-06-30', '2026 Q2', { revenue: 110, netProfit: 30, netMargin: 27.3, eps: 2.5 }),
      quarter('2026-09-30', '2026 Q3', { revenue: 120, netProfit: 36, netMargin: 30, eps: 3 }),
    ],
    annualPeriods: [
      { reportDate: '2024-12-31', label: '2024年报', periodType: 'FY', revenue: 300, eps: 5 },
      { reportDate: '2025-12-31', label: '2025年报', periodType: 'FY', revenue: 360, eps: 6 },
    ],
    segments: { reportName: '', byProduct: [], byRegion: [] },
    dividends: [
      { exDate: '2026-09-10', perShare: 0.25, currency: 'USD', text: '' },
      { exDate: '2026-08-10', perShare: 5, currency: 'HKD', text: '' },
      { exDate: '2026-06-04', perShare: 0.2, currency: 'USD', text: '' },
    ],
    fetchedAt: 0,
    ...overrides,
  };
}

const forecastOf = (lastEps: number, nextEps: number): CompanyFundamentals['forecast'] => ({
  isApproaching: false,
  provider: 'stockanalysis',
  quarterly: [
    { label: '26/12E', fiscalEnd: '2026-12-31', granularity: 'Q', sourceTag: '一致预期', revenue: 150, netProfit: 45, eps: nextEps },
    { label: '27/03E', fiscalEnd: '2027-03-31', granularity: 'Q', sourceTag: '一致预期', eps: 4 },
  ],
  annual: [
    { label: 'FY26E', fiscalEnd: '2026-12-31', granularity: 'FY', sourceTag: '一致预期', revenue: 480 },
    { label: 'FY27E', fiscalEnd: '2027-12-31', granularity: 'FY', sourceTag: '一致预期', revenue: 600 },
  ],
  outlook: {
    currency: 'USD',
    adjustedEps: true,
    periods: [
      { label: '26Q3', reportDate: '2026-09-30', forecast: false, eps: lastEps },
      { label: '26Q4', reportDate: '2026-12-31', forecast: true, eps: 3.29 },
    ],
  },
});

describe('fundamentals timeline', () => {
  it('compares each quarter with the year before and with the quarter before', () => {
    const last = buildTimeline(company(), 'single').at(-1)!;
    assert.equal(last.label, '26Q3');
    assert.equal(last.changes.yearAgo.revenue?.text, '+50.0%');
    assert.equal(last.changes.previous.revenue?.text, '+9.1%');
    assert.deepEqual(last.changes.yearAgo.netProfit, { text: '扭亏', up: true });
    // Quarters of one year must not be mistaken for each other.
    assert.equal(last.changes.yearAgo.netMargin?.text, '+42.5pt');
    assert.equal(last.changes.previous.netMargin?.text, '+2.7pt');
  });

  it('puts dividends of the statement currency in the period they went ex', () => {
    const timeline = buildTimeline(company(), 'single');
    assert.deepEqual(
      timeline.map((p) => p.values.dividend),
      [undefined, undefined, undefined, 0.2, 0.25],
    );
    assert.equal(timeline.at(-1)!.changes.previous.dividend, undefined);
  });

  it('names forecasts after the company’s own quarters and derives the net margin', () => {
    const timeline = buildTimeline(company({ forecast: forecastOf(3.05, 3.3) }), 'single');
    const [q4, q1] = timeline.filter((p) => p.forecast);
    assert.equal(q4.label, '26Q4');
    assert.equal(q4.values.netMargin, 30);
    assert.equal(q4.changes.yearAgo.revenue?.text, '+50.0%');
    assert.equal(q4.changes.previous.revenue?.text, '+25.0%');
    assert.equal(q4.values.eps, 3.3);
    assert.equal(q1.label, '27Q1');
  });

  it('leaves out a forecast EPS that is measured differently from the reported one', () => {
    const data = company({ forecast: forecastOf(0.3, 0.33) });
    assert.equal(isForecastEpsComparable(data), false);
    const forecasts = buildTimeline(data, 'single').filter((p) => p.forecast);
    assert.deepEqual(forecasts.map((p) => [p.label, p.values.eps]), [['26Q4', undefined]]);
  });

  it('compares a forecast year with the forecast before it', () => {
    const years = buildTimeline(company({ forecast: forecastOf(3, 3.3) }), 'annual');
    assert.deepEqual(
      years.map((p) => [p.label, p.changes.yearAgo.revenue?.text]),
      [
        ['2024', undefined],
        ['2025', '+20.0%'],
        ['2026', '+33.3%'],
        ['2027', '+25.0%'],
      ],
    );
  });

  it('stops the EPS history where the feed no longer adjusts it for a split', () => {
    const year = (n: number, netProfit: number, eps: number): FinancialPeriod => ({
      reportDate: `${n}-01-31`,
      label: `${n}年 年报`,
      periodType: 'FY',
      netProfit,
      eps,
    });
    const annualPeriods = [year(2021, 4.33e9, 1.76), year(2022, 9.75e9, 3.91), year(2023, 4.37e9, 0.18), year(2024, 29.76e9, 1.21)];
    const years = buildTimeline(company({ annualPeriods }), 'annual');
    assert.deepEqual(
      years.map((p) => [p.label, p.values.eps, p.changes.yearAgo.eps?.text]),
      [
        ['2021', undefined, undefined],
        ['2022', undefined, undefined],
        ['2023', 0.18, undefined],
        ['2024', 1.21, '+572.2%'],
      ],
    );
  });

  it('has nothing to show without statements', () => {
    assert.deepEqual(buildTimeline(company({ periods: [], annualPeriods: undefined }), 'annual'), []);
  });
});

describe('chart helpers', () => {
  it('draws a curve through every point that never swings past them', () => {
    const path = smoothPath([{ x: 0, y: 10 }, { x: 1, y: 40 }, { x: 2, y: 40 }, { x: 3, y: 5 }]);
    const ys = [...path.matchAll(/[\d.]+ ([\d.]+)/g)].map((m) => Number(m[1]));
    assert.equal(ys.length, 10);
    assert.ok(ys.every((y) => y >= 5 && y <= 40));
    assert.equal(smoothPath([{ x: 1, y: 2 }]), 'M 1.00 2.00');
    assert.equal(smoothPath([]), '');
  });

  it('always fills a hundred squares', () => {
    const cells = waffleCells([0.926, 0.074]);
    assert.equal(cells.length, 100);
    assert.equal(cells.filter((c) => c === 1).length, 7);
    assert.equal(waffleCells([1, 1, 1]).length, 100);
    assert.deepEqual(waffleCells([]), []);
    assert.deepEqual(waffleCells([0]), []);
  });
});
