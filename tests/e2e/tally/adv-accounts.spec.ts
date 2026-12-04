/**
 * adv-accounts: Cost Centres, Budget Variance, Interest Calculations (+ Interest
 * Parameters), Sales Bills Pending and Ageing Analysis — driven from the keyboard.
 *
 *   TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts adv-accounts --output=test-results/tally-adv-accounts
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  barButton,
  expectScreen,
  expectTitle,
  openTally,
  press,
  pressAll,
  seedSample,
  topScreen,
  typeText,
} from './support';

const FY = '2026-04-01';

/** Go To (Alt+G) a screen by its label. */
async function goTo(page: Page, label: string, screenId: string) {
  await press(page, 'Alt+G');
  await expect(page.getByTestId('t-goto')).toBeVisible();
  await typeText(page, label);
  await press(page, 'Enter');
  await expect(page.getByTestId('t-goto')).toHaveCount(0);
  await expectScreen(page, screenId);
}

/**
 * Seed what the sample lacks: cost centres with allocations, a ledger used only here
 * (Promotion Expenses) with a budget, an interest party, and a Delivery Note not yet
 * invoiced. `features` switches the company features on.
 */
async function seedAdv(page: Page, companyId: string, features = true) {
  return page.evaluate(
    ({ cid, features }) => {
      type Rec = {
        id: string;
        companyId: string;
        kind: string;
        data: Record<string, unknown>;
        deleted: boolean;
        updatedAt: string;
      };
      const h = (
        window as unknown as {
          __tally: {
            store: {
              list(c: string, k: string): Rec[];
              get(id: string): Rec | undefined;
              putMany(r: Rec[]): void;
            };
          };
        }
      ).__tally;
      const store = h.store;
      const list = (k: string) => store.list(cid, k);
      const byName = (k: string, name: string) => list(k).find((r) => r.data.name === name)!;
      const company = store.get(cid)!;
      const fy = company.data.fyStart as string;
      const d = (n: number) => {
        const t = new Date(`${fy}T00:00:00Z`);
        t.setUTCDate(t.getUTCDate() + n);
        return t.toISOString().slice(0, 10);
      };
      const uid = () => crypto.randomUUID();
      const now = new Date().toISOString();
      const rec = (kind: string, data: Record<string, unknown>): Rec => ({
        id: uid(),
        companyId: cid,
        kind,
        data,
        deleted: false,
        updatedAt: now,
      });
      const ledger = (name: string, group: string, extra: Record<string, unknown> = {}) =>
        rec('ledger', {
          name,
          groupId: byName('group', group).id,
          openingBalance: 0,
          billWise: false,
          inventoryAffected: false,
          costCentresApplicable: true,
          ...extra,
        });
      const vt = (name: string) => byName('voucherType', name).id;
      const cat = list('costCategory')[0]!;
      const factory = rec('costCentre', { name: 'Factory Unit', categoryId: cat.id, parentId: null });
      const cutting = rec('costCentre', { name: 'Cutting Floor', categoryId: cat.id, parentId: factory.id });
      const office = rec('costCentre', { name: 'Head Office', categoryId: cat.id, parentId: null });
      const promo = ledger('Promotion Expenses', 'Indirect Expenses');
      const party = ledger('Interest Test Party', 'Sundry Debtors', { costCentresApplicable: false });
      const wages = byName('ledger', 'Factory Wages');
      const bank = byName('ledger', 'HDFC Bank A/c');
      const sales = byName('ledger', 'Sales A/c');
      const v = (
        type: string,
        number: string,
        date: string,
        entries: Record<string, unknown>[],
        extra: Record<string, unknown> = {},
      ) =>
        rec('voucher', {
          voucherTypeId: vt(type),
          number,
          date,
          mode: 'double-entry',
          ledgerEntries: entries.map((e) => ({ id: uid(), ...e })),
          inventoryEntries: [],
          ...extra,
        });
      const vouchers = [
        v('Payment', 'CC-1', d(9), [
          {
            ledgerId: wages.id,
            amount: 12000,
            costAllocations: [
              { costCentreId: factory.id, amount: 5000 },
              { costCentreId: cutting.id, amount: 7000 },
            ],
          },
          { ledgerId: bank.id, amount: -12000 },
        ]),
        v('Payment', 'CC-2', d(10), [
          { ledgerId: promo.id, amount: 8000, costAllocations: [{ costCentreId: office.id, amount: 8000 }] },
          { ledgerId: bank.id, amount: -8000 },
        ]),
        // Interest party: 1,00,000 Dr from 1-Apr, 40,000 received on 1-May.
        v('Journal', 'INT-1', d(0), [
          { ledgerId: party.id, amount: 100000 },
          { ledgerId: sales.id, amount: -100000 },
        ]),
        v('Receipt', 'INT-2', d(30), [
          { ledgerId: bank.id, amount: 40000 },
          { ledgerId: party.id, amount: -40000 },
        ]),
      ];
      const item = list('stockItem').find((i) => i.data.name)!;
      const debtor = byName('ledger', 'Delhi Garment Bazaar');
      const dn = rec('voucher', {
        voucherTypeId: vt('Delivery Note'),
        number: 'DN-T1',
        date: d(20),
        mode: 'inventory',
        partyLedgerId: debtor.id,
        ledgerEntries: [],
        inventoryEntries: [
          {
            id: uid(),
            stockItemId: item.id,
            godownId: null,
            qty: 4,
            rate: 250,
            amount: 1000,
            inward: false,
            trackingNo: 'DN-T1',
          },
        ],
      });
      const budget = rec('budget', {
        name: 'Annual Plan',
        parentId: null,
        from: fy,
        to: d(364),
        lines: [{ kind: 'ledger', refId: promo.id, type: 'on-nett', amount: 10000 }],
      });
      const recs: Rec[] = [factory, cutting, office, promo, party, ...vouchers, dn, budget];
      if (features) {
        const f = company.data.features as Record<string, boolean>;
        recs.unshift({
          ...company,
          data: { ...company.data, features: { ...f, costCentres: true, budgets: true, interest: true } },
        });
      }
      store.putMany(recs);
      return { party: party.id, item: item.data.name as string };
    },
    { cid: companyId, features },
  );
}

