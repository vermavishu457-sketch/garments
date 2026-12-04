/**
 * "tools" area on the harness, from the keyboard: calculator pane (Ctrl+N) and in-field
 * calculation, language (Ctrl+K / Ctrl+W), Notifications / Rewrite Data / Build Information /
 * TDL (Ctrl+Alt+N/R/B/T), ₹ (Alt+4), Related Reports (Ctrl+O), Voucher No. Details (Ctrl+Alt+U),
 * Validate GSTIN (Alt+L), Manufacturing details (Alt+V), Space / Ctrl+B in the Trial Balance and
 * Balance Sheet, Esc clearing typed text (SPEC §6.3), the small Nature of Group / Type of Unit
 * popups, Credit Note Agst Ref, Stock Journal side by side, Day Book detailed blank lines, Stock
 * Item Vouchers rules and the accounting-invoice GST rate warning.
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
  typeText,
} from './support';

test.describe.configure({ timeout: 120_000 });

type Hook = {
  store: {
    list(
      companyId: string,
      kind: string,
    ): { id: string; kind: string; companyId: string; data: Record<string, unknown> }[];
    put(r: unknown): unknown;
  };
  nav: { push(screen: string, params?: Record<string, unknown>): void };
};

function vis(page: Page, testId: string) {
  return page.locator(`[data-testid="${testId}"]:visible`);
}

async function goTo(page: Page, typed: string, title: string | RegExp) {
  await press(page, 'Alt+G');
  await expect(page.getByTestId('t-goto')).toBeVisible();
  await typeText(page, typed);
  await press(page, 'Enter');
  await expectTitle(page, title);
}

async function push(page: Page, screen: string, params: Record<string, unknown> = {}) {
  await page.evaluate(([s, p]) => (window as unknown as { __tally: Hook }).__tally.nav.push(s, p), [
    screen,
    params,
  ] as const);
}

async function idOf(page: Page, companyId: string, kind: string, name: string): Promise<string> {
  return page.evaluate(
    ([cid, k, n]) => {
      const t = (window as unknown as { __tally: Hook }).__tally;
      return t.store.list(cid, k).find((r) => r.data.name === n)!.id;
    },
    [companyId, kind, name] as const,
  );
}

/* ------------------------------------------------------------- calculator */

test('Ctrl+N calculator pane: expressions, percent, last result, Esc back; in-field 1000+18%', async ({
  page,
}) => {
  await openTally(page);
  await seedSample(page);
  await press(page, 'Ctrl+N');
  const calc = page.getByTestId('t-calc');
  await expect(calc).toBeVisible();
  await expect(page.getByTestId('t-calc-input')).toBeFocused();
  // The pane is a row of the window: it sits between the work area and the bottom bar.
  const [main, pane, status] = await Promise.all([
    page.getByTestId('t-main').boundingBox(),
    calc.boundingBox(),
    page.getByTestId('t-status').boundingBox(),
  ]);
  expect(main!.y + main!.height).toBeLessThanOrEqual(pane!.y + 1);
  expect(pane!.y + pane!.height).toBeLessThanOrEqual(status!.y + 1);

  await typeText(page, '1500*12');
  await press(page, 'Enter');
  await typeText(page, '+18%');
  await press(page, 'Enter');
  await typeText(page, '5/0');
  await press(page, 'Enter');
  const history = page.getByTestId('t-calc-history');
  await expect(history).toContainText('18,000');
  await expect(history).toContainText('21,240');
  await expect(history).toContainText('Cannot divide by zero');
  await expect(page.getByTestId('t-calc-last')).toContainText('21,240');
  // Up recalls the previous line; Esc clears typed text first, then returns to the screen.
  await press(page, 'Up');
  await expect(page.getByTestId('t-calc-input')).toHaveValue('5/0');
  await press(page, 'Esc');
  await expect(page.getByTestId('t-calc-input')).toHaveValue('');
  await press(page, 'Esc');
  await expect(calc).toHaveCount(0);
  await expect(page.getByTestId('t-gateway')).toBeVisible();
  // Ctrl+N again: the history is kept; the ✕ closes it with the mouse.
  await press(page, 'Ctrl+N');
  await expect(page.getByTestId('t-calc-history')).toContainText('21,240');
  await calc.getByTestId('t-close-x').click();
  await expect(calc).toHaveCount(0);

  // In-field calculation in an amount field: Payment amount "1000+18%" → 1,180.00.
  await press(page, 'v');
  await expect(page.getByTestId('t-vch')).toBeVisible();
  await press(page, 'F5');
  await expect(page.getByTestId('t-vch-type')).toHaveText('Payment');
  await expect(page.getByTestId('t-vch-account')).toBeFocused();
  await typeText(page, 'Cash');
  await press(page, 'Enter');
  await typeText(page, 'Shah Fab');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-vch-amount-lines-0')).toBeFocused();
  await typeText(page, '1000+18%');
  // Alt+C in the amount field opens the calculator too; Esc gives the cursor back.
  await press(page, 'Alt+C');
  await expect(page.getByTestId('t-calc-input')).toBeFocused();
  await press(page, 'Esc');
  await expect(page.getByTestId('t-vch-amount-lines-0')).toBeFocused();
  await page.getByTestId('t-vch-amount-lines-0').fill('1000+18%');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-billwise')).toBeVisible();
  await press(page, 'Esc');
  await expect(page.getByTestId('t-vch-amount-lines-0')).toHaveValue('1,180.00');
});

