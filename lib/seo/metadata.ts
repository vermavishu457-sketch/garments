/**
 * One metadata builder for every route: unique title + description, canonical,
 * hreflang (en / hi / x-default), Open Graph and Twitter cards.
 */
import type { Metadata } from 'next';
import { SITE_URL } from '@/lib/env';
import type { SiteSettings } from '@/lib/data/settings-schema';
import { localePath, locales, type Locale } from '@/lib/i18n/routing';
import { truncate } from '@/lib/utils';

export type PageSeoInput = {
  settings: SiteSettings;
  locale: Locale;
  /** locale-less path, e.g. '/products/t-shirts' */
  path: string;
  title: string;
  description?: string | null;
  /** absolute or root-relative image; falls back to the dynamic OG image route, then the site default */
  image?: string | null;
  noindex?: boolean;
  /** override canonical (admin page settings) */
  canonical?: string | null;
  /** set false when no real Hindi version of this URL exists (avoids hreflang to duplicates) */
  hasHindi?: boolean;
  type?: 'website' | 'article';
  /** use the title exactly as given (no "| Brand" suffix) */
  absoluteTitle?: boolean;
  publishedTime?: string | null;
  modifiedTime?: string | null;
};

export function fillBrand(text: string, settings: SiteSettings): string {
  return text
    .replaceAll('{brand}', settings.brand.name)
    .replaceAll('{city}', settings.brand.city)
    .replaceAll('{state}', settings.brand.state)
    .replaceAll('{phone}', settings.contact.phone)
    .replaceAll('{email}', settings.contact.email)
    .replaceAll('{year}', String(new Date().getFullYear()));
}

export function buildMetadata(input: PageSeoInput): Metadata {
  const { settings, locale, path } = input;
  const hasHindi = input.hasHindi ?? true;
  const url = `${SITE_URL}${localePath(locale, path)}`;
  const canonical = input.canonical
    ? input.canonical.startsWith('http')
      ? input.canonical
      : `${SITE_URL}${input.canonical}`
    : url;

  const title = fillBrand(input.title, settings);
  const fullTitle = input.absoluteTitle
    ? title
    : fillBrand(settings.seo.title_template, settings).replace('%s', title);
  const description = truncate(
    fillBrand(
      input.description || (locale === 'hi' ? settings.brand.description_hi : settings.brand.description_en),
      settings,
    ),
    160,
  );

  const image = input.image ?? settings.seo.default_og_image ?? `/api/og?title=${encodeURIComponent(title)}`;
  const imageUrl = image.startsWith('http') ? image : `${SITE_URL}${image}`;

  const languages: Record<string, string> = {};
  if (hasHindi) {
    for (const l of locales) languages[l === 'hi' ? 'hi-IN' : 'en-IN'] = `${SITE_URL}${localePath(l, path)}`;
    languages['x-default'] = `${SITE_URL}${localePath('en', path)}`;
  }

  return {
    title: { absolute: fullTitle },
    description,
    alternates: { canonical, ...(hasHindi ? { languages } : {}) },
    robots: input.noindex
      ? { index: false, follow: false }
      : { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1 },
    openGraph: {
      type: input.type ?? 'website',
      url,
      siteName: settings.brand.name,
      title: fullTitle,
      description,
      locale: locale === 'hi' ? 'hi_IN' : 'en_IN',
      images: [{ url: imageUrl, width: 1200, height: 630, alt: title }],
      ...(input.type === 'article'
        ? { publishedTime: input.publishedTime ?? undefined, modifiedTime: input.modifiedTime ?? undefined }
        : {}),
    },
    twitter: { card: 'summary_large_image', title: fullTitle, description, images: [imageUrl] },
  };
}

/** Private / transactional routes: never indexed. */
export function noindexMetadata(title: string): Metadata {
  return { title, robots: { index: false, follow: false } };
}
