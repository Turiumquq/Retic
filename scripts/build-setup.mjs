// Wraps the NSIS installer from electron-builder in the Retic setup window (installer/, Tauri):
//   release/Retic-<version>-nsis.exe  →  release/Retic-Setup-<version>.exe
// Run after `electron-builder --win` (npm run dist does both). Needs the Rust toolchain.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const payload = path.join(root, 'release', `Retic-${version}-nsis.exe`);
if (!existsSync(payload)) {
  console.error(`[setup] missing ${payload}: run electron-builder --win first`);
  process.exit(1);
}

console.log('[setup] building the setup window around', path.basename(payload));
const r = spawnSync('cargo', ['build', '--release'], {
  cwd: path.join(root, 'installer'),
  env: { ...process.env, RETIC_SETUP_PAYLOAD: payload },
  stdio: 'inherit',
});
if (r.status !== 0) process.exit(r.status ?? 1);

const out = path.join(root, 'release', `Retic-Setup-${version}.exe`);
copyFileSync(path.join(root, 'installer', 'target', 'release', 'retic-setup.exe'), out);
console.log('[setup] done:', path.relative(root, out));
