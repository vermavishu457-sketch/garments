/**
 * GST return filing (lib/tally/engine/gst-filing.ts): GSTR-1 / GSTR-3B portal JSON for a
 * hand-built April 2026, number by number, against the GSTR-1 / GSTR-3B reports; GSTIN check
 * character; "Not ready for filing" rules; ITC set-off order; Stat Payment / Adjustment provider;
 * return status.
 */
import { describe, expect, it } from 'vitest';
import { defaultCompany, seedCompany } from '@/lib/tally/defaults';
import { getBooks } from '@/lib/tally/engine/books';
import {
  challanRows,
  filedWarnings,
  filingOf,
  GST_STAT_PROVIDER,
  gstinCheckChar,
  gstinProblem,
  gstr1Filing,
  gstr3bFiling,
  hsnProblem,
  invoiceNoProblem,
  returnFileName,
  returnPeriod,
  setOffLines,
  uqcOfLine,
  withFiling,
} from '@/lib/tally/engine/gst-filing';
import { gstr1, gstr3b, hsnSummary, setOff } from '@/lib/tally/engine/gst-reports';
import { newId } from '@/lib/tally/ids';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type { Kind, KindData, Ledger, LedgerEntry, StockItem, TallyRecord, Voucher } from '@/lib/tally/types';

const FROM = '2026-04-01';
const TO = '2026-04-30';
const COMPANY_GSTIN = '27AAPFU0939F1ZV'; // valid check character (GSTN example)

