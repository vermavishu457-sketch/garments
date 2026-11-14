import type { Locator, Page } from '@playwright/test';
import { DEVANAGARI } from '../support/content';
import { currentPath, switchLanguage } from '../support/navigation';
import { expect, test } from '../support/session';

/**
 * Hindi switch on the signed-in account pages (runs on desktop and phone).
 * The switcher must keep the customer on the same account page, translate the
 * interface, and keep them signed in — and switching back must restore English,
 * so the test account's saved language preference ends as it started.
 */
test.skip(!process.env.E2E_SUPABASE, 'needs a Supabase test project');

/** Account navigation link by destination (labels differ per language; the two navs are desktop / phone variants). */
function accountLink(page: Page, path: string): Locator {
  return page
    .getByRole('link')
    .and(page.locator(`a[href$="${path}"]`))
    .first();
}

test('customer switches the account area to Hindi and back', async ({ customerPage: page }) => {
  await page.goto('/account');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en-IN');
  const englishHeading = (
    (await page.getByRole('main').getByRole('heading').first().textContent()) ?? ''
  ).trim();
  expect(englishHeading).not.toMatch(DEVANAGARI);

  await test.step('switch to Hindi on the account overview', async () => {
    await switchLanguage(page, 'hi');
    expect(currentPath(page)).toBe('/hi/account');
    await expect(page.getByRole('main').getByRole('heading').first()).toHaveText(DEVANAGARI);
    // navigation labels are translated, and the active item is announced
    const orders = accountLink(page, '/hi/account/orders');
    await expect(orders).toHaveText(DEVANAGARI);
    await expect(accountLink(page, '/hi/account')).toHaveAttribute('aria-current', 'page');
  });

  await test.step('Hindi sticks while moving between account pages', async () => {
    for (const path of ['/hi/account/orders', '/hi/account/quotes', '/hi/account/business']) {
      await accountLink(page, path).click();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.locator('html')).toHaveAttribute('lang', 'hi-IN');
      await expect(page.getByRole('main').getByRole('heading').first()).toHaveText(DEVANAGARI);
      await expect(accountLink(page, path)).toHaveAttribute('aria-current', 'page');
    }
  });

  await test.step('still signed in after a reload (no bounce to the login page)', async () => {
    await page.reload();
    expect(currentPath(page)).toBe('/hi/account/business');
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi-IN');
  });

  await test.step('money and dates keep Indian formatting in Hindi', async () => {
    await page.goto('/hi/account/orders');
    const main = page.getByRole('main');
    // Latin digits with ₹ in both languages keep amounts unambiguous (see lib/utils formatINR)
    const amounts = main.getByText(/₹\s?[\d,]+/);
    if ((await amounts.count()) > 0) await expect(amounts.first()).toBeVisible();
    await expect(main).not.toContainText(/NaN|undefined|Invalid Date/);
  });

  await test.step('switch back to English on the same page', async () => {
    await switchLanguage(page, 'en');
    expect(currentPath(page)).toBe('/account/orders');
    await expect(page.getByRole('main').getByRole('heading').first()).not.toHaveText(DEVANAGARI);
    await page.goto('/account');
    await expect(page.getByRole('main').getByRole('heading').first()).toHaveText(englishHeading);
  });
});

test('a Hindi deep link to the account survives sign-in', async ({ browser }, testInfo) => {
  // Signed-out visitor opens a Hindi account URL: they must land on the HINDI login page with a safe return path.
  const context = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
  const page = await context.newPage();
  await page.goto('/hi/account/orders');
  await expect(page).toHaveURL(/\/hi\/login\?next=/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi-IN');
  expect(decodeURIComponent(new URL(page.url()).searchParams.get('next') ?? '')).toBe('/hi/account/orders');
  await expect(page.getByRole('heading').first()).toHaveText(DEVANAGARI);
  await context.close();
});
