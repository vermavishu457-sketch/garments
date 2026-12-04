/**
 * Utilities end-to-end (Data / Import / Export / Banking / F11 / F12 / Help / top menus / Save):
 *
 *  · Backup → Restore in a FRESH browser (empty IndexedDB) reproduces the same Trial Balance.
 *  · Open Tally File (XML) with a realistic TallyPrime export (fixtures/om-sai-hosiery.xml)
 *    creates the groups, ledgers, stock items and vouchers.
 *  · CSV ledger import (create / alter / skip), export of masters and transactions.
 *  · Bank Reconciliation: a typed bank date moves "Balance as per Bank"; Ctrl+A saves it.
 *  · F11 features change the List of Masters; F12 Dr/Cr and single-entry change voucher entry.
 *  · Help → Keyboard Shortcuts filters; every top menu (Alt+K/Y/Z/O/E/M/P, F1) and its items.
 *  · Save in local mode ("Saved on this computer", counter cleared) and Data Synchronisation.
 *  · Day Book keys that live in the right bar (bottom bar has only 7 screen slots) still work.
 *
 *   TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts tests/e2e/tally/utilities.spec.ts
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  barButton,
  confirmBox,
  expectScreen,
  expectTitle,
  message,
  openTally,
  press,
  seedSample,
  SAMPLE_COMPANY_NAME,
  topScreen,
  typeText,
  withTally,
} from './support';

test.describe.configure({ mode: 'parallel' });

const FIXTURE_XML = join(__dirname, 'fixtures', 'om-sai-hosiery.xml');

const parseAmt = (s: string | null) => Number((s ?? '').replace(/[^\d.-]/g, '') || 0);

async function openMenu(page: Page, combo: string, item?: string) {
  await press(page, combo);
  await expect(page.getByTestId('t-dropdown')).toBeVisible();
  if (item) await press(page, item);
}

async function goTo(page: Page, label: string) {
  await press(page, 'Alt+G');
  await expect(page.getByTestId('t-goto')).toBeVisible();
  await typeText(page, label);
  await press(page, 'Enter');
}

/** Esc back to the Gateway, answering "Quit ?" with Yes when it shows up. */
async function backToGateway(page: Page) {
  for (let i = 0; i < 8; i++) {
    if (await page.getByTestId('t-gateway').isVisible()) {
      if ((await topScreen(page).getAttribute('data-screen')) === 'gateway') return;
    }
    if (await confirmBox(page).isVisible()) await press(page, 'y');
    else await press(page, 'Esc');
    await page.waitForTimeout(80);
  }
  await expectScreen(page, 'gateway');
}

/** Trial Balance (detailed, all ledgers): every line's text plus the two totals. */
async function trialBalanceSnapshot(page: Page) {
  await goTo(page, 'Trial Balance');
  await expectScreen(page, 'report.trial-balance');
  const rows = page.locator('[data-screen="report.trial-balance"] .t-fin-row');
  const condensed = await rows.count();
  await press(page, 'Alt+F1');
  await expect.poll(() => rows.count()).toBeGreaterThan(condensed);
  const lines = (await rows.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  const dr = await page.getByTestId('t-trial-balance-total-cdr').textContent();
  const cr = await page.getByTestId('t-trial-balance-total-ccr').textContent();
  await press(page, 'Alt+F1');
  return { lines, dr, cr };
}

/* ============================================================ backup / restore */

test('Backup → Restore into a fresh browser reproduces the same Trial Balance', async ({
  page,
  browser,
}, testInfo) => {
  await openTally(page);
  const seeded = await seedSample(page);
  const before = await trialBalanceSnapshot(page);
  expect(parseAmt(before.dr)).toBeGreaterThan(0);
  expect(before.dr).toBe(before.cr);
  expect(before.lines.length).toBeGreaterThan(20);
  await backToGateway(page);

  // Alt+Y → Backup → Ctrl+A downloads one JSON file.
  await openMenu(page, 'Alt+Y', 'b');
  await expectScreen(page, 'data.backup');
  await expect(page.getByTestId('t-backup')).toContainText(seeded.records.toLocaleString('en-IN'));
  const download = page.waitForEvent('download');
  await press(page, 'Ctrl+A');
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^Sample-Garments-Pvt-Ltd-Backup-\d{4}-\d{2}-\d{2}\.json$/);
  const path = (await file.path())!;
  const backup = JSON.parse(readFileSync(path, 'utf8')) as {
    format: string;
    companies: { name: string; records: unknown[] }[];
  };
  expect(backup.format).toBe('tally-books-backup');
  expect(backup.companies).toHaveLength(1);
  expect(backup.companies[0]!.records.length).toBe(seeded.records);
  await expectScreen(page, 'gateway');

  // A different computer: brand-new context, nothing in IndexedDB.
  const use = testInfo.project.use;
  const context = await browser.newContext({
    baseURL: use.baseURL,
    viewport: use.viewport,
    locale: use.locale,
    timezoneId: use.timezoneId,
    acceptDownloads: true,
  });
  try {
    const other = await context.newPage();
    await openTally(other);
    expect(await withTally(other, (t) => t.store.companies().length)).toBe(0);
    // Gateway (no company) → Restore Backup.
    await press(other, 'r');
    await expectScreen(other, 'data.restore');
    await expect(other.getByTestId('t-restore-file')).toBeFocused();
    const chooser = other.waitForEvent('filechooser');
    await press(other, 'Enter');
    await (await chooser).setFiles(path);
    await expect(other.getByTestId('t-import-counts')).toContainText('Vouchers');
    await expect(other.getByTestId('t-import-counts')).toContainText(String(seeded.vouchers));
    // Nothing to replace on this computer → restored as a new company with its own name.
    await expect(other.getByTestId('t-restore-mode')).toHaveCount(0);
    await expect(other.getByTestId('t-restore-name')).toHaveValue(SAMPLE_COMPANY_NAME);
    await press(other, 'Ctrl+A');
    await expectScreen(other, 'gateway');
    await expect(other.locator('.t-gw-company.is-open')).toContainText(SAMPLE_COMPANY_NAME);
    const restored = await withTally(other, (t) => ({ size: t.store.size(), dirty: t.store.dirtyCount() }));
    expect(restored.size).toBe(seeded.records);
    expect(restored.dirty).toBe(seeded.records);

    const after = await trialBalanceSnapshot(other);
    expect(after.dr).toBe(before.dr);
    expect(after.cr).toBe(before.cr);
    expect(after.lines).toEqual(before.lines);

    // …and it survives a reload on the new computer (it was written to IndexedDB).
    await other.reload();
    await expect(other.getByTestId('t-gateway')).toBeVisible({ timeout: 60_000 });
    await expect
      .poll(() => withTally(other, (t) => t.store.size()), { timeout: 30_000 })
      .toBe(seeded.records);
    await expect(other.locator('.t-gw-company.is-open')).toContainText(SAMPLE_COMPANY_NAME, {
      timeout: 30_000,
    });
  } finally {
    await context.close();
  }
});

