import { describe, expect, it } from 'vitest';
import type { FieldDef } from '@/lib/pagebuilder/define';
import { createBlock } from '@/lib/pagebuilder/registry';
import {
  HEAVY_ANIMATIONS,
  MAX_HEAVY_BLOCKS_PER_PAGE,
  blockInstanceSchema,
  type BlockInstance,
} from '@/lib/pagebuilder/types';
import {
  applyPageTranslations,
  applyTranslatable,
  collectPageTranslatables,
  collectTranslatable,
  isReservedSlug,
  isTranslatableText,
  pageSettingsSchema,
  performanceWarnings,
  protectedContent,
  setAtPath,
  settingsErrors,
  validateBlock,
  validateBlocks,
} from '@/lib/pagebuilder/validation';

/** A field set that exercises every field type the walker has to treat differently. */
const FIELDS: FieldDef[] = [
  { type: 'text', name: 'eyebrow', label: 'Eyebrow' },
  { type: 'textarea', name: 'title', label: 'Title' },
  { type: 'richtext', name: 'body', label: 'Body' },
  { type: 'url', name: 'docUrl', label: 'Document' },
  { type: 'video', name: 'videoUrl', label: 'Video' },
  { type: 'number', name: 'limit', label: 'Limit' },
  { type: 'boolean', name: 'showPhone', label: 'Phone' },
  { type: 'select', name: 'variant', label: 'Variant', options: [{ value: 'split', label: 'Split layout' }] },
  { type: 'image', name: 'image', label: 'Image' },
  { type: 'link', name: 'cta', label: 'Button' },
  { type: 'icon', name: 'icon', label: 'Icon' },
  { type: 'category', name: 'categorySlug', label: 'Category' },
  { type: 'products', name: 'productIds', label: 'Products' },
  { type: 'saved-block', name: 'savedId', label: 'Saved' },
  { type: 'html', name: 'html', label: 'HTML' },
  {
    type: 'list',
    name: 'items',
    label: 'Items',
    itemLabel: 'Item',
    titleField: 'title',
    fields: [
      { type: 'icon', name: 'icon', label: 'Icon' },
      { type: 'text', name: 'title', label: 'Title' },
      { type: 'textarea', name: 'text', label: 'Text' },
      { type: 'link', name: 'link', label: 'Link' },
    ],
  },
];

const PROPS = {
  eyebrow: 'Factory direct',
  title: 'Bulk T-shirts from {brand}',
  body: '<p>Made to order in <strong>{city}</strong>.</p>',
  docUrl: 'https://example.com/catalog.pdf',
  videoUrl: '/media/factory.mp4',
  limit: 8,
  showPhone: true,
  variant: 'split',
  image: { url: '/placeholders/factory.svg', alt: 'Stitching line', width: 1200 },
  cta: { label: 'Get a quote', href: '/bulk-order#quote' },
  icon: 'factory',
  categorySlug: 't-shirts',
  productIds: ['7b1d0a52-0c7e-4d0a-9b55-0f8a3a6d0001'],
  savedId: 'lib-1',
  html: '<div class="promo">Raw markup</div>',
  items: [
    {
      icon: 'truck',
      title: 'All-India delivery',
      text: 'By courier or transport.',
      link: { label: 'Shipping', href: '/shipping' },
    },
    { icon: 'ruler', title: '', text: '180 GSM', link: { label: '', href: '/size-guide' } },
  ],
};

describe('isTranslatableText', () => {
  it('accepts human text and rejects URLs, paths, numbers and bare tokens', () => {
    expect(isTranslatableText('Get a bulk quote')).toBe(true);
    expect(isTranslatableText('180 GSM')).toBe(true);
    expect(isTranslatableText('<p>Hello</p>')).toBe(true);
    expect(isTranslatableText('')).toBe(false);
    expect(isTranslatableText('   ')).toBe(false);
    expect(isTranslatableText('https://example.com/a')).toBe(false);
    expect(isTranslatableText('/bulk-order#quote')).toBe(false);
    expect(isTranslatableText('#quote')).toBe(false);
    expect(isTranslatableText('mailto:sales@example.com')).toBe(false);
    expect(isTranslatableText('+91 98765 43210')).toBe(false);
    expect(isTranslatableText('{brand}')).toBe(false);
    expect(isTranslatableText('<br />')).toBe(false);
    expect(isTranslatableText(42)).toBe(false);
    expect(isTranslatableText(null)).toBe(false);
  });
});

