/**
 * Advanced inventory — pure computations over `Books` (no React):
 *
 *   isBatchItem / itemBatches / batchSummary / batchVouchers   batch-wise stock (Enable Batches)
 *   remainingLots / ageingAnalysis                             stock ageing by inward date (FIFO)
 *   priceListEntry / slabFor / priceFor / partyPriceRate       price levels and price lists
 *   bomConsumption                                             Bill of Materials consumption lines
 *   stockQuery                                                 Stock Query (Alt+S) facts of one item
 *
 * Stock follows the same rules as Books (STOCK_BASES, optional/cancelled vouchers
 * skipped, invoices with a tracking no. moved by their note, Physical Stock resets
 * the counted quantity). Values follow Books.stockBalance (weighted average cost) so
 * every figure agrees with Stock Summary and the Balance Sheet. Results are memoised
 * on the Books instance, which is rebuilt whenever the store changes.
 */
import { daysBetween, round2, roundTo } from '../format';
import type {
  BillOfMaterials,
  InventoryEntry,
  ISODate,
  PriceListEntry,
  PriceSlab,
  StockItem,
  TallyRecord,
  VoucherBase,
} from '../types';
import { TRACKED_INVOICE_BASES, type Books, type StockBalance } from './books';
import { pendingOrderQty } from './inventory-reports';

type R<K extends 'voucher' | 'stockItem'> = TallyRecord<K>;

/** Name shown for entries without a batch name (Tally's default batch). */
export const PRIMARY_BATCH = 'Primary Batch';

export function batchLabel(name: string | undefined | null): string {
  return name && name.trim() ? name : PRIMARY_BATCH;
}

/* -------------------------------------------------------------- entries --- */

export interface ItemEntryRef {
  voucher: R<'voucher'>;
  entry: InventoryEntry;
  base: VoucherBase;
  /** The entry moves stock (same rules as the Books stock index). */
  moves: boolean;
}

/** Every inventory entry of every voucher, per stock item, in voucher order (memoised: one pass). */
export function itemEntries(books: Books): Map<string, ItemEntryRef[]> {
  return books.memo('adv|entries', () => {
    const out = new Map<string, ItemEntryRef[]>();
    for (const v of books.vouchers) {
      const base = books.baseOf(v);
      const stock = books.movesStock(v, base);
      for (const e of v.data.inventoryEntries) {
        if (!e.stockItemId) continue;
        const moves = stock && !(TRACKED_INVOICE_BASES.has(base) && e.trackingNo);
        const ref: ItemEntryRef = { voucher: v, entry: e, base, moves };
        const list = out.get(e.stockItemId);
        if (list) list.push(ref);
        else out.set(e.stockItemId, [ref]);
      }
    }
    return out;
  });
}

/**
 * Stock-moving entries of one item up to `to`, in voucher order. Uses the item's own
 * stock index (Books.stockMovesOf) so it costs O(moves of this item), not O(all vouchers).
 */
function movingEntries(
  books: Books,
  itemId: string,
  to: ISODate,
  excludeVoucherId?: string,
): { voucher: R<'voucher'>; entry: InventoryEntry; base: VoucherBase }[] {
  const out: { voucher: R<'voucher'>; entry: InventoryEntry; base: VoucherBase }[] = [];
  let last = '';
  for (const m of books.stockMovesOf(itemId)) {
    if (m.date > to) break;
    if (m.voucherId === last) continue; // one voucher can move the item on several lines
    last = m.voucherId;
    if (m.voucherId === excludeVoucherId) continue;
    const v = books.voucherById.get(m.voucherId);
    if (!v) continue;
    const base = books.baseOf(v);
    for (const e of v.data.inventoryEntries) {
      if (e.stockItemId !== itemId) continue;
      if (TRACKED_INVOICE_BASES.has(base) && e.trackingNo) continue;
      out.push({ voucher: v, entry: e, base });
    }
  }
  return out;
}

/* -------------------------------------------------------------- batches --- */

/** Batch-wise item: company "Enable Batches" + item "Maintain in batches". */
export function isBatchItem(books: Books, itemId: string | null | undefined): boolean {
  if (!itemId || !books.data.features.batches) return false;
  return Boolean(books.stockItems.get(itemId)?.data.batchWise);
}

export interface QtyVal {
  qty: number;
  value: number;
}

