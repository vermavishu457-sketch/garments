import { Factory, ReceiptText, Truck } from 'lucide-react';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { SiteImage } from '@/components/blocks/shared/SiteImage';
import { FaqList } from '@/components/catalog/FaqList';
import { ProductCard } from '@/components/catalog/ProductCard';
import { BuyPanel } from '@/components/catalog/product/BuyPanel';
import { ProductGallery } from '@/components/catalog/product/ProductGallery';
import { RecentlyViewed } from '@/components/catalog/product/RecentlyViewed';
import { Reviews, Stars } from '@/components/catalog/product/Reviews';
import { SizeChartDialog } from '@/components/catalog/product/SizeChartDialog';
import { BUY_BAR_SLOT_ID } from '@/components/catalog/product/types';
import { Reveal } from '@/components/motion';
import { Breadcrumbs } from '@/components/seo/Breadcrumbs';
import { JsonLd } from '@/components/seo/JsonLd';
import { Badge } from '@/components/ui/badge';
import {
  getAllProductPaths,
  getFaqs,
  getProduct,
  getRelatedProducts,
  type ProductDetailView,
} from '@/lib/data/catalog';
import { brandLocation, getSiteSettings } from '@/lib/data/settings';
import type { SiteSettings } from '@/lib/data/settings-schema';
import { isSupabaseConfigured } from '@/lib/env';
import { pickMessages } from '@/lib/i18n/messages';
import { Link } from '@/lib/i18n/navigation';
import { localePath, locales, type Locale } from '@/lib/i18n/routing';
import { getProductReviews, toReviewSummary } from '@/lib/reviews/data';
import { sanitizeRichText } from '@/lib/sanitize';
import { productJsonLd } from '@/lib/seo/jsonld';
import { buildMetadata } from '@/lib/seo/metadata';
import { isAdminClientConfigured } from '@/lib/supabase/admin';
import { formatDate, formatINR } from '@/lib/utils';

/**
 * Product page — statically generated per locale and revalidated by tag when
 * the admin publishes (plus hourly as a safety net). Everything a crawler or an
 * AI assistant needs (summary, specs, prices, MOQ, FAQs, approved reviews) is in
 * the HTML; per-visitor bits (cart, wholesale access, review eligibility,
 * recently viewed) are small client islands that call server actions.
 */
type Props = { params: Promise<{ locale: string; category: string; slug: string }> };

export const revalidate = 3600;
export const dynamicParams = true;

export async function generateStaticParams() {
  const paths = await getAllProductPaths();
  return locales.flatMap((locale) => paths.map((p) => ({ locale, category: p.category, slug: p.slug })));
}

/** Answer-first summary: factual sentences built only from the product's own data. */
async function productSummary(product: ProductDetailView, settings: SiteSettings, locale: Locale) {
  const t = await getTranslations({ locale, namespace: 'catalog' });
  return [
    t('product.summaryIntro', {
      name: product.name,
      brand: settings.brand.name,
      location: brandLocation(settings),
    }),
    product.fabric
      ? product.gsm
        ? t('product.summaryFabricGsm', { fabric: product.fabric, gsm: product.gsm })
        : t('product.summaryFabric', { fabric: product.fabric })
      : null,
    product.b2bEnabled
      ? t('product.summaryMoq', { count: product.moq, days: product.leadTimeDays })
      : t('product.summaryLead', { days: product.leadTimeDays }),
    product.retailEnabled && product.minPrice !== null
      ? t('product.summaryRetail', { price: formatINR(product.minPrice) })
      : null,
    product.b2bEnabled && product.customizationAvailable ? t('product.summaryCustom') : null,
  ]
    .filter(Boolean)
    .join(' ');
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale: rawLocale, slug } = await params;
  const locale = rawLocale as Locale;
  const [product, hindi, settings, t] = await Promise.all([
    getProduct(slug, locale),
    getProduct(slug, 'hi'),
    getSiteSettings(),
    getTranslations({ locale, namespace: 'catalog' }),
  ]);
  if (!product) return {};
  // Without a Hindi name the /hi page is the English product under Hindi chrome → canonical to English.
  const hasHindi = hindi !== null && hindi.name !== hindi.nameEn;
  const image = product.ogImage ?? product.images.find((i) => !i.url.endsWith('.svg'))?.url ?? null;
  return buildMetadata({
    settings,
    locale,
    path: product.href,
    title:
      product.seoTitle ||
      t('meta.productTitle', { name: product.name, category: product.categoryName || t('list.title') }),
    description: product.seoDescription || (await productSummary(product, settings, locale)),
    image,
    canonical: hasHindi ? null : product.href,
    hasHindi,
    absoluteTitle: Boolean(product.seoTitle),
    modifiedTime: product.updatedAt,
  });
}