describe('collectTranslatable', () => {
  const collected = collectTranslatable(PROPS, FIELDS);

  it('collects text, textarea, rich text, link labels, image alt and list items', () => {
    expect(collected).toEqual({
      eyebrow: 'Factory direct',
      title: 'Bulk T-shirts from {brand}',
      body: '<p>Made to order in <strong>{city}</strong>.</p>',
      'image.alt': 'Stitching line',
      'cta.label': 'Get a quote',
      'items.0.title': 'All-India delivery',
      'items.0.text': 'By courier or transport.',
      'items.0.link.label': 'Shipping',
      'items.1.text': '180 GSM',
    });
  });

  it('never includes URLs, hrefs, ids, icon names, select values, numbers or raw HTML', () => {
    const values = Object.values(collected);
    const keys = Object.keys(collected);
    for (const forbidden of [
      PROPS.docUrl,
      PROPS.videoUrl,
      PROPS.cta.href,
      PROPS.image.url,
      PROPS.icon,
      PROPS.categorySlug,
      PROPS.productIds[0],
      PROPS.savedId,
      PROPS.variant,
      PROPS.html,
      'truck',
      '/shipping',
    ]) {
      expect(values).not.toContain(forbidden);
    }
    expect(
      keys.some((k) => /href|url|icon|html|variant|categorySlug|productIds|savedId|limit/i.test(k)),
    ).toBe(false);
  });

  it('tolerates missing or malformed props', () => {
    expect(collectTranslatable(undefined, FIELDS)).toEqual({});
    expect(collectTranslatable({ items: 'not-a-list', cta: 'nope', image: null, title: 7 }, FIELDS)).toEqual(
      {},
    );
    expect(collectTranslatable({ items: [null, 'x', { title: 'Ok' }] }, FIELDS)).toEqual({
      'items.2.title': 'Ok',
    });
  });
});

describe('applyTranslatable', () => {
  it('writes translations back at the same paths and leaves everything else untouched', () => {
    const hindi = applyTranslatable(PROPS, FIELDS, {
      eyebrow: 'सीधे फैक्ट्री से',
      'cta.label': 'कोटेशन पाएं',
      'image.alt': 'सिलाई लाइन',
      'items.0.title': 'पूरे भारत में डिलीवरी',
      'items.1.text': '180 GSM',
      // keys the collector would never produce are ignored, even if a model returned them
      'cta.href': '/hacked',
      icon: 'कारखाना',
      'items.0.icon': 'ट्रक',
      html: '<script>alert(1)</script>',
      unknown: 'x',
    }) as typeof PROPS;

    expect(hindi.eyebrow).toBe('सीधे फैक्ट्री से');
    expect(hindi.cta).toEqual({ label: 'कोटेशन पाएं', href: '/bulk-order#quote' });
    expect(hindi.image).toEqual({ url: '/placeholders/factory.svg', alt: 'सिलाई लाइन', width: 1200 });
    expect(hindi.items[0]).toEqual({
      icon: 'truck',
      title: 'पूरे भारत में डिलीवरी',
      text: 'By courier or transport.',
      link: { label: 'Shipping', href: '/shipping' },
    });
    expect(hindi.icon).toBe('factory');
    expect(hindi.html).toBe(PROPS.html);
    expect(hindi.title).toBe(PROPS.title); // not in the map → unchanged
    expect(hindi).not.toHaveProperty('unknown');
    // the source object is not mutated
    expect(PROPS.eyebrow).toBe('Factory direct');
    expect(PROPS.items[0]!.title).toBe('All-India delivery');
  });

  it('ignores empty translations', () => {
    const result = applyTranslatable(PROPS, FIELDS, { eyebrow: '   ' });
    expect(result.eyebrow).toBe('Factory direct');
  });

  it('setAtPath handles nested objects and arrays immutably', () => {
    const source = { a: { b: [{ c: 1 }, { c: 2 }] } };
    const next = setAtPath(source, 'a.b.1.c', 9) as typeof source;
    expect(next).toEqual({ a: { b: [{ c: 1 }, { c: 9 }] } });
    expect(source.a.b[1]!.c).toBe(2);
    expect(next.a.b[0]).toBe(source.a.b[0]);
  });
});

