import { CSV_COLUMNS, type CsvColumn } from '@/lib/admin/catalog/csv-format';
import { guardAdminRoute } from '@/lib/admin/catalog/route-guard';
import { csvResponse, toCsv } from '@/lib/csv';

export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/products/template – the import header row plus two EXAMPLE rows
 * (one product, two variants) that show the format. The slug / SKUs start with
 * "example-" so nobody mistakes them for real data; delete them before importing.
 */
export async function GET(request: Request) {
  const guard = await guardAdminRoute(request, 'products');
  if ('response' in guard) return guard.response;

  const example: Partial<Record<CsvColumn, string | number>> = {
    product_slug: 'example-product-delete-this-row',
    name_en: 'EXAMPLE – replace with your product name',
    name_hi: '',
    category_slug: 'existing-category-slug',
    status: 'draft',
    short_description: 'One line shown on product cards',
    description: '<p>Longer description. Simple HTML is allowed.</p>',
    fabric: 'Fabric name',
    gsm: 180,
    fit: 'Regular',
    gender: 'unisex',
    hsn_code: '',
    gst_percent: 5,
    moq: 100,
    lead_time_days: 15,
    retail_enabled: 'yes',
    b2b_enabled: 'yes',
    customization_available: 'yes',
    made_to_order: 'no',
    is_featured: 'no',
    image_urls:
      'https://your-project.supabase.co/storage/v1/object/public/media/front.jpg|https://your-project.supabase.co/storage/v1/object/public/media/back.jpg',
    image_alts: 'Front view|Back view',
    b2b_tiers: '100-499:0|500+:0',
    sku: 'EXAMPLE-BLK-M',
    color: 'Black',
    color_hex: '#111111',
    size: 'M',
    retail_price: 0,
    mrp: 0,
    stock_qty: 0,
    weight_grams: 200,
    variant_active: 'yes',
  };
  // second variant row: product columns may stay blank after the first row of a product
  const second: Partial<Record<CsvColumn, string | number>> = {
    product_slug: example.product_slug,
    sku: 'EXAMPLE-BLK-L',
    color: 'Black',
    color_hex: '#111111',
    size: 'L',
    retail_price: 0,
    mrp: 0,
    stock_qty: 0,
    weight_grams: 210,
    variant_active: 'yes',
  };
  const rows = [example, second].map((row) => CSV_COLUMNS.map((column) => row[column] ?? ''));
  return csvResponse('products-import-template.csv', toCsv([...CSV_COLUMNS], rows));
}