export interface BatchLine {
  /** Stored batch name ('' → Primary Batch). */
  name: string;
  label: string;
  mfgDate?: ISODate;
  expiryDate?: ISODate;
  /** First inward date (the opening balance counts as books beginning). */
  firstDate: ISODate | null;
  opening: QtyVal;
  inwards: QtyVal;
  outwards: QtyVal;
  closing: { qty: number; rate: number; value: number };
}

interface BatchAcc {
  name: string;
  mfgDate?: ISODate;
  expiryDate?: ISODate;
  firstDate: ISODate | null;
  qty: number;
  opQty: number;
  inQty: number;
  inValue: number;
  outQty: number;
  outValue: number;
  costQty: number;
  costValue: number;
}

/**
 * Batches of one item for the period `from`..`to` (from = null → everything up to `to` is
 * "inwards/outwards", opening = the master's opening batch). The closing value uses the
 * batch's own average inward cost (falling back to the item's average cost).
 */
export function itemBatches(
  books: Books,
  itemId: string,
  from: ISODate | null,
  to: ISODate,
  opts: { excludeVoucherId?: string } = {},
): BatchLine[] {
  return books.memo(`adv|batches|${itemId}|${from ?? '-'}|${to}|${opts.excludeVoucherId ?? ''}`, () => {
    const item = books.stockItems.get(itemId)?.data;
    if (!item) return [];
    const map = new Map<string, BatchAcc>();
    const acc = (raw: string | undefined): BatchAcc => {
      const name = (raw ?? '').trim();
      const key = name.toLowerCase();
      let a = map.get(key);
      if (!a) {
        a = {
          name,
          firstDate: null,
          qty: 0,
          opQty: 0,
          inQty: 0,
          inValue: 0,
          outQty: 0,
          outValue: 0,
          costQty: 0,
          costValue: 0,
        };
        map.set(key, a);
      }
      return a;
    };
    if (item.openingAllocations?.length) {
      // Opening split over godowns / batches (company-tools: Split Company Data).
      for (const o of item.openingAllocations) {
        if (!o.qty) continue;
        const a = acc(o.batch);
        a.qty += o.qty;
        a.opQty += o.qty;
        a.costQty += o.qty;
        a.costValue += o.value || o.qty * (o.rate || 0);
        a.firstDate = books.booksFrom;
        a.mfgDate = a.mfgDate ?? o.mfgDate;
        a.expiryDate = a.expiryDate ?? o.expiryDate;
      }
    } else if (item.openingQty) {
      const a = acc(item.openingBatch);
      a.qty += item.openingQty;
      a.opQty += item.openingQty;
      a.costQty += item.openingQty;
      a.costValue += item.openingValue || item.openingQty * (item.openingRate || 0);
      a.firstDate = books.booksFrom;
      a.mfgDate = item.openingMfgDate;
      a.expiryDate = item.openingExpiryDate;
    }
    for (const { voucher, entry, base } of movingEntries(books, itemId, to, opts.excludeVoucherId)) {
      const a = acc(entry.batch);
      const inPeriod = !from || voucher.data.date >= from;
      let delta: number;
      if (base === 'Physical Stock') delta = (entry.qty || 0) - a.qty;
      else delta = entry.inward ? entry.qty || 0 : -(entry.qty || 0);
      a.qty += delta;
      if (!inPeriod) a.opQty += delta;
      else if (delta > 0) {
        a.inQty += delta;
        a.inValue += base === 'Physical Stock' ? 0 : entry.amount || 0;
      } else if (delta < 0) {
        a.outQty -= delta;
        a.outValue += base === 'Physical Stock' ? 0 : entry.amount || 0;
      }
      if (delta > 0 && base !== 'Physical Stock' && entry.amount) {
        a.costQty += delta;
        a.costValue += entry.amount;
      }
      if (delta > 0) {
        a.firstDate ??= voucher.data.date;
        if (entry.mfgDate && !a.mfgDate) a.mfgDate = entry.mfgDate;
        if (entry.expiryDate && !a.expiryDate) a.expiryDate = entry.expiryDate;
      }
    }
    const avg = books.stockBalance(itemId, to).rate;
    const out: BatchLine[] = [];
    for (const a of map.values()) {
      const rate = a.costQty > 0 && a.costValue > 0 ? a.costValue / a.costQty : avg;
      const qty = roundTo(a.qty, 4);
      out.push({
        name: a.name,
        label: batchLabel(a.name),
        mfgDate: a.mfgDate,
        expiryDate: a.expiryDate,
        firstDate: a.firstDate,
        opening: { qty: roundTo(a.opQty, 4), value: round2(a.opQty * rate) },
        inwards: { qty: roundTo(a.inQty, 4), value: round2(a.inValue) },
        outwards: { qty: roundTo(a.outQty, 4), value: round2(a.outValue) },
        closing: { qty, rate: roundTo(rate, 4), value: qty === 0 ? 0 : round2(qty * rate) },
      });
    }
    out.sort(
      (x, y) =>
        (x.firstDate ?? '9999').localeCompare(y.firstDate ?? '9999') || x.label.localeCompare(y.label),
    );
    return out;
  });
}

