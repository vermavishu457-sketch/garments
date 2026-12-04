/**
 * POS invoicing (pure logic, unit tested in tests/unit/tally-company-tools.test.ts).
 *
 * A Sales voucher type with "Use for POS invoicing" opens the POS invoice screen. The
 * invoice posts like an item invoice whose "party" is the payment ledgers:
 *   Dr  each payment mode's ledger (Gift voucher / Card / UPI / Cheque bank ledgers)
 *   Dr  Cash  — the cash part = total − the other modes (tendered − cash part is returned)
 *   Cr  Sales ledger (items), Cr GST ledgers (CGST / SGST at the item rates: always local)
 * Voucher.pos keeps the payment breakdown, tendered and returned amounts for the
 * receipt and the POS Register.
 */
import type { Books } from '@/lib/tally/engine/books';
import { computeGst, isGstLedger } from '@/lib/tally/engine/gst';
import { round2, roundTo } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import type { InventoryEntry, ISODate, LedgerEntry, PosMode, PosPayment, Voucher } from '@/lib/tally/types';

export const POS_MODES: { mode: PosMode; label: string; ref?: string }[] = [
  { mode: 'gift', label: 'Gift Voucher', ref: 'Voucher No.' },
  { mode: 'card', label: 'Credit/Debit Card', ref: 'Card No.' },
  { mode: 'upi', label: 'UPI', ref: 'Transaction ID' },
  { mode: 'cheque', label: 'Cheque/DD', ref: 'Cheque No.' },
  { mode: 'cash', label: 'Cash' },
];

export function modeLabel(mode: PosMode): string {
  return POS_MODES.find((m) => m.mode === mode)?.label ?? mode;
}

export interface PosLine {
  stockItemId: string;
  godownId: string | null;
  qty: number;
  rate: number;
  discountPct?: number;
  batch?: string;
}

export function lineAmount(l: Pick<PosLine, 'qty' | 'rate' | 'discountPct'>): number {
  const gross = (l.qty || 0) * (l.rate || 0);
  return round2(gross - (gross * (l.discountPct || 0)) / 100);
}

export interface PosTotals {
  subtotal: number;
  taxes: { ledgerId: string; amount: number; rate: number }[];
  total: number;
}

/** Item value, GST per tax ledger (local supply) and the invoice total. */
export function posTotals(
  books: Books,
  lines: readonly PosLine[],
  salesLedgerId: string | null,
  taxLedgerIds: readonly string[],
): PosTotals {
  const taxable = lines
    .filter((l) => l.stockItemId && l.qty)
    .map((l) => ({ stockItemId: l.stockItemId, ledgerId: salesLedgerId, amount: lineAmount(l) }));
  const subtotal = round2(taxable.reduce((s, l) => s + l.amount, 0));
  const gst = computeGst(books, taxable, [...taxLedgerIds], books.data.state || null);
  const taxes = taxLedgerIds
    .map((id) => ({ ledgerId: id, amount: gst.get(id)?.amount ?? 0, rate: gst.get(id)?.rate ?? 0 }))
    .filter((t) => t.amount !== 0);
  const total = round2(subtotal + taxes.reduce((s, t) => s + t.amount, 0));
  return { subtotal, taxes, total };
}

/** Cash part of the bill: whatever the other modes do not cover (never negative). */
export function posCashPart(total: number, payments: readonly PosPayment[]): number {
  const other = payments.filter((p) => p.mode !== 'cash').reduce((s, p) => s + (p.amount || 0), 0);
  return round2(Math.max(0, total - other));
}

/** Amount paid by modes other than cash. */
export function posOtherTotal(payments: readonly PosPayment[]): number {
  return round2(payments.filter((p) => p.mode !== 'cash').reduce((s, p) => s + (p.amount || 0), 0));
}

/** Why the payments cannot be accepted (null → fine). */
export function posPaymentProblem(
  total: number,
  payments: readonly PosPayment[],
  tendered: number | null,
): string | null {
  const other = posOtherTotal(payments);
  if (other > total + 0.001) return 'The payments are more than the bill amount.';
  for (const p of payments)
    if (p.mode !== 'cash' && p.amount > 0 && !p.ledgerId)
      return `Select the ledger for ${modeLabel(p.mode)}.`;
  const cash = posCashPart(total, payments);
  if (cash > 0) {
    if (!payments.find((p) => p.mode === 'cash')?.ledgerId) return 'Select the Cash ledger.';
    if (tendered !== null && tendered > 0 && tendered + 0.001 < cash)
      return 'Cash tendered is less than the cash amount due.';
  }
  return null;
}

