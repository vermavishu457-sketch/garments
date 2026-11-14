import { ilikeTerm, param, type SearchParams } from '@/lib/admin/list';
import { CSV_COLUMNS, LIST_SEPARATOR, formatTiers, type CsvColumn } from '@/lib/admin/catalog/csv-format';
import { parseImages, productFilters } from '@/lib/admin/catalog/queries';
import { guardAdminRoute } from '@/lib/admin/catalog/route-guard';
import { fetchAll } from '@/lib/admin/catalog/service';
import { csvResponse, toCsv } from '@/lib/csv';
import { createAdminClient } from '@/lib/supabase/admin';
import type { Tables } from '@/types/database';

export const dynamic = 'force-dynamic';

type Cell = string | number | boolean | null;
const yesNo = (value: boolean) => (value ? 'yes' : 'no');

/**
 * GET /api/admin/products/export – products + variants as CSV, one row per variant
 * (a product without variants gets one row with blank variant columns).
 * Accepts the same filters as the products list (?q, ?category, ?status, ?channel, ?demo),
 * and re-imports cleanly through /admin/products/import.
 */
export async function GET(request: Request) {
  const guard = await guardAdminRoute(request, 'products');
  if ('response' in guard) return guard.response;

  const searchParams: SearchParams = Object.fromEntries(new URL(request.url).searchParams);
  const filters = productFilters(searchParams);
  const q = param(searchParams, 'q');
  const db = createAdminClient();

  try {
    const products = await fetchAll<Tables<'products'>>((from, to) => {
      let query = db.from('products').select('*');
      if (q) {
        const term = ilikeTerm(q);
        query = query.or(`name_en.ilike.${term},slug.ilike.${term},name_hi.ilike.${term}`);
      }
      if (filters.category) query = query.eq('category_id', filters.category);
      if (filters.status) query = query.eq('status', filters.status);
      if (filters.channel === 'retail') query = query.eq('retail_enabled', true);
      if (filters.channel === 'b2b') query = query.eq('b2b_enabled', true);
      if (filters.demo) query = query.eq('is_demo', filters.demo === 'yes');
      if (filters.featured) query = query.eq('is_featured', true);
      return query.order('name_en').order('id').range(from, to);
    });
    const filtered = Boolean(q || Object.values(filters).some(Boolean));
    const ids = new Set(products.map((p) => p.id));
    const [variants, tiers, { data: categories }] = await Promise.all([
      fetchAll<Tables<'product_variants'>>((from, to) =>
        db
          .from('product_variants')
          .select('*')
          .order('product_id')
          .order('sort_order')
          .order('id')
          .range(from, to),
      ),
      fetchAll<Tables<'price_tiers'>>((from, to) =>
        db.from('price_tiers').select('*').order('product_id').order('min_qty').range(from, to),
      ),
      db.from('categories').select('id, slug'),
    ]);
    const categorySlug = new Map((categories ?? []).map((c) => [c.id, c.slug]));
    const variantsOf = new Map<string, Tables<'product_variants'>[]>();
    for (const v of variants) {
      if (filtered && !ids.has(v.product_id)) continue;
      variantsOf.set(v.product_id, [...(variantsOf.get(v.product_id) ?? []), v]);
    }
    const tiersOf = new Map<string, Tables<'price_tiers'>[]>();
    for (const t of tiers) tiersOf.set(t.product_id, [...(tiersOf.get(t.product_id) ?? []), t]);

    const rows: Cell[][] = [];
    for (const p of products) {
      const images = parseImages(p.images);
      const productCells: Record<(typeof CSV_COLUMNS)[number], Cell> = {
        product_slug: p.slug,
        name_en: p.name_en,
        name_hi: p.name_hi,
        category_slug: p.category_id ? (categorySlug.get(p.category_id) ?? '') : '',
        status: p.status,
        short_description: p.short_description,
        short_description_hi: p.short_description_hi,
        description: p.description,
        description_hi: p.description_hi,
        fabric: p.fabric,
        gsm: p.gsm,
        fit: p.fit,
        gender: p.gender,
        season: p.season,
        wash_care: p.wash_care,
        hsn_code: p.hsn_code,
        gst_percent: Number(p.gst_percent),
        moq: p.moq,
        lead_time_days: p.lead_time_days,
        retail_enabled: yesNo(p.retail_enabled),
        b2b_enabled: yesNo(p.b2b_enabled),
        customization_available: yesNo(p.customization_available),
        made_to_order: yesNo(p.made_to_order),
        is_featured: yesNo(p.is_featured),
        image_urls: images.map((image) => image.url).join(LIST_SEPARATOR),
        // the separator inside an alt text would shift every following alt on re-import
        image_alts: images.map((image) => image.alt.replaceAll(LIST_SEPARATOR, '/')).join(LIST_SEPARATOR),
        video_url: p.video_url,
        seo_title: p.seo_title,
        seo_description: p.seo_description,
        b2b_tiers: formatTiers(
          (tiersOf.get(p.id) ?? []).map((t) => ({ ...t, price_per_piece: Number(t.price_per_piece) })),
        ),
        sku: '',
        color: '',
        color_hex: '',
        size: '',
        retail_price: '',
        mrp: '',
        stock_qty: '',
        weight_grams: '',
        barcode: '',
        variant_active: '',
      };
      const list = variantsOf.get(p.id) ?? [];
      const line = (cells: Record<CsvColumn, Cell>) => CSV_COLUMNS.map((column) => cells[column]);
      if (list.length === 0) rows.push(line(productCells));
      for (const v of list) {
        rows.push(
          line({
            ...productCells,
            sku: v.sku,
            color: v.color,
            color_hex: v.color_hex,
            size: v.size,
            retail_price: Number(v.retail_price),
            mrp: v.mrp === null ? '' : Number(v.mrp),
            stock_qty: v.stock_qty,
            weight_grams: v.weight_grams,
            barcode: v.barcode,
            variant_active: yesNo(v.is_active),
          }),
        );
      }
    }
    const stamp = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
    return csvResponse(`products-${stamp}.csv`, toCsv([...CSV_COLUMNS], rows));
  } catch (error) {
    console.error('[admin/products/export] failed', error);
    return Response.json({ error: 'Export failed. Please try again.' }, { status: 500 });
  }
}
