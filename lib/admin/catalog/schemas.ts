/**
 * Zod schemas for the admin catalog (products, variants, tiers, categories, collections,
 * size charts, coupons). Isomorphic on purpose: the client editors use the inferred types
 * and the same constants, the server actions use the schemas as the single source of truth.
 */
import { z } from 'zod';
import { validateTiers } from '@/lib/pricing/tiers';

export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const HEX_PATTERN = /^#[0-9a-fA-F]{6}$/;
export const GST_RATES = [0, 5, 12, 18, 28] as const;
export const GENDERS = ['men', 'women', 'kids', 'unisex'] as const;
export const PRODUCT_STATUSES = ['draft', 'published', 'archived'] as const;
export const PRICE_VISIBILITIES = ['public', 'range', 'login', 'approved'] as const;
export const COUPON_TYPES = ['percent', 'flat', 'free_shipping'] as const;

/* ---- small building blocks ------------------------------------------------------ */

const blankToNull = (value: unknown) =>
  value === undefined || value === null || (typeof value === 'string' && value.trim() === '') ? null : value;

/** Optional text: '' / undefined → null. */
export const text = (max: number) => z.preprocess(blankToNull, z.string().trim().max(max).nullable());

export const slugSchema = z
  .string()
  .trim()
  .min(2, 'Slug is too short')
  .max(80)
  .regex(SLUG_PATTERN, 'Use lowercase letters, numbers and hyphens only');

const uuidOrNull = z.preprocess(blankToNull, z.string().uuid().nullable());
const intOrNull = (min: number, max: number) =>
  z.preprocess(blankToNull, z.coerce.number().int().min(min).max(max).nullable());
const moneyOrNull = z.preprocess(blankToNull, z.coerce.number().min(0).max(9_999_999).nullable());
// a blank price must be an error, never a silent ₹0
const money = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  z.coerce
    .number({ invalid_type_error: 'Enter a price', required_error: 'Enter a price' })
    .min(0)
    .max(9_999_999),
);
/** Required whole number where a blank input is an error (z.coerce would turn '' into 0). */
const requiredInt = (min: number, max: number, message: string) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.coerce
      .number({ invalid_type_error: message, required_error: message })
      .int(message)
      .min(min, message)
      .max(max),
  );
const bool = z.preprocess((v) => v === true || v === 'true' || v === 'on' || v === '1', z.boolean());

export const imageSchema = z.object({
  url: z.string().trim().min(1).max(2000),
  alt: z.string().trim().max(300).default(''),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  blurhash: z.string().max(200).nullish(),
});
export type ImageInput = z.infer<typeof imageSchema>;

export const specSchema = z.object({
  label: z.string().trim().min(1, 'Label is required').max(80),
  value: z.string().trim().min(1, 'Value is required').max(300),
});

export const faqInputSchema = z.object({
  id: z.string().uuid().nullish(),
  question_en: z.string().trim().min(3, 'Question is required').max(300),
  question_hi: text(300),
  answer_en: z.string().trim().min(3, 'Answer is required').max(4000),
  answer_hi: text(4000),
  is_active: bool.default(true),
});
export type FaqInput = z.infer<typeof faqInputSchema>;

/* ---- products ------------------------------------------------------------------- */

export const variantInputSchema = z.object({
  id: z.string().uuid().nullish(),
  sku: z
    .string()
    .trim()
    .min(2, 'SKU is required')
    .max(60)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/, 'SKU: letters, numbers, - . _ / only'),
  color: z.string().trim().min(1, 'Colour is required').max(60),
  color_hex: z.preprocess(blankToNull, z.string().regex(HEX_PATTERN, 'Use a #RRGGBB colour').nullable()),
  size: z.string().trim().min(1, 'Size is required').max(30),
  retail_price: money,
  mrp: moneyOrNull,
  stock_qty: z.coerce.number().int('Stock must be a whole number').min(0).max(9_999_999),
  weight_grams: requiredInt(1, 100_000, 'Enter the weight in grams (used for shipping rates)'),
  barcode: text(64),
  is_active: bool.default(true),
});
export type VariantInput = z.infer<typeof variantInputSchema>;

export const tierInputSchema = z.object({
  min_qty: requiredInt(1, 10_000_000, 'Enter the starting quantity'),
  max_qty: intOrNull(1, 10_000_000),
  price_per_piece: money,
});
export type TierInput = z.infer<typeof tierInputSchema>;

/** Row-level problems in a variant list (duplicate SKU / colour+size, MRP below price). */
export function variantListErrors(variants: VariantInput[]): string[] {
  const errors: string[] = [];
  const skus = new Map<string, number>();
  const combos = new Map<string, number>();
  variants.forEach((v, i) => {
    const row = i + 1;
    const sku = v.sku.toUpperCase();
    if (skus.has(sku)) errors.push(`Row ${row}: SKU ${v.sku} is also used on row ${skus.get(sku)}`);
    else skus.set(sku, row);
    const combo = `${v.color.toLowerCase()}|${v.size.toLowerCase()}`;
    if (combos.has(combo))
      errors.push(`Row ${row}: ${v.color} / ${v.size} already exists on row ${combos.get(combo)}`);
    else combos.set(combo, row);
    if (v.mrp !== null && v.mrp < v.retail_price)
      errors.push(`Row ${row} (${v.sku}): MRP cannot be lower than the selling price`);
  });
  return errors;
}

