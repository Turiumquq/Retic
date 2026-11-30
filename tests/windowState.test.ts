import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_WINDOW_STATE,
  isBoundsVisibleOnDisplays,
  loadWindowState,
  saveWindowState,
} from '../electron/windowState.js';

describe('Window State Persistence Helpers', () => {
  it('saves and reloads normal bounds and isMaximized', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antitrade-winstate-'));
    const filePath = path.join(tmpDir, 'window-state.json');
    try {
      saveWindowState(filePath, {
        x: 120,
        y: 80,
        width: 1680,
        height: 980,
        isMaximized: true,
      });
      const loaded = loadWindowState(filePath, [
        { x: 0, y: 0, width: 1920, height: 1080 },
      ]);
      assert.deepEqual(loaded, {
        x: 120,
        y: 80,
        width: 1680,
        height: 980,
        isMaximized: true,
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('clamps undersized bounds to minimum 1024x640 and falls back on missing file', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antitrade-winstate-'));
    const filePath = path.join(tmpDir, 'window-state.json');
    try {
      assert.deepEqual(loadWindowState(filePath), DEFAULT_WINDOW_STATE);

      saveWindowState(filePath, {
        x: 50,
        y: 50,
        width: 600,
        height: 400,
        isMaximized: false,
      });
      const loaded = loadWindowState(filePath, [
        { x: 0, y: 0, width: 1920, height: 1080 },
      ]);
      assert.equal(loaded.width, 1024);
      assert.equal(loaded.height, 640);
      assert.equal(loaded.x, 50);
      assert.equal(loaded.y, 50);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('discards off-screen x/y coordinates when saved position is not visible on active displays', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antitrade-winstate-'));
    const filePath = path.join(tmpDir, 'window-state.json');
    try {
      saveWindowState(filePath, {
        x: 3200,
        y: 200,
        width: 1400,
        height: 900,
        isMaximized: false,
      });
      assert.equal(
        isBoundsVisibleOnDisplays(
          { x: 3200, y: 200, width: 1400, height: 900 },
          [{ x: 0, y: 0, width: 1920, height: 1040 }],
        ),
        false,
      );

      const loaded = loadWindowState(filePath, [
        { x: 0, y: 0, width: 1920, height: 1040 },
      ]);
      assert.equal(loaded.x, undefined);
      assert.equal(loaded.y, undefined);
      assert.equal(loaded.width, 1400);
      assert.equal(loaded.height, 900);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
