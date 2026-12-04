/**
 * Pure report models for the financial reports area (Trial Balance, Group Summary,
 * Ledger / Group Vouchers, Monthly Summary, Ratio Analysis, Cash / Funds Flow,
 * Dashboard). Everything is derived from Books (+Dr / −Cr) and memoised per Books
 * instance + period, so screens can call these on every render.
 *
 * Tally conventions used here:
 *  · Revenue ledgers (income / expenses) show only movements inside the period in
 *    statements; their history lives in the Profit & Loss A/c line.
 *  · Group lines in the Trial Balance / Group Summary show the gross Dr balances and
 *    the gross Cr balances of the ledgers below them (unless the group is set to
 *    "Nett Debit/Credit Balances for Reporting").
 */
import {
  addDays,
  monthsOfPeriod,
  parseISO,
  round2,
  toISO,
  daysBetween,
  formatMonth,
} from '@/lib/tally/format';
import type { Books, PeriodBalance } from '@/lib/tally/engine/books';
import {
  balanceSheet,
  profitAndLoss,
  trialBalance,
  type BalanceSheet,
  type ProfitAndLoss,
} from '@/lib/tally/engine/statements';
import type { ISODate } from '@/lib/tally/types';
import { BALANCE_SHEET_ASSET_ORDER, BALANCE_SHEET_LIABILITY_ORDER } from '@/lib/tally/defaults';

/* ------------------------------------------------------------------ memo -- */

const memo = new WeakMap<Books, Map<string, unknown>>();

/** Memoise `make()` per Books instance and key. */
export function memoBooks<T>(books: Books, key: string, make: () => T): T {
  let m = memo.get(books);
  if (!m) {
    m = new Map();
    memo.set(books, m);
  }
  if (m.has(key)) return m.get(key) as T;
  const v = make();
  m.set(key, v);
  return v;
}

export function cachedBalanceSheet(books: Books, from: ISODate, to: ISODate): BalanceSheet {
  return memoBooks(books, `bs|${from}|${to}`, () => balanceSheet(books, from, to));
}

export function cachedProfitAndLoss(books: Books, from: ISODate, to: ISODate): ProfitAndLoss {
  return memoBooks(books, `pl|${from}|${to}`, () => profitAndLoss(books, from, to));
}

/* ----------------------------------------------------------------- dates -- */

/** Start of the financial year (company FY month/day) that contains `date`. */
export function fyStartOf(books: Books, date: ISODate): ISODate {
  const fy = parseISO(books.data.fyStart || books.booksFrom);
  const d = parseISO(date);
  const candidate = toISO(d.y, fy.m, Math.min(fy.d, 28));
  return candidate <= date ? candidate : toISO(d.y - 1, fy.m, Math.min(fy.d, 28));
}

/** Position of every voucher in date order (for stable sorting of merged lists). */
export function voucherOrder(books: Books): Map<string, number> {
  return memoBooks(books, 'vorder', () => new Map(books.vouchers.map((v, i) => [v.id, i])));
}

/* -------------------------------------------------------- balance index -- */

export interface Bal {
  opening: number;
  debit: number;
  credit: number;
  closing: number;
  /** Σ of Dr closing balances below (or the net Dr when the group nets its balances). */
  grossDr: number;
  /** Σ of Cr closing balances below, as a positive number. */
  grossCr: number;
}

export const ZERO_BAL: Bal = { opening: 0, debit: 0, credit: 0, closing: 0, grossDr: 0, grossCr: 0 };

function addBal(a: Bal, b: Bal): Bal {
  return {
    opening: a.opening + b.opening,
    debit: a.debit + b.debit,
    credit: a.credit + b.credit,
    closing: a.closing + b.closing,
    grossDr: a.grossDr + b.grossDr,
    grossCr: a.grossCr + b.grossCr,
  };
}

function roundBal(b: Bal): Bal {
  return {
    opening: round2(b.opening),
    debit: round2(b.debit),
    credit: round2(b.credit),
    closing: round2(b.closing),
    grossDr: round2(b.grossDr),
    grossCr: round2(b.grossCr),
  };
}

