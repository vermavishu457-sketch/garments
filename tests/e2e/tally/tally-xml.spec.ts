/**
 * Tally XML end to end, through the UI: Open Tally File (Alt+O) → preview → import as a
 * new company → Gateway → Trial Balance / Balance Sheet / Day Book numbers → alter a
 * ledger, alter a voucher amount, add a sales invoice from the keyboard → Export in
 * Tally format (Alt+E) → the downloaded file is re-parsed here: edits present, untouched
 * elements byte-identical, encoding + BOM kept → re-imported in a fresh browser context
 * it gives the same Trial Balance. Also: merge-importing without duplicates (with and
 * without GUIDs) and clear errors for Tally binary data (.900 / .001) and non-Tally files.
 *
 *   TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts tally-xml --workers=2
 *
 * Fixtures (tests/fixtures/tally/):
 *   tallyprime-oct2026-utf16le.xml  a TallyPrime Day Book export with dependent masters:
 *                                   UTF-16LE + BOM, CRLF, one month of GST invoices,
 *                                   receipts/payments with bill-wise + bank allocations,
 *                                   a contra, a credit note, UDFs and empty .LIST tags.
 *   masters.xml / daybook.xml       UTF-8 masters and vouchers of another company.
 *   unicode-utf16le.xml             UTF-16LE with Devanagari / ₹ names.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Browser, type Download, type Page } from '@playwright/test';
import { decodeTallyBytes, parseTallyXml } from '../../../lib/tally/tallyxml';
import { expectScreen, expectTitle, message, openTally, press, typeText, withTally } from './support';

test.describe.configure({ mode: 'parallel', timeout: 240_000 });

const FIXTURES = join(process.cwd(), 'tests', 'fixtures', 'tally');
const REAL_FILE = 'tallyprime-oct2026-utf16le.xml';
const fixture = (name: string) => readFileSync(join(FIXTURES, name));

const parseAmt = (s: string | null) => Number((s ?? '').replace(/[^\d.-]/g, '') || 0);

/* ------------------------------------------------------------- helpers --- */

type FilePayload = { name: string; mimeType: string; buffer: Buffer };

/** Alt+O → Open Tally File → Enter on "File to import" → choose the file → preview shown. */
async function openTallyFile(page: Page, file: FilePayload): Promise<void> {
  // Listen first: Playwright turns on file-chooser interception asynchronously, and an
  // Enter that reaches the page before that opens an un-intercepted (lost) chooser.
  const chooser = page.waitForEvent('filechooser');
  await press(page, 'Alt+O');
  await expect(page.getByTestId('t-dropdown')).toBeVisible();
  await press(page, 'o');
  await expectScreen(page, 'data.import');
  await expectTitle(page, /Open Tally File/);
  await expect(page.getByTestId('t-import-file')).toBeFocused();
  // Let the screen finish mounting (key handlers register in effects) before Enter.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))));
  await press(page, 'Enter');
  await (await chooser).setFiles(file);
}

const xmlFile = (name: string, buffer: Buffer): FilePayload => ({
  name,
  mimeType: 'application/xml',
  buffer,
});

/**
 * Put the cursor in a field the way Enter would: fields select their text on the next
 * frame, so wait for that before typing (typing replaces the value, as in Tally).
 */
async function focusField(page: Page, testId: string): Promise<void> {
  const field = page.getByTestId(testId);
  await field.focus();
  await expect(field).toBeFocused();
  await page.waitForFunction((id) => {
    const el = document.activeElement as HTMLInputElement | null;
    return Boolean(
      el &&
      el.dataset.testid === id &&
      (!el.value || (el.selectionStart === 0 && el.selectionEnd === el.value.length)),
    );
  }, testId);
}

/** Press Esc until the Gateway is on top (each screen pops; nothing here is dirty). */
async function toGateway(page: Page): Promise<void> {
  for (let i = 0; i < 6; i++) {
    if (await page.getByTestId('t-gateway').isVisible()) return;
    await press(page, 'Esc');
    await page.waitForTimeout(80);
  }
  await expect(page.getByTestId('t-gateway')).toBeVisible();
}

