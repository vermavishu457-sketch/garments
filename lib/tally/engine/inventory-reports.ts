/**
 * Inventory reports — pure computations over `Books` (no React):
 *
 *   itemPeriod        opening / inwards / outwards / closing of one item for a period
 *   stockSummary      Stock Summary / Stock Group Summary / Godown Summary lines (group tree)
 *   categorySummary   Stock Category Summary lines (category tree)
 *   stockMonthly      Stock Item (or Stock Group) Monthly Summary
 *   stockItemVouchers Stock Item Vouchers (running closing balance)
 *   godownList        Godowns with their closing stock
 *   movementAnalysis  item-wise inwards / outwards with the parties involved
 *   orderOutstanding  Sales / Purchase order lines: ordered vs delivered (by order no.)
 *   reorderStatus     closing + pending orders vs reorder level
 *   negativeStock     items (and godowns) with negative closing quantity
 *
 * Valuation follows Books.stockBalance (weighted average cost of opening + all
 * inwards up to the date) so "Default" values agree with the Balance Sheet's
 * closing stock. Other valuation methods (F8 / Ctrl+B) are display options.
 *
 * Every function is memoised per Books instance (Books is rebuilt when the store
 * changes), so screens can call them on every render.
 */
import { addDays, monthsOfPeriod, round2, roundTo } from '../format';
import type { ISODate, StockItem, TallyRecord, VoucherBase } from '../types';
import type { Books, StockMove } from './books';

/* ----------------------------------------------------------------- types -- */

export type Valuation =
  'default' | 'avg-cost' | 'last-purchase' | 'std-cost' | 'last-sale' | 'avg-price' | 'zero';

export const VALUATIONS: { value: Valuation; label: string }[] = [
  { value: 'default', label: 'Default' },
  { value: 'avg-cost', label: 'Average Cost' },
  { value: 'last-purchase', label: 'Last Purchase Cost' },
  { value: 'std-cost', label: 'Standard Cost' },
  { value: 'avg-price', label: 'Average Price' },
  { value: 'last-sale', label: 'Last Sale Price' },
  { value: 'zero', label: 'Zero Cost' },
];

export function valuationLabel(v: Valuation): string {
  return VALUATIONS.find((x) => x.value === v)?.label ?? 'Default';
}

export interface QtyValue {
  qty: number;
  rate: number;
  value: number;
}

export interface ItemPeriod {
  opening: QtyValue;
  inwards: QtyValue;
  outwards: QtyValue;
  closing: QtyValue;
  /** Cost of the quantity that went out (outwards qty × average cost). */
  consumption: number;
  /** Outwards value − consumption. */
  grossProfit: number;
}

export interface StockLine {
  kind: 'group' | 'item' | 'category' | 'godown';
  id: string;
  name: string;
  level: number;
  hasChildren: boolean;
  /** Unit symbol ('' when the subtree mixes units). */
  unit: string;
  decimals: number;
  /** Quantities are meaningful (items; groups that add quantities of one unit). */
  showQty: boolean;
  data: ItemPeriod;
}

export interface StockSummaryResult {
  lines: StockLine[];
  total: StockLine;
}

export interface StockSummaryOptions {
  from: ISODate;
  to: ISODate;
  /** Root stock group ('' / null / undefined → Primary). */
  stockGroupId?: string | null;
  /** Only stock in this godown (and its sub-godowns). */
  godownId?: string | null;
  /** Only items of this stock category (and its sub-categories). */
  categoryId?: string | null;
  valuation?: Valuation;
  /** Flat list of all items under the root (F5 Stock Item-wise). */
  itemWise?: boolean;
  /** Expand every group (Detailed, Alt+F1/Alt+F5). */
  expandAll?: boolean;
  /** Groups expanded one by one (Shift+Enter). */
  expanded?: ReadonlySet<string>;
  /** Hide items whose every figure is zero. */
  hideZero?: boolean;
}

/* ----------------------------------------------------------------- memo --- */

const memoCache = new WeakMap<Books, Map<string, unknown>>();

function memo<T>(books: Books, key: string, fn: () => T): T {
  let m = memoCache.get(books);
  if (!m) {
    m = new Map();
    memoCache.set(books, m);
  }
  if (m.has(key)) return m.get(key) as T;
  const v = fn();
  m.set(key, v);
  return v;
}

const ZERO: QtyValue = { qty: 0, rate: 0, value: 0 };

function emptyPeriod(): ItemPeriod {
  return { opening: ZERO, inwards: ZERO, outwards: ZERO, closing: ZERO, consumption: 0, grossProfit: 0 };
}

function qv(qty: number, value: number, rate?: number): QtyValue {
  const q = roundTo(qty, 4);
  const v = round2(value);
  const r = rate !== undefined ? roundTo(rate, 4) : q !== 0 ? roundTo(Math.abs(v / q), 4) : 0;
  return { qty: q, rate: r, value: v };
}

/* ------------------------------------------------------------- godowns ---- */

/** Id of the "Main Location" godown (where items without a godown live). */
export function mainGodownId(books: Books): string | null {
  return memo(books, 'main-godown', () => {
    for (const g of books.godowns.values()) if (g.data.name === 'Main Location') return g.id;
    for (const g of books.godowns.values()) if (!g.data.parentId) return g.id;
    return null;
  });
}

/** Godown ids of the subtree rooted at `godownId` (inclusive). */
export function godownSubtree(books: Books, godownId: string): Set<string> {
  return memo(books, `godown-subtree|${godownId}`, () => {
    const children = new Map<string, string[]>();
    for (const g of books.godowns.values()) {
      const p = g.data.parentId ?? '';
      const list = children.get(p);
      if (list) list.push(g.id);
      else children.set(p, [g.id]);
    }
    const out = new Set<string>();
    const walk = (id: string) => {
      if (out.has(id)) return;
      out.add(id);
      for (const c of children.get(id) ?? []) walk(c);
    };
    walk(godownId);
    return out;
  });
}

/* --------------------------------------------------------------- runner --- */

/**
 * Replays an item's stock movements in date order. With no godown filter it
 * mirrors Books.stockBalance exactly. Movements without a godown count as Main
 * Location and Physical Stock counts set that godown only.
 */