/* ------------------------------------------------------- Esc clears field */

test('Esc in a field with typed text clears it first; the next Esc asks Quit ?', async ({ page }) => {
  await openTally(page);
  await seedSample(page);
  await press(page, 'c');
  await press(page, 'g');
  await expectScreen(page, 'group.create');
  await typeText(page, 'Tools Group');
  await expect(vis(page, 't-group-name')).toHaveValue('Tools Group');
  await press(page, 'Esc');
  await expect(vis(page, 't-group-name')).toHaveValue('');
  await expect(confirmBox(page)).toHaveCount(0);
  await expectScreen(page, 'group.create');
  // The second Esc asks "Quit ?"; N stays on the form.
  await press(page, 'Esc');
  await expect(confirmBox(page)).toContainText('Quit');
  await press(page, 'n');
  await expect(confirmBox(page)).toHaveCount(0);
  // Typed and moved on (Enter keeps the text): Esc on the next field asks "Quit ?" at once.
  await typeText(page, 'Tools Group');
  await press(page, 'Enter');
  await expect(vis(page, 't-group-name')).toHaveValue('Tools Group');
  await press(page, 'Esc');
  await expect(confirmBox(page)).toContainText('Quit');
  await press(page, 'y');
  await expectScreen(page, 'masters.create');
});

/* --------------------------------------------------------- small popups */

test('Nature of Group and Type of Unit open the small popup beside the field', async ({ page }) => {
  await openTally(page);
  await seedSample(page);
  await press(page, 'c');
  await press(page, 'g');
  await typeText(page, 'Tools Primary');
  await press(page, 'Enter'); // alias
  await press(page, 'Enter');
  await typeText(page, 'Primary');
  await press(page, 'Enter');
  await expect(vis(page, 't-group-nature')).toBeFocused();
  const pop = page.getByTestId('t-choice-pop');
  await expect(pop.locator('.t-list')).toBeVisible();
  await expect(pop).toContainText('Nature of Group');
  await expect(pop).toContainText('Liabilities');
  await expect(page.locator('#t-side-slot .t-list')).toHaveCount(0);
  // Beside the field: same row, to its right, inside the work area.
  const [field, box, main] = await Promise.all([
    vis(page, 't-group-nature').boundingBox(),
    pop.locator('.t-list').boundingBox(),
    page.getByTestId('t-main').boundingBox(),
  ]);
  expect(box!.x).toBeGreaterThanOrEqual(field!.x + field!.width);
  expect(Math.abs(box!.y - field!.y)).toBeLessThan(6);
  expect(box!.x + box!.width).toBeLessThanOrEqual(main!.x + main!.width);
  await typeText(page, 'Inc');
  await press(page, 'Enter');
  await expect(vis(page, 't-group-nature')).toHaveValue('Income');
  await expect(pop).toHaveCount(0);
  await press(page, 'Ctrl+Q');
  await press(page, 'y');
  await expectScreen(page, 'masters.create');

  await push(page, 'unit.create');
  await expect(vis(page, 't-inv-unit-type')).toBeFocused();
  await expect(page.getByTestId('t-choice-pop')).toContainText('Types of Units');
  await expect(page.getByTestId('t-choice-pop')).toContainText('Compound');
});

