/**
 * Pure logic of the adv-accounts reports (unit tested in tests/unit/tally-adv-accounts.test.ts):
 *
 *  · budgetVariance   — Budget vs Actuals for a Budget master's group / ledger lines
 *  · billsPending     — Sales / Purchase Bills Pending (notes vs invoices by tracking no.)
 *  · ageingRows       — bill-wise ageing of receivables / payables into day buckets
 *
 * Cost centres and interest live in lib/tally/engine/costing.ts and interest.ts.
 */
import type { Books } from '@/lib/tally/engine/books';
import { pendingBills } from '@/lib/tally/engine/bills';
import { addDays, daysBetween, round2, roundTo } from '@/lib/tally/format';
import type { Budget, ISODate, VoucherBase } from '@/lib/tally/types';

/* ------------------------------------------------------------------ budgets */

export interface BudgetVarianceRow {
  key: string;
  kind: 'group' | 'ledger';
  refId: string;
  name: string;
  type: 'on-closing' | 'on-nett';
  /** Signed +Dr / −Cr. */
  budget: number;
  actual: number;
  /** actual − budget (signed). */
  variance: number;
  /** variance / budget × 100 — positive when actuals went past the budget on its own side; null when no budget. */
  variancePct: number | null;
}

/**
 * Budget Variance for a period. Actuals per line type:
 *   On Closing Balance   → closing balance at the end of the period (statement rules:
 *                          revenue ledgers/groups count only the period)
 *   On Nett Transactions → debit − credit inside the period
 */
export function budgetVariance(
  books: Books,
  budget: Budget,
  from: ISODate,
  to: ISODate,
): BudgetVarianceRow[] {
  const out: BudgetVarianceRow[] = [];
  budget.lines.forEach((line, i) => {
    if (!line.refId) return;
    let name: string;
    let bal: { debit: number; credit: number; closing: number };
    if (line.kind === 'group') {
      const g = books.groups.get(line.refId);
      if (!g) return;
      name = g.data.name;
      bal = books.groupPeriod(line.refId, from, to);
    } else {
      const l = books.ledgers.get(line.refId);
      if (!l) return;
      name = l.data.name;
      bal = books.statementBalance(line.refId, from, to);
    }
    const actual = round2(line.type === 'on-closing' ? bal.closing : bal.debit - bal.credit);
    const b = round2(line.amount || 0);
    const variance = round2(actual - b);
    out.push({
      key: `${line.kind}:${line.refId}:${i}`,
      kind: line.kind,
      refId: line.refId,
      name,
      type: line.type,
      budget: b,
      actual,
      variance,
      variancePct: b ? roundTo((variance / b) * 100, 2) : null,
    });
  });
  return out;
}

/* ------------------------------------------------------------ bills pending */

export type BillsPendingKind = 'sales' | 'purchase';
export type PendingStatus = 'to-bill' | 'to-deliver';

export interface PendingLine {
  key: string;
  status: PendingStatus;
  partyId: string | null;
  trackingNo: string;
  stockItemId: string;
  /** Voucher to open: the note (to bill) or the invoice (to deliver). */
  voucherId: string;
  voucherNo: string;
  date: ISODate;
  /** Quantity on the notes / invoices for this tracking no. and item. */
  noteQty: number;
  billedQty: number;
  /** Quantity still pending (always > 0). */
  pendingQty: number;
  rate: number;
  value: number;
}

export interface PendingParty {
  partyId: string | null;
  name: string;
  lines: PendingLine[];
  value: number;
}

const NOTE_BASE: Record<BillsPendingKind, VoucherBase> = { sales: 'Delivery Note', purchase: 'Receipt Note' };
const INVOICE_BASE: Record<BillsPendingKind, VoucherBase> = { sales: 'Sales', purchase: 'Purchase' };

export function billsPendingTitle(kind: BillsPendingKind): string {
  return kind === 'purchase' ? 'Purchase Bills Pending' : 'Sales Bills Pending';
}

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

interface Slot {
  trackingNo: string;
  stockItemId: string;
  partyId: string | null;
  noteQty: number;
  noteValue: number;
  billedQty: number;
  billedValue: number;
  /** First note / invoice (for date, number and drill-down). */
  note: { id: string; no: string; date: ISODate } | null;
  bill: { id: string; no: string; date: ISODate } | null;
}

/**
 * Bills pending as on `asOf`: Delivery Notes (Receipt Notes) whose goods are not yet
 * invoiced, and Sales (Purchase) invoices whose goods are not yet delivered (received).
 * Notes and invoices are matched by tracking number and stock item: a note line's
 * tracking no. is its `trackingNo` (else the note's number); an invoice line names it
 * in `trackingNo`, or the invoice lists it in "Delivery Note No(s)" (dispatch). Invoice
 * lines with no tracking no. moved their own stock and are never pending.
 * Optional and cancelled vouchers are ignored.
 */