async function setup(page: Page, features = true) {
  await openTally(page);
  const { companyId } = await seedSample(page, { fyStart: FY });
  const seeded = await seedAdv(page, companyId, features);
  return { companyId, ...seeded };
}

function row(page: Page, text: string) {
  return topScreen(page).locator('[data-row]').filter({ hasText: text });
}

test('feature off: the report offers F11 Company Features', async ({ page }) => {
  await setup(page, false);
  await goTo(page, 'Cost Centres', 'report.cost-centres');
  await expect(page.getByTestId('t-aa-feature-off')).toContainText('Enable Cost Centres');
  await expect(barButton(page, 'F11')).toBeVisible();
  await press(page, 'F11');
  await expectScreen(page, 'features');
});

test('cost centres: Display More Reports → Category Summary → break-up → vouchers → voucher', async ({
  page,
}) => {
  await setup(page);
  // Gateway > Display More Reports > Statements of Accounts > Cost Centres
  await pressAll(page, 'd', 's', 'c');
  await expectScreen(page, 'report.cost-centres');
  await expect(page.getByTestId('t-aa-cost-menu')).toBeVisible();
  await press(page, 'c');
  await expectTitle(page, 'Category Summary');
  const summary = topScreen(page).getByTestId('t-aa-category-table');
  await expect(row(page, 'Primary Cost Category')).toContainText('20,000.00');
  await expect(row(page, 'Factory Unit')).toContainText('12,000.00 Dr');
  await expect(row(page, 'Cutting Floor')).toContainText('7,000.00');
  await expect(row(page, 'Head Office')).toContainText('8,000.00 Dr');
  await expect(summary.locator('.t-report-foot')).toContainText('20,000.00');
  // First centre row (Factory Unit) has the cursor: Enter → ledger-wise break-up.
  await expect(row(page, 'Factory Unit')).toHaveClass(/is-active/);
  await press(page, 'Enter');
  await expectTitle(page, 'Cost Centre Break-up');
  await expect(page.getByTestId('t-aa-centre-name')).toHaveText('Factory Unit');
  await expect(row(page, 'Factory Wages')).toContainText('12,000.00');
  await press(page, 'Enter');
  await expectTitle(page, 'Cost Centre Vouchers');
  await expect(topScreen(page).locator('[data-row]')).toHaveCount(2);
  await expect(topScreen(page)).toContainText('Cutting Floor');
  await press(page, 'Enter');
  await expectScreen(page, 'voucher.entry');
  await press(page, 'Esc');
  await expectTitle(page, 'Cost Centre Vouchers');
  await pressAll(page, 'Esc', 'Esc');
  await expectTitle(page, 'Category Summary');
  // Ledger Break-up from the menu: pick a ledger by typing.
  await press(page, 'Esc');
  await press(page, 'l');
  await expect(page.getByTestId('t-aa-pick-ledger')).toBeVisible();
  await typeText(page, 'Promotion');
  await press(page, 'Enter');
  await expectTitle(page, 'Ledger Break-up');
  await expect(page.getByTestId('t-aa-breakup-name')).toHaveText('Promotion Expenses');
  await expect(row(page, 'Head Office')).toContainText('8,000.00');
});

