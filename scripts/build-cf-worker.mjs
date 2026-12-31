import { cp, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cleanBuildOutputDir,
  getWorkerBundleDir,
  writeAssets,
  writeRootConfig,
  writeWorkerConfig,
} from '@cloudflare/build-output-utils';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const workerSource = path.join(rootDir, 'worker', 'ai-proxy.mjs');
const ttsWorkerSource = path.join(rootDir, 'worker', 'tts-proxy.mjs');
const releaseWorkerSource = path.join(rootDir, 'worker', 'release-proxy.mjs');
const adminWorkerSource = path.join(rootDir, 'worker', 'admin-api.mjs');

async function buildCloudflareOutput() {
  await cleanBuildOutputDir(rootDir);

  await writeRootConfig({
    root: rootDir,
    buildContext: {
      mode: 'production',
      isPreview: false,
    },
    producer: {
      name: 'ebbinghaus-vocab-cf-builder',
      version: '1.0.0',
    },
  });

  const bundleDir = getWorkerBundleDir(rootDir);
  await mkdir(bundleDir, { recursive: true });
  await cp(workerSource, path.join(bundleDir, 'index.mjs'));
  await cp(ttsWorkerSource, path.join(bundleDir, 'tts-proxy.mjs'));
  await cp(releaseWorkerSource, path.join(bundleDir, 'release-proxy.mjs'));
  await cp(adminWorkerSource, path.join(bundleDir, 'admin-api.mjs'));

  await writeAssets({
    root: rootDir,
    sourceDirectory: distDir,
  });

  await writeWorkerConfig({
    root: rootDir,
    config: {
      name: 'app',
      compatibilityDate: '2026-12-15',
      env: {
        ASSETS: {
          type: 'assets',
        },
      },
      assets: {
        notFoundHandling: 'single-page-application',
        runWorkerFirst: ['/api/*', '/admin', '/admin/*'],
      },
      observability: {
        enabled: true,
        traces: {
          enabled: true,
        },
      },
    },
    manifest: {
      type: 'complete',
      mainModule: 'index.mjs',
      modules: {
        'index.mjs': { type: 'esm' },
        'tts-proxy.mjs': { type: 'esm' },
        'release-proxy.mjs': { type: 'esm' },
        'admin-api.mjs': { type: 'esm' },
      },
    },
  });

  console.log(
    '[build-cf-worker] Generated .cloudflare/output/v1/ with SPA assets + /admin + /api/ai-proxy, /api/tts, /api/releases/latest & /api/admin/*'
  );
}

buildCloudflareOutput().catch((err) => {
  console.error('[build-cf-worker] Failed:', err);
  process.exit(1);
});
