import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from '../src/shared/types.js';
import {
  clearKlineSnapshotsForTest,
  getKlineSnapshot,
  resolveEmptyInitRetryDelayMs,
  saveKlineSnapshot,
  snapshotIsBehind,
  snapshotMissesBars,
} from '../src/renderer/utils/klineSnapshot.js';
import { Mt5GatewayClient } from '../electron/data/mt5.js';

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
    assert.equal(getKlineSnapshot('BTC|1h', '1h', 20 * 60_000)?.length, 1);
  });

  it('drops a snapshot once a newer bar may have opened, so live bars cannot leave a gap', () => {
    const t = Date.UTC(2026, 11, 10, 15, 31, 10);
    saveKlineSnapshot('NVDA|5m', [bar(1)], t);
    assert.ok(getKlineSnapshot('NVDA|5m', '5m', t + 60_000), 'same 5m bar');
    assert.equal(getKlineSnapshot('NVDA|5m', '5m', Date.UTC(2026, 11, 10, 15, 35, 0)), null);
    saveKlineSnapshot('NVDA|1d', [bar(1)], Date.UTC(2026, 11, 10, 14, 10));
    assert.equal(
      getKlineSnapshot('NVDA|1d', '1d', Date.UTC(2026, 11, 10, 14, 31)),
      null,
      'daily: the 09:30 ET open falls on a half hour',
    );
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

  it('flags a snapshot missing bars inside its span (regular hours only)', () => {
    const snap = [bar(1), bar(4), bar(5)];
    assert.equal(snapshotMissesBars(snap, [bar(1), bar(2), bar(3), bar(4), bar(5)]), true);
    assert.equal(snapshotMissesBars(snap, [bar(4), bar(5), bar(6)]), false);
    assert.equal(snapshotMissesBars(snap, []), false);
  });

  it('backs off empty init retries and skips local CSV / filtered sessions', () => {
    assert.equal(
      resolveEmptyInitRetryDelayMs(0, { isLocal: false, hasSessionFilter: false }),
      1200,
    );
    assert.equal(
      resolveEmptyInitRetryDelayMs(3, { isLocal: false, hasSessionFilter: false }),
      5000,
    );
    assert.equal(
      resolveEmptyInitRetryDelayMs(4, { isLocal: false, hasSessionFilter: false }),
      15_000,
    );
    assert.equal(
      resolveEmptyInitRetryDelayMs(40, { isLocal: false, hasSessionFilter: false }),
      15_000,
    );
    assert.equal(
      resolveEmptyInitRetryDelayMs(0, { isLocal: true, hasSessionFilter: false }),
      null,
    );
    assert.equal(
      resolveEmptyInitRetryDelayMs(0, { isLocal: false, hasSessionFilter: true }),
      null,
    );
  });

  it('clears MT5 cooldown once gateway is ready and does not poison cooldown on HTTP 503', async () => {
    const origFetch = globalThis.fetch;
    let calls = 0;
    try {
      globalThis.fetch = (async () => {
        calls += 1;
        if (calls === 1) throw new Error('ECONNREFUSED');
        if (calls === 2) return new Response('warming up', { status: 503 });
        return new Response(
          JSON.stringify({
            bars: [{ time: 1700000000, open: 100, high: 102, low: 99, close: 101, volume: 10 }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }) as typeof fetch;

      const client = new Mt5GatewayClient({
        enabled: true,
        gatewayUrl: 'http://127.0.0.1:18765',
        autoStart: true,
      });
      const inst = {
        id: 'mt5:NAS100',
        symbol: 'NAS100',
        name: 'US Tech Index',
        market: 'INDEX' as const,
        source: 'mt5' as const,
      };

      // First call fails with connection error -> enters cooldown
      assert.deepEqual(await client.getKlines(inst, '5m', 100), []);
      assert.equal(calls, 1);
      // While in cooldown, second call skips fetch
      assert.deepEqual(await client.getKlines(inst, '5m', 100), []);
      assert.equal(calls, 1);

      // Gateway finishes booting -> clearCooldown allows immediate fetch
      client.clearCooldown();
      // Transient 503 warmup returns [] WITHOUT re-entering 15s global cooldown
      assert.deepEqual(await client.getKlines(inst, '5m', 100), []);
      assert.equal(calls, 2);

      // Immediate retry succeeds right away
      const bars = await client.getKlines(inst, '5m', 100);
      assert.equal(calls, 3);
      assert.equal(bars.length, 1);
      assert.equal(bars[0].close, 101);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
