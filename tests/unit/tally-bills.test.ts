import { describe, expect, it } from 'vitest';
import { defaultCompany, seedCompany } from '@/lib/tally/defaults';
import { billHistory, dueDateOf, onAccountTotal, pendingBills } from '@/lib/tally/engine/bills';
import { getBooks } from '@/lib/tally/engine/books';
import { newId } from '@/lib/tally/ids';
import { createLargeDataset, createSampleCompany } from '@/lib/tally/sample';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type { BillAllocation, Ledger, TallyRecord, Voucher } from '@/lib/tally/types';

async function setup() {
  const store = new TallyStore();
  await store.open('bills-test', { db: memoryDb() });
  const records = seedCompany(
    defaultCompany({ name: 'Bills Co', fyStart: '2026-04-01', state: 'Maharashtra' }),
  );
  store.putMany(records);
  const companyId = records[0]!.id;
  const books0 = getBooks(store, companyId);
  const gid = (name: string) => books0.groupByName(name)!.id;
  const vt = (name: string) => [...books0.voucherTypes.values()].find((v) => v.data.name === name)!.id;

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
        billWise: true,
        inventoryAffected: false,
        costCentresApplicable: false,
        ...extra,
      },
    };
    store.put(rec);
    return rec.id;
  };
  type Line = [ledgerId: string, amount: number, bills?: BillAllocation[]];
  const voucher = (type: string, date: string, lines: Line[], extra: Partial<Voucher> = {}) => {
    const id = newId();
    store.put({
      id,
      companyId,
      kind: 'voucher',
      deleted: false,
      updatedAt: '',
      data: {
        voucherTypeId: vt(type),
        number: '1',
        date,
        mode: 'double-entry',
        ledgerEntries: lines.map(([ledgerId, amount, billAllocations]) => ({
          id: newId(),
          ledgerId,
          amount,
          billAllocations,
        })),
        inventoryEntries: [],
        ...extra,
      },
    });
    return id;
  };
  return { store, companyId, ledger, voucher };
}

