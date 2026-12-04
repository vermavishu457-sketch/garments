/**
 * Advanced inventory (adv-inventory): batches, stock ageing (FIFO), price levels / price
 * lists, Bill of Materials consumption and Stock Query — every figure hand-checked.
 */
import { describe, expect, it } from 'vitest';
import { fillFromBom } from '@/components/tally/screens/adv-inventory/bom';
import { draftToSlabs, withPriceList } from '@/components/tally/screens/adv-inventory/logic';
import { buildVoucher, emptyDraft, emptyLine } from '@/components/tally/screens/vouchers/inventory/model';
import { defaultCompany, seedCompany } from '@/lib/tally/defaults';
import { getBooks } from '@/lib/tally/engine/books';
import {
  activeBatches,
  ageingAnalysis,
  batchItems,
  batchVouchers,
  bomConsumption,
  bucketLabels,
  bucketOf,
  DEFAULT_AGE_BOUNDS,
  isBatchItem,
  itemAgeing,
  itemBatches,
  partyPriceRate,
  priceFor,
  priceListEntry,
  remainingLots,
  slabFor,
  stockQuery,
} from '@/lib/tally/engine/stock-adv';
import { newId } from '@/lib/tally/ids';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type {
  CompanyFeatures,
  InventoryEntry,
  StockItem,
  TallyRecord,
  Voucher,
  VoucherBase,
} from '@/lib/tally/types';

async function setup(features: Partial<CompanyFeatures> = {}) {
  const store = new TallyStore();
  await store.open(`test-adv-inv-${newId()}`, { db: memoryDb() });
  const company = defaultCompany({ name: 'Adv Inventory Test', fyStart: '2026-04-01', state: 'Maharashtra' });
  company.features = { ...company.features, batches: true, priceLevels: true, orders: true, ...features };
  company.priceLevels = ['Wholesale', 'Retail'];
  const records = seedCompany(company);
  store.putMany(records);
  const companyId = records[0]!.id;
  const put = <K extends TallyRecord['kind']>(kind: K, data: TallyRecord<K>['data'], id = newId()) => {
    store.put({ id, companyId, kind, data, deleted: false, updatedAt: '' } as TallyRecord);
    return id;
  };
  const books0 = getBooks(store, companyId);
  const vt = (base: VoucherBase) => {
    const found = [...books0.voucherTypes.values()].find((v) => v.data.base === base);
    if (found) return found.id;
    return put('voucherType', {
      name: base,
      base,
      abbreviation: base.slice(0, 4),
      isActive: true,
      numbering: 'automatic',
      startingNumber: 1,
      useEffectiveDates: false,
      allowZeroValued: false,
      isOptionalByDefault: false,
      commonNarration: true,
      printAfterSave: false,
    });
  };
  const unit = (symbol: string, decimals = 0) => put('unit', { type: 'simple', symbol, decimals });
  const main = [...books0.godowns.values()].find((g) => g.data.name === 'Main Location')!.id;
  const group = (name: string) => put('stockGroup', { name, parentId: null, addQuantities: true });
  const item = (
    name: string,
    unitId: string,
    opening: [number, number] = [0, 0],
    extra: Partial<StockItem> = {},
  ) =>
    put('stockItem', {
      name,
      groupId: null,
      categoryId: null,
      unitId,
      gstApplicable: false,
      costingMethod: 'avg',
      marketValuation: 'avg-price',
      openingQty: opening[0],
      openingRate: opening[1],
      openingValue: opening[0] * opening[1],
      openingGodownId: main,
      ...extra,
    } as StockItem);
  const ledger = (name: string, groupName: string, extra: Record<string, unknown> = {}) => {
    const g = books0.groupByName(groupName)!;
    return put('ledger', {
      name,
      groupId: g.id,
      openingBalance: 0,
      billWise: false,
      inventoryAffected: false,
      costCentresApplicable: false,
      ...extra,
    });
  };
  let n = 0;
  const voucher = (
    base: VoucherBase,
    date: string,
    lines: Partial<InventoryEntry>[],
    extra: Partial<Voucher> = {},
  ) =>
    put('voucher', {
      voucherTypeId: vt(base),
      number: String(++n),
      date,
      mode: 'inventory',
      ledgerEntries: [],
      inventoryEntries: lines.map((l) => ({
        id: newId(),
        stockItemId: '',
        godownId: main,
        qty: 0,
        rate: 0,
        amount: 0,
        inward: base === 'Purchase' || base === 'Receipt Note',
        ...l,
      })),
      ...extra,
    } as Voucher);
  return {
    store,
    companyId,
    books: () => getBooks(store, companyId),
    put,
    vt,
    unit,
    item,
    group,
    ledger,
    voucher,
    main,
  };
}

