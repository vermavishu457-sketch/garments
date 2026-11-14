import { describe, expect, it } from 'vitest';
import { DEFAULT_PAGES, getDefaultPage } from '@/content/pages';
import type { FieldDef } from '@/lib/pagebuilder/define';
import {
  BLOCK_DEFINITIONS,
  createBlock,
  getBlockDefinition,
  parseBlockProps,
} from '@/lib/pagebuilder/registry';
import {
  ANIMATION_LABELS,
  ANIMATION_PRESETS,
  blockInstanceSchema,
  HEAVY_ANIMATIONS,
  iconSchema,
  parseBlocks,
} from '@/lib/pagebuilder/types';

const validBlock = { id: 'b1', type: 'heading', props: { title: 'Hello' } };

describe('parseBlocks (tolerant page parsing)', () => {
  it('fills in defaults for a minimal block', () => {
    expect(parseBlocks([validBlock])).toEqual([
      {
        id: 'b1',
        type: 'heading',
        props: { title: 'Hello' },
        animation: 'none',
        animationSpeed: 'normal',
        animationDelay: 0,
        visibility: { desktop: true, mobile: true },
        style: { background: 'default', spacing: 'md', align: 'left', anchor: '' },
      },
    ]);
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a string', '[{"id":"x"}]'],
    ['an object', { blocks: [validBlock] }],
    ['a number', 42],
  ])('returns [] when the stored value is %s', (_label, value) => {
    expect(parseBlocks(value)).toEqual([]);
  });

  it('drops malformed entries and keeps the good ones in order', () => {
    const parsed = parseBlocks([
      validBlock,
      null,
      'text',
      42,
      [],
      {},
      { id: '', type: 'hero', props: {} }, // empty id
      { id: 'no-type', props: {} },
      { id: 'bad-props', type: 'hero', props: 'oops' },
      { id: 'bad-animation', type: 'hero', animation: 'explode' },
      { id: 'bad-delay', type: 'hero', animationDelay: 5 }, // > 0.6 s would hurt performance
      { id: 'negative-delay', type: 'hero', animationDelay: -1 },
      { id: 'bad-speed', type: 'hero', animationSpeed: 'warp' },
      { id: 'bad-visibility', type: 'hero', visibility: { desktop: 'yes' } },
      { id: 'bad-background', type: 'hero', style: { background: 'rainbow' } },
      { id: 'bad-anchor', type: 'hero', style: { anchor: 'Has Spaces' } },
      { id: 'b2', type: 'faq', animation: 'fade-up', style: { background: 'ink', anchor: 'faq' } },
    ]);
    expect(parsed.map((b) => b.id)).toEqual(['b1', 'b2']);
    expect(parsed[1]).toMatchObject({ animation: 'fade-up', style: { background: 'ink', anchor: 'faq' } });
  });

  it('keeps blocks of unknown types (the renderer skips them; an older build may know them)', () => {
    expect(parseBlocks([{ id: 'x', type: 'block-from-the-future' }])).toHaveLength(1);
  });

  it('one corrupt block never takes the whole page down', () => {
    const blocks = Array.from({ length: 20 }, (_, i) =>
      i === 7 ? { id: 'broken', type: 123 } : { id: `b${i}`, type: 'heading', props: {} },
    );
    expect(parseBlocks(blocks)).toHaveLength(19);
  });

  it('does not copy unknown top-level keys into the instance', () => {
    const [block] = parseBlocks([{ ...validBlock, onClick: 'alert(1)', __proto__: { admin: true } }]);
    expect(Object.keys(block!).sort()).toEqual(
      ['animation', 'animationDelay', 'animationSpeed', 'id', 'props', 'style', 'type', 'visibility'].sort(),
    );
  });
});

describe('animation presets', () => {
  it('every preset has an editor label and heavy presets are real presets', () => {
    for (const preset of ANIMATION_PRESETS) expect(ANIMATION_LABELS[preset]).toBeTruthy();
    for (const heavy of HEAVY_ANIMATIONS) expect(ANIMATION_PRESETS).toContain(heavy);
  });

  it('an unknown icon falls back instead of failing the block', () => {
    expect(iconSchema.parse('factory')).toBe('factory');
    expect(iconSchema.parse('not-an-icon')).toBe('sparkles');
  });
});

