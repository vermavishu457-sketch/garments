import 'server-only';

import type { Metadata } from 'next';
import { cache, type ReactNode } from 'react';
import {
  ProgrammaticLanding,
  type Fact,
  type LandingModel,
} from '@/components/seo/programmatic/ProgrammaticLanding';
import { getFaqs, getPublicTierInfo, toProductCard, type PublicTierInfo } from '@/lib/data/catalog';
import { getSiteSettings } from '@/lib/data/settings';
import type { SiteSettings } from '@/lib/data/settings-schema';
import type { Locale } from '@/lib/i18n/routing';
import type { IconName, LinkValue } from '@/lib/pagebuilder/types';
import { tierLabel } from '@/lib/pricing/tiers';
import { formatDate, formatINR, slugify, telLink, whatsappLink } from '@/lib/utils';
import {
  configuredCity,
  configuredLocation,
  DEMO_MODE,
  getCategoryFacts,
  getIndexableCatalog,
  joinList,
  publicContact,
  sectionConfigured,
  spanText,
  type CategoryFacts,
  type ProductRow,
} from './catalog-facts';
import { faqJsonLd, itemListJsonLd, type Crumb } from './jsonld';
import { buildMetadata } from './metadata';

/**
 * Programmatic SEO landing pages generated from the catalog (never thin duplicates):
 *   /manufacturer/<product-type>-manufacturer-in-<city>   → the factory + location angle
 *   /bulk-<product>-manufacturers                         → MOQ, tier prices, payment terms
 *   /private-label-<product>                              → branding options for that product
 * The CMS catch-all route calls `resolveProgrammaticPage` when no CMS page matches.
 *
 * Every sentence and table cell is computed from published products, categories
 * and site settings. A page only exists when its category has published products
 * (and, per type: a configured city / bulk-enabled styles / customizable styles).
 * Pages are English only: /hi/… renders the same content with its canonical
 * pointing at the English URL, so no Hindi duplicates are indexed.
 */
export type ProgrammaticPage = { metadata: Metadata; node: ReactNode };
export type ProgrammaticKind = 'city' | 'bulk' | 'private-label';

/* ---- naming ------------------------------------------------------------------- */

const KEEP_PLURAL =
  /(shorts|pants|trousers|jeans|leggings|joggers|capris|pyjamas|pajamas|lowers|bermudas|tights|boxers|briefs|sets)$/i;

/** hoodies → hoodie, t-shirts → t-shirt, uniforms → uniform; shorts / track pants stay plural. */
function singularWord(word: string): string {
  const w = word.toLowerCase();
  if (KEEP_PLURAL.test(w) || !w.endsWith('s') || w.endsWith('ss')) return word;
  if (/(sses|shes|ches|xes)$/.test(w)) return word.slice(0, -2);
  if (/[^aeiou]ies$/.test(w) && !/(hood|bean|ones)ies$/.test(w)) return `${word.slice(0, -3)}y`;
  return word.slice(0, -1);
}

function singularSlug(slug: string): string {
  const parts = slug.split('-');
  parts[parts.length - 1] = singularWord(parts[parts.length - 1] ?? '');
  return parts.join('-');
}

/** 'Shorts (Nikkar)' → 'Shorts' */
const plainName = (name: string) => name.replace(/\s*\(.*?\)\s*/g, ' ').trim();

function singularName(name: string): string {
  const plain = plainName(name);
  if (/&|\band\b/i.test(plain)) return plain;
  const words = plain.split(' ');
  words[words.length - 1] = singularWord(words[words.length - 1] ?? '');
  return words.join(' ');
}

function pathFor(kind: ProgrammaticKind, categorySlug: string, citySlug: string | null): string {
  if (kind === 'city') return `/manufacturer/${singularSlug(categorySlug)}-manufacturer-in-${citySlug}`;
  if (kind === 'bulk') return `/bulk-${categorySlug}-manufacturers`;
  return `/private-label-${categorySlug}`;
}

