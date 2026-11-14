import { PageBlocks } from '@/components/blocks/BlockRenderer';
import { JsonLd } from '@/components/seo/JsonLd';
import type { PageView } from '@/lib/data/pages';
import { slugToPath } from '@/lib/data/pages';
import { getSiteSettings } from '@/lib/data/settings';
import type { Locale } from '@/lib/i18n/routing';
import { breadcrumbJsonLd, organizationJsonLd, websiteJsonLd } from '@/lib/seo/jsonld';
import { buildMetadata } from '@/lib/seo/metadata';

/** Renders a block-based CMS page with its structured data. */
export async function CmsPage({
  page,
  locale,
  homeLabel,
}: {
  page: PageView;
  locale: Locale;
  homeLabel: string;
}) {
  const settings = await getSiteSettings();
  const isHome = page.slug === 'home';
  return (
    <>
      <PageBlocks blocks={page.blocks} locale={locale} updatedAt={page.updatedAt} />
      {isHome ? <JsonLd data={[organizationJsonLd(settings), websiteJsonLd(settings)]} /> : null}
      {!isHome && page.schemaToggles.breadcrumb ? (
        <JsonLd
          data={breadcrumbJsonLd(
            [
              { name: homeLabel, path: '/' },
              { name: page.title, path: slugToPath(page.slug) },
            ],
            locale,
          )}
        />
      ) : null}
    </>
  );
}

export async function cmsPageMetadata(page: PageView, locale: Locale) {
  const settings = await getSiteSettings();
  return buildMetadata({
    settings,
    locale,
    path: slugToPath(page.slug),
    title: page.seoTitle || page.title,
    description: page.seoDescription,
    image: page.ogImage,
    canonical: page.isFallbackLocale ? slugToPath(page.slug) : page.canonical,
    noindex: page.noindex,
    hasHindi: !page.isFallbackLocale,
    absoluteTitle: page.slug === 'home' || Boolean(page.seoTitle),
    modifiedTime: page.updatedAt,
  });
}
