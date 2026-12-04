import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests for /admin/tally (tests/e2e/tally/*.spec.ts).
 *
 *   npx playwright test -c playwright.tally.config.ts
 *
 * Runs against an already running dev/prod server (TALLY_BASE_URL, default
 * http://localhost:3000) in the locally installed Microsoft Edge (no browser
 * download needed). Every test gets a fresh browser context → empty IndexedDB.
 *
 *   TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts
 * runs against the esbuild harness instead (tests/e2e/tally/harness/serve.mjs,
 * started automatically on :4517 if not already running): no Next compile waits.
 */
const HARNESS = Boolean(process.env.TALLY_HARNESS);
const HARNESS_URL = `http://localhost:${process.env.TALLY_HARNESS_PORT || 4517}`;

export default defineConfig({
  ...(HARNESS
    ? {
        webServer: {
          command: 'node tests/e2e/tally/harness/serve.mjs',
          url: `${HARNESS_URL}/__status`,
          reuseExistingServer: true,
          timeout: 120_000,
        },
      }
    : {}),
  testDir: './tests/e2e/tally',
  testMatch: '**/*.spec.ts',
  outputDir: 'test-results/tally',
  fullyParallel: true,
  workers: 3,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: process.env.TALLY_BASE_URL ?? (HARNESS ? HARNESS_URL : 'http://localhost:3000'),
    channel: process.env.PW_CHANNEL ?? 'msedge',
    viewport: { width: 1440, height: 860 },
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
