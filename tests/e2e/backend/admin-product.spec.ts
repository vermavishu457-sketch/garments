import { isDesktopProject, runId } from '../support/env';
import { fillIfEmpty, mustChoose } from '../support/forms';
import { expectAfterReload } from '../support/navigation';
import { expect, test } from '../support/session';

/**
 * Admin → Products → New (components/admin/catalog/ProductEditor): create a
 * product with generated colour × size variants, publish it, and see it on the
 * public catalog — which also proves the cache invalidation after an admin save.
 * Leaves an "E2E Test Tee …" product in the TEST project on purpose: the suite
 * never deletes data (archive it from the admin when you want it gone).
 */
test.skip(!process.env.E2E_SUPABASE, 'needs a Supabase test project');

test('admin creates and publishes a product with variants', async ({ adminPage: admin, page }, testInfo) => {
  test.skip(!isDesktopProject(testInfo), 'desktop project only');
  test.setTimeout(180_000);

  const id = runId();
  const name = `E2E Test Tee ${id}`;
  const slug = `e2e-test-tee-${id}`;
  const publicPath = `/products/t-shirts/${slug}`;
  const editor = admin.getByRole('main');
  const tab = (label: string) => editor.getByRole('tab', { name: new RegExp(`^${label}`) });

  await test.step('the product does not exist yet', async () => {
    expect((await page.request.get(publicPath)).status()).toBe(404);
  });

  await test.step('Basics: name, slug, category', async () => {
    await admin.goto('/admin/products/new');
    const nameField = editor.getByLabel('Product name (English)');
    // Retried: the editor is a client component; typing before hydration would be lost when React takes over.
    await expect(async () => {
      await nameField.fill(name);
      // the slug is derived from the name as you type — proof that the form is live
      await expect(editor.getByLabel('URL slug')).toHaveValue(slug, { timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await mustChoose(editor, /^Category/, /T-Shirts/i);
    await fillIfEmpty(
      editor,
      /^Short description \(English\)/,
      'Automated end-to-end test product. Safe to archive.',
    );
  });

  await test.step('Specs and tax rules', async () => {
    await tab('Specs').click();
    await fillIfEmpty(editor, /^Fabric/, '100% Cotton');
    await fillIfEmpty(editor, /^GSM/, '180');

    await tab('Tax & order rules').click();
    await fillIfEmpty(editor, /^HSN code/, '6109');
    // MOQ and lead time are suggested from the category (business decisions are never invented)…
    const moq = editor.getByLabel(/^MOQ/);
    // …and only filled by the test when the category has no default.
    if ((await moq.inputValue()) === '') await moq.fill('50');
    await fillIfEmpty(editor, /^Lead time/, '12');
  });

  await test.step('Variants: generate colour × size rows', async () => {
    await tab('Variants').click();
    const colour = editor.getByLabel('New colour name');
    await colour.fill('Navy Blue');
    // its "Add" button is the next button after the input (Enter is only bound on the sizes input)
    await colour.locator('xpath=following::button[1]').click();
    await editor.getByRole('button', { name: '+ S – XXL' }).click();

    await editor.getByLabel('Price ₹ (incl. GST)').fill('499');
    await editor.getByLabel('MRP ₹', { exact: true }).fill('699');
    await editor.getByLabel('Stock', { exact: true }).fill('25');

    await editor.getByRole('button', { name: /^Generate \d+ variants?$/ }).click();
    await expect(editor.getByLabel('SKU for Navy Blue M')).not.toHaveValue('');
    await expect(editor.getByLabel('Price for Navy Blue M')).toHaveValue('499');
    await expect(editor.getByLabel('Stock for Navy Blue XXL')).toHaveValue('25');
  });

  await test.step('publish and save', async () => {
    await editor.getByLabel('Status', { exact: true }).selectOption('published');
    // nothing blocks publishing (a retail product needs at least one active variant; images need alt text)
    await expect(editor.getByText('Before this product can be published')).toHaveCount(0);
    await editor.getByRole('button', { name: 'Save & publish' }).click();
    // a successful create leaves /new for the product's own edit page
    await expect(admin).toHaveURL(/\/admin\/products\/[0-9a-f-]{36}/, { timeout: 30_000 });
    await expect(editor.getByLabel('Product name (English)')).toHaveValue(name);
    await expect(editor.getByLabel('Status', { exact: true })).toHaveValue('published');
  });

  await test.step('it is listed in Admin → Products', async () => {
    await admin.goto(`/admin/products?q=${encodeURIComponent(name)}`);
    await expect(admin.getByRole('link', { name }).first()).toBeVisible();
  });

  await test.step('it is live on the public catalog with price, MOQ and sizes', async () => {
    await page.goto(publicPath);
    // retried with reloads: the catalog is cached (ISR) and is invalidated by the admin save
    await expectAfterReload(
      page,
      async () => {
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(name, { timeout: 3_000 });
      },
      { timeout: 60_000, message: 'new product should appear on the public site' },
    );
    const main = page.getByRole('main');
    await expect(main.getByText(/₹\s?499/).first()).toBeVisible();
    await expect(main.getByText(/MOQ/i).first()).toBeVisible();
    await expect(main.getByRole('radio', { name: 'Navy Blue' })).toBeVisible();
    await expect(main.getByRole('radio', { name: 'XXL', exact: true })).toBeVisible();

    // …and on its category page (also cached, so polled)
    await expect
      .poll(async () => (await (await page.request.get('/products/t-shirts')).text()).includes(slug), {
        message: 'category page should list the new product',
        timeout: 30_000,
      })
      .toBe(true);
  });
});
