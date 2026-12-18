import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from '../src/shared/types.js';
import {
  formatFutuUsTime,
  FutuMinuteBucketAggregator,
  futuUsBarOpenMs,
  futuUsBucketStartMs,
} from '../electron/data/futuIntraday.js';

// December: ET = UTC-5.
const et = (date: string, hm: string) => Date.parse(`${date}T${hm}:00-05:00`);
const bar = (ts: number, o: number, h: number, l: number, c: number, v: number): Candle => ({
  timestamp: ts,
  open: o,
  high: h,
  low: l,
  close: c,
  volume: v,
});

describe('Futu US intraday buckets', () => {
  it('shifts close-stamped bars to their open, with half-hour 1h bars at 09:30 and 16:00', () => {
    assert.equal(futuUsBarOpenMs(et('2026-12-08', '09:31'), '1m'), et('2026-12-08', '09:30'));
    assert.equal(futuUsBarOpenMs(et('2026-12-08', '09:35'), '5m'), et('2026-12-08', '09:30'));
    assert.equal(futuUsBarOpenMs(et('2026-12-08', '09:00'), '1h'), et('2026-12-08', '08:00'));
    assert.equal(futuUsBarOpenMs(et('2026-12-08', '09:30'), '1h'), et('2026-12-08', '09:00'));
    assert.equal(futuUsBarOpenMs(et('2026-12-08', '10:30'), '1h'), et('2026-12-08', '09:30'));
    assert.equal(futuUsBarOpenMs(et('2026-12-08', '16:00'), '1h'), et('2026-12-08', '15:30'));
    assert.equal(futuUsBarOpenMs(et('2026-12-08', '17:00'), '1h'), et('2026-12-08', '16:00'));
    // Midnight closes the 23:00 bar of the previous ET day.
    assert.equal(futuUsBarOpenMs(et('2026-12-09', '00:00'), '1h'), et('2026-12-08', '23:00'));
  });

  it('puts minutes into the same buckets Futu uses', () => {
    assert.equal(futuUsBucketStartMs(et('2026-12-08', '09:44'), '15m'), et('2026-12-08', '09:30'));
    assert.equal(futuUsBucketStartMs(et('2026-12-08', '09:29'), '1h'), et('2026-12-08', '09:00'));
    assert.equal(futuUsBucketStartMs(et('2026-12-08', '09:30'), '1h'), et('2026-12-08', '09:30'));
    assert.equal(futuUsBucketStartMs(et('2026-12-08', '15:59'), '1h'), et('2026-12-08', '15:30'));
    assert.equal(futuUsBucketStartMs(et('2026-12-08', '16:45'), '1h'), et('2026-12-08', '16:00'));
    assert.equal(futuUsBucketStartMs(et('2026-12-08', '21:10'), '1h'), et('2026-12-08', '21:00'));
  });

  it('formats range bounds as ET wall-clock time', () => {
    assert.equal(formatFutuUsTime(et('2026-12-08', '15:00')), '2026-12-08 15:00:00');
    assert.equal(formatFutuUsTime(Date.parse('2026-07-01T13:30:00Z')), '2026-07-01 09:30:00');
  });

  it('builds the forming bar from 1m bars and rolls over to the next bucket', () => {
    const agg = new FutuMinuteBucketAggregator('5m', et('2026-12-08', '09:00'));
    assert.deepEqual(agg.ingest([]), []);
    let [out] = agg.ingest([bar(et('2026-12-08', '09:30'), 10, 11, 9.5, 10.5, 100)]);
    assert.deepEqual(
      { ...out, turnover: undefined },
      { timestamp: et('2026-12-08', '09:30'), open: 10, high: 11, low: 9.5, close: 10.5, volume: 100, turnover: undefined },
    );
    // The forming minute updates in place.
    [out] = agg.ingest([bar(et('2026-12-08', '09:30'), 10, 11.2, 9.5, 11, 150)]);
    assert.equal(out?.high, 11.2);
    assert.equal(out?.volume, 150);
    [out] = agg.ingest([bar(et('2026-12-08', '09:31'), 11, 12, 10.8, 11.8, 50)]);
    assert.equal(out?.open, 10);
    assert.equal(out?.close, 11.8);
    assert.equal(out?.high, 12);
    assert.equal(out?.volume, 200);

    // A reconciliation copy that lags the live minute does not roll it back.
    assert.deepEqual(agg.ingest([bar(et('2026-12-08', '09:31'), 11, 11.5, 10.8, 11.2, 30)]), []);

    [out] = agg.ingest([bar(et('2026-12-08', '09:35'), 12, 12.5, 11.9, 12.4, 40)]);
    assert.equal(out?.timestamp, et('2026-12-08', '09:35'));
    assert.equal(out?.open, 12);
    assert.equal(out?.volume, 40);
    assert.equal(agg.currentBucketStart, et('2026-12-08', '09:35'));
    assert.equal(agg.reconcileFromMs, et('2026-12-08', '09:30'));
  });

  it('re-emits a finished bar when its final minute arrives late', () => {
    const agg = new FutuMinuteBucketAggregator('5m', et('2026-12-08', '09:00'));
    agg.ingest([bar(et('2026-12-08', '09:30'), 10, 11, 9.5, 10.5, 100)]);
    agg.ingest([bar(et('2026-12-08', '09:34'), 10.5, 10.8, 10.4, 10.6, 20)]);
    agg.ingest([bar(et('2026-12-08', '09:35'), 12, 12.5, 11.9, 12.4, 40)]);
    // The last update of 09:34 lands after 09:35 opened.
    const out = agg.ingest([bar(et('2026-12-08', '09:34'), 10.5, 11.9, 10.4, 11.9, 60)]);
    assert.equal(out.length, 1);
    assert.equal(out[0].timestamp, et('2026-12-08', '09:30'));
    assert.equal(out[0].close, 11.9);
    assert.equal(out[0].volume, 160);
  });

  it('fills buckets missed while the feed was down, oldest first', () => {
    const agg = new FutuMinuteBucketAggregator('5m', et('2026-12-08', '09:00'));
    agg.ingest([bar(et('2026-12-08', '09:30'), 10, 10, 10, 10, 1)]);
    // Feed dropped; the first push after it is at 09:50.
    agg.ingest([bar(et('2026-12-08', '09:50'), 14, 14, 14, 14, 1)]);
    assert.equal(agg.reconcileFromMs, et('2026-12-08', '09:30'));
    const out = agg.ingest([
      bar(et('2026-12-08', '09:36'), 11, 11, 11, 11, 1),
      bar(et('2026-12-08', '09:41'), 12, 12, 12, 12, 1),
      bar(et('2026-12-08', '09:47'), 13, 13, 13, 13, 1),
    ]);
    assert.deepEqual(
      out.map((b) => b.timestamp),
      [et('2026-12-08', '09:35'), et('2026-12-08', '09:40'), et('2026-12-08', '09:45')],
    );
  });

  it('reconciles from the oldest kept bucket that one fetch still covers', () => {
    const agg = new FutuMinuteBucketAggregator('1m', et('2026-12-08', '09:00'));
    for (const hm of ['09:30', '09:31', '09:32', '09:33']) {
      agg.ingest([bar(et('2026-12-08', hm), 1, 1, 1, 1, 1)]);
    }
    const now = et('2026-12-08', '09:33') + 20_000;
    // A missed 09:31 push is still refetched while 09:30 is kept.
    assert.equal(agg.reconcileStartWithin(now, 60 * 60_000), et('2026-12-08', '09:30'));
    // A short window moves the start up, never past the bucket before the forming one.
    assert.equal(agg.reconcileStartWithin(now, 90_000), et('2026-12-08', '09:32'));
    assert.equal(agg.reconcileStartWithin(now, 1_000), et('2026-12-08', '09:32'));
  });

  it('ignores minutes older than the buckets it keeps', () => {
    const agg = new FutuMinuteBucketAggregator('1m', et('2026-12-08', '09:00'));
    for (const hm of ['09:30', '09:31', '09:32', '09:33', '09:34']) {
      agg.ingest([bar(et('2026-12-08', hm), 1, 1, 1, 1, 1)]);
    }
    assert.deepEqual(agg.ingest([bar(et('2026-12-08', '09:30'), 2, 2, 2, 2, 5)]), []);
  });

  it('fills a 1h bar from a reconciliation batch', () => {
    const agg = new FutuMinuteBucketAggregator('1h', et('2026-12-08', '08:00'));
    const batch = [
      bar(et('2026-12-08', '09:28'), 1, 2, 0.5, 1.5, 10),
      bar(et('2026-12-08', '09:30'), 5, 6, 4, 5.5, 20),
      bar(et('2026-12-08', '09:31'), 5.5, 7, 5, 6.5, 30),
    ];
    const out = agg.ingest(batch);
    assert.deepEqual(out.map((b) => b.timestamp), [et('2026-12-08', '09:00'), et('2026-12-08', '09:30')]);
    const last = out[out.length - 1];
    assert.equal(last.open, 5);
    assert.equal(last.high, 7);
    assert.equal(last.volume, 50);
  });

  it('holds a bar joined midway until a reconciliation fills its earlier minutes', () => {
    // Chart opened at 09:32:20; the 09:30 bar had already started.
    const agg = new FutuMinuteBucketAggregator('5m', et('2026-12-08', '09:32') + 20_000);
    assert.deepEqual(agg.ingest([bar(et('2026-12-08', '09:32'), 10.8, 11, 10.7, 10.9, 30)]), []);
    assert.equal(agg.hasHeldBars, true);
    const out = agg.ingest(
      [
        bar(et('2026-12-08', '09:30'), 10, 10.5, 9.9, 10.4, 100),
        bar(et('2026-12-08', '09:31'), 10.4, 10.9, 10.3, 10.8, 80),
      ],
      et('2026-12-08', '09:30'),
    );
    assert.equal(out.length, 1);
    assert.deepEqual(
      { open: out[0].open, low: out[0].low, high: out[0].high, close: out[0].close, volume: out[0].volume },
      { open: 10, low: 9.9, high: 11, close: 10.9, volume: 210 },
    );
    assert.equal(agg.hasHeldBars, false);
    // The next bucket started while live: shown from its first minute.
    assert.equal(agg.ingest([bar(et('2026-12-08', '09:35'), 11, 11, 11, 11, 1)]).length, 1);
  });

  it('releases a held bar after a failed reconciliation rather than freezing', () => {
    const agg = new FutuMinuteBucketAggregator('5m', et('2026-12-08', '09:32') + 20_000);
    agg.ingest([bar(et('2026-12-08', '09:32'), 10.8, 11, 10.7, 10.9, 30)]);
    const out = agg.ingest([], et('2026-12-08', '09:30'));
    assert.equal(out.length, 1);
    assert.equal(out[0].open, 10.8);
  });

  it('ignores minutes a reconciliation returns from before the range it asked for', () => {
    const agg = new FutuMinuteBucketAggregator('1m', et('2026-12-08', '09:32') + 20_000);
    agg.ingest([bar(et('2026-12-08', '09:32'), 10, 10, 10, 10, 1)]);
    const out = agg.ingest(
      [
        bar(et('2026-12-08', '09:30'), 9, 9, 9, 9, 1),
        bar(et('2026-12-08', '09:31'), 9.5, 9.5, 9.5, 9.5, 1),
        bar(et('2026-12-08', '09:32'), 10, 10.2, 10, 10.1, 5),
      ],
      et('2026-12-08', '09:32'),
    );
    assert.deepEqual(out.map((b) => b.timestamp), [et('2026-12-08', '09:32')]);
    assert.equal(agg.hasHeldBars, false);
  });
});