export default async function ProductPage({ params }: Props) {
  const { locale: rawLocale, category, slug } = await params;
  const locale = rawLocale as Locale;
  setRequestLocale(locale);

  const product = await getProduct(slug, locale);
  if (!product) notFound();
  // One URL per product: a wrong / outdated category segment redirects to the canonical one.
  if (product.categorySlug !== category) permanentRedirect(localePath(locale, product.href));

  const [t, tc, settings, related, reviews, productFaqs, categoryFaqs, messages] = await Promise.all([
    getTranslations('catalog'),
    getTranslations('common'),
    getSiteSettings(),
    getRelatedProducts(product.id, locale, 4),
    getProductReviews(product.id),
    getFaqs('product', locale, product.id),
    product.category ? getFaqs('category', locale, product.category.id) : Promise.resolve([]),
    getMessages(),
  ]);
  const scopedFaqs = [...productFaqs, ...categoryFaqs];
  const faqs = (scopedFaqs.length > 0 ? scopedFaqs : await getFaqs('global', locale)).slice(0, 8);
  const summary = await productSummary(product, settings, locale);
  const description = sanitizeRichText(product.description);
  const demo = !isSupabaseConfigured || !isAdminClientConfigured();

  const crumbs = [
    { name: tc('home'), path: '/' },
    { name: t('list.title'), path: '/products' },
    ...(product.category
      ? [{ name: product.category.name, path: `/products/${product.category.slug}` }]
      : []),
    { name: product.name, path: product.href },
  ];

  // Spec table: the admin's own rows first, then catalog facts that are not already listed.
  const listed = new Set(product.specs.map((s) => s.label.trim().toLowerCase()));
  const fact = (key: string, value: string | number | null | undefined) =>
    value === null ||
    value === undefined ||
    value === '' ||
    listed.has(key) ||
    listed.has(t(`specs.${key}`).toLowerCase())
      ? null
      : { label: t(`specs.${key}`), value: String(value) };
  const specs = [
    ...product.specs,
    fact('fabric', product.fabric),
    fact('gsm', product.gsm),
    fact('fit', product.fit),
    fact('gender', t(`gender.${product.gender}`)),
    fact('season', product.season),
    fact('colours', product.colors.join(', ')),
    fact('sizes', product.sizes.join(', ')),
    product.b2bEnabled ? fact('moq', t('table.pieces', { count: product.moq })) : null,
    fact('leadTime', t('table.days', { count: product.leadTimeDays })),
    fact('hsn', product.hsnCode),
    fact('gst', `${product.gstPercent}%`),
  ].filter((row): row is { label: string; value: string } => row !== null);

  const images = product.images.length > 0 ? product.images : [null];
  const stockNote = product.madeToOrder
    ? t('product.madeToOrderNote', { days: product.leadTimeDays })
    : product.inStock
      ? t('product.inStockNote', { days: settings.shipping.dispatch_days })
      : t('product.outOfStockNote');

  return (
    // The buy panel / review islands need the `catalog` strings (the root layout only ships common, forms, cart).
    <NextIntlClientProvider
      locale={locale}
      messages={pickMessages(messages, ['common', 'forms', 'cart', 'catalog'])}
    >
      <div>
        <div className="container pt-5 lg:pt-8">
          <Breadcrumbs items={crumbs} locale={locale} />

          <div className="mt-5 grid gap-8 lg:mt-8 lg:grid-cols-[1.08fr_0.92fr] lg:gap-14 xl:gap-20">
            <div className="min-w-0 lg:sticky lg:top-[calc(var(--header-h)+1.5rem)] lg:self-start">
              <ProductGallery
                label={t('gallery.label', { name: product.name })}
                thumbLabels={images.map((_, i) => t('gallery.show', { n: i + 1 }))}
                slides={images.map((image, i) => (
                  <SiteImage
                    key={i}
                    image={image}
                    sizes="(min-width: 1024px) 46vw, (min-width: 640px) 60vw, 86vw"
                    priority={i === 0}
                    quality={85}
                  />
                ))}
                thumbs={images.map((image, i) => (
                  <SiteImage key={i} image={image ? { ...image, alt: '' } : null} sizes="72px" quality={60} />
                ))}
              />
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                {product.isDemo ? <Badge variant="warning">{t('card.demo')}</Badge> : null}
                {product.madeToOrder ? <Badge variant="default">{t('card.madeToOrder')}</Badge> : null}
                {product.category ? (
                  <Link
                    href={`/products/${product.category.slug}`}
                    className="text-xs font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground"
                  >
                    {product.category.name}
                  </Link>
                ) : null}
              </div>
              <h1 className="mt-3 text-display-md">{product.name}</h1>
              {reviews.count > 0 ? (
                <a href="#reviews" className="mt-3 inline-flex min-h-8 items-center gap-2 text-sm">
                  <Stars rating={reviews.average} />
                  <span className="font-semibold tabular-nums">{reviews.average.toFixed(1)}</span>
                  <span className="text-muted-foreground underline underline-offset-4">
                    {t('reviews.basedOn', { count: reviews.count })}
                  </span>
                </a>
              ) : null}
              {/* Answer-first summary */}
              <p className="mt-4 max-w-xl leading-relaxed text-muted-foreground">{summary}</p>
              <p className="mt-3 text-sm font-medium">{stockNote}</p>

              <BuyPanel
                demo={demo}
                customization={{ charges: settings.customization, minQty: settings.customization.min_qty }}
                product={{
                  id: product.id,
                  slug: product.slug,
                  name: product.name,
                  href: product.href,
                  moq: product.moq,
                  leadTimeDays: product.leadTimeDays,
                  madeToOrder: product.madeToOrder,
                  retailEnabled: product.retailEnabled,
                  b2bEnabled: product.b2bEnabled,
                  customizationAvailable: product.customizationAvailable,
                  showStockCounts: product.showStockCounts,
                  gstPercent: product.gstPercent,
                  variants: product.variants,
                  tierInfo: product.tierInfo,
                }}
                sizeChart={
                  product.sizeChart ? (
                    <SizeChartDialog
                      label={t('sizeChart.open')}
                      title={`${t('sizeChart.title')} – ${product.sizeChart.name}`}
                      closeLabel={tc('close')}
                    >
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-left text-sm">
                          <thead>
                            <tr className="border-b border-foreground/30">
                              {product.sizeChart.columns.map((column) => (
                                <th
                                  key={column}
                                  scope="col"
                                  className="py-2.5 pr-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                                >
                                  {column}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {product.sizeChart.rows.map((row, r) => (
                              <tr key={r} className="border-b border-border">
                                {row.map((value, c) =>
                                  c === 0 ? (
                                    <th key={c} scope="row" className="py-2.5 pr-4 font-semibold">
                                      {value}
                                    </th>
                                  ) : (
                                    <td key={c} className="py-2.5 pr-4 tabular-nums text-muted-foreground">
                                      {value}
                                    </td>
                                  ),
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <p className="mt-3 text-xs text-muted-foreground">
                        {t(product.sizeChart.unit === 'cm' ? 'sizeChart.unitCm' : 'sizeChart.unitIn')}
                        {product.sizeChart.notes ? ` ${product.sizeChart.notes}` : ''}
                      </p>
                    </SizeChartDialog>
                  ) : undefined
                }
              />

              <ul className="mt-8 grid gap-3 border-t border-border pt-6 text-sm text-muted-foreground sm:grid-cols-3">
                {(
                  [
                    [Factory, t('product.trustFactory')],
                    [ReceiptText, t('product.trustGst')],
                    [Truck, t('product.trustDelivery')],
                  ] as const
                ).map(([Icon, text]) => (
                  <li key={text} className="flex items-start gap-2.5">
                    <Icon className="mt-0.5 size-4 shrink-0 text-foreground" aria-hidden="true" />
                    {text}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        {/* ---- details: description + spec table + wash care ---- */}
        <Reveal as="section" className="container mt-section-sm border-t border-border pt-section-sm">
          <div className="grid gap-12 lg:grid-cols-2 lg:gap-20">
            <div>
              <h2 className="text-display-md">{t('product.detailsTitle')}</h2>
              {description ? (
                <div className="prose-site mt-5" dangerouslySetInnerHTML={{ __html: description }} />
              ) : product.shortDescription ? (
                <p className="mt-5 leading-relaxed text-ink-700">{product.shortDescription}</p>
              ) : null}
              {product.washCare ? (
                <>
                  <h3 className="mt-10 font-sans text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                    {t('product.washCare')}
                  </h3>
                  <p className="mt-2.5 max-w-xl leading-relaxed text-ink-700">{product.washCare}</p>
                </>
              ) : null}
            </div>
            <div>
              <h2 className="text-display-sm">{t('product.specsTitle')}</h2>
              <table className="mt-5 w-full border-collapse text-left text-sm">
                <tbody>
                  {specs.map((row) => (
                    <tr key={row.label} className="border-b border-border first:border-t">
                      <th scope="row" className="w-2/5 py-3 pr-4 align-top font-medium text-muted-foreground">
                        {row.label}
                      </th>
                      <td className="py-3">{row.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-4 text-xs text-muted-foreground">
                {t('updated', { date: formatDate(product.updatedAt, locale, 'long') })}
              </p>
            </div>
          </div>
        </Reveal>

        {related.length > 0 ? (
          <Reveal as="section" className="container mt-section-sm border-t border-border pt-section-sm">
            <h2 className="text-display-md">{t('product.relatedTitle')}</h2>
            <ul className="mt-8 grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-4 lg:gap-x-6">
              {related.map((item) => (
                <li key={item.id}>
                  <ProductCard product={item} sizes="(min-width: 768px) 22vw, 46vw" />
                </li>
              ))}
            </ul>
          </Reveal>
        ) : null}

        {faqs.length > 0 ? (
          <Reveal className="container mt-section-sm border-t border-border pt-section-sm">
            <FaqList title={t('faq.title')} items={faqs} />
          </Reveal>
        ) : null}

        <Reviews reviews={reviews} productId={product.id} productHref={product.href} locale={locale} />

        <RecentlyViewed
          productId={product.id}
          locale={locale}
          title={t('product.recentTitle')}
          moqLabel={t.raw('card.moq') as string}
        />

        <div className="h-section-sm" />
        {/*
          Mobile buy bar slot. `position: sticky` (CSS only, no scroll listeners): it rides
          above the site's bottom action bar (3.5rem + safe area) while the product is on
          screen and scrolls away with the page, so it never covers the footer.
        */}
        <div
          id={BUY_BAR_SLOT_ID}
          className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 lg:hidden"
        />
      </div>

      <JsonLd
        data={productJsonLd(product, settings, locale, toReviewSummary(reviews, t('reviews.anonymous')))}
      />
    </NextIntlClientProvider>
  );
}
