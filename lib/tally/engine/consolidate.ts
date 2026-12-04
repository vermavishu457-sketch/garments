/**
 * Company tools (company-tools area):
 *
 *  · Group Company consolidation — Balance Sheet, Profit & Loss, Trial Balance and Group
 *    Summary of the member companies side by side, with a Total column. Groups and
 *    ledgers are merged BY NAME (case-insensitive) like TallyPrime; inter-company
 *    balances are shown as they are, not eliminated.
 *  · Split Company Data — two new companies from one: the first keeps the vouchers
 *    before the split date, the second the vouchers from it, with every ledger's
 *    closing balance (and pending bills), the Profit & Loss A/c and every item's closing
 *    stock (per godown and batch) carried forward as its opening balances.
 *  · Create Company from existing masters — a fresh company with another company's
 *    masters (optionally with their opening balances) and no vouchers.
 *
 * Everything here is pure over the store/Books, so the identities are unit tested
 * (tests/unit/tally-company-tools.test.ts): Σ members = Total, Assets = Liabilities per
 * column, first's closing = second's opening ledger by ledger and item by item.
 */
import { addDays, formatDate, round2, roundTo } from '../format';
import { BALANCE_SHEET_ASSET_ORDER, BALANCE_SHEET_LIABILITY_ORDER } from '../defaults';
import { newId } from '../ids';
import type { TallyStore } from '../store/store';
import {
  KINDS,
  type Company,
  type ISODate,
  type Kind,
  type OpeningAllocation,
  type StockItem,
  type TallyRecord,
} from '../types';
import { pendingBills } from './bills';
import { getBooks, TRACKED_INVOICE_BASES, type Books } from './books';
import { openingAllocationsOf } from './opening-stock';
import { balanceSheet, groupChildrenLines, profitAndLoss, trialBalance, type Line } from './statements';

type R<K extends Kind> = TallyRecord<K>;

/* =============================================================== members */

export interface Member {
  id: string;
  name: string;
  books: Books;
}

/** Is this company record a Group Company? */
export function isGroupCompany(company: { data: Company } | null | undefined): boolean {
  return Array.isArray(company?.data.groupOf);
}

/** Companies that can be members of a group: every ordinary (non-group) company. */
export function memberCandidates(store: TallyStore, exceptId?: string | null): R<'company'>[] {
  return store
    .companies()
    .filter((c) => c.id !== exceptId && !isGroupCompany(c))
    .sort((a, b) => a.data.name.localeCompare(b.data.name));
}

/** The member companies of a group (deleted / nested groups are skipped), with their Books. */
export function groupMembers(store: TallyStore, groupId: string): Member[] {
  const group = store.get<'company'>(groupId);
  const out: Member[] = [];
  for (const id of group?.data.groupOf ?? []) {
    const c = store.get<'company'>(id);
    if (!c || c.kind !== 'company' || c.deleted || isGroupCompany(c)) continue;
    out.push({ id, name: c.data.name, books: getBooks(store, id) });
  }
  return out;
}

/* ======================================================== consolidation */

export interface ConsRow {
  key: string;
  name: string;
  kind: Line['kind'] | 'heading';
  /** Amount per member (null: the member has no such line). */
  values: (number | null)[];
  /** Σ of the member amounts. */
  total: number;
  level: number;
  /** Group name (drill-down → consolidated Group Summary). */
  group?: string;
  /** Ledger name (drill-down → a member's Ledger Vouchers). */
  ledger?: string;
  children?: ConsRow[];
}

const nameKey = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

function sumValues(values: (number | null)[]): number {
  let t = 0;
  for (const v of values) t += v ?? 0;
  return round2(t);
}

/**
 * Merge the lines of every member by kind + name. `field` picks the amount
 * ('display' for statements, 'signed' for the Trial Balance / Group Summary).
 */
