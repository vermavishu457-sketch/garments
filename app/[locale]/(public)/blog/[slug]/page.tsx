import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { PostCard } from '@/components/blocks/blog-list/PostCard';
import { SiteImage } from '@/components/blocks/shared/SiteImage';
import { Breadcrumbs } from '@/components/seo/Breadcrumbs';
import { JsonLd } from '@/components/seo/JsonLd';
import { Button } from '@/components/ui/button';
import { getBlogPost, getBlogPosts } from '@/lib/data/content';
import { getSiteSettings } from '@/lib/data/settings';
import { Link } from '@/lib/i18n/navigation';
import { locales, type Locale } from '@/lib/i18n/routing';
import { sanitizeRichText } from '@/lib/sanitize';
import { articleJsonLd } from '@/lib/seo/jsonld';
import { buildMetadata } from '@/lib/seo/metadata';
import { formatDate, stripHtml, truncate } from '@/lib/utils';

/**
 * BLOG ARTICLE — statically generated for every published post (both locales) and
 * revalidated by the `blog` cache tag when the admin publishes or edits. Slugs created
 * later are rendered on first request (dynamicParams) and then cached like the rest.
 */
export const revalidate = 900;
export const dynamicParams = true;

type Props = { params: Promise<{ locale: string; slug: string }> };

export async function generateStaticParams() {
  const lists = await Promise.all(
    locales.map(async (locale) => (await getBlogPosts(locale)).map((post) => ({ locale, slug: post.slug }))),
  );
  return lists.flat();
}

async function resolve(slug: string, locale: Locale) {
  const [post, other] = await Promise.all([
    getBlogPost(slug, locale),
    getBlogPost(slug, locale === 'hi' ? 'en' : 'hi'),
  ]);
  if (!post) return null;
  return {
    post,
    /** a real version exists in both languages → safe to emit hreflang */
    translated: Boolean(other) && other!.id !== post.id,
    /** the Hindi URL is showing the English article because no Hindi version exists */
    isFallback: locale === 'hi' && other?.id === post.id,
  };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale: rawLocale, slug } = await params;
  const locale = rawLocale as Locale;
  const [settings, found] = await Promise.all([getSiteSettings(), resolve(slug, locale)]);
  if (!found) return {};
  const { post, translated, isFallback } = found;
  return buildMetadata({
    settings,
    locale,
    path: `/blog/${post.slug}`,
    title: post.seoTitle || post.title,
    description: post.seoDescription || post.excerpt || truncate(stripHtml(post.body), 160),
    image: post.coverImage,
    type: 'article',
    publishedTime: post.publishedAt,
    modifiedTime: post.updatedAt,
    absoluteTitle: Boolean(post.seoTitle),
    hasHindi: translated,
    canonical: isFallback ? `/blog/${post.slug}` : null,
  });
}

export default async function BlogArticlePage({ params }: Props) {
  const { locale: rawLocale, slug } = await params;
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  const found = await resolve(slug, locale);
  if (!found) notFound();
  const { post, isFallback } = found;

  const [settings, t, tc, latest] = await Promise.all([
    getSiteSettings(),
    getTranslations('forms.blog'),
    getTranslations('common'),
    getBlogPosts(locale, 4),
  ]);
  const more = latest.filter((item) => item.id !== post.id).slice(0, 3);
  const html = sanitizeRichText(post.body);
  const published = post.publishedAt ? formatDate(post.publishedAt, locale, 'long') : '';
  const updated = formatDate(post.updatedAt, locale, 'long');
  const author = post.authorName || settings.brand.name;

  return (
    <>
      {/* lang="en" when a Hindi URL has to show the English article (correct pronunciation for screen readers) */}
      <article className="container py-section-sm" lang={isFallback ? 'en-IN' : undefined}>
        <Breadcrumbs
          locale={locale}
          items={[
            { name: tc('home'), path: '/' },
            { name: t('title'), path: '/blog' },
            { name: post.title, path: `/blog/${post.slug}` },
          ]}
        />
        <header className="mx-auto mt-8 max-w-3xl">
          {post.tags.length > 0 ? <p className="eyebrow mb-4">{post.tags[0]}</p> : null}
          <h1 className="text-display-lg">{post.title}</h1>
          {post.excerpt ? (
            <p className="mt-5 text-lg leading-relaxed text-muted-foreground lg:text-xl">{post.excerpt}</p>
          ) : null}
          <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-1 border-y border-border py-4 text-sm text-muted-foreground">
            <p>
              <span className="font-semibold text-foreground">{t('by', { name: author })}</span>
              {post.authorTitle ? `, ${post.authorTitle}` : null}
            </p>
            {post.publishedAt ? (
              <p>
                <time dateTime={post.publishedAt}>{t('published', { date: published })}</time>
              </p>
            ) : null}
            {/* shown whenever it differs from the publish date: a freshness signal for readers and AI search */}
            {updated && updated !== published ? (
              <p>
                <time dateTime={post.updatedAt}>{t('updated', { date: updated })}</time>
              </p>
            ) : null}
          </div>
        </header>

        {post.coverImage ? (
          <div className="relative mx-auto mt-10 aspect-[16/9] max-w-5xl overflow-hidden rounded-xl bg-paper-300">
            <SiteImage
              image={{ url: post.coverImage, alt: post.coverAlt ?? '' }}
              sizes="(min-width: 1100px) 1024px, 92vw"
              priority
              quality={85}
            />
          </div>
        ) : null}

        {html ? (
          <div className="prose-site mx-auto mt-10 max-w-3xl" dangerouslySetInnerHTML={{ __html: html }} />
        ) : null}

        <footer className="mx-auto mt-12 flex max-w-3xl flex-wrap items-center justify-between gap-4 border-t border-border pt-6">
          {post.tags.length > 0 ? (
            <ul className="flex flex-wrap gap-2">
              {post.tags.map((tag) => (
                <li key={tag} className="rounded-full border border-border px-3 py-1 text-xs font-medium">
                  {tag}
                </li>
              ))}
            </ul>
          ) : (
            <span />
          )}
          <Link
            href="/blog"
            className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold underline decoration-foreground/30 underline-offset-[6px] transition-colors hover:decoration-brand"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            {t('back')}
          </Link>
        </footer>
      </article>

      {more.length > 0 ? (
        <section className="bg-paper-200 py-section-sm" aria-labelledby="more-articles">
          <div className="container">
            <h2 id="more-articles" className="mb-10 text-display-md">
              {t('more')}
            </h2>
            <ul className="grid gap-x-6 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
              {more.map((item) => (
                <li key={item.id}>
                  <PostCard post={item} locale={locale} readLabel={t('read')} />
                </li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}

      <section className="section-ink py-section-sm">
        <div className="container flex flex-wrap items-end justify-between gap-8">
          <div className="max-w-2xl">
            <h2 className="text-display-md">{t('ctaTitle')}</h2>
            <p className="mt-3 text-lg leading-relaxed text-muted-foreground">{t('ctaText')}</p>
          </div>
          <Button asChild variant="brand" size="lg">
            <Link href="/bulk-order#quote">
              {t('ctaButton')}
              <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </section>

      <JsonLd
        data={articleJsonLd({
          title: post.title,
          description: post.seoDescription || post.excerpt,
          path: `/blog/${post.slug}`,
          image: post.coverImage,
          publishedAt: post.publishedAt,
          updatedAt: post.updatedAt,
          authorName: post.authorName,
          authorTitle: post.authorTitle,
          locale,
        })}
      />
    </>
  );
}
