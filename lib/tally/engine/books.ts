/**
 * Books — a derived, read-only view of ONE company at one store version, with
 * the indexes every screen needs (group tree, per-ledger postings with prefix
 * sums, per-item stock movements). Build it with `getBooks(store, companyId)`,
 * which memoises per store version, so screens can call it on every render.
 *
 * Sign convention: +Dr / −Cr everywhere. Report screens decide which side a
 * number is printed on.
 */
import { addDays, round2, roundTo, todayISO } from '../format';
import type {
  Company,
  Godown,
  Group,
  GroupNature,
  ISODate,
  Kind,
  Ledger,
  StockCategory,
  StockGroup,
  StockItem,
  TallyRecord,
  Unit,
  Voucher,
  VoucherBase,
  VoucherType,
} from '../types';
import { KINDS } from '../types';
import type { TallyStore } from '../store/store';

type R<K extends Kind> = TallyRecord<K>;

/** Voucher types whose ledger entries post to the books. */
export const ACCOUNTING_BASES: ReadonlySet<VoucherBase> = new Set<VoucherBase>([
  'Contra',
  'Payment',
  'Receipt',
  'Journal',
  'Sales',
  'Purchase',
  'Credit Note',
  'Debit Note',
  // Payroll vouchers post Dr earnings / Cr deductions / Cr the salary account (payroll area).
  // Attendance vouchers are not here: they record days and quantities only.
  'Payroll',
]);

/** Voucher types whose inventory entries move stock. */
export const STOCK_BASES: ReadonlySet<VoucherBase> = new Set<VoucherBase>([
  'Sales',
  'Purchase',
  'Credit Note',
  'Debit Note',
  'Delivery Note',
  'Receipt Note',
  'Rejections In',
  'Rejections Out',
  'Stock Journal',
  'Manufacturing Journal',
  'Physical Stock',
  'Material In',
  'Material Out',
]);

/**
 * Invoices whose lines with a tracking no. do not move stock: the Delivery / Receipt Note
 * (Sales / Purchase) or Rejections In / Out (Credit / Debit Note) already moved it.
 */
export const TRACKED_INVOICE_BASES: ReadonlySet<VoucherBase> = new Set<VoucherBase>([
  'Sales',
  'Purchase',
  'Credit Note',
  'Debit Note',
]);

/** True when this inventory line's stock was moved by its tracked note (skip it in stock). */
export function stockMovedByNote(base: VoucherBase, e: { trackingNo?: string }): boolean {
  return TRACKED_INVOICE_BASES.has(base) && Boolean(e.trackingNo);
}

/** Direction of stock for each base (Stock Journal / Physical Stock use the entry's own flag). */
export function defaultInward(base: VoucherBase): boolean {
  return (
    base === 'Purchase' ||
    base === 'Credit Note' ||
    base === 'Receipt Note' ||
    base === 'Rejections In' ||
    base === 'Purchase Order' ||
    base === 'Material In'
  );
}

export interface Posting {
  date: ISODate;
  voucherId: string;
  amount: number;
}

export interface PeriodBalance {
  opening: number;
  debit: number;
  credit: number;
  closing: number;
}

export interface StockMove {
  date: ISODate;
  voucherId: string;
  godownId: string | null;
  /** Signed: + in / − out. */
  qty: number;
  /** Value of an inward movement (0 for outward). */
  inValue: number;
  /** Sales value for outward movements (for market valuation / profit). */
  outValue: number;
  /** Physical stock count (absolute qty in that godown) when the source is a Physical Stock voucher. */
  physical?: number;
}

export interface StockBalance {
  qty: number;
  rate: number;
  value: number;
  inQty: number;
  inValue: number;
  outQty: number;
  outValue: number;
}

const EMPTY: PeriodBalance = { opening: 0, debit: 0, credit: 0, closing: 0 };

/** Postings of one ledger in voucher order, with running totals (net, debits, credits) for O(log n) period sums. */
interface PostingIndex {
  list: Posting[];
  prefix: number[];
  dr: number[];
  cr: number[];
}

/** Up to this many changed vouchers, a rebuild patches the previous Books instead of starting over. */
const PATCH_LIMIT = 500;

export class Books {
  readonly companyId: string;
  readonly company: R<'company'>;
  /** The store this Books was read from (payroll-statutory: payroll masters for Stat Payment providers). */
  readonly store?: TallyStore;
  readonly groups: Map<string, R<'group'>>;
  readonly ledgers: Map<string, R<'ledger'>>;
  readonly voucherTypes: Map<string, R<'voucherType'>>;
  readonly vouchers: R<'voucher'>[];
  readonly voucherById: Map<string, R<'voucher'>>;
  readonly stockGroups: Map<string, R<'stockGroup'>>;
  readonly stockCategories: Map<string, R<'stockCategory'>>;
  readonly stockItems: Map<string, R<'stockItem'>>;
  readonly units: Map<string, R<'unit'>>;
  readonly godowns: Map<string, R<'godown'>>;
  readonly costCentres: Map<string, R<'costCentre'>>;
  readonly costCategories: Map<string, R<'costCategory'>>;
  /** Currencies (multi-currency / Tally XML round-trip). */
  readonly currencies: Map<string, R<'currency'>>;
  /** TDS Nature of Payment / TCS Nature of Goods masters (tds-tcs). */
  readonly tdsNatures: Map<string, R<'tdsNature'>>;
  readonly tcsNatures: Map<string, R<'tcsNature'>>;

