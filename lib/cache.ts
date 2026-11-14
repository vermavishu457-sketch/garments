import 'server-only';

import { revalidateTag } from 'next/cache';

/**
 * Cache tags for on-demand revalidation (ISR). Public data is read through
 * `unstable_cache` with these tags; admin mutations call `invalidate(...)` so
 * the live site updates within seconds of Publish.
 */
export const CACHE_TAGS = {
  settings: 'settings',
  navigation: 'navigation',
  translations: 'translations',
  pages: 'pages',
  page: (slug: string) => `page:${slug}`,
  products: 'products',
  product: (slug: string) => `product:${slug}`,
  categories: 'categories',
  collections: 'collections',
  faqs: 'faqs',
  blog: 'blog',
  testimonials: 'testimonials',
  reviews: 'reviews',
  shipping: 'shipping',
  redirects: 'redirects',
} as const;

/** Expire cached data immediately (next request re-renders with fresh data). */
export function invalidate(...tags: string[]): void {
  for (const tag of new Set(tags)) {
    revalidateTag(tag, { expire: 0 });
  }
}
