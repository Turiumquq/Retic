import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createAlertLiveFeed, type LiveSeries } from '../src/renderer/engine/alertLiveFeed.js';
import type { Candle, Instrument } from '../src/shared/types.js';

const bar = (timestamp: number, close: number, high = close, low = close): Candle => ({
  timestamp,
  open: close,
  high,
  low,
  close,
  volume: 1,
});
const eth: LiveSeries = {
  key: 'ETH|5m',
  instrument: { id: 'ETH' } as Instrument,
  timeframe: '5m',
  fqt: 1,
};
const SUB = 'alert:ETH|5m';

function setup() {
  const env = { clock: 0, cost: 0, log: [] as string[], judged: [] as Candle[][] };
  let timers: Array<{ at: number; fn: () => void }> = [];
  const feed = createAlertLiveFeed({
    subscribe: (id) => env.log.push(`sub ${id}`),
    unsubscribe: (id) => env.log.push(`unsub ${id}`),
    refresh: (key) => env.log.push(`refresh ${key}`),
    judge: async (_key, bars) => {
      env.judged.push(bars);
      env.clock += env.cost;
    },
    now: () => env.clock,
    setTimer: (fn, ms) => {
      const timer = { at: env.clock + ms, fn };
      timers.push(timer);
      return () => (timers = timers.filter((t) => t !== timer));
    },
  });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const advance = async (ms: number) => {
    env.clock += ms;
    const due = timers.filter((t) => t.at <= env.clock);
    timers = timers.filter((t) => t.at > env.clock);
    for (const t of due) t.fn();
    await settle();
  };
  return { env, feed, advance, settle, timerCount: () => timers.length };
}

