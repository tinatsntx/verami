import { defineConfig } from '@playwright/test';
import path from 'node:path';
import base from '../../playwright.config';

export default defineConfig({
  ...base,
  testDir: path.resolve(__dirname, '../../apps/web/tests/e2e'),
  outputDir: path.resolve(__dirname, '../../test-results/warm-refresh'),
  workers: 2,
  use: {
    ...base.use,
    // Routes in the existing suites are fulfilled before the proxy is used.
    // Local app requests bypass it; any unmocked external request fails closed.
    proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1,localhost' },
  },
  webServer: {
    command: 'node scripts/preview/offline-web.mjs',
    cwd: path.resolve(__dirname, '../..'),
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: false,
  },
});
