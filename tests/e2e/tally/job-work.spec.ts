/**
 * Job Work (TallyPrime Job Order Processing) — the garment flow, keyboard only:
 *   F11 Enable Job Order Processing → Job Work Out Order to "Stitching Unit A" for 400 shirts
 *   (BoM 2.5 m fabric each → 1,000 m) → Material Out 1,000 m → Material In 380 shirts + 15 m
 *   waste + 50 m fabric returned → Job Work Outstandings show 20 shirts / 0 m; the fabric at
 *   the job worker counts in closing stock until consumed; ITC-04 lists the challans.
 *
 *   TALLY_HARNESS=1 npx playwright test -c playwright.tally.config.ts job-work --output=test-results/tally-job-work
 */
import { expect, test, type Page } from '@playwright/test';
import {
  barButton,
  confirmBox,
  expectTitle,
  listPopup,
  message,
  openTally,
  press,
  seedSample,
  typeText,
  withTally,
} from './support';

const focused = (page: Page, testId: string) => expect(page.getByTestId(testId)).toBeFocused();

/** Fabric, shirt (BoM 2.5 m), waste, the job worker's godown and ledger — seeded in the page. */
async function seedJobWork(page: Page, companyId: string) {
  await withTally(
    page,
    (t, cid: string) => {
      const s = t.store as unknown as {
        list(c: string, k: string): { id: string; data: Record<string, unknown> }[];
        putMany(r: unknown[]): void;
      };
      const unit = (sym: string) => s.list(cid, 'unit').find((u) => u.data.symbol === sym)!.id;
      const group = (name: string) => s.list(cid, 'group').find((g) => g.data.name === name)!.id;
      const id = () => crypto.randomUUID();
      const rec = (kind: string, data: Record<string, unknown>, rid = id()) => ({
        id: rid,
        companyId: cid,
        kind,
        data,
        deleted: false,
        updatedAt: new Date().toISOString(),
      });
      const item = (name: string, unitId: string, extra: Record<string, unknown> = {}) => ({
        name,
        groupId: null,
        categoryId: null,
        unitId,
        gstApplicable: true,
        gstRate: 5,
        hsn: '5208',
        costingMethod: 'avg',
        marketValuation: 'avg-price',
        openingQty: 0,
        openingRate: 0,
        openingValue: 0,
        ...extra,
      });
      const fabricId = id();
      s.putMany([
        rec(
          'stockItem',
          item('JW Fabric', unit('Mtr'), { openingQty: 2000, openingRate: 100, openingValue: 200000 }),
          fabricId,
        ),
        rec(
          'stockItem',
          item('JW Shirt', unit('Pcs'), {
            bom: { name: 'Shirt', unitQty: 1, components: [{ stockItemId: fabricId, qty: 2.5 }] },
          }),
        ),
        rec('stockItem', item('JW Fabric Waste', unit('Mtr'), { gstRate: 0 })),
        rec('godown', { name: 'Stitching Unit A', parentId: null, thirdParty: true }),
        rec('ledger', {
          name: 'Stitching Unit A',
          groupId: group('Sundry Creditors'),
          openingBalance: 0,
          billWise: false,
          inventoryAffected: false,
          costCentresApplicable: false,
          state: 'Maharashtra',
          gstin: '27BBBCS1234K1Z2',
        }),
      ]);
    },
    companyId,
  );
}

/** Engine figures (stock of an item, optionally in one godown; closing stock) as at the period end. */
async function engine(page: Page, companyId: string, item: string, godown?: string) {
  return page.evaluate(
    ([cid, itemName, godownName]) => {
      type R = { id: string; data: { name?: string } };
      const t = (
        window as unknown as {
          __tally: {
            store: { list(c: string, k: string): R[] };
            app: { period: { to: string } };
            engine: {
              getBooks(
                s: unknown,
                c: string,
              ): {
                stockBalance(i: string, d: string, g?: string | null): { qty: number };
                closingStock(d: string): number;
              };
            };
          };
        }
      ).__tally;
      const books = t.engine.getBooks(t.store, cid);
      const to = '2099-12-31';
      const it = t.store.list(cid, 'stockItem').find((r) => r.data.name === itemName)!;
      const g = godownName
        ? t.store.list(cid, 'godown').find((r) => r.data.name === godownName)!.id
        : undefined;
      return { qty: books.stockBalance(it.id, to, g).qty, closing: books.closingStock(to) };
    },
    [companyId, item, godown ?? ''] as const,
  );
}

