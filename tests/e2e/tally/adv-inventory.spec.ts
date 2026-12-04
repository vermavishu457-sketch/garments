/**
 * Advanced inventory (adv-inventory): Stock Query, batches, price levels / price lists,
 * Bill of Materials — driven from the keyboard like TallyPrime.
 *
 *   TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts adv-inventory --workers=2 --output=test-results/tally-adv-inventory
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
  topScreen,
  typeText,
  withTally,
} from './support';

const focused = (page: Page, testId: string) => expect(page.getByTestId(testId)).toBeFocused();

async function pushScreen(page: Page, screen: string, params: Record<string, unknown> = {}) {
  await page.evaluate(
    ([s, p]) =>
      (window as unknown as { __tally: { nav: { push(s: string, p: unknown): void } } }).__tally.nav.push(
        s,
        p,
      ),
    [screen, params] as const,
  );
}

/** Back to the Gateway (as after several Esc). */
async function home(page: Page) {
  await page.evaluate(() => (window as unknown as { __tally: { nav: { home(): void } } }).__tally.nav.home());
  await expect(page.getByTestId('t-gateway')).toBeVisible();
}

async function idByName(page: Page, companyId: string, kind: string, name: string): Promise<string> {
  return withTally(
    page,
    (t, a: { companyId: string; kind: string; name: string }) =>
      t.store.list(a.companyId, a.kind).find((r) => r.data.name === a.name)!.id,
    { companyId, kind, name },
  );
}

/** Switch company features on directly (the F11 screen itself is covered by the price-level test). */
async function enableFeatures(page: Page, companyId: string, features: Record<string, boolean>) {
  await withTally(
    page,
    (t, a: { companyId: string; features: Record<string, boolean> }) => {
      const c = t.store.get(a.companyId)!;
      t.store.putMany([
        { ...c, data: { ...c.data, features: { ...(c.data.features as object), ...a.features } } },
      ]);
    },
    { companyId, features },
  );
}

async function record(page: Page, id: string): Promise<Record<string, unknown>> {
  return withTally(page, (t, a: string) => t.store.get(a)!.data, id);
}

/** Go To (Alt+G): type and Enter. */
async function goTo(page: Page, text: string) {
  await press(page, 'Alt+G');
  await typeText(page, text);
  await press(page, 'Enter');
}

async function noteHeader(page: Page, party: string) {
  await focused(page, 't-ivch-party');
  await typeText(page, party);
  await press(page, 'Enter');
  if (await page.getByTestId('t-ivch-orders').count()) {
    await focused(page, 't-ivch-orders');
    await press(page, 'Enter');
  }
  await focused(page, 't-ivch-reference');
  await press(page, 'Enter');
}

test('Stock Query: Go To picker, details, F4, Enter opens a voucher; Alt+S from a voucher item line', async ({
  page,
}) => {
  await openTally(page);
  await seedSample(page);

  await goTo(page, 'Stock Query');
  await expectScreen(page, 'report.stock-query');
  await expectTitle(page, 'Select Stock Item');
  await typeText(page, 'Polo');
  await expect(listPopup(page)).toContainText('Polo T-Shirt');
  await press(page, 'Enter');
  await expectTitle(page, 'Stock Query');
  await expect(page.getByTestId('t-sq-item')).toHaveText('Polo T-Shirt');
  await expect(page.getByTestId('t-sq-details')).toContainText('Finished Goods');
  await expect(page.getByTestId('t-sq-details')).toContainText('Pcs');
  await expect(page.getByTestId('t-sq-godowns')).toBeVisible();
  await expect(page.getByTestId('t-sq-purchases')).toBeVisible();

  // Enter on the highlighted sale opens that voucher; Esc comes back.
  const sales = page.locator('[data-testid="t-sq-sales"] tbody tr');
  if (await sales.count()) {
    await expect(page.locator('.t-sq-table tr.is-active')).toHaveCount(1);
    await press(page, 'Enter');
    await expectScreen(page, 'voucher.entry');
    await press(page, 'Esc');
    await expectScreen(page, 'report.stock-query');
  }

  // F4: another item.
  await press(page, 'F4');
  await expect(page.getByTestId('t-select-dialog')).toBeVisible();
  await typeText(page, 'Kids T');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-sq-item')).toHaveText('Kids T-Shirt');
  await press(page, 'Esc');
  await expect(page.getByTestId('t-gateway')).toBeVisible();

  // Alt+S on the item line of a Delivery Note.
  await pushScreen(page, 'voucher.entry', { base: 'Delivery Note' });
  await expect(page.getByTestId('t-ivch')).toBeVisible();
  await noteHeader(page, 'Mumbai Fa');
  await focused(page, 't-ivch-source-item-0');
  await typeText(page, 'Polo');
  await press(page, 'Enter');
  await press(page, 'Alt+S');
  await expectScreen(page, 'report.stock-query');
  await expect(page.getByTestId('t-sq-item')).toHaveText('Polo T-Shirt');
  await press(page, 'Esc');
  await expect(page.getByTestId('t-ivch')).toBeVisible();
});