/* ================================================================ Tally XML */

test('Open Tally File (XML): a TallyPrime export becomes a company with groups, ledgers, items and vouchers', async ({
  page,
}) => {
  await openTally(page);
  await openMenu(page, 'Alt+O', 'o');
  await expectScreen(page, 'data.import');
  await expectTitle(page, 'Open Tally File (XML)');
  const chooser = page.waitForEvent('filechooser');
  await press(page, 'Enter');
  await (await chooser).setFiles(FIXTURE_XML);
  const counts = page.getByTestId('t-import-counts');
  await expect(counts).toBeVisible();
  await expect(counts).toContainText('Groups');
  await expect(counts).toContainText('Ledgers');
  await expect(counts).toContainText('Stock Items');
  await expect(counts).toContainText('Vouchers');
  await expect(page.getByTestId('t-import-name')).toHaveValue('Om Sai Hosiery');
  await expect(page.getByTestId('t-import-warnings')).toHaveCount(0);
  await press(page, 'Ctrl+A');
  await expectScreen(page, 'gateway');
  await expect(page.locator('.t-gw-company.is-open')).toContainText('Om Sai Hosiery');
  await expect(message(page)).toContainText('imported');

  const books = await withTally(page, (t) => {
    const id = (t as unknown as { app: { companyId: string } }).app.companyId;
    const groups = t.store.list(id, 'group') as unknown as {
      id: string;
      data: { name: string; parentId: string | null };
    }[];
    const nameOf = (gid: string | null) => groups.find((g) => g.id === gid)?.data.name ?? null;
    const ledgers = t.store.list(id, 'ledger') as unknown as {
      data: { name: string; groupId: string | null; openingBalance: number; gstin?: string };
    }[];
    const items = t.store.list(id, 'stockItem') as unknown as {
      data: { name: string; groupId: string | null; unitId: string };
    }[];
    const stockGroups = t.store.list(id, 'stockGroup') as unknown as { id: string; data: { name: string } }[];
    const units = t.store.list(id, 'unit') as unknown as { id: string; data: { symbol: string } }[];
    const vouchers = t.store.list(id, 'voucher') as unknown as {
      data: { date: string; ledgerEntries: { amount: number }[] };
    }[];
    const ledger = (n: string) => ledgers.find((l) => l.data.name === n);
    const vest = items.find((i) => i.data.name === 'Cotton Vest');
    return {
      groups: groups.length,
      retail: nameOf(groups.find((g) => g.data.name === 'Retail Debtors')?.data.parentId ?? null),
      factory: nameOf(groups.find((g) => g.data.name === 'Factory Expenses')?.data.parentId ?? null),
      ledgerNames: ledgers.map((l) => l.data.name).sort(),
      lakshmiGroup: nameOf(ledger('Lakshmi Stores')?.data.groupId ?? null),
      lakshmiGstin: ledger('Lakshmi Stores')?.data.gstin,
      axisOpening: ledger('Axis Bank')?.data.openingBalance,
      capitalOpening: ledger('Capital A/c')?.data.openingBalance,
      vestGroup: stockGroups.find((g) => g.id === vest?.data.groupId)?.data.name,
      vestUnit: units.find((u) => u.id === vest?.data.unitId)?.data.symbol,
      vouchers: vouchers.length,
      unbalanced: vouchers.filter(
        (v) => Math.abs(v.data.ledgerEntries.reduce((s, e) => s + e.amount, 0)) > 0.001,
      ).length,
      dates: vouchers.map((v) => v.data.date).sort(),
    };
  });
  expect(books.groups).toBe(30); // 28 predefined + Retail Debtors + Factory Expenses
  expect(books.retail).toBe('Sundry Debtors');
  expect(books.factory).toBe('Indirect Expenses');
  for (const name of [
    'Axis Bank',
    'Capital A/c',
    'Cash',
    'Electricity Charges',
    'Electricity Payable',
    'Input CGST',
    'Kumar Yarns',
    'Lakshmi Stores',
    'Output SGST',
    'Purchase @ 5%',
    'Sales @ 5%',
  ]) {
    expect(books.ledgerNames).toContain(name);
  }
  expect(books.lakshmiGroup).toBe('Retail Debtors');
  expect(books.lakshmiGstin).toBe('33AAKFL4321Q1Z8');
  expect(books.axisOpening).toBe(200000); // Tally -200000.00 = Dr
  expect(books.capitalOpening).toBe(-215000); // Cr
  expect(books.vestGroup).toBe('Hosiery');
  expect(books.vestUnit).toBe('Pcs');
  expect(books.vouchers).toBe(6);
  expect(books.unbalanced).toBe(0);
  expect(books.dates[0]).toBe('2026-04-10');

  // The imported books report correctly: Trial Balance agrees.
  await press(page, 'Alt+F2');
  await expect(page.getByTestId('t-period-from')).toBeVisible();
  await page.getByTestId('t-period-from').fill('1-4-2026');
  await page.getByTestId('t-period-to').fill('31-3-2027');
  await press(page, 'Ctrl+A');
  await goTo(page, 'Trial Balance');
  await expectScreen(page, 'report.trial-balance');
  const dr = await page.getByTestId('t-trial-balance-total-cdr').textContent();
  expect(dr).toBe(await page.getByTestId('t-trial-balance-total-ccr').textContent());
  // Groups show their debit and credit ledgers separately (Current Liabilities: 500 Dr input GST,
  // 11,700 Cr), as TallyPrime does: 18,200 + 2,05,500 + 500 + 2,500 + 10,000 = 2,36,700.
  expect(parseAmt(dr)).toBe(236700);
});

