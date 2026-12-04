/**
 * Job Work (job-work area): TallyPrime Job Order Processing — pending quantities, consumption by
 * BoM, closing stock with third-party godowns, ITC-04. Every figure hand-checked.
 *
 * Garment flow: Job Work Out Order to "Stitching Unit A" for 400 shirts at 2.5 m fabric each
 * (BoM) → Material Out 1,000 m → Material In 380 shirts + 15 m waste + 50 m fabric returned
 * → outstanding 20 shirts / 0 m with the job worker.
 */
import { describe, expect, it } from 'vitest';
import {
  applyOrder,
  buildJobVoucher,
  emptyJobDraft,
  jobDraftFromVoucher,
  jobNegativeStock,
  regenComponents,
  regenConsumption,
  validateJobDraft,
  type JobDraft,
} from '@/components/tally/screens/job-work/logic';
import { columnName, crc32, xlsxWorkbook, zipStore } from '@/components/tally/screens/job-work/xlsx';
import { emptyLine, withTrailing } from '@/components/tally/screens/vouchers/inventory/model';
import { defaultCompany, seedCompany } from '@/lib/tally/defaults';
import { getBooks, type Books } from '@/lib/tally/engine/books';
import {
  consumptionFor,
  itc04,
  itc04Json,
  itc04Period,
  jobOutstandings,
  jobWorkAnalysis,
  jobWorkVoucherTypesToActivate,
  lineRole,
  materialMovements,
  orderStatus,
  pendingJobOrders,
  stockWithThirdParty,
} from '@/lib/tally/engine/job-work';
import { newId } from '@/lib/tally/ids';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type { TallyRecord, VoucherBase } from '@/lib/tally/types';

const D = '2026-04-10';