/** Batches with stock on `date` ("List of Active Batches"); the voucher being altered is left out. */
export function activeBatches(
  books: Books,
  itemId: string,
  date: ISODate,
  excludeVoucherId?: string,
): BatchLine[] {
  return itemBatches(books, itemId, null, date, { excludeVoucherId }).filter((b) => b.closing.qty !== 0);
}

/** Items shown in the Batch report: batch-wise items, plus any item whose entries carry batch names. */
export function batchItems(books: Books): string[] {
  return books.memo('adv|batch-items', () => {
    const ids = new Set<string>();
    for (const [id, item] of books.stockItems) if (item.data.batchWise || item.data.openingBatch) ids.add(id);
    for (const [id, item] of books.stockItems)
      if (item.data.openingAllocations?.some((a) => a.batch)) ids.add(id);
    for (const [id, refs] of itemEntries(books)) {
      if (ids.has(id)) continue;
      if (refs.some((r) => r.moves && r.entry.batch)) ids.add(id);
    }
    return [...ids].sort((a, b) =>
      books.stockItems.get(a)!.data.name.localeCompare(books.stockItems.get(b)!.data.name),
    );
  });
}

export interface BatchVoucherLine {
  voucherId: string;
  date: ISODate;
  particulars: string;
  voucherType: string;
  number: string;
  inQty: number;
  inValue: number;
  outQty: number;
  outValue: number;
  closing: number;
}

/** Vouchers of one batch of an item in a period, with the running closing quantity. */
export function batchVouchers(
  books: Books,
  itemId: string,
  batch: string,
  from: ISODate,
  to: ISODate,
): { opening: number; lines: BatchVoucherLine[]; closing: number } {
  return books.memo(`adv|bv|${itemId}|${batch.toLowerCase()}|${from}|${to}`, () => {
    const item = books.stockItems.get(itemId)?.data;
    const key = batch.trim().toLowerCase();
    let qty =
      item && item.openingQty && (item.openingBatch ?? '').trim().toLowerCase() === key ? item.openingQty : 0;
    if (item?.openingAllocations?.length) {
      // Opening split over godowns / batches (company-tools: Split Company Data).
      qty = 0;
      for (const a of item.openingAllocations)
        if ((a.batch ?? '').trim().toLowerCase() === key) qty += a.qty || 0;
    }
    let opening = qty;
    const lines: BatchVoucherLine[] = [];
    for (const { voucher, entry, base } of movingEntries(books, itemId, to)) {
      if ((entry.batch ?? '').trim().toLowerCase() !== key) continue;
      const delta =
        base === 'Physical Stock'
          ? (entry.qty || 0) - qty
          : entry.inward
            ? entry.qty || 0
            : -(entry.qty || 0);
      qty = roundTo(qty + delta, 4);
      if (voucher.data.date < from) {
        opening = qty;
        continue;
      }
      const value = base === 'Physical Stock' ? 0 : entry.amount || 0;
      lines.push({
        voucherId: voucher.id,
        date: voucher.data.date,
        particulars: books.particularsOf(voucher),
        voucherType: books.voucherTypeName(voucher),
        number: voucher.data.number,
        inQty: delta > 0 ? roundTo(delta, 4) : 0,
        inValue: delta > 0 ? round2(value) : 0,
        outQty: delta < 0 ? roundTo(-delta, 4) : 0,
        outValue: delta < 0 ? round2(value) : 0,
        closing: qty,
      });
    }
    return { opening: roundTo(opening, 4), lines, closing: roundTo(qty, 4) };
  });
}

/* --------------------------------------------------------------- ageing --- */

