/**
 * Pure report logic for the "books" reports (Day Book, registers, Cash/Bank,
 * outstandings, exception reports, statistics, list of accounts). No React —
 * covered by tests/unit/tally-books-reports.test.ts.
 *
 * Sign convention: +Dr / −Cr (like the engine). A Day Book line shows the
 * voucher amount in the Debit column when its "Particulars" ledger is debited.
 */
import type { Books } from '@/lib/tally/engine/books';
import { onAccountTotal, pendingBills } from '@/lib/tally/engine/bills';
import {
  addDays,
  addMonths,
  daysBetween,
  endOfMonth,
  formatDrCr,
  formatQty,
  monthsOfPeriod,
  parseISO,
  round2,
  roundTo,
  startOfMonth,
} from '@/lib/tally/format';
import type { ISODate, LedgerEntry, TallyRecord, VoucherBase } from '@/lib/tally/types';

type V = TallyRecord<'voucher'>;

/* --------------------------------------------------------------- day book */

const CASH_BANK_GROUPS = ['Cash-in-Hand', 'Bank Accounts', 'Bank OD A/c'] as const;

/** Bases whose item-only value (no ledger lines) prints in the Debit column. */
const DEBIT_SIDE_BASES: ReadonlySet<VoucherBase> = new Set<VoucherBase>([
  'Sales Order',
  'Delivery Note',
  'Rejections Out',
  'Job Work In Order',
]);
/** Bases whose item-only value prints in the Credit column. */
const CREDIT_SIDE_BASES: ReadonlySet<VoucherBase> = new Set<VoucherBase>([
  'Purchase Order',
  'Receipt Note',
  'Rejections In',
  'Job Work Out Order',
]);

export interface DayBookLine {
  voucherId: string;
  date: ISODate;
  particulars: string;
  /** Ledger shown as Particulars (null when it is an item or nothing). */
  particularsLedgerId: string | null;
  /** Entry id of that ledger line (excluded from the detailed lines). */
  particularsEntryId: string | null;
  typeName: string;
  base: VoucherBase;
  number: string;
  /** Amount in the Debit Amount column (0 → blank). */
  debit: number;
  credit: number;
  /** Inventory-only vouchers: formatted quantities ("100 Pcs"). */
  inQty: string;
  outQty: string;
  cancelled: boolean;
  optional: boolean;
  postDated: boolean;
  narration: string;
}

export function isCashBankLedger(books: Books, ledgerId: string | null | undefined): boolean {
  if (!ledgerId) return false;
  return CASH_BANK_GROUPS.some((g) => books.ledgerUnder(ledgerId, g));
}

/** The ledger line printed as "Particulars" in Day Book / registers. */
export function particularsEntry(books: Books, v: V): LedgerEntry | undefined {
  const entries = v.data.ledgerEntries.filter((e) => e.ledgerId);
  if (!entries.length) return undefined;
  const base = books.baseOf(v);
  const account = v.data.partyLedgerId ?? null;
  if (base === 'Payment' || base === 'Receipt' || base === 'Contra') {
    // Single entry: the "Account" is the cash/bank side; Particulars is the other side.
    if (account && (isCashBankLedger(books, account) || base === 'Contra')) {
      return entries.find((e) => e.ledgerId !== account) ?? entries[0];
    }
  }
  if (account) {
    const pe = entries.find((e) => e.ledgerId === account);
    if (pe) return pe;
  }
  return entries[0];
}

function qtyText(books: Books, v: V, inward: boolean): string {
  let qty = 0;
  let unitId: string | null | undefined;
  let mixed = false;
  let decimals = 0;
  for (const e of v.data.inventoryEntries) {
    if (!e.stockItemId || e.inward !== inward || !e.qty) continue;
    qty += e.qty;
    const u = books.stockItems.get(e.stockItemId)?.data.unitId ?? null;
    if (unitId === undefined) unitId = u;
    else if (unitId !== u) mixed = true;
    decimals = Math.max(decimals, books.unitDecimals(u));
  }
  if (!qty) return '';
  return formatQty(roundTo(qty, 4), mixed ? undefined : books.unitSymbol(unitId), decimals);
}