/* ------------------------------------------------------------------ batches */

describe('batches', () => {
  async function syrup() {
    const t = await setup();
    const btl = t.unit('Btl');
    const id = t.item('Cough Syrup', btl, [10, 5], {
      batchWise: true,
      useExpiry: true,
      openingBatch: 'OP1',
      openingExpiryDate: '2027-01-31',
    });
    const p1 = t.voucher('Purchase', '2026-05-01', [
      { stockItemId: id, qty: 20, rate: 6, amount: 120, batch: 'B1', expiryDate: '2027-06-30' },
    ]);
    t.voucher('Purchase', '2026-06-01', [{ stockItemId: id, qty: 10, rate: 7, amount: 70, batch: 'B2' }]);
    const s1 = t.voucher('Sales', '2026-07-01', [
      { stockItemId: id, qty: 15, rate: 10, amount: 150, batch: 'B1' },
    ]);
    t.voucher('Sales', '2026-07-02', [{ stockItemId: id, qty: 5, rate: 10, amount: 50, batch: 'OP1' }]);
    return { ...t, id, p1, s1 };
  }

  it('batch-wise items need the company feature and the item flag', async () => {
    const t = await syrup();
    const books = t.books();
    expect(isBatchItem(books, t.id)).toBe(true);
    const plain = t.item('Plain', t.unit('Nos'));
    expect(isBatchItem(t.books(), plain)).toBe(false);
    const off = await setup({ batches: false });
    const offItem = off.item('X', off.unit('Nos'), [0, 0], { batchWise: true });
    expect(isBatchItem(off.books(), offItem)).toBe(false);
  });

  it('inwards / outwards / closing per batch, valued at the batch cost', async () => {
    const t = await syrup();
    const list = itemBatches(t.books(), t.id, null, '2027-03-31');
    expect(list.map((b) => b.label)).toEqual(['OP1', 'B1', 'B2']);
    const [op, b1, b2] = list;
    // OP1: opening 10 @ 5, sold 5 → 5 left = 25.00
    expect(op!.opening.qty).toBe(10);
    expect(op!.outwards).toEqual({ qty: 5, value: 50 });
    expect(op!.closing).toEqual({ qty: 5, rate: 5, value: 25 });
    expect(op!.expiryDate).toBe('2027-01-31');
    // B1: 20 @ 6 = 120 in, 15 out (sales value 150) → 5 × 6 = 30.00
    expect(b1!.inwards).toEqual({ qty: 20, value: 120 });
    expect(b1!.outwards).toEqual({ qty: 15, value: 150 });
    expect(b1!.closing).toEqual({ qty: 5, rate: 6, value: 30 });
    expect(b1!.expiryDate).toBe('2027-06-30');
    // B2: 10 @ 7 = 70
    expect(b2!.closing).toEqual({ qty: 10, rate: 7, value: 70 });
    // Total closing qty agrees with the item's stock (10 + 20 + 10 − 15 − 5 = 20).
    expect(t.books().stockBalance(t.id, '2027-03-31').qty).toBe(20);
  });

  it('a period moves earlier vouchers into the opening', async () => {
    const t = await syrup();
    const [op, b1, b2] = itemBatches(t.books(), t.id, '2026-06-15', '2027-03-31');
    expect(op!.opening.qty).toBe(10);
    expect(b1!.opening).toEqual({ qty: 20, value: 120 });
    expect(b1!.inwards.qty).toBe(0);
    expect(b1!.outwards.qty).toBe(15);
    expect(b2!.opening.qty).toBe(10);
  });

  it('active batches on a date, leaving out the voucher being altered', async () => {
    const t = await syrup();
    const books = t.books();
    expect(activeBatches(books, t.id, '2026-06-15').map((b) => [b.label, b.closing.qty])).toEqual([
      ['OP1', 10],
      ['B1', 20],
      ['B2', 10],
    ]);
    // After the sale of 15 from B1, altering that sale shows B1 with its 20 again.
    expect(activeBatches(books, t.id, '2026-07-15').find((b) => b.name === 'B1')!.closing.qty).toBe(5);
    expect(activeBatches(books, t.id, '2026-07-15', t.s1).find((b) => b.name === 'B1')!.closing.qty).toBe(20);
    // Before the purchase only the opening batch exists.
    expect(activeBatches(books, t.id, '2026-04-30').map((b) => b.label)).toEqual(['OP1']);
  });

  it('batch vouchers with the running closing', async () => {
    const t = await syrup();
    const r = batchVouchers(t.books(), t.id, 'B1', '2026-04-01', '2027-03-31');
    expect(r.opening).toBe(0);
    expect(r.lines.map((l) => [l.inQty, l.outQty, l.closing])).toEqual([
      [20, 0, 20],
      [0, 15, 5],
    ]);
    expect(r.closing).toBe(5);
    expect(r.lines[0]!.voucherId).toBe(t.p1);
    const op = batchVouchers(t.books(), t.id, 'OP1', '2026-04-01', '2027-03-31');
    expect([op.opening, op.closing]).toEqual([10, 5]);
    expect(batchItems(t.books())).toEqual([t.id]);
  });

  it('a Physical Stock count of a batch resets that batch only', async () => {
    const t = await syrup();
    t.voucher('Physical Stock', '2026-08-01', [{ stockItemId: t.id, qty: 8, batch: 'B2', inward: true }]);
    const b2 = itemBatches(t.books(), t.id, null, '2027-03-31').find((b) => b.name === 'B2')!;
    expect(b2.closing.qty).toBe(8);
    expect(b2.outwards.qty).toBe(2);
  });
});