  /** Group id → child group ids. Key '' → primary groups. */
  readonly groupChildren = new Map<string, string[]>();
  /** Group id → ledger ids directly under it. */
  readonly groupLedgers = new Map<string, string[]>();
  private readonly primaryCache = new Map<string, R<'group'>>();
  /** Ledger id → postings in voucher order with running totals (net, debits, credits). Shared with the next Books when untouched. */
  private readonly postings = new Map<string, PostingIndex>();
  private readonly stockMoves = new Map<string, StockMove[]>();
  private readonly balanceCache = new Map<string, number>();
  /** Memo of derived values (this Books never changes, so anything computed from it can be kept). */
  private readonly memoCache = new Map<string, unknown>();
  /** System date when built: post-dated vouchers dated after it are kept out of the books. */
  readonly today: ISODate = todayISO();
  private readonly groupNameIndex = new Map<string, R<'group'>>();
  private readonly ledgerNameIndex = new Map<string, R<'ledger'>>();
  private sortedLedgerIds: string[] | null = null;

  /**
   * `prev` (optional): the Books of the same company before the latest change. Untouched
   * indexes are reused and only the vouchers that changed are re-posted, so saving one
   * voucher in a 50k-voucher company does not rebuild everything.
   */
  constructor(store: TallyStore, companyId: string, prev?: Books) {
    this.companyId = companyId;
    this.store = store;
    const company = store.get<'company'>(companyId);
    if (!company) throw new Error(`Company ${companyId} not found`);
    this.company = company;
    const map = <K extends Kind>(kind: K) => new Map(store.list(companyId, kind).map((r) => [r.id, r]));
    this.groups = map('group');
    this.ledgers = map('ledger');
    this.voucherTypes = map('voucherType');
    this.stockGroups = map('stockGroup');
    this.stockCategories = map('stockCategory');
    this.stockItems = map('stockItem');
    this.units = map('unit');
    this.godowns = map('godown');
    this.costCentres = map('costCentre');
    this.costCategories = map('costCategory');
    this.currencies = map('currency');
    this.tdsNatures = map('tdsNature');
    this.tcsNatures = map('tcsNature');
    if (prev && prev.companyId !== companyId) prev = undefined;
    // A new day can bring post-dated vouchers into the books: rebuild instead of patching.
    if (prev && prev.today !== this.today) prev = undefined;

    const voucherList = store.list(companyId, 'voucher');

    for (const g of this.groups.values()) this.groupNameIndex.set(g.data.name.toLowerCase(), g);
    for (const l of this.ledgers.values()) this.ledgerNameIndex.set(l.data.name.toLowerCase(), l);
    if (prev && sameData(prev.groups, this.groups) && sameData(prev.ledgers, this.ledgers)) {
      // Same groups and ledgers: the (sorted) tree lists only hold ids, so they carry over.
      for (const [k, v] of prev.groupChildren) this.groupChildren.set(k, v);
      for (const [k, v] of prev.groupLedgers) this.groupLedgers.set(k, v);
      for (const [k, v] of prev.primaryCache) this.primaryCache.set(k, this.groups.get(v.id) ?? v);
      this.sortedLedgerIds = prev.sortedLedgerIds;
    } else {
      for (const g of this.groups.values()) push(this.groupChildren, g.data.parentId ?? '', g.id);
      for (const list of this.groupChildren.values()) list.sort((a, b) => this.groupSort(a, b));
      for (const l of this.ledgers.values()) push(this.groupLedgers, l.data.groupId ?? '', l.id);
      for (const list of this.groupLedgers.values()) {
        list.sort((a, b) => this.ledgers.get(a)!.data.name.localeCompare(this.ledgers.get(b)!.data.name));
      }
    }

    const patched =
      prev && sameData(prev.voucherTypes, this.voucherTypes) ? this.patchFrom(prev, voucherList) : null;
    if (patched) {
      this.vouchers = patched.vouchers;
      this.voucherById = patched.byId;
      return;
    }

    // Postings and stock movements, in date order.
    this.voucherById = new Map(voucherList.map((v) => [v.id, v]));
    this.vouchers = sortVouchers(voucherList);
    const addPost = (ledgerId: string, p: Posting) => {
      const idx = this.postings.get(ledgerId);
      if (idx) idx.list.push(p);
      else this.postings.set(ledgerId, { list: [p], prefix: [], dr: [], cr: [] });
    };
    const addMove = (itemId: string, m: StockMove) => {
      const list = this.stockMoves.get(itemId);
      if (list) list.push(m);
      else this.stockMoves.set(itemId, [m]);
    };
    for (const v of this.vouchers) this.entriesOf(v, addPost, addMove);
    for (const p of this.postings.values()) fillPrefix(p);
  }

  /** The ledger postings and stock movements one voucher makes (same rules for a full build and a patch). */
  private entriesOf(
    v: R<'voucher'>,
    onPost: (ledgerId: string, p: Posting) => void,
    onMove: (itemId: string, m: StockMove) => void,
  ): void {
    const base = this.baseOf(v);
    if (this.postsToAccounts(v, base)) {
      for (const e of v.data.ledgerEntries) {
        if (!e.amount) continue;
        onPost(e.ledgerId, { date: v.data.date, voucherId: v.id, amount: e.amount });
      }
    }
    if (this.movesStock(v, base)) {
      for (const e of v.data.inventoryEntries) {
        if (!e.stockItemId) continue;
        if (stockMovedByNote(base, e)) continue; // stock moved by the note
        if (base === 'Physical Stock') {
          onMove(e.stockItemId, {
            date: v.data.date,
            voucherId: v.id,
            godownId: e.godownId,
            qty: 0,
            inValue: 0,
            outValue: 0,
            physical: e.qty,
          });
        } else {
          const inward = e.inward;
          onMove(e.stockItemId, {
            date: v.data.date,
            voucherId: v.id,
            godownId: e.godownId,
            qty: inward ? e.qty : -e.qty,
            inValue: inward ? e.amount : 0,
            outValue: inward ? 0 : e.amount,
          });
        }
      }
    }
  }