class StockRunner {
  qty = 0;
  inQty = 0;
  inValue = 0;
  outQty = 0;
  outValue = 0;
  lastInRate: number | null = null;
  lastOutRate: number | null = null;
  private readonly byGodown: Map<string, number> | null;

  constructor(
    private readonly item: StockItem,
    private readonly gset: Set<string> | null,
    private readonly mainId: string | null,
  ) {
    // Always per godown: a Physical Stock count replaces only its own godown's quantity.
    this.byGodown = new Map();
    const openingKey = item.openingGodownId ?? mainId ?? '';
    // Opening split over godowns / batches (company-tools: Split Company Data).
    if (item.openingAllocations?.length) {
      for (const a of item.openingAllocations) {
        const key = a.godownId ?? mainId ?? '';
        if (gset && !gset.has(key)) continue;
        this.qty += a.qty || 0;
        this.inValue += a.value || 0;
        this.byGodown.set(key, (this.byGodown.get(key) ?? 0) + (a.qty || 0));
      }
      this.inQty = this.qty;
      if (this.qty > 0 && this.inValue > 0) this.lastInRate = this.inValue / this.qty;
    } else if (!gset || gset.has(openingKey)) {
      this.qty = item.openingQty || 0;
      this.inQty = this.qty;
      this.inValue = item.openingValue || 0;
      if (this.byGodown) this.byGodown.set(openingKey, this.qty);
      if (this.qty > 0 && this.inValue > 0) this.lastInRate = this.inValue / this.qty;
    }
  }

  /** Does the movement belong to the filtered godowns? */
  accepts(m: StockMove): boolean {
    if (!this.gset) return true;
    return this.gset.has(m.godownId ?? this.mainId ?? '');
  }

  /** Apply a movement; returns the signed quantity change. */
  apply(m: StockMove): { dq: number; inValue: number; outValue: number } {
    if (m.physical !== undefined) {
      let diff: number;
      if (this.byGodown) {
        const key = m.godownId ?? this.mainId ?? '';
        diff = m.physical - (this.byGodown.get(key) ?? 0);
        this.byGodown.set(key, m.physical);
        this.qty += diff;
      } else {
        diff = m.physical - this.qty;
        this.qty = m.physical;
      }
      if (diff > 0) this.inQty += diff;
      else this.outQty -= diff;
      return { dq: diff, inValue: 0, outValue: 0 };
    }
    this.qty += m.qty;
    if (this.byGodown) {
      const key = m.godownId ?? this.mainId ?? '';
      this.byGodown.set(key, (this.byGodown.get(key) ?? 0) + m.qty);
    }
    if (m.qty > 0) {
      this.inQty += m.qty;
      this.inValue += m.inValue;
      if (m.inValue > 0) this.lastInRate = m.inValue / m.qty;
      return { dq: m.qty, inValue: m.inValue, outValue: 0 };
    }
    this.outQty -= m.qty;
    this.outValue += m.outValue;
    if (m.outValue > 0 && m.qty < 0) this.lastOutRate = m.outValue / -m.qty;
    return { dq: m.qty, inValue: 0, outValue: m.outValue };
  }

  /** Weighted average cost (same fallback as Books.stockBalance). */
  avgRate(): number {
    const d = this.item;
    return this.inQty > 0 && this.inValue > 0
      ? this.inValue / this.inQty
      : d.openingRate || d.standardCost || 0;
  }

  rate(valuation: Valuation): number {
    switch (valuation) {
      case 'last-purchase':
        return this.lastInRate ?? this.avgRate();
      case 'std-cost':
        return this.item.standardCost || 0;
      case 'last-sale':
        return this.lastOutRate ?? 0;
      case 'avg-price':
        return this.outQty > 0 ? this.outValue / this.outQty : 0;
      case 'zero':
        return 0;
      default:
        return this.avgRate();
    }
  }

  snapshot(valuation: Valuation): Snapshot {
    const rate = this.rate(valuation);
    const qty = roundTo(this.qty, 4);
    return {
      qty,
      rate: roundTo(rate, 4),
      value: qty === 0 ? 0 : round2(this.qty * rate),
      inQty: this.inQty,
      inValue: this.inValue,
      outQty: this.outQty,
      outValue: this.outValue,
      avgRate: this.avgRate(),
    };
  }
}

interface Snapshot {
  qty: number;
  rate: number;
  value: number;
  inQty: number;
  inValue: number;
  outQty: number;
  outValue: number;
  avgRate: number;
}

function godownSet(books: Books, godownId: string | null | undefined): Set<string> | null {
  if (godownId === undefined || godownId === null || godownId === '') return null;
  return godownSubtree(books, godownId);
}

function between(a: Snapshot, b: Snapshot, valuation: Valuation): ItemPeriod {
  const inQty = b.inQty - a.inQty;
  const inValue = b.inValue - a.inValue;
  const outQty = b.outQty - a.outQty;
  const outValue = b.outValue - a.outValue;
  const consumption = valuation === 'zero' ? 0 : round2(outQty * b.avgRate);
  return {
    opening: { qty: a.qty, rate: a.rate, value: a.value },
    inwards: qv(inQty, inValue),
    outwards: qv(outQty, outValue),
    closing: { qty: b.qty, rate: b.rate, value: b.value },
    consumption,
    grossProfit: round2(outValue - consumption),
  };
}

/* ------------------------------------------------------------ item period -- */

/** Opening (as at from − 1), inwards, outwards and closing (as at `to`) of one item. */
export function itemPeriod(
  books: Books,
  itemId: string,
  from: ISODate,
  to: ISODate,
  opts: { godownId?: string | null; valuation?: Valuation } = {},
): ItemPeriod {
  const valuation = opts.valuation ?? 'default';
  return memo(books, `ip|${itemId}|${from}|${to}|${opts.godownId ?? ''}|${valuation}`, () => {
    const item = books.stockItems.get(itemId);
    if (!item) return emptyPeriod();
    const runner = new StockRunner(item.data, godownSet(books, opts.godownId), mainGodownId(books));
    const moves = books.stockMovesOf(itemId);
    let i = 0;
    for (; i < moves.length && moves[i]!.date < from; i++)
      if (runner.accepts(moves[i]!)) runner.apply(moves[i]!);
    const start = runner.snapshot(valuation);
    for (; i < moves.length && moves[i]!.date <= to; i++)
      if (runner.accepts(moves[i]!)) runner.apply(moves[i]!);
    const end = runner.snapshot(valuation);
    return between(start, end, valuation);
  });
}