/* ------------------------------------------------------------------ ageing */

describe('stock ageing (FIFO)', () => {
  async function cloth() {
    const t = await setup();
    const mtr = t.unit('Mtr');
    const fabric = t.group('Fabric');
    // Opening 100 @ 10, purchases 60 @ 12 (1-Aug) and 40 @ 12 (15-Oct) → average cost 2200 / 200 = 11.
    const id = t.item('Cloth', mtr, [100, 10], { groupId: fabric });
    t.voucher('Purchase', '2026-08-01', [{ stockItemId: id, qty: 60, rate: 12, amount: 720 }]);
    t.voucher('Sales', '2026-09-01', [{ stockItemId: id, qty: 130, rate: 20, amount: 2600 }]);
    t.voucher('Purchase', '2026-10-15', [{ stockItemId: id, qty: 40, rate: 12, amount: 480 }]);
    return { ...t, id, fabric };
  }

  it('buckets: ≤45, ≤90, ≤180, more', () => {
    expect(bucketLabels(DEFAULT_AGE_BOUNDS)).toEqual([
      '0-45 days',
      '45-90 days',
      '90-180 days',
      '> 180 days',
    ]);
    expect([0, 45, 46, 90, 91, 180, 181, 400].map((a) => bucketOf(a, DEFAULT_AGE_BOUNDS))).toEqual([
      0, 0, 1, 1, 2, 2, 3, 3,
    ]);
  });

  it('outwards consume the oldest lots first', async () => {
    const t = await cloth();
    // The sale of 130 takes the opening 100 and 30 of the August lot.
    const { lots, short } = remainingLots(t.books(), t.id, '2026-12-01');
    expect(short).toBe(0);
    expect(lots.map((l) => [l.date, l.qty, l.rate])).toEqual([
      ['2026-08-01', 30, 12],
      ['2026-10-15', 40, 12],
    ]);
  });

  it('closing split by age, valued at average cost (11.00)', async () => {
    const t = await cloth();
    const f = itemAgeing(t.books(), t.id, '2026-12-01', DEFAULT_AGE_BOUNDS);
    // 1-Aug → 1-Dec = 122 days (90-180); 15-Oct → 1-Dec = 47 days (45-90).
    expect(f.qty).toEqual([0, 40, 30, 0]);
    expect(f.value).toEqual([0, 440, 330, 0]);
    expect(f.totalQty).toBe(70);
    expect(f.totalValue).toBe(770);
    expect(t.books().stockBalance(t.id, '2026-12-01').value).toBe(770);
    // Custom periods 30 / 60: the August lot is older than 60, the October lot between 30 and 60.
    expect(itemAgeing(t.books(), t.id, '2026-12-01', [30, 60]).qty).toEqual([0, 40, 30]);
  });

  it('group lines add up their items; the grand total too', async () => {
    const t = await cloth();
    const pcs = t.unit('Pcs');
    t.item('Loose Buttons', pcs, [50, 2]); // Primary, opening lot dated books beginning
    const r = ageingAnalysis(t.books(), null, '2026-12-01', DEFAULT_AGE_BOUNDS);
    expect(r.lines.map((l) => [l.kind, l.name])).toEqual([
      ['group', 'Fabric'],
      ['item', 'Loose Buttons'],
    ]);
    expect(r.lines[0]!.figures.qty).toEqual([0, 40, 30, 0]);
    expect(r.lines[0]!.showQty).toBe(true);
    // 1-Apr → 1-Dec = 244 days → "> 180": 50 × 2 = 100.
    expect(r.lines[1]!.figures.value).toEqual([0, 0, 0, 100]);
    expect(r.total.totalValue).toBe(870);
    expect(r.total.value).toEqual([0, 440, 330, 100]);
  });

  it('negative stock is reported as short, not aged', async () => {
    const t = await setup();
    const id = t.item('Thread', t.unit('Nos'), [5, 1]);
    t.voucher('Sales', '2026-05-01', [{ stockItemId: id, qty: 8, rate: 2, amount: 16 }]);
    expect(remainingLots(t.books(), id, '2026-06-01')).toEqual({ lots: [], short: 3 });
    // A later purchase first covers the shortage.
    t.voucher('Purchase', '2026-06-10', [{ stockItemId: id, qty: 10, rate: 1, amount: 10 }]);
    const r = remainingLots(t.books(), id, '2026-07-01');
    expect(r.short).toBe(0);
    expect(r.lots.map((l) => l.qty)).toEqual([7]);
  });
});