async function goTo(page: Page, label: string): Promise<void> {
  await press(page, 'Alt+G');
  await expect(page.getByTestId('t-goto')).toBeVisible();
  await typeText(page, label);
  await press(page, 'Enter');
}

async function trialBalance(page: Page): Promise<{ dr: number; cr: number; rows: string[] }> {
  await goTo(page, 'Trial Balance');
  await expectScreen(page, 'report.trial-balance');
  const dr = parseAmt(await page.getByTestId('t-trial-balance-total-cdr').textContent());
  const cr = parseAmt(await page.getByTestId('t-trial-balance-total-ccr').textContent());
  // Alt+F1: ledger-wise detail, so every ledger's closing balance is compared.
  const rowsLoc = page.locator('[data-screen="report.trial-balance"] .t-fin-row');
  const before = await rowsLoc.count();
  await press(page, 'Alt+F1');
  await expect.poll(() => rowsLoc.count()).toBeGreaterThan(before);
  const rows = (await rowsLoc.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  await press(page, 'Alt+F1');
  return { dr, cr, rows };
}

/** Change Period (Alt+F2) from the keyboard. */
async function setPeriod(page: Page, from: string, to: string): Promise<void> {
  await press(page, 'Alt+F2');
  await expect(page.getByTestId('t-period-from')).toBeFocused();
  await typeText(page, from);
  await press(page, 'Enter');
  await expect(page.getByTestId('t-period-to')).toBeFocused();
  await typeText(page, to);
  await press(page, 'Enter');
  await expect(page.getByTestId('t-period-from')).toHaveCount(0);
}

/** Alt+E → Export in Tally format → Ctrl+A → the downloaded file. */
async function exportTallyXml(page: Page): Promise<{ download: Download; bytes: Buffer }> {
  await press(page, 'Alt+E');
  await expect(page.getByTestId('t-dropdown')).toBeVisible();
  await press(page, 'x');
  await expectScreen(page, 'data.export');
  const downloading = page.waitForEvent('download');
  await press(page, 'Ctrl+A');
  const download = await downloading;
  return { download, bytes: readFileSync((await download.path())!) };
}

async function companyNames(page: Page): Promise<string[]> {
  return withTally(page, (t) => t.store.companies().map((c) => c.data.name));
}

async function countOf(page: Page, kind: string): Promise<number> {
  return withTally(page, (t, k: string) => t.store.list(t.app.companyId!, k).length, kind);
}

/** Every <TALLYMESSAGE>…</TALLYMESSAGE> of a file, plus what comes before / after them. */
function split(xml: string): { head: string; messages: string[]; tail: string } {
  const messages = xml.match(/<TALLYMESSAGE[\s>][\s\S]*?<\/TALLYMESSAGE>/g) ?? [];
  const first = xml.indexOf('<TALLYMESSAGE');
  const last = xml.lastIndexOf('</TALLYMESSAGE>') + '</TALLYMESSAGE>'.length;
  return { head: xml.slice(0, first), messages, tail: xml.slice(last) };
}

/** Lines that differ between two elements with the same line count. */
function changedLines(before: string, after: string): string[] {
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);
  expect(b.length, 'same number of lines').toBe(a.length);
  const out: string[] = [];
  a.forEach((line, i) => {
    if (line !== b[i]) out.push(`${line.trim()} → ${b[i]!.trim()}`);
  });
  return out;
}

async function freshPage(browser: Browser): Promise<Page> {
  const use = test.info().project.use;
  const context = await browser.newContext({
    baseURL: use.baseURL,
    viewport: use.viewport ?? { width: 1440, height: 860 },
    locale: use.locale,
    timezoneId: use.timezoneId,
    acceptDownloads: true,
  });
  return context.newPage();
}

/* ---------------------------------------------------------------- tests --- */

