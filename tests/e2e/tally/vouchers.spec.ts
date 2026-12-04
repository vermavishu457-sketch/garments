/**
 * Accounting vouchers end-to-end, keyboard only (TallyPrime behaviour, UI spec
 * §3.11–3.13, §4.4–4.5, §6.1–6.4): Contra, Payment and Receipt in single entry
 * with bill-wise Agst Ref, Journal By/To, Sales & Purchase item invoices with
 * CGST+SGST / IGST worked out by themselves, accounting invoice via Ctrl+H,
 * Credit / Debit Note, the voucher-type keys, alteration from the Day Book
 * (Enter, Alt+D, Alt+X, Alt+2, Alt+I), Ctrl+D, Ctrl+R, F2, "Accept ?", the
 * validation messages and print preview — then the books must still balance.
 *
 *   TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts vouchers.spec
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

/* ---------------------------------------------------------------- helpers --- */

interface Entry {
  id: string;
  ledgerId: string;
  amount: number;
  billAllocations?: { type: string; name: string; amount: number }[];
}
interface InvEntry {
  stockItemId: string;
  godownId: string | null;
  qty: number;
  rate: number;
  amount: number;
  inward: boolean;
}
interface Vch {
  id: string;
  data: {
    number: string;
    date: string;
    voucherTypeId: string;
    mode?: string;
    partyLedgerId?: string | null;
    reference?: string;
    narration?: string;
    isCancelled?: boolean;
    ledgerEntries: Entry[];
    inventoryEntries: InvEntry[];
  };
}

type Hook = {
  store: {
    list(companyId: string, kind: string): { id: string; data: Record<string, unknown> }[];
    get(id: string): { id: string; data: Record<string, unknown> } | undefined;
    put(r: unknown): unknown;
  };
  engine: {
    getBooks(
      store: unknown,
      companyId: string,
    ): {
      ledgerBalance(id: string, date: string): number;
      stockBalance(id: string, date: string, godownId?: string | null): { qty: number };
    };
    trialBalance(books: unknown, from: string, to: string): { totalDebit: number; totalCredit: number };
  };
  app: { date: string; period: { from: string; to: string } };
};

const focused = (page: Page, testId: string) => expect(page.getByTestId(testId)).toBeFocused();

/** Type into the focused list field, check the highlighted match, Enter. */
async function pick(page: Page, testId: string, typed: string, full: string) {
  await focused(page, testId);
  await typeText(page, typed);
  await expect(listPopup(page)).toContainText(full);
  await press(page, 'Enter');
  await expect(page.getByTestId(testId)).toHaveValue(full);
}

/** Gateway → Vouchers, then a voucher-type key. */
async function openVoucher(page: Page, key: string, typeName: string) {
  await press(page, 'v');
  await expect(page.getByTestId('t-vch')).toBeVisible();
  await press(page, key);
  await expect(page.getByTestId('t-vch-type')).toHaveText(typeName);
  await expectTitle(page, 'Accounting Voucher Creation');
}

/** Ledger balances (+Dr / −Cr) at the end of time, by ledger name. */
async function balances(page: Page, companyId: string, names: string[]): Promise<Record<string, number>> {
  return page.evaluate(
    ([cid, list]) => {
      const t = (window as unknown as { __tally: Hook }).__tally;
      const books = t.engine.getBooks(t.store, cid);
      const ledgers = t.store.list(cid, 'ledger');
      const out: Record<string, number> = {};
      for (const n of list) {
        const l = ledgers.find((r) => r.data.name === n);
        if (!l) throw new Error(`ledger ${n} not found`);
        out[n] = books.ledgerBalance(l.id, '9999-12-31');
      }
      return out;
    },
    [companyId, names] as const,
  );
}