describe('page-level translation helpers (real block definitions)', () => {
  const hero = createBlock('hero', {
    title: 'Custom uniforms',
    primaryCta: { label: 'Get a bulk quote', href: '/bulk-order#quote' },
    points: [{ text: 'Made to order' }],
  });
  const faq = createBlock('faq', {
    source: 'custom',
    items: [{ question: 'What is the MOQ?', answer: 'It depends on the product.' }],
  });
  const unknown = blockInstanceSchema.parse({
    id: 'x1',
    type: 'does-not-exist',
    props: { title: 'Skip me' },
  });

  it('keys strings by block id and path, and skips unknown block types', () => {
    const fields = collectPageTranslatables([hero, faq, unknown]);
    expect(fields[`${hero.id}::title`]).toBe('Custom uniforms');
    expect(fields[`${hero.id}::primaryCta.label`]).toBe('Get a bulk quote');
    expect(fields[`${hero.id}::points.0.text`]).toBe('Made to order');
    expect(fields[`${faq.id}::items.0.question`]).toBe('What is the MOQ?');
    expect(Object.keys(fields).some((key) => key.startsWith('x1::'))).toBe(false);
    expect(Object.values(fields)).not.toContain('/bulk-order#quote');
    expect(Object.values(fields)).not.toContain('custom');
  });

  it('applies a translation map back to the right blocks', () => {
    const translated = applyPageTranslations([hero, faq, unknown], {
      [`${hero.id}::title`]: 'कस्टम यूनिफॉर्म',
      [`${faq.id}::items.0.answer`]: 'यह प्रोडक्ट पर निर्भर करता है।',
    });
    expect(translated[0]!.props.title).toBe('कस्टम यूनिफॉर्म');
    expect(translated[0]!.id).toBe(hero.id);
    expect((translated[0]!.props.primaryCta as { href: string }).href).toBe('/bulk-order#quote');
    expect((translated[1]!.props.items as Array<{ question: string; answer: string }>)[0]).toEqual({
      question: 'What is the MOQ?',
      answer: 'यह प्रोडक्ट पर निर्भर करता है।',
    });
    expect(translated[2]).toBe(unknown);
    expect(hero.props.title).toBe('Custom uniforms');
  });
});

describe('block validation', () => {
  it('accepts a freshly created block and flags broken props, animations and unknown types', () => {
    const hero = createBlock('hero');
    expect(validateBlock(hero)).toEqual([]);

    const badProps: BlockInstance = { ...hero, props: { ...hero.props, variant: 'nope' } };
    expect(validateBlock(badProps).map((i) => i.path)).toContain('variant');

    const badAnimation: BlockInstance = { ...hero, animation: 'counter' };
    expect(validateBlock(badAnimation).map((i) => i.path)).toEqual(['@animation']);

    const unknown = blockInstanceSchema.parse({ id: 'u', type: 'nope' });
    expect(validateBlock(unknown)[0]!.path).toBe('');

    expect(Object.keys(validateBlocks([hero, badProps, { ...unknown, id: 'u2' }]))).toEqual([hero.id, 'u2']);
  });

  it('exposes raw HTML fields / admin-only blocks as protected content', () => {
    expect(protectedContent(createBlock('heading'))).toBeNull();
  });
});