function titleFor(kind: ProgrammaticKind, facts: CategoryFacts, city: string | null): string {
  const name = plainName(facts.category.name_en);
  if (kind === 'city') return `${singularName(facts.category.name_en)} Manufacturer in ${city}`;
  if (kind === 'bulk') return `Bulk ${name} Manufacturer${facts.moq ? ` – MOQ ${facts.moq} Pieces` : ''}`;
  return `Private Label ${name} Manufacturer`;
}

/** A page type is generated for a category only when there is real substance for it. */
function eligible(kind: ProgrammaticKind, facts: CategoryFacts, settings: SiteSettings): boolean {
  if (facts.products.length === 0) return false;
  if (kind === 'city') return configuredCity(settings) !== null;
  if (kind === 'bulk') return facts.bulkStyles > 0;
  return facts.customizable > 0;
}

const KINDS: ProgrammaticKind[] = ['city', 'bulk', 'private-label'];

type Entry = {
  kind: ProgrammaticKind;
  facts: CategoryFacts;
  path: string;
  title: string;
};

const listEntries = cache(async (): Promise<{ entries: Entry[]; settings: SiteSettings }> => {
  const [settings, allFacts] = await Promise.all([getSiteSettings(), getCategoryFacts()]);
  const city = configuredCity(settings);
  const citySlug = city ? slugify(city) : null;
  const entries: Entry[] = [];
  for (const kind of KINDS) {
    for (const facts of allFacts) {
      if (!eligible(kind, facts, settings)) continue;
      entries.push({
        kind,
        facts,
        path: pathFor(kind, facts.category.slug, citySlug),
        title: titleFor(kind, facts, city),
      });
    }
  }
  return { entries, settings };
});

/** Locale-less paths of every programmatic page, for the sitemap and static generation. */
export async function listProgrammaticPaths(): Promise<Array<{ path: string; updatedAt: string | null }>> {
  const { entries } = await listEntries();
  return entries.map((entry) => ({ path: entry.path, updatedAt: entry.facts.updatedAt }));
}

/** Same list without pages built from the sample catalog (those are noindex) – for the sitemap and llms.txt. */
export async function listIndexableProgrammaticPaths(): Promise<
  Array<{ path: string; updatedAt: string | null; title: string }>
> {
  const { entries } = await listEntries();
  return entries
    .filter((entry) => !entry.facts.isDemo)
    .map((entry) => ({ path: entry.path, updatedAt: entry.facts.updatedAt, title: entry.title }));
}

/* ---- URL → page ---------------------------------------------------------------- */

function matchEntry(slug: string[], entries: Entry[], settings: SiteSettings): Entry | null {
  const segments = slug.map((s) => s.toLowerCase());
  const find = (kind: ProgrammaticKind, type: string) =>
    entries.find(
      (e) =>
        e.kind === kind &&
        (e.facts.category.slug === type || (kind === 'city' && singularSlug(e.facts.category.slug) === type)),
    ) ?? null;

  if (segments.length === 2 && segments[0] === 'manufacturer') {
    const city = configuredCity(settings);
    const m = /^(.+)-manufacturers?-in-(.+)$/.exec(segments[1] ?? '');
    if (!m || !city || m[2] !== slugify(city)) return null;
    return find('city', m[1] ?? '');
  }
  if (segments.length !== 1) return null;
  const only = segments[0] ?? '';
  const bulk = /^bulk-(.+)-manufacturers?$/.exec(only);
  if (bulk) return find('bulk', bulk[1] ?? '');
  // `/private-label` itself is a CMS page and never reaches this point with a category suffix.
  const privateLabel = /^private-label-(.+)$/.exec(only);
  if (privateLabel) return find('private-label', privateLabel[1] ?? '');
  return null;
}

/* ---- content builders (everything below is computed from data) ------------------ */

const lower = (name: string) => plainName(name).toLowerCase();
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function bulkPriceText(product: ProductRow, info: PublicTierInfo | null): string {
  if (!product.b2b_enabled || !info) return 'Retail only';
  if (info.visibility === 'public') {
    return info.tiers.length
      ? info.tiers.map((t) => `${tierLabel(t)} pcs: ${formatINR(Number(t.price_per_piece))}`).join(' · ')
      : 'On quotation';
  }
  if (info.visibility === 'range') {
    if (!info.range) return 'On quotation';
    return info.range.min === info.range.max
      ? formatINR(info.range.min)
      : `${formatINR(info.range.min)} – ${formatINR(info.range.max)}`;
  }
  return info.visibility === 'login' ? 'Shown after sign-in' : 'Shown to approved business accounts';
}

