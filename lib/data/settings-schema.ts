/**
 * Site settings: one row per section in `site_settings` (key → jsonb), edited in
 * Admin → Settings. Every field has a default so the site renders before anything
 * is configured.
 *
 * ⚠️  The defaults below are PLACEHOLDERS, not facts. The brief forbids inventing
 * statistics, certifications or prices — replace them in the admin panel. While
 * the `brand` row has never been saved, the site shows a "placeholder content"
 * ribbon and marks sample figures.
 *
 * This file is isomorphic (no server imports) so admin forms can reuse the schemas.
 */
import { z } from 'zod';

const str = (fallback = '') => z.string().trim().default(fallback);
const nullableStr = z
  .string()
  .trim()
  .nullish()
  .transform((v) => (v ? v : null));
const money = (fallback: number) => z.coerce.number().min(0).default(fallback);

export const brandSchema = z.object({
  name: str('Your Brand'), // [BRAND NAME]
  legal_name: str('Your Brand Garments Pvt. Ltd.'),
  city: str('Your City'), // [CITY]
  state: str(''), // [STATE] – must match a name in lib/india/states.ts (drives CGST/SGST vs IGST)
  tagline_en: str('Factory-direct garments, made to order'),
  tagline_hi: str('फ़ैक्टरी से सीधे, ऑर्डर पर बने कपड़े'),
  description_en: str(
    'We are a garment manufacturer making t-shirts, hoodies, track suits, lowers, shorts, jackets and uniforms to order for retailers, brands, schools and corporates, with delivery across India.',
  ),
  description_hi: str(
    'हम कपड़ों के निर्माता हैं। टी-शर्ट, हुडी, ट्रैक सूट, लोअर, शॉर्ट्स, जैकेट और यूनिफ़ॉर्म रिटेलर, ब्रांड, स्कूल और कंपनियों के लिए ऑर्डर पर बनाते हैं और पूरे भारत में डिलीवरी करते हैं।',
  ),
  founded_year: z.coerce.number().int().min(1900).max(2100).nullable().default(null),
  logo_url: nullableStr,
});

export const contactSchema = z.object({
  phone: str('+91 00000 00000'),
  whatsapp: str('+91 00000 00000'),
  email: str('sales@example.com'),
  support_email: str('support@example.com'),
  address_line1: str('Plot No. 00, Industrial Area'),
  address_line2: str(''),
  city: str('Your City'),
  state: str(''),
  pincode: str('000000'),
  hours_en: str('Mon–Sat, 9:30 am – 6:30 pm'),
  hours_hi: str('सोम–शनि, सुबह 9:30 – शाम 6:30'),
  opening_hours_schema: str('Mo-Sa 09:30-18:30'),
  map_embed_url: nullableStr,
  latitude: z.coerce.number().nullable().default(null),
  longitude: z.coerce.number().nullable().default(null),
});

export const legalSchema = z.object({
  gstin: str(''), // shown on invoices + footer once set
  pan: str(''),
  cin: str(''),
  udyam: str(''),
  // Only certifications you ACTUALLY hold. Empty → the certifications UI stays hidden.
  certifications: z
    .array(
      z.object({
        name: z.string(),
        number: z.string().default(''),
        image: z.string().nullable().default(null),
      }),
    )
    .default([]),
});

export const socialSchema = z.object({
  instagram: nullableStr,
  facebook: nullableStr,
  linkedin: nullableStr,
  youtube: nullableStr,
  indiamart: nullableStr,
  tradeindia: nullableStr,
  google_business: nullableStr,
});

export const bankSchema = z.object({
  account_name: str(''),
  account_number: str(''),
  ifsc: str(''),
  bank_name: str(''),
  branch: str(''),
  upi_id: str(''),
});

export const statSchema = z.object({
  key: z.string(),
  label_en: z.string(),
  label_hi: z.string().default(''),
  value: z.coerce.number().nullable().default(null),
  suffix: z.string().default(''),
});

export const statsSchema = z.array(statSchema).default([
  { key: 'years', label_en: 'Years in business', label_hi: 'वर्षों का अनुभव', value: null, suffix: '+' },
  {
    key: 'capacity',
    label_en: 'Pieces / month capacity',
    label_hi: 'पीस / माह क्षमता',
    value: null,
    suffix: '+',
  },
  { key: 'machines', label_en: 'Machines', label_hi: 'मशीनें', value: null, suffix: '' },
  { key: 'team', label_en: 'Team members', label_hi: 'टीम सदस्य', value: null, suffix: '+' },
  { key: 'states', label_en: 'States served', label_hi: 'राज्यों में डिलीवरी', value: null, suffix: '' },
  { key: 'delivered', label_en: 'Pieces delivered', label_hi: 'पीस डिलीवर किए', value: null, suffix: '+' },
]);

