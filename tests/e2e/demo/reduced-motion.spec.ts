import { expect, test } from '@playwright/test';
import { HOME } from '../support/content';
import { scrollThroughPage, trackScripts } from '../support/network';
import {
  expectHeadingsPerceivable,
  expectNoInlineHiddenContent,
  visibleEverywhere,
} from '../support/visibility';

/**
 * prefers-reduced-motion: the page must be completely static and completely
 * visible — no entry fades (not even the CSS-only mobile one), no smooth-scroll
 * hijacking, and no animation library downloaded on any device.
 */
test.use({ reducedMotion: 'reduce' });

test('home is fully visible with reduced motion: nothing waits for an animation', async ({ page }) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(HOME.en.h1);

  // No scrolling here on purpose: with reduced motion even below-the-fold content
  // must already be at full opacity (nothing is "armed" to fade in later).
  const verified = await visibleEverywhere(page);
  expect(verified, 'home page should contain animated sections to verify').toBeGreaterThan(5);
  await expectNoInlineHiddenContent(page);
  await expectHeadingsPerceivable(page, HOME.en.sectionHeadings);
});

test('no animation library is downloaded and scrolling stays native', async ({ page }) => {
  const scripts = trackScripts(page);
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await scrollThroughPage(page);
  await page.waitForLoadState('networkidle');

  expect(
    (await scripts.animationScripts()).map((s) => `${s.libraries.join('+')} in ${s.url}`),
    'GSAP / ScrollTrigger / Lenis / three must not load for reduced-motion users',
  ).toEqual([]);

  // Lenis marks <html class="lenis"> when it takes over scrolling; ScrollTrigger pins add inline transforms.
  await expect(page.locator('html')).not.toHaveClass(/lenis/);
  await expect(page.locator('[data-motion="pinned-scroll"].is-pinned')).toHaveCount(0);
});

test('marquees stop moving and stay readable', async ({ page }) => {
  await page.goto('/');
  const tracks = page.locator('.marquee__track');
  const count = await tracks.count();
  test.skip(count === 0, 'no marquee on this page');
  for (let i = 0; i < count; i++) {
    const animationName = await tracks.nth(i).evaluate((el) => getComputedStyle(el).animationName);
    expect(animationName, 'marquee animation is switched off').toBe('none');
  }
});
