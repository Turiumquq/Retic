import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const LOG_MAX_BYTES = 5 * 1024 * 1024;
const UNAVAILABLE_COOLDOWN_MS = 30_000;
const SPAWN_WAIT_TIMEOUT_MS = 4_000;

/**
 * Runs mt5-gateway/supervisor.py as a hidden background process.
 * The supervisor starts uvicorn and kills/restarts it if it freezes (the MT5
 * Python extension can hang while holding the GIL, e.g. when the MT5 terminal
 * restarts). Output goes to mt5-gateway/logs/gateway.log instead of an unread
 * pipe, which would otherwise fill up and block the gateway.
 */
export interface Mt5GatewayProcessOptions {
  /** python.exe shipped with the installer; the system `python` when it is missing (dev). */
  bundledPython?: string;
  /** Where cache.db and logs/ go; the gateway folder itself is replaced on update. */
  dataDir?: string;
}

export class Mt5GatewayProcessManager {
  private readonly gatewayDir: string;
  private readonly dataDir: string;
  private readonly bundledPython: string | undefined;
  private child: ChildProcess | null = null;
  private activePort: string | null = null;
  private inFlight: Promise<boolean> | null = null;
  private lastSpawnAttemptAt = 0;
  private unavailableUntil = 0;

  constructor(gatewayDir: string, options?: Mt5GatewayProcessOptions) {
    this.gatewayDir = gatewayDir;
    this.dataDir = options?.dataDir ?? gatewayDir;
    this.bundledPython = options?.bundledPython;
  }

  get logPath(): string {
    return path.join(this.dataDir, 'logs', 'gateway.log');
  }

  clearCooldown(): void {
    this.unavailableUntil = 0;
    this.lastSpawnAttemptAt = 0;
  }

  async ensureRunning(
    gatewayUrl: string,
    enabled: boolean,
    autoStart: boolean,
    force = false,
  ): Promise<boolean> {
    if (!enabled || !autoStart) {
      this.unavailableUntil = 0;
      this.stop();
      return false;
    }

    if (!force && Date.now() < this.unavailableUntil) {
      return false;
    }

    if (this.inFlight) {
      return this.inFlight;
    }

    this.inFlight = this._ensureRunningInternal(gatewayUrl, force).finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  private async _ensureRunningInternal(gatewayUrl: string, force: boolean): Promise<boolean> {
    let parsed: URL;
    try {
      parsed = new URL(gatewayUrl.trim());
    } catch {
      return false;
    }

    const host = parsed.hostname.toLowerCase();
    if (host !== '127.0.0.1' && host !== 'localhost') {
      return false;
    }

    const port = parsed.port || (parsed.protocol === 'https:' ? '443' : '80');
    const baseUrl = parsed.origin;

    if (await this.isAlive(baseUrl)) {
      this.unavailableUntil = 0;
      return true;
    }

    // Our supervisor is already running: avoid blocking every caller for seconds
    // while uvicorn is restarting or crashing; back off so free sources take over.
    if (this.isChildRunning() && this.activePort === port) {
      this.unavailableUntil = Date.now() + UNAVAILABLE_COOLDOWN_MS;
      return false;
    }

    const now = Date.now();
    if (!force && now - this.lastSpawnAttemptAt < UNAVAILABLE_COOLDOWN_MS) {
      this.unavailableUntil = now + UNAVAILABLE_COOLDOWN_MS;
      return false;
    }
    this.lastSpawnAttemptAt = now;

    this.stop();

    const supervisorPath = path.join(this.gatewayDir, 'supervisor.py');
    const serverPath = path.join(this.gatewayDir, 'server.py');
    if (!fs.existsSync(serverPath)) {
      this.unavailableUntil = Date.now() + UNAVAILABLE_COOLDOWN_MS;
      return false;
    }
    // -u: the embeddable Python ignores PYTHONUNBUFFERED (its ._pth implies -I).
    const args = fs.existsSync(supervisorPath)
      ? ['-u', 'supervisor.py']
      : [
          '-u',
          '-m',
          'uvicorn',
          'server:app',
          '--app-dir',
          this.gatewayDir,
          '--host',
          '127.0.0.1',
          '--port',
          String(port),
        ];

    const pythonExe =
      this.bundledPython && fs.existsSync(this.bundledPython) ? this.bundledPython : 'python';
    const cacheDbPath = path.join(this.dataDir, 'cache.db');
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
    } catch {
      // ignore
    }

    let logFd: number | null = null;
    try {
      logFd = this.openLog();
      const proc = spawn(pythonExe, args, {
        cwd: this.gatewayDir,
        windowsHide: true,
        stdio: logFd === null ? 'ignore' : ['ignore', logFd, logFd],
        env: {
          ...process.env,
          PYTHONUNBUFFERED: '1',
          MT5_GATEWAY_HOST: '127.0.0.1',
          MT5_GATEWAY_PORT: String(port),
          MT5_CACHE_DB: cacheDbPath,
          // Supervisor exits (and stops the gateway) if the app dies without cleanup.
          MT5_SUPERVISOR_PARENT_PID: String(process.pid),
        },
      });
      this.child = proc;
      this.activePort = port;

      const clear = () => {
        if (this.child === proc) {
          this.child = null;
          this.activePort = null;
        }
      };
      proc.on('exit', clear);
      proc.on('error', clear);

      const alive = await this.waitUntilAlive(baseUrl, SPAWN_WAIT_TIMEOUT_MS);
      if (alive) {
        this.unavailableUntil = 0;
      } else {
        this.unavailableUntil = Date.now() + UNAVAILABLE_COOLDOWN_MS;
      }
      return alive;
    } catch {
      // Fail quietly; caller seamlessly falls back to no-login sources
      this.unavailableUntil = Date.now() + UNAVAILABLE_COOLDOWN_MS;
      return false;
    } finally {
      if (logFd !== null) {
        try {
          fs.closeSync(logFd); // child keeps its own inherited handle
        } catch {
          // ignore
        }
      }
    }
  }

