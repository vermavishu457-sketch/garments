/**
 * GST return filing — pure computations over `Books` (no React):
 *
 *   gstinCheckChar / gstinValid   GSTIN check character (mod-36 Luhn, CBIC GSTIN format)
 *   returnPeriod                  "MMYYYY" of a month, or of a QRMP quarter (its last month)
 *   gstr1Filing                   GSTR-1 JSON for the GST portal / offline tool + section summary +
 *                                 "Not ready for filing" list
 *   gstr3bFiling                  GSTR-3B JSON + summary + "Not ready for filing" list
 *   filingOf / withFiling         return status per period (Filed with ARN + date, company.gstFilings)
 *   filedWarnings                 warning shown before a voucher of a filed period is saved
 *   GST_STAT_PROVIDER             Stat Payment (Ctrl+F in Payment) / Stat Adjustment (Alt+J in Journal)
 *   statVouchers                  vouchers carrying a stat payment / adjustment (Challan Reconciliation)
 *
 * The JSON is built from the same classified documents as the GSTR-1 / GSTR-3B reports
 * (engine/gst-reports.ts: gstr1, gstr3b, documentSummary, setOff), so every figure agrees
 * with them. Two differences follow the portal's rules: Credit/Debit Notes to unregistered
 * persons go to CDNUR only when they belong to a B2C (Large) or export supply (Table 9B);
 * the rest are netted into B2CS (Table 7). Vouchers that would make the file invalid are
 * listed as "Not ready for filing" and left out of the GSTR-1 file.
 */
import { financialYearStart, GST_STATE_CODES } from '../defaults';
import { endOfMonth, fyEnd, formatDate, round2, roundTo } from '../format';
import type { Company, GstFiling, ISODate, LedgerEntry, TallyRecord, Voucher, VoucherBase } from '../types';
import type { Books } from './books';
import { hsnOf, isGstLedger } from './gst';
import {
  b2clLimit,
  documentSummary,
  gstDocOf,
  gstDocs,
  GSTIN_PATTERN,
  gstr1,
  gstr3b,
  setOff,
  type GstDoc,
  type GstLine,
  type SectionDoc,
  type TaxHeads,
} from './gst-reports';
import { periodLabel, periodOf, stateCodeOf } from './gst-returns';
import type { StatContext, StatLine, StatOption, StatTaxProvider } from './stat-payment';

/* ================================================================ GSTIN ==== */

const CODE_POINTS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * Check character of a GSTIN (15th character) from its first 14: each character's value
 * (0–9, A–Z → 0–35) × factor 1, 2, 1, 2 … from the left; add quotient + remainder of /36;
 * check = (36 − sum mod 36) mod 36. '' when a character is not 0-9 / A-Z.
 */
export function gstinCheckChar(first14: string): string {
  const s = first14.toUpperCase();
  if (s.length !== 14) return '';
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = CODE_POINTS.indexOf(s[i]!);
    if (v < 0) return '';
    const p = v * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return CODE_POINTS[(36 - (sum % 36)) % 36]!;
}

/** Problem with a GSTIN/UIN, or null when it is valid (format, state code, check character). */
export function gstinProblem(gstin: string | null | undefined): string | null {
  const g = (gstin ?? '').trim().toUpperCase();
  if (!g) return 'GSTIN/UIN is not specified';
  if (g.length !== 15) return `GSTIN/UIN "${g}" must have 15 characters`;
  if (!/^[0-9]{2}[0-9A-Z]{13}$/.test(g)) return `GSTIN/UIN "${g}" has invalid characters`;
  if (!GST_STATE_CODES[g.slice(0, 2)] && g.slice(0, 2) !== '99')
    return `GSTIN/UIN "${g}" has an unknown state code`;
  if (gstinCheckChar(g.slice(0, 14)) !== g[14]) return `GSTIN/UIN ${g}: wrong check digit`;
  return null;
}

export function gstinValid(gstin: string | null | undefined): boolean {
  return gstinProblem(gstin) === null;
}

/* =============================================================== periods ==== */

export type ReturnCode = 'R1' | 'R3B';
export const RETURN_NAME: Record<ReturnCode, GstFiling['ret']> = { R1: 'GSTR-1', R3B: 'GSTR-3B' };

/**
 * Return period "MMYYYY" of a period: a calendar month, or (quarterly GSTR-1 under QRMP)
 * a quarter Apr–Jun / Jul–Sep / Oct–Dec / Jan–Mar → its last month. null otherwise.
 */
