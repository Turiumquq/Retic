import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCandleTimestamp,
  formatTurnoverCompact,
  formatVolumeCompact,
} from '../src/renderer/utils/chartFormat.js';

describe('Chart Formatting Helpers', () => {
  it('formats daily+ timeframes as YYYY-MM-DD and intraday as YYYY-MM-DD HH:mm in timezone', () => {
    const ts = Date.UTC(2026, 4, 15, 6, 30, 0); // 2026-05-15 06:30 UTC == 14:30 Asia/Shanghai

    assert.equal(
      formatCandleTimestamp(ts, '1d', 'Asia/Shanghai'),
      '2026-05-15',
    );
    assert.equal(
      formatCandleTimestamp(ts, '1w', 'UTC'),
      '2026-05-15',
    );
    assert.equal(
      formatCandleTimestamp(ts, '15m', 'Asia/Shanghai'),
      '2026-05-15 14:30',
    );
    assert.equal(
      formatCandleTimestamp(ts, '1h', 'UTC'),
      '2026-05-15 06:30',
    );
    assert.equal(formatCandleTimestamp(NaN, '15m', 'UTC'), '--');
  });

  it('formats stock, futures, and fractional crypto volumes compactly', () => {
    assert.equal(formatVolumeCompact(0), '--');
    assert.equal(formatVolumeCompact(-5), '--');
    assert.equal(formatVolumeCompact(0.456), '0.46');
    assert.equal(formatVolumeCompact(245), '245');
    assert.equal(formatVolumeCompact(4250), '4250');
    assert.equal(formatVolumeCompact(125000), '12.50万');
    assert.equal(formatVolumeCompact(234000000), '2.34亿');
    assert.equal(formatVolumeCompact(467500), '46.75万');
    assert.equal(formatVolumeCompact(2630000), '263.0万');
    assert.equal(formatVolumeCompact(60558300), '6056万');
    assert.equal(formatVolumeCompact(99996000), '1.00亿');
  });

  it('formats turnover when positive and returns null when missing or zero', () => {
    assert.equal(formatTurnoverCompact(undefined), null);
    assert.equal(formatTurnoverCompact(0), null);
    assert.equal(formatTurnoverCompact(512.4), '512');
    assert.equal(formatTurnoverCompact(98000000), '9800万');
    assert.equal(formatTurnoverCompact(1250000000), '12.50亿');
  });
});
