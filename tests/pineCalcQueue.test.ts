import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createCalcQueue } from '../src/renderer/engine/pine/calcQueue.js';

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe('Pine calc queue', () => {
  it('runs again after a run that finished', async () => {
    const q = createCalcQueue<number>({ minGapMs: 1000, maxGapMs: 5000 });
    let calls = 0;
    const req = () => ({ run: () => ++calls, throttleKey: () => null });
    assert.equal(await q.schedule('a', req()), 1);
    assert.equal(await q.schedule('a', req()), 2);
    assert.equal(await q.schedule('a', req()), 3);
  });

  it('keeps one run in flight and runs only the latest waiting request', async () => {
    const q = createCalcQueue<string>({ minGapMs: 0, maxGapMs: 0 });
    const gate = deferred<void>();
    let active = 0;
    let maxActive = 0;
    const ran: string[] = [];
    const req = (name: string, wait?: Promise<void>) => ({
      run: async () => {
        active++;
        maxActive = Math.max(maxActive, active);
        ran.push(name);
        if (wait) await wait;
        active--;
        return name;
      },
      throttleKey: () => null,
    });

    const first = q.schedule('a', req('first', gate.promise));
    await new Promise((r) => setTimeout(r, 0));
    const second = q.schedule('a', req('second'));
    const third = q.schedule('a', req('third'));
    gate.resolve();

    assert.equal(await first, 'first');
    assert.equal(await second, 'third');
    assert.equal(await third, 'third');
    assert.deepEqual(ran, ['first', 'third']);
    assert.equal(maxActive, 1);
  });

  it('spaces out runs that keep the same throttle key', async () => {
    let clock = 0;
    const slept: number[] = [];
    const q = createCalcQueue<number>({
      minGapMs: 1000,
      maxGapMs: 5000,
      now: () => clock,
      sleep: async (ms) => {
        slept.push(ms);
        clock += ms;
      },
    });
    const req = (key: string | null, cost: number) => ({
      run: () => {
        clock += cost;
        return cost;
      },
      throttleKey: () => key,
    });

    await q.schedule('a', req('bars', 300));
    await q.schedule('a', req('bars', 300));
    assert.deepEqual(slept, [1000]);

    // A new bar (another key) runs at once; a slow run waits twice its time, at most 5 s.
    await q.schedule('a', req('bars+1', 4000));
    await q.schedule('a', req('bars+1', 10));
    assert.deepEqual(slept, [1000, 5000]);

    // Scripts that update incrementally are never held back.
    await q.schedule('b', req(null, 10));
    await q.schedule('b', req(null, 10));
    assert.deepEqual(slept, [1000, 5000]);
  });
});
