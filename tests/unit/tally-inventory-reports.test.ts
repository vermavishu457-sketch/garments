import { describe, expect, it } from 'vitest';
import { defaultCompany, seedCompany } from '@/lib/tally/defaults';
import { getBooks } from '@/lib/tally/engine/books';
import {
  categorySummary,
  godownList,
  itemPeriod,
  movementAnalysis,
  negativeStock,
  orderOutstanding,
  reorderStatus,
  stockItemVouchers,
  stockMonthly,
  stockSummary,
} from '@/lib/tally/engine/inventory-reports';
import { newId } from '@/lib/tally/ids';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type { InventoryEntry, Kind, KindData, StockItem, TallyRecord, Voucher } from '@/lib/tally/types';

const FROM = '2026-04-01';
const TO = '2027-03-31';

async function setup() {
  const store = new TallyStore();
  await store.open('inv-test', { db: memoryDb() });
  const company = defaultCompany({
    name: 'Inventory Test',
    fyStart: FROM,
    state: 'Maharashtra',
    features: { inventory: true, integrateInventory: true, multipleGodowns: true, orders: true } as never,
  });
  const records = seedCompany(company);
  store.putMany(records);
  const companyId = records[0]!.id;
  const put = <K extends Kind>(kind: K, data: KindData[K]) => {
    const id = newId();
    store.put({ id, companyId, kind, data, deleted: false, updatedAt: '' } as TallyRecord<K>);
    return id;
  };
  const b0 = getBooks(store, companyId);
  const vt = (name: string) => [...b0.voucherTypes.values()].find((v) => v.data.name === name)!.id;
  const gid = (name: string) => b0.groupByName(name)!.id;
  const main = [...b0.godowns.values()].find((g) => g.data.name === 'Main Location')!.id;
  const warehouse = put('godown', { name: 'Warehouse', parentId: null });
  const pcs = put('unit', { type: 'simple', symbol: 'Pcs', decimals: 0 });
  const shirts = put('stockGroup', { name: 'Shirts', parentId: null, addQuantities: true });
  const trousers = put('stockGroup', { name: 'Trousers', parentId: null, addQuantities: false });
  const cotton = put('stockCategory', { name: 'Cotton', parentId: null });
  const item = (name: string, groupId: string, extra: Partial<StockItem> = {}) =>
    put('stockItem', {
      name,
      groupId,
      categoryId: null,
      unitId: pcs,
      gstApplicable: true,
      gstRate: 5,
      costingMethod: 'avg',
      marketValuation: 'avg-price',
      openingQty: 0,
      openingRate: 0,
      openingValue: 0,
      ...extra,
    });
  const tshirt = item('T-Shirt', shirts, {
    openingQty: 10,
    openingRate: 100,
    openingValue: 1000,
    openingGodownId: main,
    categoryId: cotton,
    reorderLevel: 10,
    minOrderQty: 15,
  });
  const polo = item('Polo', shirts, { categoryId: cotton });
  const jeans = item('Jeans', trousers);
  const ledger = (name: string, group: string) =>
    put('ledger', {
      name,
      groupId: gid(group),
      openingBalance: 0,
      billWise: false,
      inventoryAffected: false,
      costCentresApplicable: false,
    });
  const sales = ledger('Sales', 'Sales Accounts');
  const purchase = ledger('Purchase', 'Purchase Accounts');
  const customer = ledger('Customer One', 'Sundry Debtors');
  const supplier = ledger('Supplier One', 'Sundry Creditors');

  let no = 1;
  const voucher = (
    type: string,
    date: string,
    party: string | null,
    lines: (Partial<InventoryEntry> & { stockItemId: string; qty: number; rate: number; inward: boolean })[],
    extra: Partial<Voucher> = {},
  ) => {
    const inv: InventoryEntry[] = lines.map((l) => ({
      id: newId(),
      godownId: main,
      amount: l.qty * l.rate,
      ...l,
    }));
    const total = inv.reduce((s, e) => s + e.amount, 0);
    const accounting = type === 'Sales' || type === 'Purchase';
    const id = put('voucher', {
      voucherTypeId: vt(type),
      number: String(no++),
      date,
      partyLedgerId: party,
      mode: accounting ? 'item-invoice' : 'inventory',
      ledgerEntries:
        accounting && party
          ? [
              { id: newId(), ledgerId: party, amount: type === 'Sales' ? total : -total },
              {
                id: newId(),
                ledgerId: type === 'Sales' ? sales : purchase,
                amount: type === 'Sales' ? -total : total,
              },
            ]
          : [],
      inventoryEntries: inv,
      ...extra,
    });
    return id;
  };

  const p1 = voucher('Purchase', '2026-05-01', supplier, [
    { stockItemId: tshirt, qty: 10, rate: 120, inward: true, ledgerId: purchase },
  ]);
  const s1 = voucher('Sales', '2026-05-02', customer, [
    { stockItemId: tshirt, qty: 15, rate: 200, inward: false, ledgerId: sales },
  ]);
  const so = voucher('Sales Order', '2026-04-20', customer, [
    { stockItemId: tshirt, qty: 20, rate: 200, inward: false, orderNo: 'SO/1' },
  ]);
  const dn = voucher('Delivery Note', '2026-05-03', customer, [
    { stockItemId: tshirt, qty: 3, rate: 200, inward: false, orderNo: 'SO/1' },
  ]);
  // Invoice for the delivery note: tracked → no stock movement, not delivered twice.
  voucher('Sales', '2026-05-04', customer, [
    {
      stockItemId: tshirt,
      qty: 3,
      rate: 200,
      inward: false,
      ledgerId: sales,
      trackingNo: dn,
      orderNo: 'SO/1',
    },
  ]);
  voucher('Purchase', '2026-06-10', supplier, [
    { stockItemId: polo, qty: 5, rate: 300, inward: true, ledgerId: purchase, godownId: warehouse },
  ]);
  voucher('Sales', '2026-06-15', customer, [
    { stockItemId: jeans, qty: 2, rate: 500, inward: false, ledgerId: sales },
  ]);

  return {
    store,
    companyId,
    tshirt,
    polo,
    jeans,
    shirts,
    trousers,
    cotton,
    main,
    warehouse,
    p1,
    s1,
    so,
    dn,
    supplier,
    customer,
    voucher,
  };
}

