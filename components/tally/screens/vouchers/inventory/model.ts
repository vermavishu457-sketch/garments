/**
 * Inventory vouchers — the pure part (no React): which layout each voucher base
 * uses, the editable draft, draft ⇄ voucher conversion, validation and the
 * negative-stock check. The screen (./InventoryForm.tsx) and the unit tests
 * (tests/unit/tally-inventory-vouchers.test.ts) both use this module.
 *
 * Stock direction (InventoryEntry.inward):
 *   Stock / Manufacturing Journal  source (consumption) → false, destination (production) → true
 *   Physical Stock                 counted quantity (absolute; the engine resets the balance)
 *   Delivery Note, Rejections Out, Material Out → false (stock goes out)
 *   Receipt Note,  Rejections In,  Material In  → true  (stock comes in)
 *   Sales / Purchase Order (+ job work orders)  → never move stock (engine ignores orders)
 */
import { defaultInward, type Books } from '@/lib/tally/engine/books';
import { formatQty, round2, roundTo } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import type {
  InventoryEntry,
  ISODate,
  StockItem,
  TallyRecord,
  Voucher,
  VoucherBase,
} from '@/lib/tally/types';

export type InventoryLayout = 'stock-journal' | 'physical' | 'note' | 'order';

export interface InventoryBaseInfo {
  layout: InventoryLayout;
  /** Direction of the single grid (notes / orders). Stock journals use both panes. */
  inward: boolean;
  /** Title family: "Inventory Voucher Creation" / "Order Voucher Creation". */
  family: 'Inventory' | 'Order';
  /** Rate suggested for a new line. */
  price: 'cost' | 'selling' | 'average';
}

const info = (
  layout: InventoryLayout,
  base: VoucherBase,
  price: InventoryBaseInfo['price'],
): InventoryBaseInfo => ({
  layout,
  inward: layout === 'physical' ? true : defaultInward(base),
  family: layout === 'order' ? 'Order' : 'Inventory',
  price,
});

/** Every base the inventory voucher screen handles. */
export const INVENTORY_BASES: Partial<Record<VoucherBase, InventoryBaseInfo>> = {
  'Stock Journal': info('stock-journal', 'Stock Journal', 'average'),
  'Manufacturing Journal': info('stock-journal', 'Manufacturing Journal', 'average'),
  'Physical Stock': info('physical', 'Physical Stock', 'average'),
  'Delivery Note': info('note', 'Delivery Note', 'selling'),
  'Receipt Note': info('note', 'Receipt Note', 'cost'),
  'Rejections In': info('note', 'Rejections In', 'selling'),
  'Rejections Out': info('note', 'Rejections Out', 'cost'),
  'Material In': info('note', 'Material In', 'average'),
  'Material Out': info('note', 'Material Out', 'average'),
  'Sales Order': info('order', 'Sales Order', 'selling'),
  'Purchase Order': info('order', 'Purchase Order', 'cost'),
  'Job Work In Order': { layout: 'order', inward: false, family: 'Order', price: 'selling' },
  'Job Work Out Order': { layout: 'order', inward: true, family: 'Order', price: 'cost' },
};

export function inventoryInfo(base: VoucherBase): InventoryBaseInfo | undefined {
  return INVENTORY_BASES[base];
}