test('TallyPrime export: open → reports → alter → new invoice → export same format → re-import gives the same Trial Balance', async ({
  page,
  browser,
}) => {
  const original = fixture(REAL_FILE);
  const originalText = decodeTallyBytes(new Uint8Array(original)).text;
  await openTally(page);

  /* ---- Open Tally File → preview → import as a new company ---- */
  await openTallyFile(page, xmlFile(REAL_FILE, original));
  const counts = page.getByTestId('t-import-counts');
  await expect(counts).toContainText(/Ledgers\s*22/);
  await expect(counts).toContainText(/Vouchers\s*21/);
  await expect(counts).toContainText(/Stock Items\s*2/);
  await expect(counts).toContainText(/Groups\s*1/);
  await expect(page.getByTestId('t-import')).toContainText('UTF-16LE');
  await expect(page.getByTestId('t-import-name')).toHaveValue('Vastra Apparels LLP');
  await expect(page.getByTestId('t-import-error')).toHaveCount(0);
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-gateway')).toBeVisible();
  await expect(page.locator('.t-gw-company.is-open')).toContainText('Vastra Apparels LLP');
  await expect(message(page)).toContainText('imported');

  /* ---- Reports show the right numbers (worked out by hand from the file) ---- */
  // Grand Total = every debit balance (+ Opening Stock 2,60,000) = every credit balance:
  // Dr: cash 2,150 + HDFC 4,81,925 + furniture 1,50,000 + debtors 1,79,372 + purchases 1,69,000
  //     + input GST 12,720 + expenses 1,20,850 + opening stock 2,60,000;
  // Cr: capital 9,00,000 + creditors 1,81,720 + output GST 21,214.12 + sales 2,73,082.50 + round off 0.38.
  const tb0 = await trialBalance(page);
  expect(tb0.dr).toBeCloseTo(1376017, 2);
  expect(tb0.cr).toBeCloseTo(1376017, 2);
  expect(tb0.rows.join('\n')).toContain('Opening Stock');
  await press(page, 'Esc');

  await goTo(page, 'Balance Sheet');
  await expectScreen(page, 'report.balance-sheet');
  // Liabilities: capital 9,00,000 + creditors & taxes 1,90,214.12 + profit 3,185.10;
  // assets: fixed 1,50,000 + current 6,63,447 + closing stock 2,79,952.22 (Avg. Cost).
  expect(parseAmt(await page.getByTestId('t-balance-sheet-total-left').textContent())).toBeCloseTo(
    1093399.22,
    2,
  );
  expect(parseAmt(await page.getByTestId('t-balance-sheet-total-right').textContent())).toBeCloseTo(
    1093399.22,
    2,
  );
  await press(page, 'Esc');

  await goTo(page, 'Day Book');
  await expectScreen(page, 'report.daybook');
  await setPeriod(page, '1-10-2026', '31-10-2026');
  const dayBook = page.getByTestId('t-daybook-table');
  await expect(dayBook.locator('.t-report-row[data-row]')).toHaveCount(21);
  await expect(dayBook).toContainText('17,202.00'); // Sales 5 after Round Off
  await expect(dayBook).toContainText('53,760.00'); // inter-state (IGST) Sales 3
  await expect(dayBook).toContainText('6,160.00'); // Credit Note 1

  /* ---- Alter one voucher amount: Payment No. 1 (Shop Rent) 45,000 → 48,000 ---- */
  for (let i = 0; i < 3; i++) await press(page, 'Down');
  await expect(dayBook.locator('.t-report-row.is-active')).toContainText('Shop Rent');
  await press(page, 'Enter');
  await expectScreen(page, 'voucher.entry');
  await expect(page.getByTestId('t-title')).toContainText('Alteration');
  await focusField(page, 't-vch-amount-lines-0');
  await typeText(page, '48000');
  await press(page, 'Enter'); // → To/By of line 2
  await press(page, 'Enter'); // → ledger (HDFC Bank A/c)
  await press(page, 'Enter'); // → its amount
  await expect(page.getByTestId('t-vch-amount-lines-1')).toBeFocused();
  await typeText(page, '48000');
  await press(page, 'Enter'); // → Bank Allocations
  await expect(page.getByTestId('t-bank-type')).toBeFocused();
  await press(page, 'Ctrl+A'); // accept the bank allocation → narration
  await expect(page.getByTestId('t-vch-narration')).toBeFocused();
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('Payment No. 1 altered');
  await expectScreen(page, 'report.daybook');
  await toGateway(page);

  /* ---- Alter a ledger: Deccan Fashions' pincode (kept in LEDMAILINGDETAILS.LIST) ---- */
  await press(page, 'a');
  await expectScreen(page, 'masters.alter');
  await press(page, 'l');
  await expectScreen(page, 'master.pick');
  await typeText(page, 'Deccan');
  await press(page, 'Enter');
  await expectScreen(page, 'ledger.alter');
  const pincode = page.locator('[data-screen="ledger.alter"] [data-testid="t-ledger-pincode"]');
  await expect(pincode).toHaveValue('411002');
  await pincode.focus();
  await pincode.fill('411030');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('altered');
  await toGateway(page);

  /* ---- New sales invoice, keyboard only ---- */
  await press(page, 'v');
  await expectScreen(page, 'voucher.entry');
  await press(page, 'F8');
  await expect(page.getByTestId('t-vch-type')).toContainText('Sales');
  await expect(page.getByTestId('t-vch-party')).toBeFocused();
  await typeText(page, 'Kapoor');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-vch-item-ledger')).toBeFocused();
  await typeText(page, 'Sales @ 5');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-vch-item-0')).toBeFocused();
  await typeText(page, 'Formal');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-vch-qty-0')).toBeFocused();
  await typeText(page, '10');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-vch-rate-0')).toBeFocused();
  await typeText(page, '650');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-vch-item-amount-0')).toHaveValue('6,500.00');
  await press(page, 'Enter'); // amount → next item
  await press(page, 'Enter'); // End of List → GST rows are added
  await expect(page.getByTestId('t-vch-ledger-inv-0')).toHaveValue('Output CGST');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-vch-amount-inv-0')).toHaveValue('162.50');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-vch-ledger-inv-1')).toHaveValue('Output SGST');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-vch-amount-inv-1')).toHaveValue('162.50');
  await press(page, 'Enter');
  await press(page, 'Enter'); // End of List → Bill-wise Details (New Ref)
  await expect(page.getByTestId('t-bill-type-0')).toBeFocused();
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-vch-narration')).toBeFocused();
  await typeText(page, 'Diwali top-up order');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('Sales No. 9 saved');
  await toGateway(page);

  /* ---- Trial Balance after the edits: +6,825 (invoice); the rent change nets to 0 ---- */
  const tb1 = await trialBalance(page);
  expect(tb1.dr).toBeCloseTo(1382842, 2);
  expect(tb1.cr).toBeCloseTo(1382842, 2);
  await toGateway(page);

  /* ---- Export → Tally XML (same format) ---- */
  const { download, bytes } = await exportTallyXml(page);
  expect(download.suggestedFilename()).toBe(REAL_FILE);
  // UTF-16 LE with its byte-order mark, like the file that came in.
  expect([...bytes.subarray(0, 2)]).toEqual([0xff, 0xfe]);
  const decoded = decodeTallyBytes(new Uint8Array(bytes));
  expect(decoded.encoding).toBe('utf-16le');
  expect(decoded.bom).toBe(true);
  const text = decoded.text;
  expect(text.includes('\r\n')).toBe(true);

  const before = split(originalText);
  const after = split(text);
  expect(after.head).toBe(before.head);
  expect(after.tail).toBe(before.tail);
  expect(after.messages).toHaveLength(before.messages.length + 1);

  const isDeccan = (m: string) => m.includes('<LEDGER NAME="Deccan Fashions"');
  const isRent = (m: string) => m.includes('<VOUCHER ') && m.includes('<LEDGERNAME>Shop Rent</LEDGERNAME>');
  let untouched = 0;
  for (let i = 0; i < before.messages.length; i++) {
    const was = before.messages[i]!;
    const now = after.messages[i < before.messages.length - 1 ? i : i + 1]!; // the new voucher sits before COMPANY
    if (isDeccan(was)) {
      expect(changedLines(was, now)).toEqual([
        '<LEDGER NAME="Deccan Fashions" RESERVEDNAME=""> → <LEDGER NAME="Deccan Fashions" RESERVEDNAME="" ACTION="Alter">',
        '<PINCODE>411002</PINCODE> → <PINCODE>411030</PINCODE>',
      ]);
    } else if (isRent(was)) {
      const changes = changedLines(was, now);
      expect(changes[0]).toMatch(/^<VOUCHER .*ACTION="Create".* → <VOUCHER .*ACTION="Alter"/);
      expect(changes.slice(1)).toEqual([
        '<AMOUNT>-45000.00</AMOUNT> → <AMOUNT>-48000.00</AMOUNT>',
        '<AMOUNT>45000.00</AMOUNT> → <AMOUNT>48000.00</AMOUNT>',
        '<AMOUNT>45000.00</AMOUNT> → <AMOUNT>48000.00</AMOUNT>',
      ]);
      // Same Tally identity, so TallyPrime alters it instead of creating a second one.
      expect(now).toContain(was.match(/<GUID>[^<]+<\/GUID>/)![0]);
    } else {
      expect(now, `element ${i} must be written back unchanged`).toBe(was);
      untouched++;
    }
  }
  expect(untouched).toBe(before.messages.length - 2);

  const added = after.messages[before.messages.length - 1]!;
  expect(added).toMatch(/<VOUCHER [^>]*VCHTYPE="Sales"[^>]*ACTION="Create"/);
  expect(added).toContain('<PARTYLEDGERNAME>Kapoor Retail</PARTYLEDGERNAME>');
  expect(added).toContain('<VOUCHERNUMBER>9</VOUCHERNUMBER>');
  expect(added).toContain('<STOCKITEMNAME>Formal Shirt - White</STOCKITEMNAME>');
  expect(added).toContain('<AMOUNT>-6825.00</AMOUNT>');
  expect(added).toContain('<NARRATION>Diwali top-up order</NARRATION>');
  expect(after.messages[after.messages.length - 1]).toContain(
    '<REMOTECMPNAME>Vastra Apparels LLP</REMOTECMPNAME>',
  );

  // Re-parsed as a new company: the edits are in the data.
  const reparsed = parseTallyXml(text, {
    books: null,
    fileName: REAL_FILE,
    encoding: decoded.encoding,
    bom: decoded.bom,
  });
  expect(reparsed.counts.voucher).toBe(22);
  expect(reparsed.counts.ledger).toBe(22);
  expect(reparsed.warnings).toEqual([]);
  type R = { kind: string; data: Record<string, unknown> };
  const recs = reparsed.records as unknown as R[];
  const ledgerId = (name: string) => recs.find((r) => r.kind === 'ledger' && r.data.name === name)!;
  expect(ledgerId('Deccan Fashions').data.pincode).toBe('411030');
  const rentId = (ledgerId('Shop Rent') as unknown as { id: string }).id;
  const rent = recs.find(
    (r) =>
      r.kind === 'voucher' &&
      (r.data.ledgerEntries as { ledgerId: string; amount: number }[]).some((e) => e.ledgerId === rentId),
  )!;
  expect(
    (rent.data.ledgerEntries as { ledgerId: string; amount: number }[]).find((e) => e.ledgerId === rentId)!
      .amount,
  ).toBe(48000);

  /* ---- Re-import the downloaded file in a fresh browser context: same Trial Balance ---- */
  const page2 = await freshPage(browser);
  try {
    await openTally(page2);
    await openTallyFile(page2, xmlFile(download.suggestedFilename(), bytes));
    await expect(page2.getByTestId('t-import-counts')).toContainText(/Vouchers\s*22/);
    await expect(page2.getByTestId('t-import')).toContainText('UTF-16LE');
    await press(page2, 'Ctrl+A');
    await expect(page2.locator('.t-gw-company.is-open')).toContainText('Vastra Apparels LLP');
    const tb2 = await trialBalance(page2);
    expect(tb2.dr).toBeCloseTo(tb1.dr, 2);
    expect(tb2.cr).toBeCloseTo(tb1.cr, 2);
    expect(tb2.rows).toEqual(tb1.rows);

    // …and exporting it again without edits gives the same file back, byte for byte.
    await toGateway(page2);
    const again = await exportTallyXml(page2);
    expect(again.bytes.equals(bytes)).toBe(true);
  } finally {
    await page2.context().close();
  }
});

