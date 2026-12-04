import { describe, expect, it } from 'vitest';
import {
  buildVoucher,
  draftFromVoucher,
  emptyDraft,
  emptyLine,
  gridTotals,
  inventoryInfo,
  lineAmount,
  mainGodownId,
  negativeStock,
  perFactor,
  rateFromAmount,
  validateDraft,
  withTrailing,
  type Draft,
  type DraftLine,
} from '@/components/tally/screens/vouchers/inventory/model';
import { defaultCompany, seedCompany } from '@/lib/tally/defaults';
import { getBooks } from '@/lib/tally/engine/books';
import { newId } from '@/lib/tally/ids';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type { StockItem, TallyRecord, VoucherBase } from '@/lib/tally/types';

async function setup() {
  const store = new TallyStore();
  await store.open('test-inv', { db: memoryDb() });
  const company = defaultCompany({ name: 'Inventory Test', fyStart: '2026-04-01', state: 'Maharashtra' });
  const records = seedCompany(company);
  store.putMany(records);
  const companyId = records[0]!.id;
  const books0 = getBooks(store, companyId);
  const vt = (base: VoucherBase) => {
    const found = [...books0.voucherTypes.values()].find((v) => v.data.base === base);
    if (found) return found.id;
    // e.g. Manufacturing Journal is not predefined: create it like a user would.
    const id = newId();
    store.put({
      id,
      companyId,
      kind: 'voucherType',
      deleted: false,
      updatedAt: '',
      data: {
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
      },
    });
    return id;
  };
  const unit = (symbol: string) => {
    const id = newId();
    store.put({
      id,
      companyId,
      kind: 'unit',
      deleted: false,
      updatedAt: '',
      data: { type: 'simple', symbol, decimals: 0 },
    });
    return id;
  };
  const pcs = unit('Pcs');
  const godown = (name: string) => {
    const id = newId();
    store.put({
      id,
      companyId,
      kind: 'godown',
      deleted: false,
      updatedAt: '',
      data: { name, parentId: null },
    });
    return id;
  };
  const item = (name: string, openingQty = 0, openingRate = 0, extra: Partial<StockItem> = {}) => {
    const id = newId();
    store.put({
      id,
      companyId,
      kind: 'stockItem',
      deleted: false,
      updatedAt: '',
      data: {
        name,
        groupId: null,
        categoryId: null,
        unitId: pcs,
        gstApplicable: false,
        costingMethod: 'avg',
        marketValuation: 'avg-price',
        openingQty,
        openingRate,
        openingValue: openingQty * openingRate,
        ...extra,
      },
    });
    return id;
  };
  const party = (() => {
    const id = newId();
    store.put({
      id,
      companyId,
      kind: 'ledger',
      deleted: false,
      updatedAt: '',
      data: {
        name: 'Shree Traders',
        groupId: books0.groupByName('Sundry Debtors')!.id,
        openingBalance: 0,
        billWise: false,
        inventoryAffected: false,
        costCentresApplicable: false,
      },
    });
    return id;
  })();
  const books = () => getBooks(store, companyId);
  const line = (itemId: string, qty: number, rate = 0, extra: Partial<DraftLine> = {}): DraftLine => ({
    ...emptyLine(),
    itemId,
    qty,
    rate,
    amount: qty * rate,
    ...extra,
  });
  /** Save a draft through buildVoucher exactly like the screen does. */
  const save = (
    base: VoucherBase,
    draft: Partial<Draft> & { date: string },
    id = newId(),
  ): TallyRecord<'voucher'> => {
    const b = books();
    const full: Draft = {
      ...emptyDraft(b.nextVoucherNumber(vt(base)), draft.date),
      partyLedgerId: party,
      ...draft,
    };
    const data = buildVoucher(full, {
      voucherTypeId: vt(base),
      base,
      defaultGodownId: mainGodownId(b),
      items: b.stockItems,
      existing: store.get<'voucher'>(id)?.data,
    });
    return store.put({ id, companyId, kind: 'voucher', deleted: false, updatedAt: '', data });
  };
  const qty = (itemId: string, date = '2027-03-31', godownId?: string | null) =>
    books().stockBalance(itemId, date, godownId).qty;
  return { store, companyId, item, godown, party, books, line, save, qty, vt, pcs };
}