function pricingNote(infos: Array<PublicTierInfo | null>): string {
  const visible = infos.some((i) => i && (i.visibility === 'public' || i.visibility === 'range'));
  const gated = infos.some((i) => i && (i.visibility === 'login' || i.visibility === 'approved'));
  const parts = [
    'MOQ is per style and can be split across sizes and colours.',
    visible
      ? 'Bulk prices are per piece, exclusive of GST, and apply to the total quantity of a style.'
      : null,
    gated
      ? 'Wholesale prices that are not shown here are available after sign-in or on your written quotation.'
      : null,
    'Customization, shipping and GST are itemised on the quotation.',
  ];
  return parts.filter(Boolean).join(' ');
}

function sizeRange(sizes: string[]): string | null {
  if (sizes.length === 0) return null;
  return sizes.length > 4 ? `${sizes[0]} to ${sizes.at(-1)}` : sizes.join(', ');
}

function summaryFor(entry: Entry, settings: SiteSettings): string {
  const { facts, kind } = entry;
  const brand = settings.brand.name;
  const name = lower(facts.category.name_en);
  const location = configuredLocation(settings);
  const fabrics = facts.fabrics.length ? joinList(facts.fabrics, 3) : null;
  const gsm = spanText(facts.gsm, 'GSM');
  const lead = spanText(facts.leadTime, 'days');
  const styles = plural(facts.products.length, 'style');
  const moq = facts.moq ? `${facts.moq} pieces per style` : null;
  const fabricLine =
    fabrics || gsm
      ? `The range covers ${styles}${fabrics ? ` in ${fabrics}` : ''}${gsm ? ` (${gsm})` : ''}.`
      : `The range covers ${styles}.`;
  const leadLine = lead ? ` Production lead time is ${lead} after the order is confirmed.` : '';

  if (kind === 'city') {
    return `${brand} manufactures ${name} in ${location}, with cutting, stitching, checking and packing done in our own unit.${
      moq ? ` Bulk orders start at ${moq}.` : ''
    } ${fabricLine}${leadLine} We deliver across India with a GST invoice.`;
  }
  if (kind === 'bulk') {
    return `${brand} is a bulk ${name} manufacturer${location ? ` in ${location}` : ''} supplying retailers, wholesalers, brands, schools and companies across India.${
      moq ? ` The minimum order is ${moq}, and the price per piece is quoted by quantity slab.` : ''
    } ${fabricLine}${leadLine}`;
  }
  const minQty = sectionConfigured(settings, 'customization') ? settings.customization.min_qty : null;
  const customizable =
    facts.products.length === 1
      ? 'The style in this category can be customized'
      : facts.customizable === facts.products.length
        ? `All ${styles} can be customized`
        : `${facts.customizable} of our ${styles} can be customized`;
  return `${brand} makes private label ${name}${location ? ` in ${location}` : ''}: your logo, neck labels, hang tags and packaging on garments produced in our factory. ${customizable}${
    minQty ? `, from ${minQty} pieces` : moq ? `, with bulk orders from ${moq}` : ''
  }.${fabrics || gsm ? ` Fabrics: ${[fabrics, gsm].filter(Boolean).join(', ')}.` : ''}${leadLine}`;
}

