-- =============================================================================
-- 0003 · Catalog: categories, products, variants, B2B tiers, size charts, reviews
-- =============================================================================

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name_en text not null,
  name_hi text,
  description text,
  description_hi text,
  -- answer-first factual summary shown at the top of the category page (SEO/GEO)
  summary_en text,
  summary_hi text,
  image text,
  parent_id uuid references public.categories (id) on delete set null,
  sort_order integer not null default 0,
  default_moq integer check (default_moq is null or default_moq > 0),
  default_lead_time_days integer check (default_lead_time_days is null or default_lead_time_days >= 0),
  seo_title text,
  seo_description text,
  is_active boolean not null default true,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index categories_parent_idx on public.categories (parent_id);
create index categories_active_sort_idx on public.categories (is_active, sort_order);
create trigger categories_set_updated_at before update on public.categories
  for each row execute function public.set_updated_at();

create table public.size_charts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  unit text not null default 'in' check (unit in ('in', 'cm')),
  -- { "columns": ["Size","Chest","Length"], "rows": [["S","38","26"], ...] }
  rows jsonb not null default '{"columns": [], "rows": []}'::jsonb,
  notes text,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger size_charts_set_updated_at before update on public.size_charts
  for each row execute function public.set_updated_at();

create table public.products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name_en text not null,
  name_hi text,
  category_id uuid references public.categories (id) on delete set null,
  short_description text,
  short_description_hi text,
  description text,       -- sanitised rich text (HTML)
  description_hi text,
  fabric text,
  gsm integer check (gsm is null or gsm between 60 and 1000),
  fit text,
  gender public.gender not null default 'unisex',
  season text,
  wash_care text,
  hsn_code text,
  gst_percent numeric(5, 2) not null default 5 check (gst_percent >= 0 and gst_percent <= 28),
  moq integer not null default 50 check (moq > 0),
  retail_enabled boolean not null default true,
  b2b_enabled boolean not null default true,
  customization_available boolean not null default true,
  made_to_order boolean not null default false,
  lead_time_days integer not null default 15 check (lead_time_days >= 0),
  -- null → follow the global setting in site_settings('catalog')
  b2b_price_visibility public.b2b_price_visibility,
  -- [{ "url": "...", "alt": "...", "width": 1200, "height": 1500, "blurhash": "..." }]
  images jsonb not null default '[]'::jsonb,
  video_url text,
  size_chart_id uuid references public.size_charts (id) on delete set null,
  -- [{ "label": "Neck", "value": "Ribbed crew" }]
  specs jsonb not null default '[]'::jsonb,
  seo_title text,
  seo_description text,
  og_image text,
  status public.product_status not null default 'draft',
  is_featured boolean not null default false,
  is_demo boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search tsvector generated always as (
    setweight(to_tsvector('simple', coalesce(name_en, '')), 'A')
    || setweight(to_tsvector('simple', coalesce(fabric, '') || ' ' || coalesce(fit, '')), 'B')
    || setweight(to_tsvector('simple', coalesce(short_description, '')), 'C')
  ) stored
);

create index products_category_idx on public.products (category_id);
create index products_status_idx on public.products (status, published_at desc);
create index products_featured_idx on public.products (is_featured) where is_featured and status = 'published';
create index products_search_idx on public.products using gin (search);
create index products_name_trgm_idx on public.products using gin (name_en extensions.gin_trgm_ops);
create trigger products_set_updated_at before update on public.products
  for each row execute function public.set_updated_at();

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  sku text not null unique,
  color text not null,
  color_hex text check (color_hex is null or color_hex ~ '^#[0-9a-fA-F]{6}$'),
  size text not null,
  retail_price numeric(10, 2) not null check (retail_price >= 0),
  mrp numeric(10, 2) check (mrp is null or mrp >= retail_price),
  stock_qty integer not null default 0 check (stock_qty >= 0),
  weight_grams integer not null default 250 check (weight_grams > 0),
  barcode text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, color, size)
);

create index product_variants_product_idx on public.product_variants (product_id) where is_active;
create index product_variants_low_stock_idx on public.product_variants (stock_qty) where is_active;
create trigger product_variants_set_updated_at before update on public.product_variants
  for each row execute function public.set_updated_at();

-- B2B tier prices (price per piece, exclusive of GST)
create table public.price_tiers (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  min_qty integer not null check (min_qty > 0),
  max_qty integer check (max_qty is null or max_qty >= min_qty),
  price_per_piece numeric(10, 2) not null check (price_per_piece >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, min_qty)
);
create index price_tiers_product_idx on public.price_tiers (product_id, min_qty);
create trigger price_tiers_set_updated_at before update on public.price_tiers
  for each row execute function public.set_updated_at();

-- Collections (curated groups: "Winter 2026", "School uniforms", ...)
create table public.collections (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name_en text not null,
  name_hi text,
  description text,
  image text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger collections_set_updated_at before update on public.collections
  for each row execute function public.set_updated_at();

create table public.collection_products (
  collection_id uuid not null references public.collections (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  sort_order integer not null default 0,
  primary key (collection_id, product_id)
);
create index collection_products_product_idx on public.collection_products (product_id);

-- Reviews: verified buyers only, moderated before they appear
create table public.product_reviews (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  order_id uuid,
  rating smallint not null check (rating between 1 and 5),
  title text,
  body text not null check (char_length(body) between 10 and 4000),
  reviewer_name text,
  is_verified_buyer boolean not null default false,
  status public.review_status not null default 'pending',
  moderated_by uuid references auth.users (id) on delete set null,
  moderated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, user_id)
);
create index product_reviews_product_idx on public.product_reviews (product_id, status);
create trigger product_reviews_set_updated_at before update on public.product_reviews
  for each row execute function public.set_updated_at();

-- Full-text + fuzzy product search used by the instant-suggest endpoint.
-- SECURITY INVOKER: RLS on products still applies (published only for the public).
create or replace function public.search_products(q text, max_results integer default 8)
returns setof public.products
language sql
stable
set search_path = public, extensions
as $$
  select p.*
  from public.products p
  where p.status = 'published'
    and (
      p.search @@ plainto_tsquery('simple', q)
      or p.name_en ilike '%' || q || '%'
      or similarity(p.name_en, q) > 0.25
    )
  order by
    ts_rank(p.search, plainto_tsquery('simple', q)) desc,
    similarity(p.name_en, q) desc,
    p.is_featured desc
  limit least(greatest(max_results, 1), 50);
$$;