function ledgerBal(p: PeriodBalance): Bal {
  return { ...p, grossDr: p.closing > 0 ? p.closing : 0, grossCr: p.closing < 0 ? -p.closing : 0 };
}

export interface BalanceIndex {
  ledger: Map<string, Bal>;
  group: Map<string, Bal>;
  /** Ledger ids that have a non-zero opening / movement / closing in the period. */
  active: Set<string>;
}

/** Statement balances of every ledger and every group for a period (one pass). */
export function balanceIndex(books: Books, from: ISODate, to: ISODate): BalanceIndex {
  return memoBooks(books, `bi|${from}|${to}`, () => {
    const ledger = new Map<string, Bal>();
    const group = new Map<string, Bal>();
    const active = new Set<string>();
    for (const l of books.ledgers.values()) {
      const b = ledgerBal(books.statementBalance(l.id, from, to));
      ledger.set(l.id, b);
      if (b.opening || b.debit || b.credit || b.closing) active.add(l.id);
    }
    const visit = (gid: string, seen: Set<string>): Bal => {
      if (seen.has(gid)) return ZERO_BAL;
      seen.add(gid);
      let acc = ZERO_BAL;
      for (const c of books.groupChildren.get(gid) ?? []) acc = addBal(acc, visit(c, seen));
      for (const lid of books.groupLedgers.get(gid) ?? []) acc = addBal(acc, ledger.get(lid) ?? ZERO_BAL);
      acc = roundBal(acc);
      if (books.groups.get(gid)?.data.nettBalances) {
        acc = {
          ...acc,
          grossDr: acc.closing > 0 ? acc.closing : 0,
          grossCr: acc.closing < 0 ? -acc.closing : 0,
        };
      }
      group.set(gid, acc);
      return acc;
    };
    const seen = new Set<string>();
    for (const gid of books.groupChildren.get('') ?? []) visit(gid, seen);
    // Orphans (parent missing) still get an entry.
    for (const gid of books.groups.keys()) if (!group.has(gid)) visit(gid, seen);
    return { ledger, group, active };
  });
}

/* ------------------------------------------------- trial balance / groups -- */

export type BalRowKind =
  'group' | 'ledger' | 'profit-loss' | 'stock-opening' | 'stock-closing' | 'opening-diff';

export interface BalRow extends Bal {
  key: string;
  kind: BalRowKind;
  name: string;
  refId?: string;
  /** Children for detailed mode / expand (sub-groups and ledgers, or Opening Stock). */
  children: BalRow[];
}

export interface BalTable {
  rows: BalRow[];
  total: Bal;
}

function bal2row(
  key: string,
  kind: BalRowKind,
  name: string,
  b: Bal,
  refId?: string,
  children: BalRow[] = [],
): BalRow {
  return { key, kind, name, refId, children, ...b };
}

function single(signedOpening: number, debit: number, credit: number, closing: number): Bal {
  return {
    opening: round2(signedOpening),
    debit: round2(debit),
    credit: round2(credit),
    closing: round2(closing),
    grossDr: closing > 0 ? round2(closing) : 0,
    grossCr: closing < 0 ? round2(-closing) : 0,
  };
}

function nonZero(b: Bal): boolean {
  return Boolean(b.opening || b.debit || b.credit || b.closing || b.grossDr || b.grossCr);
}

/** Child lines (sub-groups first, then ledgers) of a group. */
export function childRows(
  books: Books,
  groupId: string,
  from: ISODate,
  to: ISODate,
  opts: { includeZero?: boolean; depth?: number } = {},
): BalRow[] {
  const idx = balanceIndex(books, from, to);
  const depth = opts.depth ?? 1;
  const out: BalRow[] = [];
  for (const gid of books.groupChildren.get(groupId) ?? []) {
    const b = idx.group.get(gid) ?? ZERO_BAL;
    if (!opts.includeZero && !nonZero(b)) continue;
    const g = books.groups.get(gid)!;
    out.push(
      bal2row(
        gid,
        'group',
        g.data.name,
        b,
        gid,
        depth > 1 ? childRows(books, gid, from, to, { ...opts, depth: depth - 1 }) : [],
      ),
    );
  }
  for (const lid of books.groupLedgers.get(groupId) ?? []) {
    const b = idx.ledger.get(lid) ?? ZERO_BAL;
    if (!opts.includeZero && !nonZero(b)) continue;
    out.push(bal2row(lid, 'ledger', books.ledgers.get(lid)!.data.name, b, lid));
  }
  return out;
}