async function setup() {
  const store = new TallyStore();
  await store.open(`test-job-work-${newId()}`, { db: memoryDb() });
  const company = defaultCompany({
    name: 'Garments Job Work',
    fyStart: '2026-04-01',
    state: 'Maharashtra',
    gstin: '27AAACG1234F1Z5',
  });
  company.features = {
    ...company.features,
    inventory: true,
    integrateInventory: true,
    multipleGodowns: true,
    jobWork: true,
  };
  const records = seedCompany(company);
  store.putMany(records);
  const companyId = records[0]!.id;
  const put = <K extends TallyRecord['kind']>(kind: K, data: TallyRecord<K>['data'], id = newId()) => {
    store.put({ id, companyId, kind, data, deleted: false, updatedAt: '' } as TallyRecord);
    return id;
  };
  store.putMany(jobWorkVoucherTypesToActivate(store, companyId));
  const b0 = getBooks(store, companyId);
  const vt = (base: VoucherBase) => [...b0.voucherTypes.values()].find((t) => t.data.base === base)!.id;
  const main = [...b0.godowns.values()].find((g) => g.data.name === 'Main Location')!.id;
  const creditors = b0.groupByName('Sundry Creditors')!.id;
  const debtors = b0.groupByName('Sundry Debtors')!.id;
  const mtr = put('unit', { type: 'simple', symbol: 'Mtr', decimals: 2, uqc: 'MTR-METERS' });
  const nos = put('unit', { type: 'simple', symbol: 'Nos', decimals: 0, uqc: 'NOS-NUMBERS' });
  const item = (name: string, unitId: string, extra: Record<string, unknown> = {}) =>
    put('stockItem', {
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
  const fabric = item('Cotton Fabric', mtr, { openingQty: 2000, openingRate: 100, openingValue: 200000 });
  const shirt = item('Formal Shirt', nos);
  store.put({
    ...store.get<'stockItem'>(shirt)!,
    data: {
      ...store.get<'stockItem'>(shirt)!.data,
      bom: { name: 'Shirt BoM', unitQty: 1, components: [{ stockItemId: fabric, qty: 2.5 }] },
    },
  });
  const waste = item('Fabric Waste', mtr, { gstRate: 0 });
  const stitching = put('godown', { name: 'Stitching Unit A', parentId: null, thirdParty: true });
  const principalStore = put('godown', { name: 'Principal Store', parentId: null, thirdPartyWithUs: true });
  const unitA = put('ledger', {
    name: 'Stitching Unit A',
    groupId: creditors,
    openingBalance: 0,
    billWise: false,
    inventoryAffected: false,
    costCentresApplicable: false,
    state: 'Maharashtra',
    gstin: '27BBBCS1234K1Z2',
  });
  const principal = put('ledger', {
    name: 'Kurta Co',
    groupId: debtors,
    openingBalance: 0,
    billWise: false,
    inventoryAffected: false,
    costCentresApplicable: false,
    state: 'Gujarat',
  });
  const books = () => getBooks(store, companyId);
  const save = (base: VoucherBase, draft: JobDraft, id = newId()) => {
    const data = buildJobVoucher(books(), draft, { voucherTypeId: vt(base), base, defaultGodownId: main });
    store.put({ id, companyId, kind: 'voucher', data, deleted: false, updatedAt: '' });
    return id;
  };
  const line = (b: Books, itemId: string, qty: number, rate: number, godownId: string | null = main) => ({
    ...emptyLine(),
    itemId,
    godownId,
    qty,
    rate,
    perUnitId: b.stockItems.get(itemId)!.data.unitId,
    amount: Math.round(qty * rate * 100) / 100,
  });
  return {
    store,
    companyId,
    books,
    save,
    line,
    vt,
    main,
    fabric,
    shirt,
    waste,
    stitching,
    principalStore,
    unitA,
    principal,
  };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

/** Job Work Out Order: 400 shirts at ₹30 job charges, components from the BoM. */
function jwoOrder(c: Ctx): string {
  const b = c.books();
  let d: JobDraft = {
    ...emptyJobDraft('1', D),
    partyLedgerId: c.unitA,
    jobGodownId: c.stitching,
    nature: 'Stitching',
  };
  d = { ...d, source: withTrailing([{ ...c.line(b, c.shirt, 400, 30, null), dueOn: '2026-04-30' }]) };
  d = regenComponents(b, d);
  return c.save('Job Work Out Order', d);
}

/** Material Out against the order: the pending 1,000 m of fabric from Main Location. */
function materialOut(c: Ctx, orderId: string, date = '2026-04-12', number = '1'): string {
  const b = c.books();
  const d = applyOrder(
    b,
    'Material Out',
    { ...emptyJobDraft(number, date), partyLedgerId: c.unitA },
    orderId,
    c.main,
  );
  return c.save('Material Out', d);
}

/** Material In: 380 shirts + 15 m waste + 50 m fabric returned (consumption filled from the order). */
function materialIn(c: Ctx, orderId: string): string {
  const b = c.books();
  let d = applyOrder(
    b,
    'Material In',
    { ...emptyJobDraft('1', '2026-04-20'), partyLedgerId: c.unitA, reference: 'SUA-77' },
    orderId,
    c.main,
  );
  const shirtLine = d.source.find((l) => l.itemId === c.shirt)!;
  d = {
    ...d,
    source: withTrailing([
      { ...shirtLine, qty: 380 },
      c.line(b, c.waste, 15, 0),
      c.line(b, c.fabric, 50, 100),
    ]),
  };
  d = regenConsumption(b, 'Material In', d);
  return c.save('Material In', d);
}

describe('job work: voucher types (F11 Enable Job Order Processing)', () => {
  it('activates the four predefined types, and creates any a company lacks', async () => {
    const store = new TallyStore();
    await store.open(`test-jw-vt-${newId()}`, { db: memoryDb() });
    const recs = seedCompany(defaultCompany({ name: 'X', fyStart: '2026-04-01' }));
    store.putMany(recs);
    const cid = recs[0]!.id;
    const out = jobWorkVoucherTypesToActivate(store, cid);
    expect(out.map((t) => t.data.name).sort()).toEqual([
      'Job Work In Order',
      'Job Work Out Order',
      'Material In',
      'Material Out',
    ]);
    expect(out.every((t) => t.data.isActive && t.data.reserved)).toBe(true);
    store.putMany(out);
    expect(jobWorkVoucherTypesToActivate(store, cid)).toEqual([]);
    // A company imported without "Material In" gets a fresh predefined one.
    const mi = store.list(cid, 'voucherType').find((t) => t.data.name === 'Material In')!;
    store.remove(mi.id);
    const again = jobWorkVoucherTypesToActivate(store, cid);
    expect(again).toHaveLength(1);
    expect(again[0]!.data).toMatchObject({
      name: 'Material In',
      base: 'Material In',
      isActive: true,
      abbreviation: 'Mat In',
    });
  });
});

describe('job work out: the garment flow', () => {
  it('order components come from the BoM: 400 shirts × 2.5 m = 1,000 m fabric', async () => {
    const c = await setup();
    const id = jwoOrder(c);
    const o = c.books().voucherById.get(id)!;
    expect(o.data.inventoryEntries).toEqual([
      expect.objectContaining({
        stockItemId: c.shirt,
        qty: 400,
        rate: 30,
        amount: 12000,
        inward: true,
        dueOn: '2026-04-30',
      }),
    ]);
    expect(o.data.jobWork).toMatchObject({ godownId: c.stitching, nature: 'Stitching' });
    expect(o.data.jobWork!.components).toEqual([
      expect.objectContaining({ stockItemId: c.fabric, qty: 1000, entryId: o.data.inventoryEntries[0]!.id }),
    ]);
    // Nothing moved yet: everything pending, 1,000 m still to send.
    const st = orderStatus(c.books(), id, '2026-04-30')!;
    expect(st.finished[0]).toMatchObject({ ordered: 400, done: 0, pending: 400 });
    expect(st.components[0]).toMatchObject({ required: 1000, issued: 0, balance: 0, toIssue: 1000 });
    expect(c.books().closingStock('2026-04-30')).toBe(200000);
  });

  it('Material Out moves 1,000 m to the job worker godown — still our closing stock (₹2,00,000)', async () => {
    const c = await setup();
    const orderId = jwoOrder(c);
    const id = materialOut(c, orderId);
    const b = c.books();
    const v = b.voucherById.get(id)!;
    expect(v.data.jobWork?.orderId).toBe(orderId);
    expect(v.data.inventoryEntries).toEqual([
      expect.objectContaining({
        stockItemId: c.fabric,
        godownId: c.main,
        qty: 1000,
        rate: 100,
        inward: false,
        jobRole: 'issue',
      }),
      expect.objectContaining({
        stockItemId: c.fabric,
        godownId: c.stitching,
        qty: 1000,
        inward: true,
        jobRole: 'issue-in',
      }),
    ]);
    expect(b.stockBalance(c.fabric, '2026-04-30').qty).toBe(2000);
    expect(b.stockBalance(c.fabric, '2026-04-30', c.main).qty).toBe(1000);
    expect(b.stockBalance(c.fabric, '2026-04-30', c.stitching).qty).toBe(1000);
    // (2,00,000 opening + 1,00,000 transfer in) ÷ 3,000 m = ₹100 → 2,000 m × 100.
    expect(b.closingStock('2026-04-30')).toBe(200000);
    const withJw = stockWithThirdParty(b, 'out', '2026-04-30');
    expect(withJw).toEqual([
      expect.objectContaining({ godown: 'Stitching Unit A', partyIds: [c.unitA], value: 100000 }),
    ]);
    expect(withJw[0]!.items).toEqual([{ itemId: c.fabric, qty: 1000, rate: 100, value: 100000 }]);
    const st = orderStatus(b, orderId, '2026-04-30')!;
    expect(st.components[0]).toMatchObject({ issued: 1000, balance: 1000, toIssue: 0 });
  });

  it('Material In: 380 shirts consume 950 m (BoM 2.5 m); 15 m scrap; 50 m returned → 20 shirts / 0 m pending', async () => {
    const c = await setup();
    const orderId = jwoOrder(c);
    materialOut(c, orderId);
    const id = materialIn(c, orderId);
    const b = c.books();
    const v = b.voucherById.get(id)!;
    const legs = v.data.inventoryEntries.map((e) => [
      b.stockItems.get(e.stockItemId)!.data.name,
      e.jobRole,
      e.qty,
      e.inward,
      b.godowns.get(e.godownId!)!.data.name,
    ]);
    expect(legs).toEqual([
      ['Formal Shirt', 'receive', 380, true, 'Main Location'],
      ['Fabric Waste', 'scrap', 15, true, 'Main Location'],
      ['Cotton Fabric', 'return', 50, true, 'Main Location'],
      ['Cotton Fabric', 'return-out', 50, false, 'Stitching Unit A'],
      ['Cotton Fabric', 'consume', 950, false, 'Stitching Unit A'],
    ]);
    // Shirts valued at the fabric consumed: 950 m × ₹100 ÷ 380 = ₹250 each.
    expect(v.data.inventoryEntries[0]).toMatchObject({ rate: 250, amount: 95000 });
    const st = orderStatus(b, orderId, '2026-04-30')!;
    expect(st.finished).toEqual([
      expect.objectContaining({ itemId: c.shirt, ordered: 400, done: 380, pending: 20 }),
    ]);
    expect(st.components).toEqual([
      expect.objectContaining({
        itemId: c.fabric,
        required: 1000,
        issued: 1000,
        consumed: 950,
        returned: 50,
        balance: 0,
        standard: 950,
        // 20 shirts still due need 50 m, none left with the job worker.
        toIssue: 50,
      }),
    ]);
    expect(st.scrap).toEqual([{ itemId: c.waste, qty: 15, value: 0 }]);
    expect(st.closed).toBe(false);
    expect(jobOutstandings(b, 'out', '2026-04-30').map((s) => s.orderId)).toEqual([orderId]);
    // Stock: fabric 2,000 − 950 = 1,050 m, all back at Main; nothing with the job worker.
    expect(b.stockBalance(c.fabric, '2026-04-30').qty).toBe(1050);
    expect(b.stockBalance(c.fabric, '2026-04-30', c.stitching).qty).toBe(0);
    expect(b.stockBalance(c.shirt, '2026-04-30').qty).toBe(380);
    expect(b.stockBalance(c.waste, '2026-04-30').qty).toBe(15);
    // 1,050 m × ₹100 + 380 × ₹250 = 1,05,000 + 95,000.
    expect(b.closingStock('2026-04-30')).toBe(200000);
    // Analysis: actual 950 m = BoM 950 m → no variance; scrap 15 m.
    const an = jobWorkAnalysis(b, 'out', '2026-04-30');
    expect(an).toHaveLength(1);
    expect(an[0]!.lines).toEqual([
      expect.objectContaining({
        itemId: c.fabric,
        standard: 950,
        actual: 950,
        variance: 0,
        consumedValue: 95000,
      }),
    ]);
    expect(an[0]!.scrap).toEqual([{ itemId: c.waste, qty: 15, value: 0 }]);
    // Registers list the typed lines (no generated transfer legs).
    expect(
      materialMovements(b, 'Material Out', '2026-04-01', '2026-04-30').map((l) => [l.role, l.qty]),
    ).toEqual([['issue', 1000]]);
    expect(
      materialMovements(b, 'Material In', '2026-04-01', '2026-04-30').map((l) => [l.role, l.qty]),
    ).toEqual([
      ['receive', 380],
      ['scrap', 15],
      ['return', 50],
      ['consume', 950],
    ]);
  });

  it('pending order list: the order offers the 20 shirts still due, then closes when they come in', async () => {
    const c = await setup();
    const orderId = jwoOrder(c);
    materialOut(c, orderId);
    materialIn(c, orderId);
    let b = c.books();
    expect(pendingJobOrders(b, '2026-04-30', c.unitA).map((s) => s.orderId)).toEqual([orderId]);
    // Send the 50 m again and receive the last 20 shirts (consumes 50 m) → closed.
    const second = materialOut(c, orderId, '2026-04-22', '2');
    expect(c.books().voucherById.get(second)!.data.inventoryEntries[0]).toMatchObject({
      qty: 50,
      jobRole: 'issue',
    });
    b = c.books();
    const d = applyOrder(
      b,
      'Material In',
      { ...emptyJobDraft('2', '2026-04-25'), partyLedgerId: c.unitA },
      orderId,
      c.main,
    );
    expect(d.source.filter((l) => l.itemId).map((l) => [l.itemId, l.qty])).toEqual([[c.shirt, 20]]);
    expect(d.dest.filter((l) => l.itemId).map((l) => [l.itemId, l.qty, l.godownId])).toEqual([
      [c.fabric, 50, c.stitching],
    ]);
    c.save('Material In', d);
    b = c.books();
    const st = orderStatus(b, orderId, '2026-04-30')!;
    expect(st.finished[0]).toMatchObject({ done: 400, pending: 0 });
    expect(st.components[0]).toMatchObject({ issued: 1050, consumed: 1000, returned: 50, balance: 0 });
    expect(st.closed).toBe(true);
    expect(pendingJobOrders(b, '2026-04-30', c.unitA)).toEqual([]);
    expect(jobOutstandings(b, 'out', '2026-04-30')).toEqual([]);
    expect(jobOutstandings(b, 'out', '2026-04-30', true)).toHaveLength(1);
  });

  it('a saved Material In reopens with the same lines and consumption (alteration round trip)', async () => {
    const c = await setup();
    const orderId = jwoOrder(c);
    materialOut(c, orderId);
    const id = materialIn(c, orderId);
    const b = c.books();
    const v = b.voucherById.get(id)!;
    const d = jobDraftFromVoucher('Material In', v.data);
    expect(d.orderId).toBe(orderId);
    expect(d.jobGodownId).toBe(c.stitching);
    expect(d.source.filter((l) => l.itemId).map((l) => l.qty)).toEqual([380, 15, 50]);
    expect(d.dest.filter((l) => l.itemId).map((l) => l.qty)).toEqual([950]);
    const again = buildJobVoucher(b, d, {
      voucherTypeId: v.data.voucherTypeId,
      base: 'Material In',
      defaultGodownId: c.main,
      existing: v.data,
      now: 'x',
    });
    expect(again.inventoryEntries.map(({ id: _id, ...e }) => e)).toEqual(
      v.data.inventoryEntries.map(({ id: _id, ...e }) => e),
    );
    expect(again.inventoryEntries.map((e) => e.id)).toEqual(v.data.inventoryEntries.map((e) => e.id));
    // Order alteration keeps the component link to its finished line.
    const o = b.voucherById.get(orderId)!;
    const od = jobDraftFromVoucher('Job Work Out Order', o.data);
    const ob = buildJobVoucher(b, od, {
      voucherTypeId: o.data.voucherTypeId,
      base: 'Job Work Out Order',
      defaultGodownId: c.main,
      existing: o.data,
      now: 'x',
    });
    expect(ob.jobWork!.components).toEqual(o.data.jobWork!.components);
  });

  it('roles: finished → receive, component → return, anything else → scrap', async () => {
    const c = await setup();
    const orderId = jwoOrder(c);
    const o = c.books().voucherById.get(orderId)!;
    expect(lineRole('Material In', 'out', c.shirt, o)).toBe('receive');
    expect(lineRole('Material In', 'out', c.fabric, o)).toBe('return');
    expect(lineRole('Material In', 'out', c.waste, o)).toBe('scrap');
    expect(lineRole('Material Out', 'out', c.fabric, o)).toBe('issue');
    expect(lineRole('Material Out', null, c.fabric, null)).toBe('issue');
  });

  it('consumption: the order ratio wins; without one the BoM (2.5 m × 7 = 17.5 m)', async () => {
    const c = await setup();
    const orderId = jwoOrder(c);
    const b = c.books();
    expect([...consumptionFor(b, b.voucherById.get(orderId), c.shirt, 380)]).toEqual([[c.fabric, 950]]);
    expect([...consumptionFor(b, null, c.shirt, 7)]).toEqual([[c.fabric, 17.5]]);
    expect([...consumptionFor(b, null, c.waste, 7)]).toEqual([]);
  });

  it('validation and negative stock: party required; 3,000 m out of 2,000 m is negative in Main Location', async () => {
    const c = await setup();
    const b = c.books();
    const d: JobDraft = { ...emptyJobDraft('1', D), source: withTrailing([c.line(b, c.fabric, 3000, 100)]) };
    expect(validateJobDraft(b, 'Material Out', d)?.message).toBe('Party A/c name cannot be empty.');
    const ok = { ...d, partyLedgerId: c.unitA, jobGodownId: c.stitching };
    expect(validateJobDraft(b, 'Material Out', ok)).toBeNull();
    const v = buildJobVoucher(b, ok, {
      voucherTypeId: c.vt('Material Out'),
      base: 'Material Out',
      defaultGodownId: c.main,
    });
    expect(jobNegativeStock(b, v)).toEqual([{ itemId: c.fabric, godownId: c.main, qty: -1000 }]);
    const zero = { ...ok, source: withTrailing([{ ...c.line(b, c.fabric, 0, 100) }]) };
    expect(validateJobDraft(b, 'Material Out', zero)?.message).toBe(
      'Quantity of Cotton Fabric cannot be zero.',
    );
  });
});

describe('job work in: the principal’s material is not our stock', () => {
  it('“Third party stock with us” stays out of item totals and closing stock; Material Out consumes it', async () => {
    const c = await setup();
    const kurta = c.store.list(c.companyId, 'unit')[0]!; // any unit for the kurta
    const kurtaId = newId();
    c.store.put({
      id: kurtaId,
      companyId: c.companyId,
      kind: 'stockItem',
      data: {
        name: 'Kurta',
        groupId: null,
        categoryId: null,
        unitId: kurta.id,
        gstApplicable: false,
        costingMethod: 'avg',
        marketValuation: 'avg-price',
        openingQty: 0,
        openingRate: 0,
        openingValue: 0,
      },
      deleted: false,
      updatedAt: '',
    });
    let b = c.books();
    // Job Work In Order: 100 kurtas from 300 m of the principal's fabric (3 m each).
    let od: JobDraft = {
      ...emptyJobDraft('1', D),
      partyLedgerId: c.principal,
      jobGodownId: c.principalStore,
    };
    od = { ...od, source: withTrailing([c.line(b, kurtaId, 100, 40, null)]) };
    od = { ...od, dest: withTrailing([c.line(b, c.fabric, 300, 0, null)]) };
    od = { ...od, link: { [od.dest[0]!.key]: od.source[0]!.key } };
    const orderId = c.save('Job Work In Order', od);
    b = c.books();
    expect(b.voucherById.get(orderId)!.data.inventoryEntries[0]).toMatchObject({ inward: false, qty: 100 });
    // Material In: the principal's 300 m comes into Principal Store.
    const mi = applyOrder(
      b,
      'Material In',
      { ...emptyJobDraft('1', '2026-04-11'), partyLedgerId: c.principal },
      orderId,
      c.main,
    );
    expect(mi.source.filter((l) => l.itemId).map((l) => [l.itemId, l.qty, l.godownId])).toEqual([
      [c.fabric, 300, c.principalStore],
    ]);
    c.save('Material In', mi);
    b = c.books();
    expect(b.stockBalance(c.fabric, '2026-04-30', c.principalStore).qty).toBe(300);
    expect(b.stockBalance(c.fabric, '2026-04-30').qty).toBe(2000);
    expect(b.closingStock('2026-04-30')).toBe(200000);
    expect(stockWithThirdParty(b, 'in', '2026-04-30')[0]).toMatchObject({
      godown: 'Principal Store',
      partyIds: [c.principal],
    });
    expect(stockWithThirdParty(b, 'in', '2026-04-30')[0]!.items).toEqual([
      { itemId: c.fabric, qty: 300, rate: 0, value: 0 },
    ]);
    // Material Out: 100 kurtas delivered; 300 m consumed (3 m each) from Principal Store.
    let mo = applyOrder(
      b,
      'Material Out',
      { ...emptyJobDraft('1', '2026-04-15'), partyLedgerId: c.principal },
      orderId,
      c.main,
    );
    expect(mo.source.filter((l) => l.itemId).map((l) => [l.itemId, l.qty, l.godownId])).toEqual([
      [kurtaId, 100, c.principalStore],
    ]);
    expect(mo.dest.filter((l) => l.itemId).map((l) => [l.itemId, l.qty, l.godownId])).toEqual([
      [c.fabric, 300, c.principalStore],
    ]);
    mo = regenConsumption(b, 'Material Out', mo);
    const moId = c.save('Material Out', mo);
    b = c.books();
    expect(b.voucherById.get(moId)!.data.inventoryEntries.map((e) => [e.jobRole, e.qty, e.inward])).toEqual([
      ['deliver', 100, false],
      ['produce', 100, true],
      ['consume', 300, false],
    ]);
    expect(b.stockBalance(c.fabric, '2026-04-30', c.principalStore).qty).toBe(0);
    expect(b.stockBalance(kurtaId, '2026-04-30', c.principalStore).qty).toBe(0);
    expect(b.stockBalance(kurtaId, '2026-04-30').qty).toBe(0);
    expect(b.closingStock('2026-04-30')).toBe(200000);
    const st = orderStatus(b, orderId, '2026-04-30')!;
    expect(st.kind).toBe('in');
    expect(st.finished[0]).toMatchObject({ ordered: 100, done: 100, pending: 0 });
    expect(st.components[0]).toMatchObject({ required: 300, issued: 300, consumed: 300, balance: 0 });
    expect(st.closed).toBe(true);
    // ITC-04 is for goods WE send: nothing from a job work in order.
    expect(itc04(b, '2026-04-01', '2026-09-30')).toEqual({ sent: [], received: [] });
  });

  it('opening stock in a “third party stock with us” godown is not ours either', async () => {
    const c = await setup();
    const item = c.store.get<'stockItem'>(c.waste)!;
    c.store.put({
      ...item,
      data: {
        ...item.data,
        openingQty: 10,
        openingRate: 5,
        openingValue: 50,
        openingGodownId: c.principalStore,
      },
    });
    const b = c.books();
    expect(b.stockBalance(c.waste, '2026-04-30').qty).toBe(0);
    expect(b.stockBalance(c.waste, '2026-04-30', c.principalStore).qty).toBe(10);
    expect(b.closingStock('2026-04-30')).toBe(200000);
  });
});

describe('ITC-04 (Rule 45(3) CGST Rules: quarterly / half-yearly)', () => {
  it('return periods: Q1 Apr–Jun (13), Q4 Jan–Mar (16), H1 Apr–Sep (17), H2 Oct–Mar (18) of FY 2026-27', () => {
    expect(itc04Period('2026-05-10', 'quarterly')).toEqual({
      from: '2026-04-01',
      to: '2026-06-30',
      code: '132027',
    });
    expect(itc04Period('2026-08-31', 'quarterly')).toEqual({
      from: '2026-07-01',
      to: '2026-09-30',
      code: '142027',
    });
    expect(itc04Period('2026-12-31', 'quarterly')).toEqual({
      from: '2026-10-01',
      to: '2026-12-31',
      code: '152027',
    });
    expect(itc04Period('2027-02-15', 'quarterly')).toEqual({
      from: '2027-01-01',
      to: '2027-03-31',
      code: '162027',
    });
    expect(itc04Period('2026-04-01', 'half-yearly')).toEqual({
      from: '2026-04-01',
      to: '2026-09-30',
      code: '172027',
    });
    expect(itc04Period('2027-03-31', 'half-yearly')).toEqual({
      from: '2026-10-01',
      to: '2027-03-31',
      code: '182027',
    });
  });

  it('Table 4 = Material Out challans (5% intra-state → CGST 2.5 + SGST 2.5); Table 5A = goods back with losses', async () => {
    const c = await setup();
    const orderId = jwoOrder(c);
    const moId = materialOut(c, orderId);
    const miId = materialIn(c, orderId);
    const b = c.books();
    const data = itc04(b, '2026-04-01', '2026-06-30');
    expect(data.sent).toEqual([
      expect.objectContaining({
        voucherId: moId,
        gstin: '27BBBCS1234K1Z2',
        challanNo: '1',
        challanDate: '2026-04-12',
        goodsType: 'Inputs',
        description: 'Cotton Fabric',
        uqc: 'MTR-METERS',
        qty: 1000,
        taxable: 100000,
        igstRate: 0,
        cgstRate: 2.5,
        sgstRate: 2.5,
      }),
    ]);
    expect(data.received).toEqual([
      expect.objectContaining({
        voucherId: miId,
        originalChallanNo: '1',
        originalChallanDate: '2026-04-12',
        challanNo: 'SUA-77',
        nature: 'Stitching',
        description: 'Formal Shirt',
        qty: 380,
        lossUqc: 'MTR-METERS',
        lossQty: 15,
      }),
      expect.objectContaining({ description: 'Cotton Fabric', qty: 50, lossQty: 0 }),
    ]);
    // Outside the quarter: nothing.
    expect(itc04(b, '2026-07-01', '2026-09-30')).toEqual({ sent: [], received: [] });
    const json = itc04Json(b, data, '132027') as {
      gstin: string;
      fp: string;
      m2jw: { jw_stcd: string; itms: Record<string, unknown>[] }[];
      jw2m: { itms: Record<string, unknown>[] }[];
    };
    expect(json.gstin).toBe('27AAACG1234F1Z5');
    expect(json.fp).toBe('132027');
    expect(json.m2jw[0]!.jw_stcd).toBe('27');
    expect(json.m2jw[0]!.itms[0]).toMatchObject({
      chnum: '1',
      chdt: '12-04-2026',
      qty: 1000,
      txval: 100000,
      tx_c: 2.5,
      tx_s: 2.5,
      tx_i: 0,
    });
    expect(json.jw2m[0]!.itms[0]).toMatchObject({
      o_chnum: '1',
      o_chdt: '12-04-2026',
      jw2_chnum: 'SUA-77',
      jw2_chdt: '20-04-2026',
      nat_jw: 'Stitching',
      qty: 380,
      lwqty: 15,
    });
  });
});

describe('xlsx writer (ITC-04 export)', () => {
  it('CRC-32 check value of "123456789" is CBF43926', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('column names A, Z, AA, ZZ, AAA', () => {
    expect([0, 25, 26, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA']);
  });

  it('stored ZIP: local headers, central directory and end record are consistent', () => {
    const data = new TextEncoder().encode('hello');
    const zip = zipStore([{ name: 'a.txt', data }]);
    const v = new DataView(zip.buffer);
    expect(v.getUint32(0, true)).toBe(0x04034b50);
    expect(v.getUint32(14, true)).toBe(crc32(data));
    const end = zip.length - 22;
    expect(v.getUint32(end, true)).toBe(0x06054b50);
    expect(v.getUint16(end + 10, true)).toBe(1);
    const cdOffset = v.getUint32(end + 16, true);
    expect(cdOffset).toBe(30 + 5 + 5);
    expect(v.getUint32(cdOffset, true)).toBe(0x02014b50);
  });

  it('workbook has the sheets, inline strings (no formulas) and numbers', () => {
    const bytes = xlsxWorkbook([
      {
        name: '4',
        rows: [
          ['GSTIN', 'Qty'],
          ['=HYPERLINK("x")', 1000],
        ],
      },
    ]);
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain('xl/worksheets/sheet1.xml');
    expect(text).toContain('<sheet name="4" sheetId="1" r:id="rId1"/>');
    expect(text).toContain(
      '<c r="A2" t="inlineStr"><is><t xml:space="preserve">=HYPERLINK(&quot;x&quot;)</t></is></c>',
    );
    expect(text).toContain('<c r="B2"><v>1000</v></c>');
  });
});