/* -------------------------------------------------------------- price lists */

describe('price levels and price lists', () => {
  const slabs = [
    { lessThanQty: 10, rate: 100 },
    { fromQty: 10, lessThanQty: 50, rate: 95, discount: 2 },
    { fromQty: 50, rate: 90, discount: 5 },
  ];
  const item = {
    priceList: [
      { level: 'Wholesale', from: '2026-04-01', slabs },
      { level: 'Wholesale', from: '2026-10-01', slabs: [{ rate: 80 }] },
      { level: 'Retail', from: '2026-04-01', slabs: [{ rate: 120 }] },
    ],
  } as unknown as StockItem;

  it('picks the latest list applicable on the date and the quantity slab', () => {
    expect(priceListEntry(item, 'Wholesale', '2026-06-01')!.from).toBe('2026-04-01');
    expect(priceListEntry(item, 'wholesale', '2026-10-15')!.from).toBe('2026-10-01');
    expect(priceListEntry(item, 'Wholesale', '2026-03-31')).toBeNull();
    expect(priceListEntry(item, 'Dealer', '2026-06-01')).toBeNull();
    const e = priceListEntry(item, 'Wholesale', '2026-06-01');
    expect(slabFor(e, null)!.rate).toBe(100);
    expect(slabFor(e, 9.99)!.rate).toBe(100);
    expect(slabFor(e, 10)!.rate).toBe(95);
    expect(slabFor(e, 50)!.rate).toBe(90);
  });

  it('rate less discount: 95 less 2% = 93.10, 90 less 5% = 85.50', () => {
    expect(priceFor(item, 'Wholesale', '2026-06-01', 5)).toEqual({ rate: 100, discount: 0, net: 100 });
    expect(priceFor(item, 'Wholesale', '2026-06-01', 20)).toEqual({ rate: 95, discount: 2, net: 93.1 });
    expect(priceFor(item, 'Wholesale', '2026-06-01', 60)!.net).toBe(85.5);
    expect(priceFor(item, 'Wholesale', '2026-11-01', 60)!.net).toBe(80);
    expect(priceFor(item, 'Retail', '2026-06-01', 1)!.net).toBe(120);
  });

  it('party rate comes from the party price level (only with the feature on)', async () => {
    const t = await setup();
    const id = t.item('Kurti', t.unit('Pcs'), [0, 0], { priceList: item.priceList });
    const wholesale = t.ledger('Wholesale Buyer', 'Sundry Debtors', { priceLevel: 'Wholesale' });
    const plain = t.ledger('Walk-in Buyer', 'Sundry Debtors');
    const books = t.books();
    expect(partyPriceRate(books, wholesale, id, '2026-06-01', 20)).toBe(93.1);
    expect(partyPriceRate(books, wholesale, id, '2026-06-01', null)).toBe(100);
    expect(partyPriceRate(books, plain, id, '2026-06-01', 20)).toBeNull();
    expect(partyPriceRate(books, null, id, '2026-06-01', 20)).toBeNull();
    const off = await setup({ priceLevels: false });
    const offItem = off.item('Kurti', off.unit('Pcs'), [0, 0], { priceList: item.priceList });
    const offParty = off.ledger('Wholesale Buyer', 'Sundry Debtors', { priceLevel: 'Wholesale' });
    expect(partyPriceRate(off.books(), offParty, offItem, '2026-06-01', 20)).toBeNull();
  });

  it('price list screen rows → slabs (From = previous Less Than) and upsert by level + date', () => {
    expect(
      draftToSlabs([
        { lessThan: 10, rate: 100, disc: null },
        { lessThan: 50, rate: 95, disc: 2 },
        { lessThan: null, rate: 90, disc: 5 },
      ]),
    ).toEqual(slabs);
    expect(draftToSlabs([{ lessThan: null, rate: null, disc: null }])).toEqual([]);
    const next = withPriceList(item, 'Wholesale', '2026-10-01', [{ rate: 82 }]);
    expect(next.filter((p) => p.level === 'Wholesale').map((p) => [p.from, p.slabs[0]!.rate])).toEqual([
      ['2026-04-01', 100],
      ['2026-10-01', 82],
    ]);
    expect(withPriceList(item, 'Retail', '2026-04-01', null).some((p) => p.level === 'Retail')).toBe(false);
  });
});

