import { ArrowRight, ChevronDown, ChevronLeft, ChevronRight, SlidersHorizontal, X } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Reveal } from '@/components/motion';
import { Breadcrumbs } from '@/components/seo/Breadcrumbs';
import { JsonLd } from '@/components/seo/JsonLd';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/misc';
import {
  getCatalogFacets,
  getCategories,
  getCategory,
  getFaqs,
  listProducts,
  type CategoryView,
  type ProductCardView,
} from '@/lib/data/catalog';
import { brandLocation, getSiteSettings } from '@/lib/data/settings';
import type { SiteSettings } from '@/lib/data/settings-schema';
import { Link } from '@/lib/i18n/navigation';
import { localePath, type Locale } from '@/lib/i18n/routing';
import { itemListJsonLd } from '@/lib/seo/jsonld';
import { buildMetadata, fillBrand } from '@/lib/seo/metadata';
import { cn, formatDate, formatINR } from '@/lib/utils';
import { FaqList } from './FaqList';
import { FilterForm } from './FilterForm';
import {
  activeFacetCount,
  catalogHref,
  CLEAN_QUERY,
  filterChips,
  SORTS,
  toProductFilters,
  type CatalogQuery,
} from './filters';
import { ProductCard } from './ProductCard';
import { SearchBox } from './SearchBox';

function listingPath(category: CategoryView | null): string {
  return category ? `/products/${category.slug}` : '/products';
}

const range = (min: number, max: number) => (min === max ? String(min) : `${min}–${max}`);

/** Facts the answer-first summary and the spec table are generated from (all real catalog data). */
async function loadFacts(category: CategoryView | null, locale: Locale) {
  const [all, facets, categories] = await Promise.all([
    listProducts({ category: category?.slug, pageSize: 60 }, locale),
    getCatalogFacets(category?.slug),
    getCategories(locale),
  ]);
  const bulkMoqs = all.items.filter((p) => p.b2bEnabled).map((p) => p.moq);
  const leads = category?.leadTimeDays
    ? [category.leadTimeDays]
    : category
      ? all.items.map((p) => p.leadTimeDays)
      : categories.map((c) => c.leadTimeDays).filter((d): d is number => typeof d === 'number');
  const fabrics = [
    ...new Set(all.items.map((p) => p.fabric?.split(',')[0]?.trim()).filter((f): f is string => Boolean(f))),
  ].slice(0, 4);
  return {
    products: all.items,
    total: all.total,
    categories,
    facets,
    moq: category?.moq ?? (bulkMoqs.length > 0 ? Math.min(...bulkMoqs) : null),
    lead: leads.length > 0 ? range(Math.min(...leads), Math.max(...leads)) : null,
    fabrics,
  };
}

type Facts = Awaited<ReturnType<typeof loadFacts>>;

/**
 * Answer-first summary: 2–3 factual sentences an AI assistant or a buyer can
 * quote. The admin's own text (categories.summary_*) wins; otherwise it is
 * generated from the catalog, never from invented numbers.
 */