test('Batches: new batch with expiry on a Receipt Note, picked from List of Active Batches on a Delivery Note, Batch Summary', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  await enableFeatures(page, companyId, { batches: true });
  const poplin = await idByName(page, companyId, 'stockItem', 'Cotton Poplin Fabric');

  // Stock Item alteration: "Maintain in batches" and "Use expiry dates".
  await pushScreen(page, 'stockItem.alter', { id: poplin });
  await page.getByTestId('t-inv-batchwise').focus();
  await press(page, 'y');
  await page.getByTestId('t-inv-use-expiry').focus();
  await press(page, 'y');
  // The opening stock is a batch too: its expiry date.
  await page.getByTestId('t-inv-open-expiry').focus();
  await typeText(page, '30-6-2031');
  await press(page, 'Ctrl+A');
  await expect.poll(async () => (await record(page, poplin)).batchWise).toBe(true);
  expect((await record(page, poplin)).useExpiry).toBe(true);
  expect((await record(page, poplin)).openingExpiryDate).toBe('2031-06-30');
  await expect(page.getByTestId('t-gateway')).toBeVisible();

  // Receipt Note: a new batch number (New Number) with its expiry date.
  await pushScreen(page, 'voucher.entry', { base: 'Receipt Note' });
  await expect(page.getByTestId('t-ivch')).toBeVisible();
  await noteHeader(page, 'Shah Fab');
  await focused(page, 't-ivch-source-item-0');
  await typeText(page, 'Cotton Pop');
  await press(page, 'Enter');
  await focused(page, 't-ivch-source-batch-0');
  await expect(listPopup(page)).toContainText('List of Batches');
  await expect(listPopup(page)).toContainText('New Number');
  await typeText(page, 'LOT-A');
  await press(page, 'Enter');
  await focused(page, 't-ivch-source-batch-0-expiry');
  await typeText(page, '31-12-2030');
  await press(page, 'Enter');
  await focused(page, 't-ivch-source-godown-0');
  await typeText(page, 'Fact');
  await press(page, 'Enter');
  await focused(page, 't-ivch-source-qty-0');
  await typeText(page, '50');
  await press(page, 'Enter');
  await typeText(page, '90');
  await press(page, 'Enter');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('Receipt Note No.');

  type Vch = {
    data: {
      inventoryEntries: {
        stockItemId: string;
        batch?: string;
        expiryDate?: string;
        qty: number;
        inward: boolean;
      }[];
    };
  };
  const entriesOf = async (typeName: string) =>
    withTally(
      page,
      (t, a: { companyId: string; typeName: string }) => {
        const vt = t.store.list(a.companyId, 'voucherType').find((v) => v.data.name === a.typeName)!;
        return t.store
          .list(a.companyId, 'voucher')
          .filter((v) => v.data.voucherTypeId === vt.id) as unknown as Vch[];
      },
      { companyId, typeName },
    );
  const rn = (await entriesOf('Receipt Note'))
    .flatMap((v) => v.data.inventoryEntries)
    .find((e) => e.batch === 'LOT-A');
  expect(rn).toMatchObject({
    stockItemId: poplin,
    batch: 'LOT-A',
    expiryDate: '2030-12-31',
    qty: 50,
    inward: true,
  });

  // Delivery Note: the batch comes from the List of Active Batches (expiry copied).
  await press(page, 'Esc');
  await pushScreen(page, 'voucher.entry', { base: 'Delivery Note' });
  await expect(page.getByTestId('t-ivch-type')).toHaveText('Delivery Note');
  await noteHeader(page, 'Mumbai Fa');
  await focused(page, 't-ivch-source-item-0');
  await typeText(page, 'Cotton Pop');
  await press(page, 'Enter');
  await focused(page, 't-ivch-source-batch-0');
  await expect(listPopup(page)).toContainText('List of Active Batches');
  await expect(listPopup(page)).toContainText('LOT-A');
  await expect(listPopup(page)).toContainText('Primary Batch');
  await expect(listPopup(page)).toContainText('Exp 30-Jun-31');
  await expect(listPopup(page)).not.toContainText('New Number');
  await typeText(page, 'LOT');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-ivch-source-batch-0')).toHaveValue('LOT-A');
  await focused(page, 't-ivch-source-godown-0');
  await typeText(page, 'Fact');
  await press(page, 'Enter');
  await typeText(page, '20');
  await press(page, 'Enter');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('Delivery Note No.');
  const dn = (await entriesOf('Delivery Note'))
    .flatMap((v) => v.data.inventoryEntries)
    .find((e) => e.batch === 'LOT-A');
  expect(dn).toMatchObject({ batch: 'LOT-A', expiryDate: '2030-12-31', qty: 20, inward: false });

  // Batch Summary (Go To): LOT-A closes at 30 Mtr; Enter → its vouchers.
  await press(page, 'Esc');
  await goTo(page, 'Batch Summary');
  await expectScreen(page, 'report.batch-summary');
  const lot = page.locator('[data-testid="t-batch-table"] [data-row*="LOT-A"]');
  await expect(lot).toContainText('30.00 Mtr');
  await expect(lot).toContainText('31-Dec-30');
  for (let i = 0; i < 6; i++) {
    if (await lot.getAttribute('aria-selected')) break;
    await press(page, 'Down');
  }
  await expect(lot).toHaveAttribute('aria-selected', 'true');
  await press(page, 'Enter');
  await expectScreen(page, 'report.batch-vouchers');
  const rows = page.locator('[data-testid="t-batch-vouchers-table"] [role="row"]');
  await expect(rows).toHaveCount(3); // opening + receipt + delivery
  await expect(rows.nth(1)).toContainText('Receipt Note');
  await expect(rows.nth(2)).toContainText('30.00 Mtr');
  await press(page, 'Esc');
  await expectScreen(page, 'report.batch-summary');
});

