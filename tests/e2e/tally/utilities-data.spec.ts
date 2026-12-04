/**
 * Utilities & Data: Banking / BRS, Backup → Restore, Import (CSV, Tally XML),
 * Export (Tally XML, Ctrl+E), Features (F11), Configure (F12), Help, Sync, Repair.
 *
 *   npx playwright test -c playwright.tally.config.ts tests/e2e/tally/utilities-data.spec.ts
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  expectScreen,
  expectTitle,
  listPopup,
  message,
  openTally,
  press,
  seedSample,
  withTally,
} from './support';

test.describe.configure({ mode: 'parallel' });

async function openMenu(page: Page, combo: string, item: string) {
  await press(page, combo);
  await expect(page.getByTestId('t-dropdown')).toBeVisible();
  await press(page, item);
}

const TALLY_XML = `<ENVELOPE>
 <HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>
 <BODY><IMPORTDATA>
  <REQUESTDESC><REPORTNAME>All Masters</REPORTNAME>
   <STATICVARIABLES><SVCURRENTCOMPANY>Sharma Garments</SVCURRENTCOMPANY></STATICVARIABLES>
  </REQUESTDESC>
  <REQUESTDATA>
   <TALLYMESSAGE xmlns:UDF="TallyUDF">
    <LEDGER NAME="Sharma Textiles" RESERVEDNAME="">
     <GUID>5d7c1c1e-1d8e-4c55-9a39-1f0b6b1d0001-00000011</GUID>
     <PARENT>Sundry Debtors</PARENT>
     <OPENINGBALANCE>-25000.00</OPENINGBALANCE>
    </LEDGER>
   </TALLYMESSAGE>
   <TALLYMESSAGE xmlns:UDF="TallyUDF">
    <VOUCHER VCHTYPE="Sales" ACTION="Create" OBJVIEW="Accounting Voucher View">
     <GUID>5d7c1c1e-1d8e-4c55-9a39-1f0b6b1d0001-00000021</GUID>
     <DATE>20260415</DATE><VOUCHERTYPENAME>Sales</VOUCHERTYPENAME><VOUCHERNUMBER>1</VOUCHERNUMBER>
     <PARTYLEDGERNAME>Sharma Textiles</PARTYLEDGERNAME>
     <ALLLEDGERENTRIES.LIST><LEDGERNAME>Sharma Textiles</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-11800.00</AMOUNT></ALLLEDGERENTRIES.LIST>
     <ALLLEDGERENTRIES.LIST><LEDGERNAME>Sales Account</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>11800.00</AMOUNT></ALLLEDGERENTRIES.LIST>
    </VOUCHER>
   </TALLYMESSAGE>
  </REQUESTDATA>
 </IMPORTDATA></BODY>
</ENVELOPE>`;

test('Banking → Bank Reconciliation: pick bank, set a bank date from the keyboard, save', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  await press(page, 'n'); // Gateway → Banking
  await expectScreen(page, 'utility.banking');
  await press(page, 'r'); // Bank Reconciliation
  await expectScreen(page, 'utility.brs');
  await expect(listPopup(page)).toContainText('List of Bank Accounts');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-brs')).toBeVisible();
  await expect(page.getByTestId('t-brs-table')).toContainText('Balance as per Company Books');
  await expect(page.getByTestId('t-brs-table')).toContainText('Balance as per Bank');
  const input = page.getByTestId('t-brs-bankdate');
  await expect(input).toBeFocused();
  // The first unreconciled line: type its own voucher date's day → accepted.
  const first = await page.locator('.t-vt-row.is-active > div').first().innerText();
  await input.fill(first);
  await press(page, 'Enter');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('Bank dates saved for 1 entry');
  const dirty = await withTally(page, (t) => t.store.dirtyCount());
  expect(dirty).toBeGreaterThan(0);
  // Esc goes back without asking (nothing pending).
  await press(page, 'Esc');
  await expectScreen(page, 'utility.banking');
  void companyId;
});

test('Ctrl+E exports the current report as CSV', async ({ page }) => {
  await openTally(page);
  await seedSample(page);
  await press(page, 'n');
  await press(page, 'c'); // Cheque Register
  await press(page, 'Enter'); // All Banks
  await expect(page.getByTestId('t-cheque-register')).toBeVisible();
  await press(page, 'Ctrl+E');
  const format = page.getByTestId('t-export-dialog-format');
  await expect(format).toBeFocused();
  await page.keyboard.type('csv');
  await press(page, 'Enter');
  const download = page.waitForEvent('download');
  await press(page, 'Ctrl+A');
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^Cheque-Register.*\.csv$/);
  const text = readFileSync((await file.path())!, 'utf8');
  expect(text).toContain('Instrument No.');
});

test('Backup downloads JSON and Restore brings it back as a new company', async ({ page }) => {
  await openTally(page);
  const { name } = await seedSample(page);
  await openMenu(page, 'Alt+Y', 'b');
  await expectScreen(page, 'data.backup');
  const download = page.waitForEvent('download');
  await press(page, 'Ctrl+A');
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^Sample-Garments-Pvt-Ltd-Backup-\d{4}-\d{2}-\d{2}\.json$/);
  const path = (await file.path())!;

  await openMenu(page, 'Alt+Y', 'r');
  await expectScreen(page, 'data.restore');
  await expect(page.getByTestId('t-restore-file')).toBeFocused();
  const chooser = page.waitForEvent('filechooser');
  await press(page, 'Enter');
  await (await chooser).setFiles(path);
  await expect(page.getByTestId('t-import-counts')).toContainText('Vouchers');
  // Same company exists → "Replace" is offered first; choose "New company".
  const mode = page.getByTestId('t-restore-mode');
  await mode.focus();
  await page.keyboard.type('new');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-restore-name')).toHaveValue(`${name} (Restored)`);
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-gateway')).toBeVisible();
  const companies = await withTally(page, (t) => t.store.companies().map((c) => c.data.name));
  expect(companies).toContain(`${name} (Restored)`);
});

test('Import ledgers from CSV (template) into the current company', async ({ page }) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  await openMenu(page, 'Alt+O', 'm');
  await expectScreen(page, 'data.import');
  await expect(page.getByTestId('t-import-format')).toBeFocused();
  await page.keyboard.type('ledgers');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-import-file')).toBeFocused();
  const templateDl = page.waitForEvent('download');
  await press(page, 'Alt+T');
  const template = readFileSync((await (await templateDl).path())!, 'utf8');
  const csv = template.replace('Sharma Textiles', 'Zeta Fabrics CSV');
  const chooser = page.waitForEvent('filechooser');
  await press(page, 'Enter');
  await (await chooser).setFiles({ name: 'ledgers.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.getByTestId('t-import-counts')).toContainText('Created');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('created');
  const found = await withTally(
    page,
    (t, id) => t.store.list(id, 'ledger').some((l) => l.data.name === 'Zeta Fabrics CSV'),
    companyId,
  );
  expect(found).toBe(true);
});

test('Open Tally File (XML) creates a company from a TallyPrime export', async ({ page }) => {
  await openTally(page);
  await openMenu(page, 'Alt+O', 'o');
  await expectScreen(page, 'data.import');
  await expectTitle(page, /Open Tally File/);
  const chooser = page.waitForEvent('filechooser');
  await press(page, 'Enter');
  await (
    await chooser
  ).setFiles({ name: 'Master.xml', mimeType: 'application/xml', buffer: Buffer.from(TALLY_XML) });
  await expect(page.getByTestId('t-import-counts')).toBeVisible();
  await expect(page.getByTestId('t-import-name')).toHaveValue('Sharma Garments');
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-gateway')).toBeVisible();
  await expect(page.locator('.t-gw-company.is-open')).toContainText('Sharma Garments');

  // …and export it back in Tally format.
  await openMenu(page, 'Alt+E', 'x');
  await expectScreen(page, 'data.export');
  const download = page.waitForEvent('download');
  await press(page, 'Ctrl+A');
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.xml$/);
  expect(readFileSync((await file.path())!, 'utf8')).toContain('Sharma Textiles');
});

test('F11 Features and F12 Configuration save the company', async ({ page }) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  await press(page, 'F11');
  await expectScreen(page, 'features');
  const costCentres = page.getByTestId('t-feature-costCentres');
  await costCentres.focus();
  await press(page, 'y');
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-gateway')).toBeVisible();
  await press(page, 'F12');
  await expectScreen(page, 'configure');
  const drcr = page.getByTestId('t-config-useDrCr');
  await drcr.focus();
  await press(page, 'y');
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-gateway')).toBeVisible();
  const saved = await withTally(
    page,
    (t, id) => {
      const c = t.store.get(id)!.data as { features: { costCentres: boolean }; config: { useDrCr: boolean } };
      return [c.features.costCentres, c.config.useDrCr];
    },
    companyId,
  );
  expect(saved).toEqual([true, true]);
});

test('Help shortcuts filter as you type; Sync and Repair explain local mode', async ({ page }) => {
  await openTally(page);
  await openMenu(page, 'F1', 'k');
  await expectScreen(page, 'help.shortcuts');
  await page.keyboard.type('credit note');
  await expect(page.getByTestId('t-shortcuts')).toContainText('Alt+F6');
  await expect(page.getByTestId('t-shortcuts')).not.toContainText('Stock Journal');
  await press(page, 'Esc'); // clears the filter
  await press(page, 'Esc'); // back
  await expect(page.getByTestId('t-gateway')).toBeVisible();

  await openMenu(page, 'Alt+Y', 's');
  await expectScreen(page, 'data.sync');
  await expect(page.getByTestId('t-sync-page')).toContainText('Local');
  await press(page, 'Esc');
  await openMenu(page, 'Alt+Y', 'p');
  await expectScreen(page, 'data.repair');
  await expect(page.getByTestId('t-repair')).toContainText('local mode');
});
