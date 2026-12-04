/**
 * adv-accounts: interest, cost centres, budget variance, bills pending and ageing.
 * Every expected number below is worked out by hand in the comment next to it.
 */
import { describe, expect, it } from 'vitest';
import {
  ageingRows,
  ageingTotals,
  billsPending,
  bucketLabels,
  bucketOf,
  budgetVariance,
} from '@/components/tally/screens/adv-accounts/logic';
import { defaultCompany, seedCompany } from '@/lib/tally/defaults';
import { getBooks } from '@/lib/tally/engine/books';
import {
  categorySummary,
  centreBalance,
  centreLedgerBreakup,
  centreVouchers,
  ledgersCentreBreakup,
} from '@/lib/tally/engine/costing';
import {
  balanceRanges,
  interestOnRanges,
  interestParamsOf,
  interestSummary,
  ledgerInterest,
  roundInterest,
  type InterestParams,
} from '@/lib/tally/engine/interest';
import { newId } from '@/lib/tally/ids';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type { InventoryEntry, LedgerEntry, Ledger, TallyRecord, Voucher } from '@/lib/tally/types';

async function setup() {
  const store = new TallyStore();
  await store.open('test', { db: memoryDb() });
  const company = defaultCompany({ name: 'Adv Accounts Co', fyStart: '2026-04-01', state: 'Maharashtra' });
  const records = seedCompany(company);
  store.putMany(records);
  const companyId = records[0]!.id;
  const books0 = getBooks(store, companyId);
  const gid = (name: string) => books0.groupByName(name)!.id;
  const vt = (name: string) => [...books0.voucherTypes.values()].find((v) => v.data.name === name)!.id;
  const primaryCategory = [...books0.costCategories.values()][0]!.id;
  const put = <K extends TallyRecord['kind']>(kind: K, data: TallyRecord<K>['data']) => {
    const id = newId();
    store.put({ id, companyId, kind, deleted: false, updatedAt: '', data } as TallyRecord);
    return id;
  };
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
  const voucher = (
    type: string,
    date: string,
    entries: (Partial<LedgerEntry> & { ledgerId: string; amount: number })[],
    extra: Partial<Voucher> = {},
  ) =>
    put('voucher', {
      voucherTypeId: vt(type),
      number: extra.number ?? '1',
      date,
      mode: 'double-entry',
      ledgerEntries: entries.map((e) => ({ id: newId(), ...e })),
      inventoryEntries: [],
      ...extra,
    });
  const centre = (name: string, categoryId: string, parentId: string | null = null) =>
    put('costCentre', { name, categoryId, parentId });
  const item = (name: string) =>
    put('stockItem', {
      name,
      groupId: null,
      categoryId: null,
      unitId: null,
      gstApplicable: false,
      costingMethod: 'avg',
      marketValuation: 'avg-price',
      openingQty: 0,
      openingRate: 0,
      openingValue: 0,
    });
  const books = () => getBooks(store, companyId);
  return { store, companyId, gid, vt, put, ledger, voucher, centre, item, books, primaryCategory };
}

const P = (over: Partial<InterestParams>): InterestParams => ({
  rate: 12,
  per: '365-day-year',
  on: 'all',
  rounding: 'none',
  roundLimit: 1,
  ...over,
});

/* ------------------------------------------------------------------ interest */

