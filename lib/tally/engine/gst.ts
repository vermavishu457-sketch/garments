/**
 * GST on invoices (Sales / Purchase / Credit Note / Debit Note).
 *
 * Rate of an item: stock item → its stock group (walking up) → the sales/purchase
 * ledger → 0. Intra-state supply (company state == place of supply) splits the
 * rate into CGST + SGST; inter-state uses IGST.
 *
 * A tax ledger (Duties & Taxes, type GST) with `taxRate` 0 computes on every item
 * at the item's own rate; with a rate set (e.g. CGST 9) it only picks items whose
 * rate matches (9 → 18% items for CGST/SGST, 18 → 18% items for IGST).
 */
import { GST_STATE_CODES } from '../defaults';
import { round2 } from '../format';
import type { GstDutyHead, InventoryEntry, LedgerEntry } from '../types';
import type { Books } from './books';

export interface TaxableLine {
  stockItemId?: string | null;
  ledgerId?: string | null;
  amount: number;
}

export function stateFromGstin(gstin: string | undefined | null): string | undefined {
  if (!gstin || gstin.length < 2) return undefined;
  return GST_STATE_CODES[gstin.slice(0, 2)];
}

/** GST rate (%) that applies to a line. */
export function gstRateOf(books: Books, line: TaxableLine): number {
  if (line.stockItemId) {
    const item = books.stockItems.get(line.stockItemId);
    if (item?.data.gstApplicable && item.data.gstRate !== undefined && item.data.gstRate !== null)
      return item.data.gstRate;
    let gid = item?.data.groupId ?? null;
    const seen = new Set<string>();
    while (gid && !seen.has(gid)) {
      seen.add(gid);
      const g = books.stockGroups.get(gid);
      if (g?.data.gstApplicable && g.data.gstRate !== undefined) return g.data.gstRate;
      gid = g?.data.parentId ?? null;
    }
  }
  if (line.ledgerId) {
    const rate = ledgerGstRate(books, line.ledgerId);
    if (rate !== undefined) return rate;
  }
  return 0;
}

/**
 * GST rate of a sales / purchase (or other revenue) ledger like TallyPrime resolves it:
 * the ledger's own GST details, else its account group's (walking up), else the company's
 * GST rate details. undefined = no rate anywhere (the tax on that line works out to 0).
 */
export function ledgerGstRate(books: Books, ledgerId: string): number | undefined {
  const l = books.ledgers.get(ledgerId);
  if (!l) return undefined;
  if (l.data.gstRate !== undefined && l.data.gstRate !== null) return l.data.gstRate;
  let gid = l.data.groupId ?? null;
  const seen = new Set<string>();
  while (gid && !seen.has(gid)) {
    seen.add(gid);
    const g = books.groups.get(gid);
    if (g?.data.gstRate !== undefined && g.data.gstRate !== null) return g.data.gstRate;
    gid = g?.data.parentId ?? null;
  }
  const c = books.data.gstRate;
  return c !== undefined && c !== null ? c : undefined;
}

export function hsnOf(books: Books, line: TaxableLine): string {
  if (line.stockItemId) {
    const item = books.stockItems.get(line.stockItemId);
    if (item?.data.hsn) return item.data.hsn;
    let gid = item?.data.groupId ?? null;
    while (gid) {
      const g = books.stockGroups.get(gid);
      if (g?.data.hsn) return g.data.hsn;
      gid = g?.data.parentId ?? null;
    }
  }
  if (line.ledgerId) return books.ledgers.get(line.ledgerId)?.data.hsn ?? '';
  return '';
}

/** Is the supply inside the company's own state? */
export function isIntraState(books: Books, placeOfSupply: string | undefined | null): boolean {
  const companyState = books.data.state || stateFromGstin(books.data.gstin) || '';
  if (!placeOfSupply) return true; // unknown → treat as local (Tally default)
  return companyState.toLowerCase() === placeOfSupply.toLowerCase();
}

export function isGstLedger(books: Books, ledgerId: string): GstDutyHead | null {
  const l = books.ledgers.get(ledgerId);
  if (!l || l.data.taxType !== 'gst' || !l.data.gstDutyHead) return null;
  return l.data.gstDutyHead;
}