test('merge-import into an existing company adds nothing twice (with and without GUIDs)', async ({
  page,
}) => {
  await openTally(page);
  // masters.xml → new company.
  await openTallyFile(page, xmlFile('masters.xml', fixture('masters.xml')));
  await expect(page.getByTestId('t-import-counts')).toContainText(/Ledgers\s*13/);
  await expect(page.getByTestId('t-import-name')).toHaveValue('Shree Garments Pvt Ltd');
  await press(page, 'Ctrl+A');
  await expect(page.locator('.t-gw-company.is-open')).toContainText('Shree Garments Pvt Ltd');
  const ledgers = await countOf(page, 'ledger');
  const items = await countOf(page, 'stockItem');
  expect(await countOf(page, 'voucher')).toBe(0);

  const mergeFile = async (file: FilePayload, expectVouchers: number) => {
    await openTallyFile(page, file);
    await expect(page.getByTestId('t-import-counts')).toContainText(/Vouchers\s*7/);
    // Same company as the one that is open → "Merge into current company" is preselected.
    await expect(page.getByTestId('t-import-mode')).toHaveValue(/Merge into current company/);
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Merged into "Shree Garments Pvt Ltd"');
    await expect(page.getByTestId('t-gateway')).toBeVisible();
    expect(await countOf(page, 'voucher')).toBe(expectVouchers);
    expect(await countOf(page, 'ledger')).toBe(ledgers);
    expect(await countOf(page, 'stockItem')).toBe(items);
    expect(await companyNames(page)).toEqual(['Shree Garments Pvt Ltd']);
  };

  const daybook = fixture('daybook.xml');
  await mergeFile(xmlFile('daybook.xml', daybook), 7);
  await mergeFile(xmlFile('daybook.xml', daybook), 7);

  // The same vouchers without GUID / REMOTEID / VCHKEY (e.g. hand-made or third-party files):
  // matched by type + number + date + party + amount instead of being added again.
  const noIds = Buffer.from(
    daybook
      .toString('utf8')
      .replace(/\s*<GUID>[^<]*<\/GUID>/g, '')
      .replace(/ (REMOTEID|VCHKEY)="[^"]*"/g, ''),
    'utf8',
  );
  expect(noIds.toString('utf8')).not.toContain('<GUID>');
  await mergeFile(xmlFile('daybook-no-guid.xml', noIds), 7);
  await mergeFile(xmlFile('daybook-no-guid.xml', noIds), 7);

  // A company that came from a GUID-less file: merging that file again changes nothing either.
  await openTallyFile(page, xmlFile('daybook-no-guid.xml', noIds));
  await expect(page.getByTestId('t-import-counts')).toContainText(/Vouchers\s*7/);
  const mode = page.getByTestId('t-import-mode');
  await focusField(page, 't-import-mode');
  await typeText(page, 'new');
  await press(page, 'Enter');
  await expect(mode).toHaveValue('New company');
  const name = page.getByTestId('t-import-name');
  await name.fill('No GUID Garments');
  await press(page, 'Ctrl+A');
  await expect(page.locator('.t-gw-company.is-open')).toContainText('No GUID Garments');
  expect(await countOf(page, 'voucher')).toBe(7);
  const ledgersB = await countOf(page, 'ledger');
  await openTallyFile(page, xmlFile('daybook-no-guid.xml', noIds));
  await expect(page.getByTestId('t-import-counts')).toContainText(/Vouchers\s*7/);
  // The file names another company, so "New company" comes first; choose Merge.
  await focusField(page, 't-import-mode');
  await typeText(page, 'merge');
  await press(page, 'Enter');
  await expect(mode).toHaveValue('Merge into current company — No GUID Garments');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('Merged into "No GUID Garments"');
  expect(await countOf(page, 'voucher')).toBe(7);
  expect(await countOf(page, 'ledger')).toBe(ledgersB);
});

