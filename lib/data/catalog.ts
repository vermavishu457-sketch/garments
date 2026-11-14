import 'server-only';

import { unstable_cache } from 'next/cache';
import { z } from 'zod';
import { CACHE_TAGS } from '@/lib/cache';
import {
  DEMO_CATEGORIES,
  DEMO_FAQS,
  DEMO_PRODUCTS,
  DEMO_SIZE_CHARTS,
  DEMO_TIERS,
  DEMO_VARIANTS,
} from '@/lib/demo/catalog';
import { pick, type Locale } from '@/lib/i18n/routing';
import { priceRange, sortTiers, type PriceTier } from '@/lib/pricing/tiers';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import { createPublicClient } from '@/lib/supabase/public';
import type { Enums, Tables } from '@/types/database';
import { getSiteSettings } from './settings';

/* =============================================================================
   Public catalog reads.
   · Cookie-less anon client + unstable_cache + tags → pages stay static / ISR and
     update within seconds when the admin publishes (lib/cache.ts → invalidate()).
   · Demo mode (no Supabase keys) serves lib/demo/catalog.ts through the same views.
   ============================================================================= */

type ProductRow = Tables<'products'>;
type CategoryRow = Tables<'categories'>;
type VariantRow = Tables<'product_variants'>;
type FaqRow = Tables<'faqs'>;

export const productImageSchema = z.object({
  url: z.string().min(1),
  alt: z.string().default(''),
  width: z.number().optional(),
  height: z.number().optional(),
  blurhash: z.string().nullish(),
});
export type ProductImage = z.infer<typeof productImageSchema>;

export const productSpecSchema = z.object({ label: z.string(), value: z.string() });
export type ProductSpec = z.infer<typeof productSpecSchema>;

export const sizeChartRowsSchema = z.object({
  columns: z.array(z.string()).default([]),
  rows: z.array(z.array(z.string())).default([]),
});

export type CategoryView = {
  id: string;
  slug: string;
  name: string;
  name_en: string;
  description: string | null;
  summary: string | null;
  image: string | null;
  moq: number | null;
  leadTimeDays: number | null;
  seoTitle: string | null;
  seoDescription: string | null;
  updatedAt: string;
  isDemo: boolean;
};

export type ProductCardView = {
  id: string;
  slug: string;
  href: string;
  categorySlug: string;
  categoryName: string;
  name: string;
  shortDescription: string | null;
  image: ProductImage | null;
  hoverImage: ProductImage | null;
  minPrice: number | null;
  minMrp: number | null;
  moq: number;
  fabric: string | null;
  gsm: number | null;
  gender: Enums<'gender'>;
  colors: string[];
  sizes: string[];
  retailEnabled: boolean;
  b2bEnabled: boolean;
  customizationAvailable: boolean;
  madeToOrder: boolean;
  leadTimeDays: number;
  inStock: boolean;
  isDemo: boolean;
};

export type VariantView = Pick<
  VariantRow,
  | 'id'
  | 'sku'
  | 'color'
  | 'color_hex'
  | 'size'
  | 'retail_price'
  | 'mrp'
  | 'stock_qty'
  | 'weight_grams'
  | 'barcode'
>;

export type TierVisibility = Enums<'b2b_price_visibility'>;

/** What an anonymous visitor may see of the wholesale tiers, per the admin setting. */
export type PublicTierInfo =
  | { visibility: 'public'; tiers: PriceTier[] }
  | { visibility: 'range'; range: { min: number; max: number } | null }
  | { visibility: 'login' | 'approved' };

export type ProductDetailView = ProductCardView & {
  nameEn: string;
  description: string | null;
  fit: string | null;
  season: string | null;
  washCare: string | null;
  hsnCode: string | null;
  gstPercent: number;
  images: ProductImage[];
  videoUrl: string | null;
  specs: ProductSpec[];
  variants: VariantView[];
  sizeChart: { name: string; unit: string; columns: string[]; rows: string[][]; notes: string | null } | null;
  category: CategoryView | null;
  tierInfo: PublicTierInfo;
  seoTitle: string | null;
  seoDescription: string | null;
  ogImage: string | null;
  showStockCounts: boolean;
  updatedAt: string;
  publishedAt: string | null;
};

export type FaqView = { id: string; question: string; answer: string };

/* ---- mapping ------------------------------------------------------------------ */

export function productHref(categorySlug: string | null | undefined, slug: string): string {
  return `/products/${categorySlug ?? 'all'}/${slug}`;
}

function parseImages(value: unknown): ProductImage[] {
  const parsed = z.array(productImageSchema).safeParse(value);
  return parsed.success ? parsed.data : [];
}