async function stockQty(page: Page, companyId: string, item: string, godown?: string): Promise<number> {
  return page.evaluate(
    ([cid, itemName, godownName]) => {
      const t = (window as unknown as { __tally: Hook }).__tally;
      const books = t.engine.getBooks(t.store, cid);
      const it = t.store.list(cid, 'stockItem').find((r) => r.data.name === itemName)!;
      const g = godownName
        ? t.store.list(cid, 'godown').find((r) => r.data.name === godownName)!.id
        : undefined;
      return books.stockBalance(it.id, '9999-12-31', g).qty;
    },
    [companyId, item, godown ?? ''] as const,
  );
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

/** Vouchers of a type (by type name), in store order. */
async function vouchersOf(page: Page, companyId: string, typeName: string): Promise<Vch[]> {
  return page.evaluate(
    ([cid, name]) => {
      const t = (window as unknown as { __tally: Hook }).__tally;
      const vt = t.store.list(cid, 'voucherType').find((v) => v.data.name === name)!;
      return t.store.list(cid, 'voucher').filter((v) => v.data.voucherTypeId === vt.id) as unknown as Vch[];
    },
    [companyId, typeName] as const,
  );
}

/** The voucher just saved: the one with the number shown before saving. */
async function savedVoucher(page: Page, companyId: string, typeName: string, number: string): Promise<Vch> {
  const list = await vouchersOf(page, companyId, typeName);
  const v = list.find((x) => x.data.number === number);
  expect(v, `${typeName} No. ${number} saved`).toBeTruthy();
  return v!;
}

async function voucherNumber(page: Page): Promise<string> {
  return ((await page.getByTestId('t-vch-number').textContent()) ?? '').trim();
}

/** Trial Balance in the engine and on screen: Dr total = Cr total. */
async function expectTrialBalanced(page: Page, companyId: string) {
  const tb = await page.evaluate((cid) => {
    const t = (window as unknown as { __tally: Hook }).__tally;
    const books = t.engine.getBooks(t.store, cid);
    return t.engine.trialBalance(books, t.app.period.from, t.app.period.to);
  }, companyId);
  expect(tb.totalDebit).toBeGreaterThan(0);
  expect(tb.totalDebit).toBeCloseTo(tb.totalCredit, 2);
}

/** Sum of a voucher's ledger entries is zero (Dr = Cr). */
function expectBalancedVoucher(v: Vch) {
  const sum = v.data.ledgerEntries.reduce((s, e) => s + e.amount, 0);
  expect(Math.abs(sum)).toBeLessThan(0.005);
}

/** Enter on Narration → "Accept ?" → Y. */
async function acceptWithEnter(page: Page) {
  await focused(page, 't-vch-narration');
  await press(page, 'Enter');
  await expect(confirmBox(page)).toContainText('Accept');
  await press(page, 'y');
  await expect(message(page)).toContainText('saved');
}

async function goTo(page: Page, label: string, screen: string) {
  await press(page, 'Alt+G');
  await expect(page.getByTestId('t-goto')).toBeVisible();
  await typeText(page, label);
  await press(page, 'Enter');
  await expectScreen(page, screen);
}

/* ------------------------------------------------------------------ tests --- */

test('Payment and Receipt in single entry settle bills Agst Ref; balances follow', async ({ page }) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  const before = await balances(page, companyId, ['Cash', 'Shah Fabrics', 'Mumbai Fashion House']);

  // Payment (F5): Account = Cash, Particulars = Shah Fabrics 50,000 → bill-wise Agst Ref.
  await openVoucher(page, 'F5', 'Payment');
  await expect(page.locator('.t-vch[data-mode="single-entry"]')).toBeVisible();
  const payNo = await voucherNumber(page);
  await pick(page, 't-vch-account', 'Cash', 'Cash');
  await pick(page, 't-vch-ledger-lines-0', 'Shah Fab', 'Shah Fabrics');
  await focused(page, 't-vch-amount-lines-0');
  await typeText(page, '50000');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-billwise')).toBeVisible();
  await expect(page.getByTestId('t-bill-type-0')).toHaveValue('Agst Ref');
  await press(page, 'Enter'); // Type of Ref
  await focused(page, 't-bill-name-0');
  await press(page, 'Enter'); // the oldest pending bill
  await expect(page.getByTestId('t-bill-amount-0')).toHaveValue('50,000.00');
  await press(page, 'Enter');
  await press(page, 'Enter'); // Dr/Cr → lines add up → back on the voucher
  await expect(page.getByTestId('t-billwise')).toHaveCount(0);
  await focused(page, 't-vch-ledger-lines-1');
  await expect(page.locator('.t-vch-alloc-type').first()).toHaveText('Agst Ref');
  await press(page, 'Enter'); // ♦ End of List
  await focused(page, 't-vch-narration');
  await expect(page.getByTestId('t-vch-total')).toHaveText('50,000.00');
  await typeText(page, 'Paid to Shah Fabrics');
  await acceptWithEnter(page);
  // A fresh Payment with the next number opens.
  await expect(page.getByTestId('t-vch-type')).toHaveText('Payment');
  await focused(page, 't-vch-account');
  await expect(page.getByTestId('t-vch-number')).not.toHaveText(payNo);

  const pay = await savedVoucher(page, companyId, 'Payment', payNo);
  expectBalancedVoucher(pay);
  expect(pay.data.narration).toBe('Paid to Shah Fabrics');
  const shahId = await idOf(page, companyId, 'ledger', 'Shah Fabrics');
  const shahEntry = pay.data.ledgerEntries.find((e) => e.ledgerId === shahId)!;
  expect(shahEntry.amount).toBe(50000);
  expect(shahEntry.billAllocations).toEqual([expect.objectContaining({ type: 'agst', amount: 50000 })]);

  // Receipt (F6): Cash ← Mumbai Fashion House 5,000 Agst Ref, Ctrl+A on the bill screen.
  await press(page, 'F6');
  await expect(page.getByTestId('t-vch-type')).toHaveText('Receipt');
  const rcptNo = await voucherNumber(page);
  await pick(page, 't-vch-account', 'Cash', 'Cash');
  await pick(page, 't-vch-ledger-lines-0', 'Mumbai Fash', 'Mumbai Fashion House');
  await typeText(page, '5000');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-bill-type-0')).toHaveValue('Agst Ref');
  await press(page, 'Enter');
  await press(page, 'Enter');
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-billwise')).toHaveCount(0);
  await focused(page, 't-vch-ledger-lines-1');
  await press(page, 'Enter');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText(`Receipt No. ${rcptNo} saved`);

  const rcpt = await savedVoucher(page, companyId, 'Receipt', rcptNo);
  expectBalancedVoucher(rcpt);
  const mfhId = await idOf(page, companyId, 'ledger', 'Mumbai Fashion House');
  expect(rcpt.data.ledgerEntries.find((e) => e.ledgerId === mfhId)!.billAllocations).toEqual([
    expect.objectContaining({ type: 'agst', amount: -5000 }),
  ]);

  const after = await balances(page, companyId, ['Cash', 'Shah Fabrics', 'Mumbai Fashion House']);
  expect(after['Cash']! - before['Cash']!).toBeCloseTo(-45000, 2);
  expect(after['Shah Fabrics']! - before['Shah Fabrics']!).toBeCloseTo(50000, 2);
  expect(after['Mumbai Fashion House']! - before['Mumbai Fashion House']!).toBeCloseTo(-5000, 2);
  await expectTrialBalanced(page, companyId);
});

