/**
 * Bill-wise details (receivables / payables by invoice).
 *
 * A bill is born from an opening bill on the ledger master, or from a voucher
 * line's `New Ref` / `Advance` allocation; `Agst Ref` allocations settle it.
 * `On Account` amounts are not bills (they only affect the ledger balance).
 *
 * Amounts are signed like ledger entries (+Dr / −Cr): a sales invoice creates a
 * +Dr bill for the debtor, the receipt against it posts a −Cr `Agst Ref`, and
 * the pending amount is their sum. Optional and cancelled vouchers are ignored
 * (same rule as the books: `books.postsToAccounts`).
 *
 * The per-ledger index is built once per Books instance (Books is rebuilt per
 * store version), so calling `pendingBills` for every party in an Outstandings
 * report costs one pass over the vouchers in total.
 */
import { addDays, round2 } from '../format';
import type { BillRefType, ISODate } from '../types';
import type { Books } from './books';

export interface PendingBill {
  /** Bill name / reference (as first entered). */
  name: string;
  /** Bill date: the date of the voucher that created it (opening bills: their own date). */
  date: ISODate;
  /** Due date (bill date + credit days), or null when none was given. */
  dueDate: ISODate | null;
  /** Pending amount, signed +Dr / −Cr. */
  amount: number;
  ledgerId: string;
  /** Voucher that created the bill; null for opening bills from the ledger master. */
  voucherId: string | null;
}

export interface BillMovement {
  /** 'opening' = opening bill from the ledger master. */
  type: BillRefType | 'opening';
  name: string;
  date: ISODate;
  dueDate: ISODate | null;
  /** Signed +Dr / −Cr. */
  amount: number;
  ledgerId: string;
  /** null for opening bills. */
  voucherId: string | null;
  creditDays?: number;
}

export interface BillHistoryLine extends BillMovement {
  /** Running pending amount of the bill after this movement. */
  balance: number;
}

/** Normalised key for matching bill names (case- and space-insensitive). */
export function billKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Due date of an allocation made on `date` with `creditDays` (null when no credit period). */
export function dueDateOf(date: ISODate, creditDays: number | undefined | null): ISODate | null {
  if (creditDays === undefined || creditDays === null || !Number.isFinite(creditDays)) return null;
  return addDays(date, Math.round(creditDays));
}

/* ------------------------------------------------------------------ index */

const indexCache = new WeakMap<Books, Map<string, BillMovement[]>>();

/**
 * All bill movements of every ledger (opening bills first, then vouchers in date
 * order). Built once per Books instance.
 */
function billIndex(books: Books): Map<string, BillMovement[]> {
  const hit = indexCache.get(books);
  if (hit) return hit;
  const index = new Map<string, BillMovement[]>();
  const add = (m: BillMovement) => {
    const list = index.get(m.ledgerId);
    if (list) list.push(m);
    else index.set(m.ledgerId, [m]);
  };
  for (const l of books.ledgers.values()) {
    for (const b of l.data.openingBills ?? []) {
      if (!b.name || !b.amount) continue;
      add({
        type: 'opening',
        name: b.name,
        date: b.date || books.booksFrom,
        dueDate: b.dueDate ?? null,
        amount: round2(b.amount),
        ledgerId: l.id,
        voucherId: null,
      });
    }
  }
  // Opening bills in date order, ahead of all vouchers.
  for (const list of index.values()) list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const v of books.vouchers) {
    if (!books.postsToAccounts(v)) continue;
    for (const e of v.data.ledgerEntries) {
      if (!e.billAllocations?.length) continue;
      for (const a of e.billAllocations) {
        if (!a.amount) continue;
        add({
          type: a.type,
          name: a.name ?? '',
          date: v.data.date,
          dueDate: a.type === 'new' || a.type === 'advance' ? dueDateOf(v.data.date, a.creditDays) : null,
          amount: round2(a.amount),
          ledgerId: e.ledgerId,
          voucherId: v.id,
          creditDays: a.creditDays,
        });
      }
    }
  }
  indexCache.set(books, index);
  return index;
}

/** Every bill movement of a ledger (opening bills, then vouchers in date order). */
export function billMovements(books: Books, ledgerId: string): readonly BillMovement[] {
  return billIndex(books).get(ledgerId) ?? [];
}

/* --------------------------------------------------------------- queries */

/**
 * Pending bills of a ledger as at `asOf` (inclusive), oldest first.
 * `opts.excludeVoucherId` leaves out one voucher's allocations (used while
 * altering that voucher, so the bills it settled show as pending again).
 */
export function pendingBills(
  books: Books,
  ledgerId: string,
  asOf: ISODate,
  opts: { excludeVoucherId?: string | null } = {},
): PendingBill[] {
  const bills = new Map<string, PendingBill>();
  for (const m of billMovements(books, ledgerId)) {
    if (m.date > asOf && m.type !== 'opening') continue;
    if (opts.excludeVoucherId && m.voucherId === opts.excludeVoucherId) continue;
    if (m.type === 'on-account' || !m.name.trim()) continue;
    const k = billKey(m.name);
    const bill = bills.get(k);
    if (bill) {
      bill.amount += m.amount;
      // A later New Ref with the same name adds to the bill; keep the first due date unless none.
      if (!bill.dueDate && m.dueDate) bill.dueDate = m.dueDate;
    } else {
      bills.set(k, {
        name: m.name.trim(),
        date: m.date,
        dueDate: m.dueDate,
        amount: m.amount,
        ledgerId,
        voucherId: m.type === 'opening' ? null : m.voucherId,
      });
    }
  }
  const out: PendingBill[] = [];
  for (const b of bills.values()) {
    const amount = round2(b.amount);
    if (Math.abs(amount) < 0.005) continue;
    out.push({ ...b, amount });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.name.localeCompare(b.name)));
}

/** Movements of one bill (by name) with the running pending balance. */
export function billHistory(books: Books, ledgerId: string, billName: string): BillHistoryLine[] {
  const k = billKey(billName);
  let balance = 0;
  const out: BillHistoryLine[] = [];
  for (const m of billMovements(books, ledgerId)) {
    if (m.type === 'on-account' || billKey(m.name) !== k) continue;
    balance = round2(balance + m.amount);
    out.push({ ...m, balance });
  }
  return out;
}

/** Sum of `On Account` allocations of a ledger up to `asOf` (signed). */
export function onAccountTotal(books: Books, ledgerId: string, asOf: ISODate): number {
  let t = 0;
  for (const m of billMovements(books, ledgerId)) {
    if (m.type === 'on-account' && m.date <= asOf) t += m.amount;
  }
  return round2(t);
}