test('budget variance: pick a budget, variance and drill to Ledger Vouchers', async ({ page }) => {
  await setup(page);
  await goTo(page, 'Budget Variance', 'report.budgets');
  await expect(page.getByTestId('t-aa-pick-budget')).toBeVisible();
  await typeText(page, 'Annual');
  await press(page, 'Enter');
  await expectTitle(page, 'Budget Variance');
  await expect(page.getByTestId('t-aa-budget-name')).toHaveText('Annual Plan');
  // Budget 10,000 Dr; actual 8,000 Dr; variance 2,000 Cr = −20 %
  const line = row(page, 'Promotion Expenses');
  await expect(line).toContainText('10,000.00 Dr');
  await expect(line).toContainText('8,000.00 Dr');
  await expect(line).toContainText('2,000.00 Cr');
  await expect(line).toContainText('(-)20.00 %');
  // Ctrl+E exports the variance as CSV.
  await press(page, 'Ctrl+E');
  await expect(page.getByTestId('t-export-dialog-format')).toBeFocused();
  await typeText(page, 'csv');
  await press(page, 'Enter');
  const download = page.waitForEvent('download');
  await press(page, 'Ctrl+A');
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^Budget-Variance.*\.csv$/);
  const csv = readFileSync((await file.path())!, 'utf8');
  expect(csv).toContain('Promotion Expenses');
  expect(csv).toContain('On Nett Transactions');
  await expectScreen(page, 'report.budgets');
  await press(page, 'Enter');
  await expectScreen(page, 'report.ledger-vouchers');
  await press(page, 'Esc');
  await expectTitle(page, 'Budget Variance');
});

