import { defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'app',
    compatibilityDate: '2026-12-15',
    assets: {
      notFoundHandling: 'single-page-application',
    },
    observability: {
      enabled: true,
      traces: {
        enabled: true,
      },
    },
  },
});
