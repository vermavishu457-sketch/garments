import { expect, test, type Page } from '@playwright/test';
import {
  confirmBox,
  expectScreen,
  listPopup,
  openTally,
  press,
  seedSample,
  topScreen,
  typeText,
  withTally,
} from './support';

/**
 * Regressions from the UI review: leaving a screen with unsaved input (Ctrl+Q / Ctrl+G /
 * Ctrl+F3 ask "Quit ?"), Enter on a moved list bar, no "Quit ?" for untouched
 * alterations, list panels of hidden screens, the cursor coming back after a dialog
 * or a sub-screen, Go To keeping its search box, and Gateway > Vouchers.
 *
 *   TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts ui-review
 */

function vis(page: Page, testId: string) {
  return page.locator(`[data-testid="${testId}"]:visible`);
}

async function screens(page: Page): Promise<string[]> {
  return page
    .locator('.t-screen')
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.screen ?? ''));
}

async function push(page: Page, screen: string, params: Record<string, unknown> = {}): Promise<void> {
  await page.evaluate(
    ([s, p]) =>
      (window as unknown as { __tally: { nav: { push(s: string, p: unknown): void } } }).__tally.nav.push(
        s,
        p,
      ),
    [screen, params] as const,
  );
  await expectScreen(page, screen);
}

async function focusedTestId(page: Page): Promise<string | null> {
  return page.evaluate(
    () =>
      (document.activeElement as HTMLElement | null)?.dataset.testid ??
      document.activeElement?.tagName ??
      null,
  );
}

async function idOf(page: Page, kind: string, name: string): Promise<string> {
  return withTally(
    page,
    (t, a: { kind: string; name: string }) =>
      t.store.list(t.app.companyId!, a.kind).find((r) => r.data.name === a.name)!.id,
    { kind, name },
  );
}

test.describe('leaving a screen with unsaved input', () => {
  test('Ctrl+Q asks "Quit ?" in a changed form and closes one screen only', async ({ page }) => {
    await openTally(page);
    await seedSample(page);
    await press(page, 'c');
    await expectScreen(page, 'masters.create');
    await push(page, 'ledger.create');
    await expect(vis(page, 't-ledger-name')).toBeFocused();
    await typeText(page, 'Zed');
    await press(page, 'Ctrl+Q');
    await expect(confirmBox(page)).toContainText(/Quit ?\?/);
    await press(page, 'n');
    await expect(confirmBox(page)).toHaveCount(0);
    await expectScreen(page, 'ledger.create');
    await expect(vis(page, 't-ledger-name')).toHaveValue('Zed');
    await press(page, 'Ctrl+Q');
    await press(page, 'y');
    await expectScreen(page, 'masters.create');
    expect(await screens(page)).toEqual(['gateway', 'masters.create']);

    // A screen without a form: Ctrl+Q closes just that screen too.
    await push(page, 'report.trial-balance');
    await press(page, 'Ctrl+Q');
    await expectScreen(page, 'masters.create');
  });

  test('Ctrl+G Switch To and Ctrl+F3 Shut ask "Quit ?" before dropping a changed voucher or master', async ({
    page,
  }) => {
    await openTally(page);
    const { name } = await seedSample(page);
    await press(page, 'v');
    await expectScreen(page, 'voucher.entry');
    await press(page, 'F5');
    await expect(vis(page, 't-vch-type')).toHaveText('Payment');
    await expect(vis(page, 't-vch-account')).toBeFocused();
    await typeText(page, 'Cash');
    await press(page, 'Enter');
    await expect(vis(page, 't-vch-ledger-lines-0')).toBeFocused();
    await typeText(page, 'Rent');
    await press(page, 'Enter');
    await expect(vis(page, 't-vch-amount-lines-0')).toBeFocused();
    await typeText(page, '5000');

    await press(page, 'Ctrl+G');
    await expect(page.getByTestId('t-goto')).toBeVisible();
    await typeText(page, 'day book');
    await press(page, 'Enter');
    await expect(confirmBox(page)).toContainText(/Quit ?\?/);
    await press(page, 'n');
    await expectScreen(page, 'voucher.entry');
    await expect(vis(page, 't-vch-ledger-lines-0')).toHaveValue('Rent');

    await press(page, 'Ctrl+F3');
    await expect(confirmBox(page)).toContainText(/Quit ?\?/);
    await press(page, 'n');
    await expectScreen(page, 'voucher.entry');
    expect(await withTally(page, (t) => t.app.companyId)).not.toBeNull();

    await press(page, 'Ctrl+G');
    await typeText(page, 'day book');
    await press(page, 'Enter');
    await press(page, 'y');
    await expectScreen(page, 'report.daybook');
    expect(await screens(page)).toEqual(['gateway', 'report.daybook']);

    // Unchanged screens switch and shut without asking.
    await press(page, 'Ctrl+F3');
    await expectScreen(page, 'gateway');
    await expect(confirmBox(page)).toHaveCount(0);
    await expect(page.locator('.t-gw-company.is-open')).toHaveCount(0);
    await expect(page.locator('.t-gw-company')).toContainText(name);
  });

  test('F11 / F12 / Alt+F3 on their own screen do not stack copies', async ({ page }) => {
    await openTally(page);
    await seedSample(page);
    for (const [key, screen] of [
      ['F11', 'features'],
      ['F12', 'configure'],
      ['Alt+F3', 'company.select'],
    ] as const) {
      await press(page, key);
      await expectScreen(page, screen);
      await press(page, key);
      await press(page, key);
      expect(await screens(page)).toEqual(['gateway', screen]);
      await press(page, 'Esc');
      if (await confirmBox(page).isVisible()) await press(page, 'y');
      await expectScreen(page, 'gateway');
    }
  });
});