function specRows(facts: CategoryFacts): Fact[] {
  const rows: Array<Fact | null> = [
    facts.fabrics.length ? { label: 'Fabrics', value: facts.fabrics.join(' · ') } : null,
    facts.gsm ? { label: 'GSM range', value: spanText(facts.gsm, 'GSM') ?? '' } : null,
    facts.sizes.length ? { label: 'Sizes', value: facts.sizes.join(', ') } : null,
    facts.colors.length
      ? { label: 'Colours', value: `${facts.colors.length} (${joinList(facts.colors, 8)})` }
      : null,
    facts.moqSpan
      ? { label: 'Minimum order (MOQ)', value: `${spanText(facts.moqSpan, 'pieces')} per style` }
      : facts.moq
        ? { label: 'Minimum order (MOQ)', value: `${facts.moq} pieces per style` }
        : null,
    facts.leadTime ? { label: 'Lead time', value: spanText(facts.leadTime, 'days') ?? '' } : null,
    {
      label: 'Customization',
      value:
        facts.customizable === 0
          ? 'Not offered on these styles'
          : facts.customizable === facts.products.length
            ? 'Available on all styles (logo print or embroidery, labels, hang tags, packaging)'
            : `Available on ${facts.customizable} of ${plural(facts.products.length, 'style')}`,
    },
    {
      label: 'Buying options',
      value: [
        facts.bulkStyles ? `bulk / wholesale (${plural(facts.bulkStyles, 'style')})` : null,
        facts.retailStyles
          ? `single pieces online (${plural(facts.retailStyles, 'style')}${
              facts.retailFrom !== null ? `, from ${formatINR(facts.retailFrom)} incl. GST` : ''
            })`
          : null,
      ]
        .filter(Boolean)
        .join(' · '),
    },
    { label: 'Invoice', value: 'GST tax invoice with HSN code on every order' },
  ];
  return rows.filter((row): row is Fact => Boolean(row && row.value));
}

function stepsFor(settings: SiteSettings): LandingModel['steps']['items'] {
  const { commerce } = settings;
  const real = sectionConfigured(settings, 'commerce');
  const steps: Array<{ icon: IconName; title: string; text: string }> = [
    {
      icon: 'file-text',
      title: 'Request a quote',
      text: 'Pick the styles, enter quantities per size and colour, and add any branding you need.',
    },
    {
      icon: 'receipt',
      title: 'Receive a written quotation',
      text: `Price per piece, GST, shipping, lead time and payment terms${
        real ? `, valid for ${commerce.quote_validity_days} days` : ''
      }.`,
    },
    {
      icon: 'shirt',
      title: 'Sample (optional)',
      text:
        real && commerce.sample_charge > 0
          ? `Order a sample for ${formatINR(commerce.sample_charge)}${
              commerce.sample_refundable_against_order ? ', adjusted against your bulk order' : ''
            }.`
          : 'Check fabric, fit and finish on a sample before you commit to the full quantity.',
    },
    {
      icon: 'wallet',
      title: 'Accept and pay the advance',
      text: real
        ? `Confirm the quotation online and pay the ${commerce.advance_percent}% advance by UPI, card, netbanking or bank transfer.`
        : 'Confirm the quotation online and pay the advance by UPI, card, netbanking or bank transfer.',
    },
    {
      icon: 'truck',
      title: 'Production, balance and dispatch',
      text: 'Follow production in your account, pay the balance before dispatch and receive the tracking or LR number.',
    },
  ];
  return steps;
}

