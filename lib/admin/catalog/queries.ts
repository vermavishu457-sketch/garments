import 'server-only';

import { z } from 'zod';
import { ilikeTerm, listParams, param, type ListParams, type SearchParams } from '@/lib/admin/list';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import type { Enums, Tables } from '@/types/database';
import { imageSchema, specSchema, type ImageInput } from './schemas';
import type {
  CategoryEditorData,
  CategoryListRow,
  CategoryOption,
  CollectionEditorData,
  EditorFaq,
  InventoryRow,
  PickerProduct,
  ProductEditorData,
  ProductListRow,
  SizeChartEditorData,
  SizeChartOption,
} from './types';

/* =============================================================================
   Admin catalog reads. Service-role client, so every caller MUST have passed
   requirePermission(...) (pages) or staffAction(...) (actions) first.
   `catalogDb()` is null without a service-role key → pages show <SetupNotice />.
   ============================================================================= */

export function catalogDb() {
  return isAdminClientConfigured() ? createAdminClient() : null;
}

const s = (value: string | number | null | undefined) =>
  value === null || value === undefined ? '' : String(value);

export function parseImages(value: unknown): ImageInput[] {
  const parsed = z.array(imageSchema).safeParse(value);
  return parsed.success ? parsed.data : [];
}

function firstImageUrl(value: unknown): string | null {
  return parseImages(value)[0]?.url ?? null;
}

function embeddedCount(value: unknown): number {
  const row = Array.isArray(value) ? value[0] : value;
  const count =
    row && typeof row === 'object' && 'count' in row ? Number((row as { count: unknown }).count) : 0;
  return Number.isFinite(count) ? count : 0;
}

function toEditorFaqs(rows: Tables<'faqs'>[]): EditorFaq[] {
  return rows.map((row) => ({
    key: row.id,
    id: row.id,
    question_en: row.question_en,
    question_hi: s(row.question_hi),
    answer_en: row.answer_en,
    answer_hi: s(row.answer_hi),
    is_active: row.is_active,
  }));
}

/* ---- options ---------------------------------------------------------------------- */

/** Categories flattened in tree order (children under their parent) for selects and filters. */
export async function getCategoryOptions(): Promise<CategoryOption[]> {
  const db = catalogDb();
  if (!db) return [];
  const { data } = await db
    .from('categories')
    .select('id, name_en, slug, parent_id, sort_order, default_moq, default_lead_time_days, is_active')
    .order('sort_order')
    .order('name_en');
  const rows = data ?? [];
  const ids = new Set(rows.map((r) => r.id));
  const out: CategoryOption[] = [];
  const walk = (parentId: string | null, depth: number, seen: Set<string>) => {
    for (const row of rows) {
      // a parent that no longer exists (or a broken loop) must not hide the category
      const parent = row.parent_id && ids.has(row.parent_id) ? row.parent_id : null;
      if (parent !== parentId || seen.has(row.id)) continue;
      seen.add(row.id);
      out.push({
        id: row.id,
        name: row.name_en,
        slug: row.slug,
        parent_id: parent,
        depth,
        default_moq: row.default_moq,
        default_lead_time_days: row.default_lead_time_days,
        is_active: row.is_active,
      });
      walk(row.id, depth + 1, seen);
    }
  };
  const seen = new Set<string>();
  walk(null, 0, seen);
  for (const row of rows) {
    if (seen.has(row.id)) continue; // members of a parent cycle: list them flat
    out.push({
      id: row.id,
      name: row.name_en,
      slug: row.slug,
      parent_id: null,
      depth: 0,
      default_moq: row.default_moq,
      default_lead_time_days: row.default_lead_time_days,
      is_active: row.is_active,
    });
  }
  return out;
}

export async function getSizeChartOptions(): Promise<SizeChartOption[]> {
  const db = catalogDb();
  if (!db) return [];
  const { data } = await db.from('size_charts').select('id, name, unit').order('name');
  return data ?? [];
}

/* ---- products --------------------------------------------------------------------- */

export type ProductListFilters = {
  category?: string;
  status?: Enums<'product_status'>;
  channel?: 'retail' | 'b2b';
  demo?: 'yes' | 'no';
  featured?: boolean;
};