function isZeroPeriod(p: ItemPeriod): boolean {
  return (
    !p.opening.qty &&
    !p.opening.value &&
    !p.inwards.qty &&
    !p.inwards.value &&
    !p.outwards.qty &&
    !p.outwards.value &&
    !p.closing.qty &&
    !p.closing.value
  );
}

function addPeriods(a: ItemPeriod, b: ItemPeriod): ItemPeriod {
  const add = (x: QtyValue, y: QtyValue) => qv(x.qty + y.qty, x.value + y.value);
  return {
    opening: add(a.opening, b.opening),
    inwards: add(a.inwards, b.inwards),
    outwards: add(a.outwards, b.outwards),
    closing: add(a.closing, b.closing),
    consumption: round2(a.consumption + b.consumption),
    grossProfit: round2(a.grossProfit + b.grossProfit),
  };
}

/* --------------------------------------------------------------- trees ---- */

function itemUnit(books: Books, itemId: string): { unit: string; decimals: number } {
  const unitId = books.stockItems.get(itemId)?.data.unitId;
  return { unit: books.unitSymbol(unitId), decimals: books.unitDecimals(unitId) };
}

interface TreeSpec {
  /** Child node ids of a node ('' = top). */
  children(id: string): string[];
  /** Item ids directly in a node ('' = top). */
  items(id: string): string[];
  nodeName(id: string): string;
  /** Quantities of items under this node may be added (Stock Group "Add quantities"). */
  addQty(id: string): boolean;
  kind: 'group' | 'category';
}

interface NodeAgg {
  data: ItemPeriod;
  unit: string | null; // null → mixed
  decimals: number;
  itemCount: number;
  allAddable: boolean;
}

function buildTree(
  books: Books,
  spec: TreeSpec,
  root: string,
  itemData: (id: string) => ItemPeriod | null,
  opts: {
    itemWise?: boolean;
    expandAll?: boolean;
    expanded?: ReadonlySet<string>;
    hideZero?: boolean;
    hideEmptyNodes?: boolean;
  },
): StockSummaryResult {
  const aggs = new Map<string, NodeAgg>();
  const included = (id: string): ItemPeriod | null => {
    const d = itemData(id);
    if (!d) return null;
    if (opts.hideZero && isZeroPeriod(d)) return null;
    return d;
  };
  const agg = (id: string, seen: Set<string> = new Set()): NodeAgg => {
    const hit = aggs.get(id);
    if (hit) return hit;
    let data = emptyPeriod();
    let unit: string | null | undefined;
    let decimals = 0;
    let itemCount = 0;
    let allAddable = id === '' ? true : spec.addQty(id);
    seen.add(id);
    for (const itemId of spec.items(id)) {
      const d = included(itemId);
      if (!d) continue;
      data = addPeriods(data, d);
      const u = itemUnit(books, itemId);
      if (unit === undefined) {
        unit = u.unit;
        decimals = u.decimals;
      } else if (unit !== u.unit) unit = null;
      else decimals = Math.max(decimals, u.decimals);
      itemCount++;
    }
    for (const child of spec.children(id)) {
      if (seen.has(child)) continue;
      const c = agg(child, seen);
      if (c.itemCount === 0) continue;
      data = addPeriods(data, c.data);
      if (unit === undefined) {
        unit = c.unit;
        decimals = c.decimals;
      } else if (unit !== c.unit) unit = null;
      else decimals = Math.max(decimals, c.decimals);
      itemCount += c.itemCount;
      if (!c.allAddable) allAddable = false;
    }
    const out: NodeAgg = { data, unit: unit ?? '', decimals, itemCount, allAddable };
    aggs.set(id, out);
    return out;
  };

  const lines: StockLine[] = [];
  const itemLine = (itemId: string, level: number): void => {
    const d = included(itemId);
    if (!d) return;
    const u = itemUnit(books, itemId);
    lines.push({
      kind: 'item',
      id: itemId,
      name: books.stockItems.get(itemId)?.data.name ?? '',
      level,
      hasChildren: false,
      unit: u.unit,
      decimals: u.decimals,
      showQty: true,
      data: d,
    });
  };

  if (opts.itemWise) {
    const all: string[] = [];
    const walk = (id: string, seen: Set<string>) => {
      if (seen.has(id)) return;
      seen.add(id);
      all.push(...spec.items(id));
      for (const c of spec.children(id)) walk(c, seen);
    };
    walk(root, new Set());
    all.sort((a, b) =>
      (books.stockItems.get(a)?.data.name ?? '').localeCompare(books.stockItems.get(b)?.data.name ?? ''),
    );
    for (const id of all) itemLine(id, 0);
  } else {
    const walk = (id: string, level: number, seen: Set<string>) => {
      for (const child of spec.children(id)) {
        if (seen.has(child)) continue;
        const a = agg(child);
        if (opts.hideEmptyNodes && a.itemCount === 0) continue;
        const hasChildren = spec.children(child).length > 0 || spec.items(child).length > 0;
        lines.push({
          kind: spec.kind,
          id: child,
          name: spec.nodeName(child),
          level,
          hasChildren,
          unit: a.unit ?? '',
          decimals: a.decimals,
          showQty: Boolean(a.unit) && a.allAddable && a.itemCount > 0,
          data: a.data,
        });
        if (opts.expandAll || opts.expanded?.has(child)) {
          const next = new Set(seen);
          next.add(child);
          walk(child, level + 1, next);
        }
      }
      for (const itemId of spec.items(id)) itemLine(itemId, level);
    };
    walk(root, 0, new Set([root]));
  }

  const t = agg(root);
  // Grand total quantity only when every item shares one unit.
  const total: StockLine = {
    kind: spec.kind,
    id: root,
    name: 'Grand Total',
    level: 0,
    hasChildren: true,
    unit: t.unit ?? '',
    decimals: t.decimals,
    showQty: Boolean(t.unit) && t.itemCount > 0,
    data: t.data,
  };
  return { lines, total };
}

