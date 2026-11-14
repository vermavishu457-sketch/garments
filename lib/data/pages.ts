import 'server-only';

import { unstable_cache } from 'next/cache';
import { DEFAULT_PAGES } from '@/content/pages';
import type { PageDefault } from '@/content/pages/helpers';
import { CACHE_TAGS } from '@/lib/cache';
import type { Locale } from '@/lib/i18n/routing';
import { parseBlocks, type BlockInstance } from '@/lib/pagebuilder/types';
import { createPublicClient } from '@/lib/supabase/public';

/* =============================================================================
   CMS pages (block-based). Resolution order for (slug, locale):
     1. published row in the database for that locale
     2. built-in default content for that locale (content/pages/*)
     3. the English version (database, then default) → flagged `isFallbackLocale`
        so we do NOT emit hreflang/indexable Hindi URLs for untranslated pages.
   Public pages read only PUBLISHED versions through the anon client (RLS).
   ============================================================================= */

export type PageView = {
  id: string | null;
  slug: string;
  locale: Locale;
  title: string;
  blocks: BlockInstance[];
  seoTitle: string | null;
  seoDescription: string | null;
  ogImage: string | null;
  canonical: string | null;
  noindex: boolean;
  schemaToggles: { faq: boolean; breadcrumb: boolean; howto: boolean };
  updatedAt: string | null;
  source: 'database' | 'default';
  /** true when the requested locale has no real translation and English is shown instead */
  isFallbackLocale: boolean;
};

type DbPage = Omit<PageView, 'source' | 'isFallbackLocale'>;

const loadDbPage = unstable_cache(
  async (slug: string, locale: Locale): Promise<DbPage | null> => {
    const supabase = createPublicClient();
    if (!supabase) return null;
    const { data: page, error } = await supabase
      .from('pages')
      .select(
        'id, slug, locale, title, published_version_id, seo_title, seo_description, og_image, canonical, noindex, schema_toggles, published_at, translation_reviewed',
      )
      .eq('slug', slug)
      .eq('locale', locale)
      .eq('status', 'published')
      .maybeSingle();
    if (error || !page || !page.published_version_id) return null;
    // Machine-translated Hindi is never served until an admin has reviewed it.
    if (!page.translation_reviewed) return null;
    const { data: version } = await supabase
      .from('page_versions')
      .select('blocks, created_at')
      .eq('id', page.published_version_id)
      .maybeSingle();
    if (!version) return null;
    const toggles = (page.schema_toggles ?? {}) as Record<string, unknown>;
    return {
      id: page.id,
      slug: page.slug,
      locale: page.locale,
      title: page.title,
      blocks: parseBlocks(version.blocks),
      seoTitle: page.seo_title,
      seoDescription: page.seo_description,
      ogImage: page.og_image,
      canonical: page.canonical,
      noindex: page.noindex,
      schemaToggles: {
        faq: toggles.faq !== false,
        breadcrumb: toggles.breadcrumb !== false,
        howto: toggles.howto === true,
      },
      updatedAt: page.published_at ?? version.created_at,
    };
  },
  ['cms-page'],
  { tags: [CACHE_TAGS.pages], revalidate: 3600 },
);

export function defaultToView(slug: string, locale: Locale, def: PageDefault): DbPage {
  return {
    id: null,
    slug,
    locale,
    title: def.title,
    blocks: parseBlocks(def.blocks),
    seoTitle: def.seoTitle ?? null,
    seoDescription: def.seoDescription ?? null,
    ogImage: null,
    canonical: null,
    noindex: def.noindex ?? false,
    schemaToggles: { faq: true, breadcrumb: true, howto: false },
    updatedAt: null,
  };
}

export async function getPublishedPage(slug: string, locale: Locale): Promise<PageView | null> {
  const db = await loadDbPage(slug, locale);
  if (db) return { ...db, source: 'database', isFallbackLocale: false };

  const defaults = DEFAULT_PAGES[slug];
  const localized = defaults?.[locale];
  if (localized)
    return { ...defaultToView(slug, locale, localized), source: 'default', isFallbackLocale: false };

  if (locale !== 'en') {
    const english = await loadDbPage(slug, 'en');
    if (english) return { ...english, source: 'database', isFallbackLocale: true };
    if (defaults?.en)
      return { ...defaultToView(slug, 'en', defaults.en), source: 'default', isFallbackLocale: true };
  }
  return null;
}

const loadPublishedSlugs = unstable_cache(
  async (): Promise<Array<{ slug: string; locale: Locale; updatedAt: string | null; noindex: boolean }>> => {
    const supabase = createPublicClient();
    if (!supabase) return [];
    const { data } = await supabase
      .from('pages')
      .select('slug, locale, published_at, noindex, translation_reviewed')
      .eq('status', 'published')
      .limit(2000);
    return (data ?? [])
      .filter((p) => p.translation_reviewed)
      .map((p) => ({ slug: p.slug, locale: p.locale, updatedAt: p.published_at, noindex: p.noindex }));
  },
  ['cms-page-slugs'],
  { tags: [CACHE_TAGS.pages], revalidate: 3600 },
);

/** Every indexable CMS page (database + built-in defaults) for the sitemap and static params. */
export async function listPublicPages(): Promise<
  Array<{ slug: string; locales: Locale[]; updatedAt: string | null }>
> {
  const map = new Map<string, { locales: Set<Locale>; updatedAt: string | null; noindex: boolean }>();
  for (const [slug, def] of Object.entries(DEFAULT_PAGES)) {
    const locales = new Set<Locale>(['en']);
    if (def.hi) locales.add('hi');
    map.set(slug, { locales, updatedAt: null, noindex: def.en.noindex ?? false });
  }
  for (const row of await loadPublishedSlugs()) {
    const entry = map.get(row.slug) ?? { locales: new Set<Locale>(), updatedAt: null, noindex: false };
    entry.locales.add(row.locale);
    if (row.locale === 'en') entry.noindex = row.noindex;
    if (row.updatedAt && (!entry.updatedAt || row.updatedAt > entry.updatedAt))
      entry.updatedAt = row.updatedAt;
    map.set(row.slug, entry);
  }
  return [...map.entries()]
    .filter(([, v]) => !v.noindex)
    .map(([slug, v]) => ({ slug, locales: [...v.locales], updatedAt: v.updatedAt }));
}

/** '/about' ⇄ 'about', '/' ⇄ 'home' */
export function pathToSlug(path: string): string {
  const clean = path.replace(/^\/+|\/+$/g, '');
  return clean === '' ? 'home' : clean;
}

export function slugToPath(slug: string): string {
  return slug === 'home' ? '/' : `/${slug}`;
}