test('Price levels (F11), Price List (Stock Group) slabs, Party Price Levels and the Sales invoice rate', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);

  // F11: Enable multiple Price Levels.
  await press(page, 'F11');
  await expectScreen(page, 'features');
  await page.getByTestId('t-feature-priceLevels').focus();
  await press(page, 'y');
  await press(page, 'Ctrl+A');
  await expect
    .poll(async () => ((await record(page, companyId)).features as { priceLevels?: boolean }).priceLevels)
    .toBe(true);

  // Price Levels: Wholesale, Retail.
  await goTo(page, 'Price Levels');
  await expectScreen(page, 'priceLevels.edit');
  await focused(page, 't-price-level-0');
  await typeText(page, 'Wholesale');
  await press(page, 'Enter');
  await focused(page, 't-price-level-1');
  await typeText(page, 'Retail');
  await press(page, 'Enter');
  await focused(page, 't-price-level-2');
  await press(page, 'Enter');
  await expect(confirmBox(page)).toContainText('Accept');
  await press(page, 'y');
  await expect.poll(async () => (await record(page, companyId)).priceLevels).toEqual(['Wholesale', 'Retail']);

  // List of Masters → Price List (Stock Group).
  await press(page, 'c');
  await typeText(page, 'Price List');
  await press(page, 'Enter');
  await expectScreen(page, 'priceList.edit');
  const hoodie = await idByName(page, companyId, 'stockItem', 'Hoodie Sweatshirt');
  await focused(page, 't-pl-group');
  await typeText(page, 'Finished');
  await press(page, 'Enter');
  await focused(page, 't-pl-level');
  await press(page, 'Enter'); // Wholesale
  await focused(page, 't-pl-from');
  const fyStart = await withTally(page, (t) => t.app.period.from);
  await page.getByTestId('t-pl-from').fill(fyStart.split('-').reverse().join('-'));
  await press(page, 'Enter');
  // Hoodie Sweatshirt is the first finished item: below 10 → 600; 10 and more → 570 less 5%.
  await focused(page, `t-pl-less-${hoodie}-0`);
  await typeText(page, '10');
  await press(page, 'Enter');
  await typeText(page, '600');
  await press(page, 'Enter');
  await press(page, 'Enter'); // Disc %
  await focused(page, `t-pl-less-${hoodie}-1`);
  await press(page, 'Enter');
  await typeText(page, '570');
  await press(page, 'Enter');
  await typeText(page, '5');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('Price list saved for 1 item');
  expect((await record(page, hoodie)).priceList).toEqual([
    {
      level: 'Wholesale',
      from: fyStart,
      slabs: [
        { rate: 600, lessThanQty: 10 },
        { rate: 570, fromQty: 10, discount: 5 },
      ],
    },
  ]);

  // Party Price Levels: Mumbai Fashion House buys at Wholesale.
  await goTo(page, 'Party Price Levels');
  await expectScreen(page, 'priceLevel.parties');
  const mfh = await idByName(page, companyId, 'ledger', 'Mumbai Fashion House');
  for (let i = 0; i < 10; i++) {
    if (await page.locator(`[data-row="${mfh}"]`).getAttribute('aria-selected')) break;
    await press(page, 'Down');
  }
  await press(page, 'Enter');
  await expect(page.getByTestId('t-select-dialog')).toBeVisible();
  await typeText(page, 'Whole');
  await press(page, 'Enter');
  await expect.poll(async () => (await record(page, mfh)).priceLevel).toBe('Wholesale');
  await expect(page.locator(`[data-row="${mfh}"]`)).toContainText('Wholesale');
  await press(page, 'Esc');
  await home(page);

  // Sales item invoice: the rate follows the party's level and the quantity slab.
  await press(page, 'v');
  await expect(page.getByTestId('t-vch')).toBeVisible();
  await press(page, 'F8');
  await expect(page.locator('.t-vch[data-mode="item-invoice"]')).toBeVisible();
  await focused(page, 't-vch-party');
  await typeText(page, 'Mumbai Fash');
  await press(page, 'Enter');
  await focused(page, 't-vch-item-ledger');
  await press(page, 'Enter');
  await focused(page, 't-vch-item-0');
  await typeText(page, 'Hoodie');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-vch-rate-0')).toHaveValue('600.00');
  await focused(page, 't-vch-godown-0');
  await press(page, 'Enter');
  await focused(page, 't-vch-qty-0');
  await typeText(page, '20');
  await press(page, 'Enter');
  // 570 less 5% = 541.50; 20 × 541.50 = 10,830.00
  await expect(page.getByTestId('t-vch-rate-0')).toHaveValue('541.50');
  await expect(page.getByTestId('t-vch-item-amount-0')).toHaveValue('10,830.00');
});

