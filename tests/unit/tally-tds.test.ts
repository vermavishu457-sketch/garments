/**
 * TDS / TCS engine (lib/tally/engine/tds.ts). Every figure is worked out by hand from the
 * Income-tax Act as in force for FY 2025-26 (Finance Act 2025, Finance (No. 2) Act 2024).
 */
import { describe, expect, it } from 'vitest';
import { defaultCompany, seedCompany } from '@/lib/tally/defaults';
import { getBooks } from '@/lib/tally/engine/books';
import {
  computeTcs,
  computeTds,
  interestMonths,
  isValidPan,
  paymentDueDate,
  pendingStatPayment,
  quarterOf,
  returnDueDate,
  statBook,
  statCertificate,
  statComputation,
  statDoubleEntry,
  statInterest,
  statInvoiceLine,
  statOutstanding,
  statReturn,
  TCS_NATURE_SEEDS,
  TDS_NATURE_SEEDS,
  tcsNoPanRate,
} from '@/lib/tally/engine/tds';
import { newId } from '@/lib/tally/ids';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type { Ledger, TallyRecord, Voucher } from '@/lib/tally/types';

const tdsSeed = (section: string, name?: string) =>
  TDS_NATURE_SEEDS.find((n) => n.section === section && (!name || n.name === name))!;
const tcsSeed = (name: string) => TCS_NATURE_SEEDS.find((n) => n.name === name)!;

async function setup() {
  const store = new TallyStore();
  await store.open('test', { db: memoryDb() });
  const company = defaultCompany({ name: 'TDS Test Co', fyStart: '2025-04-01', state: 'Maharashtra' });
  company.features = { ...company.features, tds: true, tcs: true };
  company.tdsDetails = { tan: 'MUMT12345A', deductorType: 'others' };
  const records = seedCompany(company);
  store.putMany(records);
  const companyId = records[0]!.id;
  const nature: Record<string, string> = {};
  for (const n of TDS_NATURE_SEEDS) {
    const id = newId();
    nature[`${n.section}|${n.name}`] = id;
    store.put({ id, companyId, kind: 'tdsNature', deleted: false, updatedAt: '', data: { ...n } });
  }
  const tcsNature: Record<string, string> = {};
  for (const n of TCS_NATURE_SEEDS) {
    const id = newId();
    tcsNature[n.name] = id;
    store.put({ id, companyId, kind: 'tcsNature', deleted: false, updatedAt: '', data: { ...n } });
  }
  const books0 = getBooks(store, companyId);
  const gid = (name: string) => books0.groupByName(name)!.id;
  const vt = (name: string) => [...books0.voucherTypes.values()].find((v) => v.data.name === name)!.id;
  const nid = (section: string, name?: string) => nature[`${section}|${tdsSeed(section, name).name}`]!;

  const ledger = (name: string, group: string, extra: Partial<Ledger> = {}) => {
    const rec: TallyRecord<'ledger'> = {
      id: newId(),
      companyId,
      kind: 'ledger',
      deleted: false,
      updatedAt: '',
      data: {
        name,
        groupId: gid(group),
        openingBalance: 0,
        billWise: false,
        inventoryAffected: false,
        costCentresApplicable: false,
        ...extra,
      },
    };
    store.put(rec);
    return rec.id;
  };
  let n = 0;
  const voucher = (type: string, date: string, entries: [string, number][], extra: Partial<Voucher> = {}) => {
    const id = newId();
    n++;
    store.put({
      id,
      companyId,
      kind: 'voucher',
      deleted: false,
      updatedAt: '',
      data: {
        voucherTypeId: vt(type),
        number: String(n),
        date,
        mode: 'double-entry',
        ledgerEntries: entries.map(([ledgerId, amount]) => ({ id: newId(), ledgerId, amount })),
        inventoryEntries: [],
        createdAt: `2025-01-01T00:00:${String(n).padStart(2, '0')}.000Z`,
        ...extra,
      },
    });
    return id;
  };
  const books = () => getBooks(store, companyId);
  return { store, companyId, ledger, voucher, nid, tcsNature, vt, books };
}

