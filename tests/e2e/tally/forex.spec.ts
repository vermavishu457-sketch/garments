/**
 * forex: TallyPrime multi-currency — Rates of Exchange, a USD customer, an export invoice in
 * dollars, a receipt at another rate (the Forex Gain/Loss line appears by itself), the
 * Unadjusted Forex Gain/Loss report and its "Adjust Forex" journal. Keyboard only.
 *
 *   TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts forex --workers=2 --output=test-results/tally-forex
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

const FY = '2026-04-01';

interface Entry {
  ledgerId: string;
  amount: number;
  forex?: { currencyId: string; amount: number; rate: number };
  isForexGain?: boolean;
  billAllocations?: {
    type: string;
    name: string;
    amount: number;
    forex?: { currencyId: string; amount: number; rate: number };
  }[];
}
interface Vch {
  id: string;
  data: { number: string; voucherTypeId: string; ledgerEntries: Entry[]; partyLedgerId?: string | null };
}

type Rec = {
  id: string;
  companyId: string;
  kind: string;
  data: Record<string, unknown>;
  deleted: boolean;
  updatedAt: string;
};
type Hook = {
  store: {
    list(c: string, k: string): Rec[];
    get(id: string): Rec | undefined;
    putMany(r: Rec[]): void;
  };
  app: { date: string };
};

const focused = (page: Page, testId: string) => expect(page.getByTestId(testId)).toBeFocused();

async function pick(page: Page, testId: string, typed: string, full: string) {
  await focused(page, testId);
  await typeText(page, typed);
  await expect(listPopup(page)).toContainText(full);
  await press(page, 'Enter');
  await expect(page.getByTestId(testId)).toHaveValue(full);
}

async function goTo(page: Page, label: string, screen: string) {
  await press(page, 'Alt+G');
  await expect(page.getByTestId('t-goto')).toBeVisible();
  await typeText(page, label);
  await press(page, 'Enter');
  await expectScreen(page, screen);
}

/** Multi-currency on, US Dollar with rates, a USD export customer. Returns ids. */
async function seedForex(page: Page, companyId: string) {
  return page.evaluate((cid) => {
    const h = (window as unknown as { __tally: Hook }).__tally;
    const now = new Date().toISOString();
    const company = h.store.get(cid)!;
    const features = {
      ...(company.data.features as Record<string, unknown>),
      multiCurrency: true,
      billWise: true,
    };
    const usd: Rec = {
      id: crypto.randomUUID(),
      companyId: cid,
      kind: 'currency',
      deleted: false,
      updatedAt: now,
      data: {
        symbol: '$',
        formalName: 'US Dollar',
        isoCode: 'USD',
        decimals: 2,
        rates: [{ date: '2026-04-01', standard: 83, selling: 83.25, buying: 82.75 }],
      },
    };
    const debtors = h.store.list(cid, 'group').find((g) => g.data.name === 'Sundry Debtors')!;
    const acme: Rec = {
      id: crypto.randomUUID(),
      companyId: cid,
      kind: 'ledger',
      deleted: false,
      updatedAt: now,
      data: {
        name: 'Acme Inc',
        groupId: debtors.id,
        openingBalance: 0,
        billWise: true,
        inventoryAffected: false,
        costCentresApplicable: false,
        currencyId: usd.id,
        country: 'United States',
        gstRegistrationType: 'overseas',
      },
    };
    h.store.putMany([{ ...company, data: { ...company.data, features } }, usd, acme]);
    return { usd: usd.id, acme: acme.id };
  }, companyId);
}

async function vouchersOf(page: Page, companyId: string, typeName: string): Promise<Vch[]> {
  return page.evaluate(
    ([cid, name]) => {
      const h = (window as unknown as { __tally: Hook }).__tally;
      const vt = h.store.list(cid, 'voucherType').find((v) => v.data.name === name)!;
      return h.store.list(cid, 'voucher').filter((v) => v.data.voucherTypeId === vt.id) as unknown as Vch[];
    },
    [companyId, typeName] as const,
  );
}