/* ===================================================================== CSV */

test('CSV ledger import creates new ledgers, alters existing ones and skips bad rows', async ({ page }) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  await openMenu(page, 'Alt+O', 'm');
  await expectScreen(page, 'data.import');
  await expectTitle(page, 'Import Masters');
  await expect(page.getByTestId('t-import-format')).toBeFocused();
  await typeText(page, 'ledgers');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-import-file')).toBeFocused();
  const csv = [
    'Name,Under,Opening Balance,Dr/Cr,State,GSTIN,Maintain Bill-wise,Credit Period (Days)',
    'Navya Fashions,Sundry Debtors,12500,Dr,Karnataka,29AAACN1234F1Z2,Yes,45',
    'Courier Charges,Indirect Expenses,,,,,No,',
    'Rent,Indirect Expenses,,,,,,',
    'Ghost Ledger,No Such Group,100,Dr,,,,',
  ].join('\r\n');
  const chooser = page.waitForEvent('filechooser');
  await press(page, 'Enter');
  await (await chooser).setFiles({ name: 'ledgers.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  const counts = page.getByTestId('t-import-counts');
  await expect(counts).toContainText('Created');
  await expect(counts).toContainText('Altered');
  await expect(counts).toContainText('Skipped');
  await expect(page.getByTestId('t-import-warnings')).toContainText('group "No Such Group" not found');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('2 created, 1 altered, 1 skipped');

  const result = await withTally(
    page,
    (t, id) => {
      const groups = t.store.list(id, 'group') as unknown as { id: string; data: { name: string } }[];
      const ledgers = t.store.list(id, 'ledger') as unknown as {
        data: {
          name: string;
          groupId: string;
          openingBalance: number;
          gstin?: string;
          creditPeriodDays?: number;
          billWise: boolean;
        };
      }[];
      const find = (n: string) => ledgers.find((l) => l.data.name === n)?.data;
      const g = (gid?: string) => groups.find((x) => x.id === gid)?.data.name;
      const navya = find('Navya Fashions');
      return {
        navya: navya && {
          group: g(navya.groupId),
          opening: navya.openingBalance,
          gstin: navya.gstin,
          days: navya.creditPeriodDays,
          billWise: navya.billWise,
        },
        courier: g(find('Courier Charges')?.groupId),
        rent: g(find('Rent')?.groupId),
        ghost: Boolean(find('Ghost Ledger')),
      };
    },
    companyId,
  );
  expect(result.navya).toEqual({
    group: 'Sundry Debtors',
    opening: 12500,
    gstin: '29AAACN1234F1Z2',
    days: 45,
    billWise: true,
  });
  expect(result.courier).toBe('Indirect Expenses');
  expect(result.rent).toBe('Indirect Expenses');
  expect(result.ghost).toBe(false);

  // The new ledger is in the masters: Alter → Ledger → type its name → alteration form.
  await expectScreen(page, 'gateway');
  await press(page, 'a');
  await expectScreen(page, 'masters.alter');
  await press(page, 'l');
  await expectScreen(page, 'master.pick');
  await typeText(page, 'navya');
  await expect(page.getByTestId('t-list')).toContainText('Navya Fashions');
  await press(page, 'Enter');
  await expectScreen(page, 'ledger.alter');
});

/* ================================================================== export */

test('Export Masters and Transactions download Tally XML, CSV and JSON files', async ({ page }) => {
  await openTally(page);
  const { vouchers } = await seedSample(page);

  // Alt+E → Masters: Tally XML (default format).
  await openMenu(page, 'Alt+E', 'm');
  await expectScreen(page, 'data.export');
  await expectTitle(page, 'Export Masters');
  let download = page.waitForEvent('download');
  await press(page, 'Ctrl+A');
  let file = await download;
  expect(file.suggestedFilename()).toMatch(/Masters\.xml$/);
  const xmlBytes = readFileSync((await file.path())!);
  const xml =
    xmlBytes[0] === 0xff && xmlBytes[1] === 0xfe
      ? xmlBytes.subarray(2).toString('utf16le')
      : xmlBytes.toString('utf8');
  expect(xml).toContain('<ENVELOPE>');
  expect(xml).toContain('<LEDGER NAME="HDFC Bank A/c"');
  expect(xml).toContain('<STOCKITEM');
  expect(xml).not.toContain('<VOUCHER ');

  // Same screen, CSV — Ledgers.
  const format = page.getByTestId('t-export-format');
  await format.focus();
  await typeText(page, 'csv');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-export')).toContainText('-Ledgers-');
  download = page.waitForEvent('download');
  await press(page, 'Ctrl+A');
  file = await download;
  expect(file.suggestedFilename()).toMatch(/^Sample-Garments-Pvt-Ltd-Ledgers-\d{4}-\d{2}-\d{2}\.csv$/);
  const ledgersCsv = readFileSync((await file.path())!, 'utf8').replace(/^﻿/, '');
  const ledgerLines = ledgersCsv.trim().split(/\r?\n/);
  expect(ledgerLines[0]).toMatch(/^Name,Under,Opening Balance,Dr\/Cr/);
  expect(ledgersCsv).toContain('HDFC Bank A/c,Bank Accounts');
  expect(ledgerLines.length).toBeGreaterThan(40);
  await backToGateway(page);

  // Alt+E → Transactions: JSON (all vouchers of the period) and CSV.
  await openMenu(page, 'Alt+E', 't');
  await expectScreen(page, 'data.export');
  await expectTitle(page, 'Export Transactions');
  await page.getByTestId('t-export-format').focus();
  await typeText(page, 'json');
  await press(page, 'Enter');
  download = page.waitForEvent('download');
  await press(page, 'Ctrl+A');
  file = await download;
  expect(file.suggestedFilename()).toMatch(/\.json$/);
  const json = JSON.parse(readFileSync((await file.path())!, 'utf8')) as {
    scope: string;
    companies: { records: { kind: string }[] }[];
  };
  expect(json.scope).toBe('transactions');
  expect(json.companies[0]!.records.filter((r) => r.kind === 'voucher').length).toBe(vouchers);

  await page.getByTestId('t-export-format').focus();
  await typeText(page, 'csv');
  await press(page, 'Enter');
  download = page.waitForEvent('download');
  await press(page, 'Ctrl+A');
  file = await download;
  expect(file.suggestedFilename()).toMatch(
    /^Sample-Garments-Pvt-Ltd-Transactions-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.csv$/,
  );
  const txCsv = readFileSync((await file.path())!, 'utf8').replace(/^﻿/, '');
  expect(txCsv.split(/\r?\n/)[0]).toContain('Date');
  expect(txCsv).toContain('Sales');
  expect(txCsv.trim().split(/\r?\n/).length).toBeGreaterThan(vouchers);
});

/* ============================================================ banking / BRS */

test('Bank Reconciliation: a typed bank date moves "Balance as per Bank"; Ctrl+A saves it', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  await press(page, 'n');
  await expectScreen(page, 'utility.banking');
  await press(page, 'r');
  await expect(page.getByTestId('t-list')).toContainText('List of Bank Accounts');
  await typeText(page, 'hdfc');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-brs')).toBeVisible();
  await expectTitle(page, 'Bank Reconciliation');
  const table = page.getByTestId('t-brs-table');
  await expect(table).toContainText('Ledger: HDFC Bank A/c');
  const bankRow = table.locator('.t-vt-foot-row.is-total');
  const booksRow = table.locator('.t-vt-foot-row.is-bold');
  await expect(bankRow).toContainText('Balance as per Bank');
  const bankBefore = await bankRow.innerText();
  const booksBefore = await booksRow.innerText();
  const unreconciled = await table.locator('.t-vt-row').count();
  expect(unreconciled).toBeGreaterThan(0);

  // Bank date earlier than the voucher date is refused.
  const input = page.getByTestId('t-brs-bankdate');
  await expect(input).toBeFocused();
  await input.fill('1-1-2020');
  await press(page, 'Enter');
  await expect(message(page)).toContainText('cannot be earlier than the voucher date');
  await expect(input).toBeFocused();

  // The voucher's own date is accepted → the line is marked changed, "as per Bank" moves.
  const firstDate = await table.locator('.t-vt-row.is-active > div').first().innerText();
  await input.fill(firstDate);
  await press(page, 'Enter');
  await expect(table.locator('.t-vt-row.is-changed')).toHaveCount(1);
  await expect.poll(() => bankRow.innerText()).not.toBe(bankBefore);
  const bankAfter = await bankRow.innerText();
  expect(await booksRow.innerText()).toBe(booksBefore); // books are not affected

  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('Bank dates saved for 1 entry');
  // Saved: the line is reconciled now (gone from the list) and the bank balance stays moved.
  await expect(table.locator('.t-vt-row')).toHaveCount(unreconciled - 1);
  await expect.poll(() => bankRow.innerText()).toBe(bankAfter);
  const saved = await withTally(
    page,
    (t, id) =>
      (
        t.store.list(id, 'voucher') as unknown as { data: { ledgerEntries: { bankDate?: string }[] } }[]
      ).filter((v) => v.data.ledgerEntries.some((e) => e.bankDate)).length,
    companyId,
  );
  expect(saved).toBeGreaterThanOrEqual(1);

  // F12 → show reconciled entries: the reconciled line is back with its bank date.
  await press(page, 'F12');
  await expect(page.locator('.t-dialog')).toBeVisible();
  await press(page, 'y');
  await press(page, 'Ctrl+A');
  await expect.poll(() => table.locator('.t-vt-row').count()).toBeGreaterThan(unreconciled - 1);

  // Esc with nothing pending goes straight back to Banking.
  await press(page, 'Esc');
  await expectScreen(page, 'utility.banking');
});