async function contractorSetup(extra: Partial<Ledger> = {}) {
  const s = await setup();
  const c194 = s.nid('194C');
  const work = s.ledger('Job Work Charges', 'Direct Expenses', { tdsApplicable: true, tdsNatureId: c194 });
  const tds = s.ledger('TDS on Contractors', 'Duties & Taxes', { taxType: 'tds', tdsNatureId: c194 });
  const bank = s.ledger('HDFC Bank', 'Bank Accounts');
  const party = s.ledger('Ravi Tailoring Works', 'Sundry Creditors', {
    tdsDeductible: true,
    deducteeType: 'individual',
    tdsNatureId: c194,
    pan: 'ABCPR1234K',
    ...extra,
  });
  /** A bill booked in a Journal: Dr expense, Cr party (net), Cr TDS. */
  const bill = (date: string, amount: number, tdsAmount = 0) =>
    s.voucher('Journal', date, [
      [work, amount],
      [party, -(amount - tdsAmount)],
      ...(tdsAmount ? ([[tds, -tdsAmount]] as [string, number][]) : []),
    ]);
  return { ...s, c194, work, tds, bank, party, bill };
}

describe('tds-tcs: predefined natures (FY 2025-26)', () => {
  it('194C Finance Act 2025 unchanged: 1% individual/HUF, 2% others, single ₹30,000, aggregate ₹1,00,000, 206AA 20%', () => {
    const c = tdsSeed('194C');
    expect([c.rateIndividual, c.rateOther, c.rateNoPan, c.thresholdSingle, c.thresholdAnnual]).toEqual([
      1, 2, 20, 30_000, 1_00_000,
    ]);
  });
  it('194J Finance Act 2025: threshold ₹50,000 (was ₹30,000); professional 10%, technical 2%', () => {
    expect(tdsSeed('194J', 'Fees for Professional Services')).toMatchObject({
      rateOther: 10,
      thresholdAnnual: 50_000,
    });
    expect(tdsSeed('194J', 'Fees for Technical Services')).toMatchObject({
      rateOther: 2,
      thresholdAnnual: 50_000,
    });
  });
  it('194H Finance (No. 2) Act 2024 rate 2% from 1-Oct-2024; Finance Act 2025 threshold ₹20,000', () => {
    expect(tdsSeed('194H')).toMatchObject({ rateIndividual: 2, rateOther: 2, thresholdAnnual: 20_000 });
  });
  it('194-I Finance Act 2025: rent above ₹50,000 for a month or part of a month; 194I(a) 2%, 194I(b) 10%', () => {
    expect(tdsSeed('194I(a)')).toMatchObject({
      rateOther: 2,
      thresholdSingle: 50_000,
      thresholdPerMonth: true,
    });
    expect(tdsSeed('194I(b)')).toMatchObject({
      rateOther: 10,
      thresholdSingle: 50_000,
      thresholdPerMonth: true,
    });
  });
  it('194A Finance Act 2025: non-bank payer threshold ₹10,000 (was ₹5,000) at 10%', () => {
    expect(tdsSeed('194A')).toMatchObject({ rateOther: 10, thresholdAnnual: 10_000 });
  });
  it('194Q: 0.1% on purchases above ₹50 lakh (excess only); 206AA proviso 5% without PAN', () => {
    expect(tdsSeed('194Q')).toMatchObject({
      rateOther: 0.1,
      rateNoPan: 5,
      thresholdAnnual: 50_00_000,
      aggregateExcess: true,
    });
  });
  it('194D Finance (No. 2) Act 2024: 2% non-company from 1-Apr-2025, 10% company; ₹20,000', () => {
    expect(tdsSeed('194D')).toMatchObject({ rateOther: 2, rateCompany: 10, thresholdAnnual: 20_000 });
  });
  it('206C(1H) omitted by the Finance Act 2025 from 1-Apr-2025: seeded inactive', () => {
    expect(tcsSeed('Sale of Goods')).toMatchObject({ section: '206C(1H)', inactive: true });
    expect(TCS_NATURE_SEEDS.filter((n) => !n.inactive).some((n) => n.section === '206C(1H)')).toBe(false);
  });
  it('206C(1) scrap 1%, tendu leaves 5%; 206C(1F) motor vehicle 1% above ₹10 lakh; 206CC twice or 5%, max 20%', () => {
    expect(tcsSeed('Scrap')).toMatchObject({ rate: 1, rateNoPan: 5, threshold: 0 });
    expect(tcsSeed('Tendu Leaves')).toMatchObject({ rate: 5, rateNoPan: 10 });
    expect(tcsSeed('Sale of Motor Vehicle')).toMatchObject({ rate: 1, threshold: 10_00_000 });
    expect([tcsNoPanRate(1), tcsNoPanRate(5), tcsNoPanRate(20)]).toEqual([5, 10, 20]);
  });
  it('PAN format check (5 letters, 4 digits, 1 letter)', () => {
    expect(isValidPan('ABCPR1234K')).toBe(true);
    expect(isValidPan('abcpr1234k')).toBe(true);
    expect(isValidPan('ABCPR1234')).toBe(false);
    expect(isValidPan('')).toBe(false);
  });
});