export const commerceSchema = z.object({
  // CONFIRM – business decisions (Section 18 of the brief)
  advance_percent: z.coerce.number().min(0).max(100).default(50),
  quote_validity_days: z.coerce.number().int().min(1).max(90).default(7),
  sample_charge: money(0),
  sample_refundable_against_order: z.boolean().default(false),
  payment_reconcile_hours: z.coerce.number().int().min(1).max(168).default(24),
  return_window_days: z.coerce.number().int().min(0).max(60).default(7),
  low_stock_threshold: z.coerce.number().int().min(0).default(10),
  first_order_coupon: str(''),
  invoice_prefix: str('INV'),
  proforma_prefix: str('PI'),
  credit_note_prefix: str('CN'),
  bulk_terms: str(
    'Custom and bulk orders are made to order and cannot be cancelled once production has started. Advance paid is adjusted against the final invoice.',
  ),
});

export const shippingSettingsSchema = z.object({
  mode: z.enum(['flat', 'weight']).default('flat'),
  flat_rate: money(0), // CONFIRM
  free_above: z.coerce.number().min(0).nullable().default(null), // CONFIRM ₹X
  cod_enabled: z.boolean().default(false), // CONFIRM
  cod_fee: money(0),
  cod_max_order: money(0), // CONFIRM ₹X
  default_eta_min_days: z.coerce.number().int().min(0).default(3),
  default_eta_max_days: z.coerce.number().int().min(0).default(7),
  dispatch_days: z.coerce.number().int().min(0).default(1),
  // delivery-time table on the Shipping / How-to-order pages (admin editable)
  regions: z
    .array(z.object({ region_en: z.string(), region_hi: z.string().default(''), days: z.string() }))
    .default([]),
});

const charge = z.object({ per_piece: money(0), setup: money(0) }).default({ per_piece: 0, setup: 0 });
export const customizationSchema = z.object({
  logo_print: charge,
  logo_embroidery: charge,
  woven_label: charge,
  hang_tag: charge,
  custom_packaging: charge,
  min_qty: z.coerce.number().int().min(1).default(50), // CONFIRM
});

export const catalogSettingsSchema = z.object({
  // how wholesale tier prices appear to visitors who are not approved B2B buyers
  b2b_price_visibility: z.enum(['public', 'range', 'login', 'approved']).default('login'),
  show_stock_counts: z.boolean().default(false),
});

export const announcementSchema = z.object({
  enabled: z.boolean().default(false),
  text_en: str(''),
  text_hi: str(''),
  href: nullableStr,
});

export const seoSettingsSchema = z.object({
  title_template: str('%s | {brand}'),
  default_og_image: nullableStr,
  google_site_verification: nullableStr,
  bing_site_verification: nullableStr,
  // shown as the public price range in llms.txt only when filled in
  public_price_note: str(''),
});

/** PRIVATE (is_public = false): never sent to the browser. */
export const notificationSettingsSchema = z.object({
  staff_emails: z.array(z.string().email()).default([]),
  daily_summary: z.boolean().default(true),
  whatsapp_api_enabled: z.boolean().default(false),
});

export const SETTINGS_SCHEMAS = {
  brand: brandSchema,
  contact: contactSchema,
  legal: legalSchema,
  social: socialSchema,
  bank: bankSchema,
  stats: statsSchema,
  commerce: commerceSchema,
  shipping: shippingSettingsSchema,
  customization: customizationSchema,
  catalog: catalogSettingsSchema,
  announcement: announcementSchema,
  seo: seoSettingsSchema,
} as const;

export const PRIVATE_SETTINGS_SCHEMAS = {
  notifications: notificationSettingsSchema,
} as const;

export type SettingsKey = keyof typeof SETTINGS_SCHEMAS;
export type PrivateSettingsKey = keyof typeof PRIVATE_SETTINGS_SCHEMAS;

export type SiteSettings = {
  [K in SettingsKey]: z.infer<(typeof SETTINGS_SCHEMAS)[K]>;
} & {
  /** true until the brand section has been saved once in the admin panel */
  isPlaceholder: boolean;
};

export type BrandSettings = SiteSettings['brand'];
export type ContactSettings = SiteSettings['contact'];
export type StatItem = z.infer<typeof statSchema>;

export function parseSettings(rows: Array<{ key: string; value: unknown }>): SiteSettings {
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  const result = { isPlaceholder: !byKey.has('brand') } as SiteSettings;
  for (const key of Object.keys(SETTINGS_SCHEMAS) as SettingsKey[]) {
    const schema = SETTINGS_SCHEMAS[key];
    const raw = byKey.get(key);
    const parsed = schema.safeParse(raw ?? (key === 'stats' ? undefined : {}));
    // A corrupt row must never take the site down: fall back to defaults.
    (result as Record<string, unknown>)[key] = parsed.success
      ? parsed.data
      : schema.parse(key === 'stats' ? undefined : {});
  }
  return result;
}
