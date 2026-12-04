/**
 * Inventory vouchers (Stock Journal, Delivery Note, Physical Stock, orders) —
 * entered with the keyboard only, like TallyPrime.
 *
 *   npx playwright test -c playwright.tally.config.ts inventory-vouchers
 */
import { expect, test, type Page } from '@playwright/test';
import {
  confirmBox,
  expectTitle,
  message,
  openTally,
  press,
  seedSample,
  typeText,
  withTally,
} from './support';

interface Entry {
  stockItemId: string;
  godownId: string | null;
  qty: number;
  rate: number;
  amount: number;
  inward: boolean;
  dueOn?: string;
}
interface Vch {
  id: string;
  data: {
    number: string;
    date: string;
    voucherTypeId: string;
    partyLedgerId?: string | null;
    narration?: string;
    reference?: string;
    isOptional?: boolean;
    inventoryEntries: Entry[];
  };
}

async function openVoucher(page: Page, params: Record<string, unknown>) {
  await page.evaluate((p) => {
    (window as unknown as { __tally: { nav: { push(s: string, p: unknown): void } } }).__tally.nav.push(
      'voucher.entry',
      p,
    );
  }, params);
  await expect(page.getByTestId('t-ivch')).toBeVisible();
}

/** Vouchers of one voucher type (by type name), in insertion order. */
async function vouchersOf(page: Page, companyId: string, typeName: string): Promise<Vch[]> {
  return withTally(
    page,
    (t, a: { companyId: string; typeName: string }) => {
      const vt = t.store.list(a.companyId, 'voucherType').find((v) => v.data.name === a.typeName)!;
      return t.store
        .list(a.companyId, 'voucher')
        .filter((v) => v.data.voucherTypeId === vt.id) as unknown as Vch[];
    },
    { companyId, typeName },
  );
}

async function idByName(page: Page, companyId: string, kind: string, name: string): Promise<string> {
  return withTally(
    page,
    (t, a: { companyId: string; kind: string; name: string }) =>
      t.store.list(a.companyId, a.kind).find((r) => r.data.name === a.name)!.id,
    { companyId, kind, name },
  );
}

const focused = (page: Page, testId: string) => expect(page.getByTestId(testId)).toBeFocused();

/** Stock in hand of an item (as at `date`; default after every voucher), optionally in one godown — from the engine. */
async function stockQty(
  page: Page,
  companyId: string,
  item: string,
  godown?: string,
  date = '9999-12-31',
): Promise<number> {
  return page.evaluate(
    ([cid, itemName, godownName, asAt]) => {
      type R = { id: string; data: { name?: string } };
      const t = (
        window as unknown as {
          __tally: {
            store: { list(c: string, k: string): R[] };
            engine: {
              getBooks(
                s: unknown,
                c: string,
              ): { stockBalance(i: string, d: string, g?: string | null): { qty: number } };
            };
          };
        }
      ).__tally;
      const books = t.engine.getBooks(t.store, cid);
      const it = t.store.list(cid, 'stockItem').find((r) => r.data.name === itemName)!;
      const g = godownName
        ? t.store.list(cid, 'godown').find((r) => r.data.name === godownName)!.id
        : undefined;
      return books.stockBalance(it.id, asAt, g).qty;
    },
    [companyId, item, godown ?? '', date] as const,
  );
}

/** Gateway → Vouchers → a voucher-type key (SPEC §4.4) of an inventory voucher. */
async function openByKey(page: Page, key: string, typeName: string) {
  await press(page, 'v');
  await expect(page.getByTestId('t-vch')).toBeVisible();
  await press(page, key);
  await expect(page.getByTestId('t-ivch-type')).toHaveText(typeName);
}

/** Note layout: Party → Order no(s). → Reference no. */
async function noteHeader(page: Page, party: string, full: string, reference = '') {
  await focused(page, 't-ivch-party');
  await typeText(page, party);
  await press(page, 'Enter');
  await expect(page.getByTestId('t-ivch-party')).toHaveValue(full);
  if (await page.getByTestId('t-ivch-orders').count()) {
    await focused(page, 't-ivch-orders');
    await press(page, 'Enter');
  }
  await focused(page, 't-ivch-reference');
  if (reference) await typeText(page, reference);
  await press(page, 'Enter');
}