  private openLog(): number | null {
    try {
      fs.mkdirSync(path.dirname(this.logPath), { recursive: true });
      try {
        if (fs.statSync(this.logPath).size > LOG_MAX_BYTES) {
          fs.renameSync(this.logPath, `${this.logPath}.1`);
        }
      } catch {
        // no existing log
      }
      return fs.openSync(this.logPath, 'a');
    } catch {
      return null;
    }
  }

  private isChildRunning(): boolean {
    return !!this.child && this.child.exitCode === null && !this.child.killed;
  }

  /** Liveness only: /api/ping never touches MT5, so a slow MT5 call is not "down". */
  private async isAlive(baseUrl: string): Promise<boolean> {
    try {
      const res = await fetch(`${baseUrl}/api/ping`, { signal: AbortSignal.timeout(1500) });
      if (res.ok) return true;
    } catch {
      return false; // timeout / refused: nothing usable on the port
    }
    // Older gateway without /api/ping
    try {
      const res = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(1500) });
      if (!res.ok) return false;
      const json = (await res.json()) as { service?: string; connected?: boolean };
      return json?.service === 'antitrade-mt5-gateway' || typeof json?.connected === 'boolean';
    } catch {
      return false;
    }
  }

  private async waitUntilAlive(baseUrl: string, timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (this.child && this.child.exitCode !== null) {
        return false;
      }
      if (await this.isAlive(baseUrl)) {
        return true;
      }
      await new Promise((r) => setTimeout(r, 300));
    }
    return false;
  }

  stop(): void {
    const proc = this.child;
    this.child = null;
    this.activePort = null;
    if (!proc || proc.exitCode !== null || proc.killed || proc.pid === undefined) {
      return;
    }
    try {
      if (process.platform === 'win32') {
        // Kill supervisor and its uvicorn child together.
        spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore',
          timeout: 5000,
        });
      } else {
        proc.kill();
      }
    } catch {
      try {
        proc.kill();
      } catch {
        // ignore
      }
    }
  }
}
