/**
 * Column contract for the product CSV (export, template and import all use it).
 * One row per variant; product columns may be repeated on every row or filled only
 * on the first row of a product. Blank cell on import = "leave unchanged".
 */
import type { TierInput } from './schemas';

export const PRODUCT_COLUMNS = [
  'product_slug',
  'name_en',
  'name_hi',
  'category_slug',
  'status',
  'short_description',
  'short_description_hi',
  'description',
  'description_hi',
  'fabric',
  'gsm',
  'fit',
  'gender',
  'season',
  'wash_care',
  'hsn_code',
  'gst_percent',
  'moq',
  'lead_time_days',
  'retail_enabled',
  'b2b_enabled',
  'customization_available',
  'made_to_order',
  'is_featured',
  'image_urls',
  'image_alts',
  'video_url',
  'seo_title',
  'seo_description',
  'b2b_tiers',
] as const;

export const VARIANT_COLUMNS = [
  'sku',
  'color',
  'color_hex',
  'size',
  'retail_price',
  'mrp',
  'stock_qty',
  'weight_grams',
  'barcode',
  'variant_active',
] as const;

export const CSV_COLUMNS = [...PRODUCT_COLUMNS, ...VARIANT_COLUMNS] as const;
export type CsvColumn = (typeof CSV_COLUMNS)[number];

export const CSV_COLUMN_HELP: Array<[column: string, help: string]> = [
  [
    'product_slug',
    'Required on every row. Lowercase-with-hyphens. Existing slug = update, new slug = create.',
  ],
  ['name_en', 'Required for a new product.'],
  ['category_slug', 'Must already exist in Admin → Categories (the import never creates categories).'],
  ['status', 'draft, published or archived. Publishing needs alt text on every image.'],
  ['gender', 'men, women, kids or unisex.'],
  ['gst_percent', '0, 5, 12, 18 or 28 – confirm the slab with your CA.'],
  ['moq / lead_time_days', 'Required for a new product unless its category has defaults.'],
  ['retail_enabled … is_featured, variant_active', 'yes / no.'],
  ['image_urls / image_alts', 'Several values separated by | in the same order.'],
  [
    'b2b_tiers',
    'min-max:price separated by |, last tier may be open: 50-99:180|100-499:165|500+:150 (ex-GST).',
  ],
  [
    'sku',
    'Unique across the catalog. Existing SKU = update, new SKU = create (needs color, size, retail_price, weight_grams).',
  ],
  ['retail_price / mrp', 'In ₹, GST-inclusive. MRP cannot be lower than the price.'],
];

export const LIST_SEPARATOR = '|';

export function splitList(value: string): string[] {
  return value
    .split(LIST_SEPARATOR)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function formatTiers(
  tiers: Array<{ min_qty: number; max_qty: number | null; price_per_piece: number }>,
): string {
  return [...tiers]
    .sort((a, b) => a.min_qty - b.min_qty)
    .map((t) => `${t.min_qty}${t.max_qty === null ? '+' : `-${t.max_qty}`}:${Number(t.price_per_piece)}`)
    .join(LIST_SEPARATOR);
}

/** "50-99:180|100+:165" → tiers, or null when the text does not follow the format. */
export function parseTiers(value: string): TierInput[] | null {
  const tiers: TierInput[] = [];
  for (const part of splitList(value)) {
    const match = /^(\d+)\s*(?:-\s*(\d+)|\+)?\s*:\s*(\d+(?:\.\d{1,2})?)$/.exec(part);
    if (!match) return null;
    const min = Number(match[1]);
    if (min < 1) return null;
    tiers.push({
      min_qty: min,
      max_qty: match[2] ? Number(match[2]) : null,
      price_per_piece: Number(match[3]),
    });
  }
  return tiers;
}