/* ======================================================================= F11 */

test('F11 features: Cost Centres appear in List of Masters, Inventory off hides inventory masters', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  const masters = page.getByTestId('t-masters-create');

  await press(page, 'c');
  await expectScreen(page, 'masters.create');
  await expect(masters).toContainText('Stock Item');
  await expect(masters).not.toContainText('Cost Centre');
  await press(page, 'Esc');

  await press(page, 'F11');
  await expectScreen(page, 'features');
  await expectTitle(page, 'Company Features');
  await page.getByTestId('t-feature-costCentres').focus();
  await press(page, 'y');
  await press(page, 'Ctrl+A');
  await expectScreen(page, 'gateway');
  await expect(message(page)).toContainText('Company features saved');

  await press(page, 'c');
  await expect(masters).toContainText('Cost Category');
  await expect(masters).toContainText('Cost Centre');
  await press(page, 'n'); // Cost Ce(n)tre hot key
  await expectScreen(page, 'costCentre.create');
  await backToGateway(page);

  // Inventory off: dependent features switch off and inventory masters disappear.
  await press(page, 'F11');
  await page.getByTestId('t-feature-inventory').focus();
  await press(page, 'n');
  await expect(page.getByTestId('t-feature-integrateInventory')).toHaveValue(/No/);
  await press(page, 'Ctrl+A');
  await expectScreen(page, 'gateway');
  await press(page, 'c');
  await expect(masters).toContainText('Ledger');
  await expect(masters).not.toContainText('Stock Item');
  await expect(masters).not.toContainText('Godown');
  await expect(masters).not.toContainText('Inventory Masters');
  await press(page, 'Esc');

  const features = await withTally(page, (t, id) => t.store.get(id)!.data.features, companyId);
  expect(features).toMatchObject({
    costCentres: true,
    inventory: false,
    integrateInventory: false,
    multipleGodowns: false,
  });
});

