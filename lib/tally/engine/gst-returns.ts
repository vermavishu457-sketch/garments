/**
 * Advanced GST — pure computations over `Books` (no React):
 *
 *   parsePortalJson   GSTR-2A / GSTR-2B JSON downloaded from the GST portal → normalised invoices
 *                     (2A: b2b[].inv[].itms[].itm_det, cdn/cdnr[].nt[]; 2B: data.docdata.b2b / cdnr …)
 *   portalRecords     the 'gstPortal' records to store for one return + period (split when huge)
 *   reconcile         portal vs books (Purchase / Debit Note / Credit Note on the purchase side):
 *                     Matched, Mismatched (each difference), Only in Portal, Only in Books + ITC
 *   gstr9             annual return (Pt II 4/5, Pt III 6/7/8, Pt IV 9, Pt VI 17/18)
 *   ewayDocs / ewayIssues / ewayBillJson      e-Way Bill register + NIC bulk JSON (version 1.0.0621)
 *   einvoiceDocs / einvoiceIssues / einvoiceJson  e-Invoice register + NIC INV-01 v1.1 JSON
 *   itemRateInfo / groupRateInfo / ledgerRateInfo / applyRateEdit   GST Rate Setup
 *
 * Re-uses engine/gst.ts (rates, HSN) and engine/gst-reports.ts (classified GST documents),
 * so every figure agrees with GSTR-1 / GSTR-3B.
 */
import { GST_STATE_CODES } from '../defaults';
import { addDays, endOfMonth, monthsOfPeriod, round2, roundTo, startOfMonth } from '../format';
import type {
  GstPortal,
  GstPortalInvoice,
  ISODate,
  Ledger,
  StockGroup,
  StockItem,
  TallyRecord,
  Taxability,
  Voucher,
  VoucherBase,
} from '../types';
import type { Books } from './books';
import { gstRateOf, isGstLedger, isIntraState, stateFromGstin } from './gst';
import {
  gstDocOf,
  gstDocs,
  GSTIN_PATTERN,
  gstr3b,
  hsnSummary,
  setOff,
  type GstDoc,
  type GstLine,
  type HsnRow,
  type TaxHeads,
} from './gst-reports';

/* ------------------------------------------------------------- helpers ---- */

const TOL = 1;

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

function num(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const n = Number(
    String(v ?? '')
      .replace(/,/g, '')
      .trim(),
  );
  return Number.isFinite(n) ? n : 0;
}

function str(v: unknown): string {
  return v === null || v === undefined ? '' : String(v).trim();
}

function arr(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Record<string, unknown>[]) : [];
}

function obj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

export function emptyHeads(): TaxHeads {
  return { igst: 0, cgst: 0, sgst: 0, cess: 0 };
}

function roundHeads(h: TaxHeads): TaxHeads {
  return { igst: round2(h.igst), cgst: round2(h.cgst), sgst: round2(h.sgst), cess: round2(h.cess) };
}

/** State name → GST state code ("Maharashtra" → "27"); '' when unknown. */
export function stateCodeOf(state: string | undefined | null): string {
  if (!state) return '';
  const s = state.trim().toLowerCase();
  if (/^\d{1,2}$/.test(s)) return s.padStart(2, '0');
  for (const [code, name] of Object.entries(GST_STATE_CODES)) if (name.toLowerCase() === s) return code;
  return '';
}

/** "PCS-PIECES" → "PCS"; "NA"/'' → "OTH". */
export function uqcCode(uqc: string | undefined | null): string {
  const c = str(uqc).split('-')[0]!.toUpperCase();
  return !c || c === 'NA' ? 'OTH' : c;
}

/** ISO → "dd/mm/yyyy" (NIC JSON dates). */
export function nicDate(iso: ISODate | undefined | null): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/** Portal dates "dd-mm-yyyy" / "dd/mm/yyyy" / ISO → ISO ('' when unreadable). */
export function portalDate(v: unknown): ISODate {
  const s = str(v);
  let m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return '';
}

/** Return period "MMYYYY" of a date. */
export function periodOf(date: ISODate): string {
  return `${date.slice(5, 7)}${date.slice(0, 4)}`;
}

/** First / last day of a return period "MMYYYY". */
export function periodRange(period: string): { from: ISODate; to: ISODate } {
  const from = `${period.slice(2, 6)}-${period.slice(0, 2)}-01`;
  return { from, to: endOfMonth(from) };
}

/** "042026" → "Apr-2026". */
export function periodLabel(period: string): string {
  const m = Number(period.slice(0, 2));
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return m >= 1 && m <= 12 ? `${names[m - 1]}-${period.slice(2, 6)}` : period;
}

/**
 * Invoice numbers as suppliers and portals write them differ in separators, case and
 * leading zeros ("SH/0042", "sh-42", "SH 42"): compare letter / digit runs, zeros trimmed.
 */
export function normalizeInvoiceNo(no: string | undefined | null): string {
  const parts =
    str(no)
      .toUpperCase()
      .match(/[A-Z]+|\d+/g) ?? [];
  return parts.map((p) => (/^\d+$/.test(p) ? p.replace(/^0+(?=\d)/, '') : p)).join('|');
}

/* ===================================================== portal JSON (2A/2B) */

export interface ParsedPortal {
  /** Layout found in the file. */
  returnType: GstPortal['returnType'];
  /** "MMYYYY" from the file ('' when the file does not say). */
  period: string;
  gstin: string;
  invoices: GstPortalInvoice[];
  /** Sections present in the file that are not reconciled (impg, isd …). */
  skipped: string[];
}

interface Sums {
  taxable: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
}

function sumsOf(d: Record<string, unknown>): Sums {
  const s: Sums = { taxable: 0, igst: 0, cgst: 0, sgst: 0, cess: 0 };
  // 2A: itms[].itm_det {txval, iamt, camt, samt, csamt}; 2B: items[] {txval, igst, cgst, sgst, cess}.
  const lines = [...arr(d.itms), ...arr(d.items)];
  for (const raw of lines) {
    const it = obj(raw.itm_det) ?? raw;
    s.taxable += num(it.txval);
    s.igst += num(it.iamt ?? it.igst);
    s.cgst += num(it.camt ?? it.cgst);
    s.sgst += num(it.samt ?? it.sgst);
    s.cess += num(it.csamt ?? it.cess);
  }
  const level: Sums = {
    taxable: num(d.txval),
    igst: num(d.iamt ?? d.igst),
    cgst: num(d.camt ?? d.cgst),
    sgst: num(d.samt ?? d.sgst),
    cess: num(d.csamt ?? d.cess),
  };
  const any = (x: Sums) => x.taxable || x.igst || x.cgst || x.sgst || x.cess;
  return lines.length && any(s) ? s : any(level) ? level : s;
}

/** Read a GSTR-2A or GSTR-2B JSON (text or parsed). Throws when it is not one. */
export function parsePortalJson(input: string | unknown): ParsedPortal {
  let root: unknown = input;
  if (typeof input === 'string') {
    try {
      root = JSON.parse(input.replace(/^﻿/, ''));
    } catch {
      throw new Error('The file is not valid JSON.');
    }
  }
  const top = obj(root);
  if (!top) throw new Error('The file is not a GSTR-2A / GSTR-2B JSON.');
  const data = obj(top.data) ?? top;
  const docdata = obj(data.docdata) ?? obj(top.docdata) ?? data;
  const is2b = Boolean(obj(data.docdata) || obj(top.docdata) || data.rtnprd || data.gendt);
  const period = str(data.rtnprd ?? data.fp ?? top.fp ?? top.rtnprd ?? top.ret_period);
  const gstin = str(data.gstin ?? top.gstin).toUpperCase();

  const invoices: GstPortalInvoice[] = [];
  const read = (key: string, section: string, note: boolean) => {
    for (const party of arr(docdata[key])) {
      const ctin = str(party.ctin).toUpperCase();
      const tradeName = str(party.trdnm) || undefined;
      for (const d of arr(note ? (party.nt ?? party.inv) : party.inv)) {
        const sums = sumsOf(d);
        const number = str(d.inum ?? d.nt_num ?? d.ntnum ?? d.nt_no);
        if (!number && !sums.taxable) continue;
        const rc = str(d.rchrg ?? d.rev).toUpperCase();
        const itc = d.itcavl === undefined ? undefined : str(d.itcavl).toUpperCase() !== 'N';
        const inv: GstPortalInvoice = {
          ctin,
          section,
          number,
          date: portalDate(d.idt ?? d.dt ?? d.nt_dt),
          value: round2(num(d.val)),
          taxable: round2(sums.taxable),
          igst: round2(sums.igst),
          cgst: round2(sums.cgst),
          sgst: round2(sums.sgst),
          cess: round2(sums.cess),
        };
        if (note) inv.noteType = str(d.ntty ?? d.typ).toUpperCase() === 'D' ? 'D' : 'C';
        if (d.pos !== undefined) inv.pos = str(d.pos);
        if (rc === 'Y') inv.reverseCharge = true;
        if (tradeName) inv.tradeName = tradeName;
        if (itc !== undefined) inv.itcAvailable = itc;
        invoices.push(inv);
      }
    }
  };
  read('b2b', 'b2b', false);
  read('b2ba', 'b2ba', false);
  read('cdnr', 'cdnr', true);
  read('cdn', 'cdnr', true);
  read('cdnra', 'cdnra', true);
  read('cdna', 'cdnra', true);

  const known = new Set(['b2b', 'b2ba', 'cdnr', 'cdn', 'cdnra', 'cdna']);
  const skipped = Object.keys(docdata).filter(
    (k) => !known.has(k) && Array.isArray(docdata[k]) && (docdata[k] as unknown[]).length > 0,
  );
  const hasSection = [...known].some((k) => Array.isArray(docdata[k]));
  if (!hasSection && !invoices.length)
    throw new Error(
      'No B2B invoices or credit/debit notes were found: this is not a GSTR-2A / GSTR-2B JSON.',
    );
  return {
    returnType: is2b ? 'GSTR-2B' : 'GSTR-2A',
    period: /^\d{6}$/.test(period) ? period : '',
    gstin,
    invoices,
    skipped,
  };
}