/** Voucher-type keys (SPEC §4.4) — F-keys switch the voucher being entered. */
export const VOUCHER_SWITCH_KEYS: readonly { combo: string; base: VoucherBase; label: string }[] = [
  { combo: 'F4', base: 'Contra', label: 'Contra' },
  { combo: 'F5', base: 'Payment', label: 'Payment' },
  { combo: 'F6', base: 'Receipt', label: 'Receipt' },
  { combo: 'F7', base: 'Journal', label: 'Journal' },
  { combo: 'F8', base: 'Sales', label: 'Sales' },
  { combo: 'F9', base: 'Purchase', label: 'Purchase' },
  { combo: 'Alt+F5', base: 'Debit Note', label: 'Debit Note' },
  { combo: 'Alt+F6', base: 'Credit Note', label: 'Credit Note' },
  { combo: 'Alt+F7', base: 'Stock Journal', label: 'Stock Journal' },
  { combo: 'Alt+F8', base: 'Delivery Note', label: 'Delivery Note' },
  { combo: 'Alt+F9', base: 'Receipt Note', label: 'Receipt Note' },
  { combo: 'Ctrl+F5', base: 'Rejections Out', label: 'Rejection Out' },
  { combo: 'Ctrl+F6', base: 'Rejections In', label: 'Rejection In' },
  { combo: 'Ctrl+F7', base: 'Physical Stock', label: 'Physical Stock' },
  { combo: 'Ctrl+F8', base: 'Sales Order', label: 'Sales Order' },
  { combo: 'Ctrl+F9', base: 'Purchase Order', label: 'Purchase Order' },
];

/* ------------------------------------------------------------------ draft */

export interface DraftLine {
  /** Stable row key; becomes the InventoryEntry id. */
  key: string;
  itemId: string | null;
  godownId: string | null;
  qty: number | null;
  rate: number | null;
  perUnitId: string | null;
  amount: number | null;
  dueOn: ISODate | null;
  /** Fields of an existing entry this screen does not edit (batch, description …). */
  keep?: Partial<InventoryEntry>;
}

export interface Draft {
  number: string;
  date: ISODate;
  partyLedgerId: string | null;
  /** Reference no. (supplier challan / customer PO). */
  reference: string;
  /** Notes: order no(s). the goods move against. */
  orderNos: string;
  narration: string;
  isOptional: boolean;
  /** Stock journals: Source (Consumption). Other layouts: the only item grid. */
  source: DraftLine[];
  /** Stock journals: Destination (Production). Empty otherwise. */
  dest: DraftLine[];
}

export type Section = 'source' | 'dest';

export function emptyLine(): DraftLine {
  return {
    key: newId(),
    itemId: null,
    godownId: null,
    qty: null,
    rate: null,
    perUnitId: null,
    amount: null,
    dueOn: null,
  };
}

/** Lines that carry an item. */
export function filledLines(lines: readonly DraftLine[]): DraftLine[] {
  return lines.filter((l) => l.itemId);
}

/** Keep exactly one empty line at the end of a grid (the line the cursor lands on for a new item). */
export function withTrailing(lines: readonly DraftLine[]): DraftLine[] {
  const out = lines.filter((l, i) => l.itemId || i === lines.length - 1);
  const last = out[out.length - 1];
  if (!last || last.itemId) out.push(emptyLine());
  return out;
}

export function emptyDraft(number: string, date: ISODate): Draft {
  return {
    number,
    date,
    partyLedgerId: null,
    reference: '',
    orderNos: '',
    narration: '',
    isOptional: false,
    source: [emptyLine()],
    dest: [emptyLine()],
  };
}

/** Units of the main unit in one "per" unit (alt unit → conversion ÷ altConversion). */
export function perFactor(item: StockItem | undefined, perUnitId: string | null | undefined): number {
  if (!item || !perUnitId || perUnitId === item.unitId || perUnitId !== item.altUnitId) return 1;
  const conv = item.conversion || 0;
  const alt = item.altConversion || 0;
  if (conv <= 0 || alt <= 0) return 1;
  // `alt` alt-units = `conv` main units → quantity in alt units = qty × alt / conv.
  return alt / conv;
}

/** Amount = quantity (converted to the "per" unit) × rate, rounded to paise. */
export function lineAmount(
  item: StockItem | undefined,
  qty: number | null,
  rate: number | null,
  perUnitId: string | null,
): number {
  if (!qty || !rate) return 0;
  return round2(qty * perFactor(item, perUnitId) * rate);
}

