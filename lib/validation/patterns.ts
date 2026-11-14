/**
 * Dependency-free Indian format checks (GSTIN, PAN, PIN code, mobile).
 * Kept apart from the Zod schemas in ./india.ts so Client Components can import
 * these without shipping a schema library to the browser.
 */
import { stateNameOfCode } from '@/lib/india/states';

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const PINCODE_REGEX = /^[1-9][0-9]{5}$/;
export const MOBILE_REGEX = /^[6-9][0-9]{9}$/;

const GSTIN_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** GSTIN check digit (mod-36 Luhn variant used by GSTN). */
export function gstinCheckDigit(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const code = GSTIN_CHARS.indexOf(first14[i]!);
    const product = code * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_CHARS[(36 - (sum % 36)) % 36]!;
}

export type GstinCheck =
  | { valid: true; stateCode: string; stateName: string | null; pan: string }
  | { valid: false; reason: 'format' | 'state' | 'checksum' };

/** Format + state code + checksum validation. (Does not prove the GSTIN is registered/active.) */
export function validateGstin(input: string): GstinCheck {
  const gstin = input.trim().toUpperCase();
  if (!GSTIN_REGEX.test(gstin)) return { valid: false, reason: 'format' };
  const stateCode = gstin.slice(0, 2);
  const stateName = stateNameOfCode(stateCode);
  if (!stateName && stateCode !== '97' && stateCode !== '99') return { valid: false, reason: 'state' };
  if (gstinCheckDigit(gstin.slice(0, 14)) !== gstin[14]) return { valid: false, reason: 'checksum' };
  return { valid: true, stateCode, stateName, pan: gstin.slice(2, 12) };
}
