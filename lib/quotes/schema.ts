/**
 * Shapes of the jsonb columns on `quotes` + the RFQ form input (isomorphic: used
 * by the client wizard for types and by the server for validation).
 */
import { z } from 'zod';
import type { QuoteCharge, QuoteLine } from '@/lib/pricing/tiers';
import { optionalGstinSchema, phoneSchema, stateSchema } from '@/lib/validation/india';

export const BUSINESS_TYPES = ['retailer', 'wholesaler', 'brand', 'school', 'corporate', 'other'] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

export const MAX_RFQ_FILES = 5;
export const MAX_RFQ_PRODUCTS = 20;
/** Server Actions accept 12 MB bodies (next.config.ts); keep single uploads safely below that. */
export const MAX_RFQ_FILE_BYTES = 10 * 1024 * 1024;
export const RFQ_FILE_ACCEPT = '.jpg,.jpeg,.png,.webp,.pdf,.svg,.ai,.zip';

/** yyyy-mm-dd in IST (business dates are Indian calendar days, not UTC). */
export function todayIST(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

export function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Whole days from today (IST) until `isoDate`; negative when it has passed. */
export function daysUntil(isoDate: string): number {
  const ms = new Date(`${isoDate}T00:00:00Z`).getTime() - new Date(`${todayIST()}T00:00:00Z`).getTime();
  return Math.round(ms / 86_400_000);
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date');

/* ---- buyer request (quotes.items) ---------------------------------------------- */

/** Accepts the older documented keys (labels / hang_tags / packaging) as well. */
export const customizationSelectionSchema = z.preprocess(
  (raw) => {
    if (!raw || typeof raw !== 'object') return {};
    const v = raw as Record<string, unknown>;
    return {
      logo: v.logo ?? 'none',
      woven_label: v.woven_label ?? v.labels ?? false,
      hang_tag: v.hang_tag ?? v.hang_tags ?? false,
      custom_packaging: v.custom_packaging ?? v.packaging ?? false,
      notes: v.notes ?? '',
    };
  },
  z.object({
    logo: z.enum(['none', 'print', 'embroidery']).catch('none'),
    woven_label: z.boolean().catch(false),
    hang_tag: z.boolean().catch(false),
    custom_packaging: z.boolean().catch(false),
    notes: z.string().trim().max(1500).catch(''),
  }),
);
export type QuoteCustomization = z.infer<typeof customizationSelectionSchema>;

export const EMPTY_CUSTOMIZATION: QuoteCustomization = {
  logo: 'none',
  woven_label: false,
  hang_tag: false,
  custom_packaging: false,
  notes: '',
};

export function hasCustomization(c: QuoteCustomization | null | undefined): boolean {
  return Boolean(c && (c.logo !== 'none' || c.woven_label || c.hang_tag || c.custom_packaging || c.notes));
}

export const matrixCellSchema = z.object({
  color: z.string().trim().max(60).default(''),
  size: z.string().trim().max(30).default(''),
  qty: z.coerce.number().int().min(1).max(1_000_000),
});
export type MatrixCell = z.infer<typeof matrixCellSchema>;

export const quoteItemSchema = z.object({
  /** null = a custom item that is not in the catalog */
  product_id: z.string().uuid().nullable().default(null),
  product_name: z.string().trim().min(2).max(160),
  product_slug: z.string().trim().max(160).nullish(),
  matrix: z.array(matrixCellSchema).min(1).max(400),
  total_qty: z.coerce.number().int().min(1).default(1),
  customization: customizationSelectionSchema,
});
export type QuoteItem = z.infer<typeof quoteItemSchema>;

export const quoteFileSchema = z.object({
  path: z.string().min(3).max(300),
  name: z.string().min(1).max(160),
  size: z.coerce.number().int().min(0),
  mime: z.string().max(100),
});
export type QuoteFile = z.infer<typeof quoteFileSchema>;

function parseList<S extends z.ZodTypeAny>(schema: S, value: unknown): Array<z.infer<S>> {
  if (!Array.isArray(value)) return [];
  const out: Array<z.infer<S>> = [];
  for (const entry of value) {
    const parsed = schema.safeParse(entry);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

export const parseQuoteItems = (value: unknown): QuoteItem[] => parseList(quoteItemSchema, value);
export const parseQuoteFiles = (value: unknown): QuoteFile[] => parseList(quoteFileSchema, value);

/** "Black: S 10, M 20; White: L 5" – for order items and the packing slip. */
export function matrixSummary(matrix: MatrixCell[], maxLength = 240): string {
  const byColor = new Map<string, string[]>();
  for (const cell of matrix) {
    const list = byColor.get(cell.color) ?? [];
    list.push(`${cell.size || 'Qty'} ${cell.qty}`);
    byColor.set(cell.color, list);
  }
  const text = [...byColor.entries()]
    .map(([color, sizes]) => (color ? `${color}: ${sizes.join(', ')}` : sizes.join(', ')))
    .join('; ');
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

/* ---- seller quotation (quotes.lines / quotes.charges) -------------------------- */

const money = z.coerce.number().min(0).max(100_000_000);
const gstPercent = z.coerce.number().min(0).max(28);

export const quoteLineSchema = z.object({
  product_id: z.string().uuid().nullable().default(null),
  description: z.string().trim().min(1, 'Enter a description').max(300),
  hsn_code: z
    .string()
    .trim()
    .max(12)
    .nullish()
    .transform((v) => (v ? v : null)),
  qty: z.coerce.number().int().min(1, 'Quantity must be at least 1').max(10_000_000),
  unit_price: money,
  customization_charge: money.default(0),
  gst_percent: gstPercent,
  overridden: z.boolean().optional(),
  needs_review: z.boolean().optional(),
}) satisfies z.ZodType<QuoteLine, z.ZodTypeDef, unknown>;

export const quoteChargeSchema = z.object({
  label: z.string().trim().min(1, 'Enter a label').max(120),
  amount: money,
  gst_percent: gstPercent,
}) satisfies z.ZodType<QuoteCharge, z.ZodTypeDef, unknown>;

export const parseQuoteLines = (value: unknown): QuoteLine[] => parseList(quoteLineSchema, value);
export const parseQuoteCharges = (value: unknown): QuoteCharge[] => parseList(quoteChargeSchema, value);

export const quotationInputSchema = z.object({
  lines: z.array(quoteLineSchema).min(1, 'Add at least one line').max(100),
  charges: z.array(quoteChargeSchema).max(20).default([]),
  shipping_charge: money.default(0),
  advance_percent: z.coerce.number().min(0).max(100),
  lead_time_days: z.coerce.number().int().min(1).max(365).nullable(),
  payment_terms: z.string().trim().max(1000).default(''),
  terms: z.string().trim().max(4000).default(''),
  quote_valid_until: isoDate,
});

/* ---- RFQ form (public) --------------------------------------------------------- */

export const rfqSchema = z.object({
  contact_name: z.string().trim().min(2, 'Enter your name').max(80),
  contact_phone: phoneSchema,
  contact_email: z
    .string()
    .trim()
    .toLowerCase()
    .max(160)
    .optional()
    .transform((v) => (v ? v : undefined))
    .refine(
      (v) => v === undefined || z.string().email().safeParse(v).success,
      'Enter a valid e-mail address',
    ),
  business_name: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((v) => (v ? v : undefined)),
  business_type: z.enum(BUSINESS_TYPES).optional(),
  gst_number: optionalGstinSchema,
  city: z.string().trim().min(2, 'Enter your city').max(60),
  state: stateSchema,
  items: z.array(quoteItemSchema).min(1, 'Add at least one product').max(MAX_RFQ_PRODUCTS),
  customization: customizationSelectionSchema,
  upload_id: z.string().regex(/^[a-z0-9]{16,40}$/),
  files: z.array(quoteFileSchema).max(MAX_RFQ_FILES).default([]),
  required_by_date: isoDate.optional().or(z.literal('').transform(() => undefined)),
  target_price: z
    .union([z.literal(''), z.coerce.number().min(0).max(1_000_000)])
    .optional()
    .transform((v) => (v === '' || v === undefined || v === 0 ? undefined : v)),
  notes: z.string().trim().max(2000).default(''),
  locale: z.enum(['en', 'hi']).default('en'),
  source: z.string().trim().max(200).default(''),
  utm: z.record(z.string().max(40), z.string().max(200)).default({}),
  // bot protection (lib/security/bot.ts)
  company_website: z.string().optional(),
  form_started_at: z.union([z.string(), z.number()]).optional(),
  turnstile_token: z.string().optional(),
});
export type RfqInput = z.input<typeof rfqSchema>;

/* ---- product option shown in the RFQ product picker ----------------------------- */

export type RfqProduct = {
  /** null for a custom (non-catalog) item */
  id: string | null;
  slug: string | null;
  name: string;
  category: string;
  image: string | null;
  moq: number;
  leadTimeDays: number | null;
  customizationAvailable: boolean;
  colors: Array<{ name: string; hex: string | null }>;
  sizes: string[];
  /** `${color}|${size}` pairs that exist as variants; empty = every combination is allowed */
  combos: string[];
};

export type RfqProductSuggestion = Pick<RfqProduct, 'id' | 'slug' | 'name' | 'category' | 'image' | 'moq'>;

export type RfqPrefillItem = { product: RfqProduct; quantities: Record<string, number> };

export const cellKey = (color: string, size: string) => `${color}|${size}`;