describe('inventory reports', () => {
  it('item period: opening, inwards, outwards and closing agree with Books.stockBalance', async () => {
    const t = await setup();
    const books = getBooks(t.store, t.companyId);
    const p = itemPeriod(books, t.tshirt, FROM, TO);
    expect(p.opening).toEqual({ qty: 10, rate: 100, value: 1000 });
    expect(p.inwards.qty).toBe(10);
    expect(p.inwards.value).toBe(1200);
    expect(p.outwards.qty).toBe(18); // 15 sold + 3 delivered (tracked invoice does not move stock)
    expect(p.outwards.value).toBe(3600);
    const bal = books.stockBalance(t.tshirt, TO);
    expect(p.closing).toEqual({ qty: bal.qty, rate: bal.rate, value: bal.value });
    expect(p.closing.qty).toBe(2);
    expect(p.closing.value).toBe(220); // (1000 + 1200) / 20 = 110 × 2
    expect(p.consumption).toBe(1980); // 18 × 110
    expect(p.grossProfit).toBe(1620);

    const lastPurchase = itemPeriod(books, t.tshirt, FROM, TO, { valuation: 'last-purchase' });
    expect(lastPurchase.closing.value).toBe(240);
  });

  it('stock summary groups items, adds quantities only where allowed, and totals', async () => {
    const t = await setup();
    const books = getBooks(t.store, t.companyId);
    const ss = stockSummary(books, { from: FROM, to: TO });
    expect(ss.lines.map((l) => l.name)).toEqual(['Shirts', 'Trousers']);
    const shirts = ss.lines[0]!;
    expect(shirts.kind).toBe('group');
    expect(shirts.showQty).toBe(true);
    expect(shirts.data.closing.qty).toBe(7);
    expect(shirts.data.closing.value).toBe(1720);
    const trousers = ss.lines[1]!;
    expect(trousers.showQty).toBe(false);
    expect(trousers.data.closing.qty).toBe(-2);
    expect(ss.total.data.closing.value).toBe(1720);
    expect(ss.total.showQty).toBe(true);
    expect(ss.total.data.closing.qty).toBe(5);
    expect(ss.total.data.closing.value).toBe(books.stockValue(TO));

    const detailed = stockSummary(books, { from: FROM, to: TO, expandAll: true });
    expect(detailed.lines.map((l) => `${l.level}:${l.name}`)).toEqual([
      '0:Shirts',
      '1:Polo',
      '1:T-Shirt',
      '0:Trousers',
      '1:Jeans',
    ]);
    const inGroup = stockSummary(books, { from: FROM, to: TO, stockGroupId: t.shirts });
    expect(inGroup.lines.map((l) => l.name)).toEqual(['Polo', 'T-Shirt']);
    const itemWise = stockSummary(books, { from: FROM, to: TO, itemWise: true });
    expect(itemWise.lines.map((l) => l.name)).toEqual(['Jeans', 'Polo', 'T-Shirt']);

    const cat = categorySummary(books, { from: FROM, to: TO });
    expect(cat.lines.map((l) => l.name)).toEqual(['Cotton']);
    expect(cat.lines[0]!.data.closing.value).toBe(1720);
  });

  it('godown summary splits stock by location', async () => {
    const t = await setup();
    const books = getBooks(t.store, t.companyId);
    const gl = godownList(books, { from: FROM, to: TO });
    const byName = Object.fromEntries(gl.lines.map((l) => [l.name, l]));
    expect(byName['Warehouse']!.data.closing.qty).toBe(5);
    expect(byName['Warehouse']!.data.closing.value).toBe(1500);
    expect(byName['Main Location']!.data.closing.qty).toBe(0); // 2 T-Shirts, −2 Jeans
    const wh = stockSummary(books, { from: FROM, to: TO, godownId: t.warehouse, expandAll: true });
    expect(wh.lines.map((l) => l.name)).toEqual(['Shirts', 'Polo']);
    expect(gl.total.data.closing.value).toBe(1720);
  });

  it('monthly summary and stock item vouchers carry a running balance', async () => {
    const t = await setup();
    const books = getBooks(t.store, t.companyId);
    const m = stockMonthly(books, [t.tshirt], FROM, TO);
    expect(m.months).toHaveLength(12);
    expect(m.opening.qty).toBe(10);
    expect(m.months[0]!.label).toBe('April');
    expect(m.months[0]!.closing.qty).toBe(10);
    expect(m.months[1]!.inwards).toMatchObject({ qty: 10, value: 1200 });
    expect(m.months[1]!.outwards).toMatchObject({ qty: 18, value: 3600 });
    expect(m.months[1]!.closing).toMatchObject({ qty: 2, value: 220 });
    expect(m.closing.value).toBe(220);
    expect(m.inwards.qty).toBe(10);

    const sv = stockItemVouchers(books, t.tshirt, FROM, TO);
    expect(sv.opening.qty).toBe(10);
    expect(sv.lines.map((l) => l.closing.qty)).toEqual([20, 5, 2]);
    expect(sv.lines[0]!.voucherId).toBe(t.p1);
    expect(sv.lines[0]!.particulars).toBe('Supplier One');
    expect(sv.lines[0]!.voucherType).toBe('Purchase');
    expect(sv.lines[1]!.outwards).toMatchObject({ qty: 15, value: 3000, rate: 200 });
    expect(sv.totalInwards).toMatchObject({ qty: 20, value: 2200 });
    expect(sv.closing.value).toBe(220);

    const may = stockItemVouchers(books, t.tshirt, '2026-05-02', '2026-05-31');
    expect(may.opening.qty).toBe(20);
    expect(may.lines).toHaveLength(2);
  });

  it('order outstanding matches deliveries by order no. without double counting tracked invoices', async () => {
    const t = await setup();
    const books = getBooks(t.store, t.companyId);
    const so = orderOutstanding(books, 'sales', TO);
    expect(so).toHaveLength(1);
    expect(so[0]).toMatchObject({
      orderNo: 'SO/1',
      ordered: 20,
      delivered: 3,
      pending: 17,
      pendingValue: 3400,
      partyName: 'Customer One',
    });
    expect(orderOutstanding(books, 'purchase', TO)).toHaveLength(0);
    // Before the delivery note, nothing was delivered.
    expect(orderOutstanding(books, 'sales', '2026-05-02')[0]!.pending).toBe(20);
  });

  it('fills several orders, oldest first, from one note against "SO/2, SO/3"', async () => {
    const t = await setup();
    t.voucher('Sales Order', '2026-04-21', t.customer, [
      { stockItemId: t.polo, qty: 4, rate: 300, inward: false, orderNo: 'SO/2' },
    ]);
    t.voucher('Sales Order', '2026-04-22', t.customer, [
      { stockItemId: t.polo, qty: 6, rate: 300, inward: false, orderNo: 'SO/3' },
    ]);
    t.voucher('Delivery Note', '2026-06-20', t.customer, [
      { stockItemId: t.polo, qty: 5, rate: 300, inward: false, orderNo: 'SO/2, SO/3' },
    ]);
    const books = getBooks(t.store, t.companyId);
    const polo = orderOutstanding(books, 'sales', TO).filter((l) => l.itemName === 'Polo');
    expect(polo.map((l) => [l.orderNo, l.delivered, l.pending])).toEqual([
      ['SO/2', 4, 0],
      ['SO/3', 1, 5],
    ]);
  });

  it('reorder status, negative stock and movement analysis', async () => {
    const t = await setup();
    const books = getBooks(t.store, t.companyId);
    const ro = reorderStatus(books, TO);
    expect(ro).toHaveLength(1);
    expect(ro[0]).toMatchObject({
      name: 'T-Shirt',
      closing: 2,
      salesOrdersPending: 17,
      purchaseOrdersPending: 0,
      nettAvailable: -15,
      reorderLevel: 10,
      shortfall: 25,
      orderToPlace: 25,
    });
    expect(reorderStatus(books, TO, { all: true })).toHaveLength(3);

    const neg = negativeStock(books, TO);
    expect(neg.map((n) => n.name)).toEqual(['Jeans']);
    expect(neg[0]!.closing.qty).toBe(-2);
    expect(neg[0]!.godowns).toEqual([{ godownId: t.main, name: 'Main Location', qty: -2 }]);

    const ma = movementAnalysis(books, FROM, TO);
    const ts = ma.find((m) => m.name === 'T-Shirt')!;
    expect(ts.inward).toEqual([
      expect.objectContaining({
        name: 'Supplier One',
        qty: 10,
        value: 1200,
        basicRate: 120,
        effectiveRate: 120,
        vouchers: 1,
      }),
    ]);
    expect(ts.outward[0]).toMatchObject({ name: 'Customer One', qty: 18, value: 3600, vouchers: 2 });
    expect(ma.map((m) => m.name)).toEqual(['Jeans', 'Polo', 'T-Shirt']);
  });
});
