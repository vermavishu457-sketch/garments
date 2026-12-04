/**
 * Masters end to end, driven from the keyboard like a TallyPrime user:
 * create / alter / display / delete every accounting master (group, ledgers of
 * each kind, voucher type, cost centre after F11) and every inventory master
 * (unit simple + compound, godown, stock group, stock category, stock item with
 * opening stock and GST), name uniqueness, deletion refusal for masters in use,
 * Alt+C from "Under" / unit lists, Chart of Accounts lists, master.pick
 * filtering and Esc → "Quit?" on dirty forms.
 *
 * Builds on masters-accounting.spec.ts (currency, budget, scenario, bill-wise
 * opening bills, group nature …) without repeating it.
 *
 *   TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts masters.spec
 */
import { expect, test, type Page } from '@playwright/test';
import {
  confirmBox,
  expectScreen,
  expectTitle,
  listPopup,
  message,
  openTally,
  press,
  seedSample,
  topScreen,
  typeText,
  withTally,
} from './support';

type Rec = { id: string; data: Record<string, unknown> };

/* ---------------------------------------------------------------- helpers */

async function records(page: Page, kind: string): Promise<Rec[]> {
  return withTally(page, (t, k: string) => t.store.list(t.app.companyId!, k) as Rec[], kind);
}

async function byName(page: Page, kind: string, name: string): Promise<Rec | undefined> {
  return (await records(page, kind)).find((r) => r.data.name === name || r.data.symbol === name);
}

/** Visible element by test id (screens lower in the stack stay mounted but hidden). */
function vis(page: Page, testId: string) {
  return page.locator(`[data-testid="${testId}"]:visible`);
}

async function focused(page: Page): Promise<string | null> {
  return page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.testid ?? null);
}

/** Wait until a form field (data-tfield input) has focus: forms focus their first field after mounting. */
async function formReady(page: Page) {
  await page.waitForFunction(() => {
    const el = document.activeElement as HTMLElement | null;
    return Boolean(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && el.dataset.tfield);
  });
}

/** Number / amount fields select their text on the next frame; let that happen before typing. */
async function settle(page: Page) {
  await page.waitForTimeout(60);
}

/** Press Enter field by field until `testId` has focus (fails after `max` presses). */
async function enterUntil(page: Page, testId: string, max = 25) {
  for (let i = 0; i < max; i++) {
    if ((await focused(page)) === testId) return;
    await press(page, 'Enter');
    await settle(page);
  }
  expect(await focused(page)).toBe(testId);
}

/** Alt+G → type the report / master name → Enter. */
async function goTo(page: Page, label: string, screen: string) {
  await press(page, 'Alt+G');
  await expect(page.getByTestId('t-goto')).toBeVisible();
  await typeText(page, label);
  await expect(page.getByTestId('t-goto').locator('.t-list-item.is-active')).toContainText(label);
  await press(page, 'Enter');
  await expectScreen(page, screen);
}

/** Gateway → (c)reate / (a)lter → master hotkey. */
async function fromGateway(page: Page, menu: 'c' | 'a' | 'h', hotkey: string, screen: string) {
  await expect(vis(page, 't-gateway')).toBeVisible();
  await press(page, menu);
  await expectScreen(
    page,
    menu === 'c' ? 'masters.create' : menu === 'a' ? 'masters.alter' : 'masters.chart',
  );
  await press(page, hotkey);
  await expectScreen(page, screen);
  if (screen.endsWith('.create')) await formReady(page);
}

/** master.pick: type a name (spaces included) and open the highlighted master. */
async function pick(page: Page, name: string, screen: string) {
  await expectScreen(page, 'master.pick');
  await typeText(page, name);
  await expect(page.getByTestId('t-pick-query')).toHaveText(name);
  await press(page, 'Enter');
  await expectScreen(page, screen);
  if (screen.endsWith('.alter')) await formReady(page);
}

/** Back to the Gateway with Esc (answers "Quit?" with Yes if asked). */
async function toGateway(page: Page) {
  for (let i = 0; i < 8; i++) {
    if (await vis(page, 't-gateway').isVisible()) return;
    if (await confirmBox(page).isVisible()) await press(page, 'y');
    else await press(page, 'Esc');
    await page.waitForTimeout(80);
  }
  await expect(vis(page, 't-gateway')).toBeVisible();
}

/* ------------------------------------------------------------------ tests */