function detailFor(entry: Entry, settings: SiteSettings): LandingModel['detail'] {
  const { facts, kind } = entry;
  const { brand, legal, commerce, customization } = settings;
  const name = lower(facts.category.name_en);

  if (kind === 'city') {
    const pc = publicContact(settings);
    const rows: Array<Fact | null> = [
      { label: 'Manufacturer', value: brand.legal_name },
      pc.address ? { label: 'Factory address', value: pc.address } : null,
      pc.hours ? { label: 'Working hours', value: pc.hours } : null,
      pc.phone ? { label: 'Phone', value: pc.phone } : null,
      pc.email ? { label: 'Email', value: pc.email } : null,
      legal.gstin ? { label: 'GSTIN', value: legal.gstin } : null,
      brand.founded_year ? { label: 'Established', value: String(brand.founded_year) } : null,
      legal.certifications.length
        ? { label: 'Certifications', value: legal.certifications.map((c) => c.name).join(', ') }
        : null,
      { label: 'Delivery', value: `From ${brand.city} to all of India by courier or transport` },
    ];
    return {
      eyebrow: `Made in ${brand.city}`,
      title: `Our ${name} unit in ${brand.city}`,
      paragraphs: [
        `Every ${singularName(facts.category.name_en).toLowerCase()} order is produced in ${configuredLocation(settings)} and dispatched from the same address, so buyers deal with the manufacturer directly rather than a trader.`,
      ],
      facts: rows.filter((row): row is Fact => Boolean(row)),
      table: null,
      links: [
        { label: 'See the factory', href: '/factory' },
        { label: 'Contact and directions', href: '/contact' },
      ],
    };
  }

  if (kind === 'bulk') {
    const real = sectionConfigured(settings, 'commerce');
    const rows: Array<Fact | null> = [
      facts.moqSpan
        ? { label: 'Minimum order', value: `${spanText(facts.moqSpan, 'pieces')} per style` }
        : null,
      {
        label: 'Advance',
        value: real
          ? `${commerce.advance_percent}% to confirm the order and start production`
          : 'Paid to confirm the order; the percentage is written on your quotation',
      },
      { label: 'Balance', value: 'Paid before dispatch' },
      real ? { label: 'Quotation validity', value: `${commerce.quote_validity_days} days` } : null,
      {
        label: 'Payment methods',
        value: 'UPI, cards, netbanking, or bank transfer (NEFT / RTGS) with UTR submission',
      },
      { label: 'Documents', value: 'Proforma invoice, GST tax invoice, e-way bill where applicable' },
    ];
    return {
      eyebrow: 'Payment terms',
      title: `Terms for bulk ${name} orders`,
      paragraphs: commerce.bulk_terms ? [commerce.bulk_terms] : [],
      facts: rows.filter((row): row is Fact => Boolean(row)),
      table: null,
      links: [
        { label: 'Bulk order process', href: '/bulk-order' },
        { label: 'Payments explained', href: '/payments' },
      ],
    };
  }

  // private label: branding options and charges from Site settings → Customization
  const showCharges = sectionConfigured(settings, 'customization');
  const charge = (value: number) => (showCharges && value > 0 ? formatINR(value) : 'On quotation');
  const options: Array<[string, { per_piece: number; setup: number }]> = [
    ['Logo printing', customization.logo_print],
    ['Logo embroidery', customization.logo_embroidery],
    ['Woven neck labels', customization.woven_label],
    ['Hang tags', customization.hang_tag],
    ['Custom packaging', customization.custom_packaging],
  ];
  return {
    eyebrow: 'Branding options',
    title: `What we can add to your ${name}`,
    paragraphs: [
      `Send your artwork or tech pack with the quote request. We confirm placement and method, then produce the ${name} under your label.${
        showCharges ? ` Customization is available from ${customization.min_qty} pieces.` : ''
      }`,
    ],
    facts: [],
    table: {
      columns: ['Option', 'Per piece', 'One-time setup'],
      rows: options.map(([label, c]) => [label, charge(c.per_piece), charge(c.setup)]),
    },
    links: [
      { label: 'Private label service', href: '/private-label' },
      { label: 'Fabric guide', href: '/fabric-guide' },
    ],
  };
}

