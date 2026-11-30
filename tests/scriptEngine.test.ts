import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from '../src/shared/types.js';
import { DEFAULT_SCRIPTS } from '../src/shared/defaults.js';
import {
  atr,
  boll,
  crossOver,
  crossUnder,
  ema,
  kdj,
  macd,
  rsi,
  sma,
} from '../src/renderer/engine/ta.js';
import { executeScript } from '../src/renderer/engine/scriptEngine.js';

function makeSampleCandles(count = 120): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i < count; i++) {
    const base = 100 + Math.sin(i / 6) * 12 + i * 0.25;
    const open = base - 0.8;
    const close = base + Math.cos(i / 4) * 1.6;
    const high = Math.max(open, close) + 1.5;
    const low = Math.min(open, close) - 1.4;
    out.push({
      timestamp: 1700000000000 + i * 86400000,
      open,
      high,
      low,
      close,
      volume: 5000 + i * 100,
    });
  }
  return out;
}

describe('TA Math Library', () => {
  it('computes SMA accurately', () => {
    assert.deepEqual(sma([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
  });

  it('computes EMA seeded with initial SMA', () => {
    const res = ema([10, 11, 12, 13, 14], 3);
    assert.equal(res[0], null);
    assert.equal(res[1], null);
    assert.equal(res[2], 11);
    assert.ok(Math.abs((res[3] ?? 0) - 12) < 1e-9);
    assert.ok(Math.abs((res[4] ?? 0) - 13) < 1e-9);
  });

  it('computes RSI within [0, 100] and handles monotonic uptrend', () => {
    const up = Array.from({ length: 30 }, (_, i) => 100 + i);
    const r = rsi(up, 14);
    assert.equal(r[14], 100);
    assert.equal(r[29], 100);
  });

  it('computes MACD, BOLL, ATR, KDJ consistently', () => {
    const candles = makeSampleCandles(80);
    const closes = candles.map((c) => c.close);
    const highs = candles.map((c) => c.high);
    const lows = candles.map((c) => c.low);

    const m = macd(closes, 12, 26, 9);
    const last = candles.length - 1;
    assert.ok(m.dif[last] !== null && m.dea[last] !== null && m.hist[last] !== null);
    assert.ok(Math.abs((m.hist[last] ?? 0) - ((m.dif[last] ?? 0) - (m.dea[last] ?? 0))) < 1e-9);

    const b = boll(closes, 20, 2);
    assert.ok((b.upper[last] ?? 0) > (b.mid[last] ?? 0));
    assert.ok((b.mid[last] ?? 0) > (b.lower[last] ?? 0));

    const a = atr(highs, lows, closes, 14);
    assert.ok((a[last] ?? 0) > 0);

    const k = kdj(highs, lows, closes, 9, 3, 3);
    assert.ok(
      Math.abs((k.j[last] ?? 0) - (3 * (k.k[last] ?? 0) - 2 * (k.d[last] ?? 0))) < 1e-9,
    );
  });

  it('detects crossOver and crossUnder accurately', () => {
    const fast = [1, 2, 4, 3, 1];
    const slow = [2, 2, 3, 3, 2];
    assert.deepEqual(crossOver(fast, slow), [false, false, true, false, false]);
    assert.deepEqual(crossUnder(fast, slow), [false, false, false, false, true]);
  });
});

describe('Pine-like Script Engine', () => {
  it('executes all default starter scripts cleanly', () => {
    const candles = makeSampleCandles(120);
    for (const script of DEFAULT_SCRIPTS) {
      const res = executeScript(script.code, candles);
      assert.equal(res.ok, true, `Script ${script.name} failed`);
      if (!res.ok) continue;
      assert.ok(res.result.plots.length + res.result.markers.length >= 1);
      for (const p of res.result.plots) {
        assert.equal(p.values.length, candles.length);
      }
      assert.ok(res.inputs.length >= 2);
    }
  });

  it('applies user input() parameter overrides', () => {
    const candles = makeSampleCandles(80);
    const emaScript = DEFAULT_SCRIPTS[0];
    const defRes = executeScript(emaScript.code, candles);
    const customRes = executeScript(emaScript.code, candles, { 快线: 5, 慢线: 15 });
    assert.equal(defRes.ok, true);
    assert.equal(customRes.ok, true);
    if (!defRes.ok || !customRes.ok) return;
    assert.notEqual(
      defRes.result.plots[0].values[79],
      customRes.result.plots[0].values[79],
    );
  });

  it('isolates sensitive globals and reports runtime/syntax errors safely', () => {
    const candles = makeSampleCandles(20);
    const probeGlobal = executeScript(
      `const ok = typeof window === 'undefined' && typeof fetch === 'undefined' && typeof tradingAPI === 'undefined' ? 1 : 0;
       plot(close.map(() => ok));`,
      candles,
    );
    assert.equal(probeGlobal.ok, true);
    if (probeGlobal.ok) {
      assert.equal(probeGlobal.result.plots[0].values[0], 1);
    }

    const badSyntax = executeScript(`const x = ;`, candles);
    assert.equal(badSyntax.ok, false);

    const runtimeErr = executeScript(`nonExistentFn();`, candles);
    assert.equal(runtimeErr.ok, false);
    if (!runtimeErr.ok) {
      assert.match(runtimeErr.error, /nonExistentFn/);
    }
  });

  it('supports plotLabel and per-bar dynamic text in plotMarker for Bar Count scripts', () => {
    const day1Start = Date.UTC(2026, 4, 14, 1, 30, 0);
    const day2Start = Date.UTC(2026, 4, 15, 1, 30, 0);
    const bars: Candle[] = [
      { timestamp: day1Start, open: 10, high: 11, low: 9, close: 10.5, volume: 100 },
      { timestamp: day1Start + 300_000, open: 10.5, high: 11.2, low: 10, close: 11, volume: 120 },
      { timestamp: day1Start + 600_000, open: 11, high: 11.5, low: 10.2, close: 10.8, volume: 110 },
      { timestamp: day1Start + 900_000, open: 10.8, high: 11.1, low: 10.1, close: 10.9, volume: 130 },
      { timestamp: day2Start, open: 11, high: 12, low: 10.5, close: 11.8, volume: 200 },
      { timestamp: day2Start + 300_000, open: 11.8, high: 12.2, low: 11.2, close: 12, volume: 220 },
    ];

    const barCountCode = `
      const step = input('间隔根数', 2, { min: 1, max: 50, step: 1 });
      const labels = new Array(len).fill(null);
      let count = 0;
      let prevDay = '';
      for (let i = 0; i < len; i++) {
        const d = new Date(time[i]);
        const dayKey = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
        count = dayKey !== prevDay ? 1 : count + 1;
        prevDay = dayKey;
        if (count % step === 0) labels[i] = String(count);
      }
      plotLabel(labels, { color: '#ff9800', position: 'belowBar', fontSize: 11 });
    `;

    const res = executeScript(barCountCode, bars);
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.result.markers.length, 1);
    const m = res.result.markers[0];
    assert.equal(m.shape, 'none');
    assert.equal(m.fontSize, 11);
    assert.deepEqual(m.condition, [false, true, false, true, false, true]);
    assert.deepEqual(m.texts, [null, '2', null, '4', null, '2']);

    const builtinBarCount = DEFAULT_SCRIPTS.find((s) => s.id === 'script-bar-count');
    assert.ok(builtinBarCount);
    const builtinRes = executeScript(builtinBarCount.code, bars);
    assert.equal(builtinRes.ok, true);
    if (builtinRes.ok) {
      assert.deepEqual(builtinRes.result.markers[0].texts, [null, '2', null, '4', null, '2']);
    }

    // US stock, 5m bars with pre/post-market, spanning Beijing midnight (16:00 UTC)
    const usBars: Candle[] = [];
    const pushRange = (fromUtc: number, toUtc: number) => {
      for (let t = fromUtc; t <= toUtc; t += 300_000) {
        usBars.push({ timestamp: t, open: 1, high: 1, low: 1, close: 1, volume: 1 });
      }
    };
    pushRange(Date.UTC(2026, 10, 24, 13, 0), Date.UTC(2026, 10, 24, 21, 0)); // 08:00–16:00 ET
    pushRange(Date.UTC(2026, 10, 25, 13, 0), Date.UTC(2026, 10, 25, 15, 0)); // next day
    const at = (utc: number) => {
      const res = executeScript(
        builtinBarCount.code,
        usBars,
        { 每隔几根显示: 1 },
        { ticker: 'NBIS', market: 'US' },
      );
      assert.equal(res.ok, true);
      if (!res.ok) return undefined;
      return res.result.markers[0].texts?.[usBars.findIndex((b) => b.timestamp === utc)];
    };
    assert.equal(at(Date.UTC(2026, 10, 24, 14, 25)), null); // pre-market not counted
    assert.equal(at(Date.UTC(2026, 10, 24, 14, 30)), '1'); // 09:30 ET open
    assert.equal(at(Date.UTC(2026, 10, 24, 16, 0)), '19'); // Beijing midnight: no reset
    assert.equal(at(Date.UTC(2026, 10, 24, 20, 55)), '78'); // last regular bar
    assert.equal(at(Date.UTC(2026, 10, 24, 21, 0)), null); // post-market not counted
    assert.equal(at(Date.UTC(2026, 10, 25, 14, 30)), '1'); // next session restarts

    const markerRes = executeScript(
      `plotMarker([false, true], { shape: 'none', text: [null, 'B2'], fontSize: 12 });`,
      bars.slice(0, 2),
    );
    assert.equal(markerRes.ok, true);
    if (markerRes.ok) {
      assert.equal(markerRes.result.markers[0].shape, 'none');
      assert.deepEqual(markerRes.result.markers[0].texts, [null, 'B2']);
    }
  });
});