describe('interest calculation', () => {
  it('365-day year: 1,00,000 Dr for 30 days at 12 % = 986.30', () => {
    // 100000 × 12 × 30 / (100 × 365) = 986.3013…
    const r = interestOnRanges([{ from: '2026-04-01', to: '2026-04-30', balance: 100000 }], P({}));
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]!.days).toBe(30);
    expect(r.lines[0]!.interest).toBe(986.3);
    expect(r.debit).toBe(986.3);
    expect(r.credit).toBe(0);
  });

  it('leap year: calendar year divides by 366, 365-day year by 365', () => {
    const range = [{ from: '2028-02-01', to: '2028-02-29', balance: 100000 }];
    // 100000 × 10 × 29 / 36600 = 792.3497…
    expect(interestOnRanges(range, P({ rate: 10, per: 'calendar-year' })).debit).toBe(792.35);
    expect(interestOnRanges(range, P({ rate: 10, per: 'calendar-year' })).lines[0]!.divisor).toBe(366);
    // 100000 × 10 × 29 / 36500 = 794.5205…
    expect(interestOnRanges(range, P({ rate: 10, per: '365-day-year' })).debit).toBe(794.52);
  });

  it('calendar year splits a range at 1-Jan (365 then 366 days)', () => {
    const r = interestOnRanges(
      [{ from: '2027-12-20', to: '2028-01-10', balance: 100000 }],
      P({ rate: 10, per: 'calendar-year' }),
    );
    expect(r.lines.map((l) => [l.from, l.to, l.days, l.divisor])).toEqual([
      ['2027-12-20', '2027-12-31', 12, 365],
      ['2028-01-01', '2028-01-10', 10, 366],
    ]);
    // 12 days: 12000000 / 36500 = 328.767… → 328.77; 10 days: 10000000 / 36600 = 273.224… → 273.22
    expect(r.lines.map((l) => l.interest)).toEqual([328.77, 273.22]);
    expect(r.debit).toBe(601.99);
  });

  it('rate per month: 30-day month vs calendar month', () => {
    // 50000 × 1 × 45 / (100 × 30) = 750.00
    expect(
      interestOnRanges(
        [{ from: '2026-04-01', to: '2026-05-15', balance: 50000 }],
        P({ rate: 1, per: '30-day-month' }),
      ).debit,
    ).toBe(750);
    // Feb-2027: 28/28 of 1 % = 500.00; 1–15 Mar: 50000 × 1 × 15 / 3100 = 241.935… → 241.94
    const r = interestOnRanges(
      [{ from: '2027-02-01', to: '2027-03-15', balance: 50000 }],
      P({ rate: 1, per: 'calendar-month' }),
    );
    expect(r.lines.map((l) => [l.days, l.divisor, l.interest])).toEqual([
      [28, 28, 500],
      [15, 31, 241.94],
    ]);
    expect(r.debit).toBe(741.94);
  });

  it('debit balances only / credit balances only / all balances', () => {
    const ranges = [
      { from: '2026-04-01', to: '2026-04-10', balance: 10000 }, // 10000 × 18 × 10 / 36500 = 49.315 → 49.32
      { from: '2026-04-11', to: '2026-04-20', balance: -20000 }, // −20000 × 18 × 10 / 36500 = −98.630 → −98.63
      { from: '2026-04-21', to: '2026-04-30', balance: 5000 }, // 5000 × 18 × 10 / 36500 = 24.657 → 24.66
    ];
    const debitOnly = interestOnRanges(ranges, P({ rate: 18, on: 'debit' }));
    expect(debitOnly.lines.map((l) => l.interest)).toEqual([49.32, 0, 24.66]);
    expect(debitOnly.debit).toBe(73.98);
    expect(debitOnly.credit).toBe(0);
    const creditOnly = interestOnRanges(ranges, P({ rate: 18, on: 'credit' }));
    expect(creditOnly.debit).toBe(0);
    expect(creditOnly.credit).toBe(98.63);
    const all = interestOnRanges(ranges, P({ rate: 18 }));
    expect(all.debit).toBe(73.98);
    expect(all.credit).toBe(98.63);
    expect(all.net).toBe(-24.65);
  });

  it('rounding: normal / upward / downward to a limit', () => {
    expect(roundInterest(986.3, 'normal', 1)).toBe(986);
    expect(roundInterest(986.3, 'upward', 1)).toBe(987);
    expect(roundInterest(986.7, 'downward', 1)).toBe(986);
    expect(roundInterest(-98.63, 'upward', 1)).toBe(-99);
    expect(roundInterest(986.3, 'normal', 5)).toBe(985);
    expect(roundInterest(986.3049, 'none')).toBe(986.3);
    expect(roundInterest(2, 'upward', 1)).toBe(2);
    // Rounding applies per line: 986.30 → 986
    expect(
      interestOnRanges([{ from: '2026-04-01', to: '2026-04-30', balance: 100000 }], P({ rounding: 'normal' }))
        .debit,
    ).toBe(986);
  });

  it('ledger interest from the books: daily closing balance ranges', async () => {
    const t = await setup();
    const party = t.ledger('Party A', 'Sundry Debtors', {
      interestApplicable: true,
      interestRate: 12,
      interestPer: '365-day-year',
    });
    const other = t.ledger('Party B', 'Sundry Debtors');
    const sales = t.ledger('Sales', 'Sales Accounts');
    const bank = t.ledger('Bank', 'Bank Accounts');
    t.voucher('Sales', '2026-04-01', [
      { ledgerId: party, amount: 100000 },
      { ledgerId: sales, amount: -100000 },
    ]);
    t.voucher('Receipt', '2026-04-16', [
      { ledgerId: bank, amount: 40000 },
      { ledgerId: party, amount: -40000 },
    ]);
    t.voucher('Sales', '2026-04-16', [
      { ledgerId: other, amount: 5000 },
      { ledgerId: sales, amount: -5000 },
    ]);
    const books = t.books();
    expect(balanceRanges(books, party, '2026-04-01', '2026-04-30')).toEqual([
      { from: '2026-04-01', to: '2026-04-15', balance: 100000 },
      { from: '2026-04-16', to: '2026-04-30', balance: 60000 },
    ]);
    // 100000 × 12 × 15 / 36500 = 493.150… → 493.15; 60000 × 12 × 15 / 36500 = 295.890… → 295.89
    const r = ledgerInterest(books, party, '2026-04-01', '2026-04-30');
    expect(r.lines.map((l) => l.interest)).toEqual([493.15, 295.89]);
    expect(r.debit).toBe(789.04);
    // Only interest-applicable ledgers are listed.
    const summary = interestSummary(books, '2026-04-01', '2026-04-30');
    expect(summary.map((s) => s.name)).toEqual(['Party A']);
    expect(summary[0]!.closing).toBe(60000);
    expect(summary[0]!.debit).toBe(789.04);
    expect(interestParamsOf(books.ledgers.get(other)!.data)).toEqual({
      rate: 0,
      per: '365-day-year',
      on: 'all',
      rounding: 'none',
      roundLimit: 1,
    });
  });
});

