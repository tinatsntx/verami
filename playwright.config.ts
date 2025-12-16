import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "apps/web/tests/e2e",
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  use: {
    baseURL: "http://127.0.0.1:5173",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 5173",
    cwd: "apps/web",
    url: "http://127.0.0.1:5173/",
    reuseExistingServer: !process.env.CI,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      VITE_API_BASE_URL: "http://127.0.0.1:5173/api/mock",
      VITE_API_URL: "http://127.0.0.1:5173/api/mock",
    },
  },
});