/** One Day Book line for a voucher. */
export function dayBookLine(books: Books, v: V): DayBookLine {
  const base = books.baseOf(v);
  const d = v.data;
  const line: DayBookLine = {
    voucherId: v.id,
    date: d.date,
    particulars: '',
    particularsLedgerId: null,
    particularsEntryId: null,
    typeName: books.voucherTypeName(v),
    base,
    number: d.number,
    debit: 0,
    credit: 0,
    inQty: '',
    outQty: '',
    cancelled: Boolean(d.isCancelled),
    optional: Boolean(d.isOptional),
    postDated: Boolean(d.isPostDated),
    narration: d.narration ?? '',
  };
  const pe = particularsEntry(books, v);
  if (pe) {
    line.particularsLedgerId = pe.ledgerId;
    line.particularsEntryId = pe.id;
    line.particulars = books.ledgers.get(pe.ledgerId)?.data.name ?? '';
  } else {
    const party = d.partyLedgerId ? books.ledgers.get(d.partyLedgerId) : undefined;
    if (party) {
      line.particulars = party.data.name;
      line.particularsLedgerId = party.id;
    } else {
      const inv = d.inventoryEntries.find((e) => e.stockItemId);
      line.particulars = inv ? (books.stockItems.get(inv.stockItemId)?.data.name ?? '') : '';
    }
  }
  if (line.cancelled) return line;

  const totals = books.voucherTotals(v);
  const amount = Math.max(totals.debit, totals.credit);
  if (pe && amount) {
    if (pe.amount < 0) line.credit = amount;
    else line.debit = amount;
    return line;
  }
  const value = round2(d.inventoryEntries.reduce((s, e) => s + (e.amount || 0), 0));
  if (value && DEBIT_SIDE_BASES.has(base)) line.debit = value;
  else if (value && CREDIT_SIDE_BASES.has(base)) line.credit = value;
  else {
    line.inQty = qtyText(books, v, true);
    line.outQty = qtyText(books, v, false);
  }
  return line;
}

export interface DetailLine {
  /** 'ledger' | 'item' | 'bill' | 'narration'. */
  type: 'ledger' | 'item' | 'bill' | 'narration';
  name: string;
  /** Amount / quantity text in the sub-column. */
  text: string;
}

/** Lines shown under a voucher in Detailed (Alt+F1 / Alt+F5) mode. */
export function voucherDetailLines(
  books: Books,
  v: V,
  opts: { inventory?: boolean; billWise?: boolean; narration?: boolean; skipEntryId?: string | null } = {},
): DetailLine[] {
  const out: DetailLine[] = [];
  const d = v.data;
  for (const e of d.ledgerEntries) {
    if (!e.ledgerId || e.id === opts.skipEntryId) continue;
    out.push({
      type: 'ledger',
      name: books.ledgers.get(e.ledgerId)?.data.name ?? '',
      text: formatDrCr(e.amount),
    });
    if (opts.billWise) {
      for (const a of e.billAllocations ?? []) {
        const label =
          a.type === 'new'
            ? 'New Ref'
            : a.type === 'agst'
              ? 'Agst Ref'
              : a.type === 'advance'
                ? 'Advance'
                : 'On Account';
        out.push({ type: 'bill', name: `${label} ${a.name ?? ''}`.trim(), text: formatDrCr(a.amount) });
      }
    }
  }
  const showItems = opts.inventory || d.ledgerEntries.length === 0;
  if (showItems) {
    for (const e of d.inventoryEntries) {
      if (!e.stockItemId) continue;
      const item = books.stockItems.get(e.stockItemId);
      const unit = books.unitSymbol(item?.data.unitId);
      const qty = formatQty(e.qty, unit, books.unitDecimals(item?.data.unitId));
      out.push({
        type: 'item',
        name: item?.data.name ?? '',
        text: e.amount ? `${qty}  ${formatDrCr(e.inward ? e.amount : -e.amount)}` : qty,
      });
    }
  }
  if (opts.narration && d.narration) out.push({ type: 'narration', name: d.narration, text: '' });
  return out;
}

/* -------------------------------------------------------------- registers */

/** Voucher bases that carry values (Debit / Credit / Closing columns in registers). */
export const VALUED_BASES: ReadonlySet<VoucherBase> = new Set<VoucherBase>([
  'Contra',
  'Payment',
  'Receipt',
  'Journal',
  'Sales',
  'Purchase',
  'Credit Note',
  'Debit Note',
  'Memorandum',
  'Reversing Journal',
  ...DEBIT_SIDE_BASES,
  ...CREDIT_SIDE_BASES,
]);

