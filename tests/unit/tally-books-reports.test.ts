import { describe, expect, it } from 'vitest';
import { defaultCompany, seedCompany } from '@/lib/tally/defaults';
import { getBooks } from '@/lib/tally/engine/books';
import { newId } from '@/lib/tally/ids';
import { createLargeDataset, createSampleCompany } from '@/lib/tally/sample';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type { InventoryEntry, Ledger, TallyRecord, Voucher } from '@/lib/tally/types';
import {
  cashBankSummary,
  clearingLines,
  dayBookLine,
  isUnbalanced,
  listOfAccounts,
  negativeLedgers,
  negativeStock,
  outstandingRows,
  registerMonths,
  shiftPeriod,
  voucherDetailLines,
  voucherStatistics,
} from '@/components/tally/screens/reports-books/logic';
import { leafScreens, MORE_MENUS } from '@/components/tally/screens/reports-books/menuTree';

async function setup() {
  const store = new TallyStore();
  await store.open('test-books', { db: memoryDb() });
  const company = defaultCompany({ name: 'Books Test', fyStart: '2026-04-01', state: 'Maharashtra' });
  company.features = { ...company.features, inventory: true, integrateInventory: true, billWise: true };
  const records = seedCompany(company);
  store.putMany(records);
  const companyId = records[0]!.id;
  const b0 = getBooks(store, companyId);
  const gid = (name: string) => b0.groupByName(name)!.id;
  const vt = (name: string) => [...b0.voucherTypes.values()].find((v) => v.data.name === name)!.id;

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
    store.put({
      id,
      companyId,
      kind: 'voucher',
      deleted: false,
      updatedAt: '',
      data: {
        voucherTypeId: vt(type),
        number: String(++n),
        date,
        mode: 'double-entry',
        ledgerEntries: entries.map(([ledgerId, amount]) => ({ id: newId(), ledgerId, amount })),
        inventoryEntries: [],
        ...extra,
      },
    });
    return id;
  };
  const unit = () => {
    const id = newId();
    store.put({
      id,
      companyId,
      kind: 'unit',
      deleted: false,
      updatedAt: '',
      data: { type: 'simple', symbol: 'Pcs', decimals: 0 },
    });
    return id;
  };
  const item = (name: string, unitId: string, openingQty = 0) => {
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
        unitId,
        gstApplicable: false,
        costingMethod: 'avg',
        marketValuation: 'avg-price',
        openingQty,
        openingRate: 100,
        openingValue: openingQty * 100,
      },
    });
    return id;
  };
  const books = () => getBooks(store, companyId);
  return { store, companyId, ledger, voucher, unit, item, books, vt, gid };
}

