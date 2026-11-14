/**
 * Checkout input schemas (isomorphic). Error messages are KEYS in the `checkout`
 * message namespace; the server action translates them (lib/checkout/i18n.ts).
 */
import { z } from 'zod';
import { isIndianState } from '@/lib/india/states';
import { MOBILE_REGEX, PINCODE_REGEX, validateGstin } from '@/lib/validation/india';

const blankToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;
const optionalText = (max: number) => z.preprocess(blankToUndefined, z.string().trim().max(max).optional());

const phone = z
  .string()
  .trim()
  .transform((v) => v.replace(/\D/g, '').slice(-10))
  .refine((v) => MOBILE_REGEX.test(v), 'errors.phone');
const pincode = z.string().trim().regex(PINCODE_REGEX, 'errors.pincode');
const state = z.string().trim().refine(isIndianState, 'errors.state');

export const paymentMethodSchema = z.enum(['razorpay', 'bank_transfer', 'cod']);
export const cartKindSchema = z.enum(['retail', 'bulk']);

export const checkoutSchema = z
  .object({
    kind: cartKindSchema,
    locale: z.enum(['en', 'hi']).default('en'),
    /** a saved address of the signed-in user (then the typed address fields are ignored) */
    address_id: z.preprocess(blankToUndefined, z.string().uuid().optional()),
    name: z.string().trim().min(2, 'errors.name').max(80, 'errors.name'),
    phone,
    email: z.preprocess(
      blankToUndefined,
      z.string().trim().toLowerCase().email('errors.email').max(160).optional(),
    ),
    line1: z.string().trim().min(5, 'errors.line1').max(120, 'errors.line1'),
    line2: optionalText(120),
    city: z.string().trim().min(2, 'errors.city').max(60, 'errors.city'),
    state,
    pincode,
    business_name: optionalText(120),
    gstin: z.preprocess(
      blankToUndefined,
      z
        .string()
        .trim()
        .toUpperCase()
        .refine((v) => validateGstin(v).valid, 'errors.gstin')
        .optional(),
    ),
    billing_same: z.boolean().default(false),
    billing_name: optionalText(80),
    billing_line1: optionalText(120),
    billing_line2: optionalText(120),
    billing_city: optionalText(60),
    billing_state: optionalText(60),
    billing_pincode: optionalText(6),
    payment_method: paymentMethodSchema,
    notes: optionalText(500),
    reminder_consent: z.boolean().default(false),
    /** the total the customer saw; a mismatch means prices changed and the summary is refreshed */
    expected_total: z.coerce.number().min(0),
  })
  .superRefine((value, ctx) => {
    if (value.billing_same) return;
    const need = (key: 'billing_name' | 'billing_line1' | 'billing_city', min: number, message: string) => {
      if ((value[key] ?? '').length < min) ctx.addIssue({ code: 'custom', path: [key], message });
    };
    need('billing_name', 2, 'errors.name');
    need('billing_line1', 5, 'errors.line1');
    need('billing_city', 2, 'errors.city');
    if (!value.billing_state || !isIndianState(value.billing_state))
      ctx.addIssue({ code: 'custom', path: ['billing_state'], message: 'errors.state' });
    if (!value.billing_pincode || !PINCODE_REGEX.test(value.billing_pincode))
      ctx.addIssue({ code: 'custom', path: ['billing_pincode'], message: 'errors.pincode' });
  });
export type CheckoutInput = z.infer<typeof checkoutSchema>;

/** Live summary request: only what changes the price. */
export const summaryRequestSchema = z.object({
  kind: cartKindSchema,
  pincode: z.preprocess(blankToUndefined, z.string().trim().regex(PINCODE_REGEX).optional()),
  state: z.preprocess(blankToUndefined, z.string().trim().refine(isIndianState).optional()),
  paymentMethod: paymentMethodSchema.nullish(),
  phone: z.preprocess(blankToUndefined, z.string().trim().max(20).optional()),
  email: z.preprocess(blankToUndefined, z.string().trim().max(160).optional()),
});
export type SummaryRequest = z.input<typeof summaryRequestSchema>;

export const orderRefSchema = z.object({
  orderId: z.string().uuid(),
  token: z.string().max(600).nullish(),
});

export const razorpayCallbackSchema = orderRefSchema.extend({
  razorpay_order_id: z.string().regex(/^order_[A-Za-z0-9]+$/),
  razorpay_payment_id: z.string().regex(/^pay_[A-Za-z0-9]+$/),
  razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/),
});

export const bankTransferSchema = z.object({
  order_id: z.string().uuid(),
  token: z.preprocess(blankToUndefined, z.string().max(600).optional()),
  locale: z.enum(['en', 'hi']).default('en'),
  method: z.enum(['bank_transfer', 'upi']),
  utr: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{8,30}$/, 'errors.utr'),
  amount: z.coerce.number().positive('errors.amount').max(100_000_000, 'errors.amount'),
});

export const trackSchema = z.object({
  locale: z.enum(['en', 'hi']).default('en'),
  order_number: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{5,30}$/, 'errors.orderNumber'),
  phone,
});
