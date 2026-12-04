/**
 * The report table every download is made from (the same shape as
 * components/tally/core/export.tsx ExportTable), and the cell rules shared by
 * the .xlsx and PDF writers: which strings are really amounts ("1,234.00 Dr"),
 * dates ("1-Apr-26"), totals (bold) and indented sub-lines.
 *
 * Pure module (no DOM, no React).
 */
import { formatAmount, MONTHS } from '@/lib/tally/format';

export type Cell = string | number | null;

export interface ReportTable {
  title: string;
  subtitle?: string;
  columns: string[];
  rows: Cell[][];
  /** Rows (indices into `rows`) printed bold; default: rows whose first cell starts with "Total" / "Grand Total". */
  boldRows?: number[];
}

/** Company block printed above a report (Tally-style header). */
export interface CompanyHeader {
  name: string;
  address?: string;
  gstin?: string;
}

/* ------------------------------------------------------------ cell kinds */

export type CellKind =
  | { t: 'empty' }
  | { t: 'text'; text: string; indent: number }
  | { t: 'number'; value: number }
  /** +Dr / −Cr; printed as "1,234.00 Dr". */
  | { t: 'drcr'; value: number }
  /** Excel serial day number (1900 system). */
  | { t: 'date'; serial: number; text: string };

const DRCR_RE = /^(\(-\)|-)?\s*(\d{1,3}(?:,\d{2,3})*|\d+)(\.\d+)?\s*(Dr|Cr)$/;
const AMOUNT_RE = /^(\(-\)|-)?\s*(\d{1,3}(?:,\d{2,3})+|\d+)\.\d{2}$/;
const DATE_RE = /^(\d{1,2})-([A-Z][a-z]{2})-(\d{2}|\d{4})$/;

function toNumber(sign: string | undefined, int: string, frac: string | undefined): number {
  const n = Number(`${int.replace(/,/g, '')}${frac ?? ''}`);
  return sign ? -n : n;
}

/** Excel serial of a calendar date (1900 date system; 1-Jan-1900 = 1, with Lotus's 29-Feb-1900). */
export function excelSerial(y: number, m: number, d: number): number {
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86_400_000);
}

/** Classify a cell (amount strings and Tally dates become numbers / dates). */
export function classify(v: Cell | undefined): CellKind {
  if (v === null || v === undefined || v === '') return { t: 'empty' };
  if (typeof v === 'number') return Number.isFinite(v) ? { t: 'number', value: v } : { t: 'empty' };
  const s = v.trim();
  if (!s) return { t: 'empty' };
  let m = DRCR_RE.exec(s);
  if (m) {
    const n = Math.abs(toNumber(m[1], m[2]!, m[3]));
    return { t: 'drcr', value: m[4] === 'Cr' ? -n : n };
  }
  m = AMOUNT_RE.exec(s);
  if (m) return { t: 'number', value: toNumber(m[1], m[2]!, s.slice(s.lastIndexOf('.'))) };
  m = DATE_RE.exec(s);
  if (m) {
    const month = MONTHS.indexOf(m[2]!);
    const day = Number(m[1]);
    const year = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    if (month >= 0 && day >= 1 && day <= 31)
      return { t: 'date', serial: excelSerial(year, month + 1, day), text: s };
  }
  const lead = /^ */.exec(v)![0].length;
  return { t: 'text', text: v.trimEnd().slice(lead), indent: Math.min(4, Math.floor(lead / 2)) };
}

/** Display text of a cell (amounts in Indian format, Dr/Cr kept). */
export function cellText(v: Cell | undefined): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? formatAmount(v) : '';
  return v;
}

/** Rows printed bold: the table's own list, else lines that start with "Total" / "Grand Total". */
export function boldRowSet(t: ReportTable): Set<number> {
  if (t.boldRows) return new Set(t.boldRows);
  const out = new Set<number>();
  t.rows.forEach((r, i) => {
    const first = r.find((c) => typeof c === 'string' && c.trim());
    if (typeof first === 'string' && /^\s*(grand\s+total|total)\b/i.test(first)) out.add(i);
  });
  return out;
}

/** Which columns hold amounts (any number or amount string) — right-aligned in print. */
export function numericColumns(t: ReportTable): boolean[] {
  return t.columns.map((_, i) => {
    let numeric = 0;
    let text = 0;
    const step = Math.max(1, Math.floor(t.rows.length / 400));
    for (let r = 0; r < t.rows.length; r += step) {
      const k = classify(t.rows[r]![i]);
      if (k.t === 'number' || k.t === 'drcr') numeric++;
      else if (k.t === 'text') text++;
    }
    return numeric > 0 && numeric >= text;
  });
}

/** A file / sheet friendly title. */
export function plainTitle(t: ReportTable): string {
  return t.title.trim() || 'Report';
}