describe('books reports — day book lines', () => {
  it('shows the party on the side it is posted, and the voucher total', async () => {
    const t = await setup();
    const debtor = t.ledger('Shree Traders', 'Sundry Debtors');
    const creditor = t.ledger('Akshaya Mills', 'Sundry Creditors');
    const sales = t.ledger('Sales', 'Sales Accounts');
    const purchase = t.ledger('Purchase', 'Purchase Accounts');
    const cgst = t.ledger('CGST', 'Duties & Taxes');
    const cash = t.books().ledgerByName('Cash')?.id ?? t.ledger('Cash', 'Cash-in-Hand');
    const rent = t.ledger('Rent', 'Indirect Expenses');

    const s = t.voucher(
      'Sales',
      '2026-04-05',
      [
        [debtor, 1180],
        [sales, -1000],
        [cgst, -180],
      ],
      { partyLedgerId: debtor, mode: 'item-invoice' },
    );
    const p = t.voucher(
      'Purchase',
      '2026-04-06',
      [
        [purchase, 500],
        [creditor, -500],
      ],
      { partyLedgerId: creditor },
    );
    // Single-entry payment: the "Account" is cash, Particulars is the expense.
    const pay = t.voucher(
      'Payment',
      '2026-04-07',
      [
        [rent, 300],
        [cash, -300],
      ],
      { partyLedgerId: cash, mode: 'single-entry' },
    );
    const books = t.books();

    const ls = dayBookLine(books, books.voucherById.get(s)!);
    expect(ls.particulars).toBe('Shree Traders');
    expect(ls.debit).toBe(1180);
    expect(ls.credit).toBe(0);
    expect(ls.typeName).toBe('Sales');

    const lp = dayBookLine(books, books.voucherById.get(p)!);
    expect(lp.particulars).toBe('Akshaya Mills');
    expect(lp.credit).toBe(500);
    expect(lp.debit).toBe(0);

    const lpay = dayBookLine(books, books.voucherById.get(pay)!);
    expect(lpay.particulars).toBe('Rent');
    expect(lpay.debit).toBe(300);

    // Detailed lines skip the Particulars line.
    const det = voucherDetailLines(books, books.voucherById.get(s)!, { skipEntryId: ls.particularsEntryId });
    expect(det.map((d) => d.name)).toEqual(['Sales', 'CGST']);
    expect(det[0]!.text).toBe('1,000.00 Cr');
  });

  it('cancelled vouchers have no amounts; inventory-only vouchers show quantities', async () => {
    const t = await setup();
    const debtor = t.ledger('Party', 'Sundry Debtors');
    const sales = t.ledger('Sales', 'Sales Accounts');
    const c = t.voucher(
      'Sales',
      '2026-04-05',
      [
        [debtor, 100],
        [sales, -100],
      ],
      { partyLedgerId: debtor, isCancelled: true },
    );
    const u = t.unit();
    const shirt = t.item('Shirt', u, 10);
    const inv: InventoryEntry = {
      id: newId(),
      stockItemId: shirt,
      godownId: null,
      qty: 100,
      rate: 0,
      amount: 0,
      inward: true,
    };
    const sj = t.voucher('Stock Journal', '2026-04-06', [], { mode: 'inventory', inventoryEntries: [inv] });
    const po: InventoryEntry = {
      id: newId(),
      stockItemId: shirt,
      godownId: null,
      qty: 5,
      rate: 200,
      amount: 1000,
      inward: true,
    };
    const order = t.voucher('Purchase Order', '2026-04-07', [], {
      mode: 'inventory',
      inventoryEntries: [po],
      partyLedgerId: debtor,
    });
    const books = t.books();

    const lc = dayBookLine(books, books.voucherById.get(c)!);
    expect(lc.cancelled).toBe(true);
    expect(lc.debit + lc.credit).toBe(0);

    const lsj = dayBookLine(books, books.voucherById.get(sj)!);
    expect(lsj.inQty).toBe('100 Pcs');
    expect(lsj.debit).toBe(0);

    const lo = dayBookLine(books, books.voucherById.get(order)!);
    expect(lo.credit).toBe(1000);
    expect(lo.particulars).toBe('Party');
  });
});

describe('books reports — registers', () => {
  it('month-wise totals with running closing balance', async () => {
    const t = await setup();
    const debtor = t.ledger('Party', 'Sundry Debtors');
    const sales = t.ledger('Sales', 'Sales Accounts');
    t.voucher(
      'Sales',
      '2026-04-05',
      [
        [debtor, 1000],
        [sales, -1000],
      ],
      { partyLedgerId: debtor },
    );
    t.voucher(
      'Sales',
      '2026-04-25',
      [
        [debtor, 500],
        [sales, -500],
      ],
      { partyLedgerId: debtor },
    );
    t.voucher(
      'Sales',
      '2026-06-01',
      [
        [debtor, 250],
        [sales, -250],
      ],
      { partyLedgerId: debtor },
    );
    t.voucher('Journal', '2026-04-10', [
      [debtor, 99],
      [sales, -99],
    ]);
    const books = t.books();
    const r = registerMonths(books, { base: 'Sales' }, '2026-04-01', '2027-03-31');
    expect(r.months).toHaveLength(12);
    // Sales Register totals the sales side: Credit, closing in Cr.
    expect(r.months[0]!.credit).toBe(1500);
    expect(r.months[0]!.debit).toBe(0);
    expect(r.months[0]!.count).toBe(2);
    expect(r.months[1]!.closing).toBe(-1500);
    expect(r.months[2]!.credit).toBe(250);
    expect(r.months[2]!.closing).toBe(-1750);
    expect(r.credit).toBe(1750);
    expect(r.count).toBe(3);
    // By voucher type id too.
    const byType = registerMonths(books, { voucherTypeId: t.vt('Journal') }, '2026-04-01', '2027-03-31');
    expect(byType.count).toBe(1);
  });

  it('voucher statistics count vouchers per type in the period', async () => {
    const t = await setup();
    const a = t.ledger('A', 'Sundry Debtors');
    const b = t.ledger('B', 'Sales Accounts');
    t.voucher('Sales', '2026-04-05', [
      [a, 1],
      [b, -1],
    ]);
    t.voucher(
      'Sales',
      '2026-04-06',
      [
        [a, 1],
        [b, -1],
      ],
      { isCancelled: true },
    );
    t.voucher('Sales', '2025-04-06', [
      [a, 1],
      [b, -1],
    ]);
    const stats = voucherStatistics(t.books(), '2026-04-01', '2027-03-31');
    const sales = stats.find((s) => s.name === 'Sales')!;
    expect(sales.count).toBe(2);
    expect(sales.cancelled).toBe(1);
  });
});