describe('alert live feed', () => {
  it('follows each wanted series once and lets go of the rest', () => {
    const { env, feed } = setup();
    feed.sync([eth, eth]);
    feed.sync([eth]);
    assert.deepEqual(env.log, [`sub ${SUB}`, 'refresh ETH|5m']);
    feed.sync([{ ...eth, fqt: 0 }]);
    assert.deepEqual(env.log.slice(2), [`unsub ${SUB}`, `sub ${SUB}`, 'refresh ETH|5m']);
    feed.sync([]);
    assert.equal(env.log.at(-1), `unsub ${SUB}`);
  });

  it('judges a push at once, then at most once a second on the latest price', async () => {
    const { env, feed, advance, settle } = setup();
    feed.sync([eth]);
    feed.onCandle(SUB, bar(2, 10));
    assert.equal(env.judged.length, 0); // no history yet
    feed.seed(eth.key, [bar(1, 9), bar(2, 10)]);

    feed.onCandle(SUB, bar(2, 11, 11, 10));
    await settle();
    assert.equal(env.judged.length, 1);
    assert.deepEqual(env.judged[0].map((b) => b.close), [9, 11]);

    feed.onCandle(SUB, bar(2, 15, 15, 10));
    feed.onCandle(SUB, bar(2, 12, 15, 10));
    await settle();
    assert.equal(env.judged.length, 1);
    await advance(1000);
    assert.equal(env.judged.length, 2);
    assert.equal(env.judged[1][1].close, 12);
    assert.equal(env.judged[1][1].high, 15);
    await advance(5000);
    assert.equal(env.judged.length, 2); // nothing new
  });

  it('judges heavy scripts less often', async () => {
    const { env, feed, advance, settle } = setup();
    env.cost = 200;
    feed.sync([eth]);
    feed.seed(eth.key, [bar(1, 9), bar(2, 10)]);
    feed.onCandle(SUB, bar(2, 11));
    await settle();
    feed.onCandle(SUB, bar(2, 12));
    await advance(3900);
    assert.equal(env.judged.length, 1);
    await advance(100);
    assert.equal(env.judged.length, 2);
  });

  it('adds a new bar and asks for the final values of the one that ended', async () => {
    const { env, feed, advance, settle } = setup();
    feed.sync([eth]);
    feed.seed(eth.key, [bar(1, 9), bar(2, 10)]);
    feed.onCandle(SUB, bar(2, 11));
    await settle();
    env.log.length = 0;
    feed.onCandle(SUB, bar(3, 12));
    await advance(1000);
    assert.deepEqual(env.judged.at(-1)!.map((b) => b.timestamp), [1, 2, 3]);
    assert.deepEqual(env.log, []);
    await advance(500);
    assert.deepEqual(env.log, ['refresh ETH|5m']);
    feed.onCandle(SUB, bar(2, 99)); // late push of the old bar
    await advance(2000);
    assert.equal(env.judged.at(-1)!.at(-1)!.timestamp, 3);
  });

  it('asks again, a few times at most, while the fetched bars lack the newest one', async () => {
    const { env, feed, advance, timerCount } = setup();
    const old = [bar(1, 9), bar(2, 10)];
    feed.sync([eth]);
    feed.seed(eth.key, old);
    feed.onCandle(SUB, bar(3, 12));
    await advance(1500);
    env.log.length = 0;
    for (let i = 0; i < 6; i++) {
      feed.seed(eth.key, old);
      await advance(2000);
    }
    assert.equal(env.log.length, 3);
    feed.onCandle(SUB, bar(4, 12));
    await advance(1500);
    feed.seed(eth.key, [...old, bar(3, 12), bar(4, 12)]);
    await advance(2000);
    assert.equal(env.log.length, 4);
    assert.equal(timerCount(), 0);
  });

  it('keeps the newest price when older bars are fetched, unless the stream went quiet', () => {
    const { env, feed } = setup();
    feed.sync([eth]);
    feed.seed(eth.key, [bar(1, 9), bar(2, 10)]);
    feed.onCandle(SUB, bar(2, 13, 14, 10));
    const seeded = (bars: Candle[]) => {
      feed.seed(eth.key, bars);
      return feed.bars(eth.key)!;
    };
    const merged = seeded([bar(1, 9), bar(2, 11, 12, 9)]).at(-1)!;
    assert.deepEqual([merged.close, merged.high, merged.low], [13, 14, 9]);
    env.clock += 60_000;
    const quiet = seeded([bar(1, 9), bar(2, 11, 12, 9)]).at(-1)!;
    assert.deepEqual([quiet.close, quiet.high, quiet.low], [11, 14, 9]);
    assert.equal(seeded([bar(2, 11), bar(3, 20)]).at(-1)!.close, 20);
  });

  it('never goes back to older bars when a fetch lags the stream', () => {
    const { env, feed } = setup();
    feed.sync([eth]);
    feed.seed(eth.key, [bar(1, 9), bar(2, 10)]);
    feed.onCandle(SUB, bar(3, 12));
    feed.onCandle(SUB, bar(4, 13));
    env.clock += 60_000;
    feed.seed(eth.key, [bar(1, 9), bar(2, 10.5)]);
    assert.deepEqual(feed.bars(eth.key)!.map((b) => [b.timestamp, b.close]), [[1, 9], [2, 10.5], [3, 12], [4, 13]]);
  });

  it('starts over after a reset and stops timers when no longer wanted', async () => {
    const { env, feed, settle, timerCount } = setup();
    feed.sync([eth]);
    feed.seed(eth.key, [bar(1, 9), bar(2, 10)]);
    feed.onReset(SUB);
    assert.equal(env.log.at(-1), 'refresh ETH|5m');
    feed.onCandle(SUB, bar(2, 11));
    await settle();
    assert.equal(env.judged.length, 0);
    feed.seed(eth.key, [bar(1, 9), bar(2, 10)]);
    feed.onCandle(SUB, bar(2, 12));
    await settle();
    feed.onCandle(SUB, bar(3, 13));
    assert.equal(timerCount(), 2);
    feed.sync([]);
    assert.equal(timerCount(), 0);
  });
});
