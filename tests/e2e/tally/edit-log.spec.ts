/**
 * Edit Log (screens/edit-log + lib/tally/store/edit-log.ts), driven from the keyboard on the
 * harness: F11 "Enable Edit Log" → alter a voucher twice from the Day Book → Alt+Q shows its
 * Edit Log with 3 versions → version 1 opens read only → Alt+C compares with the current one.
 * Also: Voucher / Master Edit Log lists (Go To, Display More Reports) and the Companies Act lock.
 */
import { expect, test, type Page } from '@playwright/test';
import {
  expectScreen,
  expectTitle,
  message,
  openTally,
  press,
  seedSample,
  typeText,
  withTally,
} from './support';

async function goTo(page: Page, label: string, screen: string) {
  await press(page, 'Alt+G');
  await expect(page.getByTestId('t-goto')).toBeVisible();
  await typeText(page, label);
  await press(page, 'Enter');
  await expectScreen(page, screen);
}

/** A Payment dated today (made before the log is switched on). */
async function seedTodayPayment(page: Page, companyId: string): Promise<string> {
  return withTally(
    page,
    (t, cid) => {
      const src = t.store
        .list(cid, 'voucher')
        .find(
          (v) =>
            v.data.mode === 'single-entry' &&
            (v.data.ledgerEntries as unknown[]).length === 2 &&
            Boolean(v.data.partyLedgerId),
        )!;
      const id = crypto.randomUUID();
      t.store.putMany([
        {
          id,
          companyId: cid,
          kind: 'voucher',
          deleted: false,
          updatedAt: new Date().toISOString(),
          data: { ...src.data, date: t.app.date, number: '9001', narration: 'Original narration' },
        },
      ]);
      return id;
    },
    companyId,
  );
}

async function enableEditLog(page: Page, companiesAct = false) {
  await press(page, 'F11');
  await expectScreen(page, 'features');
  await page.getByTestId('t-feature-editLog').click();
  await press(page, 'y');
  await expect(page.getByTestId('t-feature-editLog')).toHaveValue('Yes');
  if (companiesAct) {
    await press(page, 'Enter');
    await expect(page.getByTestId('t-feature-companiesAct')).toBeFocused();
    await press(page, 'y');
    await expect(page.getByTestId('t-feature-companiesAct')).toHaveValue('Yes');
  }
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-gateway')).toBeVisible();
}

/** Esc until the Gateway shows (each Esc closes one screen). */
async function escToGateway(page: Page) {
  for (let i = 0; i < 8 && !(await page.getByTestId('t-gateway').isVisible()); i++) await press(page, 'Esc');
  await expect(page.getByTestId('t-gateway')).toBeVisible();
}

async function alterNarration(page: Page, voucherId: string, text: string) {
  const cursor = page.locator('[data-testid="t-daybook-table"] [aria-selected="true"]');
  await press(page, 'End');
  await expect(cursor).toHaveAttribute('data-row', voucherId);
  await press(page, 'Enter');
  await expectTitle(page, 'Accounting Voucher Alteration');
  const narr = page.getByTestId('t-vch-narration');
  await narr.click();
  await narr.fill(text);
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('altered');
  await expectScreen(page, 'report.daybook');
}