  /**
   * Incremental build: when only a few vouchers were added, changed or deleted since `prev`,
   * keep prev's order and indexes and re-post just those vouchers. Returns null when a
   * full build is simpler.
   */
  private patchFrom(
    prev: Books,
    list: R<'voucher'>[],
  ): { vouchers: R<'voucher'>[]; byId: Map<string, R<'voucher'>> } | null {
    if (Math.abs(list.length - prev.vouchers.length) > PATCH_LIMIT) return null;
    const changed: R<'voucher'>[] = [];
    const gone = new Set<string>();
    let sameRows = true;
    let seen = 0;
    for (const v of list) {
      const p = prev.voucherById.get(v.id);
      if (p) seen++;
      if (p && p.data === v.data) {
        if (p !== v) sameRows = false;
        continue;
      }
      changed.push(v);
      if (p) gone.add(v.id);
      if (changed.length > PATCH_LIMIT) return null;
    }
    if (seen !== prev.vouchers.length) {
      // Some were deleted.
      const present = new Set(list.map((v) => v.id));
      for (const p of prev.vouchers) {
        if (present.has(p.id)) continue;
        gone.add(p.id);
        if (gone.size > PATCH_LIMIT * 2) return null;
      }
    }

    let byId: Map<string, R<'voucher'>>;
    let vouchers: R<'voucher'>[];
    if (sameRows) {
      // Usual case (one voucher saved): every other row is the very same object.
      byId = new Map(prev.voucherById);
      vouchers = prev.vouchers.slice();
      for (const id of gone) {
        const old = prev.voucherById.get(id)!;
        byId.delete(id);
        let i = lowerBound(vouchers, old, compareVouchers);
        if (vouchers[i]?.id !== id) i = vouchers.findIndex((x) => x.id === id);
        if (i >= 0) vouchers.splice(i, 1);
      }
    } else {
      // Rows re-stored with the same data (e.g. after Save): same order, fresh row objects.
      byId = new Map(list.map((v) => [v.id, v]));
      vouchers = [];
      for (const p of prev.vouchers) if (!gone.has(p.id)) vouchers.push(byId.get(p.id)!);
    }
    const sortedChanged = sortVouchers(changed);
    for (const v of sortedChanged) {
      byId.set(v.id, v);
      vouchers.splice(upperBound(vouchers, v, compareVouchers), 0, v);
    }
    for (const [k, v] of prev.postings) this.postings.set(k, v);
    for (const [k, v] of prev.stockMoves) this.stockMoves.set(k, v);
    if (sortedChanged.length === 0 && gone.size === 0) return { vouchers, byId };

    // Which ledgers / items the old and new versions touch.
    const ledgersHit = new Set<string>();
    const itemsHit = new Set<string>();
    for (const id of gone) {
      const old = prev.voucherById.get(id);
      if (!old) continue;
      for (const e of old.data.ledgerEntries) ledgersHit.add(e.ledgerId);
      for (const e of old.data.inventoryEntries) if (e.stockItemId) itemsHit.add(e.stockItemId);
    }
    const freshPosts = new Map<string, Posting[]>();
    const freshMoves = new Map<string, StockMove[]>();
    for (const v of sortedChanged) {
      this.entriesOf(
        v,
        (ledgerId, p) => {
          ledgersHit.add(ledgerId);
          push(freshPosts, ledgerId, p);
        },
        (itemId, m) => {
          itemsHit.add(itemId);
          push(freshMoves, itemId, m);
        },
      );
    }
    // Postings follow voucher order; a voucher's own entries keep their order.
    const byVoucher = (a: { voucherId: string }, b: { voucherId: string }) =>
      a.voucherId === b.voucherId ? 0 : compareVouchers(byId.get(a.voucherId)!, byId.get(b.voucherId)!);
    for (const ledgerId of ledgersHit) {
      const old = prev.postings.get(ledgerId)?.list ?? [];
      const merged = gone.size ? old.filter((p) => !gone.has(p.voucherId)) : old.slice();
      for (const p of freshPosts.get(ledgerId) ?? []) merged.splice(upperBound(merged, p, byVoucher), 0, p);
      if (merged.length === 0) this.postings.delete(ledgerId);
      else this.postings.set(ledgerId, fillPrefix({ list: merged, prefix: [], dr: [], cr: [] }));
    }
    for (const itemId of itemsHit) {
      const old = prev.stockMoves.get(itemId) ?? [];
      const merged = gone.size ? old.filter((m) => !gone.has(m.voucherId)) : old.slice();
      for (const m of freshMoves.get(itemId) ?? []) merged.splice(upperBound(merged, m, byVoucher), 0, m);
      if (merged.length === 0) this.stockMoves.delete(itemId);
      else this.stockMoves.set(itemId, merged);
    }
    return { vouchers, byId };
  }

  /** Memoise a derived value on this Books. */
  memo<T>(key: string, compute: () => T): T {
    if (this.memoCache.has(key)) return this.memoCache.get(key) as T;
    const value = compute();
    this.memoCache.set(key, value);
    return value;
  }

  /* --------------------------------------------------------------- basics */

  get data(): Company {
    return this.company.data;
  }

  get booksFrom(): ISODate {
    return this.company.data.booksFrom;
  }

  baseOf(v: R<'voucher'>): VoucherBase {
    return this.voucherTypes.get(v.data.voucherTypeId)?.data.base ?? 'Journal';
  }

