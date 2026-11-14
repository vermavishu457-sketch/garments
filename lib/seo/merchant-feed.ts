import 'server-only';

import type { SiteSettings } from '@/lib/data/settings-schema';
import { DEMO_VARIANTS } from '@/lib/demo/catalog';
import { SITE_URL } from '@/lib/env';
import { createPublicClient } from '@/lib/supabase/public';
import { stripHtml, truncate } from '@/lib/utils';
import type { Tables } from '@/types/database';
import { parseProductImages, sectionConfigured, type CategoryRow, type ProductRow } from './catalog-facts';
import { absoluteUrl } from './jsonld';
import { xmlEscape, xmlTag } from './xml';

/* =============================================================================
   Google Merchant Center feed (RSS 2.0 + g: namespace) for free listings.
   One <item> per ACTIVE variant of a published, retail-enabled product.
   Values come straight from the catalog; anything we do not know is omitted
   (e.g. no GTIN → identifier_exists = no, never an invented barcode).
   ============================================================================= */

export type FeedVariant = Pick<
  Tables<'product_variants'>,
  'product_id' | 'sku' | 'color' | 'size' | 'retail_price' | 'mrp' | 'stock_qty' | 'barcode' | 'weight_grams'
>;

const PAGE = 1000;

/** Active variants (anon client + RLS → only variants of published products). Paged past PostgREST's row cap. */
export async function loadFeedVariants(): Promise<FeedVariant[]> {
  const supabase = createPublicClient();
  if (!supabase) return DEMO_VARIANTS.filter((v) => v.is_active);
  const rows: FeedVariant[] = [];
  for (let from = 0; from < 50 * PAGE; from += PAGE) {
    const { data, error } = await supabase
      .from('product_variants')
      .select('product_id, sku, color, size, retail_price, mrp, stock_qty, barcode, weight_grams')
      .eq('is_active', true)
      .order('product_id')
      .order('sort_order')
      .order('sku')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`merchant feed variants: ${error.message}`);
    rows.push(...data);
    if (data.length < PAGE) break;
  }
  return rows;
}

const GENDER: Record<ProductRow['gender'], string> = {
  men: 'male',
  women: 'female',
  kids: 'unisex',
  unisex: 'unisex',
};

const money = (value: number) => `${Number(value).toFixed(2)} INR`;

/** A valid GTIN is 8, 12, 13 or 14 digits; anything else is an internal barcode and is not sent as g:gtin. */
function gtinOf(barcode: string | null): string | null {
  const digits = (barcode ?? '').replace(/\s/g, '');
  return /^(\d{8}|\d{12,14})$/.test(digits) ? digits : null;
}

function itemXml(
  product: ProductRow,
  variant: FeedVariant,
  category: CategoryRow | undefined,
  settings: SiteSettings,
): string | null {
  const images = parseProductImages(product.images);
  const price = Number(variant.retail_price);
  // Google rejects items without an image or a price; skip instead of sending bad rows.
  if (images.length === 0 || !(price > 0) || !variant.sku) return null;

  const mrp = variant.mrp === null ? null : Number(variant.mrp);
  const onSale = mrp !== null && mrp > price;
  const inStock = variant.stock_qty > 0;
  // Made-to-order styles with no ready stock are honest "backorder" items with a date.
  const availability = inStock ? 'in_stock' : product.made_to_order ? 'backorder' : 'out_of_stock';
  const availabilityDate =
    availability === 'backorder'
      ? new Date(Date.now() + product.lead_time_days * 86_400_000).toISOString().slice(0, 19) + '+00:00'
      : null;

  const link = `${SITE_URL}/products/${category?.slug ?? 'all'}/${product.slug}`;
  // Long description when there is one (it normally opens with the short one), then the key specs.
  const long = stripHtml(product.description);
  const short = (product.short_description ?? '').trim();
  const description = truncate(
    [
      long ? (short && !long.startsWith(short) ? `${short} ${long}` : long) : short,
      [product.fabric, product.gsm ? `${product.gsm} GSM` : null, product.fit ? `${product.fit} fit` : null]
        .filter(Boolean)
        .join(', '),
    ]
      .filter(Boolean)
      .join(' ')
      .trim() || product.name_en,
    4900,
  );
  const gtin = gtinOf(variant.barcode);

  // Shipping is only stated when the admin has saved a flat-rate rule; otherwise the
  // Merchant Center account-level shipping settings apply.
  const { shipping } = settings;
  const shippingXml =
    sectionConfigured(settings, 'shipping') && shipping.mode === 'flat'
      ? `<g:shipping>${xmlTag('g:country', 'IN')}${xmlTag(
          'g:price',
          money(shipping.free_above !== null && price >= shipping.free_above ? 0 : shipping.flat_rate),
        )}</g:shipping>`
      : '';

  return [
    '<item>',
    xmlTag('g:id', variant.sku),
    xmlTag('g:item_group_id', product.id),
    xmlTag('g:title', truncate(`${product.name_en} – ${variant.color}, ${variant.size}`, 150)),
    xmlTag('g:description', description),
    xmlTag('g:link', link),
    xmlTag('g:image_link', absoluteUrl(images[0]!.url)),
    ...images.slice(1, 11).map((image) => xmlTag('g:additional_image_link', absoluteUrl(image.url))),
    xmlTag('g:price', money(onSale ? mrp : price)),
    onSale ? xmlTag('g:sale_price', money(price)) : '',
    xmlTag('g:availability', availability),
    xmlTag('g:availability_date', availabilityDate),
    xmlTag('g:brand', settings.brand.name),
    xmlTag('g:condition', 'new'),
    xmlTag('g:color', variant.color),
    xmlTag('g:size', variant.size),
    xmlTag('g:gender', GENDER[product.gender]),
    xmlTag('g:age_group', product.gender === 'kids' ? 'kids' : 'adult'),
    xmlTag('g:material', product.fabric),
    xmlTag('g:product_type', category ? `Apparel > ${category.name_en}` : 'Apparel'),
    // 1604 = Apparel & Accessories > Clothing (refine per category inside Merchant Center if needed)
    xmlTag('g:google_product_category', '1604'),
    gtin ? xmlTag('g:gtin', gtin) : xmlTag('g:identifier_exists', 'no'),
    variant.weight_grams > 0 ? xmlTag('g:shipping_weight', `${variant.weight_grams} g`) : '',
    shippingXml,
    '</item>',
  ]
    .filter(Boolean)
    .join('');
}

export function buildMerchantFeed(input: {
  products: ProductRow[];
  categories: CategoryRow[];
  variants: FeedVariant[];
  settings: SiteSettings;
}): { xml: string; items: number } {
  const { products, categories, variants, settings } = input;
  const byProduct = new Map<string, FeedVariant[]>();
  for (const variant of variants) {
    const list = byProduct.get(variant.product_id) ?? [];
    list.push(variant);
    byProduct.set(variant.product_id, list);
  }
  const items: string[] = [];
  for (const product of products) {
    if (!product.retail_enabled) continue;
    const category = categories.find((c) => c.id === product.category_id);
    for (const variant of byProduct.get(product.id) ?? []) {
      const xml = itemXml(product, variant, category, settings);
      if (xml) items.push(xml);
    }
  }
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
<channel>
<title>${xmlEscape(settings.brand.name)}</title>
<link>${xmlEscape(SITE_URL)}</link>
<description>${xmlEscape(settings.brand.description_en)}</description>
${items.join('\n')}
</channel>
</rss>
`;
  return { xml, items: items.length };
}
