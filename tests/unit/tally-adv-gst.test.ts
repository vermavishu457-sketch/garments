/**
 * Advanced GST (lib/tally/engine/gst-returns.ts): GSTR-2A/2B import + reconciliation,
 * GSTR-9, e-Way Bill, e-Invoice and GST Rate Setup — every number checked by hand.
 */
import { describe, expect, it } from 'vitest';
import { defaultCompany, seedCompany } from '@/lib/tally/defaults';
import { getBooks } from '@/lib/tally/engine/books';
import {
  applyRateEdit,
  bookPurchases,
  einvoiceDocs,
  einvoiceIssues,
  einvoiceJson,
  ewayBillJson,
  ewayDocs,
  ewayIssues,
  ewayValidUpto,
  groupRateInfo,
  gstr9,
  importedPeriods,
  itemRateInfo,
  itemsUnderGroup,
  ledgerRateInfo,
  nicDate,
  normalizeInvoiceNo,
  parsePortalJson,
  periodOf,
  periodRange,
  portalLines,
  portalRecords,
  reconcile,
  stateCodeOf,
  uqcCode,
} from '@/lib/tally/engine/gst-returns';
import { newId } from '@/lib/tally/ids';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type {
  GstPortalInvoice,
  Kind,
  KindData,
  Ledger,
  LedgerEntry,
  StockItem,
  TallyRecord,
  Voucher,
} from '@/lib/tally/types';

const FROM = '2026-04-01';
const TO = '2026-04-30';
const SUPPLIER_GSTIN = '27BBBBB0000B1Z5';

