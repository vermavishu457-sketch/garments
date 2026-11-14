import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { CmsPage, cmsPageMetadata } from '@/components/cms/CmsPage';
import { getPublishedPage } from '@/lib/data/pages';
import type { Locale } from '@/lib/i18n/routing';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const page = await getPublishedPage('home', locale as Locale);
  return page ? cmsPageMetadata(page, locale as Locale) : {};
}

export default async function HomePage({ params }: Props) {
  const { locale: rawLocale } = await params;
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  const [page, t] = await Promise.all([getPublishedPage('home', locale), getTranslations('common')]);
  if (!page) notFound();
  return <CmsPage page={page} locale={locale} homeLabel={t('home')} />;
}