/** Tier table problems (lib/pricing/tiers rules + duplicate minimums). */
export function tierListErrors(tiers: TierInput[]): string[] {
  const errors = validateTiers(tiers);
  const mins = new Set<number>();
  for (const tier of tiers) {
    if (mins.has(tier.min_qty)) errors.push(`Two tiers start at ${tier.min_qty} pieces`);
    mins.add(tier.min_qty);
  }
  return errors;
}

export const productInputSchema = z
  .object({
    id: z.string().uuid().nullish(),
    // basics
    name_en: z.string().trim().min(2, 'Product name is required').max(160),
    name_hi: text(160),
    slug: slugSchema,
    category_id: uuidOrNull,
    short_description: text(400),
    short_description_hi: text(400),
    description: text(60_000),
    description_hi: text(60_000),
    status: z.enum(PRODUCT_STATUSES),
    is_featured: bool,
    // specs
    fabric: text(120),
    gsm: intOrNull(60, 1000),
    fit: text(80),
    gender: z.enum(GENDERS),
    season: text(80),
    wash_care: text(600),
    specs: z.array(specSchema).max(40),
    size_chart_id: uuidOrNull,
    // tax & order rules
    hsn_code: z.preprocess(
      blankToNull,
      z
        .string()
        .trim()
        .regex(/^\d{4,8}$/, 'HSN is 4, 6 or 8 digits')
        .nullable(),
    ),
    gst_percent: z.coerce
      .number()
      .refine((v) => (GST_RATES as readonly number[]).includes(v), 'Pick a GST slab'),
    moq: requiredInt(1, 1_000_000, 'Enter the MOQ in pieces (at least 1)'),
    lead_time_days: requiredInt(0, 365, 'Enter the lead time in days'),
    retail_enabled: bool,
    b2b_enabled: bool,
    customization_available: bool,
    made_to_order: bool,
    b2b_price_visibility: z.preprocess(blankToNull, z.enum(PRICE_VISIBILITIES).nullable()),
    // media
    images: z.array(imageSchema).max(24),
    video_url: text(2000),
    // variants & pricing
    variants: z.array(variantInputSchema).max(600),
    tiers: z.array(tierInputSchema).max(12),
    // seo
    seo_title: text(140),
    seo_description: text(320),
    og_image: text(2000),
    faqs: z.array(faqInputSchema).max(30),
  })
  .superRefine((product, ctx) => {
    for (const message of variantListErrors(product.variants))
      ctx.addIssue({ code: 'custom', path: ['variants'], message });
    for (const message of tierListErrors(product.tiers))
      ctx.addIssue({ code: 'custom', path: ['tiers'], message });
    for (const message of publishBlockers(product))
      ctx.addIssue({ code: 'custom', path: ['status'], message });
  });
export type ProductInput = z.infer<typeof productInputSchema>;

/**
 * What must be true before a product can go live. Shared by the editor (live hints),
 * the save action, bulk publish and the CSV import so the rule cannot drift.
 */
export function publishBlockers(product: {
  status: string;
  images: Array<{ alt?: string | null }>;
  retail_enabled: boolean;
  b2b_enabled: boolean;
  variants: Array<{ is_active: boolean }>;
}): string[] {
  if (product.status !== 'published') return [];
  const out: string[] = [];
  const missingAlt = product.images.filter((image) => !image.alt?.trim()).length;
  if (missingAlt > 0)
    out.push(
      `${missingAlt} image${missingAlt === 1 ? ' has' : 's have'} no alt text – add it before publishing`,
    );
  if (!product.retail_enabled && !product.b2b_enabled)
    out.push('Enable retail or B2B (or both) before publishing');
  if (product.retail_enabled && !product.variants.some((v) => v.is_active))
    out.push('Retail is on but there is no active variant – add variants or turn retail off');
  return out;
}

/* ---- inventory quick edit --------------------------------------------------------- */

export const inventoryBatchSchema = z.object({
  changes: z
    .array(
      z
        .object({
          id: z.string().uuid(),
          stock_qty: z.coerce.number().int().min(0).max(9_999_999),
          retail_price: money,
          mrp: moneyOrNull,
        })
        .refine((v) => v.mrp === null || v.mrp >= v.retail_price, 'MRP cannot be lower than the price'),
    )
    .min(1)
    .max(200),
});

/* ---- categories ------------------------------------------------------------------- */

