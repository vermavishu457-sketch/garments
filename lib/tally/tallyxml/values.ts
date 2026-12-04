/**
 * Tally's value formats (as written in its XML exports) ⇄ our values.
 *   amounts   "-1180.00"           (NEGATIVE = Debit)
 *   quantity  " 10 Pcs"            (leading space, unit symbol)
 *   rate      "100.00/Pcs"
 *   dates     "20260401"
 *   booleans  "Yes" / "No"
 *   numbers   " 18" (percentages, conversions, decimals)
 *   "not applicable" values start with &#4; ("\u0004 Primary", "\u0004 Not Applicable")
 */
import { round2, roundTo } from '../format';

/** Tally's "not applicable / primary" marker becomes ''. */
export function clean(s: string | undefined): string {
  if (!s) return '';
  const t = s.trim();
  if (!t || t.charCodeAt(0) === 4) return '';
  return t;
}

/** A parent name that means "top level". */
export function cleanParent(s: string | undefined): string {
  const t = clean(s);
  return /^primary$/i.test(t) ? '' : t;
}

export function yes(s: string | undefined): boolean {
  return /^\s*yes\s*$/i.test(s ?? '');
}

export function yesNo(b: boolean | undefined): string {
  return b ? 'Yes' : 'No';
}

/** Parse a plain or forex Tally amount ("-1180.00", "-$100.00 @ ₹ 83.00/$ = -₹ 8300.00"). */
export function parseTallyAmount(s: string | undefined): number {
  if (!s) return 0;
  let t = s;
  const eq = t.lastIndexOf('=');
  if (eq >= 0) t = t.slice(eq + 1);
  const neg = /-/.test(t);
  const m = /\d[\d,]*(?:\.\d+)?|\.\d+/.exec(t);
  if (!m) return 0;
  const v = Number(m[0].replace(/,/g, ''));
  if (!Number.isFinite(v)) return 0;
  return round2(neg ? -v : v);
}

/** "-1180.00" — always 2 decimals, '-' for negatives. */
export function fmtTallyAmount(n: number): string {
  const v = round2(n);
  return (v === 0 ? 0 : v).toFixed(2);
}

/** The foreign-currency part of a Tally forex amount (forex area). `forex` is signed like Tally's AMOUNT. */
export interface TallyForex {
  symbol: string;
  forex: number;
  rate: number;
}

/**
 * "-$1000.00 @ ₹ 83.25/$ = -₹ 83250.00" → { symbol: '$', forex: -1000, rate: 83.25 }.
 * null for a plain amount (no "@").
 */
export function parseTallyForex(s: string | undefined): TallyForex | null {
  if (!s || !s.includes('@')) return null;
  const at = s.indexOf('@');
  const left = s.slice(0, at).trim();
  let right = s.slice(at + 1);
  const eq = right.indexOf('=');
  if (eq >= 0) right = right.slice(0, eq);
  const m = /^(-)?\s*([^\d\s.,-]*)\s*(-)?\s*(\d[\d,]*(?:\.\d+)?|\.\d+)\s*([^\d\s.,]*)$/.exec(left);
  if (!m) return null;
  const symbol = (m[2] || m[5] || '').trim();
  const forex = Number(m[4]!.replace(/,/g, ''));
  const r = /(\d[\d,]*(?:\.\d+)?|\.\d+)/.exec(right.split('/')[0] ?? '');
  const rate = r ? Number(r[1]!.replace(/,/g, '')) : 0;
  if (!symbol || !Number.isFinite(forex) || !Number.isFinite(rate) || rate <= 0) return null;
  return { symbol, forex: m[1] || m[3] ? -forex : forex, rate };
}

/** Tally's forex amount text: "-$1000.00 @ ₹ 83.25/$ = -₹ 83250.00" (`amount` signed like Tally's AMOUNT). */
export function fmtTallyForex(fx: TallyForex, amount: number, base = '₹'): string {
  const sign = (n: number) => (round2(n) < 0 ? '-' : '');
  const rate = fmtTallyRate(fx.rate, '').replace(/\/$/, '');
  return `${sign(fx.forex)}${fx.symbol}${Math.abs(roundTo(fx.forex, 2)).toFixed(2)} @ ${base} ${rate}/${fx.symbol} = ${sign(amount)}${base} ${Math.abs(round2(amount)).toFixed(2)}`;
}

/** Parse a number like " 18", "12.5 %", "30 Days". */
export function parseTallyNumber(s: string | undefined): number {
  if (!s) return 0;
  const m = /-?\d[\d,]*(?:\.\d+)?|-?\.\d+/.exec(s);
  if (!m) return 0;
  const v = Number(m[0].replace(/,/g, ''));
  return Number.isFinite(v) ? v : 0;
}

