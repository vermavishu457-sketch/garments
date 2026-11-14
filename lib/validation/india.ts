import { z } from 'zod';
import { isIndianState } from '@/lib/india/states';
import { MOBILE_REGEX, PINCODE_REGEX, validateGstin } from './patterns';

export {
  GSTIN_REGEX,
  MOBILE_REGEX,
  PAN_REGEX,
  PINCODE_REGEX,
  gstinCheckDigit,
  validateGstin,
  type GstinCheck,
} from './patterns';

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