  voucherTypeName(v: R<'voucher'>): string {
    return this.voucherTypes.get(v.data.voucherTypeId)?.data.name ?? '';
  }

  postsToAccounts(v: R<'voucher'>, base = this.baseOf(v)): boolean {
    return (
      ACCOUNTING_BASES.has(base) && !v.data.isOptional && !v.data.isCancelled && !this.isPendingPostDated(v)
    );
  }

  movesStock(v: R<'voucher'>, base = this.baseOf(v)): boolean {
    return STOCK_BASES.has(base) && !v.data.isOptional && !v.data.isCancelled && !this.isPendingPostDated(v);
  }

  /**
   * Post-dated (Ctrl+T) voucher whose date has not come yet: like TallyPrime it stays out of
   * the books (listed only under Post-Dated Vouchers) and counts as regular from its date on.
   */
  isPendingPostDated(v: R<'voucher'>): boolean {
    return Boolean(v.data.isPostDated) && v.data.date > this.today;
  }

  groupByName(name: string): R<'group'> | undefined {
    return this.groupNameIndex.get(name.toLowerCase());
  }

  ledgerByName(name: string): R<'ledger'> | undefined {
    return this.ledgerNameIndex.get(name.toLowerCase());
  }

  /** Every ledger id sorted by name (memoised, and carried over while the ledgers don't change). */
  ledgerIdsByName(): readonly string[] {
    if (!this.sortedLedgerIds) {
      const collator = new Intl.Collator();
      this.sortedLedgerIds = [...this.ledgers.values()]
        .sort((a, b) => collator.compare(a.data.name, b.data.name))
        .map((l) => l.id);
    }
    return this.sortedLedgerIds;
  }

  profitLossLedger(): R<'ledger'> | undefined {
    return this.memo('pl-ledger', () => {
      for (const l of this.ledgers.values()) if (l.data.special === 'profit-loss') return l;
      return undefined;
    });
  }

  private groupSort(a: string, b: string): number {
    const ga = this.groups.get(a)!.data;
    const gb = this.groups.get(b)!.data;
    return ga.name.localeCompare(gb.name);
  }

  /** The primary (top-level) group of a group. */
  primaryOf(groupId: string | null | undefined): R<'group'> | undefined {
    if (!groupId) return undefined;
    const cached = this.primaryCache.get(groupId);
    if (cached) return cached;
    let g = this.groups.get(groupId);
    const seen = new Set<string>();
    while (g && g.data.parentId && !seen.has(g.id)) {
      seen.add(g.id);
      const parent = this.groups.get(g.data.parentId);
      if (!parent) break;
      g = parent;
    }
    if (g) this.primaryCache.set(groupId, g);
    return g;
  }

  natureOf(groupId: string | null | undefined): GroupNature | undefined {
    return this.primaryOf(groupId)?.data.nature;
  }

  /** Revenue (P&L) group? */
  isRevenueGroup(groupId: string | null | undefined): boolean {
    const n = this.natureOf(groupId);
    return n === 'income' || n === 'expenses';
  }

  affectsGrossProfit(groupId: string | null | undefined): boolean {
    return Boolean(this.primaryOf(groupId)?.data.affectsGrossProfit);
  }

  /** Is `groupId` equal to or nested under the group named `ancestorName`? */
  isUnder(groupId: string | null | undefined, ancestorName: string): boolean {
    const target = this.groupByName(ancestorName);
    if (!target || !groupId) return false;
    let g = this.groups.get(groupId);
    const seen = new Set<string>();
    while (g && !seen.has(g.id)) {
      if (g.id === target.id) return true;
      seen.add(g.id);
      g = g.data.parentId ? this.groups.get(g.data.parentId) : undefined;
    }
    return false;
  }

  ledgerUnder(ledgerId: string | null | undefined, groupName: string): boolean {
    const l = ledgerId ? this.ledgers.get(ledgerId) : undefined;
    return Boolean(l && this.isUnder(l.data.groupId, groupName));
  }

  /** Group ids of the whole subtree rooted at groupId (inclusive). */
  subtree(groupId: string): string[] {
    const out: string[] = [];
    const walk = (id: string) => {
      out.push(id);
      for (const c of this.groupChildren.get(id) ?? []) walk(c);
    };
    walk(groupId);
    return out;
  }

  /** All ledger ids in the subtree of a group. */
  ledgersUnder(groupId: string): string[] {
    return this.ledgersUnderShared(groupId).slice();
  }

  /** ledgersUnder without the defensive copy (internal hot paths). */
  private ledgersUnderShared(groupId: string): readonly string[] {
    return this.memo(`lu|${groupId}`, () =>
      this.subtree(groupId).flatMap((g) => this.groupLedgers.get(g) ?? []),
    );
  }

  /** "Current Assets → Sundry Debtors" path names (primary first). */
  groupPath(groupId: string | null | undefined): string[] {
    const out: string[] = [];
    let g = groupId ? this.groups.get(groupId) : undefined;
    const seen = new Set<string>();
    while (g && !seen.has(g.id)) {
      seen.add(g.id);
      out.unshift(g.data.name);
      g = g.data.parentId ? this.groups.get(g.data.parentId) : undefined;
    }
    return out;
  }

  /* ------------------------------------------------------- ledger balances */

  /** Opening balance as entered in the master (revenue ledgers carry none). */
  ledgerMasterOpening(ledgerId: string): number {
    const l = this.ledgers.get(ledgerId);
    if (!l || this.isRevenueGroup(l.data.groupId)) return 0;
    return round2(l.data.openingBalance || 0);
  }

