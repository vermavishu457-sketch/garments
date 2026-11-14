/**
 * JSON-LD builders. Every value comes from real data (site settings, catalog,
 * approved reviews). Anything unknown is OMITTED rather than invented — e.g. no
 * AggregateRating unless approved reviews exist, no GSTIN until it is configured.
 */
import { SITE_URL } from '@/lib/env';
import type { ProductDetailView } from '@/lib/data/catalog';
import type { SiteSettings } from '@/lib/data/settings-schema';
import { localePath, type Locale } from '@/lib/i18n/routing';
import { stripHtml } from '@/lib/utils';

type Json = Record<string, unknown>;

export function absoluteUrl(path: string): string {
  if (/^https?:\/\//.test(path)) return path;
  return `${SITE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

/** Drop undefined / null / '' / [] so the output only contains facts we actually have. */
function clean<T extends Json>(obj: T): T {
  const out: Json = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value) && value.length === 0) continue;
    out[key] = value;
  }
  return out as T;
}

export const ORGANIZATION_ID = `${SITE_URL}/#organization`;
export const WEBSITE_ID = `${SITE_URL}/#website`;

export function organizationJsonLd(settings: SiteSettings): Json {
  const { brand, contact, legal, social } = settings;
  const sameAs = [
    social.instagram,
    social.facebook,
    social.linkedin,
    social.youtube,
    social.indiamart,
    social.tradeindia,
    social.google_business,
  ].filter((v): v is string => Boolean(v));
  const placeholder = settings.isPlaceholder;
  return clean({
    '@context': 'https://schema.org',
    // Organization + LocalBusiness: a manufacturer with a physical factory buyers can visit.
    '@type': ['Organization', 'LocalBusiness'],
    '@id': ORGANIZATION_ID,
    name: brand.name,
    legalName: brand.legal_name,
    url: SITE_URL,
    logo: brand.logo_url ? absoluteUrl(brand.logo_url) : undefined,
    image: settings.seo.default_og_image ? absoluteUrl(settings.seo.default_og_image) : undefined,
    description: brand.description_en,
    foundingDate: brand.founded_year ? String(brand.founded_year) : undefined,
    telephone: placeholder ? undefined : contact.phone,
    email: placeholder ? undefined : contact.email,
    taxID: legal.gstin || undefined,
    vatID: legal.gstin || undefined,
    address: placeholder
      ? undefined
      : clean({
          '@type': 'PostalAddress',
          streetAddress: [contact.address_line1, contact.address_line2].filter(Boolean).join(', '),
          addressLocality: contact.city,
          addressRegion: contact.state,
          postalCode: contact.pincode,
          addressCountry: 'IN',
        }),
    geo:
      contact.latitude !== null && contact.longitude !== null
        ? { '@type': 'GeoCoordinates', latitude: contact.latitude, longitude: contact.longitude }
        : undefined,
    openingHours: placeholder ? undefined : contact.opening_hours_schema,
    areaServed: { '@type': 'Country', name: 'India' },
    knowsAbout: ['Garment manufacturing', 'Private label apparel', 'Bulk t-shirts', 'Uniform manufacturing'],
    hasCredential: legal.certifications.map((c) => ({
      '@type': 'EducationalOccupationalCredential',
      name: c.name,
    })),
    contactPoint: placeholder
      ? undefined
      : [
          clean({
            '@type': 'ContactPoint',
            contactType: 'sales',
            telephone: contact.phone,
            email: contact.email,
            availableLanguage: ['English', 'Hindi'],
            areaServed: 'IN',
          }),
        ],
    sameAs,
  });
}

export function websiteJsonLd(settings: SiteSettings): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': WEBSITE_ID,
    url: SITE_URL,
    name: settings.brand.name,
    inLanguage: ['en-IN', 'hi-IN'],
    publisher: { '@id': ORGANIZATION_ID },
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: `${SITE_URL}/products?q={search_term_string}` },
      'query-input': 'required name=search_term_string',
    },
  };
}

