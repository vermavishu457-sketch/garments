import path from 'node:path';
import {
  test as base,
  expect,
  type Browser,
  type BrowserContext,
  type Page,
  type PlaywrightTestOptions,
} from '@playwright/test';
import { adminCredentials, customerCredentials, type Credentials } from './env';

/**
 * Signed-in sessions for the backend specs.
 *
 * Flows such as "buyer requests a quote → staff prices it → buyer accepts" need
 * two people at once, so each actor gets its own browser context (own cookies).
 * Each role signs in ONCE per worker and the session is reused through a storage
 * state file: the login form is rate limited (10 attempts / 10 min per IP, see
 * lib/security/rate-limit.ts), which a sign-in per test would exhaust.
 */
type ContextDefaults = Pick<
  PlaywrightTestOptions,
  | 'baseURL'
  | 'viewport'
  | 'userAgent'
  | 'deviceScaleFactor'
  | 'isMobile'
  | 'hasTouch'
  | 'locale'
  | 'timezoneId'
>;

/** A fresh context that mirrors the current project (device, base URL, locale). */
export async function newSession(
  browser: Browser,
  use: Partial<ContextDefaults>,
  storageState?: string,
): Promise<BrowserContext> {
  return browser.newContext({
    baseURL: use.baseURL,
    viewport: use.viewport,
    userAgent: use.userAgent,
    deviceScaleFactor: use.deviceScaleFactor,
    isMobile: use.isMobile,
    hasTouch: use.hasTouch,
    locale: use.locale,
    timezoneId: use.timezoneId,
    storageState,
  });
}

/**
 * Sign in through the real /login page with e-mail + password (the default
 * "Email" tab; the page also offers phone OTP and Google). Fields are found by
 * their form names, which are the server action's contract, and the form is
 * submitted with Enter so the test does not depend on button wording.
 */
export async function login(page: Page, credentials: Credentials, next = '/account'): Promise<void> {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  const email = page.locator('input[name="email"]:visible').first();
  const password = page.locator('input[name="password"]:visible').first();
  await expect(email, 'e-mail field on /login').toBeEditable();

  // Retried: the form is a client island, so the first submit can race hydration
  // (a native submit of an un-hydrated form would just reload the page).
  await expect(async () => {
    if (!new URL(page.url()).pathname.endsWith('/login')) return; // an earlier attempt already went through
    await email.fill(credentials.email);
    await password.fill(credentials.password);
    await password.press('Enter');
    await expect(page).not.toHaveURL(/\/login(\?|$)/, { timeout: 8_000 });
  }, 'sign-in should leave the login page').toPass({ timeout: 30_000, intervals: [1_000, 3_000] });
}

type Actors = {
  /** signed in with E2E_CUSTOMER_EMAIL / E2E_CUSTOMER_PASSWORD */
  customerPage: Page;
  /** signed in with E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD (profiles.role = admin) */
  adminPage: Page;
};
type WorkerSessions = {
  customerState: string;
  adminState: string;
};

async function signInOnce(
  browser: Browser,
  use: Partial<ContextDefaults>,
  credentials: Credentials,
  next: string,
  file: string,
): Promise<string> {
  const context = await newSession(browser, use);
  const page = await context.newPage();
  await login(page, credentials, next);
  await context.storageState({ path: file });
  await context.close();
  return file;
}

// Fixture callbacks name their second argument `provide` (Playwright calls it `use`)
// so the React hooks lint rule does not mistake it for the `use()` hook.
export const test = base.extend<Actors, WorkerSessions>({
  customerState: [
    async ({ browser }, provide, workerInfo) => {
      const file = path.join(
        workerInfo.project.outputDir,
        '.auth',
        `customer-${workerInfo.parallelIndex}.json`,
      );
      await provide(
        await signInOnce(browser, workerInfo.project.use, customerCredentials(), '/account', file),
      );
    },
    { scope: 'worker' },
  ],
  adminState: [
    async ({ browser }, provide, workerInfo) => {
      const file = path.join(workerInfo.project.outputDir, '.auth', `admin-${workerInfo.parallelIndex}.json`);
      await provide(await signInOnce(browser, workerInfo.project.use, adminCredentials(), '/admin', file));
    },
    { scope: 'worker' },
  ],
  customerPage: async ({ browser, customerState }, provide, testInfo) => {
    const context = await newSession(browser, testInfo.project.use, customerState);
    await provide(await context.newPage());
    await context.close();
  },
  adminPage: async ({ browser, adminState }, provide, testInfo) => {
    const context = await newSession(browser, testInfo.project.use, adminState);
    await provide(await context.newPage());
    await context.close();
  },
});

export { expect };