/* -------------------------------------------------- language and info keys */

test('Ctrl+K / Ctrl+W languages, Ctrl+Alt+N/B/T screens, Ctrl+Alt+R rewrite data', async ({ page }) => {
  await openTally(page);
  await seedSample(page);
  await press(page, 'Ctrl+K');
  const dlg = page.getByTestId('t-goto');
  await expect(dlg).toContainText('Display Language');
  await expect(dlg).toContainText('List of Languages');
  await expect(dlg).toContainText('English (Current)');
  await typeText(page, 'Hindi');
  await press(page, 'Enter');
  await expect(dlg).toHaveCount(0);
  await expect(message(page)).toContainText('not available');
  await press(page, 'Ctrl+W');
  await expect(page.getByTestId('t-goto')).toContainText('Data Entry Language');
  await press(page, 'Esc');
  await expect(page.getByTestId('t-goto')).toHaveCount(0);

  await press(page, 'Ctrl+Alt+N');
  await expectTitle(page, 'Notifications');
  await expect(page.getByTestId('t-tools-notifications')).toContainText('Changes not saved yet');
  await press(page, 'Esc');
  await press(page, 'Ctrl+Alt+B');
  await expectTitle(page, 'Build Information');
  await expect(page.getByTestId('t-tools-build')).toContainText('Release');
  await press(page, 'Esc');
  await press(page, 'Ctrl+Alt+T');
  await expectTitle(page, 'TDL & Add-On Details');
  await expect(page.getByTestId('t-tools-tdl')).toContainText('Loaded TDL files');
  await press(page, 'Esc');
  await expect(page.getByTestId('t-gateway')).toBeVisible();

  await press(page, 'Ctrl+Alt+R');
  await expect(confirmBox(page)).toContainText('Rewrite data');
  await press(page, 'y');
  await expectTitle(page, 'Rewrite Data');
  await expect(page.getByTestId('t-tools-rewrite')).toContainText('Rewrite completed');
  await expect(page.getByTestId('t-tools-rewrite')).toContainText('Problems found');
  await press(page, 'Esc');
  await expect(page.getByTestId('t-gateway')).toBeVisible();
});

/* ------------------------------------------------- related reports, ₹ */

test('Ctrl+O related reports from the Trial Balance and Ledger Vouchers; Alt+4 types ₹', async ({ page }) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  await goTo(page, 'Trial Balance', 'Trial Balance');
  await press(page, 'Ctrl+O');
  const dlg = page.getByTestId('t-goto');
  await expect(dlg).toContainText('Related Reports');
  await expect(dlg).toContainText('Balance Sheet');
  await typeText(page, 'Balance Sheet');
  await press(page, 'Enter');
  await expectTitle(page, 'Balance Sheet');
  await press(page, 'Esc');
  await expectTitle(page, 'Trial Balance');
  await press(page, 'Esc');

  const cash = await idOf(page, companyId, 'ledger', 'Cash');
  await push(page, 'report.ledger-vouchers', { ledgerId: cash });
  await expectTitle(page, 'Ledger Vouchers');
  await press(page, 'Ctrl+O');
  await expect(page.getByTestId('t-goto')).toContainText('Ledger: Cash');
  await typeText(page, 'Monthly');
  await press(page, 'Enter');
  await expectTitle(page, 'Ledger Monthly Summary');
  await press(page, 'Esc');
  await press(page, 'Esc');

  // Alt+4 inserts the currency symbol where the cursor is.
  await press(page, 'c');
  await press(page, 'g');
  await typeText(page, 'Price ');
  await press(page, 'Alt+4');
  await typeText(page, '100');
  await expect(vis(page, 't-group-name')).toHaveValue('Price ₹100');
});

