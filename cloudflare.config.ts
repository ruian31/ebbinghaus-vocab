import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'app',
    compatibilityDate: '2026-12-15',
    entrypoint: './worker/ai-proxy.mjs',
    env: {
      ASSETS: bindings.assets(),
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
});
