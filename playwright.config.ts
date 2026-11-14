import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests (see docs/TESTING.md).
 *
 *   npm run build && npm run test:e2e            → demo-mode specs against a local production build
 *   E2E_BASE_URL=https://preview.example.com …   → run against an already deployed site (no local server)
 *   E2E_SUPABASE=1 (+ credentials)               → also run tests/e2e/backend/* against a Supabase TEST project
 *
 * Two projects on purpose: the site ships different JavaScript to phones and
 * desktops (no animation code on mobile), so several specs assert per project.
 */
const PORT = 3100;
const externalBaseUrl = process.env.E2E_BASE_URL?.replace(/\/$/, '');
const baseURL = externalBaseUrl ?? `http://localhost:${PORT}`;
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.ts',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  // Backend flows create orders / quotes in one shared test project: keep them from racing each other.
  workers: process.env.E2E_SUPABASE ? 1 : undefined,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
  },
  projects: [
    {
      name: 'desktop-chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'mobile-chromium',
      use: { ...devices['Pixel 7'] },
    },
  ],
  // A production build is required (`npm run build` first): dev mode ships different chunks,
  // which would make the bundle assertions meaningless.
  webServer: externalBaseUrl
    ? undefined
    : {
        command: 'npm run start',
        url: baseURL,
        env: { PORT: String(PORT) },
        reuseExistingServer: !isCI,
        timeout: 120_000,
        stdout: 'ignore',
        stderr: 'pipe',
      },
});
