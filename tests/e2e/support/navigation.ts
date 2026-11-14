import { expect, type Locator, type Page } from '@playwright/test';

export const LOCALE_LABEL = { en: 'English', hi: 'हिन्दी' } as const;
export const HTML_LANG = { en: 'en-IN', hi: 'hi-IN' } as const;
export type LocaleCode = keyof typeof LOCALE_LABEL;

/** The site header (first `banner` landmark). */
export const header = (page: Page): Locator => page.getByRole('banner').first();

/** Opens the phone navigation drawer and returns it. */
export async function openMobileMenu(page: Page): Promise<Locator> {
  const trigger = header(page).getByRole('button', { name: /^(menu|मेन्यू)$/i });
  const drawer = page.getByRole('dialog');
  // Retried: the button is server-rendered, so a click can land before React has
  // hydrated the small drawer island and attached its handler.
  await expect(async () => {
    if (!(await drawer.isVisible())) await trigger.click({ timeout: 2_000 });
    await expect(drawer).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  return drawer;
}

/**
 * Switch language with the real switcher (plain links, so this also works with
 * JavaScript disabled). On desktop it sits in the header; on phones it lives in
 * the navigation drawer.
 */
export async function switchLanguage(page: Page, to: LocaleCode): Promise<void> {
  const inHeader = page
    .getByRole('group', { name: /Language/ })
    .getByRole('link', { name: LOCALE_LABEL[to], exact: true })
    .first();
  if (await inHeader.isVisible()) {
    await inHeader.click();
  } else {
    const drawer = await openMobileMenu(page);
    await drawer.getByRole('link', { name: LOCALE_LABEL[to], exact: true }).click();
  }
  await expect(page.locator('html')).toHaveAttribute('lang', HTML_LANG[to]);
}

/** Path + search of the current URL (assertions should not depend on the host). */
export function currentPath(page: Page): string {
  const url = new URL(page.url());
  return `${url.pathname}${url.search}`;
}

/**
 * Reloads until `assertion` passes. Used for server-rendered state that changes
 * out of band (webhook marks an order paid, ISR page is revalidated after publish).
 */
export async function expectAfterReload(
  page: Page,
  assertion: () => Promise<void>,
  options: { timeout?: number; message?: string } = {},
): Promise<void> {
  await expect(async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await assertion();
  }, options.message).toPass({ timeout: options.timeout ?? 60_000, intervals: [1_000, 2_000, 5_000] });
}
