/**
 * Big-books performance: the engine must stay fast with 20,000 vouchers, and the
 * incremental Books rebuild (only the vouchers that changed are re-posted) must give
 * exactly what a full build gives.
 *
 * Thresholds are generous (CI machines and a loaded dev box are slow); typical
 * numbers on a dev laptop are in the comments.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { pendingBills } from '@/lib/tally/engine/bills';
import { Books, getBooks, lastVoucherDate } from '@/lib/tally/engine/books';
import { stockSummary } from '@/lib/tally/engine/inventory-reports';
import { balanceSheet, profitAndLoss, trialBalance } from '@/lib/tally/engine/statements';
import { addDays, round2 } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import { createLargeDataset } from '@/lib/tally/sample';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import type { TallyRecord } from '@/lib/tally/types';

type V = TallyRecord<'voucher'>;

const time = <T>(fn: () => T): { ms: number; value: T } => {
  const t = performance.now();
  const value = fn();
  return { ms: performance.now() - t, value };
};

async function bigStore(vouchers: number) {
  const store = new TallyStore();
  await store.open('perf', { db: memoryDb() });
  const records = createLargeDataset(vouchers, { fyStart: '2026-04-01' });
  store.putMany(records);
  const companyId = records[0]!.id;
  return { store, companyId, from: '2026-04-01', to: '2027-03-31' };
}

/** Everything a report can read from Books, for comparing two builds. */
function snapshot(b: Books, from: string, to: string) {
  const mid = addDays(from, 150);
  const ledgers = [...b.ledgers.keys()].sort();
  const items = [...b.stockItems.keys()].sort();
  return {
    order: b.vouchers.map((v) => v.id),
    postings: ledgers.map((id) =>
      b
        .ledgerPostings(id)
        .map((p) => `${p.date}|${p.voucherId}|${p.amount}`)
        .join(';'),
    ),
    periods: ledgers.map((id) => [
      b.ledgerPeriod(id, from, to),
      b.ledgerPeriod(id, mid, to),
      b.ledgerBalance(id, mid),
    ]),
    moves: items.map((id) =>
      b
        .stockMovesOf(id)
        .map((m) => `${m.date}|${m.voucherId}|${m.qty}|${m.inValue}|${m.outValue}|${m.physical ?? ''}`)
        .join(';'),
    ),
    stock: items.map((id) => [b.stockBalance(id, to), b.stockBalance(id, mid)]),
    tb: trialBalance(b, from, to),
    pl: b.profitAndLoss(from, to),
  };
}

