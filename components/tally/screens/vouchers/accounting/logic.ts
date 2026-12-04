/**
 * Accounting voucher entry — pure logic (no React).
 *
 * The entry screen edits a `VoucherDraft` (what the user sees: header, ledger
 * lines, item lines) and turns it into a `Voucher` record with `buildVoucher`.
 * `draftFromVoucher` is the reverse (alteration / duplicate).
 *
 * Modes:
 *   single-entry        Payment / Receipt / Contra: "Account" on top, Particulars | Amount
 *   double-entry        Journal (and P/R/C on request): Dr/Cr | Particulars | Debit | Credit
 *   item-invoice        Sales / Purchase / Credit Note / Debit Note with stock items
 *   accounting-invoice  invoice without items: Particulars | Rate | per | Amount
 *   as-voucher          invoice types entered like a journal
 *
 * Signs follow the data model: +Dr / −Cr.
 */
import { defaultInward, type Books } from '@/lib/tally/engine/books';
import { computeGst, isGstLedger, ledgerGstRate, stateFromGstin } from '@/lib/tally/engine/gst';
import { isStatLedger, statInvoiceLine } from '@/lib/tally/engine/tds';
import { filedWarnings } from '@/lib/tally/engine/gst-filing';
import { formatAmount, formatDate, round2, roundTo } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import type {
  BillAllocation,
  CostAllocation,
  ForexAmount,
  InventoryEntry,
  ISODate,
  LedgerEntry,
  TallyRecord,
  Voucher,
  VoucherBase,
} from '@/lib/tally/types';

/* ------------------------------------------------------------------ types */

export type EntryMode =
  'single-entry' | 'double-entry' | 'item-invoice' | 'accounting-invoice' | 'as-voucher';
export type Side = 'Dr' | 'Cr';
export type BankFields = Pick<
  LedgerEntry,
  'transactionType' | 'instrumentNo' | 'instrumentDate' | 'bankDate'
>;

export interface LineDraft {
  key: string;
  ledgerId: string | null;
  /** Double entry / as voucher: the side chosen; null → the default (balancing) side. */
  side: Side | null;
  /**
   * Single / double entry: the absolute amount.
   * Invoice rows (additional ledgers, accounting invoice): signed, + adds to the invoice value.
   */
  amount: number | null;
  /** Invoice rows: amount is calculated (GST, round off, % duty) until the user types one. */
  auto: boolean;
  narration?: string;
  billAllocations?: BillAllocation[];
  costAllocations?: CostAllocation[];
  bank?: BankFields;
  /** Amount typed in a foreign currency (forex area); `amount` is the base-currency value. Its amount is ≥ 0 (the side comes from the line). */
  forex?: ForexAmount;
  /** The Forex Gain/Loss line added when a forex bill is settled at another rate (single entry: may be negative). */
  forexGain?: boolean;
}

export interface ItemDraft {
  key: string;
  stockItemId: string | null;
  godownId: string | null;
  qty: number | null;
  rate: number | null;
  amount: number | null;
  /** Other fields of a loaded inventory entry (batch, discount, tracking …), kept on save. */
  extra?: Partial<InventoryEntry>;
}

export interface VoucherDraft {
  voucherTypeId: string;
  base: VoucherBase;
  mode: EntryMode;
  number: string;
  date: ISODate;
  reference: string;
  referenceDate: ISODate | null;
  /** Single entry: the "Account" (cash/bank). Invoices: "Party A/c name". */
  partyId: string | null;
  /** Item invoice: the Sales / Purchase ledger. */
  itemLedgerId: string | null;
  lines: LineDraft[];
  items: ItemDraft[];
  narration: string;
  isOptional: boolean;
  isPostDated: boolean;
  isCancelled: boolean;
  /** Allocations of the party (invoice) / account (single entry) ledger entry. */
  partyBills?: BillAllocation[];
  partyCost?: CostAllocation[];
  partyBank?: BankFields;
  /** Invoices of a forex party: rate of exchange of the party's currency (forex area). */
  forexRate?: number | null;
  details?: Pick<Voucher, 'party' | 'dispatch' | 'eInvoice' | 'eWayBill' | 'effectiveDate'>;
  /** As voucher / double entry: stock lines of a loaded voucher, saved unchanged (shown read-only). */
  keptInventory?: InventoryEntry[];
  /** Stat Payment (Ctrl+F) / Stat Adjustment (Alt+J) details saved on the voucher. (gst-filing) */
  stat?: Voucher['stat'];
  createdAt?: string;
  createdBy?: string;
}

/* ---------------------------------------------------------------- basics */

export const INVOICE_BASES: ReadonlySet<VoucherBase> = new Set<VoucherBase>([
  'Sales',
  'Purchase',
  'Credit Note',
  'Debit Note',
]);
export const SINGLE_ENTRY_BASES: ReadonlySet<VoucherBase> = new Set<VoucherBase>([
  'Payment',
  'Receipt',
  'Contra',
]);

export function isInvoiceMode(mode: EntryMode): boolean {
  return mode === 'item-invoice' || mode === 'accounting-invoice';
}

export function isDoubleMode(mode: EntryMode): boolean {
  return mode === 'double-entry' || mode === 'as-voucher';
}

/** Modes the user can switch between with Ctrl+H. */
export function modesFor(base: VoucherBase, inventory: boolean): EntryMode[] {
  if (SINGLE_ENTRY_BASES.has(base)) return ['single-entry', 'double-entry'];
  if (INVOICE_BASES.has(base))
    return inventory
      ? ['item-invoice', 'accounting-invoice', 'as-voucher']
      : ['accounting-invoice', 'as-voucher'];
  return ['double-entry'];
}

export const MODE_LABELS: Record<EntryMode, string> = {
  'single-entry': 'Single Entry',
  'double-entry': 'Double Entry',
  'item-invoice': 'Item Invoice',
  'accounting-invoice': 'Accounting Invoice',
  'as-voucher': 'As Voucher',
};

export function defaultMode(
  base: VoucherBase,
  opts: { singleEntryMode: boolean; inventory: boolean },
): EntryMode {
  if (SINGLE_ENTRY_BASES.has(base)) return opts.singleEntryMode ? 'single-entry' : 'double-entry';
  if (INVOICE_BASES.has(base)) return opts.inventory ? 'item-invoice' : 'accounting-invoice';
  return 'double-entry';
}

/** Sign of the party entry in invoices: Sales / Debit Note debit the party, Purchase / Credit Note credit it. */
export function partySign(base: VoucherBase): 1 | -1 {
  return base === 'Purchase' || base === 'Credit Note' ? -1 : 1;
}

/** Sign of the "Account" entry in single entry: Receipt debits the cash/bank, Payment / Contra credit it. */
export function accountSign(base: VoucherBase): 1 | -1 {
  return base === 'Receipt' ? 1 : -1;
}

/** Default side of the first line in double entry. */
export function firstSide(base: VoucherBase, mode: EntryMode): Side {
  if (mode === 'as-voucher') return partySign(base) > 0 ? 'Dr' : 'Cr';
  return base === 'Receipt' ? 'Cr' : 'Dr';
}

export function emptyLine(): LineDraft {
  return { key: newId(), ledgerId: null, side: null, amount: null, auto: false };
}

