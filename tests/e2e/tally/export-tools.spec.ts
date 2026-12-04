/**
 * export-tools: Ctrl+E Export (Excel .xlsx / PDF … downloaded and parsed here),
 * Ctrl+P Print screen (Save as PDF), Alt+E → Others (multi-report workbook / PDF /
 * zip), voucher and multi-voucher PDFs, Backup .zip and the automatic daily
 * backups (Alt+Y → Restore → F6).
 *
 *   TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts export-tools --output=test-results/tally-export-tools
 */
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { expect, test, type Download, type Page } from '@playwright/test';
import { decodePDFRawStream, PDFDocument, PDFRawStream } from 'pdf-lib';
import {
  confirmBox,
  expectScreen,
  message,
  openTally,
  press,
  seedSample,
  typeText,
  withTally,
} from './support';

test.describe.configure({ mode: 'parallel' });

const dec = new TextDecoder();

/* --------------------------------------------------------------- helpers */

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

async function goTo(page: Page, label: string, screenId: string): Promise<void> {
  await press(page, 'Alt+G');
  await expect(page.getByTestId('t-goto')).toBeVisible();
  await typeText(page, label);
  await press(page, 'Enter');
  await expect(page.getByTestId('t-goto')).toHaveCount(0);
  await expectScreen(page, screenId);
}

async function openMenu(page: Page, combo: string, item: string): Promise<void> {
  await press(page, combo);
  await expect(page.getByTestId('t-dropdown')).toBeVisible();
  await press(page, item);
}

async function bytesOf(d: Download): Promise<Uint8Array> {
  return new Uint8Array(readFileSync((await d.path())!));
}

/** Files of a zip (read with Node's zlib, independent of the app's own reader). */
function unzip(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Map<string, string>();
  let p = 0;
  while (p + 30 <= bytes.length && view.getUint32(p, true) === 0x04034b50) {
    const method = view.getUint16(p + 8, true);
    const csize = view.getUint32(p + 18, true);
    const nlen = view.getUint16(p + 26, true);
    const xlen = view.getUint16(p + 28, true);
    const name = dec.decode(bytes.subarray(p + 30, p + 30 + nlen));
    const start = p + 30 + nlen + xlen;
    const body = bytes.subarray(start, start + csize);
    out.set(name, dec.decode(method === 8 ? inflateRawSync(body) : body));
    p = start + csize;
  }
  return out;
}

/** Strings of an .xlsx (shared strings) and its worksheet XML parts. */
function readXlsx(bytes: Uint8Array): { sheets: string[]; strings: string[]; names: string[] } {
  expect(dec.decode(bytes.subarray(0, 2))).toBe('PK');
  const files = unzip(bytes);
  expect(files.has('[Content_Types].xml')).toBe(true);
  const sst = files.get('xl/sharedStrings.xml') ?? '';
  const strings = [...sst.matchAll(/<t(?: [^>]*)?>([^<]*)<\/t>/g)].map((m) =>
    m[1]!
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"'),
  );
  const sheets = [...files.keys()]
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
    .map((k) => files.get(k)!);
  const names = [...(files.get('xl/workbook.xml') ?? '').matchAll(/<sheet name="([^"]+)"/g)].map((m) =>
    m[1]!.replace(/&amp;/g, '&'),
  );
  return { sheets, strings, names };
}

/** Page count and text runs of a PDF written by the app. */
async function readPdf(bytes: Uint8Array): Promise<{ pages: number; text: string }> {
  expect(dec.decode(bytes.subarray(0, 5))).toBe('%PDF-');
  const doc = await PDFDocument.load(bytes);
  const runs: string[] = [];
  for (const page of doc.getPages()) {
    const contents = page.node.Contents();
    const refs = contents && 'asArray' in contents ? contents.asArray() : contents ? [contents] : [];
    for (const ref of refs) {
      const obj = doc.context.lookup(ref);
      if (!(obj instanceof PDFRawStream)) continue;
      const raw = dec.decode(decodePDFRawStream(obj).decode());
      for (const m of raw.matchAll(/<([0-9A-Fa-f]*)> Tj/g)) {
        let s = '';
        for (let i = 0; i < m[1]!.length; i += 2)
          s += String.fromCharCode(parseInt(m[1]!.slice(i, i + 2), 16));
        runs.push(s);
      }
    }
  }
  return { pages: doc.getPageCount(), text: runs.join('\n') };
}