function sumRows(rows: BalRow[]): Bal {
  return roundBal(rows.reduce<Bal>((acc, r) => addBal(acc, r), ZERO_BAL));
}

/** The Profit & Loss A/c line of a Trial Balance (accumulated profit before the period + P&L ledger postings). */
function profitLossRow(books: Books, from: ISODate, to: ISODate): BalRow | null {
  const pl = books.profitLossLedger();
  const before =
    from > books.booksFrom ? books.profitAndLoss(books.booksFrom, addDays(from, -1)).netProfit : 0;
  const p = pl ? books.ledgerPeriod(pl.id, from, to) : { opening: 0, debit: 0, credit: 0, closing: 0 };
  const opening = round2(p.opening - before);
  const closing = round2(opening + p.debit - p.credit);
  const b = single(opening, p.debit, p.credit, closing);
  if (!nonZero(b)) return null;
  return bal2row('pl', 'profit-loss', 'Profit & Loss A/c', b, pl?.id);
}

/** Trial Balance order of the predefined primary groups (as TallyPrime shows them). */
const TB_GROUP_ORDER = [
  ...BALANCE_SHEET_LIABILITY_ORDER,
  ...BALANCE_SHEET_ASSET_ORDER,
  'Sales Accounts',
  'Purchase Accounts',
  'Direct Incomes',
  'Direct Expenses',
  'Indirect Incomes',
  'Indirect Expenses',
];

/**
 * Trial Balance in Tally's layout: primary groups (Balance Sheet then P&L order) with the Opening
 * Stock folded into Current Assets, then Profit & Loss A/c and the difference in
 * opening balances. `ledgerWise` lists every ledger instead of groups (F5).
 */
export function trialTable(
  books: Books,
  from: ISODate,
  to: ISODate,
  opts: { ledgerWise?: boolean; includeZero?: boolean } = {},
): BalTable {
  return memoBooks(books, `tb|${from}|${to}|${opts.ledgerWise ? 1 : 0}|${opts.includeZero ? 1 : 0}`, () => {
    const idx = balanceIndex(books, from, to);
    const tb = trialBalance(books, from, to);
    const rows: BalRow[] = [];
    const openingStock = books.openingStock(from);
    const stockRow = openingStock
      ? bal2row('opening-stock', 'stock-opening', 'Opening Stock', single(openingStock, 0, 0, openingStock))
      : null;
    const currentAssets = books.groupByName('Current Assets');

    if (opts.ledgerWise) {
      const ledgers = [...books.ledgers.values()]
        .filter((l) => l.data.special !== 'profit-loss' && (opts.includeZero || idx.active.has(l.id)))
        .sort((a, b) => a.data.name.localeCompare(b.data.name));
      for (const l of ledgers)
        rows.push(bal2row(l.id, 'ledger', l.data.name, idx.ledger.get(l.id) ?? ZERO_BAL, l.id));
      if (stockRow) rows.push(stockRow);
    } else {
      for (const line of tb.lines) {
        if (line.kind === 'group' && line.refId) {
          let b = idx.group.get(line.refId) ?? ZERO_BAL;
          let children = childRows(books, line.refId, from, to, { includeZero: opts.includeZero });
          if (stockRow && currentAssets && line.refId === currentAssets.id) {
            b = roundBal(addBal(b, stockRow));
            children = [stockRow, ...children];
          }
          if (!opts.includeZero && !nonZero(b) && children.length === 0) continue;
          rows.push(bal2row(line.key, 'group', line.name, b, line.refId, children));
        } else if (line.kind === 'ledger' && line.refId) {
          rows.push(
            bal2row(line.key, 'ledger', line.name, idx.ledger.get(line.refId) ?? ZERO_BAL, line.refId),
          );
        }
      }
      // TallyPrime lists the primary groups in Balance Sheet then P&L order (Capital Account,
      // Loans (Liability), Current Liabilities, … Fixed Assets, Investments, Current Assets,
      // Sales Accounts, Purchase Accounts, Direct/Indirect …); other groups keep their order after them.
      const rank = (name: string) => {
        const i = TB_GROUP_ORDER.indexOf(name);
        return i < 0 ? TB_GROUP_ORDER.length : i;
      };
      rows.sort((a, b) => rank(a.name) - rank(b.name));
      if (stockRow && !(currentAssets && rows.some((r) => r.refId === currentAssets.id))) rows.push(stockRow);
    }
    const plRow = profitLossRow(books, from, to);
    if (plRow) rows.push(plRow);
    const diff = books.openingDifference();
    if (diff)
      rows.push(bal2row('diff', 'opening-diff', 'Diff. in Opening Balances', single(-diff, 0, 0, -diff)));
    return { rows, total: sumRows(rows) };
  });
}