function generatedFaqs(entry: Entry, settings: SiteSettings): Array<{ question: string; answer: string }> {
  const { facts, kind } = entry;
  const { brand } = settings;
  const name = lower(facts.category.name_en);
  const location = configuredLocation(settings);
  const list: Array<{ question: string; answer: string } | null> = [];
  const styleShare =
    facts.customizable === facts.products.length
      ? facts.products.length === 1
        ? 'the style'
        : `all ${facts.products.length} styles`
      : `${facts.customizable} of ${plural(facts.products.length, 'style')}`;

  if (kind === 'city' && location) {
    const pc = publicContact(settings);
    list.push({
      question: `Where is the ${brand.name} ${singularName(facts.category.name_en).toLowerCase()} factory?`,
      answer: `Our unit is in ${location}.${pc.address ? ` Address: ${pc.address}.` : ''}${
        pc.hours ? ` Working hours: ${pc.hours}.` : ''
      } Orders are delivered across India.`,
    });
  }
  if (facts.moq) {
    list.push({
      question: `What is the minimum order quantity for ${name}?`,
      answer:
        facts.moqSpan && facts.moqSpan.min !== facts.moqSpan.max
          ? `MOQ for ${name} is between ${facts.moqSpan.min} and ${facts.moqSpan.max} pieces per style, depending on the style. The quantity can be split across sizes and colours.`
          : `MOQ for ${name} is ${facts.moq} pieces per style. The quantity can be split across sizes and colours.`,
    });
  }
  if (facts.fabrics.length || facts.gsm) {
    list.push({
      question: `Which fabrics and GSM do you use for ${name}?`,
      answer: `${facts.fabrics.length ? `Current styles use ${joinList(facts.fabrics, 6)}` : 'Fabric is listed on each style'}${
        facts.gsm ? `, in ${spanText(facts.gsm, 'GSM')}` : ''
      }. The exact fabric and GSM are written on your quotation.`,
    });
  }
  if (facts.leadTime) {
    list.push({
      question: `How long does a bulk ${singularName(facts.category.name_en).toLowerCase()} order take?`,
      answer: `Production takes ${spanText(facts.leadTime, 'days')} from order confirmation and advance payment, depending on the style and quantity. Transit time is added after dispatch.`,
    });
  }
  if (facts.sizes.length || facts.colors.length) {
    list.push({
      question: `Which sizes and colours are available?`,
      answer: `${facts.sizes.length ? `Sizes ${sizeRange(facts.sizes)}` : 'Sizes are listed on each style'}${
        facts.colors.length
          ? `; ${plural(facts.colors.length, 'colour')} including ${joinList(facts.colors, 5)}`
          : ''
      }. Each product page has its own size chart.`,
    });
  }
  if (kind === 'private-label') {
    list.push({
      question: `Can you make ${name} with our own brand label?`,
      answer: `Yes. ${styleShare.charAt(0).toUpperCase()}${styleShare.slice(1)} in this category can be produced with your logo (print or embroidery), woven labels, hang tags and custom packaging. Charges are itemised on the quotation.`,
    });
  } else if (facts.customizable > 0) {
    list.push({
      question: `Can you add our logo to ${name}?`,
      answer: `Yes, on ${styleShare}: logo printing or embroidery, woven labels, hang tags and custom packaging. Share your artwork with the quote request.`,
    });
  }
  if (kind !== 'private-label' && facts.retailStyles > 0 && facts.retailFrom !== null) {
    list.push({
      question: `Can I buy a single piece before ordering in bulk?`,
      answer: `Yes. ${plural(facts.retailStyles, 'style')} can be bought as single pieces on the website, from ${formatINR(facts.retailFrom)} including GST.`,
    });
  }
  return list.filter((item): item is { question: string; answer: string } => Boolean(item));
}

const FAQ_TOPICS = [/minimum order|\bmoq\b/i, /\blogo\b|\blabels?\b/i, /single piece/i];

const SCOPE_FOR: Record<ProgrammaticKind, string[]> = {
  city: ['global'],
  bulk: ['bulk-order', 'global'],
  'private-label': ['private-label', 'global'],
};

