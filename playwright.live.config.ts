import { defineConfig } from '@playwright/test';

const WEB_PORT = 5173;
const API_PORT = 4010;
const WEB_BASE_URL = `http://127.0.0.1:${WEB_PORT}`;
const API_BASE_URL = `http://127.0.0.1:${API_PORT}`;

export default defineConfig({
  testDir: 'apps/web/tests/e2e',
  testMatch: '**/*.live.spec.ts',
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  use: {
    baseURL: WEB_BASE_URL,
    serviceWorkers: 'block',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'npm run dev --workspace apps/backend',
      url: `${API_BASE_URL}/health`,
      reuseExistingServer: !process.env.CI,
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        ...process.env,
        HOST: '127.0.0.1',
        PORT: String(API_PORT),
        DATABASE_URL:
          process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:5432/duet',
        JWT_SECRET: process.env.JWT_SECRET ?? 'live-e2e-jwt-secret-1234567890',
        JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET ?? 'live-e2e-jwt-access-secret-1234567890',
        EMAIL_JWT_SECRET: process.env.EMAIL_JWT_SECRET ?? 'live-e2e-email-secret-1234567890',
        PAYMENTS_PROVIDER: process.env.PAYMENTS_PROVIDER ?? 'none',
        STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY ?? 'sk_test_stub',
        STRIPE_PUBLISHABLE_KEY: process.env.STRIPE_PUBLISHABLE_KEY ?? 'pk_test_stub',
        STRIPE_VERAMI_MONTHLY_PRICE_ID:
          process.env.STRIPE_VERAMI_MONTHLY_PRICE_ID ?? 'price_test_stub',
        STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET ?? 'whsec_test_stub',
        STRIPE_IDENTITY_WEBHOOK_SECRET:
          process.env.STRIPE_IDENTITY_WEBHOOK_SECRET ?? 'whsec_identity_test_stub',
        FRONTEND_ORIGIN: WEB_BASE_URL,
        ALLOWED_ORIGINS: WEB_BASE_URL,
      },
    },
    {
      command: 'npm run dev -- --host 127.0.0.1 --port 5173',
      cwd: 'apps/web',
      url: `${WEB_BASE_URL}/`,
      reuseExistingServer: !process.env.CI,
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        ...process.env,
        VITE_API_BASE_URL: API_BASE_URL,
        VITE_MEMBER_API_BASE_URL: API_BASE_URL,
      },
    },
  ],
});
