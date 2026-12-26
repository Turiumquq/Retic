import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEarningsEvents,
  parseSecReports,
  normalizeReportLabel,
} from '../electron/data/corporateEvents.js';
import {
  adjustDividendsForSplits,
  adjustEpsForSplits,
  describeSplit,
  detectSplitsFromCloses,
  parseCnBonusRows,
} from '../electron/data/splits.js';

test('detects splits and reverse splits from the adjustment factor, ignoring dividends', () => {
  const raw = [
    { date: '2020-08-27', close: 500 },
    { date: '2020-08-28', close: 499 },
    { date: '2020-08-31', close: 129 },
    { date: '2020-09-01', close: 134 },
    { date: '2021-01-04', close: 10 },
  ];
  // factor 2 → dividend-ish 2.01 → split ×4 → steady → reverse 1/10
  const adj = [
    { date: '2020-08-27', close: 1000 },
    { date: '2020-08-28', close: 1003 },
    { date: '2020-08-31', close: 1037 },
    { date: '2020-09-01', close: 1077 },
    { date: '2021-01-04', close: 8.04 },
  ];
  const s = detectSplitsFromCloses(raw, adj);
  assert.equal(s.length, 2);
  assert.equal(s[0].date, '2020-08-31');
  assert.equal(s[0].kind, 'split');
  assert.equal(s[0].text, '1 股拆为 4 股');
  assert.equal(s[1].kind, 'reverse');
  assert.equal(s[1].text, '10 股合为 1 股');
});

test('detects splits identically from raw vs qfq closes (Tencent US fallback)', () => {
  const raw = [
    { date: '2024-06-06', close: 1210 },
    { date: '2024-06-07', close: 1208.88 },
    { date: '2024-06-10', close: 121.79 },
    { date: '2024-06-11', close: 120.91 },
  ];
  const qfq = [
    { date: '2024-06-06', close: 120.43 },
    { date: '2024-06-07', close: 120.32 },
    { date: '2024-06-10', close: 121.22 },
    { date: '2024-06-11', close: 120.34 },
  ];
  const s = detectSplitsFromCloses(raw, qfq);
  assert.equal(s.length, 1);
  assert.equal(s[0].date, '2024-06-10');
  assert.equal(s[0].kind, 'split');
  assert.equal(s[0].text, '1 股拆为 10 股');
});

test('EPS is counted in the shares after a split, whichever quarters the feed has restated', () => {
  const split = { date: '2026-11-20', kind: 'split' as const, ratio: 8, text: '1 股拆为 8 股' };
  const quarter = (reportDate: string, netProfit: number, eps: number, noticeDate?: string) => ({
    reportDate, label: reportDate, periodType: 'Q' as const, netProfit, eps, noticeDate,
  });
  const before = [
    quarter('2026-01-02', 803e6, 5.46),
    quarter('2026-07-03', 6903e6, 46.96),
    quarter('2026-10-02', 8101e6, 55.49, '2026-10-29'),
  ];
  const rounded = (list: Array<{ eps?: number }>) => list.map((p) => Number(p.eps?.toFixed(2)));
  assert.deepEqual(rounded(adjustEpsForSplits(before, [split])), [0.68, 5.87, 6.94]);
  // The next report is in new shares, and so is the quarter a year earlier that it repeats.
  const after = [quarter('2026-01-02', 803e6, 0.68), ...before.slice(1), quarter('2027-01-01', 8700e6, 7.45, '2027-01-28')];
  assert.deepEqual(rounded(adjustEpsForSplits(after, [split])), [0.68, 5.87, 6.94, 7.45]);
  // 港股 rows carry no date: the shares in issue tell.
  const undated = [quarter('2026-10-02', 8101e6, 55.49)];
  assert.deepEqual(rounded(adjustEpsForSplits(undated, [split], 1138e6)), [6.94]);
  assert.equal(adjustEpsForSplits(before, []), before);
});

test('dividends before a split are counted in the shares after it', () => {
  const dividend = (exDate: string, perShare: number) => ({ exDate, perShare, currency: 'USD', text: '' });
  const splits = [{ date: '2024-06-10', kind: 'split' as const, ratio: 10, text: '' }];
  const out = adjustDividendsForSplits([dividend('2024-06-11', 0.01), dividend('2024-03-05', 0.04)], splits);
  assert.deepEqual(out.map((d) => d.perShare), [0.01, 0.004]);
});

test('split ratios simplify to small fractions', () => {
  assert.equal(describeSplit(1.5).text, '2 股拆为 3 股');
  assert.equal(describeSplit(10.02).text, '1 股拆为 10 股');
  assert.equal(describeSplit(1 / 8).text, '8 股合为 1 股');
});

test('A-share bonus rows keep only 送转', () => {
  const s = parseCnBonusRows([
    { EX_DIVIDEND_DATE: '2023-04-26 00:00:00', BONUS_IT_RATIO: 8, IMPL_PLAN_PROFILE: '10转8.00派25.20元' },
    { EX_DIVIDEND_DATE: '2024-04-30 00:00:00', BONUS_IT_RATIO: null, IMPL_PLAN_PROFILE: '10派20.11元' },
  ]);
  assert.deepEqual(s, [{ date: '2023-04-26', kind: 'bonus', ratio: 1.8, text: '10转8.00派25.20元' }]);
});

