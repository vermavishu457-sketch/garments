/**
 * GST returns — pure computations over `Books` (no React):
 *
 *   gstDocs        every Sales / Purchase / Credit Note / Debit Note of a period, classified
 *                  (outward / inward, registered / unregistered, intra / inter-state, export)
 *                  with rate-wise / HSN-wise lines and IGST / CGST / SGST / Cess
 *   gstr1          GSTR-1 summary: B2B, B2C (Large), B2C (Small), Exports, Credit/Debit Notes
 *                  (registered / unregistered), Nil-rated / exempt / non-GST, HSN summary,
 *                  Document summary, plus "included / not relevant / uncertain" counts
 *   gstr3b         GSTR-3B: 3.1 (a)–(e), 3.2, 4 (Eligible ITC), 5 (exempt inward), 6.1 payment
 *   hsnSummary     HSN/SAC-wise summary (outward or inward)
 *   documentSummary Sr. no. from / to, total, cancelled per voucher type
 *
 * Amounts: taxes are taken from the GST duty ledgers actually posted in each
 * voucher (what was charged); the rate-wise / HSN split comes from the item or
 * ledger GST rate (Books → engine/gst.ts) and is scaled to those actual amounts.
 * Credit notes on the outward side reduce GSTR-1 / 3.1 values; debit / credit
 * notes on the inward side reduce ITC.
 */
import { round2, roundTo } from '../format';
import type {
  GstDutyHead,
  GstRegistrationType,
  ISODate,
  TallyRecord,
  Taxability,
  VoucherBase,
} from '../types';
import type { Books } from './books';
import { gstRateOf, hsnOf, isGstLedger, isIntraState, stateFromGstin } from './gst';

/* ----------------------------------------------------------------- types -- */

export type GstDirection = 'outward' | 'inward';

export interface GstLine {
  hsn: string;
  description: string;
  /** GST Unit Quantity Code ("PCS-PIECES"); "NA" for services / ledger lines. */
  uqc: string;
  qty: number;
  rate: number;
  taxability: Taxability;
  taxable: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  stockItemId: string | null;
  ledgerId: string | null;
}

export interface GstDoc {
  voucherId: string;
  date: ISODate;
  number: string;
  voucherType: string;
  base: VoucherBase;
  direction: GstDirection;
  note: 'credit' | 'debit' | null;
  partyId: string | null;
  partyName: string;
  gstin: string;
  regType: GstRegistrationType;
  registered: boolean;
  placeOfSupply: string;
  intra: boolean;
  isExport: boolean;
  isSez: boolean;
  lines: GstLine[];
  /** Taxable value of the lines that carry GST (rate > 0). */
  taxable: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  tax: number;
  nilRated: number;
  exempt: number;
  nonGst: number;
  invoiceValue: number;
  /** Problems that make the voucher "uncertain" for the return. */
  issues: string[];
}

export interface GstTotals {
  count: number;
  taxable: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  tax: number;
  invoiceValue: number;
}

/** A document as it counts in a section: `sign` −1 for credit notes on the outward side. */
export interface SectionDoc {
  doc: GstDoc;
  sign: 1 | -1;
  taxable: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  tax: number;
  invoiceValue: number;
}

export type Gstr1SectionId = 'b2b' | 'b2cl' | 'b2cs' | 'exp' | 'cdnr' | 'cdnur' | 'nil' | 'hsn' | 'docs';

export interface Gstr1Section {
  id: Gstr1SectionId;
  label: string;
  totals: GstTotals;
  docs: SectionDoc[];
}

export interface NilCell {
  nilRated: number;
  exempt: number;
  nonGst: number;
}

export interface NilMatrix {
  interRegistered: NilCell;
  intraRegistered: NilCell;
  interUnregistered: NilCell;
  intraUnregistered: NilCell;
}

export interface HsnRow {
  key: string;
  hsn: string;
  description: string;
  uqc: string;
  rate: number;
  qty: number;
  taxable: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  tax: number;
  totalValue: number;
  voucherIds: string[];
}

export interface DocSummaryRow {
  nature: string;
  voucherType: string;
  from: string;
  to: string;
  total: number;
  cancelled: number;
  netIssued: number;
}