/** Rate implied by an amount typed by the user. */
export function rateFromAmount(
  item: StockItem | undefined,
  qty: number | null,
  amount: number | null,
  perUnitId: string | null,
): number | null {
  if (!qty || amount === null) return null;
  const q = qty * perFactor(item, perUnitId);
  return q ? roundTo(amount / q, 4) : null;
}

/** Rate suggested for a new line of `itemId`. */
export function defaultRate(
  books: Books,
  itemId: string,
  date: ISODate,
  price: InventoryBaseInfo['price'],
): number {
  const item = books.stockItems.get(itemId)?.data;
  if (!item) return 0;
  if (price === 'selling' && item.standardPrice) return round2(item.standardPrice);
  if (price === 'cost' && item.standardCost) return round2(item.standardCost);
  const bal = books.stockBalance(itemId, date);
  return roundTo(bal.rate || item.standardCost || item.openingRate || 0, 2);
}

/** Main Location (or the first godown). */
export function mainGodownId(books: Books): string | null {
  let first: string | null = null;
  for (const g of books.godowns.values()) {
    if (g.data.name === 'Main Location') return g.id;
    first ??= g.id;
  }
  return first;
}

/* ------------------------------------------------------------ conversion */

const EDITED_FIELDS = [
  'id',
  'stockItemId',
  'godownId',
  'qty',
  'rate',
  'perUnitId',
  'amount',
  'dueOn',
  'inward',
] as const;

function lineFromEntry(e: InventoryEntry, fresh: boolean): DraftLine {
  const keep: Partial<InventoryEntry> = { ...e };
  for (const f of EDITED_FIELDS) delete keep[f];
  return {
    key: fresh ? newId() : e.id,
    itemId: e.stockItemId || null,
    godownId: e.godownId ?? null,
    qty: e.qty,
    rate: e.rate,
    perUnitId: e.perUnitId ?? null,
    amount: e.amount,
    dueOn: e.dueOn ?? null,
    keep,
  };
}

/**
 * Editable draft of an existing voucher. `duplicate` gives every line a new id
 * (Alt+2 — a copy saved as a new voucher).
 */
export function draftFromVoucher(
  v: Voucher,
  layout: InventoryLayout,
  opts: { duplicate?: boolean } = {},
): Draft {
  const fresh = Boolean(opts.duplicate);
  const lines = v.inventoryEntries.map((e) => ({ e, line: lineFromEntry(e, fresh) }));
  const source = layout === 'stock-journal' ? lines.filter((x) => !x.e.inward) : lines;
  const dest = layout === 'stock-journal' ? lines.filter((x) => x.e.inward) : [];
  return {
    number: v.number,
    date: v.date,
    partyLedgerId: v.partyLedgerId ?? null,
    reference: v.reference ?? '',
    orderNos: v.dispatch?.orderNos ?? '',
    narration: v.narration ?? '',
    isOptional: Boolean(v.isOptional),
    source: withTrailing(source.map((x) => x.line)),
    dest: withTrailing(dest.map((x) => x.line)),
  };
}

export interface BuildContext {
  voucherTypeId: string;
  base: VoucherBase;
  /** Godown used when a line has none (Main Location). */
  defaultGodownId: string | null;
  /** Item lookup (for the "per" conversion). */
  items: ReadonlyMap<string, TallyRecord<'stockItem'>>;
  /** The voucher being altered (its other fields are kept). */
  existing?: Voucher;
  now?: string;
}

