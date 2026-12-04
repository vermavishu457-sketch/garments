/**
 * Accounting masters (Group, Ledger, Voucher Type, Currency, Cost Category /
 * Centre, Budget, Scenario) — created, altered, displayed and deleted with the
 * keyboard like TallyPrime, plus the Chart of Accounts lists and Alt+C
 * secondary creation.
 *
 *   npx playwright test -c playwright.tally.config.ts masters-accounting
 */
import { expect, test, type Page } from '@playwright/test';
import {
  confirmBox,
  expectScreen,
  listPopup,
  message,
  press,
  seedSample,
  TALLY_URL,
  typeText,
  waitReady,
  withTally,
} from './support';

type Rec = { id: string; data: Record<string, unknown> };

async function records(page: Page, kind: string): Promise<Rec[]> {
  return withTally(page, (t, k: string) => t.store.list(t.app.companyId!, k) as Rec[], kind);
}

async function byName(page: Page, kind: string, name: string): Promise<Rec | undefined> {
  return (await records(page, kind)).find((r) => r.data.name === name || r.data.symbol === name);
}

async function push(page: Page, screen: string, params: Record<string, unknown> = {}) {
  await page.evaluate(
    ([s, p]) =>
      (window as unknown as { __tally: { nav: { push(s: string, p: unknown): void } } }).__tally.nav.push(
        s,
        p,
      ),
    [screen, params] as const,
  );
  await expectScreen(page, screen);
  if (screen.endsWith('.create') || screen.endsWith('.alter')) await formReady(page);
}

/** Forms focus their first field right after mounting (and after a save clears them). */
async function formReady(page: Page) {
  await page.waitForFunction(() => {
    const el = document.activeElement as HTMLElement | null;
    return Boolean(el && el.tagName === 'INPUT' && el.dataset.tfield);
  });
}

/** Number / amount fields select their text on the next frame; let that happen before typing. */
async function settle(page: Page) {
  await page.waitForTimeout(60);
}

/** Visible element by test id (screens lower in the stack stay mounted but hidden). */
function vis(page: Page, testId: string) {
  return page.locator(`[data-testid="${testId}"]:visible`);
}

async function focused(page: Page): Promise<string | null> {
  return page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.testid ?? null);
}

/** page.goto can be aborted by a dev-server full reload while other code is being edited — retry. */
async function openTally(page: Page) {
  for (let attempt = 1; ; attempt++) {
    try {
      await page.goto(TALLY_URL, { waitUntil: 'commit', timeout: 300_000 });
      // A busy dev server can take minutes to compile the page the first time.
      await vis(page, 't-gateway').waitFor({ state: 'visible', timeout: 600_000 });
      await waitReady(page);
      return;
    } catch (error) {
      if (attempt >= 4) throw error;
    }
  }
}