/* -------------------------------------------------------------- cost centres */

async function costCompany() {
  const t = await setup();
  const projects = t.put('costCategory', {
    name: 'Projects',
    allocateRevenue: true,
    allocateNonRevenue: false,
  });
  const factory = t.centre('Factory', t.primaryCategory);
  const cutting = t.centre('Cutting', t.primaryCategory, factory);
  const office = t.centre('Office', t.primaryCategory);
  const projectX = t.centre('Project X', projects);
  const wages = t.ledger('Wages', 'Direct Expenses', { costCentresApplicable: true });
  const rent = t.ledger('Rent', 'Indirect Expenses', { costCentresApplicable: true });
  const machinery = t.ledger('Machinery', 'Fixed Assets', { costCentresApplicable: true });
  const bank = t.ledger('Bank', 'Bank Accounts');
  const cost = (centreId: string, amount: number) => ({ costCentreId: centreId, amount });
  t.voucher('Payment', '2026-04-05', [
    { ledgerId: wages, amount: 10000, costAllocations: [cost(factory, 4000), cost(cutting, 6000)] },
    { ledgerId: bank, amount: -10000 },
  ]);
  t.voucher('Payment', '2026-04-06', [
    { ledgerId: machinery, amount: 20000, costAllocations: [cost(factory, 20000)] },
    { ledgerId: bank, amount: -20000 },
  ]);
  t.voucher('Payment', '2026-04-10', [
    { ledgerId: rent, amount: 5000, costAllocations: [cost(office, 3000), cost(projectX, 2000)] },
    { ledgerId: bank, amount: -5000 },
  ]);
  t.voucher('Journal', '2026-04-20', [
    { ledgerId: rent, amount: 1000, costAllocations: [cost(office, 1000)] },
    { ledgerId: wages, amount: -1000, costAllocations: [cost(cutting, -1000)] },
  ]);
  // Optional: ignored.
  t.voucher(
    'Payment',
    '2026-04-21',
    [
      { ledgerId: rent, amount: 999, costAllocations: [cost(office, 999)] },
      { ledgerId: bank, amount: -999 },
    ],
    { isOptional: true },
  );
  // No allocation: shows as "Not Allocated" in the ledger / group break-ups.
  t.voucher('Payment', '2026-04-25', [
    { ledgerId: rent, amount: 500 },
    { ledgerId: bank, amount: -500 },
  ]);
  return { ...t, factory, cutting, office, projectX, wages, rent, machinery, projects };
}

