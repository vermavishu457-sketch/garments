import { expect, test } from '@playwright/test';

test.describe('404', () => {
  test('unknown URL returns a real 404 with a helpful page', async ({ page }) => {
    const response = await page.goto('/this-page-does-not-exist-e2e');
    // a "soft 404" (200 + error text) would get junk URLs indexed
    expect(response?.status()).toBe(404);

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
    const home = page.getByRole('link', { name: 'Back to home' });
    await expect(home).toBeVisible();
    await expect(page.getByRole('link', { name: 'Browse catalog' }).last()).toHaveAttribute(
      'href',
      /\/products$/,
    );

    await home.click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Garment Manufacturer in/i);
  });

  test('Hindi 404 is translated', async ({ page }) => {
    const response = await page.goto('/hi/yah-page-nahin-hai-e2e');
    expect(response?.status()).toBe(404);
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi-IN');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('पेज नहीं मिला');
    await expect(page.getByRole('link', { name: 'होम पर जाएँ' })).toHaveAttribute('href', /\/hi$/);
  });

  test('unknown product and category slugs are 404s, not empty pages', async ({ request }) => {
    for (const path of ['/products/no-such-category-e2e', '/products/t-shirts/no-such-product-e2e']) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(404);
    }
  });

  test('private areas send signed-out visitors to the login page', async ({ page }) => {
    for (const path of ['/account', '/admin']) {
      await page.goto(path);
      await expect(page, `${path} must not be reachable signed out`).toHaveURL(/\/login\?next=/);
    }
  });
});