test('Tally binary data / backup files and non-Tally files get a clear error and import nothing', async ({
  page,
}) => {
  await openTally(page);
  const binary = Buffer.from([
    0x00, 0x09, 0x01, 0x00, 0xff, 0x7f, 0x13, 0x00, 0x00, 0x42, 0x00, 0x00, 0x8a, 0x00, 0x00, 0x00,
  ]);
  const error = page.getByTestId('t-import-error');

  for (const name of ['Company.900', 'TallyBackup.001']) {
    await openTallyFile(page, { name, mimeType: 'application/octet-stream', buffer: binary });
    await expect(error).toContainText('proprietary binary format');
    await expect(error).toContainText('XML (Data Interchange)');
    await expect(page.getByTestId('t-import-counts')).toHaveCount(0);
    await press(page, 'Ctrl+A'); // nothing to import → stays here with a message
    await expectScreen(page, 'data.import');
    await toGateway(page);
  }

  // Binary bytes named .xml.
  await openTallyFile(page, xmlFile('export.xml', binary));
  await expect(error).toContainText('This is not an XML file');
  await toGateway(page);

  // Well-formed XML that is not a Tally export.
  await openTallyFile(
    page,
    xmlFile(
      'feed.xml',
      Buffer.from('<?xml version="1.0"?>\n<rss><channel><title>News</title></channel></rss>\n'),
    ),
  );
  await expect(error).toContainText('No Tally masters or vouchers were found');
  await expect(page.getByTestId('t-import-counts')).toHaveCount(0);
  await toGateway(page);

  expect(await companyNames(page)).toEqual([]);
});