/**
 * Group Summary: the sub-groups and ledgers of one group. `stock` adds the stock line
 * Tally shows under Current Assets (closing stock when opened from the Balance Sheet,
 * opening stock from the Trial Balance).
 */
export function groupTable(
  books: Books,
  groupId: string,
  from: ISODate,
  to: ISODate,
  opts: { ledgerWise?: boolean; includeZero?: boolean; stock?: 'opening' | 'closing' | 'none' } = {},
): BalTable {
  const stock = opts.stock ?? 'closing';
  return memoBooks(
    books,
    `gt|${groupId}|${from}|${to}|${opts.ledgerWise ? 1 : 0}|${opts.includeZero ? 1 : 0}|${stock}`,
    () => {
      const idx = balanceIndex(books, from, to);
      let rows: BalRow[];
      if (opts.ledgerWise) {
        rows = books
          .ledgersUnder(groupId)
          .filter((id) => opts.includeZero || idx.active.has(id))
          .map((id) =>
            bal2row(id, 'ledger', books.ledgers.get(id)!.data.name, idx.ledger.get(id) ?? ZERO_BAL, id),
          )
          .sort((a, b) => a.name.localeCompare(b.name));
      } else {
        rows = childRows(books, groupId, from, to, { includeZero: opts.includeZero, depth: 2 });
      }
      const ca = books.groupByName('Current Assets');
      if (ca && ca.id === groupId && stock !== 'none') {
        const v = stock === 'opening' ? books.openingStock(from) : books.closingStock(to);
        if (v) {
          rows.unshift(
            bal2row(
              stock === 'opening' ? 'opening-stock' : 'closing-stock',
              stock === 'opening' ? 'stock-opening' : 'stock-closing',
              stock === 'opening' ? 'Opening Stock' : 'Closing Stock',
              single(stock === 'opening' ? v : books.openingStock(from), 0, 0, v),
            ),
          );
        }
      }
      return { rows, total: sumRows(rows) };
    },
  );
}

/* --------------------------------------------------------- ledger vouchers -- */

export interface VoucherLine {
  key: string;
  voucherId: string;
  date: ISODate;
  particulars: string;
  vchType: string;
  vchNo: string;
  debit: number;
  credit: number;
  /** Running balance after this line (+Dr). */
  balance: number;
  narration: string;
  /** For Group Vouchers: the ledger of the group the line belongs to. */
  ledgerId: string;
  /** Other ledger entries of the voucher (detailed mode). */
  details: { ledgerId: string; name: string; amount: number }[];
  cancelled?: boolean;
}

export interface VoucherList {
  lines: VoucherLine[];
  opening: number;
  debit: number;
  credit: number;
  closing: number;
}

/** Opening balance Tally shows for a ledger at `from` (revenue ledgers restart every financial year). */
export function ledgerOpeningAt(books: Books, ledgerId: string, from: ISODate): number {
  const l = books.ledgers.get(ledgerId);
  if (!l) return 0;
  const before = books.ledgerBalance(ledgerId, addDays(from, -1));
  if (!books.isRevenueGroup(l.data.groupId)) return before;
  const fy = fyStartOf(books, from);
  return round2(before - books.ledgerBalance(ledgerId, addDays(fy, -1)));
}