/** Most invoices per stored record (keeps a record far below 400 KB). */
export const PORTAL_CHUNK = 1200;

/**
 * Records to store for one return + period: one record, or several parts when huge.
 * Existing records of the same return and period are reused (same ids) or removed.
 */
export function portalRecords(
  existing: TallyRecord<'gstPortal'>[],
  companyId: string,
  input: {
    returnType: GstPortal['returnType'];
    period: string;
    gstin: string;
    invoices: GstPortalInvoice[];
    fileName?: string;
  },
  makeId: () => string,
  now = new Date().toISOString(),
  chunk = PORTAL_CHUNK,
): { put: TallyRecord<'gstPortal'>[]; remove: string[] } {
  const same = existing
    .filter((r) => !r.deleted && r.data.returnType === input.returnType && r.data.period === input.period)
    .sort((a, b) => (a.data.part ?? 1) - (b.data.part ?? 1));
  const chunks: GstPortalInvoice[][] = [];
  for (let i = 0; i < input.invoices.length; i += chunk) chunks.push(input.invoices.slice(i, i + chunk));
  if (!chunks.length) chunks.push([]);
  const put: TallyRecord<'gstPortal'>[] = chunks.map((invoices, i) => {
    const data: GstPortal = {
      returnType: input.returnType,
      period: input.period,
      gstin: input.gstin,
      invoices,
      importedAt: now,
    };
    if (input.fileName) data.fileName = input.fileName;
    if (chunks.length > 1) {
      data.part = i + 1;
      data.parts = chunks.length;
    }
    return {
      id: same[i]?.id ?? makeId(),
      companyId,
      kind: 'gstPortal',
      data,
      deleted: false,
      updatedAt: now,
    };
  });
  return { put, remove: same.slice(chunks.length).map((r) => r.id) };
}

export interface PortalLine extends GstPortalInvoice {
  period: string;
  recordId: string;
  kind: 'invoice' | 'note';
  /** +1 adds to ITC (invoice, debit note), −1 reduces it (credit note). */
  sign: 1 | -1;
}

/** Portal invoices of one return whose period falls in [from, to]. */
export function portalLines(
  records: TallyRecord<'gstPortal'>[],
  returnType: GstPortal['returnType'],
  from: ISODate,
  to: ISODate,
): PortalLine[] {
  const first = startOfMonth(from);
  const out: PortalLine[] = [];
  for (const r of records) {
    if (r.deleted || r.data.returnType !== returnType) continue;
    const p = r.data.period;
    if (!/^\d{6}$/.test(p)) continue;
    const start = periodRange(p).from;
    if (start < first || start > to) continue;
    for (const inv of r.data.invoices) {
      const note = inv.section.startsWith('cdn');
      out.push({
        ...inv,
        period: p,
        recordId: r.id,
        kind: note ? 'note' : 'invoice',
        sign: note && inv.noteType !== 'D' ? -1 : 1,
      });
    }
  }
  return out;
}

/** Periods ("MMYYYY") imported for a return, newest first. */
export function importedPeriods(
  records: TallyRecord<'gstPortal'>[],
  returnType: GstPortal['returnType'],
): { period: string; count: number; fileName?: string; importedAt?: string }[] {
  const m = new Map<string, { period: string; count: number; fileName?: string; importedAt?: string }>();
  for (const r of records) {
    if (r.deleted || r.data.returnType !== returnType) continue;
    const e = m.get(r.data.period) ?? {
      period: r.data.period,
      count: 0,
      fileName: r.data.fileName,
      importedAt: r.data.importedAt,
    };
    e.count += r.data.invoices.length;
    m.set(r.data.period, e);
  }
  const key = (p: string) => `${p.slice(2)}${p.slice(0, 2)}`;
  return [...m.values()].sort((a, b) => key(b.period).localeCompare(key(a.period)));
}

/* ======================================================== reconciliation */

export type ReconStatus = 'matched' | 'mismatched' | 'portal' | 'books';

export const RECON_LABELS: Record<ReconStatus, string> = {
  matched: 'Matched',
  mismatched: 'Mismatched',
  portal: 'Available only in Portal',
  books: 'Available only in Books',
};

export interface BookInvoice {
  voucherId: string;
  gstin: string;
  partyName: string;
  /** Supplier invoice no. (reference) or the voucher number. */
  number: string;
  voucherNumber: string;
  /** Supplier invoice date (reference date) or the voucher date. */
  date: ISODate;
  voucherDate: ISODate;
  voucherType: string;
  kind: 'invoice' | 'note';
  sign: 1 | -1;
  value: number;
  taxable: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
}

export interface ReconDiff {
  field: string;
  portal: string | number;
  books: string | number;
}

export interface ReconRow {
  key: string;
  status: ReconStatus;
  portal: PortalLine | null;
  book: BookInvoice | null;
  diffs: ReconDiff[];
}

export interface ReconTotals extends TaxHeads {
  count: number;
  taxable: number;
}

export interface Recon {
  rows: ReconRow[];
  byStatus: Record<ReconStatus, ReconRow[]>;
  /** Per status: totals of the portal side and the books side. */
  totals: Record<ReconStatus, { portal: ReconTotals; books: ReconTotals }>;
  /** ITC (signed: notes reduce) as per portal / books, and portal − books. */
  itc: { portal: TaxHeads; books: TaxHeads; difference: TaxHeads };
  portalCount: number;
  booksCount: number;
}

/** Purchase-side GST documents of registered suppliers (what GSTR-2A/2B can show). */
export function bookPurchases(books: Books, from: ISODate, to: ISODate): BookInvoice[] {
  return memo(books, `bookpur|${from}|${to}`, () => {
    const out: BookInvoice[] = [];
    for (const d of gstDocs(books, from, to)) {
      if (d.direction !== 'inward' || !d.gstin || d.isExport) continue;
      const v = books.voucherById.get(d.voucherId);
      if (!v) continue;
      const kind = d.note ? 'note' : 'invoice';
      out.push({
        voucherId: d.voucherId,
        gstin: d.gstin,
        partyName: d.partyName,
        number: v.data.reference?.trim() || v.data.number,
        voucherNumber: v.data.number,
        date: v.data.referenceDate || v.data.date,
        voucherDate: v.data.date,
        voucherType: d.voucherType,
        kind,
        sign: d.note ? -1 : 1,
        value: d.invoiceValue,
        taxable: round2(d.taxable + d.nilRated + d.exempt),
        igst: d.igst,
        cgst: d.cgst,
        sgst: d.sgst,
        cess: d.cess,
      });
    }
    return out;
  });
}

const HEADS = ['igst', 'cgst', 'sgst', 'cess'] as const;
const HEAD_LABEL: Record<(typeof HEADS)[number], string> = {
  igst: 'IGST',
  cgst: 'CGST',
  sgst: 'SGST',
  cess: 'Cess',
};

function compare(p: PortalLine, b: BookInvoice): ReconDiff[] {
  const diffs: ReconDiff[] = [];
  if (normalizeInvoiceNo(p.number) !== normalizeInvoiceNo(b.number))
    diffs.push({ field: 'Invoice No.', portal: p.number, books: b.number });
  if (p.date && b.date && p.date !== b.date)
    diffs.push({ field: 'Invoice Date', portal: p.date, books: b.date });
  if (Math.abs(p.taxable - b.taxable) > TOL)
    diffs.push({ field: 'Taxable Value', portal: p.taxable, books: b.taxable });
  for (const h of HEADS)
    if (Math.abs(p[h] - b[h]) > TOL) diffs.push({ field: HEAD_LABEL[h], portal: p[h], books: b[h] });
  return diffs;
}

function emptyTotals(): ReconTotals {
  return { count: 0, taxable: 0, igst: 0, cgst: 0, sgst: 0, cess: 0 };
}

/**
 * Reconcile portal invoices with the books by supplier GSTIN + normalised invoice no.
 * (pass 1), then GSTIN + document kind + taxable value and tax within ₹1 (pass 2, a
 * "partial" match reported as Mismatched on the invoice number). Matched = no
 * difference beyond ₹1 in taxable value / IGST / CGST / SGST / Cess and the same date.
 */
