-- =============================================================================
-- 0006 · CMS / page builder, media, navigation, settings, translations, content
-- =============================================================================

create table public.pages (
  id uuid primary key default gen_random_uuid(),
  slug text not null check (slug ~ '^[a-z0-9]+([-/][a-z0-9]+)*$'),   -- 'home', 'about', 'private-label'
  locale public.locale_code not null default 'en',
  title text not null,
  status public.page_status not null default 'draft',
  template text,
  published_version_id uuid,
  seo_title text,
  seo_description text,
  og_image text,
  canonical text,
  noindex boolean not null default false,
  schema_toggles jsonb not null default '{"faq": true, "breadcrumb": true, "howto": false}'::jsonb,
  -- AI-drafted Hindi stays unpublished until an admin reviews it
  translation_reviewed boolean not null default true,
  scheduled_publish_at timestamptz,
  published_at timestamptz,
  is_system boolean not null default false,    -- built-in pages cannot be deleted
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (slug, locale)
);
create index pages_status_idx on public.pages (status);
create index pages_scheduled_idx on public.pages (scheduled_publish_at) where scheduled_publish_at is not null;
create trigger pages_set_updated_at before update on public.pages
  for each row execute function public.set_updated_at();

create table public.page_versions (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.pages (id) on delete cascade,
  version_number integer not null,
  -- ordered array of { id, type, props, animation, visibility: { desktop, mobile }, style }
  blocks jsonb not null default '[]'::jsonb,
  label text,
  is_published boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (page_id, version_number)
);
create index page_versions_page_idx on public.page_versions (page_id, version_number desc);

alter table public.pages
  add constraint pages_published_version_fk
  foreign key (published_version_id) references public.page_versions (id) on delete set null;

-- Autosaved working copy of a page. Lives in its own staff-only table so that
-- unpublished content can never be read through the public `pages` policy.
-- Publish / "Save version" snapshots it into page_versions.
create table public.page_drafts (
  page_id uuid primary key references public.pages (id) on delete cascade,
  blocks jsonb not null default '[]'::jsonb,
  -- unpublished page-settings edits (title, seo, noindex ...) applied on publish
  settings jsonb not null default '{}'::jsonb,
  base_version_id uuid references public.page_versions (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Saved reusable sections
create table public.blocks_library (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  block jsonb not null,
  thumbnail text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger blocks_library_set_updated_at before update on public.blocks_library
  for each row execute function public.set_updated_at();

create table public.media (
  id uuid primary key default gen_random_uuid(),
  bucket text not null default 'media',
  path text not null,
  url text not null,
  kind text not null default 'image' check (kind in ('image', 'video', 'document')),
  alt text not null default '',               -- required in the admin UI before use
  width integer,
  height integer,
  blurhash text,
  mime text,
  size_bytes bigint,
  focal_x numeric(4, 3) not null default 0.5 check (focal_x between 0 and 1),
  focal_y numeric(4, 3) not null default 0.5 check (focal_y between 0 and 1),
  folder text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (bucket, path)
);
create index media_folder_idx on public.media (folder, created_at desc);
create trigger media_set_updated_at before update on public.media
  for each row execute function public.set_updated_at();

create table public.navigation (
  id uuid primary key default gen_random_uuid(),
  menu text not null check (menu in ('header', 'footer', 'mobile', 'legal')),
  parent_id uuid references public.navigation (id) on delete cascade,
  label_en text not null,
  label_hi text,
  href text not null,
  description_en text,                         -- mega-menu helper text
  description_hi text,
  image text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index navigation_menu_idx on public.navigation (menu, parent_id, sort_order);
create trigger navigation_set_updated_at before update on public.navigation
  for each row execute function public.set_updated_at();

-- key → jsonb. `is_public` rows are readable by anyone (brand, phone, GSTIN,
-- bank details shown at checkout); private rows are staff-only (alert emails, API toggles).
create table public.site_settings (
  key text primary key,
  value jsonb not null,
  is_public boolean not null default true,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
create trigger site_settings_set_updated_at before update on public.site_settings
  for each row execute function public.set_updated_at();

create table public.redirects (
  id uuid primary key default gen_random_uuid(),
  from_path text not null unique check (from_path like '/%'),
  to_path text not null,
  status_code integer not null default 301 check (status_code in (301, 302, 307, 308)),
  is_active boolean not null default true,
  hits integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger redirects_set_updated_at before update on public.redirects
  for each row execute function public.set_updated_at();

-- UI string overrides (defaults live in messages/en.json and messages/hi.json)
create table public.translations (
  key text primary key,
  en text,
  hi text,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
create trigger translations_set_updated_at before update on public.translations
  for each row execute function public.set_updated_at();

create table public.faqs (
  id uuid primary key default gen_random_uuid(),
  -- 'global' | 'home' | 'bulk-order' | 'how-to-order' | 'shipping' | 'returns' | 'product' | 'category' ...
  scope text not null default 'global',
  ref_id uuid,                                 -- product / category id for scoped FAQs
  question_en text not null,
  question_hi text,
  answer_en text not null,
  answer_hi text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index faqs_scope_idx on public.faqs (scope, ref_id, sort_order);
create trigger faqs_set_updated_at before update on public.faqs
  for each row execute function public.set_updated_at();

create table public.blog_posts (
  id uuid primary key default gen_random_uuid(),
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  locale public.locale_code not null default 'en',
  title text not null,
  excerpt text,
  body text,                                   -- sanitised HTML
  cover_image text,
  cover_alt text,
  author_name text,
  author_title text,
  tags text[] not null default '{}',
  status public.post_status not null default 'draft',
  published_at timestamptz,
  seo_title text,
  seo_description text,
  is_demo boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (slug, locale)
);
create index blog_posts_published_idx on public.blog_posts (status, published_at desc);
create trigger blog_posts_set_updated_at before update on public.blog_posts
  for each row execute function public.set_updated_at();

-- Real testimonials only: shown publicly only when approved AND permission is confirmed.
create table public.testimonials (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  designation text,
  company text,
  city text,
  quote_en text not null,
  quote_hi text,
  rating smallint check (rating is null or rating between 1 and 5),
  avatar text,
  permission_confirmed boolean not null default false,
  status public.testimonial_status not null default 'pending',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger testimonials_set_updated_at before update on public.testimonials
  for each row execute function public.set_updated_at();

-- Real client logos only (with permission)
create table public.client_logos (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  logo text not null,
  url text,
  permission_confirmed boolean not null default false,
  is_active boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger client_logos_set_updated_at before update on public.client_logos
  for each row execute function public.set_updated_at();
