import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Mt5LaunchResult } from '../../src/shared/types.js';
import { isProcessRunning, spawnDetached } from './mt5Terminal.js';

const OPEND_EXE_NAMES = ['Futu_OpenD.exe', 'FutuOpenD.exe', 'moomoo_OpenD.exe', 'MoomooOpenD.exe'];

function isExistingFile(filePath: string): boolean {
  try {
    return fs.existsSync(filePath) && fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function defaultSearchRoots(): string[] {
  const appData = process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming');
  const localAppData = process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
  return [
    appData,
    localAppData,
    path.join(localAppData, 'Programs'),
    'C:\\Program Files',
    'C:\\Program Files (x86)',
    'D:\\',
    'E:\\',
    'C:\\',
  ];
}

function findExeIn(dir: string, depth: number): string | null {
  for (const exe of OPEND_EXE_NAMES) {
    const full = path.join(dir, exe);
    if (isExistingFile(full)) return full;
  }
  if (depth <= 0) return null;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const hit = findExeIn(path.join(dir, entry.name), depth - 1);
    if (hit) return hit;
  }
  return null;
}

export function resolveFutuOpenDPath(customPath?: string, searchRoots?: string[]): string | null {
  const trimmed = customPath?.trim();
  if (trimmed && isExistingFile(trimmed)) {
    return path.resolve(trimmed);
  }

  for (const root of searchRoots ?? defaultSearchRoots()) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || !/opend|futu|moomoo/i.test(entry.name)) continue;
      // 命令行版解压后常多一层版本目录，向下找一层
      const hit = findExeIn(path.join(root, entry.name), 1);
      if (hit) return hit;
    }
  }
  return null;
}

export async function launchFutuOpenD(customPath?: string): Promise<Mt5LaunchResult> {
  const exePath = resolveFutuOpenDPath(customPath);
  if (!exePath) {
    return {
      ok: false,
      alreadyRunning: false,
      path: null,
      detail: '未检测到富途 OpenD，请先选择 Futu_OpenD.exe 路径',
    };
  }

  if (await isProcessRunning(path.basename(exePath))) {
    return { ok: true, alreadyRunning: true, path: exePath, detail: '富途 OpenD 已在运行中' };
  }

  try {
    await spawnDetached(exePath);
    return { ok: true, alreadyRunning: false, path: exePath, detail: '已启动富途 OpenD' };
  } catch (err) {
    return {
      ok: false,
      alreadyRunning: false,
      path: exePath,
      detail: `启动富途 OpenD 失败: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
