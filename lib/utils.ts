import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

const inr0 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const inr2 = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** ₹1,23,456 (Indian digit grouping). Paise shown only when present or `paise: true`. */
export function formatINR(amount: number | null | undefined, options: { paise?: boolean } = {}): string {
  const value = Number(amount ?? 0);
  if (options.paise ?? !Number.isInteger(value)) return inr2.format(value);
  return inr0.format(value);
}

export function formatNumber(value: number, locale: 'en' | 'hi' = 'en'): string {
  return new Intl.NumberFormat(locale === 'hi' ? 'hi-IN' : 'en-IN').format(value);
}

export function formatDate(
  value: string | Date | null | undefined,
  locale: 'en' | 'hi' = 'en',
  style: 'short' | 'medium' | 'long' | 'datetime' = 'medium',
): string {
  if (!value) return '';
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '';
  const tag = locale === 'hi' ? 'hi-IN' : 'en-IN';
  const timeZone = 'Asia/Kolkata';
  if (style === 'datetime') {
    return new Intl.DateTimeFormat(tag, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(date);
  }
  return new Intl.DateTimeFormat(tag, { dateStyle: style, timeZone }).format(date);
}

/** Money-safe rounding to 2 decimals (avoids 1.005 → 1.00). */
export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

export function stripHtml(html: string | null | undefined): string {
  return (html ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function uid(prefix = 'b'): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${random}`;
}

/** Last 10 digits of an Indian mobile number (strips +91, spaces, dashes). */
export function normalizePhone(input: string | null | undefined): string {
  return (input ?? '').replace(/\D/g, '').slice(-10);
}

export function toE164India(input: string): string {
  return `+91${normalizePhone(input)}`;
}

export function whatsappLink(number: string, text?: string): string {
  const digits = number.replace(/\D/g, '');
  const withCountry = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${withCountry}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

export function telLink(number: string): string {
  const digits = number.replace(/[^\d+]/g, '');
  return `tel:${digits.startsWith('+') ? digits : digits.length === 10 ? `+91${digits}` : digits}`;
}

export type ActionResult<T = undefined> =
  | { ok: true; data: T; message?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

export function ok<T>(data: T, message?: string): ActionResult<T> {
  return { ok: true, data, message };
}

export function fail<T = never>(error: string, fieldErrors?: Record<string, string[]>): ActionResult<T> {
  return { ok: false, error, fieldErrors };
}
