/**
 * UI tests: the real renderer build in a hidden Electron window, with a fake data API
 * (no network, no user data). `npm run test:e2e`, or `-- --no-build` to reuse the last build.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { build as esbuild } from 'esbuild';
import { build as viteBuild } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const out = path.join(root, '.cache', 'e2e');

if (!process.argv.includes('--no-build')) {
  // Its own folder: rebuilding dist/ would touch the app the user has open.
  await viteBuild({
    configFile: path.join(root, 'vite.config.ts'),
    logLevel: 'error',
    build: { outDir: path.join(out, 'renderer'), emptyOutDir: true, chunkSizeWarningLimit: 1e6 },
  });
}
await esbuild({
  entryPoints: [path.join(here, 'preload.ts')],
  outfile: path.join(out, 'preload.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
});

const electron = createRequire(import.meta.url)('electron');
const child = spawn(electron, [path.join(here, 'main.cjs'), out], { stdio: 'inherit' });
const timer = setTimeout(() => {
  console.error('[e2e] timed out');
  child.kill();
}, 90_000);
child.on('exit', (code) => {
  clearTimeout(timer);
  process.exit(code ?? 1);
});