async function setup() {
  const store = new TallyStore();
  await store.open(`adv-gst-${newId()}`, { db: memoryDb() });
  const company = defaultCompany({
    name: 'Adv GST Test',
    fyStart: '2026-04-01',
    state: 'Maharashtra',
    gstin: '27AAACG1234A1Z5',
    address: 'Plot 1, MIDC\nBhiwandi',
    pincode: '421302',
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
    address: 'Shop 4\nDadar, Mumbai',
    pincode: '400014',
  });
  const regInter = ledger('Reg Inter', 'Sundry Debtors', {
    gstin: '24AAAAA0000A1Z5',
    state: 'Gujarat',
    gstRegistrationType: 'regular',
    address: 'Ring Road\nSurat',
    pincode: '395002',
  });
  const noPin = ledger('No Pin Traders', 'Sundry Debtors', {
    gstin: '29AAAAA0000A1Z5',
    state: 'Karnataka',
    gstRegistrationType: 'regular',
    address: 'Chickpet, Bengaluru',
  });
  const unregLocal = ledger('Cash Customer', 'Sundry Debtors', {
    state: 'Maharashtra',
    gstRegistrationType: 'consumer',
  });
  const supplier = ledger('Supplier', 'Sundry Creditors', {
    gstin: SUPPLIER_GSTIN,
    state: 'Maharashtra',
    gstRegistrationType: 'regular',
    pincode: '400009',
  });
  const pcs = put('unit', { type: 'simple', symbol: 'Pcs', decimals: 0, uqc: 'PCS-PIECES' });
  const kg = put('unit', { type: 'simple', symbol: 'Kg', decimals: 2, uqc: 'KGS-KILOGRAMS' });
  const fabricGroup = put('stockGroup', {
    name: 'Fabric',
    parentId: null,
    addQuantities: true,
    gstApplicable: true,
    gstRate: 5,
    hsn: '5208',
  });
  const knitGroup = put('stockGroup', { name: 'Knits', parentId: fabricGroup, addQuantities: true });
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
  const poplin = item('Poplin', { groupId: fabricGroup, unitId: kg });
  const jersey = item('Jersey', { groupId: knitGroup, unitId: kg });
  const loose = item('Loose Item', { gstApplicable: false });

  let no = 1;
  const voucher = (
    type: 'Sales' | 'Purchase' | 'Credit Note' | 'Debit Note',
    party: string,
    lines: { item: string; qty: number; rate: number }[],
    taxes: [string, number][],
    extra: Partial<Voucher> = {},
  ) => {
    // Natural side of the revenue ledger: Sales / sales Debit Note credit, sales Credit Note debit,
    // Purchase debit, purchase Debit Note (return to supplier) credit.
    const purchaseSide = type === 'Purchase' || (type === 'Debit Note' && party === supplier);
    const revenue = purchaseSide ? purchase : sales;
    const revenueSign = type === 'Sales' ? -1 : type === 'Credit Note' ? 1 : type === 'Purchase' ? 1 : -1;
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
  return {
    store,
    companyId,
    books: () => getBooks(store, companyId),
    put,
    voucher,
    ids: {
      cgst,
      sgst,
      igst,
      sales,
      purchase,
      regLocal,
      regInter,
      noPin,
      unregLocal,
      supplier,
      shirt,
      rice,
      poplin,
      jersey,
      loose,
      fabricGroup,
      knitGroup,
    },
  };
}

/* ------------------------------------------------------------- helpers --- */

describe('helpers', () => {
  it('normalises invoice numbers (separators, case, leading zeros)', () => {
    expect(normalizeInvoiceNo('SH/0042')).toBe(normalizeInvoiceNo('sh-42'));
    expect(normalizeInvoiceNo('SH 42')).toBe('SH|42');
    expect(normalizeInvoiceNo('INV-001/26-27')).toBe('INV|1|26|27');
    expect(normalizeInvoiceNo('2026/42')).not.toBe(normalizeInvoiceNo('202642'));
  });

  it('periods, NIC dates, state and UQC codes', () => {
    expect(periodOf('2026-04-15')).toBe('042026');
    expect(periodRange('022027')).toEqual({ from: '2027-02-01', to: '2027-02-28' });
    expect(nicDate('2026-04-05')).toBe('05/04/2026');
    expect(stateCodeOf('Maharashtra')).toBe('27');
    expect(stateCodeOf('Gujarat')).toBe('24');
    expect(stateCodeOf('Nowhere')).toBe('');
    expect(uqcCode('PCS-PIECES')).toBe('PCS');
    expect(uqcCode('NA')).toBe('OTH');
  });

  it('e-Way Bill validity: 1 day per 200 km, at least 1', () => {
    expect(ewayValidUpto('2026-04-10', 0)).toBe('2026-04-11');
    expect(ewayValidUpto('2026-04-10', 150)).toBe('2026-04-11');
    expect(ewayValidUpto('2026-04-10', 200)).toBe('2026-04-11');
    expect(ewayValidUpto('2026-04-10', 450)).toBe('2026-04-13');
  });
});

/* ------------------------------------------------------- portal import --- */

const GSTR2A = {
  gstin: '27AAACG1234A1Z5',
  fp: '042026',
  b2b: [
    {
      ctin: SUPPLIER_GSTIN,
      cfs: 'Y',
      inv: [
        {
          inum: 'SB-1',
          idt: '05-04-2026',
          val: 1680,
          pos: '27',
          rchrg: 'N',
          itms: [
            { num: 1201, itm_det: { rt: 12, txval: 1000, camt: 60, samt: 60, csamt: 0 } },
            { num: 501, itm_det: { rt: 12, txval: 500, camt: 30, samt: 30, csamt: 0 } },
          ],
        },
      ],
    },
  ],
  cdn: [
    {
      ctin: SUPPLIER_GSTIN,
      nt: [
        {
          ntty: 'C',
          nt_num: 'CN/7',
          nt_dt: '20-04-2026',
          val: 224,
          itms: [{ itm_det: { rt: 12, txval: 200, camt: 12, samt: 12 } }],
        },
      ],
    },
  ],
};

const GSTR2B = {
  chksum: 'x',
  data: {
    gstin: '27AAACG1234A1Z5',
    rtnprd: '042026',
    gendt: '14-05-2026',
    docdata: {
      b2b: [
        {
          ctin: '24CCCCC0000C1Z5',
          trdnm: 'Gujarat Mills',
          inv: [
            {
              inum: 'GM/101',
              dt: '08-04-2026',
              val: 11200,
              pos: '27',
              rev: 'N',
              itcavl: 'Y',
              txval: 10000,
              igst: 1200,
              cgst: 0,
              sgst: 0,
              cess: 0,
              items: [{ num: 1, rt: 12, txval: 10000, igst: 1200, cgst: 0, sgst: 0, cess: 0 }],
            },
            {
              inum: 'GM/102',
              dt: '09-04-2026',
              val: 1120,
              pos: '27',
              rev: 'N',
              itcavl: 'N',
              txval: 1000,
              igst: 120,
              cgst: 0,
              sgst: 0,
              cess: 0,
            },
          ],
        },
      ],
      cdnr: [
        {
          ctin: '24CCCCC0000C1Z5',
          trdnm: 'Gujarat Mills',
          nt: [
            {
              ntnum: 'GCN1',
              typ: 'C',
              dt: '15-04-2026',
              val: 560,
              itcavl: 'Y',
              items: [{ rt: 12, txval: 500, igst: 60 }],
            },
          ],
        },
      ],
      impg: [{ refdt: '01-04-2026' }],
    },
  },
};

describe('GSTR-2A / GSTR-2B JSON', () => {
  it('reads a GSTR-2A file (b2b itms[].itm_det, cdn notes)', () => {
    const p = parsePortalJson(JSON.stringify(GSTR2A));
    expect(p.returnType).toBe('GSTR-2A');
    expect(p.period).toBe('042026');
    expect(p.gstin).toBe('27AAACG1234A1Z5');
    expect(p.invoices).toHaveLength(2);
    const [inv, cn] = p.invoices;
    expect(inv).toMatchObject({
      ctin: SUPPLIER_GSTIN,
      section: 'b2b',
      number: 'SB-1',
      date: '2026-04-05',
      value: 1680,
      taxable: 1500,
      cgst: 90,
      sgst: 90,
      igst: 0,
      pos: '27',
    });
    expect(cn).toMatchObject({
      section: 'cdnr',
      noteType: 'C',
      number: 'CN/7',
      date: '2026-04-20',
      taxable: 200,
      cgst: 12,
      sgst: 12,
    });
  });

  it('reads a GSTR-2B file (data.docdata, items[], itcavl, trdnm) and lists skipped sections', () => {
    const p = parsePortalJson(GSTR2B);
    expect(p.returnType).toBe('GSTR-2B');
    expect(p.period).toBe('042026');
    expect(p.invoices).toHaveLength(3);
    expect(p.invoices[0]).toMatchObject({
      number: 'GM/101',
      date: '2026-04-08',
      taxable: 10000,
      igst: 1200,
      tradeName: 'Gujarat Mills',
      itcAvailable: true,
    });
    // Invoice-level totals are used when there are no item lines.
    expect(p.invoices[1]).toMatchObject({ number: 'GM/102', taxable: 1000, igst: 120, itcAvailable: false });
    expect(p.invoices[2]).toMatchObject({
      section: 'cdnr',
      noteType: 'C',
      number: 'GCN1',
      taxable: 500,
      igst: 60,
    });
    expect(p.skipped).toEqual(['impg']);
  });

  it('rejects files that are not portal returns', () => {
    expect(() => parsePortalJson('{oops')).toThrow(/not valid JSON/);
    expect(() => parsePortalJson({ hello: 1 })).toThrow(/not a GSTR-2A/);
  });

  it('stores one record per return and period, split into parts when huge, reusing ids', () => {
    const invoices: GstPortalInvoice[] = Array.from({ length: 2500 }, (_, i) => ({
      ctin: SUPPLIER_GSTIN,
      section: 'b2b',
      number: `X${i}`,
      date: '2026-04-01',
      value: 112,
      taxable: 100,
      igst: 0,
      cgst: 6,
      sgst: 6,
      cess: 0,
    }));
    let n = 0;
    const id = () => `id${++n}`;
    const first = portalRecords(
      [],
      'c1',
      { returnType: 'GSTR-2B', period: '042026', gstin: 'G', invoices },
      id,
      'now',
      1200,
    );
    expect(first.put.map((r) => [r.id, r.data.part, r.data.parts, r.data.invoices.length])).toEqual([
      ['id1', 1, 3, 1200],
      ['id2', 2, 3, 1200],
      ['id3', 3, 3, 100],
    ]);
    expect(first.remove).toEqual([]);
    // Each part stays far below 400 KB.
    for (const r of first.put) expect(JSON.stringify(r.data).length).toBeLessThan(400_000);
    // Re-import with one invoice: part 1's id is reused, the other parts are removed.
    const again = portalRecords(
      first.put,
      'c1',
      { returnType: 'GSTR-2B', period: '042026', gstin: 'G', invoices: invoices.slice(0, 1) },
      id,
      'later',
      1200,
    );
    expect(again.put.map((r) => [r.id, r.data.part, r.data.invoices.length])).toEqual([
      ['id1', undefined, 1],
    ]);
    expect(again.remove).toEqual(['id2', 'id3']);
    // Another period / return type is left alone.
    const other = portalRecords(
      first.put,
      'c1',
      { returnType: 'GSTR-2A', period: '042026', gstin: 'G', invoices: [] },
      id,
      'x',
      1200,
    );
    expect(other.remove).toEqual([]);
    expect(other.put[0]!.id).toBe('id4');
    expect(importedPeriods(first.put, 'GSTR-2B')).toEqual([
      { period: '042026', count: 2500, fileName: undefined, importedAt: 'now' },
    ]);
  });
});

/* ---------------------------------------------------- reconciliation ----- */

describe('GSTR-2A/2B reconciliation', () => {
  it('matches by GSTIN + invoice no., reports each difference and the ITC totals', async () => {
    const t = await setup();
    const { voucher, ids } = t;
    // Books: SB/001 1000 (60/60) · SB/002 2000 (120/120) · SB/003 500 (30/30) · Debit Note 200 (12/12).
    voucher(
      'Purchase',
      ids.supplier,
      [{ item: ids.shirt, qty: 10, rate: 100 }],
      [
        [ids.cgst, 60],
        [ids.sgst, 60],
      ],
      { reference: 'SB/001', referenceDate: '2026-04-05' },
    );
    voucher(
      'Purchase',
      ids.supplier,
      [{ item: ids.shirt, qty: 20, rate: 100 }],
      [
        [ids.cgst, 120],
        [ids.sgst, 120],
      ],
      { reference: 'SB/002', referenceDate: '2026-04-06' },
    );
    const onlyBooks = voucher(
      'Purchase',
      ids.supplier,
      [{ item: ids.shirt, qty: 5, rate: 100 }],
      [
        [ids.cgst, 30],
        [ids.sgst, 30],
      ],
      { reference: 'SB/003', referenceDate: '2026-04-07' },
    );
    const dn = voucher(
      'Debit Note',
      ids.supplier,
      [{ item: ids.shirt, qty: 2, rate: 100 }],
      [
        [ids.cgst, 12],
        [ids.sgst, 12],
      ],
      { reference: 'SB/001', referenceDate: '2026-04-05' },
    );
    // A sale is never part of the purchase reconciliation.
    voucher(
      'Sales',
      ids.regLocal,
      [{ item: ids.shirt, qty: 1, rate: 100 }],
      [
        [ids.cgst, 6],
        [ids.sgst, 6],
      ],
    );

    const books = t.books();
    const bp = bookPurchases(books, FROM, TO);
    expect(bp).toHaveLength(4);
    expect(bp.find((b) => b.voucherId === dn)).toMatchObject({
      kind: 'note',
      sign: -1,
      taxable: 200,
      cgst: 12,
      sgst: 12,
      number: 'SB/001',
    });

    const portal = [
      {
        ctin: SUPPLIER_GSTIN,
        section: 'b2b',
        number: 'SB-1',
        date: '2026-04-05',
        value: 1120,
        taxable: 1000,
        igst: 0,
        cgst: 60,
        sgst: 60,
        cess: 0,
      },
      {
        ctin: SUPPLIER_GSTIN,
        section: 'b2b',
        number: 'SB/002',
        date: '2026-04-08',
        value: 2245,
        taxable: 2000,
        igst: 0,
        cgst: 120,
        sgst: 125,
        cess: 0,
      },
      {
        ctin: SUPPLIER_GSTIN,
        section: 'b2b',
        number: 'SB/009',
        date: '2026-04-09',
        value: 784,
        taxable: 700,
        igst: 0,
        cgst: 42,
        sgst: 42,
        cess: 0,
      },
      {
        ctin: SUPPLIER_GSTIN,
        section: 'cdnr',
        noteType: 'C' as const,
        number: 'CN-7',
        date: '2026-04-12',
        value: 224,
        taxable: 200.5,
        igst: 0,
        cgst: 12,
        sgst: 12.4,
        cess: 0,
      },
    ];
    const rec = {
      id: 'r1',
      companyId: t.companyId,
      kind: 'gstPortal' as const,
      deleted: false,
      updatedAt: '',
      data: { returnType: 'GSTR-2B' as const, period: '042026', gstin: '', invoices: portal },
    };
    const lines = portalLines([rec], 'GSTR-2B', FROM, TO);
    expect(lines.map((l) => [l.kind, l.sign])).toEqual([
      ['invoice', 1],
      ['invoice', 1],
      ['invoice', 1],
      ['note', -1],
    ]);
    // Other return types / periods are not included.
    expect(portalLines([rec], 'GSTR-2A', FROM, TO)).toHaveLength(0);
    expect(portalLines([rec], 'GSTR-2B', '2026-05-01', '2026-05-31')).toHaveLength(0);

    const r = reconcile(lines, bp);
    expect(r.byStatus.matched).toHaveLength(1);
    expect(r.byStatus.matched[0]!.portal!.number).toBe('SB-1');
    expect(r.byStatus.mismatched).toHaveLength(2);
    const m2 = r.byStatus.mismatched.find((x) => x.portal!.number === 'SB/002')!;
    expect(m2.diffs).toEqual([
      { field: 'Invoice Date', portal: '2026-04-08', books: '2026-04-06' },
      { field: 'SGST', portal: 125, books: 120 },
    ]);
    // The note pairs on GSTIN + kind + amounts (within ₹1), so its number is the difference.
    const note = r.byStatus.mismatched.find((x) => x.portal!.number === 'CN-7')!;
    expect(note.book!.voucherId).toBe(dn);
    expect(note.diffs.map((d) => d.field)).toEqual(['Invoice No.', 'Invoice Date']);
    expect(r.byStatus.portal.map((x) => x.portal!.number)).toEqual(['SB/009']);
    expect(r.byStatus.books.map((x) => x.book!.voucherId)).toEqual([onlyBooks]);
    // ITC: portal 60+120+42−12 = 210 / 60+125+42−12.4 = 214.6; books 60+120+30−12 = 198 both.
    expect(r.itc.portal).toEqual({ igst: 0, cgst: 210, sgst: 214.6, cess: 0 });
    expect(r.itc.books).toEqual({ igst: 0, cgst: 198, sgst: 198, cess: 0 });
    expect(r.itc.difference).toEqual({ igst: 0, cgst: 12, sgst: 16.6, cess: 0 });
    expect(r.totals.mismatched.portal).toMatchObject({ count: 2, taxable: 1799.5, cgst: 108, sgst: 112.6 });
    expect(r.totals.mismatched.books).toMatchObject({ count: 2, taxable: 1800, cgst: 108, sgst: 108 });
    expect(r.totals.books.books).toMatchObject({ count: 1, taxable: 500, cgst: 30 });
  });

  it('ITC marked "not available" on 2B is left out of the portal ITC', () => {
    const lines = portalLines(
      [
        {
          id: 'x',
          companyId: 'c',
          kind: 'gstPortal',
          deleted: false,
          updatedAt: '',
          data: { ...parsePortalJson(GSTR2B), returnType: 'GSTR-2B', period: '042026' },
        },
      ],
      'GSTR-2B',
      FROM,
      TO,
    );
    const r = reconcile(lines, []);
    // 1200 (GM/101) − 60 (credit note); GM/102 has itcavl N.
    expect(r.itc.portal.igst).toBe(1140);
    expect(r.byStatus.portal).toHaveLength(3);
  });
});

/* ------------------------------------------------------------- GSTR-9 ---- */

describe('GSTR-9', () => {
  it('builds tables 4, 5, 6, 7, 8 and 9 from the books', async () => {
    const t = await setup();
    const { voucher, ids } = t;
    voucher(
      'Sales',
      ids.regLocal,
      [{ item: ids.shirt, qty: 10, rate: 100 }],
      [
        [ids.cgst, 60],
        [ids.sgst, 60],
      ],
    );
    voucher('Sales', ids.regInter, [{ item: ids.shirt, qty: 20, rate: 100 }], [[ids.igst, 240]]);
    voucher(
      'Sales',
      ids.unregLocal,
      [{ item: ids.shirt, qty: 5, rate: 100 }],
      [
        [ids.cgst, 30],
        [ids.sgst, 30],
      ],
    );
    voucher('Sales', ids.regLocal, [{ item: ids.rice, qty: 3, rate: 100 }], []);
    voucher(
      'Credit Note',
      ids.regLocal,
      [{ item: ids.shirt, qty: 1, rate: 100 }],
      [
        [ids.cgst, 6],
        [ids.sgst, 6],
      ],
    );
    voucher(
      'Purchase',
      ids.supplier,
      [{ item: ids.shirt, qty: 10, rate: 100 }],
      [
        [ids.cgst, 60],
        [ids.sgst, 60],
      ],
      { reference: 'SB/1' },
    );
    voucher(
      'Debit Note',
      ids.supplier,
      [{ item: ids.shirt, qty: 2, rate: 100 }],
      [
        [ids.cgst, 12],
        [ids.sgst, 12],
      ],
    );
    const portal = [
      {
        id: 'p',
        companyId: t.companyId,
        kind: 'gstPortal' as const,
        deleted: false,
        updatedAt: '',
        data: {
          returnType: 'GSTR-2B' as const,
          period: '042026',
          gstin: '',
          invoices: [
            {
              ctin: SUPPLIER_GSTIN,
              section: 'b2b',
              number: 'SB/1',
              date: '2026-04-10',
              value: 1120,
              taxable: 1000,
              igst: 0,
              cgst: 60,
              sgst: 60,
              cess: 0,
            },
            {
              ctin: SUPPLIER_GSTIN,
              section: 'cdnr',
              noteType: 'C' as const,
              number: 'C1',
              date: '2026-04-10',
              value: 224,
              taxable: 200,
              igst: 0,
              cgst: 12,
              sgst: 12,
              cess: 0,
            },
          ],
        },
      },
    ];
    const g = gstr9(t.books(), '2026-04-01', '2027-03-31', portal);
    const row = (id: string) => g.parts.flatMap((p) => p.rows).find((r) => r.id === id)!;
    expect(row('4A')).toMatchObject({ taxable: 500, cgst: 30, sgst: 30, igst: 0 });
    expect(row('4B')).toMatchObject({ taxable: 3000, cgst: 60, sgst: 60, igst: 240 });
    expect(row('4H')).toMatchObject({ taxable: 3500, cgst: 90, sgst: 90, igst: 240 });
    expect(row('4I')).toMatchObject({ taxable: 100, cgst: 6, sgst: 6 });
    expect(row('4M')).toMatchObject({ taxable: -100, cgst: -6, sgst: -6 });
    expect(row('4N')).toMatchObject({ taxable: 3400, cgst: 84, sgst: 84, igst: 240 });
    expect(row('5D')).toMatchObject({ taxable: 300 });
    expect(row('5M')).toMatchObject({ taxable: 300 });
    expect(row('5N')).toMatchObject({ taxable: 3700 });
    expect(row('4B').docs).toHaveLength(2);
    // ITC: 6A = GSTR-3B 4A; 6B inputs; supplier credit notes are reversals (7H); 7J = net.
    expect(row('6A')).toMatchObject({ taxable: null, cgst: 60, sgst: 60 });
    expect(row('6Bi')).toMatchObject({ cgst: 60, sgst: 60 });
    expect(row('6Bc')).toMatchObject({ cgst: 0 });
    expect(row('6I')).toMatchObject({ cgst: 60, sgst: 60 });
    expect(row('6J')).toMatchObject({ cgst: 0, sgst: 0 });
    expect(row('6O')).toMatchObject({ cgst: 60, sgst: 60 });
    expect(row('7H')).toMatchObject({ cgst: 12, sgst: 12 });
    expect(row('7J')).toMatchObject({ cgst: 48, sgst: 48 });
    // 8A from the imported GSTR-2B: 60 − 12; 8B = 6B; 8D = A − B.
    expect(g.itcSource).toBe('GSTR-2B');
    expect(row('8A')).toMatchObject({ cgst: 48, sgst: 48 });
    expect(row('8B')).toMatchObject({ cgst: 60, sgst: 60 });
    expect(row('8D')).toMatchObject({ cgst: -12, sgst: -12 });
    // Table 9: liability IGST 240 / CGST 84 / SGST 84; ITC 48 + 48 → cash 240 / 36 / 36.
    const t9 = (h: string) => g.table9.find((p) => p.head === h)!;
    expect(t9('igst')).toMatchObject({ payable: 240, cash: 240, byIgst: 0 });
    expect(t9('cgst')).toMatchObject({ payable: 84, byCgst: 48, cash: 36 });
    expect(t9('sgst')).toMatchObject({ payable: 84, bySgst: 48, cash: 36 });
    expect(t9('interest')).toMatchObject({ payable: 0 });
    // 17 / 18: HSN summaries.
    expect(g.hsnOutward.find((h) => h.hsn === '6205')).toMatchObject({ taxable: 3400 });
    expect(g.hsnInward.find((h) => h.hsn === '6205')).toMatchObject({ taxable: 800 });
  });

  it('carries unused ITC forward month to month in table 9', async () => {
    const t = await setup();
    const { voucher, ids } = t;
    // April: ITC 120 (CGST 60 / SGST 60), no sales. May: sale with 90 / 90.
    voucher(
      'Purchase',
      ids.supplier,
      [{ item: ids.shirt, qty: 10, rate: 100 }],
      [
        [ids.cgst, 60],
        [ids.sgst, 60],
      ],
      { date: '2026-04-05' },
    );
    voucher(
      'Sales',
      ids.regLocal,
      [{ item: ids.shirt, qty: 15, rate: 100 }],
      [
        [ids.cgst, 90],
        [ids.sgst, 90],
      ],
      { date: '2026-05-05' },
    );
    const g = gstr9(t.books(), '2026-04-01', '2027-03-31');
    expect(g.itcSource).toBe('');
    expect(g.table9.find((p) => p.head === 'cgst')).toMatchObject({ payable: 90, byCgst: 60, cash: 30 });
    expect(g.table9.find((p) => p.head === 'sgst')).toMatchObject({ payable: 90, bySgst: 60, cash: 30 });
  });
});

/* --------------------------------------------------------- e-Way Bill ---- */

describe('e-Way Bill', () => {
  it('classifies invoices by the threshold and builds the NIC bulk JSON', async () => {
    const t = await setup();
    const { voucher, ids, store } = t;
    const big = voucher(
      'Sales',
      ids.regInter,
      [{ item: ids.shirt, qty: 1000, rate: 100 }],
      [[ids.igst, 12000]],
      { dispatch: { destination: 'Surat' } },
    );
    const small = voucher(
      'Sales',
      ids.regLocal,
      [{ item: ids.shirt, qty: 10, rate: 100 }],
      [
        [ids.cgst, 60],
        [ids.sgst, 60],
      ],
    );
    const noPinBig = voucher(
      'Sales',
      ids.noPin,
      [{ item: ids.shirt, qty: 500, rate: 100 }],
      [[ids.igst, 6000]],
    );
    const purchase = voucher(
      'Purchase',
      ids.supplier,
      [{ item: ids.shirt, qty: 600, rate: 100 }],
      [
        [ids.cgst, 3600],
        [ids.sgst, 3600],
      ],
    );
    let docs = ewayDocs(t.books(), FROM, TO);
    const d = (id: string) => docs.find((x) => x.voucherId === id)!;
    expect(d(big)).toMatchObject({
      status: 'pending',
      supplyType: 'O',
      subSupplyType: 1,
      docType: 'INV',
      goodsValue: 100000,
      igst: 12000,
      consignmentValue: 112000,
      intra: false,
    });
    expect(d(small)).toMatchObject({
      status: 'not-applicable',
      reason: 'Below the threshold limit',
      consignmentValue: 1120,
    });
    expect(d(noPinBig).status).toBe('pending');
    expect(d(purchase)).toMatchObject({
      supplyType: 'I',
      status: 'pending',
      cgst: 3600,
      sgst: 3600,
      consignmentValue: 67200,
    });
    // A higher threshold (F12) leaves the 56,000 invoice out.
    expect(ewayDocs(t.books(), FROM, TO, 60000).find((x) => x.voucherId === noPinBig)!.status).toBe(
      'not-applicable',
    );

    expect(ewayIssues(t.books(), d(big))).toEqual(['Approximate distance (km) is not specified']);
    expect(ewayIssues(t.books(), d(noPinBig))).toEqual([
      'Pincode of No Pin Traders is not specified',
      'Approximate distance (km) is not specified',
    ]);

    // Record the e-Way Bill details (spread, keep everything else).
    const rec = store.get<'voucher'>(big)!;
    store.put({
      ...rec,
      data: {
        ...rec.data,
        eWayBill: { distance: 265, mode: 'road', vehicleNo: 'MH04 AB 1234', transporterName: 'Swift' },
      },
    });
    docs = ewayDocs(t.books(), FROM, TO);
    expect(ewayIssues(t.books(), d(big))).toEqual([]);
    const json = ewayBillJson(t.books(), [d(big)]);
    expect(json.version).toBe('1.0.0621');
    expect(json.billLists[0]).toMatchObject({
      userGstin: '27AAACG1234A1Z5',
      supplyType: 'O',
      subSupplyType: 1,
      docType: 'INV',
      docDate: '10/04/2026',
      fromGstin: '27AAACG1234A1Z5',
      fromPincode: 421302,
      fromStateCode: 27,
      toGstin: '24AAAAA0000A1Z5',
      toTrdName: 'Reg Inter',
      toPlace: 'Surat',
      toPincode: 395002,
      toStateCode: 24,
      totalValue: 100000,
      igstValue: 12000,
      cgstValue: 0,
      totInvValue: 112000,
      transMode: 1,
      transDistance: 265,
      vehicleNo: 'MH04AB1234',
      vehicleType: 'R',
      mainHsnCode: 6205,
    });
    expect((json.billLists[0]!.itemList as unknown[])[0]).toEqual({
      itemNo: 1,
      productName: 'Shirt',
      productDesc: 'Shirt',
      hsnCode: 6205,
      quantity: 1000,
      qtyUnit: 'PCS',
      taxableAmount: 100000,
      sgstRate: 0,
      cgstRate: 0,
      igstRate: 12,
      cessRate: 0,
      cessNonAdvol: 0,
    });
    // Inward purchase: from = supplier, to = company; intra-state → CGST/SGST rates.
    const pj = ewayBillJson(t.books(), [d(purchase)]).billLists[0]!;
    expect(pj).toMatchObject({
      supplyType: 'I',
      fromGstin: SUPPLIER_GSTIN,
      toGstin: '27AAACG1234A1Z5',
      cgstValue: 3600,
      sgstValue: 3600,
    });
    expect((pj.itemList as { cgstRate: number; sgstRate: number }[])[0]).toMatchObject({
      cgstRate: 6,
      sgstRate: 6,
    });

    // With an e-Way Bill number the invoice is "generated".
    store.put({
      ...store.get<'voucher'>(big)!,
      data: { ...store.get<'voucher'>(big)!.data, eWayBill: { number: '331001234567', date: '2026-04-10' } },
    });
    expect(ewayDocs(t.books(), FROM, TO).find((x) => x.voucherId === big)!.status).toBe('generated');
  });
});

/* ---------------------------------------------------------- e-Invoice ---- */

describe('e-Invoice', () => {
  it('lists B2B documents with their IRN status and builds INV-01 v1.1 JSON', async () => {
    const t = await setup();
    const { voucher, ids, store } = t;
    const inv = voucher(
      'Sales',
      ids.regLocal,
      [{ item: ids.shirt, qty: 10, rate: 100 }],
      [
        [ids.cgst, 60],
        [ids.sgst, 60],
      ],
    );
    voucher(
      'Sales',
      ids.unregLocal,
      [{ item: ids.shirt, qty: 5, rate: 100 }],
      [
        [ids.cgst, 30],
        [ids.sgst, 30],
      ],
    );
    const cn = voucher(
      'Credit Note',
      ids.regInter,
      [{ item: ids.shirt, qty: 1, rate: 250 }],
      [[ids.igst, 30]],
      { reference: '1', referenceDate: '2026-04-02' },
    );
    const noPin = voucher('Sales', ids.noPin, [{ item: ids.shirt, qty: 1, rate: 100 }], [[ids.igst, 12]]);
    let docs = einvoiceDocs(t.books(), FROM, TO);
    // The B2C sale is not an e-invoice.
    expect(docs.map((d) => d.voucherId).sort()).toEqual([inv, cn, noPin].sort());
    const d = (id: string) => docs.find((x) => x.voucherId === id)!;
    expect(d(inv)).toMatchObject({
      typ: 'INV',
      supTyp: 'B2B',
      status: 'pending',
      taxable: 1000,
      tax: 120,
      invoiceValue: 1120,
    });
    expect(d(cn)).toMatchObject({ typ: 'CRN', invoiceValue: 280 });
    expect(einvoiceIssues(t.books(), d(inv))).toEqual([]);
    expect(einvoiceIssues(t.books(), d(noPin))).toEqual(['Pincode of No Pin Traders is not specified']);

    const [j] = einvoiceJson(t.books(), [d(inv)]);
    expect(j).toMatchObject({
      Version: '1.1',
      TranDtls: { TaxSch: 'GST', SupTyp: 'B2B', RegRev: 'N', IgstOnIntra: 'N' },
      DocDtls: { Typ: 'INV', No: d(inv).number, Dt: '10/04/2026' },
      SellerDtls: {
        Gstin: '27AAACG1234A1Z5',
        LglNm: 'Adv GST Test',
        Addr1: 'Plot 1',
        Loc: 'Bhiwandi',
        Pin: 421302,
        Stcd: '27',
      },
      BuyerDtls: {
        Gstin: '27AAAAA0000A1Z5',
        LglNm: 'Reg Local',
        Pos: '27',
        Addr1: 'Shop 4',
        Addr2: 'Dadar',
        Loc: 'Mumbai',
        Pin: 400014,
        Stcd: '27',
      },
      ValDtls: {
        AssVal: 1000,
        CgstVal: 60,
        SgstVal: 60,
        IgstVal: 0,
        CesVal: 0,
        RndOffAmt: 0,
        TotInvVal: 1120,
      },
    });
    expect((j!.ItemList as unknown[])[0]).toMatchObject({
      SlNo: '1',
      PrdDesc: 'Shirt',
      IsServc: 'N',
      HsnCd: '6205',
      Qty: 10,
      Unit: 'PCS',
      UnitPrice: 100,
      TotAmt: 1000,
      Discount: 0,
      AssAmt: 1000,
      GstRt: 12,
      IgstAmt: 0,
      CgstAmt: 60,
      SgstAmt: 60,
      CesAmt: 0,
      TotItemVal: 1120,
    });
    const [c] = einvoiceJson(t.books(), [d(cn)]);
    expect(c).toMatchObject({
      DocDtls: { Typ: 'CRN' },
      BuyerDtls: { Pos: '24', Stcd: '24' },
      ValDtls: { AssVal: 250, IgstVal: 30, TotInvVal: 280 },
      RefDtls: { PrecDocDtls: [{ InvNo: '1', InvDt: '02/04/2026' }] },
    });

    // Recording the IRN / cancelling it changes the status.
    const rec = store.get<'voucher'>(inv)!;
    store.put({
      ...rec,
      data: {
        ...rec.data,
        eInvoice: { irn: 'a'.repeat(64), ackNo: '112010012345678', ackDate: '2026-04-10' },
      },
    });
    docs = einvoiceDocs(t.books(), FROM, TO);
    expect(d(inv)).toMatchObject({ status: 'generated', ackNo: '112010012345678' });
    const rec2 = store.get<'voucher'>(inv)!;
    store.put({ ...rec2, data: { ...rec2.data, eInvoice: { ...rec2.data.eInvoice, cancelled: true } } });
    docs = einvoiceDocs(t.books(), FROM, TO);
    expect(d(inv).status).toBe('cancelled');
  });
});

/* ------------------------------------------------------ GST rate setup --- */

describe('GST Rate Setup', () => {
  it('shows where each rate comes from', async () => {
    const t = await setup();
    const b = t.books();
    const { ids } = t;
    expect(itemRateInfo(b, ids.shirt)).toMatchObject({
      rate: 12,
      hsn: '6205',
      source: 'item',
      sourceLabel: 'Stock Item',
      taxability: 'taxable',
    });
    expect(itemRateInfo(b, ids.poplin)).toMatchObject({
      rate: 5,
      hsn: '5208',
      source: 'group',
      sourceLabel: 'Stock Group: Fabric',
    });
    expect(itemRateInfo(b, ids.jersey)).toMatchObject({
      rate: 5,
      hsn: '5208',
      source: 'group',
      sourceLabel: 'Stock Group: Fabric',
    });
    expect(itemRateInfo(b, ids.loose)).toMatchObject({
      rate: null,
      source: 'company',
      taxability: 'non-gst',
    });
    expect(groupRateInfo(b, ids.fabricGroup)).toMatchObject({
      rate: 5,
      source: 'group',
      sourceLabel: 'Stock Group',
    });
    expect(groupRateInfo(b, ids.knitGroup)).toMatchObject({ rate: 5, sourceLabel: 'Stock Group: Fabric' });
    expect(ledgerRateInfo(b, ids.sales)).toMatchObject({ rate: null, source: 'company' });
    expect(itemsUnderGroup(b, ids.fabricGroup).sort()).toEqual([ids.poplin, ids.jersey].sort());
  });

  it('applies an HSN / rate edit and keeps everything else (incl. the Tally XML origin)', () => {
    const item: StockItem = {
      name: 'Shirt',
      groupId: null,
      categoryId: null,
      unitId: null,
      gstApplicable: false,
      costingMethod: 'avg',
      marketValuation: 'avg-price',
      openingQty: 5,
      openingRate: 10,
      openingValue: 50,
      tally: { xml: '<STOCKITEM/>', guid: 'g1' },
    };
    const a = applyRateEdit(item, { hsn: ' 6205 ', rate: 18 });
    expect(a).toMatchObject({
      hsn: '6205',
      gstRate: 18,
      gstApplicable: true,
      taxability: 'taxable',
      openingQty: 5,
      tally: { xml: '<STOCKITEM/>', guid: 'g1' },
    });
    expect(item.gstRate).toBeUndefined();
    const z = applyRateEdit(a, { rate: 0 });
    expect(z).toMatchObject({ gstRate: 0, taxability: 'nil-rated', hsn: '6205' });
    const c = applyRateEdit(a, { hsn: '', rate: null });
    expect(c.hsn).toBeUndefined();
    expect(c.gstRate).toBeUndefined();
    const ledger: Ledger = {
      name: 'Sales',
      groupId: 'g',
      openingBalance: 0,
      billWise: false,
      inventoryAffected: false,
      costCentresApplicable: false,
    };
    expect(applyRateEdit(ledger, { rate: 5, hsn: '9983' })).toMatchObject({
      gstRate: 5,
      hsn: '9983',
      taxability: 'taxable',
      gstApplicable: true,
    });
  });
});

/* -------------------------------------------------------- performance ---- */

describe('performance with 20,000 vouchers', () => {
  it('e-Way Bill, e-Invoice, GSTR-9 and a 2B reconciliation stay fast', async () => {
    const { createLargeDataset } = await import('@/lib/tally/sample');
    const store = new TallyStore();
    await store.open(`adv-gst-perf-${newId()}`, { db: memoryDb() });
    const records = createLargeDataset(20_000, { fyStart: '2026-04-01' });
    store.putMany(records);
    const companyId = records[0]!.id;
    const books = getBooks(store, companyId);
    const from = '2026-04-01';
    const to = '2027-03-31';
    const time = (fn: () => unknown) => {
      const t = performance.now();
      fn();
      return performance.now() - t;
    };
    // Typical on a dev laptop: e-Way Bill ~150 ms, e-Invoice ~30 ms, GSTR-9 ~300 ms, reconciliation ~40 ms.
    const tEway = time(() => ewayDocs(books, from, to));
    const tEinv = time(() => einvoiceDocs(books, from, to));
    const t9 = time(() => gstr9(books, from, to));
    const bp = bookPurchases(books, from, to);
    expect(bp.length).toBeGreaterThan(1000);
    const portal = bp.map((b, i) => ({
      ctin: b.gstin,
      section: b.kind === 'note' ? 'cdnr' : 'b2b',
      noteType: b.kind === 'note' ? ('C' as const) : undefined,
      number: b.number,
      date: b.date,
      value: b.value,
      taxable: b.taxable,
      igst: b.igst,
      cgst: b.cgst,
      sgst: i % 10 === 0 ? b.sgst + 5 : b.sgst,
      cess: b.cess,
      period: '',
      recordId: 'r',
      kind: b.kind,
      sign: b.sign,
    }));
    let r: ReturnType<typeof reconcile> | null = null;
    const tRec = time(() => {
      r = reconcile(portal, bp);
    });
    expect(r!.byStatus.portal.length + r!.byStatus.books.length).toBeLessThan(bp.length / 50);
    expect(tEway).toBeLessThan(4000);
    expect(tEinv).toBeLessThan(2000);
    expect(t9).toBeLessThan(6000);
    expect(tRec).toBeLessThan(1500);
    // Memoised: the second call is free.
    expect(time(() => ewayDocs(books, from, to))).toBeLessThan(5);
  }, 120_000);
});