test('interest: set parameters from the keyboard, then Ledger Interest and Interest Receivable', async ({
  page,
}) => {
  await setup(page);
  await goTo(page, 'Interest Parameters', 'utility.interest-params');
  await typeText(page, 'Interest Test');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-aa-params-ledger')).toHaveText('Interest Test Party');
  await expect(page.getByTestId('t-aa-int-active')).toBeFocused();
  await press(page, 'y');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-aa-int-rate')).toBeFocused();
  await typeText(page, '18');
  await press(page, 'Ctrl+A');
  await expectScreen(page, 'gateway');
  const saved = await page.evaluate(() => {
    const h = (
      window as unknown as {
        __tally: {
          store: { list(c: string, k: string): { data: Record<string, unknown> }[] };
          app: { companyId: string };
        };
      }
    ).__tally;
    const l = h.store.list(h.app.companyId, 'ledger').find((x) => x.data.name === 'Interest Test Party')!;
    return { on: l.data.interestApplicable, rate: l.data.interestRate, per: l.data.interestPer };
  });
  expect(saved).toEqual({ on: true, rate: 18, per: '365-day-year' });

  await goTo(page, 'Ledger Interest', 'report.interest');
  await typeText(page, 'Interest Test');
  await press(page, 'Enter');
  await expectTitle(page, 'Ledger Interest');
  await expect(page.getByTestId('t-aa-interest-params')).toContainText('18.00 % per 365-day Year');
  // 1-Apr–30-Apr: 1,00,000 × 18 % × 30 / 365 = 1,479.45; 1-May–31-Mar: 60,000 × 18 % × 335 / 365 = 9,912.33
  const table = topScreen(page).getByTestId('t-aa-ledger-interest-table');
  await expect(table.locator('[data-row]')).toHaveCount(2);
  await expect(table.locator('[data-row]').first()).toContainText('1,479.45');
  await expect(table.locator('[data-row]').nth(1)).toContainText('335');
  await expect(table.locator('.t-report-foot')).toContainText('11,391.78');
  // F6 opens the parameters of this ledger.
  await press(page, 'F6');
  await expectScreen(page, 'utility.interest-params');
  await expect(page.getByTestId('t-aa-params-ledger')).toHaveText('Interest Test Party');
  await press(page, 'Esc');
  await expectTitle(page, 'Ledger Interest');

  await goTo(page, 'Interest Receivable', 'report.interest');
  await expect(row(page, 'Interest Test Party')).toContainText('11,391.78');
  await press(page, 'Enter');
  await expectTitle(page, 'Ledger Interest');
});

test('sales bills pending: undelivered note listed party-wise, Enter opens it', async ({ page }) => {
  const { item } = await setup(page);
  await goTo(page, 'Sales Bills Pending', 'report.bills-pending');
  const line = row(page, 'DN-T1');
  await expect(line).toContainText(item);
  await expect(line).toContainText('To Bill');
  await expect(line).toContainText('1,000.00');
  await expect(row(page, 'Delhi Garment Bazaar').first()).toBeVisible();
  await line.click();
  await press(page, 'Enter');
  await expectScreen(page, 'voucher.entry');
  await press(page, 'Esc');
  await expectScreen(page, 'report.bills-pending');
  // F4 switches to Purchase Bills Pending.
  await press(page, 'F4');
  await expectTitle(page, 'Purchase Bills Pending');
});

test('ageing analysis: party buckets, drill to bills, F12 basis, F4 payables', async ({ page }) => {
  await setup(page);
  await goTo(page, 'Ageing Analysis (Bills)', 'report.outstanding-ageing');
  await expectTitle(page, 'Ageing Analysis: Receivables');
  const table = topScreen(page).getByTestId('t-aa-ageing-table');
  await expect(table).toContainText('0-30 days');
  await expect(table).toContainText('> 180 days');
  await expect(table.locator('[data-row]').first()).toBeVisible();
  await expect(topScreen(page).getByTestId('t-aa-ageing-basis')).toHaveText('Ageing by Bill Date');
  await press(page, 'Enter');
  await expectTitle(page, 'Ageing Analysis: Ledger');
  await expect(table.locator('[data-row]').first()).toBeVisible();
  await press(page, 'F12');
  await expect(page.getByTestId('t-aa-ageing-config')).toBeVisible();
  await typeText(page, 'Due');
  await press(page, 'Enter');
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-aa-ageing-config')).toHaveCount(0);
  await expect(topScreen(page).getByTestId('t-aa-ageing-basis')).toHaveText('Ageing by Due Date');
  await press(page, 'Esc');
  await expectTitle(page, 'Ageing Analysis: Receivables');
  await press(page, 'F4');
  await expectTitle(page, 'Ageing Analysis: Payables');
  // Outstandings → F6: Ageing opens the same report.
  await press(page, 'Esc');
  await goTo(page, 'Bills Receivable', 'report.outstanding');
  await expect(barButton(page, 'F6')).toContainText('Ageing');
  await press(page, 'F6');
  await expectTitle(page, 'Ageing Analysis: Receivables');
});