test('Contra with bank allocation, Journal By/To with Ctrl+D, Dr ≠ Cr message and Ctrl+R narration', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  const before = await balances(page, companyId, [
    'Cash',
    'HDFC Bank A/c',
    'Depreciation',
    'Plant & Machinery',
    'Computers',
  ]);

  // Contra (F4): cash deposited into HDFC; the bank line asks for its allocation.
  await openVoucher(page, 'F4', 'Contra');
  const contraNo = await voucherNumber(page);
  await pick(page, 't-vch-account', 'Cash', 'Cash');
  await pick(page, 't-vch-ledger-lines-0', 'HDFC Bank', 'HDFC Bank A/c');
  await typeText(page, '10000');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-bankalloc')).toBeVisible();
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-bankalloc')).toHaveCount(0);
  await focused(page, 't-vch-ledger-lines-1');
  await press(page, 'Enter');
  await typeText(page, 'Cash deposited');
  await acceptWithEnter(page);
  const contra = await savedVoucher(page, companyId, 'Contra', contraNo);
  expectBalancedVoucher(contra);

  // Journal (F7): By Depreciation 5,000 / To Plant 3,000 / To Computers 2,000.
  await press(page, 'F7');
  await expect(page.getByTestId('t-vch-type')).toHaveText('Journal');
  await expect(page.locator('.t-vch[data-mode="double-entry"]')).toBeVisible();
  const jvNo = await voucherNumber(page);
  await focused(page, 't-vch-side-0');
  await expect(page.getByTestId('t-vch-side-0')).toHaveValue('By');
  await press(page, 'Enter');
  await pick(page, 't-vch-ledger-lines-0', 'Deprec', 'Depreciation');
  await typeText(page, '5000');
  await press(page, 'Enter');
  await focused(page, 't-vch-side-1');
  await expect(page.getByTestId('t-vch-side-1')).toHaveValue('To');
  await press(page, 'Enter');
  await pick(page, 't-vch-ledger-lines-1', 'Plant', 'Plant & Machinery');
  // The amount defaults to the difference.
  await expect(page.getByTestId('t-vch-amount-lines-1')).toHaveValue('5,000.00');
  await typeText(page, '3000');
  await press(page, 'Enter');
  await press(page, 'Enter'); // To
  await pick(page, 't-vch-ledger-lines-2', 'Furni', 'Furniture & Fixtures');
  await expect(page.getByTestId('t-vch-amount-lines-2')).toHaveValue('2,000.00');
  await press(page, 'Enter');
  // Dr = Cr → straight to Narration.
  await focused(page, 't-vch-narration');
  await expect(page.getByTestId('t-vch-total-dr')).toHaveText('5,000.00');
  await expect(page.getByTestId('t-vch-total-cr')).toHaveText('5,000.00');

  // Ctrl+D on the Furniture line removes it: Dr ≠ Cr now, Ctrl+A refuses.
  await page.getByTestId('t-vch-amount-lines-2').focus();
  await press(page, 'Ctrl+D');
  await expect(page.getByTestId('t-vch-ledger-lines-2')).toHaveValue('');
  await expect(page.getByTestId('t-vch-diff')).toContainText('2,000.00 Dr');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('do not match');
  await expect(page.getByTestId('t-vch')).toBeVisible();

  // Fill the gap with Computers (amount defaults to the difference).
  await page.getByTestId('t-vch-side-2').focus();
  await press(page, 'Enter');
  await pick(page, 't-vch-ledger-lines-2', 'Comput', 'Computers');
  await expect(page.getByTestId('t-vch-amount-lines-2')).toHaveValue('2,000.00');
  await press(page, 'Enter');
  await focused(page, 't-vch-narration');
  await typeText(page, 'Depreciation for the month');
  await acceptWithEnter(page);
  const jv = await savedVoucher(page, companyId, 'Journal', jvNo);
  expectBalancedVoucher(jv);
  expect(jv.data.ledgerEntries.map((e) => e.amount).sort((a, b) => a - b)).toEqual([-3000, -2000, 5000]);

  // Ctrl+R brings back the last Journal narration.
  await focused(page, 't-vch-side-0');
  await press(page, 'Ctrl+R');
  await expect(page.getByTestId('t-vch-narration')).toHaveValue('Depreciation for the month');
  await focused(page, 't-vch-narration');

  // Esc on a changed voucher asks "Quit ?"; N stays, Y leaves.
  await press(page, 'Esc');
  await expect(confirmBox(page)).toContainText('Quit');
  await press(page, 'n');
  await expect(page.getByTestId('t-vch')).toBeVisible();
  await press(page, 'Esc');
  await expect(confirmBox(page)).toContainText('Quit');
  await press(page, 'y');
  await expect(page.getByTestId('t-vch')).toHaveCount(0);

  const after = await balances(page, companyId, [
    'Cash',
    'HDFC Bank A/c',
    'Depreciation',
    'Plant & Machinery',
    'Computers',
  ]);
  expect(after['Cash']! - before['Cash']!).toBeCloseTo(-10000, 2);
  expect(after['HDFC Bank A/c']! - before['HDFC Bank A/c']!).toBeCloseTo(10000, 2);
  expect(after['Depreciation']! - before['Depreciation']!).toBeCloseTo(5000, 2);
  expect(after['Plant & Machinery']! - before['Plant & Machinery']!).toBeCloseTo(-3000, 2);
  expect(after['Computers']! - before['Computers']!).toBeCloseTo(-2000, 2);
  await expectTrialBalanced(page, companyId);
});