/* ------------------------------------------------------- Alt+L GSTIN */

test('Alt+L Validate GSTIN fills GSTIN, State and PAN in the ledger', async ({ page }) => {
  await openTally(page);
  await seedSample(page);
  await press(page, 'c');
  await press(page, 'l');
  await expectScreen(page, 'ledger.create');
  await typeText(page, 'Tools Party');
  await press(page, 'Enter');
  await press(page, 'Enter');
  await typeText(page, 'Sundry Debtors');
  await press(page, 'Enter');
  await press(page, 'Alt+L');
  const dlg = page.locator('.t-tools-gstin');
  await expect(dlg).toBeVisible();
  await expect(page.getByTestId('t-gstin-input')).toBeFocused();
  await typeText(page, '27AAPFU0939F1ZW');
  await expect(page.getByTestId('t-gstin-status')).toHaveText('Not valid');
  await expect(page.getByTestId('t-gstin-errors')).toContainText('ends in V');
  await press(page, 'Backspace');
  await typeText(page, 'V');
  await expect(page.getByTestId('t-gstin-status')).toHaveText('Valid');
  await expect(page.getByTestId('t-gstin-state')).toContainText('Maharashtra');
  await expect(page.getByTestId('t-gstin-pan')).toHaveText('AAPFU0939F');
  await press(page, 'Enter');
  await expect(dlg).toHaveCount(0);
  await expect(vis(page, 't-ledger-gstin')).toHaveValue('27AAPFU0939F1ZV');
  await expect(vis(page, 't-ledger-pan')).toHaveValue('AAPFU0939F');
  await expect(vis(page, 't-ledger-state')).toHaveValue('Maharashtra');
});

/* --------------------------------------------- voucher keys: U, V, notes */

test('Ctrl+Alt+U voucher number details and Alt+V manufacturing details in a Stock Journal', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  // A BoM for Men's Denim Jeans: 1.3 Mtr denim + 1 zipper a piece.
  await page.evaluate((cid) => {
    const t = (window as unknown as { __tally: Hook }).__tally;
    const items = t.store.list(cid, 'stockItem');
    const jeans = items.find((r) => r.data.name === "Men's Denim Jeans")!;
    const denim = items.find((r) => r.data.name === 'Denim Fabric 12 oz')!;
    const zip = items.find((r) => r.data.name === 'Metal Zippers 7 inch')!;
    t.store.put({
      ...jeans,
      data: {
        ...jeans.data,
        bom: {
          name: 'Standard',
          unitQty: 1,
          components: [
            { stockItemId: denim.id, qty: 1.3 },
            { stockItemId: zip.id, qty: 1 },
          ],
        },
      },
    });
  }, companyId);

  await press(page, 'v');
  await expect(page.getByTestId('t-vch')).toBeVisible();
  await press(page, 'F7');
  await expect(page.getByTestId('t-vch-type')).toHaveText('Journal');
  await press(page, 'Ctrl+Alt+U');
  const details = page.getByTestId('t-vchno-details');
  await expect(details).toContainText('Journal');
  await expect(details).toContainText('Method of numbering');
  await expect(page.getByTestId('t-vchno-next')).not.toHaveText('');
  await press(page, 'Esc');
  await expect(details).toHaveCount(0);

  await press(page, 'Alt+F7');
  await expect(page.getByTestId('t-ivch-type')).toHaveText('Stock Journal');
  // Source and Destination side by side.
  const [src, dst] = await Promise.all([
    page.getByTestId('t-ivch-grid-source').boundingBox(),
    page.getByTestId('t-ivch-grid-dest').boundingBox(),
  ]);
  expect(Math.abs(src!.y - dst!.y)).toBeLessThan(2);
  expect(dst!.x).toBeGreaterThanOrEqual(src!.x + src!.width - 1);

  await press(page, 'Alt+V');
  await expect(message(page)).toContainText('Destination');
  // Destination line: Men's Denim Jeans × 10.
  await page.locator('[data-testid="t-ivch-grid-dest"] input').first().focus();
  await typeText(page, "Men's Denim");
  await press(page, 'Enter');
  await press(page, 'Enter'); // godown
  await typeText(page, '10');
  await press(page, 'Alt+V');
  const mfg = page.getByTestId('t-mfg-components');
  await expect(mfg).toContainText('Denim Fabric 12 oz');
  await expect(mfg).toContainText('13');
  await expect(mfg).toContainText('Metal Zippers 7 inch');
  await press(page, 'Enter');
  await expect(mfg).toHaveCount(0);
  const names = await page
    .locator('[data-testid="t-ivch-grid-source"] .t-ivch-c-item input')
    .evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
  expect(names).toEqual(expect.arrayContaining(['Denim Fabric 12 oz', 'Metal Zippers 7 inch']));
});

