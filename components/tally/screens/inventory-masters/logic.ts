/**
 * Inventory masters — pure helpers (no React): names, defaults, validation,
 * deletion rules and the tree rows of the "<kind>.list" screens.
 * Unit-tested in tests/unit/tally-inventory-masters-logic.test.ts.
 */
import type { Books } from '@/lib/tally/engine/books';
import { formatAmount, formatQty, roundTo } from '@/lib/tally/format';
import type {
  Godown,
  KindData,
  StockCategory,
  StockGroup,
  StockItem,
  TallyRecord,
  Unit,
} from '@/lib/tally/types';

export type InvKind = 'stockGroup' | 'stockCategory' | 'stockItem' | 'unit' | 'godown';

export const INV_KINDS: readonly InvKind[] = ['stockGroup', 'stockCategory', 'stockItem', 'unit', 'godown'];

export interface InvKindInfo {
  label: string;
  plural: string;
}

export const INV_KIND_INFO: Record<InvKind, InvKindInfo> = {
  stockGroup: { label: 'Stock Group', plural: 'Stock Groups' },
  stockCategory: { label: 'Stock Category', plural: 'Stock Categories' },
  stockItem: { label: 'Stock Item', plural: 'Stock Items' },
  unit: { label: 'Unit', plural: 'Units' },
  godown: { label: 'Godown', plural: 'Godowns' },
};

export function isInvKind(kind: string): kind is InvKind {
  return (INV_KINDS as readonly string[]).includes(kind);
}

/** Display name of an inventory master (units are known by their symbol). */
export function invName(kind: InvKind, data: KindData[InvKind]): string {
  if (kind === 'unit') return (data as Unit).symbol;
  return (data as { name: string }).name;
}