/* ----------------------------------------------------------------------- BoM */

describe('bill of materials', () => {
  async function shirt() {
    const t = await setup();
    const mtr = t.unit('Mtr', 2);
    const pcs = t.unit('Pcs');
    const fabric = t.item('Poplin', mtr, [100, 50]); // 5,000.00
    const buttons = t.item('Buttons', pcs, [1000, 2]); // 2,000.00
    // 10 shirts need 16 Mtr of poplin and 80 buttons.
    const shirtId = t.item('Shirt', pcs, [0, 0], {
      bom: {
        name: 'Shirt BoM',
        unitQty: 10,
        components: [
          { stockItemId: fabric, qty: 16 },
          { stockItemId: buttons, qty: 80 },
        ],
      },
    });
    return { ...t, fabric, buttons, shirtId };
  }

  it('consumption = component qty × produced ÷ unit of manufacture, at average cost', async () => {
    const t = await shirt();
    const r = bomConsumption(t.books(), t.shirtId, 25, '2026-06-01', t.main)!;
    // 16 × 25 / 10 = 40 Mtr @ 50 = 2,000; 80 × 25 / 10 = 200 Pcs @ 2 = 400.
    expect(r.lines.map((l) => [l.qty, l.rate, l.amount, l.godownId])).toEqual([
      [40, 50, 2000, t.main],
      [200, 2, 400, t.main],
    ]);
    expect(r.total).toBe(2400);
    expect(bomConsumption(t.books(), t.fabric, 5, '2026-06-01', t.main)).toBeNull();
  });

  it('a Manufacturing Journal filled from the BoM moves stock and value correctly', async () => {
    const t = await shirt();
    const books = t.books();
    const draft = emptyDraft('1', '2026-06-01');
    draft.dest = [
      { ...emptyLine(), itemId: t.shirtId, godownId: t.main, qty: 25, perUnitId: null },
      emptyLine(),
    ];
    const filled = fillFromBom(books, draft, draft.date, t.main)!;
    const src = filled.source.filter((l) => l.itemId);
    expect(src.map((l) => [l.itemId, l.qty, l.rate, l.amount])).toEqual([
      [t.fabric, 40, 50, 2000],
      [t.buttons, 200, 2, 400],
    ]);
    // Produced line valued at the cost of its components: 2,400 / 25 = 96.
    expect([filled.dest[0]!.rate, filled.dest[0]!.amount]).toEqual([96, 2400]);
    // Changing the produced quantity regenerates the same lines (keys kept).
    const again = fillFromBom(
      books,
      { ...filled, dest: [{ ...filled.dest[0]!, qty: 10 }, ...filled.dest.slice(1)] },
      draft.date,
      t.main,
    )!;
    expect(again.source.filter((l) => l.itemId).map((l) => [l.key, l.qty])).toEqual([
      [src[0]!.key, 16],
      [src[1]!.key, 80],
    ]);

    const vtId = t.vt('Manufacturing Journal');
    const data = buildVoucher(filled, {
      voucherTypeId: vtId,
      base: 'Manufacturing Journal',
      defaultGodownId: t.main,
      items: books.stockItems,
    });
    t.put('voucher', data);
    const after = t.books();
    expect(after.stockBalance(t.fabric, '2026-06-30')).toMatchObject({ qty: 60, value: 3000 });
    expect(after.stockBalance(t.buttons, '2026-06-30')).toMatchObject({ qty: 800, value: 1600 });
    expect(after.stockBalance(t.shirtId, '2026-06-30')).toMatchObject({ qty: 25, rate: 96, value: 2400 });
    // Total stock value unchanged by manufacturing: 5,000 + 2,000 = 3,000 + 1,600 + 2,400.
    expect(after.stockValue('2026-06-30')).toBe(7000);
  });

  it('manual consumption lines of other items are kept', async () => {
    const t = await shirt();
    const thread = t.item('Thread', t.unit('Cone'), [10, 40]);
    const books = t.books();
    const draft = emptyDraft('1', '2026-06-01');
    draft.source = [{ ...emptyLine(), itemId: thread, qty: 1, rate: 40, amount: 40 }, emptyLine()];
    draft.dest = [{ ...emptyLine(), itemId: t.shirtId, qty: 10 }, emptyLine()];
    const filled = fillFromBom(books, draft, draft.date, t.main)!;
    expect(filled.source.filter((l) => l.itemId).map((l) => l.itemId)).toEqual([thread, t.fabric, t.buttons]);
    expect(filled.source[filled.source.length - 1]!.itemId).toBeNull();
  });
});

