import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { CmsPage, cmsPageMetadata } from '@/components/cms/CmsPage';
import { getPublishedPage, listPublicPages } from '@/lib/data/pages';
import type { Locale } from '@/lib/i18n/routing';
import { listProgrammaticPaths, resolveProgrammaticPage } from '@/lib/seo/programmatic';

/**
 * Catch-all for:
 *   1. block-based CMS pages (About, Factory, Bulk order, How to order, policies,
 *      and landing pages created in the admin), and
 *   2. programmatic SEO pages generated from the catalog (lib/seo/programmatic).
 * Statically generated; new or updated pages appear through on-demand
 * revalidation when the admin publishes.
 */
type Props = { params: Promise<{ locale: string; slug: string[] }> };

export const dynamicParams = true;

export async function generateStaticParams() {
  const [pages, programmatic] = await Promise.all([listPublicPages(), listProgrammaticPaths()]);
  return [
    ...pages
      .filter((page) => page.slug !== 'home')
      .flatMap((page) => page.locales.map((locale) => ({ locale, slug: page.slug.split('/') }))),
    ...programmatic.map((page) => ({ locale: 'en', slug: page.path.replace(/^\//, '').split('/') })),
  ];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  const page = await getPublishedPage(slug.join('/'), locale as Locale);
  if (page) return cmsPageMetadata(page, locale as Locale);
  const programmatic = await resolveProgrammaticPage(slug, locale as Locale);
  return programmatic?.metadata ?? {};
}

export default async function CatchAllRoute({ params }: Props) {
  const { locale: rawLocale, slug } = await params;
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  const [page, t] = await Promise.all([getPublishedPage(slug.join('/'), locale), getTranslations('common')]);
  if (page) return <CmsPage page={page} locale={locale} homeLabel={t('home')} />;
  const programmatic = await resolveProgrammaticPage(slug, locale);
  if (programmatic) return programmatic.node;
  notFound();
}