function particularsFor(books: Books, voucherId: string, ledgerIds: Set<string>, sign: number) {
  const v = books.voucherById.get(voucherId)!;
  const others = v.data.ledgerEntries.filter((e) => !ledgerIds.has(e.ledgerId) && e.amount);
  const opposite = others.filter((e) => Math.sign(e.amount) === -sign);
  const name = (id: string) => books.ledgers.get(id)?.data.name ?? '';
  let particulars: string;
  const uniq = [...new Set(opposite.map((e) => e.ledgerId))];
  if (uniq.length === 1) particulars = name(uniq[0]!);
  else if (uniq.length === 0)
    particulars = others[0] ? name(others[0].ledgerId) : name(v.data.ledgerEntries[0]?.ledgerId ?? '');
  else {
    const base = books.baseOf(v);
    if (base === 'Sales' || base === 'Purchase' || base === 'Credit Note' || base === 'Debit Note') {
      // Invoices: the sales / purchase ledger (largest amount) rather than the tax lines.
      const top = [...opposite].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0]!;
      particulars = name(top.ledgerId);
    } else particulars = '(as per details)';
  }
  return {
    particulars,
    details: others.map((e) => ({ ledgerId: e.ledgerId, name: name(e.ledgerId), amount: e.amount })),
    narration: v.data.narration ?? '',
    vchType: books.voucherTypeName(v),
    vchNo: v.data.number,
  };
}

/** Ledger Vouchers: one line per voucher (amounts of the same ledger in a voucher are netted). */
export function ledgerVouchers(books: Books, ledgerId: string, from: ISODate, to: ISODate): VoucherList {
  return memoBooks(books, `lv|${ledgerId}|${from}|${to}`, () => {
    const opening = ledgerOpeningAt(books, ledgerId, from);
    const postings = books.ledgerPostings(ledgerId, from, to);
    const self = new Set([ledgerId]);
    const lines: VoucherLine[] = [];
    let run = opening;
    let debit = 0;
    let credit = 0;
    let i = 0;
    while (i < postings.length) {
      const vid = postings[i]!.voucherId;
      let amount = 0;
      const date = postings[i]!.date;
      while (i < postings.length && postings[i]!.voucherId === vid) amount += postings[i++]!.amount;
      amount = round2(amount);
      const sign = amount >= 0 ? 1 : -1;
      const p = particularsFor(books, vid, self, sign);
      run = round2(run + amount);
      if (amount > 0) debit += amount;
      else credit -= amount;
      lines.push({
        key: `${vid}|${ledgerId}`,
        voucherId: vid,
        date,
        ...p,
        debit: amount > 0 ? amount : 0,
        credit: amount < 0 ? -amount : 0,
        balance: run,
        ledgerId,
      });
    }
    debit = round2(debit);
    credit = round2(credit);
    return { lines, opening, debit, credit, closing: round2(opening + debit - credit) };
  });
}

/** Group Vouchers: every voucher line posted to a ledger under the group (particulars = that ledger). */
export function groupVouchers(books: Books, groupId: string, from: ISODate, to: ISODate): VoucherList {
  return memoBooks(books, `gv|${groupId}|${from}|${to}`, () => {
    const ledgerIds = books.ledgersUnder(groupId);
    const set = new Set(ledgerIds);
    const order = voucherOrder(books);
    let opening = 0;
    const raw: { vid: string; lid: string; date: ISODate; amount: number }[] = [];
    for (const lid of ledgerIds) {
      opening += ledgerOpeningAt(books, lid, from);
      const ps = books.ledgerPostings(lid, from, to);
      let i = 0;
      while (i < ps.length) {
        const vid = ps[i]!.voucherId;
        const date = ps[i]!.date;
        let amount = 0;
        while (i < ps.length && ps[i]!.voucherId === vid) amount += ps[i++]!.amount;
        if (round2(amount)) raw.push({ vid, lid, date, amount: round2(amount) });
      }
    }
    raw.sort((a, b) => (order.get(a.vid) ?? 0) - (order.get(b.vid) ?? 0) || a.lid.localeCompare(b.lid));
    opening = round2(opening);
    let run = opening;
    let debit = 0;
    let credit = 0;
    const lines: VoucherLine[] = raw.map((r) => {
      const p = particularsFor(books, r.vid, set, r.amount >= 0 ? 1 : -1);
      run = round2(run + r.amount);
      if (r.amount > 0) debit += r.amount;
      else credit -= r.amount;
      return {
        key: `${r.vid}|${r.lid}`,
        voucherId: r.vid,
        date: r.date,
        ...p,
        particulars: books.ledgers.get(r.lid)?.data.name ?? '',
        debit: r.amount > 0 ? r.amount : 0,
        credit: r.amount < 0 ? -r.amount : 0,
        balance: run,
        ledgerId: r.lid,
      };
    });
    debit = round2(debit);
    credit = round2(credit);
    return { lines, opening, debit, credit, closing: round2(opening + debit - credit) };
  });
}