export interface Gstr1 {
  stats: { total: number; included: number; notRelevant: number; uncertain: number };
  sections: Gstr1Section[];
  /** Total of the liability sections (B2B … CDNUR). */
  total: GstTotals;
  nil: NilMatrix;
  hsn: HsnRow[];
  docSummary: DocSummaryRow[];
  uncertain: GstDoc[];
  notRelevantIds: string[];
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

/* ---------------------------------------------------------- classification */

export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** B2C (Large) threshold: invoice value above ₹1,00,000 from 1-Aug-2024 (₹2,50,000 before). */
export function b2clLimit(date: ISODate): number {
  return date >= '2024-08-01' ? 100000 : 250000;
}

const GST_BASES: ReadonlySet<VoucherBase> = new Set<VoucherBase>([
  'Sales',
  'Purchase',
  'Credit Note',
  'Debit Note',
]);

function directionOf(books: Books, v: TallyRecord<'voucher'>, base: VoucherBase): GstDirection {
  if (base === 'Sales') return 'outward';
  if (base === 'Purchase') return 'inward';
  let sales = false;
  let purchase = false;
  const check = (ledgerId: string | null | undefined) => {
    if (!ledgerId) return;
    if (books.ledgerUnder(ledgerId, 'Sales Accounts')) sales = true;
    else if (books.ledgerUnder(ledgerId, 'Purchase Accounts')) purchase = true;
  };
  for (const e of v.data.ledgerEntries) check(e.ledgerId);
  for (const e of v.data.inventoryEntries) check(e.ledgerId);
  if (sales && !purchase) return 'outward';
  if (purchase && !sales) return 'inward';
  return base === 'Credit Note' ? 'outward' : 'inward';
}

function headKey(head: GstDutyHead): 'igst' | 'cgst' | 'sgst' | 'cess' {
  return head === 'IGST' ? 'igst' : head === 'CGST' ? 'cgst' : head === 'SGST' ? 'sgst' : 'cess';
}

function uqcOf(books: Books, stockItemId: string | null): string {
  if (!stockItemId) return 'NA';
  const item = books.stockItems.get(stockItemId);
  if (item?.data.typeOfSupply === 'services') return 'NA';
  const unit = item?.data.unitId ? books.units.get(item.data.unitId) : undefined;
  return unit?.data.uqc || (unit ? unit.data.symbol.toUpperCase() : 'OTH-OTHERS');
}

function taxabilityOf(
  books: Books,
  stockItemId: string | null,
  ledgerId: string | null,
  rate: number,
): Taxability {
  const item = stockItemId ? books.stockItems.get(stockItemId)?.data : undefined;
  const ledger = ledgerId ? books.ledgers.get(ledgerId)?.data : undefined;
  const explicit = item?.taxability ?? (item ? undefined : ledger?.taxability);
  if (explicit && explicit !== 'taxable') return explicit;
  if (rate > 0) return 'taxable';
  if (item && !item.gstApplicable) return 'non-gst';
  if (!item && ledger?.gstApplicable === false) return 'non-gst';
  return 'nil-rated';
}

interface RawLine {
  stockItemId: string | null;
  ledgerId: string | null;
  amount: number;
  qty: number;
  /** Ledger line without its own GST classification ("appropriate to" the invoice's main rate). */
  follows: boolean;
}

/** Classify one voucher; null when it is not a GST document. */
export function gstDocOf(books: Books, v: TallyRecord<'voucher'>): GstDoc | null {
  const base = books.baseOf(v);
  if (!GST_BASES.has(base)) return null;
  const direction = directionOf(books, v, base);
  const note: GstDoc['note'] = base === 'Credit Note' ? 'credit' : base === 'Debit Note' ? 'debit' : null;
  // Sign that turns the natural posting of taxable / tax ledgers into a positive value.
  const sign = direction === 'outward' ? (note === 'credit' ? 1 : -1) : base === 'Purchase' ? 1 : -1;

  const partyId =
    v.data.partyLedgerId && books.ledgers.has(v.data.partyLedgerId) ? v.data.partyLedgerId : null;
  const party = partyId ? books.ledgers.get(partyId)!.data : undefined;
  const gstin = (v.data.party?.gstin || party?.gstin || '').trim().toUpperCase();
  const regType: GstRegistrationType =
    v.data.party?.gstRegistrationType ?? party?.gstRegistrationType ?? (gstin ? 'regular' : 'unregistered');
  const registered =
    gstin.length === 15 && regType !== 'unregistered' && regType !== 'consumer' && regType !== 'overseas';
  const country = (party?.country || 'India').toLowerCase();
  const isExport = regType === 'overseas' || (country !== 'india' && country !== '');
  const isSez = regType === 'sez';
  const placeOfSupply =
    v.data.party?.placeOfSupply ||
    v.data.party?.state ||
    party?.state ||
    stateFromGstin(gstin) ||
    books.data.state ||
    stateFromGstin(books.data.gstin) ||
    '';
  const intra = !isExport && !isSez && isIntraState(books, placeOfSupply);

  // ---- taxable lines
  const raw: RawLine[] = [];
  const invLedgers = new Set<string>();
  let unlinked = false;
  for (const e of v.data.inventoryEntries) {
    if (!e.stockItemId) continue;
    raw.push({
      stockItemId: e.stockItemId,
      ledgerId: e.ledgerId ?? null,
      amount: e.amount || 0,
      qty: e.billedQty ?? e.qty ?? 0,
      follows: false,
    });
    if (e.ledgerId) invLedgers.add(e.ledgerId);
    else unlinked = true;
  }
  const actual = { igst: 0, cgst: 0, sgst: 0, cess: 0 };
  let hasTaxLedger = false;
  let partyAmount = 0;
  for (const e of v.data.ledgerEntries) {
    const l = books.ledgers.get(e.ledgerId);
    if (!l) continue;
    if (e.ledgerId === partyId) partyAmount += e.amount;
    const head = isGstLedger(books, e.ledgerId);
    if (head) {
      hasTaxLedger = true;
      actual[headKey(head)] += sign * e.amount;
      continue;
    }
    if (l.data.ledgerKind === 'round-off') continue;
    if (!books.isRevenueGroup(l.data.groupId)) continue;
    if (invLedgers.has(e.ledgerId)) continue;
    if (
      unlinked &&
      (books.isUnder(l.data.groupId, 'Sales Accounts') || books.isUnder(l.data.groupId, 'Purchase Accounts'))
    )
      continue;
    const ownRate = l.data.gstRate !== undefined && l.data.gstRate !== null;
    raw.push({
      stockItemId: null,
      ledgerId: e.ledgerId,
      amount: sign * e.amount,
      qty: 0,
      follows: !ownRate && !l.data.taxability && raw.some((r) => r.stockItemId),
    });
  }

  // Main rate of the invoice (largest taxable line) for "follows" lines.
  let mainRate = 0;
  let mainAmount = -Infinity;
  for (const r of raw) {
    if (r.follows) continue;
    const rate = gstRateOf(books, { stockItemId: r.stockItemId, ledgerId: r.ledgerId, amount: r.amount });
    if (rate > 0 && r.amount > mainAmount) {
      mainAmount = r.amount;
      mainRate = rate;
    }
  }

  const lines: GstLine[] = raw.map((r) => {
    const rate = r.follows
      ? mainRate
      : gstRateOf(books, { stockItemId: r.stockItemId, ledgerId: r.ledgerId, amount: r.amount });
    const taxability = r.follows
      ? mainRate > 0
        ? 'taxable'
        : 'nil-rated'
      : taxabilityOf(books, r.stockItemId, r.ledgerId, rate);
    const effRate = taxability === 'taxable' ? rate : 0;
    const tax = (r.amount * effRate) / 100;
    const item = r.stockItemId ? books.stockItems.get(r.stockItemId)?.data : undefined;
    const ledger = r.ledgerId ? books.ledgers.get(r.ledgerId)?.data : undefined;
    return {
      hsn: hsnOf(books, { stockItemId: r.stockItemId, ledgerId: r.ledgerId, amount: r.amount }),
      description: item ? item.description || item.name : (ledger?.name ?? ''),
      uqc: uqcOf(books, r.stockItemId),
      qty: r.qty,
      rate: effRate,
      taxability,
      taxable: r.amount,
      igst: intra ? 0 : tax,
      cgst: intra ? tax / 2 : 0,
      sgst: intra ? tax / 2 : 0,
      cess: 0,
      stockItemId: r.stockItemId,
      ledgerId: r.ledgerId,
    };
  });

  // Scale the computed split to the tax actually charged.
  const computed = { igst: 0, cgst: 0, sgst: 0, cess: 0 };
  for (const l of lines) {
    computed.igst += l.igst;
    computed.cgst += l.cgst;
    computed.sgst += l.sgst;
  }
  if (hasTaxLedger) {
    const taxableBase = lines.filter((l) => l.taxability === 'taxable');
    const shareBase = taxableBase.length ? taxableBase : lines;
    const shareTotal = shareBase.reduce((s, l) => s + Math.abs(l.taxable), 0);
    for (const h of ['igst', 'cgst', 'sgst', 'cess'] as const) {
      const a = actual[h];
      const c = computed[h];
      if (Math.abs(c) > 1e-9) {
        const f = a / c;
        for (const l of lines) l[h] *= f;
      } else if (Math.abs(a) > 1e-9 && shareTotal > 0) {
        for (const l of shareBase) l[h] = (a * Math.abs(l.taxable)) / shareTotal;
      }
    }
  }
  for (const l of lines) {
    l.taxable = round2(l.taxable);
    l.igst = round2(l.igst);
    l.cgst = round2(l.cgst);
    l.sgst = round2(l.sgst);
    l.cess = round2(l.cess);
    l.qty = roundTo(l.qty, 4);
  }

  const taxes = hasTaxLedger
    ? {
        igst: round2(actual.igst),
        cgst: round2(actual.cgst),
        sgst: round2(actual.sgst),
        cess: round2(actual.cess),
      }
    : {
        igst: round2(lines.reduce((s, l) => s + l.igst, 0)),
        cgst: round2(lines.reduce((s, l) => s + l.cgst, 0)),
        sgst: round2(lines.reduce((s, l) => s + l.sgst, 0)),
        cess: 0,
      };
  // Put the rounding residue on the largest line so HSN / rate splits add up to the invoice.
  if (hasTaxLedger && lines.length) {
    for (const h of ['igst', 'cgst', 'sgst', 'cess'] as const) {
      const diff = round2(taxes[h] - lines.reduce((s, l) => s + l[h], 0));
      if (!diff) continue;
      let big = lines[0]!;
      for (const l of lines)
        if (
          Math.abs(l[h]) > Math.abs(big[h]) ||
          (big[h] === 0 && Math.abs(l.taxable) > Math.abs(big.taxable))
        )
          big = l;
      big[h] = round2(big[h] + diff);
    }
  }
  const sumBy = (t: Taxability) =>
    round2(lines.filter((l) => l.taxability === t).reduce((s, l) => s + l.taxable, 0));
  const taxable = sumBy('taxable');
  const nilRated = sumBy('nil-rated');
  const exempt = sumBy('exempt');
  const nonGst = sumBy('non-gst');
  const tax = round2(taxes.igst + taxes.cgst + taxes.sgst + taxes.cess);
  const invoiceValue = partyAmount
    ? round2(Math.abs(partyAmount))
    : round2(taxable + nilRated + exempt + nonGst + tax);

  // ---- issues (only when GST is enabled for the company)
  const issues: string[] = [];
  if (books.data.features.gst) {
    if (gstin && !GSTIN_PATTERN.test(gstin)) issues.push('Invalid GSTIN/UIN of the party');
    if (lines.length === 0) issues.push('No taxable value (no sales/purchase ledger or item)');
    if (lines.some((l) => l.taxability === 'taxable' && !l.hsn)) issues.push('HSN/SAC is not specified');
    const expected = round2(computed.igst + computed.cgst + computed.sgst);
    if (taxable > 0 && !hasTaxLedger && expected > 0)
      issues.push('GST is not charged (tax ledgers not selected)');
    if (hasTaxLedger && Math.abs(expected - round2(taxes.igst + taxes.cgst + taxes.sgst)) > 1) {
      issues.push(`Tax amount differs from the rate (expected ${expected.toFixed(2)})`);
    }
    if (hasTaxLedger && ((intra && taxes.igst !== 0) || (!intra && (taxes.cgst !== 0 || taxes.sgst !== 0)))) {
      issues.push('Type of tax does not match the place of supply');
    }
  }

  return {
    voucherId: v.id,
    date: v.data.date,
    number: v.data.number,
    voucherType: books.voucherTypeName(v),
    base,
    direction,
    note,
    partyId,
    partyName: party?.name || v.data.party?.name || books.particularsOf(v),
    gstin,
    regType,
    registered,
    placeOfSupply,
    intra,
    isExport,
    isSez,
    lines,
    taxable,
    ...taxes,
    tax,
    nilRated,
    exempt,
    nonGst,
    invoiceValue,
    issues,
  };
}

/** GST documents of a period (cancelled and optional vouchers excluded). */
export function gstDocs(books: Books, from: ISODate, to: ISODate): GstDoc[] {
  return memo(books, `docs|${from}|${to}`, () => {
    const out: GstDoc[] = [];
    for (const v of books.vouchersIn(from, to)) {
      if (v.data.isCancelled || v.data.isOptional) continue;
      const d = gstDocOf(books, v);
      if (d) out.push(d);
    }
    return out;
  });
}

/* ------------------------------------------------------------- totals ----- */

function emptyTotals(): GstTotals {
  return { count: 0, taxable: 0, igst: 0, cgst: 0, sgst: 0, cess: 0, tax: 0, invoiceValue: 0 };
}

function roundTotals(t: GstTotals): GstTotals {
  return {
    count: t.count,
    taxable: round2(t.taxable),
    igst: round2(t.igst),
    cgst: round2(t.cgst),
    sgst: round2(t.sgst),
    cess: round2(t.cess),
    tax: round2(t.tax),
    invoiceValue: round2(t.invoiceValue),
  };
}

export function totalsOf(docs: SectionDoc[]): GstTotals {
  const t = emptyTotals();
  for (const d of docs) {
    t.count++;
    t.taxable += d.taxable;
    t.igst += d.igst;
    t.cgst += d.cgst;
    t.sgst += d.sgst;
    t.cess += d.cess;
    t.tax += d.tax;
    t.invoiceValue += d.invoiceValue;
  }
  return roundTotals(t);
}

/** The taxable (rate > 0) part of a document, signed for the section. */
function taxablePart(doc: GstDoc, sign: 1 | -1): SectionDoc {
  return {
    doc,
    sign,
    taxable: sign * doc.taxable,
    igst: sign * doc.igst,
    cgst: sign * doc.cgst,
    sgst: sign * doc.sgst,
    cess: sign * doc.cess,
    tax: sign * doc.tax,
    invoiceValue: sign * doc.invoiceValue,
  };
}

function nilPart(doc: GstDoc, sign: 1 | -1, which: 'all' | 'nil-exempt' | 'non-gst' = 'all'): SectionDoc {
  const value =
    which === 'non-gst'
      ? doc.nonGst
      : which === 'nil-exempt'
        ? doc.nilRated + doc.exempt
        : doc.nilRated + doc.exempt + doc.nonGst;
  return {
    doc,
    sign,
    taxable: sign * value,
    igst: 0,
    cgst: 0,
    sgst: 0,
    cess: 0,
    tax: 0,
    invoiceValue: sign * doc.invoiceValue,
  };
}

/* -------------------------------------------------------------- GSTR-1 ---- */

export const GSTR1_LABELS: Record<Gstr1SectionId, string> = {
  b2b: 'B2B Invoices - 4A, 4B, 4C, 6B, 6C',
  b2cl: 'B2C(Large) Invoices - 5A, 5B',
  b2cs: 'B2C(Small) Invoices - 7',
  exp: 'Exports Invoices - 6A',
  cdnr: 'Credit/Debit Notes (Registered) - 9B',
  cdnur: 'Credit/Debit Notes (Unregistered) - 9B',
  nil: 'Nil Rated Invoices - 8A, 8B, 8C, 8D',
  hsn: 'HSN/SAC Summary - 12',
  docs: 'Document Summary - 13',
};

export function gstr1(books: Books, from: ISODate, to: ISODate): Gstr1 {
  return memo(books, `gstr1|${from}|${to}`, () => {
    const docs = gstDocs(books, from, to).filter((d) => d.direction === 'outward');
    const buckets: Record<Gstr1SectionId, SectionDoc[]> = {
      b2b: [],
      b2cl: [],
      b2cs: [],
      exp: [],
      cdnr: [],
      cdnur: [],
      nil: [],
      hsn: [],
      docs: [],
    };
    const nil: NilMatrix = {
      interRegistered: { nilRated: 0, exempt: 0, nonGst: 0 },
      intraRegistered: { nilRated: 0, exempt: 0, nonGst: 0 },
      interUnregistered: { nilRated: 0, exempt: 0, nonGst: 0 },
      intraUnregistered: { nilRated: 0, exempt: 0, nonGst: 0 },
    };
    const uncertain: GstDoc[] = [];
    for (const d of docs) {
      // Uncertain transactions stay out of the return tables until they are corrected (as in Tally).
      if (d.issues.length) {
        uncertain.push(d);
        continue;
      }
      const sign: 1 | -1 = d.note === 'credit' ? -1 : 1;
      const hasTaxable = d.taxable !== 0 || d.tax !== 0;
      if (d.note) {
        if (hasTaxable || d.lines.length === 0)
          buckets[d.registered ? 'cdnr' : 'cdnur'].push(taxablePart(d, sign));
      } else if (hasTaxable || d.lines.length === 0) {
        if (d.isExport) buckets.exp.push(taxablePart(d, 1));
        else if (d.registered) buckets.b2b.push(taxablePart(d, 1));
        else if (!d.intra && d.invoiceValue > b2clLimit(d.date)) buckets.b2cl.push(taxablePart(d, 1));
        else buckets.b2cs.push(taxablePart(d, 1));
      }
      if (d.nilRated || d.exempt || d.nonGst) {
        buckets.nil.push(nilPart(d, sign));
        const cell = d.registered
          ? d.intra
            ? nil.intraRegistered
            : nil.interRegistered
          : d.intra
            ? nil.intraUnregistered
            : nil.interUnregistered;
        cell.nilRated += sign * d.nilRated;
        cell.exempt += sign * d.exempt;
        cell.nonGst += sign * d.nonGst;
      }
    }
    for (const cell of Object.values(nil) as NilCell[]) {
      cell.nilRated = round2(cell.nilRated);
      cell.exempt = round2(cell.exempt);
      cell.nonGst = round2(cell.nonGst);
    }
    const hsn = hsnSummary(books, from, to, 'outward');
    const docSummary = documentSummary(books, from, to);
    const sections: Gstr1Section[] = (
      ['b2b', 'b2cl', 'b2cs', 'cdnr', 'cdnur', 'exp', 'nil'] as Gstr1SectionId[]
    ).map((id) => ({
      id,
      label: GSTR1_LABELS[id],
      totals: totalsOf(buckets[id]),
      docs: buckets[id],
    }));
    const liability = sections.filter((s) => s.id !== 'nil');
    const total = roundTotals(
      liability.reduce((t, s) => {
        t.count += s.totals.count;
        t.taxable += s.totals.taxable;
        t.igst += s.totals.igst;
        t.cgst += s.totals.cgst;
        t.sgst += s.totals.sgst;
        t.cess += s.totals.cess;
        t.tax += s.totals.tax;
        t.invoiceValue += s.totals.invoiceValue;
        return t;
      }, emptyTotals()),
    );
    const hsnTotals = emptyTotals();
    for (const r of hsn) {
      hsnTotals.taxable += r.taxable;
      hsnTotals.igst += r.igst;
      hsnTotals.cgst += r.cgst;
      hsnTotals.sgst += r.sgst;
      hsnTotals.cess += r.cess;
      hsnTotals.tax += r.tax;
      hsnTotals.invoiceValue += r.totalValue;
    }
    hsnTotals.count = hsn.length;
    sections.push({ id: 'hsn', label: GSTR1_LABELS.hsn, totals: roundTotals(hsnTotals), docs: [] });
    sections.push({
      id: 'docs',
      label: GSTR1_LABELS.docs,
      totals: { ...emptyTotals(), count: docSummary.reduce((s, r) => s + r.total, 0) },
      docs: [],
    });

    const all = books.vouchersIn(from, to);
    const outwardIds = new Set(docs.map((d) => d.voucherId));
    const notRelevantIds = all.filter((v) => !outwardIds.has(v.id)).map((v) => v.id);
    return {
      stats: {
        total: all.length,
        included: docs.length - uncertain.length,
        notRelevant: notRelevantIds.length,
        uncertain: uncertain.length,
      },
      sections,
      total,
      nil,
      hsn,
      docSummary,
      uncertain,
      notRelevantIds,
    };
  });
}

/* ------------------------------------------------------------ HSN summary - */

export function hsnSummary(books: Books, from: ISODate, to: ISODate, direction: GstDirection): HsnRow[] {
  return memo(books, `hsn|${from}|${to}|${direction}`, () => {
    const rows = new Map<string, HsnRow & { ids: Set<string> }>();
    for (const d of gstDocs(books, from, to)) {
      if (d.direction !== direction) continue;
      const sign = direction === 'outward' ? (d.note === 'credit' ? -1 : 1) : d.note ? -1 : 1;
      for (const l of d.lines) {
        const key = `${l.hsn}|${l.uqc}|${l.rate}`;
        let r = rows.get(key);
        if (!r) {
          r = {
            key,
            hsn: l.hsn,
            description: l.description,
            uqc: l.uqc,
            rate: l.rate,
            qty: 0,
            taxable: 0,
            igst: 0,
            cgst: 0,
            sgst: 0,
            cess: 0,
            tax: 0,
            totalValue: 0,
            voucherIds: [],
            ids: new Set(),
          };
          rows.set(key, r);
        }
        r.qty += sign * l.qty;
        r.taxable += sign * l.taxable;
        r.igst += sign * l.igst;
        r.cgst += sign * l.cgst;
        r.sgst += sign * l.sgst;
        r.cess += sign * l.cess;
        r.ids.add(d.voucherId);
      }
    }
    return [...rows.values()]
      .map(({ ids, ...r }) => {
        const tax = round2(r.igst + r.cgst + r.sgst + r.cess);
        return {
          ...r,
          qty: roundTo(r.qty, 4),
          taxable: round2(r.taxable),
          igst: round2(r.igst),
          cgst: round2(r.cgst),
          sgst: round2(r.sgst),
          cess: round2(r.cess),
          tax,
          totalValue: round2(r.taxable + tax),
          voucherIds: [...ids],
        };
      })
      .sort((a, b) => a.hsn.localeCompare(b.hsn) || a.rate - b.rate);
  });
}

/** Lines of one HSN/SAC (all rates) with the vouchers they come from. */
export function hsnVouchers(
  books: Books,
  from: ISODate,
  to: ISODate,
  direction: GstDirection,
  hsn: string,
): {
  doc: GstDoc;
  sign: 1 | -1;
  qty: number;
  taxable: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  rate: number;
}[] {
  return memo(books, `hsnv|${from}|${to}|${direction}|${hsn}`, () => {
    const out: ReturnType<typeof hsnVouchers> = [];
    for (const d of gstDocs(books, from, to)) {
      if (d.direction !== direction) continue;
      const sign: 1 | -1 = direction === 'outward' ? (d.note === 'credit' ? -1 : 1) : d.note ? -1 : 1;
      const ls = d.lines.filter((l) => l.hsn === hsn);
      if (!ls.length) continue;
      out.push({
        doc: d,
        sign,
        qty: roundTo(sign * ls.reduce((s, l) => s + l.qty, 0), 4),
        taxable: round2(sign * ls.reduce((s, l) => s + l.taxable, 0)),
        igst: round2(sign * ls.reduce((s, l) => s + l.igst, 0)),
        cgst: round2(sign * ls.reduce((s, l) => s + l.cgst, 0)),
        sgst: round2(sign * ls.reduce((s, l) => s + l.sgst, 0)),
        cess: round2(sign * ls.reduce((s, l) => s + l.cess, 0)),
        rate: ls[0]!.rate,
      });
    }
    return out;
  });
}

/* ------------------------------------------------------- document summary - */

function numberKey(n: string): number | null {
  const m = /(\d+)\D*$/.exec(n);
  return m ? Number(m[1]) : null;
}

export function documentSummary(books: Books, from: ISODate, to: ISODate): DocSummaryRow[] {
  return memo(books, `docsum|${from}|${to}`, () => {
    const groups = new Map<
      string,
      { nature: string; voucherType: string; numbers: string[]; cancelled: number }
    >();
    for (const v of books.vouchersIn(from, to)) {
      const base = books.baseOf(v);
      if (!GST_BASES.has(base) || base === 'Purchase' || v.data.isOptional) continue;
      const direction = v.data.isCancelled
        ? base === 'Debit Note'
          ? 'inward'
          : 'outward'
        : directionOf(books, v, base);
      if (direction !== 'outward') continue;
      const nature = base === 'Sales' ? 'Invoices for outward supply' : base;
      const vt = books.voucherTypeName(v);
      const key = `${nature}|${vt}`;
      let g = groups.get(key);
      if (!g) {
        g = { nature, voucherType: vt, numbers: [], cancelled: 0 };
        groups.set(key, g);
      }
      g.numbers.push(v.data.number);
      if (v.data.isCancelled) g.cancelled++;
    }
    const order = ['Invoices for outward supply', 'Debit Note', 'Credit Note'];
    return [...groups.values()]
      .map((g) => {
        const sorted = [...g.numbers].sort((a, b) => {
          const na = numberKey(a);
          const nb = numberKey(b);
          if (na !== null && nb !== null && na !== nb) return na - nb;
          return a.localeCompare(b);
        });
        return {
          nature: g.nature,
          voucherType: g.voucherType,
          from: sorted[0] ?? '',
          to: sorted[sorted.length - 1] ?? '',
          total: g.numbers.length,
          cancelled: g.cancelled,
          netIssued: g.numbers.length - g.cancelled,
        };
      })
      .sort(
        (a, b) =>
          order.indexOf(a.nature) - order.indexOf(b.nature) || a.voucherType.localeCompare(b.voucherType),
      );
  });
}

/* ------------------------------------------------------------- GSTR-3B ---- */

export type Gstr3bRowId =
  | '3.1'
  | '3.1a'
  | '3.1b'
  | '3.1c'
  | '3.1d'
  | '3.1e'
  | '3.2'
  | '4'
  | '4A'
  | '4B'
  | '4C'
  | '5'
  | '5inter'
  | '5intra';

export interface Gstr3bRow {
  id: Gstr3bRowId;
  label: string;
  level: number;
  header?: boolean;
  taxable: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  tax: number;
  /** Documents behind the figures (drill-down). */
  docs: SectionDoc[];
}

export interface TaxHeads {
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
}

export interface PaymentRow {
  head: keyof TaxHeads;
  label: string;
  payable: number;
  /** Paid through ITC of each head. */
  byIgst: number;
  byCgst: number;
  bySgst: number;
  byCess: number;
  cash: number;
}

export interface Gstr3b {
  rows: Gstr3bRow[];
  liability: TaxHeads;
  itc: TaxHeads;
  payment: PaymentRow[];
  /** ITC left after paying the liability (carried forward). */
  itcBalance: TaxHeads;
  cashTotal: number;
}

function rowOf(id: Gstr3bRowId, label: string, level: number, docs: SectionDoc[], header = false): Gstr3bRow {
  const t = totalsOf(docs);
  return {
    id,
    label,
    level,
    header,
    taxable: t.taxable,
    igst: t.igst,
    cgst: t.cgst,
    sgst: t.sgst,
    cess: t.cess,
    tax: t.tax,
    docs,
  };
}

/** Set off liability with ITC (IGST credit first: IGST → CGST → SGST; CGST → CGST → IGST; SGST → SGST → IGST). */
export function setOff(
  liability: TaxHeads,
  itc: TaxHeads,
): { payment: PaymentRow[]; balance: TaxHeads; cash: number } {
  const due = { ...liability };
  const credit = {
    igst: Math.max(0, itc.igst),
    cgst: Math.max(0, itc.cgst),
    sgst: Math.max(0, itc.sgst),
    cess: Math.max(0, itc.cess),
  };
  const paid: Record<keyof TaxHeads, TaxHeads> = {
    igst: { igst: 0, cgst: 0, sgst: 0, cess: 0 },
    cgst: { igst: 0, cgst: 0, sgst: 0, cess: 0 },
    sgst: { igst: 0, cgst: 0, sgst: 0, cess: 0 },
    cess: { igst: 0, cgst: 0, sgst: 0, cess: 0 },
  };
  const applyCredit = (from: keyof TaxHeads, against: keyof TaxHeads) => {
    const amt = Math.min(credit[from], Math.max(0, due[against]));
    if (amt <= 0) return;
    credit[from] -= amt;
    due[against] -= amt;
    paid[against][from] += amt;
  };
  applyCredit('igst', 'igst');
  applyCredit('igst', 'cgst');
  applyCredit('igst', 'sgst');
  applyCredit('cgst', 'cgst');
  applyCredit('cgst', 'igst');
  applyCredit('sgst', 'sgst');
  applyCredit('sgst', 'igst');
  applyCredit('cess', 'cess');
  const labels: Record<keyof TaxHeads, string> = {
    igst: 'Integrated Tax',
    cgst: 'Central Tax',
    sgst: 'State/UT Tax',
    cess: 'Cess',
  };
  const payment: PaymentRow[] = (['igst', 'cgst', 'sgst', 'cess'] as const).map((h) => ({
    head: h,
    label: labels[h],
    payable: round2(liability[h]),
    byIgst: round2(paid[h].igst),
    byCgst: round2(paid[h].cgst),
    bySgst: round2(paid[h].sgst),
    byCess: round2(paid[h].cess),
    cash: round2(Math.max(0, due[h])),
  }));
  const balance = {
    igst: round2(credit.igst),
    cgst: round2(credit.cgst),
    sgst: round2(credit.sgst),
    cess: round2(credit.cess),
  };
  return { payment, balance, cash: round2(payment.reduce((s, p) => s + p.cash, 0)) };
}

export function gstr3b(books: Books, from: ISODate, to: ISODate): Gstr3b {
  return memo(books, `gstr3b|${from}|${to}`, () => {
    const docs = gstDocs(books, from, to);
    const a: SectionDoc[] = [];
    const b: SectionDoc[] = [];
    const c: SectionDoc[] = [];
    const e: SectionDoc[] = [];
    const s32: SectionDoc[] = [];
    const itcA: SectionDoc[] = [];
    const itcB: SectionDoc[] = [];
    const inter5: SectionDoc[] = [];
    const intra5: SectionDoc[] = [];
    for (const d of docs) {
      if (d.direction === 'outward') {
        const sign: 1 | -1 = d.note === 'credit' ? -1 : 1;
        if (d.taxable !== 0 || d.tax !== 0) {
          if (d.isExport || d.isSez) b.push(taxablePart(d, sign));
          else {
            a.push(taxablePart(d, sign));
            if (!d.registered && !d.intra) s32.push(taxablePart(d, sign));
          }
        }
        if (d.nilRated || d.exempt) c.push(nilPart(d, sign, 'nil-exempt'));
        if (d.nonGst) e.push(nilPart(d, sign, 'non-gst'));
      } else {
        if (d.tax !== 0) (d.note ? itcB : itcA).push(taxablePart(d, 1));
        if (d.nilRated || d.exempt || d.nonGst) {
          const part = nilPart(d, d.note ? -1 : 1);
          (d.intra ? intra5 : inter5).push(part);
        }
      }
    }
    const rA = rowOf(
      '3.1a',
      '(a) Outward taxable supplies (other than zero rated, nil rated and exempted)',
      1,
      a,
    );
    const rB = rowOf('3.1b', '(b) Outward taxable supplies (zero rated)', 1, b);
    const rC = rowOf('3.1c', '(c) Other outward supplies (Nil rated, exempted)', 1, c);
    const rD = rowOf('3.1d', '(d) Inward supplies (liable to reverse charge)', 1, []);
    const rE = rowOf('3.1e', '(e) Non-GST outward supplies', 1, e);
    const r31 = rowOf(
      '3.1',
      '3.1 Outward supplies and inward supplies liable to reverse charge',
      0,
      [...a, ...b, ...c, ...e],
      true,
    );
    const r32 = rowOf(
      '3.2',
      '3.2 Of the supplies shown in 3.1 (a), inter-state supplies made to unregistered persons',
      0,
      s32,
    );
    const rA4 = rowOf('4A', '(A) ITC Available - (5) All other ITC', 1, itcA);
    const rB4 = rowOf('4B', '(B) ITC Reversed - (2) Others', 1, itcB);
    const net = {
      igst: round2(rA4.igst - rB4.igst),
      cgst: round2(rA4.cgst - rB4.cgst),
      sgst: round2(rA4.sgst - rB4.sgst),
      cess: round2(rA4.cess - rB4.cess),
    };
    const rC4: Gstr3bRow = {
      id: '4C',
      label: '(C) Net ITC Available (A) - (B)',
      level: 1,
      taxable: 0,
      ...net,
      tax: round2(net.igst + net.cgst + net.sgst + net.cess),
      docs: [
        ...itcA,
        ...itcB.map((x) => ({
          ...x,
          sign: -1 as const,
          taxable: -x.taxable,
          igst: -x.igst,
          cgst: -x.cgst,
          sgst: -x.sgst,
          cess: -x.cess,
          tax: -x.tax,
          invoiceValue: -x.invoiceValue,
        })),
      ],
    };
    const r4: Gstr3bRow = { ...rC4, id: '4', label: '4 Eligible ITC', level: 0, header: true };
    const r5inter = rowOf('5inter', 'Inter-State supplies', 1, inter5);
    const r5intra = rowOf('5intra', 'Intra-State supplies', 1, intra5);
    const r5 = rowOf(
      '5',
      '5 Values of exempt, nil-rated and non-GST inward supplies',
      0,
      [...inter5, ...intra5],
      true,
    );

    const liability = {
      igst: round2(rA.igst + rB.igst + rD.igst),
      cgst: round2(rA.cgst + rB.cgst + rD.cgst),
      sgst: round2(rA.sgst + rB.sgst + rD.sgst),
      cess: round2(rA.cess + rB.cess + rD.cess),
    };
    const { payment, balance, cash } = setOff(liability, net);
    return {
      rows: [r31, rA, rB, rC, rD, rE, r32, r4, rA4, rB4, rC4, r5, r5inter, r5intra],
      liability,
      itc: net,
      payment,
      itcBalance: balance,
      cashTotal: cash,
    };
  });
}