export function reconcile(portal: PortalLine[], book: BookInvoice[]): Recon {
  const used = new Set<number>();
  const byKey = new Map<string, number[]>();
  const byParty = new Map<string, number[]>();
  book.forEach((b, i) => {
    const k = `${b.gstin}|${b.kind}|${normalizeInvoiceNo(b.number)}`;
    (byKey.get(k) ?? byKey.set(k, []).get(k)!).push(i);
    const pk = `${b.gstin}|${b.kind}`;
    (byParty.get(pk) ?? byParty.set(pk, []).get(pk)!).push(i);
  });
  const pairOf: (number | null)[] = portal.map(() => null);
  portal.forEach((p, pi) => {
    const list = byKey.get(`${p.ctin}|${p.kind}|${normalizeInvoiceNo(p.number)}`);
    const bi = list?.find((i) => !used.has(i));
    if (bi !== undefined) {
      used.add(bi);
      pairOf[pi] = bi;
    }
  });
  portal.forEach((p, pi) => {
    if (pairOf[pi] !== null) return;
    const list = byParty.get(`${p.ctin}|${p.kind}`) ?? [];
    let best: number | null = null;
    let bestGap = Infinity;
    const ptax = p.igst + p.cgst + p.sgst + p.cess;
    for (const i of list) {
      if (used.has(i)) continue;
      const b = book[i]!;
      if (Math.abs(b.taxable - p.taxable) > TOL) continue;
      if (Math.abs(b.igst + b.cgst + b.sgst + b.cess - ptax) > TOL) continue;
      const gap = p.date && b.date ? Math.abs(Date.parse(p.date) - Date.parse(b.date)) : 0;
      if (gap < bestGap) {
        bestGap = gap;
        best = i;
      }
    }
    if (best !== null) {
      used.add(best);
      pairOf[pi] = best;
    }
  });

  const rows: ReconRow[] = [];
  portal.forEach((p, pi) => {
    const bi = pairOf[pi];
    if (bi === null || bi === undefined) {
      rows.push({ key: `p${pi}`, status: 'portal', portal: p, book: null, diffs: [] });
      return;
    }
    const b = book[bi]!;
    const diffs = compare(p, b);
    rows.push({ key: `p${pi}`, status: diffs.length ? 'mismatched' : 'matched', portal: p, book: b, diffs });
  });
  book.forEach((b, i) => {
    if (!used.has(i)) rows.push({ key: `b${i}`, status: 'books', portal: null, book: b, diffs: [] });
  });
  const order: Record<ReconStatus, number> = { matched: 0, mismatched: 1, portal: 2, books: 3 };
  const dateOf = (r: ReconRow) => r.book?.date ?? r.portal?.date ?? '';
  const gstinOf = (r: ReconRow) => r.book?.gstin ?? r.portal?.ctin ?? '';
  rows.sort(
    (a, b) =>
      order[a.status] - order[b.status] ||
      dateOf(a).localeCompare(dateOf(b)) ||
      gstinOf(a).localeCompare(gstinOf(b)),
  );

  const byStatus: Record<ReconStatus, ReconRow[]> = { matched: [], mismatched: [], portal: [], books: [] };
  const totals = {} as Recon['totals'];
  for (const s of ['matched', 'mismatched', 'portal', 'books'] as ReconStatus[])
    totals[s] = { portal: emptyTotals(), books: emptyTotals() };
  const itc = { portal: emptyHeads(), books: emptyHeads() };
  for (const r of rows) {
    byStatus[r.status].push(r);
    const t = totals[r.status];
    if (r.portal) {
      const p = r.portal;
      t.portal.count++;
      t.portal.taxable += p.sign * p.taxable;
      for (const h of HEADS) t.portal[h] += p.sign * p[h];
      if (p.itcAvailable !== false && !p.reverseCharge) for (const h of HEADS) itc.portal[h] += p.sign * p[h];
    }
    if (r.book) {
      const b = r.book;
      t.books.count++;
      t.books.taxable += b.sign * b.taxable;
      for (const h of HEADS) {
        t.books[h] += b.sign * b[h];
        itc.books[h] += b.sign * b[h];
      }
    }
  }
  for (const s of Object.values(totals)) {
    for (const side of [s.portal, s.books]) {
      side.taxable = round2(side.taxable);
      for (const h of HEADS) side[h] = round2(side[h]);
    }
  }
  const ip = roundHeads(itc.portal);
  const ib = roundHeads(itc.books);
  return {
    rows,
    byStatus,
    totals,
    itc: {
      portal: ip,
      books: ib,
      difference: roundHeads({
        igst: ip.igst - ib.igst,
        cgst: ip.cgst - ib.cgst,
        sgst: ip.sgst - ib.sgst,
        cess: ip.cess - ib.cess,
      }),
    },
    portalCount: portal.length,
    booksCount: book.length,
  };
}

/* ================================================================ GSTR-9 */

export interface G9Doc {
  doc: GstDoc;
  sign: 1 | -1;
  taxable: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
}

export interface G9Row {
  id: string;
  label: string;
  level: number;
  header?: boolean;
  /** null → the column does not apply to this table (ITC tables have no taxable value). */
  taxable: number | null;
  cgst: number;
  sgst: number;
  igst: number;
  cess: number;
  docs: G9Doc[];
  /** Explanation shown in italics (e.g. "Not imported"). */
  note?: string;
}

export interface G9Part {
  id: string;
  title: string;
  rows: G9Row[];
}

export interface G9Payment {
  head: keyof TaxHeads | 'interest' | 'fee' | 'penalty' | 'other';
  label: string;
  payable: number;
  cash: number;
  byIgst: number;
  byCgst: number;
  bySgst: number;
  byCess: number;
}

export interface Gstr9 {
  from: ISODate;
  to: ISODate;
  parts: G9Part[];
  table9: G9Payment[];
  hsnOutward: HsnRow[];
  hsnInward: HsnRow[];
  /** Return the 8A figure came from ('' → none imported). */
  itcSource: '' | 'GSTR-2B' | 'GSTR-2A';
}

function g9Doc(
  doc: GstDoc,
  sign: 1 | -1,
  value: number,
  tax = true,
  part?: { igst: number; cgst: number; sgst: number; cess: number },
): G9Doc {
  const t = part ?? doc;
  return {
    doc,
    sign,
    taxable: round2(value),
    igst: tax ? t.igst : 0,
    cgst: tax ? t.cgst : 0,
    sgst: tax ? t.sgst : 0,
    cess: tax ? t.cess : 0,
  };
}

function g9Row(
  id: string,
  label: string,
  docs: G9Doc[],
  opts: { level?: number; header?: boolean; noTaxable?: boolean; note?: string } = {},
): G9Row {
  let taxable = 0;
  const h = emptyHeads();
  for (const d of docs) {
    taxable += d.sign * d.taxable;
    h.igst += d.sign * d.igst;
    h.cgst += d.sign * d.cgst;
    h.sgst += d.sign * d.sgst;
    h.cess += d.sign * d.cess;
  }
  return {
    id,
    label,
    level: opts.level ?? 1,
    header: opts.header,
    taxable: opts.noTaxable ? null : round2(taxable),
    ...roundHeads(h),
    docs,
    note: opts.note,
  };
}

/** A computed row (sum / difference of other rows); drill-down shows the combined documents. */
function g9Calc(
  id: string,
  label: string,
  parts: [G9Row, 1 | -1][],
  opts: { level?: number; noTaxable?: boolean } = {},
): G9Row {
  let taxable = 0;
  const h = emptyHeads();
  const docs: G9Doc[] = [];
  for (const [r, s] of parts) {
    taxable += s * (r.taxable ?? 0);
    h.igst += s * r.igst;
    h.cgst += s * r.cgst;
    h.sgst += s * r.sgst;
    h.cess += s * r.cess;
    for (const d of r.docs) docs.push(s === 1 ? d : { ...d, sign: (d.sign * -1) as 1 | -1 });
  }
  return {
    id,
    label,
    level: opts.level ?? 1,
    taxable: opts.noTaxable ? null : round2(taxable),
    ...roundHeads(h),
    docs,
  };
}

function zero(id: string, label: string, noTaxable = false): G9Row {
  return g9Row(id, label, [], { noTaxable });
}

function heading(id: string, label: string): G9Row {
  return { id, label, level: 0, header: true, taxable: null, igst: 0, cgst: 0, sgst: 0, cess: 0, docs: [] };
}

/** Does the voucher post to GST duty ledgers (tax actually charged)? */
function charged(books: Books, voucherId: string): boolean {
  const v = books.voucherById.get(voucherId);
  return Boolean(v?.data.ledgerEntries.some((e) => isGstLedger(books, e.ledgerId)));
}

type ItcClass = 'inputs' | 'capital' | 'services';

function itcClassOf(books: Books, line: GstLine): ItcClass {
  if (line.stockItemId)
    return books.stockItems.get(line.stockItemId)?.data.typeOfSupply === 'services' ? 'services' : 'inputs';
  if (line.ledgerId) {
    const l = books.ledgers.get(line.ledgerId);
    if (books.isUnder(l?.data.groupId, 'Fixed Assets')) return 'capital';
    if (
      books.isUnder(l?.data.groupId, 'Direct Expenses') ||
      books.isUnder(l?.data.groupId, 'Indirect Expenses')
    )
      return 'services';
    if (line.hsn.startsWith('99')) return 'services';
  }
  return 'inputs';
}

/** Split a document's ITC by inputs / capital goods / input services (line taxes). */
function itcSplit(
  books: Books,
  doc: GstDoc,
): Record<ItcClass, { taxable: number; igst: number; cgst: number; sgst: number; cess: number }> {
  const out = {
    inputs: { taxable: 0, igst: 0, cgst: 0, sgst: 0, cess: 0 },
    capital: { taxable: 0, igst: 0, cgst: 0, sgst: 0, cess: 0 },
    services: { taxable: 0, igst: 0, cgst: 0, sgst: 0, cess: 0 },
  };
  for (const l of doc.lines) {
    const c = out[itcClassOf(books, l)];
    c.taxable += l.taxable;
    c.igst += l.igst;
    c.cgst += l.cgst;
    c.sgst += l.sgst;
    c.cess += l.cess;
  }
  // Tax not spread over lines (e.g. cess on the invoice) stays with inputs.
  for (const h of HEADS) {
    const spread = out.inputs[h] + out.capital[h] + out.services[h];
    out.inputs[h] += doc[h] - spread;
  }
  for (const c of Object.values(out)) {
    c.taxable = round2(c.taxable);
    for (const h of HEADS) c[h] = round2(c[h]);
  }
  return out;
}

/**
 * GSTR-9 for the financial year [from, to]. `portal` = the stored GSTR-2A/2B records
 * (Table 8A uses GSTR-2B, else GSTR-2A, of the year's periods).
 */