export function productFilters(searchParams: SearchParams): ProductListFilters {
  const status = param(searchParams, 'status');
  const channel = param(searchParams, 'channel');
  const demo = param(searchParams, 'demo');
  return {
    category: z.string().uuid().safeParse(param(searchParams, 'category')).data,
    status: status === 'draft' || status === 'published' || status === 'archived' ? status : undefined,
    channel: channel === 'retail' || channel === 'b2b' ? channel : undefined,
    demo: demo === 'yes' || demo === 'no' ? demo : undefined,
    featured: param(searchParams, 'featured') === '1' || undefined,
  };
}

export async function listProducts(
  searchParams: SearchParams,
): Promise<{ rows: ProductListRow[]; total: number; list: ListParams; demoCount: number }> {
  const list = listParams(searchParams);
  const db = catalogDb();
  if (!db) return { rows: [], total: 0, list, demoCount: 0 };
  const filters = productFilters(searchParams);

  let query = db
    .from('products')
    .select(
      'id, slug, name_en, category_id, status, images, min_price, moq, total_stock, made_to_order, retail_enabled, b2b_enabled, is_featured, is_demo, updated_at',
      { count: 'exact' },
    );
  if (list.q) {
    const term = ilikeTerm(list.q);
    query = query.or(`name_en.ilike.${term},slug.ilike.${term},name_hi.ilike.${term}`);
  }
  if (filters.category) query = query.eq('category_id', filters.category);
  if (filters.status) query = query.eq('status', filters.status);
  if (filters.channel === 'retail') query = query.eq('retail_enabled', true);
  if (filters.channel === 'b2b') query = query.eq('b2b_enabled', true);
  if (filters.demo) query = query.eq('is_demo', filters.demo === 'yes');
  if (filters.featured) query = query.eq('is_featured', true);

  const [{ data, count, error }, demo] = await Promise.all([
    query.order('updated_at', { ascending: false }).range(list.from, list.to),
    db.from('products').select('id', { count: 'exact', head: true }).eq('is_demo', true),
  ]);
  if (error) console.error('[admin/products] list failed:', error.message);
  return {
    rows: (data ?? []).map(({ images, ...row }) => ({ ...row, image: firstImageUrl(images) })),
    total: count ?? 0,
    list,
    demoCount: demo.count ?? 0,
  };
}

export function emptyProduct(): ProductEditorData {
  return {
    id: null,
    name_en: '',
    name_hi: '',
    slug: '',
    category_id: '',
    short_description: '',
    short_description_hi: '',
    description: '',
    description_hi: '',
    status: 'draft',
    is_featured: false,
    fabric: '',
    gsm: '',
    fit: '',
    gender: 'unisex',
    season: '',
    wash_care: '',
    specs: [],
    size_chart_id: '',
    hsn_code: '',
    gst_percent: 5,
    // blank on purpose: the editor fills these from the chosen category's defaults (business decisions, never hard-coded)
    moq: '',
    lead_time_days: '',
    retail_enabled: true,
    b2b_enabled: true,
    customization_available: true,
    made_to_order: false,
    b2b_price_visibility: '',
    images: [],
    video_url: '',
    variants: [],
    tiers: [],
    seo_title: '',
    seo_description: '',
    og_image: '',
    faqs: [],
    is_demo: false,
    published_at: null,
    updated_at: null,
  };
}