export interface AgeLot {
  /** Inward date (books beginning for the opening balance). */
  date: ISODate;
  /** null → opening balance. */
  voucherId: string | null;
  /** Quantity of this lot still in stock. */
  qty: number;
  /** Inward rate of the lot. */
  rate: number;
}

/**
 * Lots still in stock on `date`, oldest first: every inward is a lot, outwards consume the
 * oldest lots first (FIFO). A Physical Stock count adds a lot (excess) or consumes (shortage).
 */
export function remainingLots(
  books: Books,
  itemId: string,
  date: ISODate,
): { lots: AgeLot[]; short: number } {
  return books.memo(`adv|lots|${itemId}|${date}`, () => {
    const item = books.stockItems.get(itemId)?.data;
    const lots: AgeLot[] = [];
    let head = 0;
    let total = 0;
    let short = 0;
    if (!item) return { lots, short };
    const add = (lot: AgeLot) => {
      lots.push(lot);
      total += lot.qty;
      if (short > 0) consume(0); // a later inward first covers earlier negative stock
    };
    const consume = (q: number) => {
      let need = q + short;
      short = 0;
      while (need > 1e-9 && head < lots.length) {
        const lot = lots[head]!;
        const take = Math.min(lot.qty, need);
        lot.qty -= take;
        total -= take;
        need -= take;
        if (lot.qty <= 1e-9) head++;
      }
      if (need > 1e-9) short = need;
    };
    if (item.openingQty > 0) {
      add({
        date: books.booksFrom,
        voucherId: null,
        qty: item.openingQty,
        rate: item.openingQty ? (item.openingValue || 0) / item.openingQty : 0,
      });
    }
    for (const m of books.stockMovesOf(itemId)) {
      if (m.date > date) break;
      if (m.physical !== undefined) {
        const diff = m.physical - (total - short);
        if (diff > 0)
          add({
            date: m.date,
            voucherId: m.voucherId,
            qty: diff,
            rate: books.stockBalance(itemId, m.date).rate,
          });
        else if (diff < 0) consume(-diff);
        continue;
      }
      if (m.qty > 0) add({ date: m.date, voucherId: m.voucherId, qty: m.qty, rate: m.inValue / m.qty });
      else if (m.qty < 0) consume(-m.qty);
    }
    const left = lots.slice(head).filter((l) => l.qty > 1e-9);
    return {
      lots: left.map((l) => ({ ...l, qty: roundTo(l.qty, 4), rate: roundTo(l.rate, 4) })),
      short: roundTo(short, 4),
    };
  });
}

/** Default ageing periods (days): 0–45, 45–90, 90–180, > 180. */
export const DEFAULT_AGE_BOUNDS: readonly number[] = [45, 90, 180];

export function bucketLabels(bounds: readonly number[]): string[] {
  const out: string[] = [];
  let prev = 0;
  for (const b of bounds) {
    out.push(`${prev}-${b} days`);
    prev = b;
  }
  out.push(`> ${prev} days`);
  return out;
}

/** Bucket index of a lot `age` days old: age ≤ bounds[0] → 0, ≤ bounds[1] → 1 … else the last. */
export function bucketOf(age: number, bounds: readonly number[]): number {
  for (let i = 0; i < bounds.length; i++) if (age <= bounds[i]!) return i;
  return bounds.length;
}

export interface AgeingFigures {
  qty: number[];
  value: number[];
  totalQty: number;
  totalValue: number;
}

export interface AgeingLine {
  kind: 'group' | 'item';
  id: string;
  name: string;
  unit: string;
  decimals: number;
  /** Quantities add up (items; groups of one unit). */
  showQty: boolean;
  figures: AgeingFigures;
}

function emptyFigures(n: number): AgeingFigures {
  return {
    qty: new Array<number>(n).fill(0),
    value: new Array<number>(n).fill(0),
    totalQty: 0,
    totalValue: 0,
  };
}