/* ======================================================================= F12 */

test('F12 configure: Dr/Cr instead of By/To in Journal; single entry off makes Payment double entry', async ({
  page,
}) => {
  await openTally(page);
  await seedSample(page);

  // Defaults: Journal shows By/To, Payment is single entry.
  await press(page, 'v');
  await expectScreen(page, 'voucher.entry');
  await press(page, 'F7');
  await expect(page.getByTestId('t-vch-type')).toContainText('Journal');
  await expect(page.getByTestId('t-vch-side-0')).toHaveValue('By');
  await press(page, 'F5');
  await expect(page.getByTestId('t-vch-type')).toContainText('Payment');
  await expect(page.getByTestId('t-vch')).toHaveAttribute('data-mode', 'single-entry');
  await backToGateway(page);

  await press(page, 'F12');
  await expectScreen(page, 'configure');
  await expectTitle(page, 'Configuration');
  await page.getByTestId('t-config-useDrCr').focus();
  await press(page, 'y');
  await page.getByTestId('t-config-singleEntryMode').focus();
  await press(page, 'n');
  await press(page, 'Ctrl+A');
  await expectScreen(page, 'gateway');
  await expect(message(page)).toContainText('Configuration saved');

  await press(page, 'v');
  await press(page, 'F7');
  await expect(page.getByTestId('t-vch-type')).toContainText('Journal');
  await expect(page.getByTestId('t-vch-side-0')).toHaveValue('Dr');
  await press(page, 'F5');
  await expect(page.getByTestId('t-vch-type')).toContainText('Payment');
  await expect(page.getByTestId('t-vch')).toHaveAttribute('data-mode', 'double-entry');
  await expect(page.getByTestId('t-vch')).toContainText('Debit');
  await expect(page.getByTestId('t-vch')).toContainText('Credit');
  await expect(page.getByTestId('t-vch-side-0')).toHaveValue('Dr');
});

/* ====================================================================== Help */