test('Sales item invoices: CGST+SGST within the state, IGST outside it; stock and party balances', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  const parties = [
    'Mumbai Fashion House',
    'Surat Style Hub',
    'Output CGST',
    'Output SGST',
    'Output IGST',
    'Sales A/c',
  ];
  const before = await balances(page, companyId, parties);
  const stockBefore = await stockQty(page, companyId, 'Cotton Poplin Fabric');

  // Intra-state: Mumbai (Maharashtra = company state) → Output CGST 2.5% + SGST 2.5%.
  await openVoucher(page, 'F8', 'Sales');
  await expect(page.locator('.t-vch[data-mode="item-invoice"]')).toBeVisible();
  const no1 = await voucherNumber(page);
  await pick(page, 't-vch-party', 'Mumbai Fash', 'Mumbai Fashion House');
  await focused(page, 't-vch-item-ledger');
  await expect(page.getByTestId('t-vch-item-ledger')).toHaveValue('Sales A/c');
  await press(page, 'Enter');
  await pick(page, 't-vch-item-0', 'Cotton Pop', 'Cotton Poplin Fabric');
  await focused(page, 't-vch-godown-0'); // several godowns → Godown column
  await press(page, 'Enter');
  await focused(page, 't-vch-qty-0');
  await typeText(page, '100');
  await press(page, 'Enter');
  await focused(page, 't-vch-rate-0');
  await typeText(page, '150');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-vch-item-amount-0')).toHaveValue('15,000.00');
  await press(page, 'Enter');
  await focused(page, 't-vch-item-1');
  await press(page, 'Enter'); // ♦ End of List → GST rows appear by themselves
  await expect(page.getByTestId('t-vch-ledger-inv-0')).toHaveValue('Output CGST');
  await expect(page.getByTestId('t-vch-ledger-inv-1')).toHaveValue('Output SGST');
  await expect(page.getByTestId('t-vch-amount-inv-0')).toHaveValue('375.00');
  await expect(page.getByTestId('t-vch-amount-inv-1')).toHaveValue('375.00');
  await expect(page.getByTestId('t-vch-total')).toHaveText('15,750.00');
  await pressThroughTaxRows(page, 2);
  // Bill-wise for an invoice: New Ref named after the invoice number.
  await expect(page.getByTestId('t-bill-type-0')).toHaveValue('New Ref');
  await expect(page.getByTestId('t-bill-name-0')).toHaveValue(no1);
  await press(page, 'Ctrl+A');
  await focused(page, 't-vch-narration');
  await typeText(page, 'Local sale');
  await acceptWithEnter(page);

  const s1 = await savedVoucher(page, companyId, 'Sales', no1);
  expectBalancedVoucher(s1);
  const mfh = await idOf(page, companyId, 'ledger', 'Mumbai Fashion House');
  expect(s1.data.partyLedgerId).toBe(mfh);
  expect(s1.data.ledgerEntries.find((e) => e.ledgerId === mfh)).toMatchObject({
    amount: 15750,
    billAllocations: [expect.objectContaining({ type: 'new', name: no1, amount: 15750 })],
  });
  expect(s1.data.inventoryEntries).toEqual([
    expect.objectContaining({ qty: 100, rate: 150, amount: 15000, inward: false }),
  ]);

  // Inter-state: Surat (Gujarat) → Output IGST 5%.
  await expect(page.getByTestId('t-vch-type')).toHaveText('Sales');
  const no2 = await voucherNumber(page);
  await pick(page, 't-vch-party', 'Surat', 'Surat Style Hub');
  await press(page, 'Enter'); // Sales A/c
  await pick(page, 't-vch-item-0', 'Cotton Pop', 'Cotton Poplin Fabric');
  await press(page, 'Enter'); // godown
  await typeText(page, '40');
  await press(page, 'Enter');
  await typeText(page, '200');
  await press(page, 'Enter');
  await press(page, 'Enter'); // amount 8,000
  await press(page, 'Enter'); // End of List
  await expect(page.getByTestId('t-vch-ledger-inv-0')).toHaveValue('Output IGST');
  await expect(page.getByTestId('t-vch-amount-inv-0')).toHaveValue('400.00');
  await expect(page.getByTestId('t-vch-ledger-inv-1')).toHaveValue('');
  await expect(page.getByTestId('t-vch-total')).toHaveText('8,400.00');
  await pressThroughTaxRows(page, 1);
  await press(page, 'Ctrl+A'); // bill-wise
  await press(page, 'Ctrl+A'); // voucher
  await expect(message(page)).toContainText(`Sales No. ${no2} saved`);
  const s2 = await savedVoucher(page, companyId, 'Sales', no2);
  expectBalancedVoucher(s2);

  const after = await balances(page, companyId, parties);
  expect(after['Mumbai Fashion House']! - before['Mumbai Fashion House']!).toBeCloseTo(15750, 2);
  expect(after['Surat Style Hub']! - before['Surat Style Hub']!).toBeCloseTo(8400, 2);
  expect(after['Output CGST']! - before['Output CGST']!).toBeCloseTo(-375, 2);
  expect(after['Output SGST']! - before['Output SGST']!).toBeCloseTo(-375, 2);
  expect(after['Output IGST']! - before['Output IGST']!).toBeCloseTo(-400, 2);
  expect(after['Sales A/c']! - before['Sales A/c']!).toBeCloseTo(-23000, 2);
  expect(await stockQty(page, companyId, 'Cotton Poplin Fabric')).toBeCloseTo(stockBefore - 140, 4);
  await expectTrialBalanced(page, companyId);
});

/** Enter through the auto tax rows (ledger + amount each) and the End of List row. */
async function pressThroughTaxRows(page: Page, rows: number) {
  for (let i = 0; i < rows; i++) {
    await focused(page, `t-vch-ledger-inv-${i}`);
    await press(page, 'Enter');
    await focused(page, `t-vch-amount-inv-${i}`);
    await press(page, 'Enter');
  }
  await focused(page, `t-vch-ledger-inv-${rows}`);
  await press(page, 'Enter'); // ♦ End of List → bill-wise / Narration
}

