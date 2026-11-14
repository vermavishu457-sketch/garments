import { expect, test, type Page } from '@playwright/test';
import { CATEGORY_PATH, isDesktopProject, isMobileProject, PRODUCT_PATH } from '../support/env';
import { openMobileMenu } from '../support/navigation';

/**
 * Keyboard and screen-reader smoke tests. These are role / name checks through
 * the accessibility tree (what assistive technology sees) — not a full audit;
 * Lighthouse CI covers the automated WCAG rules and contrast.
 */

/** Describes the focused element and whether its focus indicator is actually painted. */
async function focusState(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return null;
    const style = getComputedStyle(el);
    const outlined = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
    const ringed = style.boxShadow !== 'none';
    const rect = el.getBoundingClientRect();
    return {
      tag: el.tagName.toLowerCase(),
      text: (el.textContent ?? '').trim().slice(0, 60),
      href: el.getAttribute('href'),
      hasFocusIndicator: outlined || ringed,
      onScreen: rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight,
      inMain: el.closest('main') !== null,
      inHeader: el.closest('header') !== null,
    };
  });
}

test.describe('keyboard', () => {
  test('skip link is the first stop, becomes visible and jumps to the content', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Tab');

    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).toBeFocused();
    // sr-only (1px, clipped) until focused, then a real, readable pill at the top-left
    await expect(skip).toBeInViewport();
    const box = await skip.boundingBox();
    expect(box?.width ?? 0, 'focused skip link should be un-clipped').toBeGreaterThan(40);
    expect(box?.height ?? 0).toBeGreaterThan(20);

    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#main$/);
    // The next Tab must land inside <main>, i.e. the header navigation was skipped.
    await page.keyboard.press('Tab');
    const next = await focusState(page);
    expect(next?.inMain, `focus after the skip link landed on <${next?.tag}> “${next?.text}”`).toBe(true);
  });

  test('mega menu links are reachable with Tab and show a visible focus ring', async ({ page }, testInfo) => {
    test.skip(!isDesktopProject(testInfo), 'the mega menu exists on desktop only (phones use the drawer)');
    await page.goto('/');
    const nav = page.getByRole('banner').getByRole('navigation', { name: 'Menu' });
    const category = nav.getByRole('link', { name: /^T-Shirts/ });

    // closed: the panel is in the HTML (for crawlers) but hidden from sight and from the tab order
    await expect(category).toBeHidden();

    await nav.getByRole('link', { name: 'Products' }).first().focus();
    // :focus-within opens the panel without any JavaScript
    await expect(category).toBeVisible();

    await page.keyboard.press('Tab');
    await expect(nav.getByRole('link', { name: 'All products' })).toBeFocused();
    let state = await focusState(page);
    expect(state?.hasFocusIndicator, 'focused mega-menu link should have a visible focus ring').toBe(true);

    await page.keyboard.press('Tab');
    await expect(category).toBeFocused();
    await expect(category).toBeVisible();
    state = await focusState(page);
    expect(state?.hasFocusIndicator).toBe(true);
    expect(state?.onScreen).toBe(true);

    // Enter follows the link like any other
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/products\/t-shirts$/);
  });

  test('every focus stop in the header is visible and labelled', async ({ page }) => {
    await page.goto('/');
    const seen: string[] = [];
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      const state = await focusState(page);
      if (!state || !state.inHeader) {
        if (seen.length > 0) break; // left the header
        continue; // skip link / ribbon come first
      }
      expect(state.hasFocusIndicator, `no focus indicator on header <${state.tag}> “${state.text}”`).toBe(
        true,
      );
      expect(state.onScreen, `focused header <${state.tag}> “${state.text}” is off screen`).toBe(true);
      seen.push(state.text);
    }
    expect(seen.length, 'header should contain keyboard-reachable controls').toBeGreaterThan(2);
  });

  test('phone navigation drawer: opens, traps focus, closes with Escape and restores focus', async ({
    page,
  }, testInfo) => {
    test.skip(!isMobileProject(testInfo), 'phone project only');
    await page.goto('/');
    const trigger = page.getByRole('banner').getByRole('button', { name: /^menu$/i });
    const drawer = await openMobileMenu(page);

    await expect(drawer.getByRole('link', { name: 'Products' }).first()).toBeVisible();
    await expect(drawer.getByRole('link', { name: /get a bulk quote/i })).toBeVisible();
    await expect(drawer.getByRole('button', { name: /close/i })).toBeVisible();

    await page.keyboard.press('Tab');
    expect(
      await page.evaluate(() => document.activeElement?.closest('dialog, [role="dialog"]') !== null),
    ).toBe(true);

    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(trigger).toBeFocused();
  });
});