export function billsPending(books: Books, kind: BillsPendingKind, asOf: ISODate): PendingParty[] {
  return books.memo(`bills-pending|${kind}|${asOf}`, () => {
    const noteBase = NOTE_BASE[kind];
    const invBase = INVOICE_BASE[kind];
    const slots = new Map<string, Slot>();
    const slotOf = (tracking: string, itemId: string, partyId: string | null) => {
      const k = `${norm(tracking)}|${itemId}`;
      let s = slots.get(k);
      if (!s) {
        s = {
          trackingNo: tracking.trim(),
          stockItemId: itemId,
          partyId,
          noteQty: 0,
          noteValue: 0,
          billedQty: 0,
          billedValue: 0,
          note: null,
          bill: null,
        };
        slots.set(k, s);
      }
      if (!s.partyId) s.partyId = partyId;
      return s;
    };
    const live = books.vouchers.filter(
      (v) => v.data.date <= asOf && !v.data.isCancelled && !v.data.isOptional,
    );
    // Notes first, so tracking numbers named only in "Delivery Note No(s)" can be resolved.
    const noteKeys = new Set<string>();
    for (const v of live) {
      if (books.baseOf(v) !== noteBase) continue;
      for (const e of v.data.inventoryEntries) {
        if (!e.stockItemId || !e.qty) continue;
        const tracking = e.trackingNo?.trim() || v.data.number;
        const s = slotOf(tracking, e.stockItemId, v.data.partyLedgerId ?? null);
        s.noteQty += e.qty;
        s.noteValue += e.amount;
        if (!s.note) s.note = { id: v.id, no: v.data.number, date: v.data.date };
        noteKeys.add(`${norm(tracking)}|${e.stockItemId}`);
      }
    }
    for (const v of live) {
      if (books.baseOf(v) !== invBase) continue;
      const listed = (v.data.dispatch?.deliveryNoteNos ?? '')
        .split(/[,;]/)
        .map((x) => x.trim())
        .filter(Boolean);
      for (const e of v.data.inventoryEntries) {
        if (!e.stockItemId || !e.qty) continue;
        let tracking = e.trackingNo?.trim() ?? '';
        if (!tracking && kind === 'sales')
          tracking = listed.find((t) => noteKeys.has(`${norm(t)}|${e.stockItemId}`)) ?? '';
        if (!tracking) continue;
        const s = slotOf(tracking, e.stockItemId, v.data.partyLedgerId ?? null);
        s.billedQty += e.qty;
        s.billedValue += e.amount;
        if (!s.bill) s.bill = { id: v.id, no: v.data.number, date: v.data.date };
      }
    }
    const parties = new Map<string, PendingParty>();
    for (const [k, s] of slots) {
      const diff = roundTo(s.noteQty - s.billedQty, 4);
      if (Math.abs(diff) < 1e-6) continue;
      const toBill = diff > 0;
      const ref = toBill ? s.note : s.bill;
      if (!ref) continue;
      const qty = Math.abs(diff);
      const srcQty = toBill ? s.noteQty : s.billedQty;
      const srcValue = toBill ? s.noteValue : s.billedValue;
      const rate = srcQty ? round2(srcValue / srcQty) : 0;
      const line: PendingLine = {
        key: k,
        status: toBill ? 'to-bill' : 'to-deliver',
        partyId: s.partyId,
        trackingNo: s.trackingNo,
        stockItemId: s.stockItemId,
        voucherId: ref.id,
        voucherNo: ref.no,
        date: ref.date,
        noteQty: roundTo(s.noteQty, 4),
        billedQty: roundTo(s.billedQty, 4),
        pendingQty: qty,
        rate,
        value: round2(srcQty ? (srcValue * qty) / srcQty : 0),
      };
      const pk = s.partyId ?? '';
      let p = parties.get(pk);
      if (!p) {
        p = {
          partyId: s.partyId,
          name: s.partyId ? (books.ledgers.get(s.partyId)?.data.name ?? '(deleted party)') : 'Not Applicable',
          lines: [],
          value: 0,
        };
        parties.set(pk, p);
      }
      p.lines.push(line);
      p.value = round2(p.value + line.value);
    }
    const out = [...parties.values()].sort((a, b) => a.name.localeCompare(b.name));
    for (const p of out) {
      p.lines.sort((a, b) =>
        a.date < b.date ? -1 : a.date > b.date ? 1 : a.trackingNo.localeCompare(b.trackingNo),
      );
    }
    return out;
  });
}

/* ------------------------------------------------------------------ ageing */

