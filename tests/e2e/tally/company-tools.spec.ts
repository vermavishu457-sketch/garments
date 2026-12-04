/**
 * Company tools (components/tally/screens/company-tools) driven from the keyboard:
 *   · Group Company: Alt+K → Create → Alt+R, members from the List of Companies, the group's
 *     Gateway, consolidated Balance Sheet (column per member + Total), drill-down, F4 member,
 *     voucher entry refused, "Group" in Select Company.
 *   · Split Company Data: Alt+Y → Split → two new companies; the second opens with the first's
 *     closing balances (ledger and stock openings checked against the store).
 *   · POS invoice paid by cash + UPI: amounts, change, postings, receipt preview, POS Register.
 */
import { expect, test, type Page } from '@playwright/test';
import { expectTitle, openTally, press, pressAll, seedSample, typeText } from './support';

const FY = '2026-04-01';

async function seedTwo(page: Page) {
  const a = await seedSample(page, { name: 'Alpha Garments', fyStart: FY });
  const bId = await page.evaluate(async (fy) => {
    type Rec = { id: string };
    const h = (
      window as unknown as {
        __tally: {
          store: { putMany(r: Rec[]): void; flushed(): Promise<void> };
          sample: { createSampleCompany(x: { name?: string; fyStart?: string; seed?: number }): Rec[] };
        };
      }
    ).__tally;
    const b = h.sample.createSampleCompany({ name: 'Beta Fashions', fyStart: fy, seed: 9 });
    h.store.putMany(b);
    await h.store.flushed();
    return b[0]!.id;
  }, FY);
  return { alphaId: a.companyId, betaId: bId };
}

const num = (s: string) => {
  const t = s.replace(/[^\d.()-]/g, '');
  if (!t) return 0;
  const neg = t.startsWith('(-)');
  return (neg ? -1 : 1) * Number(t.replace('(-)', '').replace(/[^\d.]/g, ''));
};

test('Group Company: create with two members, consolidated Balance Sheet, drill-down, voucher entry refused', async ({
  page,
}) => {
  await openTally(page);
  await seedTwo(page);

  // Alt+K → Create → Alt+R: Group Company Creation.
  await press(page, 'Alt+K');
  await press(page, 'c');
  await expectTitle(page, 'Company Creation');
  await expect(page.getByText('Group Company', { exact: false }).first()).toBeVisible();
  await press(page, 'Alt+R');
  await expectTitle(page, 'Group Company Creation');
  await typeText(page, 'Alpha Beta Group');
  await pressAll(page, 'Enter', 'Enter');
  await expect(page.locator('.t-list-title', { hasText: 'List of Companies' })).toBeVisible();
  await typeText(page, 'Alpha');
  await press(page, 'Enter');
  await typeText(page, 'Beta');
  await press(page, 'Enter');
  await press(page, 'Enter'); // ♦ End of List → Accept ?
  await expect(page.getByTestId('t-confirm')).toBeVisible();
  await press(page, 'y');

  // The group's Gateway: consolidated reports only.
  await expect(page.getByTestId('t-gateway-menu')).toContainText('GROUP COMPANY');
  await expect(page.getByTestId('t-gateway-menu')).not.toContainText('Vouchers');
  await press(page, 'b');
  await expectTitle(page, 'Balance Sheet');
  const table = page.getByTestId('t-ct-group-bs-table');
  await expect(table.locator('.t-report-head')).toContainText('Alpha Garments');
  await expect(table.locator('.t-report-head')).toContainText('Beta Fashions');
  await expect(table.locator('.t-report-head')).toContainText('Total');
  // Each "Total" row: column 3 = column 1 + column 2, and Liabilities = Assets.
  const totals = table.locator('.t-report-row', { hasText: /^Total/ });
  await expect(totals).toHaveCount(2);
  const cells = async (i: number) =>
    (await totals.nth(i).locator('.t-report-td').allInnerTexts()).slice(1).map(num);
  const [la, lb, lt] = await cells(0);
  const [aa, ab, at] = await cells(1);
  expect(Math.round((la! + lb!) * 100)).toBe(Math.round(lt! * 100));
  expect(lt).toBe(at);
  expect(la).toBe(aa);
  expect(lb).toBe(ab);
  // Capital Account: same name in both members → one merged row.
  const capital = table.locator('.t-report-row', { hasText: 'Capital Account' });
  await expect(capital).toHaveCount(1);

  // Enter on the first line drills to the consolidated Group Summary; Esc comes back.
  await press(page, 'Enter');
  await expectTitle(page, 'Group Summary');
  await expect(page.getByTestId('t-ct-group-gs')).toBeVisible();
  await press(page, 'Esc');
  await expectTitle(page, 'Balance Sheet');

  // F4: one member's own Balance Sheet (single column).
  await press(page, 'F4');
  await expect(page.getByTestId('t-ct-pick-member')).toBeVisible();
  await typeText(page, 'Beta');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-ct-member-name')).toHaveText('Beta Fashions');
  await expect(table.locator('.t-report-head')).not.toContainText('Total');
  await press(page, 'Esc');

  // Voucher entry is refused in a group (any route to voucher.entry, e.g. a Sales voucher).
  await page.evaluate(() =>
    (window as unknown as { __tally: { nav: { push(s: string, p: object): void } } }).__tally.nav.push(
      'voucher.entry',
      { base: 'Sales' },
    ),
  );
  await expect(page.getByTestId('t-ct-group-refused')).toContainText(
    'Vouchers cannot be entered in a Group Company',
  );
  await press(page, 'Enter');
  await expect(page.getByTestId('t-gateway')).toBeVisible();

  // Select Company marks it.
  await press(page, 'F3');
  const row = page.getByTestId('t-company-row').filter({ hasText: 'Alpha Beta Group' });
  await expect(row).toContainText('Group');
});

