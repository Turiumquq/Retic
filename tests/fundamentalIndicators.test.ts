import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFundamentalSeries,
  disclosureMs,
  formatFundamentalAxisValue,
  formatFundamentalLegendValue,
  FUNDAMENTAL_INDICATORS,
} from '../src/renderer/engine/fundamentalIndicators.js';
import {
  detachTabSlotIndicatorIds,
  sanitizeIndicatorInstance,
} from '../src/shared/indicatorLayoutUtils.js';
import type { CompanyFundamentals, IndicatorInstance, WorkspaceTab } from '../src/shared/types.js';

function makeDailyCandles(dates: string[], closes?: number[]) {
  return dates.map((d, idx) => ({
    timestamp: Date.parse(`${d}T16:00:00Z`),
    close: closes?.[idx] ?? 100 + idx,
  }));
}

const SAMPLE_FUNDAMENTALS: CompanyFundamentals = {
  secucode: 'AAPL.O',
  currency: 'USD',
  profile: { name: 'Apple Inc.' },
  snapshot: { pe: 30, pb: 45, marketCap: 3_000_000_000_000 },
  periods: [
    {
      reportDate: '2024-03-31',
      label: '2024 Q1',
      periodType: 'Q',
      revenue: 90_000_000_000,
      revenueYoY: -4.3,
      grossMargin: 46.6,
      netProfit: 23_600_000_000,
      netProfitYoY: -2.2,
      netMargin: 26.2,
      eps: 1.53,
    },
    {
      reportDate: '2024-06-30',
      label: '2024 Q2',
      periodType: 'Q',
      revenue: 85_800_000_000,
      revenueYoY: 4.9,
      grossMargin: 46.3,
      netProfit: 21_400_000_000,
      netProfitYoY: 7.9,
      netMargin: 24.9,
      eps: 1.4,
    },
    {
      reportDate: '2024-09-30',
      label: '2024 Q3',
      periodType: 'Q',
      revenue: 94_900_000_000,
      revenueYoY: 6.1,
      grossMargin: 46.2,
      netProfit: 14_700_000_000,
      netProfitYoY: -35.8,
      netMargin: 15.5,
      eps: 0.97,
    },
    {
      reportDate: '2024-12-31',
      label: '2024 Q4',
      periodType: 'Q',
      revenue: 124_300_000_000,
      revenueYoY: 4.0,
      grossMargin: 46.9,
      netProfit: 36_300_000_000,
      netProfitYoY: 7.1,
      netMargin: 29.2,
      eps: 2.4,
    },
  ],
  annualPeriods: [
    {
      reportDate: '2023-12-31',
      label: '2023 年报',
      periodType: 'FY',
      revenue: 383_000_000_000,
      netProfit: 97_000_000_000,
      eps: 6.13,
    },
    {
      reportDate: '2024-12-31',
      label: '2024 年报',
      periodType: 'FY',
      revenue: 395_000_000_000,
      netProfit: 96_000_000_000,
      eps: 6.3,
    },
  ],
  segments: { reportName: '', byProduct: [], byRegion: [] },
  dividends: [
    { exDate: '2024-05-10', perShare: 0.25, currency: 'USD', text: '每1股派0.25美元' },
    { exDate: '2024-08-12', perShare: 0.25, currency: 'USD', text: '每1股派0.25美元' },
  ],
  fetchedAt: Date.now(),
};