describe('performanceWarnings', () => {
  const heading = (id: string, patch: Partial<BlockInstance> = {}): BlockInstance => ({
    ...createBlock('heading', { title: id }),
    id,
    animation: 'none',
    ...patch,
  });

  it('is quiet for a simple page', () => {
    expect(performanceWarnings([heading('a'), heading('b', { animation: 'fade-up' })])).toEqual([]);
  });

  it('warns when too many blocks use heavy animations (desktop-visible only)', () => {
    const heavy = HEAVY_ANIMATIONS[0]!;
    const blocks = [
      heading('first'),
      ...Array.from({ length: MAX_HEAVY_BLOCKS_PER_PAGE + 1 }, (_, i) =>
        heading(`h${i}`, { animation: heavy }),
      ),
    ];
    const codes = performanceWarnings(blocks).map((w) => w.code);
    expect(codes).toContain('heavy-animations');

    const hiddenOnDesktop = blocks.map((b, i) =>
      i === 1 ? { ...b, visibility: { desktop: false, mobile: true } } : b,
    );
    expect(performanceWarnings(hiddenOnDesktop).map((w) => w.code)).not.toContain('heavy-animations');
  });

  it('warns when the first visible block animates in', () => {
    const warnings = performanceWarnings([heading('a', { animation: 'fade-up' }), heading('b')]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ code: 'first-block-animation', blockIds: ['a'] });
    expect(performanceWarnings([heading('a', { animation: 'parallax' })])).toEqual([]);
    // a hidden first block does not count – the next visible one does
    const hiddenFirst = [
      heading('a', { animation: 'fade-up', visibility: { desktop: false, mobile: false } }),
      heading('b'),
    ];
    expect(performanceWarnings(hiddenFirst)).toEqual([]);
  });

  it('warns about too many media-heavy blocks and images without alt text', () => {
    const heroes = Array.from({ length: 13 }, (_, i) => ({
      ...createBlock('hero'),
      id: `hero${i}`,
      animation: 'none' as const,
    }));
    expect(performanceWarnings(heroes).map((w) => w.code)).toContain('media-heavy');

    const noAlt = {
      ...createBlock('hero', { image: { url: '/x.jpg', alt: '' } }),
      id: 'noalt',
      animation: 'none' as const,
    };
    const warning = performanceWarnings([noAlt]).find((w) => w.code === 'missing-alt');
    expect(warning?.blockIds).toEqual(['noalt']);
    const noImage = {
      ...createBlock('hero', { image: { url: '', alt: '' } }),
      id: 'noimg',
      animation: 'none' as const,
    };
    expect(performanceWarnings([noImage]).some((w) => w.code === 'missing-alt')).toBe(false);
  });
});

describe('page settings', () => {
  const valid = { title: 'About us', slug: 'about-us' };

  it('validates title, slug and canonical for publishing', () => {
    expect(pageSettingsSchema.safeParse(valid).success).toBe(true);
    expect(pageSettingsSchema.safeParse({ ...valid, slug: 'landing/summer-2026' }).success).toBe(true);
    expect(pageSettingsSchema.safeParse({ ...valid, canonical: '/original' }).success).toBe(true);
    for (const slug of ['', 'About Us', 'about_us', '-about', 'about-', 'a//b', '/about']) {
      expect(pageSettingsSchema.safeParse({ ...valid, slug }).success, slug).toBe(false);
    }
    expect(pageSettingsSchema.safeParse({ ...valid, title: '  ' }).success).toBe(false);
    expect(pageSettingsSchema.safeParse({ ...valid, canonical: 'javascript:alert(1)' }).success).toBe(false);
  });

  it('reports one message per field', () => {
    const errors = settingsErrors(pageSettingsSchema.parse(valid));
    expect(errors).toEqual({});
    const broken = settingsErrors({ ...pageSettingsSchema.parse(valid), title: '', slug: 'Bad Slug' });
    expect(Object.keys(broken).sort()).toEqual(['slug', 'title']);
  });

  it('knows which addresses belong to real routes', () => {
    expect(isReservedSlug('admin')).toBe(true);
    expect(isReservedSlug('products/t-shirts')).toBe(true);
    expect(isReservedSlug('preview')).toBe(true);
    expect(isReservedSlug('summer-uniforms')).toBe(false);
    expect(isReservedSlug('landing/products')).toBe(false);
  });
});