/** One item line of the first grid: item → [godown] → qty → rate (typed or default) → amount. */
async function itemLine(
  page: Page,
  i: number,
  item: string,
  opts: { godown?: string; qty: string; rate?: string; section?: string },
) {
  const s = opts.section ?? 'source';
  await focused(page, `t-ivch-${s}-item-${i}`);
  await typeText(page, item);
  await press(page, 'Enter');
  if (await page.getByTestId(`t-ivch-${s}-godown-${i}`).count()) {
    await focused(page, `t-ivch-${s}-godown-${i}`);
    if (opts.godown) {
      await typeText(page, opts.godown);
      await expect(page.getByTestId('t-list')).toContainText(opts.godown);
    }
    await press(page, 'Enter');
  }
  if (await page.getByTestId(`t-ivch-${s}-due-${i}`).count()) {
    await focused(page, `t-ivch-${s}-due-${i}`);
    await press(page, 'Enter');
  }
  await focused(page, `t-ivch-${s}-qty-${i}`);
  await typeText(page, opts.qty);
  await press(page, 'Enter');
  await focused(page, `t-ivch-${s}-rate-${i}`);
  if (opts.rate) await typeText(page, opts.rate);
  await press(page, 'Enter');
  await focused(page, `t-ivch-${s}-amount-${i}`);
  await press(page, 'Enter');
  await focused(page, `t-ivch-${s}-item-${i + 1}`);
}

test('Stock Journal: consumption and production entered from the keyboard', async ({ page }) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  const jerseyBefore = await stockQty(page, companyId, 'Knitted Jersey Fabric', 'Factory');
  const kidsBefore = await stockQty(page, companyId, 'Kids T-Shirt', 'Main Location');
  await openVoucher(page, { base: 'Stock Journal' });
  await expectTitle(page, 'Inventory Voucher Creation');
  await expect(page.getByTestId('t-ivch-type')).toHaveText('Stock Journal');
  const number = (await page.getByTestId('t-ivch-number').textContent())!.trim();

  // Source (Consumption)
  await focused(page, 't-ivch-source-item-0');
  await expect(page.getByTestId('t-list')).toContainText('List of Stock Items');
  await typeText(page, 'Knitted');
  await press(page, 'Enter');
  await focused(page, 't-ivch-source-godown-0');
  await typeText(page, 'Fact');
  await press(page, 'Enter');
  await focused(page, 't-ivch-source-qty-0');
  await typeText(page, '12');
  await press(page, 'Enter');
  await focused(page, 't-ivch-source-rate-0');
  await press(page, 'Enter');
  await focused(page, 't-ivch-source-amount-0');
  await press(page, 'Enter');
  await focused(page, 't-ivch-source-item-1');
  await press(page, 'Enter'); // ♦ End of List → Destination

  // Destination (Production)
  await focused(page, 't-ivch-dest-item-0');
  await typeText(page, 'Kids T');
  await press(page, 'Enter');
  await focused(page, 't-ivch-dest-godown-0');
  await press(page, 'Enter'); // Main Location (default)
  await typeText(page, '100');
  await press(page, 'Enter');
  await typeText(page, '96');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-ivch-dest-amount-0')).toHaveValue('9,600.00');
  await press(page, 'Enter');
  await focused(page, 't-ivch-dest-item-1');
  await press(page, 'Enter');
  await focused(page, 't-ivch-narration');
  await typeText(page, 'Cutting batch 1');
  await press(page, 'Enter');
  await expect(confirmBox(page)).toContainText('Accept');
  await press(page, 'y');

  // Saved; a fresh voucher with the next number is ready.
  await expect(message(page)).toContainText('saved');
  await expect(page.getByTestId('t-ivch-number')).not.toHaveText(number);
  await focused(page, 't-ivch-source-item-0');

  const [v] = await vouchersOf(page, companyId, 'Stock Journal').then((l) =>
    l.filter((x) => x.data.number === number),
  );
  expect(v).toBeTruthy();
  const factory = await idByName(page, companyId, 'godown', 'Factory');
  const main = await idByName(page, companyId, 'godown', 'Main Location');
  const jersey = await idByName(page, companyId, 'stockItem', 'Knitted Jersey Fabric');
  const kids = await idByName(page, companyId, 'stockItem', 'Kids T-Shirt');
  expect(v!.data.narration).toBe('Cutting batch 1');
  expect(v!.data.inventoryEntries).toMatchObject([
    { stockItemId: jersey, godownId: factory, qty: 12, inward: false },
    { stockItemId: kids, godownId: main, qty: 100, rate: 96, amount: 9600, inward: true },
  ]);
  // Manufacture: fabric consumed in the Factory, finished goods produced in Main Location.
  expect(await stockQty(page, companyId, 'Knitted Jersey Fabric', 'Factory')).toBeCloseTo(
    jerseyBefore - 12,
    4,
  );
  expect(await stockQty(page, companyId, 'Kids T-Shirt', 'Main Location')).toBeCloseTo(kidsBefore + 100, 4);
});