test('earnings events use disclosure dates, not the later filing that restated them', () => {
  const ev = buildEarningsEvents(
    {
      periods: [
        { reportDate: '2026-06-27', label: 'Q3', periodType: 'Q', noticeDate: '2026-07-31', revenue: 1 },
        { reportDate: '2026-09-26', label: 'Q4', periodType: 'Q', noticeDate: '2026-11-03' },
        { reportDate: '2026-03-28', label: 'Q2', periodType: 'Q' },
        { reportDate: '2025-09-27', label: 'old Q4', periodType: 'Q', noticeDate: '2026-11-03' },
      ],
      cumulativePeriods: [],
      annualPeriods: [{ reportDate: '2026-09-26', label: 'FY', periodType: 'FY', noticeDate: '2026-11-03' }],
    },
    'US',
  );
  assert.deepEqual(
    ev.map((e) => [e.date, e.label]),
    [
      ['2026-07-31', 'Q3'],
      ['2026-11-03', 'Q4'],
    ],
  );
});

test('SEC 8-K item 2.02 dates map to the period they report', () => {
  const sec = parseSecReports({
    filings: {
      recent: {
        form: ['8-K', '10-Q', '8-K', '8-K'],
        items: ['2.02,9.01', '', '5.02', '2.02'],
        filingDate: ['2026-11-17', '2026-11-20', '2026-10-01', '2026-08-26'],
      },
    },
  });
  assert.deepEqual(sec, { releases: ['2026-08-26', '2026-11-17'], sixKs: [] });
  const ev = buildEarningsEvents(
    {
      periods: [
        { reportDate: '2026-07-26', label: 'Q2', periodType: 'Q', noticeDate: '2027-08-01' },
        { reportDate: '2026-10-25', label: 'Q3', periodType: 'Q' },
      ],
      cumulativePeriods: [],
      annualPeriods: [],
    },
    'US',
    sec,
  );
  assert.deepEqual(ev.map((e) => [e.date, e.label]), [
    ['2026-08-26', 'Q2'],
    ['2026-11-17', 'Q3'],
  ]);
});

test('a late date is never put on the quarter before the one it reports', () => {
  const quarter = (reportDate: string, noticeDate?: string) => ({ reportDate, label: reportDate, periodType: 'Q' as const, noticeDate });
  const only = (p: ReturnType<typeof quarter>, market: 'US' | 'CN_A') =>
    buildEarningsEvents({ periods: [p], cumulativePeriods: [], annualPeriods: [] }, market).length;
  assert.equal(only(quarter('2026-06-30', '2026-10-15'), 'US'), 0);
  assert.equal(only(quarter('2025-12-31', '2026-04-29'), 'CN_A'), 1);
  const sec = { releases: ['2026-10-15'], sixKs: [] };
  const ev = buildEarningsEvents(
    { periods: [quarter('2026-06-30'), quarter('2026-09-30')], cumulativePeriods: [], annualPeriods: [] },
    'US',
    sec,
  );
  assert.deepEqual(ev.map((e) => [e.reportDate, e.date]), [['2026-09-30', '2026-10-15']]);
});

test('a 6-K dates a foreign release only when it fits how fast the company reports', () => {
  const filing = (filingDate: string, reportDate: string, size: number) => ({ filingDate, reportDate, size });
  const rows = [
    filing('2025-10-09', '2025-09-30', 101_000), // monthly sales
    filing('2025-10-16', '2025-09-30', 1_227_000), // results
    filing('2025-11-14', '2025-09-30', 3_116_000), // full statements
    filing('2026-01-15', '2025-12-31', 1_653_000),
  ];
  const sec = parseSecReports({
    filings: {
      recent: {
        form: rows.map(() => '6-K'),
        items: rows.map(() => ''),
        filingDate: rows.map((r) => r.filingDate),
        reportDate: rows.map((r) => r.reportDate),
        size: rows.map((r) => r.size),
      },
    },
  });
  assert.equal(sec.sixKs.length, 3);
  const dates = (autumn: string, winter: string) =>
    buildEarningsEvents(
      {
        periods: [
          { reportDate: '2025-09-30', label: 'Q3', periodType: 'Q', noticeDate: autumn },
          { reportDate: '2025-12-31', label: 'Q4', periodType: 'Q', noticeDate: winter },
        ],
        cumulativePeriods: [],
        annualPeriods: [],
      },
      'US',
      sec,
    ).map((e) => e.date);
  assert.deepEqual(dates('2025-11-14', '2026-01-15'), ['2025-10-16', '2026-01-15']);
  // Never that quick otherwise: the early 6-K is a production report, not results.
  assert.deepEqual(dates('2025-11-14', '2026-02-26'), ['2025-11-14', '2026-02-26']);
});

test('report names are uniform', () => {
  assert.equal(normalizeReportLabel('2026中报', 'CN_A'), '2026 半年报');
  assert.equal(normalizeReportLabel('2026一季报', 'CN_A'), '2026 一季报');
  assert.equal(normalizeReportLabel('2025年报', 'CN_A'), '2025 年报');
  assert.equal(normalizeReportLabel('2026年 一季报', 'US'), '2026 财年一季报');
  assert.equal(normalizeReportLabel('2026年 第二季报', 'US'), '2026 财年二季报');
  assert.equal(normalizeReportLabel('2026年 第四季报', 'US'), '2026 财年四季报');
});