export async function getProductForEdit(id: string): Promise<ProductEditorData | null> {
  const db = catalogDb();
  if (!db || !z.string().uuid().safeParse(id).success) return null;
  const [product, variants, tiers, faqs] = await Promise.all([
    db.from('products').select('*').eq('id', id).maybeSingle(),
    db
      .from('product_variants')
      .select('*, order_items(count)')
      .eq('product_id', id)
      .order('sort_order')
      .order('created_at'),
    db.from('price_tiers').select('*').eq('product_id', id).order('min_qty'),
    db.from('faqs').select('*').eq('scope', 'product').eq('ref_id', id).order('sort_order'),
  ]);
  // A failed read must never look like "no variants / tiers / FAQs": saving the editor would then delete them.
  const failed = product.error ?? variants.error ?? tiers.error ?? faqs.error;
  if (failed) throw new Error(`Could not load the product: ${failed.message}`);
  const row = product.data;
  if (!row) return null;
  const specs = z.array(specSchema).safeParse(row.specs);
  return {
    id: row.id,
    name_en: row.name_en,
    name_hi: s(row.name_hi),
    slug: row.slug,
    category_id: s(row.category_id),
    short_description: s(row.short_description),
    short_description_hi: s(row.short_description_hi),
    description: s(row.description),
    description_hi: s(row.description_hi),
    status: row.status,
    is_featured: row.is_featured,
    fabric: s(row.fabric),
    gsm: s(row.gsm),
    fit: s(row.fit),
    gender: row.gender,
    season: s(row.season),
    wash_care: s(row.wash_care),
    specs: specs.success ? specs.data : [],
    size_chart_id: s(row.size_chart_id),
    hsn_code: s(row.hsn_code),
    gst_percent: Number(row.gst_percent),
    moq: s(row.moq),
    lead_time_days: s(row.lead_time_days),
    retail_enabled: row.retail_enabled,
    b2b_enabled: row.b2b_enabled,
    customization_available: row.customization_available,
    made_to_order: row.made_to_order,
    b2b_price_visibility: row.b2b_price_visibility ?? '',
    images: parseImages(row.images),
    video_url: s(row.video_url),
    variants: (variants.data ?? []).map((v) => ({
      key: v.id,
      id: v.id,
      sku: v.sku,
      color: v.color,
      color_hex: s(v.color_hex),
      size: v.size,
      retail_price: s(v.retail_price),
      mrp: s(v.mrp),
      stock_qty: s(v.stock_qty),
      weight_grams: s(v.weight_grams),
      barcode: s(v.barcode),
      is_active: v.is_active,
      locked: embeddedCount(v.order_items) > 0,
    })),
    tiers: (tiers.data ?? []).map((t) => ({
      key: t.id,
      min_qty: s(t.min_qty),
      max_qty: s(t.max_qty),
      price_per_piece: s(t.price_per_piece),
    })),
    seo_title: s(row.seo_title),
    seo_description: s(row.seo_description),
    og_image: s(row.og_image),
    faqs: toEditorFaqs(faqs.data ?? []),
    is_demo: row.is_demo,
    published_at: row.published_at,
    updated_at: row.updated_at,
  };
}

/* ---- inventory -------------------------------------------------------------------- */