test('Purchase item invoice with supplier invoice no. (IGST input), Debit Note and Credit Note', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  const names = [
    'Shah Fabrics',
    'Bhiwandi Weaving Co.',
    'Mumbai Fashion House',
    'Input IGST',
    'Input CGST',
    'Output CGST',
  ];
  const before = await balances(page, companyId, names);
  const denimBefore = await stockQty(page, companyId, 'Denim Fabric 12 oz');

  // Purchase (F9) from Shah Fabrics (Gujarat) → Input IGST.
  await openVoucher(page, 'F9', 'Purchase');
  const pNo = await voucherNumber(page);
  await focused(page, 't-vch-reference');
  await typeText(page, 'SF/2291');
  await press(page, 'Enter');
  await focused(page, 't-vch-reference-date');
  await press(page, 'Enter');
  await pick(page, 't-vch-party', 'Shah Fab', 'Shah Fabrics');
  await expect(page.getByTestId('t-vch-item-ledger')).toHaveValue('Purchase A/c');
  await press(page, 'Enter');
  await pick(page, 't-vch-item-0', 'Denim', 'Denim Fabric 12 oz');
  await press(page, 'Enter'); // godown
  await typeText(page, '200');
  await press(page, 'Enter');
  await typeText(page, '180');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-vch-item-amount-0')).toHaveValue('36,000.00');
  await press(page, 'Enter');
  await press(page, 'Enter'); // End of List
  await expect(page.getByTestId('t-vch-ledger-inv-0')).toHaveValue('Input IGST');
  await expect(page.getByTestId('t-vch-amount-inv-0')).toHaveValue('1,800.00');
  await pressThroughTaxRows(page, 1);
  await expect(page.getByTestId('t-bill-type-0')).toHaveValue('New Ref');
  await press(page, 'Ctrl+A');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText(`Purchase No. ${pNo} saved`);
  const p = await savedVoucher(page, companyId, 'Purchase', pNo);
  expectBalancedVoucher(p);
  expect(p.data.reference).toBe('SF/2291');
  expect(p.data.inventoryEntries).toEqual([
    expect.objectContaining({ qty: 200, rate: 180, amount: 36000, inward: true }),
  ]);

  // Debit Note (Alt+F5): purchase return to Bhiwandi Weaving (Maharashtra) → Input CGST + SGST.
  await press(page, 'Alt+F5');
  await expect(page.getByTestId('t-vch-type')).toHaveText('Debit Note');
  const dnNo = await voucherNumber(page);
  await focused(page, 't-vch-reference');
  await press(page, 'Enter');
  await press(page, 'Enter');
  await pick(page, 't-vch-party', 'Bhiwandi', 'Bhiwandi Weaving Co.');
  await press(page, 'Enter'); // Purchase A/c
  await pick(page, 't-vch-item-0', 'Denim', 'Denim Fabric 12 oz');
  await press(page, 'Enter');
  await typeText(page, '10');
  await press(page, 'Enter');
  await typeText(page, '180');
  await press(page, 'Enter');
  await press(page, 'Enter');
  await press(page, 'Enter'); // End of List
  await expect(page.getByTestId('t-vch-ledger-inv-0')).toHaveValue('Input CGST');
  await expect(page.getByTestId('t-vch-amount-inv-0')).toHaveValue('45.00');
  await expect(page.getByTestId('t-vch-total')).toHaveText('1,890.00');
  await pressThroughTaxRows(page, 2);
  await expect(page.getByTestId('t-billwise')).toBeVisible();
  await press(page, 'Ctrl+A');
  await focused(page, 't-vch-narration');
  await typeText(page, 'Damaged rolls returned');
  await acceptWithEnter(page);
  const dn = await savedVoucher(page, companyId, 'Debit Note', dnNo);
  expectBalancedVoucher(dn);
  expect(dn.data.inventoryEntries).toEqual([expect.objectContaining({ qty: 10, inward: false })]);

  // Credit Note (Alt+F6): sales return from Mumbai Fashion House → Output CGST + SGST reversed.
  await press(page, 'Alt+F6');
  await expect(page.getByTestId('t-vch-type')).toHaveText('Credit Note');
  const cnNo = await voucherNumber(page);
  await press(page, 'Enter');
  await press(page, 'Enter');
  await pick(page, 't-vch-party', 'Mumbai Fash', 'Mumbai Fashion House');
  await expect(page.getByTestId('t-vch-item-ledger')).toHaveValue('Sales A/c');
  await press(page, 'Enter');
  await pick(page, 't-vch-item-0', 'Denim', 'Denim Fabric 12 oz');
  await press(page, 'Enter');
  await typeText(page, '5');
  await press(page, 'Enter');
  await typeText(page, '300');
  await press(page, 'Enter');
  await press(page, 'Enter');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-vch-ledger-inv-0')).toHaveValue('Output CGST');
  await expect(page.getByTestId('t-vch-amount-inv-0')).toHaveValue('37.50');
  await expect(page.getByTestId('t-vch-total')).toHaveText('1,575.00');
  await pressThroughTaxRows(page, 2);
  await press(page, 'Ctrl+A');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText(`Credit Note No. ${cnNo} saved`);
  const cn = await savedVoucher(page, companyId, 'Credit Note', cnNo);
  expectBalancedVoucher(cn);
  expect(cn.data.inventoryEntries).toEqual([expect.objectContaining({ qty: 5, inward: true })]);

  const after = await balances(page, companyId, names);
  expect(after['Shah Fabrics']! - before['Shah Fabrics']!).toBeCloseTo(-37800, 2);
  expect(after['Input IGST']! - before['Input IGST']!).toBeCloseTo(1800, 2);
  expect(after['Bhiwandi Weaving Co.']! - before['Bhiwandi Weaving Co.']!).toBeCloseTo(1890, 2);
  expect(after['Input CGST']! - before['Input CGST']!).toBeCloseTo(-45, 2);
  expect(after['Mumbai Fashion House']! - before['Mumbai Fashion House']!).toBeCloseTo(-1575, 2);
  expect(after['Output CGST']! - before['Output CGST']!).toBeCloseTo(37.5, 2);
  expect(await stockQty(page, companyId, 'Denim Fabric 12 oz')).toBeCloseTo(denimBefore + 200 - 10 + 5, 4);
  await expectTrialBalanced(page, companyId);
});

