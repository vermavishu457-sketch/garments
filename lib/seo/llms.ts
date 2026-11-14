import 'server-only';

import { getFaqs, getPublicTierInfo } from '@/lib/data/catalog';
import { getBlogPosts } from '@/lib/data/content';
import { getPublishedPage, listPublicPages, slugToPath } from '@/lib/data/pages';
import { getSiteSettings } from '@/lib/data/settings';
import type { SiteSettings } from '@/lib/data/settings-schema';
import { publicEnv, SITE_URL } from '@/lib/env';
import { localePath } from '@/lib/i18n/routing';
import { tierLabel } from '@/lib/pricing/tiers';
import { formatDate, formatINR, stripHtml } from '@/lib/utils';
import {
  configuredLocation,
  DEMO_MODE,
  getCategoryFacts,
  joinList,
  publicContact,
  sectionConfigured,
  spanText,
  type CategoryFacts,
  type ProductRow,
  type Span,
} from './catalog-facts';
import { fillBrand } from './metadata';
import { listIndexableProgrammaticPaths } from './programmatic';

/* =============================================================================
   /llms.txt (concise) and /llms-full.txt (complete): the company, what it
   makes, MOQ, prices that are PUBLIC, how to order and how to reach us — in
   plain Markdown so AI assistants can quote it accurately.

   Rules:
   · every figure comes from the catalog or site settings; nothing is invented
   · wholesale prices appear only when the admin made them public
     (catalog.b2b_price_visibility = public | range, or per-product override),
     or as the free-text note in settings.seo.public_price_note
   · placeholder brand / contact values are omitted until the admin saves real ones
   ============================================================================= */

const url = (path: string) => `${SITE_URL}${localePath('en', path)}`;
const urlHi = (path: string) => `${SITE_URL}${localePath('hi', path)}`;
const link = (label: string, path: string) => `[${label.replace(/[[\]]/g, '')}](${url(path)})`;
const oneLine = (text: string | null | undefined) => stripHtml(text).replace(/\s+/g, ' ').trim();

type BulkPrice = { range: Span | null; tiers: string | null };

/** Wholesale price of one product as far as the visibility setting allows — otherwise null. */
async function publicBulkPrice(product: ProductRow, settings: SiteSettings): Promise<BulkPrice | null> {
  if (!product.b2b_enabled) return null;
  const visibility = product.b2b_price_visibility ?? settings.catalog.b2b_price_visibility;
  if (visibility !== 'public' && visibility !== 'range') return null;
  const info = await getPublicTierInfo(product.id, product.b2b_price_visibility);
  if (info.visibility === 'public' && info.tiers.length > 0) {
    const prices = info.tiers.map((t) => Number(t.price_per_piece));
    return {
      range: { min: Math.min(...prices), max: Math.max(...prices) },
      tiers: info.tiers.map((t) => `${tierLabel(t)} pcs ${formatINR(Number(t.price_per_piece))}`).join('; '),
    };
  }
  if (info.visibility === 'range' && info.range) return { range: info.range, tiers: null };
  return null;
}

const rangeText = (range: Span) =>
  range.min === range.max ? formatINR(range.min) : `${formatINR(range.min)}–${formatINR(range.max)}`;

function categoryLine(facts: CategoryFacts, bulk: Span | null): string {
  const { category } = facts;
  const parts = [
    facts.moq ? `MOQ ${facts.moq} pieces` : null,
    facts.leadTime ? `lead time ${spanText(facts.leadTime, 'days')}` : null,
    facts.fabrics.length ? `fabrics: ${joinList(facts.fabrics, 4)}` : null,
    facts.gsm ? `${spanText(facts.gsm)} GSM` : null,
    `${facts.products.length} ${facts.products.length === 1 ? 'style' : 'styles'}`,
    facts.retailFrom !== null ? `retail from ${formatINR(facts.retailFrom)} (GST included)` : null,
    bulk ? `bulk ${rangeText(bulk)} per piece (GST extra)` : null,
  ].filter(Boolean);
  return `- ${link(category.name_en, `/products/${category.slug}`)}: ${parts.join('; ')}`;
}