export function gstr9(
  books: Books,
  from: ISODate,
  to: ISODate,
  portal: TallyRecord<'gstPortal'>[] = [],
): Gstr9 {
  const key = `gstr9|${from}|${to}|${portal.map((r) => r.id).join(',')}`;
  return memo(books, key, () => {
    const docs = gstDocs(books, from, to);
    const t4: Record<string, G9Doc[]> = { a: [], b: [], c: [], d: [], i: [], j: [] };
    const t5: Record<string, G9Doc[]> = { a: [], b: [], d: [], e: [], f: [], h: [], i: [] };
    const t6 = {
      bi: [] as G9Doc[],
      bc: [] as G9Doc[],
      bs: [] as G9Doc[],
      ei: [] as G9Doc[],
      ec: [] as G9Doc[],
      f: [] as G9Doc[],
    };
    const t7h: G9Doc[] = [];

    for (const d of docs) {
      if (d.direction === 'outward') {
        const zeroRated = d.isExport || d.isSez;
        const paid = !zeroRated || charged(books, d.voucherId);
        const hasTax = d.taxable !== 0 || d.tax !== 0;
        if (d.note) {
          const list4 = d.note === 'credit' ? t4.i! : t4.j!;
          const list5 = d.note === 'credit' ? t5.h! : t5.i!;
          if (hasTax) {
            if (!d.registered && !zeroRated) {
              // B2C notes are reported net in 4A (as in GSTR-1 B2CS).
              t4.a!.push(g9Doc(d, d.note === 'credit' ? -1 : 1, d.taxable));
            } else if (paid) list4.push(g9Doc(d, 1, d.taxable));
            else list5.push(g9Doc(d, 1, d.taxable, false));
          }
          const nil = d.nilRated + d.exempt + d.nonGst;
          if (nil) list5.push(g9Doc(d, 1, nil, false));
          continue;
        }
        if (hasTax) {
          if (d.isExport) (paid ? t4.c! : t5.a!).push(g9Doc(d, 1, d.taxable, paid));
          else if (d.isSez) (paid ? t4.d! : t5.b!).push(g9Doc(d, 1, d.taxable, paid));
          else if (d.registered) t4.b!.push(g9Doc(d, 1, d.taxable));
          else t4.a!.push(g9Doc(d, 1, d.taxable));
        }
        if (d.exempt) t5.d!.push(g9Doc(d, 1, d.exempt, false));
        if (d.nilRated) t5.e!.push(g9Doc(d, 1, d.nilRated, false));
        if (d.nonGst) t5.f!.push(g9Doc(d, 1, d.nonGst, false));
        continue;
      }
      // Inward: ITC.
      if (d.tax === 0) continue;
      if (d.note) {
        t7h.push(g9Doc(d, 1, d.taxable));
        continue;
      }
      const split = itcSplit(books, d);
      const imported = d.isExport || d.isSez;
      if (imported) {
        if (split.inputs.igst || split.inputs.cess || split.inputs.cgst || split.inputs.sgst)
          t6.ei.push(g9Doc(d, 1, split.inputs.taxable, true, split.inputs));
        if (split.capital.igst || split.capital.cess || split.capital.cgst || split.capital.sgst)
          t6.ec.push(g9Doc(d, 1, split.capital.taxable, true, split.capital));
        if (split.services.igst || split.services.cess || split.services.cgst || split.services.sgst)
          t6.f.push(g9Doc(d, 1, split.services.taxable, true, split.services));
        continue;
      }
      const any = (c: { igst: number; cgst: number; sgst: number; cess: number }) =>
        c.igst || c.cgst || c.sgst || c.cess;
      if (any(split.inputs)) t6.bi.push(g9Doc(d, 1, split.inputs.taxable, true, split.inputs));
      if (any(split.capital)) t6.bc.push(g9Doc(d, 1, split.capital.taxable, true, split.capital));
      if (any(split.services)) t6.bs.push(g9Doc(d, 1, split.services.taxable, true, split.services));
    }

    /* ---- Pt II: Table 4 */
    const r4a = g9Row('4A', 'A. Supplies made to un-registered persons (B2C)', t4.a!);
    const r4b = g9Row('4B', 'B. Supplies made to registered persons (B2B)', t4.b!);
    const r4c = g9Row(
      '4C',
      'C. Zero rated supply (Export) on payment of tax (except supplies to SEZs)',
      t4.c!,
    );
    const r4d = g9Row('4D', 'D. Supply to SEZs on payment of tax', t4.d!);
    const r4e = zero('4E', 'E. Deemed Exports');
    const r4f = zero('4F', 'F. Advances on which tax has been paid but invoice has not been issued');
    const r4g = zero('4G', 'G. Inward supplies on which tax is to be paid on reverse charge basis');
    const r4h = g9Calc('4H', 'H. Sub-total (A to G above)', [
      [r4a, 1],
      [r4b, 1],
      [r4c, 1],
      [r4d, 1],
      [r4e, 1],
      [r4f, 1],
      [r4g, 1],
    ]);
    const r4i = g9Row(
      '4I',
      'I. Credit Notes issued in respect of transactions specified in (B) to (E) above (-)',
      t4.i!,
    );
    const r4j = g9Row(
      '4J',
      'J. Debit Notes issued in respect of transactions specified in (B) to (E) above (+)',
      t4.j!,
    );
    const r4k = zero('4K', 'K. Supplies / tax declared through Amendments (+)');
    const r4l = zero('4L', 'L. Supplies / tax reduced through Amendments (-)');
    const r4m = g9Calc('4M', 'M. Sub-total (I to L above)', [
      [r4i, -1],
      [r4j, 1],
      [r4k, 1],
      [r4l, -1],
    ]);
    const r4n = g9Calc('4N', 'N. Supplies and advances on which tax is to be paid (H + M) above', [
      [r4h, 1],
      [r4m, 1],
    ]);

    /* ---- Table 5 */
    const r5a = g9Row('5A', 'A. Zero rated supply (Export) without payment of tax', t5.a!);
    const r5b = g9Row('5B', 'B. Supply to SEZs without payment of tax', t5.b!);
    const r5c = zero('5C', 'C. Supplies on which tax is to be paid by the recipient on reverse charge basis');
    const r5d = g9Row('5D', 'D. Exempted', t5.d!);
    const r5e = g9Row('5E', 'E. Nil Rated', t5.e!);
    const r5f = g9Row('5F', 'F. Non-GST supply (includes "no supply")', t5.f!);
    const r5g = g9Calc('5G', 'G. Sub-total (A to F above)', [
      [r5a, 1],
      [r5b, 1],
      [r5c, 1],
      [r5d, 1],
      [r5e, 1],
      [r5f, 1],
    ]);
    const r5h = g9Row(
      '5H',
      'H. Credit Notes issued in respect of transactions specified in A to F above (-)',
      t5.h!,
    );
    const r5i = g9Row(
      '5I',
      'I. Debit Notes issued in respect of transactions specified in A to F above (+)',
      t5.i!,
    );
    const r5j = zero('5J', 'J. Supplies declared through Amendments (+)');
    const r5k = zero('5K', 'K. Supplies reduced through Amendments (-)');
    const r5l = g9Calc('5L', 'L. Sub-Total (H to K above)', [
      [r5h, -1],
      [r5i, 1],
      [r5j, 1],
      [r5k, -1],
    ]);
    const r5m = g9Calc('5M', 'M. Turnover on which tax is not to be paid (G + L above)', [
      [r5g, 1],
      [r5l, 1],
    ]);
    const r5n = g9Calc('5N', 'N. Total Turnover (including advances) (4N + 5M - 4G above)', [
      [r4n, 1],
      [r5m, 1],
      [r4g, -1],
    ]);

    /* ---- Pt III: Table 6 */
    const nt = { noTaxable: true };
    const g3 = gstr3b(books, from, to);
    const row4a = g3.rows.find((r) => r.id === '4A');
    const r6a: G9Row = {
      ...heading(
        '6A',
        'A. Total amount of input tax credit availed through FORM GSTR-3B (sum total of Table 4A of FORM GSTR-3B)',
      ),
      level: 1,
      header: false,
      igst: row4a?.igst ?? 0,
      cgst: row4a?.cgst ?? 0,
      sgst: row4a?.sgst ?? 0,
      cess: row4a?.cess ?? 0,
      docs: (row4a?.docs ?? []).map((s) => ({
        doc: s.doc,
        sign: s.sign,
        taxable: Math.abs(s.taxable),
        igst: Math.abs(s.igst),
        cgst: Math.abs(s.cgst),
        sgst: Math.abs(s.sgst),
        cess: Math.abs(s.cess),
      })),
    };
    const r6bH = {
      ...heading(
        '6B',
        'B. Inward supplies (other than imports and inward supplies liable to reverse charge but includes services received from SEZs)',
      ),
      level: 1,
    };
    const r6bi = g9Row('6Bi', 'Inputs', t6.bi, { ...nt, level: 2 });
    const r6bc = g9Row('6Bc', 'Capital Goods', t6.bc, { ...nt, level: 2 });
    const r6bs = g9Row('6Bs', 'Input Services', t6.bs, { ...nt, level: 2 });
    const r6c = zero(
      '6C',
      'C. Inward supplies received from unregistered persons liable to reverse charge (other than B above) on which tax is paid & ITC availed',
      true,
    );
    const r6d = zero(
      '6D',
      'D. Inward supplies received from registered persons liable to reverse charge (other than B above) on which tax is paid and ITC availed',
      true,
    );
    const r6eH = { ...heading('6E', 'E. Import of goods (including supplies from SEZs)'), level: 1 };
    const r6ei = g9Row('6Ei', 'Inputs', t6.ei, { ...nt, level: 2 });
    const r6ec = g9Row('6Ec', 'Capital Goods', t6.ec, { ...nt, level: 2 });
    const r6f = g9Row('6F', 'F. Import of services (excluding inward supplies from SEZs)', t6.f, nt);
    const r6g = zero('6G', 'G. Input Tax credit received from ISD', true);
    const r6h = zero(
      '6H',
      'H. Amount of ITC reclaimed (other than B above) under the provisions of the Act',
      true,
    );
    const r6i = g9Calc(
      '6I',
      'I. Sub-total (B to H above)',
      [
        [r6bi, 1],
        [r6bc, 1],
        [r6bs, 1],
        [r6c, 1],
        [r6d, 1],
        [r6ei, 1],
        [r6ec, 1],
        [r6f, 1],
        [r6g, 1],
        [r6h, 1],
      ],
      nt,
    );
    const r6j = g9Calc(
      '6J',
      'J. Difference (I - A above)',
      [
        [r6i, 1],
        [r6a, -1],
      ],
      nt,
    );
    const r6k = zero('6K', 'K. Transition Credit through TRAN-I (including revisions if any)', true);
    const r6l = zero('6L', 'L. Transition Credit through TRAN-II', true);
    const r6m = zero('6M', 'M. Any other ITC availed but not specified above', true);
    const r6n = g9Calc(
      '6N',
      'N. Sub-total (K to M above)',
      [
        [r6k, 1],
        [r6l, 1],
        [r6m, 1],
      ],
      nt,
    );
    const r6o = g9Calc(
      '6O',
      'O. Total ITC availed (I + N above)',
      [
        [r6i, 1],
        [r6n, 1],
      ],
      nt,
    );

    /* ---- Table 7 */
    const r7 = [
      zero('7A', 'A. As per Rule 37', true),
      zero('7B', 'B. As per Rule 39', true),
      zero('7C', 'C. As per Rule 42', true),
      zero('7D', 'D. As per Rule 43', true),
      zero('7E', 'E. As per section 17(5)', true),
      zero('7F', 'F. Reversal of TRAN-I credit', true),
      zero('7G', 'G. Reversal of TRAN-II credit', true),
      g9Row('7H', 'H. Other reversals (credit notes received from suppliers)', t7h, nt),
    ];
    const r7i = g9Calc(
      '7I',
      'I. Total ITC Reversed (Sum of A to H above)',
      r7.map((r) => [r, 1] as [G9Row, 1]),
      nt,
    );
    const r7j = g9Calc(
      '7J',
      'J. Net ITC Available for Utilization (6O - 7I)',
      [
        [r6o, 1],
        [r7i, -1],
      ],
      nt,
    );

    /* ---- Table 8 */
    const fyLines2b = portalLines(portal, 'GSTR-2B', from, to);
    const fyLines = fyLines2b.length ? fyLines2b : portalLines(portal, 'GSTR-2A', from, to);
    const itcSource: Gstr9['itcSource'] = fyLines2b.length ? 'GSTR-2B' : fyLines.length ? 'GSTR-2A' : '';
    const h8a = emptyHeads();
    for (const l of fyLines) {
      if (l.itcAvailable === false || l.reverseCharge) continue;
      for (const h of HEADS) h8a[h] += l.sign * l[h];
    }
    const r8a: G9Row = {
      id: '8A',
      label: `A. ITC as per GSTR-2B (Table 3 & 5 thereof)${itcSource === 'GSTR-2A' ? ' — from GSTR-2A' : ''}`,
      level: 1,
      taxable: null,
      ...roundHeads(h8a),
      docs: [],
      note: itcSource ? undefined : 'GSTR-2B not imported',
    };
    const r8b = g9Calc(
      '8B',
      'B. ITC as per sum total of 6(B) and 6(H) above',
      [
        [r6bi, 1],
        [r6bc, 1],
        [r6bs, 1],
        [r6h, 1],
      ],
      nt,
    );
    const r8c = zero(
      '8C',
      'C. ITC on inward supplies (other than imports and inward supplies liable to reverse charge but includes services received from SEZs) received during the financial year but availed in the next financial year',
      true,
    );
    const r8d = g9Calc(
      '8D',
      'D. Difference [A-(B+C)]',
      [
        [r8a, 1],
        [r8b, -1],
        [r8c, -1],
      ],
      nt,
    );
    const r8e = zero('8E', 'E. ITC available but not availed', true);
    const r8f = zero('8F', 'F. ITC available but ineligible', true);
    const r8g = g9Calc(
      '8G',
      'G. IGST paid on import of goods (including supplies from SEZ)',
      [
        [r6ei, 1],
        [r6ec, 1],
      ],
      nt,
    );
    const r8h = g9Calc(
      '8H',
      'H. IGST credit availed on import of goods (as per 6(E) above)',
      [
        [r6ei, 1],
        [r6ec, 1],
      ],
      nt,
    );
    const r8i = g9Calc(
      '8I',
      'I. Difference (G-H)',
      [
        [r8g, 1],
        [r8h, -1],
      ],
      nt,
    );
    const r8j = zero('8J', 'J. ITC available but not availed on import of goods (Equal to I)', true);
    const r8k = g9Calc(
      '8K',
      'K. Total ITC to be lapsed in current financial year (E + F + J)',
      [
        [r8e, 1],
        [r8f, 1],
        [r8j, 1],
      ],
      nt,
    );

    /* ---- Pt IV: Table 9 (month by month, ITC carried forward like the GSTR-3B set-off) */
    const pay: Record<keyof TaxHeads, G9Payment> = {
      igst: {
        head: 'igst',
        label: 'Integrated Tax',
        payable: 0,
        cash: 0,
        byIgst: 0,
        byCgst: 0,
        bySgst: 0,
        byCess: 0,
      },
      cgst: {
        head: 'cgst',
        label: 'Central Tax',
        payable: 0,
        cash: 0,
        byIgst: 0,
        byCgst: 0,
        bySgst: 0,
        byCess: 0,
      },
      sgst: {
        head: 'sgst',
        label: 'State/UT Tax',
        payable: 0,
        cash: 0,
        byIgst: 0,
        byCgst: 0,
        bySgst: 0,
        byCess: 0,
      },
      cess: { head: 'cess', label: 'Cess', payable: 0, cash: 0, byIgst: 0, byCgst: 0, bySgst: 0, byCess: 0 },
    };
    let carry = emptyHeads();
    for (const m of monthsOfPeriod(from, to)) {
      const g = gstr3b(books, m.from, m.to);
      const avail = {
        igst: carry.igst + g.itc.igst,
        cgst: carry.cgst + g.itc.cgst,
        sgst: carry.sgst + g.itc.sgst,
        cess: carry.cess + g.itc.cess,
      };
      const s = setOff(g.liability, avail);
      for (const p of s.payment) {
        const t = pay[p.head];
        t.payable += p.payable;
        t.cash += p.cash;
        t.byIgst += p.byIgst;
        t.byCgst += p.byCgst;
        t.bySgst += p.bySgst;
        t.byCess += p.byCess;
      }
      // Negative ITC (more notes than invoices) is not carried.
      carry = {
        igst: Math.max(0, s.balance.igst),
        cgst: Math.max(0, s.balance.cgst),
        sgst: Math.max(0, s.balance.sgst),
        cess: Math.max(0, s.balance.cess),
      };
    }
    const table9: G9Payment[] = [
      ...Object.values(pay).map((p) => ({
        ...p,
        payable: round2(p.payable),
        cash: round2(p.cash),
        byIgst: round2(p.byIgst),
        byCgst: round2(p.byCgst),
        bySgst: round2(p.bySgst),
        byCess: round2(p.byCess),
      })),
      ...(['interest', 'fee', 'penalty', 'other'] as const).map((h) => ({
        head: h,
        label:
          h === 'interest' ? 'Interest' : h === 'fee' ? 'Late fee' : h === 'penalty' ? 'Penalty' : 'Other',
        payable: 0,
        cash: 0,
        byIgst: 0,
        byCgst: 0,
        bySgst: 0,
        byCess: 0,
      })),
    ];

    const parts: G9Part[] = [
      {
        id: 'II',
        title: 'Pt. II Details of Outward and inward supplies made during the financial year',
        rows: [
          heading(
            '4',
            '4 Details of advances, inward and outward supplies made during the financial year on which tax is payable',
          ),
          r4a,
          r4b,
          r4c,
          r4d,
          r4e,
          r4f,
          r4g,
          r4h,
          r4i,
          r4j,
          r4k,
          r4l,
          r4m,
          r4n,
          heading(
            '5',
            '5 Details of Outward supplies made during the financial year on which tax is not payable',
          ),
          r5a,
          r5b,
          r5c,
          r5d,
          r5e,
          r5f,
          r5g,
          r5h,
          r5i,
          r5j,
          r5k,
          r5l,
          r5m,
          r5n,
        ],
      },
      {
        id: 'III',
        title: 'Pt. III Details of ITC for the financial year',
        rows: [
          heading('6', '6 Details of ITC availed during the financial year'),
          r6a,
          r6bH,
          r6bi,
          r6bc,
          r6bs,
          r6c,
          r6d,
          r6eH,
          r6ei,
          r6ec,
          r6f,
          r6g,
          r6h,
          r6i,
          r6j,
          r6k,
          r6l,
          r6m,
          r6n,
          r6o,
          heading('7', '7 Details of ITC Reversed and Ineligible ITC for the financial year'),
          ...r7,
          r7i,
          r7j,
          heading('8', '8 Other ITC related information'),
          r8a,
          r8b,
          r8c,
          r8d,
          r8e,
          r8f,
          r8g,
          r8h,
          r8i,
          r8j,
          r8k,
        ],
      },
    ];
    return {
      from,
      to,
      parts,
      table9,
      hsnOutward: hsnSummary(books, from, to, 'outward'),
      hsnInward: hsnSummary(books, from, to, 'inward'),
      itcSource,
    };
  });
}