async function ledgerId(page: Page, companyId: string, name: string): Promise<string | undefined> {
  return page.evaluate(
    ([cid, n]) =>
      (window as unknown as { __tally: Hook }).__tally.store
        .list(cid, 'ledger')
        .find((r) => r.data.name === n)?.id,
    [companyId, name] as const,
  );
}

/** Export invoice: Acme Inc, Rate of Exchange 80, 100 m Cotton Poplin Fabric @ $10 → $1,000 = ₹80,000, no GST (LUT). */
async function exportInvoice(page: Page): Promise<string> {
  await press(page, 'v');
  await expect(page.getByTestId('t-vch')).toBeVisible();
  await press(page, 'F8');
  await expect(page.getByTestId('t-vch-type')).toHaveText('Sales');
  const no = ((await page.getByTestId('t-vch-number').textContent()) ?? '').trim();
  await pick(page, 't-vch-party', 'Acme', 'Acme Inc');
  // Forex party: Rate of Exchange (selling rate of Rates of Exchange) comes next.
  await focused(page, 't-vch-forex-rate');
  await expect(page.getByTestId('t-vch-forex-rate')).toHaveValue('83.2500');
  await typeText(page, '80');
  await press(page, 'Enter');
  await focused(page, 't-vch-item-ledger');
  await press(page, 'Enter');
  await pick(page, 't-vch-item-0', 'Cotton Pop', 'Cotton Poplin Fabric');
  if (await page.getByTestId('t-vch-godown-0').count()) {
    await focused(page, 't-vch-godown-0');
    await press(page, 'Enter');
  }
  await focused(page, 't-vch-qty-0');
  await typeText(page, '100');
  await press(page, 'Enter');
  await focused(page, 't-vch-rate-0');
  await typeText(page, '$10');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-vch-rate-0')).toHaveValue('800.00');
  await expect(page.getByTestId('t-vch-item-amount-0')).toHaveValue('80,000.00');
  await press(page, 'Enter');
  await focused(page, 't-vch-item-1');
  await press(page, 'Enter'); // ♦ End of List: export under LUT → no GST rows
  await focused(page, 't-vch-ledger-inv-0');
  await expect(page.getByTestId('t-vch-ledger-inv-0')).toHaveValue('');
  await expect(page.getByTestId('t-vch-forex-total')).toContainText('$ 1,000.00');
  await press(page, 'Enter'); // ♦ End of List → bill-wise of the party
  await expect(page.getByTestId('t-bill-type-0')).toHaveValue('New Ref');
  await press(page, 'Ctrl+A');
  await focused(page, 't-vch-narration');
  await typeText(page, 'Export under LUT');
  await press(page, 'Enter');
  await expect(confirmBox(page)).toContainText('Accept');
  await press(page, 'y');
  await expect(message(page)).toContainText('saved');
  return no;
}

