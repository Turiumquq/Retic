import { build as esbuild } from 'esbuild';
import { build as viteBuild } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const sharedAlias = {
  '@shared': path.join(rootDir, 'src', 'shared'),
};

async function runBuild() {
  console.log('[build] Bundling Electron main & preload...');
  await Promise.all([
    esbuild({
      entryPoints: [path.join(rootDir, 'electron', 'main.ts')],
      outfile: path.join(rootDir, 'dist', 'electron', 'main.cjs'),
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node22',
      external: ['electron'],
      alias: sharedAlias,
      sourcemap: true,
      logLevel: 'info',
    }),
    esbuild({
      entryPoints: [path.join(rootDir, 'electron', 'preload.ts')],
      outfile: path.join(rootDir, 'dist', 'electron', 'preload.cjs'),
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node22',
      external: ['electron'],
      alias: sharedAlias,
      sourcemap: true,
      logLevel: 'info',
    }),
  ]);

  console.log('[build] Building renderer with Vite...');
  await viteBuild({
    configFile: path.join(rootDir, 'vite.config.ts'),
  });

  console.log('[build] Complete.');
}

runBuild().catch((err) => {
  console.error('[build] Failed:', err);
  process.exit(1);
});
