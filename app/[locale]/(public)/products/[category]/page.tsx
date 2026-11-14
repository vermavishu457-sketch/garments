import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { CatalogView, catalogMetadata } from '@/components/catalog/CatalogView';
import { parseCatalogQuery, type RawSearchParams } from '@/components/catalog/filters';
import { getCategory, getCategoryRows } from '@/lib/data/catalog';
import { localePath, locales, type Locale } from '@/lib/i18n/routing';

/**
 * /products/[category] — answer-first summary, filterable grid, spec / MOQ
 * table and category FAQs. `all` is the pseudo-category used in product URLs of
 * uncategorised products; as a listing it is the same as /products.
 */
type Props = {
  params: Promise<{ locale: string; category: string }>;
  searchParams: Promise<RawSearchParams>;
};

export const dynamicParams = true;

export async function generateStaticParams() {
  const categories = await getCategoryRows();
  return locales.flatMap((locale) => categories.map((c) => ({ locale, category: c.slug })));
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ locale, category: slug }, sp] = await Promise.all([params, searchParams]);
  const category = await getCategory(slug, locale as Locale);
  if (!category) return {};
  return catalogMetadata({ locale: locale as Locale, category, query: parseCatalogQuery(sp) });
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const [{ locale: rawLocale, category: slug }, sp] = await Promise.all([params, searchParams]);
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  if (slug === 'all') permanentRedirect(localePath(locale, '/products'));
  const category = await getCategory(slug, locale);
  if (!category) notFound();
  return <CatalogView locale={locale} category={category} query={parseCatalogQuery(sp)} />;
}