export async function listInventory(
  searchParams: SearchParams,
  lowStockThreshold: number,
): Promise<{ rows: InventoryRow[]; total: number; list: ListParams; productName: string | null }> {
  const list = listParams(searchParams, 50);
  const db = catalogDb();
  if (!db) return { rows: [], total: 0, list, productName: null };
  const product = z.string().uuid().safeParse(param(searchParams, 'product')).data;
  const category = z.string().uuid().safeParse(param(searchParams, 'category')).data;
  const stock = param(searchParams, 'stock');
  const showInactive = param(searchParams, 'inactive') === '1';

  let query = db
    .from('product_variants')
    .select(
      'id, sku, color, color_hex, size, retail_price, mrp, stock_qty, is_active, products!inner(id, name_en, slug, made_to_order, status, category_id)',
      { count: 'exact' },
    );
  if (list.q) {
    const term = ilikeTerm(list.q);
    // PostgREST cannot OR across tables, so resolve matching product names to ids first.
    const { data: named } = await db.from('products').select('id').ilike('name_en', term).limit(100);
    const ids = (named ?? []).map((p) => p.id);
    query = query.or(
      [`sku.ilike.${term}`, `color.ilike.${term}`, ids.length ? `product_id.in.(${ids.join(',')})` : null]
        .filter(Boolean)
        .join(','),
    );
  }
  if (product) query = query.eq('product_id', product);
  if (category) query = query.eq('products.category_id', category);
  if (!showInactive) query = query.eq('is_active', true);
  if (stock === 'low' || stock === 'out') {
    // made-to-order products carry no stock, so they never count as "low"
    query = query.eq('products.made_to_order', false).eq('is_active', true);
    query = stock === 'out' ? query.eq('stock_qty', 0) : query.lte('stock_qty', lowStockThreshold);
  }

  const [{ data, count, error }, productRow] = await Promise.all([
    query.order('stock_qty', { ascending: true }).order('sku', { ascending: true }).range(list.from, list.to),
    product
      ? db.from('products').select('name_en').eq('id', product).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  if (error) console.error('[admin/inventory] list failed:', error.message);
  return {
    rows: (data ?? []).map(({ products, ...v }) => ({
      ...v,
      retail_price: Number(v.retail_price),
      mrp: v.mrp === null ? null : Number(v.mrp),
      product: {
        id: products.id,
        name_en: products.name_en,
        slug: products.slug,
        made_to_order: products.made_to_order,
        status: products.status,
      },
    })),
    total: count ?? 0,
    list,
    productName: productRow.data?.name_en ?? null,
  };
}

/* ---- categories ------------------------------------------------------------------- */

export async function listCategories(): Promise<CategoryListRow[]> {
  const db = catalogDb();
  if (!db) return [];
  const { data, error } = await db
    .from('categories')
    .select(
      'id, slug, name_en, name_hi, parent_id, sort_order, is_active, is_demo, image, default_moq, default_lead_time_days, products(count)',
    )
    .order('sort_order')
    .order('name_en');
  if (error) console.error('[admin/categories] list failed:', error.message);
  return (data ?? []).map(({ products, ...row }) => ({ ...row, product_count: embeddedCount(products) }));
}

export function emptyCategory(): CategoryEditorData {
  return {
    id: null,
    name_en: '',
    name_hi: '',
    slug: '',
    parent_id: '',
    description: '',
    description_hi: '',
    summary_en: '',
    summary_hi: '',
    image: '',
    default_moq: '',
    default_lead_time_days: '',
    sort_order: '0',
    seo_title: '',
    seo_description: '',
    is_active: true,
    faqs: [],
  };
}

export async function getCategoryForEdit(id: string): Promise<CategoryEditorData | null> {
  const db = catalogDb();
  if (!db || !z.string().uuid().safeParse(id).success) return null;
  const [category, faqs] = await Promise.all([
    db.from('categories').select('*').eq('id', id).maybeSingle(),
    db.from('faqs').select('*').eq('scope', 'category').eq('ref_id', id).order('sort_order'),
  ]);
  // same rule as products: an unreadable FAQ list must not be saved back as "no FAQs"
  const failed = category.error ?? faqs.error;
  if (failed) throw new Error(`Could not load the category: ${failed.message}`);
  const row = category.data;
  if (!row) return null;
  return {
    id: row.id,
    name_en: row.name_en,
    name_hi: s(row.name_hi),
    slug: row.slug,
    parent_id: s(row.parent_id),
    description: s(row.description),
    description_hi: s(row.description_hi),
    summary_en: s(row.summary_en),
    summary_hi: s(row.summary_hi),
    image: s(row.image),
    default_moq: s(row.default_moq),
    default_lead_time_days: s(row.default_lead_time_days),
    sort_order: s(row.sort_order),
    seo_title: s(row.seo_title),
    seo_description: s(row.seo_description),
    is_active: row.is_active,
    faqs: toEditorFaqs(faqs.data ?? []),
  };
}

/* ---- collections ------------------------------------------------------------------ */

export type CollectionListRow = Pick<
  Tables<'collections'>,
  'id' | 'slug' | 'name_en' | 'name_hi' | 'image' | 'sort_order' | 'is_active' | 'updated_at'
> & { product_count: number };

export async function listCollections(): Promise<CollectionListRow[]> {
  const db = catalogDb();
  if (!db) return [];
  const { data, error } = await db
    .from('collections')
    .select(
      'id, slug, name_en, name_hi, image, sort_order, is_active, updated_at, collection_products(count)',
    )
    .order('sort_order')
    .order('name_en');
  if (error) console.error('[admin/collections] list failed:', error.message);
  return (data ?? []).map(({ collection_products, ...row }) => ({
    ...row,
    product_count: embeddedCount(collection_products),
  }));
}

export function toPickerProduct(row: {
  id: string;
  name_en: string;
  slug: string;
  images: unknown;
  status: Enums<'product_status'>;
}): PickerProduct {
  return {
    id: row.id,
    name_en: row.name_en,
    slug: row.slug,
    status: row.status,
    image: firstImageUrl(row.images),
  };
}

export function emptyCollection(): CollectionEditorData {
  return {
    id: null,
    name_en: '',
    name_hi: '',
    slug: '',
    description: '',
    image: '',
    sort_order: '0',
    is_active: true,
    products: [],
  };
}

export async function getCollectionForEdit(id: string): Promise<CollectionEditorData | null> {
  const db = catalogDb();
  if (!db || !z.string().uuid().safeParse(id).success) return null;
  const [collection, members] = await Promise.all([
    db.from('collections').select('*').eq('id', id).maybeSingle(),
    db
      .from('collection_products')
      .select('sort_order, products!inner(id, name_en, slug, images, status)')
      .eq('collection_id', id)
      .order('sort_order'),
  ]);
  // an unreadable member list must not be saved back as an empty collection
  const failed = collection.error ?? members.error;
  if (failed) throw new Error(`Could not load the collection: ${failed.message}`);
  const row = collection.data;
  if (!row) return null;
  return {
    id: row.id,
    name_en: row.name_en,
    name_hi: s(row.name_hi),
    slug: row.slug,
    description: s(row.description),
    image: s(row.image),
    sort_order: s(row.sort_order),
    is_active: row.is_active,
    products: (members.data ?? []).map((m) => toPickerProduct(m.products)),
  };
}

/* ---- size charts ------------------------------------------------------------------ */

const chartRowsSchema = z.object({
  columns: z.array(z.coerce.string()).default([]),
  rows: z.array(z.array(z.coerce.string())).default([]),
});

export type SizeChartListRow = {
  id: string;
  name: string;
  unit: string;
  is_demo: boolean;
  updated_at: string;
  columns: string[];
  row_count: number;
  product_count: number;
};

export async function listSizeCharts(): Promise<SizeChartListRow[]> {
  const db = catalogDb();
  if (!db) return [];
  const { data, error } = await db
    .from('size_charts')
    .select('id, name, unit, rows, is_demo, updated_at, products(count)')
    .order('name');
  if (error) console.error('[admin/size-charts] list failed:', error.message);
  return (data ?? []).map((row) => {
    const grid = chartRowsSchema.safeParse(row.rows);
    return {
      id: row.id,
      name: row.name,
      unit: row.unit,
      is_demo: row.is_demo,
      updated_at: row.updated_at,
      columns: grid.success ? grid.data.columns : [],
      row_count: grid.success ? grid.data.rows.length : 0,
      product_count: embeddedCount(row.products),
    };
  });
}

export function emptySizeChart(): SizeChartEditorData {
  return {
    id: null,
    name: '',
    unit: 'in',
    // headings only – measurements are the factory's real numbers and are never pre-filled
    columns: ['Size', 'Chest', 'Length'],
    rows: [['', '', '']],
    notes: '',
  };
}

export async function getSizeChartForEdit(id: string): Promise<{
  chart: SizeChartEditorData;
  usedBy: Array<{ id: string; name_en: string; status: string }>;
} | null> {
  const db = catalogDb();
  if (!db || !z.string().uuid().safeParse(id).success) return null;
  const [chart, usedBy] = await Promise.all([
    db.from('size_charts').select('*').eq('id', id).maybeSingle(),
    db.from('products').select('id, name_en, status').eq('size_chart_id', id).order('name_en').limit(200),
  ]);
  const row = chart.data;
  if (!row) return null;
  const grid = chartRowsSchema.safeParse(row.rows);
  const columns = grid.success ? grid.data.columns : [];
  return {
    chart: {
      id: row.id,
      name: row.name,
      unit: row.unit === 'cm' ? 'cm' : 'in',
      columns,
      // pad / trim so the grid is always rectangular even if the stored JSON is ragged
      rows: (grid.success ? grid.data.rows : []).map((cells) => columns.map((_, i) => cells[i] ?? '')),
      notes: s(row.notes),
    },
    usedBy: usedBy.data ?? [],
  };
}

/* ---- coupons ---------------------------------------------------------------------- */

export async function listCoupons(
  searchParams: SearchParams,
): Promise<{ rows: Tables<'coupons'>[]; total: number; list: ListParams; now: number }> {
  const list = listParams(searchParams);
  const db = catalogDb();
  // one clock reading for the filter and for the page's Live / Expired badges
  const clock = new Date();
  const now = clock.toISOString();
  if (!db) return { rows: [], total: 0, list, now: clock.getTime() };
  const state = param(searchParams, 'state');
  let query = db.from('coupons').select('*', { count: 'exact' });
  if (list.q) {
    const term = ilikeTerm(list.q);
    query = query.or(`code.ilike.${term},description.ilike.${term}`);
  }
  if (state === 'inactive') query = query.eq('is_active', false);
  if (state === 'expired') query = query.lt('ends_at', now);
  if (state === 'live')
    query = query
      .eq('is_active', true)
      .or(`starts_at.is.null,starts_at.lte.${now}`)
      .or(`ends_at.is.null,ends_at.gte.${now}`);
  const { data, count, error } = await query
    .order('created_at', { ascending: false })
    .range(list.from, list.to);
  if (error) console.error('[admin/coupons] list failed:', error.message);
  return { rows: data ?? [], total: count ?? 0, list, now: clock.getTime() };
}

export type RedemptionRow = {
  id: string;
  amount: number;
  contact: string | null;
  created_at: string;
  order: { id: string; order_number: string; total: number; channel: string } | null;
};

export async function getCouponForEdit(
  id: string,
): Promise<{ coupon: Tables<'coupons'>; redemptions: RedemptionRow[] } | null> {
  const db = catalogDb();
  if (!db || !z.string().uuid().safeParse(id).success) return null;
  const [coupon, redemptions] = await Promise.all([
    db.from('coupons').select('*').eq('id', id).maybeSingle(),
    db
      .from('coupon_redemptions')
      .select('id, amount, contact, created_at, orders(id, order_number, total, channel)')
      .eq('coupon_id', id)
      .order('created_at', { ascending: false })
      .limit(100),
  ]);
  if (!coupon.data) return null;
  return {
    coupon: coupon.data,
    redemptions: (redemptions.data ?? []).map(({ orders, ...r }) => ({
      ...r,
      amount: Number(r.amount),
      order: orders ? { ...orders, total: Number(orders.total) } : null,
    })),
  };
}

/* ---- reviews ---------------------------------------------------------------------- */

export type ReviewRow = Pick<
  Tables<'product_reviews'>,
  | 'id'
  | 'rating'
  | 'title'
  | 'body'
  | 'reviewer_name'
  | 'is_verified_buyer'
  | 'status'
  | 'created_at'
  | 'moderated_at'
> & {
  product: { id: string; name_en: string; slug: string } | null;
  buyer: { name: string | null; email: string | null; phone: string | null } | null;
};

export async function listReviews(searchParams: SearchParams): Promise<{
  rows: ReviewRow[];
  total: number;
  list: ListParams;
  status: Enums<'review_status'>;
  counts: Record<Enums<'review_status'>, number>;
}> {
  const list = listParams(searchParams, 20);
  const raw = param(searchParams, 'status');
  const status: Enums<'review_status'> = raw === 'approved' || raw === 'rejected' ? raw : 'pending';
  const counts = { pending: 0, approved: 0, rejected: 0 };
  const db = catalogDb();
  if (!db) return { rows: [], total: 0, list, status, counts };

  const countOf = (value: Enums<'review_status'>) =>
    db.from('product_reviews').select('id', { count: 'exact', head: true }).eq('status', value);
  const [page, pending, approved, rejected] = await Promise.all([
    db
      .from('product_reviews')
      .select(
        'id, rating, title, body, reviewer_name, is_verified_buyer, status, created_at, moderated_at, user_id, products(id, name_en, slug)',
        { count: 'exact' },
      )
      .eq('status', status)
      // oldest first in the queue, newest first elsewhere
      .order('created_at', { ascending: status === 'pending' })
      .range(list.from, list.to),
    countOf('pending'),
    countOf('approved'),
    countOf('rejected'),
  ]);
  if (page.error) console.error('[admin/reviews] list failed:', page.error.message);
  counts.pending = pending.count ?? 0;
  counts.approved = approved.count ?? 0;
  counts.rejected = rejected.count ?? 0;

  const rows = page.data ?? [];
  // product_reviews.user_id points at auth.users, so profiles are fetched separately
  const userIds = [...new Set(rows.map((r) => r.user_id))];
  const { data: profiles } = userIds.length
    ? await db.from('profiles').select('id, full_name, email, phone').in('id', userIds)
    : { data: [] };
  const byId = new Map((profiles ?? []).map((p) => [p.id, p]));

  return {
    rows: rows.map(({ user_id, products, ...r }) => {
      const profile = byId.get(user_id);
      return {
        ...r,
        product: products,
        buyer: profile ? { name: profile.full_name, email: profile.email, phone: profile.phone } : null,
      };
    }),
    total: page.count ?? 0,
    list,
    status,
    counts,
  };
}
