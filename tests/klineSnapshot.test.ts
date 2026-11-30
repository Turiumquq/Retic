import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from '../src/shared/types.js';
import {
  clearKlineSnapshotsForTest,
  getKlineSnapshot,
  saveKlineSnapshot,
  snapshotIsBehind,
} from '../src/renderer/utils/klineSnapshot.js';

const bar = (timestamp: number, close = 1): Candle => ({
  timestamp,
  open: close,
  high: close,
  low: close,
  close,
  volume: 1,
});

describe('kline snapshots', () => {
  beforeEach(() => clearKlineSnapshotsForTest());

  it('returns a saved series within its age limit', () => {
    saveKlineSnapshot('BTC|1h', [bar(1)], 0);
    assert.equal(getKlineSnapshot('BTC|1h', '1h', 3600_000)?.length, 1);
  });

  it('drops a snapshot older than 200 bar periods', () => {
    saveKlineSnapshot('BTC|1m', [bar(1)], 0);
    assert.equal(getKlineSnapshot('BTC|1m', '1m', 201 * 60_000), null);
    assert.equal(getKlineSnapshot('BTC|1m', '1m', 0), null);
  });

  it('caps the age at one day for long timeframes', () => {
    saveKlineSnapshot('BTC|1d', [bar(1)], 0);
    assert.equal(getKlineSnapshot('BTC|1d', '1d', 25 * 3600_000), null);
  });

  it('ignores empty series and evicts the least recently used', () => {
    saveKlineSnapshot('empty', [], 0);
    assert.equal(getKlineSnapshot('empty', '1h', 0), null);
    for (let i = 0; i < 41; i++) saveKlineSnapshot(`k${i}`, [bar(i)], 0);
    assert.equal(getKlineSnapshot('k0', '1h', 0), null);
    assert.ok(getKlineSnapshot('k40', '1h', 0));
  });

  it('reloads only when new bars appeared', () => {
    const snap = [bar(1), bar(2, 10)];
    assert.equal(snapshotIsBehind(snap, [bar(1), bar(2, 11)]), false);
    assert.equal(snapshotIsBehind(snap, [bar(2), bar(3)]), true);
    assert.equal(snapshotIsBehind(snap, []), false);
  });
});
