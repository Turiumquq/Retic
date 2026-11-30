import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createBackdropDismissHandlers,
  type BackdropMouseEventLike,
} from '../src/renderer/utils/useDismiss.js';

function makeEvent(
  target: object,
  currentTarget: object,
  button = 0,
): BackdropMouseEventLike & { stopped: boolean } {
  const ev = {
    button,
    target,
    currentTarget,
    stopped: false,
    stopPropagation() {
      ev.stopped = true;
    },
  };
  return ev;
}

describe('createBackdropDismissHandlers', () => {
  it('calls onClose once for a normal primary click on the backdrop', () => {
    const backdrop = { name: 'backdrop' };
    const armedRef = { current: false };
    let closeCount = 0;
    const handlers = createBackdropDismissHandlers(armedRef, () => {
      closeCount += 1;
    });

    handlers.onMouseDownCapture(makeEvent(backdrop, backdrop, 0));
    handlers.onMouseUpCapture(makeEvent(backdrop, backdrop, 0));
    handlers.onClick(makeEvent(backdrop, backdrop, 0));

    assert.equal(closeCount, 1);
    assert.equal(armedRef.current, false);
  });

  it('does NOT close when drag-selecting from a child input out onto the backdrop', () => {
    const backdrop = { name: 'backdrop' };
    const childInput = { name: 'input' };
    const armedRef = { current: false };
    let closeCount = 0;
    const handlers = createBackdropDismissHandlers(armedRef, () => {
      closeCount += 1;
    });

    handlers.onMouseDownCapture(makeEvent(childInput, backdrop, 0));
    handlers.onMouseUpCapture(makeEvent(backdrop, backdrop, 0));
    handlers.onClick(makeEvent(backdrop, backdrop, 0));

    assert.equal(closeCount, 0);
    assert.equal(armedRef.current, false);
  });

  it('does NOT close when pressing on backdrop and releasing inside the modal card', () => {
    const backdrop = { name: 'backdrop' };
    const childCard = { name: 'card' };
    const armedRef = { current: false };
    let closeCount = 0;
    const handlers = createBackdropDismissHandlers(armedRef, () => {
      closeCount += 1;
    });

    handlers.onMouseDownCapture(makeEvent(backdrop, backdrop, 0));
    handlers.onMouseUpCapture(makeEvent(childCard, backdrop, 0));
    handlers.onClick(makeEvent(backdrop, backdrop, 0));

    assert.equal(closeCount, 0);
    assert.equal(armedRef.current, false);
  });

  it('does NOT close on non-primary mouse button press on the backdrop', () => {
    const backdrop = { name: 'backdrop' };
    const armedRef = { current: false };
    let closeCount = 0;
    const handlers = createBackdropDismissHandlers(armedRef, () => {
      closeCount += 1;
    });

    handlers.onMouseDownCapture(makeEvent(backdrop, backdrop, 2));
    handlers.onMouseUpCapture(makeEvent(backdrop, backdrop, 2));
    handlers.onClick(makeEvent(backdrop, backdrop, 2));

    assert.equal(closeCount, 0);
    assert.equal(armedRef.current, false);
  });

  it('disarms after an interrupted backdrop press when a new drag starts inside a child', () => {
    const backdrop = { name: 'backdrop' };
    const childInput = { name: 'input' };
    const armedRef = { current: false };
    let closeCount = 0;
    const handlers = createBackdropDismissHandlers(armedRef, () => {
      closeCount += 1;
    });

    // Previous press started on backdrop and was released outside window (no mouseup/click on backdrop)
    handlers.onMouseDownCapture(makeEvent(backdrop, backdrop, 0));
    assert.equal(armedRef.current, true);

    // Subsequent drag starts inside child input and releases on backdrop
    handlers.onMouseDownCapture(makeEvent(childInput, backdrop, 0));
    handlers.onMouseUpCapture(makeEvent(backdrop, backdrop, 0));
    handlers.onClick(makeEvent(backdrop, backdrop, 0));

    assert.equal(closeCount, 0);
    assert.equal(armedRef.current, false);
  });

  it('stops mousedown propagation when stopMouseDownPropagation is enabled', () => {
    const backdrop = { name: 'backdrop' };
    const armedRef = { current: false };
    const handlers = createBackdropDismissHandlers(armedRef, () => {}, {
      stopMouseDownPropagation: true,
    });

    assert.ok(handlers.onMouseDown);
    const ev = makeEvent(backdrop, backdrop, 0);
    handlers.onMouseDown(ev);
    assert.equal(ev.stopped, true);
  });
});