describe('inventory vouchers — stock effects through the engine', () => {
  it('Stock Journal: source is consumed, destination is produced', async () => {
    const t = await setup();
    const cloth = t.item('Cotton Cloth', 100, 50);
    const shirt = t.item('Shirt', 0, 0);
    t.save('Stock Journal', {
      date: '2026-04-10',
      source: [t.line(cloth, 30, 50)],
      dest: [t.line(shirt, 20, 75)],
    });
    expect(t.qty(cloth)).toBe(70);
    expect(t.qty(shirt)).toBe(20);
    const v = t.books().vouchers[0]!;
    expect(v.data.inventoryEntries.map((e) => e.inward)).toEqual([false, true]);
    expect(v.data.mode).toBe('inventory');
    expect(v.data.ledgerEntries).toEqual([]);
  });

  it('Manufacturing Journal moves stock like a stock journal', async () => {
    const t = await setup();
    const thread = t.item('Thread', 500, 1);
    const kurta = t.item('Kurta', 0, 0);
    t.save('Manufacturing Journal', {
      date: '2026-05-01',
      source: [t.line(thread, 120, 1)],
      dest: [t.line(kurta, 12, 10)],
    });
    expect(t.qty(thread)).toBe(380);
    expect(t.qty(kurta)).toBe(12);
  });

  it('Stock Journal transfer between godowns keeps the total and moves per godown', async () => {
    const t = await setup();
    const shop = t.godown('Shop');
    const b0 = t.books();
    const main = mainGodownId(b0)!;
    const cap = t.item('Cap', 40, 20);
    t.save('Stock Journal', {
      date: '2026-04-15',
      source: [t.line(cap, 15, 20, { godownId: main })],
      dest: [t.line(cap, 15, 20, { godownId: shop })],
    });
    expect(t.qty(cap)).toBe(40);
    expect(t.qty(cap, '2027-03-31', main)).toBe(25);
    expect(t.qty(cap, '2027-03-31', shop)).toBe(15);
  });

  it('Physical Stock sets the counted quantity (absolute)', async () => {
    const t = await setup();
    const sock = t.item('Socks', 50, 10);
    t.save('Physical Stock', { date: '2026-06-30', source: [t.line(sock, 47, 10)] });
    expect(t.qty(sock, '2026-06-29')).toBe(50);
    expect(t.qty(sock)).toBe(47);
    // Later movements continue from the counted quantity.
    t.save('Delivery Note', { date: '2026-07-01', source: [t.line(sock, 7, 15)] });
    expect(t.qty(sock)).toBe(40);
  });

  it('outward notes reduce stock, inward notes increase it', async () => {
    const t = await setup();
    const tee = t.item('T-Shirt', 100, 100);
    const date = '2026-04-20';
    const cases: [VoucherBase, number][] = [
      ['Delivery Note', -10],
      ['Rejections Out', -5],
      ['Material Out', -3],
      ['Receipt Note', 20],
      ['Rejections In', 4],
      ['Material In', 6],
    ];
    let expected = 100;
    for (const [base, delta] of cases) {
      expect(inventoryInfo(base)!.inward).toBe(delta > 0);
      t.save(base, { date, source: [t.line(tee, Math.abs(delta), 100)] });
      expected += delta;
      expect(t.qty(tee)).toBe(expected);
    }
    expect(expected).toBe(112);
  });

  it('Sales Order and Purchase Order do not move stock', async () => {
    const t = await setup();
    const jeans = t.item('Jeans', 10, 500);
    t.save('Sales Order', { date: '2026-04-05', source: [t.line(jeans, 8, 900, { dueOn: '2026-04-30' })] });
    t.save('Purchase Order', { date: '2026-04-05', source: [t.line(jeans, 50, 450)] });
    expect(t.qty(jeans)).toBe(10);
    const orders = t.books().vouchers;
    expect(orders).toHaveLength(2);
    expect(orders[0]!.data.inventoryEntries[0]!.dueOn).toBeTruthy();
    expect(orders[0]!.data.inventoryEntries[0]!.orderNo).toBe(orders[0]!.data.number);
  });

  it('optional and cancelled inventory vouchers do not move stock', async () => {
    const t = await setup();
    const scarf = t.item('Scarf', 10, 100);
    t.save('Delivery Note', { date: '2026-04-05', isOptional: true, source: [t.line(scarf, 4, 150)] });
    expect(t.qty(scarf)).toBe(10);
    const v = t.save('Delivery Note', { date: '2026-04-06', source: [t.line(scarf, 3, 150)] });
    expect(t.qty(scarf)).toBe(7);
    t.store.put({ ...v, data: { ...v.data, isCancelled: true } });
    expect(t.qty(scarf)).toBe(10);
  });

  it('alteration replaces the old movement (same id)', async () => {
    const t = await setup();
    const belt = t.item('Belt', 30, 40);
    const v = t.save('Delivery Note', { date: '2026-04-08', source: [t.line(belt, 10, 60)] });
    expect(t.qty(belt)).toBe(20);
    const draft = draftFromVoucher(v.data, 'note');
    draft.source[0] = { ...draft.source[0]!, qty: 4 };
    t.save('Delivery Note', draft, v.id);
    expect(t.qty(belt)).toBe(26);
    expect(t.books().vouchers).toHaveLength(1);
  });
});

