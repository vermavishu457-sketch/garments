import { describe, expect, it } from 'vitest';
import { defaultCompany, seedCompany } from '@/lib/tally/defaults';
import { getBooks } from '@/lib/tally/engine/books';
import {
  documentSummary,
  gstDocs,
  gstr1,
  gstr3b,
  hsnSummary,
  hsnVouchers,
  setOff,
} from '@/lib/tally/engine/gst-reports';
import { newId } from '@/lib/tally/ids';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type { Kind, KindData, Ledger, LedgerEntry, StockItem, TallyRecord, Voucher } from '@/lib/tally/types';

const FROM = '2026-04-01';
const TO = '2026-04-30';

async function setup() {
  const store = new TallyStore();
  await store.open('gst-test', { db: memoryDb() });
  const company = defaultCompany({
    name: 'GST Test',
    fyStart: '2026-04-01',
    state: 'Maharashtra',
    gstin: '27AAACG1234A1Z5',
    features: { inventory: true, integrateInventory: true, gst: true } as never,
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
  const ledger = (name: string, group: string, extra: Partial<Ledger> = {}) =>
    put('ledger', {
      name,
      groupId: gid(group),
      openingBalance: 0,
      billWise: false,
      inventoryAffected: false,
      costCentresApplicable: false,
      ...extra,
    });
  const cgst = ledger('CGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'CGST' });
  const sgst = ledger('SGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'SGST' });
  const igst = ledger('IGST', 'Duties & Taxes', { taxType: 'gst', gstDutyHead: 'IGST' });
  const sales = ledger('Sales', 'Sales Accounts');
  const purchase = ledger('Purchase', 'Purchase Accounts');
  const regLocal = ledger('Reg Local', 'Sundry Debtors', {
    gstin: '27AAAAA0000A1Z5',
    state: 'Maharashtra',
    gstRegistrationType: 'regular',
  });
  const regInter = ledger('Reg Inter', 'Sundry Debtors', {
    gstin: '24AAAAA0000A1Z5',
    state: 'Gujarat',
    gstRegistrationType: 'regular',
  });
  const unregInter = ledger('Unreg Inter', 'Sundry Debtors', {
    state: 'Karnataka',
    gstRegistrationType: 'unregistered',
  });
  const unregLocal = ledger('Cash Customer', 'Sundry Debtors', {
    state: 'Maharashtra',
    gstRegistrationType: 'consumer',
  });
  const supplier = ledger('Supplier', 'Sundry Creditors', {
    gstin: '27BBBBB0000B1Z5',
    state: 'Maharashtra',
    gstRegistrationType: 'regular',
  });
  const pcs = put('unit', { type: 'simple', symbol: 'Pcs', decimals: 0, uqc: 'PCS-PIECES' });
  const kg = put('unit', { type: 'simple', symbol: 'Kg', decimals: 2, uqc: 'KGS-KILOGRAMS' });
  const item = (name: string, extra: Partial<StockItem>) =>
    put('stockItem', {
      name,
      groupId: null,
      categoryId: null,
      unitId: pcs,
      gstApplicable: true,
      costingMethod: 'avg',
      marketValuation: 'avg-price',
      openingQty: 0,
      openingRate: 0,
      openingValue: 0,
      ...extra,
    });
  const shirt = item('Shirt', { gstRate: 12, hsn: '6205' });
  const rice = item('Rice', { gstRate: 0, hsn: '1006', taxability: 'exempt', unitId: kg });

  let no = 1;
  const invoice = (
    type: 'Sales' | 'Purchase' | 'Credit Note' | 'Debit Note',
    party: string,
    lines: { item: string; qty: number; rate: number }[],
    taxes: [string, number][],
    extra: Partial<Voucher> = {},
  ) => {
    // Natural side of the revenue ledger: Sales/Debit Note (sales) credit, Credit Note debit, Purchase debit.
    const revenueSign = type === 'Sales' ? -1 : type === 'Credit Note' ? 1 : type === 'Purchase' ? 1 : -1;
    const revenue = type === 'Purchase' ? purchase : sales;
    const total = lines.reduce((s, l) => s + l.qty * l.rate, 0);
    const taxTotal = taxes.reduce((s, [, a]) => s + a, 0);
    const entries: LedgerEntry[] = [
      { id: newId(), ledgerId: party, amount: -revenueSign * (total + taxTotal) },
      { id: newId(), ledgerId: revenue, amount: revenueSign * total },
      ...taxes.map(([ledgerId, a]) => ({ id: newId(), ledgerId, amount: revenueSign * a })),
    ];
    return put('voucher', {
      voucherTypeId: vt(type),
      number: String(no++),
      date: '2026-04-10',
      partyLedgerId: party,
      mode: 'item-invoice',
      ledgerEntries: entries,
      inventoryEntries: lines.map((l) => ({
        id: newId(),
        stockItemId: l.item,
        godownId: null,
        qty: l.qty,
        rate: l.rate,
        amount: l.qty * l.rate,
        inward: type === 'Purchase' || type === 'Credit Note',
        ledgerId: revenue,
      })),
      ...extra,
    });
  };

  const b2bLocal = invoice(
    'Sales',
    regLocal,
    [{ item: shirt, qty: 10, rate: 100 }],
    [
      [cgst, 60],
      [sgst, 60],
    ],
  );
  const b2bInter = invoice('Sales', regInter, [{ item: shirt, qty: 20, rate: 100 }], [[igst, 240]]);
  const b2cl = invoice('Sales', unregInter, [{ item: shirt, qty: 1500, rate: 100 }], [[igst, 18000]]);
  const b2cs = invoice(
    'Sales',
    unregLocal,
    [
      { item: shirt, qty: 5, rate: 100 },
      { item: rice, qty: 10, rate: 30 },
    ],
    [
      [cgst, 30],
      [sgst, 30],
    ],
  );
  const cn = invoice(
    'Credit Note',
    regLocal,
    [{ item: shirt, qty: 1, rate: 100 }],
    [
      [cgst, 6],
      [sgst, 6],
    ],
  );
  const purchaseInv = invoice(
    'Purchase',
    supplier,
    [{ item: shirt, qty: 50, rate: 100 }],
    [
      [cgst, 300],
      [sgst, 300],
    ],
  );
  // Cancelled invoice: only in the document summary.
  const cancelled = put('voucher', {
    voucherTypeId: vt('Sales'),
    number: String(no++),
    date: '2026-04-11',
    mode: 'item-invoice',
    ledgerEntries: [],
    inventoryEntries: [],
    isCancelled: true,
  });
  // Bad GSTIN → uncertain.
  const badParty = ledger('Bad GSTIN Co', 'Sundry Debtors', {
    gstin: '27XYZ',
    gstRegistrationType: 'regular',
    state: 'Maharashtra',
  });
  const bad = invoice(
    'Sales',
    badParty,
    [{ item: shirt, qty: 1, rate: 100 }],
    [
      [cgst, 6],
      [sgst, 6],
    ],
  );
  return { store, companyId, b2bLocal, b2bInter, b2cl, b2cs, cn, purchaseInv, cancelled, bad };
}

describe('GST reports', () => {
  it('classifies documents and computes taxes from the posted duty ledgers', async () => {
    const t = await setup();
    const books = getBooks(t.store, t.companyId);
    const docs = gstDocs(books, FROM, TO);
    expect(docs).toHaveLength(7); // 6 sales-side incl. the bad one + 1 purchase; cancelled excluded
    const local = docs.find((d) => d.voucherId === t.b2bLocal)!;
    expect(local).toMatchObject({
      direction: 'outward',
      registered: true,
      intra: true,
      taxable: 1000,
      cgst: 60,
      sgst: 60,
      igst: 0,
      invoiceValue: 1120,
    });
    expect(local.lines[0]).toMatchObject({ hsn: '6205', uqc: 'PCS-PIECES', qty: 10, rate: 12, cgst: 60 });
    const mixed = docs.find((d) => d.voucherId === t.b2cs)!;
    expect(mixed).toMatchObject({ registered: false, taxable: 500, exempt: 300, cgst: 30, sgst: 30 });
    const cn = docs.find((d) => d.voucherId === t.cn)!;
    expect(cn).toMatchObject({ direction: 'outward', note: 'credit', taxable: 100, cgst: 6 });
    const p = docs.find((d) => d.voucherId === t.purchaseInv)!;
    expect(p).toMatchObject({ direction: 'inward', taxable: 5000, cgst: 300, sgst: 300 });
    expect(docs.find((d) => d.voucherId === t.bad)!.issues).toContain('Invalid GSTIN/UIN of the party');
  });

  it('builds the GSTR-1 summary', async () => {
    const t = await setup();
    const books = getBooks(t.store, t.companyId);
    const r = gstr1(books, FROM, TO);
    const sec = Object.fromEntries(r.sections.map((s) => [s.id, s.totals]));
    // The invoice with an invalid GSTIN is "uncertain" and stays out of the tables.
    expect(sec.b2b).toMatchObject({ count: 2, taxable: 3000, igst: 240, cgst: 60, sgst: 60 });
    expect(sec.b2cl).toMatchObject({ count: 1, taxable: 150000, igst: 18000 });
    expect(sec.b2cs).toMatchObject({ count: 1, taxable: 500, cgst: 30, sgst: 30 });
    expect(sec.cdnr).toMatchObject({ count: 1, taxable: -100, cgst: -6, sgst: -6 });
    expect(sec.cdnur!.count).toBe(0);
    expect(sec.nil).toMatchObject({ count: 1, taxable: 300 });
    expect(r.nil.intraUnregistered.exempt).toBe(300);
    expect(r.total.taxable).toBe(3000 + 150000 + 500 - 100);
    expect(r.stats).toEqual({ total: 8, included: 5, uncertain: 1, notRelevant: 2 }); // purchase + cancelled not relevant
    expect(r.uncertain.map((d) => d.voucherId)).toEqual([t.bad]);
  });

  it('HSN summary and document summary', async () => {
    const t = await setup();
    const books = getBooks(t.store, t.companyId);
    const hsn = hsnSummary(books, FROM, TO, 'outward');
    const shirt = hsn.find((h) => h.hsn === '6205')!;
    expect(shirt).toMatchObject({ rate: 12, uqc: 'PCS-PIECES', qty: 1535, taxable: 153500 });
    expect(shirt.igst).toBe(18240);
    expect(shirt.cgst).toBe(90);
    const rice = hsn.find((h) => h.hsn === '1006')!;
    expect(rice).toMatchObject({ rate: 0, uqc: 'KGS-KILOGRAMS', qty: 10, taxable: 300, tax: 0 });
    expect(hsnSummary(books, FROM, TO, 'inward')[0]).toMatchObject({ hsn: '6205', taxable: 5000, cgst: 300 });
    expect(hsnVouchers(books, FROM, TO, 'outward', '1006').map((x) => x.doc.voucherId)).toEqual([t.b2cs]);

    const ds = documentSummary(books, FROM, TO);
    expect(ds[0]).toMatchObject({
      nature: 'Invoices for outward supply',
      from: '1',
      to: '8',
      total: 6,
      cancelled: 1,
      netIssued: 5,
    });
    expect(ds[1]).toMatchObject({ nature: 'Credit Note', total: 1 });
  });

  it('builds GSTR-3B with ITC set-off', async () => {
    const t = await setup();
    const books = getBooks(t.store, t.companyId);
    const r = gstr3b(books, FROM, TO);
    const row = Object.fromEntries(r.rows.map((x) => [x.id, x]));
    expect(row['3.1a']).toMatchObject({ taxable: 153500, igst: 18240, cgst: 90, sgst: 90 });
    expect(row['3.1c']!.taxable).toBe(300);
    expect(row['3.2']).toMatchObject({ taxable: 150000, igst: 18000 });
    expect(row['4A']).toMatchObject({ cgst: 300, sgst: 300 });
    expect(row['4C']).toMatchObject({ cgst: 300, sgst: 300, igst: 0 });
    expect(r.liability).toEqual({ igst: 18240, cgst: 90, sgst: 90, cess: 0 });
    const pay = Object.fromEntries(r.payment.map((p) => [p.head, p]));
    expect(pay.cgst).toMatchObject({ payable: 90, byCgst: 90, cash: 0 });
    expect(pay.igst).toMatchObject({ payable: 18240, byCgst: 210, bySgst: 210, cash: 17820 });
    expect(r.itcBalance).toEqual({ igst: 0, cgst: 0, sgst: 0, cess: 0 });
    expect(r.cashTotal).toBe(17820);
  });

  it('sets off IGST credit before CGST/SGST credit', () => {
    const r = setOff({ igst: 100, cgst: 50, sgst: 50, cess: 0 }, { igst: 180, cgst: 30, sgst: 0, cess: 0 });
    const pay = Object.fromEntries(r.payment.map((p) => [p.head, p]));
    expect(pay.igst!.byIgst).toBe(100);
    expect(pay.cgst!.byIgst).toBe(50);
    expect(pay.sgst!.byIgst).toBe(30);
    expect(pay.sgst!.cash).toBe(20);
    expect(r.balance.cgst).toBe(30);
  });
});
