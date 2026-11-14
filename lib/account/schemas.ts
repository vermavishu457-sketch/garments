/**
 * Account input schemas (pure → unit-tested). Messages are i18n KEYS
 * (`errors.*` in the `account` namespace), translated by the server actions.
 */
import { z } from 'zod';
import { optionalMobileSchema, passwordSchema } from '@/lib/auth/schemas';
import { isIndianState } from '@/lib/india/states';
import { PAN_REGEX, addressSchema, validateGstin } from '@/lib/validation/india';

const text = (key: string) => z.string({ required_error: key, invalid_type_error: key }).trim();

/* ---- business (B2B) application ------------------------------------------------------ */

export const BUSINESS_TYPES = ['retailer', 'wholesaler', 'brand', 'school', 'corporate', 'other'] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

/**
 * Expected monthly volume bands. The stored value is the English text (readable in the
 * English-only admin); `key` is the translation key shown to the customer.
 */
export const MONTHLY_VOLUMES = [
  { value: 'Under 500 pcs', key: 'under500' },
  { value: '500 – 2,000 pcs', key: 'from500' },
  { value: '2,000 – 10,000 pcs', key: 'from2000' },
  { value: 'Above 10,000 pcs', key: 'above10000' },
] as const;
const VOLUME_VALUES = MONTHLY_VOLUMES.map((v) => v.value) as [string, ...string[]];

export const businessSchema = z
  .object({
    business_name: text('errors.businessName').min(2, 'errors.businessName').max(120, 'errors.businessName'),
    gst_number: text('errors.gstinFormat')
      .toUpperCase()
      .superRefine((value, ctx) => {
        const check = validateGstin(value);
        if (check.valid) return;
        const key = {
          format: 'errors.gstinFormat',
          state: 'errors.gstinState',
          checksum: 'errors.gstinChecksum',
        };
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: key[check.reason] });
      }),
    pan: z
      .string()
      .trim()
      .toUpperCase()
      .optional()
      .transform((value) => (value ? value : undefined))
      .refine((value) => value === undefined || PAN_REGEX.test(value), 'errors.pan'),
    business_type: z.enum(BUSINESS_TYPES, { errorMap: () => ({ message: 'errors.businessType' }) }),
    city: text('errors.city').min(2, 'errors.city').max(60, 'errors.city'),
    state: text('errors.state').refine(isIndianState, 'errors.state'),
    expected_monthly_volume: z.enum(VOLUME_VALUES, { errorMap: () => ({ message: 'errors.volume' }) }),
  })
  .superRefine((value, ctx) => {
    // Characters 3-12 of a GSTIN are the holder's PAN: catch a typo in either field.
    const check = validateGstin(value.gst_number);
    if (value.pan && PAN_REGEX.test(value.pan) && check.valid && check.pan !== value.pan) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['pan'], message: 'errors.panMismatch' });
    }
  });
export type BusinessInput = z.infer<typeof businessSchema>;

/* ---- profile ---------------------------------------------------------------------------- */

export const profileSchema = z
  .object({
    full_name: text('errors.name').min(2, 'errors.name').max(80, 'errors.name'),
    phone: optionalMobileSchema,
    preferred_language: z.enum(['en', 'hi'], { errorMap: () => ({ message: 'errors.language' }) }),
    whatsapp_opt_in: z.boolean().default(false),
    marketing_opt_in: z.boolean().default(false),
  })
  .superRefine((value, ctx) => {
    if (value.whatsapp_opt_in && !value.phone) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['phone'], message: 'errors.phoneForWhatsapp' });
    }
  });

export const changePasswordSchema = z
  .object({
    current_password: z.string().max(200).optional(),
    password: passwordSchema,
    confirm_password: z.string({ required_error: 'errors.passwordMismatch' }),
  })
  .refine((value) => value.password === value.confirm_password, {
    path: ['confirm_password'],
    message: 'errors.passwordMismatch',
  });

/* ---- addresses ----------------------------------------------------------------------------- */

/** Shared address rules (lib/validation/india.ts) + the row id when editing. */
export const addressFormSchema = addressSchema.extend({
  id: z
    .string()
    .optional()
    .transform((value) => (value ? value : undefined))
    .pipe(z.string().uuid().optional()),
});

export const MAX_ADDRESSES = 10;