/** Ctrl+E on the current report → choose a format by typing → Ctrl+A → the download. */
async function exportAs(page: Page, format: 'excel' | 'pdf' | 'csv' | 'xml'): Promise<Download> {
  await press(page, 'Ctrl+E');
  const field = page.getByTestId('t-export-dialog-format');
  await expect(field).toBeFocused();
  await typeText(page, format);
  await press(page, 'Enter');
  const download = page.waitForEvent('download');
  await press(page, 'Ctrl+A');
  const file = await download;
  await expect(page.locator('.t-dialog-backdrop')).toHaveCount(0);
  return file;
}

/* ----------------------------------------------------------------- tests */

test('Ctrl+E: Trial Balance, Balance Sheet, Day Book and GSTR-1 as real .xlsx and PDF files', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await openTally(page);
  const { name } = await seedSample(page);

  // Trial Balance → Excel (the default format).
  await goTo(page, 'Trial Balance', 'report.trial-balance');
  await press(page, 'Ctrl+E');
  await expect(page.getByTestId('t-export-dialog-format')).toBeFocused();
  await expect(page.getByTestId('t-export-dialog-format')).toHaveValue('Excel (Spreadsheet)');
  await expect(page.getByTestId('t-export-dialog-file')).toHaveText(
    /^Trial-Balance-\d{4}-\d{2}-\d{2}\.xlsx$/,
  );
  const download = page.waitForEvent('download');
  await press(page, 'Ctrl+A');
  let file = await download;
  expect(file.suggestedFilename()).toMatch(/^Trial-Balance-.*\.xlsx$/);
  let x = readXlsx(await bytesOf(file));
  expect(x.names).toEqual(['Trial Balance']);
  expect(x.strings).toEqual(expect.arrayContaining([name, 'Trial Balance', 'Particulars', 'Grand Total']));
  // Amounts are numeric cells (no t="s") with the Indian number format style.
  expect(x.sheets[0]).toMatch(/<c r="[B-Z]\d+" s="(6|7|8|9)"><v>-?\d+(\.\d+)?<\/v><\/c>/);
  expect(x.sheets[0]).toContain('state="frozen"');

  // …and as PDF.
  file = await exportAs(page, 'pdf');
  expect(file.suggestedFilename()).toMatch(/^Trial-Balance-.*\.pdf$/);
  let pdf = await readPdf(await bytesOf(file));
  expect(pdf.pages).toBeGreaterThanOrEqual(1);
  expect(pdf.text).toContain('Trial Balance');
  expect(pdf.text).toContain(name);
  expect(pdf.text).toContain(`Page 1 of ${pdf.pages}`);
  await expectScreen(page, 'report.trial-balance');

  // Balance Sheet.
  await press(page, 'Esc');
  await goTo(page, 'Balance Sheet', 'report.balance-sheet');
  x = readXlsx(await bytesOf(await exportAs(page, 'excel')));
  expect(x.strings).toEqual(expect.arrayContaining(['Balance Sheet']));
  pdf = await readPdf(await bytesOf(await exportAs(page, 'pdf')));
  expect(pdf.text).toContain('Balance Sheet');

  // Day Book for the whole year (many lines, several PDF pages, captions on each).
  await press(page, 'Esc');
  const period = await withTally(page, (t) => t.app.period);
  await page.evaluate(
    (p) =>
      (window as unknown as { __tally: { nav: { push(s: string, x: unknown): void } } }).__tally.nav.push(
        'report.daybook',
        p,
      ),
    period,
  );
  await expectScreen(page, 'report.daybook');
  file = await exportAs(page, 'excel');
  expect(file.suggestedFilename()).toMatch(/^Day-Book-.*\.xlsx$/);
  x = readXlsx(await bytesOf(file));
  expect((x.sheets[0]!.match(/<row /g) ?? []).length).toBeGreaterThan(50);
  pdf = await readPdf(await bytesOf(await exportAs(page, 'pdf')));
  expect(pdf.pages).toBeGreaterThan(1);
  expect(pdf.text.split('\n').filter((t) => t === 'Vch Type').length).toBe(pdf.pages);

  // GSTR-1.
  await press(page, 'Esc');
  await goTo(page, 'GSTR-1', 'report.gstr1');
  x = readXlsx(await bytesOf(await exportAs(page, 'excel')));
  expect(x.strings.join(' ')).toMatch(/GSTR-1/);
  pdf = await readPdf(await bytesOf(await exportAs(page, 'pdf')));
  expect(pdf.text).toMatch(/GSTR-1/);

  // XML (Data Interchange).
  file = await exportAs(page, 'xml');
  expect(file.suggestedFilename()).toMatch(/\.xml$/);
  expect(readFileSync((await file.path())!, 'utf8')).toMatch(/<ENVELOPE>[\s\S]*<REPORTNAME>/);
  expect(errors).toEqual([]);
});

