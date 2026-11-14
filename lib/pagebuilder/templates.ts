/**
 * Page templates for "New page" (isomorphic).
 *
 * A template is just a starting list of existing block types with neutral,
 * clearly-editable copy. Nothing here states a price, a number, a client or a
 * certification – those must come from the business, never from a template.
 * `{brand}` / `{city}` tokens are filled from Site settings when the page renders.
 */
import { uid } from '@/lib/utils';
import { createBlock, getBlockDefinition } from './registry';
import type { AnimationPreset, BlockInstance, BlockStyle } from './types';

type Draft = {
  type: string;
  props: Record<string, unknown>;
  options?: { animation?: AnimationPreset; style?: Partial<BlockStyle> };
};

const block = (type: string, props: Record<string, unknown>, options?: Draft['options']): Draft => ({
  type,
  props,
  options,
});

export type PageTemplate = {
  id: string;
  label: string;
  description: string;
  /** stored in pages.template */
  build: (title: string) => Draft[];
};

const EDIT_NOTE = 'Replace this text with your own.';

export const PAGE_TEMPLATES: PageTemplate[] = [
  {
    id: 'landing',
    label: 'Landing page',
    description: 'Hero, reasons to buy, how it works, featured products, FAQ and a quote form.',
    build: (title) => [
      block('hero', {
        variant: 'image',
        size: 'compact',
        eyebrow: '{brand}',
        title,
        subtitle: `One or two sentences that say what this page offers and who it is for. ${EDIT_NOTE}`,
        primaryCta: { label: 'Get a bulk quote', href: '#quote' },
        secondaryCta: { label: 'Browse catalog', href: '/products' },
      }),
      block('feature-grid', {
        eyebrow: 'Why {brand}',
        title: 'Made by the manufacturer',
        intro: `Three or four short reasons a buyer should choose you. ${EDIT_NOTE}`,
        columns: '3',
        items: [
          { icon: 'factory', title: 'Made to order', text: 'Describe how you manufacture to order.' },
          { icon: 'palette', title: 'Custom & private label', text: 'Describe the customisation you offer.' },
          { icon: 'truck', title: 'All-India delivery', text: 'Describe how and where you deliver.' },
        ],
      }),
      block('steps', {
        eyebrow: 'How it works',
        title: 'From enquiry to dispatch',
        layout: 'row',
        steps: [
          {
            icon: 'message-circle',
            title: 'Share your requirement',
            text: 'Product, quantity, sizes and branding.',
          },
          { icon: 'receipt', title: 'Get a quote', text: 'We reply with price, MOQ and lead time.' },
          {
            icon: 'clipboard-check',
            title: 'Approve the sample',
            text: 'Confirm fabric, fit and print before production.',
          },
          {
            icon: 'truck',
            title: 'Production & dispatch',
            text: 'We manufacture, check and ship your order.',
          },
        ],
      }),
      block('product-grid', { eyebrow: 'Catalog', title: 'Popular products', source: 'featured', limit: 8 }),
      block('faq', { eyebrow: 'FAQ', title: 'Questions buyers ask', source: 'library', scope: 'global' }),
      block(
        'quote-form',
        {
          eyebrow: 'Bulk order',
          title: 'Request a quote',
          intro: 'Tell us what you need and we will reply with a quote.',
        },
        { style: { anchor: 'quote', background: 'tint' } },
      ),
    ],
  },
  {
    id: 'product-landing',
    label: 'Product-type landing page',
    description:
      'For one product type (e.g. “Custom T-shirt manufacturer”): intro, products from a category, MOQ table, FAQ, quote form.',
    build: (title) => [
      block('hero', {
        variant: 'split',
        size: 'compact',
        eyebrow: 'Manufacturer in {city}',
        title,
        subtitle: `Say what you make, for whom, and what can be customised. ${EDIT_NOTE}`,
        primaryCta: { label: 'Get a bulk quote', href: '#quote' },
        secondaryCta: { label: 'See products', href: '#products' },
      }),
      block('image-text', {
        eyebrow: 'What we make',
        title: 'Fabric, fit and finish',
        body: `<p>Describe the fabrics, GSM options, sizes, colours, printing and embroidery you offer for this product. ${EDIT_NOTE}</p>`,
        bullets: [
          { text: 'Fabric and GSM options' },
          { text: 'Sizes and fits' },
          { text: 'Branding options' },
        ],
        imagePosition: 'right',
      }),
      block(
        'product-grid',
        {
          eyebrow: 'Catalog',
          title: 'Products in this range',
          intro: 'Choose the category to show in the block settings.',
          source: 'category',
          limit: 8,
        },
        { style: { anchor: 'products' } },
      ),
      block('pricing-table', {
        eyebrow: 'MOQ',
        title: 'Minimum order quantity',
        intro: 'Minimum quantities come from your category settings.',
        source: 'categories',
      }),
      block('steps', {
        eyebrow: 'How it works',
        title: 'How to place a bulk order',
        layout: 'row',
        steps: [
          {
            icon: 'message-circle',
            title: 'Send your requirement',
            text: 'Quantity, sizes, colours, branding.',
          },
          { icon: 'receipt', title: 'Receive a quote', text: 'Price, MOQ and lead time for your order.' },
          {
            icon: 'clipboard-check',
            title: 'Approve a sample',
            text: 'Check quality before production starts.',
          },
          { icon: 'package', title: 'Production & delivery', text: 'Manufactured, checked and dispatched.' },
        ],
      }),
      block('faq', { eyebrow: 'FAQ', title: 'Common questions', source: 'library', scope: 'bulk-order' }),
      block(
        'quote-form',
        {
          eyebrow: 'Bulk order',
          title: 'Request a quote',
          intro: 'Share your requirement and we will get back to you.',
        },
        { style: { anchor: 'quote', background: 'tint' } },
      ),
    ],
  },
  {
    id: 'article',
    label: 'Blog-style article',
    description: 'A headline with “last updated”, long-form text and a call to action.',
    build: (title) => [
      block('heading', {
        eyebrow: 'Guide',
        title,
        text: `A one-paragraph summary of what the reader will learn. ${EDIT_NOTE}`,
        level: 'h1',
        showUpdated: true,
      }),
      block('rich-text', {
        width: 'narrow',
        html: [
          '<h2>First section heading</h2>',
          `<p>Write the article here. Use headings to break up the text, short paragraphs and lists. ${EDIT_NOTE}</p>`,
          '<h2>Second section heading</h2>',
          '<ul><li>First point</li><li>Second point</li><li>Third point</li></ul>',
          '<h2>Summary</h2>',
          '<p>Close with the key takeaway and what the reader should do next.</p>',
        ].join(''),
      }),
      block('cta-banner', {
        title: 'Planning a bulk order?',
        text: 'Tell us what you need and we will reply with a quote.',
        primaryCta: { label: 'Get a bulk quote', href: '/bulk-order#quote' },
      }),
    ],
  },
  {
    id: 'policy',
    label: 'Policy page',
    description: 'Plain legal / policy text with a “last updated” date.',
    build: (title) => [
      block('heading', { title, level: 'h1', showUpdated: true }),
      block('rich-text', {
        width: 'narrow',
        html: [
          '<h2>1. Scope</h2>',
          `<p>Explain what this policy covers. ${EDIT_NOTE}</p>`,
          '<h2>2. Details</h2>',
          '<p>Write the policy in simple language. Have it reviewed before publishing.</p>',
          '<h2>3. Contact</h2>',
          '<p>Questions about this policy: {email} · {phone}</p>',
        ].join(''),
      }),
    ],
  },
  {
    id: 'blank',
    label: 'Blank page',
    description: 'Just a heading. Add sections yourself.',
    build: (title) => [block('heading', { title, level: 'h1' })],
  },
];

export function getPageTemplate(id: string): PageTemplate | undefined {
  return PAGE_TEMPLATES.find((template) => template.id === id);
}

/** Blocks for a new page. Block types that are not registered (yet) are skipped. */
export function buildTemplateBlocks(templateId: string, title: string): BlockInstance[] {
  const template = getPageTemplate(templateId) ?? getPageTemplate('blank')!;
  const blocks: BlockInstance[] = [];
  for (const draft of template.build(title)) {
    if (!getBlockDefinition(draft.type)) continue;
    const created = createBlock(draft.type, draft.props);
    blocks.push({
      ...created,
      id: uid('blk'),
      animation: draft.options?.animation ?? created.animation,
      style: { ...created.style, ...(draft.options?.style ?? {}) },
    });
  }
  // The first block carries the LCP element: it never gets an entry animation.
  const first = blocks[0];
  if (first && first.animation !== 'parallax') first.animation = 'none';
  return blocks;
}