/** "Optional" is a pseudo-base: every optional voucher, whatever its type. */
export type RegisterBase = VoucherBase | 'Optional';

export interface RegisterSpec {
  base?: RegisterBase;
  voucherTypeId?: string;
}

export function registerTitle(books: Books | null, spec: RegisterSpec): string {
  if (spec.voucherTypeId && books) {
    const vt = books.voucherTypes.get(spec.voucherTypeId);
    if (vt) return `${vt.data.name} Register`;
  }
  switch (spec.base) {
    case 'Sales Order':
      return 'Sales Order Book';
    case 'Purchase Order':
      return 'Purchase Order Book';
    case 'Optional':
      return 'Optional Vouchers';
    case 'Stock Journal':
      return 'Stock Journal Register';
    case undefined:
      return 'Voucher Register';
    default:
      return `${spec.base} Register`;
  }
}

/** Predicate for the vouchers of a register. */
export function registerFilter(books: Books, spec: RegisterSpec): (v: V) => boolean {
  if (spec.voucherTypeId) return (v) => v.data.voucherTypeId === spec.voucherTypeId;
  if (spec.base === 'Optional') return (v) => Boolean(v.data.isOptional);
  if (spec.base) {
    const base = spec.base;
    return (v) => books.baseOf(v) === base;
  }
  return () => true;
}

export function registerIsValued(books: Books, spec: RegisterSpec): boolean {
  if (spec.voucherTypeId) {
    const base = books.voucherTypes.get(spec.voucherTypeId)?.data.base;
    return base ? VALUED_BASES.has(base) : true;
  }
  if (!spec.base || spec.base === 'Optional') return true;
  return VALUED_BASES.has(spec.base);
}

/** Registers whose month totals are on the accounts side, not the party side. */
const FLIP_BASES: ReadonlySet<VoucherBase> = new Set<VoucherBase>([
  'Sales',
  'Purchase',
  'Credit Note',
  'Debit Note',
  ...DEBIT_SIDE_BASES,
  ...CREDIT_SIDE_BASES,
]);

export interface MonthRow {
  from: ISODate;
  to: ISODate;
  label: string;
  debit: number;
  credit: number;
  /** Running (Σ debit − Σ credit) from the start of the period. */
  closing: number;
  count: number;
}

export interface RegisterSummary {
  months: MonthRow[];
  debit: number;
  credit: number;
  closing: number;
  count: number;
}

/** Month-wise totals of a register for a period. */
export function registerMonths(
  books: Books,
  spec: RegisterSpec,
  from: ISODate,
  to: ISODate,
): RegisterSummary {
  const keep = registerFilter(books, spec);
  const months = monthsOfPeriod(from, to).map<MonthRow>((m) => ({
    ...m,
    debit: 0,
    credit: 0,
    closing: 0,
    count: 0,
  }));
  let mi = 0;
  for (const v of books.vouchers) {
    const date = v.data.date;
    if (date < from || date > to || !keep(v)) continue;
    while (mi < months.length - 1 && date > months[mi]!.to) mi++;
    // books.vouchers is date-sorted, but be safe for out-of-order input.
    let m = months[mi]!;
    if (date < m.from || date > m.to) {
      const idx = months.findIndex((x) => date >= x.from && date <= x.to);
      if (idx < 0) continue;
      m = months[idx]!;
    }
    const line = dayBookLine(books, v);
    // Invoice-type registers total the sales / purchase side (Sales Register in Cr,
    // Purchase Register in Dr) — the opposite of the party side the Day Book prints.
    const flip = FLIP_BASES.has(line.base);
    m.debit += flip ? line.credit : line.debit;
    m.credit += flip ? line.debit : line.credit;
    m.count++;
  }
  let run = 0;
  let debit = 0;
  let credit = 0;
  let count = 0;
  for (const m of months) {
    m.debit = round2(m.debit);
    m.credit = round2(m.credit);
    run = round2(run + m.debit - m.credit);
    m.closing = run;
    debit += m.debit;
    credit += m.credit;
    count += m.count;
  }
  return { months, debit: round2(debit), credit: round2(credit), closing: run, count };
}

/* ------------------------------------------------------- exception filters */

export type VoucherFilter = 'optional' | 'cancelled' | 'post-dated' | 'unbalanced';

export const VOUCHER_FILTER_TITLES: Record<VoucherFilter, string> = {
  optional: 'Optional Vouchers',
  cancelled: 'Cancelled Vouchers',
  'post-dated': 'Post-Dated Vouchers',
  unbalanced: 'Voucher Verification',
};