/** One item's closing stock split into age buckets; values at the default valuation (average cost). */
export function itemAgeing(
  books: Books,
  itemId: string,
  date: ISODate,
  bounds: readonly number[],
): AgeingFigures {
  return books.memo(`adv|age|${itemId}|${date}|${bounds.join(',')}`, () => {
    const n = bounds.length + 1;
    const f = emptyFigures(n);
    const { lots } = remainingLots(books, itemId, date);
    const bal = books.stockBalance(itemId, date);
    let lotQty = 0;
    for (const lot of lots) {
      const i = bucketOf(daysBetween(lot.date, date), bounds);
      f.qty[i]! += lot.qty;
      lotQty += lot.qty;
    }
    lotQty = roundTo(lotQty, 4);
    // The closing value (default valuation) shared out by quantity; the last bucket takes the paise.
    const total = lotQty <= 0 ? 0 : Math.abs(lotQty - bal.qty) < 1e-6 ? bal.value : round2(lotQty * bal.rate);
    let last = -1;
    for (let i = 0; i < n; i++) {
      f.qty[i] = roundTo(f.qty[i]!, 4);
      if (f.qty[i]) last = i;
    }
    let given = 0;
    for (let i = 0; i < n; i++) {
      if (!f.qty[i]) continue;
      f.value[i] = i === last ? round2(total - given) : round2((total * f.qty[i]!) / lotQty);
      given = round2(given + f.value[i]!);
    }
    f.totalQty = lotQty;
    f.totalValue = round2(total);
    return f;
  });
}

function addFigures(into: AgeingFigures, f: AgeingFigures): void {
  for (let i = 0; i < into.qty.length; i++) {
    into.qty[i] = roundTo(into.qty[i]! + f.qty[i]!, 4);
    into.value[i] = round2(into.value[i]! + f.value[i]!);
  }
  into.totalQty = roundTo(into.totalQty + f.totalQty, 4);
  into.totalValue = round2(into.totalValue + f.totalValue);
}

/**
 * Ageing Analysis lines under a stock group ('' / null → Primary): its sub-groups (with the
 * totals of their whole subtree) then the items directly in it. Zero-stock items are left out.
 */
export function ageingAnalysis(
  books: Books,
  stockGroupId: string | null | undefined,
  date: ISODate,
  bounds: readonly number[],
): { lines: AgeingLine[]; total: AgeingFigures } {
  return books.memo(`adv|ageing|${stockGroupId ?? ''}|${date}|${bounds.join(',')}`, () => {
    const n = bounds.length + 1;
    const children = books.stockGroupChildren();
    const unitOf = (itemId: string) => books.stockItems.get(itemId)?.data.unitId ?? null;
    const subtree = (gid: string): { f: AgeingFigures; units: Set<string | null> } => {
      const f = emptyFigures(n);
      const units = new Set<string | null>();
      for (const id of books.itemsInStockGroup(gid)) {
        const fi = itemAgeing(books, id, date, bounds);
        if (fi.totalQty === 0 && fi.totalValue === 0) continue;
        addFigures(f, fi);
        units.add(unitOf(id));
      }
      for (const c of children.get(gid) ?? []) {
        const s = subtree(c);
        addFigures(f, s.f);
        for (const u of s.units) units.add(u);
      }
      return { f, units };
    };
    const root = stockGroupId ?? '';
    const lines: AgeingLine[] = [];
    const total = emptyFigures(n);
    for (const gid of children.get(root) ?? []) {
      const s = subtree(gid);
      if (s.f.totalQty === 0 && s.f.totalValue === 0) continue;
      const g = books.stockGroups.get(gid)!.data;
      const one = s.units.size === 1 ? [...s.units][0]! : null;
      lines.push({
        kind: 'group',
        id: gid,
        name: g.name,
        unit: one ? books.unitSymbol(one) : '',
        decimals: one ? books.unitDecimals(one) : 0,
        showQty: Boolean(one) && g.addQuantities !== false,
        figures: s.f,
      });
      addFigures(total, s.f);
    }
    for (const id of books.itemsInStockGroup(root)) {
      const f = itemAgeing(books, id, date, bounds);
      if (f.totalQty === 0 && f.totalValue === 0) continue;
      const u = unitOf(id);
      lines.push({
        kind: 'item',
        id,
        name: books.stockItems.get(id)!.data.name,
        unit: books.unitSymbol(u),
        decimals: books.unitDecimals(u),
        showQty: true,
        figures: f,
      });
      addFigures(total, f);
    }
    return { lines, total };
  });
}

/* ---------------------------------------------------------- price lists --- */

