import { app, powerMonitor, type BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Keeps the main window alive across sleep / hibernate.
 *
 * After a long lid-closed sleep Windows can tear down the GPU device or kill the
 * renderer; Electron then leaves a blank window that never repaints on its own.
 * This watches for those cases, records them to `logs/lifecycle.log`, and
 * repaints or reloads the page.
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

  /** Ask the page to answer; reload if its process is gone or hung. */
  const probe = async (why: string) => {
    const win = getWindow();
    if (!win || win.isDestroyed()) return;
    const wc = win.webContents;
    if (wc.isCrashed()) {
      reload(`${why}: renderer crashed`);
      return;
    }
    const alive = await Promise.race([
      wc.executeJavaScript('document.getElementById("root")?.childElementCount ?? 0', true)
        .then((n: unknown) => (typeof n === 'number' ? n : 0))
        .catch(() => -1),
      new Promise<number>((resolve) => setTimeout(() => resolve(-2), 5_000)),
    ]);
    if (alive <= 0) {
      reload(`${why}: probe=${alive}`);
      return;
    }
    // The page is fine but its last frame may be stale after the GPU came back.
    win.webContents.invalidate();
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
      // Covers manual Ctrl+R and Vite full reloads: the old page's subscriptions die with it.
      if (details.isMainFrame && !details.isSameDocument) opts.onBeforeReload();
    });
    wc.on('console-message', (event) => {
      const e = event as unknown as { level?: string; message?: string };
      if (e.level === 'error') log(`console.error ${String(e.message).slice(0, 500)}`);
    });
    win.on('unresponsive', () => log('window unresponsive'));
    win.on('responsive', () => log('window responsive'));
  };

  app.on('browser-window-created', (_e, win) => attachToWindow(win));
  const existing = getWindow();
  if (existing) attachToWindow(existing);

  app.on('child-process-gone', (_e, details) => {
    log(`child-process-gone type=${details.type} reason=${details.reason} exitCode=${details.exitCode}`);
    if (details.type === 'GPU' && details.reason !== 'clean-exit') {
      // Give Chromium a moment to bring up a new GPU process, then check the page.
      setTimeout(() => void probe('gpu gone'), 3_000);
    }
  });

  powerMonitor.on('suspend', () => log('suspend'));
  powerMonitor.on('resume', () => {
    log('resume');
    setTimeout(() => void probe('resume'), 3_000);
  });
  powerMonitor.on('unlock-screen', () => setTimeout(() => void probe('unlock'), 1_000));
}