describe('Books with big data (20,000 vouchers)', () => {
  let ctx: Awaited<ReturnType<typeof bigStore>>;
  beforeAll(async () => {
    ctx = await bigStore(20_000);
  }, 180_000);

  it('builds and answers the core reports quickly', () => {
    const { store, companyId, from, to } = ctx;
    const build = time(() => getBooks(store, companyId)); // ~80 ms
    expect(build.value.vouchers).toHaveLength(20_000);
    expect(build.ms).toBeLessThan(5_000);
    const books = build.value;

    expect(time(() => trialBalance(books, from, to)).ms).toBeLessThan(1_500); // ~10 ms
    expect(time(() => trialBalance(books, from, to)).ms).toBeLessThan(200); // memoised: < 1 ms
    expect(time(() => balanceSheet(books, from, to)).ms).toBeLessThan(1_500); // ~30 ms
    expect(time(() => profitAndLoss(books, from, to)).ms).toBeLessThan(1_500);
    expect(time(() => stockSummary(books, { from, to })).ms).toBeLessThan(1_500);
    expect(time(() => books.vouchersIn(from, to)).value).toHaveLength(20_000);
    expect(time(() => books.vouchersIn('2026-06-01', '2026-06-30')).ms).toBeLessThan(200);

    // Period sums are O(log n): every ledger × 12 months.
    const months = Array.from({ length: 12 }, (_, i) => {
      const s = `2026-${String(4 + i).padStart(2, '0')}-01`;
      return i < 9 ? s : `2027-${String(i - 8).padStart(2, '0')}-01`;
    });
    const periods = time(() => {
      for (const id of books.ledgers.keys())
        for (const m of months) books.ledgerPeriod(id, m, addDays(m, 27));
    });
    expect(periods.ms).toBeLessThan(1_000); // ~5 ms

    const bills = time(() => {
      for (const id of books.ledgers.keys()) pendingBills(books, id, to);
    });
    expect(bills.ms).toBeLessThan(5_000); // ~40 ms
    expect(lastVoucherDate(store, companyId)).toBe(books.vouchers[books.vouchers.length - 1]!.data.date);
  });

  it('period sums from running totals equal summing the postings', () => {
    const { store, companyId, from } = ctx;
    const books = getBooks(store, companyId);
    const ranges: [string, string][] = [
      [from, '2027-03-31'],
      ['2026-05-10', '2026-05-10'],
      ['2026-07-01', '2026-09-30'],
      ['2025-01-01', '2026-04-15'],
      ['2027-04-01', '2027-12-31'],
    ];
    for (const id of books.ledgers.keys()) {
      for (const [a, b] of ranges) {
        let debit = 0;
        let credit = 0;
        for (const p of books.ledgerPostings(id)) {
          if (p.date < a || p.date > b) continue;
          if (p.amount > 0) debit += p.amount;
          else credit -= p.amount;
        }
        const got = books.ledgerPeriod(id, a, b);
        expect(got.debit).toBe(round2(debit));
        expect(got.credit).toBe(round2(credit));
      }
    }
  });

  it('a voucher save rebuilds incrementally and matches a full build', () => {
    const { store, companyId, from, to } = ctx;
    let prev = getBooks(store, companyId);
    const pick = (i: number) => prev.vouchers[i]!;
    const rounds: (() => void)[] = [
      // 1. a new voucher (copy of an existing one on another day)
      () => {
        const v = pick(500);
        store.put({
          ...v,
          id: newId(),
          data: { ...v.data, date: '2026-11-15', number: '99001', createdAt: '2026-11-15T10:00:00Z' },
        } as V);
      },
      // 2. alter amounts of one voucher and move another to a new date
      () => {
        const a = pick(1200);
        store.put({
          ...a,
          data: {
            ...a.data,
            ledgerEntries: a.data.ledgerEntries.map((e) => ({ ...e, amount: round2(e.amount * 2) })),
            inventoryEntries: a.data.inventoryEntries.map((e) => ({
              ...e,
              qty: e.qty * 2,
              amount: round2(e.amount * 2),
            })),
          },
        } as V);
        const b = pick(7000);
        store.put({ ...b, data: { ...b.data, date: '2026-04-02' } } as V);
      },
      // 3. delete two, cancel one, make one optional
      () => {
        store.remove(pick(3).id);
        store.remove(pick(15_000).id);
        const c = pick(9000);
        store.put({ ...c, data: { ...c.data, isCancelled: true } } as V);
        const o = pick(9500);
        store.put({ ...o, data: { ...o.data, isOptional: true } } as V);
      },
      // 4. Save (local mode): every row re-stored with the same data — nothing to re-post
      () => store.markAllClean(),
      // 5. a batch of 300 new vouchers (still the incremental path)
      () => {
        const batch: V[] = [];
        for (let i = 0; i < 300; i++) {
          const v = pick(100 + i * 37);
          batch.push({
            ...v,
            id: newId(),
            data: {
              ...v.data,
              number: String(80_000 + i),
              createdAt: `2027-01-01T00:00:${String(i % 60).padStart(2, '0')}Z`,
            },
          } as V);
        }
        store.putMany(batch);
      },
    ];
    for (const change of rounds) {
      change();
      const inc = time(() => getBooks(store, companyId));
      expect(inc.value).not.toBe(prev);
      expect(inc.ms).toBeLessThan(2_000); // ~5–15 ms (a full build is ~80 ms)
      const fresh = new Books(store, companyId);
      expect(snapshot(inc.value, from, to)).toEqual(snapshot(fresh, from, to));
      prev = inc.value;
    }
    // Untouched ledgers share their posting index with the previous Books (proof the patch path ran).
    const before = getBooks(store, companyId);
    const v = before.vouchers[42]!;
    store.put({ ...v, id: newId(), data: { ...v.data, number: '99999' } } as V);
    const after = getBooks(store, companyId);
    const touched = new Set(v.data.ledgerEntries.map((e) => e.ledgerId));
    const untouched = [...before.ledgers.keys()].find(
      (id) => !touched.has(id) && before.ledgerPostings(id).length > 0,
    )!;
    expect(after.ledgerPostings(untouched)).toBe(before.ledgerPostings(untouched));
    for (const id of touched) expect(after.ledgerPostings(id)).not.toBe(before.ledgerPostings(id));
  });

  it('changes in another company or sync bookkeeping do not rebuild the books', async () => {
    const { store, companyId } = ctx;
    const books = getBooks(store, companyId);
    const other = createLargeDataset(5, { name: 'Other Co', fyStart: '2026-04-01' });
    store.putMany(other);
    expect(getBooks(store, companyId)).toBe(books);
    await store.setLastSeq(store.lastSeq + 1);
    expect(getBooks(store, companyId)).toBe(books);
  });
});