  /** Sum of postings with date ≤ `upto` (inclusive). */
  private postedUpto(ledgerId: string, upto: ISODate | null): number {
    const p = this.postings.get(ledgerId);
    if (!p || p.list.length === 0) return 0;
    if (upto === null) return 0;
    // binary search last index with date <= upto
    let lo = 0;
    let hi = p.list.length - 1;
    let idx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (p.list[mid]!.date <= upto) {
        idx = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return idx < 0 ? 0 : p.prefix[idx]!;
  }

  /** Closing balance of a ledger as at `date` (inclusive). Revenue ledgers: from books beginning. */
  ledgerBalance(ledgerId: string, date: ISODate): number {
    const cacheKey = `${ledgerId}|${date}`;
    const hit = this.balanceCache.get(cacheKey);
    if (hit !== undefined) return hit;
    const v = round2(this.ledgerMasterOpening(ledgerId) + this.postedUpto(ledgerId, date));
    this.balanceCache.set(cacheKey, v);
    return v;
  }

  /** Opening / debit / credit / closing for a period. */
  ledgerPeriod(ledgerId: string, from: ISODate, to: ISODate): PeriodBalance {
    const p = this.postings.get(ledgerId);
    const opening = round2(this.ledgerMasterOpening(ledgerId) + this.postedUpto(ledgerId, addDays(from, -1)));
    let debit = 0;
    let credit = 0;
    if (p && p.list.length) {
      // Running totals: postings with from ≤ date ≤ to are the index range [a, b).
      const a = countBefore(p.list, from);
      const b = countUpto(p.list, to);
      if (b > a) {
        debit = round2(p.dr[b - 1]! - (a > 0 ? p.dr[a - 1]! : 0));
        credit = round2(p.cr[b - 1]! - (a > 0 ? p.cr[a - 1]! : 0));
      }
    }
    return { opening, debit, credit, closing: round2(opening + debit - credit) };
  }

  /** Postings of a ledger inside a period (date order). */
  ledgerPostings(ledgerId: string, from?: ISODate, to?: ISODate): Posting[] {
    const list = this.postings.get(ledgerId)?.list ?? [];
    if (!from && !to) return list;
    return list.filter((x) => (!from || x.date >= from) && (!to || x.date <= to));
  }

  /**
   * Period balance used by statements: BS ledgers carry their opening; revenue ledgers
   * only count movements inside the period (their history is in Profit & Loss A/c).
   */
  statementBalance(ledgerId: string, from: ISODate, to: ISODate): PeriodBalance {
    const l = this.ledgers.get(ledgerId);
    if (!l) return EMPTY;
    const bal = this.ledgerPeriod(ledgerId, from, to);
    if (this.isRevenueGroup(l.data.groupId)) {
      return { opening: 0, debit: bal.debit, credit: bal.credit, closing: round2(bal.debit - bal.credit) };
    }
    return bal;
  }

  /** Aggregate a group's subtree. */
  groupPeriod(groupId: string, from: ISODate, to: ISODate): PeriodBalance {
    const b = this.memo(`gp|${groupId}|${from}|${to}`, () => {
      let opening = 0;
      let debit = 0;
      let credit = 0;
      for (const id of this.ledgersUnderShared(groupId)) {
        const x = this.statementBalance(id, from, to);
        opening += x.opening;
        debit += x.debit;
        credit += x.credit;
      }
      opening = round2(opening);
      debit = round2(debit);
      credit = round2(credit);
      return { opening, debit, credit, closing: round2(opening + debit - credit) };
    });
    return { ...b };
  }

  /** Closing of a group (signed). */
  groupClosing(groupId: string, from: ISODate, to: ISODate): number {
    return this.groupPeriod(groupId, from, to).closing;
  }

  /* --------------------------------------------------------------- stock */

  stockMovesOf(itemId: string, from?: ISODate, to?: ISODate): StockMove[] {
    const list = this.stockMoves.get(itemId) ?? [];
    if (!from && !to) return list;
    return list.filter((m) => (!from || m.date >= from) && (!to || m.date <= to));
  }

  /**
   * Stock position of an item as at `date` (inclusive), optionally for one godown.
   * Valuation: weighted average cost of opening + all inwards up to the date
   * (TallyPrime's default "Avg. Cost"), applied to the closing quantity.
   */
  stockBalance(itemId: string, date: ISODate, godownId?: string | null): StockBalance {
    const key = `sb|${itemId}|${date}|${godownId === undefined ? '*' : (godownId ?? '-')}`;
    return { ...this.memo(key, () => this.computeStockBalance(itemId, date, godownId)) };
  }

  private computeStockBalance(itemId: string, date: ISODate, godownId?: string | null): StockBalance {
    const item = this.stockItems.get(itemId);
    if (!item) return { qty: 0, rate: 0, value: 0, inQty: 0, inValue: 0, outQty: 0, outValue: 0 };
    const d = item.data;
    // Job work in (job-work): all-godown totals leave out the principal's stock held with us.
    const notOurs = godownId === undefined ? this.notOurGodowns() : null;
    const openingInGodown =
      (godownId === undefined ||
        (d.openingGodownId ?? null) === godownId ||
        (!d.openingGodownId && this.isMainGodown(godownId))) &&
      !(notOurs && d.openingGodownId && notOurs.has(d.openingGodownId));
    let qty = openingInGodown ? d.openingQty || 0 : 0;
    let inQty = qty;
    let inValue = openingInGodown ? d.openingValue || 0 : 0;
    let outQty = 0;
    let outValue = 0;
    // All godowns: keep quantity per godown, so a Physical Stock count replaces only its godown's.
    const perGodown = godownId === undefined ? new Map<string, number>() : null;
    const gkey = (g: string | null | undefined) => (g && !this.isMainGodown(g) ? g : '');
    if (perGodown && qty) perGodown.set(gkey(d.openingGodownId), qty);
    // Opening split over godowns / batches (company-tools: Split Company Data).
    if (d.openingAllocations?.length) {
      qty = 0;
      inValue = 0;
      perGodown?.clear();
      for (const a of d.openingAllocations) {
        const g = a.godownId ?? null;
        const here =
          godownId === undefined
            ? !(notOurs && g && notOurs.has(g))
            : g === godownId || (!g && this.isMainGodown(godownId));
        if (!here) continue;
        qty += a.qty || 0;
        inValue += a.value || 0;
        if (perGodown) perGodown.set(gkey(g), (perGodown.get(gkey(g)) ?? 0) + (a.qty || 0));
      }
      inQty = qty;
    }
    for (const m of this.stockMoves.get(itemId) ?? []) {
      if (m.date > date) break;
      if (godownId !== undefined && (m.godownId ?? null) !== godownId) continue;
      if (notOurs && m.godownId && notOurs.has(m.godownId)) continue;
      if (m.physical !== undefined) {
        let diff: number;
        if (perGodown) {
          const k = gkey(m.godownId);
          diff = m.physical - (perGodown.get(k) ?? 0);
          perGodown.set(k, m.physical);
          qty += diff;
        } else {
          diff = m.physical - qty;
          qty = m.physical;
        }
        if (diff > 0) inQty += diff;
        else outQty -= diff;
        continue;
      }
      if (perGodown) {
        const k = gkey(m.godownId);
        perGodown.set(k, (perGodown.get(k) ?? 0) + m.qty);
      }
      qty += m.qty;
      if (m.qty > 0) {
        inQty += m.qty;
        inValue += m.inValue;
      } else {
        outQty -= m.qty;
        outValue += m.outValue;
      }
    }
    // Inward lines without a rate (free / transfers) should not drag the average to zero.
    const rate = inQty > 0 && inValue > 0 ? inValue / inQty : d.openingRate || d.standardCost || 0;
    const value = round2(qty * rate);
    return {
      qty: roundTo(qty, 4),
      rate: roundTo(rate, 4),
      value: qty === 0 ? 0 : value,
      inQty: roundTo(inQty, 4),
      inValue: round2(inValue),
      outQty: roundTo(outQty, 4),
      outValue: round2(outValue),
    };
  }

  private isMainGodown(godownId: string | null): boolean {
    if (godownId === null) return true;
    return this.godowns.get(godownId)?.data.name === 'Main Location';
  }

  /** Godowns marked "Third party stock with us" (job work in: not our stock), or null when none. */
  notOurGodowns(): ReadonlySet<string> | null {
    return this.memo('jw|not-ours', () => {
      let out: Set<string> | null = null;
      for (const g of this.godowns.values()) if (g.data.thirdPartyWithUs) (out ??= new Set()).add(g.id);
      return out;
    });
  }

  /** Total value of stock as at `date` (all items). */
  stockValue(date: ISODate): number {
    if (!this.company.data.features.inventory) return 0;
    return this.memo(`sv|${date}`, () => {
      let total = 0;
      for (const id of this.stockItems.keys()) total += this.stockBalance(id, date).value;
      return round2(total);
    });
  }

  /** Sum of item opening values (as on books beginning). */
  openingStockMaster(): number {
    let total = 0;
    for (const i of this.stockItems.values()) total += i.data.openingValue || 0;
    return round2(total);
  }

  /**
   * Closing stock as at date (inventory valuation when accounts are integrated with
   * inventory). Ledgers under Stock-in-Hand behave like ordinary asset ledgers.
   */
  closingStock(date: ISODate): number {
    return this.company.data.features.integrateInventory ? this.stockValue(date) : 0;
  }

  /** Opening stock for a period starting `from`. */
  openingStock(from: ISODate): number {
    if (!this.company.data.features.integrateInventory) return 0;
    if (from <= this.booksFrom) return this.openingStockMaster();
    return this.closingStock(addDays(from, -1));
  }

  /* ------------------------------------------------------------ statements */

  /** Signed sum (+Dr) of revenue movements in the period, split for the P&L. */
  private revenueTotals(from: ISODate, to: ISODate) {
    let trading = 0; // gross-profit groups
    let other = 0;
    for (const l of this.ledgers.values()) {
      if (!this.isRevenueGroup(l.data.groupId)) continue;
      const b = this.statementBalance(l.id, from, to).closing;
      if (this.affectsGrossProfit(l.data.groupId)) trading += b;
      else other += b;
    }
    return { trading: round2(trading), other: round2(other) };
  }

  /**
   * Profit & Loss for a period. Signed results as positive numbers for display:
   * grossProfit > 0 is profit, < 0 loss; same for netProfit.
   */
  profitAndLoss(
    from: ISODate,
    to: ISODate,
  ): { openingStock: number; closingStock: number; grossProfit: number; netProfit: number } {
    return { ...this.memo(`pl|${from}|${to}`, () => this.computeProfitAndLoss(from, to)) };
  }

  private computeProfitAndLoss(from: ISODate, to: ISODate) {
    const openingStock = this.openingStock(from);
    const closingStock = this.closingStock(to);
    const { trading, other } = this.revenueTotals(from, to);
    // Trading A/c signed (+Dr): opening stock Dr, closing stock Cr.
    const tradingSigned = round2(trading + openingStock - closingStock);
    const grossProfit = round2(-tradingSigned);
    const netProfit = round2(grossProfit - other);
    return { openingStock, closingStock, grossProfit, netProfit };
  }

  /** Net profit from books beginning up to `to` (used for the Balance Sheet). */
  netProfitSinceBooksFrom(to: ISODate): number {
    return this.profitAndLoss(this.booksFrom, to).netProfit;
  }

  /** Σ ledger openings (+Dr) + opening stock — non-zero means the opening Trial Balance doesn't agree. */
  openingDifference(): number {
    let t = 0;
    for (const l of this.ledgers.values()) t += this.ledgerMasterOpening(l.id);
    const stock = this.company.data.features.integrateInventory ? this.openingStockMaster() : 0;
    return round2(t + stock);
  }

  /**
   * Profit & Loss A/c balance (signed, +Dr) as at `date`: the P&L ledger itself
   * (master opening + any postings) minus all profit earned from books beginning
   * up to that date.
   */
  profitLossBalance(date: ISODate): number {
    const pl = this.profitLossLedger();
    const ledger = pl ? this.ledgerBalance(pl.id, date) : 0;
    const profit = date >= this.booksFrom ? this.profitAndLoss(this.booksFrom, date).netProfit : 0;
    return round2(ledger - profit);
  }

  /* --------------------------------------------------------------- helpers */

  /** Party/first-ledger name used as "Particulars" in Day Book & registers. */
  particularsOf(v: R<'voucher'>): string {
    const party = v.data.partyLedgerId ? this.ledgers.get(v.data.partyLedgerId) : undefined;
    if (party) return party.data.name;
    const first = v.data.ledgerEntries[0];
    if (first) return this.ledgers.get(first.ledgerId)?.data.name ?? '';
    const inv = v.data.inventoryEntries[0];
    if (inv) return this.stockItems.get(inv.stockItemId)?.data.name ?? '';
    return '';
  }

  /** Debit and credit totals of a voucher. */
  voucherTotals(v: R<'voucher'>): { debit: number; credit: number } {
    let debit = 0;
    let credit = 0;
    for (const e of v.data.ledgerEntries) {
      if (e.amount > 0) debit += e.amount;
      else credit -= e.amount;
    }
    return { debit: round2(debit), credit: round2(credit) };
  }

  /** Voucher amount (the larger of debit/credit, or inventory value for stock-only vouchers). */
  voucherAmount(v: R<'voucher'>): number {
    const t = this.voucherTotals(v);
    const amt = Math.max(t.debit, t.credit);
    if (amt) return amt;
    return round2(v.data.inventoryEntries.reduce((s, e) => s + (e.amount || 0), 0));
  }

  /** Vouchers in a period (date order), optionally only some bases. */
  vouchersIn(from: ISODate, to: ISODate, bases?: ReadonlySet<VoucherBase> | VoucherBase[]): R<'voucher'>[] {
    const set = bases ? new Set(bases) : null;
    const list = this.vouchers;
    // Vouchers are date-sorted: binary search the first one on/after `from`.
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid]!.data.date < from) lo = mid + 1;
      else hi = mid;
    }
    const out: R<'voucher'>[] = [];
    for (let i = lo; i < list.length; i++) {
      const v = list[i]!;
      if (v.data.date > to) break;
      if (!set || set.has(this.baseOf(v))) out.push(v);
    }
    return out;
  }

  /** The next automatic number for a voucher type (max numeric + 1, at least the starting number). */
  nextVoucherNumber(voucherTypeId: string): string {
    const vt = this.voucherTypes.get(voucherTypeId);
    const max = this.memo(`nvn|${voucherTypeId}`, () => {
      let m = (vt?.data.startingNumber ?? 1) - 1;
      for (const v of this.vouchers) {
        if (v.data.voucherTypeId !== voucherTypeId) continue;
        const n = numericPartOf(v.data.number, vt?.data.prefix, vt?.data.suffix);
        if (Number.isFinite(n) && n > m) m = n;
      }
      return m;
    });
    const n = String(max + 1).padStart(vt?.data.numberWidth ?? 0, '0');
    return `${vt?.data.prefix ?? ''}${n}${vt?.data.suffix ?? ''}`;
  }

  unitSymbol(unitId: string | null | undefined): string {
    if (!unitId) return '';
    return this.units.get(unitId)?.data.symbol ?? '';
  }

  unitDecimals(unitId: string | null | undefined): number {
    if (!unitId) return 0;
    return this.units.get(unitId)?.data.decimals ?? 0;
  }

  /** Stock group id → child stock group ids ('' → top level). */
  stockGroupChildren(): Map<string, string[]> {
    const out = new Map<string, string[]>();
    for (const g of this.stockGroups.values()) push(out, g.data.parentId ?? '', g.id);
    for (const list of out.values())
      list.sort((a, b) =>
        this.stockGroups.get(a)!.data.name.localeCompare(this.stockGroups.get(b)!.data.name),
      );
    return out;
  }

  /** Items directly under a stock group ('' → Primary). */
  itemsInStockGroup(groupId: string): string[] {
    const out: string[] = [];
    for (const i of this.stockItems.values()) if ((i.data.groupId ?? '') === groupId) out.push(i.id);
    return out.sort((a, b) =>
      this.stockItems.get(a)!.data.name.localeCompare(this.stockItems.get(b)!.data.name),
    );
  }
}