async function enter(page: Page, testId: string, text?: string) {
  await focused(page, testId);
  if (text !== undefined) await typeText(page, text);
  await press(page, 'Enter');
}

/** Enter through one item line: item (typed or kept) → [godown] → [due] → qty → rate → amount. */
async function line(page: Page, s: 'source' | 'dest', i: number, opts: { item?: string; qty?: string } = {}) {
  await enter(page, `t-ivch-${s}-item-${i}`, opts.item);
  if (await page.getByTestId(`t-ivch-${s}-godown-${i}`).count()) await enter(page, `t-ivch-${s}-godown-${i}`);
  if (await page.getByTestId(`t-ivch-${s}-due-${i}`).count()) await enter(page, `t-ivch-${s}-due-${i}`);
  await enter(page, `t-ivch-${s}-qty-${i}`, opts.qty);
  await enter(page, `t-ivch-${s}-rate-${i}`);
  await enter(page, `t-ivch-${s}-amount-${i}`);
}

async function otherVoucher(page: Page, name: string) {
  await press(page, 'F10');
  await expect(page.locator('[data-testid="t-screen"][data-screen="voucher.other"]')).toBeVisible();
  await typeText(page, name);
  await press(page, 'Enter');
  await expect(page.getByTestId('t-ivch-type')).toHaveText(name);
}

async function acceptVoucher(page: Page, saved: string) {
  await enter(page, 't-jw-narration');
  await expect(confirmBox(page)).toContainText('Accept');
  await press(page, 'y');
  await expect(message(page)).toContainText(saved);
}