test('UTF-16 file with Unicode names opens and exports back byte-for-byte', async ({ page }) => {
  await openTally(page);
  const bytes = fixture('unicode-utf16le.xml');
  await openTallyFile(page, xmlFile('unicode-utf16le.xml', bytes));
  await expect(page.getByTestId('t-import-name')).toHaveValue('श्री वस्त्र भंडार');
  await expect(page.getByTestId('t-import')).toContainText('UTF-16LE');
  await press(page, 'Ctrl+A');
  await expect(page.locator('.t-gw-company.is-open')).toContainText('श्री वस्त्र भंडार');
  const { download, bytes: out } = await exportTallyXml(page);
  expect(download.suggestedFilename()).toBe('unicode-utf16le.xml');
  expect(out.equals(bytes)).toBe(true);
});

test('a deleted voucher is exported as ACTION="Delete" (honoured on merge) and the period limits the vouchers', async ({
  page,
}) => {
  await openTally(page);
  await openTallyFile(page, xmlFile(REAL_FILE, fixture(REAL_FILE)));
  await expect(page.getByTestId('t-import-counts')).toContainText(/Vouchers\s*21/);
  await press(page, 'Ctrl+A');
  await expect(page.locator('.t-gw-company.is-open')).toContainText('Vastra Apparels LLP');

  // Day Book → the Contra of 10-Oct → Alt+D → Yes.
  await goTo(page, 'Day Book');
  await expectScreen(page, 'report.daybook');
  await setPeriod(page, '1-10-2026', '31-10-2026');
  const dayBook = page.getByTestId('t-daybook-table');
  for (let i = 0; i < 8; i++) await press(page, 'Down');
  await expect(dayBook.locator('.t-report-row.is-active')).toContainText('Contra');
  await press(page, 'Alt+D');
  await expect(page.locator('.t-confirm')).toContainText(/Delete/);
  await press(page, 'y');
  await expect(dayBook.locator('.t-report-row[data-row]')).toHaveCount(20);
  await toGateway(page);

  // Period 1-Oct to 15-Oct (Alt+F2 on the Gateway), export Transactions of the current period.
  await setPeriod(page, '1-10-2026', '15-10-2026');
  await press(page, 'Alt+E');
  await expect(page.getByTestId('t-dropdown')).toBeVisible();
  await press(page, 'x');
  await expectScreen(page, 'data.export');
  const scope = page.getByTestId('t-export-scope');
  await focusField(page, 't-export-scope');
  await typeText(page, 'Transactions');
  await press(page, 'Enter');
  await expect(scope).toHaveValue('Transactions');
  const period = page.getByTestId('t-export-period');
  await focusField(page, 't-export-period');
  await typeText(page, 'Current');
  await press(page, 'Enter');
  await expect(period).toHaveValue(/Current period: 1-Oct-26 to 15-Oct-26/);
  const downloading = page.waitForEvent('download');
  await press(page, 'Ctrl+A');
  const download = await downloading;
  const bytes = readFileSync((await download.path())!);
  expect([...bytes.subarray(0, 2)]).toEqual([0xff, 0xfe]);
  const text = decodeTallyBytes(new Uint8Array(bytes)).text;
  const vouchers = text.match(/<VOUCHER [\s\S]*?<\/VOUCHER>/g) ?? [];
  const deletes = vouchers.filter((v) => /ACTION="Delete"/.test(v));
  expect(deletes).toHaveLength(1);
  expect(deletes[0]).toMatch(/VCHTYPE="Contra"/);
  expect(deletes[0]).toContain('<DATE>20261010</DATE>');
  expect(deletes[0]).toMatch(/<GUID>8f3c2a10-[^<]+<\/GUID>/);
  expect(deletes[0]).not.toContain('<ALLLEDGERENTRIES.LIST>');
  // Vouchers dated 1-Oct … 15-Oct only (11 left after the delete), no masters.
  const kept = vouchers.filter((v) => !/ACTION="Delete"/.test(v));
  expect(kept).toHaveLength(11);
  for (const v of kept) expect(Number(v.match(/<DATE>(\d{8})<\/DATE>/)![1])).toBeLessThanOrEqual(20261015);
  expect(text).not.toContain('<LEDGER NAME=');
  expect(text).toContain('<REPORTNAME>Vouchers</REPORTNAME>');

  // A second copy of the books, from the original file; merging the exported file deletes the Contra there.
  await openTallyFile(page, xmlFile(REAL_FILE, fixture(REAL_FILE)));
  await expect(page.getByTestId('t-import-counts')).toContainText(/Vouchers\s*21/);
  const mode = page.getByTestId('t-import-mode');
  await focusField(page, 't-import-mode');
  await typeText(page, 'new');
  await press(page, 'Enter');
  await page.getByTestId('t-import-name').fill('Vastra Copy');
  await press(page, 'Ctrl+A');
  await expect(page.locator('.t-gw-company.is-open')).toContainText('Vastra Copy');
  expect(await countOf(page, 'voucher')).toBe(21);
  await openTallyFile(page, xmlFile(download.suggestedFilename(), bytes));
  await expect(page.getByTestId('t-import-counts')).toContainText(/Vouchers\s*11/);
  await focusField(page, 't-import-mode');
  await typeText(page, 'merge');
  await press(page, 'Enter');
  await expect(mode).toHaveValue('Merge into current company — Vastra Copy');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('Merged into "Vastra Copy"');
  expect(await countOf(page, 'voucher')).toBe(20);
  const contraLeft = await withTally(page, (t) =>
    t.store.list(t.app.companyId!, 'voucher').some((v) => (v.data as { date: string }).date === '2026-10-10'),
  );
  expect(contraLeft).toBe(false);
});
