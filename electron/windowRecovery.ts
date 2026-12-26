import { app, powerMonitor, screen, type BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Keeps every app window painting across lid-close / screen-off / lock.
 *
 * This laptop only has Modern Standby (S0): closing the lid turns the screen
 * off and locks, but usually fires no suspend/resume. Chromium can then think
 * the window is occluded, stop painting it, and never recover, which leaves a
 * white window. Separately the GPU or renderer process can die. This records
 * every such event to `logs/lifecycle.log` and repaints, re-shows or reloads.
 */
export function attachWindowRecovery(
  getWindows: () => BrowserWindow[],
  opts: { logDir: string; onBeforeReload: (win: BrowserWindow) => void },
): void {
  const logFile = path.join(opts.logDir, 'lifecycle.log');
  const log = (msg: string) => {
    try {
      fs.mkdirSync(opts.logDir, { recursive: true });
      fs.appendFileSync(logFile, `${new Date().toISOString()} ${msg}\n`);
    } catch {
      // logging must never break recovery
    }
  };
  log(`app start pid=${process.pid} electron=${process.versions.electron}`);

  const lastReloadAt = new WeakMap<BrowserWindow, number>();
  const reload = (win: BrowserWindow, why: string) => {
    if (win.isDestroyed()) return;
    const now = Date.now();
    // A page that crashes on load would otherwise reload forever.
    if (now - (lastReloadAt.get(win) ?? 0) < 10_000) {
      log(`reload skipped (${why}): last reload was <10s ago`);
      return;
    }
    lastReloadAt.set(win, now);
    log(`reload (${why})`);
    // Never reload from inside a navigation / process event: Chromium CHECKs on
    // re-entrant navigation and takes the whole app down (seen 2026-12-08).
    setTimeout(() => {
      if (win.isDestroyed()) return;
      opts.onBeforeReload(win);
      win.webContents.reload();
    }, 0);
  };

  /**
   * A renderer that stopped answering cannot be reloaded safely; kill it and
   * let `render-process-gone` bring the page back.
   */
  const killHungRenderer = (win: BrowserWindow, why: string) => {
    log(`kill hung renderer (${why})`);
    win.webContents.forcefullyCrashRenderer();
  };

  type PageState = { root: number; visibility: string };
  const readPage = async (win: BrowserWindow, timeoutMs = 5_000): Promise<PageState | null> => {
    const result = await Promise.race([
      win.webContents
        .executeJavaScript(
          '({ root: document.getElementById("root")?.childElementCount ?? 0, visibility: document.visibilityState })',
          true,
        )
        .catch(() => null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
    return result as PageState | null;
  };

  let probing = false;
  const probe = async (why: string) => {
    // restore, unlock and unresponsive often fire together: check once.
    if (probing) return;
    probing = true;
    try {
      for (const win of getWindows()) {
        if (!win.isDestroyed()) await probeWindow(win, why);
      }
    } finally {
      probing = false;
    }
  };

  /** True when the window's last frame is one flat color: nothing was drawn. */
  const isBlankFrame = async (win: BrowserWindow): Promise<boolean> => {
    const image = await win.webContents.capturePage().catch(() => null);
    if (!image || image.isEmpty()) return true;
    const { width, height } = image.getSize();
    const bitmap = image.toBitmap();
    const at = (x: number, y: number) => {
      const i = (Math.floor(y) * width + Math.floor(x)) * 4;
      return bitmap.readUInt32LE(i);
    };
    const first = at(0, 0);
    for (let gy = 1; gy < 16; gy++) {
      for (let gx = 1; gx < 16; gx++) {
        if (at((gx * width) / 16, (gy * height) / 16) !== first) return false;
      }
    }
    return true;
  };

  /**
   * Check the page after the screen comes back: kill a hung page, reload a dead
   * or blank one, re-show a window Chromium still treats as hidden.
   */
  const probeWindow = async (win: BrowserWindow, why: string) => {
    const wc = win.webContents;
    if (wc.isCrashed()) {
      log(`probe ${why}: renderer crashed`);
      reload(win, `${why}: renderer crashed`);
      return;
    }
    let page = await readPage(win);
    if (!page) {
      // It may just be working through a backlog; give it a while longer.
      log(`probe ${why}: no answer in 5s, waiting`);
      page = await readPage(win, 15_000);
    }
    if (win.isDestroyed()) return;
    const shown = win.isVisible() && !win.isMinimized();
    log(
      `probe ${why}: page=${page ? `root=${page.root} visibility=${page.visibility}` : 'no answer'} ` +
        `window=${shown ? 'shown' : win.isMinimized() ? 'minimized' : 'hidden'}`,
    );
    if (!page) {
      killHungRenderer(win, why);
      return;
    }
    if (page.root <= 0) {
      reload(win, `${why}: page empty`);
      return;
    }
    if (shown && page.visibility === 'hidden') {
      // Chromium still believes the window is covered: make Windows re-show it.
      log(`reshow (${why})`);
      const focused = win.isFocused();
      win.hide();
      win.show();
      if (!focused) win.blur();
    }
    wc.invalidate();
    if (shown) {
      // The page answers but the window may still show nothing (lost GPU frame).
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      if (!win.isDestroyed() && (await isBlankFrame(win))) reload(win, `${why}: blank frame`);
    }
  };

  /**
   * Heartbeat: a lid closed without minimizing fires no window event, and a hung page gets no
   * input to trip `unresponsive`. Minimized windows count too: a page that hangs in the
   * background judges no alerts, and would come back blank.
   * A round that spans a system sleep proves nothing, so it is skipped.
   */
  const WATCHDOG_MS = 30_000;
  const HUNG_AFTER_MS = 20_000;
  let lastTick = Date.now();
  setInterval(async () => {
    const now = Date.now();
    const slept = now - lastTick > WATCHDOG_MS * 2;
    lastTick = now;
    if (slept || probing) return;
    for (const win of getWindows()) {
      if (win.isDestroyed() || win.webContents.isCrashed()) continue;
      // Not shown yet: still loading.
      if (!win.isVisible() && !win.isMinimized()) continue;
      const startedAt = Date.now();
      const page = await readPage(win, HUNG_AFTER_MS);
      if (page || win.isDestroyed() || probing) continue;
      if (Date.now() - startedAt > HUNG_AFTER_MS + 5_000) continue; // the system slept while waiting
      log(`watchdog: page silent for ${HUNG_AFTER_MS / 1000}s${win.isMinimized() ? ' (minimized)' : ''}`);
      killHungRenderer(win, 'watchdog');
    }
  }, WATCHDOG_MS).unref();

  const scheduleProbe = (why: string, delayMs: number) => {
    setTimeout(() => void probe(why), delayMs);
  };

  const attachToWindow = (win: BrowserWindow) => {
    const wc = win.webContents;
    wc.on('render-process-gone', (_e, details) => {
      log(`render-process-gone reason=${details.reason} exitCode=${details.exitCode}`);
      if (details.reason !== 'clean-exit') reload(win, `renderer ${details.reason}`);
    });
    wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
      if (!isMainFrame || code === -3 /* ABORTED: superseded navigation */) return;
      log(`did-fail-load code=${code} ${desc} ${url}`);
      setTimeout(() => reload(win, `load failed ${code}`), 2_000);
    });
    wc.on('did-start-navigation', (details) => {
      // Covers F5 and Vite full reloads: the old page's subscriptions die with it.
      if (details.isMainFrame && !details.isSameDocument) opts.onBeforeReload(win);
    });
    wc.on('console-message', (event) => {
      const e = event as unknown as { level?: string; message?: string };
      if (e.level === 'error') log(`console.error ${String(e.message).slice(0, 500)}`);
    });
    win.on('unresponsive', () => {
      // Also covers a lid closed with the window left open: no restore fires then.
      log('window unresponsive');
      scheduleProbe('unresponsive', 0);
    });
    win.on('responsive', () => log('window responsive'));
    win.on('restore', () => scheduleProbe('restore', 500));
  };

  app.on('browser-window-created', (_e, win) => attachToWindow(win));
  for (const existing of getWindows()) attachToWindow(existing);

  app.on('child-process-gone', (_e, details) => {
    log(`child-process-gone type=${details.type} reason=${details.reason} exitCode=${details.exitCode}`);
    if (details.type === 'GPU' && details.reason !== 'clean-exit') {
      // Give Chromium a moment to bring up a new GPU process, then check the page.
      scheduleProbe('gpu gone', 3_000);
    }
  });

  powerMonitor.on('suspend', () => log('suspend'));
  powerMonitor.on('resume', () => {
    log('resume');
    scheduleProbe('resume', 3_000);
  });
  powerMonitor.on('lock-screen', () => log('lock-screen'));
  powerMonitor.on('unlock-screen', () => {
    log('unlock-screen');
    scheduleProbe('unlock', 1_000);
  });

  const onDisplayChange = (what: string) => {
    log(`display ${what}`);
    scheduleProbe(`display ${what}`, 1_500);
  };
  screen.on('display-added', () => onDisplayChange('added'));
  screen.on('display-removed', () => onDisplayChange('removed'));
  screen.on('display-metrics-changed', (_e, _d, changed) => onDisplayChange(`changed ${changed.join(',')}`));
}