function stockGroupSpec(books: Books, categorySet: Set<string> | null): TreeSpec {
  return memo(books, `sg-spec|${categorySet ? [...categorySet].sort().join(',') : ''}`, () => {
    const children = books.stockGroupChildren();
    const items = new Map<string, string[]>();
    const sortedItems = [...books.stockItems.values()].sort((a, b) => a.data.name.localeCompare(b.data.name));
    for (const i of sortedItems) {
      if (categorySet && !categorySet.has(i.data.categoryId ?? '')) continue;
      const key = i.data.groupId && books.stockGroups.has(i.data.groupId) ? i.data.groupId : '';
      const list = items.get(key);
      if (list) list.push(i.id);
      else items.set(key, [i.id]);
    }
    return {
      kind: 'group',
      children: (id) => children.get(id) ?? [],
      items: (id) => items.get(id) ?? [],
      nodeName: (id) => books.stockGroups.get(id)?.data.name ?? '',
      addQty: (id) => Boolean(books.stockGroups.get(id)?.data.addQuantities),
    } satisfies TreeSpec;
  });
}

function categorySpec(books: Books): TreeSpec {
  return memo(books, 'cat-spec', () => {
    const children = new Map<string, string[]>();
    const cats = [...books.stockCategories.values()].sort((a, b) => a.data.name.localeCompare(b.data.name));
    for (const c of cats) {
      const p = c.data.parentId && books.stockCategories.has(c.data.parentId) ? c.data.parentId : '';
      const list = children.get(p);
      if (list) list.push(c.id);
      else children.set(p, [c.id]);
    }
    const items = new Map<string, string[]>();
    const sortedItems = [...books.stockItems.values()].sort((a, b) => a.data.name.localeCompare(b.data.name));
    for (const i of sortedItems) {
      const key = i.data.categoryId && books.stockCategories.has(i.data.categoryId) ? i.data.categoryId : '';
      if (!key) continue; // items without a category are not part of the category report
      const list = items.get(key);
      if (list) list.push(i.id);
      else items.set(key, [i.id]);
    }
    return {
      kind: 'category',
      children: (id) => children.get(id) ?? [],
      items: (id) => items.get(id) ?? [],
      nodeName: (id) => books.stockCategories.get(id)?.data.name ?? '',
      addQty: () => true,
    } satisfies TreeSpec;
  });
}

/** Category ids of the subtree rooted at `categoryId` (inclusive). */
export function categorySubtree(books: Books, categoryId: string): Set<string> {
  return memo(books, `cat-subtree|${categoryId}`, () => {
    const spec = categorySpec(books);
    const out = new Set<string>();
    const walk = (id: string) => {
      if (out.has(id)) return;
      out.add(id);
      for (const c of spec.children(id)) walk(c);
    };
    walk(categoryId);
    return out;
  });
}

/** Stock Summary / Stock Group Summary (optionally for one godown or category). */
export function stockSummary(books: Books, opts: StockSummaryOptions): StockSummaryResult {
  const valuation = opts.valuation ?? 'default';
  const key = [
    'ss',
    opts.from,
    opts.to,
    opts.stockGroupId ?? '',
    opts.godownId ?? '',
    opts.categoryId ?? '',
    valuation,
    opts.itemWise ? 1 : 0,
    opts.expandAll ? 1 : 0,
    opts.expanded ? [...opts.expanded].sort().join(',') : '',
    opts.hideZero ? 1 : 0,
  ].join('|');
  return memo(books, key, () => {
    const catSet = opts.categoryId ? categorySubtree(books, opts.categoryId) : null;
    const spec = stockGroupSpec(books, catSet);
    const root = opts.stockGroupId && books.stockGroups.has(opts.stockGroupId) ? opts.stockGroupId : '';
    const filtered = Boolean(opts.godownId || opts.categoryId);
    return buildTree(
      books,
      spec,
      root,
      (id) => itemPeriod(books, id, opts.from, opts.to, { godownId: opts.godownId, valuation }),
      {
        itemWise: opts.itemWise,
        expandAll: opts.expandAll,
        expanded: opts.expanded,
        hideZero: opts.hideZero || Boolean(opts.godownId),
        hideEmptyNodes: filtered || opts.hideZero,
      },
    );
  });
}

/** Stock Category Summary: categories (and their items) under `categoryId` ('' / null → top). */
export function categorySummary(
  books: Books,
  opts: {
    from: ISODate;
    to: ISODate;
    categoryId?: string | null;
    valuation?: Valuation;
    expandAll?: boolean;
    expanded?: ReadonlySet<string>;
    hideZero?: boolean;
  },
): StockSummaryResult {
  const valuation = opts.valuation ?? 'default';
  const key = [
    'cs',
    opts.from,
    opts.to,
    opts.categoryId ?? '',
    valuation,
    opts.expandAll ? 1 : 0,
    opts.expanded ? [...opts.expanded].sort().join(',') : '',
    opts.hideZero ? 1 : 0,
  ].join('|');
  return memo(books, key, () => {
    const spec = categorySpec(books);
    const root = opts.categoryId && books.stockCategories.has(opts.categoryId) ? opts.categoryId : '';
    return buildTree(books, spec, root, (id) => itemPeriod(books, id, opts.from, opts.to, { valuation }), {
      expandAll: opts.expandAll,
      expanded: opts.expanded,
      hideZero: opts.hideZero,
    });
  });
}

/* ------------------------------------------------------------- godowns ---- */

export interface GodownLine {
  id: string;
  name: string;
  level: number;
  hasChildren: boolean;
  unit: string;
  decimals: number;
  showQty: boolean;
  data: ItemPeriod;
}

