import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createCalcQueue, type CalcQueueOptions } from '../src/renderer/engine/pine/calcQueue.js';

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** A queue on a manual clock: each run costs `cost` ms and returns how many runs there were. */
function setup(options: Partial<CalcQueueOptions> = {}) {
  const env = {
    clock: 0,
    cost: 0,
    runs: 0,
    reruns: 0,
    key: 'bar 1',
    visible: true,
    timer: null as { fn: () => void; ms: number } | null,
  };
  const q = createCalcQueue<number | 'blank'>({
    maxShare: 0.05,
    maxGapMs: 15_000,
    lightMs: 10,
    now: () => env.clock,
    setTimer: (fn, ms) => {
      env.timer = { fn, ms };
      return () => (env.timer = null);
    },
    ...options,
  });
  const tick = (id = 'a') =>
    q.schedule(id, {
      run: () => {
        env.clock += env.cost;
        return ++env.runs;
      },
      key: () => env.key,
      visible: () => env.visible,
      blank: () => 'blank',
      rerun: () => env.reruns++,
    });
  return { env, q, tick };
}

describe('script calc queue', () => {
  it('keeps one run in flight and runs only the latest waiting request', async () => {
    const q = createCalcQueue<string>({ maxShare: 1, maxGapMs: 0, lightMs: 10 });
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
      key: () => 'bar',
      visible: () => true,
      blank: () => '',
      rerun: () => undefined,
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

  it('holds a heavy script to its share and answers with the last value meanwhile', async () => {
    const { env, tick } = setup();
    env.cost = 100;
    assert.equal(await tick(), 1);
    assert.equal(await tick(), 2);
    // 100 ms at 5% of a core: 1900 ms of rest. The answer comes at once, a timer asks again.
    assert.equal(await tick(), 2);
    assert.equal(await tick(), 2);
    assert.equal(env.timer?.ms, 1900);
    env.clock += 1900;
    env.timer!.fn();
    assert.equal(env.reruns, 1);
    assert.equal(await tick(), 3);
  });

  it('never rests longer than the limit', async () => {
    const { env, tick } = setup();
    env.cost = 4000;
    await tick();
    await tick();
    await tick();
    assert.equal(env.timer?.ms, 15_000);
  });

  it('runs at once on a new bar', async () => {
    const { env, tick } = setup();
    env.cost = 100;
    await tick();
    await tick();
    assert.equal(await tick(), 2);
    env.key = 'bar 2';
    assert.equal(await tick(), 3);
    assert.equal(env.timer, null);
  });

  it('does not hold one slow run against a script whose ticks are cheap', async () => {
    const { env, tick } = setup();
    env.cost = 800;
    await tick();
    env.cost = 0;
    assert.equal(await tick(), 2);
    assert.equal(await tick(), 3);
    assert.equal(await tick(), 4);
  });

  it('stops a heavy script out of sight and catches up when it is shown', async () => {
    const { env, q, tick } = setup();
    env.cost = 100;
    env.visible = false;
    assert.equal(await tick(), 1); // the first run tells what it costs
    assert.equal(await tick(), 1);
    env.clock += 60_000;
    assert.equal(await tick(), 1);
    env.key = 'bar 2';
    assert.equal(await tick(), 'blank'); // the old value no longer lines up with the bars
    assert.equal(env.timer, null);
    q.resume();
    assert.equal(env.reruns, 0); // still out of sight

    env.visible = true;
    q.resume();
    assert.equal(env.reruns, 1);
    assert.equal(await tick(), 2);
    q.resume();
    assert.equal(env.reruns, 1);
  });

  it('catches up at once on the same bar, however recent the last run', async () => {
    const { env, tick } = setup();
    env.cost = 100;
    await tick();
    await tick();
    env.visible = false;
    assert.equal(await tick(), 2);
    env.visible = true;
    assert.equal(await tick(), 3);
  });

  it('keeps light scripts running out of sight', async () => {
    const { env, tick } = setup();
    env.cost = 5;
    env.visible = false;
    for (let i = 1; i <= 4; i++) {
      assert.equal(await tick(), i);
      env.clock += 1000;
    }
  });

  it('cancels the pending rerun of a dropped script', async () => {
    const { env, q, tick } = setup();
    env.cost = 100;
    await tick();
    await tick();
    await tick();
    assert.ok(env.timer);
    q.drop('a');
    assert.equal(env.timer, null);
  });
});