test('Help → Keyboard Shortcuts filters as you type (keyboard and mouse)', async ({ page }) => {
  await openTally(page);
  await openMenu(page, 'F1', 'k');
  await expectScreen(page, 'help.shortcuts');
  const list = page.getByTestId('t-shortcuts');
  const all = await list.locator('.t-shortcuts-row').count();
  expect(all).toBeGreaterThan(60);

  await typeText(page, 'debit note');
  await expect(page.getByTestId('t-shortcuts-find')).toHaveValue('debit note');
  await expect(list.locator('.t-shortcuts-row')).toHaveCount(1);
  await expect(list).toContainText('Alt+F5');
  await press(page, 'Esc'); // clears the filter first
  await expect(page.getByTestId('t-shortcuts-find')).toHaveValue('');
  await expect(list.locator('.t-shortcuts-row')).toHaveCount(all);

  await typeText(page, 'ctrl+e');
  await expect(list).toContainText('Export the current report');
  await expect(list).not.toContainText('Stock Journal');
  await page.getByTestId('t-shortcuts-find').fill('zzzz no such key');
  await expect(list).toContainText('No shortcut matches');
  await press(page, 'Esc');
  await press(page, 'Esc');
  await expectScreen(page, 'gateway');

  // Ctrl+F1 opens it directly; the mouse works through the Help menu as well.
  await press(page, 'Ctrl+F1');
  await expectScreen(page, 'help.shortcuts');
  await press(page, 'Esc');
  await expectScreen(page, 'gateway');
  await page.locator('.t-topmenu-item', { hasText: 'Help' }).click();
  await expect(page.getByTestId('t-dropdown')).toBeVisible();
  await page.getByTestId('t-dropdown').getByRole('menuitem', { name: /About/ }).click();
  await expectScreen(page, 'help.about');
  await expect(page.getByTestId('t-about')).toContainText('Local (this browser)');
});

/* ================================================================= top menus */

