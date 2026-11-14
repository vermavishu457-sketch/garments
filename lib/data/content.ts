import 'server-only';

import { unstable_cache } from 'next/cache';
import { CACHE_TAGS } from '@/lib/cache';
import { pick, type Locale } from '@/lib/i18n/routing';
import { createPublicClient } from '@/lib/supabase/public';
import type { Tables } from '@/types/database';

/* ---- testimonials & client logos: REAL ONLY ------------------------------------
   RLS already restricts anon to approved + permission-confirmed rows. With no
   rows (or in demo mode) these return [] and the blocks render nothing. */

export type TestimonialView = {
  id: string;
  name: string;
  designation: string | null;
  company: string | null;
  city: string | null;
  quote: string;
  rating: number | null;
  avatar: string | null;
};

const loadTestimonials = unstable_cache(
  async (): Promise<Tables<'testimonials'>[]> => {
    const supabase = createPublicClient();
    if (!supabase) return [];
    const { data } = await supabase
      .from('testimonials')
      .select('*')
      .eq('status', 'approved')
      .eq('permission_confirmed', true)
      .order('sort_order');
    return data ?? [];
  },
  ['testimonials'],
  { tags: [CACHE_TAGS.testimonials], revalidate: 3600 },
);

export async function getTestimonials(locale: Locale): Promise<TestimonialView[]> {
  return (await loadTestimonials()).map((row) => ({
    id: row.id,
    name: row.name,
    designation: row.designation,
    company: row.company,
    city: row.city,
    quote: pick(locale, row.quote_en, row.quote_hi),
    rating: row.rating,
    avatar: row.avatar,
  }));
}

export type ClientLogoView = { id: string; name: string; logo: string; url: string | null };

export const getClientLogos = unstable_cache(
  async (): Promise<ClientLogoView[]> => {
    const supabase = createPublicClient();
    if (!supabase) return [];
    const { data } = await supabase
      .from('client_logos')
      .select('id, name, logo, url')
      .eq('is_active', true)
      .eq('permission_confirmed', true)
      .order('sort_order');
    return data ?? [];
  },
  ['client-logos'],
  { tags: [CACHE_TAGS.testimonials], revalidate: 3600 },
);

/* ---- blog ------------------------------------------------------------------------ */

export type BlogPostView = {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  body: string | null;
  coverImage: string | null;
  coverAlt: string | null;
  authorName: string | null;
  authorTitle: string | null;
  tags: string[];
  publishedAt: string | null;
  updatedAt: string;
  seoTitle: string | null;
  seoDescription: string | null;
};

function toPost(row: Tables<'blog_posts'>): BlogPostView {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    body: row.body,
    coverImage: row.cover_image,
    coverAlt: row.cover_alt,
    authorName: row.author_name,
    authorTitle: row.author_title,
    tags: row.tags,
    publishedAt: row.published_at,
    updatedAt: row.updated_at,
    seoTitle: row.seo_title,
    seoDescription: row.seo_description,
  };
}

const loadPosts = unstable_cache(
  async (): Promise<Tables<'blog_posts'>[]> => {
    const supabase = createPublicClient();
    if (!supabase) return [];
    const { data } = await supabase
      .from('blog_posts')
      .select('*')
      .eq('status', 'published')
      .lte('published_at', new Date().toISOString())
      .order('published_at', { ascending: false })
      .limit(500);
    return data ?? [];
  },
  ['blog-posts'],
  { tags: [CACHE_TAGS.blog], revalidate: 900 },
);

/** Published posts in the requested language (falls back to English posts when no Hindi posts exist). */
export async function getBlogPosts(locale: Locale, limit?: number): Promise<BlogPostView[]> {
  const rows = await loadPosts();
  const localized = rows.filter((r) => r.locale === locale);
  const list = (localized.length > 0 ? localized : rows.filter((r) => r.locale === 'en')).map(toPost);
  return limit ? list.slice(0, limit) : list;
}

export async function getBlogPost(slug: string, locale: Locale): Promise<BlogPostView | null> {
  const rows = (await loadPosts()).filter((r) => r.slug === slug);
  const row = rows.find((r) => r.locale === locale) ?? rows.find((r) => r.locale === 'en');
  return row ? toPost(row) : null;
}

/* ---- navigation ------------------------------------------------------------------ */

export type NavItem = {
  id: string;
  label: string;
  href: string;
  description: string | null;
  image: string | null;
  children: NavItem[];
};

const loadNavigation = unstable_cache(
  async (): Promise<Tables<'navigation'>[]> => {
    const supabase = createPublicClient();
    if (!supabase) return [];
    const { data } = await supabase.from('navigation').select('*').eq('is_active', true).order('sort_order');
    return data ?? [];
  },
  ['navigation'],
  { tags: [CACHE_TAGS.navigation], revalidate: 3600 },
);

/** Menu tree from the `navigation` table, or null when the admin has not customised that menu. */
export async function getNavigation(
  menu: 'header' | 'footer' | 'mobile' | 'legal',
  locale: Locale,
): Promise<NavItem[] | null> {
  const rows = (await loadNavigation()).filter((r) => r.menu === menu);
  if (rows.length === 0) return null;
  const build = (parentId: string | null): NavItem[] =>
    rows
      .filter((r) => r.parent_id === parentId)
      .map((r) => ({
        id: r.id,
        label: pick(locale, r.label_en, r.label_hi),
        href: r.href,
        description: pick(locale, r.description_en, r.description_hi),
        image: r.image,
        children: build(r.id),
      }));
  return build(null);
}