/** The voucher a draft saves as. */
export function buildVoucher(draft: Draft, ctx: BuildContext): Voucher {
  const meta = inventoryInfo(ctx.base) ?? info('note', ctx.base, 'average');
  const now = ctx.now ?? new Date().toISOString();
  const orderNo = meta.layout === 'order' ? draft.number : draft.orderNos.trim();
  const toEntry = (l: DraftLine, inward: boolean): InventoryEntry => {
    const item = ctx.items.get(l.itemId!)?.data;
    const qty = Math.max(0, l.qty ?? 0);
    const rate = l.rate ?? 0;
    const amount = l.amount ?? lineAmount(item, qty, rate, l.perUnitId);
    const entry: InventoryEntry = {
      ...l.keep,
      id: l.key,
      stockItemId: l.itemId!,
      godownId: l.godownId ?? ctx.defaultGodownId,
      qty,
      rate,
      perUnitId: l.perUnitId ?? item?.unitId ?? null,
      amount: round2(amount),
      inward,
    };
    if (meta.layout === 'order') entry.dueOn = l.dueOn ?? draft.date;
    if (orderNo) entry.orderNo = orderNo;
    if (meta.layout === 'note') entry.trackingNo = draft.number;
    return entry;
  };
  const inventoryEntries =
    meta.layout === 'stock-journal'
      ? [
          ...filledLines(draft.source).map((l) => toEntry(l, false)),
          ...filledLines(draft.dest).map((l) => toEntry(l, true)),
        ]
      : filledLines(draft.source).map((l) => toEntry(l, meta.inward));

  const usesParty = meta.layout === 'note' || meta.layout === 'order';
  const prev = ctx.existing;
  const voucher: Voucher = {
    ...prev,
    voucherTypeId: ctx.voucherTypeId,
    number: draft.number.trim(),
    date: draft.date,
    reference: draft.reference.trim() || undefined,
    narration: draft.narration.trim() || undefined,
    partyLedgerId: usesParty ? draft.partyLedgerId : null,
    mode: 'inventory',
    ledgerEntries: prev?.ledgerEntries ?? [],
    inventoryEntries,
    isOptional: draft.isOptional || undefined,
    createdAt: prev?.createdAt ?? now,
  };
  if (prev) voucher.alteredAt = now;
  if (meta.layout === 'note') {
    const orderNos = draft.orderNos.trim();
    voucher.dispatch = { ...prev?.dispatch, orderNos: orderNos || undefined };
  }
  return voucher;
}

/* ------------------------------------------------------------ validation */

export interface DraftProblem {
  message: string;
  section?: Section;
  index?: number;
}

/** First problem that blocks saving, or null. */
export function validateDraft(
  books: Books,
  draft: Draft,
  base: VoucherBase,
  opts: { godownRequired: boolean; numberRequired?: boolean },
): DraftProblem | null {
  const meta = inventoryInfo(base);
  if (!meta) return { message: `${base} vouchers cannot be entered here.` };
  if (opts.numberRequired && !draft.number.trim()) return { message: 'Voucher number cannot be empty.' };
  if (draft.date < books.booksFrom) return { message: 'Voucher date is before the books beginning date.' };
  if ((meta.layout === 'note' || meta.layout === 'order') && !draft.partyLedgerId) {
    return { message: 'Party A/c name cannot be empty.' };
  }
  const sections: Section[] = meta.layout === 'stock-journal' ? ['source', 'dest'] : ['source'];
  let count = 0;
  for (const section of sections) {
    const lines = draft[section];
    for (let index = 0; index < lines.length; index++) {
      const l = lines[index]!;
      if (!l.itemId) continue;
      count++;
      const item = books.stockItems.get(l.itemId);
      if (!item) return { message: 'Stock item not found.', section, index };
      const name = item.data.name;
      if (meta.layout === 'physical') {
        if (l.qty === null || l.qty < 0)
          return { message: `Enter the counted quantity of ${name}.`, section, index };
      } else if (!l.qty || l.qty <= 0) {
        return { message: `Quantity of ${name} cannot be zero.`, section, index };
      }
      if (opts.godownRequired && !l.godownId)
        return { message: `Godown of ${name} cannot be empty.`, section, index };
      if ((l.rate ?? 0) < 0 || (l.amount ?? 0) < 0)
        return { message: `Rate/amount of ${name} cannot be negative.`, section, index };
    }
  }
  if (count === 0) return { message: 'Enter at least one stock item.' };
  return null;
}

/* ---------------------------------------------------------- negative stock */