export type Crumb = { name: string; path: string };

export function breadcrumbJsonLd(crumbs: Crumb[], locale: Locale): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((crumb, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: crumb.name,
      item: absoluteUrl(localePath(locale, crumb.path)),
    })),
  };
}

export function faqJsonLd(items: Array<{ question: string; answer: string }>): Json | null {
  if (items.length === 0) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })),
  };
}

export function howToJsonLd(
  name: string,
  description: string,
  steps: Array<{ title: string; text: string }>,
): Json | null {
  if (steps.length === 0) return null;
  return clean({
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    name,
    description: description || undefined,
    step: steps.map((step, i) =>
      clean({ '@type': 'HowToStep', position: i + 1, name: step.title, text: step.text || step.title }),
    ),
  });
}

export type ReviewSummary = {
  average: number;
  count: number;
  reviews: Array<{ author: string; rating: number; body: string; date: string }>;
};

export function productJsonLd(
  product: ProductDetailView,
  settings: SiteSettings,
  locale: Locale,
  reviews?: ReviewSummary | null,
): Json {
  const url = absoluteUrl(localePath(locale, product.href));
  const prices = product.variants.map((v) => v.retail_price);
  const inStock = product.madeToOrder || product.variants.some((v) => v.stock_qty > 0);
  const returnDays = settings.commerce.return_window_days;
  const description = [
    product.shortDescription ?? stripHtml(product.description),
    product.b2bEnabled ? `Minimum order quantity (MOQ) for bulk orders: ${product.moq} pieces.` : null,
    `Lead time: ${product.leadTimeDays} days.`,
  ]
    .filter(Boolean)
    .join(' ');

  const shippingDetails = clean({
    '@type': 'OfferShippingDetails',
    shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'IN' },
    shippingRate:
      settings.shipping.mode === 'flat' && settings.shipping.flat_rate > 0
        ? { '@type': 'MonetaryAmount', value: settings.shipping.flat_rate, currency: 'INR' }
        : undefined,
    deliveryTime: {
      '@type': 'ShippingDeliveryTime',
      handlingTime: {
        '@type': 'QuantitativeValue',
        minValue: product.madeToOrder ? product.leadTimeDays : 0,
        maxValue: product.madeToOrder ? product.leadTimeDays : settings.shipping.dispatch_days,
        unitCode: 'DAY',
      },
      transitTime: {
        '@type': 'QuantitativeValue',
        minValue: settings.shipping.default_eta_min_days,
        maxValue: settings.shipping.default_eta_max_days,
        unitCode: 'DAY',
      },
    },
  });

  const returnPolicy = {
    '@type': 'MerchantReturnPolicy',
    applicableCountry: 'IN',
    returnPolicyCategory:
      returnDays > 0 && !product.madeToOrder
        ? 'https://schema.org/MerchantReturnFiniteReturnWindow'
        : 'https://schema.org/MerchantReturnNotPermitted',
    ...(returnDays > 0 && !product.madeToOrder
      ? {
          merchantReturnDays: returnDays,
          returnMethod: 'https://schema.org/ReturnByMail',
          returnFees: 'https://schema.org/ReturnFeesCustomerResponsibility',
        }
      : {}),
  };

  const offerBase = {
    priceCurrency: 'INR',
    availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
    itemCondition: 'https://schema.org/NewCondition',
    url,
    seller: { '@id': ORGANIZATION_ID },
    shippingDetails,
    hasMerchantReturnPolicy: returnPolicy,
  };

  const hasRetailOffer = product.retailEnabled && prices.length > 0;
  const min = hasRetailOffer ? Math.min(...prices) : 0;
  const max = hasRetailOffer ? Math.max(...prices) : 0;
  const gtin = product.variants.find((v) => v.barcode)?.barcode;

  return clean({
    '@context': 'https://schema.org',
    '@type': 'Product',
    '@id': `${url}#product`,
    name: product.name,
    description,
    image: product.images.map((image) => absoluteUrl(image.url)),
    sku: product.variants[0]?.sku,
    gtin: gtin ?? undefined,
    brand: { '@type': 'Brand', name: settings.brand.name },
    manufacturer: { '@id': ORGANIZATION_ID },
    category: product.categoryName,
    material: product.fabric ?? undefined,
    color: product.colors.join(', ') || undefined,
    size: product.sizes.join(', ') || undefined,
    additionalProperty: [
      product.gsm ? { '@type': 'PropertyValue', name: 'GSM', value: product.gsm } : null,
      product.b2bEnabled
        ? { '@type': 'PropertyValue', name: 'Minimum order quantity', value: product.moq, unitText: 'pieces' }
        : null,
      { '@type': 'PropertyValue', name: 'Lead time', value: product.leadTimeDays, unitText: 'days' },
      product.hsnCode ? { '@type': 'PropertyValue', name: 'HSN code', value: product.hsnCode } : null,
    ].filter(Boolean),
    offers: hasRetailOffer
      ? min === max
        ? { '@type': 'Offer', price: min, ...offerBase }
        : {
            '@type': 'AggregateOffer',
            lowPrice: min,
            highPrice: max,
            offerCount: product.variants.length,
            ...offerBase,
          }
      : undefined,
    // Only from real, approved, verified-buyer reviews.
    aggregateRating:
      reviews && reviews.count > 0
        ? { '@type': 'AggregateRating', ratingValue: reviews.average.toFixed(1), reviewCount: reviews.count }
        : undefined,
    review:
      reviews && reviews.count > 0
        ? reviews.reviews.slice(0, 10).map((r) => ({
            '@type': 'Review',
            author: { '@type': 'Person', name: r.author },
            datePublished: r.date.slice(0, 10),
            reviewBody: r.body,
            reviewRating: { '@type': 'Rating', ratingValue: r.rating, bestRating: 5 },
          }))
        : undefined,
  });
}