test('Stock Journal transfer between godowns; Ctrl+Enter alters the item; Ctrl+P prints', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  const total = await stockQty(page, companyId, 'Elastic Tape');
  const mainBefore = await stockQty(page, companyId, 'Elastic Tape', 'Main Location');
  const factoryBefore = await stockQty(page, companyId, 'Elastic Tape', 'Factory');

  await openByKey(page, 'Alt+F7', 'Stock Journal');
  const number = (await page.getByTestId('t-ivch-number').textContent())!.trim();
  await itemLine(page, 0, 'Elastic', { godown: 'Main Location', qty: '500' });

  // Ctrl+Enter on the item alters its master; Esc comes back to the voucher as it was.
  await page.getByTestId('t-ivch-source-item-0').focus();
  await press(page, 'Ctrl+Enter');
  await expect(page.locator('[data-testid="t-screen"][data-screen="stockItem.alter"]')).toBeVisible();
  await press(page, 'Esc');
  await expect(page.getByTestId('t-ivch')).toBeVisible();
  await expect(page.getByTestId('t-ivch-source-item-0')).toHaveValue('Elastic Tape');
  await expect(page.getByTestId('t-ivch-source-qty-0')).toHaveValue(/500/);

  await page.getByTestId('t-ivch-source-item-1').focus();
  await press(page, 'Enter'); // End of List → Destination
  await itemLine(page, 0, 'Elastic', { godown: 'Factory', qty: '500', section: 'dest' });
  await press(page, 'Enter'); // End of List → Narration
  await focused(page, 't-ivch-narration');
  await typeText(page, 'Elastic to factory');

  // Ctrl+P: print preview of the voucher being entered; Esc closes it.
  await press(page, 'Ctrl+P');
  await expect(page.getByTestId('t-print-preview')).toBeVisible();
  await expect(page.getByTestId('t-print-doc')).toContainText('Elastic Tape');
  await press(page, 'Esc');
  await expect(page.getByTestId('t-print-preview')).toHaveCount(0);

  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText(`Stock Journal No. ${number} saved`);
  expect(await stockQty(page, companyId, 'Elastic Tape')).toBeCloseTo(total, 4);
  expect(await stockQty(page, companyId, 'Elastic Tape', 'Main Location')).toBeCloseTo(mainBefore - 500, 4);
  expect(await stockQty(page, companyId, 'Elastic Tape', 'Factory')).toBeCloseTo(factoryBefore + 500, 4);
});