export function emptyItem(godownId: string | null = null): ItemDraft {
  return { key: newId(), stockItemId: null, godownId, qty: null, rate: null, amount: null };
}

/** Keep exactly one empty line at the end (the row the cursor goes to next). */
export function withTrailingLine(lines: LineDraft[]): LineDraft[] {
  let end = lines.length;
  while (end > 0 && !lines[end - 1]!.ledgerId) end--;
  const kept = lines.slice(0, end);
  const trailing = lines[end] && !lines[end]!.ledgerId ? lines[end]! : emptyLine();
  return [...kept, trailing];
}

export function withTrailingItem(items: ItemDraft[], godownId: string | null): ItemDraft[] {
  let end = items.length;
  while (end > 0 && !items[end - 1]!.stockItemId) end--;
  const kept = items.slice(0, end);
  const trailing = items[end] && !items[end]!.stockItemId ? items[end]! : emptyItem(godownId);
  return [...kept, trailing];
}

/* -------------------------------------------------------- double entry */

/** Effective side of every line (explicit side, else the side that balances the lines above). */
export function resolveSides(draft: Pick<VoucherDraft, 'lines' | 'base' | 'mode'>): Side[] {
  let dr = 0;
  let cr = 0;
  return draft.lines.map((l, i) => {
    let side = l.side;
    if (!side)
      side =
        i === 0
          ? firstSide(draft.base, draft.mode)
          : cr > dr
            ? 'Dr'
            : dr > cr
              ? 'Cr'
              : firstSide(draft.base, draft.mode);
    if (l.ledgerId && l.amount) {
      if (side === 'Dr') dr += l.amount;
      else cr += l.amount;
    }
    return side;
  });
}

export function doubleTotals(draft: Pick<VoucherDraft, 'lines' | 'base' | 'mode'>): {
  debit: number;
  credit: number;
} {
  const sides = resolveSides(draft);
  let debit = 0;
  let credit = 0;
  draft.lines.forEach((l, i) => {
    if (!l.ledgerId || !l.amount) return;
    if (sides[i] === 'Dr') debit += l.amount;
    else credit += l.amount;
  });
  return { debit: round2(debit), credit: round2(credit) };
}

/** Amount a new line on `side` needs to balance the voucher (0 when it would not help). */
export function balancingAmount(
  draft: Pick<VoucherDraft, 'lines' | 'base' | 'mode'>,
  side: Side,
  exceptKey?: string,
): number {
  const t = doubleTotals({ ...draft, lines: draft.lines.filter((l) => l.key !== exceptKey) });
  const diff = side === 'Dr' ? t.credit - t.debit : t.debit - t.credit;
  return diff > 0 ? round2(diff) : 0;
}

/* ------------------------------------------------------------- invoices */

/** Sales / purchase ledger an item line posts to: its own (multi-ledger invoices from Tally) or the invoice's. */
export function itemLedgerOf(draft: Pick<VoucherDraft, 'itemLedgerId'>, it: ItemDraft): string | null {
  return it.extra?.ledgerId ?? draft.itemLedgerId;
}

/** qty × rate less the line's discount % (kept from imported Tally invoices), rounded. */
export function discountedAmount(qty: number, rate: number, discountPct?: number | null): number {
  return round2(qty * rate * (1 - (discountPct ?? 0) / 100));
}

/** Rate that gives `amount` for `qty` after the line's discount % (null when it cannot). */
export function rateForAmount(amount: number, qty: number, discountPct?: number | null): number | null {
  const factor = 1 - (discountPct ?? 0) / 100;
  if (!qty || factor <= 0) return null;
  return roundTo(amount / (qty * factor), 2);
}

export function itemAmount(it: ItemDraft): number {
  if (it.amount !== null && it.amount !== undefined) return round2(it.amount);
  if (it.qty !== null && it.rate !== null) return discountedAmount(it.qty, it.rate, it.extra?.discountPct);
  return 0;
}

/** Place of supply: party details → party ledger state → state of the party GSTIN → company state. */
export function placeOfSupply(books: Books, draft: Pick<VoucherDraft, 'partyId' | 'details'>): string {
  const pos = draft.details?.party?.placeOfSupply;
  if (pos) return pos;
  const party = draft.partyId ? books.ledgers.get(draft.partyId)?.data : undefined;
  return (
    party?.state || stateFromGstin(party?.gstin) || books.data.state || stateFromGstin(books.data.gstin) || ''
  );
}

export type AutoKind = 'gst' | 'round-off' | 'percent' | null;

/** What an invoice row with this ledger calculates automatically. */
export function autoKindOf(books: Books, ledgerId: string | null): AutoKind {
  if (!ledgerId) return null;
  const l = books.ledgers.get(ledgerId)?.data;
  if (!l) return null;
  if (isGstLedger(books, ledgerId)) return 'gst';
  if (l.ledgerKind === 'round-off') return 'round-off';
  if (l.taxType && l.taxType !== 'gst' && l.taxRate && books.ledgerUnder(ledgerId, 'Duties & Taxes'))
    return 'percent';
  // (tds-tcs) TDS / TCS duty ledgers of a company with TDS / TCS on: worked out by lib/tally/engine/tds.ts.
  if (isStatLedger(books, ledgerId)) return 'percent';
  return null;
}

export interface InvoiceCalc {
  itemsTotal: number;
  qtyTotal: number;
  /** Resolved signed amount of each invoice row (auto rows calculated). */
  lineAmounts: number[];
  /** Rate (%) shown in the Rate column of tax rows. */
  lineRates: (number | undefined)[];
  total: number;
}