test('Accounting invoice via Ctrl+H: tax ledgers work out GST from the sales ledger rate', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  // Give the sales ledger a GST rate (as "Set/alter GST details" would).
  await page.evaluate((cid) => {
    const t = (window as unknown as { __tally: Hook }).__tally;
    const l = t.store.list(cid, 'ledger').find((r) => r.data.name === 'Sales A/c')!;
    t.store.put({ ...l, data: { ...l.data, gstRate: 12, hsn: '6203' } });
  }, companyId);
  const before = await balances(page, companyId, [
    'Nashik Uniform Centre',
    'Output CGST',
    'Output SGST',
    'Sales A/c',
  ]);

  await openVoucher(page, 'F8', 'Sales');
  const no = await voucherNumber(page);
  await press(page, 'Ctrl+H');
  await expect(page.getByText('Change Mode').first()).toBeVisible();
  await typeText(page, 'Accounting');
  await press(page, 'Enter');
  await expect(page.locator('.t-vch[data-mode="accounting-invoice"]')).toBeVisible();
  await pick(page, 't-vch-party', 'Nashik', 'Nashik Uniform Centre');
  await pick(page, 't-vch-ledger-inv-0', 'Sales A', 'Sales A/c');
  await typeText(page, '10000');
  await press(page, 'Enter');
  await pick(page, 't-vch-ledger-inv-1', 'Output CG', 'Output CGST');
  await expect(page.getByTestId('t-vch-amount-inv-1')).toHaveValue('600.00');
  await press(page, 'Enter');
  await pick(page, 't-vch-ledger-inv-2', 'Output SG', 'Output SGST');
  await expect(page.getByTestId('t-vch-amount-inv-2')).toHaveValue('600.00');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-vch-total')).toHaveText('11,200.00');
  await focused(page, 't-vch-ledger-inv-3');
  await press(page, 'Enter'); // End of List → bill-wise
  await expect(page.getByTestId('t-bill-type-0')).toHaveValue('New Ref');
  await press(page, 'Ctrl+A');
  await focused(page, 't-vch-narration');
  await acceptWithEnter(page);
  const v = await savedVoucher(page, companyId, 'Sales', no);
  expect(v.data.mode).toBe('accounting-invoice');
  expectBalancedVoucher(v);
  const after = await balances(page, companyId, [
    'Nashik Uniform Centre',
    'Output CGST',
    'Output SGST',
    'Sales A/c',
  ]);
  expect(after['Nashik Uniform Centre']! - before['Nashik Uniform Centre']!).toBeCloseTo(11200, 2);
  expect(after['Output CGST']! - before['Output CGST']!).toBeCloseTo(-600, 2);
  expect(after['Output SGST']! - before['Output SGST']!).toBeCloseTo(-600, 2);
  expect(after['Sales A/c']! - before['Sales A/c']!).toBeCloseTo(-10000, 2);
  // The mode is remembered for the next Sales voucher.
  await expect(page.locator('.t-vch[data-mode="accounting-invoice"]')).toBeVisible();
  await expectTrialBalanced(page, companyId);
});

