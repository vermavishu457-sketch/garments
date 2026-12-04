import { expect, test, type Page } from '@playwright/test';
import { expectScreen, expectTitle, message, openTally, press, seedSample, title, typeText } from './support';

/**
 * Visual-fidelity checks for the chrome and master screens (SPEC §2–§3.10):
 * the searchable "List of Masters", Go To's Common Reports and blank title,
 * fixed-width Yes/No / amount / date boxes in forms, the dimmed work area under
 * a top-menu drop-down.
 */

const box = async (page: Page, testId: string) => (await page.getByTestId(testId).boundingBox())!;

test.describe('visual: chrome and masters', () => {
  test.beforeEach(async ({ page }) => {
    await openTally(page);
    await seedSample(page);
  });

  test('List of Masters: grouped selection list, typing filters, hot keys still open a master', async ({
    page,
  }) => {
    await press(page, 'c');
    await expectScreen(page, 'masters.create');
    await expectTitle(page, 'Master Creation');
    const screen = page.getByTestId('t-masters-create');
    await expect(screen.locator('.t-list-title')).toHaveText('List of Masters');
    await expect(screen.locator('.t-list-header').first()).toHaveText('Accounting Masters');
    await expect(screen.locator('.t-list-action')).toContainText(['Change Company', 'Show Inactive']);
    // The bar starts on the first master, not on an action row.
    await expect(screen.locator('.t-list-item.is-active')).toHaveText('Group');

    // A letter that is not a hot key starts a filter; headings without matches go away.
    await typeText(page, 'c');
    await expect(page.getByTestId('t-masters-query')).toHaveText('c');
    await typeText(page, 'ost');
    await expect(screen.locator('.t-list-item')).toHaveCount(0);
    await press(page, 'Backspace');
    await press(page, 'Backspace');
    await press(page, 'Backspace');
    await typeText(page, 'urr');
    await expect(screen.locator('.t-list-item')).toHaveText(['Currency']);
    await expect(screen.locator('.t-list-header')).toHaveText(['Accounting Masters']);
    // Esc clears the typed text first, then leaves the screen.
    await press(page, 'Escape');
    await expect(page.getByTestId('t-masters-query')).toHaveText('');
    await expectScreen(page, 'masters.create');

    // Down/Enter work like any Tally list.
    await press(page, 'Down');
    await expect(screen.locator('.t-list-item.is-active')).toHaveText('Ledger');
    await press(page, 'Enter');
    await expectScreen(page, 'ledger.create');
    await press(page, 'Escape');
    await expectScreen(page, 'masters.create');

    // Show Inactive lists the masters whose feature is off, greyed; they do not open.
    await expect(screen).not.toContainText('Cost Centre');
    await screen.locator('.t-list-action', { hasText: 'Show Inactive' }).click();
    const inactive = screen.locator('.t-list-item.is-disabled', { hasText: 'Cost Centre' });
    await expect(inactive).toBeVisible();
    await inactive.click({ force: true }); // aria-disabled: Playwright would wait for it to be enabled
    await expect(message(page)).toContainText('Enable Cost Centres');
    await expectScreen(page, 'masters.create');
    await expect(screen.locator('.t-list-action', { hasText: 'Hide Inactive' })).toBeVisible();

    // The hot key of an active master still opens it straight away.
    await press(page, 'u');
    await expectScreen(page, 'unit.create');
  });

  test('List of Masters works with the mouse; Chart of Accounts uses plural names', async ({ page }) => {
    await press(page, 'h');
    await expectScreen(page, 'masters.chart');
    const screen = page.getByTestId('t-masters-chart');
    await expect(screen.locator('.t-list-title')).toHaveText('Chart of Accounts');
    await screen.locator('.t-list-item', { hasText: 'Stock Items' }).click();
    await expectScreen(page, 'stockItem.list');
    await press(page, 'Escape');
    await expectScreen(page, 'masters.chart');
    await screen.locator('.t-list-action', { hasText: 'Change Company' }).click();
    await expectScreen(page, 'company.select');
  });

  test('Go To: Common Reports first, shortcut actions, and a blank screen name in the title strip', async ({
    page,
  }) => {
    await press(page, 'Alt+G');
    const goto = page.getByTestId('t-goto');
    await expect(goto).toBeVisible();
    await expect(goto.locator('.t-list-header').first()).toHaveText('Common Reports');
    await expect(goto.locator('.t-list-item.is-active')).toHaveText('Balance Sheet');
    await expect(goto.locator('.t-list-action')).toContainText([
      'Create Voucher',
      'Create Master',
      'Alter Master',
      'Expand All',
    ]);
    // TallyPrime blanks the screen name while Go To is open.
    await expect(title(page)).toBeHidden();
    // Typing lists each report once (the Common Reports copies are not repeated).
    await typeText(page, 'Trial Balance');
    await expect(goto.locator('.t-list-item', { hasText: /^Trial Balance/ })).toHaveCount(1);
    await press(page, 'Escape');
    await goto.locator('.t-list-action', { hasText: 'Create Master' }).click();
    await expect(goto).toBeHidden();
    await expectScreen(page, 'masters.create');
    await expect(title(page)).toBeVisible();
  });

  test('form boxes: Yes/No, number and date fields keep their own width (not the whole column)', async ({
    page,
  }) => {
    await page.evaluate(() =>
      (window as unknown as { __tally: { nav: { push(id: string): void } } }).__tally.nav.push('features'),
    );
    await expectScreen(page, 'features');
    const yes = await box(page, 't-feature-billWise');
    expect(yes.width).toBeLessThan(160);

    await press(page, 'Escape');
    await press(page, 'F2');
    const date = page.locator('.t-dialog input.t-date');
    await expect(date).toBeVisible();
    expect((await date.boundingBox())!.width).toBeLessThan(260);
    await press(page, 'Escape');

    await press(page, 'c');
    await press(page, 'u');
    await expectScreen(page, 'unit.create');
    const decimals = page.locator('[data-screen="unit.create"] input.t-number');
    expect((await decimals.boundingBox())!.width).toBeLessThan(160);
  });

  test('top-menu drop-down greys the work area behind it', async ({ page }) => {
    await press(page, 'Alt+K');
    await expect(page.getByTestId('t-dropdown')).toBeVisible();
    const dim = await page.evaluate(
      () => getComputedStyle(document.querySelector('.t-main')!, '::after').backgroundColor,
    );
    expect(dim).not.toBe('rgba(0, 0, 0, 0)');
    await press(page, 'Escape');
    await expect(page.getByTestId('t-dropdown')).toBeHidden();
    const none = await page.evaluate(
      () => getComputedStyle(document.querySelector('.t-main')!, '::after').content,
    );
    expect(none === 'none' || none === 'normal').toBe(true);
  });
});