describe('books reports — balances and exceptions', () => {
  it('cash/bank summary and negative ledgers', async () => {
    const t = await setup();
    const bank = t.ledger('HDFC Bank', 'Bank Accounts', { openingBalance: 1000 });
    const cash = t.books().ledgerByName('Cash')?.id ?? t.ledger('Cash', 'Cash-in-Hand');
    const rent = t.ledger('Rent', 'Indirect Expenses');
    t.voucher('Payment', '2026-04-05', [
      [rent, 400],
      [cash, -400],
    ]);
    t.voucher('Contra', '2026-04-06', [
      [cash, 100],
      [bank, -100],
    ]);
    const books = t.books();
    const groups = cashBankSummary(books, '2026-04-01', '2027-03-31');
    const cashGroup = groups.find((g) => g.name === 'Cash-in-Hand')!;
    expect(cashGroup.closing).toBe(-300);
    const bankGroup = groups.find((g) => g.name === 'Bank Accounts')!;
    expect(bankGroup.opening).toBe(1000);
    expect(bankGroup.closing).toBe(900);
    const neg = negativeLedgers(books, '2027-03-31');
    expect(neg.map((n) => n.name)).toContain('Cash');
    expect(neg.map((n) => n.name)).not.toContain('HDFC Bank');
  });

  it('negative stock and unbalanced vouchers', async () => {
    const t = await setup();
    const u = t.unit();
    const shirt = t.item('Shirt', u, 2);
    const out: InventoryEntry = {
      id: newId(),
      stockItemId: shirt,
      godownId: null,
      qty: 5,
      rate: 0,
      amount: 0,
      inward: false,
    };
    t.voucher('Stock Journal', '2026-04-06', [], { mode: 'inventory', inventoryEntries: [out] });
    const a = t.ledger('A', 'Sundry Debtors');
    const bad = t.voucher('Journal', '2026-04-07', [[a, 10]]);
    const books = t.books();
    const neg = negativeStock(books, '2026-04-30');
    expect(neg).toHaveLength(1);
    expect(neg[0]!.qty).toBe(-3);
    expect(isUnbalanced(books, books.voucherById.get(bad)!)).toBe(true);
  });

  it('outstandings: pending bills for bill-wise parties, balances for the rest', async () => {
    const t = await setup();
    const billParty = t.ledger('Bill Party', 'Sundry Debtors', { billWise: true, creditPeriodDays: 30 });
    const plainParty = t.ledger('Plain Party', 'Sundry Debtors');
    const supplier = t.ledger('Supplier', 'Sundry Creditors');
    const sales = t.ledger('Sales', 'Sales Accounts');
    const bank = t.ledger('Bank', 'Bank Accounts');
    const inv = t.voucher(
      'Sales',
      '2026-04-01',
      [
        [billParty, 1000],
        [sales, -1000],
      ],
      { partyLedgerId: billParty },
    );
    // Attach the bill allocation to the party line.
    const v = t.store.get<'voucher'>(inv)!;
    t.store.put({
      ...v,
      data: {
        ...v.data,
        ledgerEntries: v.data.ledgerEntries.map((e) =>
          e.ledgerId === billParty
            ? { ...e, billAllocations: [{ type: 'new', name: 'INV-1', amount: 1000, creditDays: 10 }] }
            : e,
        ),
      },
    });
    const rcpt = t.voucher('Receipt', '2026-04-20', [
      [bank, 400],
      [billParty, -400],
    ]);
    const r = t.store.get<'voucher'>(rcpt)!;
    t.store.put({
      ...r,
      data: {
        ...r.data,
        ledgerEntries: r.data.ledgerEntries.map((e) =>
          e.ledgerId === billParty
            ? { ...e, billAllocations: [{ type: 'agst', name: 'INV-1', amount: -400 }] }
            : e,
        ),
      },
    });
    t.voucher('Sales', '2026-04-03', [
      [plainParty, 250],
      [sales, -250],
    ]);
    t.voucher('Journal', '2026-04-04', [
      [sales, 70],
      [supplier, -70],
    ]);
    const books = t.books();

    const rec = outstandingRows(books, { kind: 'receivables', asOf: '2026-05-01' });
    const bill = rec.find((x) => x.ref === 'INV-1')!;
    expect(bill.amount).toBe(600);
    expect(bill.dueOn).toBe('2026-04-11');
    expect(bill.overdueDays).toBe(20);
    expect(bill.voucherId).toBe(inv);
    const plain = rec.find((x) => x.partyName === 'Plain Party')!;
    expect(plain.ledgerWise).toBe(true);
    expect(plain.amount).toBe(250);
    expect(rec.some((x) => x.partyName === 'Supplier')).toBe(false);

    const pay = outstandingRows(books, { kind: 'payables', asOf: '2026-05-01' });
    expect(pay).toHaveLength(1);
    expect(pay[0]!.amount).toBe(-70);

    const overdue = outstandingRows(books, { kind: 'receivables', asOf: '2026-04-05', overdueOnly: true });
    expect(overdue).toHaveLength(0);

    const ledgerOnly = outstandingRows(books, { kind: 'ledger', ledgerId: billParty, asOf: '2026-05-01' });
    expect(ledgerOnly.map((x) => x.ref)).toEqual(['INV-1']);

    const cleared = clearingLines(books, '2026-04-01', '2026-04-30');
    expect(cleared).toHaveLength(1);
    expect(cleared[0]!.billName).toBe('INV-1');
    expect(cleared[0]!.amount).toBe(-400);
  });

  it('list of accounts nests ledgers under their groups', async () => {
    const t = await setup();
    t.ledger('HDFC Bank', 'Bank Accounts', { openingBalance: 500 });
    const lines = listOfAccounts(t.books());
    const ca = lines.findIndex((l) => l.name === 'Current Assets');
    const ba = lines.findIndex((l) => l.name === 'Bank Accounts');
    const hd = lines.findIndex((l) => l.name === 'HDFC Bank');
    expect(ca).toBeGreaterThanOrEqual(0);
    expect(ba).toBeGreaterThan(ca);
    expect(hd).toBeGreaterThan(ba);
    expect(lines[hd]!.level).toBe(lines[ba]!.level + 1);
    expect(lines[hd]!.opening).toBe(500);
  });
});