/* ============================================================= e-Way Bill */

export const EWAY_THRESHOLD = 50000;

export type EwayStatus = 'generated' | 'pending' | 'not-applicable';

export const EWAY_STATUS_LABELS: Record<EwayStatus, string> = {
  generated: 'e-Way Bill Generated',
  pending: 'e-Way Bill Pending',
  'not-applicable': 'Not Applicable',
};

/** Bases that are GST documents (engine/gst-reports.ts classifies them). */
const GST_DOC_BASES: ReadonlySet<VoucherBase> = new Set<VoucherBase>([
  'Sales',
  'Purchase',
  'Credit Note',
  'Debit Note',
]);
const EWAY_BASES: ReadonlySet<VoucherBase> = new Set<VoucherBase>([
  'Sales',
  'Purchase',
  'Credit Note',
  'Debit Note',
  'Delivery Note',
  'Receipt Note',
  'Rejections In',
  'Rejections Out',
]);

export interface EwayItem {
  stockItemId: string;
  name: string;
  description: string;
  hsn: string;
  qty: number;
  uqc: string;
  taxable: number;
  rate: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
}

export interface EwayDoc {
  voucherId: string;
  date: ISODate;
  number: string;
  voucherType: string;
  base: VoucherBase;
  partyId: string | null;
  partyName: string;
  gstin: string;
  supplyType: 'O' | 'I';
  subSupplyType: number;
  subSupplyDesc: string;
  docType: 'INV' | 'CHL' | 'BIL';
  intra: boolean;
  isExport: boolean;
  items: EwayItem[];
  /** Taxable value of the goods. */
  goodsValue: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  /** Goods value + tax on it (what the threshold is compared with). */
  consignmentValue: number;
  invoiceValue: number;
  status: EwayStatus;
  reason: string;
  ewb: NonNullable<Voucher['eWayBill']>;
}