test('Ctrl+P: the Print screen prints (P) or saves a PDF directly (S); Esc closes', async ({ page }) => {
  const errors = trackErrors(page);
  await openTally(page);
  await seedSample(page);
  await goTo(page, 'Trial Balance', 'report.trial-balance');
  await press(page, 'Ctrl+P');
  const box = page.getByTestId('t-print-dialog');
  await expect(box).toBeVisible();
  await expect(box).toContainText('Trial Balance');
  await expect(page.getByTestId('t-print-dialog-pdf')).toContainText('Save as PDF');
  const download = page.waitForEvent('download');
  await press(page, 's');
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^Trial-Balance-.*\.pdf$/);
  expect((await readPdf(await bytesOf(file))).text).toContain('Trial Balance');
  await expect(box).toHaveCount(0);
  // Esc closes the Print screen; ✕ with the mouse too.
  await press(page, 'Ctrl+P');
  await expect(box).toBeVisible();
  await press(page, 'Esc');
  await expect(box).toHaveCount(0);
  await press(page, 'Ctrl+P');
  await page.locator('.t-dialog [data-testid="t-close-x"]').click();
  await expect(box).toHaveCount(0);
  await expectScreen(page, 'report.trial-balance');
  expect(errors).toEqual([]);
});

test('Alt+E → Others: several reports → one workbook (a sheet each), a combined PDF, a zip', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await openTally(page);
  await seedSample(page);
  await openMenu(page, 'Alt+E', 'o');
  await expectScreen(page, 'export.others');
  await expect(page.getByTestId('t-export-others-bs')).toBeFocused();
  // Balance Sheet, P&L and Trial Balance are ticked; add Day Book (Down x3 → Day Book) and Stock Summary.
  for (let i = 0; i < 3; i++) await press(page, 'Enter');
  await expect(page.getByTestId('t-export-others-daybook')).toBeFocused();
  await typeText(page, 'y');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-export-others-ledgers')).toBeFocused();
  await typeText(page, 'y');
  await press(page, 'Enter');
  // Ledger list: pick "Cash", then End of List.
  await expect(page.getByTestId('t-export-others-ledger-0')).toBeFocused();
  await typeText(page, 'Cash');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-export-others-ledger-1')).toBeFocused();
  await press(page, 'Enter'); // End of List
  await expect(page.getByTestId('t-export-others-stock')).toBeFocused();
  await typeText(page, 'y');
  let download = page.waitForEvent('download');
  await press(page, 'Ctrl+A');
  let file = await download;
  expect(file.suggestedFilename()).toMatch(/^Reports-.*\.xlsx$/);
  const x = readXlsx(await bytesOf(file));
  expect(x.names).toEqual([
    'Balance Sheet',
    'Profit & Loss A-c',
    'Trial Balance',
    'Day Book',
    expect.stringMatching(/Ledger|Cash/),
    'Stock Summary',
  ]);
  expect(x.sheets.length).toBe(6);

  // Again as one combined PDF.
  await openMenu(page, 'Alt+E', 'o');
  await expectScreen(page, 'export.others');
  await page.getByTestId('t-export-others-output').focus();
  await typeText(page, 'PDF');
  await press(page, 'Enter');
  download = page.waitForEvent('download');
  await press(page, 'Ctrl+A');
  file = await download;
  const pdf = await readPdf(await bytesOf(file));
  expect(file.suggestedFilename()).toMatch(/\.pdf$/);
  expect(pdf.pages).toBeGreaterThanOrEqual(3);
  for (const t of ['Balance Sheet', 'Profit & Loss A/c', 'Trial Balance']) expect(pdf.text).toContain(t);

  // And as a zip of separate CSV files.
  await openMenu(page, 'Alt+E', 'o');
  await page.getByTestId('t-export-others-output').focus();
  await typeText(page, 'ZIP');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-export-others-each')).toBeFocused();
  await typeText(page, 'CSV');
  await press(page, 'Enter');
  download = page.waitForEvent('download');
  await press(page, 'Ctrl+A');
  file = await download;
  expect(file.suggestedFilename()).toMatch(/\.zip$/);
  const files = unzip(await bytesOf(file));
  expect([...files.keys()]).toEqual(['Balance-Sheet.csv', 'Profit-&-Loss-A-c.csv', 'Trial-Balance.csv']);
  expect(files.get('Trial-Balance.csv')).toContain('Grand Total');
  expect(errors).toEqual([]);
});