export const categoryInputSchema = z.object({
  id: z.string().uuid().nullish(),
  name_en: z.string().trim().min(2, 'Name is required').max(120),
  name_hi: text(120),
  slug: slugSchema,
  parent_id: uuidOrNull,
  description: text(4000),
  description_hi: text(4000),
  summary_en: text(1200),
  summary_hi: text(1200),
  image: text(2000),
  default_moq: intOrNull(1, 1_000_000),
  default_lead_time_days: intOrNull(0, 365),
  sort_order: z.coerce.number().int().min(0).max(100_000).default(0),
  seo_title: text(140),
  seo_description: text(320),
  is_active: bool,
  faqs: z.array(faqInputSchema).max(30),
});
export type CategoryInput = z.infer<typeof categoryInputSchema>;

export const reorderSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(500) });

/* ---- collections ------------------------------------------------------------------ */

export const collectionInputSchema = z.object({
  id: z.string().uuid().nullish(),
  name_en: z.string().trim().min(2, 'Name is required').max(120),
  name_hi: text(120),
  slug: slugSchema,
  description: text(2000),
  image: text(2000),
  sort_order: z.coerce.number().int().min(0).max(100_000).default(0),
  is_active: bool,
  product_ids: z.array(z.string().uuid()).max(500),
});
export type CollectionInput = z.infer<typeof collectionInputSchema>;

/* ---- size charts ------------------------------------------------------------------ */

export const sizeChartInputSchema = z
  .object({
    id: z.string().uuid().nullish(),
    name: z.string().trim().min(2, 'Name is required').max(120),
    unit: z.enum(['in', 'cm']),
    columns: z.array(z.string().trim().min(1, 'Every column needs a heading').max(40)).min(2).max(12),
    rows: z.array(z.array(z.string().trim().max(40))).max(60),
    notes: text(1500),
  })
  .superRefine((chart, ctx) => {
    if (chart.rows.some((row) => row.length !== chart.columns.length))
      ctx.addIssue({ code: 'custom', path: ['rows'], message: 'Every row must have one cell per column' });
    if (chart.rows.length === 0)
      ctx.addIssue({ code: 'custom', path: ['rows'], message: 'Add at least one size row' });
  });
export type SizeChartInput = z.infer<typeof sizeChartInputSchema>;

/* ---- coupons ---------------------------------------------------------------------- */

/** `datetime-local` value (wall-clock IST) → ISO string; '' → null. */
const istDateTime = z.preprocess(
  blankToNull,
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Pick a date and time')
    .transform((v) => new Date(`${v}:00+05:30`).toISOString())
    .nullable(),
);

export const couponInputSchema = z
  .object({
    id: z.preprocess(blankToNull, z.string().uuid().nullable()),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{3,30}$/, '3–30 characters: A–Z, 0–9, - or _'),
    description: text(300),
    type: z.enum(COUPON_TYPES),
    value: z.preprocess((v) => blankToNull(v) ?? 0, money),
    min_order_value: z.preprocess((v) => blankToNull(v) ?? 0, money),
    max_discount: moneyOrNull,
    usage_limit: intOrNull(1, 10_000_000),
    per_user_limit: z.preprocess((v) => blankToNull(v) ?? 1, z.coerce.number().int().min(1).max(1000)),
    first_order_only: bool,
    channel: z.preprocess(blankToNull, z.enum(['d2c', 'b2b']).nullable()),
    starts_at: istDateTime,
    ends_at: istDateTime,
    is_active: bool,
  })
  .superRefine((coupon, ctx) => {
    if (coupon.type === 'percent' && (coupon.value <= 0 || coupon.value > 100))
      ctx.addIssue({ code: 'custom', path: ['value'], message: 'Enter a percentage between 1 and 100' });
    if (coupon.type === 'flat' && coupon.value <= 0)
      ctx.addIssue({ code: 'custom', path: ['value'], message: 'Enter the discount amount in ₹' });
    if (coupon.starts_at && coupon.ends_at && coupon.ends_at <= coupon.starts_at)
      ctx.addIssue({ code: 'custom', path: ['ends_at'], message: 'End must be after the start' });
  });
export type CouponInput = z.infer<typeof couponInputSchema>;

/* ---- helpers shared by the editors -------------------------------------------------- */

/** ISO timestamp → value for <input type="datetime-local"> in IST. */
export function toIstInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 16);
}

/** Short upper-case token for SKUs: "Black" → "BLAC", "Navy Blue" → "NAB", "3XL" → "3XL". */
export function skuToken(value: string, max = 4): string {
  const words = value
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'X';
  if (words.length === 1) return words[0]!.slice(0, max);
  // multi-word colours: first 2 letters of the first word + initials ("Navy Blue" → "NAB")
  return (
    words[0]!.slice(0, 2) +
    words
      .slice(1)
      .map((w) => w[0])
      .join('')
  ).slice(0, max);
}

/** Size part of a SKU: letters and digits only, kept together ("2-3Y" → "23Y", "XXL" → "XXL"). */
export function sizeSkuToken(size: string): string {
  return (
    size
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6) || 'X'
  );
}