/** Vouchers whose debits ≠ credits, or that refer to missing ledgers / items. */
export function isUnbalanced(books: Books, v: V): boolean {
  if (v.data.isCancelled) return false;
  const t = books.voucherTotals(v);
  if (round2(t.debit - t.credit) !== 0) return true;
  if (v.data.ledgerEntries.some((e) => !books.ledgers.has(e.ledgerId))) return true;
  return v.data.inventoryEntries.some((e) => e.stockItemId && !books.stockItems.has(e.stockItemId));
}

export function voucherFilterFn(books: Books, filter: VoucherFilter): (v: V) => boolean {
  switch (filter) {
    case 'optional':
      return (v) => Boolean(v.data.isOptional);
    case 'cancelled':
      return (v) => Boolean(v.data.isCancelled);
    case 'post-dated':
      return (v) => Boolean(v.data.isPostDated);
    case 'unbalanced':
      return (v) => isUnbalanced(books, v);
  }
}

/* -------------------------------------------------------------- cash/bank */

export interface CashBankGroup {
  groupId: string;
  name: string;
  opening: number;
  debit: number;
  credit: number;
  closing: number;
  ledgers: {
    ledgerId: string;
    name: string;
    opening: number;
    debit: number;
    credit: number;
    closing: number;
  }[];
}

/** Cash-in-Hand, Bank Accounts and Bank OD A/c ledgers with their period movement. */
export function cashBankSummary(books: Books, from: ISODate, to: ISODate): CashBankGroup[] {
  const out: CashBankGroup[] = [];
  for (const name of CASH_BANK_GROUPS) {
    const g = books.groupByName(name);
    if (!g) continue;
    const ledgers = books.ledgersUnder(g.id).map((id) => {
      const b = books.ledgerPeriod(id, from, to);
      return { ledgerId: id, name: books.ledgers.get(id)?.data.name ?? '', ...b };
    });
    ledgers.sort((a, b) => a.name.localeCompare(b.name));
    const sum = (k: 'opening' | 'debit' | 'credit' | 'closing') =>
      round2(ledgers.reduce((s, l) => s + l[k], 0));
    out.push({
      groupId: g.id,
      name: g.data.name,
      opening: sum('opening'),
      debit: sum('debit'),
      credit: sum('credit'),
      closing: sum('closing'),
      ledgers,
    });
  }
  return out;
}

/* ------------------------------------------------------------ outstandings */

export type OutstandingKind = 'receivables' | 'payables' | 'ledger' | 'group';

export interface OutstandingRow {
  key: string;
  ledgerId: string;
  partyName: string;
  /** Bill date ('' for ledger-wise balances). */
  date: ISODate | '';
  ref: string;
  /** Signed +Dr / −Cr. */
  amount: number;
  dueOn: ISODate | '';
  /** Days past the due date as on the report date (0 → not overdue). */
  overdueDays: number;
  voucherId: string | null;
  /** Ledger without bill-wise details: one row with the ledger balance. */
  ledgerWise: boolean;
}

/** Ledger ids an outstanding report covers. */
export function outstandingLedgers(
  books: Books,
  opts: { kind: OutstandingKind; ledgerId?: string; groupId?: string },
): string[] {
  if (opts.kind === 'ledger') return opts.ledgerId && books.ledgers.has(opts.ledgerId) ? [opts.ledgerId] : [];
  if (opts.kind === 'group')
    return opts.groupId && books.groups.has(opts.groupId) ? books.ledgersUnder(opts.groupId) : [];
  const ids: string[] = [];
  for (const name of ['Sundry Debtors', 'Sundry Creditors']) {
    const g = books.groupByName(name);
    if (g) ids.push(...books.ledgersUnder(g.id));
  }
  return ids;
}

/**
 * Pending bills (bill-wise ledgers) or ledger balances (other ledgers) as on `asOf`.
 * Receivables keep Dr amounts, payables Cr amounts; ledger/group keep both.
 */