/* ------------------------------------------------------------- stock query */

describe('stock query', () => {
  it('details, godowns, batches, last purchases / sales, prices and pending orders', async () => {
    const t = await setup();
    const btl = t.unit('Btl');
    const store2 = t.put('godown', { name: 'Store 2', parentId: null });
    const id = t.item('Cough Syrup', btl, [10, 5], {
      batchWise: true,
      openingBatch: 'OP1',
      standardCost: 5.5,
      standardPrice: 12,
      priceList: [{ level: 'Retail', from: '2026-04-01', slabs: [{ rate: 12 }] }],
    });
    for (let i = 1; i <= 6; i++)
      t.voucher('Purchase', `2026-05-0${i}`, [
        { stockItemId: id, qty: i, rate: 6, amount: 6 * i, batch: `P${i}` },
      ]);
    t.voucher('Purchase', '2026-05-10', [
      { stockItemId: id, qty: 4, rate: 6, amount: 24, godownId: store2, batch: 'S2' },
    ]);
    t.voucher('Sales', '2026-06-01', [{ stockItemId: id, qty: 3, rate: 10, amount: 30, batch: 'P6' }]);
    t.voucher(
      'Sales Order',
      '2026-06-05',
      [{ stockItemId: id, qty: 8, rate: 10, amount: 80, orderNo: 'SO-1', inward: false }],
      { number: 'SO-1' },
    );
    t.voucher('Delivery Note', '2026-06-06', [
      { stockItemId: id, qty: 3, rate: 10, amount: 30, orderNo: 'SO-1', batch: 'P5', inward: false },
    ]);
    const q = stockQuery(t.books(), id, '2026-06-30')!;
    // 10 + (1+…+6 = 21) + 4 − 3 − 3 = 29
    expect(q.closing.qty).toBe(29);
    expect(q.godowns.map((g) => [g.name, g.qty])).toEqual([
      ['Main Location', 25],
      ['Store 2', 4],
    ]);
    expect(q.purchases.map((p) => p.qty)).toEqual([4, 6, 5, 4, 3]);
    expect(q.sales.map((s) => [s.qty, s.rate])).toEqual([[3, 10]]);
    expect(q.batches.find((b) => b.name === 'P6')!.closing.qty).toBe(3);
    expect(q.batches.find((b) => b.name === 'P5')!.closing.qty).toBe(2);
    expect(q.prices).toEqual([{ level: 'Retail', from: '2026-04-01', slabs: [{ rate: 12 }] }]);
    expect(q.pendingSales).toBe(5);
    expect(q.pendingPurchase).toBe(0);
  });
});