export function articleJsonLd(input: {
  title: string;
  description: string | null;
  path: string;
  image: string | null;
  publishedAt: string | null;
  updatedAt: string;
  authorName: string | null;
  authorTitle?: string | null;
  locale: Locale;
}): Json {
  return clean({
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: input.title,
    description: input.description ?? undefined,
    image: input.image ? [absoluteUrl(input.image)] : undefined,
    datePublished: input.publishedAt ?? undefined,
    dateModified: input.updatedAt,
    inLanguage: input.locale === 'hi' ? 'hi-IN' : 'en-IN',
    mainEntityOfPage: absoluteUrl(localePath(input.locale, input.path)),
    author: input.authorName
      ? clean({
          '@type': 'Person',
          name: input.authorName,
          jobTitle: input.authorTitle ?? undefined,
          worksFor: { '@id': ORGANIZATION_ID },
        })
      : { '@id': ORGANIZATION_ID },
    publisher: { '@id': ORGANIZATION_ID },
  });
}

export function videoJsonLd(input: {
  name: string;
  description: string;
  thumbnailUrl: string;
  uploadDate: string;
  contentUrl?: string;
  embedUrl?: string;
  durationSeconds?: number;
}): Json {
  return clean({
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: input.name,
    description: input.description,
    thumbnailUrl: [absoluteUrl(input.thumbnailUrl)],
    uploadDate: input.uploadDate,
    contentUrl: input.contentUrl,
    embedUrl: input.embedUrl,
    duration: input.durationSeconds ? `PT${Math.round(input.durationSeconds)}S` : undefined,
    publisher: { '@id': ORGANIZATION_ID },
  });
}

export function itemListJsonLd(items: Array<{ name: string; path: string }>, locale: Locale): Json {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      url: absoluteUrl(localePath(locale, item.path)),
    })),
  };
}