export function outstandingRows(
  books: Books,
  opts: { kind: OutstandingKind; ledgerId?: string; groupId?: string; asOf: ISODate; overdueOnly?: boolean },
): OutstandingRow[] {
  const rows: OutstandingRow[] = [];
  const asOf = opts.asOf;
  for (const ledgerId of outstandingLedgers(books, opts)) {
    const l = books.ledgers.get(ledgerId);
    if (!l) continue;
    const name = l.data.name;
    if (l.data.billWise) {
      const bills = pendingBills(books, ledgerId, asOf);
      let billTotal = 0;
      for (const b of bills) {
        billTotal += b.amount;
        const due =
          b.dueDate ?? (l.data.creditPeriodDays ? addDays(b.date, l.data.creditPeriodDays) : b.date);
        rows.push({
          key: `${ledgerId}|${b.name}|${b.date}`,
          ledgerId,
          partyName: name,
          date: b.date,
          ref: b.name,
          amount: b.amount,
          dueOn: due,
          overdueDays: Math.max(0, daysBetween(due, asOf)),
          voucherId: b.voucherId,
          ledgerWise: false,
        });
      }
      // Whatever the bills don't explain (On Account / unallocated lines).
      const rest = round2(books.ledgerBalance(ledgerId, asOf) - billTotal);
      if (rest !== 0) {
        rows.push({
          key: `${ledgerId}|on-account`,
          ledgerId,
          partyName: name,
          date: '',
          ref: onAccountTotal(books, ledgerId, asOf) ? 'On Account' : 'Unallocated',
          amount: rest,
          dueOn: '',
          overdueDays: 0,
          voucherId: null,
          ledgerWise: true,
        });
      }
    } else {
      const bal = books.ledgerBalance(ledgerId, asOf);
      if (bal === 0) continue;
      rows.push({
        key: `${ledgerId}|balance`,
        ledgerId,
        partyName: name,
        date: '',
        ref: '',
        amount: bal,
        dueOn: '',
        overdueDays: 0,
        voucherId: null,
        ledgerWise: true,
      });
    }
  }
  let out = rows;
  if (opts.kind === 'receivables') out = out.filter((r) => r.amount > 0);
  else if (opts.kind === 'payables') out = out.filter((r) => r.amount < 0);
  if (opts.overdueOnly) out = out.filter((r) => r.overdueDays > 0);
  return out.sort((a, b) => {
    if (a.date !== b.date) return a.date === '' ? 1 : b.date === '' ? -1 : a.date < b.date ? -1 : 1;
    return a.partyName.localeCompare(b.partyName) || a.ref.localeCompare(b.ref);
  });
}

/* ------------------------------------------------------------- exceptions */

export interface NegativeLedger {
  ledgerId: string;
  name: string;
  groupName: string;
  /** Signed +Dr / −Cr. */
  balance: number;
}

