import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { CatalogView, catalogMetadata } from '@/components/catalog/CatalogView';
import { parseCatalogQuery, type RawSearchParams } from '@/components/catalog/filters';
import type { Locale } from '@/lib/i18n/routing';

/**
 * /products — the whole catalog. Server-rendered on every request because the
 * filters live in the query string; the data behind it is cached (lib/data/catalog)
 * and revalidated by tag when the admin publishes.
 */
type Props = { params: Promise<{ locale: string }>; searchParams: Promise<RawSearchParams> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ locale }, sp] = await Promise.all([params, searchParams]);
  return catalogMetadata({ locale: locale as Locale, category: null, query: parseCatalogQuery(sp) });
}

export default async function ProductsPage({ params, searchParams }: Props) {
  const [{ locale: rawLocale }, sp] = await Promise.all([params, searchParams]);
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  return <CatalogView locale={locale} category={null} query={parseCatalogQuery(sp)} />;
}