/** " 18" — Tally prefixes positive numbers with a space. */
export function fmtTallyNumber(n: number, decimals?: number): string {
  const body = decimals === undefined ? trimNumber(n) : roundTo(n, decimals).toFixed(decimals);
  return n < 0 ? body : ` ${body}`;
}

function trimNumber(n: number): string {
  const r = roundTo(n, 6);
  return String(r);
}

/** " 10 Pcs" / " 1.500 Kgs" → { qty: 10, unit: 'Pcs' }. Alternate-unit suffixes ("= 1 Box") are ignored. */
export function parseTallyQty(s: string | undefined): { qty: number; unit: string } {
  if (!s) return { qty: 0, unit: '' };
  const main = s.split('=')[0]!;
  const m = /(-?\d[\d,]*(?:\.\d+)?|-?\.\d+)\s*([^\d\s][^\s]*)?/.exec(main);
  if (!m) return { qty: 0, unit: '' };
  const qty = Number(m[1]!.replace(/,/g, ''));
  return { qty: Number.isFinite(qty) ? qty : 0, unit: (m[2] ?? '').trim() };
}

/** " 10 Pcs" with the unit's decimals. */
export function fmtTallyQty(qty: number, unit: string, decimals = 0): string {
  const v = roundTo(qty, Math.max(decimals, decimals === 0 && !Number.isInteger(roundTo(qty, 4)) ? 4 : 0));
  const body = decimals > 0 ? v.toFixed(decimals) : trimNumber(v);
  return `${v < 0 ? '' : ' '}${body}${unit ? ` ${unit}` : ''}`;
}

/** "100.00/Pcs" → { rate: 100, unit: 'Pcs' }. */
export function parseTallyRate(s: string | undefined): { rate: number; unit: string } {
  if (!s) return { rate: 0, unit: '' };
  let t = s;
  const eq = t.lastIndexOf('=');
  if (eq >= 0) t = t.slice(eq + 1);
  const slash = t.lastIndexOf('/');
  const num = slash >= 0 ? t.slice(0, slash) : t;
  const unit = slash >= 0 ? t.slice(slash + 1).trim() : '';
  const m = /\d[\d,]*(?:\.\d+)?|\.\d+/.exec(num);
  const v = m ? Number(m[0].replace(/,/g, '')) : 0;
  return { rate: Number.isFinite(v) ? v : 0, unit };
}

/** "100.00/Pcs" — 2 decimals, more when the rate needs them (max 5). */
export function fmtTallyRate(rate: number, unit: string): string {
  let body = roundTo(rate, 5).toFixed(5).replace(/0+$/, '');
  const dot = body.indexOf('.');
  if (body.length - dot - 1 < 2) body = roundTo(rate, 2).toFixed(2);
  return unit ? `${body}/${unit}` : body;
}

/** "20260401" or "1-Apr-2026" → "2026-04-01" ('' when invalid). */
export function parseTallyDate(s: string | undefined): string {
  if (!s) return '';
  const t = s.trim();
  let m = /^(\d{4})(\d{2})(\d{2})$/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[-\s/.]([A-Za-z]{3})[A-Za-z]*[-\s/.](\d{2,4})$/.exec(t);
  if (m) {
    const idx = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(
      m[2]!.toLowerCase(),
    );
    if (idx >= 0) {
      const y = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
      return `${y}-${String(idx + 1).padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
    }
  }
  return '';
}

export function fmtTallyDate(iso: string | undefined | null): string {
  return iso ? iso.replace(/-/g, '') : '';
}

/** "30 Days" → 30. */
export function parseDays(s: string | undefined): number | undefined {
  const t = clean(s);
  if (!t) return undefined;
  const n = parseTallyNumber(t);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/* --------------------------------------------------------------- hashing --- */

/** JSON with sorted keys and undefined dropped (same as what the store keeps). */
export function stableStringify(value: unknown, skipKey?: string): string {
  if (value === null || typeof value !== 'object') {
    if (value === undefined) return 'null';
    if (typeof value === 'number') return Number.isFinite(value) ? String(value === 0 ? 0 : value) : 'null';
    return JSON.stringify(value);
  }
  if (Array.isArray(value))
    return `[${value.map((v) => (v === undefined ? 'null' : stableStringify(v))).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => k !== skipKey && obj[k] !== undefined && typeof obj[k] !== 'function')
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

/** cyrb128-style 128-bit string hash → 32 hex chars. */
export function hash128(str: string): string {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1, h2, h3, h4].map((h) => (h >>> 0).toString(16).padStart(8, '0')).join('');
}

/** Fingerprint of a record's data (the `tally` key excluded). */
export function dataHash(data: unknown): string {
  return hash128(stableStringify(data, 'tally')).slice(0, 16);
}

/** Deterministic v4-shaped UUID from a seed string (ids of imported records). */
export function seededUuid(seed: string): string {
  const h = hash128(seed);
  const variant = ((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