describe('Fundamental Sub-Pane Indicators', () => {
  it('aligns quarterly revenue blocks cleanly onto daily candles and carries latest forward', () => {
    const candles = makeDailyCandles([
      '2024-02-15',
      '2024-03-29',
      '2024-05-15',
      '2024-06-28',
      '2024-08-15',
      '2024-11-15',
      '2025-02-10', // after latest reported quarter
    ]);

    const res = computeFundamentalSeries(
      'FUND_REVENUE',
      candles,
      { data: SAMPLE_FUNDAMENTALS },
      'FQ',
    );

    assert.equal(res.status, 'ok');
    assert.equal(res.blocks.length, 4);
    assert.deepEqual(
      res.blocks.map((b) => [b.label, b.startIdx, b.endIdx, b.value]),
      [
        ['24Q1', 0, 1, 90_000_000_000],
        ['24Q2', 2, 3, 85_800_000_000],
        ['24Q3', 4, 4, 94_900_000_000],
        ['24Q4', 5, 5, 124_300_000_000],
      ],
    );
    // Post-report bar carries latest reported value for HUD & right axis badge
    assert.equal(res.values[6], 124_300_000_000);
    assert.equal(res.periodLabels[6], '24Q4');
  });

  it('moves a comparative-filing notice date back to the year it was released', () => {
    const day = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString().slice(0, 10));
    assert.equal(day(disclosureMs({ reportDate: '2025-07-27', noticeDate: '2026-08-26' })), '2025-08-26');
    assert.equal(day(disclosureMs({ reportDate: '2025-07-27', noticeDate: '2025-08-27' })), '2025-08-27');
    assert.equal(day(disclosureMs({ reportDate: '2024-12-31', noticeDate: '2025-04-28' })), '2025-04-28');
    assert.equal(disclosureMs({ reportDate: '2024-12-31' }), null);
  });

  it('leaves out reports disclosed after the last bar (bar replay)', () => {
    const data: CompanyFundamentals = {
      ...SAMPLE_FUNDAMENTALS,
      periods: SAMPLE_FUNDAMENTALS.periods.map((p) =>
        p.reportDate === '2024-09-30'
          ? { ...p, noticeDate: '2024-10-31' }
          : p.reportDate === '2024-12-31'
            ? { ...p, noticeDate: '2025-01-30' }
            : p,
      ),
    };
    const candles = makeDailyCandles(['2024-05-15', '2024-08-15', '2024-10-15']);
    const res = computeFundamentalSeries('FUND_REVENUE', candles, { data }, 'FQ');
    assert.deepEqual(
      res.blocks.map((b) => b.label),
      ['24Q2'],
    );
    assert.equal(res.values[2], 85_800_000_000);

    const later = makeDailyCandles(['2024-05-15', '2024-08-15', '2024-10-31']);
    const res2 = computeFundamentalSeries('FUND_REVENUE', later, { data }, 'FQ');
    assert.deepEqual(
      res2.blocks.map((b) => b.label),
      ['24Q2', '24Q3'],
    );
  });

  it('falls back cleanly on intraday windows strictly after the latest report date', () => {
    const candles = makeDailyCandles(['2025-02-10', '2025-02-11', '2025-02-12']);
    const res = computeFundamentalSeries(
      'FUND_GROSS_MARGIN',
      candles,
      { data: SAMPLE_FUNDAMENTALS },
      'FQ',
    );

    assert.equal(res.status, 'ok');
    assert.equal(res.blocks.length, 1);
    assert.equal(res.blocks[0].startIdx, 0);
    assert.equal(res.blocks[0].endIdx, 2);
    assert.deepEqual(res.values, [46.9, 46.9, 46.9]);
  });

  it('computes continuous PE (TTM) curve from rolling 4-quarter EPS and annual seeds', () => {
    const candles = makeDailyCandles(
      ['2024-05-01', '2025-01-15'],
      [183.9, 252.0],
    );
    const res = computeFundamentalSeries(
      'FUND_PE_TTM',
      candles,
      { data: SAMPLE_FUNDAMENTALS },
      'FQ',
    );

    assert.equal(res.status, 'ok');
    // 2024-05-01 uses 2023 FY EPS (6.13) -> 183.9 / 6.13 = 30.0
    assert.ok(Math.abs((res.values[0] ?? 0) - 30.0) < 0.01);
    // 2025-01-15 uses 4Q sum (1.53 + 1.40 + 0.97 + 2.40 = 6.30) -> 252 / 6.30 = 40.0
    assert.ok(Math.abs((res.values[1] ?? 0) - 40.0) < 0.01);
  });

  it('maps ex-dividend events onto matching candle indices', () => {
    const candles = makeDailyCandles([
      '2024-05-09',
      '2024-05-10',
      '2024-05-13',
      '2024-08-12',
    ]);
    const res = computeFundamentalSeries(
      'FUND_DIVIDEND',
      candles,
      { data: SAMPLE_FUNDAMENTALS },
      'FY',
    );

    assert.equal(res.status, 'ok');
    assert.equal(res.blocks.length, 2);
    assert.equal(res.blocks[0].startIdx, 1);
    assert.equal(res.blocks[0].isEvent, true);
    assert.equal(res.blocks[1].startIdx, 3);
    assert.equal(res.values[1], 0.25);
    assert.equal(res.values[3], 0.25);
  });

  it('returns clear loading and unsupported states', () => {
    const candles = makeDailyCandles(['2024-05-10']);
    const loadingRes = computeFundamentalSeries('FUND_REVENUE', candles, { loading: true });
    assert.equal(loadingRes.status, 'loading');

    const unsupportedRes = computeFundamentalSeries('FUND_REVENUE', candles, {
      unsupportedReason: '仅支持股票品种',
    });
    assert.equal(unsupportedRes.status, 'unsupported');
  });

  it('formats axis ticks and legend values across money, percent, ratio, and eps', () => {
    assert.equal(formatFundamentalAxisValue(35_000_000_000, 'money', 'cn'), '350亿');
    assert.equal(formatFundamentalAxisValue(35_000_000_000, 'money', 'intl'), '35.0B');
    assert.equal(formatFundamentalAxisValue(46.25, 'percent', 'cn'), '46.3%');
    assert.equal(formatFundamentalAxisValue(28.4, 'ratio', 'intl'), '28.4x');

    assert.equal(formatFundamentalLegendValue(94_900_000_000, 'money', 'USD', 'intl'), '$94.90B');
    assert.equal(formatFundamentalLegendValue(12.34, 'percent', 'USD', 'intl', true), '+12.34%');
    assert.equal(formatFundamentalLegendValue(-5.5, 'percent', 'USD', 'intl', true), '-5.50%');
    assert.equal(formatFundamentalLegendValue(31.2, 'ratio', 'USD', 'intl'), '31.20x');
    assert.equal(formatFundamentalLegendValue(2.4, 'eps', 'USD', 'intl'), '$2.40');
  });

  it('preserves fundamental indicators through sanitize and tab detachment', () => {
    const raw: IndicatorInstance = {
      instanceId: 'fn_1',
      kind: 'fundamental',
      name: FUNDAMENTAL_INDICATORS[0].name,
      title: FUNDAMENTAL_INDICATORS[0].title,
      paneType: 'sub',
      params: { periodMode: 'FQ', displayStyle: 'bar' },
      lineStyles: [{ color: '#2962ff', size: 1.5, style: 'solid' }],
      visible: true,
    };
    const sanitized = sanitizeIndicatorInstance(raw);
    assert.ok(sanitized);
    assert.equal(sanitized.kind, 'fundamental');
    assert.equal(sanitized.params.periodMode, 'FQ');

    const dummyInst = {
      id: 'us:AAPL',
      symbol: 'AAPL',
      name: 'Apple',
      market: 'US' as const,
      source: 'eastmoney' as const,
    };
    const tabs: WorkspaceTab[] = [
      {
        id: 't1',
        layout: '1',
        activeSlotId: 's1',
        slots: [
          {
            slotId: 's1',
            instrument: dummyInst,
            timeframe: '1d',
            chartType: 'candle_solid',
            indicators: [sanitized],
          },
        ],
      },
      {
        id: 't2',
        layout: '1',
        activeSlotId: 's2',
        slots: [
          {
            slotId: 's2',
            instrument: dummyInst,
            timeframe: '1d',
            chartType: 'candle_solid',
            indicators: [sanitized],
          },
        ],
      },
    ];
    let seq = 0;
    const detached = detachTabSlotIndicatorIds(tabs, 't1', 's1', (p) => `${p}_${++seq}`);
    assert.equal(detached[1].slots[0].indicators[0].instanceId, 'fn_1');
  });
});