describe('tds-tcs: 194C single bill vs FY aggregate', () => {
  it('bills below ₹30,000 each: no TDS until the aggregate crosses ₹1,00,000, then TDS on the whole ₹1,08,000 (1% = ₹1,080)', async () => {
    const t = await contractorSetup();
    t.bill('2025-05-01', 20_000);
    t.bill('2025-06-01', 25_000);
    t.bill('2025-07-01', 28_000);
    const calc = computeTds(t.books(), {
      partyId: t.party,
      natureId: t.c194,
      amount: 35_000,
      date: '2025-08-01',
    })!;
    expect(calc.aggregateBefore).toBe(73_000);
    expect(calc.pendingBefore).toBe(73_000);
    expect(calc.rule).toBe('aggregate');
    expect(calc.base).toBe(1_08_000);
    expect(calc.amount).toBe(1_080);
  });

  it('a single bill above ₹30,000 is taxed alone while the aggregate stays within ₹1,00,000 (1% of ₹40,000 = ₹400; company 2% = ₹800)', async () => {
    const t = await contractorSetup();
    const calc = computeTds(t.books(), {
      partyId: t.party,
      natureId: t.c194,
      amount: 40_000,
      date: '2025-05-10',
    })!;
    expect(calc).toMatchObject({ rule: 'single', base: 40_000, amount: 400, rate: 1 });
    const co = t.ledger('Stitch Co Pvt Ltd', 'Sundry Creditors', {
      tdsDeductible: true,
      deducteeType: 'company',
      pan: 'AABCS1234D',
    });
    expect(
      computeTds(t.books(), { partyId: co, natureId: t.c194, amount: 40_000, date: '2025-05-10' })!.amount,
    ).toBe(800);
  });

  it('after a deducted bill, a small bill waits; the bill that crosses ₹1,00,000 takes it along (₹45,000 + ₹20,000 → ₹650)', async () => {
    const t = await contractorSetup();
    t.bill('2025-05-01', 40_000, 400);
    expect(
      computeTds(t.books(), { partyId: t.party, natureId: t.c194, amount: 20_000, date: '2025-06-01' })!
        .amount,
    ).toBe(0);
    t.bill('2025-06-01', 20_000);
    const calc = computeTds(t.books(), {
      partyId: t.party,
      natureId: t.c194,
      amount: 45_000,
      date: '2025-07-01',
    })!;
    expect(calc).toMatchObject({ rule: 'aggregate', base: 65_000, amount: 650 });
  });

  it('a voucher being altered is left out of its own history', async () => {
    const t = await contractorSetup();
    t.bill('2025-05-01', 60_000, 600);
    const v = [...t.books().vouchers][0]!;
    const calc = computeTds(t.books(), {
      partyId: t.party,
      natureId: t.c194,
      amount: 60_000,
      date: '2025-05-01',
      ref: {
        date: v.data.date,
        voucherTypeId: v.data.voucherTypeId,
        number: v.data.number,
        createdAt: v.data.createdAt,
      },
    })!;
    expect(calc).toMatchObject({ aggregateBefore: 0, base: 60_000, amount: 600 });
  });
});

