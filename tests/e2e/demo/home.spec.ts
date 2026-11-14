import { expect, test } from '@playwright/test';
import { HOME } from '../support/content';
import { currentPath } from '../support/navigation';

test.describe('home page', () => {
  test('renders the manufacturer H1 and the hero call-to-action', async ({ page }) => {
    await page.goto('/');
    const hero = page.locator('section[data-block="hero"]').first();

    // exactly one <h1> on the page, and it is the hero headline
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(hero.getByRole('heading', { level: 1 })).toHaveText(HOME.en.h1);

    const cta = hero.getByRole('link', { name: HOME.en.heroCta });
    await expect(cta).toBeVisible();
    await expect(cta).toHaveAttribute('href', /\/bulk-order#quote$/);
    await expect(hero.getByRole('link', { name: /browse catalog/i })).toHaveAttribute('href', /\/products$/);
  });

  test('hero call-to-action leads to the quote form', async ({ page }) => {
    await page.goto('/');
    await page
      .locator('section[data-block="hero"]')
      .first()
      .getByRole('link', { name: HOME.en.heroCta })
      .click();
    await expect(page).toHaveURL(/\/bulk-order#quote$/);
    expect(currentPath(page)).toBe('/bulk-order');
    await expect(page.locator('#quote')).toBeInViewport();
  });

  test('headline and LCP image are in the server HTML and never lazy or hidden', async ({
    page,
    request,
  }) => {
    // Raw HTML, no browser: this is what crawlers and the preload scanner see.
    const response = await request.get('/');
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toMatch(/<h1[^>]*>[^<]*Garment Manufacturer in/i);
    for (const heading of HOME.en.sectionHeadings.slice(0, 3)) {
      // headings are split into word spans for the desktop reveal, so compare text without tags
      expect(html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ')).toContain(heading);
    }

    await page.goto('/');
    const lcpImage = page.locator('section[data-block="hero"] img').first();
    await expect(lcpImage).toBeVisible();
    await expect(lcpImage).toHaveAttribute('fetchpriority', 'high');
    await expect(lcpImage).not.toHaveAttribute('loading', 'lazy');
    // The hero is opted out of every entry animation (data-motion-lcp), even the CSS-only mobile fade.
    const heroOpacity = await page.locator('section[data-block="hero"] h1').evaluate((el) => {
      let opacity = 1;
      for (let node: Element | null = el; node; node = node.parentElement) {
        opacity *= Number(getComputedStyle(node).opacity);
      }
      return opacity;
    });
    expect(heroOpacity).toBe(1);
  });

  test('labels sample content honestly in demo mode', async ({ page }) => {
    test.skip(Boolean(process.env.E2E_SUPABASE), 'the ribbon disappears once real brand settings are saved');
    await page.goto('/');
    await expect(page.getByRole('note').filter({ hasText: /placeholder content|demo mode/i })).toBeVisible();
  });
});