test('Top menus Alt+K/Y/Z/O/E/M/P and F1 open the right drop-downs and their items work', async ({
  page,
}) => {
  // Record share / print calls instead of opening system dialogs.
  await page.addInitScript(() => {
    const w = window as unknown as { __shared: string[]; __printed: number };
    w.__shared = [];
    w.__printed = 0;
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (d: { files?: File[] }) => {
        w.__shared.push(d.files?.[0]?.name ?? '');
      },
    });
    window.print = () => {
      w.__printed++;
    };
  });
  await openTally(page);
  await seedSample(page);
  const dropdown = page.getByTestId('t-dropdown');
  // textContent: the hot-key letter is drawn in capitals by CSS ("SHut").
  const items = async () =>
    (await dropdown.locator('[role="menuitem"] .t-menu-label').allTextContents()).map((t) => t.trim());

  const expected: [string, string, string[]][] = [
    ['Alt+K', 'Company', ['Create', 'Alter', 'Select', 'Shut', 'Change Company', 'Features', 'Configure']],
    [
      'Alt+Y',
      'Data',
      [
        'Backup',
        'Restore',
        'Repair',
        'Synchronisation Status',
        'All Exceptions',
        'Open Tally File (XML)',
        'Export in Tally Format (XML)',
      ],
    ],
    ['Alt+Z', 'Exchange', ['Data Synchronisation', 'Send (Save to cloud)', 'Receive (Get latest)']],
    [
      'Alt+O',
      'Import',
      ['Open Tally File (XML)', 'Masters', 'Transactions', 'Bank Statement', 'Restore Backup'],
    ],
    ['Alt+E', 'Export', ['Current', 'Others', 'Masters', 'Transactions', 'Tally Format (XML)', 'Backup']],
    ['Alt+M', 'Share', ['E-mail Current', 'WhatsApp Current']],
    ['Alt+P', 'Print', ['Current', 'Multi Voucher']],
    ['F1', 'Help', ['Keyboard Shortcuts', 'Troubleshooting (Repair)', 'Settings', 'About']],
  ];
  for (const [combo, title, labels] of expected) {
    await press(page, combo);
    await expect(dropdown, combo).toBeVisible();
    await expect(dropdown.locator('.t-menu-title > span').first()).toHaveText(title);
    expect(await items(), combo).toEqual(labels);
    // The same key (or Esc) closes it again.
    await press(page, combo === 'F1' ? 'Esc' : combo);
    await expect(dropdown, combo).toHaveCount(0);
  }
  // Receive is greyed out in local mode.
  await openMenu(page, 'Alt+Z');
  await expect(dropdown.getByRole('menuitem', { name: /Receive/ })).toHaveAttribute('aria-disabled', 'true');
  await press(page, 'Esc');

  // Every item opens its screen (hot key letter), Esc comes back.
  const screens: [string, string, string, string?][] = [
    ['Alt+K', 'a', 'company.alter'],
    ['Alt+K', 's', 'company.select'],
    ['Alt+K', 'g', 'company.select'],
    ['Alt+K', 'f', 'features', 'Company Features'],
    ['Alt+K', 'o', 'configure', 'Configuration'],
    ['Alt+Y', 'b', 'data.backup', 'Backup'],
    ['Alt+Y', 'r', 'data.restore', 'Restore'],
    ['Alt+Y', 'p', 'data.repair', 'Repair'],
    ['Alt+Y', 's', 'data.sync', 'Data Synchronisation'],
    ['Alt+Y', 'x', 'report.exceptions'],
    ['Alt+Y', 'o', 'data.import', 'Open Tally File (XML)'],
    ['Alt+Y', 'e', 'data.export', 'Export in Tally Format (XML)'],
    ['Alt+Z', 'd', 'data.sync', 'Data Synchronisation'],
    ['Alt+O', 'o', 'data.import', 'Open Tally File (XML)'],
    ['Alt+O', 'm', 'data.import', 'Import Masters'],
    ['Alt+O', 't', 'data.import', 'Import Transactions'],
    ['Alt+O', 'b', 'data.import', 'Import Bank Statement'],
    ['Alt+O', 'r', 'data.restore', 'Restore'],
    ['Alt+E', 'm', 'data.export', 'Export Masters'],
    ['Alt+E', 't', 'data.export', 'Export Transactions'],
    ['Alt+E', 'x', 'data.export', 'Export in Tally Format (XML)'],
    ['Alt+E', 'b', 'data.backup', 'Backup'],
    ['F1', 'k', 'help.shortcuts', 'Keyboard Shortcuts'],
    ['F1', 'r', 'data.repair', 'Repair'],
    ['F1', 's', 'configure', 'Configuration'],
    ['F1', 'b', 'help.about', 'About'],
  ];
  for (const [combo, key, screen, heading] of screens) {
    await openMenu(page, combo, key);
    await expect(topScreen(page), `${combo} ${key}`).toHaveAttribute('data-screen', screen);
    if (heading) await expectTitle(page, heading);
    await backToGateway(page);
  }

  // Menu hot keys work even while a form field has the focus (F12 Configuration).
  await press(page, 'F12');
  await expectScreen(page, 'configure');
  await expect(page.locator('[data-screen="configure"] input:focus')).toHaveCount(1);
  await openMenu(page, 'Alt+Y', 's');
  await expectScreen(page, 'data.sync');
  await backToGateway(page);

  // Alt+Z → Send: saves (local mode).
  await openMenu(page, 'Alt+Z', 's');
  await expect(message(page)).toContainText('Saved on this computer');

  // "Current" items act on the report on screen: export, e-mail, WhatsApp, print.
  await goTo(page, 'Trial Balance');
  await expectScreen(page, 'report.trial-balance');
  await openMenu(page, 'Alt+E', 'c');
  await expect(page.getByTestId('t-export-dialog-format')).toBeFocused();
  await press(page, 'Esc');
  if (await confirmBox(page).isVisible()) await press(page, 'y');
  await expect(page.getByTestId('t-export-dialog-format')).toHaveCount(0);
  await expectScreen(page, 'report.trial-balance');

  await openMenu(page, 'Alt+M', 'e');
  await expect(message(page)).toContainText('Shared');
  await openMenu(page, 'Alt+M', 'w');
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __shared: string[] }).__shared))
    .toEqual([
      // A PDF of the report is shared (TallyPrime e-mails / WhatsApps the PDF).
      expect.stringMatching(/^Trial-Balance.*\.pdf$/),
      expect.stringMatching(/^Trial-Balance.*\.pdf$/),
    ]);

  await openMenu(page, 'Alt+P', 'c');
  // TallyPrime's Print screen opens first; P prints (S would save a PDF).
  await expect(page.getByTestId('t-print-dialog')).toBeVisible();
  await press(page, 'p');
  // The report is printed from a hidden frame holding a clean copy of it…
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.querySelector<HTMLIFrameElement>('iframe[aria-hidden="true"]')?.contentDocument?.body
            .innerText ?? '',
      ),
    )
    .toContain('Trial Balance');
  await expectScreen(page, 'report.trial-balance');
  // …and the keyboard stays with the app afterwards (the frame must not keep the focus).
  await expect
    .poll(() => page.evaluate(() => document.hasFocus() && document.activeElement?.tagName !== 'IFRAME'))
    .toBe(true);
  await press(page, 'Alt+F1');
  await expect
    .poll(() => page.locator('[data-screen="report.trial-balance"] .t-fin-row').count())
    .toBeGreaterThan(15);
  await press(page, 'Alt+F1');

  // On a screen with nothing to share: a message, no dialog.
  await backToGateway(page);
  await openMenu(page, 'Alt+M', 'e');
  await expect(message(page)).toContainText('nothing to share');
  await openMenu(page, 'Alt+P', 'c');
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __printed: number }).__printed))
    .toBe(1);

  // Mouse: click the menu, then an item; a click outside closes a drop-down.
  await page.locator('.t-topmenu-item', { hasText: 'Data' }).click();
  await expect(dropdown).toBeVisible();
  await page.locator('.t-dropdown-backdrop').click({ position: { x: 700, y: 600 } });
  await expect(dropdown).toHaveCount(0);
  await expectScreen(page, 'gateway');
  await page.locator('.t-topmenu-item', { hasText: 'Import' }).click();
  await dropdown.getByRole('menuitem', { name: /Bank Statement/ }).click();
  await expectScreen(page, 'data.import');
  await expectTitle(page, 'Import Bank Statement');
});

/* ============================================================ save / sync */