export function returnPeriod(from: ISODate, to: ISODate, ret: ReturnCode = 'R1'): string | null {
  if (from.slice(8) !== '01' || to !== endOfMonth(to)) return null;
  const months =
    (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 +
    Number(to.slice(5, 7)) -
    Number(from.slice(5, 7)) +
    1;
  if (months === 1) return periodOf(to);
  if (months === 3 && ret === 'R1' && (Number(from.slice(5, 7)) - 1) % 3 === 0) return periodOf(to);
  return null;
}

/** "dd-mm-yyyy" (GST portal JSON dates). */
export function portalDateOf(iso: ISODate | null | undefined): string {
  if (!iso) return '';
  return `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;
}

/* ================================================================== UQC ===== */

/** GST Unit Quantity Codes accepted by the portal. */
export const PORTAL_UQC = new Set([
  'BAG', 'BAL', 'BDL', 'BKL', 'BOU', 'BOX', 'BTL', 'BUN', 'CAN', 'CBM', 'CCM', 'CMS', 'CTN', 'DOZ', 'DRM',
  'GGK', 'GMS', 'GRS', 'GYD', 'KGS', 'KLR', 'KME', 'LTR', 'MLT', 'MTR', 'MTS', 'NOS', 'OTH', 'PAC', 'PCS',
  'PRS', 'QTL', 'ROL', 'SET', 'SQF', 'SQM', 'SQY', 'TBS', 'TGM', 'THD', 'TON', 'TUB', 'UGS', 'UNT', 'YDS',
]); // prettier-ignore

/** Common unit symbols → UQC. */
const SYMBOL_UQC: Record<string, string> = {
  PC: 'PCS', PCS: 'PCS', PIECE: 'PCS', PIECES: 'PCS', NO: 'NOS', NOS: 'NOS', NUMBER: 'NOS', NUMBERS: 'NOS',
  M: 'MTR', MTR: 'MTR', MTRS: 'MTR', METER: 'MTR', METERS: 'MTR', METRE: 'MTR', METRES: 'MTR',
  KG: 'KGS', KGS: 'KGS', KILOGRAM: 'KGS', KILOGRAMS: 'KGS', G: 'GMS', GM: 'GMS', GMS: 'GMS', GRAM: 'GMS',
  BOX: 'BOX', BOXES: 'BOX', DOZ: 'DOZ', DOZEN: 'DOZ', DOZENS: 'DOZ', SET: 'SET', SETS: 'SET',
  PAIR: 'PRS', PAIRS: 'PRS', PRS: 'PRS', L: 'LTR', LTR: 'LTR', LTRS: 'LTR', LITRE: 'LTR', LITRES: 'LTR',
  ML: 'MLT', BAG: 'BAG', BAGS: 'BAG', BTL: 'BTL', BOTTLE: 'BTL', BOTTLES: 'BTL', CTN: 'CTN', CARTON: 'CTN',
  ROLL: 'ROL', ROLLS: 'ROL', ROL: 'ROL', SQM: 'SQM', SQFT: 'SQF', SQF: 'SQF', YD: 'YDS', YDS: 'YDS',
  YARD: 'YDS', YARDS: 'YDS', UNIT: 'UNT', UNITS: 'UNT', UNT: 'UNT', BDL: 'BDL', BUNDLE: 'BDL', TON: 'TON',
  TONNE: 'TON', QTL: 'QTL', PAC: 'PAC', PACK: 'PAC', PACKS: 'PAC', BALE: 'BAL', BAL: 'BAL', THD: 'THD',
}; // prettier-ignore

/** UQC code of a GstLine's unit ("PCS-PIECES" / symbol "Mtrs" → "PCS" / "MTR"); '' when unknown. */
export function uqcOfLine(uqc: string): string {
  const raw = uqc.split('-')[0]!.trim().toUpperCase().replace(/\.$/, '');
  if (PORTAL_UQC.has(raw)) return raw;
  return SYMBOL_UQC[raw] ?? '';
}

/** Services (SAC 99…, typeOfSupply services, no stock item) have no UQC / quantity. */
function isServiceLine(books: Books, l: GstLine): boolean {
  if (l.uqc === 'NA') return true;
  if (l.hsn.startsWith('99')) return true;
  if (!l.stockItemId) return true;
  return books.stockItems.get(l.stockItemId)?.data.typeOfSupply === 'services';
}

/** GST rates a return accepts (%). */
export const VALID_GST_RATES = [0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 18, 28, 40];

/* ============================================================ JSON types === */

export interface ItmDet {
  rt: number;
  txval: number;
  iamt?: number;
  camt?: number;
  samt?: number;
  csamt: number;
}
export interface Itm {
  num: number;
  itm_det: ItmDet;
}
export interface B2bInv {
  inum: string;
  idt: string;
  val: number;
  pos: string;
  rchrg: 'Y' | 'N';
  inv_typ: 'R' | 'SEWP' | 'SEWOP' | 'DE' | 'CBW';
  itms: Itm[];
}
export interface Note {
  ntty: 'C' | 'D';
  nt_num: string;
  nt_dt: string;
  val: number;
  pos?: string;
  rchrg?: 'Y' | 'N';
  inv_typ?: B2bInv['inv_typ'];
  typ?: 'B2CL' | 'EXPWP' | 'EXPWOP';
  itms: Itm[];
}
export interface B2csRow {
  sply_ty: 'INTRA' | 'INTER';
  pos: string;
  typ: 'OE';
  rt: number;
  txval: number;
  iamt?: number;
  camt?: number;
  samt?: number;
  csamt: number;
}
export interface ExpInv {
  inum: string;
  idt: string;
  val: number;
  sbpcode?: string;
  sbnum?: string;
  sbdt?: string;
  itms: { txval: number; rt: number; iamt: number; csamt: number }[];
}
export interface AdvRow {
  pos: string;
  sply_ty: 'INTRA' | 'INTER';
  itms: { rt: number; ad_amt: number; iamt?: number; camt?: number; samt?: number; csamt: number }[];
}
export interface HsnData {
  num: number;
  hsn_sc: string;
  desc: string;
  uqc: string;
  qty: number;
  rt: number;
  txval: number;
  iamt: number;
  camt: number;
  samt: number;
  csamt: number;
}
export interface NilRow {
  sply_ty: 'INTRB2B' | 'INTRAB2B' | 'INTRB2C' | 'INTRAB2C';
  nil_amt: number;
  expt_amt: number;
  ngsup_amt: number;
}
export interface DocRow {
  num: number;
  from: string;
  to: string;
  totnum: number;
  cancel: number;
  net_issue: number;
}

export interface Gstr1Json {
  gstin: string;
  fp: string;
  version: string;
  hash: string;
  b2b?: { ctin: string; inv: B2bInv[] }[];
  b2cl?: { pos: string; inv: Omit<B2bInv, 'pos' | 'rchrg' | 'inv_typ'>[] }[];
  b2cs?: B2csRow[];
  cdnr?: { ctin: string; nt: Note[] }[];
  cdnur?: Note[];
  exp?: { exp_typ: 'WPAY' | 'WOPAY'; inv: ExpInv[] }[];
  at?: AdvRow[];
  txpd?: AdvRow[];
  nil?: { inv: NilRow[] };
  hsn?: { hsn_b2b?: HsnData[]; hsn_b2c?: HsnData[] };
  doc_issue?: { doc_det: { doc_num: number; doc_typ: string; docs: DocRow[] }[] };
}

/** Version string of the GSTR-1 offline tool JSON. */
export const GSTR1_JSON_VERSION = 'GST3.2.2';

/* ======================================================= filing issues ==== */

export type FixKind = 'voucher' | 'ledger' | 'stockItem' | 'unit' | 'company' | 'shippingBill';

export interface FilingIssue {
  key: string;
  /** error → the voucher is left out of the file (or the file cannot be made); warning → included. */
  severity: 'error' | 'warning';
  message: string;
  /** What Enter opens to correct it. */
  fix: { kind: FixKind; id: string };
  voucherId: string | null;
  date: ISODate | null;
  number: string;
  voucherType: string;
  party: string;
  value: number;
}

export const FIX_LABELS: Record<FixKind, string> = {
  voucher: 'Voucher',
  ledger: 'Ledger',
  stockItem: 'Stock Item',
  unit: 'Unit',
  company: 'Company',
  shippingBill: 'Shipping Bill',
};

/** Problem with an invoice / note number (CGST Rule 46(b): ≤ 16 characters, letters, digits, "-" and "/"). */
export function invoiceNoProblem(no: string): string | null {
  const n = no.trim();
  if (!n) return 'Invoice No. is not specified';
  if (n.length > 16) return `Invoice No. "${n}" is longer than 16 characters`;
  if (/[^A-Za-z0-9/-]/.test(n))
    return `Invoice No. "${n}" has characters other than letters, digits, "-" and "/"`;
  if (/^[0/-]+$/.test(n)) return `Invoice No. "${n}" cannot be zero`;
  return null;
}

/** HSN/SAC problem (4, 6 or 8 digits, from the HSN directory). */
export function hsnProblem(hsn: string): string | null {
  if (!hsn) return 'HSN/SAC is not specified';
  if (!/^\d{4}(\d{2}){0,2}$/.test(hsn)) return `HSN/SAC "${hsn}" must have 4, 6 or 8 digits`;
  return null;
}

const GST_BASES: ReadonlySet<VoucherBase> = new Set<VoucherBase>([
  'Sales',
  'Purchase',
  'Credit Note',
  'Debit Note',
]);

function memo<T>(books: Books, key: string, fn: () => T): T {
  return books.memo(`gst-filing|${key}`, fn);
}

/** Invoice / note numbers of outward documents in the financial year → voucher ids (case-insensitive). */
function outwardNumbersOfFy(books: Books, fyFrom: ISODate): Map<string, string[]> {
  return memo(books, `fy-numbers|${fyFrom}`, () => {
    const out = new Map<string, string[]>();
    for (const v of books.vouchersIn(fyFrom, fyEnd(fyFrom))) {
      if (v.data.isOptional) continue;
      const base = books.baseOf(v);
      if (!GST_BASES.has(base) || base === 'Purchase') continue;
      let kind = 'inv';
      if (base !== 'Sales') {
        const d = gstDocOf(books, v);
        if (d && d.direction !== 'outward') continue;
        if (!d && base === 'Debit Note') continue;
        kind = 'note';
      }
      const k = `${kind}|${v.data.number.trim().toUpperCase()}`;
      const list = out.get(k);
      if (list) list.push(v.id);
      else out.set(k, [v.id]);
    }
    return out;
  });
}

function docIssue(
  d: GstDoc,
  severity: FilingIssue['severity'],
  message: string,
  fix: FilingIssue['fix'],
): FilingIssue {
  return {
    key: `${d.voucherId}|${message}`,
    severity,
    message,
    fix,
    voucherId: d.voucherId,
    date: d.date,
    number: d.number,
    voucherType: d.voucherType,
    party: d.partyName,
    value: d.invoiceValue,
  };
}

function companyIssues(books: Books): FilingIssue[] {
  if (!books.data.features.gst)
    return [
      {
        key: 'company|gst',
        severity: 'error',
        message: 'GST is not enabled for this company (F11: Features)',
        fix: { kind: 'company', id: books.companyId },
        voucherId: null,
        date: null,
        number: '',
        voucherType: '',
        party: books.data.name,
        value: 0,
      },
    ];
  const p = gstinProblem(books.data.gstin);
  if (!p) return [];
  return [
    {
      key: 'company|gstin',
      severity: 'error',
      message: `Company: ${p}`,
      fix: { kind: 'company', id: books.companyId },
      voucherId: null,
      date: null,
      number: '',
      voucherType: '',
      party: books.data.name,
      value: 0,
    },
  ];
}

/** Party / GSTIN / place-of-supply problems of one document. */
function partyIssues(books: Books, d: GstDoc, v: TallyRecord<'voucher'> | undefined): FilingIssue[] {
  const out: FilingIssue[] = [];
  const party = d.partyId ? books.ledgers.get(d.partyId)?.data : undefined;
  const fromVoucher = Boolean(v?.data.party?.gstin);
  const fixParty =
    d.partyId && !fromVoucher
      ? { kind: 'ledger' as const, id: d.partyId }
      : { kind: 'voucher' as const, id: d.voucherId };
  for (const m of d.issues) {
    // Engine issues (also "Uncertain" in GSTR-1 / GSTR-3B): party GSTIN → the ledger, the rest → the voucher.
    out.push(docIssue(d, 'error', m, /GSTIN/.test(m) ? fixParty : { kind: 'voucher', id: d.voucherId }));
  }
  const regType = v?.data.party?.gstRegistrationType ?? party?.gstRegistrationType;
  if (!d.gstin && (regType === 'regular' || regType === 'composition' || regType === 'sez'))
    out.push(
      docIssue(
        d,
        'error',
        'GSTIN/UIN of the party is not specified (registration type is not Unregistered)',
        fixParty,
      ),
    );
  if (d.gstin && GSTIN_PATTERN.test(d.gstin)) {
    const p = gstinProblem(d.gstin);
    if (p) out.push(docIssue(d, 'error', `Party ${p}`, fixParty));
  }
  if (d.direction === 'outward' && !d.isExport && !stateCodeOf(d.placeOfSupply))
    out.push(
      docIssue(
        d,
        'error',
        d.placeOfSupply
          ? `Place of supply "${d.placeOfSupply}" is not a GST state`
          : 'Place of supply is not specified',
        party && !party.state && !v?.data.party?.placeOfSupply && d.partyId
          ? { kind: 'ledger', id: d.partyId }
          : { kind: 'voucher', id: d.voucherId },
      ),
    );
  return out;
}

/** HSN / UQC / rate problems of the lines of one outward document (GSTR-1 tables 4–9 and 12). */
function lineIssues(books: Books, d: GstDoc): FilingIssue[] {
  const out: FilingIssue[] = [];
  for (const l of d.lines) {
    const fix: FilingIssue['fix'] = l.stockItemId
      ? { kind: 'stockItem', id: l.stockItemId }
      : l.ledgerId
        ? { kind: 'ledger', id: l.ledgerId }
        : { kind: 'voucher', id: d.voucherId };
    const name = l.description || 'line';
    const hp = hsnProblem(l.hsn);
    // Taxable lines without HSN are already an engine issue.
    if (hp && !(l.taxability === 'taxable' && !l.hsn)) out.push(docIssue(d, 'error', `${hp} (${name})`, fix));
    if (!VALID_GST_RATES.includes(l.rate))
      out.push(docIssue(d, 'error', `GST rate ${l.rate}% is not a GST rate (${name})`, fix));
    if (!isServiceLine(books, l) && !uqcOfLine(l.uqc)) {
      const item = l.stockItemId ? books.stockItems.get(l.stockItemId)?.data : undefined;
      const unitId = item?.unitId;
      out.push(
        docIssue(
          d,
          'warning',
          `UQC is not set for the unit "${unitId ? books.unitSymbol(unitId) : l.uqc}" (reported as OTH)`,
          unitId ? { kind: 'unit', id: unitId } : fix,
        ),
      );
    }
  }
  return out;
}

function dedupe(list: FilingIssue[]): FilingIssue[] {
  const seen = new Set<string>();
  return list.filter((x) => (seen.has(x.key) ? false : (seen.add(x.key), true)));
}

function sortIssues(list: FilingIssue[]): FilingIssue[] {
  return list.sort(
    (a, b) =>
      (a.date ?? '').localeCompare(b.date ?? '') ||
      a.voucherType.localeCompare(b.voucherType) ||
      a.number.localeCompare(b.number, undefined, { numeric: true }) ||
      a.message.localeCompare(b.message),
  );
}

/** Everything that would make the GSTR-1 file invalid, for the outward documents of a period. */
export function gstr1Issues(books: Books, from: ISODate, to: ISODate): FilingIssue[] {
  return memo(books, `r1-issues|${from}|${to}`, () => {
    const out: FilingIssue[] = [...companyIssues(books)];
    if (!books.data.features.gst) return out;
    const numbers = outwardNumbersOfFy(books, financialYearStart(from));
    for (const d of gstDocs(books, from, to)) {
      if (d.direction !== 'outward') continue;
      const v = books.voucherById.get(d.voucherId);
      out.push(...partyIssues(books, d, v));
      const np = invoiceNoProblem(d.number);
      if (np)
        out.push(
          docIssue(d, 'error', d.note ? np.replace('Invoice No.', 'Note No.') : np, {
            kind: 'voucher',
            id: d.voucherId,
          }),
        );
      else {
        const same = numbers.get(`${d.note ? 'note' : 'inv'}|${d.number.trim().toUpperCase()}`) ?? [];
        const other = same.find((id) => id !== d.voucherId);
        if (other) {
          const o = books.voucherById.get(other);
          out.push(
            docIssue(
              d,
              'error',
              `${d.note ? 'Note' : 'Invoice'} No. "${d.number}" is used again in this financial year${
                o ? ` (${books.voucherTypeName(o)}, ${formatDate(o.data.date)})` : ''
              }`,
              { kind: 'voucher', id: d.voucherId },
            ),
          );
        }
      }
      out.push(...lineIssues(books, d));
      // Table 6A: the shipping bill can be added later (amendment), so this is only a warning.
      if (d.isExport && !v?.data.shippingBill?.number)
        out.push(
          docIssue(d, 'warning', 'Shipping bill (port code, no., date) is not entered', {
            kind: 'shippingBill',
            id: d.voucherId,
          }),
        );
    }
    return sortIssues(dedupe(out));
  });
}

/** Everything that makes the GSTR-3B figures uncertain, for all GST documents of a period. */
export function gstr3bIssues(books: Books, from: ISODate, to: ISODate): FilingIssue[] {
  return memo(books, `r3b-issues|${from}|${to}`, () => {
    const out: FilingIssue[] = [...companyIssues(books)];
    if (!books.data.features.gst) return out;
    for (const d of gstDocs(books, from, to))
      out.push(...partyIssues(books, d, books.voucherById.get(d.voucherId)));
    return sortIssues(dedupe(out));
  });
}

/* ============================================================= GSTR-1 ===== */

export interface FilingSection {
  id: string;
  /** Table numbers of the return ("4A, 4B, 6B, 6C"). */
  table: string;
  label: string;
  /** Vouchers (documents) behind the figures. */
  count: number;
  /** Records in the JSON (invoices, notes, rows). */
  records: number;
  taxable: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  value: number;
  /** Report to open on Enter. */
  drill?: { screen: string; params: Record<string, unknown> };
}

export interface Gstr1Filing {
  /** "MMYYYY", or null when the period is not a month / quarter. */
  fp: string | null;
  json: Gstr1Json;
  sections: FilingSection[];
  issues: FilingIssue[];
  /** Vouchers left out of the file because of an error. */
  blocked: ReadonlySet<string>;
  /** Outward GST vouchers of the period / included in the file. */
  total: number;
  ready: number;
  /** The file cannot be made at all (company GSTIN, GST off). */
  fatal: boolean;
}

interface Acc {
  taxable: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
}
const zero = (): Acc => ({ taxable: 0, igst: 0, cgst: 0, sgst: 0, cess: 0 });
function addTo(
  a: Acc,
  l: { taxable: number; igst: number; cgst: number; sgst: number; cess: number },
  sign = 1,
) {
  a.taxable += sign * l.taxable;
  a.igst += sign * l.igst;
  a.cgst += sign * l.cgst;
  a.sgst += sign * l.sgst;
  a.cess += sign * l.cess;
}

/** Lines that carry GST (taxable, or holding a tax amount), grouped by rate. */
function rateGroups(d: GstDoc): [number, Acc][] {
  const m = new Map<number, Acc>();
  for (const l of d.lines) {
    if (l.taxability !== 'taxable' && !l.igst && !l.cgst && !l.sgst && !l.cess) continue;
    let a = m.get(l.rate);
    if (!a) m.set(l.rate, (a = zero()));
    addTo(a, l);
  }
  return [...m].sort((x, y) => x[0] - y[0]);
}

function itmDet(rt: number, a: Acc, intra: boolean): ItmDet {
  // Inter-state: IGST only; intra-state: CGST + SGST only (key order as in the portal schema).
  return intra
    ? { rt, txval: round2(a.taxable), camt: round2(a.cgst), samt: round2(a.sgst), csamt: round2(a.cess) }
    : { rt, txval: round2(a.taxable), iamt: round2(a.igst), csamt: round2(a.cess) };
}

function itmsOf(d: GstDoc): Itm[] {
  return rateGroups(d).map(([rt, a], i) => ({ num: i + 1, itm_det: itmDet(rt, a, d.intra) }));
}

/** Totals of item details (to show the JSON's own figures). */
function sumItms(acc: Acc, itms: ItmDet[], sign = 1) {
  for (const x of itms)
    addTo(
      acc,
      { taxable: x.txval, igst: x.iamt ?? 0, cgst: x.camt ?? 0, sgst: x.samt ?? 0, cess: x.csamt },
      sign,
    );
}

function section(
  id: string,
  table: string,
  label: string,
  count: number,
  records: number,
  acc: Acc,
  value: number,
  drill?: FilingSection['drill'],
): FilingSection {
  return {
    id,
    table,
    label,
    count,
    records,
    taxable: round2(acc.taxable),
    igst: round2(acc.igst),
    cgst: round2(acc.cgst),
    sgst: round2(acc.sgst),
    cess: round2(acc.cess),
    value: round2(value),
    drill,
  };
}

/** Value of the original Sales invoice a note refers to (its Reference), else the note's own value. */
function originalValue(books: Books, d: GstDoc): number {
  const ref = books.voucherById.get(d.voucherId)?.data.reference?.trim().toUpperCase();
  if (!ref) return d.invoiceValue;
  const index = memo(books, 'sales-by-number', () => {
    const m = new Map<string, TallyRecord<'voucher'>>();
    for (const v of books.vouchers)
      if (books.baseOf(v) === 'Sales') m.set(v.data.number.trim().toUpperCase(), v);
    return m;
  });
  const inv = index.get(ref);
  return inv ? books.voucherAmount(inv) : d.invoiceValue;
}

/** Table 9B CDNUR holds notes of B2C (Large) inter-state supplies and exports; others go to B2CS. */
function cdnurType(books: Books, d: GstDoc): Note['typ'] | null {
  if (d.isExport) return d.tax > 0 ? 'EXPWP' : 'EXPWOP';
  if (!d.intra && originalValue(books, d) > b2clLimit(d.date)) return 'B2CL';
  return null;
}

/* ---- advances (Table 11A / 11B) ------------------------------------------ */

interface Advance {
  voucherId: string;
  date: ISODate;
  pos: string;
  intra: boolean;
  rate: number;
  amount: number;
  heads: Acc;
  bills: string[];
}

function snapRate(r: number): number {
  let best = VALID_GST_RATES[0]!;
  for (const x of VALID_GST_RATES) if (Math.abs(x - r) < Math.abs(best - r)) best = x;
  return best;
}

/**
 * Advances received with GST: Receipt vouchers crediting a GST duty ledger. The advance is
 * what the receipt credits to the other (party) ledgers; the rate follows from tax ÷ advance.
 */
function advancesOf(books: Books, from: ISODate, to: ISODate): Advance[] {
  return memo(books, `adv|${from}|${to}`, () => {
    const out: Advance[] = [];
    const companyCode = stateCodeOf(books.data.state) || books.data.gstin.slice(0, 2);
    for (const v of books.vouchersIn(from, to, ['Receipt'])) {
      if (v.data.isCancelled || v.data.isOptional) continue;
      const heads = zero();
      let amount = 0;
      let partyId: string | null = null;
      const bills: string[] = [];
      for (const e of v.data.ledgerEntries) {
        const head = isGstLedger(books, e.ledgerId);
        if (head) {
          const k = head === 'IGST' ? 'igst' : head === 'CGST' ? 'cgst' : head === 'SGST' ? 'sgst' : 'cess';
          heads[k] -= e.amount;
        } else if (e.amount < 0) {
          amount -= e.amount;
          partyId ??= e.ledgerId;
          for (const b of e.billAllocations ?? []) bills.push(b.name);
        }
      }
      const tax = heads.igst + heads.cgst + heads.sgst;
      if (tax <= 0.005 || amount <= 0) continue;
      const party = partyId ? books.ledgers.get(partyId)?.data : undefined;
      const pos =
        stateCodeOf(v.data.party?.placeOfSupply || party?.state) ||
        (party?.gstin ?? '').slice(0, 2) ||
        companyCode;
      out.push({
        voucherId: v.id,
        date: v.data.date,
        pos,
        intra: pos === companyCode,
        rate: snapRate((tax * 100) / amount),
        amount: round2(amount),
        heads: { ...heads, taxable: amount },
        bills,
      });
    }
    return out;
  });
}

function advRows(
  list: { pos: string; intra: boolean; rate: number; amount: number; heads: Acc }[],
): AdvRow[] {
  const rows = new Map<string, AdvRow & { acc: Map<number, Acc> }>();
  for (const a of list) {
    const k = `${a.pos}|${a.intra}`;
    let r = rows.get(k);
    if (!r) rows.set(k, (r = { pos: a.pos, sply_ty: a.intra ? 'INTRA' : 'INTER', itms: [], acc: new Map() }));
    let acc = r.acc.get(a.rate);
    if (!acc) r.acc.set(a.rate, (acc = zero()));
    addTo(acc, { ...a.heads, taxable: a.amount });
  }
  return [...rows.values()]
    .sort((x, y) => x.pos.localeCompare(y.pos) || x.sply_ty.localeCompare(y.sply_ty))
    .map(({ acc, ...r }) => ({
      ...r,
      itms: [...acc]
        .sort((x, y) => x[0] - y[0])
        .map(([rt, a]) => {
          const d: AdvRow['itms'][number] = { rt, ad_amt: round2(a.taxable), csamt: 0 };
          if (r.sply_ty === 'INTRA') {
            d.camt = round2(a.cgst);
            d.samt = round2(a.sgst);
          } else d.iamt = round2(a.igst);
          d.csamt = round2(a.cess);
          return d;
        }),
    }));
}

/** Advances of earlier periods adjusted by Sales invoices of this period (bill-wise Agst Ref). */
function adjustedAdvances(books: Books, from: ISODate, to: ISODate): Advance[] {
  return memo(books, `txpd|${from}|${to}`, () => {
    const fy = financialYearStart(from);
    const earlier = advancesOf(books, fy, to);
    if (!earlier.length) return [];
    const byBill = new Map<string, Advance & { left: number }>();
    for (const a of earlier)
      for (const b of a.bills) byBill.set(b.trim().toUpperCase(), { ...a, left: a.amount });
    const out: Advance[] = [];
    for (const v of books.vouchersIn(fy, to, ['Sales'])) {
      if (v.data.isCancelled || v.data.isOptional) continue;
      for (const e of v.data.ledgerEntries) {
        for (const b of e.billAllocations ?? []) {
          if (b.type !== 'agst') continue;
          const a = byBill.get(b.name.trim().toUpperCase());
          if (!a || a.left <= 0 || a.date > v.data.date) continue;
          const used = Math.min(a.left, Math.abs(b.amount) / (1 + a.rate / 100));
          a.left -= used;
          if (v.data.date < from) continue;
          const f = used / a.amount;
          out.push({
            ...a,
            voucherId: v.id,
            date: v.data.date,
            amount: round2(used),
            heads: {
              taxable: used,
              igst: a.heads.igst * f,
              cgst: a.heads.cgst * f,
              sgst: a.heads.sgst * f,
              cess: a.heads.cess * f,
            },
          });
        }
      }
    }
    return out;
  });
}

/* ---- the GSTR-1 file ----------------------------------------------------- */

const DOC_NUM: Record<string, number> = {
  'Invoices for outward supply': 1,
  'Debit Note': 4,
  'Credit Note': 5,
};

/** GSTR-1 JSON (GST portal / offline tool) of a period, its section summary and what is not ready. */
export function gstr1Filing(books: Books, from: ISODate, to: ISODate): Gstr1Filing {
  return memo(books, `r1|${from}|${to}`, () => {
    const r = gstr1(books, from, to);
    const issues = gstr1Issues(books, from, to);
    const fatal = issues.some((i) => i.severity === 'error' && !i.voucherId);
    const blocked = new Set(
      issues.filter((i) => i.severity === 'error' && i.voucherId).map((i) => i.voucherId!),
    );
    const sec = (id: string): SectionDoc[] =>
      (r.sections.find((s) => s.id === id)?.docs ?? [])
        .filter((s) => !blocked.has(s.doc.voucherId))
        .sort(
          (a, b) =>
            a.doc.date.localeCompare(b.doc.date) ||
            a.doc.number.localeCompare(b.doc.number, undefined, { numeric: true }),
        );
    const byKey = <T>(m: Map<string, T>) => [...m].sort((a, b) => a[0].localeCompare(b[0]));
    const drill = (s: string) => ({ screen: 'report.gstr1', params: { section: s, from, to } });
    const sections: FilingSection[] = [];
    const json: Gstr1Json = {
      gstin: books.data.gstin.trim().toUpperCase(),
      fp: returnPeriod(from, to, 'R1') ?? periodOf(to),
      version: GSTR1_JSON_VERSION,
      hash: 'hash',
    };
    const included = new Map<string, GstDoc>();
    const pos = (d: GstDoc) => stateCodeOf(d.placeOfSupply);
    const sbOf = (d: GstDoc) => books.voucherById.get(d.voucherId)?.data.shippingBill;

    // ---- 4A, 4B, 6B, 6C  B2B
    {
      const acc = zero();
      let value = 0;
      const byCtin = new Map<string, B2bInv[]>();
      const docs = sec('b2b');
      for (const { doc: d } of docs) {
        included.set(d.voucherId, d);
        const itms = itmsOf(d);
        const inv: B2bInv = {
          inum: d.number.trim(),
          idt: portalDateOf(d.date),
          val: round2(d.invoiceValue),
          pos: pos(d),
          rchrg: 'N',
          inv_typ: d.isSez ? (d.tax > 0 ? 'SEWP' : 'SEWOP') : 'R',
          itms,
        };
        const list = byCtin.get(d.gstin);
        if (list) list.push(inv);
        else byCtin.set(d.gstin, [inv]);
        sumItms(
          acc,
          itms.map((x) => x.itm_det),
        );
        value += inv.val;
      }
      if (byCtin.size) json.b2b = byKey(byCtin).map(([ctin, inv]) => ({ ctin, inv }));
      sections.push(
        section('b2b', '4A, 4B, 6B, 6C', 'B2B Invoices', docs.length, docs.length, acc, value, drill('b2b')),
      );
    }

    // ---- 5  B2C (Large)
    {
      const acc = zero();
      let value = 0;
      const byPos = new Map<string, NonNullable<Gstr1Json['b2cl']>[number]['inv']>();
      const docs = sec('b2cl');
      for (const { doc: d } of docs) {
        included.set(d.voucherId, d);
        const itms = itmsOf(d);
        const inv = { inum: d.number.trim(), idt: portalDateOf(d.date), val: round2(d.invoiceValue), itms };
        const list = byPos.get(pos(d));
        if (list) list.push(inv);
        else byPos.set(pos(d), [inv]);
        sumItms(
          acc,
          itms.map((x) => x.itm_det),
        );
        value += inv.val;
      }
      if (byPos.size) json.b2cl = byKey(byPos).map(([p, inv]) => ({ pos: p, inv }));
      sections.push(
        section('b2cl', '5', 'B2C (Large) Invoices', docs.length, docs.length, acc, value, drill('b2cl')),
      );
    }

    // ---- 9B  CDNR / CDNUR (and the notes that belong in B2CS)
    const smallNotes: SectionDoc[] = [];
    {
      const acc = zero();
      let value = 0;
      const byCtin = new Map<string, Note[]>();
      const docs = sec('cdnr');
      for (const { doc: d } of docs) {
        included.set(d.voucherId, d);
        const itms = itmsOf(d);
        const nt: Note = {
          ntty: d.note === 'credit' ? 'C' : 'D',
          nt_num: d.number.trim(),
          nt_dt: portalDateOf(d.date),
          val: round2(d.invoiceValue),
          pos: pos(d),
          rchrg: 'N',
          inv_typ: d.isSez ? (d.tax > 0 ? 'SEWP' : 'SEWOP') : 'R',
          itms,
        };
        const list = byCtin.get(d.gstin);
        if (list) list.push(nt);
        else byCtin.set(d.gstin, [nt]);
        sumItms(
          acc,
          itms.map((x) => x.itm_det),
          d.note === 'credit' ? -1 : 1,
        );
        value += (d.note === 'credit' ? -1 : 1) * nt.val;
      }
      if (byCtin.size) json.cdnr = byKey(byCtin).map(([ctin, nt]) => ({ ctin, nt }));
      sections.push(
        section(
          'cdnr',
          '9B',
          'Credit/Debit Notes (Registered)',
          docs.length,
          docs.length,
          acc,
          value,
          drill('cdnr'),
        ),
      );
    }
    {
      const acc = zero();
      let value = 0;
      const notes: Note[] = [];
      let count = 0;
      for (const s of sec('cdnur')) {
        const d = s.doc;
        const typ = cdnurType(books, d);
        if (!typ) {
          smallNotes.push(s);
          continue;
        }
        included.set(d.voucherId, d);
        count++;
        const itms = itmsOf(d);
        const nt: Note = {
          typ,
          ntty: d.note === 'credit' ? 'C' : 'D',
          nt_num: d.number.trim(),
          nt_dt: portalDateOf(d.date),
          val: round2(d.invoiceValue),
          itms,
        };
        if (typ === 'B2CL') nt.pos = pos(d);
        notes.push(nt);
        sumItms(
          acc,
          itms.map((x) => x.itm_det),
          d.note === 'credit' ? -1 : 1,
        );
        value += (d.note === 'credit' ? -1 : 1) * nt.val;
      }
      if (notes.length) json.cdnur = notes;
      sections.push(
        section('cdnur', '9B', 'Credit/Debit Notes (Unregistered)', count, count, acc, value, drill('cdnur')),
      );
    }

    // ---- 7  B2C (Small): rate-wise per place of supply, net of the small B2C notes
    {
      const rows = new Map<string, B2csRow & { acc: Acc }>();
      let value = 0;
      const docs = [...sec('b2cs'), ...smallNotes];
      for (const s of docs) {
        const d = s.doc;
        included.set(d.voucherId, d);
        const sign = d.note === 'credit' ? -1 : 1;
        value += sign * d.invoiceValue;
        for (const [rt, a] of rateGroups(d)) {
          const sply: B2csRow['sply_ty'] = d.intra ? 'INTRA' : 'INTER';
          const k = `${sply}|${pos(d)}|${rt}`;
          let row = rows.get(k);
          if (!row)
            rows.set(
              k,
              (row = { sply_ty: sply, pos: pos(d), typ: 'OE', rt, txval: 0, csamt: 0, acc: zero() }),
            );
          addTo(row.acc, a, sign);
        }
      }
      const acc = zero();
      const out: B2csRow[] = [];
      for (const { acc: a, ...row } of [...rows.values()].sort(
        (x, y) => x.sply_ty.localeCompare(y.sply_ty) || x.pos.localeCompare(y.pos) || x.rt - y.rt,
      )) {
        const det = itmDet(row.rt, a, row.sply_ty === 'INTRA');
        if (!det.txval && !det.iamt && !det.camt && !det.samt && !det.csamt) continue;
        const { rt: _rt, txval, csamt, ...taxes } = det;
        out.push({ sply_ty: row.sply_ty, pos: row.pos, typ: 'OE', rt: row.rt, txval, ...taxes, csamt });
        sumItms(acc, [det]);
      }
      if (out.length) json.b2cs = out;
      sections.push(
        section('b2cs', '7', 'B2C (Small) Invoices', docs.length, out.length, acc, value, drill('b2cs')),
      );
    }

    // ---- 6A  Exports
    {
      const acc = zero();
      let value = 0;
      const byTyp = new Map<'WPAY' | 'WOPAY', ExpInv[]>();
      const docs = sec('exp');
      for (const { doc: d } of docs) {
        included.set(d.voucherId, d);
        const typ = d.tax > 0 ? 'WPAY' : 'WOPAY';
        const itms = rateGroups(d).map(([rt, a]) => ({
          txval: round2(a.taxable),
          rt,
          iamt: typ === 'WPAY' ? round2(a.igst) : 0,
          csamt: round2(a.cess),
        }));
        const inv: ExpInv = {
          inum: d.number.trim(),
          idt: portalDateOf(d.date),
          val: round2(d.invoiceValue),
        } as ExpInv;
        const sb = sbOf(d);
        if (sb?.portCode) inv.sbpcode = sb.portCode.trim().toUpperCase();
        if (sb?.number) inv.sbnum = sb.number.trim();
        if (sb?.date) inv.sbdt = portalDateOf(sb.date);
        inv.itms = itms;
        const list = byTyp.get(typ);
        if (list) list.push(inv);
        else byTyp.set(typ, [inv]);
        for (const x of itms) addTo(acc, { taxable: x.txval, igst: x.iamt, cgst: 0, sgst: 0, cess: x.csamt });
        value += inv.val;
      }
      if (byTyp.size) json.exp = [...byTyp].map(([exp_typ, inv]) => ({ exp_typ, inv }));
      sections.push(
        section('exp', '6A', 'Exports Invoices', docs.length, docs.length, acc, value, drill('exp')),
      );
    }

    // ---- 11A / 11B  Advances received / adjusted
    {
      const adv = advancesOf(books, from, to);
      const acc = zero();
      for (const a of adv) addTo(acc, { ...a.heads, taxable: a.amount });
      const rows = advRows(adv);
      if (rows.length) json.at = rows;
      sections.push(
        section(
          'at',
          '11A(1), 11A(2)',
          'Tax Liability (Advances Received)',
          adv.length,
          rows.length,
          acc,
          acc.taxable,
        ),
      );
      const used = adjustedAdvances(books, from, to);
      const acc2 = zero();
      for (const a of used) addTo(acc2, { ...a.heads, taxable: a.amount });
      const rows2 = advRows(used);
      if (rows2.length) json.txpd = rows2;
      sections.push(
        section(
          'txpd',
          '11B(1), 11B(2)',
          'Adjustment of Advances',
          used.length,
          rows2.length,
          acc2,
          acc2.taxable,
        ),
      );
    }

    // ---- 8  Nil rated, exempted and non-GST
    {
      const cells: Record<NilRow['sply_ty'], NilRow> = {
        INTRB2B: { sply_ty: 'INTRB2B', nil_amt: 0, expt_amt: 0, ngsup_amt: 0 },
        INTRAB2B: { sply_ty: 'INTRAB2B', nil_amt: 0, expt_amt: 0, ngsup_amt: 0 },
        INTRB2C: { sply_ty: 'INTRB2C', nil_amt: 0, expt_amt: 0, ngsup_amt: 0 },
        INTRAB2C: { sply_ty: 'INTRAB2C', nil_amt: 0, expt_amt: 0, ngsup_amt: 0 },
      };
      const docs = sec('nil');
      let value = 0;
      for (const { doc: d, sign } of docs) {
        included.set(d.voucherId, d);
        const c = cells[d.registered ? (d.intra ? 'INTRAB2B' : 'INTRB2B') : d.intra ? 'INTRAB2C' : 'INTRB2C'];
        c.nil_amt += sign * d.nilRated;
        c.expt_amt += sign * d.exempt;
        c.ngsup_amt += sign * d.nonGst;
        value += sign * (d.nilRated + d.exempt + d.nonGst);
      }
      const inv = Object.values(cells).map((c) => ({
        ...c,
        nil_amt: round2(c.nil_amt),
        expt_amt: round2(c.expt_amt),
        ngsup_amt: round2(c.ngsup_amt),
      }));
      if (docs.length) json.nil = { inv };
      sections.push(
        section(
          'nil',
          '8A, 8B, 8C, 8D',
          'Nil Rated, Exempted and Non-GST Supplies',
          docs.length,
          docs.length ? 4 : 0,
          { ...zero(), taxable: value },
          value,
          drill('nil'),
        ),
      );
    }

    // ---- 12  HSN summary, split B2B / B2C
    {
      const rows = {
        b2b: new Map<string, HsnData & { ids: Set<string> }>(),
        b2c: new Map<string, HsnData & { ids: Set<string> }>(),
      };
      for (const d of included.values()) {
        const sign = d.note === 'credit' ? -1 : 1;
        const tab = d.registered ? rows.b2b : rows.b2c;
        for (const l of d.lines) {
          const service = isServiceLine(books, l);
          const uqc = service ? 'NA' : uqcOfLine(l.uqc) || 'OTH';
          const hsn = l.hsn || hsnOf(books, { stockItemId: l.stockItemId, ledgerId: l.ledgerId, amount: 0 });
          const k = `${hsn}|${uqc}|${l.rate}`;
          let r = tab.get(k);
          if (!r)
            tab.set(
              k,
              (r = {
                num: 0,
                hsn_sc: hsn,
                desc: l.description.slice(0, 30),
                uqc,
                qty: 0,
                rt: l.rate,
                txval: 0,
                iamt: 0,
                camt: 0,
                samt: 0,
                csamt: 0,
                ids: new Set(),
              }),
            );
          r.qty += service ? 0 : sign * l.qty;
          r.txval += sign * l.taxable;
          r.iamt += sign * l.igst;
          r.camt += sign * l.cgst;
          r.samt += sign * l.sgst;
          r.csamt += sign * l.cess;
          r.ids.add(d.voucherId);
        }
      }
      const finish = (m: Map<string, HsnData & { ids: Set<string> }>): HsnData[] =>
        [...m.values()]
          .sort((a, b) => a.hsn_sc.localeCompare(b.hsn_sc) || a.uqc.localeCompare(b.uqc) || a.rt - b.rt)
          .map(({ ids: _ids, ...r }, i) => ({
            ...r,
            num: i + 1,
            qty: roundTo(r.qty, 2),
            txval: round2(r.txval),
            iamt: round2(r.iamt),
            camt: round2(r.camt),
            samt: round2(r.samt),
            csamt: round2(r.csamt),
          }));
      const b2b = finish(rows.b2b);
      const b2c = finish(rows.b2c);
      if (b2b.length || b2c.length)
        json.hsn = { ...(b2b.length ? { hsn_b2b: b2b } : {}), ...(b2c.length ? { hsn_b2c: b2c } : {}) };
      const tot = (list: HsnData[]) => {
        const a = zero();
        for (const x of list)
          addTo(a, { taxable: x.txval, igst: x.iamt, cgst: x.camt, sgst: x.samt, cess: x.csamt });
        return a;
      };
      const count = (m: Map<string, { ids: Set<string> }>) =>
        new Set([...m.values()].flatMap((r) => [...r.ids])).size;
      const hsnDrill = { screen: 'report.gst-hsn', params: { direction: 'outward', from, to } };
      const t1 = tot(b2b);
      const t2 = tot(b2c);
      sections.push(
        section(
          'hsn_b2b',
          '12',
          'HSN/SAC Summary - B2B',
          count(rows.b2b),
          b2b.length,
          t1,
          t1.taxable + t1.igst + t1.cgst + t1.sgst + t1.cess,
          hsnDrill,
        ),
      );
      sections.push(
        section(
          'hsn_b2c',
          '12',
          'HSN/SAC Summary - B2C',
          count(rows.b2c),
          b2c.length,
          t2,
          t2.taxable + t2.igst + t2.cgst + t2.sgst + t2.cess,
          hsnDrill,
        ),
      );
    }

    // ---- 13  Documents issued
    {
      const groups = new Map<number, { doc_num: number; doc_typ: string; docs: DocRow[] }>();
      let total = 0;
      for (const row of documentSummary(books, from, to)) {
        const n = DOC_NUM[row.nature] ?? 1;
        let g = groups.get(n);
        if (!g) groups.set(n, (g = { doc_num: n, doc_typ: row.nature, docs: [] }));
        g.docs.push({
          num: g.docs.length + 1,
          from: row.from,
          to: row.to,
          totnum: row.total,
          cancel: row.cancelled,
          net_issue: row.netIssued,
        });
        total += row.total;
      }
      if (groups.size)
        json.doc_issue = { doc_det: [...groups.values()].sort((a, b) => a.doc_num - b.doc_num) };
      sections.push(
        section(
          'doc',
          '13',
          'Documents Issued',
          total,
          [...groups.values()].reduce((s, g) => s + g.docs.length, 0),
          zero(),
          0,
          drill('docs'),
        ),
      );
    }

    const outward = gstDocs(books, from, to).filter((d) => d.direction === 'outward');
    return {
      fp: returnPeriod(from, to, 'R1'),
      json,
      sections,
      issues,
      blocked,
      total: outward.length,
      ready: fatal ? 0 : outward.filter((d) => !blocked.has(d.voucherId) && !d.issues.length).length,
      fatal,
    };
  });
}

/* ============================================================ GSTR-3B ===== */

interface Tax3b {
  txval?: number;
  iamt?: number;
  camt?: number;
  samt?: number;
  csamt?: number;
}

export interface Gstr3bJson {
  gstin: string;
  ret_period: string;
  sup_details: {
    osup_det: Required<Tax3b>;
    osup_zero: { txval: number; iamt: number; csamt: number };
    osup_nil_exmp: { txval: number };
    isup_rev: Required<Tax3b>;
    osup_nongst: { txval: number };
  };
  inter_sup: {
    unreg_details: { pos: string; txval: number; iamt: number }[];
    comp_details: { pos: string; txval: number; iamt: number }[];
    uin_details: { pos: string; txval: number; iamt: number }[];
  };
  itc_elg: {
    itc_avl: ({ ty: 'IMPG' | 'IMPS' | 'ISRC' | 'ISD' | 'OTH' } & Required<Omit<Tax3b, 'txval'>>)[];
    itc_rev: ({ ty: 'RUL' | 'OTH' } & Required<Omit<Tax3b, 'txval'>>)[];
    itc_net: Required<Omit<Tax3b, 'txval'>>;
    itc_inelg: ({ ty: 'RUL' | 'OTH' } & Required<Omit<Tax3b, 'txval'>>)[];
  };
  inward_sup: { isup_details: { ty: 'GST' | 'NONGST'; inter: number; intra: number }[] };
  intr_ltfee: { intr_details: Required<Omit<Tax3b, 'txval'>>; ltfee_details: Required<Omit<Tax3b, 'txval'>> };
}

export interface Gstr3bFiling {
  fp: string | null;
  json: Gstr3bJson;
  sections: FilingSection[];
  issues: FilingIssue[];
  total: number;
  ready: number;
  fatal: boolean;
}

function heads(a: Acc): { iamt: number; camt: number; samt: number; csamt: number } {
  return { iamt: round2(a.igst), camt: round2(a.cgst), samt: round2(a.sgst), csamt: round2(a.cess) };
}

/** Interest / late fee booked by GST stat adjustments for the period (credits to the GST duty ledgers). */
function statCharges(books: Books, from: ISODate, to: ISODate, adjustment: 'interest' | 'late-fee'): Acc {
  const a = zero();
  for (const v of statVouchers(books)) {
    const s = v.data.stat!;
    if (s.taxType !== 'GST' || s.kind !== 'adjustment' || s.adjustment !== adjustment) continue;
    if (s.from < from || s.to > to || v.data.isCancelled || v.data.isOptional) continue;
    for (const e of v.data.ledgerEntries) {
      const head = isGstLedger(books, e.ledgerId);
      if (!head || e.amount >= 0) continue;
      const k = head === 'IGST' ? 'igst' : head === 'CGST' ? 'cgst' : head === 'SGST' ? 'sgst' : 'cess';
      a[k] -= e.amount;
    }
  }
  return a;
}

/** GSTR-3B JSON of a period (the figures of the GSTR-3B report) and its summary. */
export function gstr3bFiling(books: Books, from: ISODate, to: ISODate): Gstr3bFiling {
  return memo(books, `r3b|${from}|${to}`, () => {
    const r = gstr3b(books, from, to);
    const issues = gstr3bIssues(books, from, to);
    const fatal = issues.some((i) => i.severity === 'error' && !i.voucherId);
    const row = (id: string) => r.rows.find((x) => x.id === id)!;
    const accOf = (id: string): Acc => {
      const x = row(id);
      return { taxable: x.taxable, igst: x.igst, cgst: x.cgst, sgst: x.sgst, cess: x.cess };
    };
    const drill = (id: string) => ({ screen: 'report.gstr3b', params: { section: id, from, to } });
    const sections: FilingSection[] = [];
    const push = (
      id: string,
      table: string,
      label: string,
      a: Acc,
      count: number,
      d?: FilingSection['drill'],
    ) =>
      sections.push(
        section(id, table, label, count, count, a, a.taxable + a.igst + a.cgst + a.sgst + a.cess, d),
      );

    const a31 = accOf('3.1a');
    const b31 = accOf('3.1b');
    const c31 = accOf('3.1c');
    const d31 = accOf('3.1d');
    const e31 = accOf('3.1e');
    push(
      'osup_det',
      '3.1(a)',
      'Outward taxable supplies (other than zero / nil rated, exempted)',
      a31,
      row('3.1a').docs.length,
      drill('3.1a'),
    );
    push(
      'osup_zero',
      '3.1(b)',
      'Outward taxable supplies (zero rated)',
      b31,
      row('3.1b').docs.length,
      drill('3.1b'),
    );
    push(
      'osup_nil_exmp',
      '3.1(c)',
      'Other outward supplies (nil rated, exempted)',
      c31,
      row('3.1c').docs.length,
      drill('3.1c'),
    );
    push('isup_rev', '3.1(d)', 'Inward supplies (liable to reverse charge)', d31, row('3.1d').docs.length);
    push('osup_nongst', '3.1(e)', 'Non-GST outward supplies', e31, row('3.1e').docs.length, drill('3.1e'));

    // 3.2 inter-state supplies to unregistered persons / composition dealers / UIN holders, by place of supply.
    const byPos = (docs: SectionDoc[]) => {
      const m = new Map<string, { pos: string; txval: number; iamt: number }>();
      for (const s of docs) {
        const p = stateCodeOf(s.doc.placeOfSupply);
        const x = m.get(p) ?? { pos: p, txval: 0, iamt: 0 };
        x.txval += s.taxable;
        x.iamt += s.igst;
        m.set(p, x);
      }
      return [...m.values()]
        .sort((a, b) => a.pos.localeCompare(b.pos))
        .map((x) => ({ pos: x.pos, txval: round2(x.txval), iamt: round2(x.iamt) }))
        .filter((x) => x.txval || x.iamt);
    };
    const unreg = byPos(row('3.2').docs);
    const compDocs = row('3.1a').docs.filter(
      (s) => !s.doc.intra && s.doc.registered && s.doc.regType === 'composition',
    );
    const comp = byPos(compDocs);
    const sumPos = (l: { txval: number; iamt: number }[]) => ({
      ...zero(),
      taxable: l.reduce((s, x) => s + x.txval, 0),
      igst: l.reduce((s, x) => s + x.iamt, 0),
    });
    push(
      'unreg_details',
      '3.2',
      'Inter-State supplies to unregistered persons',
      sumPos(unreg),
      row('3.2').docs.length,
      drill('3.2'),
    );
    push(
      'comp_details',
      '3.2',
      'Inter-State supplies to composition taxable persons',
      sumPos(comp),
      compDocs.length,
    );

    // 4 Eligible ITC: imports of goods / services from overseas suppliers, the rest "All other ITC".
    const impg = zero();
    const imps = zero();
    const oth = zero();
    for (const s of row('4A').docs) {
      const target = s.doc.isExport ? (s.doc.lines.some((l) => l.stockItemId) ? impg : imps) : oth;
      addTo(target, s);
    }
    const rev = accOf('4B');
    const net = accOf('4C');
    push(
      'itc_impg',
      '4(A)(1)',
      'ITC Available - Import of goods',
      impg,
      row('4A').docs.filter((s) => s.doc.isExport && s.doc.lines.some((l) => l.stockItemId)).length,
    );
    push(
      'itc_imps',
      '4(A)(2)',
      'ITC Available - Import of services',
      imps,
      row('4A').docs.filter((s) => s.doc.isExport && !s.doc.lines.some((l) => l.stockItemId)).length,
    );
    push(
      'itc_oth',
      '4(A)(5)',
      'ITC Available - All other ITC',
      oth,
      row('4A').docs.filter((s) => !s.doc.isExport).length,
      drill('4A'),
    );
    push('itc_rev', '4(B)(2)', 'ITC Reversed - Others', rev, row('4B').docs.length, drill('4B'));
    push(
      'itc_net',
      '4(C)',
      'Net ITC Available (A) - (B)',
      { ...net, taxable: 0 },
      row('4C').docs.length,
      drill('4C'),
    );

    // 5 Exempt, nil rated and non-GST inward supplies.
    const inward = { gstInter: 0, gstIntra: 0, ngInter: 0, ngIntra: 0 };
    for (const s of row('5inter').docs) {
      inward.gstInter += s.sign * (s.doc.nilRated + s.doc.exempt);
      inward.ngInter += s.sign * s.doc.nonGst;
    }
    for (const s of row('5intra').docs) {
      inward.gstIntra += s.sign * (s.doc.nilRated + s.doc.exempt);
      inward.ngIntra += s.sign * s.doc.nonGst;
    }
    push(
      'isup_gst',
      '5',
      'Exempt and nil rated inward supplies',
      { ...zero(), taxable: inward.gstInter + inward.gstIntra },
      row('5').docs.length,
      drill('5'),
    );
    push(
      'isup_nongst',
      '5',
      'Non-GST inward supplies',
      { ...zero(), taxable: inward.ngInter + inward.ngIntra },
      0,
    );

    // 5.1 Interest and late fee (GST stat adjustments of the period).
    const intr = statCharges(books, from, to, 'interest');
    const fee = statCharges(books, from, to, 'late-fee');
    push('intr', '5.1', 'Interest', intr, 0);
    push('ltfee', '5.1', 'Late fee', fee, 0);

    const z = zero();
    const json: Gstr3bJson = {
      gstin: books.data.gstin.trim().toUpperCase(),
      ret_period: returnPeriod(from, to, 'R3B') ?? periodOf(to),
      sup_details: {
        osup_det: { txval: round2(a31.taxable), ...heads(a31) },
        osup_zero: { txval: round2(b31.taxable), iamt: round2(b31.igst), csamt: round2(b31.cess) },
        osup_nil_exmp: { txval: round2(c31.taxable) },
        isup_rev: { txval: round2(d31.taxable), ...heads(d31) },
        osup_nongst: { txval: round2(e31.taxable) },
      },
      inter_sup: { unreg_details: unreg, comp_details: comp, uin_details: [] },
      itc_elg: {
        itc_avl: [
          { ty: 'IMPG', ...heads(impg) },
          { ty: 'IMPS', ...heads(imps) },
          { ty: 'ISRC', ...heads(z) },
          { ty: 'ISD', ...heads(z) },
          { ty: 'OTH', ...heads(oth) },
        ],
        itc_rev: [
          { ty: 'RUL', ...heads(z) },
          { ty: 'OTH', ...heads(rev) },
        ],
        itc_net: heads(net),
        itc_inelg: [
          { ty: 'RUL', ...heads(z) },
          { ty: 'OTH', ...heads(z) },
        ],
      },
      inward_sup: {
        isup_details: [
          { ty: 'GST', inter: round2(inward.gstInter), intra: round2(inward.gstIntra) },
          { ty: 'NONGST', inter: round2(inward.ngInter), intra: round2(inward.ngIntra) },
        ],
      },
      intr_ltfee: { intr_details: heads(intr), ltfee_details: heads(fee) },
    };
    const docs = gstDocs(books, from, to);
    const flagged = new Set(
      issues.filter((i) => i.severity === 'error' && i.voucherId).map((i) => i.voucherId),
    );
    return {
      fp: returnPeriod(from, to, 'R3B'),
      json,
      sections,
      issues,
      total: docs.length,
      ready: fatal ? 0 : docs.filter((d) => !flagged.has(d.voucherId)).length,
      fatal,
    };
  });
}

/** File name the portal / offline tool expects: returns_<MMYYYY>_R1_<GSTIN>.json. */
export function returnFileName(ret: ReturnCode, fp: string, gstin: string): string {
  return `returns_${fp}_${ret}_${gstin.trim().toUpperCase() || 'GSTIN'}.json`;
}

/* ========================================================= return status === */

function covers(f: GstFiling, date: ISODate): boolean {
  if (f.from && f.to) return date >= f.from && date <= f.to;
  return periodOf(date) === f.period;
}

/** The filing of a return for a period "MMYYYY" (a quarterly filing covers each of its months). */
export function filingOf(company: Company, ret: GstFiling['ret'], period: string): GstFiling | undefined {
  const month = `${period.slice(2, 6)}-${period.slice(0, 2)}-01`;
  return company.gstFilings?.find((f) => f.ret === ret && (f.period === period || covers(f, month)));
}

/** Company data with the filing of (ret, period) set (or removed with null). */
export function withFiling(
  company: Company,
  ret: GstFiling['ret'],
  period: string,
  filing: { arn: string; filedOn: ISODate; from?: ISODate; to?: ISODate } | null,
): Company {
  const rest = (company.gstFilings ?? []).filter((f) => !(f.ret === ret && f.period === period));
  const next = filing ? [...rest, { ret, period, ...filing }] : rest;
  next.sort(
    (a, b) =>
      a.period.slice(2).localeCompare(b.period.slice(2)) ||
      a.period.localeCompare(b.period) ||
      a.ret.localeCompare(b.ret),
  );
  const out: Company = { ...company, gstFilings: next };
  if (!next.length) delete out.gstFilings;
  return out;
}

/** ARN problem (15 characters, letters and digits). */
export function arnProblem(arn: string): string | null {
  const a = arn.trim().toUpperCase();
  if (!a) return 'ARN is not specified';
  if (!/^[A-Z0-9]{15}$/.test(a)) return 'ARN must have 15 letters and digits (e.g. AA2704260123456)';
  return null;
}

/**
 * Warnings before saving a voucher dated in a period whose GSTR-1 / GSTR-3B is marked
 * filed (the new date and, when altering, the old one). Not a block: Tally asks.
 */
export function filedWarnings(books: Books, voucher: Voucher, previous?: Voucher): string[] {
  const filings = books.data.gstFilings;
  if (!filings?.length) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of previous ? [voucher, previous] : [voucher]) {
    const rec = {
      id: '__filed-check__',
      companyId: books.companyId,
      kind: 'voucher',
      data: v,
      deleted: false,
      updatedAt: '',
    } as TallyRecord<'voucher'>;
    const base = books.baseOf(rec);
    if (!GST_BASES.has(base)) continue;
    const d = gstDocOf(books, rec);
    if (!d) continue;
    const rets: GstFiling['ret'][] = d.direction === 'outward' ? ['GSTR-1', 'GSTR-3B'] : ['GSTR-3B'];
    for (const ret of rets) {
      const f = filings.find((x) => x.ret === ret && covers(x, v.date));
      if (!f) continue;
      const k = `${f.ret}|${f.period}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(
        `${f.ret} for ${periodLabel(f.period)} is filed (ARN ${f.arn}, ${formatDate(f.filedOn)}): this voucher changes a filed return.`,
      );
    }
  }
  return out;
}

