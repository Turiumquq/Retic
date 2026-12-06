import { app, powerMonitor, screen, type BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Keeps the main window painting across lid-close / screen-off / lock.
 *
 * This laptop only has Modern Standby (S0): closing the lid turns the screen
 * off and locks, but usually fires no suspend/resume. Chromium can then think
 * the window is occluded, stop painting it, and never recover, which leaves a
 * white window. Separately the GPU or renderer process can die. This records
 * every such event to `logs/lifecycle.log` and repaints, re-shows or reloads.
 */
export function attachWindowRecovery(
  getWindow: () => BrowserWindow | null,
  opts: { logDir: string; onBeforeReload: () => void },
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

  let lastReloadAt = 0;
  const reload = (why: string) => {
    const win = getWindow();
    if (!win || win.isDestroyed()) return;
    const now = Date.now();
    // A page that crashes on load would otherwise reload forever.
    if (now - lastReloadAt < 10_000) {
      log(`reload skipped (${why}): last reload was <10s ago`);
      return;
    }
    lastReloadAt = now;
    log(`reload (${why})`);
    opts.onBeforeReload();
    win.webContents.reload();
  };

  type PageState = { root: number; visibility: string };
  const readPage = async (win: BrowserWindow): Promise<PageState | null> => {
    const result = await Promise.race([
      win.webContents
        .executeJavaScript(
          '({ root: document.getElementById("root")?.childElementCount ?? 0, visibility: document.visibilityState })',
          true,
        )
        .catch(() => null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 5_000)),
    ]);
    return result as PageState | null;
  };

  /**
   * Check the page after the screen comes back: reload a dead page, re-show a
   * window Chromium still treats as hidden, and repaint the rest.
   */
  const probe = async (why: string) => {
    const win = getWindow();
    if (!win || win.isDestroyed()) return;
    const wc = win.webContents;
    if (wc.isCrashed()) {
      log(`probe ${why}: renderer crashed`);
      reload(`${why}: renderer crashed`);
      return;
    }
    const page = await readPage(win);
    const shown = win.isVisible() && !win.isMinimized();
    log(
      `probe ${why}: page=${page ? `root=${page.root} visibility=${page.visibility}` : 'no answer'} ` +
        `window=${shown ? 'shown' : win.isMinimized() ? 'minimized' : 'hidden'}`,
    );
    if (!page || page.root <= 0) {
      reload(`${why}: page ${page ? 'empty' : 'not answering'}`);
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
  };

  const scheduleProbe = (why: string, delayMs: number) => {
    setTimeout(() => void probe(why), delayMs);
  };

  const attachToWindow = (win: BrowserWindow) => {
    const wc = win.webContents;
    wc.on('render-process-gone', (_e, details) => {
      log(`render-process-gone reason=${details.reason} exitCode=${details.exitCode}`);
      if (details.reason !== 'clean-exit') reload(`renderer ${details.reason}`);
    });
    wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
      if (!isMainFrame || code === -3 /* ABORTED: superseded navigation */) return;
      log(`did-fail-load code=${code} ${desc} ${url}`);
      setTimeout(() => reload(`load failed ${code}`), 2_000);
    });
    wc.on('did-start-navigation', (details) => {
      // Covers F5 and Vite full reloads: the old page's subscriptions die with it.
      if (details.isMainFrame && !details.isSameDocument) opts.onBeforeReload();
    });
    wc.on('console-message', (event) => {
      const e = event as unknown as { level?: string; message?: string };
      if (e.level === 'error') log(`console.error ${String(e.message).slice(0, 500)}`);
    });
    win.on('unresponsive', () => log('window unresponsive'));
    win.on('responsive', () => log('window responsive'));
    win.on('restore', () => scheduleProbe('restore', 500));
  };

  app.on('browser-window-created', (_e, win) => attachToWindow(win));
  const existing = getWindow();
  if (existing) attachToWindow(existing);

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
