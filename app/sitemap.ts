import type { MetadataRoute } from 'next';
import { getBlogPosts } from '@/lib/data/content';
import { listPublicPages, slugToPath } from '@/lib/data/pages';
import { SITE_URL } from '@/lib/env';
import { localePath } from '@/lib/i18n/routing';
import { getIndexableCatalog, parseProductImages } from '@/lib/seo/catalog-facts';
import { absoluteUrl } from '@/lib/seo/jsonld';
import { listIndexableProgrammaticPaths } from '@/lib/seo/programmatic';

/**
 * Dynamic sitemap: home, CMS pages, catalog, categories, products (with images),
 * blog and the programmatic landing pages. Regenerated hourly and whenever the
 * admin publishes (the data loaders carry the cache tags).
 *
 * hreflang rule: a URL only lists a Hindi alternate when a REAL Hindi version
 * exists (stored translation). English-only URLs get a single entry.
 */
export const revalidate = 3600;

type Entry = MetadataRoute.Sitemap[number];

function entries(
  path: string,
  options: {
    hindi: boolean;
    english?: boolean;
    lastModified?: string | null;
    changeFrequency?: Entry['changeFrequency'];
    priority?: number;
    images?: string[];
  },
): Entry[] {
  const english = options.english ?? true;
  const en = `${SITE_URL}${localePath('en', path)}`;
  const hi = `${SITE_URL}${localePath('hi', path)}`;
  const base = {
    lastModified: options.lastModified ? new Date(options.lastModified) : undefined,
    changeFrequency: options.changeFrequency,
    priority: options.priority,
    images: options.images?.length ? options.images : undefined,
  };
  // Every language version is listed as its own <url> with the full set of alternates.
  const alternates =
    english && options.hindi ? { languages: { 'en-IN': en, 'hi-IN': hi, 'x-default': en } } : undefined;
  const list: Entry[] = [];
  if (english) list.push({ url: en, ...base, alternates });
  if (options.hindi) list.push({ url: hi, ...base, alternates });
  return list;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [pages, catalog, postsEn, postsHiRaw, programmatic] = await Promise.all([
    listPublicPages(),
    getIndexableCatalog(),
    getBlogPosts('en'),
    getBlogPosts('hi'),
    listIndexableProgrammaticPaths(),
  ]);
  const { products, categories } = catalog;
  const latestProduct =
    products
      .map((p) => p.updated_at)
      .sort()
      .at(-1) ?? null;

  const result: Entry[] = [];

  // CMS pages (home first)
  for (const page of [...pages].sort((a, b) => Number(b.slug === 'home') - Number(a.slug === 'home'))) {
    result.push(
      ...entries(slugToPath(page.slug), {
        english: page.locales.includes('en'),
        hindi: page.locales.includes('hi'),
        lastModified: page.updatedAt,
        changeFrequency: page.slug === 'home' ? 'weekly' : 'monthly',
        priority: page.slug === 'home' ? 1 : 0.6,
      }),
    );
  }

  // Catalog index + categories (interface and category names are translated)
  if (products.length > 0) {
    result.push(
      ...entries('/products', {
        hindi: true,
        lastModified: latestProduct,
        changeFrequency: 'daily',
        priority: 0.9,
      }),
    );
  }
  for (const category of categories) {
    const own = products.filter((p) => p.category_id === category.id);
    if (own.length === 0) continue;
    result.push(
      ...entries(`/products/${category.slug}`, {
        hindi: Boolean(category.name_hi),
        lastModified: [category.updated_at, ...own.map((p) => p.updated_at)].sort().at(-1),
        changeFrequency: 'weekly',
        priority: 0.8,
        images: category.image ? [absoluteUrl(category.image)] : undefined,
      }),
    );
  }

  // Products
  const categorySlug = new Map(categories.map((c) => [c.id, c.slug]));
  for (const product of products) {
    result.push(
      ...entries(`/products/${categorySlug.get(product.category_id ?? '') ?? 'all'}/${product.slug}`, {
        hindi: Boolean(product.name_hi),
        lastModified: product.updated_at,
        changeFrequency: 'weekly',
        priority: 0.7,
        images: parseProductImages(product.images)
          .slice(0, 10)
          .map((image) => absoluteUrl(image.url)),
      }),
    );
  }

  // Blog. getBlogPosts('hi') falls back to the English rows when no Hindi posts
  // exist, so a post only counts as Hindi when it is a different row.
  const englishIds = new Set(postsEn.map((p) => p.id));
  const postsHi = postsHiRaw.filter((p) => !englishIds.has(p.id));
  const hindiSlugs = new Set(postsHi.map((p) => p.slug));
  const englishSlugs = new Set(postsEn.map((p) => p.slug));
  if (postsEn.length > 0 || postsHi.length > 0) {
    result.push(
      ...entries('/blog', {
        english: postsEn.length > 0,
        hindi: postsHi.length > 0,
        lastModified: [...postsEn, ...postsHi]
          .map((p) => p.updatedAt)
          .sort()
          .at(-1),
        changeFrequency: 'weekly',
        priority: 0.5,
      }),
    );
  }
  for (const post of postsEn) {
    result.push(
      ...entries(`/blog/${post.slug}`, {
        hindi: hindiSlugs.has(post.slug),
        lastModified: post.updatedAt,
        changeFrequency: 'monthly',
        priority: 0.5,
        images: post.coverImage ? [absoluteUrl(post.coverImage)] : undefined,
      }),
    );
  }
  for (const post of postsHi.filter((p) => !englishSlugs.has(p.slug))) {
    result.push(
      ...entries(`/blog/${post.slug}`, {
        english: false,
        hindi: true,
        lastModified: post.updatedAt,
        changeFrequency: 'monthly',
        priority: 0.5,
      }),
    );
  }

  // Programmatic landing pages (English only – no Hindi duplicates)
  for (const page of programmatic) {
    result.push(
      ...entries(page.path, {
        hindi: false,
        lastModified: page.updatedAt,
        changeFrequency: 'weekly',
        priority: 0.6,
      }),
    );
  }

  return result;
}