export function toCategoryView(row: CategoryRow, locale: Locale): CategoryView {
  return {
    id: row.id,
    slug: row.slug,
    name: pick(locale, row.name_en, row.name_hi),
    name_en: row.name_en,
    description: pick(locale, row.description, row.description_hi),
    summary: pick(locale, row.summary_en, row.summary_hi),
    image: row.image,
    moq: row.default_moq,
    leadTimeDays: row.default_lead_time_days,
    seoTitle: row.seo_title,
    seoDescription: row.seo_description,
    updatedAt: row.updated_at,
    isDemo: row.is_demo,
  };
}

export function toProductCard(row: ProductRow, categories: CategoryRow[], locale: Locale): ProductCardView {
  const category = categories.find((c) => c.id === row.category_id);
  const images = parseImages(row.images);
  return {
    id: row.id,
    slug: row.slug,
    href: productHref(category?.slug, row.slug),
    categorySlug: category?.slug ?? 'all',
    categoryName: category ? pick(locale, category.name_en, category.name_hi) : '',
    name: pick(locale, row.name_en, row.name_hi),
    shortDescription: pick(locale, row.short_description, row.short_description_hi),
    image: images[0] ?? null,
    hoverImage: images[1] ?? null,
    minPrice: row.min_price,
    minMrp: row.min_mrp,
    moq: row.moq,
    fabric: row.fabric,
    gsm: row.gsm,
    gender: row.gender,
    colors: row.colors,
    sizes: row.sizes,
    retailEnabled: row.retail_enabled,
    b2bEnabled: row.b2b_enabled,
    customizationAvailable: row.customization_available,
    madeToOrder: row.made_to_order,
    leadTimeDays: row.lead_time_days,
    inStock: row.made_to_order || row.total_stock > 0,
    isDemo: row.is_demo,
  };
}

/* ---- raw cached loaders ------------------------------------------------------- */

const loadCategories = unstable_cache(
  async (): Promise<CategoryRow[]> => {
    const supabase = createPublicClient();
    if (!supabase) return DEMO_CATEGORIES;
    const { data, error } = await supabase
      .from('categories')
      .select('*')
      .eq('is_active', true)
      .order('sort_order');
    if (error) throw new Error(`categories: ${error.message}`);
    return data;
  },
  ['categories'],
  { tags: [CACHE_TAGS.categories], revalidate: 3600 },
);

const loadPublishedProducts = unstable_cache(
  async (): Promise<ProductRow[]> => {
    const supabase = createPublicClient();
    if (!supabase) return DEMO_PRODUCTS;
    const { data, error } = await supabase
      .from('products')
      .select('*')
      .eq('status', 'published')
      .order('is_featured', { ascending: false })
      .order('published_at', { ascending: false })
      .limit(2000);
    if (error) throw new Error(`products: ${error.message}`);
    return data;
  },
  ['products-published'],
  { tags: [CACHE_TAGS.products], revalidate: 3600 },
);