/* ===================================================== stat payments ====== */

type Head = keyof TaxHeads;
const HEADS: Head[] = ['igst', 'cgst', 'sgst', 'cess'];
const HEAD_LABEL: Record<Head, string> = { igst: 'IGST', cgst: 'CGST', sgst: 'SGST/UTGST', cess: 'Cess' };
const headKey = (h: string): Head =>
  h === 'IGST' ? 'igst' : h === 'CGST' ? 'cgst' : h === 'SGST' ? 'sgst' : 'cess';

/** Vouchers with a stat payment / adjustment (memoised per Books). */
export function statVouchers(books: Books): TallyRecord<'voucher'>[] {
  return memo(books, 'stat-vouchers', () => books.vouchers.filter((v) => v.data.stat));
}

/** GST duty ledgers per head: output (liability) and input (ITC) — by name, else the one ledger of the head. */
export function gstDutyLedgers(books: Books): {
  output: Partial<Record<Head, string>>;
  input: Partial<Record<Head, string>>;
} {
  return memo(books, 'duty-ledgers', () => {
    const output: Partial<Record<Head, string>> = {};
    const input: Partial<Record<Head, string>> = {};
    const plain: Partial<Record<Head, string>> = {};
    const list = [...books.ledgers.values()].sort((a, b) => a.data.name.localeCompare(b.data.name));
    for (const l of list) {
      const head = isGstLedger(books, l.id);
      if (!head) continue;
      const h = headKey(head);
      if (/input/i.test(l.data.name)) input[h] ??= l.id;
      else if (/output/i.test(l.data.name)) output[h] ??= l.id;
      else plain[h] ??= l.id;
    }
    for (const h of HEADS) {
      output[h] ??= plain[h];
      input[h] ??= plain[h];
    }
    return { output, input };
  });
}