function isGoods(books: Books, stockItemId: string | null): boolean {
  if (!stockItemId) return false;
  const item = books.stockItems.get(stockItemId)?.data;
  if (!item) return false;
  if (item.typeOfSupply === 'services') return false;
  const hsn = item.hsn ?? '';
  return !hsn.startsWith('99');
}

function partyOf(books: Books, v: TallyRecord<'voucher'>): { id: string | null; ledger?: Ledger } {
  const id = v.data.partyLedgerId && books.ledgers.has(v.data.partyLedgerId) ? v.data.partyLedgerId : null;
  return { id, ledger: id ? books.ledgers.get(id)!.data : undefined };
}

/** Classify one voucher for the e-Way Bill register (null when it never needs one). */
export function ewayDocOf(
  books: Books,
  v: TallyRecord<'voucher'>,
  threshold = EWAY_THRESHOLD,
  gstDoc?: GstDoc | null,
): EwayDoc | null {
  const base = books.baseOf(v);
  if (!EWAY_BASES.has(base) || v.data.isCancelled || v.data.isOptional) return null;
  const { id: partyId, ledger } = partyOf(books, v);
  const gstin = (v.data.party?.gstin || ledger?.gstin || '').trim().toUpperCase();
  const regType = v.data.party?.gstRegistrationType ?? ledger?.gstRegistrationType;
  const country = (ledger?.country || v.data.party?.country || 'India').toLowerCase();
  const isExport = regType === 'overseas' || (country !== 'india' && country !== '');
  const items: EwayItem[] = [];
  let intra = true;
  let invoiceValue = 0;
  const doc = gstDoc === undefined ? gstDocOf(books, v) : gstDoc;
  if (doc) {
    intra = doc.intra;
    invoiceValue = doc.invoiceValue;
    doc.lines.forEach((l) => {
      if (!l.stockItemId || !isGoods(books, l.stockItemId)) return;
      const item = books.stockItems.get(l.stockItemId)!.data;
      items.push({
        stockItemId: l.stockItemId,
        name: item.name,
        description: item.description || item.name,
        hsn: l.hsn,
        qty: l.qty,
        uqc: l.uqc,
        taxable: Math.abs(l.taxable),
        rate: l.rate,
        igst: Math.abs(l.igst),
        cgst: Math.abs(l.cgst),
        sgst: Math.abs(l.sgst),
        cess: Math.abs(l.cess),
      });
    });
  } else {
    const pos =
      v.data.party?.placeOfSupply || v.data.party?.state || ledger?.state || stateFromGstin(gstin) || '';
    intra = !isExport && isIntraState(books, pos);
    for (const e of v.data.inventoryEntries) {
      if (!e.stockItemId || !isGoods(books, e.stockItemId)) continue;
      const item = books.stockItems.get(e.stockItemId)!.data;
      const rate = gstRateOf(books, { stockItemId: e.stockItemId, ledgerId: e.ledgerId, amount: e.amount });
      const tax = round2(((e.amount || 0) * rate) / 100);
      const unit = item.unitId ? books.units.get(item.unitId)?.data : undefined;
      items.push({
        stockItemId: e.stockItemId,
        name: item.name,
        description: item.description || item.name,
        hsn: item.hsn || hsnOfItem(books, item),
        qty: e.billedQty ?? e.qty ?? 0,
        uqc: unit?.uqc || (unit ? unit.symbol.toUpperCase() : 'OTH-OTHERS'),
        taxable: round2(e.amount || 0),
        rate,
        igst: intra ? 0 : tax,
        cgst: intra ? round2(tax / 2) : 0,
        sgst: intra ? round2(tax / 2) : 0,
        cess: 0,
      });
    }
  }
  const sum = (k: 'taxable' | 'igst' | 'cgst' | 'sgst' | 'cess') =>
    round2(items.reduce((s, i) => s + i[k], 0));
  const goodsValue = sum('taxable');
  const igst = sum('igst');
  const cgst = sum('cgst');
  const sgst = sum('sgst');
  const cess = sum('cess');
  const consignmentValue = round2(goodsValue + igst + cgst + sgst + cess);
  if (!invoiceValue) invoiceValue = consignmentValue;

  const outward =
    base === 'Sales' || base === 'Delivery Note' || base === 'Debit Note' || base === 'Rejections Out';
  const supplyType: 'O' | 'I' = outward ? 'O' : 'I';
  let subSupplyType = 1;
  let subSupplyDesc = '';
  let docType: EwayDoc['docType'] = 'INV';
  if (base === 'Sales' || base === 'Purchase') {
    subSupplyType = isExport ? (outward ? 3 : 2) : 1;
    docType = igst + cgst + sgst + cess === 0 ? 'BIL' : 'INV';
  } else if (base === 'Credit Note' || base === 'Rejections In') {
    subSupplyType = 7;
    docType = 'CHL';
  } else {
    subSupplyType = 8;
    docType = 'CHL';
    subSupplyDesc = base === 'Debit Note' || base === 'Rejections Out' ? 'Purchase Return' : base;
  }

  const ewb = v.data.eWayBill ?? {};
  let status: EwayStatus;
  let reason = '';
  if (ewb.number) status = 'generated';
  else if (!items.length) {
    status = 'not-applicable';
    reason = 'No goods (services / ledgers only)';
  } else if (consignmentValue < threshold) {
    status = 'not-applicable';
    reason = 'Below the threshold limit';
  } else status = 'pending';

  return {
    voucherId: v.id,
    date: v.data.date,
    number: v.data.number,
    voucherType: books.voucherTypeName(v),
    base,
    partyId,
    partyName: ledger?.name || v.data.party?.name || books.particularsOf(v),
    gstin,
    supplyType,
    subSupplyType,
    subSupplyDesc,
    docType,
    intra,
    isExport,
    items,
    goodsValue,
    igst,
    cgst,
    sgst,
    cess,
    consignmentValue,
    invoiceValue: round2(invoiceValue),
    status,
    reason,
    ewb,
  };
}

function hsnOfItem(books: Books, item: StockItem): string {
  let gid = item.groupId;
  const seen = new Set<string>();
  while (gid && !seen.has(gid)) {
    seen.add(gid);
    const g = books.stockGroups.get(gid);
    if (g?.data.hsn) return g.data.hsn;
    gid = g?.data.parentId ?? null;
  }
  return '';
}

/** e-Way Bill register of a period. */
export function ewayDocs(books: Books, from: ISODate, to: ISODate, threshold = EWAY_THRESHOLD): EwayDoc[] {
  return memo(books, `eway|${from}|${to}|${threshold}`, () => {
    const out: EwayDoc[] = [];
    // Re-use the GST documents GSTR-1 / 3B already classified for this period.
    const docs = new Map(gstDocs(books, from, to).map((d) => [d.voucherId, d]));
    for (const v of books.vouchersIn(from, to, EWAY_BASES)) {
      const d = ewayDocOf(
        books,
        v,
        threshold,
        docs.get(v.id) ?? (GST_DOC_BASES.has(books.baseOf(v)) ? undefined : null),
      );
      if (d) out.push(d);
    }
    return out;
  });
}

/** Days an e-Way Bill is valid: 1 day per 200 km (regular cargo), at least 1. */
export function ewayValidUpto(date: ISODate, distanceKm: number | undefined | null): ISODate {
  const days = Math.max(1, Math.ceil(Math.max(0, distanceKm ?? 0) / 200));
  return addDays(date, days);
}

interface Place {
  gstin: string;
  name: string;
  addr1: string;
  addr2: string;
  place: string;
  pincode: string;
  stateCode: string;
}