describe('cost centres', () => {
  it('category summary: categories → centre tree with debit / credit / closing', async () => {
    const t = await costCompany();
    const rows = categorySummary(t.books(), '2026-04-01', '2026-04-30');
    expect(rows.map((r) => [r.name, r.level, r.balance.debit, r.balance.credit, r.balance.closing])).toEqual([
      // Factory + Office: Dr 4000 + 6000 + 20000 + 3000 + 1000 = 34000, Cr 1000
      ['Primary Cost Category', 0, 34000, 1000, 33000],
      // Factory incl. Cutting: Dr 4000 + 6000 + 20000, Cr 1000
      ['Factory', 1, 30000, 1000, 29000],
      ['Cutting', 2, 6000, 1000, 5000],
      ['Office', 1, 4000, 0, 4000],
      ['Projects', 0, 2000, 0, 2000],
      ['Project X', 1, 2000, 0, 2000],
    ]);
  });

  it('opening carries balance-sheet allocations only', async () => {
    const t = await costCompany();
    // From 15-Apr: Machinery 20000 (Fixed Assets) carries; Wages of 5-Apr (revenue) does not.
    expect(centreBalance(t.books(), t.factory, '2026-04-15', '2026-04-30')).toEqual({
      opening: 20000,
      debit: 0,
      credit: 1000,
      closing: 19000,
    });
    expect(centreBalance(t.books(), t.factory, '2026-04-15', '2026-04-30', false)).toEqual({
      opening: 20000,
      debit: 0,
      credit: 0,
      closing: 20000,
    });
  });

  it('cost centre break-up (ledger-wise) and its vouchers', async () => {
    const t = await costCompany();
    const rows = centreLedgerBreakup(t.books(), t.factory, '2026-04-01', '2026-04-30');
    expect(rows.map((r) => [r.name, r.balance.debit, r.balance.credit, r.balance.closing])).toEqual([
      ['Machinery', 20000, 0, 20000],
      ['Wages', 10000, 1000, 9000],
    ]);
    const vouchers = centreVouchers(t.books(), t.factory, t.wages, '2026-04-01', '2026-04-30');
    expect(vouchers.map((p) => [p.date, p.amount])).toEqual([
      ['2026-04-05', 4000],
      ['2026-04-05', 6000],
      ['2026-04-20', -1000],
    ]);
  });

  it('ledger and group break-up (centre-wise) with Not Allocated', async () => {
    const t = await costCompany();
    const wages = ledgersCentreBreakup(t.books(), [t.wages], '2026-04-01', '2026-04-30');
    expect(wages.map((r) => [r.name, r.balance.debit, r.balance.credit])).toEqual([
      ['Cutting', 6000, 1000],
      ['Factory', 4000, 0],
    ]);
    const books = t.books();
    const indirect = ledgersCentreBreakup(
      books,
      books.ledgersUnder(t.gid('Indirect Expenses')),
      '2026-04-01',
      '2026-04-30',
    );
    // Rent: Dr 5000 + 1000 + 500 = 6500; Office 4000, Project X 2000, 500 not allocated.
    expect(indirect.map((r) => [r.id === null ? null : r.name, r.balance.closing])).toEqual([
      ['Office', 4000],
      ['Project X', 2000],
      [null, 500],
    ]);
  });
});

/* ------------------------------------------------------------------- budgets */