test('Invoice PDF from the print preview (S), Ctrl+E on a voucher, Alt+P → Multi Voucher', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await openTally(page);
  const { companyId } = await seedSample(page);
  const sales = await withTally(
    page,
    (t, id) => {
      const types = new Map(t.store.list(id, 'voucherType').map((v) => [v.id, v.data.base as string]));
      const list = t.store
        .list(id, 'voucher')
        .filter((v) => types.get(v.data.voucherTypeId as string) === 'Sales');
      return { id: list[0]!.id, count: list.length, number: list[0]!.data.number as string };
    },
    companyId,
  );
  await page.evaluate(
    (id) =>
      (window as unknown as { __tally: { nav: { push(s: string, x: unknown): void } } }).__tally.nav.push(
        'voucher.entry',
        {
          voucherId: id,
        },
      ),
    sales.id,
  );
  await expectScreen(page, 'voucher.entry');
  await press(page, 'Ctrl+P');
  await expect(page.getByTestId('t-print-preview')).toBeVisible();
  await expect(page.getByTestId('t-print-save-pdf')).toBeVisible();
  let download = page.waitForEvent('download');
  await press(page, 's');
  let file = await download;
  expect(file.suggestedFilename()).toMatch(/\.pdf$/);
  const pdf = await readPdf(await bytesOf(file));
  expect(pdf.pages).toBe(1);
  for (const s of [
    'Tax Invoice',
    'Amount Chargeable (in words)',
    'Authorised Signatory',
    'HSN/SAC',
    sales.number,
  ])
    expect(pdf.text).toContain(s);
  await press(page, 'Esc');
  await expect(page.getByTestId('t-print-preview')).toHaveCount(0);

  // Ctrl+E on the voucher itself: its PDF.
  download = page.waitForEvent('download');
  await press(page, 'Ctrl+E');
  file = await download;
  expect(file.suggestedFilename()).toMatch(new RegExp(`^Sales-${sales.number}-.*\\.pdf$`));
  expect((await readPdf(await bytesOf(file))).text).toContain('Tax Invoice');
  await expectScreen(page, 'voucher.entry');

  // Alt+P → Multi Voucher: every Sales voucher of the year in one PDF.
  await page.evaluate(() => (window as unknown as { __tally: { nav: { home(): void } } }).__tally.nav.home());
  await openMenu(page, 'Alt+P', 'm');
  await expectScreen(page, 'export.multi-voucher');
  await expect(page.getByTestId('t-multi-voucher-type')).toBeFocused();
  await expect(page.getByTestId('t-multi-voucher-type')).toHaveValue('Sales');
  await expect(page.getByTestId('t-multi-voucher-count')).toHaveText(sales.count.toLocaleString('en-IN'));
  download = page.waitForEvent('download');
  await press(page, 'Ctrl+A');
  file = await download;
  expect(file.suggestedFilename()).toMatch(/^Sales-.*\.pdf$/);
  const all = await readPdf(await bytesOf(file));
  expect(all.pages).toBeGreaterThanOrEqual(sales.count);
  expect(all.text.split('\n').filter((t) => t === 'Tax Invoice').length).toBe(sales.count);
  expect(errors).toEqual([]);
});

