import type { BlogFormPost } from '@/components/admin/content/BlogForm';
import { SITE_URL } from '@/lib/env';
import { loadAdminSettings } from '@/lib/admin/settings/load';
import type { Tables } from '@/types/database';

/** ISO timestamp → "yyyy-MM-ddTHH:mm" in IST, the format <input type="datetime-local"> expects. */
export function toIstLocal(value: string | Date | null): string {
  if (!value) return '';
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '';
  // sv-SE formats as "yyyy-MM-dd HH:mm:ss"
  return date.toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' }).replace(' ', 'T').slice(0, 16);
}

export const EMPTY_POST: BlogFormPost = {
  id: '',
  title: '',
  slug: '',
  locale: 'en',
  excerpt: '',
  body: '',
  coverImage: '',
  coverAlt: '',
  authorName: '',
  authorTitle: '',
  tags: '',
  status: 'draft',
  publishedAtLocal: '',
  seoTitle: '',
  seoDescription: '',
};

export function toFormPost(row: Tables<'blog_posts'>): BlogFormPost {
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    locale: row.locale,
    excerpt: row.excerpt ?? '',
    body: row.body ?? '',
    coverImage: row.cover_image ?? '',
    coverAlt: row.cover_alt ?? '',
    authorName: row.author_name ?? '',
    authorTitle: row.author_title ?? '',
    tags: row.tags.join(', '),
    status: row.status,
    publishedAtLocal: toIstLocal(row.published_at),
    seoTitle: row.seo_title ?? '',
    seoDescription: row.seo_description ?? '',
  };
}

/** Props every blog editor page needs besides the post itself. */
export async function blogFormContext(): Promise<{
  siteUrl: string;
  titleTemplate: string;
  nowLocal: string;
}> {
  const { settings } = await loadAdminSettings();
  return {
    siteUrl: SITE_URL,
    titleTemplate: settings.seo.title_template.replace('{brand}', settings.brand.name),
    nowLocal: toIstLocal(new Date()),
  };
}