test.describe('selection lists', () => {
  test('Enter takes the row picked with Up/Down; an untouched alteration quits without asking', async ({
    page,
  }) => {
    await openTally(page);
    await seedSample(page);
    const rent = await idOf(page, 'ledger', 'Rent');

    // Untouched: Enter through Name, alias and Under, then Esc leaves at once.
    await push(page, 'ledger.alter', { id: rent });
    await expect(vis(page, 't-ledger-name')).toBeFocused();
    await press(page, 'Enter');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-under')).toBeFocused();
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-under')).not.toBeFocused();
    await press(page, 'Esc');
    await expect(confirmBox(page)).toHaveCount(0);
    await expectScreen(page, 'gateway');

    // Down twice on Under, Enter: the highlighted group is taken.
    await push(page, 'ledger.alter', { id: rent });
    await press(page, 'Enter');
    await press(page, 'Enter');
    const under = vis(page, 't-ledger-under');
    await expect(under).toBeFocused();
    await expect(under).toHaveValue('Indirect Expenses');
    await press(page, 'Down');
    await press(page, 'Down');
    const picked = (await listPopup(page).locator('.t-list-item.is-active').textContent())!.trim();
    expect(picked).not.toBe('Indirect Expenses');
    await press(page, 'Enter');
    await expect(under).toHaveValue(picked);
    await press(page, 'Esc');
    await expect(confirmBox(page)).toContainText(/Quit ?\?/);
    await press(page, 'y');
    await expectScreen(page, 'gateway');
  });

  test('Enter through an untouched Company Alteration (address lines too) quits without "Quit ?"', async ({
    page,
  }) => {
    await openTally(page);
    await seedSample(page);
    await push(page, 'company.alter');
    await expect(vis(page, 't-company-address-0')).toBeVisible();
    for (let i = 0; i < 9; i++) await press(page, 'Enter');
    await expect(vis(page, 't-company-address-0')).not.toBeFocused();
    await press(page, 'Esc');
    await expect(confirmBox(page)).toHaveCount(0);
    await expectScreen(page, 'gateway');
  });

  test('bill-wise Type of Ref: Down + Enter takes the highlighted type', async ({ page }) => {
    await openTally(page);
    await seedSample(page);
    await press(page, 'v');
    await press(page, 'F6');
    await expect(vis(page, 't-vch-type')).toHaveText('Receipt');
    await expect(vis(page, 't-vch-account')).toBeFocused();
    await typeText(page, 'Cash');
    await press(page, 'Enter');
    await expect(vis(page, 't-vch-ledger-lines-0')).toBeFocused();
    await typeText(page, 'Nashik Uni');
    await press(page, 'Enter');
    await expect(vis(page, 't-vch-amount-lines-0')).toBeFocused();
    await typeText(page, '1000');
    await press(page, 'Enter');
    const type = page.getByTestId('t-bill-type-0');
    await expect(type).toBeFocused();
    await expect(type).toHaveValue('Agst Ref');
    await press(page, 'Down');
    const picked = (await page.locator('.t-x-pop-item.is-active').textContent())!.replace('♦', '').trim();
    expect(picked).not.toBe('Agst Ref');
    await press(page, 'Enter');
    await expect(type).toHaveValue(picked);
  });

  test('typed text that matches nothing: Enter stays (no ♦ Primary / End of List by accident)', async ({
    page,
  }) => {
    await openTally(page);
    await seedSample(page);
    await push(page, 'group.create');
    await typeText(page, 'Zed Group');
    await press(page, 'Enter');
    await press(page, 'Enter'); // alias
    const under = vis(page, 't-group-under');
    await expect(under).toBeFocused();
    await typeText(page, 'qqqzz');
    await expect(listPopup(page).locator('.t-list-item')).toHaveCount(0);
    await press(page, 'Enter');
    await page.waitForTimeout(150);
    await expect(under).toBeFocused();
    await expect(under).toHaveValue('qqqzz');

    // Chart of Accounts: typed text without a match does not run "Change Company".
    await press(page, 'Esc'); // clears the typed text
    await press(page, 'Esc');
    await press(page, 'y');
    await expectScreen(page, 'gateway');
    await press(page, 'h');
    await expectScreen(page, 'masters.chart');
    await typeText(page, 'zzqq');
    await press(page, 'Enter');
    await page.waitForTimeout(150);
    await expectScreen(page, 'masters.chart');
  });

  test('a hidden screen keeps its List of … to itself', async ({ page }) => {
    await openTally(page);
    await seedSample(page);
    await push(page, 'report.ledger-vouchers');
    await expect(listPopup(page)).toBeVisible();
    await push(page, 'report.balance-sheet');
    await expect(listPopup(page)).toHaveCount(0);
    await press(page, 'Esc');
    await expectScreen(page, 'report.ledger-vouchers');
    await expect(listPopup(page)).toBeVisible();
  });
});