export function mergeLines(
  lists: readonly (readonly Line[] | undefined)[],
  field: 'display' | 'signed',
  level = 0,
  prefix = '',
): ConsRow[] {
  const n = lists.length;
  const order: string[] = [];
  const map = new Map<string, { row: ConsRow; kids: (Line[] | undefined)[] }>();
  lists.forEach((list, i) => {
    for (const l of list ?? []) {
      const k = `${l.kind}|${nameKey(l.name)}`;
      let e = map.get(k);
      if (!e) {
        e = {
          row: {
            key: `${prefix}${k}`,
            name: l.name,
            kind: l.kind,
            values: new Array<number | null>(n).fill(null),
            total: 0,
            level,
            group: l.kind === 'group' ? l.name : undefined,
            ledger: l.kind === 'ledger' ? l.name : undefined,
          },
          kids: new Array<Line[] | undefined>(n).fill(undefined),
        };
        map.set(k, e);
        order.push(k);
      }
      e.row.values[i] = round2((e.row.values[i] ?? 0) + l[field]);
      if (l.children?.length) e.kids[i] = [...(e.kids[i] ?? []), ...l.children];
    }
  });
  return order.map((k) => {
    const e = map.get(k)!;
    e.row.total = sumValues(e.row.values);
    if (e.kids.some((x) => x?.length)) e.row.children = mergeLines(e.kids, field, level + 1, `${e.row.key}/`);
    return e.row;
  });
}

function rankSort(rows: ConsRow[], order: readonly string[]): ConsRow[] {
  const rank = (r: ConsRow) => {
    if (r.kind === 'profit-loss') return 1000;
    if (r.kind === 'stock-opening') return 1001;
    if (r.kind === 'opening-diff') return 1002;
    const i = order.findIndex((o) => nameKey(o) === nameKey(r.name));
    return i < 0 ? 500 : i;
  };
  return rows
    .map((r, i) => ({ r, i, k: rank(r) }))
    .sort((a, b) => a.k - b.k || a.i - b.i)
    .map((x) => x.r);
}

/* ------------------------------------------------------------ Balance Sheet */

export interface ConsBalanceSheet {
  liabilities: ConsRow[];
  assets: ConsRow[];
  /** Per member. */
  totalLiabilities: number[];
  totalAssets: number[];
  /** Total column. */
  grandLiabilities: number;
  grandAssets: number;
}

export function consolidatedBalanceSheet(
  members: readonly Member[],
  from: ISODate,
  to: ISODate,
): ConsBalanceSheet {
  const sheets = members.map((m) =>
    m.books.memo(`cons|bs|${from}|${to}`, () => balanceSheet(m.books, from, to)),
  );
  const liabilities = rankSort(
    mergeLines(
      sheets.map((s) => s.liabilities),
      'display',
      0,
      'L:',
    ),
    BALANCE_SHEET_LIABILITY_ORDER,
  );
  const assets = rankSort(
    mergeLines(
      sheets.map((s) => s.assets),
      'display',
      0,
      'A:',
    ),
    BALANCE_SHEET_ASSET_ORDER,
  );
  const totalLiabilities = sheets.map((s) => s.totalLiabilities);
  const totalAssets = sheets.map((s) => s.totalAssets);
  return {
    liabilities,
    assets,
    totalLiabilities,
    totalAssets,
    grandLiabilities: round2(totalLiabilities.reduce((a, b) => a + b, 0)),
    grandAssets: round2(totalAssets.reduce((a, b) => a + b, 0)),
  };
}

/* ---------------------------------------------------------- Profit & Loss */

export interface ConsProfitLoss {
  /** Vertical layout: incomes positive, expenses negative ("(-)"), Gross / Nett Profit rows. */
  rows: ConsRow[];
  grossProfit: number[];
  netProfit: number[];
  grossTotal: number;
  netTotal: number;
}

function negate(l: Line): Line {
  return {
    ...l,
    display: round2(-l.display),
    children: l.children?.map(negate),
  };
}

