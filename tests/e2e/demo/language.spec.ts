import { expect, test } from '@playwright/test';
import { DEVANAGARI, HOME } from '../support/content';
import { currentPath, switchLanguage } from '../support/navigation';

test.describe('English ↔ Hindi', () => {
  test('switching on the home page goes from / to /hi and sets <html lang="hi-IN">', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-IN');

    await switchLanguage(page, 'hi');
    await expect(page).toHaveURL(/\/hi$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi-IN');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(HOME.hi.h1);
    await expect(
      page.locator('section[data-block="hero"]').getByRole('link', { name: HOME.hi.heroCta }),
    ).toBeVisible();
    // interface strings are translated too, not only page content
    await expect(page.getByRole('link', { name: 'सीधे सामग्री पर जाएँ' })).toBeAttached();

    await switchLanguage(page, 'en');
    expect(currentPath(page)).toBe('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(HOME.en.h1);
  });

  for (const path of ['/how-to-order', '/bulk-order', '/products/t-shirts']) {
    test(`switching keeps the visitor on the equivalent page: ${path}`, async ({ page }) => {
      await page.goto(path);
      const englishTitle = await page.title();

      await switchLanguage(page, 'hi');
      expect(currentPath(page)).toBe(`/hi${path}`);
      await expect(page.locator('html')).toHaveAttribute('lang', 'hi-IN');
      // a real Hindi page, not the English one under a /hi URL
      await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(DEVANAGARI);
      expect(await page.title()).not.toBe(englishTitle);

      await switchLanguage(page, 'en');
      expect(currentPath(page)).toBe(path);
      await expect(page.locator('html')).toHaveAttribute('lang', 'en-IN');
    });
  }

  test('both versions point at each other (hreflang) and URLs are never auto-redirected', async ({
    page,
  }) => {
    await page.goto('/how-to-order');
    await switchLanguage(page, 'hi');

    const alternate = (lang: string) => page.locator(`link[rel="alternate"][hreflang="${lang}"]`);
    await expect(alternate('en-IN')).toHaveAttribute('href', /\/how-to-order$/);
    await expect(alternate('hi-IN')).toHaveAttribute('href', /\/hi\/how-to-order$/);
    await expect(alternate('x-default')).toHaveAttribute('href', /\/how-to-order$/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/hi\/how-to-order$/);

    // No Accept-Language redirects: a Hindi browser asking for the English URL gets English (stable URLs for crawlers).
    const english = await page.request.get('/how-to-order', {
      headers: { 'Accept-Language': 'hi-IN,hi;q=0.9' },
    });
    expect(english.status()).toBe(200);
    expect(await english.text()).toMatch(/<html[^>]*lang="en-IN"/);
  });
});