test('garment job work: order → Material Out → Material In → outstandings, stock with job worker, ITC-04', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await openTally(page);
  const { companyId } = await seedSample(page);
  await seedJobWork(page, companyId);
  const before = await engine(page, companyId, 'JW Fabric');
  expect(before.qty).toBe(2000);

  // F11: Enable Job Order Processing (activates the job work voucher types).
  await press(page, 'F11');
  await expect(page.getByTestId('t-features')).toBeVisible();
  for (let i = 0; i < 40; i++) {
    const id = await page.evaluate(
      () => (document.activeElement as HTMLElement | null)?.dataset.testid ?? '',
    );
    if (id === 't-feature-jobWork') break;
    await press(page, 'Enter');
  }
  await focused(page, 't-feature-jobWork');
  await press(page, 'y');
  await expect(page.getByTestId('t-feature-jobWork')).toHaveValue('Yes');
  await press(page, 'Ctrl+A');
  await expect(message(page)).toContainText('Company features saved');

  // Job Work Out Order (F10): 400 shirts; the components fill from the BoM (1,000 m).
  await press(page, 'v');
  await expect(page.getByTestId('t-vch')).toBeVisible();
  await otherVoucher(page, 'Job Work Out Order');
  await expectTitle(page, 'Order Voucher Creation');
  await enter(page, 't-jw-party', 'Stitching Unit A');
  await expect(page.getByTestId('t-jw-party')).toHaveValue('Stitching Unit A');
  await focused(page, 't-jw-godown');
  await typeText(page, 'Stitching');
  await expect(listPopup(page)).toContainText('Our stock with third party');
  await press(page, 'Enter');
  await enter(page, 't-jw-nature', 'Stitching');
  await enter(page, 't-jw-reference');
  await line(page, 'source', 0, { item: 'JW Shirt', qty: '400' });
  await enter(page, 't-ivch-source-item-1'); // ♦ End of List → components
  await expect(page.getByTestId('t-ivch-dest-item-0')).toHaveValue('JW Fabric');
  await expect(page.getByTestId('t-ivch-dest-qty-0')).toHaveValue(/^1,?000/);
  await line(page, 'dest', 0);
  await enter(page, 't-ivch-dest-item-1'); // End of List → Narration
  await acceptVoucher(page, 'Job Work Out Order No. 1 saved');

  // Material Out against the order: the pending 1,000 m from Main Location.
  await otherVoucher(page, 'Material Out');
  await expectTitle(page, 'Inventory Voucher Creation');
  await enter(page, 't-jw-party', 'Stitching Unit A');
  await focused(page, 't-jw-order');
  await expect(listPopup(page)).toContainText('Job Work Out Order');
  await typeText(page, '1');
  await press(page, 'Enter');
  await expect(page.getByTestId('t-jw-godown')).toHaveValue('Stitching Unit A');
  await enter(page, 't-jw-godown');
  await enter(page, 't-jw-reference', 'DC-101');
  await expect(page.getByTestId('t-ivch-source-item-0')).toHaveValue('JW Fabric');
  await expect(page.getByTestId('t-ivch-source-godown-0')).toHaveValue('Main Location');
  await line(page, 'source', 0);
  await enter(page, 't-ivch-source-item-1');
  await acceptVoucher(page, 'Material Out No.');

  // The fabric at the job worker is still ours: same total, same closing stock.
  const afterOut = await engine(page, companyId, 'JW Fabric');
  expect(afterOut.qty).toBe(2000);
  expect(afterOut.closing).toBeCloseTo(before.closing, 2);
  expect((await engine(page, companyId, 'JW Fabric', 'Stitching Unit A')).qty).toBe(1000);
  expect((await engine(page, companyId, 'JW Fabric', 'Main Location')).qty).toBe(1000);

  // Material In: 380 shirts + 15 m waste + 50 m fabric back; 950 m consumed at the job worker.
  await otherVoucher(page, 'Material In');
  await enter(page, 't-jw-party', 'Stitching Unit A');
  await focused(page, 't-jw-order');
  await typeText(page, '1');
  await press(page, 'Enter');
  await enter(page, 't-jw-godown');
  await expect(page.getByTestId('t-jw-nature')).toHaveValue('Stitching');
  await enter(page, 't-jw-nature');
  await enter(page, 't-jw-reference', 'SUA-77');
  await expect(page.getByTestId('t-ivch-source-item-0')).toHaveValue('JW Shirt');
  await line(page, 'source', 0, { qty: '380' });
  await line(page, 'source', 1, { item: 'JW Fabric Waste', qty: '15' });
  await line(page, 'source', 2, { item: 'JW Fabric', qty: '50' });
  await enter(page, 't-ivch-source-item-3'); // End of List → consumption
  await expect(page.getByTestId('t-ivch-dest-item-0')).toHaveValue('JW Fabric');
  await expect(page.getByTestId('t-ivch-dest-godown-0')).toHaveValue('Stitching Unit A');
  await expect(page.getByTestId('t-ivch-dest-qty-0')).toHaveValue(/950/);
  await line(page, 'dest', 0);
  await enter(page, 't-ivch-dest-item-1');
  await acceptVoucher(page, 'Material In No.');

  // Stock: 2,000 − 950 consumed = 1,050 m, nothing left with the job worker.
  expect((await engine(page, companyId, 'JW Fabric')).qty).toBe(1050);
  expect((await engine(page, companyId, 'JW Fabric', 'Stitching Unit A')).qty).toBe(0);
  expect((await engine(page, companyId, 'JW Shirt')).qty).toBe(380);
  expect((await engine(page, companyId, 'JW Fabric Waste')).qty).toBe(15);

  // Display More Reports → Statements of Inventory → Job Work Reports → Outstandings.
  await press(page, 'Esc');
  await expect(page.getByTestId('t-gateway')).toBeVisible();
  await press(page, 'd');
  await press(page, 'n');
  await press(page, 'j');
  await expectTitle(page, 'Job Work Reports');
  await press(page, 't');
  await expectTitle(page, 'Job Work Out Order Outstandings');
  const table = page.getByTestId('t-jw-table');
  await expect(table).toContainText('Stitching Unit A');
  await expect(table).toContainText('Order No. 1');
  const shirtRow = table.locator('[role="row"]', { hasText: 'JW Shirt' });
  await expect(shirtRow).toContainText('400 Pcs');
  await expect(shirtRow).toContainText('380 Pcs');
  await expect(shirtRow).toContainText('20 Pcs');
  const fabricRow = table.locator('[role="row"]', { hasText: 'JW Fabric' }).filter({ hasNotText: 'Waste' });
  await expect(fabricRow).toContainText('1,000.00 Mtr');
  await expect(fabricRow).toContainText('950.00 Mtr');
  await expect(fabricRow).toContainText('50.00 Mtr');
  await expect(fabricRow.locator('[role="gridcell"]').last()).toHaveText('0');
  // Enter drills into the order.
  await table.locator('[role="row"]', { hasText: 'Order No. 1' }).click();
  await press(page, 'Enter');
  await expectTitle(page, 'Order Voucher Alteration');
  await press(page, 'Esc');
  await expectTitle(page, 'Job Work Out Order Outstandings');
  await expect(barButton(page, 'F8')).toContainText('Show All Orders');

  // Ctrl+H → Stock with Job Worker: nothing left there now.
  await press(page, 'Ctrl+H');
  await typeText(page, 'Stock with');
  await press(page, 'Enter');
  await expectTitle(page, 'Stock with Job Worker');
  await expect(page.getByTestId('t-jw-table')).toContainText('Stitching Unit A');
  await press(page, 'Esc');
  await expectTitle(page, 'Job Work Reports');

  // ITC-04: Table 4 (1,000 m sent, ₹1,00,000) and Table 5A (380 shirts + 50 m back, 15 m losses).
  await press(page, '4');
  await expectTitle(page, 'ITC-04');
  const itc = page.getByTestId('t-jw-table');
  await expect(itc).toContainText('4. Inputs / capital goods sent to job worker');
  await expect(itc).toContainText('1,00,000.00');
  await expect(itc).toContainText('5A. Goods received back from job worker');
  await expect(itc).toContainText('losses & wastes 15.00 MTR-METERS');
  const download = page.waitForEvent('download');
  await press(page, 'Alt+E');
  const json = await download;
  expect(json.suggestedFilename()).toMatch(/^ITC04_.*\.json$/);
  const xdl = page.waitForEvent('download');
  await press(page, 'Alt+X');
  expect((await xdl).suggestedFilename()).toMatch(/^ITC04_.*\.xlsx$/);
});