function samePeriod(
  v: TallyRecord<'voucher'>,
  kind: 'payment' | 'adjustment',
  ctx: StatContext,
  match: (s: NonNullable<Voucher['stat']>) => boolean,
): boolean {
  const s = v.data.stat;
  if (!s || s.taxType !== 'GST' || s.kind !== kind || v.id === ctx.voucherId) return false;
  if (v.data.isCancelled || v.data.isOptional) return false;
  return s.from === ctx.from && s.to === ctx.to && match(s);
}

function linesFrom(map: Map<string, number>, notes: Map<string, string>): StatLine[] {
  const out: StatLine[] = [];
  for (const [ledgerId, amount] of map) {
    const a = round2(amount);
    if (Math.abs(a) < 0.005) continue;
    out.push({ ledgerId, amount: a, note: notes.get(ledgerId) });
  }
  // Debits first, then credits; each in the order of the heads (IGST, CGST, SGST, Cess).
  return out.sort((a, b) => Number(b.amount > 0) - Number(a.amount > 0));
}

function add(map: Map<string, number>, id: string | undefined, amount: number) {
  if (!id || !amount) return;
  map.set(id, (map.get(id) ?? 0) + amount);
}

/**
 * ITC set-off of a period in the order of utilisation (CGST Act s.49(5), s.49A, Rule 88A —
 * engine/gst-reports setOff): IGST credit → IGST, then CGST, then SGST; CGST credit → CGST,
 * then IGST; SGST credit → SGST, then IGST; Cess → Cess. Dr the output ledger of the head
 * paid, Cr the input ledger of the credit used.
 */