test('Receipt Note, Rejections In / Out and Material Out move stock; Purchase Order does not', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  const poplin = await stockQty(page, companyId, 'Cotton Poplin Fabric');
  const twill = await stockQty(page, companyId, 'Cotton Twill Fabric');
  const zippers = await stockQty(page, companyId, 'Metal Zippers 7 inch');

  // Receipt Note (Alt+F9): 300 Mtr in from Shah Fabrics.
  await openByKey(page, 'Alt+F9', 'Receipt Note');
  await noteHeader(page, 'Shah Fab', 'Shah Fabrics', 'GRN-12');
  await itemLine(page, 0, 'Cotton Pop', { godown: 'Factory', qty: '300', rate: '86' });
  await press(page, 'Enter'); // End of List
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('Receipt Note No.');
  const rn = (await vouchersOf(page, companyId, 'Receipt Note')).find((v) => v.data.reference === 'GRN-12')!;
  expect(rn.data.inventoryEntries).toEqual([
    expect.objectContaining({ qty: 300, rate: 86, amount: 25800, inward: true }),
  ]);
  expect(await stockQty(page, companyId, 'Cotton Poplin Fabric')).toBeCloseTo(poplin + 300, 4);

  // Rejections Out (Ctrl+F5): 20 Mtr back to Shah Fabrics.
  await press(page, 'Ctrl+F5');
  await expect(page.getByTestId('t-ivch-type')).toHaveText('Rejections Out');
  await noteHeader(page, 'Shah Fab', 'Shah Fabrics', 'RJO-1');
  await itemLine(page, 0, 'Cotton Pop', { godown: 'Factory', qty: '20' });
  await press(page, 'Enter');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('Rejections Out No.');
  expect(await stockQty(page, companyId, 'Cotton Poplin Fabric')).toBeCloseTo(poplin + 280, 4);

  // Rejections In (Ctrl+F6): 15 zippers returned by a customer.
  await press(page, 'Ctrl+F6');
  await expect(page.getByTestId('t-ivch-type')).toHaveText('Rejections In');
  await noteHeader(page, 'Mumbai Fash', 'Mumbai Fashion House', 'RJI-1');
  await itemLine(page, 0, 'Metal Zip', { qty: '15' });
  await press(page, 'Enter');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('Rejections In No.');
  expect(await stockQty(page, companyId, 'Metal Zippers 7 inch')).toBeCloseTo(zippers + 15, 4);

  // Purchase Order (Ctrl+F9): ordered, not received → stock unchanged.
  await press(page, 'Ctrl+F9');
  await expect(page.getByTestId('t-ivch-type')).toHaveText('Purchase Order');
  await expectTitle(page, 'Order Voucher Creation');
  await noteHeader(page, 'Tiruppur', 'Tiruppur Knit Yarns');
  await itemLine(page, 0, 'Cotton Twill', { qty: '1000', rate: '120' });
  await press(page, 'Enter');
  await focused(page, 't-ivch-narration');
  await press(page, 'Enter');
  await expect(confirmBox(page)).toContainText('Accept');
  await press(page, 'y');
  await expect(message(page)).toContainText('Purchase Order No.');
  const po = (await vouchersOf(page, companyId, 'Purchase Order')).at(-1)!;
  expect(po.data.inventoryEntries).toEqual([expect.objectContaining({ qty: 1000, rate: 120, inward: true })]);
  expect(po.data.inventoryEntries[0]!.dueOn).toBeTruthy();
  expect(await stockQty(page, companyId, 'Cotton Twill Fabric')).toBeCloseTo(twill, 4);

  // Material Out (inactive by default): activate it, open it from F10, send fabric to the job worker.
  await page.evaluate((cid) => {
    type R = { id: string; data: Record<string, unknown> };
    const t = (
      window as unknown as { __tally: { store: { list(c: string, k: string): R[]; put(r: R): void } } }
    ).__tally;
    const vt = t.store.list(cid, 'voucherType').find((r) => r.data.name === 'Material Out')!;
    t.store.put({ ...vt, data: { ...vt.data, isActive: true } });
  }, companyId);
  await press(page, 'F10');
  await expect(page.locator('[data-testid="t-screen"][data-screen="voucher.other"]')).toBeVisible();
  await typeText(page, 'Material Out');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-ivch-type')).toHaveText('Material Out');
  await noteHeader(page, 'Raj Stitch', 'Raj Stitching Works', 'JW-7');
  await itemLine(page, 0, 'Cotton Pop', { godown: 'Factory', qty: '50' });
  await press(page, 'Enter');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('Material Out No.');
  expect(await stockQty(page, companyId, 'Cotton Poplin Fabric')).toBeCloseTo(poplin + 280 - 50, 4);
});