export type AgeingKind = 'receivables' | 'payables' | 'ledger';
export type AgeingBasis = 'bill-date' | 'due-date';

export interface AgeingConfig {
  basis: AgeingBasis;
  /** Upper bounds (days) of the buckets before the last open-ended one, ascending. Default 30/60/90/180. */
  bounds: number[];
}

export const DEFAULT_AGEING: AgeingConfig = { basis: 'bill-date', bounds: [30, 60, 90, 180] };

/** "0-30 days", "30-60 days" … "> 180 days". */
export function bucketLabels(bounds: readonly number[]): string[] {
  const out: string[] = [];
  let lo = 0;
  for (const b of bounds) {
    out.push(`${lo}-${b} days`);
    lo = b;
  }
  out.push(`> ${lo} days`);
  return out;
}

/** Bucket index for an age in days: age ≤ bounds[0] → 0, ≤ bounds[1] → 1 … else the last. Not-yet-due (negative) → 0. */
export function bucketOf(age: number, bounds: readonly number[]): number {
  for (let i = 0; i < bounds.length; i++) if (age <= bounds[i]!) return i;
  return bounds.length;
}

export interface AgeingBill {
  key: string;
  ledgerId: string;
  name: string;
  date: ISODate;
  dueDate: ISODate;
  /** Age in days on the chosen basis (as on date − bill/due date). */
  age: number;
  bucket: number;
  /** Shown amount: positive on the report's own side (Dr for receivables, Cr for payables). */
  amount: number;
  voucherId: string | null;
}

export interface AgeingParty {
  ledgerId: string;
  name: string;
  bills: AgeingBill[];
  /** Totals per bucket (shown side positive). */
  buckets: number[];
  total: number;
}

/**
 * Bill-wise ageing as on `asOf`. Receivables: every Dr bill of bill-wise ledgers under
 * Sundry Debtors / Sundry Creditors; payables: every Cr bill (shown positive). 'ledger':
 * all bills of one ledger, Cr shown positive when it sits under Sundry Creditors.
 * A bill without a due date falls due on its date plus the ledger's credit period.
 */
export function ageingRows(
  books: Books,
  opts: { kind: AgeingKind; ledgerId?: string | null; asOf: ISODate; config?: AgeingConfig },
): AgeingParty[] {
  const config = opts.config ?? DEFAULT_AGEING;
  const ledgerIds: string[] = [];
  if (opts.kind === 'ledger') {
    if (opts.ledgerId && books.ledgers.has(opts.ledgerId)) ledgerIds.push(opts.ledgerId);
  } else {
    for (const name of ['Sundry Debtors', 'Sundry Creditors']) {
      const g = books.groupByName(name);
      if (g) ledgerIds.push(...books.ledgersUnder(g.id));
    }
  }
  const out: AgeingParty[] = [];
  const nb = config.bounds.length + 1;
  for (const ledgerId of ledgerIds) {
    const l = books.ledgers.get(ledgerId);
    if (!l) continue;
    const creditSide =
      opts.kind === 'payables' || (opts.kind === 'ledger' && books.ledgerUnder(ledgerId, 'Sundry Creditors'));
    const sign = creditSide ? -1 : 1;
    const party: AgeingParty = {
      ledgerId,
      name: l.data.name,
      bills: [],
      buckets: new Array<number>(nb).fill(0),
      total: 0,
    };
    for (const b of pendingBills(books, ledgerId, opts.asOf)) {
      if (opts.kind === 'receivables' && b.amount <= 0) continue;
      if (opts.kind === 'payables' && b.amount >= 0) continue;
      const dueDate =
        b.dueDate ?? (l.data.creditPeriodDays ? addDays(b.date, l.data.creditPeriodDays) : b.date);
      const age = daysBetween(config.basis === 'due-date' ? dueDate : b.date, opts.asOf);
      const bucket = bucketOf(age, config.bounds);
      const amount = round2(b.amount * sign);
      party.bills.push({
        key: `${ledgerId}|${b.name}|${b.date}`,
        ledgerId,
        name: b.name,
        date: b.date,
        dueDate,
        age,
        bucket,
        amount,
        voucherId: b.voucherId,
      });
      party.buckets[bucket] = round2(party.buckets[bucket]! + amount);
      party.total = round2(party.total + amount);
    }
    if (party.bills.length) out.push(party);
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Grand totals per bucket and overall. */
export function ageingTotals(
  parties: readonly AgeingParty[],
  buckets: number,
): { buckets: number[]; total: number } {
  const t = new Array<number>(buckets).fill(0);
  let total = 0;
  for (const p of parties) {
    p.buckets.forEach((v, i) => (t[i] = round2(t[i]! + v)));
    total = round2(total + p.total);
  }
  return { buckets: t, total };
}