describe('tds-tcs: no PAN and lower deduction certificate', () => {
  it('s.206AA: no PAN → 20% instead of 10% on ₹60,000 professional fees (₹12,000 vs ₹6,000)', async () => {
    const s = await setup();
    const j = s.nid('194J', 'Fees for Professional Services');
    const noPan = s.ledger('CA Without PAN', 'Sundry Creditors', {
      tdsDeductible: true,
      deducteeType: 'individual',
    });
    const withPan = s.ledger('CA With PAN', 'Sundry Creditors', {
      tdsDeductible: true,
      deducteeType: 'individual',
      pan: 'AAAPC1234C',
    });
    expect(
      computeTds(s.books(), { partyId: noPan, natureId: j, amount: 60_000, date: '2025-06-01' }),
    ).toMatchObject({
      rate: 20,
      amount: 12_000,
      rateKind: 'no-pan',
    });
    expect(
      computeTds(s.books(), { partyId: withPan, natureId: j, amount: 60_000, date: '2025-06-01' })!.amount,
    ).toBe(6_000);
  });

  it('s.197 certificate 0.5% up to ₹1,00,000: ₹80,000 → ₹400; next ₹50,000 → ₹20,000 × 0.5% + ₹30,000 × 2% = ₹700; expired → 2%', async () => {
    const t = await contractorSetup({
      deducteeType: 'company',
      pan: 'AABCR1234E',
      tdsLowerCert: {
        certificateNo: 'LDC/1',
        rate: 0.5,
        limit: 1_00_000,
        from: '2025-04-01',
        to: '2025-12-31',
      },
    });
    const first = computeTds(t.books(), {
      partyId: t.party,
      natureId: t.c194,
      amount: 80_000,
      date: '2025-05-01',
    })!;
    expect(first).toMatchObject({ base: 80_000, amount: 400, rateKind: 'lower-cert', rate: 0.5 });
    t.bill('2025-05-01', 80_000, 400);
    const second = computeTds(t.books(), {
      partyId: t.party,
      natureId: t.c194,
      amount: 50_000,
      date: '2025-06-01',
    })!;
    expect(second).toMatchObject({ base: 50_000, amount: 700 });
    const expired = computeTds(t.books(), {
      partyId: t.party,
      natureId: t.c194,
      amount: 50_000,
      date: '2026-01-15',
    })!;
    expect(expired).toMatchObject({ amount: 1_000, rateKind: 'normal' });
  });
});

describe('tds-tcs: TDS on advances and 194Q', () => {
  it('advance ₹50,000 taxed at payment (₹500); the bill it covers is not taxed again; the next ₹70,000 bill → ₹700', async () => {
    const t = await contractorSetup();
    const adv = statDoubleEntry(
      t.books(),
      { date: '2025-05-01', voucherTypeId: t.vt('Payment'), number: '1' },
      t.tds,
      [{ ledgerId: t.party, amount: 50_000 }],
    )!;
    expect(adv.amount).toBe(500);
    t.voucher('Payment', '2025-05-01', [
      [t.party, 50_000],
      [t.tds, -500],
      [t.bank, -49_500],
    ]);
    const covered = computeTds(t.books(), {
      partyId: t.party,
      natureId: t.c194,
      amount: 50_000,
      date: '2025-05-20',
    })!;
    expect(covered).toMatchObject({ advanceAdjusted: 50_000, amount: 0 });
    t.bill('2025-05-20', 50_000);
    const next = computeTds(t.books(), {
      partyId: t.party,
      natureId: t.c194,
      amount: 70_000,
      date: '2025-06-20',
    })!;
    expect(next).toMatchObject({ advanceAdjusted: 0, rule: 'aggregate', base: 70_000, amount: 700 });
  });

  it('194Q: purchases of ₹40 lakh then ₹20 lakh → TDS only on the ₹10 lakh above ₹50 lakh (0.1% = ₹1,000)', async () => {
    const s = await setup();
    const q = s.nid('194Q');
    const party = s.ledger('Fabric Mills', 'Sundry Creditors', {
      tdsDeductible: true,
      deducteeType: 'company',
      pan: 'AABCF1234G',
      tdsNatureId: q,
    });
    const purchase = s.ledger('Purchase of Fabric', 'Purchase Accounts', {
      tdsApplicable: true,
      tdsNatureId: q,
    });
    s.voucher('Purchase', '2025-05-01', [
      [purchase, 40_00_000],
      [party, -40_00_000],
    ]);
    const calc = computeTds(s.books(), {
      partyId: party,
      natureId: q,
      amount: 20_00_000,
      date: '2025-06-01',
    })!;
    expect(calc).toMatchObject({ rule: 'excess', base: 10_00_000, amount: 1_000 });
  });

  it('purchase invoice row: TDS ledger reduces the party amount (statInvoiceLine)', async () => {
    const t = await contractorSetup();
    const line = statInvoiceLine(
      t.books(),
      {
        base: 'Purchase',
        date: '2025-05-05',
        partyId: t.party,
        voucherTypeId: t.vt('Purchase'),
        number: '9',
      },
      t.tds,
      [{ ledgerId: t.work, amount: 45_000 }],
      53_100,
    )!;
    expect(line.amount).toBe(-450);
    expect(line.rate).toBe(1);
  });
});