describe('budget variance', () => {
  it('on nett transactions and on closing balance, Dr and Cr budgets', async () => {
    const t = await costCompany();
    const sales = t.ledger('Sales', 'Sales Accounts');
    const party = t.ledger('Party A', 'Sundry Debtors');
    t.voucher('Sales', '2026-04-12', [
      { ledgerId: party, amount: 80000 },
      { ledgerId: sales, amount: -80000 },
    ]);
    const rows = budgetVariance(
      t.books(),
      {
        name: 'FY Budget',
        parentId: null,
        from: '2026-04-01',
        to: '2027-03-31',
        lines: [
          { kind: 'group', refId: t.gid('Indirect Expenses'), type: 'on-nett', amount: 5000 },
          { kind: 'ledger', refId: t.wages, type: 'on-closing', amount: 12000 },
          { kind: 'ledger', refId: sales, type: 'on-nett', amount: -100000 },
        ],
      },
      '2026-04-01',
      '2026-04-30',
    );
    expect(rows.map((r) => [r.name, r.budget, r.actual, r.variance, r.variancePct])).toEqual([
      // Rent 5000 + 1000 + 500 = 6500 Dr; 1500 over = 30 %
      ['Indirect Expenses', 5000, 6500, 1500, 30],
      // Wages 10000 − 1000 = 9000 Dr; 3000 under = −25 %
      ['Wages', 12000, 9000, -3000, -25],
      // Sales 80000 Cr vs 1,00,000 Cr: 20000 Dr short = −20 %
      ['Sales', -100000, -80000, 20000, -20],
    ]);
  });
});

/* ------------------------------------------------------------- bills pending */

describe('bills pending', () => {
  async function notes() {
    const t = await setup();
    const a = t.ledger('Party A', 'Sundry Debtors');
    const b = t.ledger('Party B', 'Sundry Debtors');
    const c = t.ledger('Supplier C', 'Sundry Creditors');
    const shirt = t.item('Shirt');
    const trouser = t.item('Trouser');
    const jacket = t.item('Jacket');
    const fabric = t.item('Fabric');
    const inv = (
      stockItemId: string,
      qty: number,
      rate: number,
      inward: boolean,
      extra: Partial<InventoryEntry> = {},
    ): InventoryEntry => ({
      id: newId(),
      stockItemId,
      godownId: null,
      qty,
      rate,
      amount: qty * rate,
      inward,
      ...extra,
    });
    const note = (
      type: string,
      number: string,
      date: string,
      party: string,
      lines: InventoryEntry[],
      extra: Partial<Voucher> = {},
    ) =>
      t.voucher(type, date, [], {
        number,
        partyLedgerId: party,
        mode: 'inventory',
        inventoryEntries: lines,
        ...extra,
      });
    const invoice = (
      type: string,
      number: string,
      date: string,
      party: string,
      lines: InventoryEntry[],
      extra: Partial<Voucher> = {},
    ) =>
      t.voucher(type, date, [], {
        number,
        partyLedgerId: party,
        mode: 'item-invoice',
        inventoryEntries: lines,
        ...extra,
      });
    note('Delivery Note', 'DN-1', '2026-04-02', a, [inv(shirt, 10, 500, false)]);
    note('Delivery Note', 'DN-2', '2026-04-03', b, [inv(trouser, 5, 800, false, { trackingNo: 'DN-2' })]);
    note('Delivery Note', 'DN-3', '2026-04-03', b, [inv(trouser, 7, 800, false)], { isCancelled: true });
    invoice('Sales', 'S-1', '2026-04-05', a, [inv(shirt, 6, 500, false, { trackingNo: 'DN-1' })]);
    invoice('Sales', 'S-2', '2026-04-06', b, [inv(trouser, 5, 800, false)], {
      dispatch: { deliveryNoteNos: 'DN-2' },
    });
    invoice('Sales', 'S-3', '2026-04-08', b, [inv(jacket, 3, 1000, false, { trackingNo: 'T-9' })]);
    invoice('Sales', 'S-4', '2026-04-09', a, [inv(jacket, 2, 1000, false)]);
    note('Receipt Note', 'RN-1', '2026-04-04', c, [inv(fabric, 100, 50, true)]);
    invoice('Purchase', 'P-1', '2026-04-10', c, [inv(fabric, 60, 50, true, { trackingNo: 'RN-1' })]);
    return t;
  }

  it('sales: notes not invoiced and invoices not delivered, party-wise', async () => {
    const t = await notes();
    const parties = billsPending(t.books(), 'sales', '2026-04-30');
    expect(parties.map((p) => [p.name, p.value])).toEqual([
      ['Party A', 2000], // DN-1 Shirt 10 − 6 invoiced = 4 × 500
      ['Party B', 3000], // S-3 Jacket 3 × 1000 not delivered (DN-2 fully billed via Delivery Note No(s))
    ]);
    const a = parties[0]!.lines[0]!;
    expect([a.status, a.trackingNo, a.noteQty, a.billedQty, a.pendingQty, a.rate, a.voucherNo]).toEqual([
      'to-bill',
      'DN-1',
      10,
      6,
      4,
      500,
      'DN-1',
    ]);
    const b = parties[1]!.lines[0]!;
    expect([b.status, b.trackingNo, b.pendingQty, b.voucherNo]).toEqual(['to-deliver', 'T-9', 3, 'S-3']);
  });

  it('as on an earlier date only counts vouchers up to it', async () => {
    const t = await notes();
    const parties = billsPending(t.books(), 'sales', '2026-04-04');
    expect(parties.map((p) => [p.name, p.value, p.lines.map((l) => [l.status, l.pendingQty])])).toEqual([
      ['Party A', 5000, [['to-bill', 10]]],
      ['Party B', 4000, [['to-bill', 5]]],
    ]);
  });

  it('purchase: receipt notes vs purchase invoices', async () => {
    const t = await notes();
    const parties = billsPending(t.books(), 'purchase', '2026-04-30');
    expect(parties.map((p) => [p.name, p.value, p.lines[0]!.pendingQty])).toEqual([['Supplier C', 2000, 40]]);
  });
});