describe('inventory vouchers — draft model', () => {
  it('draftFromVoucher splits stock journal panes and round-trips', async () => {
    const t = await setup();
    const a = t.item('A', 10, 10);
    const b = t.item('B');
    const v = t.save('Stock Journal', {
      date: '2026-04-10',
      narration: 'cut',
      source: [t.line(a, 2, 10)],
      dest: [t.line(b, 1, 20)],
    });
    const d = draftFromVoucher(v.data, 'stock-journal');
    expect(d.source.filter((l) => l.itemId).map((l) => l.itemId)).toEqual([a]);
    expect(d.dest.filter((l) => l.itemId).map((l) => l.itemId)).toEqual([b]);
    // one trailing empty line per pane
    expect(d.source.at(-1)!.itemId).toBeNull();
    expect(d.dest.at(-1)!.itemId).toBeNull();
    expect(d.narration).toBe('cut');
    const dup = draftFromVoucher(v.data, 'stock-journal', { duplicate: true });
    expect(dup.source[0]!.key).not.toBe(v.data.inventoryEntries[0]!.id);
    expect(d.source[0]!.key).toBe(v.data.inventoryEntries[0]!.id);
  });

  it('withTrailing keeps exactly one empty line at the end', () => {
    const filled = { ...emptyLine(), itemId: 'x' };
    expect(withTrailing([filled]).length).toBe(2);
    expect(withTrailing([filled, emptyLine(), emptyLine()]).length).toBe(2);
    expect(withTrailing([]).length).toBe(1);
  });

  it('validation: party, zero quantity, godown, empty voucher', async () => {
    const t = await setup();
    const a = t.item('A', 10, 10);
    const b = t.books();
    const base: Draft = { ...emptyDraft('1', '2026-04-10'), partyLedgerId: t.party };
    expect(validateDraft(b, base, 'Delivery Note', { godownRequired: false })?.message).toMatch(
      /at least one/,
    );
    expect(
      validateDraft(b, { ...base, partyLedgerId: null, source: [t.line(a, 1, 1)] }, 'Delivery Note', {
        godownRequired: false,
      })?.message,
    ).toMatch(/Party/);
    expect(
      validateDraft(b, { ...base, source: [t.line(a, 0, 1)] }, 'Receipt Note', { godownRequired: false })
        ?.message,
    ).toMatch(/zero/);
    expect(
      validateDraft(b, { ...base, source: [t.line(a, 2, 1)] }, 'Stock Journal', { godownRequired: true }),
    ).toMatchObject({
      section: 'source',
      index: 0,
    });
    // physical stock accepts a zero count
    expect(
      validateDraft(
        b,
        { ...base, source: [t.line(a, 0, 0, { godownId: mainGodownId(b) })] },
        'Physical Stock',
        { godownRequired: true },
      ),
    ).toBeNull();
    expect(
      validateDraft(b, { ...base, source: [t.line(a, 2, 1)] }, 'Delivery Note', { godownRequired: false }),
    ).toBeNull();
  });

  it('negative stock warning for outward lines (and not after alteration of the same quantity)', async () => {
    const t = await setup();
    const a = t.item('A', 5, 10);
    const b = t.books();
    const draft: Draft = {
      ...emptyDraft('1', '2026-04-10'),
      partyLedgerId: t.party,
      source: [t.line(a, 8, 10)],
    };
    const neg = negativeStock(b, draft, 'Delivery Note');
    expect(neg).toHaveLength(1);
    expect(neg[0]).toMatchObject({ itemId: a, qty: -3, section: 'source', index: 0 });
    expect(negativeStock(b, { ...draft, source: [t.line(a, 5, 10)] }, 'Delivery Note')).toHaveLength(0);
    expect(negativeStock(b, draft, 'Receipt Note')).toHaveLength(0);
    expect(negativeStock(b, draft, 'Sales Order')).toHaveLength(0);
    // stock journal: consumption checked against production of the same item/godown
    const sj: Draft = { ...draft, source: [t.line(a, 8, 10)], dest: [t.line(a, 4, 10)] };
    expect(negativeStock(b, sj, 'Stock Journal')).toHaveLength(0);
    // altering a saved note of 5 → 5 is fine (its own movement is added back)
    const saved = t.save('Delivery Note', { date: '2026-04-10', source: [t.line(a, 5, 10)] });
    const b2 = t.books();
    const alt = draftFromVoucher(saved.data, 'note');
    expect(negativeStock(b2, alt, 'Delivery Note', saved)).toHaveLength(0);
    expect(negativeStock(b2, alt, 'Delivery Note')).toHaveLength(1);
  });

  it('amounts, alternate units and totals', async () => {
    const t = await setup();
    const box = t.store.put({
      id: newId(),
      companyId: t.companyId,
      kind: 'unit',
      deleted: false,
      updatedAt: '',
      data: { type: 'simple', symbol: 'Box', decimals: 0 },
    }).id;
    // 1 Box = 12 Pcs → per Box: qty 24 Pcs = 2 Box
    const item: StockItem = {
      name: 'Hanky',
      groupId: null,
      categoryId: null,
      unitId: t.pcs,
      altUnitId: box,
      conversion: 12,
      altConversion: 1,
      gstApplicable: false,
      costingMethod: 'avg',
      marketValuation: 'avg-price',
      openingQty: 0,
      openingRate: 0,
      openingValue: 0,
    };
    expect(perFactor(item, t.pcs)).toBe(1);
    expect(perFactor(item, box)).toBeCloseTo(1 / 12);
    expect(lineAmount(item, 24, 120, box)).toBe(240);
    expect(lineAmount(item, 24, 10, t.pcs)).toBe(240);
    expect(rateFromAmount(item, 24, 240, box)).toBe(120);
    const a = t.item('A');
    const b = t.item('B');
    const totals = gridTotals(t.books(), [t.line(a, 2, 5), t.line(b, 3, 10), emptyLine()]);
    expect(totals).toMatchObject({ qty: 5, unit: 'Pcs', amount: 40, count: 2 });
  });
});