test('Delivery Note: Alt+2 duplicates and Alt+I inserts with renumbering from the alteration screen', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  await openByKey(page, 'Alt+F8', 'Delivery Note');
  const first = (await page.getByTestId('t-ivch-number').textContent())!.trim();
  await noteHeader(page, 'Pune', 'Pune Retail Mart', 'DN-A');
  await itemLine(page, 0, 'Metal Zip', { qty: '100' });
  await press(page, 'Enter');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText(`Delivery Note No. ${first} saved`);
  const a = (await vouchersOf(page, companyId, 'Delivery Note')).find((v) => v.data.number === first)!;
  await press(page, 'Esc'); // fresh, untouched voucher → back

  // Alt+2 from the alteration screen: a copy with the next number; back to where we came from.
  await openVoucher(page, { voucherId: a.id });
  await expectTitle(page, 'Inventory Voucher Alteration');
  await press(page, 'Alt+2');
  await expectTitle(page, 'Inventory Voucher Creation');
  await expect(page.getByTestId('t-ivch-party')).toHaveValue('Pune Retail Mart');
  const second = (await page.getByTestId('t-ivch-number').textContent())!.trim();
  expect(Number(second)).toBe(Number(first) + 1);
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText(`Delivery Note No. ${second} saved`);
  await expect(page.getByTestId('t-ivch')).toHaveCount(0);
  const b = (await vouchersOf(page, companyId, 'Delivery Note')).find((v) => v.data.number === second)!;
  expect(b.id).not.toBe(a.id);
  expect(b.data.inventoryEntries[0]).toMatchObject({ qty: 100, inward: false });

  // Alt+I before the first one: it takes its number, the later ones move up by one.
  await openVoucher(page, { voucherId: a.id });
  await press(page, 'Alt+I');
  await expectTitle(page, 'Inventory Voucher Creation');
  await expect(page.getByTestId('t-ivch-number')).toHaveText(first);
  await noteHeader(page, 'Nagpur', 'Nagpur Textile Traders', 'DN-INS');
  await itemLine(page, 0, 'Metal Zip', { qty: '10' });
  await press(page, 'Enter');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText(`Delivery Note No. ${first} saved`);
  await expect(page.getByTestId('t-ivch')).toHaveCount(0);
  const after = await vouchersOf(page, companyId, 'Delivery Note');
  expect(after.find((v) => v.data.reference === 'DN-INS')!.data.number).toBe(first);
  expect(after.find((v) => v.id === a.id)!.data.number).toBe(String(Number(first) + 1));
  expect(after.find((v) => v.id === b.id)!.data.number).toBe(String(Number(first) + 2));
});

test('Delivery Note: party, Ctrl+D removes a line, alteration and Alt+D delete', async ({ page }) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  await openVoucher(page, { base: 'Delivery Note' });
  await expect(page.getByTestId('t-ivch-type')).toHaveText('Delivery Note');

  await focused(page, 't-ivch-party');
  await typeText(page, 'Mumbai Fash');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-ivch-party')).toHaveValue('Mumbai Fashion House');
  await focused(page, 't-ivch-orders');
  await press(page, 'Enter');
  await focused(page, 't-ivch-reference');
  await typeText(page, 'CH-77');
  await press(page, 'Enter');

  await focused(page, 't-ivch-source-item-0');
  await typeText(page, 'Hoodie');
  await press(page, 'Enter');
  await focused(page, 't-ivch-source-godown-0'); // several godowns → godown column
  await press(page, 'Enter');
  await typeText(page, '5');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-ivch-source-rate-0')).toBeFocused();
  await press(page, 'Enter');
  await press(page, 'Enter');
  await focused(page, 't-ivch-source-item-1');
  await typeText(page, 'Polo');
  await press(page, 'Enter');
  await press(page, 'Enter');
  await typeText(page, '2');
  await focused(page, 't-ivch-source-qty-1');
  await press(page, 'Ctrl+D'); // remove the Polo line
  await expect(page.getByTestId('t-ivch-source-qty-1')).toHaveCount(0);
  await focused(page, 't-ivch-source-item-1');
  await press(page, 'Enter'); // End of List → Narration
  await focused(page, 't-ivch-narration');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('saved');

  const notes = await vouchersOf(page, companyId, 'Delivery Note');
  const v = notes.find((x) => x.data.reference === 'CH-77');
  expect(v).toBeTruthy();
  const party = await idByName(page, companyId, 'ledger', 'Mumbai Fashion House');
  expect(v!.data.partyLedgerId).toBe(party);
  expect(v!.data.inventoryEntries[0]).toMatchObject({ qty: 5, inward: false, rate: 690, amount: 3450 });

  // Alteration: change the quantity, Ctrl+A.
  await press(page, 'Esc');
  await openVoucher(page, { voucherId: v!.id });
  await expectTitle(page, 'Inventory Voucher Alteration');
  await expect(page.getByTestId('t-ivch-source-qty-0')).toHaveValue('5');
  await page.getByTestId('t-ivch-source-qty-0').focus();
  await typeText(page, '3');
  await press(page, 'Enter');
  await press(page, 'Ctrl+A');
  await expect(page.getByTestId('t-ivch')).toHaveCount(0);
  const altered = await withTally(page, (t, id: string) => t.store.get(id)!.data, v!.id);
  expect((altered as unknown as Vch['data']).inventoryEntries[0]).toMatchObject({ qty: 3, amount: 2070 });

  // Alt+D deletes after "Delete?".
  await openVoucher(page, { voucherId: v!.id });
  await press(page, 'Alt+D');
  await expect(confirmBox(page)).toContainText('Delete');
  await press(page, 'y');
  await expect(page.getByTestId('t-ivch')).toHaveCount(0);
  expect(await withTally(page, (t, id: string) => t.store.get(id) ?? null, v!.id)).toBeNull();
});