/** Every godown (tree order) with the stock it holds for the period. */
export function godownList(
  books: Books,
  opts: { from: ISODate; to: ISODate; valuation?: Valuation },
): { lines: GodownLine[]; total: GodownLine } {
  const valuation = opts.valuation ?? 'default';
  return memo(books, `gl|${opts.from}|${opts.to}|${valuation}`, () => {
    const children = new Map<string, string[]>();
    const sorted = [...books.godowns.values()].sort((a, b) => {
      // Main Location first, then by name (Tally lists it first).
      if (a.data.name === 'Main Location') return -1;
      if (b.data.name === 'Main Location') return 1;
      return a.data.name.localeCompare(b.data.name);
    });
    for (const g of sorted) {
      const p = g.data.parentId && books.godowns.has(g.data.parentId) ? g.data.parentId : '';
      const list = children.get(p);
      if (list) list.push(g.id);
      else children.set(p, [g.id]);
    }
    const lines: GodownLine[] = [];
    const walk = (parent: string, level: number, seen: Set<string>) => {
      for (const id of children.get(parent) ?? []) {
        if (seen.has(id)) continue;
        const res = stockSummary(books, {
          from: opts.from,
          to: opts.to,
          godownId: id,
          valuation,
          itemWise: true,
        });
        lines.push({
          id,
          name: books.godowns.get(id)?.data.name ?? '',
          level,
          hasChildren: (children.get(id) ?? []).length > 0,
          unit: res.total.unit,
          decimals: res.total.decimals,
          showQty: res.total.showQty,
          data: res.total.data,
        });
        const next = new Set(seen);
        next.add(id);
        walk(id, level + 1, next);
      }
    };
    walk('', 0, new Set());
    // Grand total = top-level godowns (sub-godowns are included in their parents).
    let data = emptyPeriod();
    let unit: string | null | undefined;
    let decimals = 0;
    for (const l of lines) {
      if (l.level !== 0) continue;
      data = addPeriods(data, l.data);
      if (unit === undefined) unit = l.unit;
      else if (unit !== l.unit) unit = null;
      decimals = Math.max(decimals, l.decimals);
    }
    const total: GodownLine = {
      id: '',
      name: 'Grand Total',
      level: 0,
      hasChildren: true,
      unit: unit ?? '',
      decimals,
      showQty: Boolean(unit),
      data,
    };
    return { lines, total };
  });
}

/* -------------------------------------------------------------- monthly --- */

export interface MonthLine {
  label: string;
  from: ISODate;
  to: ISODate;
  inwards: QtyValue;
  outwards: QtyValue;
  closing: QtyValue;
}

export interface MonthlySummary {
  opening: QtyValue;
  months: MonthLine[];
  inwards: QtyValue;
  outwards: QtyValue;
  closing: QtyValue;
  unit: string;
  decimals: number;
  showQty: boolean;
}

/** Monthly inwards / outwards / closing for one item (or the sum of several items). */
export function stockMonthly(
  books: Books,
  itemIds: string[],
  from: ISODate,
  to: ISODate,
  opts: { godownId?: string | null; valuation?: Valuation } = {},
): MonthlySummary {
  const valuation = opts.valuation ?? 'default';
  return memo(books, `sm|${itemIds.join(',')}|${from}|${to}|${opts.godownId ?? ''}|${valuation}`, () => {
    const months = monthsOfPeriod(from, to);
    const opening = { qty: 0, value: 0 };
    const sums = months.map(() => ({ inQty: 0, inValue: 0, outQty: 0, outValue: 0, qty: 0, value: 0 }));
    let unit: string | null | undefined;
    let decimals = 0;
    const gset = godownSet(books, opts.godownId);
    const mainId = mainGodownId(books);
    for (const itemId of itemIds) {
      const item = books.stockItems.get(itemId);
      if (!item) continue;
      const u = itemUnit(books, itemId);
      if (unit === undefined) unit = u.unit;
      else if (unit !== u.unit) unit = null;
      decimals = Math.max(decimals, u.decimals);
      const runner = new StockRunner(item.data, gset, mainId);
      const moves = books.stockMovesOf(itemId);
      let i = 0;
      for (; i < moves.length && moves[i]!.date < from; i++)
        if (runner.accepts(moves[i]!)) runner.apply(moves[i]!);
      let prev = runner.snapshot(valuation);
      opening.qty += prev.qty;
      opening.value += prev.value;
      months.forEach((m, mi) => {
        for (; i < moves.length && moves[i]!.date <= m.to; i++)
          if (runner.accepts(moves[i]!)) runner.apply(moves[i]!);
        const snap = runner.snapshot(valuation);
        const s = sums[mi]!;
        s.inQty += snap.inQty - prev.inQty;
        s.inValue += snap.inValue - prev.inValue;
        s.outQty += snap.outQty - prev.outQty;
        s.outValue += snap.outValue - prev.outValue;
        s.qty += snap.qty;
        s.value += snap.value;
        prev = snap;
      });
    }
    const lines: MonthLine[] = months.map((m, mi) => {
      const s = sums[mi]!;
      return {
        label: m.label,
        from: m.from,
        to: m.to,
        inwards: qv(s.inQty, s.inValue),
        outwards: qv(s.outQty, s.outValue),
        closing: qv(s.qty, s.value),
      };
    });
    const totIn = lines.reduce((a, l) => ({ q: a.q + l.inwards.qty, v: a.v + l.inwards.value }), {
      q: 0,
      v: 0,
    });
    const totOut = lines.reduce((a, l) => ({ q: a.q + l.outwards.qty, v: a.v + l.outwards.value }), {
      q: 0,
      v: 0,
    });
    const last = lines[lines.length - 1];
    return {
      opening: qv(opening.qty, opening.value),
      months: lines,
      inwards: qv(totIn.q, totIn.v),
      outwards: qv(totOut.q, totOut.v),
      closing: last ? last.closing : qv(opening.qty, opening.value),
      unit: unit ?? '',
      decimals,
      showQty: Boolean(unit),
    };
  });
}