describe('books reports — helpers', () => {
  it('shifts periods by days or whole months', () => {
    expect(shiftPeriod('2026-04-05', '2026-04-05', 1)).toEqual({ from: '2026-04-06', to: '2026-04-06' });
    expect(shiftPeriod('2026-04-01', '2026-04-30', 1)).toEqual({ from: '2026-05-01', to: '2026-05-31' });
    expect(shiftPeriod('2026-04-01', '2027-03-31', -1)).toEqual({ from: '2025-04-01', to: '2026-03-31' });
  });

  it('Display More Reports: every leaf names a report screen and sub-menus exist', () => {
    for (const menu of Object.values(MORE_MENUS)) {
      const hot = new Set<string>();
      for (const n of menu.items) {
        if (n.type === 'header' || n.type === 'gap') continue;
        if (n.path) expect(MORE_MENUS[n.path], n.path).toBeDefined();
        else expect(n.screen, n.label).toBeTruthy();
        if (n.hotkey) {
          expect(hot.has(n.hotkey), `${menu.title}: duplicate hot key ${n.hotkey}`).toBe(false);
          hot.add(n.hotkey);
        }
      }
    }
    const leaves = leafScreens();
    for (const id of [
      'report.trial-balance',
      'report.daybook',
      'report.cash-flow',
      'report.funds-flow',
      'report.cash-bank',
      'report.register',
      'report.statistics',
      'report.gstr1',
      'report.gstr3b',
    ]) {
      expect(leaves).toContain(id);
    }
    expect(leaves.every((s) => s.startsWith('report.'))).toBe(true);
  });
});

describe('books reports — sample data and performance', () => {
  it('works on the sample company', async () => {
    const store = new TallyStore();
    await store.open('test-sample', { db: memoryDb() });
    const records = createSampleCompany({ fyStart: '2026-04-01' });
    store.putMany(records);
    const books = getBooks(store, records[0]!.id);
    const lines = books.vouchers.map((v) => dayBookLine(books, v));
    expect(lines.length).toBeGreaterThan(100);
    for (const l of lines) {
      if (l.cancelled) continue;
      expect(l.particulars, `${l.typeName} ${l.number}`).not.toBe('');
    }
    const reg = registerMonths(books, { base: 'Sales' }, '2026-04-01', '2027-03-31');
    expect(reg.count).toBeGreaterThan(0);
    expect(reg.credit).toBeGreaterThan(0);
    const rec = outstandingRows(books, { kind: 'receivables', asOf: '2027-03-31' });
    expect(rec.every((r) => r.amount > 0)).toBe(true);
  });

  it('day book lines for 20,000 vouchers build quickly', async () => {
    const store = new TallyStore();
    await store.open('test-large', { db: memoryDb() });
    const records = createLargeDataset(20_000, { fyStart: '2026-04-01' });
    store.putMany(records);
    const books = getBooks(store, records[0]!.id);
    const t0 = performance.now();
    const lines = books.vouchers.map((v) => dayBookLine(books, v));
    const reg = registerMonths(books, { base: 'Sales' }, '2026-04-01', '2027-03-31');
    const elapsed = performance.now() - t0;
    expect(lines).toHaveLength(20_000);
    expect(reg.count).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(2000);
  }, 60_000);
});