test.describe('screen-reader structure', () => {
  for (const path of ['/', '/hi', CATEGORY_PATH, PRODUCT_PATH, '/bulk-order', '/how-to-order']) {
    test(`landmarks, headings and names on ${path}`, async ({ page }) => {
      await page.goto(path);

      await expect(page.locator('html')).toHaveAttribute('lang', path.startsWith('/hi') ? 'hi-IN' : 'en-IN');
      expect((await page.title()).trim()).not.toBe('');

      // landmarks
      await expect(page.getByRole('banner')).toHaveCount(1);
      await expect(page.getByRole('main')).toHaveCount(1);
      await expect(page.getByRole('contentinfo')).toHaveCount(1);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);

      const problems = await page.evaluate(() => {
        const issues: string[] = [];
        const isRendered = (el: Element) => (el as HTMLElement).getClientRects().length > 0;
        const describe = (el: Element) => el.outerHTML.replace(/\s+/g, ' ').slice(0, 120);
        const labelledBy = (el: Element) =>
          (el.getAttribute('aria-labelledby') ?? '')
            .split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent?.trim() ?? '')
            .join(' ')
            .trim();
        const name = (el: Element) =>
          el.getAttribute('aria-label')?.trim() ||
          labelledBy(el) ||
          (el.textContent ?? '').trim() ||
          Array.from(el.querySelectorAll('img[alt], svg[aria-label]'))
            .map((n) => n.getAttribute('alt') ?? n.getAttribute('aria-label') ?? '')
            .join(' ')
            .trim() ||
          el.getAttribute('title')?.trim() ||
          '';

        // every image has an alt attribute (empty is fine for decorative images)
        for (const img of document.querySelectorAll('img:not([alt])'))
          issues.push(`img without alt: ${describe(img)}`);

        // icon-only links and buttons still have an accessible name
        for (const el of document.querySelectorAll('a[href], button, [role="button"]')) {
          if (!isRendered(el) || el.closest('[aria-hidden="true"]')) continue;
          if (!name(el)) issues.push(`control without accessible name: ${describe(el)}`);
        }

        // every visible form control is labelled
        for (const el of document.querySelectorAll('input, select, textarea')) {
          const input = el as HTMLInputElement;
          if (input.type === 'hidden' || !isRendered(el) || el.closest('[aria-hidden="true"]')) continue;
          const labelled =
            (input.labels?.length ?? 0) > 0 ||
            Boolean(el.getAttribute('aria-label')?.trim()) ||
            Boolean(labelledBy(el)) ||
            Boolean(el.getAttribute('title')?.trim());
          if (!labelled) issues.push(`form control without label: ${describe(el)}`);
        }

        // navigation landmarks are distinguishable when there are several
        const navs = Array.from(document.querySelectorAll('nav')).filter(isRendered);
        if (navs.length > 1) {
          for (const nav of navs) {
            if (!nav.getAttribute('aria-label') && !nav.getAttribute('aria-labelledby')) {
              issues.push(`unnamed <nav>: ${describe(nav)}`);
            }
          }
        }

        // ids referenced by ARIA naming attributes exist
        // (aria-controls is not checked: closed tabs / accordions legitimately point at unmounted panels)
        for (const el of document.querySelectorAll('[aria-labelledby], [aria-describedby]')) {
          for (const attr of ['aria-labelledby', 'aria-describedby']) {
            for (const id of (el.getAttribute(attr) ?? '').split(/\s+/).filter(Boolean)) {
              if (!document.getElementById(id))
                issues.push(`${attr} points at missing #${id}: ${describe(el)}`);
            }
          }
        }
        return issues;
      });
      expect(problems, 'accessibility smoke problems').toEqual([]);
    });
  }

  test('language switcher exposes its state', async ({ page }, testInfo) => {
    await page.goto('/hi');
    const scope = isMobileProject(testInfo) ? await openMobileMenu(page) : page.getByRole('banner');
    const group = scope.getByRole('group', { name: /Language/ });
    await expect(group.getByRole('link', { name: 'हिन्दी' })).toHaveAttribute('aria-current', 'true');
    await expect(group.getByRole('link', { name: 'English' })).not.toHaveAttribute('aria-current', 'true');
    await expect(group.getByRole('link', { name: 'English' })).toHaveAttribute('hreflang', 'en');
  });

  test('touch targets in the phone action bar are at least 44px tall', async ({ page }, testInfo) => {
    test.skip(!isMobileProject(testInfo), 'phone project only');
    await page.goto('/');
    const bar = page.getByRole('navigation', { name: 'Get quote', exact: true });
    await expect(bar).toBeVisible();
    const links = bar.getByRole('link');
    await expect(links).toHaveCount(3);
    for (const link of await links.all()) {
      const box = await link.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  });
});