/** Item ids under a stock group subtree ('' → all items). */
export function itemsUnderGroup(books: Books, stockGroupId: string | null | undefined): string[] {
  const root = stockGroupId ?? '';
  return memo(books, `items-under|${root}`, () => {
    const spec = stockGroupSpec(books, null);
    const out: string[] = [];
    const walk = (id: string, seen: Set<string>) => {
      if (seen.has(id)) return;
      seen.add(id);
      out.push(...spec.items(id));
      for (const c of spec.children(id)) walk(c, seen);
    };
    walk(root, new Set());
    return out;
  });
}

/* ---------------------------------------------------- stock item vouchers -- */

export interface StockVoucherLine {
  voucherId: string;
  date: ISODate;
  particulars: string;
  voucherType: string;
  voucherNo: string;
  inwards: QtyValue;
  outwards: QtyValue;
  closing: QtyValue;
}

export interface StockItemVouchers {
  opening: QtyValue;
  lines: StockVoucherLine[];
  /** Opening + inwards of the period (Tally's "Totals" line). */
  totalInwards: QtyValue;
  totalOutwards: QtyValue;
  closing: QtyValue;
  unit: string;
  decimals: number;
}

export function stockItemVouchers(
  books: Books,
  itemId: string,
  from: ISODate,
  to: ISODate,
  opts: { godownId?: string | null; valuation?: Valuation } = {},
): StockItemVouchers {
  const valuation = opts.valuation ?? 'default';
  return memo(books, `siv|${itemId}|${from}|${to}|${opts.godownId ?? ''}|${valuation}`, () => {
    const u = itemUnit(books, itemId);
    const item = books.stockItems.get(itemId);
    if (!item) {
      return {
        opening: ZERO,
        lines: [],
        totalInwards: ZERO,
        totalOutwards: ZERO,
        closing: ZERO,
        unit: u.unit,
        decimals: u.decimals,
      };
    }
    const runner = new StockRunner(item.data, godownSet(books, opts.godownId), mainGodownId(books));
    const moves = books.stockMovesOf(itemId);
    let i = 0;
    for (; i < moves.length && moves[i]!.date < from; i++)
      if (runner.accepts(moves[i]!)) runner.apply(moves[i]!);
    const start = runner.snapshot(valuation);
    const lines: StockVoucherLine[] = [];
    let cur: {
      voucherId: string;
      date: ISODate;
      inQ: number;
      inV: number;
      outQ: number;
      outV: number;
    } | null = null;
    const flush = () => {
      if (!cur) return;
      const v = books.voucherById.get(cur.voucherId);
      const snap = runner.snapshot(valuation);
      lines.push({
        voucherId: cur.voucherId,
        date: cur.date,
        particulars: v ? books.particularsOf(v) : '',
        voucherType: v ? books.voucherTypeName(v) : '',
        voucherNo: v?.data.number ?? '',
        inwards: qv(cur.inQ, cur.inV),
        outwards: qv(cur.outQ, cur.outV),
        closing: { qty: snap.qty, rate: snap.rate, value: snap.value },
      });
      cur = null;
    };
    for (; i < moves.length && moves[i]!.date <= to; i++) {
      const m = moves[i]!;
      if (!runner.accepts(m)) continue;
      if (cur && cur.voucherId !== m.voucherId) flush();
      if (!cur) cur = { voucherId: m.voucherId, date: m.date, inQ: 0, inV: 0, outQ: 0, outV: 0 };
      const r = runner.apply(m);
      if (r.dq > 0) {
        cur.inQ += r.dq;
        cur.inV += r.inValue;
      } else {
        cur.outQ -= r.dq;
        cur.outV += r.outValue;
      }
    }
    flush();
    const end = runner.snapshot(valuation);
    const inQ = lines.reduce((s, l) => s + l.inwards.qty, 0);
    const inV = lines.reduce((s, l) => s + l.inwards.value, 0);
    const outQ = lines.reduce((s, l) => s + l.outwards.qty, 0);
    const outV = lines.reduce((s, l) => s + l.outwards.value, 0);
    return {
      opening: { qty: start.qty, rate: start.rate, value: start.value },
      lines,
      totalInwards: qv(start.qty + inQ, start.value + inV),
      totalOutwards: qv(outQ, outV),
      closing: { qty: end.qty, rate: end.rate, value: end.value },
      unit: u.unit,
      decimals: u.decimals,
    };
  });
}

/* ---------------------------------------------------- movement analysis --- */

export interface PartyMovement {
  /** Party ledger id, or null when the voucher has no party (stock journals …). */
  ledgerId: string | null;
  name: string;
  qty: number;
  /** Σ qty × rate (before discounts). */
  basicValue: number;
  /** Σ amount (after discounts). */
  value: number;
  basicRate: number;
  effectiveRate: number;
  vouchers: number;
}

export interface ItemMovement {
  itemId: string;
  name: string;
  unit: string;
  decimals: number;
  inQty: number;
  inValue: number;
  outQty: number;
  outValue: number;
  inward: PartyMovement[];
  outward: PartyMovement[];
}

const NO_STOCK_FROM_INVOICE: ReadonlySet<VoucherBase> = new Set<VoucherBase>([
  'Sales',
  'Purchase',
  'Credit Note',
  'Debit Note',
]);