test('Save in local mode shows "Saved on this computer" and clears the counter; Data Synchronisation renders', async ({
  page,
}) => {
  await openTally(page);
  await seedSample(page);
  const count = page.getByTestId('t-save-count');
  const dirty = await withTally(page, (t) => t.store.dirtyCount());
  expect(dirty).toBeGreaterThan(300);
  await expect(count).toHaveText(String(dirty));

  // Data Synchronisation lists every pending change.
  await openMenu(page, 'Alt+Y', 's');
  await expectScreen(page, 'data.sync');
  const sync = page.getByTestId('t-sync-page');
  await expect(sync).toContainText('Local — the books are kept in this browser only');
  await expect(sync).toContainText('Not applicable');
  await expect(page.getByTestId('t-sync-pending')).toHaveText(dirty.toLocaleString('en-IN'));
  await expect(page.getByTestId('t-sync-table')).toContainText('Not saved');
  await expect(page.getByTestId('t-sync-table')).toContainText(`${dirty.toLocaleString('en-IN')} item(s)`);
  // F7 (Get latest) explains there is no cloud.
  await press(page, 'F7');
  await expect(message(page)).toContainText('Cloud sync is not configured');

  // The Save slot (mouse).
  await page.getByTestId('t-save').click();
  await expect(message(page)).toContainText('Saved on this computer');
  await expect(count).toHaveCount(0);
  await expect(page.getByTestId('t-sync-pending')).toHaveText('0');
  await expect(page.getByTestId('t-sync-table')).toContainText('Everything is saved.');
  expect(await withTally(page, (t) => t.store.dirtyCount())).toBe(0);

  // One change → counter 1 → Ctrl+S clears it again.
  await press(page, 'F11');
  await expectScreen(page, 'features');
  await page.getByTestId('t-feature-budgets').focus();
  await press(page, 'y');
  await press(page, 'Ctrl+A');
  await expectScreen(page, 'data.sync');
  await expect(count).toHaveText('1');
  await expect(page.getByTestId('t-sync-pending')).toHaveText('1');
  await expect(page.getByTestId('t-sync-table')).toContainText(SAMPLE_COMPANY_NAME);
  await press(page, 'Ctrl+S');
  await expect(count).toHaveCount(0);
  await expect(page.getByTestId('t-sync-pending')).toHaveText('0');

  // Saved state survives a reload.
  await page.reload();
  await expect(page.getByTestId('t-gateway')).toBeVisible();
  await expect(page.locator('.t-gw-company.is-open')).toContainText(SAMPLE_COMPANY_NAME);
  await expect(count).toHaveCount(0);
});

/* ============================================== Day Book: right-bar keys */

test('Day Book: bottom-bar keys and the keys moved to the right bar (Alt+2, Alt+I, Ctrl+U) work', async ({
  page,
}) => {
  await openTally(page);
  await seedSample(page);
  await press(page, 'k');
  await expectScreen(page, 'report.daybook');
  // Whole year.
  const period = await withTally(page, (t) => t.app.period);
  const dmy = (iso: string) => iso.split('-').reverse().join('-');
  await press(page, 'Alt+F2');
  await expect(page.getByTestId('t-period-from')).toBeVisible();
  await page.getByTestId('t-period-from').fill(dmy(period.from));
  await page.getByTestId('t-period-to').fill(dmy(period.to));
  await press(page, 'Ctrl+A');
  const table = page.getByTestId('t-daybook-table');
  await expect.poll(() => table.locator('.t-report-row:not(.t-rb-probe)').count()).toBeGreaterThan(10);

  const status = page.getByTestId('t-status');
  for (const key of ['Ctrl+Q', 'Enter', 'Space', 'Alt+A', 'Alt+D', 'Alt+X', 'Ctrl+R']) {
    await expect(status.locator(`[data-key="${key}"]`), key).toBeVisible();
  }
  for (const key of ['Alt+2', 'Alt+I', 'Ctrl+U']) await expect(barButton(page, key), key).toBeVisible();
  await expect(barButton(page, 'Ctrl+U')).toBeDisabled();

  // Ctrl+R (bottom bar, mouse) hides the line; Ctrl+U (right bar, mouse) brings it back.
  const active = table.locator('.t-report-row.is-active');
  const first = await active.innerText();
  await status.locator('[data-key="Ctrl+R"]').click();
  await expect(active).not.toHaveText(first);
  await expect(barButton(page, 'Ctrl+U')).toBeEnabled();
  await barButton(page, 'Ctrl+U').click();
  await expect(barButton(page, 'Ctrl+U')).toBeDisabled();
  await expect(table).toContainText(first.split('\n')[1] ?? first.split('\n')[0]!);

  // Alt+2 (right bar) → duplicate of the voucher; Esc back to the Day Book.
  await barButton(page, 'Alt+2').click();
  await expectScreen(page, 'voucher.entry');
  await press(page, 'Esc');
  if (await confirmBox(page).isVisible()) await press(page, 'y');
  await expectScreen(page, 'report.daybook');

  // Alt+I (right bar) → insert a voucher before the current one.
  await barButton(page, 'Alt+I').click();
  await expectScreen(page, 'voucher.entry');
  await press(page, 'Esc');
  if (await confirmBox(page).isVisible()) await press(page, 'y');
  await expectScreen(page, 'report.daybook');

  // Keyboard too: Alt+2 and the bottom-bar Alt+A (Add Vch).
  await press(page, 'Alt+2');
  await expectScreen(page, 'voucher.entry');
  await press(page, 'Esc');
  if (await confirmBox(page).isVisible()) await press(page, 'y');
  await expectScreen(page, 'report.daybook');
  await status.locator('[data-key="Alt+A"]').click();
  await expectScreen(page, 'voucher.entry');
  await press(page, 'Esc');
  if (await confirmBox(page).isVisible()) await press(page, 'y');
  await expectScreen(page, 'report.daybook');
});