/** Item totals + additional ledger rows with GST / round off / % duty calculated. */
export function computeInvoice(books: Books, draft: VoucherDraft): InvoiceCalc {
  const items = draft.mode === 'item-invoice' ? draft.items.filter((i) => i.stockItemId) : [];
  let itemsTotal = 0;
  let qtyTotal = 0;
  for (const it of items) {
    itemsTotal += itemAmount(it);
    qtyTotal += it.qty ?? 0;
  }
  itemsTotal = round2(itemsTotal);
  const kinds = draft.lines.map((l) => (l.auto ? autoKindOf(books, l.ledgerId) : null));
  const lineAmounts = draft.lines.map((l, i) => (kinds[i] ? 0 : round2(l.amount ?? 0)));
  const lineRates: (number | undefined)[] = draft.lines.map(() => undefined);

  // Taxable value: items + manual rows that are not duties (freight, discount … carry their own GST rate).
  const taxable = [
    ...items.map((it) => ({
      stockItemId: it.stockItemId,
      ledgerId: itemLedgerOf(draft, it),
      amount: itemAmount(it),
    })),
    ...draft.lines.flatMap((l, i) =>
      l.ledgerId && !kinds[i] && !isGstLedger(books, l.ledgerId) && autoKindOf(books, l.ledgerId) === null
        ? [{ ledgerId: l.ledgerId, amount: lineAmounts[i]! }]
        : [],
    ),
  ];
  const gstIds = draft.lines.flatMap((l, i) => (kinds[i] === 'gst' && l.ledgerId ? [l.ledgerId] : []));
  if (gstIds.length) {
    const gst = computeGst(books, taxable, [...new Set(gstIds)], placeOfSupply(books, draft));
    const used = new Set<string>();
    draft.lines.forEach((l, i) => {
      if (kinds[i] !== 'gst' || !l.ledgerId) return;
      const r = gst.get(l.ledgerId);
      // The same tax ledger twice: only the first row carries the tax.
      lineAmounts[i] = r && !used.has(l.ledgerId) ? r.amount : 0;
      lineRates[i] = r?.rate || undefined;
      used.add(l.ledgerId);
    });
  }
  // Manually entered tax rows still show their rate.
  draft.lines.forEach((l, i) => {
    if (lineRates[i] !== undefined || !l.ledgerId) return;
    const rate = books.ledgers.get(l.ledgerId)?.data.taxRate;
    if (rate && books.ledgerUnder(l.ledgerId, 'Duties & Taxes')) lineRates[i] = rate;
  });
  const base = round2(itemsTotal + taxable.slice(items.length).reduce((s, t) => s + t.amount, 0));
  // (tds-tcs) invoice value before the % duties (items, charges, GST): what TCS is collected on.
  const gross = round2(itemsTotal + lineAmounts.reduce((s, a) => s + a, 0));
  draft.lines.forEach((l, i) => {
    if (kinds[i] !== 'percent' || !l.ledgerId) return;
    // (tds-tcs) TDS (Purchase) / TCS (Sales) ledgers: threshold, PAN, certificate and party history.
    const stat = statInvoiceLine(books, draft, l.ledgerId, taxable, gross);
    if (stat) {
      lineAmounts[i] = stat.amount;
      lineRates[i] = stat.rate || undefined;
      return;
    }
    const led = books.ledgers.get(l.ledgerId)?.data;
    const rate = led?.taxRate ?? 0;
    // TDS is deducted from the party's amount (credited to TDS payable on a purchase); TCS / others add to it.
    const sign = led?.taxType === 'tds' ? -1 : 1;
    lineAmounts[i] = sign * round2((base * rate) / 100);
    lineRates[i] = rate;
  });
  // Round off last: to the nearest rupee of everything above it.
  const roundIdx = kinds.findIndex((k) => k === 'round-off');
  if (roundIdx >= 0) {
    const sub = round2(itemsTotal + lineAmounts.reduce((s, a, i) => (i === roundIdx ? s : s + a), 0));
    lineAmounts[roundIdx] = round2(Math.round(sub) - sub);
  }
  const total = round2(itemsTotal + lineAmounts.reduce((s, a) => s + a, 0));
  return { itemsTotal, qtyTotal: roundTo(qtyTotal, 4), lineAmounts, lineRates, total };
}

/* --------------------------------------------------------- build record */

function godownFallback(books: Books): string | null {
  for (const g of books.godowns.values()) if (g.data.name === 'Main Location') return g.id;
  return books.godowns.keys().next().value ?? null;
}

/** The note an invoice of each base is made against (its stock moved with the note). */
const NOTE_FOR_INVOICE: Partial<Record<VoucherBase, VoucherBase>> = {
  Sales: 'Delivery Note',
  Purchase: 'Receipt Note',
  'Credit Note': 'Rejections In',
  'Debit Note': 'Rejections Out',
};

/**
 * Stock item id → tracking no. of the notes named in "Delivery Note No(s)" (same party), so
 * the invoice lines for those items do not move the stock a second time.
 */
