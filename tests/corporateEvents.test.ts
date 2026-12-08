import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEarningsEvents,
  describeSplit,
  detectSplitsFromCloses,
  parseCnBonusRows,
  parseNasdaqReportedDates,
  parseSecEarningsReleases,
  normalizeReportLabel,
} from '../electron/data/corporateEvents.js';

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

test('earnings events use disclosure dates, Nasdaq dates override recent quarters', () => {
  const reported = parseNasdaqReportedDates({
    data: { earningsSurpriseTable: { rows: [{ fiscalQtrEnd: 'Sep 2026', dateReported: '11/2/2026' }] } },
  });
  assert.equal(reported.get('2026-09'), '2026-11-02');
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
    reported,
  );
  assert.deepEqual(
    ev.map((e) => [e.date, e.label]),
    [
      ['2026-07-31', 'Q3'],
      ['2026-11-02', 'Q4'],
    ],
  );
});

test('SEC 8-K item 2.02 dates map to the period they report', () => {
  const rel = parseSecEarningsReleases({
    filings: {
      recent: {
        form: ['8-K', '10-Q', '8-K', '8-K'],
        items: ['2.02,9.01', '', '5.02', '2.02'],
        filingDate: ['2026-11-17', '2026-11-20', '2026-10-01', '2026-08-26'],
      },
    },
  });
  assert.deepEqual(rel, ['2026-08-26', '2026-11-17']);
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
    new Map(),
    rel,
  );
  assert.deepEqual(ev.map((e) => [e.date, e.label]), [
    ['2026-08-26', 'Q2'],
    ['2026-11-17', 'Q3'],
  ]);
});

test('report names are uniform', () => {
  assert.equal(normalizeReportLabel('2026中报', 'CN_A'), '2026 半年报');
  assert.equal(normalizeReportLabel('2026一季报', 'CN_A'), '2026 一季报');
  assert.equal(normalizeReportLabel('2025年报', 'CN_A'), '2025 年报');
  assert.equal(normalizeReportLabel('2026年 一季报', 'US'), '2026 财年一季报');
  assert.equal(normalizeReportLabel('2026年 第二季报', 'US'), '2026 财年二季报');
  assert.equal(normalizeReportLabel('2026年 第四季报', 'US'), '2026 财年四季报');
});
