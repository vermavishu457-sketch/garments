import { expect, test } from '@playwright/test';
import { DEVANAGARI } from '../support/content';

test.describe('/bulk-order', () => {
  test('shows the quote request form under the #quote anchor', async ({ page }) => {
    await page.goto('/bulk-order');
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1 })).toBeVisible();

    // the quote-form block renders into <section id="quote"> (the target of every "Get a bulk quote" button)
    const quote = page.locator('section#quote');
    await expect(quote).toBeVisible();
    await expect(quote).toHaveAttribute('data-block', 'quote-form');
    await expect(quote.getByRole('heading').first()).toBeVisible();

    // a real, labelled form — not a "contact us" placeholder
    const form = quote.locator('form').first();
    await expect(form).toBeVisible();
    const fields = quote.getByRole('textbox');
    expect(await fields.count(), 'quote form should have labelled text fields').toBeGreaterThan(1);
    await expect(quote.getByRole('textbox', { name: /name|नाम/i }).first()).toBeVisible();
    await expect(
      quote.getByRole('textbox', { name: /phone|mobile|whatsapp|मोबाइल|फ़ोन/i }).first(),
    ).toBeVisible();
    // multi-step form: either a "next" step or the submit button is offered
    await expect(
      quote
        .getByRole('button', {
          name: /next|continue|submit|send|request|quote|आगे|भेजें|कोटेशन/i,
        })
        .first(),
    ).toBeVisible();
  });

  test('deep link /bulk-order#quote scrolls to the form', async ({ page }) => {
    await page.goto('/bulk-order#quote');
    await expect(page.locator('section#quote')).toBeInViewport();
  });

  test('the bot honeypot is present but invisible to people and assistive technology', async ({ page }) => {
    await page.goto('/bulk-order');
    const honeypot = page.locator('section#quote input[name="company_website"]');
    await expect(honeypot).toHaveCount(1);
    await expect(honeypot).toHaveAttribute('tabindex', '-1');
    await expect(honeypot).not.toBeInViewport();
    // hidden from the accessibility tree, so screen-reader users are never asked to fill it
    await expect(page.getByRole('textbox', { name: /company website/i })).toHaveCount(0);
  });

  test('Hindi version has the same form', async ({ page }) => {
    await page.goto('/hi/bulk-order');
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi-IN');
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(DEVANAGARI);
    const quote = page.locator('section#quote');
    await expect(quote).toBeVisible();
    await expect(quote.locator('form').first()).toBeVisible();
    // field labels are translated (matched through the accessibility tree, which skips the honeypot)
    await expect(quote.getByRole('textbox', { name: DEVANAGARI }).first()).toBeVisible();
  });
});

test.describe('/how-to-order', () => {
  for (const [path, lang] of [
    ['/how-to-order', 'en-IN'],
    ['/hi/how-to-order', 'hi-IN'],
  ] as const) {
    test(`explains ordering and payment (${lang})`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      const main = page.getByRole('main');
      await expect(main.getByRole('heading', { level: 1 })).toHaveText(
        lang === 'hi-IN' ? /ऑर्डर/ : /how to order/i,
      );
      // more than a title: the page has real sections, and mentions the payment methods buyers ask about
      expect(await main.getByRole('heading').count()).toBeGreaterThan(3);
      await expect(main).toContainText(/UPI/);
      await expect(main).toContainText(/GST/);
    });
  }
});