export function trackedNoteItems(
  books: Books,
  draft: Pick<VoucherDraft, 'base' | 'partyId' | 'details'>,
): Map<string, string> | null {
  const noteBase = NOTE_FOR_INVOICE[draft.base];
  const listed = (draft.details?.dispatch?.deliveryNoteNos ?? '')
    .split(/[,;]/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (!noteBase || !listed.length) return null;
  const index = books.memo(`notes-by-no|${noteBase}`, () => {
    const m = new Map<string, TallyRecord<'voucher'>[]>();
    for (const v of books.vouchers) {
      if (v.data.isCancelled || v.data.isOptional || books.baseOf(v) !== noteBase) continue;
      const k = v.data.number.trim().toLowerCase();
      m.set(k, [...(m.get(k) ?? []), v]);
    }
    return m;
  });
  const out = new Map<string, string>();
  for (const no of listed) {
    for (const v of index.get(no) ?? []) {
      if (draft.partyId && v.data.partyLedgerId && v.data.partyLedgerId !== draft.partyId) continue;
      for (const e of v.data.inventoryEntries) {
        if (e.stockItemId && !out.has(e.stockItemId))
          out.set(e.stockItemId, e.trackingNo?.trim() || v.data.number);
      }
    }
  }
  return out.size ? out : null;
}

function cleanBank(b: BankFields | undefined): Partial<LedgerEntry> {
  if (!b) return {};
  const out: Partial<LedgerEntry> = {};
  if (b.transactionType) out.transactionType = b.transactionType;
  if (b.instrumentNo) out.instrumentNo = b.instrumentNo;
  if (b.instrumentDate) out.instrumentDate = b.instrumentDate;
  if (b.bankDate !== undefined) out.bankDate = b.bankDate;
  return out;
}

/** Bill allocations scaled to the entry when there is just one (the amount changed after allocating). */
function fitBills(bills: BillAllocation[] | undefined, amount: number): BillAllocation[] | undefined {
  if (!bills || bills.length === 0) return undefined;
  if (bills.length === 1) return [{ ...bills[0]!, amount }];
  return bills;
}

function fitCost(cost: CostAllocation[] | undefined, amount: number): CostAllocation[] | undefined {
  if (!cost || cost.length === 0) return undefined;
  if (cost.length === 1) return [{ ...cost[0]!, amount }];
  return cost;
}

function lineEntry(l: LineDraft, amount: number): LedgerEntry {
  const e: LedgerEntry = { id: l.key, ledgerId: l.ledgerId!, amount: round2(amount), ...cleanBank(l.bank) };
  const bills = fitBills(l.billAllocations, e.amount);
  if (bills) e.billAllocations = bills;
  const cost = fitCost(l.costAllocations, e.amount);
  if (cost) e.costAllocations = cost;
  if (l.narration?.trim()) e.narration = l.narration.trim();
  if (l.forex) withForex(e, l.forex);
  if (l.forexGain) e.isForexGain = true;
  return e;
}

/** Forex of an entry signed like its amount; a single bill allocation follows the entry's forex. (forex area) */
function withForex(e: LedgerEntry, fx: ForexAmount): void {
  e.forex = { ...fx, amount: (e.amount < 0 ? -1 : 1) * Math.abs(fx.amount) };
  const only = e.billAllocations?.length === 1 ? e.billAllocations[0]! : null;
  if (only && (only.forex || only.amount === e.amount)) only.forex = { ...e.forex };
}

function partyEntry(books: Books, draft: VoucherDraft, amount: number, defaultBill: boolean): LedgerEntry {
  const e: LedgerEntry = {
    id: `${draft.partyId}-party`,
    ledgerId: draft.partyId!,
    amount: round2(amount),
    ...cleanBank(draft.partyBank),
  };
  const party = books.ledgers.get(draft.partyId!)?.data;
  let bills = fitBills(draft.partyBills, e.amount);
  if (!bills && defaultBill && party?.billWise && books.data.features.billWise && e.amount) {
    bills = [
      {
        type: 'new',
        name: draft.number || formatDate(draft.date),
        amount: e.amount,
        creditDays: party.creditPeriodDays,
      },
    ];
    if (bills[0]!.creditDays === undefined) delete bills[0]!.creditDays;
  }
  if (bills) e.billAllocations = bills;
  const cost = fitCost(draft.partyCost, e.amount);
  if (cost) e.costAllocations = cost;
  // Invoice of a forex party: the party is billed in its currency at the voucher's rate. (forex area)
  const cid = party?.currencyId;
  if (
    isInvoiceMode(draft.mode) &&
    cid &&
    draft.forexRate &&
    draft.forexRate > 0 &&
    books.currencies.has(cid)
  ) {
    const dec = books.currencies.get(cid)!.data.decimals ?? 2;
    if (e.billAllocations) e.billAllocations = e.billAllocations.map((b) => ({ ...b }));
    withForex(e, {
      currencyId: cid,
      amount: roundTo(e.amount / draft.forexRate, dec),
      rate: draft.forexRate,
    });
  }
  return e;
}

/** Ledger and inventory entries for the draft (what gets posted). */
export function buildEntries(
  books: Books,
  draft: VoucherDraft,
): { ledgerEntries: LedgerEntry[]; inventoryEntries: InventoryEntry[] } {
  const ledgerEntries: LedgerEntry[] = [];
  const inventoryEntries: InventoryEntry[] = [];
  const lines = draft.lines.filter((l) => l.ledgerId);

  if (draft.mode === 'single-entry') {
    const sign = accountSign(draft.base);
    let total = 0;
    for (const l of lines) {
      const amt = round2(l.amount ?? 0);
      total += amt;
      ledgerEntries.push(lineEntry(l, -sign * amt));
    }
    if (draft.partyId) ledgerEntries.push(partyEntry(books, draft, sign * round2(total), false));
  } else if (isDoubleMode(draft.mode)) {
    if (draft.keptInventory?.length) inventoryEntries.push(...draft.keptInventory);
    const sides = resolveSides(draft);
    draft.lines.forEach((l, i) => {
      if (!l.ledgerId) return;
      const amt = round2(l.amount ?? 0);
      ledgerEntries.push(lineEntry(l, sides[i] === 'Dr' ? amt : -amt));
    });
  } else {
    const ps = partySign(draft.base);
    const calc = computeInvoice(books, draft);
    if (draft.partyId) ledgerEntries.push(partyEntry(books, draft, ps * calc.total, true));
    if (draft.mode === 'item-invoice') {
      const inward = defaultInward(draft.base);
      const fallbackGodown = godownFallback(books);
      const tracked = trackedNoteItems(books, draft);
      // One aggregated ledger entry per sales/purchase ledger (first-seen order).
      const ledgerTotals = new Map<string, number>();
      for (const it of draft.items) {
        if (!it.stockItemId) continue;
        const item = books.stockItems.get(it.stockItemId)?.data;
        const amount = itemAmount(it);
        const lid = itemLedgerOf(draft, it);
        if (lid) ledgerTotals.set(lid, (ledgerTotals.get(lid) ?? 0) + amount);
        const entry: InventoryEntry = {
          ...it.extra,
          id: it.key,
          stockItemId: it.stockItemId,
          godownId: it.godownId ?? it.extra?.godownId ?? fallbackGodown,
          qty: roundTo(Math.abs(it.qty ?? 0), 4),
          rate: round2(it.rate ?? (it.qty ? amount / it.qty : 0)),
          perUnitId: it.extra?.perUnitId ?? item?.unitId ?? null,
          amount,
          inward,
          ledgerId: lid,
        };
        const tracking = entry.trackingNo ? undefined : tracked?.get(it.stockItemId);
        if (tracking) entry.trackingNo = tracking;
        inventoryEntries.push(entry);
      }
      for (const [lid, sum] of ledgerTotals) {
        ledgerEntries.push({ id: `${lid}-items`, ledgerId: lid, amount: round2(-ps * round2(sum)) });
      }
    }
    draft.lines.forEach((l, i) => {
      if (!l.ledgerId) return;
      const e = lineEntry(l, -ps * calc.lineAmounts[i]!);
      const kind = l.auto ? autoKindOf(books, l.ledgerId) : null;
      if (kind) e.isAutoTax = true;
      if (calc.lineRates[i] !== undefined) e.rate = calc.lineRates[i];
      ledgerEntries.push(e);
    });
  }
  return { ledgerEntries, inventoryEntries };
}

/** The Voucher record data for a draft. */
export function buildVoucher(books: Books, draft: VoucherDraft, now = new Date().toISOString()): Voucher {
  const { ledgerEntries, inventoryEntries } = buildEntries(books, draft);
  let partyLedgerId: string | null = null;
  if (isInvoiceMode(draft.mode)) partyLedgerId = draft.partyId;
  else if (draft.mode === 'single-entry') {
    // Data contract (types.ts): the single-entry "Account" ledger.
    partyLedgerId = draft.partyId;
  } else if (draft.mode === 'as-voucher') {
    partyLedgerId = draft.lines.find((l) => l.ledgerId)?.ledgerId ?? null;
  }
  const v: Voucher = {
    voucherTypeId: draft.voucherTypeId,
    number: draft.number,
    date: draft.date,
    mode: draft.mode,
    partyLedgerId,
    ledgerEntries,
    inventoryEntries,
  };
  if (draft.reference.trim()) v.reference = draft.reference.trim();
  if (draft.referenceDate) v.referenceDate = draft.referenceDate;
  if (draft.narration.trim()) v.narration = draft.narration.trim();
  if (draft.isOptional) v.isOptional = true;
  if (draft.isPostDated) v.isPostDated = true;
  if (draft.isCancelled) v.isCancelled = true;
  if (draft.details?.party) v.party = draft.details.party;
  if (draft.details?.dispatch) v.dispatch = draft.details.dispatch;
  if (draft.details?.eInvoice) v.eInvoice = draft.details.eInvoice;
  if (draft.details?.eWayBill) v.eWayBill = draft.details.eWayBill;
  if (draft.details?.effectiveDate) v.effectiveDate = draft.details.effectiveDate;
  if (draft.stat) v.stat = draft.stat;
  v.createdAt = draft.createdAt ?? now;
  if (draft.createdBy) v.createdBy = draft.createdBy;
  if (draft.createdAt) v.alteredAt = now;
  return v;
}

/** Fields of Voucher that the entry screen owns (everything else on an altered voucher is kept). */
const OWNED_KEYS: (keyof Voucher)[] = [
  'voucherTypeId',
  'number',
  'date',
  'effectiveDate',
  'reference',
  'referenceDate',
  'narration',
  'partyLedgerId',
  'mode',
  'ledgerEntries',
  'inventoryEntries',
  'isOptional',
  'isCancelled',
  'isPostDated',
  'party',
  'dispatch',
  'eInvoice',
  'eWayBill',
  'createdAt',
  'createdBy',
  'alteredAt',
];

/** Altered voucher = what the screen built + any other fields the old record had (e.g. import origin). */
export function mergeVoucher(previous: Voucher | undefined, built: Voucher): Voucher {
  if (!previous) return built;
  const kept: Record<string, unknown> = { ...previous };
  for (const k of OWNED_KEYS) delete kept[k];
  return { ...(kept as Partial<Voucher>), ...built };
}

/** Signed (+Dr/−Cr) amount the draft posts for a line (by line key) or the party (`'party'`). */
export function entryAmountFor(books: Books, draft: VoucherDraft, key: string | 'party'): number {
  const { ledgerEntries } = buildEntries(books, draft);
  const id = key === 'party' ? `${draft.partyId}-party` : key;
  return ledgerEntries.find((e) => e.id === id)?.amount ?? 0;
}

/**
 * GST rows to add automatically when the item list ends (invoice has no additional rows yet):
 * every GST ledger that computes a non-zero tax for these items and place of supply.
 */
export function autoTaxLines(books: Books, draft: VoucherDraft): LineDraft[] {
  if (!books.data.features.gst || draft.mode !== 'item-invoice') return [];
  if (draft.lines.some((l) => l.ledgerId)) return [];
  const items = draft.items.filter((i) => i.stockItemId);
  if (!items.length) return [];
  const order: Record<string, number> = { CGST: 0, SGST: 1, IGST: 2, Cess: 3 };
  // Output tax on sales (and their returns), input tax on purchases (and their returns).
  const keyword = draft.base === 'Sales' || draft.base === 'Credit Note' ? /output/i : /input/i;
  const other = keyword.source === 'output' ? /input/i : /output/i;
  const used = recentLedgers(books, draft.base);
  const groups = new Map<string, TallyRecord<'ledger'>[]>();
  for (const l of books.ledgers.values()) {
    if (!isGstLedger(books, l.id)) continue;
    const k = `${l.data.gstDutyHead}|${l.data.taxRate ?? 0}`;
    groups.set(k, [...(groups.get(k) ?? []), l]);
  }
  const chosen: TallyRecord<'ledger'>[] = [];
  for (const list of groups.values()) {
    let pool = list.filter((l) => keyword.test(l.data.name));
    if (!pool.length) pool = list.filter((l) => !other.test(l.data.name));
    if (!pool.length) pool = list;
    pool.sort(
      (a, b) => (used.get(b.id) ?? -1) - (used.get(a.id) ?? -1) || a.data.name.localeCompare(b.data.name),
    );
    chosen.push(pool[0]!);
  }
  const ids = chosen
    .sort(
      (a, b) =>
        (order[a.data.gstDutyHead!] ?? 9) - (order[b.data.gstDutyHead!] ?? 9) ||
        a.data.name.localeCompare(b.data.name),
    )
    .map((l) => l.id);
  if (!ids.length) return [];
  const taxable = items.map((it) => ({
    stockItemId: it.stockItemId,
    ledgerId: itemLedgerOf(draft, it),
    amount: itemAmount(it),
  }));
  const gst = computeGst(books, taxable, ids, placeOfSupply(books, draft));
  return ids
    .filter((id) => (gst.get(id)?.amount ?? 0) !== 0)
    .map((id) => ({ ...emptyLine(), ledgerId: id, auto: true }));
}

/** Ledger id → recency rank (higher = used more recently) in the latest vouchers of a base. */
function recentLedgers(books: Books, base: VoucherBase, look = 50): Map<string, number> {
  const out = new Map<string, number>();
  let seen = 0;
  for (let i = books.vouchers.length - 1; i >= 0 && seen < look; i--) {
    const v = books.vouchers[i]!;
    if (books.baseOf(v) !== base) continue;
    seen++;
    for (const e of v.data.ledgerEntries) if (!out.has(e.ledgerId)) out.set(e.ledgerId, i);
  }
  return out;
}

/* --------------------------------------------------------- load record */

function lineFrom(e: LedgerEntry, amount: number, side: Side | null): LineDraft {
  const l: LineDraft = {
    key: e.id || newId(),
    ledgerId: e.ledgerId,
    side,
    amount: round2(amount),
    auto: false,
  };
  if (e.narration) l.narration = e.narration;
  if (e.billAllocations?.length) l.billAllocations = e.billAllocations;
  if (e.costAllocations?.length) l.costAllocations = e.costAllocations;
  if (e.transactionType || e.instrumentNo || e.instrumentDate || e.bankDate !== undefined) {
    l.bank = {
      transactionType: e.transactionType,
      instrumentNo: e.instrumentNo,
      instrumentDate: e.instrumentDate,
      bankDate: e.bankDate,
    };
  }
  if (e.forex) l.forex = { ...e.forex, amount: Math.abs(e.forex.amount) };
  if (e.isForexGain) l.forexGain = true;
  return l;
}

function doubleLines(entries: LedgerEntry[]): LineDraft[] {
  return entries.map((e) => lineFrom(e, Math.abs(e.amount), e.amount >= 0 ? 'Dr' : 'Cr'));
}

/** Draft for an existing voucher (alteration) — falls back to double entry when the stored mode doesn't fit. */
export function draftFromVoucher(books: Books, data: Voucher, base: VoucherBase): VoucherDraft {
  const common: VoucherDraft = {
    voucherTypeId: data.voucherTypeId,
    base,
    mode: 'double-entry',
    number: data.number,
    date: data.date,
    reference: data.reference ?? '',
    referenceDate: data.referenceDate ?? null,
    partyId: null,
    itemLedgerId: null,
    lines: [],
    items: [],
    narration: data.narration ?? '',
    isOptional: Boolean(data.isOptional),
    isPostDated: Boolean(data.isPostDated),
    isCancelled: Boolean(data.isCancelled),
    createdAt: data.createdAt,
    createdBy: data.createdBy,
  };
  const details: VoucherDraft['details'] = {};
  if (data.party) details.party = data.party;
  if (data.dispatch) details.dispatch = data.dispatch;
  if (data.eInvoice) details.eInvoice = data.eInvoice;
  if (data.eWayBill) details.eWayBill = data.eWayBill;
  if (data.effectiveDate) details.effectiveDate = data.effectiveDate;
  if (Object.keys(details).length) common.details = details;
  const entries = data.ledgerEntries;
  const invoiceBase = INVOICE_BASES.has(base);
  const asDouble = (): VoucherDraft => ({
    ...common,
    mode: invoiceBase ? 'as-voucher' : 'double-entry',
    lines: doubleLines(entries),
    keptInventory: data.inventoryEntries.length ? data.inventoryEntries : undefined,
  });

  if (data.mode === 'single-entry' && SINGLE_ENTRY_BASES.has(base)) {
    const sign = accountSign(base);
    const accountSide = entries.filter((e) => Math.sign(e.amount) === sign);
    const others = entries.filter((e) => Math.sign(e.amount) !== sign);
    if (accountSide.length !== 1) return asDouble();
    const acc = accountSide[0]!;
    const d: VoucherDraft = {
      ...common,
      mode: 'single-entry',
      partyId: acc.ledgerId,
      lines: others.map((e) => lineFrom(e, Math.abs(e.amount), null)),
    };
    if (acc.billAllocations?.length) d.partyBills = acc.billAllocations;
    if (acc.costAllocations?.length) d.partyCost = acc.costAllocations;
    if (acc.transactionType || acc.instrumentNo || acc.instrumentDate || acc.bankDate !== undefined) {
      d.partyBank = {
        transactionType: acc.transactionType,
        instrumentNo: acc.instrumentNo,
        instrumentDate: acc.instrumentDate,
        bankDate: acc.bankDate,
      };
    }
    return d;
  }

  if ((data.mode === 'item-invoice' || data.mode === 'accounting-invoice') && invoiceBase) {
    const ps = partySign(base);
    const partyId = data.partyLedgerId ?? null;
    const rest = [...entries];
    const pIdx = partyId ? rest.findIndex((e) => e.ledgerId === partyId && Math.sign(e.amount) !== -ps) : -1;
    if (pIdx < 0) return asDouble();
    const party = rest.splice(pIdx, 1)[0]!;
    const d: VoucherDraft = { ...common, mode: data.mode, partyId };
    if (party.forex?.rate) d.forexRate = party.forex.rate;
    if (party.billAllocations?.length) d.partyBills = party.billAllocations;
    if (party.costAllocations?.length) d.partyCost = party.costAllocations;
    if (data.mode === 'item-invoice') {
      d.itemLedgerId = data.inventoryEntries.find((i) => i.ledgerId)?.ledgerId ?? null;
      // Items posting to different sales/purchase ledgers (e.g. "Sales @5%" + "Sales @12%") keep their own.
      const multiLedger = new Set(data.inventoryEntries.map((i) => i.ledgerId ?? d.itemLedgerId)).size > 1;
      d.items = data.inventoryEntries.map((i) => {
        const { id, stockItemId, godownId, qty, rate, amount, ...extra } = i;
        delete (extra as Partial<InventoryEntry>).inward;
        if (!multiLedger || !extra.ledgerId) delete (extra as Partial<InventoryEntry>).ledgerId;
        return {
          key: id || newId(),
          stockItemId,
          godownId,
          qty,
          rate,
          amount,
          extra: Object.keys(extra).length ? extra : undefined,
        };
      });
      // Remove the aggregated item ledger entry (one per item ledger).
      const byLedger = new Map<string, number>();
      for (const i of data.inventoryEntries) {
        const lid = i.ledgerId ?? d.itemLedgerId;
        if (lid) byLedger.set(lid, round2((byLedger.get(lid) ?? 0) + i.amount));
      }
      for (const [lid, sum] of byLedger) {
        const idx = rest.findIndex(
          (e) => e.ledgerId === lid && Math.abs(round2(e.amount + ps * sum)) < 0.005 && !e.isAutoTax,
        );
        if (idx >= 0) rest.splice(idx, 1);
        else if (sum) return asDouble();
      }
    }
    d.lines = rest.map((e) => {
      const l = lineFrom(e, -ps * e.amount, null);
      if (e.isAutoTax) {
        l.auto = true;
        l.amount = null;
      }
      return l;
    });
    return d;
  }

  return asDouble();
}

/* ------------------------------------------------------------ validation */

export interface ValidationContext {
  allowZeroValued: boolean;
  manualNumber: boolean;
  preventDuplicates: boolean;
  /** Voucher being altered (excluded from duplicate checks). */
  voucherId?: string;
}

/** First problem that blocks saving, or null. */
export function validateDraft(books: Books, draft: VoucherDraft, ctx: ValidationContext): string | null {
  if (draft.date < books.booksFrom)
    return `Date is before the books beginning date (${formatDate(books.booksFrom)})`;
  if (ctx.manualNumber && !draft.number.trim()) return 'Voucher number cannot be empty';
  if (ctx.preventDuplicates && draft.number.trim()) {
    const dup = books.vouchers.find(
      (v) =>
        v.id !== ctx.voucherId &&
        v.data.voucherTypeId === draft.voucherTypeId &&
        v.data.number === draft.number.trim(),
    );
    if (dup) return `Voucher number ${draft.number} already exists`;
  }
  if (draft.isCancelled) return null;
  const lines = draft.lines.filter((l) => l.ledgerId);
  const missing = (id: string | null) => Boolean(id && !books.ledgers.has(id));
  if (missing(draft.partyId) || lines.some((l) => missing(l.ledgerId)) || missing(draft.itemLedgerId)) {
    return 'A ledger used in this voucher no longer exists';
  }

  if (draft.mode === 'single-entry') {
    if (!draft.partyId) return 'Account cannot be empty';
    if (lines.length === 0) return 'Enter at least one ledger in Particulars';
    if (lines.some((l) => l.ledgerId === draft.partyId))
      return 'The Account ledger cannot be used again in Particulars';
    if (!ctx.allowZeroValued) {
      if (lines.some((l) => !l.amount)) return 'Amount cannot be zero';
    }
    // The Forex Gain/Loss line of a settlement carries a loss as a negative amount.
    if (lines.some((l) => (l.amount ?? 0) < 0 && !l.forexGain)) return 'Amount cannot be negative';
    return null;
  }

  if (isDoubleMode(draft.mode)) {
    if (lines.length < 2 && !(ctx.allowZeroValued && lines.length >= 1))
      return 'A voucher needs at least one Debit and one Credit ledger';
    if (!ctx.allowZeroValued && lines.some((l) => !l.amount)) return 'Amount cannot be zero';
    if (lines.some((l) => (l.amount ?? 0) < 0)) return 'Amount cannot be negative';
    const t = doubleTotals(draft);
    if (t.debit !== t.credit) {
      return `Debit (${formatAmount(t.debit)}) and Credit (${formatAmount(t.credit)}) totals do not match — difference ${formatAmount(Math.abs(t.debit - t.credit))}`;
    }
    if (!ctx.allowZeroValued && t.debit === 0) return 'Voucher total cannot be zero';
    return null;
  }

  // Invoices.
  if (!draft.partyId) return 'Party A/c name cannot be empty';
  const items = draft.mode === 'item-invoice' ? draft.items.filter((i) => i.stockItemId) : [];
  if (items.some((i) => !books.stockItems.has(i.stockItemId!)))
    return 'A stock item used in this voucher no longer exists';
  if (items.length && !draft.itemLedgerId)
    return `${draft.base === 'Purchase' || draft.base === 'Debit Note' ? 'Purchase' : 'Sales'} ledger cannot be empty`;
  if (items.length === 0 && lines.length === 0)
    return draft.mode === 'item-invoice' ? 'Enter at least one stock item' : 'Enter at least one ledger';
  if (items.some((i) => (i.qty ?? 0) < 0)) return 'Quantity cannot be negative';
  if (!ctx.allowZeroValued && items.some((i) => !i.qty && !itemAmount(i)))
    return 'Quantity and amount of an item cannot both be zero';
  if (lines.some((l) => l.ledgerId === draft.partyId)) return 'The party ledger cannot be used again below';
  const calc = computeInvoice(books, draft);
  if (!ctx.allowZeroValued && calc.total === 0) return 'Voucher total cannot be zero';
  return null;
}

/* -------------------------------------------------------------- warnings */

/**
 * Non-blocking warnings shown before saving: cash going negative (config.warnNegativeCash)
 * and stock going negative on outward items, both as at the voucher date.
 */
/**
 * (tools) Accounting invoice with GST ledgers: the sales / purchase ledgers on it whose GST rate
 * resolves nowhere (ledger → group → company), so their tax works out to 0. Shown as a warning
 * line under the grid instead of failing silently.
 */
export function missingGstRates(books: Books, draft: VoucherDraft): string[] {
  if (!books.data.features.gst || draft.mode !== 'accounting-invoice') return [];
  if (!draft.lines.some((l) => l.ledgerId && isGstLedger(books, l.ledgerId))) return [];
  const out: string[] = [];
  for (const l of draft.lines) {
    if (!l.ledgerId || !l.amount || isGstLedger(books, l.ledgerId)) continue;
    if (
      !books.ledgerUnder(l.ledgerId, 'Sales Accounts') &&
      !books.ledgerUnder(l.ledgerId, 'Purchase Accounts')
    )
      continue;
    if (ledgerGstRate(books, l.ledgerId) !== undefined) continue;
    const name = books.ledgers.get(l.ledgerId)?.data.name ?? '';
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

export function draftWarnings(books: Books, voucher: Voucher, previous?: TallyRecord<'voucher'>): string[] {
  const out: string[] = [];
  if (voucher.isOptional || voucher.isCancelled) return out;
  // A GSTR-1 / GSTR-3B of this period (or of the old date) is marked filed: ask, do not block. (gst-filing)
  out.push(...filedWarnings(books, voucher, previous?.data));
  const prevPosts = previous && books.postsToAccounts(previous) ? previous.data.ledgerEntries : [];
  if (books.data.config.warnNegativeCash) {
    const byLedger = new Map<string, number>();
    for (const e of voucher.ledgerEntries)
      byLedger.set(e.ledgerId, (byLedger.get(e.ledgerId) ?? 0) + e.amount);
    for (const e of prevPosts) byLedger.set(e.ledgerId, (byLedger.get(e.ledgerId) ?? 0) - e.amount);
    for (const [id, delta] of byLedger) {
      if (delta >= 0 || !books.ledgerUnder(id, 'Cash-in-Hand')) continue;
      const bal = round2(books.ledgerBalance(id, voucher.date) + delta);
      if (bal < 0)
        out.push(`${books.ledgers.get(id)?.data.name ?? 'Cash'} will go negative: ${formatAmount(-bal)} Cr`);
    }
  }
  if (books.data.features.inventory) {
    const outQty = new Map<string, number>();
    for (const e of voucher.inventoryEntries) {
      if (e.inward || !e.stockItemId) continue;
      const k = `${e.stockItemId}|${e.godownId ?? ''}`;
      outQty.set(k, (outQty.get(k) ?? 0) + e.qty);
    }
    if (previous && books.movesStock(previous)) {
      for (const e of previous.data.inventoryEntries) {
        if (e.inward || !e.stockItemId) continue;
        const k = `${e.stockItemId}|${e.godownId ?? ''}`;
        if (outQty.has(k)) outQty.set(k, outQty.get(k)! - e.qty);
      }
    }
    for (const [k, qty] of outQty) {
      if (qty <= 0) continue;
      const [itemId, godown] = k.split('|') as [string, string];
      const item = books.stockItems.get(itemId);
      if (!item) continue;
      const bal = books.stockBalance(itemId, voucher.date, godown || null).qty - qty;
      if (bal < 0) {
        const unit = books.unitSymbol(item.data.unitId);
        out.push(`Negative stock: ${item.data.name} (${roundTo(bal, 4)}${unit ? ` ${unit}` : ''})`);
      }
    }
  }
  return out;
}

/* -------------------------------------------------------------- narration */

/** Latest-entered voucher (by alteredAt / createdAt, then date order) that matches. */
function lastEntered(
  books: Books,
  match: (v: TallyRecord<'voucher'>) => boolean,
): TallyRecord<'voucher'> | undefined {
  let best: TallyRecord<'voucher'> | undefined;
  let bestStamp = '';
  for (const v of books.vouchers) {
    if (!match(v)) continue;
    const stamp = v.data.alteredAt ?? v.data.createdAt ?? '';
    if (!best || stamp >= bestStamp) {
      best = v;
      bestStamp = stamp;
    }
  }
  return best;
}

/** Narration of the voucher of this type entered last (Ctrl+R). */
export function lastNarration(books: Books, voucherTypeId: string, excludeId?: string): string {
  return (
    lastEntered(
      books,
      (v) => v.id !== excludeId && v.data.voucherTypeId === voucherTypeId && Boolean(v.data.narration),
    )?.data.narration ?? ''
  );
}

/** Narration of the voucher entered last that used this party ledger (Alt+R). */
export function lastPartyNarration(books: Books, ledgerId: string, excludeId?: string): string {
  return (
    lastEntered(
      books,
      (v) =>
        v.id !== excludeId &&
        Boolean(v.data.narration) &&
        (v.data.partyLedgerId === ledgerId || v.data.ledgerEntries.some((e) => e.ledgerId === ledgerId)),
    )?.data.narration ?? ''
  );
}

/* ---------------------------------------------------------- numbering */

const NUM_RE = /^(.*?)(\d+)(\D*)$/;

/** "INV/12" + 1 → "INV/13" (keeps zero padding). null when there is no number part. */
export function bumpNumber(num: string, delta: number): string | null {
  const m = NUM_RE.exec(num);
  if (!m) return null;
  const n = parseInt(m[2]!, 10) + delta;
  if (n < 0) return null;
  return `${m[1]}${String(n).padStart(m[2]!.length, '0')}${m[3]}`;
}

function numberPart(num: string): { head: string; n: number; tail: string } | null {
  const m = NUM_RE.exec(num);
  return m ? { head: m[1]!, n: parseInt(m[2]!, 10), tail: m[3]! } : null;
}

/**
 * Insert-before (Alt+I) with automatic numbering: every voucher of the type numbered at or
 * after `targetNumber` moves up by one so the new voucher can take `targetNumber`.
 * Returns the changed records (caller puts them).
 */
export function renumberForInsert(
  books: Books,
  voucherTypeId: string,
  targetNumber: string,
): TallyRecord<'voucher'>[] {
  const t = numberPart(targetNumber);
  if (!t) return [];
  const out: TallyRecord<'voucher'>[] = [];
  for (const v of books.vouchers) {
    if (v.data.voucherTypeId !== voucherTypeId) continue;
    const p = numberPart(v.data.number);
    if (!p || p.head !== t.head || p.tail !== t.tail || p.n < t.n) continue;
    out.push({ ...v, data: { ...v.data, number: bumpNumber(v.data.number, 1)! } });
  }
  return out;
}

/* ---------------------------------------------------------- ledger lists */

export type LedgerRole =
  'cash-bank' | 'party' | 'sales-ledger' | 'purchase-ledger' | 'invoice-line' | 'journal' | 'any';

const CASH_BANK = ['Cash-in-Hand', 'Bank Accounts', 'Bank OD A/c'];
const PARTY_GROUPS = [
  'Sundry Debtors',
  'Sundry Creditors',
  'Cash-in-Hand',
  'Bank Accounts',
  'Bank OD A/c',
  'Branch / Divisions',
];

export function isCashOrBank(books: Books, ledgerId: string | null | undefined): boolean {
  return Boolean(ledgerId) && CASH_BANK.some((g) => books.ledgerUnder(ledgerId, g));
}

export function isBankLedger(books: Books, ledgerId: string | null | undefined): boolean {
  return (
    Boolean(ledgerId) &&
    (books.ledgerUnder(ledgerId, 'Bank Accounts') || books.ledgerUnder(ledgerId, 'Bank OD A/c'))
  );
}

/** Role of the ledger lists in each place of the screen. */
export function lineRole(base: VoucherBase, mode: EntryMode): LedgerRole {
  if (mode === 'single-entry') return base === 'Contra' ? 'cash-bank' : 'any';
  if (isInvoiceMode(mode)) return 'invoice-line';
  if (base === 'Contra') return 'cash-bank';
  if (base === 'Journal' || base === 'Reversing Journal') return 'journal';
  return 'any';
}

export function itemLedgerRole(base: VoucherBase): LedgerRole {
  return base === 'Purchase' || base === 'Debit Note' ? 'purchase-ledger' : 'sales-ledger';
}

/** Ledger ids allowed in a list, sorted by name. */
export function ledgersForRole(books: Books, role: LedgerRole): string[] {
  const under = (id: string, groups: string[]) => groups.some((g) => books.ledgerUnder(id, g));
  const out: string[] = [];
  for (const l of books.ledgers.values()) {
    const id = l.id;
    let ok = true;
    switch (role) {
      case 'cash-bank':
        ok = under(id, CASH_BANK);
        break;
      case 'party':
        ok = under(id, PARTY_GROUPS);
        break;
      case 'sales-ledger':
        ok = under(id, ['Sales Accounts']);
        break;
      case 'purchase-ledger':
        ok = under(id, ['Purchase Accounts']);
        break;
      case 'invoice-line':
        ok = !under(id, PARTY_GROUPS) && l.data.special !== 'profit-loss';
        break;
      case 'journal':
        ok = !under(id, CASH_BANK);
        break;
      case 'any':
        ok = true;
        break;
    }
    if (ok) out.push(id);
  }
  return out.sort((a, b) => books.ledgers.get(a)!.data.name.localeCompare(books.ledgers.get(b)!.data.name));
}

/** Default Sales/Purchase ledger: the voucher type's default, else the only ledger of the group. */
export function defaultItemLedger(books: Books, base: VoucherBase, defaultLedgerId?: string): string | null {
  if (defaultLedgerId && books.ledgers.has(defaultLedgerId)) return defaultLedgerId;
  const ids = ledgersForRole(books, itemLedgerRole(base));
  return ids.length === 1 ? ids[0]! : null;
}

/** Default rate of an item on an invoice: last rate used on this voucher type, else standard price/cost. */
export function defaultRate(books: Books, base: VoucherBase, stockItemId: string): number | null {
  for (let i = books.vouchers.length - 1; i >= 0; i--) {
    const v = books.vouchers[i]!;
    if (books.baseOf(v) !== base) continue;
    const e = v.data.inventoryEntries.find((x) => x.stockItemId === stockItemId && x.rate);
    if (e) return e.rate;
  }
  const item = books.stockItems.get(stockItemId)?.data;
  if (!item) return null;
  const inward = defaultInward(base);
  const r = inward ? item.standardCost || item.openingRate : item.standardPrice;
  return r ? round2(r) : null;
}

/* ------------------------------------------------------- mode switching */

/**
 * Convert a draft to another mode, keeping what can be kept. Item lines are dropped
 * when leaving item invoice (the caller confirms first).
 */
export function convertDraft(books: Books, draft: VoucherDraft, mode: EntryMode): VoucherDraft {
  if (mode === draft.mode) return draft;
  const next: VoucherDraft = { ...draft, mode };
  const realLines = draft.lines.filter((l) => l.ledgerId);
  if (mode === 'single-entry') {
    // From double entry: the cash/bank line on the account side becomes the Account.
    const sides = resolveSides(draft);
    const accSide: Side = accountSign(draft.base) > 0 ? 'Dr' : 'Cr';
    const accIdx = draft.lines.findIndex(
      (l, i) => l.ledgerId && sides[i] === accSide && isCashOrBank(books, l.ledgerId),
    );
    next.partyId = accIdx >= 0 ? draft.lines[accIdx]!.ledgerId : null;
    next.lines = withTrailingLine(
      draft.lines
        .filter((l, i) => l.ledgerId && i !== accIdx && sides[i] !== accSide)
        .map((l) => ({ ...l, side: null })),
    );
    return next;
  }
  if (mode === 'double-entry' || mode === 'as-voucher') {
    const { ledgerEntries } = buildEntries(books, draft);
    next.partyId = null;
    next.itemLedgerId = null;
    next.items = [];
    next.partyBills = undefined;
    next.partyCost = undefined;
    next.partyBank = undefined;
    next.lines = withTrailingLine(doubleLines(ledgerEntries.filter((e) => e.ledgerId)));
    return next;
  }
  // To an invoice mode.
  if (isDoubleMode(draft.mode)) {
    const ps = partySign(draft.base);
    const sides = resolveSides(draft);
    const partyIdx = draft.lines.findIndex(
      (l, i) =>
        l.ledgerId &&
        (sides[i] === 'Dr' ? 1 : -1) === ps &&
        ledgersForRole(books, 'party').includes(l.ledgerId),
    );
    next.partyId = partyIdx >= 0 ? draft.lines[partyIdx]!.ledgerId : null;
    next.lines = withTrailingLine(
      draft.lines.flatMap((l, i) =>
        l.ledgerId && i !== partyIdx
          ? [
              {
                ...l,
                side: null,
                amount: (sides[i] === 'Dr' ? 1 : -1) === ps ? -(l.amount ?? 0) : (l.amount ?? 0),
              },
            ]
          : [],
      ),
    );
    next.items = [];
    next.keptInventory = undefined;
    return next;
  }
  if (mode === 'accounting-invoice') {
    // Item invoice → accounting invoice: the item total moves to the sales/purchase ledger.
    const byLedger = new Map<string, number>();
    for (const it of draft.items) {
      const lid = it.stockItemId ? itemLedgerOf(draft, it) : null;
      if (lid) byLedger.set(lid, round2((byLedger.get(lid) ?? 0) + itemAmount(it)));
    }
    const moved: LineDraft[] = [...byLedger].flatMap(([lid, amount]) =>
      amount ? [{ ...emptyLine(), ledgerId: lid, amount }] : [],
    );
    next.lines = withTrailingLine([...moved, ...realLines]);
    next.items = [];
    next.itemLedgerId = null;
    return next;
  }
  // Accounting invoice → item invoice: a sales/purchase ledger line becomes the item ledger.
  const role = itemLedgerRole(draft.base);
  const allowed = new Set(ledgersForRole(books, role));
  const salesLine = realLines.find((l) => allowed.has(l.ledgerId!));
  next.itemLedgerId = salesLine?.ledgerId ?? draft.itemLedgerId ?? defaultItemLedger(books, draft.base);
  next.lines = withTrailingLine(realLines.filter((l) => l !== salesLine));
  return next;
}