/**
 * The running number inside a voucher number: strip the type's own prefix/suffix (which may
 * contain digits, e.g. "INV/24-25/"), else fall back to the LAST run of digits. NaN when none.
 */
export function numericPartOf(num: string, prefix?: string, suffix?: string): number {
  let s = num;
  if (prefix && s.startsWith(prefix)) s = s.slice(prefix.length);
  if (suffix && s.endsWith(suffix) && s.length > suffix.length) s = s.slice(0, s.length - suffix.length);
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  const m = /(\d+)\D*$/.exec(s);
  return m ? parseInt(m[1]!, 10) : NaN;
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function compareVouchers(a: R<'voucher'>, b: R<'voucher'>): number {
  return compareKeyed(a, b, parseInt(a.data.number, 10), parseInt(b.data.number, 10));
}

/** Date, then voucher number (numeric), then entry time, then id (so the order is total and stable). */
function compareKeyed(a: R<'voucher'>, b: R<'voucher'>, na: number, nb: number): number {
  if (a.data.date !== b.data.date) return a.data.date < b.data.date ? -1 : 1;
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
  const c = (a.data.createdAt ?? '').localeCompare(b.data.createdAt ?? '');
  if (c) return c;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Sorted copy (voucher numbers parsed once, not on every comparison). */
function sortVouchers(list: readonly R<'voucher'>[]): R<'voucher'>[] {
  const keyed = list.map((v) => ({ v, n: parseInt(v.data.number, 10) }));
  keyed.sort((x, y) => compareKeyed(x.v, y.v, x.n, y.n));
  return keyed.map((k) => k.v);
}

/** Same ids with the very same data objects (rows re-saved without changes keep their data). */
function sameData<T extends { data: unknown }>(
  a: ReadonlyMap<string, T>,
  b: ReadonlyMap<string, T>,
): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const [id, r] of b) if (a.get(id)?.data !== r.data) return false;
  return true;
}

