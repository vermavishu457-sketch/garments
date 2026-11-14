import { Newspaper } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { PostCard } from '@/components/blocks/blog-list/PostCard';
import { Breadcrumbs } from '@/components/seo/Breadcrumbs';
import { JsonLd } from '@/components/seo/JsonLd';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/misc';
import { getBlogPosts } from '@/lib/data/content';
import { getSiteSettings } from '@/lib/data/settings';
import { Link } from '@/lib/i18n/navigation';
import type { Locale } from '@/lib/i18n/routing';
import { itemListJsonLd } from '@/lib/seo/jsonld';
import { buildMetadata } from '@/lib/seo/metadata';

/**
 * BLOG INDEX — statically rendered per locale. Posts come from the cached, tag-revalidated
 * `getBlogPosts`, so a newly published article appears within seconds; `revalidate` is
 * only the safety net (scheduled posts whose publish time has just passed).
 */
export const revalidate = 900;

type Props = { params: Promise<{ locale: string }> };

async function loadPosts(locale: Locale) {
  const [posts, english, hindi] = await Promise.all([
    getBlogPosts(locale),
    getBlogPosts('en'),
    getBlogPosts('hi'),
  ]);
  // getBlogPosts('hi') hands back the English posts until Hindi ones exist: then /hi/blog is
  // a copy of /blog and must not be advertised (hreflang) or indexed as a separate page.
  const hindiIsCopy = hindi.length > 0 && hindi[0]!.id === english[0]?.id;
  return { posts, hindiIsCopy };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale = rawLocale as Locale;
  const [settings, t, { posts, hindiIsCopy }] = await Promise.all([
    getSiteSettings(),
    getTranslations({ locale, namespace: 'forms.blog' }),
    loadPosts(locale),
  ]);
  return buildMetadata({
    settings,
    locale,
    path: '/blog',
    title: t('title'),
    description: t('seoDescription', { brand: settings.brand.name, city: settings.brand.city }),
    hasHindi: !hindiIsCopy,
    canonical: locale === 'hi' && hindiIsCopy ? '/blog' : null,
    // an index with nothing to list is thin content – keep it out of search until posts exist
    noindex: posts.length === 0,
  });
}

export default async function BlogIndexPage({ params }: Props) {
  const { locale: rawLocale } = await params;
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  const [settings, t, tc, { posts }] = await Promise.all([
    getSiteSettings(),
    getTranslations('forms.blog'),
    getTranslations('common'),
    loadPosts(locale),
  ]);

  return (
    <div className="container py-section-sm">
      <Breadcrumbs
        locale={locale}
        items={[
          { name: tc('home'), path: '/' },
          { name: t('title'), path: '/blog' },
        ]}
      />
      <header className="mb-12 mt-8 max-w-3xl lg:mb-16">
        <p className="eyebrow mb-4">{t('eyebrow')}</p>
        <h1 className="text-display-xl">{t('title')}</h1>
        <p className="mt-5 max-w-2xl text-lg leading-relaxed text-muted-foreground">
          {t('intro', { brand: settings.brand.name })}
        </p>
      </header>

      {posts.length === 0 ? (
        <EmptyState
          icon={<Newspaper strokeWidth={1.5} aria-hidden="true" />}
          title={t('emptyTitle')}
          description={t('emptyText')}
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Button asChild>
                <Link href="/products">{t('browseCatalog')}</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/contact">{t('contactUs')}</Link>
              </Button>
            </div>
          }
        />
      ) : (
        <>
          <ul className="grid gap-x-6 gap-y-14 sm:grid-cols-2 lg:grid-cols-3">
            {posts.map((post, i) => (
              <li key={post.id}>
                <PostCard
                  post={post}
                  locale={locale}
                  readLabel={t('read')}
                  headingLevel="h2"
                  priority={i === 0}
                />
              </li>
            ))}
          </ul>
          <JsonLd
            data={itemListJsonLd(
              posts.map((post) => ({ name: post.title, path: `/blog/${post.slug}` })),
              locale,
            )}
          />
        </>
      )}
    </div>
  );
}