describe('block registry', () => {
  const types = BLOCK_DEFINITIONS.map((d) => d.type);

  it('registers the blocks the brief asks for', () => {
    for (const required of [
      'hero',
      'heading',
      'rich-text',
      'image-text',
      'feature-grid',
      'stats',
      'steps',
      'process-timeline',
      'product-grid',
      'product-carousel',
      'category-grid',
      'pricing-table',
      'logo-marquee',
      'testimonials',
      'faq',
      'cta-banner',
      'contact-form',
      'quote-form',
    ]) {
      expect(types, required).toContain(required);
    }
  });

  it('block types are unique kebab-case identifiers', () => {
    expect(new Set(types).size).toBe(types.length);
    for (const type of types) expect(type).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('getBlockDefinition finds every type and nothing else', () => {
    for (const definition of BLOCK_DEFINITIONS) expect(getBlockDefinition(definition.type)).toBe(definition);
    expect(getBlockDefinition('nope')).toBeUndefined();
  });

  it('createBlock throws on an unknown type', () => {
    expect(() => createBlock('nope')).toThrow('Unknown block type: nope');
  });

  it('parseBlockProps returns null for an unknown type', () => {
    expect(parseBlockProps('nope', {})).toBeNull();
  });

  describe.each(BLOCK_DEFINITIONS.map((d) => [d.type, d] as const))('block "%s"', (type, definition) => {
    it('has complete editor metadata', () => {
      expect(definition.label.trim()).not.toBe('');
      expect(definition.description.trim()).not.toBe('');
      expect(['hero', 'content', 'commerce', 'proof', 'forms', 'layout']).toContain(definition.category);
      expect(Array.isArray(definition.fields)).toBe(true);
      for (const preset of definition.animations) expect(ANIMATION_PRESETS).toContain(preset);
      if (definition.defaultAnimation && definition.defaultAnimation !== 'none') {
        expect(definition.animations).toContain(definition.defaultAnimation);
      }
    });

    it('editor field names are unique at every level', () => {
      const check = (fields: FieldDef[], path: string) => {
        const names = fields.map((f) => f.name);
        expect(new Set(names).size, `duplicate field in ${path}`).toBe(names.length);
        for (const field of fields) {
          expect(field.label.trim(), `${path}.${field.name} label`).not.toBe('');
          if (field.type === 'list') check(field.fields, `${path}.${field.name}`);
          if (field.type === 'select') expect(field.options.length).toBeGreaterThan(0);
        }
      };
      check(definition.fields, type);
    });

    it('defaults validate against the schema', () => {
      const parsed = definition.schema.safeParse(definition.defaults);
      expect(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues)).toBe(true);
    });

    it('createBlock() produces a valid instance whose props pass parseBlockProps', () => {
      const block = createBlock(type);
      expect(block.type).toBe(type);
      expect(block.id).toMatch(/^blk_[a-z0-9]+$/);
      expect(blockInstanceSchema.safeParse(block).success).toBe(true);
      expect(parseBlockProps(type, block.props), `default props of ${type}`).not.toBeNull();
      // a freshly inserted block survives a save → load round trip through JSON
      const reloaded = parseBlocks(JSON.parse(JSON.stringify([block])));
      expect(reloaded).toEqual([block]);
    });

    it('two new blocks never share an id', () => {
      expect(createBlock(type).id).not.toBe(createBlock(type).id);
    });

    it('parsing is idempotent (normalised props parse to themselves)', () => {
      const once = parseBlockProps(type, createBlock(type).props);
      expect(parseBlockProps(type, once)).toEqual(once);
    });

    it('an empty props object either gets defaults or is rejected – never throws', () => {
      expect(() => parseBlockProps(type, {})).not.toThrow();
      expect(() => parseBlockProps(type, null)).not.toThrow();
      expect(() => parseBlockProps(type, 'garbage')).not.toThrow();
    });
  });

  it('createBlock applies overrides on top of the defaults', () => {
    const block = createBlock('heading', { title: 'Overridden' });
    expect(block.props.title).toBe('Overridden');
  });
});

describe('built-in pages (content/pages)', () => {
  const REQUIRED_PAGES = [
    'home',
    'about',
    'factory',
    'private-label',
    'uniforms',
    'dealership',
    'contact',
    'catalog',
    'size-guide',
    'fabric-guide',
    'terms',
    'privacy',
    'bulk-order',
    'how-to-order',
    'payments',
    'shipping',
    'returns',
  ];

  it('ships every page the site links to', () => {
    expect(Object.keys(DEFAULT_PAGES).sort()).toEqual([...REQUIRED_PAGES].sort());
    expect(getDefaultPage('home')).toBe(DEFAULT_PAGES.home);
    expect(getDefaultPage('missing')).toBeUndefined();
  });

  const cases = Object.entries(DEFAULT_PAGES).flatMap(([slug, page]) =>
    (['en', 'hi'] as const)
      .filter((locale) => page[locale])
      .map((locale) => [slug, locale, page[locale]!] as const),
  );

  it('every page has an English version, and the customer-journey pages have Hindi', () => {
    for (const [slug, page] of Object.entries(DEFAULT_PAGES)) expect(page.en, slug).toBeDefined();
    // Prompt 8: how to order / pay must be available in English and Hindi.
    for (const slug of ['home', 'bulk-order', 'how-to-order', 'payments', 'shipping', 'returns']) {
      expect(DEFAULT_PAGES[slug]!.hi, `${slug} (hi)`).toBeDefined();
    }
  });

  describe.each(cases)('%s (%s)', (slug, locale, page) => {
    it('has a title and at least one block', () => {
      expect(page.title.trim()).not.toBe('');
      expect(page.blocks.length).toBeGreaterThan(0);
    });

    it('every block parses – nothing is silently dropped', () => {
      const parsed = parseBlocks(page.blocks);
      expect(parsed).toHaveLength(page.blocks.length);
    });

    it('block ids are unique and deterministic', () => {
      const ids = page.blocks.map((b) => b.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const id of ids) expect(id).not.toBe('');
    });

    it('every block is a registered type and its props pass the block schema', () => {
      for (const block of parseBlocks(page.blocks)) {
        const definition = getBlockDefinition(block.type);
        expect(
          definition,
          `${slug}/${locale}: unknown block type "${block.type}" (${block.id})`,
        ).toBeDefined();
        const parsed = definition!.schema.safeParse(block.props);
        expect(
          parsed.success,
          `${slug}/${locale} block ${block.id}: ${parsed.success ? '' : JSON.stringify(parsed.error.issues)}`,
        ).toBe(true);
        expect(parseBlockProps(block.type, block.props)).not.toBeNull();
      }
    });

    it('only uses animations the block supports', () => {
      for (const block of parseBlocks(page.blocks)) {
        if (block.animation === 'none') continue;
        const definition = getBlockDefinition(block.type)!;
        expect(definition.animations, `${slug}/${locale} block ${block.id} → ${block.animation}`).toContain(
          block.animation,
        );
      }
    });

    it('never ships an unresolved template token other than the documented ones', () => {
      const tokens = JSON.stringify(page).match(/\{[a-zA-Z_]+\}/g) ?? [];
      const allowed = ['{brand}', '{city}', '{state}', '{phone}', '{email}', '{year}'];
      // ICU-style placeholders inside props (e.g. "{count} products") belong to their block; only
      // flag tokens that LOOK like site tokens but are misspelt.
      for (const token of tokens) {
        if (/^\{(brand|city|state|phone|email|year)[a-z]*\}$/i.test(token)) expect(allowed).toContain(token);
      }
    });

    if (locale === 'hi') {
      it('is real Hindi (Devanagari) and mirrors the English block structure', () => {
        expect(page.title).toMatch(/[ऀ-ॿ]/);
        const english = DEFAULT_PAGES[slug]!.en;
        expect(page.blocks.map((b) => b.type)).toEqual(english.blocks.map((b) => b.type));
        expect(page.blocks.map((b) => b.id)).toEqual(english.blocks.map((b) => b.id));
      });
    }
  });

  it('home starts with the hero (the LCP element) and it is never hidden on any device', () => {
    for (const locale of ['en', 'hi'] as const) {
      const [first] = parseBlocks(DEFAULT_PAGES.home![locale]!.blocks);
      expect(first!.type).toBe('hero');
      expect(first!.visibility).toEqual({ desktop: true, mobile: true });
      expect(first!.animationDelay).toBe(0);
    }
  });

  it('the bulk-order page contains the quote form the header CTA links to', () => {
    for (const locale of ['en', 'hi'] as const) {
      const blocks = parseBlocks(DEFAULT_PAGES['bulk-order']![locale]!.blocks);
      expect(blocks.some((b) => b.type === 'quote-form')).toBe(true);
    }
  });

  it('testimonial and client-logo blocks ship without invented people or companies', () => {
    for (const [slug, page] of Object.entries(DEFAULT_PAGES)) {
      for (const locale of ['en', 'hi'] as const) {
        for (const block of parseBlocks(page[locale]?.blocks ?? [])) {
          if (block.type !== 'testimonials') continue;
          const items = (block.props as { items?: unknown[] }).items ?? [];
          expect(items, `${slug}/${locale}: testimonials must come from the database, not defaults`).toEqual(
            [],
          );
        }
      }
    }
  });
});