function productLine(product: ProductRow, categorySlug: string, bulk: BulkPrice | null): string {
  const parts = [
    product.fabric,
    product.gsm ? `${product.gsm} GSM` : null,
    product.fit ? `${product.fit} fit` : null,
    product.sizes.length ? `sizes ${product.sizes.join(', ')}` : null,
    product.colors.length ? `${product.colors.length} colours (${joinList(product.colors, 6)})` : null,
    product.b2b_enabled ? `MOQ ${product.moq} pieces` : 'retail only',
    `lead time ${product.lead_time_days} days`,
    product.customization_available ? 'custom branding available' : null,
    product.retail_enabled && product.min_price !== null
      ? `retail price from ${formatINR(Number(product.min_price))} (GST included)`
      : null,
    bulk?.tiers
      ? `bulk price per piece, GST extra: ${bulk.tiers}`
      : bulk?.range
        ? `bulk price ${rangeText(bulk.range)} per piece (GST extra)`
        : null,
    product.hsn_code ? `HSN ${product.hsn_code}` : null,
  ].filter(Boolean);
  const summary = oneLine(product.short_description);
  return `- ${link(product.name_en, `/products/${categorySlug}/${product.slug}`)}: ${parts.join('; ')}.${summary ? ` ${summary}` : ''}`;
}

function howToOrder(settings: SiteSettings, full: boolean): string[] {
  const { commerce } = settings;
  const commerceSet = sectionConfigured(settings, 'commerce');
  const advance = commerceSet
    ? `a ${commerce.advance_percent}% advance`
    : 'the advance stated on the quotation';
  const lines = [
    '## How to order',
    '',
    `**Single pieces (retail):** choose a product on ${url('/products')}, select size and colour, add to cart, enter the delivery address and pay online. You receive an order confirmation, a GST invoice and a tracking number at dispatch.`,
    '',
    `**Bulk orders (shops, brands, schools, companies):** request a quote at ${url('/bulk-order')} with quantities per size and colour and any customization. You receive a written quotation (price per piece, GST, shipping, lead time, payment terms), can order a sample, then confirm with ${advance}. Production starts after the advance; the balance is paid before dispatch.`,
  ];
  if (full) {
    lines.push(
      '',
      'Retail steps: 1) choose product → 2) select size and colour → 3) add to cart → 4) enter address → 5) pay → 6) order confirmation → 7) production / packing → 8) dispatch → 9) tracking → 10) delivery.',
      '',
      'Bulk steps: 1) request quote → 2) receive quotation → 3) sample (optional) → 4) accept and pay advance → 5) production → 6) pay balance → 7) dispatch.',
    );
    if (commerceSet) {
      lines.push(
        '',
        `Quotations are valid for ${commerce.quote_validity_days} days.${
          commerce.sample_charge > 0
            ? ` A sample costs ${formatINR(commerce.sample_charge)}${commerce.sample_refundable_against_order ? ', adjusted against the bulk order' : ''}.`
            : ''
        }`,
      );
    }
  }
  lines.push('', `Step-by-step guide: ${url('/how-to-order')} (Hindi: ${urlHi('/how-to-order')})`);
  return lines;
}

function payments(settings: SiteSettings): string[] {
  const { bank, shipping } = settings;
  const methods: string[] = [];
  if (publicEnv.NEXT_PUBLIC_RAZORPAY_KEY_ID) {
    methods.push(
      '- UPI, debit and credit cards, netbanking and wallets (secure online payment through Razorpay)',
    );
  }
  if (bank.account_number || bank.upi_id) {
    methods.push(
      '- Bank transfer (NEFT / RTGS / IMPS / UPI) for bulk orders: account details are shown at checkout and on the proforma invoice; the buyer submits the UTR number and we verify it',
    );
  }
  if (shipping.cod_enabled) {
    methods.push(
      `- Cash on delivery for retail orders where available${
        shipping.cod_max_order > 0 ? ` (orders up to ${formatINR(shipping.cod_max_order)})` : ''
      }${shipping.cod_fee > 0 ? `, COD fee ${formatINR(shipping.cod_fee)}` : ''}`,
    );
  }
  if (methods.length === 0)
    methods.push('- The payment options available for an order are shown at checkout.');
  return [
    '## Payment methods',
    '',
    ...methods,
    '- Every order comes with a GST tax invoice.',
    '',
    `Details: ${url('/payments')}`,
  ];
}