export interface PosInput {
  voucherTypeId: string;
  number: string;
  date: ISODate;
  lines: readonly PosLine[];
  salesLedgerId: string;
  taxLedgerIds: readonly string[];
  payments: readonly PosPayment[];
  tendered?: number | null;
  customer?: string;
  narration?: string;
}

/** The Sales voucher of a POS invoice (balanced: Σ ledger entries = 0). */
export function buildPosVoucher(books: Books, input: PosInput): Voucher {
  const lines = input.lines.filter((l) => l.stockItemId && l.qty);
  const t = posTotals(books, lines, input.salesLedgerId, input.taxLedgerIds);
  const cash = posCashPart(t.total, input.payments);
  const payments: PosPayment[] = [];
  for (const p of input.payments) {
    if (p.mode === 'cash') {
      if (cash > 0) payments.push({ mode: 'cash', ledgerId: p.ledgerId, amount: cash });
    } else if (p.amount > 0) {
      payments.push({
        mode: p.mode,
        ledgerId: p.ledgerId,
        amount: round2(p.amount),
        ...(p.reference?.trim() ? { reference: p.reference.trim() } : {}),
      });
    }
  }
  // One Dr line per ledger (two modes may post to the same bank).
  const dr = new Map<string, number>();
  for (const p of payments) dr.set(p.ledgerId, round2((dr.get(p.ledgerId) ?? 0) + p.amount));
  const ledgerEntries: LedgerEntry[] = [
    ...[...dr].map(([ledgerId, amount]) => ({ id: newId(), ledgerId, amount })),
    { id: newId(), ledgerId: input.salesLedgerId, amount: round2(-t.subtotal) },
    ...t.taxes.map((x) => ({
      id: newId(),
      ledgerId: x.ledgerId,
      amount: round2(-x.amount),
      isAutoTax: true,
      rate: x.rate,
    })),
  ];
  const inventoryEntries: InventoryEntry[] = lines.map((l) => {
    const item = books.stockItems.get(l.stockItemId);
    return {
      id: newId(),
      stockItemId: l.stockItemId,
      godownId: l.godownId,
      ...(l.batch ? { batch: l.batch } : {}),
      qty: roundTo(l.qty, 4),
      rate: round2(l.rate),
      perUnitId: item?.data.unitId ?? null,
      ...(l.discountPct ? { discountPct: l.discountPct } : {}),
      amount: lineAmount(l),
      inward: false,
      ledgerId: input.salesLedgerId,
    };
  });
  const tendered = input.tendered && input.tendered > 0 ? round2(input.tendered) : cash;
  const partyLedgerId = (cash > 0 ? payments.find((p) => p.mode === 'cash') : payments[0])?.ledgerId ?? null;
  const state = books.data.state || undefined;
  return {
    voucherTypeId: input.voucherTypeId,
    number: input.number,
    date: input.date,
    mode: 'item-invoice',
    partyLedgerId,
    party: {
      name: input.customer?.trim() || 'Cash',
      state,
      country: books.data.country || 'India',
      gstRegistrationType: 'consumer',
      placeOfSupply: state,
    },
    ...(input.narration?.trim() ? { narration: input.narration.trim() } : {}),
    ledgerEntries,
    inventoryEntries,
    pos: {
      payments,
      tendered,
      returned: round2(Math.max(0, tendered - cash)),
      ...(input.customer?.trim() ? { customer: input.customer.trim() } : {}),
    },
  };
}

/* ------------------------------------------------------------- defaults */

/** Sales ledger for a POS type: its default ledger, else the last one used on a Sales item line, else the first under Sales Accounts. */
export function defaultSalesLedger(books: Books, voucherTypeId: string): string | null {
  const vt = books.voucherTypes.get(voucherTypeId);
  if (vt?.data.defaultLedgerId && books.ledgers.has(vt.data.defaultLedgerId)) return vt.data.defaultLedgerId;
  for (let i = books.vouchers.length - 1; i >= 0 && i >= books.vouchers.length - 500; i--) {
    const v = books.vouchers[i]!;
    if (books.baseOf(v) !== 'Sales') continue;
    const id = v.data.inventoryEntries.find((e) => e.ledgerId)?.ledgerId;
    if (id && books.ledgers.has(id)) return id;
  }
  return ledgersUnderName(books, 'Sales Accounts')[0] ?? null;
}

