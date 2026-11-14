import { expect, test } from '@playwright/test';
import { CATEGORY_PATH, isDesktopProject, isMobileProject, PRODUCT_PATH } from '../support/env';
import { openMobileMenu } from '../support/navigation';
import { scrollThroughPage, trackScripts } from '../support/network';

/**
 * The hard rule of this site: phones download ZERO animation JavaScript, and
 * desktops get it only after the page is interactive. We do not trust file
 * names — every JavaScript response body is inspected for library fingerprints
 * (see support/network.ts). `npm run perf:mobile-bundle` proves the same thing
 * statically from the build output; this proves it in a real browser.
 */
const PUBLIC_PAGES = ['/', '/hi', CATEGORY_PATH, PRODUCT_PATH, '/bulk-order', '/how-to-order'];

test.describe('mobile ships no animation JavaScript', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(!isMobileProject(testInfo), 'phone project only');
  });

  for (const path of PUBLIC_PAGES) {
    test(`no GSAP / ScrollTrigger / Lenis / three requested on ${path}`, async ({ page }) => {
      const scripts = trackScripts(page);
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      // Scroll the whole page and give "after idle" loaders their chance: nothing may sneak in later.
      await scrollThroughPage(page);
      await page.waitForLoadState('networkidle');

      const all = await scripts.settled();
      expect(
        all.length,
        'the page should load some JavaScript for the check to mean anything',
      ).toBeGreaterThan(0);
      expect(
        all.filter((s) => s.libraries.length > 0).map((s) => `${s.libraries.join('+')} in ${s.url}`),
        'animation libraries found in JavaScript downloaded by a phone',
      ).toEqual([]);
      await expect(page.locator('html')).not.toHaveClass(/lenis/);
    });
  }

  test('opening the navigation drawer does not pull animation code either', async ({ page }) => {
    const scripts = trackScripts(page);
    await page.goto('/');
    await openMobileMenu(page);
    await page.waitForLoadState('networkidle');
    expect(await scripts.animationScripts()).toEqual([]);
  });
});

test.describe('desktop loads the animation engine lazily', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(!isDesktopProject(testInfo), 'desktop project only');
  });

  test('GSAP + ScrollTrigger + Lenis arrive after load, never in the initial JavaScript', async ({
    page,
  }) => {
    const scripts = trackScripts(page);
    await page.goto('/');

    // MotionRuntime imports the engine in requestIdleCallback after `load` (≥1024px, fine pointer, motion allowed).
    await expect
      .poll(async () => (await scripts.animationScripts()).flatMap((s) => s.libraries), {
        message: 'animation engine chunk should be requested on desktop after idle',
        timeout: 20_000,
      })
      .toEqual(expect.arrayContaining(['gsap/ScrollTrigger', 'lenis']));

    const animation = await scripts.animationScripts();
    expect(
      animation.filter((s) => !s.afterLoad).map((s) => s.url),
      'animation chunks requested before the load event (they would compete with first render)',
    ).toEqual([]);

    // The engine is running: Lenis has taken over scrolling…
    await expect(page.locator('html')).toHaveClass(/lenis/);
    // …and the LCP headline was left alone (never hidden or re-animated).
    const h1 = page.getByRole('heading', { level: 1 });
    await expect(h1).toBeVisible();
    expect(await h1.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  });

  test('three.js stays out unless a page uses the 3D hero', async ({ page }) => {
    const scripts = trackScripts(page);
    await page.goto('/');
    await expect
      .poll(async () => (await scripts.animationScripts()).length, { timeout: 20_000 })
      .toBeGreaterThan(0);
    await page.waitForLoadState('networkidle');
    const libraries = (await scripts.animationScripts()).flatMap((s) => s.libraries);
    // The default home hero is an image (variant "image"), so WebGL must not be downloaded.
    expect(libraries).not.toContain('three');
  });

  test('a narrow desktop window behaves like a phone: no engine below 1024px', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 800 });
    const scripts = trackScripts(page);
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await scrollThroughPage(page);
    await page.waitForLoadState('networkidle');
    expect(await scripts.animationScripts()).toEqual([]);
  });
});