/** The price list of `level` applicable on `date` (latest "Applicable From" ≤ date), or null. */
export function priceListEntry(
  item: StockItem | undefined,
  level: string,
  date: ISODate,
): PriceListEntry | null {
  if (!item?.priceList?.length || !level) return null;
  let best: PriceListEntry | null = null;
  const key = level.toLowerCase();
  for (const p of item.priceList) {
    if (p.level.toLowerCase() !== key || p.from > date) continue;
    if (!best || p.from >= best.from) best = p;
  }
  return best;
}

/** Slab for a quantity: From ≤ qty < Less Than (no quantity → the first slab). */
export function slabFor(entry: PriceListEntry | null, qty: number | null | undefined): PriceSlab | null {
  if (!entry?.slabs.length) return null;
  if (qty === null || qty === undefined || !Number.isFinite(qty)) return entry.slabs[0]!;
  for (const s of entry.slabs) {
    const lo = s.fromQty ?? 0;
    const hi = s.lessThanQty ?? Infinity;
    if (qty >= lo && qty < hi) return s;
  }
  return null;
}

/** Rate less discount, rounded to paise. */
export function netRate(rate: number, discount?: number): number {
  return round2(rate * (1 - (discount || 0) / 100));
}

export function priceFor(
  item: StockItem | undefined,
  level: string,
  date: ISODate,
  qty: number | null | undefined,
): { rate: number; discount: number; net: number } | null {
  const slab = slabFor(priceListEntry(item, level, date), qty);
  if (!slab) return null;
  return { rate: slab.rate, discount: slab.discount ?? 0, net: netRate(slab.rate, slab.discount) };
}

/**
 * Rate of an item for a party in a Sales invoice: the party's price level → the price list
 * applicable on the voucher date → the quantity slab, less its discount. null when price
 * levels are off, the party has no level or the item has no price list for it.
 */
export function partyPriceRate(
  books: Books,
  partyId: string | null | undefined,
  itemId: string,
  date: ISODate,
  qty: number | null | undefined,
): number | null {
  if (!partyId || !books.data.features.priceLevels) return null;
  const level = books.ledgers.get(partyId)?.data.priceLevel;
  if (!level) return null;
  return priceFor(books.stockItems.get(itemId)?.data, level, date, qty)?.net ?? null;
}

/* ----------------------------------------------------------------- BoM ---- */

export interface BomLine {
  stockItemId: string;
  godownId: string | null;
  qty: number;
  rate: number;
  amount: number;
}

/** Valuation rate used for consumption: average cost on the date, else standard cost / opening rate. */
export function costRate(books: Books, itemId: string, date: ISODate): number {
  const item = books.stockItems.get(itemId)?.data;
  const rate = books.stockBalance(itemId, date).rate || item?.standardCost || item?.openingRate || 0;
  return round2(rate);
}

/**
 * Components consumed to manufacture `qty` of an item with a Bill of Materials
 * (component qty × qty ÷ unit of manufacture), valued at cost. null when the item has no BoM.
 */
export function bomConsumption(
  books: Books,
  itemId: string,
  qty: number,
  date: ISODate,
  defaultGodownId: string | null,
  bom: BillOfMaterials | undefined = books.stockItems.get(itemId)?.data.bom,
): { lines: BomLine[]; total: number } | null {
  if (!bom || !bom.components.length || !(qty > 0)) return null;
  const per = bom.unitQty > 0 ? bom.unitQty : 1;
  const lines: BomLine[] = [];
  let total = 0;
  for (const c of bom.components) {
    if (!c.stockItemId || !(c.qty > 0) || !books.stockItems.has(c.stockItemId)) continue;
    const decimals = Math.max(books.unitDecimals(books.stockItems.get(c.stockItemId)!.data.unitId), 2);
    const q = roundTo((c.qty * qty) / per, decimals);
    const rate = costRate(books, c.stockItemId, date);
    const amount = round2(q * rate);
    total += amount;
    lines.push({ stockItemId: c.stockItemId, godownId: c.godownId ?? defaultGodownId, qty: q, rate, amount });
  }
  return { lines, total: round2(total) };
}

/* ---------------------------------------------------------- stock query --- */

export interface TradeLine {
  voucherId: string;
  date: ISODate;
  party: string;
  voucherType: string;
  number: string;
  qty: number;
  rate: number;
  amount: number;
}