test('Split Company Data: second company opens with the first company closing balances', async ({ page }) => {
  await openTally(page);
  const { companyId } = await seedSample(page, { name: 'Alpha Garments', fyStart: FY });
  await press(page, 'Alt+Y');
  await press(page, 'l');
  await expectTitle(page, 'Split Company Data');
  await press(page, 'Enter'); // Name of Company (kept)
  await page.getByTestId('t-ct-split-date').fill('1-10-2026');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-ct-split-first-info')).toContainText('1-Apr-26 to 30-Sep-26');
  await expect(page.getByTestId('t-ct-split-second-info')).toContainText('from 1-Oct-26');
  await press(page, 'Ctrl+A');
  await expectTitle(page, 'Select Company');
  await expect(
    page.getByTestId('t-company-row').filter({ hasText: 'Alpha Garments (1-Apr-26 to 30-Sep-26)' }),
  ).toBeVisible();
  await expect(
    page.getByTestId('t-company-row').filter({ hasText: 'Alpha Garments (from 1-Oct-26)' }),
  ).toBeVisible();

  // Check the carry-forward in the store: vouchers split by date; the second's ledger and stock
  // openings keep the books balanced (Σ ledger openings + opening stock = the original's difference, 0).
  const r = await page.evaluate((origId) => {
    type Rec = { id: string; kind: string; data: Record<string, unknown> & { name?: string; date?: string } };
    const s = (
      window as unknown as { __tally: { store: { companies(): Rec[]; list(c: string, k: string): Rec[] } } }
    ).__tally.store;
    const first = s.companies().find((c) => c.data.name === 'Alpha Garments (1-Apr-26 to 30-Sep-26)')!;
    const second = s.companies().find((c) => c.data.name === 'Alpha Garments (from 1-Oct-26)')!;
    const vouchers = (id: string) => s.list(id, 'voucher');
    const ledgers = s.list(second.id, 'ledger');
    const items = s.list(second.id, 'stockItem');
    const openingLedgers = ledgers.reduce((t, l) => t + Number(l.data.openingBalance ?? 0), 0);
    const openingStock = items.reduce((t, i) => t + Number(i.data.openingValue ?? 0), 0);
    return {
      orig: vouchers(origId).length,
      first: vouchers(first.id).length,
      second: vouchers(second.id).length,
      firstLate: vouchers(first.id).filter((v) => (v.data.date as string) >= '2026-10-01').length,
      secondEarly: vouchers(second.id).filter((v) => (v.data.date as string) < '2026-10-01').length,
      booksFrom: second.data.booksFrom,
      diff: Math.round((openingLedgers + openingStock) * 100) / 100,
      stockQty: items.reduce((t, i) => t + Number(i.data.openingQty ?? 0), 0),
    };
  }, companyId);
  expect(r.first + r.second).toBe(r.orig);
  expect(r.firstLate).toBe(0);
  expect(r.secondEarly).toBe(0);
  expect(r.booksFrom).toBe('2026-10-01');
  expect(Math.abs(r.diff)).toBeLessThan(0.01);
  expect(r.stockQty).toBeGreaterThan(0);
});