test.describe('accounting masters', () => {
  test.describe.configure({ timeout: 900_000 });
  test.beforeEach(async ({ page }) => {
    await openTally(page);
    await seedSample(page);
  });

  test('ledger creation from Gateway with the keyboard, duplicate check, form clears for the next', async ({
    page,
  }) => {
    await press(page, 'c'); // Gateway → Create
    await expectScreen(page, 'masters.create');
    await press(page, 'l'); // Ledger
    await expectScreen(page, 'ledger.create');
    await expect(vis(page, 't-ledger-name')).toBeFocused();
    await typeText(page, 'Acme Textiles');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-alias')).toBeFocused();
    await typeText(page, 'ACME');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-under')).toBeFocused();
    await expect(listPopup(page)).toContainText('List of Groups');
    await typeText(page, 'sundry deb');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-billwise')).toBeFocused();
    await expect(vis(page, 't-ledger-billwise')).toHaveValue('Yes');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-credit')).toBeFocused();
    await settle(page);
    await typeText(page, '30');
    await press(page, 'Enter');
    // Mailing details come next (right column).
    await expect(vis(page, 't-ledger-mailname')).toBeFocused();
    await press(page, 'Enter');
    await typeText(page, '12 Ring Road');
    await press(page, 'Enter');
    await typeText(page, 'Surat');
    await press(page, 'Enter');
    await press(page, 'Enter'); // empty line ends the address
    await expect(vis(page, 't-ledger-state')).toBeFocused();
    await typeText(page, 'Guj');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-country')).toBeFocused();
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Ledger "Acme Textiles" created');
    // The form clears for the next ledger.
    await expect(vis(page, 't-ledger-name')).toHaveValue('');
    await expect(vis(page, 't-ledger-name')).toBeFocused();

    const acme = await byName(page, 'ledger', 'Acme Textiles');
    expect(acme?.data).toMatchObject({
      alias: 'ACME',
      billWise: true,
      creditPeriodDays: 30,
      state: 'Gujarat',
      mailingName: 'Acme Textiles',
      address: '12 Ring Road\nSurat',
    });

    // Duplicate (by alias, case-insensitive) is refused on Enter.
    await typeText(page, 'acme');
    await press(page, 'Enter');
    await expect(message(page)).toContainText('Duplicate entry');
    await expect(vis(page, 't-ledger-name')).toBeFocused();
  });

  test('opening balance side follows the group, Total Opening Balance box, Accept? on last field', async ({
    page,
  }) => {
    await push(page, 'ledger.create');
    await typeText(page, 'HDFC Current A/c');
    await press(page, 'Enter');
    await press(page, 'Enter');
    await typeText(page, 'Bank Accounts');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-bank-holder')).toBeFocused();
    await typeText(page, 'Sample Garments');
    await press(page, 'Enter');
    await typeText(page, '50200012345678');
    await press(page, 'Enter');
    await typeText(page, 'hdfc0000123');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-bank-swift')).toBeFocused();
    const opening = vis(page, 't-ledger-opening');
    await opening.focus();
    await page.waitForTimeout(150); // the amount field selects its text on the next frame
    await typeText(page, '25000');
    await press(page, 'Enter');
    await expect(confirmBox(page)).toContainText(/Accept ?\?/);
    await press(page, 'y');
    await expect(message(page)).toContainText('created');
    const hdfc = await byName(page, 'ledger', 'HDFC Current A/c');
    expect(hdfc?.data.openingBalance).toBe(25000);
    expect(hdfc?.data.bank).toMatchObject({
      accountHolder: 'Sample Garments',
      accountNo: '50200012345678',
      ifsc: 'HDFC0000123',
    });

    // A liability ledger defaults to Cr.
    await formReady(page);
    await typeText(page, 'Partner Capital');
    await press(page, 'Enter');
    await press(page, 'Enter');
    await typeText(page, 'Capital Account');
    await press(page, 'Enter');
    await vis(page, 't-ledger-opening').focus();
    await page.waitForTimeout(150);
    await typeText(page, '10000');
    await expect(vis(page, 't-ledger-totals')).toContainText('Cr');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('created');
    expect((await byName(page, 'ledger', 'Partner Capital'))?.data.openingBalance).toBe(-10000);

    // Revenue ledgers have no opening balance.
    await formReady(page);
    await typeText(page, 'Courier Charges Zeta');
    await press(page, 'Enter');
    await press(page, 'Enter');
    await typeText(page, 'Indirect Exp');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-type')).toBeFocused();
    await expect(vis(page, 't-ledger-opening')).toHaveCount(0);
  });

  test('Alt+C in Under creates a group (Secondary) and comes back with it selected', async ({ page }) => {
    await push(page, 'ledger.create');
    await typeText(page, 'Office Rent');
    await press(page, 'Enter');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-under')).toBeFocused();
    await typeText(page, 'Administrative Expenses');
    await press(page, 'Alt+C');
    const dlg = vis(page, 't-master-dialog');
    await expect(dlg).toBeVisible();
    await expect(dlg).toContainText('Group Creation (Secondary)');
    await expect(vis(page, 't-group-name')).toHaveValue('Administrative Expenses');
    await expect(vis(page, 't-group-name')).toBeFocused();
    await press(page, 'Enter');
    await press(page, 'Enter'); // alias
    await expect(vis(page, 't-group-under')).toBeFocused();
    await typeText(page, 'Indirect Expenses');
    await press(page, 'Enter');
    await expect(vis(page, 't-group-subledger')).toBeFocused();
    await press(page, 'Ctrl+A');
    await expect(dlg).toHaveCount(0);
    await expect(vis(page, 't-ledger-under')).toHaveValue('Administrative Expenses');
    const group = await byName(page, 'group', 'Administrative Expenses');
    expect(group?.data.nature).toBe('expenses');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Ledger "Office Rent" created');
    expect((await byName(page, 'ledger', 'Office Rent'))?.data.groupId).toBe(group?.id);
  });

  test('group creation under Primary asks Nature and gross profit; reserved groups are locked', async ({
    page,
  }) => {
    await push(page, 'group.create');
    await typeText(page, 'Job Work Income');
    await press(page, 'Enter');
    await press(page, 'Enter');
    await expect(vis(page, 't-group-under')).toHaveValue('♦ Primary');
    await press(page, 'Enter'); // keep Primary
    await expect(vis(page, 't-group-nature')).toBeFocused();
    await typeText(page, 'Inc');
    await press(page, 'Enter');
    await expect(vis(page, 't-group-gp')).toBeFocused();
    await press(page, 'y');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('created');
    expect((await byName(page, 'group', 'Job Work Income'))?.data).toMatchObject({
      parentId: null,
      nature: 'income',
      affectsGrossProfit: true,
    });

    const debtors = await byName(page, 'group', 'Sundry Debtors');
    await push(page, 'group.alter', { id: debtors!.id });
    await expect(vis(page, 't-group-name')).toBeDisabled();
    await expect(vis(page, 't-group-under')).toBeDisabled();
    await press(page, 'Alt+D');
    await expect(page.locator('.t-confirm')).toContainText('predefined');
    await press(page, 'Enter');
    await expectScreen(page, 'group.alter');
  });

  test('alteration via List of Masters, Quit? on a dirty form, Alt+D delete and in-use protection', async ({
    page,
  }) => {
    await push(page, 'ledger.create');
    await typeText(page, 'Temp Ledger');
    await press(page, 'Enter');
    await press(page, 'Enter');
    await typeText(page, 'Suspense');
    await press(page, 'Enter');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('created');
    await press(page, 'Esc');
    await expect(vis(page, 't-gateway')).toBeVisible();

    // Gateway → Alter → Ledger → type to find → Enter.
    await press(page, 'a');
    await expectScreen(page, 'masters.alter');
    await press(page, 'l');
    await expectScreen(page, 'master.pick');
    await typeText(page, 'temp');
    await press(page, 'Enter');
    await expectScreen(page, 'ledger.alter');
    await expect(vis(page, 't-ledger-name')).toHaveValue('Temp Ledger');
    await expect(vis(page, 't-ledger-closing')).toBeVisible();

    // Dirty → Esc asks Quit?
    await press(page, 'End');
    await typeText(page, ' X');
    await press(page, 'Esc');
    await expect(confirmBox(page)).toContainText(/Quit ?\?/);
    await press(page, 'n');
    await expectScreen(page, 'ledger.alter');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('altered');
    expect(await byName(page, 'ledger', 'Temp Ledger X')).toBeDefined();

    const temp = (await byName(page, 'ledger', 'Temp Ledger X'))!;
    await push(page, 'ledger.alter', { id: temp.id });
    await press(page, 'Alt+D');
    await expect(confirmBox(page)).toContainText(/Delete ?\?/);
    await press(page, 'y');
    await expect(message(page)).toContainText('deleted');
    expect(await byName(page, 'ledger', 'Temp Ledger X')).toBeUndefined();

    // Cash has vouchers in the sample company → cannot delete.
    const cash = (await byName(page, 'ledger', 'Cash'))!;
    await push(page, 'ledger.alter', { id: cash.id });
    await press(page, 'Alt+D');
    await expect(page.locator('.t-confirm')).toContainText('Cannot delete');
    await press(page, 'Enter');
    expect(await byName(page, 'ledger', 'Cash')).toBeDefined();
  });

  test('display is read-only; PageDown moves to the next master', async ({ page }) => {
    const cash = (await byName(page, 'ledger', 'Cash'))!;
    await push(page, 'ledger.display', { id: cash.id });
    await expect(vis(page, 't-ledger-name')).toBeDisabled();
    await expect(vis(page, 't-ledger-under')).toBeDisabled();
    await press(page, 'PageDown');
    await expectScreen(page, 'ledger.display');
    await expect(vis(page, 't-ledger-name')).not.toHaveValue('Cash');
    await press(page, 'Esc');
    await expect(vis(page, 't-gateway')).toBeVisible();
  });

  test('chart of accounts: group tree and ledgers grouped, Enter alters, Alt+C creates, typing finds', async ({
    page,
  }) => {
    await press(page, 'h');
    await expectScreen(page, 'masters.chart');
    await press(page, 'g');
    await expectScreen(page, 'group.list');
    const chart = vis(page, 't-chart-group');
    await expect(chart).toContainText('Current Assets');
    await expect(chart.locator('.t-mchart-row.is-active')).toHaveCount(1);
    await typeText(page, 'debt');
    await expect(vis(page, 't-chart-find')).toContainText('debt');
    await expect(chart.locator('.t-mchart-row.is-active')).toContainText('Sundry Debtors');
    await press(page, 'Enter');
    await expectScreen(page, 'group.alter');
    await press(page, 'Esc');
    await expectScreen(page, 'group.list');
    await press(page, 'Esc'); // clears the find text
    await expect(vis(page, 't-chart-find')).toHaveCount(0);
    await press(page, 'Alt+C');
    await expectScreen(page, 'group.create');
    await press(page, 'Esc');
    await press(page, 'Esc');
    await expectScreen(page, 'masters.chart');
    await press(page, 'l');
    await expectScreen(page, 'ledger.list');
    await expect(vis(page, 't-chart-ledger')).toContainText('Cash-in-Hand');
    await expect(vis(page, 't-chart-ledger')).toContainText('Profit & Loss A/c');
  });

  test('voucher type creation with numbering, default ledger and narration options', async ({ page }) => {
    await push(page, 'voucherType.create');
    await typeText(page, 'Export Sales');
    await press(page, 'Enter');
    await press(page, 'Enter');
    await expect(vis(page, 't-vtype-base')).toBeFocused();
    await typeText(page, 'Sales');
    await press(page, 'Enter');
    await expect(vis(page, 't-vtype-abbr')).toBeFocused();
    await typeText(page, 'ExpSl');
    await press(page, 'Enter');
    await press(page, 'Enter'); // active
    await expect(vis(page, 't-vtype-numbering')).toBeFocused();
    await press(page, 'Enter'); // Automatic
    await settle(page);
    await typeText(page, '1');
    await press(page, 'Enter');
    await settle(page);
    await typeText(page, '4');
    await press(page, 'Enter');
    await typeText(page, 'EXP/');
    await press(page, 'Enter');
    await typeText(page, '/26');
    await expect(vis(page, 't-vtype-preview')).toHaveText('EXP/0001/26');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Voucher Type "Export Sales" created');
    expect((await byName(page, 'voucherType', 'Export Sales'))?.data).toMatchObject({
      base: 'Sales',
      abbreviation: 'ExpSl',
      prefix: 'EXP/',
      suffix: '/26',
      numberWidth: 4,
      numbering: 'automatic',
      isActive: true,
    });
    // Predefined voucher types: name and type locked.
    const sales = (await records(page, 'voucherType')).find((r) => r.data.name === 'Sales')!;
    await push(page, 'voucherType.alter', { id: sales.id });
    await expect(vis(page, 't-vtype-name')).toBeDisabled();
    await expect(vis(page, 't-vtype-base')).toBeDisabled();
    await expect(vis(page, 't-vtype-ledger')).toBeVisible();
  });

  test('currency, cost category, cost centre, budget and scenario', async ({ page }) => {
    await push(page, 'currency.create');
    await typeText(page, '$');
    await press(page, 'Enter');
    await typeText(page, 'USD');
    await press(page, 'Enter');
    await press(page, 'Enter');
    await settle(page);
    await typeText(page, '83.25');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Currency "$" created');
    await formReady(page);
    expect((await byName(page, 'currency', '$'))?.data).toMatchObject({
      formalName: 'USD',
      decimals: 2,
      rate: 83.25,
    });
    await typeText(page, '₹');
    await press(page, 'Enter');
    await expect(message(page)).toContainText('base currency');

    await push(page, 'costCategory.create');
    await typeText(page, 'Departments');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('created');

    await push(page, 'costCentre.create');
    await typeText(page, 'Cutting');
    await press(page, 'Enter');
    await press(page, 'Enter');
    await expect(vis(page, 't-costcentre-category')).toBeFocused();
    await typeText(page, 'Depart');
    await press(page, 'Enter');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Cost Centre "Cutting" created');
    const dept = await byName(page, 'costCategory', 'Departments');
    expect((await byName(page, 'costCentre', 'Cutting'))?.data).toMatchObject({
      categoryId: dept?.id,
      parentId: null,
    });

    await push(page, 'budget.create');
    await typeText(page, 'FY Budget');
    await press(page, 'Enter');
    await press(page, 'Enter'); // Under: Primary
    await press(page, 'Enter'); // From
    await press(page, 'Enter'); // To
    await expect(vis(page, 't-budget-group-0')).toBeFocused();
    await typeText(page, 'Indirect Exp');
    await press(page, 'Enter');
    await press(page, 'Enter'); // On Closing Balance
    await settle(page);
    await typeText(page, '120000');
    await press(page, 'Enter');
    await expect(vis(page, 't-budget-group-1')).toBeFocused();
    await press(page, 'Enter'); // End of List
    await expect(vis(page, 't-budget-ledger-0')).toBeFocused();
    await press(page, 'Enter'); // End of List → Accept?
    await expect(confirmBox(page)).toContainText(/Accept ?\?/);
    await press(page, 'y');
    await expect(message(page)).toContainText('Budget "FY Budget" created');
    const budget = await byName(page, 'budget', 'FY Budget');
    expect(budget?.data.lines).toEqual([
      expect.objectContaining({ kind: 'group', type: 'on-closing', amount: 120000 }),
    ]);

    await push(page, 'scenario.create');
    await typeText(page, 'Provisional');
    await press(page, 'Enter');
    await press(page, 'Enter'); // include actuals
    await typeText(page, 'Memo');
    await press(page, 'Enter');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Scenario "Provisional" created');
    const memo = (await records(page, 'voucherType')).find((r) => r.data.name === 'Memorandum');
    expect((await byName(page, 'scenario', 'Provisional'))?.data).toMatchObject({
      includeActuals: true,
      include: [memo?.id],
    });
  });

  test('openMasterCreateDialog: Esc on the secondary form resolves undefined, ✕ closes it', async ({
    page,
  }) => {
    await push(page, 'ledger.create');
    await press(page, 'Enter');
    await typeText(page, 'X Ledger');
    await press(page, 'Enter');
    await press(page, 'Enter');
    await press(page, 'Alt+C');
    await expect(vis(page, 't-master-dialog')).toBeVisible();
    await press(page, 'Esc');
    await expect(vis(page, 't-master-dialog')).toHaveCount(0);
    await expect(vis(page, 't-ledger-under')).toBeFocused();
    await press(page, 'Alt+C');
    await typeText(page, 'Something');
    await vis(page, 't-master-dialog').getByTestId('t-close-x').click();
    await expect(confirmBox(page)).toContainText(/Quit ?\?/);
    await press(page, 'y');
    await expect(vis(page, 't-master-dialog')).toHaveCount(0);
    expect(await focused(page)).toBe('t-ledger-under');
  });

  test('bill-by-bill party: Enter on the opening balance opens Bill-wise Details', async ({ page }) => {
    await push(page, 'ledger.create');
    await typeText(page, 'Opening Bills Party');
    await press(page, 'Enter');
    await press(page, 'Enter');
    await typeText(page, 'Sundry Debtors');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-billwise')).toHaveValue('Yes');
    await vis(page, 't-ledger-opening').focus();
    await settle(page);
    await typeText(page, '15000');
    await press(page, 'Enter');
    await expect(vis(page, 't-billwise-open')).toBeVisible();
    await expect(vis(page, 't-bill-name-0')).toBeFocused();
    await typeText(page, 'INV-101');
    await press(page, 'Enter'); // date
    await press(page, 'Enter'); // due on
    await press(page, 'Enter'); // amount (defaults to the remaining 15,000)
    await expect(vis(page, 't-bill-amount-0')).toHaveValue(/15,000\.00 Dr/);
    await settle(page);
    await typeText(page, '10000');
    await press(page, 'Enter');
    await expect(vis(page, 't-bill-name-1')).toBeFocused();
    await typeText(page, 'INV-102');
    await press(page, 'Enter');
    await press(page, 'Enter');
    await press(page, 'Enter');
    await expect(vis(page, 't-bill-amount-1')).toHaveValue(/5,000\.00 Dr/);
    await press(page, 'Enter');
    await press(page, 'Enter'); // empty name ends the list → Accept?
    await expect(confirmBox(page)).toContainText(/Accept ?\?/);
    await press(page, 'y');
    await expect(vis(page, 't-billwise-open')).toHaveCount(0);
    // Back on the ledger: the opening balance was the last field → Accept?
    await expect(confirmBox(page)).toContainText(/Accept ?\?/);
    await press(page, 'y');
    await expect(message(page)).toContainText('Ledger "Opening Bills Party" created');
    const party = await byName(page, 'ledger', 'Opening Bills Party');
    expect(party?.data.openingBalance).toBe(15000);
    expect(party?.data.openingBills).toEqual([
      expect.objectContaining({ name: 'INV-101', amount: 10000 }),
      expect.objectContaining({ name: 'INV-102', amount: 5000 }),
    ]);
  });
});
