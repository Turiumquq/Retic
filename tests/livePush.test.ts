import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createLivePusher, LIVE_PUSH_GAP_MS } from '../electron/livePush.js';
import type { Candle, LiveBatch, LiveItem, OrderBookUpdate, Quote } from '../src/shared/types.js';

const bar = (subId: string, timestamp: number, close: number): LiveItem => ({
  channel: 'market:kline-update',
  payload: { subId, candle: { timestamp, open: 1, high: 1, low: 1, close, volume: 1 } as Candle },
});
const quote = (id: string, price: number, extra: Partial<Quote> = {}): LiveItem => ({
  channel: 'market:quote-update',
  payload: { id, price, ...extra } as Quote,
});
const book = (subId: string, message: string): LiveItem => ({
  channel: 'market:orderbook-update',
  payload: { subId, status: 'error', message } as OrderBookUpdate,
});

function setup() {
  const sent: LiveBatch[] = [];
  let clock = 0;
  let timers: Array<{ at: number; fn: () => void }> = [];
  const pusher = createLivePusher({
    send: (batch) => sent.push(batch),
    setTimer: (fn, ms) => {
      const timer = { at: clock + ms, fn };
      timers.push(timer);
      return () => (timers = timers.filter((t) => t !== timer));
    },
  });
  const advance = (ms: number) => {
    clock += ms;
    const due = timers.filter((t) => t.at <= clock);
    timers = timers.filter((t) => t.at > clock);
    for (const t of due) t.fn();
  };
  const items = (i: number) => sent[i].items;
  return { pusher, sent, items, advance };
}

describe('live pushes to a window', () => {
  it('sends the bar and the quote of one tick together', () => {
    const { pusher, sent, items, advance } = setup();
    pusher.push(bar('a', 1, 10));
    pusher.push(quote('BTC', 10));
    advance(0);
    assert.equal(sent.length, 1);
    assert.deepEqual(items(0).map((i) => i.channel), ['market:kline-update', 'market:quote-update']);
  });

  it('never has more than one batch waiting in a page that does not answer', () => {
    const { pusher, sent, items, advance } = setup();
    for (let i = 0; i < 10_000; i++) {
      pusher.push(bar('a', 1, i));
      pusher.push(quote('BTC', i));
      pusher.push(book('b', String(i)));
      advance(50);
    }
    assert.equal(sent.length, 1);

    pusher.received(sent[0].seq);
    advance(LIVE_PUSH_GAP_MS);
    assert.equal(sent.length, 2);
    assert.deepEqual(items(1), [bar('a', 1, 9999), quote('BTC', 9999), book('b', '9999')]);
  });

  it('keeps every bar, so a page that fell behind has no holes', () => {
    const { pusher, sent, items, advance } = setup();
    pusher.push(quote('BTC', 1));
    advance(0);
    for (const t of [1, 2, 2, 3]) pusher.push(bar('a', t, t));
    pusher.received(sent[0].seq);
    advance(LIVE_PUSH_GAP_MS);
    assert.deepEqual(items(1), [bar('a', 1, 1), bar('a', 2, 2), bar('a', 3, 3)]);
  });

  it('rests between batches', () => {
    const { pusher, sent, advance } = setup();
    pusher.push(quote('BTC', 1));
    advance(0);
    pusher.received(sent[0].seq);
    pusher.push(quote('BTC', 2));
    advance(LIVE_PUSH_GAP_MS - 1);
    assert.equal(sent.length, 1);
    advance(1);
    assert.equal(sent.length, 2);
  });

  it('keeps a full quote behind the price-only ones that follow it', () => {
    const { pusher, items, advance } = setup();
    pusher.push(quote('BTC', 1, { priceOnly: true }));
    pusher.push(quote('BTC', 2));
    pusher.push(quote('BTC', 3, { priceOnly: true }));
    advance(0);
    assert.deepEqual(items(0), [quote('BTC', 2), quote('BTC', 3, { priceOnly: true })]);
  });

  it('drops what waits for a subscription when it ends or its series starts over', () => {
    const { pusher, items, advance } = setup();
    pusher.push(bar('a', 1, 1));
    pusher.push(bar('b', 1, 1));
    pusher.push(bar('c', 1, 1));
    pusher.drop('a');
    pusher.push({ channel: 'market:kline-reset', payload: { subId: 'b' } });
    pusher.push(bar('b', 2, 2));
    advance(0);
    assert.deepEqual(items(0), [
      bar('c', 1, 1),
      { channel: 'market:kline-reset', payload: { subId: 'b' } },
      bar('b', 2, 2),
    ]);
  });

  it('starts over after a reload and ignores the old page', () => {
    const { pusher, sent, items, advance } = setup();
    pusher.push(quote('BTC', 1));
    advance(0);
    pusher.push(quote('BTC', 2));
    pusher.reset();
    pusher.push(quote('ETH', 3));
    advance(0);
    assert.deepEqual(items(1), [quote('ETH', 3)]);

    pusher.push(quote('ETH', 4));
    pusher.received(sent[0].seq);
    advance(LIVE_PUSH_GAP_MS);
    assert.equal(sent.length, 2);
  });
});