/* ------------------------------------------------------------- performance */

describe('performance with 20,000 vouchers', () => {
  it('stock query, ageing and batch reports stay fast', async () => {
    const { createLargeDataset } = await import('@/lib/tally/sample');
    const store = new TallyStore();
    await store.open(`adv-perf-${newId()}`, { db: memoryDb() });
    const records = createLargeDataset(20_000, { fyStart: '2026-04-01' });
    store.putMany(records);
    const books = getBooks(store, records[0]!.id);
    books.stockValue('2027-03-31'); // warm the engine's own indexes
    const time = (fn: () => unknown) => {
      const t = performance.now();
      fn();
      return performance.now() - t;
    };
    const items = [...books.stockItems.keys()];
    const ageing = time(() => ageingAnalysis(books, null, '2027-03-31', DEFAULT_AGE_BOUNDS));
    const query = time(() => items.slice(0, 5).forEach((id) => stockQuery(books, id, '2027-03-31')));
    const batches = time(() => {
      batchItems(books);
      items.forEach((id) => itemBatches(books, id, null, '2027-03-31'));
    });
    // Measured on a loaded dev box: ageing ~100 ms, 5 queries ~220 ms (the first builds the entry index), all items batch-wise ~220 ms.
    expect(ageing).toBeLessThan(3000);
    expect(query).toBeLessThan(3000);
    expect(batches).toBeLessThan(3000);
    // Memoised: a second Stock Query of the same item is free.
    expect(time(() => stockQuery(books, items[0]!, '2027-03-31'))).toBeLessThan(5);
  }, 120_000);
});