export function setOffLines(books: Books, from: ISODate, to: ISODate): StatLine[] {
  const r = gstr3b(books, from, to);
  const { payment } = setOff(r.liability, r.itc);
  const { output, input } = gstDutyLedgers(books);
  const map = new Map<string, number>();
  const notes = new Map<string, string>();
  for (const p of payment) {
    const by: [Head, number][] = [
      ['igst', p.byIgst],
      ['cgst', p.byCgst],
      ['sgst', p.bySgst],
      ['cess', p.byCess],
    ];
    for (const [credit, amount] of by) {
      if (amount <= 0) continue;
      const dr = output[p.head];
      const cr = input[credit];
      if (!dr || !cr) continue;
      add(map, dr, amount);
      add(map, cr, -amount);
      notes.set(dr, `${HEAD_LABEL[p.head]} liability`);
      notes.set(cr, `${HEAD_LABEL[credit]} credit`);
    }
  }
  return linesFrom(map, notes);
}

const GST_OPTIONS: StatOption[] = [
  { value: 'tax', label: 'Tax' },
  { value: 'interest', label: 'Interest' },
  { value: 'late-fee', label: 'Late Fee' },
];

export const GST_ADJUSTMENTS: StatOption[] = [
  { value: 'set-off', label: 'Set Off of Input Tax Credit' },
  { value: 'itc-reversal', label: 'Reversal of Input Tax Credit' },
  { value: 'interest', label: 'Interest' },
  { value: 'late-fee', label: 'Late Fee' },
];