async function setup() {
  const store = new TallyStore();
  await store.open('gst-filing-test', { db: memoryDb() });
  const company = defaultCompany({
    name: 'Filing Test',
    fyStart: '2026-04-01',
    state: 'Maharashtra',
    gstin: COMPANY_GSTIN,
    features: { inventory: true, integrateInventory: true, gst: true, billWise: true } as never,
  });
  const records = seedCompany(company);
  store.putMany(records);
  const companyId = records[0]!.id;
  const put = <K extends Kind>(kind: K, data: KindData[K], id = newId()) => {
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
  const duty = (name: string, head: 'CGST' | 'SGST' | 'IGST') =>
    ledger(name, 'Duties & Taxes', { taxType: 'gst', gstDutyHead: head });
  const L = {
    outC: duty('Output CGST', 'CGST'),
    outS: duty('Output SGST', 'SGST'),
    outI: duty('Output IGST', 'IGST'),
    inC: duty('Input CGST', 'CGST'),
    inS: duty('Input SGST', 'SGST'),
    inI: duty('Input IGST', 'IGST'),
    sales: ledger('Sales', 'Sales Accounts'),
    purchase: ledger('Purchase', 'Purchase Accounts'),
    bank: ledger('HDFC Bank', 'Bank Accounts'),
    interest: ledger('Interest on GST', 'Indirect Expenses'),
  };
  const P = {
    regLocal: ledger('Reg Local', 'Sundry Debtors', {
      gstin: '27AABCU9603R1ZN',
      state: 'Maharashtra',
      gstRegistrationType: 'regular',
    }),
    regInter: ledger('Reg Inter', 'Sundry Debtors', {
      gstin: '29AAGCB7383J1Z4',
      state: 'Karnataka',
      gstRegistrationType: 'regular',
    }),
    unregInter: ledger('Unreg Inter', 'Sundry Debtors', {
      state: 'Karnataka',
      gstRegistrationType: 'unregistered',
    }),
    unregLocal: ledger('Cash Customer', 'Sundry Debtors', {
      state: 'Maharashtra',
      gstRegistrationType: 'consumer',
      billWise: true,
    }),
    overseas: ledger('US Buyer', 'Sundry Debtors', { country: 'USA', gstRegistrationType: 'overseas' }),
    supplier: ledger('Local Supplier', 'Sundry Creditors', {
      gstin: '27AACCS1234P1Z5',
      state: 'Maharashtra',
      gstRegistrationType: 'regular',
    }),
    supplierInter: ledger('Gujarat Supplier', 'Sundry Creditors', {
      gstin: '24AADCS5555K1Z4',
      state: 'Gujarat',
      gstRegistrationType: 'regular',
    }),
  };
  const pcs = put('unit', { type: 'simple', symbol: 'Pcs', decimals: 0, uqc: 'PCS-PIECES' });
  const kg = put('unit', { type: 'simple', symbol: 'Kg', decimals: 2, uqc: 'KGS-KILOGRAMS' });
  const mtrs = put('unit', { type: 'simple', symbol: 'Mtrs', decimals: 2 }); // no UQC: symbol → MTR
  const thaan = put('unit', { type: 'simple', symbol: 'Thaan', decimals: 0 }); // unknown → OTH (warning)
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
  const I = {
    shirt: item('Shirt', { gstRate: 12, hsn: '6205' }),
    fabric: item('Fabric', { gstRate: 5, hsn: '5208', unitId: mtrs }),
    rice: item('Rice', { gstRate: 0, hsn: '1006', taxability: 'exempt', unitId: kg }),
    roll: item('Cloth Roll', { gstRate: 5, hsn: '5209', unitId: thaan }),
    noHsn: item('Mystery', { gstRate: 0, taxability: 'nil-rated' }),
  };

  const invoice = (
    type: 'Sales' | 'Purchase' | 'Credit Note' | 'Debit Note',
    number: string,
    party: string,
    lines: { item: string; qty: number; rate: number }[],
    taxes: [string, number][],
    extra: Partial<Voucher> = {},
  ) => {
    const revenueSign = type === 'Sales' ? -1 : type === 'Credit Note' ? 1 : type === 'Purchase' ? 1 : -1;
    const revenue = type === 'Purchase' ? L.purchase : L.sales;
    const total = lines.reduce((s, l) => s + l.qty * l.rate, 0);
    const taxTotal = taxes.reduce((s, [, a]) => s + a, 0);
    const entries: LedgerEntry[] = [
      { id: newId(), ledgerId: party, amount: -revenueSign * (total + taxTotal) },
      { id: newId(), ledgerId: revenue, amount: revenueSign * total },
      ...taxes.map(([ledgerId, a]) => ({ id: newId(), ledgerId, amount: revenueSign * a })),
    ];
    return put('voucher', {
      voucherTypeId: vt(type),
      number,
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

  const V = {
    inv1: invoice(
      'Sales',
      'INV/1',
      P.regLocal,
      [{ item: I.shirt, qty: 10, rate: 1000 }],
      [
        [L.outC, 600],
        [L.outS, 600],
      ],
    ),
    inv2: invoice(
      'Sales',
      'INV/2',
      P.regInter,
      [
        { item: I.shirt, qty: 5, rate: 1000 },
        { item: I.fabric, qty: 100, rate: 100 },
      ],
      [[L.outI, 1100]],
    ),
    inv3: invoice(
      'Sales',
      'INV/3',
      P.unregInter,
      [{ item: I.shirt, qty: 150, rate: 1000 }],
      [[L.outI, 18000]],
    ),
    inv4: invoice('Sales', 'INV/4', P.unregInter, [{ item: I.shirt, qty: 20, rate: 1000 }], [[L.outI, 2400]]),
    inv5: invoice(
      'Sales',
      'INV/5',
      P.unregLocal,
      [
        { item: I.shirt, qty: 30, rate: 1000 },
        { item: I.rice, qty: 50, rate: 40 },
      ],
      [
        [L.outC, 1800],
        [L.outS, 1800],
      ],
    ),
    cn1: invoice(
      'Credit Note',
      'CN/1',
      P.regLocal,
      [{ item: I.shirt, qty: 1, rate: 1000 }],
      [
        [L.outC, 60],
        [L.outS, 60],
      ],
    ),
    cn2: invoice(
      'Credit Note',
      'CN/2',
      P.unregLocal,
      [{ item: I.shirt, qty: 2, rate: 1000 }],
      [
        [L.outC, 120],
        [L.outS, 120],
      ],
    ),
    inv6: invoice('Sales', 'INV/6', P.overseas, [{ item: I.shirt, qty: 10, rate: 1000 }], [[L.outI, 1200]], {
      shippingBill: { portCode: 'innsa1', number: '7896542', date: '2026-04-20' },
    }),
    pur1: invoice(
      'Purchase',
      'P-77',
      P.supplier,
      [{ item: I.shirt, qty: 20, rate: 500 }],
      [
        [L.inC, 600],
        [L.inS, 600],
      ],
    ),
    pur2: invoice(
      'Purchase',
      'GJ/9',
      P.supplierInter,
      [{ item: I.shirt, qty: 20, rate: 500 }],
      [[L.inI, 1200]],
    ),
  };
  return { store, companyId, put, vt, L, P, I, V, invoice };
}

const books = (t: Awaited<ReturnType<typeof setup>>) => getBooks(t.store, t.companyId);

/** Every value in the tree is a string / number / array / object (no undefined / NaN). */
function walk(v: unknown, path: string, out: string[]) {
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) out.push(`${path}: not finite`);
    else if (Math.round(v * 100) / 100 !== v && !/qty$/.test(path))
      out.push(`${path}: more than 2 decimals (${v})`);
  } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`, out);
  else if (typeof v !== 'string') out.push(`${path}: ${typeof v}`);
}

describe('GSTIN check character (mod-36 Luhn, CBIC GSTIN format)', () => {
  it('accepts valid GSTINs and rejects a wrong 15th character', () => {
    expect(gstinCheckChar('27AAPFU0939F1Z')).toBe('V');
    expect(gstinCheckChar('29AAGCB7383J1Z')).toBe('4');
    expect(gstinCheckChar('09AAACH7409R1Z')).toBe('Z');
    expect(gstinProblem('27AAPFU0939F1ZV')).toBeNull();
    expect(gstinProblem('27aapfu0939f1zv')).toBeNull();
    expect(gstinProblem('27AAPFU0939F1ZW')).toMatch(/check digit/);
    expect(gstinProblem('27AAFFM4821K1Z3')).toMatch(/check digit/);
    expect(gstinProblem('27AAPFU0939F1Z')).toMatch(/15 characters/);
    expect(gstinProblem('00AAPFU0939F1ZV')).toMatch(/state code/);
    expect(gstinProblem('')).toMatch(/not specified/);
  });
});

describe('return period, invoice number (Rule 46(b)), HSN, UQC', () => {
  it('month and QRMP quarter periods', () => {
    expect(returnPeriod('2026-04-01', '2026-04-30')).toBe('042026');
    expect(returnPeriod('2026-04-01', '2026-06-30', 'R1')).toBe('062026');
    expect(returnPeriod('2026-04-01', '2026-06-30', 'R3B')).toBeNull();
    expect(returnPeriod('2026-05-01', '2026-07-31', 'R1')).toBeNull();
    expect(returnPeriod('2026-04-01', '2027-03-31')).toBeNull();
    expect(returnPeriod('2026-04-02', '2026-04-30')).toBeNull();
    expect(returnFileName('R1', '042026', '27aapfu0939f1zv')).toBe('returns_042026_R1_27AAPFU0939F1ZV.json');
  });
  it('Rule 46(b): at most 16 characters, letters, digits, "-" and "/"', () => {
    expect(invoiceNoProblem('INV/24-25/0001')).toBeNull();
    expect(invoiceNoProblem('INVOICE/2026-27/0001')).toMatch(/longer than 16/);
    expect(invoiceNoProblem('INV#12')).toMatch(/characters other/);
    expect(invoiceNoProblem('INV 12')).toMatch(/characters other/);
    expect(invoiceNoProblem('000')).toMatch(/zero/);
    expect(invoiceNoProblem('')).toMatch(/not specified/);
  });
  it('HSN of 4, 6 or 8 digits; UQC from units', () => {
    expect(hsnProblem('6205')).toBeNull();
    expect(hsnProblem('620520')).toBeNull();
    expect(hsnProblem('62052000')).toBeNull();
    expect(hsnProblem('620')).toMatch(/4, 6 or 8/);
    expect(hsnProblem('62A5')).toMatch(/4, 6 or 8/);
    expect(uqcOfLine('PCS-PIECES')).toBe('PCS');
    expect(uqcOfLine('MTRS')).toBe('MTR');
    expect(uqcOfLine('NOS')).toBe('NOS');
    expect(uqcOfLine('DOZEN')).toBe('DOZ');
    expect(uqcOfLine('PAIRS')).toBe('PRS');
    expect(uqcOfLine('THAAN')).toBe('');
  });
});

describe('GSTR-1 JSON (hand-built April 2026)', () => {
  it('B2B / B2CL / B2CS / CDNR / EXP / NIL / HSN / DOC number by number', async () => {
    const t = await setup();
    const f = gstr1Filing(books(t), FROM, TO);
    expect(f.issues).toEqual([]);
    expect(f.fatal).toBe(false);
    const j = f.json;
    expect(j).toMatchObject({ gstin: COMPANY_GSTIN, fp: '042026', hash: 'hash' });
    expect(typeof j.version).toBe('string');

    // 4A: intra-state B2B → camt/samt only; inter-state → iamt only; one itm per rate.
    expect(j.b2b).toEqual([
      {
        ctin: '27AABCU9603R1ZN',
        inv: [
          {
            inum: 'INV/1',
            idt: '10-04-2026',
            val: 11200,
            pos: '27',
            rchrg: 'N',
            inv_typ: 'R',
            itms: [{ num: 1, itm_det: { rt: 12, txval: 10000, camt: 600, samt: 600, csamt: 0 } }],
          },
        ],
      },
      {
        ctin: '29AAGCB7383J1Z4',
        inv: [
          {
            inum: 'INV/2',
            idt: '10-04-2026',
            val: 16100,
            pos: '29',
            rchrg: 'N',
            inv_typ: 'R',
            itms: [
              { num: 1, itm_det: { rt: 5, txval: 10000, iamt: 500, csamt: 0 } },
              { num: 2, itm_det: { rt: 12, txval: 5000, iamt: 600, csamt: 0 } },
            ],
          },
        ],
      },
    ]);
    // 5: inter-state to unregistered, invoice value 1,68,000 > ₹1,00,000 (Rule 59(4)(a)(iii) from 1-Aug-2024).
    expect(j.b2cl).toEqual([
      {
        pos: '29',
        inv: [
          {
            inum: 'INV/3',
            idt: '10-04-2026',
            val: 168000,
            itms: [{ num: 1, itm_det: { rt: 12, txval: 150000, iamt: 18000, csamt: 0 } }],
          },
        ],
      },
    ]);
    // 7: rate-wise per POS; the intra-state credit note CN/2 to an unregistered buyer is netted here.
    expect(j.b2cs).toEqual([
      { sply_ty: 'INTER', pos: '29', typ: 'OE', rt: 12, txval: 20000, iamt: 2400, csamt: 0 },
      { sply_ty: 'INTRA', pos: '27', typ: 'OE', rt: 12, txval: 28000, camt: 1680, samt: 1680, csamt: 0 },
    ]);
    expect(j.cdnr).toEqual([
      {
        ctin: '27AABCU9603R1ZN',
        nt: [
          {
            ntty: 'C',
            nt_num: 'CN/1',
            nt_dt: '10-04-2026',
            val: 1120,
            pos: '27',
            rchrg: 'N',
            inv_typ: 'R',
            itms: [{ num: 1, itm_det: { rt: 12, txval: 1000, camt: 60, samt: 60, csamt: 0 } }],
          },
        ],
      },
    ]);
    expect(j.cdnur).toBeUndefined();
    // 6A: export with payment of IGST, shipping bill details from the voucher.
    expect(j.exp).toEqual([
      {
        exp_typ: 'WPAY',
        inv: [
          {
            inum: 'INV/6',
            idt: '10-04-2026',
            val: 11200,
            sbpcode: 'INNSA1',
            sbnum: '7896542',
            sbdt: '20-04-2026',
            itms: [{ txval: 10000, rt: 12, iamt: 1200, csamt: 0 }],
          },
        ],
      },
    ]);
    expect(j.at).toBeUndefined();
    expect(j.txpd).toBeUndefined();
    // 8: exempt rice in INV/5 (intra-state, unregistered).
    expect(j.nil).toEqual({
      inv: [
        { sply_ty: 'INTRB2B', nil_amt: 0, expt_amt: 0, ngsup_amt: 0 },
        { sply_ty: 'INTRAB2B', nil_amt: 0, expt_amt: 0, ngsup_amt: 0 },
        { sply_ty: 'INTRB2C', nil_amt: 0, expt_amt: 0, ngsup_amt: 0 },
        { sply_ty: 'INTRAB2C', nil_amt: 0, expt_amt: 2000, ngsup_amt: 0 },
      ],
    });
    // 12: Table 12 split into B2B and B2C tabs (registered / unregistered recipients).
    expect(j.hsn?.hsn_b2b).toEqual([
      { num: 1, hsn_sc: '5208', desc: 'Fabric', uqc: 'MTR', qty: 100, rt: 5, txval: 10000, iamt: 500, camt: 0, samt: 0, csamt: 0 },
      { num: 2, hsn_sc: '6205', desc: 'Shirt', uqc: 'PCS', qty: 14, rt: 12, txval: 14000, iamt: 600, camt: 540, samt: 540, csamt: 0 },
    ]); // prettier-ignore
    expect(j.hsn?.hsn_b2c).toEqual([
      { num: 1, hsn_sc: '1006', desc: 'Rice', uqc: 'KGS', qty: 50, rt: 0, txval: 2000, iamt: 0, camt: 0, samt: 0, csamt: 0 },
      { num: 2, hsn_sc: '6205', desc: 'Shirt', uqc: 'PCS', qty: 208, rt: 12, txval: 208000, iamt: 21600, camt: 1680, samt: 1680, csamt: 0 },
    ]); // prettier-ignore
    // 13: one series of invoices and one of credit notes.
    expect(j.doc_issue).toEqual({
      doc_det: [
        {
          doc_num: 1,
          doc_typ: 'Invoices for outward supply',
          docs: [{ num: 1, from: 'INV/1', to: 'INV/6', totnum: 6, cancel: 0, net_issue: 6 }],
        },
        {
          doc_num: 5,
          doc_typ: 'Credit Note',
          docs: [{ num: 1, from: 'CN/1', to: 'CN/2', totnum: 2, cancel: 0, net_issue: 2 }],
        },
      ],
    });
  });

  it('equals the GSTR-1 report and the HSN summary (totals) and has valid types', async () => {
    const t = await setup();
    const b = books(t);
    const f = gstr1Filing(b, FROM, TO);
    const r = gstr1(b, FROM, TO);
    const sec = (id: string) => f.sections.find((s) => s.id === id)!;
    const rep = (id: string) => r.sections.find((s) => s.id === id)!.totals;
    for (const id of ['b2b', 'b2cl', 'cdnr', 'exp']) {
      expect(sec(id).taxable).toBe(rep(id).taxable);
      expect(sec(id).igst).toBe(rep(id).igst);
      expect(sec(id).cgst).toBe(rep(id).cgst);
      expect(sec(id).count).toBe(rep(id).count);
    }
    // Table 7 + 9B together equal the report's B2CS + CDNUR (the small B2C note moved to 7).
    expect(sec('b2cs').taxable + sec('cdnur').taxable).toBe(rep('b2cs').taxable + rep('cdnur').taxable);
    expect(sec('b2cs').cgst + sec('cdnur').cgst).toBe(rep('b2cs').cgst + rep('cdnur').cgst);
    const liability = ['b2b', 'b2cl', 'b2cs', 'cdnr', 'cdnur', 'exp'].map(sec);
    const sum = (k: 'taxable' | 'igst' | 'cgst' | 'sgst') => liability.reduce((s, x) => s + x[k], 0);
    expect(sum('taxable')).toBe(r.total.taxable);
    expect(sum('igst')).toBe(r.total.igst);
    expect(sum('cgst')).toBe(r.total.cgst);
    expect(sum('sgst')).toBe(r.total.sgst);
    const hsn = hsnSummary(b, FROM, TO, 'outward');
    const all = [...(f.json.hsn?.hsn_b2b ?? []), ...(f.json.hsn?.hsn_b2c ?? [])];
    expect(all.reduce((s, x) => s + x.txval, 0)).toBe(hsn.reduce((s, x) => s + x.taxable, 0));
    expect(all.reduce((s, x) => s + x.iamt, 0)).toBe(hsn.reduce((s, x) => s + x.igst, 0));
    const problems: string[] = [];
    walk(f.json, 'gstr1', problems);
    expect(problems).toEqual([]);
    for (const g of f.json.b2b!) {
      expect(g.ctin).toMatch(/^[0-9]{2}[0-9A-Z]{13}$/);
      for (const inv of g.inv) {
        expect(inv.idt).toMatch(/^\d{2}-\d{2}-\d{4}$/);
        expect(inv.pos).toMatch(/^\d{2}$/);
        expect(inv.inum.length).toBeLessThanOrEqual(16);
        for (const it of inv.itms) expect(Object.keys(it.itm_det)).toContain('csamt');
      }
    }
  });

  it('Not ready for filing: check digit, Rule 46(b), duplicate in the FY, HSN, rate, UQC → left out', async () => {
    const t = await setup();
    const bad = t.put('ledger', {
      name: 'Typo GSTIN Co',
      groupId: books(t).groupByName('Sundry Debtors')!.id,
      openingBalance: 0,
      billWise: false,
      inventoryAffected: false,
      costCentresApplicable: false,
      gstin: '27AAFFM4821K1Z3', // valid pattern, wrong check character (…Z5 is right)
      state: 'Maharashtra',
      gstRegistrationType: 'regular',
    });
    const v1 = t.invoice(
      'Sales',
      'INV/7',
      bad,
      [{ item: t.I.shirt, qty: 1, rate: 1000 }],
      [
        [t.L.outC, 60],
        [t.L.outS, 60],
      ],
    );
    const v2 = t.invoice(
      'Sales',
      'INVOICE/2026-27/0001',
      t.P.regLocal,
      [{ item: t.I.shirt, qty: 1, rate: 1000 }],
      [
        [t.L.outC, 60],
        [t.L.outS, 60],
      ],
    );
    const v3 = t.invoice('Sales', 'INV/8', t.P.unregLocal, [{ item: t.I.noHsn, qty: 1, rate: 100 }], []);
    const v4 = t.invoice(
      'Sales',
      'INV/9',
      t.P.unregLocal,
      [{ item: t.I.roll, qty: 2, rate: 500 }],
      [
        [t.L.outC, 25],
        [t.L.outS, 25],
      ],
    );
    // Export without its shipping bill yet: a warning (Table 6A can be amended later).
    const v5 = t.invoice(
      'Sales',
      'INV/10',
      t.P.overseas,
      [{ item: t.I.shirt, qty: 1, rate: 1000 }],
      [[t.L.outI, 120]],
    );
    // Same number again in May (same financial year) → INV/1 of April is a duplicate.
    t.invoice('Sales', 'inv/1', t.P.regLocal, [{ item: t.I.shirt, qty: 1, rate: 1000 }], [[t.L.outC, 60], [t.L.outS, 60]], {
      date: '2026-05-05',
    }); // prettier-ignore
    const f = gstr1Filing(books(t), FROM, TO);
    const by = (id: string) => f.issues.filter((i) => i.voucherId === id);
    expect(by(v1)).toMatchObject([{ severity: 'error', fix: { kind: 'ledger', id: bad } }]);
    expect(by(v1)[0]!.message).toMatch(/check digit/);
    expect(by(v2)[0]).toMatchObject({ severity: 'error', fix: { kind: 'voucher', id: v2 } });
    expect(by(v2)[0]!.message).toMatch(/longer than 16/);
    expect(by(v3)[0]).toMatchObject({ severity: 'error', fix: { kind: 'stockItem', id: t.I.noHsn } });
    expect(by(v3)[0]!.message).toMatch(/HSN\/SAC is not specified/);
    expect(by(v4)).toMatchObject([{ severity: 'warning', fix: { kind: 'unit' } }]);
    expect(by(v5)).toMatchObject([{ severity: 'warning', fix: { kind: 'shippingBill', id: v5 } }]);
    expect(f.json.exp?.[0]?.inv.map((i) => [i.inum, i.sbnum])).toEqual([
      ['INV/6', '7896542'],
      ['INV/10', undefined],
    ]);
    expect(by(t.V.inv1)[0]!.message).toMatch(/used again in this financial year/);
    expect([...f.blocked].sort()).toEqual([v1, v2, v3, t.V.inv1].sort());
    // Left out of the file; the warning voucher stays in (UQC OTH).
    const nums = JSON.stringify(f.json);
    expect(nums).not.toContain('INV/7');
    expect(nums).not.toContain('INVOICE/2026');
    expect(f.json.b2b?.flatMap((g) => g.inv.map((i) => i.inum))).toEqual(['INV/2']);
    expect(f.json.hsn?.hsn_b2c?.find((h) => h.hsn_sc === '5209')).toMatchObject({
      uqc: 'OTH',
      qty: 2,
      txval: 1000,
    });
    expect(f.ready).toBe(f.total - 4);
  });

  it('advances received with GST (11A) and adjusted by invoices (11B)', async () => {
    const t = await setup();
    // Receipt of ₹10,000 + IGST 1,800 from an inter-state buyer, bill "ADV-1".
    t.put('voucher', {
      voucherTypeId: t.vt('Receipt'),
      number: '1',
      date: '2026-04-05',
      mode: 'double-entry',
      ledgerEntries: [
        { id: newId(), ledgerId: t.L.bank, amount: 11800 },
        {
          id: newId(),
          ledgerId: t.P.regInter,
          amount: -10000,
          billAllocations: [{ type: 'advance', name: 'ADV-1', amount: -10000 }],
        },
        { id: newId(), ledgerId: t.L.outI, amount: -1800 },
      ],
      inventoryEntries: [],
    });
    // A May invoice adjusts ₹5,900 of it (5,000 + 18% tax).
    t.invoice('Sales', 'INV/20', t.P.regInter, [{ item: t.I.shirt, qty: 5, rate: 1000 }], [[t.L.outI, 600]], {
      date: '2026-05-12',
      ledgerEntries: [],
    });
    const may = [...books(t).vouchers].find((v) => v.data.number === 'INV/20')!;
    t.store.put({
      ...may,
      data: {
        ...may.data,
        ledgerEntries: [
          {
            id: newId(),
            ledgerId: t.P.regInter,
            amount: 5600,
            billAllocations: [{ type: 'agst', name: 'ADV-1', amount: 5900 }],
          },
          { id: newId(), ledgerId: t.L.sales, amount: -5000 },
          { id: newId(), ledgerId: t.L.outI, amount: -600 },
        ],
      },
    });
    const apr = gstr1Filing(books(t), FROM, TO);
    expect(apr.json.at).toEqual([
      { pos: '29', sply_ty: 'INTER', itms: [{ rt: 18, ad_amt: 10000, iamt: 1800, csamt: 0 }] },
    ]);
    const mayF = gstr1Filing(books(t), '2026-05-01', '2026-05-31');
    expect(mayF.json.txpd).toEqual([
      { pos: '29', sply_ty: 'INTER', itms: [{ rt: 18, ad_amt: 5000, iamt: 900, csamt: 0 }] },
    ]);
  });
});

describe('GSTR-3B JSON', () => {
  it('equals the GSTR-3B report: 3.1, 3.2, 4, 5', async () => {
    const t = await setup();
    const b = books(t);
    const f = gstr3bFiling(b, FROM, TO);
    const r = gstr3b(b, FROM, TO);
    const j = f.json;
    expect(j.gstin).toBe(COMPANY_GSTIN);
    expect(j.ret_period).toBe('042026');
    // 3.1(a): 10000 + 15000 + 150000 + 20000 + 30000 − 1000 − 2000.
    expect(j.sup_details.osup_det).toEqual({ txval: 222000, iamt: 21500, camt: 2220, samt: 2220, csamt: 0 });
    expect(j.sup_details.osup_zero).toEqual({ txval: 10000, iamt: 1200, csamt: 0 });
    expect(j.sup_details.osup_nil_exmp).toEqual({ txval: 2000 });
    expect(j.sup_details.isup_rev).toEqual({ txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 });
    expect(j.sup_details.osup_nongst).toEqual({ txval: 0 });
    expect(j.inter_sup.unreg_details).toEqual([{ pos: '29', txval: 170000, iamt: 20400 }]);
    expect(j.inter_sup.comp_details).toEqual([]);
    expect(j.itc_elg.itc_avl).toEqual([
      { ty: 'IMPG', iamt: 0, camt: 0, samt: 0, csamt: 0 },
      { ty: 'IMPS', iamt: 0, camt: 0, samt: 0, csamt: 0 },
      { ty: 'ISRC', iamt: 0, camt: 0, samt: 0, csamt: 0 },
      { ty: 'ISD', iamt: 0, camt: 0, samt: 0, csamt: 0 },
      { ty: 'OTH', iamt: 1200, camt: 600, samt: 600, csamt: 0 },
    ]);
    expect(j.itc_elg.itc_net).toEqual({ iamt: r.itc.igst, camt: r.itc.cgst, samt: r.itc.sgst, csamt: 0 });
    expect(j.inward_sup.isup_details).toEqual([
      { ty: 'GST', inter: 0, intra: 0 },
      { ty: 'NONGST', inter: 0, intra: 0 },
    ]);
    const a = r.rows.find((x) => x.id === '3.1a')!;
    expect(j.sup_details.osup_det.txval).toBe(a.taxable);
    const problems: string[] = [];
    walk(j, 'gstr3b', problems);
    expect(problems).toEqual([]);
  });
});

describe('ITC set-off (CGST Act s.49(5), s.49A, Rule 88A) and the GST Stat Payment provider', () => {
  it('IGST credit is used first: IGST, then CGST, then SGST; CGST/SGST credit never cross', () => {
    const { payment, balance, cash } = setOff(
      { igst: 1000, cgst: 500, sgst: 500, cess: 0 },
      { igst: 1700, cgst: 100, sgst: 300, cess: 0 },
    );
    const row = (h: string) => payment.find((p) => p.head === h)!;
    expect(row('igst')).toMatchObject({ byIgst: 1000, byCgst: 0, bySgst: 0, cash: 0 });
    expect(row('cgst')).toMatchObject({ byIgst: 500, byCgst: 0, cash: 0 });
    expect(row('sgst')).toMatchObject({ byIgst: 200, bySgst: 300, cash: 0 });
    expect(balance).toEqual({ igst: 0, cgst: 100, sgst: 0, cess: 0 });
    expect(cash).toBe(0);
  });

  it('set-off journal lines, payment lines, and nothing left after both are passed', async () => {
    const t = await setup();
    const b = books(t);
    // Liability IGST 22,700 / CGST 2,220 / SGST 2,220; ITC IGST 1,200 / CGST 600 / SGST 600.
    const lines = setOffLines(b, FROM, TO);
    const amt = (id: string) => lines.find((l) => l.ledgerId === id)?.amount ?? 0;
    expect(amt(t.L.outI)).toBe(1200);
    expect(amt(t.L.outC)).toBe(600);
    expect(amt(t.L.outS)).toBe(600);
    expect(amt(t.L.inI)).toBe(-1200);
    expect(amt(t.L.inC)).toBe(-600);
    expect(amt(t.L.inS)).toBe(-600);
    expect(lines.reduce((s, l) => s + l.amount, 0)).toBe(0);
    const ctx = { books: b, companyId: t.companyId, date: '2026-05-20', from: FROM, to: TO };
    expect(GST_STAT_PROVIDER.adjustmentLines!({ ...ctx, adjustment: 'set-off' })).toEqual(lines);
    const pay = GST_STAT_PROVIDER.pendingPayment!({ ...ctx, option: 'tax' });
    expect(pay.map((l) => [l.ledgerId, l.amount])).toEqual([
      [t.L.outI, 21500],
      [t.L.outC, 1620],
      [t.L.outS, 1620],
    ]);
    // Pass the set-off journal and the payment → nothing pending for the period.
    const entries = (ls: { ledgerId: string; amount: number }[]): LedgerEntry[] =>
      ls.map((l) => ({ id: newId(), ledgerId: l.ledgerId, amount: l.amount }));
    t.put('voucher', {
      voucherTypeId: t.vt('Journal'),
      number: '1',
      date: '2026-05-19',
      mode: 'double-entry',
      ledgerEntries: entries(lines),
      inventoryEntries: [],
      stat: { taxType: 'GST', kind: 'adjustment', adjustment: 'set-off', from: FROM, to: TO },
    });
    const total = pay.reduce((s, l) => s + l.amount, 0);
    const payId = t.put('voucher', {
      voucherTypeId: t.vt('Payment'),
      number: '1',
      date: '2026-05-20',
      mode: 'single-entry',
      partyLedgerId: t.L.bank,
      ledgerEntries: [...entries(pay), { id: newId(), ledgerId: t.L.bank, amount: -total }],
      inventoryEntries: [],
      stat: {
        taxType: 'GST',
        kind: 'payment',
        option: 'tax',
        from: FROM,
        to: TO,
        challan: { cpin: '26042700012345', challanDate: '2026-05-20' },
      },
    });
    const b2 = books(t);
    const ctx2 = { ...ctx, books: b2 };
    expect(GST_STAT_PROVIDER.adjustmentLines!({ ...ctx2, adjustment: 'set-off' })).toEqual([]);
    expect(GST_STAT_PROVIDER.pendingPayment!({ ...ctx2, option: 'tax' })).toEqual([]);
    // Altering that payment: its own lines do not count as paid.
    expect(GST_STAT_PROVIDER.pendingPayment!({ ...ctx2, option: 'tax', voucherId: payId })).toHaveLength(3);
    // Output ledgers are cleared by set-off + payment.
    for (const id of [t.L.outI, t.L.outC, t.L.outS]) expect(b2.ledgerBalance(id, '2026-05-31')).toBe(0);
    const rows = challanRows(b2, '2026-05-01', '2026-05-31');
    // CPIN only (generated before paying): not reconciled yet; the bank's CIN with the date reconciles it.
    expect(rows).toMatchObject([{ voucherId: payId, taxType: 'GST', amount: total, reconciled: false }]);
    const pv = t.store.get<'voucher'>(payId)!;
    const stat = pv.data.stat!;
    t.store.put({
      ...pv,
      data: { ...pv.data, stat: { ...stat, challan: { ...stat.challan, cin: 'HDFC26042700012345' } } },
    });
    expect(challanRows(books(t), '2026-05-01', '2026-05-31')[0]!.reconciled).toBe(true);
  });

  it('interest booked by a stat adjustment is payable and reported in 3B 5.1', async () => {
    const t = await setup();
    const ctx = { books: books(t), companyId: t.companyId, date: '2026-05-25', from: FROM, to: TO };
    const lines = GST_STAT_PROVIDER.adjustmentLines!({ ...ctx, adjustment: 'interest' });
    expect(lines.map((l) => l.ledgerId)).toEqual([t.L.interest, t.L.outI, t.L.outC, t.L.outS]);
    t.put('voucher', {
      voucherTypeId: t.vt('Journal'),
      number: '2',
      date: '2026-05-25',
      mode: 'double-entry',
      ledgerEntries: [
        { id: newId(), ledgerId: t.L.interest, amount: 300 },
        { id: newId(), ledgerId: t.L.outC, amount: -150 },
        { id: newId(), ledgerId: t.L.outS, amount: -150 },
      ],
      inventoryEntries: [],
      stat: { taxType: 'GST', kind: 'adjustment', adjustment: 'interest', from: FROM, to: TO },
    });
    const b = books(t);
    expect(
      GST_STAT_PROVIDER.pendingPayment!({ ...ctx, books: b, option: 'interest' }).map((l) => l.amount),
    ).toEqual([150, 150]);
    expect(gstr3bFiling(b, FROM, TO).json.intr_ltfee.intr_details).toEqual({
      iamt: 0,
      camt: 150,
      samt: 150,
      csamt: 0,
    });
  });
});

describe('return status', () => {
  it('Filed with ARN + date; saving a voucher of a filed period warns', async () => {
    const t = await setup();
    const company = t.store.get<'company'>(t.companyId)!;
    const filed = withFiling(company.data, 'GSTR-1', '042026', {
      arn: 'AA2704260123456',
      filedOn: '2026-05-11',
    });
    expect(filingOf(filed, 'GSTR-1', '042026')).toMatchObject({
      arn: 'AA2704260123456',
      filedOn: '2026-05-11',
    });
    expect(filingOf(filed, 'GSTR-3B', '042026')).toBeUndefined();
    t.store.put({ ...company, data: filed });
    const b = books(t);
    const sale = b.voucherById.get(t.V.inv1)!.data;
    expect(filedWarnings(b, sale)[0]).toMatch(
      /GSTR-1 for Apr-2026 is filed \(ARN AA2704260123456, 11-May-26\)/,
    );
    // Moving it to May still warns (the old date is in the filed period); a purchase does not touch GSTR-1.
    expect(filedWarnings(b, { ...sale, date: '2026-05-02' }, sale)).toHaveLength(1);
    expect(filedWarnings(b, b.voucherById.get(t.V.pur1)!.data)).toEqual([]);
    const cleared = withFiling(filed, 'GSTR-1', '042026', null);
    expect(cleared.gstFilings).toBeUndefined();
    // Quarterly GSTR-1 covers each month of the quarter.
    const q = withFiling(company.data, 'GSTR-1', '062026', {
      arn: 'AA2706260123456',
      filedOn: '2026-07-13',
      from: '2026-04-01',
      to: '2026-06-30',
    });
    expect(filingOf(q, 'GSTR-1', '052026')?.arn).toBe('AA2706260123456');
  });
});