test('Bill of Materials: create from Go To; a Stock Journal fills the consumption from it', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  const kids = await idByName(page, companyId, 'stockItem', 'Kids T-Shirt');
  const jersey = await idByName(page, companyId, 'stockItem', 'Knitted Jersey Fabric');
  const labels = await idByName(page, companyId, 'stockItem', 'Woven Labels');
  const factory = await idByName(page, companyId, 'godown', 'Factory');

  await goTo(page, 'Bill of Materials');
  await expectScreen(page, 'stockItem.bom');
  await typeText(page, 'Kids');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-bom-item')).toHaveText('Kids T-Shirt');
  await focused(page, 't-bom-name');
  await press(page, 'Enter');
  await focused(page, 't-bom-unit');
  await typeText(page, '10');
  await press(page, 'Enter');
  // 10 T-shirts: 1.2 Kg of jersey from the Factory, 10 woven labels.
  await focused(page, 't-bom-item-0');
  await typeText(page, 'Knitted');
  await press(page, 'Enter');
  await focused(page, 't-bom-godown-0');
  await typeText(page, 'Fact');
  await press(page, 'Enter');
  await focused(page, 't-bom-qty-0');
  await typeText(page, '1.2');
  await press(page, 'Enter');
  await focused(page, 't-bom-item-1');
  await typeText(page, 'Woven');
  await press(page, 'Enter');
  await press(page, 'Enter'); // godown: any (voucher godown)
  await focused(page, 't-bom-qty-1');
  await typeText(page, '10');
  await press(page, 'Enter');
  await focused(page, 't-bom-item-2');
  await press(page, 'Enter'); // ♦ End of List → Accept?
  await expect(confirmBox(page)).toContainText('Accept');
  await press(page, 'y');
  await expect(message(page)).toContainText('Bill of Materials of Kids T-Shirt saved');
  expect((await record(page, kids)).bom).toEqual({
    name: 'Kids T-Shirt',
    unitQty: 10,
    components: [
      { stockItemId: jersey, godownId: factory, qty: 1.2 },
      { stockItemId: labels, godownId: null, qty: 10 },
    ],
  });

  // Stock Journal: producing 50 T-shirts fills 6 Kg of jersey and 50 labels as consumption.
  await pushScreen(page, 'voucher.entry', { base: 'Stock Journal' });
  await expect(page.getByTestId('t-ivch-type')).toHaveText('Stock Journal');
  await focused(page, 't-ivch-source-item-0');
  await press(page, 'Enter'); // nothing consumed by hand → Destination
  await focused(page, 't-ivch-dest-item-0');
  await typeText(page, 'Kids T');
  await press(page, 'Enter');
  await focused(page, 't-ivch-dest-godown-0');
  await press(page, 'Enter');
  await focused(page, 't-ivch-dest-qty-0');
  await typeText(page, '50');
  await expect(page.getByTestId('t-ivch-source-item-0')).toHaveValue('Knitted Jersey Fabric');
  await expect(page.getByTestId('t-ivch-source-qty-0')).toHaveValue('6');
  await expect(page.getByTestId('t-ivch-source-item-1')).toHaveValue('Woven Labels');
  await expect(page.getByTestId('t-ivch-source-qty-1')).toHaveValue('50');
  await press(page, 'Enter');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('Stock Journal No.');

  type Entry = { stockItemId: string; godownId: string | null; qty: number; amount: number; inward: boolean };
  const saved = await withTally(
    page,
    (t, a: { companyId: string }) => {
      const vt = t.store.list(a.companyId, 'voucherType').find((v) => v.data.name === 'Stock Journal')!;
      const list = t.store.list(a.companyId, 'voucher').filter((v) => v.data.voucherTypeId === vt.id);
      return (list[list.length - 1]!.data as { inventoryEntries: unknown[] }).inventoryEntries;
    },
    { companyId },
  );
  const entries = saved as Entry[];
  expect(entries.map((e) => [e.stockItemId, e.qty, e.inward])).toEqual([
    [jersey, 6, false],
    [labels, 50, false],
    [kids, 50, true],
  ]);
  expect(entries[0]!.godownId).toBe(factory);
  // The produced value is the cost of the components consumed.
  expect(entries[2]!.amount).toBeCloseTo(entries[0]!.amount + entries[1]!.amount, 2);
});