/** Item-wise movement (inwards / outwards by party) for a period. Items without movement are left out. */
export function movementAnalysis(books: Books, from: ISODate, to: ISODate): ItemMovement[] {
  return memo(books, `ma|${from}|${to}`, () => {
    type Acc = {
      qty: number;
      basic: number;
      value: number;
      vouchers: Set<string>;
      ledgerId: string | null;
      name: string;
    };
    const byItem = new Map<string, { inward: Map<string, Acc>; outward: Map<string, Acc> }>();
    for (const v of books.vouchersIn(from, to)) {
      const base = books.baseOf(v);
      if (!books.movesStock(v, base) || base === 'Physical Stock') continue;
      const partyId =
        v.data.partyLedgerId && books.ledgers.has(v.data.partyLedgerId) ? v.data.partyLedgerId : null;
      const partyName = partyId ? books.ledgers.get(partyId)!.data.name : books.voucherTypeName(v);
      for (const e of v.data.inventoryEntries) {
        if (!e.stockItemId || !books.stockItems.has(e.stockItemId)) continue;
        if (NO_STOCK_FROM_INVOICE.has(base) && e.trackingNo) continue;
        let slot = byItem.get(e.stockItemId);
        if (!slot) {
          slot = { inward: new Map(), outward: new Map() };
          byItem.set(e.stockItemId, slot);
        }
        const side = e.inward ? slot.inward : slot.outward;
        const key = partyId ?? `vt:${partyName}`;
        let acc = side.get(key);
        if (!acc) {
          acc = { qty: 0, basic: 0, value: 0, vouchers: new Set(), ledgerId: partyId, name: partyName };
          side.set(key, acc);
        }
        acc.qty += e.qty || 0;
        acc.basic += (e.qty || 0) * (e.rate || 0);
        acc.value += e.amount || 0;
        acc.vouchers.add(v.id);
      }
    }
    const toList = (m: Map<string, Acc>): PartyMovement[] =>
      [...m.values()]
        .map((a) => ({
          ledgerId: a.ledgerId,
          name: a.name,
          qty: roundTo(a.qty, 4),
          basicValue: round2(a.basic),
          value: round2(a.value),
          basicRate: a.qty ? roundTo(a.basic / a.qty, 4) : 0,
          effectiveRate: a.qty ? roundTo(a.value / a.qty, 4) : 0,
          vouchers: a.vouchers.size,
        }))
        .sort((x, y) => x.name.localeCompare(y.name));
    const out: ItemMovement[] = [];
    for (const [itemId, slot] of byItem) {
      const inward = toList(slot.inward);
      const outward = toList(slot.outward);
      const u = itemUnit(books, itemId);
      out.push({
        itemId,
        name: books.stockItems.get(itemId)?.data.name ?? '',
        unit: u.unit,
        decimals: u.decimals,
        inQty: roundTo(
          inward.reduce((s, p) => s + p.qty, 0),
          4,
        ),
        inValue: round2(inward.reduce((s, p) => s + p.value, 0)),
        outQty: roundTo(
          outward.reduce((s, p) => s + p.qty, 0),
          4,
        ),
        outValue: round2(outward.reduce((s, p) => s + p.value, 0)),
        inward,
        outward,
      });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  });
}

/* ------------------------------------------------------------- orders ----- */

export type OrderKind = 'sales' | 'purchase';

export interface OrderLine {
  /** The order voucher. */
  voucherId: string;
  date: ISODate;
  orderNo: string;
  partyId: string | null;
  partyName: string;
  itemId: string;
  itemName: string;
  unit: string;
  decimals: number;
  ordered: number;
  /** Delivered (sales) / received (purchase) against this order line. */
  delivered: number;
  pending: number;
  rate: number;
  /** Pending quantity × rate. */
  pendingValue: number;
  dueOn?: ISODate;
}

const ORDER_BASE: Record<OrderKind, VoucherBase> = { sales: 'Sales Order', purchase: 'Purchase Order' };
const FULFIL_BASES: Record<OrderKind, ReadonlySet<VoucherBase>> = {
  sales: new Set<VoucherBase>(['Delivery Note', 'Sales']),
  purchase: new Set<VoucherBase>(['Receipt Note', 'Purchase']),
};

function singleOrderNo(list: string | undefined): string {
  if (!list) return '';
  const parts = list
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length === 1 ? parts[0]! : '';
}

/**
 * Order lines with what is still pending as at `upto`. Deliveries / receipts are
 * matched to orders by order no. (inventory line `orderNo`, else the voucher's
 * single "Order No(s)"), same stock item and same party, oldest order first.
 * Invoices that carry a tracking no. were already delivered by their note.
 */
export function orderOutstanding(books: Books, kind: OrderKind, upto: ISODate): OrderLine[] {
  return memo(books, `oo|${kind}|${upto}`, () => {
    const lines: OrderLine[] = [];
    const index = new Map<string, OrderLine[]>();
    const orderBase = ORDER_BASE[kind];
    for (const v of books.vouchers) {
      if (v.data.date > upto) break;
      if (books.baseOf(v) !== orderBase || v.data.isCancelled || v.data.isOptional) continue;
      const partyId = v.data.partyLedgerId ?? null;
      const partyName = (partyId && books.ledgers.get(partyId)?.data.name) || v.data.party?.name || '';
      for (const e of v.data.inventoryEntries) {
        if (!e.stockItemId) continue;
        const orderNo = e.orderNo || singleOrderNo(v.data.dispatch?.orderNos) || v.data.number;
        const u = itemUnit(books, e.stockItemId);
        const line: OrderLine = {
          voucherId: v.id,
          date: v.data.date,
          orderNo,
          partyId,
          partyName,
          itemId: e.stockItemId,
          itemName: books.stockItems.get(e.stockItemId)?.data.name ?? '',
          unit: u.unit,
          decimals: u.decimals,
          ordered: e.qty || 0,
          delivered: 0,
          pending: 0,
          rate: e.rate || 0,
          pendingValue: 0,
          dueOn: e.dueOn,
        };
        lines.push(line);
        const keys = new Set(
          [orderNo, e.orderNo, v.data.number, singleOrderNo(v.data.dispatch?.orderNos)].filter(
            Boolean,
          ) as string[],
        );
        for (const k of keys) {
          const ik = `${k.toLowerCase()}|${e.stockItemId}`;
          const list = index.get(ik);
          if (list) list.push(line);
          else index.set(ik, [line]);
        }
      }
    }
    const fulfil = FULFIL_BASES[kind];
    for (const v of books.vouchers) {
      if (v.data.date > upto) break;
      const base = books.baseOf(v);
      if (!fulfil.has(base) || v.data.isCancelled || v.data.isOptional) continue;
      const partyId = v.data.partyLedgerId ?? null;
      for (const e of v.data.inventoryEntries) {
        if (!e.stockItemId) continue;
        if (NO_STOCK_FROM_INVOICE.has(base) && e.trackingNo) continue;
        // A note may be against several orders ("12, 15"): fill them oldest first.
        const refs = (e.orderNo || v.data.dispatch?.orderNos || '')
          .split(/[,;]/)
          .map((s) => s.trim())
          .filter(Boolean);
        if (!refs.length) continue;
        const candidates: OrderLine[] = [];
        for (const ref of refs) {
          for (const l of index.get(`${ref.toLowerCase()}|${e.stockItemId}`) ?? []) {
            if (candidates.includes(l)) continue;
            if (!l.partyId || !partyId || l.partyId === partyId) candidates.push(l);
          }
        }
        if (!candidates.length) continue;
        candidates.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
        let qty = e.qty || 0;
        for (const l of candidates) {
          if (qty <= 0) break;
          const room = l.ordered - l.delivered;
          if (room <= 0) continue;
          const take = Math.min(room, qty);
          l.delivered += take;
          qty -= take;
        }
        if (qty > 0) candidates[candidates.length - 1]!.delivered += qty; // over-delivery
      }
    }
    for (const l of lines) {
      l.delivered = roundTo(l.delivered, 4);
      l.pending = roundTo(Math.max(0, l.ordered - l.delivered), 4);
      l.pendingValue = round2(l.pending * l.rate);
    }
    return lines;
  });
}

/** Pending order quantity per item. */
export function pendingOrderQty(books: Books, kind: OrderKind, upto: ISODate): Map<string, number> {
  return memo(books, `poq|${kind}|${upto}`, () => {
    const out = new Map<string, number>();
    for (const l of orderOutstanding(books, kind, upto))
      out.set(l.itemId, roundTo((out.get(l.itemId) ?? 0) + l.pending, 4));
    return out;
  });
}

/* ------------------------------------------------------------- reorder ---- */

export interface ReorderLine {
  itemId: string;
  name: string;
  unit: string;
  decimals: number;
  closing: number;
  purchaseOrdersPending: number;
  salesOrdersPending: number;
  nettAvailable: number;
  reorderLevel: number;
  shortfall: number;
  minOrderQty: number;
  orderToPlace: number;
}

/** Reorder status as at `date` (items with a reorder level or minimum order; all items with `all`). */
export function reorderStatus(
  books: Books,
  date: ISODate,
  opts: { stockGroupId?: string | null; all?: boolean } = {},
): ReorderLine[] {
  return memo(books, `ro|${date}|${opts.stockGroupId ?? ''}|${opts.all ? 1 : 0}`, () => {
    const po = pendingOrderQty(books, 'purchase', date);
    const so = pendingOrderQty(books, 'sales', date);
    const out: ReorderLine[] = [];
    const ids = itemsUnderGroup(books, opts.stockGroupId ?? '');
    for (const id of ids) {
      const item = books.stockItems.get(id);
      if (!item) continue;
      const reorderLevel = item.data.reorderLevel || 0;
      const minOrderQty = item.data.minOrderQty || 0;
      if (!opts.all && !reorderLevel && !minOrderQty) continue;
      const closing = itemPeriod(books, id, date, date).closing.qty;
      const p = po.get(id) ?? 0;
      const s = so.get(id) ?? 0;
      const nett = roundTo(closing + p - s, 4);
      const shortfall = roundTo(Math.max(0, reorderLevel - nett), 4);
      const u = itemUnit(books, id);
      out.push({
        itemId: id,
        name: item.data.name,
        unit: u.unit,
        decimals: u.decimals,
        closing,
        purchaseOrdersPending: p,
        salesOrdersPending: s,
        nettAvailable: nett,
        reorderLevel,
        shortfall,
        minOrderQty,
        orderToPlace: shortfall > 0 ? Math.max(shortfall, minOrderQty) : 0,
      });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  });
}

/* ------------------------------------------------------- negative stock --- */

export interface NegativeStockLine {
  itemId: string;
  name: string;
  unit: string;
  decimals: number;
  closing: QtyValue;
  /** Godowns where the item is negative (only when the company has more than one godown). */
  godowns: { godownId: string; name: string; qty: number }[];
}

/** Items whose closing quantity (overall or in some godown) is negative as at `date`. */
export function negativeStock(books: Books, date: ISODate): NegativeStockLine[] {
  return memo(books, `neg|${date}`, () => {
    const multi = books.godowns.size > 1;
    const mainId = mainGodownId(books);
    const out: NegativeStockLine[] = [];
    for (const item of books.stockItems.values()) {
      const total = itemPeriod(books, item.id, date, date).closing;
      const godowns: NegativeStockLine['godowns'] = [];
      if (multi) {
        const qty = new Map<string, number>();
        const openKey = item.data.openingGodownId ?? mainId ?? '';
        if (item.data.openingAllocations?.length) {
          for (const a of item.data.openingAllocations) {
            const k = a.godownId ?? mainId ?? '';
            qty.set(k, (qty.get(k) ?? 0) + (a.qty || 0));
          }
        } else if (item.data.openingQty) qty.set(openKey, item.data.openingQty);
        for (const m of books.stockMovesOf(item.id)) {
          if (m.date > date) break;
          const key = m.godownId ?? mainId ?? '';
          if (m.physical !== undefined) qty.set(key, m.physical);
          else qty.set(key, (qty.get(key) ?? 0) + m.qty);
        }
        for (const [gid, q] of qty) {
          if (roundTo(q, 4) < 0)
            godowns.push({
              godownId: gid,
              name: books.godowns.get(gid)?.data.name ?? 'Main Location',
              qty: roundTo(q, 4),
            });
        }
        godowns.sort((a, b) => a.name.localeCompare(b.name));
      }
      if (total.qty >= 0 && godowns.length === 0) continue;
      const u = itemUnit(books, item.id);
      out.push({
        itemId: item.id,
        name: item.data.name,
        unit: u.unit,
        decimals: u.decimals,
        closing: total,
        godowns,
      });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  });
}

/* --------------------------------------------------------------- misc ----- */

/** Items sorted by name (for "+" / "−" stepping and selection lists). */
export function sortedItems(books: Books): TallyRecord<'stockItem'>[] {
  return memo(books, 'sorted-items', () =>
    [...books.stockItems.values()].sort((a, b) => a.data.name.localeCompare(b.data.name)),
  );
}

/** The day before `date` (opening balance date of a period). */
export function dayBefore(date: ISODate): ISODate {
  return addDays(date, -1);
}
