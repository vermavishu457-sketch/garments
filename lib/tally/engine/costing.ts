/**
 * Cost centre reports (Display More Reports > Statements of Accounts > Cost Centres).
 *
 * A voucher line's `costAllocations` split its amount over cost centres, signed like
 * the line (+Dr / −Cr). Only vouchers that post to the books count (not optional or
 * cancelled — `books.postsToAccounts`). A centre's figures include its sub-centres.
 *
 * Period figures: Debit / Credit = allocations inside the period; Closing = opening +
 * debit − credit, where the opening carries allocations made before the period on
 * balance-sheet ledgers only (revenue ledgers start every period afresh, the same
 * rule the books use for statements).
 *
 * The per-centre / per-ledger index is built once per Books instance.
 */
import { round2 } from '../format';
import type { ISODate } from '../types';
import type { Books } from './books';

export interface CostPosting {
  date: ISODate;
  voucherId: string;
  ledgerId: string;
  centreId: string;
  /** Signed +Dr / −Cr. */
  amount: number;
}

export interface CostBalance {
  opening: number;
  debit: number;
  credit: number;
  closing: number;
}

interface CostIndex {
  byCentre: Map<string, CostPosting[]>;
  byLedger: Map<string, CostPosting[]>;
  /** Centre id → child centre ids ('' → top-level centres of any category). */
  children: Map<string, string[]>;
}

const indexCache = new WeakMap<Books, CostIndex>();

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function costIndex(books: Books): CostIndex {
  const hit = indexCache.get(books);
  if (hit) return hit;
  const byCentre = new Map<string, CostPosting[]>();
  const byLedger = new Map<string, CostPosting[]>();
  for (const v of books.vouchers) {
    if (!books.postsToAccounts(v)) continue;
    for (const e of v.data.ledgerEntries) {
      if (!e.costAllocations?.length) continue;
      for (const a of e.costAllocations) {
        if (!a.amount || !a.costCentreId) continue;
        const p: CostPosting = {
          date: v.data.date,
          voucherId: v.id,
          ledgerId: e.ledgerId,
          centreId: a.costCentreId,
          amount: round2(a.amount),
        };
        push(byCentre, a.costCentreId, p);
        push(byLedger, e.ledgerId, p);
      }
    }
  }
  const children = new Map<string, string[]>();
  for (const c of books.costCentres.values()) {
    const parent = c.data.parentId && books.costCentres.has(c.data.parentId) ? c.data.parentId : '';
    push(children, parent, c.id);
  }
  for (const list of children.values())
    list.sort((a, b) =>
      books.costCentres.get(a)!.data.name.localeCompare(books.costCentres.get(b)!.data.name),
    );
  const index = { byCentre, byLedger, children };
  indexCache.set(books, index);
  return index;
}

/** Child centres of a centre (sorted by name); '' → top-level centres. */
export function centreChildren(books: Books, centreId: string): readonly string[] {
  return costIndex(books).children.get(centreId) ?? [];
}

/** A centre and all its sub-centres. */
export function centreSubtree(books: Books, centreId: string): string[] {
  const out: string[] = [];
  const walk = (id: string) => {
    if (out.includes(id)) return;
    out.push(id);
    for (const c of centreChildren(books, id)) walk(c);
  };
  walk(centreId);
  return out;
}