/** Ledgers whose closing balance is on the "wrong" side for their group (e.g. Cash with a Cr balance). */
export function negativeLedgers(books: Books, asOf: ISODate): NegativeLedger[] {
  const out: NegativeLedger[] = [];
  for (const l of books.ledgers.values()) {
    if (l.data.special === 'profit-loss' || !l.data.groupId) continue;
    const nature = books.natureOf(l.data.groupId);
    if (!nature) continue;
    const bal = books.ledgerBalance(l.id, asOf);
    const natural = nature === 'assets' || nature === 'expenses' ? 1 : -1;
    if (bal * natural < 0) {
      out.push({
        ledgerId: l.id,
        name: l.data.name,
        groupName: books.groups.get(l.data.groupId)?.data.name ?? '',
        balance: bal,
      });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export interface NegativeStockItem {
  stockItemId: string;
  name: string;
  qty: number;
  unit: string;
  decimals: number;
  rate: number;
  value: number;
}

/** Stock items with a negative closing quantity as at a date. */
export function negativeStock(books: Books, asOf: ISODate): NegativeStockItem[] {
  const out: NegativeStockItem[] = [];
  for (const item of books.stockItems.values()) {
    const b = books.stockBalance(item.id, asOf);
    if (b.qty >= 0) continue;
    out.push({
      stockItemId: item.id,
      name: item.data.name,
      qty: b.qty,
      unit: books.unitSymbol(item.data.unitId),
      decimals: books.unitDecimals(item.data.unitId),
      rate: b.rate,
      value: round2(b.qty * b.rate),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/* -------------------------------------------------------------- statistics */

export interface VoucherStat {
  voucherTypeId: string;
  name: string;
  base: VoucherBase;
  count: number;
  cancelled: number;
}

/** Number of vouchers of each voucher type in a period (types without vouchers included when active). */
export function voucherStatistics(books: Books, from: ISODate, to: ISODate): VoucherStat[] {
  const map = new Map<string, VoucherStat>();
  for (const vt of books.voucherTypes.values()) {
    map.set(vt.id, { voucherTypeId: vt.id, name: vt.data.name, base: vt.data.base, count: 0, cancelled: 0 });
  }
  for (const v of books.vouchers) {
    if (v.data.date < from || v.data.date > to) continue;
    const s = map.get(v.data.voucherTypeId);
    if (!s) continue;
    s.count++;
    if (v.data.isCancelled) s.cancelled++;
  }
  return [...map.values()]
    .filter((s) => s.count > 0 || books.voucherTypes.get(s.voucherTypeId)?.data.isActive)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/* --------------------------------------------------------- list of accounts */

export interface AccountLine {
  key: string;
  kind: 'group' | 'ledger';
  id: string;
  name: string;
  level: number;
  under: string;
  /** Ledgers: opening balance (signed). */
  opening: number;
}

/** The chart of accounts as an indented list (groups, then their ledgers). */
export function listOfAccounts(books: Books): AccountLine[] {
  const out: AccountLine[] = [];
  const walk = (groupId: string, level: number) => {
    const g = books.groups.get(groupId);
    if (!g) return;
    const parent = g.data.parentId ? (books.groups.get(g.data.parentId)?.data.name ?? '') : 'Primary';
    out.push({
      key: `g:${g.id}`,
      kind: 'group',
      id: g.id,
      name: g.data.name,
      level,
      under: parent,
      opening: 0,
    });
    for (const c of books.groupChildren.get(groupId) ?? []) walk(c, level + 1);
    for (const lid of books.groupLedgers.get(groupId) ?? []) {
      const l = books.ledgers.get(lid);
      if (!l) continue;
      out.push({
        key: `l:${l.id}`,
        kind: 'ledger',
        id: l.id,
        name: l.data.name,
        level: level + 1,
        under: g.data.name,
        opening: books.ledgerMasterOpening(l.id),
      });
    }
  };
  for (const id of books.groupChildren.get('') ?? []) walk(id, 0);
  // Ledgers directly under Primary (Profit & Loss A/c).
  for (const lid of books.groupLedgers.get('') ?? []) {
    const l = books.ledgers.get(lid);
    if (l)
      out.push({
        key: `l:${l.id}`,
        kind: 'ledger',
        id: l.id,
        name: l.data.name,
        level: 0,
        under: 'Primary',
        opening: 0,
      });
  }
  return out;
}

/* ---------------------------------------------------------- clearing list */

export interface ClearingLine {
  key: string;
  date: ISODate;
  voucherId: string;
  ledgerId: string;
  partyName: string;
  billName: string;
  typeName: string;
  number: string;
  amount: number;
}

/** "Voucher Clearing Statement": Agst Ref allocations (bills settled) in a period. */
export function clearingLines(books: Books, from: ISODate, to: ISODate): ClearingLine[] {
  const out: ClearingLine[] = [];
  for (const v of books.vouchers) {
    if (v.data.date < from || v.data.date > to || !books.postsToAccounts(v)) continue;
    for (const e of v.data.ledgerEntries) {
      for (const a of e.billAllocations ?? []) {
        if (a.type !== 'agst' || !a.amount) continue;
        out.push({
          key: `${v.id}|${e.id}|${a.name}`,
          date: v.data.date,
          voucherId: v.id,
          ledgerId: e.ledgerId,
          partyName: books.ledgers.get(e.ledgerId)?.data.name ?? '',
          billName: a.name,
          typeName: books.voucherTypeName(v),
          number: v.data.number,
          amount: round2(a.amount),
        });
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------------ misc */

/** Shift a period by its own length (the + / − keys in reports). */
export function shiftPeriod(from: ISODate, to: ISODate, dir: 1 | -1): { from: ISODate; to: ISODate } {
  if (from === startOfMonth(from) && to === endOfMonth(to)) {
    // Whole months (a month, a quarter, a year) move by whole months.
    const a = parseISO(from);
    const b = parseISO(to);
    const n = (b.y - a.y) * 12 + (b.m - a.m) + 1;
    const nextFrom = addMonths(from, dir * n);
    return { from: nextFrom, to: endOfMonth(addMonths(nextFrom, n - 1)) };
  }
  const len = daysBetween(from, to) + 1;
  return { from: addDays(from, dir * len), to: addDays(to, dir * len) };
}