function fillPrefix(p: PostingIndex): PostingIndex {
  const n = p.list.length;
  p.prefix = new Array<number>(n);
  p.dr = new Array<number>(n);
  p.cr = new Array<number>(n);
  let run = 0;
  let dr = 0;
  let cr = 0;
  for (let i = 0; i < n; i++) {
    const a = p.list[i]!.amount;
    run = round2(run + a);
    if (a > 0) dr = round2(dr + a);
    else cr = round2(cr - a);
    p.prefix[i] = run;
    p.dr[i] = dr;
    p.cr[i] = cr;
  }
  return p;
}

/** First index whose element sorts at or after `x`. */
function lowerBound<T>(arr: readonly T[], x: T, cmp: (a: T, b: T) => number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cmp(arr[mid]!, x) < 0) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** First index whose element sorts after `x` (insert position keeping equal elements first). */
function upperBound<T>(arr: readonly T[], x: T, cmp: (a: T, b: T) => number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cmp(arr[mid]!, x) <= 0) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Number of postings dated before `date`. */
function countBefore(list: readonly { date: ISODate }[], date: ISODate): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid]!.date < date) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Number of postings dated on or before `date`. */
function countUpto(list: readonly { date: ISODate }[], date: ISODate): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid]!.date <= date) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/* --------------------------------------------------------------- memoised -- */

