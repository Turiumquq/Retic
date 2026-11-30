import { context as esbuildContext } from 'esbuild';
import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const tmpDir = path.join(rootDir, '.cache', 'tmp');
fs.mkdirSync(tmpDir, { recursive: true });

const sharedAlias = {
  '@shared': path.join(rootDir, 'src', 'shared'),
};

async function startDev() {
  let electronProc = null;
  let closing = false;

  const viteServer = await createServer({
    configFile: path.join(rootDir, 'vite.config.ts'),
  });
  await viteServer.listen();
  const devUrl = `http://127.0.0.1:${viteServer.config.server.port || 5173}`;
  console.log(`[dev] Vite running at ${devUrl}`);

  const spawnElectron = () => {
    if (closing) return;
    if (electronProc) {
      electronProc.removeAllListeners('exit');
      electronProc.kill();
      electronProc = null;
    }
    const electronBin = require('electron');
    const env = {
      ...process.env,
      VITE_DEV_SERVER_URL: devUrl,
      TEMP: tmpDir,
      TMP: tmpDir,
    };
    delete env.ELECTRON_RUN_AS_NODE;

    electronProc = spawn(electronBin, [rootDir], {
      cwd: rootDir,
      env,
      stdio: 'inherit',
    });

    electronProc.on('exit', (code) => {
      electronProc = null;
      if (!closing) {
        console.log(`[dev] Electron exited with code ${code ?? 0}, shutting down...`);
        shutdown(code ?? 0);
      }
    });
  };

  const mainCtx = await esbuildContext({
    entryPoints: [path.join(rootDir, 'electron', 'main.ts')],
    outfile: path.join(rootDir, 'dist', 'electron', 'main.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
    alias: sharedAlias,
    sourcemap: true,
    plugins: [
      {
        name: 'restart-electron',
        setup(build) {
          let first = true;
          build.onEnd((result) => {
            if (result.errors.length === 0) {
              if (first) {
                first = false;
              } else {
                console.log('[dev] Main process rebuilt, restarting Electron...');
                spawnElectron();
              }
            }
          });
        },
      },
    ],
  });

  const preloadCtx = await esbuildContext({
    entryPoints: [path.join(rootDir, 'electron', 'preload.ts')],
    outfile: path.join(rootDir, 'dist', 'electron', 'preload.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
    alias: sharedAlias,
    sourcemap: true,
  });

  await Promise.all([mainCtx.rebuild(), preloadCtx.rebuild()]);
  await Promise.all([mainCtx.watch(), preloadCtx.watch()]);

  spawnElectron();

  const shutdown = async (exitCode = 0) => {
    if (closing) return;
    closing = true;
    if (electronProc) {
      electronProc.kill();
      electronProc = null;
    }
    await Promise.allSettled([mainCtx.dispose(), preloadCtx.dispose(), viteServer.close()]);
    process.exit(exitCode);
  };

  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
}

startDev().catch((err) => {
  console.error('[dev] Error:', err);
  process.exit(1);
});