function addressLines(address: string | undefined | null): string[] {
  return str(address)
    .split(/\r?\n|,\s*(?=\S)/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function companyPlace(books: Books): Place {
  const c = books.data;
  const lines = addressLines(c.address);
  return {
    gstin: (c.gstin || '').toUpperCase(),
    name: c.mailingName || c.name,
    addr1: lines[0] ?? '',
    addr2: lines.slice(1, -1).join(', '),
    place: lines[lines.length - 1] ?? c.state ?? '',
    pincode: str(c.pincode),
    stateCode: stateCodeOf(c.state) || str(c.gstin).slice(0, 2),
  };
}

function partyPlace(books: Books, v: TallyRecord<'voucher'>): Place {
  const { ledger } = partyOf(books, v);
  const p = v.data.party ?? {};
  const gstin = (p.gstin || ledger?.gstin || '').toUpperCase();
  const lines = addressLines(p.address || ledger?.address);
  const state = p.state || ledger?.state || stateFromGstin(gstin) || '';
  return {
    gstin,
    name: ledger?.mailingName || p.name || ledger?.name || '',
    addr1: lines[0] ?? '',
    addr2: lines.slice(1, -1).join(', '),
    place: v.data.dispatch?.destination || lines[lines.length - 1] || state,
    pincode: str(ledger?.pincode),
    stateCode: stateCodeOf(state) || gstin.slice(0, 2),
  };
}

/** Data an e-Way Bill needs that is missing (empty → ready to export). */
export function ewayIssues(books: Books, d: EwayDoc): string[] {
  const v = books.voucherById.get(d.voucherId);
  if (!v) return ['Voucher not found'];
  const issues: string[] = [];
  const c = companyPlace(books);
  if (!GSTIN_PATTERN.test(c.gstin)) issues.push('Company GSTIN/UIN is not specified or invalid');
  if (!/^[1-9]\d{5}$/.test(c.pincode)) issues.push('Company pincode is not specified');
  const p = partyPlace(books, v);
  if (!d.isExport) {
    if (!/^[1-9]\d{5}$/.test(p.pincode))
      issues.push(`Pincode of ${d.partyName || 'the party'} is not specified`);
    if (!p.stateCode) issues.push(`State of ${d.partyName || 'the party'} is not specified`);
    if (p.gstin && !GSTIN_PATTERN.test(p.gstin)) issues.push(`GSTIN/UIN of ${d.partyName} is invalid`);
  }
  for (const i of d.items) if (!/^\d{4,8}$/.test(i.hsn)) issues.push(`HSN/SAC of ${i.name} is not specified`);
  if (!d.ewb.distance || d.ewb.distance <= 0) issues.push('Approximate distance (km) is not specified');
  if (d.ewb.vehicleNo && !/^[A-Z0-9]{6,15}$/.test(d.ewb.vehicleNo.replace(/[\s-]/g, '').toUpperCase()))
    issues.push('Vehicle number is invalid');
  if (d.ewb.transporterId && !/^[0-9A-Z]{15}$/.test(d.ewb.transporterId.toUpperCase()))
    issues.push('Transporter ID must be 15 characters');
  return issues;
}

const TRANS_MODE: Record<NonNullable<NonNullable<Voucher['eWayBill']>['mode']>, number> = {
  road: 1,
  rail: 2,
  air: 3,
  ship: 4,
};

/** NIC e-Way Bill bulk-generation JSON (version 1.0.0621). */
export function ewayBillJson(
  books: Books,
  docs: EwayDoc[],
): { version: string; billLists: Record<string, unknown>[] } {
  const c = companyPlace(books);
  const billLists = docs.map((d) => {
    const v = books.voucherById.get(d.voucherId)!;
    const p = partyPlace(books, v);
    const outward = d.supplyType === 'O';
    const from = outward ? c : p;
    const to = outward ? p : c;
    const urp = (x: Place) => (x.gstin && GSTIN_PATTERN.test(x.gstin) ? x.gstin : 'URP');
    const exportTo = d.isExport && outward;
    const importFrom = d.isExport && !outward;
    const pin = (x: string) => (/^\d{6}$/.test(x) ? Number(x) : 999999);
    const code = (x: string) => Number(x) || 99;
    const ewb = d.ewb;
    const mainHsn = [...d.items].sort((a, b) => b.taxable - a.taxable)[0]?.hsn ?? '';
    return {
      userGstin: c.gstin,
      supplyType: d.supplyType,
      subSupplyType: d.subSupplyType,
      subSupplyDesc: d.subSupplyDesc,
      docType: d.docType,
      docNo: d.number,
      docDate: nicDate(d.date),
      transType: 1,
      fromGstin: importFrom ? 'URP' : urp(from),
      fromTrdName: from.name,
      fromAddr1: from.addr1,
      fromAddr2: from.addr2,
      fromPlace: from.place,
      fromPincode: importFrom ? 999999 : pin(from.pincode),
      fromStateCode: importFrom ? 99 : code(from.stateCode),
      actualFromStateCode: importFrom ? code(c.stateCode) : code(from.stateCode),
      toGstin: exportTo ? 'URP' : urp(to),
      toTrdName: to.name,
      toAddr1: to.addr1,
      toAddr2: to.addr2,
      toPlace: to.place,
      toPincode: exportTo ? 999999 : pin(to.pincode),
      toStateCode: exportTo ? 99 : code(to.stateCode),
      actualToStateCode: exportTo ? code(c.stateCode) : code(to.stateCode),
      totalValue: d.goodsValue,
      cgstValue: d.cgst,
      sgstValue: d.sgst,
      igstValue: d.igst,
      cessValue: d.cess,
      TotNonAdvolVal: 0,
      OthValue: round2(Math.max(0, d.invoiceValue - d.consignmentValue)),
      totInvValue: Math.max(d.invoiceValue, d.consignmentValue),
      transMode: TRANS_MODE[ewb.mode ?? 'road'],
      transDistance: Math.round(ewb.distance ?? 0),
      transporterName: ewb.transporterName ?? '',
      transporterId: (ewb.transporterId ?? '').toUpperCase(),
      transDocNo: '',
      transDocDate: '',
      vehicleNo: (ewb.vehicleNo ?? '').replace(/[\s-]/g, '').toUpperCase(),
      vehicleType: 'R',
      mainHsnCode: Number(mainHsn) || 0,
      itemList: d.items.map((i, n) => ({
        itemNo: n + 1,
        productName: i.name,
        productDesc: i.description,
        hsnCode: Number(i.hsn) || 0,
        quantity: roundTo(i.qty, 3),
        qtyUnit: uqcCode(i.uqc),
        taxableAmount: i.taxable,
        sgstRate: d.intra ? i.rate / 2 : 0,
        cgstRate: d.intra ? i.rate / 2 : 0,
        igstRate: d.intra ? 0 : i.rate,
        cessRate: 0,
        cessNonAdvol: 0,
      })),
    };
  });
  return { version: '1.0.0621', billLists };
}

/* ============================================================= e-Invoice */

export type EinvStatus = 'generated' | 'pending' | 'cancelled';

export const EINV_STATUS_LABELS: Record<EinvStatus, string> = {
  generated: 'IRN Generated',
  pending: 'IRN Pending',
  cancelled: 'IRN Cancelled',
};

export type SupTyp = 'B2B' | 'SEZWP' | 'SEZWOP' | 'EXPWP' | 'EXPWOP' | 'DEXP';

export interface EinvDoc {
  voucherId: string;
  date: ISODate;
  number: string;
  voucherType: string;
  base: VoucherBase;
  typ: 'INV' | 'CRN' | 'DBN';
  supTyp: SupTyp;
  doc: GstDoc;
  partyName: string;
  gstin: string;
  taxable: number;
  tax: number;
  invoiceValue: number;
  status: EinvStatus;
  irn: string;
  ackNo: string;
  ackDate: ISODate | '';
}

/** e-Invoicing applies to a regular / SEZ GST registration with a valid GSTIN. */
export function einvoiceApplicable(books: Books): boolean {
  const c = books.data;
  return (
    Boolean(c.features.gst) &&
    (c.gstRegistrationType === 'regular' || c.gstRegistrationType === 'sez') &&
    GSTIN_PATTERN.test((c.gstin || '').toUpperCase())
  );
}

/** B2B / SEZ / export Sales, Credit Notes and Debit Notes of a period. */
export function einvoiceDocs(books: Books, from: ISODate, to: ISODate): EinvDoc[] {
  return memo(books, `einv|${from}|${to}`, () => {
    const out: EinvDoc[] = [];
    for (const d of gstDocs(books, from, to)) {
      if (d.direction !== 'outward') continue;
      if (!d.registered && !d.isExport && !d.isSez) continue;
      const v = books.voucherById.get(d.voucherId);
      if (!v) continue;
      const paid = charged(books, d.voucherId);
      const supTyp: SupTyp = d.isSez
        ? paid
          ? 'SEZWP'
          : 'SEZWOP'
        : d.isExport
          ? paid
            ? 'EXPWP'
            : 'EXPWOP'
          : 'B2B';
      const e = v.data.eInvoice ?? {};
      const status: EinvStatus = e.irn ? (e.cancelled ? 'cancelled' : 'generated') : 'pending';
      out.push({
        voucherId: d.voucherId,
        date: d.date,
        number: d.number,
        voucherType: d.voucherType,
        base: d.base,
        typ: d.base === 'Credit Note' ? 'CRN' : d.base === 'Debit Note' ? 'DBN' : 'INV',
        supTyp,
        doc: d,
        partyName: d.partyName,
        gstin: d.gstin,
        taxable: round2(d.taxable + d.nilRated + d.exempt + d.nonGst),
        tax: d.tax,
        invoiceValue: d.invoiceValue,
        status,
        irn: e.irn ?? '',
        ackNo: e.ackNo ?? '',
        ackDate: e.ackDate ?? '',
      });
    }
    return out;
  });
}

const DOC_NO = /^[1-9A-Za-z][A-Za-z0-9/-]{0,15}$/;

/** Data an e-Invoice needs that is missing (empty → ready to export). */
export function einvoiceIssues(books: Books, e: EinvDoc): string[] {
  const v = books.voucherById.get(e.voucherId);
  if (!v) return ['Voucher not found'];
  const issues: string[] = [];
  const c = companyPlace(books);
  if (!GSTIN_PATTERN.test(c.gstin)) issues.push('Company GSTIN/UIN is not specified or invalid');
  if (!/^[1-9]\d{5}$/.test(c.pincode)) issues.push('Company pincode is not specified');
  if (!c.addr1) issues.push('Company address is not specified');
  if (!DOC_NO.test(e.number))
    issues.push(
      'Document number must be 1-16 characters (letters, digits, / and -), not starting with 0, / or -',
    );
  const p = partyPlace(books, v);
  if (!e.doc.isExport) {
    if (!GSTIN_PATTERN.test(p.gstin)) issues.push(`GSTIN/UIN of ${e.partyName} is not specified or invalid`);
    if (!/^[1-9]\d{5}$/.test(p.pincode)) issues.push(`Pincode of ${e.partyName} is not specified`);
  }
  if (!p.addr1) issues.push(`Address of ${e.partyName} is not specified`);
  if (!e.doc.lines.length) issues.push('No items or taxable ledgers in the invoice');
  for (const l of e.doc.lines)
    if (!/^\d{4,8}$/.test(l.hsn)) issues.push(`HSN/SAC of ${l.description || 'a line'} is not specified`);
  return [...new Set(issues)];
}

/** NIC e-Invoice schema INV-01 v1.1 — one object per document (the portal's bulk tool takes the array). */
export function einvoiceJson(books: Books, docs: EinvDoc[]): Record<string, unknown>[] {
  const c = companyPlace(books);
  const co = books.data;
  return docs.map((e) => {
    const v = books.voucherById.get(e.voucherId)!;
    const p = partyPlace(books, v);
    const d = e.doc;
    const invWithItem = v.data.inventoryEntries.filter((x) => x.stockItemId);
    let ass = 0;
    let tc = 0;
    let ts = 0;
    let ti = 0;
    let tces = 0;
    const items = d.lines.map((l, i) => {
      const inv = i < invWithItem.length ? invWithItem[i] : undefined;
      const item = l.stockItemId ? books.stockItems.get(l.stockItemId)?.data : undefined;
      const service = item
        ? item.typeOfSupply === 'services' || l.hsn.startsWith('99')
        : l.hsn.startsWith('99') || l.uqc === 'NA';
      const assAmt = round2(Math.abs(l.taxable));
      const qty = inv ? roundTo(inv.billedQty ?? inv.qty ?? 0, 3) : 1;
      const unitPrice = inv ? roundTo(inv.rate || (qty ? assAmt / qty : assAmt), 3) : assAmt;
      const totAmt = inv ? round2(Math.max(assAmt, qty * unitPrice)) : assAmt;
      const igst = round2(Math.abs(l.igst));
      const cgst = round2(Math.abs(l.cgst));
      const sgst = round2(Math.abs(l.sgst));
      const cess = round2(Math.abs(l.cess));
      ass += assAmt;
      ti += igst;
      tc += cgst;
      ts += sgst;
      tces += cess;
      return {
        SlNo: String(i + 1),
        PrdDesc: l.description,
        IsServc: service ? 'Y' : 'N',
        HsnCd: l.hsn,
        Qty: qty,
        Unit: service ? 'OTH' : uqcCode(l.uqc),
        UnitPrice: unitPrice,
        TotAmt: totAmt,
        Discount: round2(totAmt - assAmt),
        AssAmt: assAmt,
        GstRt: l.rate,
        IgstAmt: igst,
        CgstAmt: cgst,
        SgstAmt: sgst,
        CesRt: 0,
        CesAmt: cess,
        CesNonAdvlAmt: 0,
        StateCesRt: 0,
        StateCesAmt: 0,
        StateCesNonAdvlAmt: 0,
        OthChrg: 0,
        TotItemVal: round2(assAmt + igst + cgst + sgst + cess),
      };
    });
    ass = round2(ass);
    const taxes = round2(ti + tc + ts + tces);
    const total = round2(d.invoiceValue || ass + taxes);
    const diff = round2(total - ass - taxes);
    const rnd = Math.abs(diff) < 1 ? diff : 0;
    const oth = Math.abs(diff) < 1 ? 0 : diff;
    const exp = d.isExport;
    const pos = exp ? '96' : stateCodeOf(d.placeOfSupply) || p.stateCode;
    const body: Record<string, unknown> = {
      Version: '1.1',
      TranDtls: { TaxSch: 'GST', SupTyp: e.supTyp, RegRev: 'N', EcmGstin: null, IgstOnIntra: 'N' },
      DocDtls: { Typ: e.typ, No: e.number, Dt: nicDate(e.date) },
      SellerDtls: {
        Gstin: c.gstin,
        LglNm: c.name,
        TrdNm: co.name,
        Addr1: c.addr1,
        Addr2: c.addr2 || undefined,
        Loc: c.place,
        Pin: Number(c.pincode) || 0,
        Stcd: c.stateCode,
        Ph: (co.phone || co.mobile || '').replace(/\D/g, '') || undefined,
        Em: co.email || undefined,
      },
      BuyerDtls: {
        Gstin: exp ? 'URP' : p.gstin,
        LglNm: p.name || e.partyName,
        TrdNm: e.partyName,
        Pos: pos,
        Addr1: p.addr1,
        Addr2: p.addr2 || undefined,
        Loc: p.place,
        Pin: exp ? 999999 : Number(p.pincode) || 0,
        Stcd: exp ? '96' : p.stateCode,
      },
      ItemList: items,
      ValDtls: {
        AssVal: ass,
        CgstVal: round2(tc),
        SgstVal: round2(ts),
        IgstVal: round2(ti),
        CesVal: round2(tces),
        StCesVal: 0,
        Discount: 0,
        OthChrg: oth,
        RndOffAmt: rnd,
        TotInvVal: total,
      },
    };
    if (v.data.reference && (e.typ === 'CRN' || e.typ === 'DBN')) {
      body.RefDtls = {
        PrecDocDtls: [{ InvNo: v.data.reference, InvDt: nicDate(v.data.referenceDate || v.data.date) }],
      };
    }
    if (exp) body.ExpDtls = { RefClm: 'N' };
    return JSON.parse(JSON.stringify(body)) as Record<string, unknown>;
  });
}

/* ========================================================= GST rate setup */

export type RateSource = 'item' | 'group' | 'ledger' | 'company';

export interface RateInfo {
  rate: number | null;
  hsn: string;
  taxability: Taxability | '';
  source: RateSource;
  /** "Stock Item", "Stock Group: Fabric", "Ledger", "As per Company". */
  sourceLabel: string;
}

function hasRate<T extends { gstApplicable?: boolean; gstRate?: number | null }>(
  x: T | undefined,
): x is T & { gstRate: number } {
  return Boolean(x && x.gstApplicable && x.gstRate !== undefined && x.gstRate !== null);
}

/** Unsaved HSN / rate edits by record id (GST Rate Setup shows them before Ctrl+A saves). */
export type RateEdits = ReadonlyMap<string, RateEdit>;

function withEdit<T extends StockItem | StockGroup | Ledger>(id: string, data: T, edits?: RateEdits): T {
  const e = edits?.get(id);
  return e ? applyRateEdit(data, e) : data;
}

/** Effective GST details of a stock group (walking up its parents). */
export function groupRateInfo(books: Books, groupId: string, edits?: RateEdits): RateInfo {
  let gid: string | null = groupId;
  const seen = new Set<string>();
  let hsn = '';
  while (gid && !seen.has(gid)) {
    seen.add(gid);
    const rec: TallyRecord<'stockGroup'> | undefined = books.stockGroups.get(gid);
    if (!rec) break;
    const g: StockGroup = withEdit(gid, rec.data, edits);
    if (!hsn && g.hsn) hsn = g.hsn;
    if (hasRate(g)) {
      return {
        rate: g.gstRate,
        hsn: hsn || g.hsn || '',
        taxability: g.gstRate > 0 ? 'taxable' : 'nil-rated',
        source: 'group',
        sourceLabel: gid === groupId ? 'Stock Group' : `Stock Group: ${g.name}`,
      };
    }
    gid = g.parentId;
  }
  return { rate: null, hsn, taxability: '', source: 'company', sourceLabel: 'As per Company' };
}

/** Effective GST details of a stock item (item → stock group → company/ledger). Mirrors engine/gst.ts. */
export function itemRateInfo(books: Books, itemId: string, edits?: RateEdits): RateInfo {
  const rec = books.stockItems.get(itemId);
  if (!rec) return { rate: null, hsn: '', taxability: '', source: 'company', sourceLabel: 'As per Company' };
  const item = withEdit(itemId, rec.data, edits);
  const fromGroup = item.groupId ? groupRateInfo(books, item.groupId, edits) : null;
  const hsn = item.hsn || fromGroup?.hsn || '';
  if (hasRate(item)) {
    return {
      rate: item.gstRate,
      hsn,
      taxability: item.taxability ?? (item.gstRate > 0 ? 'taxable' : 'nil-rated'),
      source: 'item',
      sourceLabel: 'Stock Item',
    };
  }
  if (fromGroup && fromGroup.source === 'group') {
    const g = books.stockGroups.get(item.groupId!)!;
    return {
      ...fromGroup,
      hsn,
      taxability: item.taxability ?? fromGroup.taxability,
      sourceLabel:
        fromGroup.sourceLabel === 'Stock Group' ? `Stock Group: ${g.data.name}` : fromGroup.sourceLabel,
    };
  }
  return {
    rate: null,
    hsn,
    taxability: item.taxability ?? (item.gstApplicable ? '' : 'non-gst'),
    source: 'company',
    sourceLabel: 'As per Company / Ledger',
  };
}

export function ledgerRateInfo(books: Books, ledgerId: string, edits?: RateEdits): RateInfo {
  const rec = books.ledgers.get(ledgerId);
  const l = rec ? withEdit(ledgerId, rec.data, edits) : undefined;
  if (l && l.gstRate !== undefined && l.gstRate !== null) {
    return {
      rate: l.gstRate,
      hsn: l.hsn ?? '',
      taxability: l.taxability ?? (l.gstRate > 0 ? 'taxable' : 'nil-rated'),
      source: 'ledger',
      sourceLabel: 'Ledger',
    };
  }
  return {
    rate: null,
    hsn: l?.hsn ?? '',
    taxability: l?.taxability ?? '',
    source: 'company',
    sourceLabel: 'As per Company',
  };
}

export interface RateEdit {
  /** undefined → unchanged; '' → clear. */
  hsn?: string;
  /** undefined → unchanged; null → clear (falls back to the group / company). */
  rate?: number | null;
}

/** New master data with an HSN / rate edit applied (everything else kept, incl. data.tally). */
export function applyRateEdit<T extends StockItem | StockGroup | Ledger>(data: T, edit: RateEdit): T {
  const next = { ...data } as T & {
    hsn?: string;
    gstRate?: number;
    gstApplicable?: boolean;
    taxability?: Taxability;
  };
  if (edit.hsn !== undefined) {
    const h = edit.hsn.trim();
    if (h) next.hsn = h;
    else delete next.hsn;
  }
  if (edit.rate !== undefined) {
    if (edit.rate === null) delete next.gstRate;
    else {
      next.gstRate = roundTo(edit.rate, 3);
      next.gstApplicable = true;
      if ('taxability' in next || 'costingMethod' in next || 'inventoryAffected' in next) {
        if (edit.rate > 0) next.taxability = 'taxable';
        else if (next.taxability === 'taxable') next.taxability = 'nil-rated';
      }
    }
  }
  return next;
}

/** All stock items under a stock group, at any depth. */
export function itemsUnderGroup(books: Books, groupId: string): string[] {
  const children = books.stockGroupChildren();
  const out: string[] = [];
  const walk = (gid: string) => {
    out.push(...books.itemsInStockGroup(gid));
    for (const c of children.get(gid) ?? []) walk(c);
  };
  walk(groupId);
  return out;
}

/** Sub-groups of a stock group, at any depth. */
export function groupsUnderGroup(books: Books, groupId: string): string[] {
  const children = books.stockGroupChildren();
  const out: string[] = [];
  const walk = (gid: string) => {
    for (const c of children.get(gid) ?? []) {
      out.push(c);
      walk(c);
    }
  };
  walk(groupId);
  return out;
}

/* ------------------------------------------------------------------ misc -- */

/** GSTR-1 style return-period months of a range ("MMYYYY"). */
export function periodsOf(from: ISODate, to: ISODate): string[] {
  return monthsOfPeriod(from, to).map((m) => periodOf(m.from));
}
