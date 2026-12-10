import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Mt5LaunchResult } from '../../src/shared/types.js';

const execFileAsync = promisify(execFile);

const DIRECT_MT5_CANDIDATES = [
  'D:\\MT5\\terminal64.exe',
  'C:\\Program Files\\MetaTrader 5\\terminal64.exe',
  'C:\\Program Files (x86)\\MetaTrader 5\\terminal64.exe',
  'C:\\MT5\\terminal64.exe',
  'E:\\MT5\\terminal64.exe',
];

const DEFAULT_MT5_SEARCH_ROOTS = [
  'C:\\Program Files',
  'C:\\Program Files (x86)',
  'D:\\',
  'E:\\',
  'C:\\',
];

function isExistingFile(filePath: string): boolean {
  try {
    return fs.existsSync(filePath) && fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

export function resolveMt5TerminalPath(
  customPath?: string,
  extraSearchRoots?: string[],
): string | null {
  const trimmed = customPath?.trim();
  if (trimmed && isExistingFile(trimmed)) {
    return path.resolve(trimmed);
  }

  if (extraSearchRoots === undefined) {
    for (const candidate of DIRECT_MT5_CANDIDATES) {
      if (isExistingFile(candidate)) {
        return candidate;
      }
    }
  }

  const roots = extraSearchRoots ?? DEFAULT_MT5_SEARCH_ROOTS;
  for (const root of roots) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isDirectory() || !/mt5|metatrader/i.test(entry.name)) {
        continue;
      }
      const dirPath = path.join(root, entry.name);
      for (const exe of ['terminal64.exe', 'terminal.exe']) {
        const full = path.join(dirPath, exe);
        if (isExistingFile(full)) {
          return full;
        }
      }
    }
  }

  return null;
}

export async function isProcessRunning(exeName: string): Promise<boolean> {
  if (process.platform !== 'win32') return false;
  try {
    const { stdout } = await execFileAsync(
      'tasklist',
      ['/FI', `IMAGENAME eq ${exeName}`, '/FO', 'CSV', '/NH'],
      { windowsHide: true, timeout: 3000 },
    );
    return stdout.toLowerCase().includes(`"${exeName.toLowerCase()}"`);
  } catch {
    return false;
  }
}

/** 脱离父进程启动 exe，工作目录为 exe 所在目录 */
export function spawnDetached(exePath: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(exePath, [], {
      cwd: path.dirname(exePath),
      detached: true,
      stdio: 'ignore',
    });

    const timer = setTimeout(() => {
      child.unref();
      resolve();
    }, 1500);

    child.once('spawn', () => {
      clearTimeout(timer);
      child.unref();
      resolve();
    });

    child.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

export async function launchMt5Terminal(customPath?: string): Promise<Mt5LaunchResult> {
  const exePath = resolveMt5TerminalPath(customPath);
  if (!exePath) {
    return {
      ok: false,
      alreadyRunning: false,
      path: null,
      detail: '未检测到 MT5 客户端，请先选择 terminal64.exe 路径',
    };
  }

  if (await isProcessRunning(path.basename(exePath))) {
    return {
      ok: true,
      alreadyRunning: true,
      path: exePath,
      detail: 'MT5 客户端已在运行中',
    };
  }

  try {
    await spawnDetached(exePath);

    return {
      ok: true,
      alreadyRunning: false,
      path: exePath,
      detail: '已启动 MT5 客户端',
    };
  } catch (err) {
    return {
      ok: false,
      alreadyRunning: false,
      path: exePath,
      detail: `启动 MT5 失败: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
