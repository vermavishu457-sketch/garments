import { expect, test } from '@playwright/test';
import { DEVANAGARI } from '../support/content';
import { CATEGORY_PATH, PRODUCT_PATH } from '../support/env';

/**
 * Catalog pages render from the demo catalog (lib/demo/catalog.ts) when no
 * database is connected, and from the seeded rows (`npm run db:seed`) otherwise.
 */
const RETAIL = /retail|single piece|buy (one|1|single)|रिटेल|एक पीस/i;
const BULK = /bulk|wholesale|बल्क|थोक/i;
const PRICE = /₹\s?[\d,]+/;

test.describe('category page', () => {
  test('lists products with MOQ and links to the product page', async ({ page }) => {
    await page.goto(CATEGORY_PATH);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1 })).toContainText(/t-shirts/i);
    await expect(main.getByText(/MOQ/i).first()).toBeVisible();

    const product = main.locator(`a[href$="${PRODUCT_PATH}"]`).first();
    await expect(product).toBeVisible();
    await product.click();
    await expect(page).toHaveURL(new RegExp(`${PRODUCT_PATH}$`));
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toContainText(
      /Classic Crew Neck T-Shirt/i,
    );
  });
});

test.describe('product page', () => {
  test('shows price, MOQ and the retail / bulk toggle', async ({ page }) => {
    await page.goto(PRODUCT_PATH);
    const main = page.getByRole('main');

    await expect(main.getByRole('heading', { level: 1 })).toContainText(/Classic Crew Neck T-Shirt/i);
    // price in INR, visible without interaction (server-rendered primary content)
    await expect(main.getByText(PRICE).first()).toBeVisible();
    // minimum order quantity for bulk buyers
    await expect(main.getByText(/MOQ|minimum order/i).first()).toBeVisible();

    // One product, two ways to buy. The toggle is a real tablist inside <section id="buy"> (BuyPanel):
    // "Buy for myself · Retail" and "Buy in bulk · B2B · MOQ n pcs".
    const buy = main.locator('#buy');
    const retail = buy.getByRole('tab', { name: RETAIL });
    const bulk = buy.getByRole('tab', { name: BULK });
    await expect(retail).toBeVisible();
    await expect(bulk).toBeVisible();
    await expect(bulk).toContainText(/MOQ\s*\d+/);

    // Retried: the toggle is a client island, so the first click can land before hydration.
    await expect(async () => {
      await bulk.click();
      await expect(bulk).toHaveAttribute('aria-selected', 'true', { timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
    await expect(retail).toHaveAttribute('aria-selected', 'false');
    // bulk mode: quantity per size and colour, MOQ in view, single-piece controls gone
    const panel = buy.getByRole('tabpanel');
    await expect(panel).toHaveCount(1);
    await expect(panel.getByText(/MOQ|minimum order/i).first()).toBeVisible();
    await expect(panel.getByRole('spinbutton').first()).toBeVisible();
    await expect(main.getByRole('button', { name: /^add to cart$/i })).toHaveCount(0);

    await retail.click();
    await expect(retail).toHaveAttribute('aria-selected', 'true');
    await expect(bulk).toHaveAttribute('aria-selected', 'false');
    // retail mode: colour and size pickers with an inclusive price
    const retailPanel = buy.getByRole('tabpanel');
    await expect(retailPanel.getByRole('radiogroup').first()).toBeVisible();
    await expect(retailPanel.getByText(PRICE).first()).toBeVisible();
    await expect(retailPanel.getByRole('button', { name: /add to cart|कार्ट/i }).first()).toBeVisible();
  });

  test('prices, MOQ and both buying modes are in the server HTML (no client-only content)', async ({
    request,
  }) => {
    const html = await (await request.get(PRODUCT_PATH)).text();
    expect(html).toMatch(/₹\s?[\d,]+/);
    expect(html).toMatch(/MOQ/);
    expect(html).toContain('id="buy-panel-retail"');
    expect(html).toContain('id="buy-panel-bulk"');
  });

  test('carries Product structured data and honest demo labelling', async ({ page }) => {
    await page.goto(PRODUCT_PATH);
    const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
    const types = blocks.flatMap((text) => {
      const parsed: unknown = JSON.parse(text);
      const nodes = Array.isArray(parsed) ? parsed : [parsed];
      return nodes.flatMap((node) => {
        const type = (node as { '@type'?: string | string[] })['@type'];
        return Array.isArray(type) ? type : type ? [type] : [];
      });
    });
    expect(types).toContain('Product');
    expect(types).toContain('BreadcrumbList');
    // never invent ratings: the demo catalog has no reviews, so there must be no rating markup at all
    if (!process.env.E2E_SUPABASE) expect(blocks.join('\n')).not.toContain('AggregateRating');
  });

  test('Hindi product page is translated', async ({ page }) => {
    await page.goto(`/hi${PRODUCT_PATH}`);
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi-IN');
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 1 })).toHaveText(DEVANAGARI);
    await expect(main.getByText(PRICE).first()).toBeVisible();
    await expect(main.getByText(/MOQ/).first()).toBeVisible();
  });
});