const loadProductBundle = unstable_cache(
  async (slug: string) => {
    const supabase = createPublicClient();
    if (!supabase) {
      const product = DEMO_PRODUCTS.find((p) => p.slug === slug) ?? null;
      if (!product) return null;
      return {
        product,
        variants: DEMO_VARIANTS.filter((v) => v.product_id === product.id),
        sizeChart: DEMO_SIZE_CHARTS.find((s) => s.id === product.size_chart_id) ?? null,
      };
    }
    const { data: product, error } = await supabase
      .from('products')
      .select('*')
      .eq('slug', slug)
      .eq('status', 'published')
      .maybeSingle();
    if (error) throw new Error(`product ${slug}: ${error.message}`);
    if (!product) return null;
    const [variants, sizeChart] = await Promise.all([
      supabase
        .from('product_variants')
        .select('*')
        .eq('product_id', product.id)
        .eq('is_active', true)
        .order('sort_order'),
      product.size_chart_id
        ? supabase.from('size_charts').select('*').eq('id', product.size_chart_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    return { product, variants: variants.data ?? [], sizeChart: sizeChart.data ?? null };
  },
  ['product-bundle'],
  { tags: [CACHE_TAGS.products], revalidate: 3600 },
);

/** Wholesale tiers are not readable by `anon` (RLS). Server-side only, service role. */
const loadTiers = unstable_cache(
  async (productId: string): Promise<PriceTier[]> => {
    if (!createPublicClient()) {
      return sortTiers(DEMO_TIERS.filter((t) => t.product_id === productId));
    }
    if (!isAdminClientConfigured()) return [];
    const { data, error } = await createAdminClient()
      .from('price_tiers')
      .select('min_qty, max_qty, price_per_piece')
      .eq('product_id', productId)
      .order('min_qty');
    if (error) return [];
    return data;
  },
  ['price-tiers'],
  { tags: [CACHE_TAGS.products], revalidate: 3600 },
);

const loadFaqs = unstable_cache(
  async (): Promise<FaqRow[]> => {
    const supabase = createPublicClient();
    if (!supabase) return DEMO_FAQS;
    const { data, error } = await supabase.from('faqs').select('*').eq('is_active', true).order('sort_order');
    if (error) return [];
    return data;
  },
  ['faqs'],
  { tags: [CACHE_TAGS.faqs], revalidate: 3600 },
);

/* ---- public API --------------------------------------------------------------- */

export async function getCategories(locale: Locale): Promise<CategoryView[]> {
  return (await loadCategories()).map((row) => toCategoryView(row, locale));
}

export async function getCategory(slug: string, locale: Locale): Promise<CategoryView | null> {
  const row = (await loadCategories()).find((c) => c.slug === slug);
  return row ? toCategoryView(row, locale) : null;
}

export type ProductSort = 'featured' | 'newest' | 'price-asc' | 'price-desc' | 'moq-asc';

export type ProductFilters = {
  category?: string;
  q?: string;
  gender?: string[];
  fabric?: string[];
  color?: string[];
  size?: string[];
  gsmMin?: number;
  gsmMax?: number;
  priceMin?: number;
  priceMax?: number;
  moqMax?: number;
  customizable?: boolean;
  channel?: 'retail' | 'b2b';
  sort?: ProductSort;
  page?: number;
  pageSize?: number;
};

export type ProductList = {
  items: ProductCardView[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
};

function fabricFamily(fabric: string | null): string | null {
  if (!fabric) return null;
  const f = fabric.toLowerCase();
  if (f.includes('fleece')) return 'Fleece';
  if (f.includes('terry') || f.includes('loop')) return 'Terry';
  if (f.includes('dri') || f.includes('polyester') || f.includes('poly')) return 'Polyester / Dri-fit';
  if (f.includes('pique') || f.includes('matty')) return 'Pique';
  if (f.includes('lycra')) return 'Lycra';
  if (f.includes('nylon')) return 'Nylon';
  if (f.includes('cotton')) return 'Cotton';
  return 'Other';
}

function matchesQuery(row: ProductRow, q: string): boolean {
  const haystack =
    `${row.name_en} ${row.name_hi ?? ''} ${row.fabric ?? ''} ${row.short_description ?? ''} ${row.fit ?? ''}`.toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

/**
 * Filter + sort + paginate the published catalog. The catalog of a single
 * manufacturer is small (hundreds of SKUs), so we filter the cached published
 * list in memory: one cached query serves every facet combination, and each
 * filtered URL is still fully server-rendered and crawlable.
 */
export async function listProducts(filters: ProductFilters, locale: Locale): Promise<ProductList> {
  const [rows, categories] = await Promise.all([loadPublishedProducts(), loadCategories()]);
  const categoryId = filters.category ? categories.find((c) => c.slug === filters.category)?.id : undefined;
  const lower = (list: string[] | undefined) => (list ?? []).map((v) => v.toLowerCase());
  const genders = lower(filters.gender);
  const fabrics = lower(filters.fabric);
  const colors = lower(filters.color);
  const sizes = lower(filters.size);

  let result = rows.filter((row) => {
    if (filters.category && row.category_id !== categoryId) return false;
    if (filters.q && !matchesQuery(row, filters.q)) return false;
    if (genders.length && !genders.includes(row.gender)) return false;
    if (fabrics.length && !fabrics.includes((fabricFamily(row.fabric) ?? '').toLowerCase())) return false;
    if (colors.length && !row.colors.some((c) => colors.includes(c.toLowerCase()))) return false;
    if (sizes.length && !row.sizes.some((s) => sizes.includes(s.toLowerCase()))) return false;
    if (filters.gsmMin !== undefined && (row.gsm ?? 0) < filters.gsmMin) return false;
    if (filters.gsmMax !== undefined && (row.gsm ?? Infinity) > filters.gsmMax) return false;
    if (filters.priceMin !== undefined && (row.min_price ?? 0) < filters.priceMin) return false;
    if (filters.priceMax !== undefined && (row.min_price ?? Infinity) > filters.priceMax) return false;
    if (filters.moqMax !== undefined && row.moq > filters.moqMax) return false;
    if (filters.customizable && !row.customization_available) return false;
    if (filters.channel === 'retail' && !row.retail_enabled) return false;
    if (filters.channel === 'b2b' && !row.b2b_enabled) return false;
    return true;
  });

  const sort = filters.sort ?? 'featured';
  result = [...result].sort((a, b) => {
    switch (sort) {
      case 'price-asc':
        return (a.min_price ?? Infinity) - (b.min_price ?? Infinity);
      case 'price-desc':
        return (b.min_price ?? 0) - (a.min_price ?? 0);
      case 'moq-asc':
        return a.moq - b.moq;
      case 'newest':
        return (b.published_at ?? '').localeCompare(a.published_at ?? '');
      default:
        return Number(b.is_featured) - Number(a.is_featured);
    }
  });

  const pageSize = Math.min(Math.max(filters.pageSize ?? 24, 1), 60);
  const pageCount = Math.max(1, Math.ceil(result.length / pageSize));
  const page = Math.min(Math.max(filters.page ?? 1, 1), pageCount);
  const items = result
    .slice((page - 1) * pageSize, page * pageSize)
    .map((row) => toProductCard(row, categories, locale));
  return { items, total: result.length, page, pageSize, pageCount };
}

export type CatalogFacets = {
  genders: string[];
  fabrics: string[];
  colors: string[];
  sizes: string[];
  gsm: { min: number; max: number } | null;
  price: { min: number; max: number } | null;
  moq: { min: number; max: number } | null;
};

export async function getCatalogFacets(categorySlug?: string): Promise<CatalogFacets> {
  const [rows, categories] = await Promise.all([loadPublishedProducts(), loadCategories()]);
  const categoryId = categorySlug ? categories.find((c) => c.slug === categorySlug)?.id : undefined;
  const scoped = categorySlug ? rows.filter((r) => r.category_id === categoryId) : rows;
  const uniq = (values: Array<string | null>) =>
    [...new Set(values.filter((v): v is string => Boolean(v)))].sort();
  const span = (values: Array<number | null>) => {
    const nums = values.filter((v): v is number => typeof v === 'number');
    return nums.length ? { min: Math.min(...nums), max: Math.max(...nums) } : null;
  };
  const sizeOrder = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL'];
  return {
    genders: uniq(scoped.map((r) => r.gender)),
    fabrics: uniq(scoped.map((r) => fabricFamily(r.fabric))),
    colors: uniq(scoped.flatMap((r) => r.colors)),
    sizes: uniq(scoped.flatMap((r) => r.sizes)).sort((a, b) => {
      const ia = sizeOrder.indexOf(a);
      const ib = sizeOrder.indexOf(b);
      if (ia >= 0 && ib >= 0) return ia - ib;
      if (ia >= 0) return -1;
      if (ib >= 0) return 1;
      return a.localeCompare(b, undefined, { numeric: true });
    }),
    gsm: span(scoped.map((r) => r.gsm)),
    price: span(scoped.map((r) => r.min_price)),
    moq: span(scoped.map((r) => r.moq)),
  };
}

export async function getFeaturedProducts(locale: Locale, limit = 8): Promise<ProductCardView[]> {
  const [rows, categories] = await Promise.all([loadPublishedProducts(), loadCategories()]);
  const featured = rows.filter((r) => r.is_featured);
  const list = featured.length >= Math.min(limit, 4) ? featured : rows;
  return list.slice(0, limit).map((row) => toProductCard(row, categories, locale));
}

export async function getProductsByIds(ids: string[], locale: Locale): Promise<ProductCardView[]> {
  const [rows, categories] = await Promise.all([loadPublishedProducts(), loadCategories()]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids
    .map((id) => byId.get(id))
    .filter((row): row is ProductRow => Boolean(row))
    .map((row) => toProductCard(row, categories, locale));
}

export async function getRelatedProducts(
  productId: string,
  locale: Locale,
  limit = 4,
): Promise<ProductCardView[]> {
  const [rows, categories] = await Promise.all([loadPublishedProducts(), loadCategories()]);
  const current = rows.find((r) => r.id === productId);
  if (!current) return [];
  const same = rows.filter((r) => r.id !== productId && r.category_id === current.category_id);
  const others = rows.filter(
    (r) => r.id !== productId && r.category_id !== current.category_id && r.gender === current.gender,
  );
  return [...same, ...others].slice(0, limit).map((row) => toProductCard(row, categories, locale));
}

export async function getPublicTierInfo(
  productId: string,
  override: TierVisibility | null,
): Promise<PublicTierInfo> {
  const settings = await getSiteSettings();
  const visibility = override ?? settings.catalog.b2b_price_visibility;
  if (visibility === 'public') return { visibility, tiers: await loadTiers(productId) };
  if (visibility === 'range') return { visibility, range: priceRange(await loadTiers(productId)) };
  return { visibility };
}

/** Full tier table – call ONLY after checking the viewer is staff or an approved B2B buyer. */
export async function getTiersUnrestricted(productId: string): Promise<PriceTier[]> {
  return loadTiers(productId);
}

export async function getProduct(slug: string, locale: Locale): Promise<ProductDetailView | null> {
  const bundle = await loadProductBundle(slug);
  if (!bundle) return null;
  const { product, variants, sizeChart } = bundle;
  const [categories, settings] = await Promise.all([loadCategories(), getSiteSettings()]);
  const categoryRow = categories.find((c) => c.id === product.category_id) ?? null;
  const chart = sizeChart ? sizeChartRowsSchema.safeParse(sizeChart.rows) : null;
  const specs = z.array(productSpecSchema).safeParse(product.specs);

  return {
    ...toProductCard(product, categories, locale),
    nameEn: product.name_en,
    description: pick(locale, product.description, product.description_hi),
    fit: product.fit,
    season: product.season,
    washCare: product.wash_care,
    hsnCode: product.hsn_code,
    gstPercent: Number(product.gst_percent),
    images: parseImages(product.images),
    videoUrl: product.video_url,
    specs: specs.success ? specs.data : [],
    variants: variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      color: v.color,
      color_hex: v.color_hex,
      size: v.size,
      retail_price: Number(v.retail_price),
      mrp: v.mrp === null ? null : Number(v.mrp),
      stock_qty: v.stock_qty,
      weight_grams: v.weight_grams,
      barcode: v.barcode,
    })),
    sizeChart:
      sizeChart && chart?.success
        ? {
            name: sizeChart.name,
            unit: sizeChart.unit,
            columns: chart.data.columns,
            rows: chart.data.rows,
            notes: sizeChart.notes,
          }
        : null,
    category: categoryRow ? toCategoryView(categoryRow, locale) : null,
    tierInfo: await getPublicTierInfo(product.id, product.b2b_price_visibility),
    seoTitle: product.seo_title,
    seoDescription: product.seo_description,
    ogImage: product.og_image,
    showStockCounts: settings.catalog.show_stock_counts,
    updatedAt: product.updated_at,
    publishedAt: product.published_at,
  };
}

/** For sitemap / generateStaticParams. */
export async function getAllProductPaths(): Promise<
  Array<{ category: string; slug: string; updatedAt: string; images: ProductImage[]; name: string }>
> {
  const [rows, categories] = await Promise.all([loadPublishedProducts(), loadCategories()]);
  return rows.map((row) => ({
    category: categories.find((c) => c.id === row.category_id)?.slug ?? 'all',
    slug: row.slug,
    updatedAt: row.updated_at,
    images: parseImages(row.images),
    name: row.name_en,
  }));
}

/** Raw published rows (English) for feeds, llms.txt and programmatic SEO pages. */
export async function getPublishedProductRows(): Promise<ProductRow[]> {
  return loadPublishedProducts();
}

export async function getCategoryRows(): Promise<CategoryRow[]> {
  return loadCategories();
}

export async function getFaqs(scope: string | string[], locale: Locale, refId?: string): Promise<FaqView[]> {
  const scopes = Array.isArray(scope) ? scope : [scope];
  return (await loadFaqs())
    .filter((f) => scopes.includes(f.scope) && (refId ? f.ref_id === refId : f.ref_id === null))
    .map((f) => ({
      id: f.id,
      question: pick(locale, f.question_en, f.question_hi),
      answer: pick(locale, f.answer_en, f.answer_hi),
    }));
}

export type SearchSuggestion = {
  name: string;
  href: string;
  category: string;
  image: string | null;
  price: number | null;
};

/** Instant search suggestions: Postgres FTS + pg_trgm via the `search_products` RPC (demo: in-memory). */
export async function searchProducts(q: string, locale: Locale, limit = 6): Promise<SearchSuggestion[]> {
  const query = q.trim().slice(0, 80);
  if (query.length < 2) return [];
  const categories = await loadCategories();
  const supabase = createPublicClient();
  let rows: ProductRow[];
  if (!supabase) {
    rows = DEMO_PRODUCTS.filter((p) => matchesQuery(p, query)).slice(0, limit);
  } else {
    const { data, error } = await supabase.rpc('search_products', { q: query, max_results: limit });
    if (error) return [];
    rows = data;
  }
  return rows.map((row) => {
    const card = toProductCard(row, categories, locale);
    return {
      name: card.name,
      href: card.href,
      category: card.categoryName,
      image: card.image?.url ?? null,
      price: card.minPrice,
    };
  });
}