describe('tds-tcs: TCS on sales', () => {
  it('scrap 1% on the sale value with GST (₹1,18,000 → ₹1,180); no PAN 5% (₹5,900)', async () => {
    const s = await setup();
    const scrap = s.tcsNature['Scrap']!;
    const buyer = s.ledger('Scrap Buyer', 'Sundry Debtors', {
      tcsApplicable: true,
      collecteeType: 'firm',
      pan: 'AAFFS1234H',
    });
    const noPan = s.ledger('Scrap Buyer 2', 'Sundry Debtors', { tcsApplicable: true });
    expect(
      computeTcs(s.books(), { partyId: buyer, natureId: scrap, value: 1_18_000, date: '2025-05-01' })!.amount,
    ).toBe(1_180);
    expect(
      computeTcs(s.books(), { partyId: noPan, natureId: scrap, value: 1_18_000, date: '2025-05-01' })!.amount,
    ).toBe(5_900);
  });

  it('206C(1F): motor vehicle of ₹9 lakh → nil; ₹12 lakh → 1% = ₹12,000', async () => {
    const s = await setup();
    const mv = s.tcsNature['Sale of Motor Vehicle']!;
    const buyer = s.ledger('Car Buyer', 'Sundry Debtors', { tcsApplicable: true, pan: 'ABCPB1234L' });
    expect(
      computeTcs(s.books(), { partyId: buyer, natureId: mv, value: 9_00_000, date: '2025-05-01' })!.amount,
    ).toBe(0);
    expect(
      computeTcs(s.books(), { partyId: buyer, natureId: mv, value: 12_00_000, date: '2025-05-01' })!.amount,
    ).toBe(12_000);
  });
});