/* -------------------------------------------------------------------- ageing */

describe('ageing analysis', () => {
  it('buckets and labels', () => {
    expect(bucketLabels([30, 60, 90, 180])).toEqual([
      '0-30 days',
      '30-60 days',
      '60-90 days',
      '90-180 days',
      '> 180 days',
    ]);
    expect(bucketLabels([15, 45])).toEqual(['0-15 days', '15-45 days', '> 45 days']);
    expect([
      bucketOf(-5, [15, 45]),
      bucketOf(15, [15, 45]),
      bucketOf(16, [15, 45]),
      bucketOf(45, [15, 45]),
      bucketOf(46, [15, 45]),
    ]).toEqual([0, 0, 1, 1, 2]);
  });

  async function billsCompany() {
    const t = await setup();
    const a = t.ledger('Party A', 'Sundry Debtors', { billWise: true, creditPeriodDays: 30 });
    const b = t.ledger('Party B', 'Sundry Creditors', { billWise: true });
    const sales = t.ledger('Sales', 'Sales Accounts');
    const purchase = t.ledger('Purchase', 'Purchase Accounts');
    const bank = t.ledger('Bank', 'Bank Accounts');
    const sale = (date: string, name: string, amount: number, creditDays?: number) =>
      t.voucher('Sales', date, [
        {
          ledgerId: a,
          amount,
          billAllocations: [{ type: 'new', name, amount, ...(creditDays ? { creditDays } : {}) }],
        },
        { ledgerId: sales, amount: -amount },
      ]);
    sale('2026-04-01', 'A1', 10000, 30);
    sale('2026-06-15', 'A2', 5000, 30);
    sale('2026-07-20', 'A3', 2000);
    t.voucher('Receipt', '2026-07-25', [
      { ledgerId: bank, amount: 4000 },
      { ledgerId: a, amount: -4000, billAllocations: [{ type: 'agst', name: 'A1', amount: -4000 }] },
    ]);
    t.voucher('Purchase', '2026-04-10', [
      { ledgerId: purchase, amount: 8000 },
      { ledgerId: b, amount: -8000, billAllocations: [{ type: 'new', name: 'P1', amount: -8000 }] },
    ]);
    return { ...t, a, b };
  }

  it('receivables by bill date', async () => {
    const t = await billsCompany();
    const parties = ageingRows(t.books(), { kind: 'receivables', asOf: '2026-08-01' });
    expect(parties.map((p) => p.name)).toEqual(['Party A']);
    // A1 6000 pending, 122 days (1-Apr → 1-Aug); A2 5000, 47 days; A3 2000, 12 days.
    expect(parties[0]!.bills.map((x) => [x.name, x.amount, x.age, x.bucket])).toEqual([
      ['A1', 6000, 122, 3],
      ['A2', 5000, 47, 1],
      ['A3', 2000, 12, 0],
    ]);
    expect(parties[0]!.buckets).toEqual([2000, 5000, 0, 6000, 0]);
    expect(ageingTotals(parties, 5)).toEqual({ buckets: [2000, 5000, 0, 6000, 0], total: 13000 });
  });

  it('receivables by due date (credit days, else the ledger credit period)', async () => {
    const t = await billsCompany();
    const parties = ageingRows(t.books(), {
      kind: 'receivables',
      asOf: '2026-08-01',
      config: { basis: 'due-date', bounds: [30, 60, 90, 180] },
    });
    // A1 due 1-May → 92 days; A2 due 15-Jul → 17; A3 due 19-Aug (ledger 30 days) → −18 → first bucket.
    expect(parties[0]!.bills.map((x) => [x.name, x.dueDate, x.age, x.bucket])).toEqual([
      ['A1', '2026-05-01', 92, 3],
      ['A2', '2026-07-15', 17, 0],
      ['A3', '2026-08-19', -18, 0],
    ]);
    expect(parties[0]!.buckets).toEqual([7000, 0, 0, 6000, 0]);
  });

  it('payables show credit bills positive; ledger kind follows the ledger side', async () => {
    const t = await billsCompany();
    const pay = ageingRows(t.books(), { kind: 'payables', asOf: '2026-08-01' });
    // P1 8000 Cr, 10-Apr → 1-Aug = 113 days → 90-180
    expect(pay.map((p) => [p.name, p.total, p.buckets])).toEqual([['Party B', 8000, [0, 0, 0, 8000, 0]]]);
    const ledger = ageingRows(t.books(), {
      kind: 'ledger',
      ledgerId: t.b,
      asOf: '2026-08-01',
      config: { basis: 'bill-date', bounds: [15, 45] },
    });
    expect(ledger[0]!.buckets).toEqual([0, 0, 8000]);
  });
});