async function summaryText(
  category: CategoryView | null,
  facts: Facts,
  settings: SiteSettings,
  locale: Locale,
): Promise<string> {
  if (category?.summary) return fillBrand(category.summary, settings);
  const t = await getTranslations({ locale, namespace: 'catalog' });
  const location = brandLocation(settings);
  const gsm = facts.facets.gsm;
  return [
    category
      ? t('summary.category', { category: category.name, location })
      : t('summary.index', {
          brand: settings.brand.name,
          location,
          count: facts.total,
          categories: facts.categories
            .slice(0, 6)
            .map((c) => c.name)
            .join(', '),
        }),
    facts.moq ? t('summary.moq', { count: facts.moq }) : null,
    category && facts.fabrics.length > 0 ? t('summary.fabrics', { fabrics: facts.fabrics.join(', ') }) : null,
    category && gsm ? t('summary.gsm', { gsm: range(gsm.min, gsm.max) }) : null,
    facts.lead ? t('summary.lead', { days: facts.lead }) : null,
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * Metadata for /products and /products/[category].
 *  · filtered / sorted URLs canonicalise to the clean listing; page 2+ of the
 *    unfiltered listing is self-canonical
 *  · search results and multi-facet combinations are `noindex, follow`
 */
export async function catalogMetadata({
  locale,
  category,
  query,
}: {
  locale: Locale;
  category: CategoryView | null;
  query: CatalogQuery;
}): Promise<Metadata> {
  const [settings, t, facts, list] = await Promise.all([
    getSiteSettings(),
    getTranslations({ locale, namespace: 'catalog' }),
    loadFacts(category, locale),
    listProducts(toProductFilters(query, category?.slug), locale),
  ]);
  const path = listingPath(category);
  const facetCount = activeFacetCount(query);
  const filtered = facetCount > 0 || query.q !== '' || query.sort !== 'featured';
  const hindi = category ? await getCategory(category.slug, 'hi') : null;
  // A category without a Hindi name is the English page under /hi → no hreflang pair, canonical to English.
  const hasHindi = !category || (hindi !== null && hindi.name !== hindi.name_en);

  let title = category
    ? category.seoTitle || t('meta.categoryTitle', { category: category.name, city: settings.brand.city })
    : t('meta.indexTitle', { city: settings.brand.city });
  if (query.q) title = t('meta.searchTitle', { q: query.q });
  if (list.page > 1) title = `${title} – ${t('meta.page', { page: list.page })}`;

  const canonicalBase = localePath(hasHindi ? locale : 'en', path);
  const metadata = buildMetadata({
    settings,
    locale,
    path,
    title,
    description: category?.seoDescription || (await summaryText(category, facts, settings, locale)),
    image: category?.image && !category.image.endsWith('.svg') ? category.image : null,
    canonical: !filtered && list.page > 1 ? `${canonicalBase}?page=${list.page}` : canonicalBase,
    hasHindi,
    absoluteTitle: Boolean(category?.seoTitle) && !query.q && list.page === 1,
    modifiedTime: category?.updatedAt,
  });
  if (facetCount >= 2 || query.q !== '' || list.total === 0) {
    metadata.robots = { index: false, follow: true };
  }
  return metadata;
}

function SpecTable({
  products,
  labels,
}: {
  products: ProductCardView[];
  labels: {
    style: string;
    fabric: string;
    gsm: string;
    moq: string;
    lead: string;
    price: string;
    onQuote: string;
    pcs: (n: number) => string;
    days: (n: number) => string;
  };
}) {
  const th = 'py-3 pr-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground';
  const td = 'py-3.5 pr-4 tabular-nums text-muted-foreground';
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-foreground/30">
            {[labels.style, labels.fabric, labels.gsm, labels.moq, labels.lead, labels.price].map((h) => (
              <th key={h} scope="col" className={th}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {products.map((p) => (
            <tr key={p.id} className="border-b border-border">
              <th scope="row" className="py-3.5 pr-4 font-semibold">
                <Link
                  href={p.href}
                  className="underline decoration-transparent underline-offset-4 transition-colors hover:decoration-brand"
                >
                  {p.name}
                </Link>
              </th>
              <td className={td}>{p.fabric ?? '—'}</td>
              <td className={td}>{p.gsm ?? '—'}</td>
              <td className={td}>{p.b2bEnabled ? labels.pcs(p.moq) : '—'}</td>
              <td className={td}>{labels.days(p.leadTimeDays)}</td>
              <td className={td}>
                {p.retailEnabled && p.minPrice !== null ? formatINR(p.minPrice) : labels.onQuote}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Shared view for /products and /products/[category]. Fully server-rendered. */
export async function CatalogView({
  locale,
  category,
  query,
}: {
  locale: Locale;
  category: CategoryView | null;
  query: CatalogQuery;
}) {
  const path = listingPath(category);
  const [t, tc, settings, facts, list] = await Promise.all([
    getTranslations('catalog'),
    getTranslations('common'),
    getSiteSettings(),
    loadFacts(category, locale),
    listProducts(toProductFilters(query, category?.slug), locale),
  ]);
  const categoryFaqs = category ? await getFaqs('category', locale, category.id) : [];
  const faqs = categoryFaqs.length > 0 ? categoryFaqs : await getFaqs('global', locale);
  const summary = await summaryText(category, facts, settings, locale);

  const facetCount = activeFacetCount(query);
  const hasFilters = facetCount > 0 || query.q !== '';
  const chips = filterChips(path, query, {
    gender: (value) => t(`gender.${value}`),
    gsm: (min, max) => `${min ?? 0}–${max ?? '∞'} GSM`,
    price: (min, max) => `${formatINR(min ?? 0)} – ${max !== undefined ? formatINR(max) : '∞'}`,
    moq: (max) => t('filters.moqChip', { count: max }),
    customizable: t('filters.customizable'),
    channel: (value) => t(value === 'retail' ? 'filters.channelRetail' : 'filters.channelB2b'),
    search: (q) => `“${q}”`,
  });
  const formProps = {
    action: localePath(locale, path),
    clearHref: localePath(locale, path),
    query,
    facets: facts.facets,
  };
  const crumbs = [
    { name: tc('home'), path: '/' },
    { name: t('list.title'), path: '/products' },
    ...(category ? [{ name: category.name, path }] : []),
  ];
  const pill = (current: boolean) =>
    cn(
      'inline-flex min-h-11 items-center whitespace-nowrap rounded-full border px-4 text-sm font-medium transition-colors lg:min-h-10',
      current
        ? 'border-ink bg-ink text-paper'
        : 'border-foreground/20 hover:border-foreground hover:bg-foreground/5',
    );
  const pageHref = (page: number) => catalogHref(path, query, { page });
  const updatedAt = category
    ? category.updatedAt
    : facts.categories
        .map((c) => c.updatedAt)
        .sort()
        .at(-1);

  return (
    <div className="container pb-section-sm pt-5 lg:pt-8">
      <Breadcrumbs items={crumbs} locale={locale} />

      <header className="mt-6 grid gap-6 lg:mt-10 lg:grid-cols-[1.3fr_1fr] lg:items-end lg:gap-16">
        <div>
          <p className="eyebrow">{category ? t('list.title') : t('list.eyebrow')}</p>
          <h1 className="mt-4 text-display-lg">
            {query.q ? t('list.searchHeading', { q: query.q }) : category ? category.name : t('list.heading')}
          </h1>
          {/* Answer-first summary: plain text, first thing after the h1 */}
          <p className="mt-5 max-w-2xl text-base leading-relaxed text-muted-foreground lg:text-lg">
            {summary}
          </p>
        </div>
        <SearchBox
          action={localePath(locale, '/products')}
          locale={locale}
          defaultValue={query.q}
          autoFocus={query.focusSearch}
          labels={{
            label: t('search.label'),
            placeholder: tc('searchPlaceholder'),
            submit: tc('search'),
            noResults: t('search.noResults'),
            viewAll: t.raw('search.viewAll') as string, // template; the client fills {q} as the visitor types
            suggestions: t('search.suggestions'),
          }}
        />
      </header>

      <nav aria-label={t('list.categories')} className="mt-8">
        <ul className="snap-rail !gap-2 !pb-1">
          <li>
            <Link href="/products" className={pill(!category)} aria-current={!category ? 'page' : undefined}>
              {t('list.all')}
            </Link>
          </li>
          {facts.categories.map((c) => (
            <li key={c.id}>
              <Link
                href={`/products/${c.slug}`}
                className={pill(c.slug === category?.slug)}
                aria-current={c.slug === category?.slug ? 'page' : undefined}
              >
                {c.name}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <div className="mt-8 grid gap-8 lg:grid-cols-[16.5rem_1fr] lg:gap-12">
        {/* Desktop: filter sidebar. Mobile: the same form inside a native <details> below. */}
        <aside aria-label={t('filters.title')} className="hidden lg:block">
          <div className="sticky top-[calc(var(--header-h)+1rem)] max-h-[calc(100vh-var(--header-h)-2rem)] overflow-y-auto pr-2">
            <h2 className="pb-4 font-sans text-sm font-semibold tracking-normal">{t('filters.title')}</h2>
            <FilterForm idPrefix="d" {...formProps} />
          </div>
        </aside>

        <div className="min-w-0">
          <div className="flex items-center justify-between gap-4">
            <p className="text-sm text-muted-foreground" role="status">
              {t('list.count', { count: list.total })}
            </p>
            <details className="group relative">
              <summary className="inline-flex h-11 cursor-pointer list-none items-center gap-2 rounded-md border border-foreground/25 px-3.5 text-sm font-semibold transition-colors hover:border-foreground [&::-webkit-details-marker]:hidden">
                <span className="text-muted-foreground">{t('sort.label')}:</span> {t(`sort.${query.sort}`)}
                <ChevronDown
                  className="size-4 transition-transform duration-200 group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <ul className="absolute right-0 z-20 mt-1.5 w-60 rounded-lg border border-border bg-popover py-1 shadow-lift">
                {SORTS.map((sort) => (
                  <li key={sort}>
                    <Link
                      href={catalogHref(path, query, { sort, page: 1 })}
                      rel="nofollow"
                      aria-current={sort === query.sort ? 'true' : undefined}
                      className="flex min-h-11 items-center px-3.5 text-sm transition-colors hover:bg-foreground/5 aria-[current=true]:font-semibold"
                    >
                      {t(`sort.${sort}`)}
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          </div>

          <details className="group mt-3 lg:hidden">
            <summary className="inline-flex h-11 cursor-pointer list-none items-center gap-2 rounded-md border border-foreground/25 px-3.5 text-sm font-semibold [&::-webkit-details-marker]:hidden">
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              {t('filters.title')}
              {facetCount > 0 ? (
                <span className="grid size-5 place-items-center rounded-full bg-brand text-[0.6875rem] font-bold text-brand-foreground">
                  {facetCount}
                </span>
              ) : null}
            </summary>
            <div className="mt-3 rounded-lg border border-border bg-card px-4 [&_form>div:last-child]:bg-card">
              <FilterForm idPrefix="m" {...formProps} />
            </div>
          </details>

          {chips.length > 0 ? (
            <ul className="mt-4 flex flex-wrap items-center gap-2" aria-label={t('filters.active')}>
              {chips.map((chip) => (
                <li key={chip.key}>
                  <Link
                    href={chip.href}
                    rel="nofollow"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-secondary pl-3 pr-2 text-xs font-semibold transition-colors hover:bg-paper-300"
                    aria-label={t('filters.remove', { label: chip.label })}
                  >
                    {chip.label}
                    <X className="size-3.5" aria-hidden="true" />
                  </Link>
                </li>
              ))}
              <li>
                <Link
                  href={path}
                  className="inline-flex min-h-9 items-center px-2 text-xs font-semibold text-brand-strong underline-offset-4 hover:underline"
                >
                  {t('filters.clear')}
                </Link>
              </li>
            </ul>
          ) : null}

          {list.items.length > 0 ? (
            <ul className="mt-6 grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 lg:gap-x-6 2xl:grid-cols-4">
              {list.items.map((product, i) => (
                <li key={product.id}>
                  {/* first row = LCP candidates on phones (2 columns) */}
                  <ProductCard product={product} priority={i < 2} headingLevel="h2" />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              className="mt-6"
              title={t('list.emptyTitle')}
              description={hasFilters ? t('list.emptyFiltered') : t('list.emptyCatalog')}
              action={
                hasFilters ? (
                  <Button asChild variant="outline">
                    <Link href={catalogHref(path, CLEAN_QUERY)}>{t('filters.clear')}</Link>
                  </Button>
                ) : (
                  <Button asChild variant="brand">
                    <Link href="/bulk-order#quote">{tc('getBulkQuote')}</Link>
                  </Button>
                )
              }
            />
          )}

          {list.pageCount > 1 ? (
            <nav
              aria-label={t('pagination.label')}
              className="mt-12 flex items-center justify-center gap-1.5"
            >
              {list.page > 1 ? (
                <Button asChild variant="outline" size="icon">
                  <Link href={pageHref(list.page - 1)} rel="prev" aria-label={t('pagination.previous')}>
                    <ChevronLeft aria-hidden="true" />
                  </Link>
                </Button>
              ) : null}
              {Array.from({ length: list.pageCount }, (_, i) => i + 1)
                .filter((p) => p === 1 || p === list.pageCount || Math.abs(p - list.page) <= 1)
                .map((p, i, shown) => (
                  <span key={p} className="flex items-center gap-1.5">
                    {i > 0 && p - (shown[i - 1] ?? 0) > 1 ? (
                      <span className="px-1 text-muted-foreground" aria-hidden="true">
                        …
                      </span>
                    ) : null}
                    <Link
                      href={pageHref(p)}
                      aria-current={p === list.page ? 'page' : undefined}
                      aria-label={t('meta.page', { page: p })}
                      className="grid size-11 place-items-center rounded-md text-sm font-semibold tabular-nums transition-colors hover:bg-foreground/5 aria-[current=page]:bg-ink aria-[current=page]:text-paper"
                    >
                      {p}
                    </Link>
                  </span>
                ))}
              {list.page < list.pageCount ? (
                <Button asChild variant="outline" size="icon">
                  <Link href={pageHref(list.page + 1)} rel="next" aria-label={t('pagination.next')}>
                    <ChevronRight aria-hidden="true" />
                  </Link>
                </Button>
              ) : null}
            </nav>
          ) : null}
        </div>
      </div>

      {/* Spec / MOQ table: entity facts in a form crawlers and AI assistants can quote */}
      {(category ? facts.products.length > 0 : facts.categories.some((c) => c.moq)) ? (
        <Reveal as="section" className="mt-section-sm border-t border-border pt-section-sm">
          <div className="grid gap-8 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20">
            <div>
              <h2 className="text-display-md">
                {category ? t('specs.categoryTitle', { category: category.name }) : t('specs.indexTitle')}
              </h2>
              <p className="mt-4 text-muted-foreground">{t('specs.note')}</p>
              <Link
                href={category ? `/bulk-order?category=${category.slug}#quote` : '/bulk-order#quote'}
                className="group mt-6 inline-flex items-center gap-1.5 text-sm font-semibold underline decoration-foreground/30 underline-offset-[6px] transition-colors hover:decoration-brand"
              >
                {tc('getBulkQuote')}
                <ArrowRight
                  className="size-4 transition-transform duration-200 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </Link>
            </div>
            <div>
              {category ? (
                <SpecTable
                  products={facts.products}
                  labels={{
                    style: t('specs.style'),
                    fabric: t('specs.fabric'),
                    gsm: t('specs.gsm'),
                    moq: t('table.moq'),
                    lead: t('table.leadTime'),
                    price: t('specs.retailPrice'),
                    onQuote: t('specs.onQuote'),
                    pcs: (n) => t('table.pieces', { count: n }),
                    days: (n) => t('table.days', { count: n }),
                  }}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[24rem] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-foreground/30">
                        {[t('table.category'), t('table.moq'), t('table.leadTime')].map((h) => (
                          <th
                            key={h}
                            scope="col"
                            className="py-3 pr-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {facts.categories
                        .filter((c) => c.moq)
                        .map((c) => (
                          <tr key={c.id} className="border-b border-border">
                            <th scope="row" className="py-3.5 pr-4 font-semibold">
                              <Link
                                href={`/products/${c.slug}`}
                                className="underline decoration-transparent underline-offset-4 transition-colors hover:decoration-brand"
                              >
                                {c.name}
                              </Link>
                            </th>
                            <td className="py-3.5 pr-4 tabular-nums text-muted-foreground">
                              {t('table.pieces', { count: c.moq ?? 0 })}
                            </td>
                            <td className="py-3.5 pr-4 tabular-nums text-muted-foreground">
                              {c.leadTimeDays ? t('table.days', { count: c.leadTimeDays }) : '—'}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
              {updatedAt ? (
                <p className="mt-4 text-xs text-muted-foreground">
                  {t('updated', { date: formatDate(updatedAt, locale, 'long') })}
                </p>
              ) : null}
            </div>
          </div>
        </Reveal>
      ) : null}

      {category?.description ? (
        <Reveal as="section" className="mt-section-sm border-t border-border pt-section-sm">
          <p className="max-w-3xl whitespace-pre-line text-[1.0625rem] leading-relaxed text-ink-700">
            {category.description}
          </p>
        </Reveal>
      ) : null}

      {faqs.length > 0 ? (
        <Reveal className="mt-section-sm border-t border-border pt-section-sm">
          <FaqList
            title={category ? t('faq.categoryTitle', { category: category.name }) : t('faq.title')}
            items={faqs}
          />
        </Reveal>
      ) : null}

      <JsonLd
        data={
          list.items.length > 0
            ? itemListJsonLd(
                list.items.map((p) => ({ name: p.name, path: p.href })),
                locale,
              )
            : null
        }
      />
    </div>
  );
}