/**
 * Consolidated Profit & Loss A/c in TallyPrime's vertical form: trading incomes
 * (Sales, Direct Incomes, Closing Stock), less trading costs (Opening Stock, Purchase,
 * Direct Expenses) = Gross Profit; indirect incomes less indirect expenses = Nett Profit.
 */
export function consolidatedProfitAndLoss(
  members: readonly Member[],
  from: ISODate,
  to: ISODate,
): ConsProfitLoss {
  const pls = members.map((m) =>
    m.books.memo(`cons|pl|${from}|${to}`, () => profitAndLoss(m.books, from, to)),
  );
  const plain = (lines: Line[]) => lines.filter((l) => l.kind !== 'gross' && l.kind !== 'net');
  const n = members.length;
  const section = (pick: (i: number) => Line[], prefix: string) =>
    mergeLines(
      pls.map((_, i) => pick(i)),
      'display',
      0,
      prefix,
    );
  const tradingIn = section((i) => plain(pls[i]!.tradingCr), 'TI:');
  const tradingOut = section((i) => plain(pls[i]!.tradingDr).map(negate), 'TO:');
  const indirectIn = section((i) => plain(pls[i]!.plCr), 'PI:');
  const indirectOut = section((i) => plain(pls[i]!.plDr).map(negate), 'PO:');
  const grossProfit = pls.map((p) => p.grossProfit);
  const netProfit = pls.map((p) => p.netProfit);
  const gp: ConsRow = {
    key: 'gp',
    name: 'Gross Profit',
    kind: 'gross',
    values: grossProfit,
    total: sumValues(grossProfit),
    level: 0,
  };
  const np: ConsRow = {
    key: 'np',
    name: 'Nett Profit',
    kind: 'net',
    values: netProfit,
    total: sumValues(netProfit),
    level: 0,
  };
  void n;
  return {
    rows: [...tradingIn, ...tradingOut, gp, ...indirectIn, ...indirectOut, np],
    grossProfit,
    netProfit,
    grossTotal: gp.total,
    netTotal: np.total,
  };
}

/* ----------------------------------------------------------- Trial Balance */

export interface ConsTrialBalance {
  /** Signed (+Dr / −Cr). */
  rows: ConsRow[];
  totalDebit: number[];
  totalCredit: number[];
  grandDebit: number;
  grandCredit: number;
}

export function consolidatedTrialBalance(
  members: readonly Member[],
  from: ISODate,
  to: ISODate,
): ConsTrialBalance {
  const lists = members.map((m) =>
    m.books.memo(`cons|tb|${from}|${to}`, () => {
      const tb = trialBalance(m.books, from, to);
      const lines = tb.lines.map((l) =>
        l.kind === 'group' && l.refId
          ? { ...l, children: groupChildrenLines(m.books, l.refId, from, to, 1) }
          : l,
      );
      return { lines, totalDebit: tb.totalDebit, totalCredit: tb.totalCredit };
    }),
  );
  const merged = mergeLines(
    lists.map((l) => l.lines),
    'signed',
  );
  const rank = (r: ConsRow) =>
    r.kind === 'profit-loss' ? 1 : r.kind === 'stock-opening' ? 2 : r.kind === 'opening-diff' ? 3 : 0;
  const rows = merged.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  let grandDebit = 0;
  let grandCredit = 0;
  for (const r of rows) {
    if (r.total > 0) grandDebit += r.total;
    else grandCredit -= r.total;
  }
  return {
    rows,
    totalDebit: lists.map((l) => l.totalDebit),
    totalCredit: lists.map((l) => l.totalCredit),
    grandDebit: round2(grandDebit),
    grandCredit: round2(grandCredit),
  };
}

/* ----------------------------------------------------------- Group Summary */

export interface ConsGroupSummary {
  /** Signed (+Dr / −Cr). */
  rows: ConsRow[];
  /** Closing of the group per member (null: the member has no such group). */
  totals: (number | null)[];
  total: number;
}