function ledgerByName(books: Books, pattern: RegExp, groups: string[]): string | undefined {
  for (const l of [...books.ledgers.values()].sort((a, b) => a.data.name.localeCompare(b.data.name)))
    if (pattern.test(l.data.name) && groups.some((g) => books.isUnder(l.data.groupId, g))) return l.id;
  return undefined;
}

/** GST provider of the Stat Payment / Stat Adjustment registry. */
export const GST_STAT_PROVIDER: StatTaxProvider = {
  id: 'GST',
  label: 'GST',
  options: () => GST_OPTIONS,
  optionsLabel: 'Type of Payment',
  adjustmentOptions: false,
  pendingPayment(ctx) {
    const { books } = ctx;
    const option = ctx.option || 'tax';
    const { output } = gstDutyLedgers(books);
    const due = new Map<string, number>();
    const notes = new Map<string, string>();
    if (option === 'tax') {
      // GSTR-3B 6.1 "Tax payable in cash" of each head (after ITC set-off).
      for (const p of gstr3b(books, ctx.from, ctx.to).payment) {
        add(due, output[p.head], p.cash);
        if (output[p.head]) notes.set(output[p.head]!, `${HEAD_LABEL[p.head]} payable in cash`);
      }
    } else {
      for (const v of statVouchers(books)) {
        if (!samePeriod(v, 'adjustment', ctx, (s) => s.adjustment === option)) continue;
        for (const e of v.data.ledgerEntries)
          if (isGstLedger(books, e.ledgerId) && e.amount < 0) {
            add(due, e.ledgerId, -e.amount);
            notes.set(e.ledgerId, option === 'interest' ? 'Interest' : 'Late fee');
          }
      }
    }
    // Less what earlier stat payments of the same period already paid.
    for (const v of statVouchers(books)) {
      if (!samePeriod(v, 'payment', ctx, (s) => (s.option || 'tax') === option)) continue;
      for (const e of v.data.ledgerEntries)
        if (due.has(e.ledgerId) && e.amount > 0) add(due, e.ledgerId, -e.amount);
    }
    for (const [id, a] of due) if (a < 0.005) due.delete(id);
    return linesFrom(due, notes);
  },
  adjustments: () => GST_ADJUSTMENTS,
  adjustmentLines(ctx) {
    const { books } = ctx;
    const { output, input } = gstDutyLedgers(books);
    if (ctx.adjustment === 'set-off') {
      const want = new Map<string, number>();
      const notes = new Map<string, string>();
      for (const l of setOffLines(books, ctx.from, ctx.to)) {
        add(want, l.ledgerId, l.amount);
        if (l.note) notes.set(l.ledgerId, l.note);
      }
      // Less set-off journals already passed for the same period.
      for (const v of statVouchers(books)) {
        if (!samePeriod(v, 'adjustment', ctx, (s) => s.adjustment === 'set-off')) continue;
        for (const e of v.data.ledgerEntries as LedgerEntry[])
          if (want.has(e.ledgerId)) add(want, e.ledgerId, -e.amount);
      }
      return linesFrom(want, notes);
    }
    const r = gstr3b(books, ctx.from, ctx.to);
    const used = HEADS.filter((h) => r.liability[h] > 0 || r.itc[h] > 0);
    const heads = used.length ? used : (['cgst', 'sgst'] as Head[]);
    const out: StatLine[] = [];
    const zeroLine = (id: string | undefined, note: string) => {
      // No amount to fill in: the side the user enters it on (duty ledger Cr, expense Dr).
      if (id && !out.some((l) => l.ledgerId === id))
        out.push({ ledgerId: id, amount: 0, note, meta: { side: isGstLedger(books, id) ? 'Cr' : 'Dr' } });
    };
    if (ctx.adjustment === 'itc-reversal') {
      zeroLine(
        ledgerByName(books, /revers|ineligible|itc/i, ['Indirect Expenses', 'Direct Expenses']),
        'ITC reversed (expense)',
      );
      for (const h of heads) zeroLine(input[h], `${HEAD_LABEL[h]} credit reversed`);
    } else if (ctx.adjustment === 'interest') {
      zeroLine(ledgerByName(books, /interest/i, ['Indirect Expenses']), 'Interest on GST');
      for (const h of heads) if (h !== 'cess') zeroLine(output[h], `${HEAD_LABEL[h]} interest payable`);
    } else if (ctx.adjustment === 'late-fee') {
      zeroLine(ledgerByName(books, /late\s*fee|penalt/i, ['Indirect Expenses']), 'Late fee');
      zeroLine(output.cgst, 'CGST late fee payable');
      zeroLine(output.sgst, 'SGST late fee payable');
    }
    return out;
  },
  challanFields: [
    { key: 'cpin', label: 'CPIN' },
    { key: 'challanDate', label: 'Challan Date', type: 'date' },
    { key: 'cin', label: 'CIN' },
    { key: 'brn', label: 'BRN' },
    { key: 'bank', label: 'Bank Name' },
  ],
};