test('Stock Ageing Analysis: groups → items → inward lots, Alt+C changes the ageing periods', async ({
  page,
}) => {
  await openTally(page);
  await seedSample(page);
  await goTo(page, 'Stock Ageing');
  await expectScreen(page, 'report.ageing-analysis');
  await expectTitle(page, 'Stock Ageing Analysis');
  const table = topScreen(page).getByTestId('t-ageing-table');
  await expect(table).toContainText('0-45 days');
  await expect(table).toContainText('> 180 days');
  await expect(table).toContainText('Finished Goods');

  // Enter on a group drills into its items, Enter on an item lists the lots it still holds.
  const finished = table.locator('[role="row"]', { hasText: 'Finished Goods' });
  for (let i = 0; i < 5; i++) {
    if (await finished.getAttribute('aria-selected')) break;
    await press(page, 'Down');
  }
  await press(page, 'Enter');
  await expect(topScreen(page).getByTestId('t-ageing-table')).toContainText('Stock Group: Finished Goods');
  await press(page, 'Enter');
  await expectTitle(page, 'Ageing Analysis (Stock Item)');
  await expect(topScreen(page).getByTestId('t-ageing-lots-table')).toContainText(
    'Inward lots in stock (FIFO)',
  );
  await press(page, 'Esc');
  await press(page, 'Esc');
  await expect(topScreen(page).getByTestId('t-ageing-table')).not.toContainText(
    'Stock Group: Finished Goods',
  );

  // Alt+C: periods 30 / 60 / 120 days.
  await press(page, 'Alt+C');
  await focused(page, 't-ageing-bound-0');
  await typeText(page, '30');
  await press(page, 'Enter');
  await typeText(page, '60');
  await press(page, 'Enter');
  await typeText(page, '120');
  await press(page, 'Enter');
  await focused(page, 't-ageing-bound-3');
  await press(page, 'Enter');
  await expect(table).toContainText('30-60 days');
  await expect(table).toContainText('> 120 days');
  await expect(table).not.toContainText('0-45 days');
});
