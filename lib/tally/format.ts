/**
 * Tally-style formatting and parsing: dates ("1-Apr-26"), Indian digit grouping
 * ("1,00,000.00"), Dr/Cr balances, and lenient input parsing (dates like "1.4",
 * amounts like "1200*3").
 */
import type { ISODate } from './types';

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/* ---------------------------------------------------------------- numbers -- */

/** Round to 2 decimals (half away from zero), killing float noise. */
export function round2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  const r = Math.round((Math.abs(n) + Number.EPSILON) * 100) / 100;
  return n < 0 ? -r : r;
}

export function roundTo(n: number, decimals: number): number {
  if (!Number.isFinite(n)) return 0;
  const f = 10 ** decimals;
  const r = Math.round((Math.abs(n) + Number.EPSILON) * f) / f;
  return n < 0 ? -r : r;
}

/** Indian digit grouping of a non-negative integer string: 1234567 → 12,34,567. */
function groupIndian(intPart: string): string {
  if (intPart.length <= 3) return intPart;
  const last3 = intPart.slice(-3);
  const rest = intPart.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${last3}`;
}

/** "1,00,000.00" (always 2 decimals). Negative numbers get a leading "(-)" like Tally. */
export function formatAmount(n: number, opts: { decimals?: number; blankZero?: boolean } = {}): string {
  const decimals = opts.decimals ?? 2;
  const v = roundTo(n, decimals);
  if (opts.blankZero && v === 0) return '';
  const [i, d] = Math.abs(v).toFixed(decimals).split('.');
  const body = decimals > 0 ? `${groupIndian(i!)}.${d}` : groupIndian(i!);
  return v < 0 ? `(-)${body}` : body;
}

/** Absolute amount with Dr/Cr suffix: +500 → "500.00 Dr", −500 → "500.00 Cr". Zero → "" or "0.00". */
export function formatDrCr(n: number, opts: { blankZero?: boolean } = {}): string {
  const v = round2(n);
  if (v === 0) return opts.blankZero ? '' : '';
  return `${formatAmount(Math.abs(v))} ${v > 0 ? 'Dr' : 'Cr'}`;
}

/** Quantity with unit: "12 Pcs", "1.50 Kg". */
export function formatQty(qty: number, unit?: string, decimals = 0): string {
  const v = roundTo(qty, decimals);
  if (v === 0 && !unit) return '';
  const [i, d] = Math.abs(v).toFixed(decimals).split('.');
  const body = decimals > 0 ? `${groupIndian(i!)}.${d}` : groupIndian(i!);
  return `${v < 0 ? '(-)' : ''}${body}${unit ? ` ${unit}` : ''}`;
}

/**
 * Parse an amount typed by the user. Accepts grouping commas, a trailing Dr/Cr,
 * and simple arithmetic (+ − × ÷, parentheses) like Tally's calculator fields.
 * Returns null for invalid input.
 */
export function parseAmount(input: string): number | null {
  const raw = input.trim().replace(/,/g, '');
  if (!raw) return null;
  let sign = 1;
  let expr = raw;
  const drcr = /\s*(dr|cr)\.?$/i.exec(expr);
  if (drcr) {
    sign = drcr[1]!.toLowerCase() === 'cr' ? -1 : 1;
    expr = expr.slice(0, drcr.index);
  }
  const value = evalArithmetic(expr);
  if (value === null) return null;
  return round2(value * sign);
}

/** Tiny safe arithmetic evaluator (no eval). */
export function evalArithmetic(expr: string): number | null {
  const s = expr.replace(/\s+/g, '').replace(/x/gi, '*');
  if (!s || /[^0-9+\-*/().%]/.test(s)) return null;
  let pos = 0;
  const peek = () => s[pos];
  function parseExpr(): number | null {
    let left = parseTerm();
    if (left === null) return null;
    while (peek() === '+' || peek() === '-') {
      const op = s[pos++];
      const right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }
  function parseTerm(): number | null {
    let left = parseFactor();
    if (left === null) return null;
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = s[pos++];
      if (op === '%') {
        left = left / 100;
        continue;
      }
      const right = parseFactor();
      if (right === null) return null;
      if (op === '/' && right === 0) return null;
      left = op === '*' ? left * right : left / right;
    }
    return left;
  }
  function parseFactor(): number | null {
    if (peek() === '-') {
      pos++;
      const f = parseFactor();
      return f === null ? null : -f;
    }
    if (peek() === '+') {
      pos++;
      return parseFactor();
    }
    if (peek() === '(') {
      pos++;
      const v = parseExpr();
      if (peek() !== ')') return null;
      pos++;
      return v;
    }
    const m = /^\d*\.?\d+|^\d+\.?/.exec(s.slice(pos));
    if (!m) return null;
    pos += m[0].length;
    return Number(m[0]);
  }
  const result = parseExpr();
  if (result === null || pos !== s.length || !Number.isFinite(result)) return null;
  return result;
}

/** Parse a quantity like "12", "12 pcs", "1.5". */
export function parseQty(input: string): number | null {
  const m = /^\s*(-?[\d.,]+(?:\s*[-+*/x]\s*[\d.]+)*)/i.exec(input);
  if (!m) return null;
  return evalArithmetic(m[1]!.replace(/,/g, ''));
}

/* ------------------------------------------------------------------ dates -- */

export function toISO(y: number, m: number, d: number): ISODate {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function parseISO(date: ISODate): { y: number; m: number; d: number } {
  const [y, m, d] = date.split('-').map(Number);
  return { y: y!, m: m!, d: d! };
}

export function isValidDate(y: number, m: number, d: number): boolean {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= daysInMonth(y, m);
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function todayISO(): ISODate {
  const now = new Date();
  return toISO(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function addDays(date: ISODate, days: number): ISODate {
  const { y, m, d } = parseISO(date);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return toISO(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

export function addMonths(date: ISODate, months: number): ISODate {
  const { y, m, d } = parseISO(date);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return toISO(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

export function endOfMonth(date: ISODate): ISODate {
  const { y, m } = parseISO(date);
  return toISO(y, m, daysInMonth(y, m));
}

export function startOfMonth(date: ISODate): ISODate {
  const { y, m } = parseISO(date);
  return toISO(y, m, 1);
}

/** Last day of the financial year that starts on `fyStart`. */
export function fyEnd(fyStart: ISODate): ISODate {
  return addDays(addMonths(fyStart, 12), -1);
}

export function daysBetween(from: ISODate, to: ISODate): number {
  const a = parseISO(from);
  const b = parseISO(to);
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86_400_000);
}

export function weekday(date: ISODate): string {
  const { y, m, d } = parseISO(date);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!;
}

/** "1-Apr-26" (Tally short date). */
export function formatDate(date: ISODate | null | undefined): string {
  if (!date) return '';
  const { y, m, d } = parseISO(date);
  return `${d}-${MONTHS[m - 1]}-${String(y).slice(-2)}`;
}

/** "1-Apr-2026". */
export function formatDateLong(date: ISODate | null | undefined): string {
  if (!date) return '';
  const { y, m, d } = parseISO(date);
  return `${d}-${MONTHS[m - 1]}-${y}`;
}

/** "Thursday, 3-Dec-2026". */
export function formatDateWithDay(date: ISODate | null | undefined): string {
  if (!date) return '';
  return `${weekday(date)}, ${formatDateLong(date)}`;
}

/** "Apr-26". */
export function formatMonth(date: ISODate): string {
  const { y, m } = parseISO(date);
  return `${MONTHS[m - 1]}-${String(y).slice(-2)}`;
}

/** "1-Apr-26 to 31-Mar-27". */
export function formatPeriod(from: ISODate, to: ISODate): string {
  return `${formatDate(from)} to ${formatDate(to)}`;
}

/**
 * Parse a date typed like Tally accepts: "1", "1-4", "1.4", "1/4/26", "1-4-2026",
 * "1-apr", "1 Apr 26", "20260401". Missing parts come from `reference`
 * (month/year of the current date); a 2-digit year is 20yy. Returns null if invalid.
 */
export function parseDateInput(input: string, reference: ISODate): ISODate | null {
  const s = input.trim().toLowerCase();
  if (!s) return null;
  const ref = parseISO(reference);

  if (/^\d{8}$/.test(s)) {
    const y = Number(s.slice(0, 4));
    const m = Number(s.slice(4, 6));
    const d = Number(s.slice(6, 8));
    return isValidDate(y, m, d) ? toISO(y, m, d) : null;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const { y, m, d } = parseISO(s);
    return isValidDate(y, m, d) ? s : null;
  }

  const parts = s.split(/[\s\-./,]+/).filter(Boolean);
  if (parts.length === 0 || parts.length > 3) return null;
  const d = Number(parts[0]);
  if (!Number.isInteger(d)) return null;
  let m = ref.m;
  let y = ref.y;
  if (parts[1] !== undefined) {
    const mp = parts[1];
    if (/^\d+$/.test(mp)) m = Number(mp);
    else {
      const idx = MONTHS.findIndex((name) => mp.startsWith(name.toLowerCase()));
      if (idx < 0) return null;
      m = idx + 1;
    }
  }
  if (parts[2] !== undefined) {
    if (!/^\d+$/.test(parts[2])) return null;
    y = Number(parts[2]);
    if (parts[2].length <= 2) y = 2000 + y;
  } else if (parts[1] !== undefined) {
    // Month given but no year: pick the year that keeps the date inside the reference FY.
    const fyStartYear = ref.m >= 4 ? ref.y : ref.y - 1;
    y = m >= 4 ? fyStartYear : fyStartYear + 1;
  }
  return isValidDate(y, m, d) ? toISO(y, m, d) : null;
}

/** Months of the FY: [{ from, to, label: "April" }, …]. */
export function monthsOfPeriod(from: ISODate, to: ISODate): { from: ISODate; to: ISODate; label: string }[] {
  const out: { from: ISODate; to: ISODate; label: string }[] = [];
  let cursor = startOfMonth(from);
  while (cursor <= to) {
    const end = endOfMonth(cursor);
    out.push({
      from: cursor < from ? from : cursor,
      to: end > to ? to : end,
      label: MONTHS_LONG[parseISO(cursor).m - 1]!,
    });
    cursor = addMonths(cursor, 1);
  }
  return out;
}

/** Amount in words, Indian system: "Rupees One Lakh Twenty Thousand Only". */
export function amountInWords(n: number, currency = 'INR'): string {
  const ones = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = (x: number) =>
    x < 20 ? ones[x]! : `${tens[Math.floor(x / 10)]}${x % 10 ? ` ${ones[x % 10]}` : ''}`;
  const three = (x: number) => {
    const h = Math.floor(x / 100);
    const r = x % 100;
    return [h ? `${ones[h]} Hundred` : '', r ? two(r) : ''].filter(Boolean).join(' ');
  };
  const words = (x: number): string => {
    if (x === 0) return 'Zero';
    const parts: string[] = [];
    const crore = Math.floor(x / 10_000_000);
    x %= 10_000_000;
    const lakh = Math.floor(x / 100_000);
    x %= 100_000;
    const thousand = Math.floor(x / 1000);
    x %= 1000;
    if (crore) parts.push(`${words(crore)} Crore`);
    if (lakh) parts.push(`${two(lakh)} Lakh`);
    if (thousand) parts.push(`${two(thousand)} Thousand`);
    if (x) parts.push(three(x));
    return parts.join(' ');
  };
  const v = Math.abs(round2(n));
  const rupees = Math.floor(v);
  const paise = Math.round((v - rupees) * 100);
  const unit = currency === 'INR' ? 'INR' : currency;
  return `${unit} ${words(rupees)}${paise ? ` and ${two(paise)} paise` : ''} Only`;
}