/* --------------------------------------------------- reports: Space / Ctrl+B */

test('Trial Balance and Balance Sheet: Space selects lines, Ctrl+R hides them, Ctrl+B Basis of Values', async ({
  page,
}) => {
  await openTally(page);
  await seedSample(page);
  await goTo(page, 'Trial Balance', 'Trial Balance');
  const rows = page.locator('[data-testid="t-trial-balance"] .t-fin-row');
  const first = (await rows.first().innerText()).split('\n')[0]!;
  const count = await rows.count();
  await press(page, 'Space');
  await expect(rows.first()).toHaveClass(/is-marked/);
  await expect(rows.nth(1)).toHaveClass(/is-active/);
  await press(page, 'Space');
  await expect(page.locator('[data-testid="t-trial-balance"] .t-fin-row.is-marked')).toHaveCount(2);
  await press(page, 'Ctrl+R');
  await expect(rows).toHaveCount(count - 2);
  await expect(page.getByTestId('t-trial-balance')).not.toContainText(first);
  await press(page, 'Alt+U');
  await expect(rows).toHaveCount(count);
  await press(page, 'Ctrl+B');
  await expect(page.locator('.t-dialog')).toContainText('Basis of Values');
  await expect(page.locator('.t-dialog')).toContainText('Show Opening Balance');
  await press(page, 'y');
  await press(page, 'Ctrl+A');
  await expect(page.locator('.t-dialog')).toHaveCount(0);
  await expect(page.getByTestId('t-trial-balance')).toContainText('Opening Balance');
  await press(page, 'Esc');

  await goTo(page, 'Balance Sheet', 'Balance Sheet');
  await press(page, 'Space');
  await expect(page.locator('[data-testid="t-balance-sheet"] .t-fin-halfrow.is-marked')).toHaveCount(1);
  await press(page, 'Ctrl+B');
  await expect(page.locator('.t-dialog')).toContainText('Basis of Values');
  await press(page, 'Esc');
  await expect(page.locator('.t-dialog')).toHaveCount(0);
});

/* -------------------------------------------- Day Book and Stock Item Vouchers */

