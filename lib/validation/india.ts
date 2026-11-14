import { z } from 'zod';
import { isIndianState, stateNameOfCode } from '@/lib/india/states';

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

export const phoneSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/\D/g, '').slice(-10))
  .refine((v) => MOBILE_REGEX.test(v), 'Enter a valid 10-digit Indian mobile number');

export const pincodeSchema = z.string().trim().regex(PINCODE_REGEX, 'Enter a valid 6-digit PIN code');

export const stateSchema = z.string().trim().refine(isIndianState, 'Select a state');

export const gstinSchema = z
  .string()
  .trim()
  .toUpperCase()
  .refine((v) => validateGstin(v).valid, 'Enter a valid 15-character GSTIN');

export const optionalGstinSchema = z
  .string()
  .trim()
  .toUpperCase()
  .optional()
  .transform((v) => (v ? v : undefined))
  .refine((v) => v === undefined || validateGstin(v).valid, 'Enter a valid 15-character GSTIN');

export const addressSchema = z.object({
  label: z.string().trim().max(30).default('Home'),
  name: z.string().trim().min(2, 'Enter the full name').max(80),
  phone: phoneSchema,
  line1: z.string().trim().min(5, 'Enter house / street details').max(120),
  line2: z.string().trim().max(120).optional().or(z.literal('')),
  city: z.string().trim().min(2, 'Enter the city').max(60),
  state: stateSchema,
  pincode: pincodeSchema,
  is_billing: z.boolean().default(false),
  is_default: z.boolean().default(false),
});
export type AddressInput = z.infer<typeof addressSchema>;

/** Address snapshot stored on orders (shipping_address / billing_address jsonb). */
export const addressSnapshotSchema = z.object({
  name: z.string(),
  phone: z.string(),
  line1: z.string(),
  line2: z.string().optional().nullable(),
  city: z.string(),
  state: z.string(),
  pincode: z.string(),
  country: z.string().default('IN'),
  email: z.string().optional().nullable(),
  business_name: z.string().optional().nullable(),
  gst_number: z.string().optional().nullable(),
});
export type AddressSnapshot = z.infer<typeof addressSnapshotSchema>;

export function formatAddress(a: Partial<AddressSnapshot> | null | undefined): string {
  if (!a) return '';
  return [a.line1, a.line2, a.city, [a.state, a.pincode].filter(Boolean).join(' ')]
    .filter(Boolean)
    .join(', ');
}