export function consolidatedGroupSummary(
  members: readonly Member[],
  groupName: string,
  from: ISODate,
  to: ISODate,
): ConsGroupSummary {
  const lists = members.map((m) => {
    const g = m.books.groupByName(groupName);
    if (!g) return undefined;
    return m.books.memo(`cons|gs|${g.id}|${from}|${to}`, () =>
      groupChildrenLines(m.books, g.id, from, to, 1).map((l) =>
        l.kind === 'group' && l.refId
          ? { ...l, children: groupChildrenLines(m.books, l.refId, from, to, 1) }
          : l,
      ),
    );
  });
  const rows = mergeLines(lists, 'signed');
  const totals = members.map((m, i) => {
    if (!lists[i]) return null;
    const g = m.books.groupByName(groupName)!;
    return m.books.groupPeriod(g.id, from, to).closing;
  });
  return { rows, totals, total: sumValues(totals) };
}

/** Members that have a ledger of this name, with its id in each. */
export function membersWithLedger(
  members: readonly Member[],
  ledgerName: string,
): { member: Member; ledgerId: string }[] {
  const out: { member: Member; ledgerId: string }[] = [];
  for (const m of members) {
    const l = m.books.ledgerByName(ledgerName);
    if (l) out.push({ member: m, ledgerId: l.id });
  }
  return out;
}

/** Flatten rows (with children when `detailed`) for display/export. */
export function flattenRows(rows: readonly ConsRow[], detailed: boolean): ConsRow[] {
  const out: ConsRow[] = [];
  const walk = (list: readonly ConsRow[]) => {
    for (const r of list) {
      out.push(r);
      if (detailed && r.children) walk(r.children);
    }
  };
  walk(rows);
  return out;
}

/* ============================================================ copying */

/** Replace every string equal to a mapped id anywhere inside `value`. */
function deepReplaceIds<T>(value: T, map: ReadonlyMap<string, string>): T {
  if (typeof value === 'string') return (map.get(value) ?? value) as T;
  if (Array.isArray(value)) return value.map((v) => deepReplaceIds(v, map)) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = deepReplaceIds(v, map);
    return out as T;
  }
  return value;
}

/** Fresh ids for a company and its records; every reference inside the data follows. */
export function cloneWithNewIds(company: R<'company'>, records: readonly TallyRecord[]): TallyRecord[] {
  const now = new Date().toISOString();
  const map = new Map<string, string>();
  const companyId = newId();
  map.set(company.id, companyId);
  for (const r of records) map.set(r.id, newId());
  const out: TallyRecord[] = [
    {
      id: companyId,
      companyId,
      kind: 'company',
      data: deepReplaceIds(company.data, map),
      deleted: false,
      updatedAt: now,
    },
  ];
  for (const r of records) {
    out.push({
      id: map.get(r.id)!,
      companyId,
      kind: r.kind,
      data: deepReplaceIds(r.data, map),
      deleted: false,
      updatedAt: now,
    } as TallyRecord);
  }
  return out;
}

/** Every live record of a company except the company record itself. */
export function companyRecords(store: TallyStore, companyId: string): TallyRecord[] {
  const out: TallyRecord[] = [];
  for (const kind of KINDS) {
    if (kind === 'company') continue;
    for (const r of store.list(companyId, kind)) if (!r.deleted) out.push(r);
  }
  return out;
}

/** A company name not used yet ("X", "X (2)", "X (3)" …). */
export function uniqueName(name: string, existing: readonly string[]): string {
  const taken = new Set(existing.map(nameKey));
  if (!taken.has(nameKey(name))) return name;
  for (let i = 2; ; i++) {
    const candidate = `${name} (${i})`;
    if (!taken.has(nameKey(candidate))) return candidate;
  }
}

