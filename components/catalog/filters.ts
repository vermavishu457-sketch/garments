/**
 * Catalog filters live in the URL (GET form + plain links), so every filtered
 * view is server-rendered, shareable, works without JavaScript and is crawlable.
 * This module is the single place that reads and writes those query strings.
 *
 *   /products/t-shirts?gender=men&color=Black&gsm_min=180&sort=price-asc&page=2
 */
import type { ProductFilters, ProductSort } from '@/lib/data/catalog';

export type RawSearchParams = Record<string, string | string[] | undefined>;

export const SORTS: readonly ProductSort[] = ['featured', 'newest', 'price-asc', 'price-desc', 'moq-asc'];
export const PAGE_SIZE = 24;

export type CatalogQuery = {
  q: string;
  gender: string[];
  fabric: string[];
  color: string[];
  size: string[];
  gsmMin?: number;
  gsmMax?: number;
  priceMin?: number;
  priceMax?: number;
  moqMax?: number;
  customizable: boolean;
  channel?: 'retail' | 'b2b';
  sort: ProductSort;
  page: number;
  /** `/products?search=1` (header search icon) → focus the search box */
  focusSearch: boolean;
};

function list(value: string | string[] | undefined): string[] {
  const values = (Array.isArray(value) ? value : value ? [value] : [])
    .flatMap((v) => v.split(','))
    .map((v) => v.trim().slice(0, 40))
    .filter(Boolean);
  return [...new Set(values)].slice(0, 20);
}

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? '';
}

function num(value: string | string[] | undefined, max: number): number | undefined {
  const raw = first(value);
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= max ? Math.floor(n) : undefined;
}

export function parseCatalogQuery(sp: RawSearchParams): CatalogQuery {
  const sort = first(sp.sort) as ProductSort;
  const channel = first(sp.channel);
  return {
    q: first(sp.q).slice(0, 80),
    gender: list(sp.gender),
    fabric: list(sp.fabric),
    color: list(sp.color),
    size: list(sp.size),
    gsmMin: num(sp.gsm_min, 1000),
    gsmMax: num(sp.gsm_max, 1000),
    priceMin: num(sp.price_min, 1_000_000),
    priceMax: num(sp.price_max, 1_000_000),
    moqMax: num(sp.moq_max, 1_000_000),
    customizable: first(sp.custom) === '1',
    channel: channel === 'retail' || channel === 'b2b' ? channel : undefined,
    sort: SORTS.includes(sort) ? sort : 'featured',
    page: Math.max(1, num(sp.page, 10_000) ?? 1),
    focusSearch: first(sp.search) === '1',
  };
}

export function toProductFilters(query: CatalogQuery, category?: string): ProductFilters {
  return {
    category,
    q: query.q || undefined,
    gender: query.gender,
    fabric: query.fabric,
    color: query.color,
    size: query.size,
    gsmMin: query.gsmMin,
    gsmMax: query.gsmMax,
    priceMin: query.priceMin,
    priceMax: query.priceMax,
    moqMax: query.moqMax,
    customizable: query.customizable || undefined,
    channel: query.channel,
    sort: query.sort,
    page: query.page,
    pageSize: PAGE_SIZE,
  };
}

/** How many facet GROUPS are active (search text and sort are not facets). */
export function activeFacetCount(query: CatalogQuery): number {
  return [
    query.gender.length > 0,
    query.fabric.length > 0,
    query.color.length > 0,
    query.size.length > 0,
    query.gsmMin !== undefined || query.gsmMax !== undefined,
    query.priceMin !== undefined || query.priceMax !== undefined,
    query.moqMax !== undefined,
    query.customizable,
    query.channel !== undefined,
  ].filter(Boolean).length;
}

/** `basePath` + the query string for `query` (defaults are omitted to keep URLs clean). */
export function catalogHref(
  basePath: string,
  query: CatalogQuery,
  overrides: Partial<CatalogQuery> = {},
): string {
  const q = { ...query, ...overrides };
  const params = new URLSearchParams();
  if (q.q) params.set('q', q.q);
  for (const value of q.gender) params.append('gender', value);
  for (const value of q.fabric) params.append('fabric', value);
  for (const value of q.color) params.append('color', value);
  for (const value of q.size) params.append('size', value);
  if (q.gsmMin !== undefined) params.set('gsm_min', String(q.gsmMin));
  if (q.gsmMax !== undefined) params.set('gsm_max', String(q.gsmMax));
  if (q.priceMin !== undefined) params.set('price_min', String(q.priceMin));
  if (q.priceMax !== undefined) params.set('price_max', String(q.priceMax));
  if (q.moqMax !== undefined) params.set('moq_max', String(q.moqMax));
  if (q.customizable) params.set('custom', '1');
  if (q.channel) params.set('channel', q.channel);
  if (q.sort !== 'featured') params.set('sort', q.sort);
  if (q.page > 1) params.set('page', String(q.page));
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

/** The unfiltered first page: what a "Clear all" link and the canonical point to. */
export const CLEAN_QUERY: CatalogQuery = {
  q: '',
  gender: [],
  fabric: [],
  color: [],
  size: [],
  customizable: false,
  sort: 'featured',
  page: 1,
  focusSearch: false,
};

export type FilterChip = { key: string; label: string; href: string };

/** One removable chip per active filter value; `href` is the same view without it. */
export function filterChips(
  basePath: string,
  query: CatalogQuery,
  labels: {
    gender: (value: string) => string;
    gsm: (min: number | undefined, max: number | undefined) => string;
    price: (min: number | undefined, max: number | undefined) => string;
    moq: (max: number) => string;
    customizable: string;
    channel: (value: 'retail' | 'b2b') => string;
    search: (q: string) => string;
  },
): FilterChip[] {
  const chips: FilterChip[] = [];
  const href = (overrides: Partial<CatalogQuery>) => catalogHref(basePath, query, { ...overrides, page: 1 });
  const without = (values: string[], value: string) => values.filter((v) => v !== value);
  if (query.q) chips.push({ key: 'q', label: labels.search(query.q), href: href({ q: '' }) });
  for (const v of query.gender)
    chips.push({ key: `g-${v}`, label: labels.gender(v), href: href({ gender: without(query.gender, v) }) });
  for (const v of query.fabric)
    chips.push({ key: `f-${v}`, label: v, href: href({ fabric: without(query.fabric, v) }) });
  for (const v of query.color)
    chips.push({ key: `c-${v}`, label: v, href: href({ color: without(query.color, v) }) });
  for (const v of query.size)
    chips.push({ key: `s-${v}`, label: v, href: href({ size: without(query.size, v) }) });
  if (query.gsmMin !== undefined || query.gsmMax !== undefined)
    chips.push({
      key: 'gsm',
      label: labels.gsm(query.gsmMin, query.gsmMax),
      href: href({ gsmMin: undefined, gsmMax: undefined }),
    });
  if (query.priceMin !== undefined || query.priceMax !== undefined)
    chips.push({
      key: 'price',
      label: labels.price(query.priceMin, query.priceMax),
      href: href({ priceMin: undefined, priceMax: undefined }),
    });
  if (query.moqMax !== undefined)
    chips.push({ key: 'moq', label: labels.moq(query.moqMax), href: href({ moqMax: undefined }) });
  if (query.customizable)
    chips.push({ key: 'custom', label: labels.customizable, href: href({ customizable: false }) });
  if (query.channel)
    chips.push({ key: 'channel', label: labels.channel(query.channel), href: href({ channel: undefined }) });
  return chips;
}