/** Every allocation to a centre (and, by default, its sub-centres), date order. */
export function centrePostings(books: Books, centreId: string, withSub = true): CostPosting[] {
  const idx = costIndex(books);
  if (!withSub) return idx.byCentre.get(centreId) ?? [];
  const ids = centreSubtree(books, centreId);
  if (ids.length === 1) return idx.byCentre.get(centreId) ?? [];
  const all = ids.flatMap((id) => idx.byCentre.get(id) ?? []);
  return all.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Every allocation made on a ledger's lines (date order). */
export function ledgerCostPostings(books: Books, ledgerId: string): readonly CostPosting[] {
  return costIndex(books).byLedger.get(ledgerId) ?? [];
}

/** Opening / debit / credit / closing of a set of postings for a period (see the file comment). */
export function costBalance(
  books: Books,
  postings: readonly CostPosting[],
  from: ISODate,
  to: ISODate,
): CostBalance {
  let opening = 0;
  let debit = 0;
  let credit = 0;
  const revenue = new Map<string, boolean>();
  const isRevenue = (ledgerId: string) => {
    let r = revenue.get(ledgerId);
    if (r === undefined) {
      r = books.isRevenueGroup(books.ledgers.get(ledgerId)?.data.groupId);
      revenue.set(ledgerId, r);
    }
    return r;
  };
  for (const p of postings) {
    if (p.date > to) continue;
    if (p.date < from) {
      if (!isRevenue(p.ledgerId)) opening += p.amount;
      continue;
    }
    if (p.amount > 0) debit += p.amount;
    else credit -= p.amount;
  }
  opening = round2(opening);
  debit = round2(debit);
  credit = round2(credit);
  return { opening, debit, credit, closing: round2(opening + debit - credit) };
}

/** Period balance of a centre (sub-centres included unless `withSub` is false). */
export function centreBalance(
  books: Books,
  centreId: string,
  from: ISODate,
  to: ISODate,
  withSub = true,
): CostBalance {
  return books.memo(`cc|${centreId}|${from}|${to}|${withSub ? 1 : 0}`, () =>
    costBalance(books, centrePostings(books, centreId, withSub), from, to),
  );
}

export interface CategorySummaryRow {
  key: string;
  type: 'category' | 'centre';
  id: string;
  name: string;
  /** 0 = category, 1 = its top centres, 2+ = sub-centres. */
  level: number;
  balance: CostBalance;
  hasChildren: boolean;
}

const ZERO: CostBalance = { opening: 0, debit: 0, credit: 0, closing: 0 };

function addBal(a: CostBalance, b: CostBalance): CostBalance {
  return {
    opening: round2(a.opening + b.opening),
    debit: round2(a.debit + b.debit),
    credit: round2(a.credit + b.credit),
    closing: round2(a.closing + b.closing),
  };
}

/**
 * Category Summary: each cost category (name order) followed by its centres as a tree
 * (sub-centres indented under their parent). A category's balance is the sum of its
 * top-level centres.
 */
export function categorySummary(books: Books, from: ISODate, to: ISODate): CategorySummaryRow[] {
  return books.memo(`cc-summary|${from}|${to}`, () => {
    const out: CategorySummaryRow[] = [];
    const cats = [...books.costCategories.values()].sort((a, b) => a.data.name.localeCompare(b.data.name));
    const top = centreChildren(books, '');
    for (const cat of cats) {
      const rows: CategorySummaryRow[] = [];
      let total = ZERO;
      const walk = (id: string, level: number) => {
        const c = books.costCentres.get(id)!;
        const kids = centreChildren(books, id);
        rows.push({
          key: `cc:${id}`,
          type: 'centre',
          id,
          name: c.data.name,
          level,
          balance: centreBalance(books, id, from, to),
          hasChildren: kids.length > 0,
        });
        for (const k of kids) walk(k, level + 1);
      };
      for (const id of top) {
        if (books.costCentres.get(id)!.data.categoryId !== cat.id) continue;
        total = addBal(total, centreBalance(books, id, from, to));
        walk(id, 1);
      }
      out.push({
        key: `cat:${cat.id}`,
        type: 'category',
        id: cat.id,
        name: cat.data.name,
        level: 0,
        balance: total,
        hasChildren: rows.length > 0,
      });
      out.push(...rows);
    }
    // Centres whose category is missing (imported data): list them at the end under no heading.
    const known = new Set(cats.map((c) => c.id));
    for (const id of top) {
      const c = books.costCentres.get(id)!;
      if (known.has(c.data.categoryId)) continue;
      out.push({
        key: `cc:${id}`,
        type: 'centre',
        id,
        name: c.data.name,
        level: 1,
        balance: centreBalance(books, id, from, to),
        hasChildren: false,
      });
    }
    return out;
  });
}

export interface BreakupRow {
  /** Ledger id (centre break-up) or centre id (ledger / group break-up); null = not allocated. */
  id: string | null;
  name: string;
  balance: CostBalance;
}

/** Ledger-wise break-up of a cost centre (sub-centres included), ledger name order; empty ledgers dropped. */
export function centreLedgerBreakup(
  books: Books,
  centreId: string,
  from: ISODate,
  to: ISODate,
): BreakupRow[] {
  return books.memo(`cc-ledgers|${centreId}|${from}|${to}`, () => {
    const byLedger = new Map<string, CostPosting[]>();
    for (const p of centrePostings(books, centreId)) push(byLedger, p.ledgerId, p);
    const out: BreakupRow[] = [];
    for (const [ledgerId, list] of byLedger) {
      const balance = costBalance(books, list, from, to);
      if (!balance.opening && !balance.debit && !balance.credit) continue;
      out.push({ id: ledgerId, name: books.ledgers.get(ledgerId)?.data.name ?? '(deleted ledger)', balance });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  });
}

/** Allocations of one ledger (or every ledger when null) to a centre and its sub-centres inside the period. */
export function centreVouchers(
  books: Books,
  centreId: string,
  ledgerId: string | null,
  from: ISODate,
  to: ISODate,
): CostPosting[] {
  return centrePostings(books, centreId).filter(
    (p) => p.date >= from && p.date <= to && (!ledgerId || p.ledgerId === ledgerId),
  );
}

/**
 * Centre-wise break-up of some ledgers (one ledger, or every ledger under a group):
 * each centre's share, plus a "Not Allocated" line for the part of the ledgers'
 * period movement no centre carries.
 */
export function ledgersCentreBreakup(
  books: Books,
  ledgerIds: readonly string[],
  from: ISODate,
  to: ISODate,
): BreakupRow[] {
  const byCentre = new Map<string, CostPosting[]>();
  for (const id of ledgerIds) for (const p of ledgerCostPostings(books, id)) push(byCentre, p.centreId, p);
  const out: BreakupRow[] = [];
  let allocDebit = 0;
  let allocCredit = 0;
  for (const [centreId, list] of byCentre) {
    const balance = costBalance(books, list, from, to);
    if (!balance.opening && !balance.debit && !balance.credit) continue;
    allocDebit += balance.debit;
    allocCredit += balance.credit;
    out.push({
      id: centreId,
      name: books.costCentres.get(centreId)?.data.name ?? '(deleted cost centre)',
      balance,
    });
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  // Movement of the ledgers that no centre carries (net per side).
  let net = 0;
  for (const id of ledgerIds) {
    const s = books.statementBalance(id, from, to);
    net += s.debit - s.credit;
  }
  const rest = round2(net - (allocDebit - allocCredit));
  if (rest) {
    out.push({
      id: null,
      name: 'Not Allocated',
      balance: { opening: 0, debit: rest > 0 ? rest : 0, credit: rest < 0 ? -rest : 0, closing: rest },
    });
  }
  return out;
}

/** Sum of break-up rows. */
export function totalOf(rows: readonly { balance: CostBalance }[]): CostBalance {
  return rows.reduce((t, r) => addBal(t, r.balance), ZERO);
}