/* ------------------------------------------------------- monthly summary -- */

export interface MonthRow {
  key: string;
  label: string;
  from: ISODate;
  to: ISODate;
  debit: number;
  credit: number;
  closing: number;
}

/** Month-wise Debit / Credit / Closing balance of a ledger (or a group with `groupId`). */
export function monthlySummary(
  books: Books,
  target: { ledgerId?: string; groupId?: string },
  from: ISODate,
  to: ISODate,
): { opening: number; months: MonthRow[]; debit: number; credit: number; closing: number } {
  const id = target.ledgerId ?? target.groupId ?? '';
  return memoBooks(books, `ms|${target.ledgerId ? 'l' : 'g'}|${id}|${from}|${to}`, () => {
    const ledgerIds = target.ledgerId ? [target.ledgerId] : books.ledgersUnder(target.groupId ?? '');
    let opening = 0;
    for (const lid of ledgerIds) opening += ledgerOpeningAt(books, lid, from);
    opening = round2(opening);
    const months = monthsOfPeriod(from, to);
    const dr = new Array<number>(months.length).fill(0);
    const cr = new Array<number>(months.length).fill(0);
    const monthIndex = (d: ISODate) => {
      const a = parseISO(months[0]!.from);
      const b = parseISO(d);
      return (b.y - a.y) * 12 + (b.m - a.m);
    };
    for (const lid of ledgerIds) {
      for (const p of books.ledgerPostings(lid, from, to)) {
        const i = monthIndex(p.date);
        if (i < 0 || i >= months.length) continue;
        if (p.amount > 0) dr[i]! += p.amount;
        else cr[i]! -= p.amount;
      }
    }
    let run = opening;
    let debit = 0;
    let credit = 0;
    const rows: MonthRow[] = months.map((m, i) => {
      const d = round2(dr[i]!);
      const c = round2(cr[i]!);
      debit += d;
      credit += c;
      run = round2(run + d - c);
      return { key: m.from, label: m.label, from: m.from, to: m.to, debit: d, credit: c, closing: run };
    });
    return { opening, months: rows, debit: round2(debit), credit: round2(credit), closing: run };
  });
}

/* ------------------------------------------------------------ cash / funds -- */

export interface FlowLedger {
  ledgerId: string;
  inflow: number;
  outflow: number;
}

export interface FlowMonth {
  key: string;
  label: string;
  from: ISODate;
  to: ISODate;
  inflow: number;
  outflow: number;
  net: number;
}

export interface FlowModel {
  months: FlowMonth[];
  inflow: number;
  outflow: number;
  net: number;
}

/** Ledgers that count as "cash" (cash flow) or "funds" (working capital, funds flow). */
export function flowLedgers(books: Books, kind: 'cash' | 'funds'): Set<string> {
  return memoBooks(books, `fl|${kind}`, () => {
    const groups =
      kind === 'cash'
        ? ['Cash-in-Hand', 'Bank Accounts', 'Bank OD A/c']
        : ['Current Assets', 'Current Liabilities'];
    const out = new Set<string>();
    for (const name of groups) {
      const g = books.groupByName(name);
      if (g) for (const id of books.ledgersUnder(g.id)) out.add(id);
    }
    return out;
  });
}