test('Voucher type keys (SPEC §4.4), F10 Other Vouchers, F2 voucher date, missing party and print preview', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  await press(page, 'v');
  await expect(page.getByTestId('t-vch')).toBeVisible();

  const accounting: [string, string][] = [
    ['F4', 'Contra'],
    ['F5', 'Payment'],
    ['F6', 'Receipt'],
    ['F7', 'Journal'],
    ['F8', 'Sales'],
    ['F9', 'Purchase'],
    ['Alt+F5', 'Debit Note'],
    ['Alt+F6', 'Credit Note'],
  ];
  for (const [key, name] of accounting) {
    await press(page, key);
    await expect(page.getByTestId('t-vch-type'), key).toHaveText(name);
  }
  const inventory: [string, string][] = [
    ['Alt+F7', 'Stock Journal'],
    ['Alt+F8', 'Delivery Note'],
    ['Alt+F9', 'Receipt Note'],
    ['Ctrl+F5', 'Rejections Out'],
    ['Ctrl+F6', 'Rejections In'],
    ['Ctrl+F7', 'Physical Stock'],
    ['Ctrl+F8', 'Sales Order'],
    ['Ctrl+F9', 'Purchase Order'],
  ];
  for (const [key, name] of inventory) {
    await press(page, key);
    await expect(page.getByTestId('t-ivch-type'), key).toHaveText(name);
  }
  // From an inventory voucher back to an accounting one.
  await press(page, 'F5');
  await expect(page.getByTestId('t-vch-type')).toHaveText('Payment');

  // F10: List of Voucher Types; typing filters, Enter opens it.
  await press(page, 'F10');
  await expectScreen(page, 'voucher.other');
  await typeText(page, 'Journal');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-vch-type')).toHaveText('Journal');

  // F2 changes the voucher date (shown with its weekday) and the saved voucher keeps it.
  const { from } = await page.evaluate(() => (window as unknown as { __tally: Hook }).__tally.app.period);
  const [y, m] = from.split('-').map(Number) as [number, number];
  const target = `${y}-${String(m).padStart(2, '0')}-15`;
  await press(page, 'F2');
  await expect(page.getByTestId('t-date-input')).toBeFocused();
  await typeText(page, `15-${m}-${y}`);
  await press(page, 'Enter');
  await expect(page.getByTestId('t-date-input')).toHaveCount(0);
  const shown = new Date(`${target}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
  await expect(page.getByTestId('t-vch-date')).toContainText(shown.replace(' ', '-'));
  const jvNo = await voucherNumber(page);
  await focused(page, 't-vch-side-0');
  await press(page, 'Enter');
  await pick(page, 't-vch-ledger-lines-0', 'Rent', 'Rent');
  await typeText(page, '1200');
  await press(page, 'Enter');
  await press(page, 'Enter');
  await pick(page, 't-vch-ledger-lines-1', 'Advance to', 'Advance to Staff'); // Journal lists leave out cash and bank
  await press(page, 'Enter');
  await focused(page, 't-vch-narration');

  // Print preview of the voucher being entered: Alt+P → Print menu → Current; Esc closes it.
  await press(page, 'Alt+P');
  await expect(page.getByRole('menu')).toContainText('Current');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-print-preview')).toBeVisible();
  await expect(page.getByTestId('t-print-doc')).toContainText('Rent');
  await press(page, 'Esc');
  await expect(page.getByTestId('t-print-preview')).toHaveCount(0);
  await expect(page.getByTestId('t-vch')).toBeVisible();
  // Ctrl+P straight from the voucher; the ✕ closes it with the mouse.
  await press(page, 'Ctrl+P');
  await expect(page.getByTestId('t-print-preview')).toBeVisible();
  await page.getByTestId('t-print-preview').getByTestId('t-close-x').click();
  await expect(page.getByTestId('t-print-preview')).toHaveCount(0);

  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText(`Journal No. ${jvNo} saved`);
  const jv = await savedVoucher(page, companyId, 'Journal', jvNo);
  expect(jv.data.date).toBe(target);
  // The next voucher keeps the date.
  await expect(page.getByTestId('t-vch-date')).toContainText(shown.replace(' ', '-'));

  // Sales with no party: Ctrl+A refuses with a message.
  await press(page, 'F8');
  await expect(page.getByTestId('t-vch-type')).toHaveText('Sales');
  await focused(page, 't-vch-party');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('Party A/c name cannot be empty');
  await expect(page.getByTestId('t-vch')).toBeVisible();
  await expectTrialBalanced(page, companyId);
});

test('Ctrl+Enter alters the ledger in a field; a voucher type without narration asks "Accept ?" after the last line', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  // Voucher Type Journal: "Allow narration in voucher" = No.
  await page.evaluate((cid) => {
    const t = (window as unknown as { __tally: Hook }).__tally;
    const vt = t.store.list(cid, 'voucherType').find((r) => r.data.name === 'Journal')!;
    t.store.put({ ...vt, data: { ...vt.data, allowNarration: false } });
  }, companyId);

  await openVoucher(page, 'F7', 'Journal');
  const no = await voucherNumber(page);
  await expect(page.getByTestId('t-vch-narration')).toHaveCount(0);
  await press(page, 'Enter');
  await pick(page, 't-vch-ledger-lines-0', 'Rent', 'Rent');

  // Ctrl+Enter on the ledger opens Ledger Alteration; Esc returns with the voucher as it was.
  await page.getByTestId('t-vch-ledger-lines-0').focus();
  await press(page, 'Ctrl+Enter');
  await expectScreen(page, 'ledger.alter');
  await press(page, 'Esc');
  await expectScreen(page, 'voucher.entry');
  await expect(page.getByTestId('t-vch-ledger-lines-0')).toHaveValue('Rent');

  await page.getByTestId('t-vch-amount-lines-0').focus();
  await typeText(page, '750');
  await press(page, 'Enter');
  await press(page, 'Enter'); // To
  await pick(page, 't-vch-ledger-lines-1', 'Advance to', 'Advance to Staff');
  await press(page, 'Enter'); // 750 → Dr = Cr → no Narration → Accept ?
  await expect(confirmBox(page)).toContainText('Accept');
  await press(page, 'n'); // back to the voucher
  await expect(page.getByTestId('t-vch')).toBeVisible();
  await press(page, 'Ctrl+R');
  await expect(message(page)).toContainText('Narration is not allowed');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText(`Journal No. ${no} saved`);
  const jv = await savedVoucher(page, companyId, 'Journal', no);
  expectBalancedVoucher(jv);
  expect(jv.data.narration ?? '').toBe('');
});

test('Day Book: Enter alters, Alt+2 duplicates, Alt+I inserts and renumbers, Alt+X cancels, Alt+D deletes', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  const rentBefore = (await balances(page, companyId, ['Rent']))['Rent']!;

  // A Payment: Cash → Rent 1,200.
  await openVoucher(page, 'F5', 'Payment');
  const no = await voucherNumber(page);
  await pick(page, 't-vch-account', 'Cash', 'Cash');
  await pick(page, 't-vch-ledger-lines-0', 'Rent', 'Rent');
  await typeText(page, '1200');
  await press(page, 'Enter');
  await press(page, 'Enter'); // End of List
  await typeText(page, 'Shop rent');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText(`Payment No. ${no} saved`);
  const original = await savedVoucher(page, companyId, 'Payment', no);
  await press(page, 'Esc'); // the fresh voucher is untouched → back to the Gateway
  await expect(page.getByTestId('t-gateway')).toBeVisible();

  // Day Book (today): End → our voucher, Enter → alteration.
  await goTo(page, 'Day Book', 'report.daybook');
  const cursor = page.locator('[data-testid="t-daybook-table"] [aria-selected="true"]');
  await press(page, 'End');
  await expect(cursor).toHaveAttribute('data-row', original.id);
  await press(page, 'Enter');
  await expectTitle(page, 'Accounting Voucher Alteration');
  await expect(page.getByTestId('t-vch-number')).toHaveText(no);
  await expect(page.getByTestId('t-vch-account')).toHaveValue('Cash');
  await press(page, 'Enter'); // Account
  await press(page, 'Enter'); // Rent
  await focused(page, 't-vch-amount-lines-0');
  await typeText(page, '1500');
  await press(page, 'Enter');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText(`Payment No. ${no} altered`);
  await expectScreen(page, 'report.daybook');
  const altered = await savedVoucher(page, companyId, 'Payment', no);
  expect(altered.id).toBe(original.id);
  expect(altered.data.ledgerEntries.map((e) => e.amount).sort((a, b) => a - b)).toEqual([-1500, 1500]);
  expect((await balances(page, companyId, ['Rent']))['Rent']! - rentBefore).toBeCloseTo(1500, 2);

  // Alt+2 in alteration: a copy as a new voucher with the next number.
  await expect(cursor).toHaveAttribute('data-row', original.id);
  // The original carries a reconciled cheque and an IRN: the copy must not inherit them.
  await page.evaluate((id) => {
    const t = (window as unknown as { __tally: Hook }).__tally;
    const rec = t.store.get(id)! as {
      id: string;
      data: { ledgerEntries: { amount: number }[] } & Record<string, unknown>;
    };
    const ledgerEntries = rec.data.ledgerEntries.map((e) =>
      e.amount < 0
        ? {
            ...e,
            transactionType: 'Cheque',
            instrumentNo: '123456',
            instrumentDate: '2026-04-04',
            bankDate: '2026-04-05',
          }
        : e,
    );
    t.store.put({
      ...rec,
      data: { ...rec.data, ledgerEntries, eInvoice: { irn: 'IRN-ORIGINAL', ackNo: '1' } },
    });
  }, original.id);
  await press(page, 'Enter');
  await expectTitle(page, 'Accounting Voucher Alteration');
  await press(page, 'Alt+2');
  await expectTitle(page, 'Accounting Voucher Creation');
  await expect(page.getByTestId('t-vch-account')).toHaveValue('Cash');
  await expect(page.getByTestId('t-vch-ledger-lines-0')).toHaveValue('Rent');
  const dupNo = await voucherNumber(page);
  expect(Number(dupNo)).toBe(Number(no) + 1);
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText(`Payment No. ${dupNo} saved`);
  await expectScreen(page, 'report.daybook');
  const dup = await savedVoucher(page, companyId, 'Payment', dupNo);
  expect(dup.id).not.toBe(original.id);
  expect(dup.data.narration).toBe('Shop rent');
  const dupData = dup.data as unknown as { ledgerEntries: Record<string, unknown>[]; eInvoice?: unknown };
  for (const e of dupData.ledgerEntries) {
    expect(e.instrumentNo).toBeUndefined();
    expect(e.bankDate).toBeUndefined();
  }
  expect(dupData.ledgerEntries.find((e) => (e.amount as number) < 0)!.transactionType).toBe('Cheque');
  expect(dupData.eInvoice).toBeUndefined();

  // Alt+I in alteration: insert before the original; it takes its number, later ones move up.
  await press(page, 'Home');
  await press(page, 'End');
  await press(page, 'Up');
  await expect(cursor).toHaveAttribute('data-row', original.id);
  await press(page, 'Enter');
  await expectTitle(page, 'Accounting Voucher Alteration');
  await press(page, 'Alt+I');
  await expectTitle(page, 'Accounting Voucher Creation');
  await expect(page.getByTestId('t-vch-number')).toHaveText(no);
  await pick(page, 't-vch-account', 'Cash', 'Cash');
  await pick(page, 't-vch-ledger-lines-0', 'Printing', 'Printing & Stationery');
  await typeText(page, '300');
  await press(page, 'Enter');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText(`Payment No. ${no} saved`);
  await expectScreen(page, 'report.daybook');
  const numbers = await page.evaluate(
    (ids) => {
      const t = (window as unknown as { __tally: Hook }).__tally;
      return ids.map((id) => t.store.get(id)!.data.number as string);
    },
    [original.id, dup.id],
  );
  expect(numbers).toEqual([String(Number(no) + 1), String(Number(no) + 2)]);
  const inserted = (await vouchersOf(page, companyId, 'Payment')).filter((v) => v.data.number === no);
  expect(inserted).toHaveLength(1);
  expect(inserted[0]!.id).not.toBe(original.id);

  // Alt+X on the duplicate (last row): cancelled, kept with its number.
  await press(page, 'End');
  await expect(cursor).toHaveAttribute('data-row', dup.id);
  await press(page, 'Enter');
  await expectTitle(page, 'Accounting Voucher Alteration');
  await press(page, 'Alt+X');
  await expect(confirmBox(page)).toContainText('Cancel');
  await press(page, 'y');
  await expect(message(page)).toContainText('cancelled');
  await expectScreen(page, 'report.daybook');
  const cancelled = await page.evaluate(
    (id) => (window as unknown as { __tally: Hook }).__tally.store.get(id)!.data,
    dup.id,
  );
  expect(cancelled.isCancelled).toBe(true);
  expect(cancelled.number).toBe(String(Number(no) + 2));

  // Alt+D on the original: gone after "Delete ?".
  await press(page, 'End');
  await press(page, 'Up');
  await expect(cursor).toHaveAttribute('data-row', original.id);
  await press(page, 'Enter');
  await expectTitle(page, 'Accounting Voucher Alteration');
  await press(page, 'Alt+D');
  await expect(confirmBox(page)).toContainText('Delete');
  await press(page, 'y');
  await expect(message(page)).toContainText('deleted');
  await expectScreen(page, 'report.daybook');
  expect(
    await page.evaluate(
      (id) => (window as unknown as { __tally: Hook }).__tally.store.get(id) ?? null,
      original.id,
    ),
  ).toBeNull();

  // Only the inserted 300 remains in Rent/Printing; the cancelled copy has no effect.
  expect((await balances(page, companyId, ['Rent']))['Rent']! - rentBefore).toBeCloseTo(0, 2);
  await expectTrialBalanced(page, companyId);

  // Trial Balance screen: Dr total = Cr total.
  await press(page, 'Esc');
  await goTo(page, 'Trial Balance', 'report.trial-balance');
  const dr = await page.getByTestId('t-trial-balance-total-cdr').textContent();
  const cr = await page.getByTestId('t-trial-balance-total-ccr').textContent();
  expect(dr).toBeTruthy();
  expect(dr).toBe(cr);
});