async function buildModel(
  entry: Entry,
  settings: SiteSettings,
  locale: Locale,
  all: Entry[],
): Promise<LandingModel> {
  const { facts, kind } = entry;
  const { category, products } = facts;
  const name = plainName(category.name_en);
  const city = configuredCity(settings);

  const [{ categories }, tierInfos, categoryFaqs, scopedFaqs] = await Promise.all([
    getIndexableCatalog(),
    Promise.all(
      products.map((p) => (p.b2b_enabled ? getPublicTierInfo(p.id, p.b2b_price_visibility) : null)),
    ),
    getFaqs('category', 'en', category.id),
    getFaqs(SCOPE_FOR[kind], 'en'),
  ]);

  // Private-label pages list only the styles that can actually be customized.
  const shown = kind === 'private-label' ? products.filter((p) => p.customization_available) : products;
  const infoFor = new Map(products.map((p, i) => [p.id, tierInfos[i] ?? null]));

  // Page-specific answers come first. A general library FAQ on a topic the page already
  // answers with real figures (MOQ, branding) would only repeat it, so it is skipped.
  const generated = generatedFaqs(entry, settings);
  const covered = FAQ_TOPICS.filter((topic) => generated.some((faq) => topic.test(faq.question)));
  const seen = new Set<string>();
  const faqs = [
    ...generated,
    ...categoryFaqs,
    ...scopedFaqs.filter((faq) => !covered.some((topic) => topic.test(faq.question))),
  ]
    .filter((faq) => {
      const key = faq.question.trim().toLowerCase();
      if (!faq.question || !faq.answer || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 10)
    .map(({ question, answer }) => ({ question, answer }));

  const crumbs: Crumb[] = [
    { name: 'Home', path: '/' },
    { name: 'Products', path: '/products' },
    { name: category.name_en, path: `/products/${category.slug}` },
    { name: entry.title, path: entry.path },
  ];

  const sameCategory = all.filter((e) => e.facts.category.id === category.id && e.kind !== kind);
  const sameKind = all.filter((e) => e.kind === kind && e.facts.category.id !== category.id).slice(0, 9);
  const related: LinkValue[] = [
    ...sameCategory.map((e) => ({ label: e.title, href: e.path })),
    { label: `${name} catalog`, href: `/products/${category.slug}` },
    ...sameKind.map((e) => ({ label: e.title, href: e.path })),
  ];

  const pc = publicContact(settings);
  const cards = shown.slice(0, 12).map((row) => toProductCard(row, categories, 'en'));
  const jsonLd: Array<Record<string, unknown>> = [
    itemListJsonLd(
      shown.map((p) => ({ name: p.name_en, path: `/products/${category.slug}/${p.slug}` })),
      'en',
    ),
  ];
  const faqLd = faqJsonLd(faqs);
  if (faqLd) jsonLd.push(faqLd);

  return {
    locale,
    crumbs,
    eyebrow:
      kind === 'city'
        ? `Garment manufacturer in ${city}`
        : kind === 'bulk'
          ? 'Bulk & wholesale'
          : 'Private label manufacturing',
    h1: kind === 'bulk' ? `Bulk ${name} Manufacturer` : entry.title,
    summary: summaryFor(entry, settings),
    sampleNotice: facts.isDemo,
    updatedLabel: `Last updated: ${formatDate(facts.updatedAt, 'en', 'long')} · Published by ${settings.brand.legal_name}`,
    keyFacts: [
      { label: 'Minimum order', value: facts.moq ? `${facts.moq} pcs` : 'On quotation' },
      { label: 'Lead time', value: spanText(facts.leadTime, 'days') ?? 'On quotation' },
      { label: 'Fabric weight', value: spanText(facts.gsm, 'GSM') ?? 'By style' },
      {
        label: kind === 'private-label' ? 'Customizable styles' : 'Styles',
        value: String(kind === 'private-label' ? facts.customizable : products.length),
      },
    ],
    specs: {
      title: `${name}: specifications`,
      intro: `Computed from the ${plural(products.length, 'style')} currently published in our ${lower(category.name_en)} catalog.`,
      rows: specRows(facts),
    },
    pricing: {
      title: `MOQ and price by style`,
      intro:
        kind === 'private-label'
          ? `Styles in this category that can carry your branding, with their minimum order and lead time.`
          : `Each style has its own minimum order and lead time. Price per piece depends on the quantity slab.`,
      rows: shown.map((p) => ({
        name: p.name_en,
        href: `/products/${category.slug}/${p.slug}`,
        fabric: p.fabric ?? '—',
        gsm: p.gsm ? String(p.gsm) : '—',
        moq: p.b2b_enabled ? `${p.moq} pcs` : '—',
        leadTime: `${p.lead_time_days} days`,
        price: bulkPriceText(p, infoFor.get(p.id) ?? null),
      })),
      note: pricingNote(shown.map((p) => infoFor.get(p.id) ?? null)),
    },
    detail: detailFor(entry, settings),
    products: {
      title: kind === 'private-label' ? `${name} you can brand` : `Our ${lower(category.name_en)}`,
      intro: `${plural(shown.length, 'style')}${facts.sizes.length ? `, sizes ${sizeRange(facts.sizes)}` : ''}. Open a product for photos, size chart and specifications.`,
      items: cards,
      all: { label: `View all ${lower(category.name_en)}`, href: `/products/${category.slug}` },
    },
    steps: {
      title: 'How bulk ordering works',
      intro: 'Five steps from enquiry to dispatch. Every step is confirmed in writing.',
      items: stepsFor(settings),
    },
    faqs: { title: `Questions about ${lower(category.name_en)}`, items: faqs },
    related: { title: 'Related pages', links: related },
    cta: {
      title: `Get a quote for ${lower(category.name_en)}`,
      text: 'Tell us the quantity per size and colour and any branding. We reply with a written quotation: price per piece, GST, shipping, lead time and payment terms.',
      whatsappHref: pc.whatsapp
        ? whatsappLink(
            pc.whatsapp,
            `Hello ${settings.brand.name}, I would like a bulk quote for ${lower(category.name_en)}.`,
          )
        : null,
      phone: pc.phone,
      phoneHref: pc.phone ? telLink(pc.phone) : null,
    },
    jsonLd,
  };
}

function descriptionFor(entry: Entry, settings: SiteSettings): string {
  const { facts, kind } = entry;
  const name = lower(facts.category.name_en);
  const bits = [
    facts.moq ? `MOQ ${facts.moq} pcs` : null,
    spanText(facts.gsm, 'GSM'),
    facts.leadTime ? `${spanText(facts.leadTime, 'days')} lead time` : null,
  ]
    .filter(Boolean)
    .join(', ');
  const brand = settings.brand.name;
  const city = configuredCity(settings);
  if (kind === 'city')
    return `${brand} manufactures ${name} in ${city}. ${bits}. Factory-direct, GST invoice, all-India delivery.`;
  if (kind === 'bulk')
    return `Bulk ${name} direct from the manufacturer${city ? ` in ${city}` : ''}. ${bits}. Written quotation, tier pricing, GST invoice.`;
  return `Private label ${name} from ${brand}${city ? `, ${city}` : ''}: logo, labels, hang tags, packaging. ${bits}.`;
}

export async function resolveProgrammaticPage(
  slug: string[],
  locale: Locale,
): Promise<ProgrammaticPage | null> {
  if (slug.length === 0 || slug.length > 2) return null;
  // generateMetadata and the page both resolve the same URL: build it once per request.
  return resolveByKey(slug.join('/'), locale);
}

const resolveByKey = cache(async (key: string, locale: Locale): Promise<ProgrammaticPage | null> => {
  const slug = key.split('/');
  const { entries, settings } = await listEntries();
  const entry = matchEntry(slug, entries, settings);
  if (!entry) return null;

  const requested = `/${slug.join('/').toLowerCase()}`;
  const ogSubtitle = [
    entry.facts.moq ? `MOQ ${entry.facts.moq} pcs` : null,
    spanText(entry.facts.gsm, 'GSM'),
    entry.facts.leadTime ? `${spanText(entry.facts.leadTime, 'days')} lead time` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const metadata = buildMetadata({
    settings,
    locale,
    path: entry.path,
    title: entry.title,
    description: descriptionFor(entry, settings),
    image:
      settings.seo.default_og_image ??
      `/api/og?kind=category&title=${encodeURIComponent(entry.title)}&subtitle=${encodeURIComponent(ogSubtitle)}`,
    // One indexable URL per page: /hi/… and alias spellings point at the English canonical.
    canonical: locale !== 'en' || requested !== entry.path ? entry.path : null,
    hasHindi: false,
    // Pages built from the sample catalog must never be indexed.
    noindex: entry.facts.isDemo || DEMO_MODE,
    modifiedTime: entry.facts.updatedAt,
  });

  const model = await buildModel(entry, settings, locale, entries);
  return { metadata, node: <ProgrammaticLanding model={model} /> };
});