/** Start of the financial year (same day and month as `fyStart`) that holds `date`. */
export function fyStartFor(date: ISODate, fyStart: ISODate): ISODate {
  const md = fyStart.slice(5) || '04-01';
  const year = Number(date.slice(0, 4));
  const same = `${year}-${md}`;
  return same <= date ? same : `${year - 1}-${md}`;
}

/* ------------------------------------------------- closing stock allocation */

/**
 * Closing stock of an item as at `asOf` split by godown and batch. Quantities replay the
 * stock-moving entries (Physical Stock sets its godown/batch); the value is the item's
 * closing value (Books valuation) shared by quantity, so the lines add up exactly to
 * Books.stockBalance(item, asOf).
 */
export function closingAllocations(books: Books, itemId: string, asOf: ISODate): OpeningAllocation[] {
  const rec = books.stockItems.get(itemId);
  if (!rec) return [];
  const item: StockItem = rec.data;
  const closing = books.stockBalance(itemId, asOf);
  if (!closing.qty) return [];
  const notOurs = books.notOurGodowns();
  const acc = new Map<string, OpeningAllocation>();
  const keyOf = (g: string | null, b: string | undefined) => `${g ?? ''}|${(b ?? '').trim().toLowerCase()}`;
  const get = (g: string | null, b: string | undefined) => {
    const k = keyOf(g, b);
    let a = acc.get(k);
    if (!a) {
      a = { godownId: g, qty: 0, rate: 0, value: 0 };
      const batch = (b ?? '').trim();
      if (batch) a.batch = batch;
      acc.set(k, a);
    }
    return a;
  };
  for (const o of openingAllocationsOf(item)) {
    const a = get(o.godownId ?? null, o.batch);
    a.qty += o.qty || 0;
    if (o.mfgDate && !a.mfgDate) a.mfgDate = o.mfgDate;
    if (o.expiryDate && !a.expiryDate) a.expiryDate = o.expiryDate;
  }
  let last = '';
  for (const m of books.stockMovesOf(itemId)) {
    if (m.date > asOf) break;
    if (m.voucherId === last) continue;
    last = m.voucherId;
    const v = books.voucherById.get(m.voucherId);
    if (!v) continue;
    const base = books.baseOf(v);
    for (const e of v.data.inventoryEntries) {
      if (e.stockItemId !== itemId) continue;
      if (TRACKED_INVOICE_BASES.has(base) && e.trackingNo) continue;
      const a = get(e.godownId ?? null, e.batch);
      if (base === 'Physical Stock') a.qty = e.qty || 0;
      else a.qty += e.inward ? e.qty || 0 : -(e.qty || 0);
      if (e.inward) {
        if (e.mfgDate && !a.mfgDate) a.mfgDate = e.mfgDate;
        if (e.expiryDate && !a.expiryDate) a.expiryDate = e.expiryDate;
      }
    }
  }
  let lines = [...acc.values()]
    .map((a) => ({ ...a, qty: roundTo(a.qty, 4) }))
    .filter((a) => a.qty !== 0 && !(notOurs && a.godownId && notOurs.has(a.godownId)));
  // Make the quantities add up to the Books closing quantity (the replay can differ on edge cases).
  const replayed = roundTo(
    lines.reduce((s, a) => s + a.qty, 0),
    4,
  );
  const diff = roundTo(closing.qty - replayed, 4);
  if (diff !== 0) {
    if (lines.length) {
      const biggest = lines.reduce((b, a) => (Math.abs(a.qty) > Math.abs(b.qty) ? a : b));
      biggest.qty = roundTo(biggest.qty + diff, 4);
    } else lines.push({ godownId: item.openingGodownId ?? null, qty: diff, rate: 0, value: 0 });
    lines = lines.filter((a) => a.qty !== 0);
  }
  // Share the closing value by quantity; the last line takes the rounding difference.
  const rate = closing.qty ? closing.value / closing.qty : 0;
  let given = 0;
  lines.forEach((a, i) => {
    a.value = i === lines.length - 1 ? round2(closing.value - given) : round2(a.qty * rate);
    given = round2(given + a.value);
    a.rate = a.qty ? roundTo(a.value / a.qty, 4) : 0;
  });
  return lines;
}