test('POS invoice paid by cash + UPI: change to return, postings, receipt, POS Register', async ({
  page,
}) => {
  await openTally(page);
  await seedSample(page, { name: 'Alpha Garments', fyStart: FY });

  // Go To → POS Invoice: no POS type yet → Enter creates "POS Sales".
  await press(page, 'Alt+G');
  await typeText(page, 'POS Invoice');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-ct-pos-setup')).toBeVisible();
  await press(page, 'Enter');
  await expect(page.getByTestId('t-ct-pos')).toBeVisible();
  await expect(page.getByTestId('t-ct-pos-no')).toHaveText('POS/1');

  await typeText(page, 'Walk-in');
  await press(page, 'Enter');
  await typeText(page, 'Formal Shirt');
  await press(page, 'Enter'); // item → Quantity
  await typeText(page, '2');
  await press(page, 'Enter'); // → Rate
  await page.getByTestId('t-ct-pos-rate-0').fill('500');
  await pressAll(page, 'Enter', 'Enter'); // Rate, Disc %
  await press(page, 'Enter'); // ♦ End of List → payments
  // 2 × 500 = 1,000 + GST.
  const total = num(await page.getByTestId('t-ct-pos-total').innerText());
  expect(total).toBeGreaterThanOrEqual(1000);
  await pressAll(page, 'Enter', 'Enter'); // Gift Voucher, Card: nothing
  await typeText(page, '600'); // UPI
  await press(page, 'Enter'); // → UPI ledger (default bank)
  await press(page, 'Enter'); // → reference
  await typeText(page, 'UPI-4455');
  await press(page, 'Enter');
  await press(page, 'Enter'); // Cheque: nothing
  await press(page, 'Enter'); // Cash ledger
  const cash = Math.round((total - 600) * 100) / 100;
  expect(num(await page.getByTestId('t-ct-pay-cash-amount').innerText())).toBe(cash);
  await typeText(page, '1000'); // cash tendered
  await press(page, 'Enter');
  expect(num(await page.getByTestId('t-ct-pay-return').innerText())).toBe(
    Math.round((1000 - cash) * 100) / 100,
  );
  await press(page, 'Enter'); // narration → Accept ?
  await expect(page.getByTestId('t-confirm')).toBeVisible();
  await press(page, 'y');
  await expect(page.getByTestId('t-ct-pos-no')).toHaveText('POS/2');

  // Postings: Dr bank 600 (UPI) and Dr cash, Cr sales + GST; Σ = 0.
  const v = await page.evaluate(() => {
    type Rec = {
      id: string;
      kind: string;
      data: {
        number?: string;
        pos?: {
          payments: { mode: string; amount: number; reference?: string }[];
          tendered: number;
          returned: number;
        };
        ledgerEntries: { ledgerId: string; amount: number }[];
      };
    };
    const h = (
      window as unknown as {
        __tally: { store: { list(c: string, k: string): Rec[] }; app: { companyId: string } };
      }
    ).__tally;
    const list = h.store.list(h.app.companyId, 'voucher');
    const pos = list.find((x) => x.data.number === 'POS/1')!;
    return {
      payments: pos.data.pos!.payments,
      tendered: pos.data.pos!.tendered,
      returned: pos.data.pos!.returned,
      sum: Math.round(pos.data.ledgerEntries.reduce((s, e) => s + e.amount, 0) * 100) / 100,
      debit:
        Math.round(
          pos.data.ledgerEntries.filter((e) => e.amount > 0).reduce((s, e) => s + e.amount, 0) * 100,
        ) / 100,
    };
  });
  expect(v.sum).toBe(0);
  expect(v.debit).toBe(total);
  expect(v.payments.map((p) => [p.mode, p.amount])).toEqual([
    ['upi', 600],
    ['cash', cash],
  ]);
  expect(v.payments[0]!.reference).toBe('UPI-4455');
  expect(v.tendered).toBe(1000);

  // Ctrl+P: the 80 mm receipt of the bill just saved.
  await press(page, 'Ctrl+P');
  await expect(page.getByTestId('t-ct-receipt-doc')).toContainText('UPI (UPI-4455)');
  await expect(page.getByTestId('t-ct-receipt-doc')).toContainText('Balance Returned');
  await press(page, 'Esc');
  await expect(page.getByTestId('t-ct-receipt')).toHaveCount(0);
  await press(page, 'Esc'); // leave the (untouched) next bill
  await expect(page.getByTestId('t-gateway')).toBeVisible();

  // POS Register: one bill split by mode.
  await press(page, 'Alt+G');
  await typeText(page, 'POS Register');
  await press(page, 'Enter');
  await expectTitle(page, 'POS Register');
  const reg = page.getByTestId('t-ct-pos-register');
  await expect(reg.locator('.t-report-row', { hasText: 'POS/1' })).toContainText('600.00');
  await press(page, 'Enter'); // opens the bill in the POS screen (alteration)
  await expect(page.getByTestId('t-ct-pos')).toContainText('Alteration');
  await expect(page.getByTestId('t-ct-pos-no')).toHaveText('POS/1');
});
