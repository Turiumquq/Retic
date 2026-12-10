import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { LiveBarBuffer, placeOlderBar } from '../src/renderer/utils/liveBars.js';

const b = (timestamp: number, close = timestamp) => ({ timestamp, close });

describe('live bars', () => {
  it('replaces an older bar in place', () => {
    const list = [b(1), b(2), b(3)];
    assert.equal(placeOlderBar(list, b(2, 20)), true);
    assert.deepEqual(list, [b(1), b(2, 20), b(3)]);
  });

  it('inserts a missing bar in time order', () => {
    const list = [b(1), b(2), b(5), b(6)];
    assert.equal(placeOlderBar(list, b(4)), true);
    assert.equal(placeOlderBar(list, b(3)), true);
    assert.deepEqual(list.map((x) => x.timestamp), [1, 2, 3, 4, 5, 6]);
  });

  it('leaves the last bar and anything before the first loaded bar alone', () => {
    const list = [b(2), b(3)];
    assert.equal(placeOlderBar(list, b(3, 30)), false);
    assert.equal(placeOlderBar(list, b(4)), false);
    assert.equal(placeOlderBar(list, b(1)), false);
    assert.equal(placeOlderBar([], b(1)), false);
    assert.deepEqual(list, [b(2), b(3)]);
  });

  it('keeps the newest copy of each bar, oldest first', () => {
    const buf = new LiveBarBuffer<{ timestamp: number; close: number }>();
    buf.add(b(5, 1));
    buf.add(b(3));
    buf.add(b(5, 2));
    assert.deepEqual(buf.drain(), [b(3), b(5, 2)]);
    assert.equal(buf.size, 0);
  });
});