test.describe('the cursor comes back', () => {
  test('after F2 / Alt+G and after a sub-screen (F11), typing goes on in the same field', async ({
    page,
  }) => {
    await openTally(page);
    await seedSample(page);
    await push(page, 'ledger.create');
    await typeText(page, 'Zed');
    await press(page, 'Enter');
    await press(page, 'Enter');
    const under = vis(page, 't-ledger-under');
    await expect(under).toBeFocused();

    await press(page, 'F2');
    await expect(page.getByTestId('t-date-input')).toBeFocused();
    await press(page, 'Esc');
    await expect(under).toBeFocused();
    await typeText(page, 'sund');
    await expect(listPopup(page).locator('.t-list-item.is-active')).toContainText('Sundry');
    await press(page, 'Esc'); // clear the typed text

    await press(page, 'Alt+G');
    await expect(page.getByTestId('t-goto')).toBeVisible();
    // Tab / Shift+Tab keep the cursor in the Go To search box.
    await press(page, 'Tab');
    await press(page, 'Tab');
    await press(page, 'Shift+Tab');
    await expect(page.getByTestId('t-goto').locator('input')).toBeFocused();
    await press(page, 'Esc');
    await expect(under).toBeFocused();

    await press(page, 'F11');
    await expectScreen(page, 'features');
    await press(page, 'Esc');
    if (await confirmBox(page).isVisible()) await press(page, 'y');
    await expectScreen(page, 'ledger.create');
    await expect.poll(() => focusedTestId(page)).toBe('t-ledger-under');
    await typeText(page, 'sund');
    await expect(listPopup(page).locator('.t-list-item.is-active')).toContainText('Sundry');
  });

  test('Ledger Display: the address is read-only and Esc does not ask "Quit ?"', async ({ page }) => {
    await openTally(page);
    await seedSample(page);
    const nashik = await idOf(page, 'ledger', 'Nashik Uniform Centre');
    await push(page, 'ledger.display', { id: nashik });
    const address = page.locator('[data-testid="t-screen"] [data-testid^="t-ledger-address-"]');
    await expect(address.first()).toBeDisabled();
    await page.waitForTimeout(100);
    expect(await focusedTestId(page)).not.toMatch(/^t-ledger-address/);
    await press(page, 'Esc');
    await expect(confirmBox(page)).toHaveCount(0);
    await expectScreen(page, 'gateway');
  });
});

test('Gateway > Vouchers opens Sales first, then the voucher type saved last', async ({ page }) => {
  await openTally(page);
  await seedSample(page);
  await press(page, 'v');
  await expectScreen(page, 'voucher.entry');
  await expect(vis(page, 't-vch-type')).toHaveText('Sales');
  await press(page, 'F5');
  await expect(vis(page, 't-vch-type')).toHaveText('Payment');
  await expect(vis(page, 't-vch-account')).toBeFocused();
  await typeText(page, 'Cash');
  await press(page, 'Enter');
  await typeText(page, 'Rent');
  await press(page, 'Enter');
  await typeText(page, '700');
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-message')).toContainText('saved');
  await press(page, 'Esc');
  if (await confirmBox(page).isVisible()) await press(page, 'y');
  await expectScreen(page, 'gateway');
  await press(page, 'v');
  await expect(vis(page, 't-vch-type')).toHaveText('Payment');
});

test('phone width: Day Book and Balance Sheet scroll sideways instead of squeezing columns', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openTally(page);
  await seedSample(page);
  await press(page, 'k');
  await expectScreen(page, 'report.daybook');
  const table = topScreen(page).locator('.t-rb-vt');
  const dims = await table.evaluate((el) => {
    const part = el.querySelector('.t-report-head > :nth-child(2)') as HTMLElement | null;
    return { sw: el.scrollWidth, cw: el.clientWidth, part: part?.getBoundingClientRect().width ?? 0 };
  });
  expect(dims.part).toBeGreaterThan(100);
  expect(dims.sw).toBeGreaterThan(dims.cw);
  await press(page, 'Esc');
  await press(page, 'b');
  await expectScreen(page, 'report.balance-sheet');
  const half = await topScreen(page)
    .locator('.t-fin-halfrow')
    .first()
    .evaluate((el) => (el.firstElementChild as HTMLElement).getBoundingClientRect().width);
  expect(half).toBeGreaterThan(80);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