test('Physical Stock, F-key type switch to Sales Order, negative stock warning and Quit?', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);

  // Physical Stock: counted quantity.
  await openVoucher(page, { base: 'Physical Stock' });
  await expect(page.getByTestId('t-ivch-type')).toHaveText('Physical Stock');
  await typeText(page, 'Woven');
  await press(page, 'Enter');
  await press(page, 'Enter'); // Main Location
  await typeText(page, '24000');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('saved');
  const phys = (await vouchersOf(page, companyId, 'Physical Stock')).at(-1)!;
  expect(phys.data.inventoryEntries[0]).toMatchObject({ qty: 24000 });

  // Ctrl+F8 → Sales Order (orders: Due on column, no stock movement).
  await press(page, 'Ctrl+F8');
  await expect(page.getByTestId('t-ivch-type')).toHaveText('Sales Order');
  await expectTitle(page, 'Order Voucher Creation');
  await typeText(page, 'Pune');
  await press(page, 'Enter');
  await press(page, 'Enter'); // reference
  await typeText(page, 'Track');
  await press(page, 'Enter');
  await focused(page, 't-ivch-source-due-0');
  await press(page, 'Enter');
  await typeText(page, '40');
  await press(page, 'Enter');
  await press(page, 'Enter');
  await press(page, 'Enter');
  await press(page, 'Enter'); // End of List
  await focused(page, 't-ivch-narration');
  await press(page, 'Enter');
  await press(page, 'y');
  await expect(message(page)).toContainText('saved');
  const order = (await vouchersOf(page, companyId, 'Sales Order')).at(-1)!;
  expect(order.data.inventoryEntries[0]).toMatchObject({ qty: 40, inward: false });
  expect(order.data.inventoryEntries[0]!.dueOn).toBeTruthy();

  // Alt+F8 → Delivery Note with more than the stock in hand → "Negative stock" warning.
  await press(page, 'Alt+F8');
  await expect(page.getByTestId('t-ivch-type')).toHaveText('Delivery Note');
  await typeText(page, 'Pune');
  await press(page, 'Enter');
  await press(page, 'Enter');
  await press(page, 'Enter');
  await typeText(page, 'Hoodie');
  await press(page, 'Enter');
  await press(page, 'Enter');
  await typeText(page, '999999');
  await press(page, 'Enter');
  await expect(page.locator('.t-ivch-warn')).toContainText('Negative stock');
  await press(page, 'Ctrl+A');
  await expect(confirmBox(page)).toContainText('Negative stock');
  await press(page, 'n');
  await expect(page.getByTestId('t-ivch')).toBeVisible();

  // Esc on a changed voucher asks "Quit?".
  await press(page, 'Esc');
  await expect(confirmBox(page)).toContainText('Quit');
  await press(page, 'y');
  await expect(page.getByTestId('t-ivch')).toHaveCount(0);
});

test('Physical Stock without narration (voucher type setting): End of List asks "Accept ?"', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  await page.evaluate((cid) => {
    type R = { id: string; data: Record<string, unknown> };
    const t = (
      window as unknown as { __tally: { store: { list(c: string, k: string): R[]; put(r: R): void } } }
    ).__tally;
    const vt = t.store.list(cid, 'voucherType').find((r) => r.data.name === 'Physical Stock')!;
    t.store.put({ ...vt, data: { ...vt.data, allowNarration: false } });
  }, companyId);
  await openByKey(page, 'Ctrl+F7', 'Physical Stock');
  await expect(page.getByTestId('t-ivch-narration')).toHaveCount(0);
  await itemLine(page, 0, 'Hang Tags', { godown: 'Main Location', qty: '20000' });
  await press(page, 'Enter'); // ♦ End of List → no Narration → Accept ?
  await expect(confirmBox(page)).toContainText('Accept');
  await press(page, 'y');
  await expect(message(page)).toContainText('Physical Stock No.');
  // The counted quantity becomes the stock in that godown on the voucher date.
  const date = await page.evaluate(
    () => (window as unknown as { __tally: { app: { date: string } } }).__tally.app.date,
  );
  expect(await stockQty(page, companyId, 'Hang Tags', 'Main Location', date)).toBeCloseTo(20000, 4);
});
