import { expect, test } from '@playwright/test';
import { HOME } from '../support/content';
import {
  expectHeadingsPerceivable,
  expectNoInlineHiddenContent,
  visibleEverywhere,
} from '../support/visibility';

/**
 * Prompt 14: "Test with JavaScript disabled: all text content must remain visible."
 * The whole file runs in a context with scripting off, on both the desktop and
 * the phone project. (Playwright can still inspect the DOM; only page scripts are disabled.)
 */
test.use({ javaScriptEnabled: false });

for (const locale of ['en', 'hi'] as const) {
  const home = HOME[locale];

  test(`home (${locale}): every section is readable without JavaScript`, async ({ page }) => {
    await page.goto(home.path);
    await expect(page.locator('html')).toHaveAttribute('lang', home.htmlLang);

    // The LCP headline needs no scrolling and no script.
    const h1 = page.getByRole('heading', { level: 1 });
    await expect(h1).toHaveText(home.h1);
    await expect(h1).toBeInViewport();
    await expect(
      page.locator('section[data-block="hero"]').getByRole('link', { name: home.heroCta }),
    ).toBeVisible();

    // One heading per home section, scrolled to like a reader would.
    await expectHeadingsPerceivable(page, home.sectionHeadings, { scroll: true });

    // Animation hooks must be inert without the engine: nothing pre-hidden, nothing stuck at opacity 0.
    await expectNoInlineHiddenContent(page);
    const verified = await visibleEverywhere(page, { scroll: true });
    expect(verified, 'home page should contain animated sections to verify').toBeGreaterThan(5);
  });
}

test('navigation, FAQ answers and footer work without JavaScript', async ({ page }, testInfo) => {
  await page.goto('/');

  // FAQ answers are in the HTML (crawlers and AI search read them), whatever the accordion state.
  const faq = page.locator('section[data-block="faq"]').first();
  await expect(faq).toContainText('Are you a manufacturer or a trader?');
  await expect(faq).toContainText(/cut, stitched, checked and packed in our own unit/i);

  // Footer navigation is plain links.
  const footer = page.getByRole('contentinfo');
  await expect(footer.getByRole('link', { name: 'How to order' }).first()).toBeVisible();

  if (testInfo.project.name === 'desktop-chromium') {
    // The mega menu is CSS-only (:hover / :focus-within), so it opens with scripting off.
    const nav = page.getByRole('banner').getByRole('navigation').first();
    await nav.getByRole('link', { name: 'Products' }).first().hover();
    await expect(nav.getByRole('link', { name: /^T-Shirts/ })).toBeVisible();
  }

  // Language switch is a plain link too.
  await page.goto('/how-to-order');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.goto('/hi/how-to-order');
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi-IN');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('product and bulk-order pages show their primary content without JavaScript', async ({ page }) => {
  await page.goto('/products/t-shirts/classic-crew-neck-t-shirt-180-gsm');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1 })).toContainText(/Classic Crew Neck T-Shirt/i);
  await expect(main.getByText(/₹\s?[\d,]+/).first()).toBeVisible();
  await expect(main.getByText(/MOQ/i).first()).toBeVisible();
  await expectNoInlineHiddenContent(page);

  await page.goto('/bulk-order');
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('#quote')).toBeVisible();
  await expectNoInlineHiddenContent(page);
});