const cache = new WeakMap<
  TallyStore,
  Map<string, { version: number; slices: readonly unknown[]; books: Books }>
>();

/**
 * The company's record lists, one per kind. The store hands out the same array until
 * that slice changes, so comparing them tells whether THIS company changed — changes
 * elsewhere (other companies, sync bookkeeping) don't rebuild its Books.
 */
function companySlices(store: TallyStore, companyId: string): readonly unknown[] {
  return KINDS.map((kind) => store.list(companyId, kind));
}

function sameSlices(a: readonly unknown[], b: readonly unknown[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Forget a company's cached Books (Rewrite Data, Ctrl+Alt+R): the next getBooks builds them from scratch. */
export function dropBooks(store: TallyStore, companyId: string): void {
  cache.get(store)?.delete(companyId);
}

/**
 * Books for a company, rebuilt only when that company's records changed — and then
 * incrementally from the previous Books when only a few vouchers changed.
 */
export function getBooks(store: TallyStore, companyId: string): Books {
  let perStore = cache.get(store);
  if (!perStore) {
    perStore = new Map();
    cache.set(store, perStore);
  }
  const hit = perStore.get(companyId);
  if (hit && hit.version === store.version) return hit.books;
  const slices = companySlices(store, companyId);
  if (hit && sameSlices(hit.slices, slices) && store.get(companyId) === hit.books.company) {
    hit.version = store.version;
    return hit.books;
  }
  const books = new Books(store, companyId, hit?.books);
  perStore.set(companyId, { version: store.version, slices, books });
  return books;
}

const lastDateCache = new WeakMap<readonly unknown[], ISODate | null>();

/**
 * Date of the company's last voucher without building its Books (Gateway "Date of
 * Last Entry" on a cold start). Memoised per voucher list.
 */
export function lastVoucherDate(store: TallyStore, companyId: string): ISODate | undefined {
  const list = store.list(companyId, 'voucher');
  let last = lastDateCache.get(list);
  if (last === undefined) {
    last = null;
    for (const v of list) if (last === null || v.data.date > last) last = v.data.date;
    lastDateCache.set(list, last);
  }
  return last ?? undefined;
}

/**
 * Build (or bring up to date) a company's Books when the browser is idle, so the
 * first report after a cold start or a big import opens at once.
 */
export function prewarmBooks(store: TallyStore, companyId: string | null | undefined): () => void {
  if (!companyId || typeof window === 'undefined') return () => undefined;
  const run = () => {
    try {
      if (store.get(companyId)) getBooks(store, companyId);
    } catch {
      // the screen that needs it will report the problem
    }
  };
  const w = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (w.requestIdleCallback && w.cancelIdleCallback) {
    const id = w.requestIdleCallback(run, { timeout: 1500 });
    return () => w.cancelIdleCallback!(id);
  }
  const t = setTimeout(run, 200);
  return () => clearTimeout(t);
}

export type { Group, Ledger, StockItem, StockGroup, StockCategory, Unit, Godown, Voucher, VoucherType };
