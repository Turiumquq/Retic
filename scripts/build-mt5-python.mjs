// Builds the Python runtime the installer ships for the MT5 gateway:
// the official embeddable Python plus mt5-gateway/requirements.txt, in .cache/mt5-python.
// `npm run dist` runs it; electron-builder copies the folder to resources/mt5-python.
// Needs a host Python with pip (only to fetch wheels; nothing is installed into it).
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(rootDir, '.cache', 'mt5-python');
const downloadDir = path.join(rootDir, '.cache', 'downloads');
const requirementsPath = path.join(rootDir, 'mt5-gateway', 'requirements.txt');

// 3.12.10 is the last 3.12 release with Windows binaries.
const PYTHON_VERSION = '3.12.10';
const PYTHON_TAG = '3.12';
const PYTHON_ZIP = `python-${PYTHON_VERSION}-embed-amd64.zip`;
const PYTHON_ZIP_SHA256 = '4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3';
const PYTHON_MIRRORS = [
  `https://registry.npmmirror.com/-/binary/python/${PYTHON_VERSION}/${PYTHON_ZIP}`,
  `https://repo.huaweicloud.com/python/${PYTHON_VERSION}/${PYTHON_ZIP}`,
  `https://www.python.org/ftp/python/${PYTHON_VERSION}/${PYTHON_ZIP}`,
];
const PYPI_INDEXES = [
  'https://mirrors.aliyun.com/pypi/simple',
  'https://pypi.tuna.tsinghua.edu.cn/simple',
  'https://pypi.org/simple',
];
const HOST_PYTHON = process.env.RETIC_BUILD_PYTHON || 'python';

function log(msg) {
  console.log(`[mt5-python] ${msg}`);
}

function sha256(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { stdio: 'inherit', windowsHide: true, ...opts });
  if (res.error) throw res.error;
  return res.status === 0;
}

async function fetchPythonZip() {
  const dest = path.join(downloadDir, PYTHON_ZIP);
  if (fs.existsSync(dest) && sha256(dest) === PYTHON_ZIP_SHA256) return dest;
  fs.mkdirSync(downloadDir, { recursive: true });
  for (const url of PYTHON_MIRRORS) {
    try {
      log(`downloading ${url}`);
      const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(180_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
      if (sha256(dest) !== PYTHON_ZIP_SHA256) throw new Error('sha256 mismatch');
      return dest;
    } catch (err) {
      log(`  failed: ${err instanceof Error ? err.message : err}`);
      fs.rmSync(dest, { force: true });
    }
  }
  throw new Error(`could not download ${PYTHON_ZIP}`);
}

function stampFor() {
  return JSON.stringify({
    python: PYTHON_VERSION,
    requirements: sha256(requirementsPath),
    script: sha256(fileURLToPath(import.meta.url)),
  });
}

function removeMatching(dir, test) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (test(entry.name, full)) fs.rmSync(full, { recursive: true, force: true });
      else removeMatching(full, test);
    }
  }
}

async function main() {
  if (process.platform !== 'win32') {
    log('skipped: Windows only');
    return;
  }
  const stampPath = path.join(outDir, '.retic-build.json');
  const stamp = stampFor();
  if (
    fs.existsSync(path.join(outDir, 'python.exe')) &&
    fs.existsSync(stampPath) &&
    fs.readFileSync(stampPath, 'utf8') === stamp
  ) {
    log('up to date');
    return;
  }

  const zip = await fetchPythonZip();
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  log('extracting');
  // Windows' own bsdtar reads zips; a GNU tar earlier on PATH would take "E:" for a host.
  const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  if (!run(tar, ['-xf', zip, '-C', outDir])) throw new Error('extract failed');

  // The ._pth file fixes sys.path for the embeddable build; add site-packages to it.
  const pth = path.join(outDir, `python${PYTHON_TAG.replace('.', '')}._pth`);
  const lines = fs.readFileSync(pth, 'utf8').split(/\r?\n/).filter((l) => l.trim() !== '');
  if (!lines.includes('Lib\\site-packages')) lines.splice(lines.indexOf('.') + 1, 0, 'Lib\\site-packages');
  fs.writeFileSync(pth, `${lines.join('\r\n')}\r\n`);

  const sitePackages = path.join(outDir, 'Lib', 'site-packages');
  const pipArgs = [
    '-m', 'pip', 'install',
    '-r', requirementsPath,
    '--target', sitePackages,
    '--only-binary=:all:',
    '--platform', 'win_amd64',
    '--python-version', PYTHON_TAG,
    '--implementation', 'cp',
    '--no-compile',
    '--no-cache-dir',
    '--disable-pip-version-check',
    '--quiet',
  ];
  let installed = false;
  for (const index of PYPI_INDEXES) {
    log(`installing gateway packages from ${new URL(index).hostname}`);
    fs.rmSync(sitePackages, { recursive: true, force: true });
    if (run(HOST_PYTHON, [...pipArgs, '-i', index])) {
      installed = true;
      break;
    }
  }
  if (!installed) throw new Error('pip install failed on every index');

  // Console scripts point at the build machine's Python; tests are dead weight.
  fs.rmSync(path.join(sitePackages, 'bin'), { recursive: true, force: true });
  removeMatching(sitePackages, (name, full) =>
    name === '__pycache__' || (name === 'tests' && full.includes(`${path.sep}numpy${path.sep}`)),
  );

  log('verifying');
  const ok = run(path.join(outDir, 'python.exe'), [
    '-c',
    'import sys, MetaTrader5, fastapi, uvicorn, websockets; print("python", sys.version.split()[0], "MetaTrader5", MetaTrader5.__version__)',
  ]);
  if (!ok) throw new Error('verification import failed');

  fs.writeFileSync(stampPath, stamp);
  log(`ready: ${outDir}`);
}

main().catch((err) => {
  console.error('[mt5-python] Failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