export function ledgersUnderName(books: Books, group: string): string[] {
  const g = books.groupByName(group);
  if (!g) return [];
  return books
    .ledgersUnder(g.id)
    .slice()
    .sort((a, b) => books.ledgers.get(a)!.data.name.localeCompare(books.ledgers.get(b)!.data.name));
}

/** GST ledgers for a local (POS) sale: those on the last Sales invoice, else the Output CGST / SGST ledgers. */
export function defaultTaxLedgers(books: Books): string[] {
  if (!books.data.features.gst) return [];
  for (let i = books.vouchers.length - 1; i >= 0 && i >= books.vouchers.length - 500; i--) {
    const v = books.vouchers[i]!;
    if (books.baseOf(v) !== 'Sales') continue;
    const ids = v.data.ledgerEntries
      .filter((e) => {
        const head = isGstLedger(books, e.ledgerId);
        return head === 'CGST' || head === 'SGST';
      })
      .map((e) => e.ledgerId);
    if (ids.length) return [...new Set(ids)];
  }
  const all = [...books.ledgers.values()].filter((l) => {
    const head = isGstLedger(books, l.id);
    return head === 'CGST' || head === 'SGST';
  });
  const output = all.filter((l) => /output/i.test(l.data.name));
  return (output.length ? output : all.filter((l) => !/input/i.test(l.data.name))).map((l) => l.id);
}

/** Default ledger of a payment mode: the Cash ledger, the first bank, or a "Gift …" ledger. */
export function defaultModeLedger(books: Books, mode: PosMode): string | null {
  if (mode === 'cash') {
    for (const l of books.ledgers.values()) if (l.data.special === 'cash') return l.id;
    return ledgersUnderName(books, 'Cash-in-Hand')[0] ?? null;
  }
  if (mode === 'gift') {
    for (const id of books.ledgerIdsByName()) if (/gift/i.test(books.ledgers.get(id)!.data.name)) return id;
    return null;
  }
  return ledgersUnderName(books, 'Bank Accounts')[0] ?? null;
}

/* ------------------------------------------------------------- register */

export interface PosRegisterRow {
  voucherId: string;
  date: ISODate;
  number: string;
  customer: string;
  cash: number;
  card: number;
  /** UPI + Cheque/DD. */
  upi: number;
  gift: number;
  total: number;
}

export function isPosVoucher(books: Books, v: { data: Voucher }): boolean {
  return Boolean(v.data.pos) || Boolean(books.voucherTypes.get(v.data.voucherTypeId)?.data.usePos);
}

/** POS Register: POS invoices of the period with the amount received by each mode. */
export function posRegister(
  books: Books,
  from: ISODate,
  to: ISODate,
): { rows: PosRegisterRow[]; totals: Omit<PosRegisterRow, 'voucherId' | 'date' | 'number' | 'customer'> } {
  return books.memo(`pos|reg|${from}|${to}`, () => {
    const rows: PosRegisterRow[] = [];
    const totals = { cash: 0, card: 0, upi: 0, gift: 0, total: 0 };
    for (const v of books.vouchersIn(from, to, ['Sales'])) {
      if (!isPosVoucher(books, v) || v.data.isCancelled) continue;
      const row: PosRegisterRow = {
        voucherId: v.id,
        date: v.data.date,
        number: v.data.number,
        customer: v.data.pos?.customer || v.data.party?.name || books.particularsOf(v),
        cash: 0,
        card: 0,
        upi: 0,
        gift: 0,
        total: 0,
      };
      if (v.data.pos) {
        for (const p of v.data.pos.payments) {
          const k = p.mode === 'cheque' ? 'upi' : p.mode;
          row[k] = round2(row[k] + p.amount);
        }
      } else {
        // A POS-type voucher entered without the POS screen: its debit side counts as cash.
        row.cash = round2(v.data.ledgerEntries.filter((e) => e.amount > 0).reduce((s, e) => s + e.amount, 0));
      }
      row.total = round2(row.cash + row.card + row.upi + row.gift);
      rows.push(row);
      totals.cash += row.cash;
      totals.card += row.card;
      totals.upi += row.upi;
      totals.gift += row.gift;
      totals.total += row.total;
    }
    return {
      rows,
      totals: {
        cash: round2(totals.cash),
        card: round2(totals.card),
        upi: round2(totals.upi),
        gift: round2(totals.gift),
        total: round2(totals.total),
      },
    };
  });
}