test('enable the log, alter a voucher twice: Alt+Q shows 3 versions, v1 opens read only, Alt+C compares', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  const voucherId = await seedTodayPayment(page, companyId);
  await enableEditLog(page);

  await goTo(page, 'Day Book', 'report.daybook');
  await alterNarration(page, voucherId, 'First change');
  await alterNarration(page, voucherId, 'Second change');

  // Alteration again: the right bar has "Q: Edit Log"; Alt+Q opens the voucher's Edit Log.
  await press(page, 'End');
  await press(page, 'Enter');
  await expectTitle(page, 'Accounting Voucher Alteration');
  await expect(page.locator('.t-slot[data-key="Alt+Q"]')).toContainText('Edit Log');
  await press(page, 'Alt+Q');
  await expectScreen(page, 'report.edit-log');
  const rows = page.locator('[data-testid="t-edit-log-record-table"] [role="row"]:not(.t-rb-probe)');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('Original');
  await expect(rows.nth(1)).toContainText('Altered');
  await expect(rows.nth(2)).toContainText('Current version');
  await expect(rows.nth(2)).toContainText('Guest');

  // Version 1, read only, in the voucher layout.
  await press(page, 'Home');
  await press(page, 'Enter');
  await expectScreen(page, 'report.edit-log-version');
  await expectTitle(page, 'Accounting Voucher Display (Version 1)');
  await expect(page.getByTestId('t-edit-log-banner')).toContainText('Version 1 of 3');
  const vch = page.getByTestId('t-el-voucher');
  await expect(vch).toBeVisible();
  await expect(vch.locator('input, textarea, select')).toHaveCount(0);
  await expect(page.getByTestId('t-el-narration')).toHaveText('Original narration');
  await expect(page.getByTestId('t-el-number')).toHaveText('9001');
  await expect(vch.locator('.t-el-changed')).toHaveCount(0);

  // Alt+C: compare with the current version.
  await press(page, 'Alt+C');
  await expect(page.getByTestId('t-edit-log-banner')).toContainText('Compared with the current version');
  await expect(vch.locator('.t-vch-narr.t-el-changed')).toBeVisible();
  await expect(vch.locator('.t-el-now')).toContainText(['now: Second change']);
  await press(page, 'Alt+C');
  await expect(vch.locator('.t-el-changed')).toHaveCount(0);

  // PgDn: version 2 holds the first change.
  await press(page, 'PageDown');
  await expect(page.getByTestId('t-edit-log-banner')).toContainText('Version 2 of 3');
  await expect(page.getByTestId('t-el-narration')).toHaveText('First change');

  // Esc back: Edit Log → voucher alteration (nothing changed) → Day Book.
  await press(page, 'Esc');
  await expectScreen(page, 'report.edit-log');
  await press(page, 'Esc');
  await expectTitle(page, 'Accounting Voucher Alteration');
  await press(page, 'Esc');
  await expectScreen(page, 'report.daybook');

  // The log is made of ordinary records: before-data of every change.
  const log = await withTally(
    page,
    (t, a) =>
      t.store
        .list(a.cid, 'editLog')
        .map(
          (e) =>
            e.data as { recordId: string; version: number; action: string; before: { narration?: string } },
        )
        .filter((e) => e.recordId === a.vid)
        .sort((x, y) => x.version - y.version)
        .map((e) => [e.version, e.action, e.before?.narration]),
    { cid: companyId, vid: voucherId },
  );
  expect(log).toEqual([
    [2, 'alter', 'Original narration'],
    [3, 'alter', 'First change'],
  ]);
});

test('Voucher and Master Edit Log lists (Display More Reports, Go To), mouse and the Companies Act lock', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  const voucherId = await seedTodayPayment(page, companyId);
  await enableEditLog(page, true);
  // a change through the store is logged like any other write
  await withTally(
    page,
    (t, id) => {
      const v = t.store.get(id)!;
      t.store.putMany([{ ...v, data: { ...v.data, narration: 'Changed' } }]);
    },
    voucherId,
  );

  // Display More Reports → Edit Log → Voucher Edit Log.
  await goTo(page, 'Display More Reports', 'report.more');
  await press(page, 'l');
  await expect(page.getByText('Voucher Edit Log')).toBeVisible();
  await press(page, 'v');
  await expectScreen(page, 'report.edit-log-vouchers');
  const vRows = page.locator('[data-testid="t-edit-log-vouchers-table"] [role="row"]:not(.t-rb-probe)');
  await expect(vRows).toHaveCount(1);
  await expect(vRows.first()).toContainText('9001');
  await expect(vRows.first()).toContainText('Altered');
  // Mouse: double-click opens the voucher's Edit Log.
  await vRows.first().dblclick();
  await expectScreen(page, 'report.edit-log');
  await press(page, 'Esc');
  await expectScreen(page, 'report.edit-log-vouchers');
  await press(page, 'Esc');

  // Master Edit Log: switching the log on is logged as a company alteration.
  await goTo(page, 'Master Edit Log', 'report.edit-log-masters');
  const mRows = page.locator('[data-testid="t-edit-log-masters-table"] [role="row"]:not(.t-rb-probe)');
  await expect(mRows.first()).toContainText('Company');
  await press(page, 'Enter');
  await expectScreen(page, 'report.edit-log');
  await press(page, 'End');
  await press(page, 'Enter');
  await expectScreen(page, 'report.edit-log-version');
  await expect(page.getByTestId('t-el-master')).toBeVisible();
  await press(page, 'PageUp');
  await press(page, 'Alt+C');
  await expect(page.locator('[data-testid="t-el-master"] .t-el-now')).toContainText(['Enable Edit Log: Yes']);
  await escToGateway(page);

  // Companies Act: once accepted, the log cannot be switched off.
  await press(page, 'F11');
  await expectScreen(page, 'features');
  await page.getByTestId('t-feature-editLog').click();
  await press(page, 'n');
  await expect(page.getByTestId('t-feature-editLog')).toHaveValue('Yes');
  await expect(message(page)).toContainText('cannot be disabled');
  await press(page, 'Ctrl+A');
  const on = await withTally(
    page,
    (t, cid) => (t.store.get(cid)!.data.features as { editLog?: boolean }).editLog,
    companyId,
  );
  expect(on).toBe(true);
});