function shippingSection(settings: SiteSettings, full: boolean): string[] {
  const { shipping, commerce } = settings;
  const lines = [
    '## Shipping and returns',
    '',
    '- Delivery across India: courier for parcels, transport for bulk cartons, with a tracking number at dispatch.',
  ];
  if (sectionConfigured(settings, 'shipping')) {
    lines.push(
      `- Ready-stock retail orders are dispatched within ${shipping.dispatch_days} working ${
        shipping.dispatch_days === 1 ? 'day' : 'days'
      }; courier transit is usually ${shipping.default_eta_min_days}–${shipping.default_eta_max_days} days.`,
    );
    if (shipping.mode === 'flat' && shipping.flat_rate > 0) {
      lines.push(`- Shipping charge for retail orders: ${formatINR(shipping.flat_rate)} per order.`);
    }
    if (shipping.free_above !== null) {
      lines.push(`- Free shipping on retail orders above ${formatINR(shipping.free_above)}.`);
    }
    if (full) {
      for (const region of shipping.regions) lines.push(`- ${region.region_en}: ${region.days}`);
    }
  }
  lines.push(
    sectionConfigured(settings, 'commerce') && commerce.return_window_days > 0
      ? `- Ready-stock retail items can be returned within ${commerce.return_window_days} days of delivery. Custom and bulk orders are made to order and are not returnable except for manufacturing defects.`
      : '- Ready-stock retail items can be returned within the return window shown at checkout. Custom and bulk orders are made to order and are not returnable except for manufacturing defects.',
  );
  lines.push(
    '',
    `Shipping: ${url('/shipping')} · Returns: ${url('/returns')} · Track an order: ${url('/track')}`,
  );
  return lines;
}

function contact(settings: SiteSettings): string[] {
  const { brand, legal } = settings;
  const c = publicContact(settings);
  const lines = ['## Contact', ''];
  // Same name, address and phone as the site footer; placeholders are never published.
  if (!settings.isPlaceholder) lines.push(`- Company: ${brand.legal_name}`);
  if (c.address) lines.push(`- Address: ${c.address}, India`);
  if (c.phone) lines.push(`- Phone: ${c.phone}`);
  if (c.whatsapp) lines.push(`- WhatsApp: ${c.whatsapp}`);
  if (c.email) lines.push(`- Email: ${c.email}`);
  if (c.hours) lines.push(`- Working hours: ${c.hours}`);
  if (legal.gstin) lines.push(`- GSTIN: ${legal.gstin}`);
  lines.push(`- Enquiry form: ${url('/contact')}`, `- Bulk quote form: ${url('/bulk-order')}`);
  return lines;
}

const KEY_PAGE_ORDER = [
  'home',
  'about',
  'factory',
  'bulk-order',
  'private-label',
  'uniforms',
  'dealership',
  'how-to-order',
  'payments',
  'shipping',
  'returns',
  'size-guide',
  'fabric-guide',
  'catalog',
  'contact',
];

async function keyPages(settings: SiteSettings, full: boolean): Promise<string[]> {
  const pages = await listPublicPages();
  const rank = (slug: string) => {
    const i = KEY_PAGE_ORDER.indexOf(slug);
    return i === -1 ? KEY_PAGE_ORDER.length : i;
  };
  const selected = pages
    .filter((p) => p.locales.includes('en') && (full || KEY_PAGE_ORDER.includes(p.slug)))
    .sort((a, b) => rank(a.slug) - rank(b.slug) || a.slug.localeCompare(b.slug));
  const lines = ['## Key pages', ''];
  for (const page of selected) {
    const view = await getPublishedPage(page.slug, 'en');
    if (!view) continue;
    const path = slugToPath(page.slug);
    const hindi = page.locales.includes('hi') ? ` (Hindi: ${urlHi(path)})` : '';
    lines.push(`- ${link(fillBrand(view.title, settings), path)}${hindi}`);
  }
  lines.push(`- ${link('All products', '/products')} (Hindi: ${urlHi('/products')})`);
  lines.push(`- ${link('Track an order', '/track')}`);
  return lines;
}

