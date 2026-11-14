import type { TestInfo } from '@playwright/test';

/**
 * Environment contract for the E2E suite (documented in docs/TESTING.md).
 *
 * Demo-mode specs need nothing. Backend specs (guarded by E2E_SUPABASE) need a
 * Supabase TEST project that has the migrations, `npm run db:seed` (demo
 * catalog) and two confirmed users.
 */
export type Credentials = { email: string; password: string };

function credentials(prefix: 'E2E_ADMIN' | 'E2E_CUSTOMER'): Credentials {
  const email = process.env[`${prefix}_EMAIL`];
  const password = process.env[`${prefix}_PASSWORD`];
  if (!email || !password) {
    throw new Error(`${prefix}_EMAIL and ${prefix}_PASSWORD must be set for backend E2E specs.`);
  }
  return { email, password };
}

/** A user with profiles.role = 'admin' (npm run admin:promote -- <email>). */
export const adminCredentials = (): Credentials => credentials('E2E_ADMIN');
/** A plain customer account with a confirmed e-mail. */
export const customerCredentials = (): Credentials => credentials('E2E_CUSTOMER');

/** Seeded demo product used by the purchase / RFQ flows (override for a real catalog). */
export const PRODUCT_PATH =
  process.env.E2E_PRODUCT_PATH ?? '/products/t-shirts/classic-crew-neck-t-shirt-180-gsm';
export const CATEGORY_PATH = process.env.E2E_CATEGORY_PATH ?? '/products/t-shirts';

/** How long to wait for the Razorpay webhook / reconcile cron to mark an order paid. */
export const PAYMENT_CONFIRM_TIMEOUT_MS = Number(process.env.E2E_PAYMENT_TIMEOUT_MS ?? 120_000);

export const isMobileProject = (testInfo: TestInfo): boolean => testInfo.project.name === 'mobile-chromium';
export const isDesktopProject = (testInfo: TestInfo): boolean => testInfo.project.name === 'desktop-chromium';

/** Unique, human-readable suffix so repeated runs never collide on slugs / names. */
export function runId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** A valid Indian mobile number that is different on every run (starts with 9, 10 digits). */
export function testPhone(): string {
  return `9${String(Date.now()).slice(-9)}`;
}