/* ------------------------------------------------------------- performance */

describe('adv-accounts reports on 20,000 vouchers', () => {
  it('bills pending, ageing, cost centres and interest stay fast', async () => {
    const { createLargeDataset } = await import('@/lib/tally/sample');
    const store = new TallyStore();
    await store.open('perf-adv', { db: memoryDb() });
    const records = createLargeDataset(20000, { fyStart: '2026-04-01' });
    store.putMany(records);
    const companyId = records[0]!.id;
    const books = getBooks(store, companyId);
    const time = (fn: () => unknown) => {
      const t = performance.now();
      fn();
      return performance.now() - t;
    };
    const from = '2026-04-01';
    const to = '2027-03-31';
    // Typical on a dev laptop: 10–60 ms each. Generous limits for a loaded machine.
    expect(time(() => billsPending(books, 'sales', to))).toBeLessThan(2000);
    expect(time(() => ageingRows(books, { kind: 'receivables', asOf: to }))).toBeLessThan(2000);
    expect(time(() => categorySummary(books, from, to))).toBeLessThan(2000);
    const debtors = books.ledgersUnder(books.groupByName('Sundry Debtors')!.id);
    expect(
      time(() => {
        for (const id of debtors) ledgerInterest(books, id, from, to, P({}));
      }),
    ).toBeLessThan(2000);
    // Memoised: the second call is free.
    expect(time(() => billsPending(books, 'sales', to))).toBeLessThan(5);
    expect(time(() => interestSummary(books, from, to))).toBeLessThan(2000);
  }, 120_000);
});