describe('bill-wise engine', () => {
  it('tracks new refs, part payments and settlement', async () => {
    const { store, companyId, ledger, voucher } = await setup();
    const debtor = ledger('Shree Traders', 'Sundry Debtors');
    const sales = ledger('Sales', 'Sales Accounts', { billWise: false });
    const cash = [...getBooks(store, companyId).ledgers.values()].find((l) => l.data.special === 'cash')!.id;

    const inv1 = voucher('Sales', '2026-04-05', [
      [debtor, 50000, [{ type: 'new', name: 'INV-1', amount: 50000, creditDays: 30 }]],
      [sales, -50000],
    ]);
    voucher('Sales', '2026-04-10', [
      [debtor, 20000, [{ type: 'new', name: 'INV-2', amount: 20000 }]],
      [sales, -20000],
    ]);
    // Part payment of INV-1 and full settlement of INV-2, plus 1,000 on account.
    voucher('Receipt', '2026-05-01', [
      [cash, 41000],
      [
        debtor,
        -41000,
        [
          { type: 'agst', name: 'INV-1', amount: -20000 },
          { type: 'agst', name: 'inv-2', amount: -20000 },
          { type: 'on-account', name: '', amount: -1000 },
        ],
      ],
    ]);

    const books = getBooks(store, companyId);
    const before = pendingBills(books, debtor, '2026-04-30');
    expect(before.map((b) => [b.name, b.amount])).toEqual([
      ['INV-1', 50000],
      ['INV-2', 20000],
    ]);
    expect(before[0]!.dueDate).toBe('2026-05-05');
    expect(before[0]!.voucherId).toBe(inv1);
    expect(before[1]!.dueDate).toBeNull();

    const after = pendingBills(books, debtor, '2026-05-31');
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ name: 'INV-1', amount: 30000, date: '2026-04-05', ledgerId: debtor });
    expect(onAccountTotal(books, debtor, '2026-05-31')).toBe(-1000);

    const history = billHistory(books, debtor, 'INV-1');
    expect(history.map((h) => [h.type, h.amount, h.balance])).toEqual([
      ['new', 50000, 50000],
      ['agst', -20000, 30000],
    ]);
  });

  it('includes opening bills and advances, skips optional and cancelled vouchers', async () => {
    const { store, companyId, ledger, voucher } = await setup();
    const creditor = ledger('Cotton Mills', 'Sundry Creditors', {
      openingBalance: -15000,
      openingBills: [{ name: 'OB-7', date: '2026-03-20', amount: -15000, dueDate: '2026-04-19' }],
    });
    const purchase = ledger('Purchase', 'Purchase Accounts', { billWise: false });
    const bank = ledger('HDFC Bank', 'Bank Accounts', { billWise: false });

    voucher('Payment', '2026-04-02', [
      [creditor, 5000, [{ type: 'advance', name: 'ADV-1', amount: 5000 }]],
      [bank, -5000],
    ]);
    voucher(
      'Purchase',
      '2026-04-03',
      [
        [creditor, -9999, [{ type: 'new', name: 'OPT', amount: -9999 }]],
        [purchase, 9999],
      ],
      { isOptional: true },
    );
    voucher(
      'Payment',
      '2026-04-04',
      [
        [creditor, 15000, [{ type: 'agst', name: 'OB-7', amount: 15000 }]],
        [bank, -15000],
      ],
      { isCancelled: true },
    );
    const settle = voucher('Payment', '2026-04-06', [
      [creditor, 6000, [{ type: 'agst', name: 'OB-7', amount: 6000 }]],
      [bank, -6000],
    ]);

    const books = getBooks(store, companyId);
    const bills = pendingBills(books, creditor, '2026-04-30');
    expect(bills.map((b) => [b.name, b.amount, b.voucherId === null])).toEqual([
      ['OB-7', -9000, true],
      ['ADV-1', 5000, false],
    ]);
    expect(bills[0]!.dueDate).toBe('2026-04-19');

    // Altering the settling payment: its own allocation is left out.
    const editing = pendingBills(books, creditor, '2026-04-30', { excludeVoucherId: settle });
    expect(editing.find((b) => b.name === 'OB-7')!.amount).toBe(-15000);

    // As at a date before the advance only the opening bill is pending.
    expect(pendingBills(books, creditor, '2026-04-01').map((b) => b.name)).toEqual(['OB-7']);
    // Ledgers without bills.
    expect(pendingBills(books, purchase, '2026-04-30')).toEqual([]);
  });

  it('computes due dates from credit days', () => {
    expect(dueDateOf('2026-04-05', 30)).toBe('2026-05-05');
    expect(dueDateOf('2026-04-05', 0)).toBe('2026-04-05');
    expect(dueDateOf('2026-04-05', undefined)).toBeNull();
  });

  it('settles the sample company bills consistently with ledger balances', async () => {
    const store = new TallyStore();
    await store.open('bills-sample', { db: memoryDb() });
    const records = createSampleCompany({ fyStart: '2026-04-01' });
    store.putMany(records);
    const books = getBooks(store, records[0]!.id);
    const end = '2027-03-31';
    let checked = 0;
    for (const l of books.ledgers.values()) {
      if (!l.data.billWise) continue;
      const bills = pendingBills(books, l.id, end);
      const billTotal = bills.reduce((s, b) => s + b.amount, 0) + onAccountTotal(books, l.id, end);
      // Every posting of a bill-wise party carries allocations, so bills + on account = balance.
      expect(Math.round(billTotal * 100) / 100).toBeCloseTo(books.ledgerBalance(l.id, end), 2);
      checked++;
    }
    expect(checked).toBeGreaterThan(5);
  });

  it('answers pendingBills for every party of a 20k-voucher company quickly', async () => {
    const store = new TallyStore();
    await store.open('bills-large', { db: memoryDb() });
    const records = createLargeDataset(20000, { fyStart: '2026-04-01' });
    store.putMany(records);
    const books = getBooks(store, records[0]!.id);
    const t0 = performance.now();
    let n = 0;
    for (const l of books.ledgers.values()) n += pendingBills(books, l.id, '2027-03-31').length;
    const first = performance.now() - t0;
    // Warm queries: best of three (other test files run in parallel on a loaded machine).
    let again = Infinity;
    for (let run = 0; run < 3; run++) {
      const t1 = performance.now();
      for (const l of books.ledgers.values()) pendingBills(books, l.id, '2027-03-31');
      again = Math.min(again, performance.now() - t1);
    }
    expect(n).toBeGreaterThan(0);
    // The first pass also builds the bill index once; generous so a busy machine does not fail it.
    expect(first).toBeLessThan(3000);
    expect(again).toBeLessThan(500);
  }, 60000);
});