/* ------------------------------------------------------------------ split */

export interface SplitOptions {
  /** First date of the second company (the first keeps everything before it). */
  splitFrom: ISODate;
  firstName?: string;
  secondName?: string;
}

export interface SplitResult {
  first: TallyRecord[];
  second: TallyRecord[];
  firstId: string;
  secondId: string;
  /** Vouchers in each company. */
  firstVouchers: number;
  secondVouchers: number;
}

/** Why a company cannot be split at `splitFrom` (null → it can). */
export function splitProblem(store: TallyStore, companyId: string, splitFrom: ISODate | null): string | null {
  const company = store.get<'company'>(companyId);
  if (!company) return 'Company not found.';
  if (isGroupCompany(company)) return 'A Group Company has no data of its own to split.';
  if (!splitFrom) return 'Enter the date to split from.';
  if (splitFrom <= company.data.booksFrom)
    return `Split from must be after the books beginning date (${formatDate(company.data.booksFrom)}).`;
  return null;
}

/** Opening balances of the second company: closing balances of the original as at `asOf`. */
function carryForward(books: Books, r: TallyRecord, asOf: ISODate): TallyRecord {
  if (r.kind === 'ledger') {
    const rec = r as R<'ledger'>;
    const d = { ...rec.data };
    if (books.isRevenueGroup(d.groupId)) {
      d.openingBalance = 0;
      delete d.openingBills;
    } else if (d.special === 'profit-loss' || books.profitLossLedger()?.id === rec.id) {
      d.openingBalance = books.profitLossBalance(asOf);
      delete d.openingBills;
    } else {
      d.openingBalance = books.ledgerBalance(rec.id, asOf);
      if (d.billWise) {
        const bills = pendingBills(books, rec.id, asOf);
        if (bills.length)
          d.openingBills = bills.map((b) => ({
            name: b.name,
            date: b.date,
            amount: b.amount,
            ...(b.dueDate ? { dueDate: b.dueDate } : {}),
          }));
        else delete d.openingBills;
      }
    }
    return { ...rec, data: d };
  }
  if (r.kind === 'stockItem') {
    const rec = r as R<'stockItem'>;
    const d: StockItem = { ...rec.data };
    const closing = books.stockBalance(rec.id, asOf);
    const lines = closingAllocations(books, rec.id, asOf);
    d.openingQty = closing.qty;
    d.openingValue = closing.qty ? closing.value : 0;
    d.openingRate = closing.qty ? roundTo(closing.value / closing.qty, 4) : 0;
    delete d.openingAllocations;
    delete d.openingBatch;
    delete d.openingMfgDate;
    delete d.openingExpiryDate;
    const first = lines[0];
    if (first) {
      d.openingGodownId = first.godownId;
      if (first.batch) d.openingBatch = first.batch;
      if (first.mfgDate) d.openingMfgDate = first.mfgDate;
      if (first.expiryDate) d.openingExpiryDate = first.expiryDate;
      if (lines.length > 1) d.openingAllocations = lines;
    }
    return { ...rec, data: d };
  }
  return r;
}

/** Records that are not carried into split / copied companies (history of the original). */
const NOT_COPIED: ReadonlySet<Kind> = new Set<Kind>(['editLog']);

/**
 * Split Company Data (Alt+Y → Split): two NEW companies; the original is left as it is.
 * The second company's books begin on `splitFrom`, and its opening balances are the
 * original's closing balances on the day before.
 */