export interface NegativeStock {
  itemId: string;
  godownId: string | null;
  /** Stock left after this voucher (negative). */
  qty: number;
  section: Section;
  index: number;
}

/**
 * Outward lines that would take an item's stock below zero on the voucher date.
 * When altering, the voucher's own earlier effect is taken out of the book balance.
 * Single-godown companies are checked on the item total.
 */
export function negativeStock(
  books: Books,
  draft: Draft,
  base: VoucherBase,
  original?: TallyRecord<'voucher'> | null,
): NegativeStock[] {
  const meta = inventoryInfo(base);
  if (!meta || meta.layout === 'order' || meta.layout === 'physical' || draft.isOptional) return [];
  const byGodown = books.godowns.size > 1;
  const keyOf = (itemId: string, godownId: string | null) => `${itemId}|${byGodown ? (godownId ?? '') : ''}`;
  const effect = new Map<string, number>();
  const first = new Map<string, { section: Section; index: number }>();
  const add = (itemId: string, godownId: string | null, qty: number) => {
    const k = keyOf(itemId, godownId);
    effect.set(k, (effect.get(k) ?? 0) + qty);
  };
  const sections: Section[] = meta.layout === 'stock-journal' ? ['source', 'dest'] : ['source'];
  for (const section of sections) {
    const inward = meta.layout === 'stock-journal' ? section === 'dest' : meta.inward;
    draft[section].forEach((l, index) => {
      if (!l.itemId || !l.qty) return;
      add(l.itemId, l.godownId, inward ? l.qty : -l.qty);
      const k = keyOf(l.itemId, l.godownId);
      if (!inward && !first.has(k)) first.set(k, { section, index });
    });
  }
  // The altered voucher's own (old) movement is already inside the book balance.
  const before = new Map<string, number>();
  if (
    original &&
    books.movesStock(original) &&
    original.data.date <= draft.date &&
    books.baseOf(original) !== 'Physical Stock'
  ) {
    for (const e of original.data.inventoryEntries) {
      if (!e.stockItemId) continue;
      const k = keyOf(e.stockItemId, e.godownId);
      before.set(k, (before.get(k) ?? 0) + (e.inward ? e.qty : -e.qty));
    }
  }
  const out: NegativeStock[] = [];
  for (const [k, where] of first) {
    const net = effect.get(k) ?? 0;
    if (net >= 0) continue;
    const [itemId, g] = k.split('|') as [string, string];
    const godownId = byGodown ? g || null : null;
    const bal = books.stockBalance(itemId, draft.date, byGodown ? godownId : undefined).qty;
    const after = roundTo(bal - (before.get(k) ?? 0) + net, 4);
    if (after < 0) out.push({ itemId, godownId, qty: after, ...where });
  }
  return out;
}

/* ----------------------------------------------------------------- totals */

export interface GridTotals {
  /** Total quantity when every line uses the same unit, else null. */
  qty: number | null;
  unit: string;
  amount: number;
  count: number;
}

export function gridTotals(books: Books, lines: readonly DraftLine[]): GridTotals {
  let qty = 0;
  let amount = 0;
  let unit: string | null = null;
  let mixed = false;
  let count = 0;
  for (const l of lines) {
    if (!l.itemId) continue;
    count++;
    const u = books.unitSymbol(books.stockItems.get(l.itemId)?.data.unitId);
    if (unit === null) unit = u;
    else if (unit !== u) mixed = true;
    qty += l.qty ?? 0;
    amount += l.amount ?? 0;
  }
  return {
    qty: mixed || count === 0 ? null : roundTo(qty, 4),
    unit: unit ?? '',
    amount: round2(amount),
    count,
  };
}

/** "12 Pcs" with the item's unit and decimals. */
export function qtyText(books: Books, itemId: string | null, qty: number): string {
  const unitId = itemId ? books.stockItems.get(itemId)?.data.unitId : null;
  return formatQty(qty, books.unitSymbol(unitId), books.unitDecimals(unitId));
}