describe('tds-tcs: due dates, interest and quarters', () => {
  it('quarters: Q1 Apr–Jun, Q2 Jul–Sep, Q3 Oct–Dec, Q4 Jan–Mar', () => {
    expect(quarterOf('2025-06-30')).toMatchObject({ q: 1, from: '2025-04-01', to: '2025-06-30' });
    expect(quarterOf('2025-07-01')).toMatchObject({ q: 2, from: '2025-07-01', to: '2025-09-30' });
    expect(quarterOf('2025-12-31')).toMatchObject({ q: 3, from: '2025-10-01', to: '2025-12-31' });
    expect(quarterOf('2026-01-15')).toMatchObject({
      q: 4,
      from: '2026-01-01',
      to: '2026-03-31',
      fyStart: '2025-04-01',
    });
  });
  it('Rule 30: TDS due by the 7th of next month, March deductions by 30th April; Rule 37CA TCS 7th; 26Q due 31-May for Q4, 27EQ 15-May', () => {
    expect(paymentDueDate('TDS', '2025-08-01')).toBe('2025-09-07');
    expect(paymentDueDate('TDS', '2025-12-10')).toBe('2026-01-07');
    expect(paymentDueDate('TDS', '2026-03-15')).toBe('2026-04-30');
    expect(paymentDueDate('TCS', '2026-03-15')).toBe('2026-04-07');
    expect(returnDueDate('TDS', '2026-02-01')).toBe('2026-05-31');
    expect(returnDueDate('TDS', '2025-05-01')).toBe('2025-07-31');
    expect(returnDueDate('TCS', '2026-02-01')).toBe('2026-05-15');
  });
  it('s.201(1A): every month or part of a month counts (20-Apr → 10-May = 2 months; ₹10,000 × 1.5% × 2 = ₹300)', () => {
    expect(interestMonths('2025-04-20', '2025-05-10')).toBe(2);
    expect(interestMonths('2025-01-31', '2025-03-01')).toBe(3);
    expect(interestMonths('2025-05-10', '2025-04-20')).toBe(0);
    expect(statInterest(10_000, 1.5, 2)).toBe(300);
  });

  it('s.201(1A)(ii): ₹1,080 deducted 1-Aug, due 7-Sep, paid 10-Oct → 3 months × 1.5% = ₹48.60 → ₹49; FIFO challan allocation', async () => {
    const t = await contractorSetup();
    t.bill('2025-05-01', 20_000);
    t.bill('2025-06-01', 25_000);
    t.bill('2025-07-01', 28_000);
    t.bill('2025-08-01', 35_000, 1_080);
    expect(
      pendingStatPayment(t.books(), 'TDS', { date: '2025-09-01', from: '2025-08-01', to: '2025-08-31' }),
    ).toEqual([expect.objectContaining({ ledgerId: t.tds, amount: 1_080 })]);
    t.voucher(
      'Payment',
      '2025-10-10',
      [
        [t.tds, 1_080],
        [t.bank, -1_080],
      ],
      { tdsChallan: { tax: 'TDS', bsrCode: '0510308', challanNo: '00012', challanDate: '2025-10-10' } },
    );
    const book = statBook(t.books(), 'TDS', '2025-12-31');
    expect(book.deductions).toHaveLength(1);
    expect(book.deductions[0]).toMatchObject({
      base: 1_08_000,
      rate: 1,
      paid: 1_080,
      balance: 0,
      lateMonths: 3,
      interest: 49,
    });
    expect(
      pendingStatPayment(t.books(), 'TDS', { date: '2025-12-31', from: '2025-08-01', to: '2025-08-31' }),
    ).toEqual([]);
    const out = statOutstanding(t.books(), 'TDS', '2025-04-01', '2026-03-31', '2025-12-31');
    expect(out[0]).toMatchObject({ section: '194C', deducted: 1_080, paid: 1_080, payable: 0, interest: 49 });
  });

  it('s.201(1A)(i): TDS deductible on 1-Aug not deducted, deducted later on 15-Sep → 2 months × 1% of ₹1,080 = ₹21.60 → ₹22', async () => {
    const t = await contractorSetup();
    t.bill('2025-05-01', 20_000);
    t.bill('2025-06-01', 25_000);
    t.bill('2025-07-01', 28_000);
    t.bill('2025-08-01', 35_000); // crossed the aggregate, TDS forgotten
    expect(statBook(t.books(), 'TDS', '2025-08-31').shortfalls[0]).toMatchObject({
      amount: 1_080,
      months: 1,
      interest: 11,
    });
    t.voucher('Journal', '2025-09-15', [
      [t.party, 1_080],
      [t.tds, -1_080],
    ]);
    const book = statBook(t.books(), 'TDS', '2025-09-30');
    expect(book.shortfalls).toHaveLength(0);
    expect(book.deductions[0]).toMatchObject({
      deductibleOn: '2025-08-01',
      lateDeductionMonths: 2,
      lateDeductionInterest: 22,
      base: 1_08_000,
    });
  });

  it('Form 26Q groups deductions by quarter with challans and PAN exceptions; Form 16A sums the quarter', async () => {
    const t = await contractorSetup();
    t.bill('2025-08-01', 40_000, 400);
    const noPan = t.ledger('Kumar Embroidery', 'Sundry Creditors', {
      tdsDeductible: true,
      deducteeType: 'individual',
    });
    t.voucher('Journal', '2025-08-05', [
      [t.work, 40_000],
      [noPan, -32_000],
      [t.tds, -8_000],
    ]);
    t.voucher(
      'Payment',
      '2025-09-05',
      [
        [t.tds, 8_400],
        [t.bank, -8_400],
      ],
      { tdsChallan: { tax: 'TDS', bsrCode: '0510308', challanNo: '00077', challanDate: '2025-09-05' } },
    );
    const q1 = statReturn(t.books(), '26Q', '2025-04-01', '2025-06-30', '2025-12-31');
    expect(q1.deductees).toHaveLength(0);
    const q2 = statReturn(t.books(), '26Q', '2025-07-01', '2025-09-30', '2025-12-31');
    expect(
      q2.deductees.map((d) => [d.pan, d.sectionCode, d.amount, d.tax, d.rate, d.remark, d.challanSl]),
    ).toEqual([
      ['ABCPR1234K', '94C', 40_000, 400, 1, '', 1],
      ['PANNOTAVBL', '94C', 40_000, 8_000, 20, 'C', 1],
    ]);
    expect(q2.challans).toEqual([
      expect.objectContaining({
        sl: 1,
        tax: 8_400,
        bsrCode: '0510308',
        challanNo: '00077',
        challanDate: '2025-09-05',
      }),
    ]);
    expect(q2.exceptions.map((e) => e.kind)).toEqual(['pan']);
    expect(q2.totals).toEqual({ amount: 80_000, tax: 8_400, deposited: 8_400 });
    expect(statReturn(t.books(), '27Q', '2025-07-01', '2025-09-30', '2025-12-31').deductees).toHaveLength(0);
    const cert = statCertificate(t.books(), 'TDS', t.party, '2025-07-01', '2025-09-30', '2025-12-31');
    expect(cert).toMatchObject({ totalAmount: 40_000, totalTax: 400, totalDeposited: 400 });
    const comp = statComputation(t.books(), 'TDS', '2025-04-01', '2026-03-31');
    expect(comp.find((r) => r.partyId === noPan)).toMatchObject({
      assessable: 40_000,
      deductible: 8_000,
      deducted: 8_000,
      difference: 0,
    });
  });
});