/**
 * Tax amount for each GST ledger used in an invoice.
 * `taxLedgerIds` — the Duties & Taxes ledgers the user selected below the items.
 */
export function computeGst(
  books: Books,
  lines: TaxableLine[],
  taxLedgerIds: string[],
  placeOfSupply: string | undefined | null,
): Map<string, { amount: number; rate: number }> {
  const intra = isIntraState(books, placeOfSupply);
  const out = new Map<string, { amount: number; rate: number }>();
  // Rates covered by a rate-specific ledger of each head: a generic (rate 0) ledger of the
  // same head leaves those lines alone, so tax is never charged twice.
  const covered = new Map<GstDutyHead, number[]>();
  for (const id of taxLedgerIds) {
    const head = isGstLedger(books, id);
    const r = books.ledgers.get(id)?.data.taxRate ?? 0;
    if (head && r) covered.set(head, [...(covered.get(head) ?? []), r]);
  }
  for (const id of taxLedgerIds) {
    const head = isGstLedger(books, id);
    if (!head) continue;
    const ledgerRate = books.ledgers.get(id)?.data.taxRate ?? 0;
    const skipRates = ledgerRate ? undefined : covered.get(head);
    let amount = 0;
    let shownRate = ledgerRate;
    for (const line of lines) {
      const rate = gstRateOf(books, line);
      if (!rate) continue;
      let applicable = 0;
      if (head === 'IGST') applicable = intra ? 0 : rate;
      else if (head === 'CGST' || head === 'SGST') applicable = intra ? rate / 2 : 0;
      else continue; // Cess needs its own rate on the ledger
      if (!applicable) continue;
      if (ledgerRate && Math.abs(ledgerRate - applicable) > 1e-9) continue;
      if (skipRates?.some((r) => Math.abs(r - applicable) < 1e-9)) continue;
      amount += (line.amount * applicable) / 100;
      if (!ledgerRate) shownRate = applicable;
    }
    if (head === 'Cess' && ledgerRate) {
      amount = lines.reduce((s, l) => s + (l.amount * ledgerRate) / 100, 0);
    }
    out.set(id, { amount: round2(amount), rate: shownRate });
  }
  return out;
}

/** Rate-wise / HSN-wise summary of an invoice for printing and GST returns. */
export function taxSummary(
  books: Books,
  inventory: InventoryEntry[],
  ledgerEntries: LedgerEntry[],
  placeOfSupply: string | undefined | null,
) {
  const intra = isIntraState(books, placeOfSupply);
  const rows = new Map<
    string,
    { hsn: string; rate: number; taxable: number; cgst: number; sgst: number; igst: number }
  >();
  const add = (line: TaxableLine) => {
    const rate = gstRateOf(books, line);
    const hsn = hsnOf(books, line);
    const k = `${hsn}|${rate}`;
    const r = rows.get(k) ?? { hsn, rate, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    r.taxable += line.amount;
    const tax = (line.amount * rate) / 100;
    if (intra) {
      r.cgst += tax / 2;
      r.sgst += tax / 2;
    } else r.igst += tax;
    rows.set(k, r);
  };
  for (const e of inventory) add({ stockItemId: e.stockItemId, ledgerId: e.ledgerId, amount: e.amount });
  for (const e of ledgerEntries) {
    const l = books.ledgers.get(e.ledgerId);
    if (!l || isGstLedger(books, e.ledgerId)) continue;
    // Accounting-invoice lines posted to sales/purchase/income/expense ledgers are taxable too.
    if (ledgerGstRate(books, e.ledgerId) !== undefined && books.isRevenueGroup(l.data.groupId)) {
      add({ ledgerId: e.ledgerId, amount: Math.abs(e.amount) });
    }
  }
  return [...rows.values()].map((r) => ({
    ...r,
    taxable: round2(r.taxable),
    cgst: round2(r.cgst),
    sgst: round2(r.sgst),
    igst: round2(r.igst),
  }));
}
