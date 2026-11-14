import { expect, type Locator, type Page } from '@playwright/test';
import { textPattern } from './content';

/**
 * "Content is never hidden" checks (Prompt 14: JS disabled, reduced motion, SEO).
 *
 * Why not just `toBeVisible()`: Playwright treats `opacity: 0` as visible. An
 * animation library that hides text until it scrolls into view would pass a
 * plain visibility check while being invisible to a visitor (and risky for SEO),
 * so we walk up the ancestors and multiply opacity ourselves.
 */
export type RenderState = {
  /** product of the opacity of the element and all its ancestors */
  opacity: number;
  /** false when the element or an ancestor is display:none */
  rendered: boolean;
  visibility: string;
  /** inline styles a script (or SSR) could have used to hide the element */
  inlineHidden: boolean;
  label: string;
};

/** Runs in the browser. Kept free of closures so it can be serialised by Playwright. */
function readRenderState(element: Element): RenderState {
  let opacity = 1;
  let rendered = true;
  for (let node: Element | null = element; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.display === 'none') rendered = false;
    opacity *= Number(style.opacity);
  }
  const inline = element instanceof HTMLElement ? element.style : null;
  return {
    opacity,
    rendered,
    visibility: getComputedStyle(element).visibility,
    inlineHidden: Boolean(
      inline && (inline.opacity === '0' || inline.display === 'none' || inline.visibility === 'hidden'),
    ),
    label: `${element.tagName.toLowerCase()}[data-motion="${element.getAttribute('data-motion') ?? ''}"] “${(
      element.textContent ?? ''
    )
      .trim()
      .slice(0, 50)}”`,
  };
}

/**
 * Asserts one element is really perceivable. With `scroll` the element is first
 * centred in the viewport: phones use a CSS-only scroll-driven entry fade
 * (`animation-timeline: view()`), so an element below the fold legitimately sits
 * at opacity ≈ 0 until it enters — what must hold is that it is fully opaque
 * once the visitor gets there, with no JavaScript involved.
 */
export async function expectPerceivable(locator: Locator, options: { scroll?: boolean } = {}): Promise<void> {
  if (options.scroll) {
    await locator.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  }
  await expect(locator).toBeVisible();
  // Polled: the scroll timeline is sampled on the next frame after scrolling.
  await expect
    .poll(async () => (await locator.evaluate(readRenderState)).opacity, {
      message: `effective opacity of ${locator.toString()}`,
    })
    .toBeGreaterThan(0.99);
}

/** Every heading in `titles` exists as a real heading and is perceivable. */
export async function expectHeadingsPerceivable(
  page: Page,
  titles: readonly string[],
  options: { scroll?: boolean } = {},
): Promise<void> {
  for (const title of titles) {
    const heading = page.getByRole('heading', { name: textPattern(title) }).first();
    await expectPerceivable(heading, options);
  }
}

/**
 * Checks every `[data-motion]` element on the page (the hooks the desktop
 * animation engine enhances). Elements that are not rendered at this viewport
 * (responsive variants, the aria-hidden marquee duplicate) are skipped; all others
 * must be opaque, `visibility: visible` and free of inline hiding styles.
 * Returns how many elements were verified so callers can assert the page has some.
 */
export async function visibleEverywhere(page: Page, options: { scroll?: boolean } = {}): Promise<number> {
  const elements = page.locator('[data-motion]');
  const count = await elements.count();
  let verified = 0;
  for (let i = 0; i < count; i++) {
    const element = elements.nth(i);
    const before = await element.evaluate(readRenderState);
    expect(before.inlineHidden, `${before.label} must not be hidden with inline styles`).toBe(false);
    if (!before.rendered) continue;
    if (options.scroll) {
      await element.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    }
    await expect
      .poll(async () => (await element.evaluate(readRenderState)).opacity, {
        message: `${before.label} must be fully opaque`,
      })
      .toBeGreaterThan(0.99);
    expect((await element.evaluate(readRenderState)).visibility, `${before.label} visibility`).toBe(
      'visible',
    );
    verified++;
  }
  return verified;
}

/** No element in <main> is hidden by an inline `opacity: 0` (how a script would pre-hide content). */
export async function expectNoInlineHiddenContent(page: Page): Promise<void> {
  const offenders = await page.locator('main [style]').evaluateAll((nodes) =>
    nodes
      .filter((node): node is HTMLElement => node instanceof HTMLElement)
      .filter(
        (node) =>
          (node.style.opacity === '0' || node.style.visibility === 'hidden') &&
          (node.textContent ?? '').trim() !== '',
      )
      .map((node) => `${node.tagName.toLowerCase()} “${(node.textContent ?? '').trim().slice(0, 40)}”`),
  );
  expect(offenders, 'text content hidden with inline styles').toEqual([]);
}