test('godown master: "Third party stock with us" shows with job work on; that stock is not ours', async ({
  page,
}) => {
  await openTally(page);
  const { companyId } = await seedSample(page);
  await withTally(
    page,
    (t, cid: string) => {
      const s = t.store as unknown as {
        get(id: string): { id: string; data: Record<string, unknown> } | undefined;
        put(r: unknown): void;
      };
      const c = s.get(cid)!;
      s.put({ ...c, data: { ...c.data, features: { ...(c.data.features as object), jobWork: true } } });
    },
    companyId,
  );
  await page.evaluate(() =>
    (window as unknown as { __tally: { nav: { push(s: string, p: unknown): void } } }).__tally.nav.push(
      'godown.create',
      {},
    ),
  );
  await enter(page, 't-inv-name', 'Principal Store');
  // Alias → Under → Address → Our stock with third party → Third party stock with us.
  for (let i = 0; i < 6; i++) {
    const id = await page.evaluate(
      () => (document.activeElement as HTMLElement | null)?.dataset.testid ?? '',
    );
    if (id === 't-inv-thirdparty-with-us') break;
    await press(page, 'Enter');
  }
  await focused(page, 't-inv-thirdparty-with-us');
  await press(page, 'y');
  await press(page, 'Ctrl+A');
  const g = await withTally(
    page,
    (t, cid: string) => t.store.list(cid, 'godown').find((r) => r.data.name === 'Principal Store')?.data,
    companyId,
  );
  expect(g).toMatchObject({ name: 'Principal Store', thirdPartyWithUs: true, thirdParty: false });
});