test('Day Book detailed view has a blank line between vouchers; Stock Item Vouchers rules reach the footer', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  await push(page, 'report.daybook', { from: '2000-01-01', to: '2099-12-31' });
  await expectTitle(page, 'Day Book');
  await expect(page.locator('.t-rb-gap')).toHaveCount(0);
  await press(page, 'Alt+F1');
  await expect(page.locator('.t-rb-gap').first()).toBeAttached();
  await press(page, 'Esc');

  const item = await idOf(page, companyId, 'stockItem', 'Cotton Poplin Fabric');
  await push(page, 'report.stock-vouchers', { stockItemId: item });
  await expectTitle(page, 'Stock Item Vouchers');
  const fill = page.locator('.t-inv-fill');
  await expect(fill).toBeAttached();
  const [box, foot] = await Promise.all([fill.boundingBox(), page.locator('.t-report-foot').boundingBox()]);
  expect(Math.abs(box!.y + box!.height - foot!.y)).toBeLessThan(3);
});

/* ------------------------------------------- notes and invoice GST warning */

test('Credit Note bill-wise starts at Agst Ref; an accounting invoice warns when the sales ledger has no GST rate', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  await press(page, 'v');
  await expect(page.getByTestId('t-vch')).toBeVisible();
  await press(page, 'Alt+F6');
  await expect(page.getByTestId('t-vch-type')).toHaveText('Credit Note');
  await press(page, 'Enter');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-vch-party')).toBeFocused();
  await typeText(page, 'Mumbai Fash');
  await press(page, 'Enter');
  await press(page, 'Enter');
  await typeText(page, 'Denim');
  await press(page, 'Enter');
  await press(page, 'Enter');
  await typeText(page, '5');
  await press(page, 'Enter');
  await typeText(page, '300');
  await press(page, 'Enter');
  await press(page, 'Enter');
  await press(page, 'Enter'); // End of List
  for (let i = 0; i < 6 && !(await page.getByTestId('t-billwise').isVisible()); i++) {
    await press(page, 'Enter');
    await page.waitForTimeout(50);
  }
  await expect(page.getByTestId('t-billwise')).toBeVisible();
  // Mumbai Fashion House has pending sales bills: the note settles one (TallyPrime).
  await expect(page.getByTestId('t-bill-type-0')).toHaveValue('Agst Ref');
  await press(page, 'Esc');
  await expect(page.getByTestId('t-billwise')).toHaveCount(0);
  await press(page, 'Ctrl+Q');
  await press(page, 'y');
  await expect(page.getByTestId('t-gateway')).toBeVisible();

  // Sales ledger without any GST rate → warning line under an accounting invoice with GST ledgers.
  await page.evaluate((cid) => {
    const t = (window as unknown as { __tally: Hook }).__tally;
    const l = t.store.list(cid, 'ledger').find((r) => r.data.name === 'Sales A/c')!;
    t.store.put({ ...l, data: { ...l.data, gstRate: undefined } });
  }, companyId);
  await press(page, 'v');
  await expect(page.getByTestId('t-vch')).toBeVisible();
  await press(page, 'F8');
  await expect(page.getByTestId('t-vch-type')).toHaveText('Sales');
  await press(page, 'Ctrl+H');
  await expect(page.getByText('Change Mode').first()).toBeVisible();
  await typeText(page, 'Accounting');
  await press(page, 'Enter');
  await expect(page.locator('.t-vch[data-mode="accounting-invoice"]')).toBeVisible();
  await expect(page.getByTestId('t-vch-party')).toBeFocused();
  await typeText(page, 'Nashik');
  await press(page, 'Enter');
  for (
    let i = 0;
    i < 6 && !(await page.getByTestId('t-vch-ledger-inv-0').evaluate((e) => e === document.activeElement));
    i++
  )
    await press(page, 'Enter');
  await typeText(page, 'Sales A');
  await expect(listPopup(page)).toContainText('Sales A/c');
  await press(page, 'Enter');
  await typeText(page, '10000');
  await press(page, 'Enter');
  await typeText(page, 'Output CG');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-vch-gst-warning')).toContainText('Sales A/c');
  await expect(page.getByTestId('t-vch-amount-inv-1')).toHaveValue('');
});