export function splitCompany(store: TallyStore, companyId: string, opts: SplitOptions): SplitResult {
  const problem = splitProblem(store, companyId, opts.splitFrom);
  if (problem) throw new Error(problem);
  const company = store.get<'company'>(companyId)!;
  const books = getBooks(store, companyId);
  const D = opts.splitFrom;
  const end1 = addDays(D, -1);
  const records = companyRecords(store, companyId).filter((r) => !NOT_COPIED.has(r.kind));
  const masters = records.filter((r) => r.kind !== 'voucher');
  const vouchers = records.filter((r) => r.kind === 'voucher') as R<'voucher'>[];
  const before = vouchers.filter((v) => v.data.date < D);
  const after = vouchers.filter((v) => v.data.date >= D);
  const names = store.companies().map((c) => c.data.name);
  const base = company.data.name;
  const firstName = uniqueName(
    opts.firstName?.trim() || `${base} (${formatDate(company.data.booksFrom)} to ${formatDate(end1)})`,
    names,
  );
  const secondName = uniqueName(opts.secondName?.trim() || `${base} (from ${formatDate(D)})`, [
    ...names,
    firstName,
  ]);

  const common = (data: Company): Company => {
    const out: Company = { ...data };
    delete out.currentDate;
    delete out.groupOf;
    return out;
  };
  const firstCompany: R<'company'> = {
    ...company,
    data: { ...common(company.data), name: firstName, mailingName: company.data.mailingName || base },
  };
  const secondCompany: R<'company'> = {
    ...company,
    data: {
      ...common(company.data),
      name: secondName,
      mailingName: company.data.mailingName || base,
      fyStart: fyStartFor(D, company.data.fyStart),
      booksFrom: D,
    },
  };
  const first = cloneWithNewIds(firstCompany, [...masters, ...before]);
  const second = cloneWithNewIds(secondCompany, [
    ...masters.map((r) => carryForward(books, r, end1)),
    ...after,
  ]);
  return {
    first,
    second,
    firstId: first[0]!.id,
    secondId: second[0]!.id,
    firstVouchers: before.length,
    secondVouchers: after.length,
  };
}

/* ------------------------------------------------- company from masters */

/** Kinds copied by "Create company from existing masters" (no vouchers, history or users). */
const MASTER_ONLY_SKIP: ReadonlySet<Kind> = new Set<Kind>([
  'voucher',
  'editLog',
  'gstPortal',
  'securityUser',
  'securityRole',
]);

/**
 * A new company with the masters of `sourceId` (groups, ledgers, voucher types, items,
 * godowns, units, cost centres, payroll masters …) and no vouchers. Without `openings`
 * every ledger and item starts at zero. Tally XML origins are dropped (a new company).
 */
export function companyFromMasters(
  store: TallyStore,
  sourceId: string,
  data: Company,
  opts: { openings: boolean },
): TallyRecord[] {
  const source = store.get<'company'>(sourceId);
  if (!source) throw new Error('Company not found.');
  const strip = <T extends object>(d: T): T => {
    const out = { ...d } as T & { tally?: unknown };
    delete out.tally;
    return out;
  };
  const masters = companyRecords(store, sourceId)
    .filter((r) => !MASTER_ONLY_SKIP.has(r.kind))
    .map((r) => {
      const d = strip(r.data as object) as TallyRecord['data'];
      if (!opts.openings && r.kind === 'ledger') {
        const l = { ...(d as R<'ledger'>['data']) };
        l.openingBalance = 0;
        delete l.openingBills;
        return { ...r, data: l } as TallyRecord;
      }
      if (!opts.openings && r.kind === 'stockItem') {
        const s = { ...(d as StockItem) };
        s.openingQty = 0;
        s.openingRate = 0;
        s.openingValue = 0;
        delete s.openingAllocations;
        delete s.openingBatch;
        delete s.openingMfgDate;
        delete s.openingExpiryDate;
        return { ...r, data: s } as TallyRecord;
      }
      return { ...r, data: d } as TallyRecord;
    });
  const company: R<'company'> = { ...source, data: { ...data } };
  delete company.data.tallySource;
  delete company.data.currentDate;
  delete company.data.groupOf;
  return cloneWithNewIds(company, masters);
}