test.describe('masters (keyboard)', () => {
  test.describe.configure({ timeout: 180_000 });
  test.beforeEach(async ({ page }) => {
    await openTally(page);
    await seedSample(page);
  });

  test('group: create, duplicate refused, alter via master.pick, display, in-use refusal, delete', async ({
    page,
  }) => {
    await fromGateway(page, 'c', 'g', 'group.create');
    await expectTitle(page, 'Group Creation');
    await expect(vis(page, 't-group-name')).toBeFocused();
    await typeText(page, 'Job Work Parties');
    await press(page, 'Enter');
    await typeText(page, 'JWP');
    await press(page, 'Enter');
    await expect(vis(page, 't-group-under')).toBeFocused();
    await expect(listPopup(page)).toContainText('List of Groups');
    await typeText(page, 'sundry cred');
    await expect(listPopup(page).locator('.t-list-item.is-active')).toContainText('Sundry Creditors');
    await press(page, 'Enter');
    // Not under Primary → no Nature of Group.
    await expect(vis(page, 't-group-nature')).toHaveCount(0);
    await expect(vis(page, 't-group-subledger')).toBeFocused();
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Group "Job Work Parties" created');
    const g = await byName(page, 'group', 'Job Work Parties');
    const creditors = await byName(page, 'group', 'Sundry Creditors');
    expect(g?.data).toMatchObject({ alias: 'JWP', parentId: creditors?.id, nature: 'liabilities' });

    // Form cleared; names are unique (case-insensitive, aliases count too).
    await expect(vis(page, 't-group-name')).toHaveValue('');
    await expect(vis(page, 't-group-name')).toBeFocused();
    await typeText(page, 'sundry debtors');
    await press(page, 'Enter');
    await expect(message(page)).toContainText('Duplicate entry');
    await expect(vis(page, 't-group-name')).toBeFocused();
    await press(page, 'Esc'); // dirty → Quit?
    await expect(confirmBox(page)).toContainText(/Quit ?\?/);
    await press(page, 'y');
    await toGateway(page);

    // Alter → Group → type with a space → Enter.
    await fromGateway(page, 'a', 'g', 'master.pick');
    await expect(listPopup(page)).toContainText('List of Groups');
    await pick(page, 'job work', 'group.alter');
    await expectTitle(page, 'Group Alteration');
    await expect(vis(page, 't-group-name')).toHaveValue('Job Work Parties');
    await press(page, 'Enter');
    await press(page, 'End');
    await typeText(page, '2');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Group "Job Work Parties" altered');
    expect((await byName(page, 'group', 'Job Work Parties'))?.data.alias).toBe('JWP2');

    // Display (Go To) is read-only.
    await toGateway(page);
    await goTo(page, 'Display Group', 'master.pick');
    await pick(page, 'Job Work', 'group.display');
    await expectTitle(page, 'Group Display');
    await expect(vis(page, 't-group-name')).toBeDisabled();
    await press(page, 'Esc');

    // A ledger under the group blocks its deletion.
    const party = await withTally(
      page,
      (t, a: { groupId: string }) => {
        const id = `test-ledger-${Date.now()}`;
        t.store.putMany([
          {
            id,
            companyId: t.app.companyId,
            kind: 'ledger',
            deleted: false,
            updatedAt: new Date().toISOString(),
            data: {
              name: 'Stitch Masters',
              groupId: a.groupId,
              openingBalance: 0,
              billWise: false,
              costCentresApplicable: false,
              inventoryAffected: false,
            },
          },
        ]);
        return id;
      },
      { groupId: g!.id },
    );
    await page.evaluate(
      (id) =>
        (window as unknown as { __tally: { nav: { push(s: string, p: unknown): void } } }).__tally.nav.push(
          'group.alter',
          { id },
        ),
      g!.id,
    );
    await expectScreen(page, 'group.alter');
    await press(page, 'Alt+D');
    await expect(confirmBox(page)).toContainText('Cannot delete');
    await press(page, 'Enter');
    await expectScreen(page, 'group.alter');
    expect(await byName(page, 'group', 'Job Work Parties')).toBeDefined();

    await withTally(page, (t, id: string) => t.store.remove(id), party);
    await press(page, 'Alt+D');
    await expect(confirmBox(page)).toContainText(/Delete ?\?/);
    await press(page, 'y');
    await expect(message(page)).toContainText('Group "Job Work Parties" deleted');
    expect(await byName(page, 'group', 'Job Work Parties')).toBeUndefined();
  });

  test('ledgers of each kind: bill-wise debtor with GSTIN, bank, GST duty, sales with GST', async ({
    page,
  }) => {
    await fromGateway(page, 'c', 'l', 'ledger.create');
    await expectTitle(page, 'Ledger Creation');

    // 1. Sundry debtor, bill-by-bill, registered under GST.
    await typeText(page, 'Jaipur Ethnic Wear');
    await press(page, 'Enter');
    await press(page, 'Enter');
    await typeText(page, 'sundry deb');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-billwise')).toHaveValue('Yes');
    await press(page, 'Enter');
    await settle(page);
    await typeText(page, '45');
    await enterUntil(page, 't-ledger-regtype');
    await expect(listPopup(page)).toContainText('Registration Types');
    await typeText(page, 'Regular');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-gstin')).toBeFocused();
    await typeText(page, '08AAKFJ1234M1Z5');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-state')).toHaveValue('Rajasthan'); // from the GSTIN state code
    await expect(vis(page, 't-ledger-pan')).toHaveValue('AAKFJ1234M');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Ledger "Jaipur Ethnic Wear" created');
    const debtors = await byName(page, 'group', 'Sundry Debtors');
    expect((await byName(page, 'ledger', 'Jaipur Ethnic Wear'))?.data).toMatchObject({
      groupId: debtors?.id,
      billWise: true,
      creditPeriodDays: 45,
      gstRegistrationType: 'regular',
      gstin: '08AAKFJ1234M1Z5',
      state: 'Rajasthan',
      pan: 'AAKFJ1234M',
    });

    // 2. Bank account with account details and an opening balance.
    await formReady(page);
    await typeText(page, 'ICICI Bank OD');
    await press(page, 'Enter');
    await press(page, 'Enter');
    await typeText(page, 'Bank Accounts');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-bank-holder')).toBeFocused();
    await typeText(page, 'Sample Garments');
    await press(page, 'Enter');
    await typeText(page, '000105012345');
    await press(page, 'Enter');
    await typeText(page, 'ICIC0000001');
    await enterUntil(page, 't-ledger-opening');
    await typeText(page, '50000');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Ledger "ICICI Bank OD" created');
    expect((await byName(page, 'ledger', 'ICICI Bank OD'))?.data).toMatchObject({
      openingBalance: 50000,
      bank: expect.objectContaining({ accountNo: '000105012345', ifsc: 'ICIC0000001' }),
    });

    // 3. GST duty ledger (Duties & Taxes → GST → Central Tax 9%).
    await formReady(page);
    await typeText(page, 'CGST 9%');
    await press(page, 'Enter');
    await press(page, 'Enter');
    await typeText(page, 'Duties & Taxes');
    await press(page, 'Enter');
    await enterUntil(page, 't-ledger-taxtype');
    await expect(vis(page, 't-ledger-taxtype')).toHaveValue('GST');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-dutyhead')).toBeFocused();
    await typeText(page, 'Central');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-taxrate')).toBeFocused();
    await settle(page);
    await typeText(page, '9');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Ledger "CGST 9%" created');
    expect((await byName(page, 'ledger', 'CGST 9%'))?.data).toMatchObject({
      taxType: 'gst',
      gstDutyHead: 'CGST',
      taxRate: 9,
    });

    // 4. Sales ledger with GST: applicable, HSN, taxable 12%; no opening balance.
    await formReady(page);
    await typeText(page, 'Sales - Kurtis 12%');
    await press(page, 'Enter');
    await press(page, 'Enter');
    await typeText(page, 'Sales Acc');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-opening')).toHaveCount(0);
    await enterUntil(page, 't-ledger-gstapp');
    await typeText(page, 'Applicable');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-hsn')).toBeFocused();
    await typeText(page, '6204');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-taxability')).toBeFocused();
    await press(page, 'Enter'); // Taxable
    await expect(vis(page, 't-ledger-gstrate')).toBeFocused();
    await settle(page);
    await typeText(page, '12');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Ledger "Sales - Kurtis 12%" created');
    expect((await byName(page, 'ledger', 'Sales - Kurtis 12%'))?.data).toMatchObject({
      gstApplicable: true,
      hsn: '6204',
      taxability: 'taxable',
      gstRate: 12,
      openingBalance: 0,
    });

    // Alter the debtor: Esc on a dirty form asks Quit?, N stays, Ctrl+A saves.
    await toGateway(page);
    await fromGateway(page, 'a', 'l', 'master.pick');
    await pick(page, 'jaipur eth', 'ledger.alter');
    await expect(vis(page, 't-ledger-name')).toHaveValue('Jaipur Ethnic Wear');
    await expect(vis(page, 't-ledger-closing')).toBeVisible();
    await press(page, 'Enter');
    await typeText(page, 'JEW');
    await press(page, 'Esc');
    await expect(confirmBox(page)).toContainText(/Quit ?\?/);
    await press(page, 'n');
    await expectScreen(page, 'ledger.alter');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Ledger "Jaipur Ethnic Wear" altered');
    expect((await byName(page, 'ledger', 'Jaipur Ethnic Wear'))?.data.alias).toBe('JEW');

    // Display it, then delete it (no vouchers).
    await toGateway(page);
    await goTo(page, 'Display Ledger', 'master.pick');
    await pick(page, 'jaipur', 'ledger.display');
    await expect(vis(page, 't-ledger-gstin')).toBeDisabled();
    await press(page, 'Esc');
    await toGateway(page);
    await fromGateway(page, 'a', 'l', 'master.pick');
    await pick(page, 'jaipur', 'ledger.alter');
    await press(page, 'Alt+D');
    await expect(confirmBox(page)).toContainText(/Delete ?\?/);
    await press(page, 'y');
    await expect(message(page)).toContainText('deleted');
    expect(await byName(page, 'ledger', 'Jaipur Ethnic Wear')).toBeUndefined();

    // A ledger with vouchers can't be deleted.
    await toGateway(page);
    await fromGateway(page, 'a', 'l', 'master.pick');
    await pick(page, 'Sales A/c', 'ledger.alter');
    await press(page, 'Alt+D');
    await expect(confirmBox(page)).toContainText('Cannot delete');
    await press(page, 'Enter');
    await expectScreen(page, 'ledger.alter');
  });

  test('voucher type: create, alter, display, delete; predefined/in-use refused', async ({ page }) => {
    await fromGateway(page, 'c', 'v', 'voucherType.create');
    await expectTitle(page, 'Voucher Type Creation');
    await typeText(page, 'Cash Sales');
    await press(page, 'Enter');
    await press(page, 'Enter');
    await expect(vis(page, 't-vtype-base')).toBeFocused();
    await expect(listPopup(page)).toBeVisible();
    await typeText(page, 'Sales');
    await press(page, 'Enter');
    await expect(vis(page, 't-vtype-abbr')).toBeFocused();
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Voucher Type "Cash Sales" created');
    const vt = await byName(page, 'voucherType', 'Cash Sales');
    expect(vt?.data).toMatchObject({ base: 'Sales', isActive: true });

    // Duplicate name refused.
    await formReady(page);
    await typeText(page, 'payment');
    await press(page, 'Enter');
    await expect(message(page)).toContainText('Duplicate entry');
    await press(page, 'Esc');
    await press(page, 'y');
    await toGateway(page);

    // Alter → Voucher Type → pick with a space.
    await fromGateway(page, 'a', 'v', 'master.pick');
    await expect(listPopup(page)).toContainText('List of Voucher Types');
    await pick(page, 'cash sa', 'voucherType.alter');
    await expect(vis(page, 't-vtype-name')).toHaveValue('Cash Sales');
    await enterUntil(page, 't-vtype-abbr');
    await press(page, 'End');
    await press(page, 'Backspace');
    await press(page, 'Backspace');
    await typeText(page, 'CS');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('altered');
    expect(String((await byName(page, 'voucherType', 'Cash Sales'))?.data.abbreviation)).toMatch(/CS$/);

    await toGateway(page);
    await goTo(page, 'Display Voucher Type', 'master.pick');
    await pick(page, 'Cash Sales', 'voucherType.display');
    await expect(vis(page, 't-vtype-name')).toBeDisabled();
    await press(page, 'Esc');

    // Delete the new one; the predefined Sales type is refused.
    await toGateway(page);
    await fromGateway(page, 'a', 'v', 'master.pick');
    await pick(page, 'Cash Sales', 'voucherType.alter');
    await press(page, 'Alt+D');
    await expect(confirmBox(page)).toContainText(/Delete ?\?/);
    await press(page, 'y');
    await expect(message(page)).toContainText('deleted');
    expect(await byName(page, 'voucherType', 'Cash Sales')).toBeUndefined();

    await toGateway(page);
    await fromGateway(page, 'a', 'v', 'master.pick');
    await typeText(page, 'Sales');
    await expect(listPopup(page).locator('.t-list-item.is-active')).toHaveText('Sales');
    await press(page, 'Enter');
    await expectScreen(page, 'voucherType.alter');
    await press(page, 'Alt+D');
    await expect(confirmBox(page)).toContainText(/Cannot delete|predefined/);
    await press(page, 'Enter');
    expect(await byName(page, 'voucherType', 'Sales')).toBeDefined();
  });

  test('cost centre: appears after enabling the feature with F11, create / alter / delete', async ({
    page,
  }) => {
    // Not in List of Masters while the feature is off.
    await press(page, 'c');
    await expectScreen(page, 'masters.create');
    await expect(vis(page, 't-masters-create')).not.toContainText('Cost Centre');
    await press(page, 'Esc');

    await press(page, 'F11');
    await expectScreen(page, 'features');
    await formReady(page);
    await enterUntil(page, 't-feature-costCentres');
    await press(page, 'y');
    await expect(vis(page, 't-feature-costCentres')).toHaveValue('Yes');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Company features saved');
    await toGateway(page);

    await fromGateway(page, 'c', 'n', 'costCentre.create');
    await expectTitle(page, 'Cost Centre Creation');
    await typeText(page, 'Stitching Unit');
    // Only one cost category (Primary Cost Category) → no Category field.
    await expect(vis(page, 't-costcentre-category')).toHaveCount(0);
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Cost Centre "Stitching Unit" created');
    expect((await byName(page, 'costCentre', 'Stitching Unit'))?.data).toMatchObject({ parentId: null });

    // Ledgers now ask "Cost centres are applicable".
    await toGateway(page);
    await fromGateway(page, 'c', 'l', 'ledger.create');
    await typeText(page, 'Tailoring Charges');
    await press(page, 'Enter');
    await press(page, 'Enter');
    await typeText(page, 'Direct Exp');
    await press(page, 'Enter');
    await enterUntil(page, 't-ledger-costcentres');
    await press(page, 'y');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('created');
    expect((await byName(page, 'ledger', 'Tailoring Charges'))?.data.costCentresApplicable).toBe(true);

    await toGateway(page);
    await fromGateway(page, 'a', 'n', 'master.pick');
    await pick(page, 'stitching u', 'costCentre.alter');
    await expect(vis(page, 't-costcentre-name')).toHaveValue('Stitching Unit');
    await press(page, 'End');
    await typeText(page, ' 2');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Cost Centre "Stitching Unit 2" altered');

    await toGateway(page);
    await fromGateway(page, 'h', 'n', 'costCentre.list');
    await expect(vis(page, 't-chart-costCentre')).toContainText('Stitching Unit 2');
    await typeText(page, 'stitch');
    await press(page, 'Enter');
    await expectScreen(page, 'costCentre.alter');
    await press(page, 'Alt+D');
    await expect(confirmBox(page)).toContainText(/Delete ?\?/);
    await press(page, 'y');
    await expect(message(page)).toContainText('deleted');
    expect(await byName(page, 'costCentre', 'Stitching Unit 2')).toBeUndefined();
  });

  test('units: simple and compound, duplicate refused, alter, delete, in-use refused', async ({ page }) => {
    await fromGateway(page, 'c', 'u', 'unit.create');
    await expectTitle(page, 'Unit Creation');
    await expect(vis(page, 't-inv-unit-type')).toBeFocused();
    await expect(listPopup(page)).toContainText('Types of Units');
    await press(page, 'Enter'); // Simple
    await expect(vis(page, 't-inv-name')).toBeFocused();
    await typeText(page, 'mtr'); // exists in the sample (case-insensitive)
    await press(page, 'Enter');
    await expect(message(page)).toContainText('already exists');
    await expect(vis(page, 't-inv-name')).toBeFocused();
    await vis(page, 't-inv-name').fill('');
    await typeText(page, 'Dzn');
    await press(page, 'Enter');
    await typeText(page, 'Dozen');
    await press(page, 'Enter');
    await expect(vis(page, 't-inv-unit-uqc')).toBeFocused();
    await typeText(page, 'doz');
    await press(page, 'Enter');
    await expect(vis(page, 't-inv-unit-decimals')).toBeFocused();
    await settle(page);
    await typeText(page, '0');
    await press(page, 'Enter');
    await expect(confirmBox(page)).toContainText(/Accept ?\?/);
    await press(page, 'y');
    await expect(message(page)).toContainText('Unit "Dzn" created');
    expect((await byName(page, 'unit', 'Dzn'))?.data).toMatchObject({
      type: 'simple',
      formalName: 'Dozen',
      uqc: 'DOZ-DOZENS',
      decimals: 0,
    });

    // Compound: Dzn of 12 Pcs.
    await expect(vis(page, 't-inv-unit-type')).toBeFocused();
    await typeText(page, 'comp');
    await press(page, 'Enter');
    await expect(vis(page, 't-inv-unit-first')).toBeFocused();
    await typeText(page, 'Dzn');
    await press(page, 'Enter');
    await settle(page);
    await typeText(page, '12');
    await press(page, 'Enter');
    await typeText(page, 'Pcs');
    await press(page, 'Enter');
    await expect(vis(page, 't-inv-unit-compound-symbol')).toHaveText('Dzn of 12 Pcs');
    await expect(confirmBox(page)).toContainText(/Accept ?\?/);
    await press(page, 'y');
    await expect(message(page)).toContainText('created');
    const dzn = await byName(page, 'unit', 'Dzn');
    const pcs = await byName(page, 'unit', 'Pcs');
    expect((await byName(page, 'unit', 'Dzn of 12 Pcs'))?.data).toMatchObject({
      type: 'compound',
      firstUnitId: dzn?.id,
      conversion: 12,
      secondUnitId: pcs?.id,
    });
    await press(page, 'Esc');
    await toGateway(page);

    // Alter the simple unit, then try to delete it: the compound unit uses it.
    await fromGateway(page, 'a', 'u', 'master.pick');
    await expect(listPopup(page)).toContainText('List of Units');
    await pick(page, 'dzn', 'unit.alter');
    await expectTitle(page, 'Unit Alteration');
    await enterUntil(page, 't-inv-unit-formal');
    await press(page, 'End');
    await typeText(page, 's');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Unit "Dzn" altered');
    expect((await byName(page, 'unit', 'Dzn'))?.data.formalName).toBe('Dozens');

    await toGateway(page);
    await fromGateway(page, 'a', 'u', 'master.pick');
    await pick(page, 'dzn', 'unit.alter');
    await press(page, 'Alt+D');
    await expect(message(page)).toContainText('Cannot delete');
    expect(await byName(page, 'unit', 'Dzn')).toBeDefined();
    await press(page, 'Esc');
    await toGateway(page);

    // Delete the compound unit (unused), then the simple one.
    await fromGateway(page, 'a', 'u', 'master.pick');
    await pick(page, 'dzn of', 'unit.alter');
    await press(page, 'Alt+D');
    await expect(confirmBox(page)).toContainText(/Delete ?\?/);
    await press(page, 'y');
    await expect(message(page)).toContainText('deleted');
    expect(await byName(page, 'unit', 'Dzn of 12 Pcs')).toBeUndefined();

    // Pcs is used by stock items → refused from the Chart of Accounts list too.
    await toGateway(page);
    await fromGateway(page, 'h', 'u', 'unit.list');
    await typeText(page, 'pcs');
    await press(page, 'Alt+D');
    await expect(message(page)).toContainText('Cannot delete');
    expect(await byName(page, 'unit', 'Pcs')).toBeDefined();
  });

  test('godown, stock group (Alt+C from Under), stock category: create / alter / display / delete', async ({
    page,
  }) => {
    // Stock group whose parent is created on the fly with Alt+C.
    await fromGateway(page, 'c', 'k', 'stockGroup.create');
    await expectTitle(page, 'Stock Group Creation');
    await typeText(page, 'Kurtis');
    await press(page, 'Enter');
    await press(page, 'Enter');
    await expect(vis(page, 't-inv-under')).toBeFocused();
    await expect(listPopup(page)).toContainText('List of Stock Groups');
    await typeText(page, 'Ethnic Wear');
    await press(page, 'Alt+C');
    const secondary = page.getByTestId('t-inv-secondary');
    await expect(secondary).toContainText('Stock Group Creation (Secondary)');
    await expect(secondary.getByTestId('t-inv-name')).toHaveValue('Ethnic Wear');
    await press(page, 'Ctrl+A');
    await expect(secondary).toHaveCount(0);
    await expect(vis(page, 't-inv-under')).toHaveValue('Ethnic Wear');
    await expect(vis(page, 't-inv-under')).toBeFocused();
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Stock Group "Kurtis" created');
    const ethnic = await byName(page, 'stockGroup', 'Ethnic Wear');
    expect((await byName(page, 'stockGroup', 'Kurtis'))?.data).toMatchObject({ parentId: ethnic?.id });

    // Duplicate stock group.
    await formReady(page);
    await typeText(page, 'fabric');
    await press(page, 'Enter');
    await expect(message(page)).toContainText('already exists');
    await press(page, 'Esc');
    await press(page, 'y');
    await toGateway(page);

    // Ethnic Wear has a sub-group → cannot delete; Kurtis can be deleted.
    await fromGateway(page, 'a', 'k', 'master.pick');
    await expect(listPopup(page)).toContainText('List of Stock Groups');
    await pick(page, 'ethnic w', 'stockGroup.alter');
    await press(page, 'Alt+D');
    await expect(message(page)).toContainText('Cannot delete');
    await press(page, 'Esc');
    await toGateway(page);
    await fromGateway(page, 'a', 'k', 'master.pick');
    await pick(page, 'kurtis', 'stockGroup.alter');
    await press(page, 'Alt+D');
    await expect(confirmBox(page)).toContainText(/Delete ?\?/);
    await press(page, 'y');
    await expect(message(page)).toContainText('deleted');
    expect(await byName(page, 'stockGroup', 'Kurtis')).toBeUndefined();
    await toGateway(page);

    // Godown: create with an address, alter, display, delete; Main Location / in-use refused.
    await fromGateway(page, 'c', 'o', 'godown.create');
    await expectTitle(page, 'Godown Creation');
    await typeText(page, 'Bhiwandi Warehouse');
    await press(page, 'Enter');
    await press(page, 'Enter');
    await expect(vis(page, 't-inv-under')).toBeFocused();
    await press(page, 'Enter'); // Primary
    await expect(vis(page, 't-inv-address-0')).toBeFocused();
    await typeText(page, 'Gala 7, Mankoli');
    await press(page, 'Enter');
    await press(page, 'Enter'); // empty line ends the address
    await expect(vis(page, 't-inv-thirdparty')).toBeFocused();
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Godown "Bhiwandi Warehouse" created');
    expect((await byName(page, 'godown', 'Bhiwandi Warehouse'))?.data).toMatchObject({
      parentId: null,
      address: 'Gala 7, Mankoli',
    });
    await press(page, 'Esc');
    await toGateway(page);

    await fromGateway(page, 'a', 'o', 'master.pick');
    await pick(page, 'bhiwandi wa', 'godown.alter');
    await expectTitle(page, 'Godown Alteration');
    await enterUntil(page, 't-inv-thirdparty');
    await press(page, 'y');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('altered');
    expect((await byName(page, 'godown', 'Bhiwandi Warehouse'))?.data.thirdParty).toBe(true);

    await toGateway(page);
    await goTo(page, 'Display Godown', 'master.pick');
    await pick(page, 'bhiwandi', 'godown.display');
    await expect(vis(page, 't-inv-name')).toBeDisabled();
    await press(page, 'Esc');
    await toGateway(page);

    await fromGateway(page, 'h', 'o', 'godown.list');
    await typeText(page, 'factory'); // holds opening stock
    await press(page, 'Alt+D');
    await expect(message(page)).toContainText('Cannot delete');
    await press(page, 'Esc'); // clear the find text
    await typeText(page, 'bhiwandi');
    await press(page, 'Alt+D');
    await expect(confirmBox(page)).toContainText(/Delete ?\?/);
    await press(page, 'y');
    await expect(message(page)).toContainText('deleted');
    expect(await byName(page, 'godown', 'Bhiwandi Warehouse')).toBeUndefined();
    await toGateway(page);

    // Stock category: create, alter, delete.
    await fromGateway(page, 'c', 't', 'stockCategory.create');
    await expectTitle(page, 'Stock Category Creation');
    await typeText(page, 'Festive');
    await press(page, 'Enter');
    await typeText(page, 'FST');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Stock Category "Festive" created');
    await press(page, 'Esc');
    await toGateway(page);
    await fromGateway(page, 'a', 't', 'master.pick');
    await pick(page, 'festive', 'stockCategory.alter');
    await press(page, 'End');
    await typeText(page, ' Season');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Stock Category "Festive Season" altered');
    await toGateway(page);
    await fromGateway(page, 'a', 't', 'master.pick');
    await pick(page, 'festive s', 'stockCategory.alter');
    await press(page, 'Alt+D');
    await press(page, 'y');
    await expect(message(page)).toContainText('deleted');
    expect(await byName(page, 'stockCategory', 'Festive Season')).toBeUndefined();
  });

  test('stock item with opening stock and GST, Alt+C unit from the Units list, alter / display / delete', async ({
    page,
  }) => {
    await fromGateway(page, 'c', 'i', 'stockItem.create');
    await expectTitle(page, 'Stock Item Creation');
    await typeText(page, 'Linen Shirting 60s');
    await enterUntil(page, 't-inv-under');
    await expect(listPopup(page)).toContainText('List of Stock Groups');
    await typeText(page, 'fabric');
    await press(page, 'Enter');
    await expect(vis(page, 't-inv-units')).toBeFocused();
    await expect(listPopup(page)).toContainText('List of Units');
    await typeText(page, 'Than');
    await press(page, 'Alt+C');
    const secondary = page.getByTestId('t-inv-secondary');
    await expect(secondary).toContainText('Unit Creation (Secondary)');
    await press(page, 'Enter'); // Simple
    await expect(secondary.getByTestId('t-inv-name')).toHaveValue('Than');
    await press(page, 'Enter');
    await typeText(page, 'Than');
    await press(page, 'Ctrl+A');
    await expect(secondary).toHaveCount(0);
    await expect(vis(page, 't-inv-units')).toHaveValue('Than');
    await expect(vis(page, 't-inv-units')).toBeFocused();
    await enterUntil(page, 't-inv-gst');
    await typeText(page, 'Applicable');
    await press(page, 'Enter');
    await expect(vis(page, 't-inv-hsn')).toBeFocused();
    await typeText(page, '5309');
    await press(page, 'Enter');
    await press(page, 'Enter'); // Taxable
    await expect(vis(page, 't-inv-gstrate')).toBeFocused();
    await settle(page);
    await typeText(page, '5');
    await enterUntil(page, 't-inv-open-qty');
    await settle(page);
    await typeText(page, '40');
    await press(page, 'Enter');
    await settle(page);
    await typeText(page, '350');
    await press(page, 'Enter');
    await expect(vis(page, 't-inv-open-value')).toHaveValue(/14,000\.00/);
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Stock Item "Linen Shirting 60s" created');
    const than = await byName(page, 'unit', 'Than');
    const fabric = await byName(page, 'stockGroup', 'Fabric');
    expect((await byName(page, 'stockItem', 'Linen Shirting 60s'))?.data).toMatchObject({
      groupId: fabric?.id,
      unitId: than?.id,
      gstApplicable: true,
      hsn: '5309',
      gstRate: 5,
      openingQty: 40,
      openingRate: 350,
      openingValue: 14000,
    });

    // Duplicate item name.
    await formReady(page);
    await typeText(page, 'linen shirting 60s');
    await press(page, 'Enter');
    await expect(message(page)).toContainText('already exists');
    await press(page, 'Esc');
    await expect(confirmBox(page)).toContainText(/Quit ?\?/);
    await press(page, 'y');
    await toGateway(page);

    // Alter: change the opening rate → value follows.
    await fromGateway(page, 'a', 'i', 'master.pick');
    await expect(listPopup(page)).toContainText('List of Stock Items');
    await pick(page, 'linen sh', 'stockItem.alter');
    await expectTitle(page, 'Stock Item Alteration');
    await vis(page, 't-inv-open-rate').focus();
    await page.waitForTimeout(150);
    await typeText(page, '400');
    await press(page, 'Enter');
    await expect(vis(page, 't-inv-open-value')).toHaveValue(/16,000\.00/);
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('altered');
    expect((await byName(page, 'stockItem', 'Linen Shirting 60s'))?.data).toMatchObject({
      openingRate: 400,
      openingValue: 16000,
    });

    await toGateway(page);
    await goTo(page, 'Display Stock Item', 'master.pick');
    await pick(page, 'linen', 'stockItem.display');
    await expect(vis(page, 't-inv-name')).toBeDisabled();
    await press(page, 'Esc');
    await toGateway(page);

    // The unit Than is now used by the item.
    await fromGateway(page, 'a', 'u', 'master.pick');
    await pick(page, 'than', 'unit.alter');
    await press(page, 'Alt+D');
    await expect(message(page)).toContainText('Cannot delete');
    await press(page, 'Esc');
    await toGateway(page);

    // Items used in vouchers can't be deleted; the new one can.
    await fromGateway(page, 'a', 'i', 'master.pick');
    await pick(page, 'cotton poplin', 'stockItem.alter');
    await press(page, 'Alt+D');
    await expect(message(page)).toContainText('Cannot delete');
    await press(page, 'Esc');
    await toGateway(page);
    await fromGateway(page, 'h', 'i', 'stockItem.list');
    await typeText(page, 'linen sh');
    await expect(page.locator('[data-testid="t-inv-list-row"][aria-selected="true"]')).toContainText(
      'Linen Shirting 60s',
    );
    await press(page, 'Enter');
    await expectScreen(page, 'stockItem.alter');
    await press(page, 'Alt+D');
    await press(page, 'y');
    await expect(message(page)).toContainText('deleted');
    expect(await byName(page, 'stockItem', 'Linen Shirting 60s')).toBeUndefined();
  });

  test('chart of accounts lists: ledgers, voucher types, stock groups, units, godowns', async ({ page }) => {
    await fromGateway(page, 'h', 'l', 'ledger.list');
    await expectTitle(page, 'Chart of Accounts');
    const ledgers = vis(page, 't-chart-ledger');
    await expect(ledgers).toContainText('Sundry Debtors');
    await expect(ledgers).toContainText('Mumbai Fashion House');
    await typeText(page, 'mumbai fa');
    await expect(vis(page, 't-chart-find')).toContainText('mumbai fa');
    await expect(ledgers.locator('.t-mchart-row.is-active')).toContainText('Mumbai Fashion House');
    await press(page, 'Enter');
    await expectScreen(page, 'ledger.alter');
    await expect(vis(page, 't-ledger-name')).toHaveValue('Mumbai Fashion House');
    await press(page, 'Esc');
    await expectScreen(page, 'ledger.list');
    await press(page, 'Alt+C');
    await expectScreen(page, 'ledger.create');
    await press(page, 'Esc');
    await expectScreen(page, 'ledger.list');
    await toGateway(page);

    await fromGateway(page, 'h', 'v', 'voucherType.list');
    await expect(vis(page, 't-chart-voucherType')).toContainText('Credit Note');
    await expect(vis(page, 't-chart-voucherType')).toContainText('Stock Journal');
    await toGateway(page);

    await fromGateway(page, 'h', 'k', 'stockGroup.list');
    await expect(vis(page, 't-inv-stockGroup-list')).toContainText('Fabric');
    await typeText(page, 'fab');
    await expect(page.getByTestId('t-inv-list-query')).toHaveText('fab');
    await press(page, 'Enter');
    await expectScreen(page, 'stockGroup.alter');
    await expect(vis(page, 't-inv-name')).toHaveValue('Fabric');
    await press(page, 'Esc');
    await expectScreen(page, 'stockGroup.list');
    await press(page, 'Alt+C');
    await expectScreen(page, 'stockGroup.create');
    await press(page, 'Esc');
    await toGateway(page);

    await fromGateway(page, 'h', 'u', 'unit.list');
    await expect(vis(page, 't-inv-unit-list')).toContainText('Pcs');
    await toGateway(page);
    await fromGateway(page, 'h', 'o', 'godown.list');
    await expect(vis(page, 't-inv-godown-list')).toContainText('Main Location');
    await expect(vis(page, 't-inv-godown-list')).toContainText('Factory');
  });

  test('master.pick: typing filters (spaces too), arrows move, Backspace / Esc edit the query, Alt+C creates', async ({
    page,
  }) => {
    await fromGateway(page, 'a', 'l', 'master.pick');
    await expectTitle(page, 'Ledger Alteration');
    await expect(listPopup(page)).toContainText('List of Ledger Accounts');
    const items = listPopup(page).locator('.t-list-item');
    const all = await items.count();
    await typeText(page, 'mumbai f');
    await expect(page.getByTestId('t-pick-query')).toHaveText('mumbai f');
    await expect(items.first()).toContainText('Mumbai Fashion House');
    expect(await items.count()).toBeLessThan(all);
    await expect(listPopup(page)).not.toContainText('Pune Retail Mart');
    // Backspace edits the query, Esc clears it, a second Esc leaves.
    await press(page, 'Backspace');
    await press(page, 'Backspace');
    await expect(page.getByTestId('t-pick-query')).toHaveText('mumbai');
    await press(page, 'Esc');
    await expect(page.getByTestId('t-pick-query')).toHaveText('');
    await expectScreen(page, 'master.pick');
    // Arrows move the highlight; Enter opens the highlighted ledger.
    const first = await listPopup(page).locator('.t-list-item.is-active').innerText();
    await press(page, 'Down');
    const second = await listPopup(page).locator('.t-list-item.is-active').innerText();
    expect(second).not.toBe(first);
    await press(page, 'Up');
    await expect(listPopup(page).locator('.t-list-item.is-active')).toHaveText(first);
    await typeText(page, 'pune retail');
    await press(page, 'Enter');
    await expectScreen(page, 'ledger.alter');
    await expect(vis(page, 't-ledger-name')).toHaveValue('Pune Retail Mart');
    await press(page, 'Esc');
    await expectScreen(page, 'masters.alter');
    // Alt+C from the picker opens the creation screen.
    await press(page, 'l');
    await expectScreen(page, 'master.pick');
    await press(page, 'Alt+C');
    await expectScreen(page, 'ledger.create');
    await press(page, 'Esc');
    await expectScreen(page, 'masters.alter');
    await press(page, 'Esc');
    await expect(vis(page, 't-gateway')).toBeVisible();
    // No match → nothing to open.
    await press(page, 'a');
    await press(page, 'i');
    await typeText(page, 'zzzz qqq');
    await expect(listPopup(page)).toContainText('No matching entries');
    await press(page, 'Enter');
    await expectScreen(page, 'master.pick');
    await expect(topScreen(page)).toHaveAttribute('data-screen', 'master.pick');
  });

  test('Esc on forms: untouched forms quit at once, changed forms ask "Quit?"', async ({ page }) => {
    const forms: { menu: string; screen: string; type: () => Promise<void> }[] = [
      { menu: 'g', screen: 'group.create', type: () => typeText(page, 'Abc') },
      { menu: 'l', screen: 'ledger.create', type: () => typeText(page, 'Abc') },
      { menu: 'v', screen: 'voucherType.create', type: () => typeText(page, 'Abc') },
      { menu: 'k', screen: 'stockGroup.create', type: () => typeText(page, 'Abc') },
      { menu: 't', screen: 'stockCategory.create', type: () => typeText(page, 'Abc') },
      { menu: 'i', screen: 'stockItem.create', type: () => typeText(page, 'Abc') },
      {
        menu: 'u',
        screen: 'unit.create',
        type: async () => {
          await press(page, 'Enter');
          await typeText(page, 'Abc');
        },
      },
      { menu: 'o', screen: 'godown.create', type: () => typeText(page, 'Abc') },
    ];
    for (const f of forms) {
      // Untouched: Esc leaves without asking.
      await fromGateway(page, 'c', f.menu, f.screen);
      await press(page, 'Esc');
      await expect(confirmBox(page)).toHaveCount(0);
      await expectScreen(page, 'masters.create');
      // Changed: Quit? — N stays, Y leaves.
      await press(page, f.menu);
      await expectScreen(page, f.screen);
      await formReady(page);
      await f.type();
      await press(page, 'Esc');
      await expect(confirmBox(page), f.screen).toContainText(/Quit ?\?/);
      await press(page, 'n');
      await expect(confirmBox(page)).toHaveCount(0);
      await expectScreen(page, f.screen);
      await press(page, 'Esc');
      await expect(confirmBox(page)).toContainText(/Quit ?\?/);
      await press(page, 'y');
      await expectScreen(page, 'masters.create');
      await press(page, 'Esc');
      await expect(vis(page, 't-gateway')).toBeVisible();
    }
  });
  test('alteration keeps Tally XML origin (data.tally) and fields the form does not show', async ({
    page,
  }) => {
    const cases: { kind: string; name: string; altered: string }[] = [
      { kind: 'group', name: 'Sundry Debtors', altered: 'Group "Sundry Debtors" altered' },
      { kind: 'ledger', name: 'Mumbai Fashion House', altered: 'Ledger "Mumbai Fashion House" altered' },
      { kind: 'voucherType', name: 'Sales', altered: 'Voucher Type "Sales" altered' },
      { kind: 'stockGroup', name: 'Fabric', altered: 'Stock Group "Fabric" altered' },
      {
        kind: 'stockItem',
        name: 'Cotton Poplin Fabric',
        altered: 'Stock Item "Cotton Poplin Fabric" altered',
      },
      { kind: 'unit', name: 'Mtr', altered: 'Unit "Mtr" altered' },
      { kind: 'godown', name: 'Factory', altered: 'Godown "Factory" altered' },
    ];
    for (const c of cases) {
      const rec = (await byName(page, c.kind, c.name))!;
      await withTally(
        page,
        (t, id: string) => {
          const r = t.store.get(id)!;
          t.store.putMany([
            {
              ...r,
              data: {
                ...r.data,
                tally: { guid: `guid-${id}`, xml: '<X/>', order: 7 },
                extraFromTally: 'kept',
              },
            },
          ]);
        },
        rec.id,
      );
      await page.evaluate(
        ([s, id]) =>
          (window as unknown as { __tally: { nav: { push(s: string, p: unknown): void } } }).__tally.nav.push(
            s,
            { id },
          ),
        [`${c.kind}.alter`, rec.id] as const,
      );
      await expectScreen(page, `${c.kind}.alter`);
      await formReady(page);
      await press(page, 'Ctrl+A');
      await expect(message(page), c.kind).toContainText(c.altered);
      const after = (await byName(page, c.kind, c.name))!;
      expect(after.data.tally, c.kind).toEqual({ guid: `guid-${rec.id}`, xml: '<X/>', order: 7 });
      expect(after.data.extraFromTally, c.kind).toBe('kept');
      await toGateway(page);
    }
  });

  test('field keys: Up / Backspace go back, unmatched "Under" text is not accepted, PageDown and Ctrl+Enter in display', async ({
    page,
  }) => {
    await fromGateway(page, 'c', 'l', 'ledger.create');
    await typeText(page, 'Back Nav Ledger');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-alias')).toBeFocused();
    await press(page, 'Backspace'); // empty alias → back to Name
    await expect(vis(page, 't-ledger-name')).toBeFocused();
    await expect(vis(page, 't-ledger-name')).toHaveValue('Back Nav Ledger');
    await press(page, 'Enter');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-under')).toBeFocused();
    await typeText(page, 'qqqzzz');
    await expect(listPopup(page)).toContainText('No matching entries');
    await press(page, 'Enter');
    await expect(vis(page, 't-ledger-under')).toBeFocused();
    await press(page, 'Esc'); // clears the typed text first
    await expect(confirmBox(page)).toHaveCount(0);
    await press(page, 'Up'); // in a list, arrows move the highlight, not the field
    await expect(vis(page, 't-ledger-under')).toBeFocused();
    await press(page, 'Shift+Tab');
    await expect(vis(page, 't-ledger-alias')).toBeFocused();
    await press(page, 'Up'); // text field → previous field
    await expect(vis(page, 't-ledger-name')).toBeFocused();
    await press(page, 'Esc');
    await expect(confirmBox(page)).toContainText(/Quit ??/);
    await press(page, 'y');
    await toGateway(page);

    // Inventory display: PageDown → next master, Ctrl+Enter → alteration.
    await goTo(page, 'Display Stock Group', 'master.pick');
    await pick(page, 'Fabric', 'stockGroup.display');
    await expectTitle(page, 'Stock Group Display');
    await expect(vis(page, 't-inv-name')).toHaveValue('Fabric');
    await press(page, 'PageDown');
    await expect(vis(page, 't-inv-name')).not.toHaveValue('Fabric');
    await press(page, 'PageUp');
    await expect(vis(page, 't-inv-name')).toHaveValue('Fabric');
    await press(page, 'Ctrl+Enter');
    await expectScreen(page, 'stockGroup.alter');
    await expect(vis(page, 't-inv-name')).toBeEnabled();
  });
});
