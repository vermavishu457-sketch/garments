import { expect, test, type Page } from '@playwright/test';
import {
  confirmBox,
  expectScreen,
  listPopup,
  message,
  openTally,
  press,
  seedSample,
  topScreen,
  typeText,
  withTally,
} from './support';

/**
 * Keyboard audit: every TallyPrime shortcut of UI SPEC §4 (and the §6 behaviours)
 * on the screen where it applies — Gateway hot keys, top menus, F-keys, voucher
 * keys, master and report keys, list type-to-filter — plus keydown → DOM latency
 * with a large dataset.
 *
 *   TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts shortcuts
 */

/* ---------------------------------------------------------------- helpers --- */

function vis(page: Page, testId: string) {
  return page.locator(`[data-testid="${testId}"]:visible`);
}

async function screenId(page: Page): Promise<string | null> {
  return topScreen(page).getAttribute('data-screen');
}

/** Back to the Gateway with Esc, answering "Quit ?" with Yes when asked. */
async function escToGateway(page: Page): Promise<void> {
  for (let i = 0; i < 8; i++) {
    if ((await screenId(page)) === 'gateway' && (await confirmBox(page).count()) === 0) return;
    if (await confirmBox(page).isVisible()) await press(page, 'y');
    else await press(page, 'Esc');
    await page.waitForTimeout(60);
  }
  await expectScreen(page, 'gateway');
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

/** Id of the first voucher of a base (sample company), in date order. */
async function firstVoucherOf(
  page: Page,
  base: string,
  nth = 0,
): Promise<{ id: string; number: string; typeName: string }> {
  return withTally(
    page,
    (t, a: { base: string; nth: number }) => {
      const h = t as unknown as {
        store: unknown;
        app: { companyId: string };
        engine: {
          getBooks(
            s: unknown,
            c: string,
          ): {
            vouchers: { id: string; data: { number: string; voucherTypeId: string } }[];
            baseOf(v: unknown): string;
            voucherTypes: Map<string, { data: { name: string } }>;
          };
        };
      };
      const b = h.engine.getBooks(h.store, h.app.companyId);
      const v = b.vouchers.filter((x) => b.baseOf(x) === a.base)[a.nth]!;
      return {
        id: v.id,
        number: v.data.number,
        typeName: b.voucherTypes.get(v.data.voucherTypeId)!.data.name,
      };
    },
    { base, nth },
  );
}

/** "2026-04-01" → "1-4-2026" (what a user types in a date field). */
function typedDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d}-${m}-${y}`;
}

/** Day Book over the whole financial year: K from the Gateway, then Alt+F2 From / To, Ctrl+A. */
async function dayBookFullYear(page: Page): Promise<void> {
  const period = await withTally(page, (t) => t.app.period);
  await press(page, 'k');
  await expectScreen(page, 'report.daybook');
  await press(page, 'Alt+F2');
  await expect(page.getByTestId('t-period-from')).toBeFocused();
  await page.getByTestId('t-period-from').fill(typedDate(period.from));
  await press(page, 'Enter');
  await expect(page.getByTestId('t-period-to')).toBeFocused();
  await page.getByTestId('t-period-to').fill(typedDate(period.to));
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-period-from')).toHaveCount(0);
  await expect.poll(() => dayBookRows(page).count()).toBeGreaterThan(20);
}

function dayBookRows(page: Page) {
  return page.locator('[data-testid="t-daybook-table"] .t-report-row:not(.t-rb-probe)');
}

function activeRowText(page: Page, selector = '[data-testid="t-daybook-table"] .t-report-row.is-active') {
  return page.locator(selector).first().textContent();
}

/* ------------------------------------------------------------ Gateway (§6.6) --- */

test.describe('Gateway and global keys', () => {
  test('Gateway hot keys open every item; Up/Down move the bar; Esc / Ctrl+Q ask Quit ?', async ({
    page,
  }) => {
    await openTally(page);
    await seedSample(page);
    const active = page.locator('[data-testid="t-gateway-menu"] .t-menu-item.is-active');
    await expect(active).toHaveText('Create');
    await press(page, 'Down');
    await expect(active).toHaveText('Alter');
    await press(page, 'Up');
    await expect(active).toHaveText('Create');
    await press(page, 'End');
    await expect(active).toHaveText('Quit');
    await press(page, 'Home');
    await expect(active).toHaveText('Create');

    const hot: [string, string][] = [
      ['c', 'masters.create'],
      ['a', 'masters.alter'],
      ['h', 'masters.chart'],
      ['v', 'voucher.entry'],
      ['k', 'report.daybook'],
      ['n', 'utility.banking'],
      ['b', 'report.balance-sheet'],
      ['p', 'report.profit-loss'],
      ['s', 'report.stock-summary'],
      ['r', 'report.ratio'],
      ['d', 'report.more'],
    ];
    for (const [key, screen] of hot) {
      await press(page, key);
      await expectScreen(page, screen);
      await escToGateway(page);
    }
    // The bar stays on the last item used; Enter opens the highlighted item.
    await expect(active).toHaveText('Display More Reports');
    await press(page, 'Home');
    await press(page, 'Enter');
    await expectScreen(page, 'masters.create');
    await escToGateway(page);

    // Esc / Ctrl+Q on the Gateway: "Quit ?" — N keeps the app.
    await press(page, 'Esc');
    await expect(confirmBox(page)).toContainText(/Quit ?\?/);
    await press(page, 'n');
    await expect(confirmBox(page)).toHaveCount(0);
    await press(page, 'Ctrl+Q');
    await expect(confirmBox(page)).toContainText(/Quit ?\?/);
    await press(page, 'Esc');
    await expect(confirmBox(page)).toHaveCount(0);
    await expectScreen(page, 'gateway');
  });

  test('top menus Alt+K/Y/Z/O/E/M/P and F1 open; Left/Right and Alt+<menu> switch; Esc closes', async ({
    page,
  }) => {
    await openTally(page);
    await seedSample(page);
    const dd = page.getByTestId('t-dropdown');
    const ddTitle = dd.locator('.t-menu-title > span').first();
    const menus: [string, string][] = [
      ['Alt+K', 'Company'],
      ['Alt+Y', 'Data'],
      ['Alt+Z', 'Exchange'],
      ['Alt+O', 'Import'],
      ['Alt+E', 'Export'],
      ['Alt+M', 'Share'],
      ['Alt+P', 'Print'],
      ['F1', 'Help'],
    ];
    for (const [combo, title] of menus) {
      await press(page, combo);
      await expect(ddTitle).toHaveText(title);
      await press(page, 'Esc');
      await expect(dd).toHaveCount(0);
    }
    // The same combo toggles the menu closed.
    await press(page, 'Alt+K');
    await expect(ddTitle).toHaveText('Company');
    await press(page, 'Alt+K');
    await expect(dd).toHaveCount(0);
    // Right / Left walk the drop-downs; Alt+<other> jumps to that menu.
    await press(page, 'Alt+K');
    await press(page, 'Right');
    await expect(ddTitle).toHaveText('Data');
    await press(page, 'Left');
    await expect(ddTitle).toHaveText('Company');
    await press(page, 'Left');
    await expect(ddTitle).toHaveText('Help');
    await press(page, 'Alt+E');
    await expect(ddTitle).toHaveText('Export');
    await expect(dd).toHaveCount(1);
    // Ctrl+Left / Ctrl+Right: left-most / right-most drop-down.
    await press(page, 'Ctrl+Left');
    await expect(ddTitle).toHaveText('Company');
    await press(page, 'Ctrl+Right');
    await expect(ddTitle).toHaveText('Help');
    // Up / Down move the bar inside a drop-down; Enter opens the item.
    await press(page, 'Esc');
    await expect(dd).toHaveCount(0);
    await press(page, 'Alt+K');
    await press(page, 'Down');
    await expect(dd.locator('.t-menu-item.is-active')).toHaveText(/Alter/);
    await press(page, 'Up');
    await expect(dd.locator('.t-menu-item.is-active')).toHaveText(/Create/);
    await press(page, 'Enter');
    await expectScreen(page, 'company.create');
    await escToGateway(page);
    await press(page, 'Alt+E');
    await expect(ddTitle).toHaveText('Export');
    await press(page, 'Esc');
    await expect(dd).toHaveCount(0);
    // Mouse: clicking a top-menu item opens it, clicking it again (or outside) closes it.
    await page.getByTestId('t-top-Y').click();
    await expect(ddTitle).toHaveText('Data');
    await page.locator('.t-dropdown-backdrop').click({ position: { x: 5, y: 5 } });
    await expect(dd).toHaveCount(0);
    await page.getByTestId('t-top-K').click();
    await expect(ddTitle).toHaveText('Company');
    await dd.locator('.t-menu-item', { hasText: 'Select' }).first().click();
    await expectScreen(page, 'company.select');
  });

  test('a top-menu hot key runs the item even while a form field has focus', async ({ page }) => {
    await openTally(page);
    await seedSample(page);
    await press(page, 'v');
    await expectScreen(page, 'voucher.entry');
    await press(page, 'F5'); // Payment: the Account field (with its list) has focus
    await expect(page.getByTestId('t-vch-type')).toHaveText('Payment');
    const account = vis(page, 't-vch-account');
    await expect(account).toBeFocused();
    await press(page, 'Alt+K');
    await expect(page.getByTestId('t-dropdown')).toBeVisible();
    await press(page, 'x'); // no item: swallowed, never typed into the field
    await press(page, 'c'); // Create
    await expectScreen(page, 'company.create');
    await press(page, 'Esc');
    await expectScreen(page, 'voucher.entry');
    await expect(vis(page, 't-vch-account')).toHaveValue('');
  });

  test('Alt+G Go To, Ctrl+G Switch To, F1 / Ctrl+F1 help, Ctrl+M stays, Ctrl+Q exits a screen', async ({
    page,
  }) => {
    await openTally(page);
    await seedSample(page);
    await press(page, 'Alt+G');
    const goto = page.getByTestId('t-goto');
    await expect(goto.locator('.t-pickbox-head')).toHaveText('Go To');
    await typeText(page, 'trial bal');
    await press(page, 'Enter');
    await expectScreen(page, 'report.trial-balance');
    // Ctrl+G replaces the current screen (Switch To): Esc goes straight back to the Gateway.
    await press(page, 'Ctrl+G');
    await expect(goto.locator('.t-pickbox-head')).toHaveText('Switch To');
    await typeText(page, 'day book');
    await press(page, 'Enter');
    await expectScreen(page, 'report.daybook');
    // Ctrl+M is "E-mail current" in TallyPrime — it no longer jumps to the Gateway.
    await press(page, 'Ctrl+M');
    await page.waitForTimeout(150);
    await expectScreen(page, 'report.daybook');
    await press(page, 'Esc');
    await expectScreen(page, 'gateway');

    // Ctrl+Q exits one screen (SPEC §4.1): the drill-down, then the Balance Sheet.
    await press(page, 'b');
    await expectScreen(page, 'report.balance-sheet');
    await press(page, 'Enter'); // drill into the first group
    await expect.poll(() => screenId(page)).not.toBe('report.balance-sheet');
    await press(page, 'Ctrl+Q');
    await expectScreen(page, 'report.balance-sheet');
    await press(page, 'Ctrl+Q');
    await expectScreen(page, 'gateway');

    // Ctrl+F1: keyboard shortcuts list, typing filters.
    await press(page, 'Ctrl+F1');
    await expectScreen(page, 'help.shortcuts');
    await escToGateway(page);
  });

  test('F2 date, Alt+F2 period, F3 / Alt+F3 company, Ctrl+F3 shut, F11 features, F12 configure', async ({
    page,
  }) => {
    await openTally(page);
    const { name } = await seedSample(page);
    // F2: Change Date.
    await press(page, 'F2');
    const dateInput = page.getByTestId('t-date-input');
    await expect(dateInput).toBeFocused();
    await dateInput.fill('15-6-2026');
    await press(page, 'Enter');
    await expect(dateInput).toHaveCount(0);
    await expect(page.getByTestId('t-current-date')).toContainText('15-Jun-2026');
    // Alt+F2: Change Period.
    await press(page, 'Alt+F2');
    await expect(page.getByTestId('t-period-from')).toBeFocused();
    await page.getByTestId('t-period-from').fill('1-5-2026');
    await press(page, 'Enter');
    await page.getByTestId('t-period-to').fill('31-5-2026');
    await press(page, 'Ctrl+A');
    await expect(page.getByTestId('t-current-period')).toContainText('1-May-26');
    // F3 / Alt+F3: Select Company; Esc comes back.
    await press(page, 'F3');
    await expectScreen(page, 'company.select');
    await press(page, 'Esc');
    await expectScreen(page, 'gateway');
    await press(page, 'Alt+F3');
    await expectScreen(page, 'company.select');
    await press(page, 'Esc');
    await expectScreen(page, 'gateway');
    // F11: Company Features. F12: Configuration.
    await press(page, 'F11');
    await expectScreen(page, 'features');
    await escToGateway(page);
    await press(page, 'F12');
    await expectScreen(page, 'configure');
    await escToGateway(page);
    // Ctrl+F3: shut the company.
    await press(page, 'Ctrl+F3');
    await expect(page.locator('.t-gw-company.is-open')).toHaveCount(0);
    await expect(page.locator('[data-testid="t-gateway-menu"]')).toContainText('Select Company');
    expect(name).toBeTruthy();
  });
});

/* --------------------------------------------------------- vouchers (§4.4/4.5) --- */

test.describe('voucher keys', () => {
  test('F4–F10, Alt+F5…F9 and Ctrl+F5…F9 switch the voucher type', async ({ page }) => {
    await openTally(page);
    await seedSample(page);
    await press(page, 'v');
    await expectScreen(page, 'voucher.entry');
    const acc = page.getByTestId('t-vch-type');
    const inv = page.getByTestId('t-ivch-type');
    const cases: [string, string, 'acc' | 'inv'][] = [
      ['F4', 'Contra', 'acc'],
      ['F5', 'Payment', 'acc'],
      ['F6', 'Receipt', 'acc'],
      ['F7', 'Journal', 'acc'],
      ['F8', 'Sales', 'acc'],
      ['F9', 'Purchase', 'acc'],
      ['Alt+F5', 'Debit Note', 'acc'],
      ['Alt+F6', 'Credit Note', 'acc'],
      ['Alt+F7', 'Stock Journal', 'inv'],
      ['Alt+F8', 'Delivery Note', 'inv'],
      ['Alt+F9', 'Receipt Note', 'inv'],
      ['Ctrl+F8', 'Sales Order', 'inv'],
      ['Ctrl+F9', 'Purchase Order', 'inv'],
      ['Ctrl+F5', 'Rejections Out', 'inv'],
      ['Ctrl+F6', 'Rejections In', 'inv'],
      ['Ctrl+F7', 'Physical Stock', 'inv'],
      ['F5', 'Payment', 'acc'],
    ];
    for (const [combo, name, kind] of cases) {
      await press(page, combo);
      await expect(kind === 'acc' ? acc : inv, `${combo} → ${name}`).toHaveText(name);
    }
    // F10: Other Vouchers (List of Voucher Types); typing filters, Enter opens it.
    await press(page, 'F10');
    await expectScreen(page, 'voucher.other');
    await typeText(page, 'jour');
    await press(page, 'Enter');
    await expectScreen(page, 'voucher.entry');
    await expect(acc).toHaveText('Journal');
    // Dr/Cr column: typing C (or T) sets the credit side, D (or B) the debit side.
    const side = vis(page, 't-vch-side-0');
    await expect(side).toBeFocused();
    await press(page, 'c');
    await expect(side).toHaveValue(/^(Cr|To)$/);
    await press(page, 'd');
    await expect(side).toHaveValue(/^(Dr|By)$/);
  });

  test('entry: list type-to-filter, Alt+C, Ctrl+D, Ctrl+R / Alt+R, Ctrl+H, F2, Backspace, Ctrl+A, Esc', async ({
    page,
  }) => {
    await openTally(page);
    await seedSample(page);
    await press(page, 'v');
    await expectScreen(page, 'voucher.entry');
    await press(page, 'F5');
    await expect(page.getByTestId('t-vch-type')).toHaveText('Payment');
    const before = await withTally(page, (t) => t.store.list(t.app.companyId!, 'voucher').length);

    // Account: typing filters the List of Ledger Accounts.
    await expect(listPopup(page)).toBeVisible();
    const allRows = await listPopup(page).locator('.t-list-item').count();
    await typeText(page, 'cash');
    await expect.poll(() => listPopup(page).locator('.t-list-item').count()).toBeLessThan(allRows);
    await expect(listPopup(page).locator('.t-list-item.is-active')).toContainText('Cash');
    await press(page, 'Enter');
    const led0 = vis(page, 't-vch-ledger-lines-0');
    await expect(led0).toBeFocused();

    // Unmatched text → empty list; Alt+C creates the ledger on the fly (Secondary).
    await typeText(page, 'Zq Courier');
    await expect(listPopup(page).locator('.t-list-item')).toHaveCount(0);
    await press(page, 'Alt+C');
    const dlg = vis(page, 't-master-dialog');
    await expect(dlg).toBeVisible();
    await expect(dlg).toContainText('Ledger Creation (Secondary)');
    await expect(vis(page, 't-ledger-name')).toHaveValue('Zq Courier');
    await press(page, 'Esc');
    if (await confirmBox(page).isVisible()) await press(page, 'y');
    await expect(dlg).toHaveCount(0);
    await expect(led0).toBeFocused();

    // Backspace removes the typed characters; on the empty field it steps back (§6.1).
    await press(page, 'End');
    for (let i = 0; i < 12 && (await led0.inputValue()) !== ''; i++) await press(page, 'Backspace');
    await expect(led0).toHaveValue('');
    await expect(led0).toBeFocused();
    await press(page, 'Backspace');
    await expect(vis(page, 't-vch-account')).toBeFocused();
    await press(page, 'Enter');
    await expect(led0).toBeFocused();
    await typeText(page, 'rent');
    await press(page, 'Enter');
    const amt0 = vis(page, 't-vch-amount-lines-0');
    await expect(amt0).toBeFocused();
    await typeText(page, '500');
    await press(page, 'Enter');
    await expect(vis(page, 't-vch-ledger-lines-1')).toBeFocused();

    // Ctrl+D removes the line under the cursor (go back to line 1 first).
    await press(page, 'Shift+Tab');
    await expect(amt0).toBeFocused();
    await press(page, 'Ctrl+D');
    await expect(vis(page, 't-vch-ledger-lines-0')).toHaveValue('');
    await expect(vis(page, 't-vch-ledger-lines-1')).toHaveCount(0);

    // Line again, then Enter on the empty line ends the grid → Narration.
    await vis(page, 't-vch-ledger-lines-0').focus();
    await typeText(page, 'rent');
    await press(page, 'Enter');
    await typeText(page, '750');
    await press(page, 'Enter');
    await press(page, 'Enter');
    const narration = vis(page, 't-vch-narration');
    await expect(narration).toBeFocused();
    // Ctrl+R: last narration of this voucher type; Alt+R: last narration of the party.
    await press(page, 'Ctrl+R');
    await expect(narration).not.toHaveValue('');
    await narration.fill('');
    await press(page, 'Alt+R');
    await expect(narration).not.toHaveValue('');

    // Ctrl+H: Change Mode list (Single ↔ Double entry); Esc closes it.
    await press(page, 'Ctrl+H');
    const pick = page.getByTestId('t-vch-pick');
    await expect(pick).toContainText('Change Mode');
    await press(page, 'Esc');
    await expect(pick).toHaveCount(0);
    // Ctrl+L marks the voucher Optional, Ctrl+T Post-Dated (the bar offers "Regular" to undo).
    const ctrlL = page.locator('[data-testid="t-buttons"] [data-key="Ctrl+L"]');
    const ctrlT = page.locator('[data-testid="t-buttons"] [data-key="Ctrl+T"]');
    await press(page, 'Ctrl+L');
    await expect(ctrlL).toContainText('Regular');
    await press(page, 'Ctrl+L');
    await expect(ctrlL).toContainText('Optional');
    await press(page, 'Ctrl+T');
    await expect(ctrlT).toContainText('Regular');
    await press(page, 'Ctrl+T');
    await expect(ctrlT).toContainText('Post-Dated');
    // F2: voucher date.
    await press(page, 'F2');
    await expect(page.getByTestId('t-date-input')).toBeVisible();
    await press(page, 'Esc');
    await expect(page.getByTestId('t-date-input')).toHaveCount(0);

    // Ctrl+A saves; a fresh Payment opens.
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText(/saved|created/i);
    await expect
      .poll(() => withTally(page, (t) => t.store.list(t.app.companyId!, 'voucher').length))
      .toBe(before + 1);
    await expect(page.getByTestId('t-vch-type')).toHaveText('Payment');

    // Esc on a changed voucher asks "Quit ?"; N stays, Y leaves.
    const freshAccount = vis(page, 't-vch-account');
    await expect(freshAccount).toBeFocused();
    await expect(freshAccount).toHaveValue('');
    await typeText(page, 'cash');
    await press(page, 'Enter');
    await expect(vis(page, 't-vch-ledger-lines-0')).toBeFocused();
    await expect(freshAccount).toHaveValue(/Cash/);
    await press(page, 'Esc');
    await expect(confirmBox(page)).toContainText(/Quit/);
    await press(page, 'n');
    await expectScreen(page, 'voucher.entry');
    await press(page, 'Esc');
    await press(page, 'y');
    await expectScreen(page, 'gateway');
  });

  test('Sales: Alt+A tax analysis, Ctrl+H change mode, Ctrl+I more details', async ({ page }) => {
    await openTally(page);
    await seedSample(page);
    await press(page, 'v');
    await expectScreen(page, 'voucher.entry');
    await press(page, 'F8');
    await expect(page.getByTestId('t-vch-type')).toHaveText('Sales');
    await press(page, 'Alt+A');
    await expect(page.locator('.t-vch-taxan')).toBeVisible();
    await press(page, 'Esc');
    await expect(page.locator('.t-vch-taxan')).toHaveCount(0);
    await press(page, 'Ctrl+H');
    await expect(page.getByTestId('t-vch-pick')).toContainText(/Item Invoice/);
    await press(page, 'Esc');
    await expect(page.getByTestId('t-vch-pick')).toHaveCount(0);
    await press(page, 'Ctrl+I');
    await expect(page.locator('.t-dialog-backdrop')).toBeVisible();
    await press(page, 'Esc');
    if (await confirmBox(page).isVisible()) await press(page, 'y');
    await expect(page.locator('.t-dialog-backdrop')).toHaveCount(0);
  });

  test('alteration: PgUp/PgDn, Alt+X, Alt+D, Alt+2, Alt+A, Alt+I keep the type, Ctrl+Q', async ({ page }) => {
    await openTally(page);
    await seedSample(page);
    const v = await firstVoucherOf(page, 'Sales', 1);
    await push(page, 'voucher.entry', { voucherId: v.id });
    await expect(page.getByTestId('t-title')).toHaveText(/Alteration/);
    const no = page.getByTestId('t-vch-number');
    await expect(no).toHaveText(v.number);
    // PgDn / PgUp step through the vouchers even though the field's list is open.
    await expect(listPopup(page)).toBeVisible();
    await press(page, 'PageDown');
    await expect
      .poll(async () => `${await page.getByTestId('t-vch-type').textContent()} ${await no.textContent()}`)
      .not.toBe(`Sales ${v.number}`);
    await press(page, 'PageUp');
    await expect(no).toHaveText(v.number);
    await expect(page.getByTestId('t-vch-type')).toHaveText('Sales');
    // Ctrl+P: print preview (Esc closes). Ctrl+Enter on the party alters that ledger.
    await press(page, 'Ctrl+P');
    await expect(page.getByTestId('t-print-preview')).toBeVisible();
    await press(page, 'Esc');
    await expect(page.getByTestId('t-print-preview')).toHaveCount(0);
    await vis(page, 't-vch-party').focus();
    await press(page, 'Ctrl+Enter');
    await expectScreen(page, 'ledger.alter');
    await press(page, 'Esc');
    if (await confirmBox(page).isVisible()) await press(page, 'y');
    await expectScreen(page, 'voucher.entry');
    // Alt+X: "Cancel …?" — N keeps it. Alt+D: "Delete?" — N keeps it.
    await press(page, 'Alt+X');
    await expect(confirmBox(page)).toContainText(/Cancel/);
    await press(page, 'n');
    await press(page, 'Alt+D');
    await expect(confirmBox(page)).toContainText(/Delete/);
    await press(page, 'n');
    await expect(confirmBox(page)).toHaveCount(0);
    // Alt+2 duplicates: creation of the same type with the party filled in.
    await press(page, 'Alt+2');
    await expect(page.getByTestId('t-title')).toHaveText(/Creation/);
    await expect(page.getByTestId('t-vch-type')).toHaveText(v.typeName);
    await expect(vis(page, 't-vch-party')).not.toHaveValue('');
    await escToGateway(page);

    // Alt+I inserts a voucher of the same type before this one; Alt+A adds one.
    await push(page, 'voucher.entry', { voucherId: v.id });
    await press(page, 'Alt+I');
    await expect(page.getByTestId('t-title')).toHaveText(/Creation/);
    await expect(page.getByTestId('t-vch-type')).toHaveText(v.typeName);
    await expect(no).toHaveText(v.number); // takes this voucher's number (automatic numbering)
    await escToGateway(page);
    await push(page, 'voucher.entry', { voucherId: v.id });
    await press(page, 'Alt+A');
    await expect(page.getByTestId('t-title')).toHaveText(/Creation/);
    await expect(page.getByTestId('t-vch-type')).toHaveText(v.typeName);
    await escToGateway(page);

    // Ctrl+Q leaves an unchanged alteration.
    await push(page, 'voucher.entry', { voucherId: v.id });
    await press(page, 'Ctrl+Q');
    await expectScreen(page, 'gateway');
  });

  test('inventory alteration: PgDn, Alt+A, Alt+I, Ctrl+D, Alt+D', async ({ page }) => {
    await openTally(page);
    await seedSample(page);
    const v = await firstVoucherOf(page, 'Delivery Note');
    await push(page, 'voucher.entry', { voucherId: v.id });
    const type = page.getByTestId('t-ivch-type');
    await expect(type).toHaveText(v.typeName);
    await press(page, 'Alt+I');
    await expect(page.getByTestId('t-title')).toHaveText(/Creation/);
    await expect(type).toHaveText(v.typeName);
    await escToGateway(page);
    await push(page, 'voucher.entry', { voucherId: v.id });
    await press(page, 'Alt+A');
    await expect(page.getByTestId('t-title')).toHaveText(/Creation/);
    await expect(type).toHaveText(v.typeName);
    await escToGateway(page);
    await push(page, 'voucher.entry', { voucherId: v.id });
    await press(page, 'PageDown');
    await expect
      .poll(() =>
        page
          .locator('[data-testid="t-screen"] [data-testid$="-number"], [data-testid="t-screen"] .t-ivch-no')
          .first()
          .textContent(),
      )
      .not.toBe(v.number);
    await press(page, 'Alt+D');
    await expect(confirmBox(page)).toContainText(/Delete/);
    await press(page, 'n');
    await escToGateway(page);
  });
});

/* ------------------------------------------------------------ masters (§4.5) --- */

test.describe('master keys', () => {
  test('ledger form: Backspace steps back, Alt+C from Under, Ctrl+A saves; alteration PgUp/PgDn, Alt+D', async ({
    page,
  }) => {
    await openTally(page);
    await seedSample(page);
    await press(page, 'c');
    await press(page, 'l');
    await expectScreen(page, 'ledger.create');
    const name = vis(page, 't-ledger-name');
    await expect(name).toBeFocused();
    await typeText(page, 'Keyboard Audit Ledger');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-alias')).toBeFocused();
    // Backspace on an empty field goes back to the previous field.
    await press(page, 'Backspace');
    await expect(name).toBeFocused();
    await expect(name).toHaveValue('Keyboard Audit Ledger');
    await press(page, 'Enter');
    await press(page, 'Enter');
    const under = vis(page, 't-ledger-under');
    await expect(under).toBeFocused();
    // Typing filters the List of Groups; Alt+C opens Group Creation (Secondary).
    await typeText(page, 'sundry deb');
    await expect(listPopup(page).locator('.t-list-item.is-active')).toContainText('Sundry Debtors');
    await press(page, 'Alt+C');
    await expect(vis(page, 't-master-dialog')).toContainText('Group Creation (Secondary)');
    await press(page, 'Esc');
    if (await confirmBox(page).isVisible()) await press(page, 'y');
    await expect(vis(page, 't-master-dialog')).toHaveCount(0);
    await expect(under).toBeFocused();
    await typeText(page, 'sundry deb');
    await expect(listPopup(page).locator('.t-list-item.is-active')).toContainText('Sundry Debtors');
    await press(page, 'Enter');
    await expect(under).toHaveValue('Sundry Debtors');
    // Ctrl+A saves.
    await press(page, 'Ctrl+A');
    await expect
      .poll(() =>
        withTally(page, (t) =>
          t.store.list(t.app.companyId!, 'ledger').some((l) => l.data.name === 'Keyboard Audit Ledger'),
        ),
      )
      .toBe(true);
    await escToGateway(page);

    // Alteration through the picker: type to filter, Enter, PgDn / PgUp, Alt+D.
    await press(page, 'a');
    await press(page, 'l');
    await expectScreen(page, 'master.pick');
    await typeText(page, 'keyboard audit');
    await expect(listPopup(page).locator('.t-list-item.is-active')).toContainText('Keyboard Audit Ledger');
    await press(page, 'Enter');
    await expectScreen(page, 'ledger.alter');
    await expect(vis(page, 't-ledger-name')).toHaveValue('Keyboard Audit Ledger');
    await press(page, 'PageDown');
    await expect(vis(page, 't-ledger-name')).not.toHaveValue('Keyboard Audit Ledger');
    await press(page, 'PageUp');
    await expect(vis(page, 't-ledger-name')).toHaveValue('Keyboard Audit Ledger');
    await press(page, 'Alt+D');
    await expect(confirmBox(page)).toContainText(/Delete/);
    await press(page, 'y');
    await expect
      .poll(() =>
        withTally(page, (t) =>
          t.store.list(t.app.companyId!, 'ledger').some((l) => l.data.name === 'Keyboard Audit Ledger'),
        ),
      )
      .toBe(false);
  });

  test('Esc on a changed master asks Quit ?; Y / N at the Accept ? box', async ({ page }) => {
    await openTally(page);
    await seedSample(page);
    await press(page, 'c');
    await press(page, 'g');
    await expectScreen(page, 'group.create');
    await typeText(page, 'Audit Group');
    // SPEC §6.3: the first Esc removes the typed text; the next one asks "Quit ?".
    await press(page, 'Esc');
    await expect(vis(page, 't-group-name')).toHaveValue('');
    await expect(confirmBox(page)).toHaveCount(0);
    await typeText(page, 'Audit Group');
    await press(page, 'Enter');
    await press(page, 'Esc');
    await expect(confirmBox(page)).toContainText(/Quit/);
    await press(page, 'n');
    await expect(vis(page, 't-group-name')).toHaveValue('Audit Group');
    // Enter through the last field → "Accept ?"; N returns, Y (Enter) saves.
    for (let i = 0; i < 12 && !(await confirmBox(page).isVisible()); i++) {
      await press(page, 'Enter');
      await page.waitForTimeout(40);
    }
    await expect(confirmBox(page)).toContainText(/Accept/);
    await press(page, 'n');
    await expect(confirmBox(page)).toHaveCount(0);
    await press(page, 'Ctrl+A');
    await expect
      .poll(() =>
        withTally(page, (t) =>
          t.store.list(t.app.companyId!, 'group').some((g) => g.data.name === 'Audit Group'),
        ),
      )
      .toBe(true);
  });
});

/* ------------------------------------------------------------ reports (§4.6) --- */

test.describe('report keys', () => {
  test('Day Book: bar movement, Space, Ctrl+R/U, Alt+U, Alt+F1/F5, Enter/Esc, Alt+D/X/2/A/I', async ({
    page,
  }) => {
    await openTally(page);
    await seedSample(page);
    await dayBookFullYear(page);
    const rows = dayBookRows(page);
    const rowWith = (text: string) => rows.filter({ hasText: text });
    const first = await activeRowText(page);
    await press(page, 'Down');
    await press(page, 'Down');
    const third = await activeRowText(page);
    expect(third).not.toBe(first);
    await press(page, 'Up');
    await press(page, 'Up');
    expect(await activeRowText(page)).toBe(first);
    await press(page, 'End');
    await expect.poll(() => activeRowText(page)).not.toBe(first);
    await press(page, 'Home');
    await expect.poll(() => activeRowText(page)).toBe(first);
    await press(page, 'PageDown');
    await expect.poll(() => activeRowText(page)).not.toBe(first);
    await press(page, 'PageDown');
    const paged = await activeRowText(page);
    await press(page, 'PageUp');
    await expect.poll(() => activeRowText(page)).not.toBe(paged);
    await press(page, 'Home');
    await expect.poll(() => activeRowText(page)).toBe(first);

    // Space marks the line (the bar moves on); Ctrl+Space marks all, then none.
    const marked = page.locator('[data-testid="t-daybook-table"] .t-report-row.is-marked');
    await press(page, 'Space');
    await expect(marked).toHaveCount(1);
    await expect(rowWith(first!)).toHaveClass(/is-marked/);
    await press(page, 'Ctrl+Space');
    await expect.poll(() => marked.count()).toBeGreaterThan(1);
    await press(page, 'Ctrl+Space');
    await expect(marked).toHaveCount(0);

    // Ctrl+R hides the line, Ctrl+U brings back the last, Alt+U all.
    await press(page, 'Home');
    await press(page, 'Ctrl+R');
    await expect(rowWith(first!)).toHaveCount(0);
    await press(page, 'Ctrl+U');
    await expect(rowWith(first!)).toHaveCount(1);
    await press(page, 'Home');
    await press(page, 'Ctrl+R');
    const second = (await activeRowText(page))!;
    await press(page, 'Ctrl+R');
    await expect(rowWith(first!)).toHaveCount(0);
    await expect(rowWith(second)).toHaveCount(0);
    await press(page, 'Alt+U');
    await expect(rowWith(first!)).toHaveCount(1);
    await expect(rowWith(second)).toHaveCount(1);

    // Alt+F1 detailed (ledger lines under each voucher), Alt+F5 back to condensed.
    const details = page.locator(
      '[data-testid="t-daybook-table"] .t-report-row:not(.is-link):not(.t-rb-probe)',
    );
    await expect(details).toHaveCount(0);
    await press(page, 'Alt+F1');
    await expect.poll(() => details.count()).toBeGreaterThan(0);
    await press(page, 'Alt+F5');
    await expect(details).toHaveCount(0);

    // Enter opens the voucher (alteration); Esc comes back to the same line.
    await press(page, 'Down');
    const line = await activeRowText(page);
    await press(page, 'Enter');
    await expectScreen(page, 'voucher.entry');
    await expect(page.getByTestId('t-title')).toHaveText(/Alteration/);
    await press(page, 'Esc');
    await expectScreen(page, 'report.daybook');
    expect(await activeRowText(page)).toBe(line);

    // Alt+D / Alt+X ask first (N keeps the voucher).
    await press(page, 'Alt+D');
    await expect(confirmBox(page)).toContainText(/Delete/);
    await press(page, 'n');
    await press(page, 'Alt+X');
    await expect(confirmBox(page)).toContainText(/Cancel/);
    await press(page, 'n');
    await expect(confirmBox(page)).toHaveCount(0);
  });

  test('Day Book: Alt+2 / Alt+I / Alt+A keep the voucher type of the line', async ({ page }) => {
    await openTally(page);
    await seedSample(page);
    await dayBookFullYear(page);
    // Find a Sales line.
    for (let i = 0; i < 60 && !/Sales/.test((await activeRowText(page)) ?? ''); i++)
      await press(page, 'Down');
    expect(await activeRowText(page)).toMatch(/Sales/);
    for (const combo of ['Alt+2', 'Alt+I', 'Alt+A']) {
      await press(page, combo);
      await expectScreen(page, 'voucher.entry');
      await expect(page.getByTestId('t-title'), combo).toHaveText(/Creation/);
      await expect(page.getByTestId('t-vch-type'), combo).toHaveText(/Sales/);
      await press(page, 'Esc');
      if (await confirmBox(page).isVisible()) await press(page, 'y');
      await expectScreen(page, 'report.daybook');
    }
  });

  test('Day Book: F4, Ctrl+F / Alt+F12 / Ctrl+F12, Ctrl+J, Ctrl+B, Ctrl+H, F12, Ctrl+E, Alt+P, Ctrl+P', async ({
    page,
  }) => {
    await openTally(page);
    await seedSample(page);
    await dayBookFullYear(page);
    const dialog = page.locator('.t-dialog-backdrop, [data-testid="t-goto"], [data-testid="t-fin-pick"]');
    for (const combo of [
      'F4',
      'Ctrl+F',
      'Alt+F12',
      'Ctrl+F12',
      'Ctrl+J',
      'Ctrl+B',
      'Ctrl+H',
      'F12',
      'Ctrl+E',
    ]) {
      await press(page, combo);
      await expect(dialog.first(), combo).toBeVisible();
      await press(page, 'Esc');
      if (await confirmBox(page).isVisible()) await press(page, 'y');
      await expect(dialog, combo).toHaveCount(0);
      await expectScreen(page, 'report.daybook');
    }
    // Alt+P: Print menu; Esc closes.
    await press(page, 'Alt+P');
    await expect(page.getByTestId('t-dropdown')).toContainText('Print');
    await press(page, 'Esc');
    await expect(page.getByTestId('t-dropdown')).toHaveCount(0);
    // Ctrl+P prints the report (a print frame is created).
    await page.evaluate(() => {
      const w = window as unknown as { __frames: number };
      w.__frames = 0;
      new MutationObserver((ms) =>
        ms.forEach((m) => m.addedNodes.forEach((n) => (n.nodeName === 'IFRAME' ? w.__frames++ : undefined))),
      ).observe(document.body, { childList: true, subtree: true });
    });
    await press(page, 'Ctrl+P');
    // TallyPrime's Print screen: P prints.
    await expect(page.getByTestId('t-print-dialog')).toBeVisible();
    await press(page, 'p');
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __frames: number }).__frames))
      .toBeGreaterThan(0);
    await expectScreen(page, 'report.daybook');
    // After printing, the keyboard belongs to the app again (not to the print frame).
    await page.waitForTimeout(300); // the frame prints 50 ms after it is created
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName ?? '')).not.toBe('IFRAME');
    // F2 changes the Day Book date.
    await press(page, 'F2');
    await expect(page.getByTestId('t-date-input')).toBeVisible();
    await press(page, 'Esc');
    await expectScreen(page, 'report.daybook');
  });

  test('Trial Balance: Alt+F1/F5, Shift+Enter, Ctrl+R/U, Alt+U, Ctrl+J, Ctrl+H, F12, Enter drill, Home/End', async ({
    page,
  }) => {
    await openTally(page);
    await seedSample(page);
    await press(page, 'Alt+G');
    await typeText(page, 'trial balance');
    await press(page, 'Enter');
    await expectScreen(page, 'report.trial-balance');
    const rows = page.locator('[data-testid="t-trial-balance"] .t-fin-row');
    const active = page.locator('[data-testid="t-trial-balance"] .t-fin-row.is-active');
    const condensed = await rows.count();
    await press(page, 'Alt+F1');
    await expect.poll(() => rows.count()).toBeGreaterThan(condensed);
    await press(page, 'Alt+F5');
    await expect(rows).toHaveCount(condensed);
    // Shift+Enter expands just the selected group.
    await press(page, 'Shift+Enter');
    await expect.poll(() => rows.count()).toBeGreaterThan(condensed);
    await press(page, 'Shift+Enter');
    await expect(rows).toHaveCount(condensed);
    // End / Home.
    const top = await active.textContent();
    await press(page, 'End');
    await expect(active).not.toHaveText(top!);
    await press(page, 'Home');
    await expect(active).toHaveText(top!);
    // Ctrl+R hides, Ctrl+U restores, Alt+U restores all.
    await press(page, 'Ctrl+R');
    await expect(rows).toHaveCount(condensed - 1);
    await press(page, 'Ctrl+U');
    await expect(rows).toHaveCount(condensed);
    await press(page, 'Ctrl+R');
    await press(page, 'Ctrl+R');
    await press(page, 'Alt+U');
    await expect(rows).toHaveCount(condensed);
    // Ctrl+J Exception Reports, Ctrl+H Change View, F12 Configure, Ctrl+E Export.
    for (const combo of ['Ctrl+J', 'Ctrl+H', 'F12', 'Ctrl+E']) {
      await press(page, combo);
      await expect(page.locator('.t-dialog-backdrop').first(), combo).toBeVisible();
      await press(page, 'Esc');
      await expect(page.locator('.t-dialog-backdrop'), combo).toHaveCount(0);
      await expectScreen(page, 'report.trial-balance');
    }
    // Enter drills into the group; Esc returns with the bar where it was.
    await press(page, 'Down');
    const line = await active.textContent();
    await press(page, 'Enter');
    await expect.poll(() => screenId(page)).not.toBe('report.trial-balance');
    await press(page, 'Esc');
    await expectScreen(page, 'report.trial-balance');
    await expect(active).toHaveText(line!);
  });

  test('Balance Sheet / P&L: Alt+F1 detailed, Ctrl+J; Ledger Vouchers: + / − step the ledger, Enter opens the voucher', async ({
    page,
  }) => {
    await openTally(page);
    await seedSample(page);
    await press(page, 'b');
    await expectScreen(page, 'report.balance-sheet');
    const rows = page.locator('[data-testid="t-balance-sheet"] .t-fin-halfrow');
    const n = await rows.count();
    await press(page, 'Alt+F1');
    await expect.poll(() => rows.count()).toBeGreaterThan(n);
    await press(page, 'Alt+F5');
    await expect(rows).toHaveCount(n);
    await press(page, 'Ctrl+J');
    await expect(page.locator('.t-dialog-backdrop').first()).toBeVisible();
    await press(page, 'Esc');
    await expect(page.locator('.t-dialog-backdrop')).toHaveCount(0);
    await escToGateway(page);

    await press(page, 'p');
    await expectScreen(page, 'report.profit-loss');
    const plRows = page.locator('[data-testid="t-profit-loss"] .t-fin-halfrow');
    const m = await plRows.count();
    await press(page, 'Alt+F1');
    await expect.poll(() => plRows.count()).toBeGreaterThan(m);
    await press(page, 'Alt+F5');
    await expect(plRows).toHaveCount(m);
    await escToGateway(page);

    const cash = await withTally(
      page,
      (t) => t.store.list(t.app.companyId!, 'ledger').find((l) => l.data.name === 'Cash')!.id,
    );
    await push(page, 'report.ledger-vouchers', { ledgerId: cash });
    const name = page.getByTestId('t-fin-context-name');
    await expect(name).toHaveText('Cash');
    await press(page, '+');
    await expect(name).not.toHaveText('Cash');
    await press(page, '-');
    await expect(name).toHaveText('Cash');
    await press(page, 'Enter');
    await expectScreen(page, 'voucher.entry');
    await press(page, 'Esc');
    await expectScreen(page, 'report.ledger-vouchers');
  });
});

/* -------------------------------------------------------------- latency --- */

test.describe('latency (keydown → DOM update)', () => {
  test.setTimeout(240_000);

  test('2,000-row Day Book, 2,000-ledger list, typing in a voucher field', async ({ page }) => {
    // A capture listener registered before the app's own: t0 is the real keydown time.
    await page.addInitScript(() => {
      const w = window as unknown as { __lat: { t0: number; last: number } };
      w.__lat = { t0: 0, last: 0 };
      window.addEventListener(
        'keydown',
        () => {
          w.__lat.t0 = performance.now();
          w.__lat.last = 0;
        },
        true,
      );
      const start = () =>
        new MutationObserver(() => {
          w.__lat.last = performance.now();
        }).observe(document.documentElement, {
          subtree: true,
          childList: true,
          attributes: true,
          characterData: true,
        });
      if (document.documentElement) start();
      else document.addEventListener('DOMContentLoaded', start);
    });
    await openTally(page);
    await seedSample(page, { vouchers: 2000 });
    // 2,000 extra party ledgers under Sundry Debtors.
    await page.evaluate(async () => {
      const h = (
        window as unknown as {
          __tally: {
            store: {
              list(c: string, k: string): { id: string; data: Record<string, unknown> }[];
              putMany(r: unknown[]): void;
              flushed(): Promise<void>;
            };
            app: { companyId: string };
          };
        }
      ).__tally;
      const debtor = h.store
        .list(h.app.companyId, 'ledger')
        .find((l) => l.data.name === 'Mumbai Fashion House') as unknown as {
        id: string;
        data: Record<string, unknown>;
      };
      const recs = Array.from({ length: 2000 }, (_, i) => ({
        ...debtor,
        id: `${debtor.id}-lat-${i}`,
        data: {
          ...debtor.data,
          name: `Latency Party ${String(i + 1).padStart(4, '0')}`,
          openingBalance: 0,
          bills: [],
          gstin: '',
        },
      }));
      h.store.putMany(recs);
      await h.store.flushed();
    });

    const measure = async (combo: string | null, text?: string): Promise<number> => {
      if (text) await page.keyboard.type(text);
      else await press(page, combo!);
      await page.waitForTimeout(120);
      return page.evaluate(() => {
        const l = (window as unknown as { __lat: { t0: number; last: number } }).__lat;
        return l.last ? Math.round(l.last - l.t0) : 0;
      });
    };
    const stats = (xs: number[]) => {
      const s = [...xs].sort((a, b) => a - b);
      return { median: s[Math.floor(s.length / 2)]!, max: s[s.length - 1]!, n: s.length };
    };

    // Day Book cursor over the full year (2,000 vouchers).
    await dayBookFullYear(page);
    expect(await withTally(page, (t) => t.store.list(t.app.companyId!, 'voucher').length)).toBe(2000);
    const daybook: number[] = [];
    for (let i = 0; i < 15; i++) daybook.push(await measure('Down'));
    for (let i = 0; i < 5; i++) daybook.push(await measure('PageDown'));
    await escToGateway(page);

    // Opening the List of Ledger Accounts (2,000+ ledgers): Journal → Enter on Dr/Cr.
    await press(page, 'v');
    await expectScreen(page, 'voucher.entry');
    await press(page, 'F7');
    await expect(page.getByTestId('t-vch-type')).toHaveText('Journal');
    const open: number[] = [];
    for (let i = 0; i < 5; i++) {
      await expect(vis(page, 't-vch-side-0')).toBeFocused();
      open.push(await measure('Enter'));
      await expect(listPopup(page)).toBeVisible();
      await press(page, 'Shift+Tab');
    }
    // Typing in the ledger field filters the 2,000-entry list.
    await press(page, 'Enter');
    await expect(vis(page, 't-vch-ledger-lines-0')).toBeFocused();
    const typing: number[] = [];
    for (const ch of 'latency party 1') typing.push(await measure(null, ch));
    await expect(listPopup(page).locator('.t-list-item.is-active')).toContainText('Latency Party 1');

    const result = { daybook: stats(daybook), openList: stats(open), typing: stats(typing) };
    console.log(`[latency ms] ${JSON.stringify(result)}`);
    test.info().annotations.push({ type: 'latency', description: JSON.stringify(result) });
    // Target < 50 ms per keystroke (median); the worst case is reported, not asserted (busy CI machines).
    expect(result.daybook.median).toBeLessThan(50);
    expect(result.typing.median).toBeLessThan(50);
    expect(result.openList.median).toBeLessThan(100);
  });
});