/** Per-ledger inflow / outflow of cash (or funds) in a period: money coming from / going to each other ledger. */
export function flowByLedger(books: Books, kind: 'cash' | 'funds', from: ISODate, to: ISODate): FlowLedger[] {
  return memoBooks(books, `fbl|${kind}|${from}|${to}`, () => {
    const fund = flowLedgers(books, kind);
    const acc = new Map<string, FlowLedger>();
    for (const v of books.vouchers) {
      if (v.data.date < from) continue;
      if (v.data.date > to) break;
      if (!books.postsToAccounts(v)) continue;
      const entries = v.data.ledgerEntries;
      if (!entries.some((e) => fund.has(e.ledgerId))) continue;
      for (const e of entries) {
        if (fund.has(e.ledgerId) || !e.amount) continue;
        let f = acc.get(e.ledgerId);
        if (!f) {
          f = { ledgerId: e.ledgerId, inflow: 0, outflow: 0 };
          acc.set(e.ledgerId, f);
        }
        if (e.amount < 0) f.inflow += -e.amount;
        else f.outflow += e.amount;
      }
    }
    return [...acc.values()]
      .map((f) => ({ ...f, inflow: round2(f.inflow), outflow: round2(f.outflow) }))
      .filter((f) => f.inflow || f.outflow);
  });
}

/** Month-wise inflow / outflow / nett flow. */
export function flowModel(books: Books, kind: 'cash' | 'funds', from: ISODate, to: ISODate): FlowModel {
  return memoBooks(books, `fm|${kind}|${from}|${to}`, () => {
    let inflow = 0;
    let outflow = 0;
    const months = monthsOfPeriod(from, to).map((m) => {
      const list = flowByLedger(books, kind, m.from, m.to);
      const i = round2(list.reduce((s, f) => s + f.inflow, 0));
      const o = round2(list.reduce((s, f) => s + f.outflow, 0));
      inflow += i;
      outflow += o;
      return {
        key: m.from,
        label: m.label,
        from: m.from,
        to: m.to,
        inflow: i,
        outflow: o,
        net: round2(i - o),
      };
    });
    return { months, inflow: round2(inflow), outflow: round2(outflow), net: round2(inflow - outflow) };
  });
}

/* ------------------------------------------------------------------ ratios -- */

export interface RatioModel {
  workingCapital: number;
  cashInHand: number;
  bankAccounts: number;
  bankOD: number;
  debtors: number;
  debtorsDue: number;
  creditors: number;
  creditorsDue: number;
  sales: number;
  purchase: number;
  stock: number;
  netProfit: number;
  grossProfit: number;
  currentAssets: number;
  currentLiabilities: number;
  loans: number;
  capital: number;
  wcTurnover: number | null;
  inventoryTurnover: number | null;
  currentRatio: number | null;
  quickRatio: number | null;
  debtEquity: number | null;
  gpPct: number | null;
  npPct: number | null;
  operatingCostPct: number | null;
  recvDays: number | null;
  roiPct: number | null;
  rowcPct: number | null;
  days: number;
}

const div = (a: number, b: number): number | null => (b ? a / b : null);