/** Comparison key for names: trimmed, single-spaced, case-insensitive. */
export function normName(s: string | undefined | null): string {
  return (s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Collapse inner whitespace and trim (what gets stored). */
export function cleanName(s: string | undefined | null): string {
  return (s ?? '').trim().replace(/\s+/g, ' ');
}

type AnyInv = TallyRecord<InvKind>;

/**
 * Name/alias clash check inside one kind. Returns an error message or null.
 * A name may not equal another master's name or alias (and vice versa).
 */
export function duplicateMessage(
  kind: InvKind,
  records: readonly AnyInv[],
  name: string,
  selfId?: string,
  alias?: string,
): string | null {
  const n = normName(name);
  const a = normName(alias);
  if (a && a === n) return 'Alias cannot be the same as the name';
  for (const r of records) {
    if (r.id === selfId) continue;
    const other = normName(invName(kind, r.data));
    const otherAlias = normName((r.data as { alias?: string }).alias);
    if (n && (n === other || n === otherAlias))
      return `${INV_KIND_INFO[kind].label} "${cleanName(name)}" already exists (Duplicate Entry)`;
    if (a && (a === other || a === otherAlias))
      return `"${cleanName(alias)}" is already used by ${INV_KIND_INFO[kind].label} "${invName(kind, r.data)}"`;
  }
  return null;
}

/** Ids of every record under `id` (children, grand-children …) for parent-linked kinds. */
export function descendantIds(
  records: readonly { id: string; data: { parentId: string | null } }[],
  id: string,
): Set<string> {
  const children = new Map<string, string[]>();
  for (const r of records) {
    const p = r.data.parentId ?? '';
    const list = children.get(p);
    if (list) list.push(r.id);
    else children.set(p, [r.id]);
  }
  const out = new Set<string>();
  const stack = [...(children.get(id) ?? [])];
  while (stack.length) {
    const cur = stack.pop()!;
    if (out.has(cur)) continue;
    out.add(cur);
    stack.push(...(children.get(cur) ?? []));
  }
  return out;
}

/* ------------------------------------------------------------------ units */

/** "12" / "2.5" — conversion factors without trailing zeros. */
export function formatFactor(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '';
  return String(roundTo(n, 4));
}

/** Symbol of a compound unit: "Box of 12 Pcs". */
export function compoundSymbol(first: string, conversion: number | null | undefined, second: string): string {
  return `${first} of ${formatFactor(conversion)} ${second}`.replace(/\s+/g, ' ').trim();
}

/** Text of the alternate-unit relation of a stock item: "1 Box = 12 Pcs". */
export function altUnitText(books: Books, item: StockItem): string {
  if (!item.altUnitId || !item.unitId) return '';
  const alt = books.unitSymbol(item.altUnitId);
  const main = books.unitSymbol(item.unitId);
  return `${formatFactor(item.altConversion ?? 1)} ${alt} = ${formatFactor(item.conversion ?? 1)} ${main}`;
}

/* --------------------------------------------------------------- defaults */

/** New stock group: under Primary, quantities added, GST applicability undefined (items decide). */
export function defaultStockGroup(): StockGroup {
  return { name: '', parentId: null, addQuantities: true };
}

export function defaultStockCategory(): StockCategory {
  return { name: '', parentId: null };
}

export function defaultUnit(): Unit {
  return { type: 'simple', symbol: '', formalName: '', decimals: 0 };
}

export function defaultGodown(): Godown {
  return { name: '', parentId: null, address: '', thirdParty: false };
}

export function defaultStockItem(opts: { gst: boolean; mainGodownId: string | null }): StockItem {
  return {
    name: '',
    groupId: null,
    categoryId: null,
    unitId: null,
    altUnitId: null,
    gstApplicable: opts.gst,
    taxability: opts.gst ? 'taxable' : undefined,
    typeOfSupply: 'goods',
    costingMethod: 'avg',
    marketValuation: 'avg-price',
    openingQty: 0,
    openingRate: 0,
    openingValue: 0,
    openingGodownId: opts.mainGodownId,
  };
}

/** The reserved "Main Location" godown (or the first godown named so). */
export function mainGodownId(books: Books): string | null {
  let byName: string | null = null;
  for (const g of books.godowns.values()) {
    if (g.data.reserved) return g.id;
    if (!byName && normName(g.data.name) === 'main location') byName = g.id;
  }
  return byName;
}

/* ------------------------------------------------------- opening balance */

/** Opening value auto-computed from quantity × rate (rounded to paise). */
export function openingValueOf(qty: number | null | undefined, rate: number | null | undefined): number {
  const q = qty ?? 0;
  const r = rate ?? 0;
  return roundTo(q * r, 2);
}

/** Rate implied by an edited value (value ÷ qty), or the old rate when qty is 0. */
export function rateFromValue(
  qty: number | null | undefined,
  value: number | null | undefined,
  fallback = 0,
): number {
  const q = qty ?? 0;
  if (!q) return fallback;
  return roundTo((value ?? 0) / q, 4);
}

/* ---------------------------------------------------------------- deletion */

export const COSTING_METHODS: readonly { value: StockItem['costingMethod']; label: string }[] = [
  { value: 'avg', label: 'Avg. Cost' },
  { value: 'fifo', label: 'FIFO' },
  { value: 'lifo', label: 'LIFO Annual' },
  { value: 'last-purchase', label: 'Last Purchase Cost' },
  { value: 'standard', label: 'Std. Cost' },
];

export const MARKET_METHODS: readonly { value: StockItem['marketValuation']; label: string }[] = [
  { value: 'avg-price', label: 'Avg. Price' },
  { value: 'last-sale', label: 'Last Sale Price' },
  { value: 'std-price', label: 'Std. Price' },
];

export const TAXABILITY: readonly { value: NonNullable<StockItem['taxability']>; label: string }[] = [
  { value: 'exempt', label: 'Exempt' },
  { value: 'nil-rated', label: 'Nil Rated' },
  { value: 'non-gst', label: 'Non-GST' },
  { value: 'taxable', label: 'Taxable' },
];

export const SUPPLY_TYPES: readonly { value: NonNullable<StockItem['typeOfSupply']>; label: string }[] = [
  { value: 'goods', label: 'Goods' },
  { value: 'services', label: 'Services' },
];

/** Count vouchers whose inventory lines match `pred` (stops at `limit`). */
function countVouchers(
  books: Books,
  pred: (e: Books['vouchers'][number]['data']['inventoryEntries'][number]) => boolean,
  limit = 1,
): number {
  let n = 0;
  for (const v of books.vouchers) {
    for (const e of v.data.inventoryEntries ?? []) {
      if (pred(e)) {
        n++;
        break;
      }
    }
    if (n >= limit) break;
  }
  return n;
}

/**
 * Why a master cannot be deleted (null → it can). Mirrors TallyPrime: masters
 * that are used in vouchers or by other masters, and reserved masters, stay.
 */
export function deleteBlocker(books: Books, kind: InvKind, id: string): string | null {
  switch (kind) {
    case 'stockItem': {
      if (countVouchers(books, (e) => e.stockItemId === id))
        return 'Cannot delete: this Stock Item is used in vouchers.';
      return null;
    }
    case 'stockGroup': {
      for (const g of books.stockGroups.values())
        if (g.data.parentId === id) return 'Cannot delete: this Stock Group has sub-groups under it.';
      for (const i of books.stockItems.values())
        if (i.data.groupId === id) return 'Cannot delete: Stock Items exist under this Stock Group.';
      return null;
    }
    case 'stockCategory': {
      for (const c of books.stockCategories.values())
        if (c.data.parentId === id) return 'Cannot delete: this Stock Category has sub-categories under it.';
      for (const i of books.stockItems.values())
        if (i.data.categoryId === id) return 'Cannot delete: Stock Items use this Stock Category.';
      return null;
    }
    case 'unit': {
      for (const i of books.stockItems.values()) {
        if (i.data.unitId === id || i.data.altUnitId === id)
          return `Cannot delete: Stock Item "${i.data.name}" uses this Unit.`;
      }
      for (const u of books.units.values()) {
        if (u.id !== id && (u.data.firstUnitId === id || u.data.secondUnitId === id)) {
          return `Cannot delete: compound unit "${u.data.symbol}" is made from this Unit.`;
        }
      }
      if (countVouchers(books, (e) => e.perUnitId === id))
        return 'Cannot delete: this Unit is used in vouchers.';
      return null;
    }
    case 'godown': {
      const g = books.godowns.get(id);
      if (g?.data.reserved) return `Cannot delete: "${g.data.name}" is a reserved Godown.`;
      for (const x of books.godowns.values())
        if (x.data.parentId === id) return 'Cannot delete: other Godowns are under this Godown.';
      for (const i of books.stockItems.values()) {
        if (i.data.openingGodownId === id && i.data.openingQty)
          return `Cannot delete: opening stock of "${i.data.name}" is in this Godown.`;
      }
      if (countVouchers(books, (e) => e.godownId === id))
        return 'Cannot delete: this Godown is used in vouchers.';
      return null;
    }
  }
}

/* -------------------------------------------------------------- tree rows */

export interface TreeRow {
  /** Unique row key. */
  key: string;
  /** Record the row opens. */
  id: string;
  kind: InvKind;
  label: string;
  level: number;
  /** Group-like row (bold). */
  bold?: boolean;
  /** Extra right-hand columns (by column key). */
  cells?: Record<string, string>;
  /** Lower-case search text (name + alias). */
  search: string;
}

function searchText(name: string, alias?: string): string {
  return `${name} ${alias ?? ''}`.toLowerCase();
}

function byName<T extends { data: { name: string } }>(a: T, b: T): number {
  return a.data.name.localeCompare(b.data.name);
}

/** Generic parent tree (stock groups, categories, godowns), depth-first, alphabetical. */
function parentTree<K extends 'stockGroup' | 'stockCategory' | 'godown'>(
  kind: K,
  records: readonly TallyRecord<K>[],
  cells?: (r: TallyRecord<K>) => Record<string, string>,
): TreeRow[] {
  const children = new Map<string, TallyRecord<K>[]>();
  const ids = new Set(records.map((r) => r.id));
  for (const r of records) {
    const data = r.data as { parentId: string | null };
    const p = data.parentId && ids.has(data.parentId) ? data.parentId : '';
    const list = children.get(p);
    if (list) list.push(r);
    else children.set(p, [r]);
  }
  for (const list of children.values()) list.sort((a, b) => byName(a as never, b as never));
  const out: TreeRow[] = [];
  const seen = new Set<string>();
  const walk = (parent: string, level: number) => {
    for (const r of children.get(parent) ?? []) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      const d = r.data as { name: string; alias?: string };
      const hasChildren = (children.get(r.id)?.length ?? 0) > 0;
      out.push({
        key: r.id,
        id: r.id,
        kind,
        label: d.name,
        level,
        bold: level === 0 || hasChildren,
        cells: cells?.(r),
        search: searchText(d.name, d.alias),
      });
      walk(r.id, level + 1);
    }
  };
  walk('', 0);
  return out;
}

export function stockGroupRows(books: Books): TreeRow[] {
  const groups = [...books.stockGroups.values()];
  const itemCount = new Map<string, number>();
  for (const i of books.stockItems.values()) {
    const g = i.data.groupId ?? '';
    itemCount.set(g, (itemCount.get(g) ?? 0) + 1);
  }
  return parentTree('stockGroup', groups, (r) => ({
    under: r.data.parentId ? (books.stockGroups.get(r.data.parentId)?.data.name ?? '') : '♦ Primary',
    items: String(itemCount.get(r.id) ?? 0),
  }));
}

export function stockCategoryRows(books: Books): TreeRow[] {
  const cats = [...books.stockCategories.values()];
  return parentTree('stockCategory', cats, (r) => ({
    under: r.data.parentId ? (books.stockCategories.get(r.data.parentId)?.data.name ?? '') : '♦ Primary',
  }));
}

export function godownRows(books: Books): TreeRow[] {
  const gds = [...books.godowns.values()];
  return parentTree('godown', gds, (r) => ({
    under: r.data.parentId ? (books.godowns.get(r.data.parentId)?.data.name ?? '') : '♦ Primary',
    address: (r.data.address ?? '').split('\n').filter(Boolean).join(', '),
  }));
}

export function unitRows(books: Books): TreeRow[] {
  const units = [...books.units.values()].sort((a, b) => a.data.symbol.localeCompare(b.data.symbol));
  return units.map((u) => ({
    key: u.id,
    id: u.id,
    kind: 'unit' as const,
    label: u.data.symbol,
    level: 0,
    cells: {
      formal: u.data.formalName ?? '',
      type: u.data.type === 'compound' ? 'Compound' : 'Simple',
      uqc: u.data.uqc ?? '',
    },
    search: searchText(u.data.symbol, u.data.formalName),
  }));
}

/**
 * Stock items under their stock groups (groups bold, items indented), like
 * Chart of Accounts → Stock Items. Items under Primary come first.
 */
export function stockItemRows(books: Books): TreeRow[] {
  const groupChildren = new Map<string, TallyRecord<'stockGroup'>[]>();
  for (const g of books.stockGroups.values()) {
    const p = g.data.parentId && books.stockGroups.has(g.data.parentId) ? g.data.parentId : '';
    const list = groupChildren.get(p);
    if (list) list.push(g);
    else groupChildren.set(p, [g]);
  }
  for (const list of groupChildren.values()) list.sort(byName);
  const itemsByGroup = new Map<string, TallyRecord<'stockItem'>[]>();
  for (const i of books.stockItems.values()) {
    const g = i.data.groupId && books.stockGroups.has(i.data.groupId) ? i.data.groupId : '';
    const list = itemsByGroup.get(g);
    if (list) list.push(i);
    else itemsByGroup.set(g, [i]);
  }
  for (const list of itemsByGroup.values()) list.sort(byName);

  const out: TreeRow[] = [];
  const itemRow = (i: TallyRecord<'stockItem'>, level: number): TreeRow => {
    const unit = books.unitSymbol(i.data.unitId);
    const decimals = books.unitDecimals(i.data.unitId);
    return {
      key: i.id,
      id: i.id,
      kind: 'stockItem',
      label: i.data.name,
      level,
      cells: {
        units: unit,
        qty: i.data.openingQty ? formatQty(i.data.openingQty, unit, decimals) : '',
        value: i.data.openingValue ? formatAmount(i.data.openingValue) : '',
      },
      search: searchText(i.data.name, `${i.data.alias ?? ''} ${i.data.partNo ?? ''}`),
    };
  };
  for (const i of itemsByGroup.get('') ?? []) out.push(itemRow(i, 0));
  const seen = new Set<string>();
  const walk = (parent: string, level: number) => {
    for (const g of groupChildren.get(parent) ?? []) {
      if (seen.has(g.id)) continue;
      seen.add(g.id);
      out.push({
        key: `g:${g.id}`,
        id: g.id,
        kind: 'stockGroup',
        label: g.data.name,
        level,
        bold: true,
        search: searchText(g.data.name, g.data.alias),
      });
      walk(g.id, level + 1);
      for (const i of itemsByGroup.get(g.id) ?? []) out.push(itemRow(i, level + 1));
    }
  };
  walk('', 0);
  return out;
}

/**
 * Filter tree rows by a typed query. Matching rows are kept together with
 * their ancestors (so the tree still reads correctly).
 */
export function filterTree(rows: readonly TreeRow[], query: string): TreeRow[] {
  const q = query.trim().toLowerCase();
  if (!q) return rows as TreeRow[];
  const keep = new Array<boolean>(rows.length).fill(false);
  const stack: number[] = []; // indexes of the current ancestors by level
  rows.forEach((r, i) => {
    stack.length = r.level;
    if (r.search.includes(q)) {
      keep[i] = true;
      for (const a of stack) keep[a] = true;
    }
    stack[r.level] = i;
  });
  return rows.filter((_, i) => keep[i]);
}

/** Masters of a kind sorted by display name (Page Up / Page Down order). */
export function sortedIds(books: Books, kind: InvKind): string[] {
  const map =
    kind === 'stockGroup'
      ? books.stockGroups
      : kind === 'stockCategory'
        ? books.stockCategories
        : kind === 'stockItem'
          ? books.stockItems
          : kind === 'unit'
            ? books.units
            : books.godowns;
  return [...(map as Map<string, AnyInv>).values()]
    .sort((a, b) => invName(kind, a.data).localeCompare(invName(kind, b.data)))
    .map((r) => r.id);
}

/** Record map of a kind from Books. */
export function recordsOf(books: Books, kind: InvKind): AnyInv[] {
  switch (kind) {
    case 'stockGroup':
      return [...books.stockGroups.values()];
    case 'stockCategory':
      return [...books.stockCategories.values()];
    case 'stockItem':
      return [...books.stockItems.values()];
    case 'unit':
      return [...books.units.values()];
    case 'godown':
      return [...books.godowns.values()];
  }
}