/* ================================================= challan reconciliation */

export interface ChallanRow {
  voucherId: string;
  date: ISODate;
  number: string;
  voucherType: string;
  taxType: string;
  option: string;
  from: ISODate;
  to: ISODate;
  amount: number;
  challan: Record<string, string>;
  /** Challan No. (CPIN / challan no.) and date are both filled. */
  reconciled: boolean;
}

/** Stat payments of a period with their challan details (Challan Reconciliation). */
export function challanRows(books: Books, from: ISODate, to: ISODate, taxType?: string): ChallanRow[] {
  return memo(books, `challans|${from}|${to}|${taxType ?? ''}`, () =>
    statVouchers(books)
      .filter(
        (v) =>
          v.data.stat!.kind === 'payment' &&
          !v.data.isCancelled &&
          v.data.date >= from &&
          v.data.date <= to &&
          (!taxType || v.data.stat!.taxType === taxType),
      )
      .map((v) => {
        const s = v.data.stat!;
        const challan = s.challan ?? {};
        // Paid: the bank's CIN / BRN (GST) or challan no. (TDS) with the challan date.
        const no = challan.cin || challan.brn || challan.challanNo || '';
        return {
          voucherId: v.id,
          date: v.data.date,
          number: v.data.number,
          voucherType: books.voucherTypeName(v),
          taxType: s.taxType,
          option: s.option ?? '',
          from: s.from,
          to: s.to,
          amount: round2(books.voucherAmount(v)),
          challan,
          reconciled: Boolean(no && challan.challanDate),
        };
      })
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) || a.number.localeCompare(b.number, undefined, { numeric: true }),
      ),
  );
}