test.describe('forex (multi-currency)', () => {
  test('Rates of Exchange: Go To, type the rates of the day, Ctrl+A saves them on the currency', async ({
    page,
  }) => {
    await openTally(page);
    const { companyId } = await seedSample(page, { fyStart: FY });
    const ids = await seedForex(page, companyId);
    await goTo(page, 'Rates of Exchange', 'forex.rates');
    await expectTitle(page, 'Rates of Exchange');
    await expect(page.getByTestId('t-fx-rates-table')).toContainText('US Dollar');
    await focused(page, 't-fx-rate-standard-0');
    await typeText(page, '84.5');
    await press(page, 'Enter');
    await focused(page, 't-fx-rate-selling-0');
    await typeText(page, '84.75');
    await press(page, 'Enter');
    await focused(page, 't-fx-rate-buying-0');
    await typeText(page, '84.25');
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('Rates of Exchange saved');
    const today = await page.evaluate(() => (window as unknown as { __tally: Hook }).__tally.app.date);
    const rates = await page.evaluate(
      (id) => (window as unknown as { __tally: Hook }).__tally.store.get(id)!.data.rates,
      ids.usd,
    );
    expect(rates).toEqual([
      { date: '2026-04-01', standard: 83, selling: 83.25, buying: 82.75 },
      { date: today, standard: 84.5, selling: 84.75, buying: 84.25 },
    ]);
    // F2 to another date shows that date's own rates (none) — Esc goes back without asking.
    await press(page, 'Esc');
    await expect(page.getByTestId('t-gateway')).toBeVisible();
  });

  test('USD customer: export invoice in $, receipt at another rate adds the Forex Gain/Loss line', async ({
    page,
  }) => {
    await openTally(page);
    const { companyId } = await seedSample(page, { fyStart: FY });
    const ids = await seedForex(page, companyId);

    const invNo = await exportInvoice(page);
    const sales = (await vouchersOf(page, companyId, 'Sales')).find((v) => v.data.number === invNo)!;
    const party = sales.data.ledgerEntries.find((e) => e.ledgerId === ids.acme)!;
    expect(party).toMatchObject({
      amount: 80000,
      forex: { currencyId: ids.usd, amount: 1000, rate: 80 },
      billAllocations: [
        expect.objectContaining({
          type: 'new',
          name: invNo,
          amount: 80000,
          forex: expect.objectContaining({ amount: 1000 }),
        }),
      ],
    });
    expect(sales.data.ledgerEntries).toHaveLength(2); // party + Sales A/c: no GST

    // Receipt (single entry): $400 @ 82 against the invoice.
    await press(page, 'F6');
    await expect(page.getByTestId('t-vch-type')).toHaveText('Receipt');
    await pick(page, 't-vch-account', 'HDFC', 'HDFC Bank A/c');
    await pick(page, 't-vch-ledger-lines-0', 'Acme', 'Acme Inc');
    await focused(page, 't-vch-amount-lines-0');
    await typeText(page, '$400@82');
    await expect(page.getByTestId('t-vch-total')).toHaveText('32,800.00');
    await press(page, 'Enter');
    // Bill-wise in dollars: Agst Ref the invoice.
    await expect(page.getByTestId('t-fx-billwise')).toBeVisible();
    await expect(page.getByTestId('t-fx-bill-upto')).toContainText('$ 400.00 Cr');
    await expect(page.getByTestId('t-fx-bill-type-0')).toHaveValue('Agst Ref');
    await press(page, 'Enter');
    await focused(page, 't-fx-bill-name-0');
    await expect(page.getByTestId('t-fx-billwise')).toContainText('$ 1,000.00 Dr');
    await press(page, 'Enter');
    await expect(page.getByTestId('t-fx-bill-amount-0')).toHaveValue('400.00');
    await press(page, 'Ctrl+A');
    await expect(page.getByTestId('t-fx-billwise')).toHaveCount(0);
    // Party at the bill's rate (₹32,000) + Forex Gain/Loss ₹800 = the ₹32,800 received.
    await expect(page.getByTestId('t-vch-amount-lines-0')).toHaveValue('32,000.00');
    await expect(page.getByTestId('t-vch-ledger-lines-1')).toHaveValue('Forex Gain/Loss');
    await expect(page.getByTestId('t-vch-amount-lines-1')).toHaveValue('800.00');
    await expect(page.getByTestId('t-vch-total')).toHaveText('32,800.00');
    await expect(page.getByTestId('t-vch-forex-line').first()).toContainText('$ 400.00 @ ₹ 82.00/$');
    // The cursor skips the gain line: next is the empty line (End of List).
    await focused(page, 't-vch-ledger-lines-2');
    await press(page, 'Enter');
    // End of List → Bank Allocations of the HDFC account (₹32,800 received).
    await expect(page.getByTestId('t-bankalloc')).toContainText('32,800.00');
    await press(page, 'Ctrl+A');
    await expect(page.getByTestId('t-bankalloc')).toHaveCount(0);
    await focused(page, 't-vch-narration');
    await press(page, 'Enter');
    await expect(confirmBox(page)).toContainText('Accept');
    await press(page, 'y');
    await expect(message(page)).toContainText('saved');

    const gainId = await ledgerId(page, companyId, 'Forex Gain/Loss');
    expect(gainId).toBeTruthy();
    const receipt = (await vouchersOf(page, companyId, 'Receipt')).at(-1)!;
    const byLedger = Object.fromEntries(receipt.data.ledgerEntries.map((e) => [e.ledgerId, e]));
    expect(byLedger[ids.acme]).toMatchObject({
      amount: -32000,
      forex: { currencyId: ids.usd, amount: -400, rate: 82 },
      billAllocations: [expect.objectContaining({ type: 'agst', name: invNo, amount: -32000 })],
    });
    expect(byLedger[gainId!]).toMatchObject({ amount: -800, isForexGain: true });
    expect(receipt.data.ledgerEntries.reduce((s, e) => s + e.amount, 0)).toBeCloseTo(0, 2);

    // Unadjusted Forex Gain/Loss: $600 still due, book ₹48,000, revalued at the standard rate 83 → ₹49,800.
    await press(page, 'Esc');
    await expect(page.getByTestId('t-gateway')).toBeVisible();
    await goTo(page, 'Forex Gain/Loss', 'report.forex-gain-loss');
    const report = page.getByTestId('t-fx-gain-loss');
    await expect(report).toContainText('Acme Inc');
    await expect(report).toContainText('$ 600.00 Dr');
    await expect(report).toContainText('48,000.00 Dr');
    await expect(report).toContainText('49,800.00 Dr');
    await expect(report).toContainText('1,800.00');
    // Alt+J: Adjust Forex → Journal Dr Acme 1,800 / Cr Forex Gain/Loss 1,800.
    await press(page, 'Alt+J');
    await expect(confirmBox(page)).toContainText('Adjust Forex Gain/Loss');
    await press(page, 'y');
    await expect(message(page)).toContainText('Journal No.');
    const jv = (await vouchersOf(page, companyId, 'Journal')).at(-1)!;
    expect(jv.data.ledgerEntries.map((e) => [e.ledgerId, e.amount])).toEqual([
      [ids.acme, 1800],
      [gainId, -1800],
    ]);
    // Nothing left to adjust: the gain column is empty now.
    await expect(page.locator('[data-testid="t-fx-gain-loss"] .t-report-foot')).not.toContainText('1,800.00');
    // Enter drills into Ledger Vouchers of the party.
    await press(page, 'Enter');
    await expectScreen(page, 'report.ledger-vouchers');
  });

  test('Ledger in a foreign currency: Currency of ledger, opening balance typed as "$500 @ 80"', async ({
    page,
  }) => {
    await openTally(page);
    const { companyId } = await seedSample(page, { fyStart: FY });
    const ids = await seedForex(page, companyId);
    await page.evaluate(() =>
      (window as unknown as { __tally: { nav: { push(s: string): void } } }).__tally.nav.push(
        'ledger.create',
      ),
    );
    await focused(page, 't-ledger-name');
    await typeText(page, 'EEFC USD A/c');
    await press(page, 'Enter');
    await press(page, 'Enter'); // (alias)
    await pick(page, 't-ledger-under', 'Bank Acc', 'Bank Accounts');
    // Currency of ledger: the base currency or a Currency master.
    await focused(page, 't-ledger-currency');
    await expect(page.getByTestId('t-ledger-currency')).toHaveValue('₹ (INR)');
    await typeText(page, '$');
    await expect(listPopup(page)).toContainText('US Dollar');
    await press(page, 'Enter');
    await expect(page.getByTestId('t-ledger-currency')).toHaveValue('$');
    await page.getByTestId('t-ledger-opening').focus();
    await typeText(page, '$500 @ 80');
    await expect(page.getByTestId('t-ledger-opening-forex')).toContainText(
      '$ 500.00 @ ₹ 80.00/$ = ₹ 40,000.00',
    );
    await press(page, 'Ctrl+A');
    await expect(message(page)).toContainText('created');
    const led = await page.evaluate(
      (cid) =>
        (window as unknown as { __tally: Hook }).__tally.store
          .list(cid, 'ledger')
          .find((l) => l.data.name === 'EEFC USD A/c')?.data,
      companyId,
    );
    expect(led).toMatchObject({
      currencyId: ids.usd,
      openingBalance: 40000,
      openingForex: { amount: 500, rate: 80 },
    });
  });
});