export async function buildLlmsTxt(variant: 'concise' | 'full'): Promise<string> {
  const full = variant === 'full';
  const [settings, facts] = await Promise.all([getSiteSettings(), getCategoryFacts()]);
  const { brand, legal } = settings;
  const location = configuredLocation(settings);

  // Wholesale prices, only as far as they are public.
  const bulkByProduct = new Map<string, BulkPrice>();
  await Promise.all(
    facts
      .flatMap((f) => f.products)
      .map(async (product) => {
        const price = await publicBulkPrice(product, settings);
        if (price) bulkByProduct.set(product.id, price);
      }),
  );
  const categoryBulk = (f: CategoryFacts): Span | null => {
    const ranges = f.products.map((p) => bulkByProduct.get(p.id)?.range).filter((r): r is Span => Boolean(r));
    return ranges.length
      ? { min: Math.min(...ranges.map((r) => r.min)), max: Math.max(...ranges.map((r) => r.max)) }
      : null;
  };

  const updated = facts
    .map((f) => f.updatedAt)
    .sort()
    .at(-1);
  const out: string[] = [`# ${brand.name}`, '', `> ${fillBrand(brand.description_en, settings)}`, ''];

  if (DEMO_MODE || settings.isPlaceholder) {
    out.push(
      '_Note: this website is still being set up. Brand details, products and prices below may be sample data and must not be quoted as facts._',
      '',
    );
  }

  out.push(
    `- Business type: garment manufacturer selling factory-direct — bulk (B2B) orders for retailers, wholesalers, brands, schools and corporates, plus single-piece retail sales online`,
    ...(location ? [`- Location: ${location}, India`] : []),
    '- Delivery: all India',
    ...(brand.founded_year ? [`- Established: ${brand.founded_year}`] : []),
    ...(legal.gstin ? [`- GSTIN: ${legal.gstin}`] : []),
    ...(legal.certifications.length
      ? [`- Certifications: ${legal.certifications.map((c) => c.name).join(', ')}`]
      : []),
    '- Website languages: English and Hindi',
    `- Website: ${SITE_URL}`,
    ...(updated ? [`- Catalog last updated: ${formatDate(updated, 'en', 'long')}`] : []),
    '',
  );

  if (facts.length > 0) {
    out.push('## What we manufacture', '', 'MOQ = minimum order quantity for bulk orders, per style.', '');
    for (const f of facts) out.push(categoryLine(f, categoryBulk(f)));
    out.push('');
  }

  // Price ranges: only public information.
  const priceLines: string[] = [];
  const retail = facts.filter((f) => f.retailFrom !== null);
  if (retail.length) {
    priceLines.push(
      `- Retail (single piece, GST included): from ${formatINR(Math.min(...retail.map((f) => f.retailFrom ?? 0)))}; see each product page for the current price.`,
    );
  }
  for (const f of facts) {
    const bulk = categoryBulk(f);
    if (bulk)
      priceLines.push(
        `- ${f.category.name_en}, bulk: ${rangeText(bulk)} per piece, GST extra, depending on quantity.`,
      );
  }
  if (settings.seo.public_price_note)
    priceLines.push(`- ${fillBrand(settings.seo.public_price_note, settings)}`);
  if (bulkByProduct.size === 0 && !settings.seo.public_price_note) {
    priceLines.push(
      `- Bulk prices depend on quantity, fabric and customization and are given in a written quotation: ${url('/bulk-order')}`,
    );
  }
  out.push('## Price ranges', '', ...priceLines, '');

  if (full && facts.length > 0) {
    out.push('## Products', '');
    for (const f of facts) {
      out.push(`### ${f.category.name_en}`, '');
      const intro = oneLine(f.category.summary_en ?? f.category.description);
      if (intro) out.push(intro, '');
      for (const product of f.products) {
        out.push(productLine(product, f.category.slug, bulkByProduct.get(product.id) ?? null));
      }
      out.push('');
    }
  }

  out.push(
    ...howToOrder(settings, full),
    '',
    ...payments(settings),
    '',
    ...shippingSection(settings, full),
    '',
  );
  out.push(...contact(settings), '', ...(await keyPages(settings, full)), '');

  if (full) {
    const [programmatic, posts, faqs] = await Promise.all([
      listIndexableProgrammaticPaths(),
      getBlogPosts('en', 20),
      getFaqs(['global', 'bulk-order', 'how-to-order', 'shipping', 'returns', 'private-label'], 'en'),
    ]);
    if (programmatic.length > 0) {
      out.push('## Manufacturing guides by product', '');
      for (const page of programmatic) out.push(`- ${link(page.title, page.path)}`);
      out.push('');
    }
    if (posts.length > 0) {
      out.push('## Articles', '');
      for (const post of posts) {
        out.push(
          `- ${link(post.title, `/blog/${post.slug}`)}${post.excerpt ? `: ${oneLine(post.excerpt)}` : ''}`,
        );
      }
      out.push('');
    }
    if (faqs.length > 0) {
      out.push('## Frequently asked questions', '');
      for (const faq of faqs) out.push(`**${oneLine(faq.question)}**`, '', oneLine(faq.answer), '');
    }
  } else {
    out.push('## Optional', '', `- [Complete product list, FAQs and details](${SITE_URL}/llms-full.txt)`, '');
  }

  return `${out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()}\n`;
}

export function markdownResponse(body: string): Response {
  return new Response(body, {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400',
      // llms.txt is for assistants; keep it out of the web index itself.
      'X-Robots-Tag': 'noindex',
    },
  });
}