/** Principal groups and ratios (signed +Dr for balances; sales/profit as positive Cr amounts). */
export function ratioModel(books: Books, from: ISODate, to: ISODate, today: ISODate): RatioModel {
  return memoBooks(books, `ratio|${from}|${to}|${today}`, () => {
    const idx = balanceIndex(books, from, to);
    const g = (name: string) => {
      const grp = books.groupByName(name);
      return grp ? (idx.group.get(grp.id)?.closing ?? 0) : 0;
    };
    const asAt = (name: string, date: ISODate) => {
      const grp = books.groupByName(name);
      if (!grp) return 0;
      return round2(books.ledgersUnder(grp.id).reduce((s, id) => s + books.ledgerBalance(id, date), 0));
    };
    const pl = cachedProfitAndLoss(books, from, to);
    const stock = books.closingStock(to);
    const currentAssets = round2(g('Current Assets') + stock);
    const currentLiabilities = g('Current Liabilities');
    const workingCapital = round2(currentAssets + currentLiabilities);
    const sales = round2(-g('Sales Accounts'));
    const purchase = g('Purchase Accounts');
    const stockInHand = round2(stock + g('Stock-in-Hand'));
    const capital = round2(-g('Capital Account'));
    const loans = round2(-g('Loans (Liability)'));
    const ca = currentAssets;
    const cl = -currentLiabilities;
    const dueDate = today < to ? today : to;
    const days = daysBetween(from, to) + 1;
    const debtors = g('Sundry Debtors');
    return {
      workingCapital,
      cashInHand: g('Cash-in-Hand'),
      bankAccounts: g('Bank Accounts'),
      bankOD: g('Bank OD A/c'),
      debtors,
      debtorsDue: asAt('Sundry Debtors', dueDate),
      creditors: g('Sundry Creditors'),
      creditorsDue: asAt('Sundry Creditors', dueDate),
      sales,
      purchase,
      stock: stockInHand,
      netProfit: pl.netProfit,
      grossProfit: pl.grossProfit,
      currentAssets: ca,
      currentLiabilities: cl,
      loans,
      capital,
      wcTurnover: div(sales, workingCapital),
      inventoryTurnover: div(sales, stockInHand),
      currentRatio: div(ca, cl),
      quickRatio: div(ca - stockInHand, cl),
      debtEquity: div(loans, capital + pl.netProfit),
      gpPct: sales ? (pl.grossProfit / sales) * 100 : null,
      npPct: sales ? (pl.netProfit / sales) * 100 : null,
      operatingCostPct: sales ? ((sales - pl.netProfit) / sales) * 100 : null,
      recvDays: sales ? (debtors / sales) * days : null,
      roiPct: div(pl.netProfit * 100, capital + pl.netProfit),
      rowcPct: div(pl.netProfit * 100, workingCapital),
      days,
    };
  });
}

/* --------------------------------------------------------------- dashboard -- */

export interface TrendPoint {
  key: string;
  label: string;
  from: ISODate;
  to: ISODate;
  value: number;
}

/** Month-wise net movement of a primary group (oriented: income groups as positive Cr). */
export function groupTrend(books: Books, groupName: string, from: ISODate, to: ISODate): TrendPoint[] {
  return memoBooks(books, `trend|${groupName}|${from}|${to}`, () => {
    const grp = books.groupByName(groupName);
    const months = monthsOfPeriod(from, to);
    if (!grp)
      return months.map((m) => ({
        key: m.from,
        label: formatMonth(m.from),
        from: m.from,
        to: m.to,
        value: 0,
      }));
    const orient = books.natureOf(grp.id) === 'income' || books.natureOf(grp.id) === 'liabilities' ? -1 : 1;
    const ids = books.ledgersUnder(grp.id);
    return months.map((m) => {
      let v = 0;
      for (const id of ids) {
        const b = books.ledgerPeriod(id, m.from, m.to);
        v += b.debit - b.credit;
      }
      return { key: m.from, label: formatMonth(m.from), from: m.from, to: m.to, value: round2(v * orient) };
    });
  });
}

/** Top ledgers of a group by closing balance (absolute). */
export function topLedgers(
  books: Books,
  groupName: string,
  from: ISODate,
  to: ISODate,
  n = 5,
): { ledgerId: string; name: string; closing: number }[] {
  return memoBooks(books, `top|${groupName}|${from}|${to}|${n}`, () => {
    const grp = books.groupByName(groupName);
    if (!grp) return [];
    const idx = balanceIndex(books, from, to);
    return books
      .ledgersUnder(grp.id)
      .map((id) => ({
        ledgerId: id,
        name: books.ledgers.get(id)!.data.name,
        closing: idx.ledger.get(id)?.closing ?? 0,
      }))
      .filter((x) => x.closing)
      .sort((a, b) => Math.abs(b.closing) - Math.abs(a.closing))
      .slice(0, n);
  });
}

/** Closing balance (+Dr) of a group by name. */
export function groupClosing(books: Books, groupName: string, from: ISODate, to: ISODate): number {
  const grp = books.groupByName(groupName);
  if (!grp) return 0;
  return balanceIndex(books, from, to).group.get(grp.id)?.closing ?? 0;
}