test('Backup as .zip restores; the first Save of a day takes an automatic backup that restores', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await openTally(page);
  const { companyId, name } = await seedSample(page);

  // Alt+Y → Backup → Format: Compressed (.zip).
  await openMenu(page, 'Alt+Y', 'b');
  await expectScreen(page, 'data.backup');
  await press(page, 'Enter'); // Back up: current company
  await expect(page.getByTestId('t-backup-format')).toBeFocused();
  await typeText(page, 'zip');
  await press(page, 'Enter');
  const download = page.waitForEvent('download');
  await press(page, 'Ctrl+A');
  const zipFile = await download;
  expect(zipFile.suggestedFilename()).toMatch(/-Backup-\d{4}-\d{2}-\d{2}\.zip$/);
  const inside = unzip(await bytesOf(zipFile));
  expect([...inside.keys()][0]).toMatch(/\.json$/);
  expect(JSON.parse([...inside.values()][0]!).format).toBe('tally-books-backup');

  // Restore accepts the .zip.
  await openMenu(page, 'Alt+Y', 'r');
  await expectScreen(page, 'data.restore');
  const chooser = page.waitForEvent('filechooser');
  await press(page, 'Enter');
  await (await chooser).setFiles((await zipFile.path())!);
  await expect(page.getByTestId('t-import-counts')).toContainText('Vouchers');
  await press(page, 'Esc');
  if (await confirmBox(page).isVisible()) await press(page, 'y');

  // Ctrl+S: the first Save of the day snapshots the company.
  await page.evaluate(() => (window as unknown as { __tally: { nav: { home(): void } } }).__tally.nav.home());
  const vouchers = await withTally(page, (t, id) => t.store.list(id, 'voucher').length, companyId);
  await press(page, 'Ctrl+S');
  await expect(message(page)).toContainText('Saved');
  await openMenu(page, 'Alt+Y', 'r');
  await press(page, 'F6');
  await expectScreen(page, 'data.auto-backups');
  const table = page.getByTestId('t-auto-backups-table');
  await expect(table).toContainText(name);
  await expect(table.locator('[data-row-index]')).toHaveCount(1);

  // Lose some vouchers, then restore the snapshot over the company.
  await withTally(
    page,
    (t, id) => {
      for (const v of t.store.list(id, 'voucher').slice(0, 5)) t.store.remove(v.id);
    },
    companyId,
  );
  expect(await withTally(page, (t, id) => t.store.list(id, 'voucher').length, companyId)).toBe(vouchers - 5);
  await press(page, 'Enter');
  await expect(page.getByTestId('t-autobackup-mode')).toBeFocused();
  await press(page, 'Ctrl+A');
  await expect(confirmBox(page)).toBeVisible();
  await press(page, 'y');
  await expect(page.getByTestId('t-gateway')).toBeVisible();
  await expect
    .poll(() => withTally(page, (t, id) => t.store.list(id, 'voucher').length, companyId))
    .toBe(vouchers);

  // A second Save the same day takes no second snapshot.
  await press(page, 'Ctrl+S');
  await page.evaluate(() =>
    (window as unknown as { __tally: { nav: { push(s: string): void } } }).__tally.nav.push(
      'data.auto-backups',
    ),
  );
  await expect(table.locator('[data-row-index]')).toHaveCount(1);
  // F12 configures (Data Configuration); Esc closes it.
  await press(page, 'F12');
  await expect(page.getByTestId('t-autobackup-enabled')).toBeFocused();
  await press(page, 'Esc');
  if (await confirmBox(page).isVisible()) await press(page, 'y');
  await expect(page.getByTestId('t-autobackup-enabled')).toHaveCount(0);
  expect(errors).toEqual([]);
});