export interface StockQueryResult {
  itemId: string;
  name: string;
  groupName: string;
  categoryName: string;
  unit: string;
  decimals: number;
  closing: StockBalance;
  godowns: { godownId: string | null; name: string; qty: number; value: number }[];
  batches: BatchLine[];
  purchases: TradeLine[];
  sales: TradeLine[];
  prices: { level: string; from: ISODate; slabs: PriceSlab[] }[];
  pendingSales: number;
  pendingPurchase: number;
}

const PURCHASE_BASES: ReadonlySet<VoucherBase> = new Set<VoucherBase>(['Purchase']);
const SALES_BASES: ReadonlySet<VoucherBase> = new Set<VoucherBase>(['Sales']);

function lastTrades(
  books: Books,
  itemId: string,
  date: ISODate,
  bases: ReadonlySet<VoucherBase>,
  count: number,
): TradeLine[] {
  const refs = itemEntries(books).get(itemId) ?? [];
  const out: TradeLine[] = [];
  for (let i = refs.length - 1; i >= 0 && out.length < count; i--) {
    const r = refs[i]!;
    const v = r.voucher;
    if (v.data.date > date || !bases.has(r.base) || v.data.isCancelled || v.data.isOptional) continue;
    out.push({
      voucherId: v.id,
      date: v.data.date,
      party: books.particularsOf(v),
      voucherType: books.voucherTypeName(v),
      number: v.data.number,
      qty: r.entry.qty,
      rate: r.entry.rate,
      amount: r.entry.amount,
    });
  }
  return out;
}

/** Everything the Stock Query screen shows about one item as on `date`. */
export function stockQuery(books: Books, itemId: string, date: ISODate): StockQueryResult | null {
  const rec = books.stockItems.get(itemId);
  if (!rec) return null;
  return books.memo(`adv|sq|${itemId}|${date}`, () => {
    const d = rec.data;
    const closing = books.stockBalance(itemId, date);
    const godowns: StockQueryResult['godowns'] = [];
    let counted = 0;
    const sortedGodowns = [...books.godowns.values()].sort((a, b) => a.data.name.localeCompare(b.data.name));
    for (const g of sortedGodowns) {
      const b = books.stockBalance(itemId, date, g.id);
      if (!b.qty && !b.value) continue;
      counted += b.qty;
      godowns.push({ godownId: g.id, name: g.data.name, qty: b.qty, value: b.value });
    }
    const rest = roundTo(closing.qty - counted, 4);
    if (rest !== 0)
      godowns.push({ godownId: null, name: 'Not Applicable', qty: rest, value: round2(rest * closing.rate) });
    const showBatches =
      isBatchItem(books, itemId) ||
      Boolean(d.openingBatch) ||
      Boolean(d.openingAllocations?.some((a) => a.batch)) ||
      (itemEntries(books).get(itemId) ?? []).some((r) => r.entry.batch);
    const batches = showBatches
      ? itemBatches(books, itemId, null, date).filter((b) => b.closing.qty !== 0)
      : [];
    const prices: StockQueryResult['prices'] = [];
    if (books.data.features.priceLevels) {
      const levels = books.data.priceLevels ?? [];
      const names = new Set(levels.map((l) => l.toLowerCase()));
      const all = [
        ...levels,
        ...(d.priceList ?? []).map((p) => p.level).filter((l) => !names.has(l.toLowerCase())),
      ];
      const seen = new Set<string>();
      for (const level of all) {
        if (seen.has(level.toLowerCase())) continue;
        seen.add(level.toLowerCase());
        const e = priceListEntry(d, level, date);
        if (e) prices.push({ level, from: e.from, slabs: e.slabs });
      }
    }
    const orders = books.data.features.orders;
    return {
      itemId,
      name: d.name,
      groupName: d.groupId ? (books.stockGroups.get(d.groupId)?.data.name ?? '') : 'Primary',
      categoryName: d.categoryId ? (books.stockCategories.get(d.categoryId)?.data.name ?? '') : '',
      unit: books.unitSymbol(d.unitId),
      decimals: books.unitDecimals(d.unitId),
      closing,
      godowns,
      batches,
      purchases: lastTrades(books, itemId, date, PURCHASE_BASES, 5),
      sales: lastTrades(books, itemId, date, SALES_BASES, 5),
      prices,
      pendingSales: orders ? (pendingOrderQty(books, 'sales', date).get(itemId) ?? 0) : 0,
      pendingPurchase: orders ? (pendingOrderQty(books, 'purchase', date).get(itemId) ?? 0) : 0,
    };
  });
}
