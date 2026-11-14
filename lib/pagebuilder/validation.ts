/**
 * Page-builder validation + prop walkers (pure, isomorphic – used by the editor,
 * the server actions and the unit tests).
 *
 *  · page settings schemas (lenient for autosaved drafts, strict for Publish)
 *  · per-block validation against the block's Zod schema
 *  · the performance warning shown in the editor
 *  · walkers driven by a block's `fields`: translatable strings, images, html
 */
import { z } from 'zod';
import type { FieldDef } from './define';
import { getBlockDefinition } from './registry';
import { HEAVY_ANIMATIONS, MAX_HEAVY_BLOCKS_PER_PAGE, type BlockInstance } from './types';

/* ---- page settings ------------------------------------------------------------ */

export const SEO_TITLE_MAX = 60;
export const SEO_DESCRIPTION_MAX = 160;
export const MAX_BLOCKS_PER_PAGE = 80;

/** First path segments owned by real routes – a CMS page must never shadow them. */
export const RESERVED_SLUGS = [
  'admin',
  'account',
  'api',
  'auth',
  'login',
  'signup',
  'otp',
  'forgot-password',
  'reset-password',
  'products',
  'product',
  'categories',
  'collections',
  'cart',
  'checkout',
  'order',
  'orders',
  'quote',
  'quotes',
  'track',
  'blog',
  'search',
  'preview',
  'dev',
  'en',
  'hi',
  'sitemap',
  'robots',
] as const;

const SLUG_PATTERN = /^[a-z0-9]+([-/][a-z0-9]+)*$/;

export const slugSchema = z
  .string()
  .trim()
  .min(1, 'Slug is required')
  .max(120, 'Slug is too long')
  .regex(SLUG_PATTERN, 'Use lowercase letters, numbers and hyphens (for example: summer-uniforms)');

export function isReservedSlug(slug: string): boolean {
  const first = slug.split('/')[0] ?? '';
  return (RESERVED_SLUGS as readonly string[]).includes(first);
}

const schemaTogglesSchema = z
  .object({
    faq: z.boolean().default(true),
    breadcrumb: z.boolean().default(true),
    howto: z.boolean().default(false),
  })
  .default({});

const canonicalSchema = z
  .string()
  .trim()
  .max(600)
  .refine((v) => v === '' || v.startsWith('/') || /^https?:\/\//i.test(v), {
    message: 'Use a path starting with / or a full https:// URL',
  });

/** What the editor autosaves: may be half-typed, so nothing is required yet. */
export const draftSettingsSchema = z.object({
  title: z.string().max(160).default(''),
  slug: z.string().max(120).default(''),
  seoTitle: z.string().max(160).default(''),
  seoDescription: z.string().max(400).default(''),
  ogImage: z.string().max(600).default(''),
  canonical: z.string().max(600).default(''),
  noindex: z.boolean().default(false),
  schemaToggles: schemaTogglesSchema,
  /** true while an AI translation is waiting for a human review (blocks Publish) */
  translationPending: z.boolean().default(false),
});

/** Strict version applied on Publish. */
export const pageSettingsSchema = draftSettingsSchema.extend({
  title: z.string().trim().min(1, 'Page title is required').max(160),
  slug: slugSchema,
  seoTitle: z.string().trim().max(160).default(''),
  seoDescription: z.string().trim().max(400).default(''),
  ogImage: z.string().trim().max(600).default(''),
  canonical: canonicalSchema.default(''),
});

export type PageSettings = z.infer<typeof draftSettingsSchema>;

export function settingsErrors(settings: PageSettings): Record<string, string> {
  const parsed = pageSettingsSchema.safeParse(settings);
  if (parsed.success) return {};
  const out: Record<string, string> = {};
  for (const issue of parsed.error.issues) out[issue.path.join('.')] ??= issue.message;
  return out;
}

/* ---- field walker ------------------------------------------------------------- */

type Props = Record<string, unknown>;

function isRecord(value: unknown): value is Props {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Visit every leaf value described by `fields` (lists are walked item by item).
 * `path` is dotted: `title`, `primaryCta`, `items.2.answer`.
 */
export function walkFields(
  props: unknown,
  fields: FieldDef[],
  visit: (field: FieldDef, value: unknown, path: string) => void,
  prefix = '',
): void {
  if (!isRecord(props)) return;
  for (const field of fields) {
    const path = prefix ? `${prefix}.${field.name}` : field.name;
    const value = props[field.name];
    if (field.type === 'list') {
      if (!Array.isArray(value)) continue;
      value.forEach((item, index) => walkFields(item, field.fields, visit, `${path}.${index}`));
    } else {
      visit(field, value, path);
    }
  }
}

/** Immutable `set` for a dotted path produced by `walkFields`. */
export function setAtPath(target: unknown, path: string, value: unknown): unknown {
  const [head, ...rest] = path.split('.');
  if (head === undefined) return value;
  const next = rest.length ? rest.join('.') : null;
  if (Array.isArray(target)) {
    const index = Number(head);
    const copy = [...target];
    copy[index] = next === null ? value : setAtPath(copy[index], next, value);
    return copy;
  }
  const base = isRecord(target) ? target : {};
  return { ...base, [head]: next === null ? value : setAtPath(base[head], next, value) };
}

/* ---- translatable strings ----------------------------------------------------- */

const NON_TEXT = /^(https?:\/\/|\/|#|mailto:|tel:|www\.)/i;

/** Human text worth translating: not empty, not a URL / path, and contains letters outside {tokens}. */
export function isTranslatableText(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const text = value.trim();
  if (text === '' || NON_TEXT.test(text)) return false;
  return /\p{L}/u.test(text.replace(/\{[a-z_]+\}/gi, '').replace(/<[^>]*>/g, ''));
}

/**
 * Translatable strings of one block's props, keyed by path:
 *   text / textarea / richtext → the value        (`title`, `items.0.question`)
 *   link → its label only                           (`primaryCta.label`)
 *   image → its alt text only                       (`image.alt`)
 * URLs, hrefs, ids, icon names, select values, numbers and raw HTML are never included.
 */
export function collectTranslatable(props: unknown, fields: FieldDef[]): Record<string, string> {
  const out: Record<string, string> = {};
  walkFields(props, fields, (field, value, path) => {
    if (field.type === 'text' || field.type === 'textarea' || field.type === 'richtext') {
      if (isTranslatableText(value)) out[path] = value;
    } else if (field.type === 'link') {
      if (isRecord(value) && isTranslatableText(value.label)) out[`${path}.label`] = value.label;
    } else if (field.type === 'image') {
      if (isRecord(value) && isTranslatableText(value.alt)) out[`${path}.alt`] = value.alt;
    }
  });
  return out;
}

/** Write translated strings back (only paths that `collectTranslatable` would produce are touched). */
export function applyTranslatable(
  props: unknown,
  fields: FieldDef[],
  translations: Record<string, string>,
): Props {
  const allowed = collectTranslatable(props, fields);
  let next: unknown = isRecord(props) ? props : {};
  for (const path of Object.keys(allowed)) {
    const translated = translations[path];
    if (typeof translated === 'string' && translated.trim() !== '') next = setAtPath(next, path, translated);
  }
  return next as Props;
}

const KEY_SEPARATOR = '::';

/** All translatable strings on a page, keyed `<blockId>::<path>`. Unknown block types are skipped. */
export function collectPageTranslatables(blocks: BlockInstance[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const block of blocks) {
    const definition = getBlockDefinition(block.type);
    if (!definition) continue;
    for (const [path, text] of Object.entries(collectTranslatable(block.props, definition.fields))) {
      out[`${block.id}${KEY_SEPARATOR}${path}`] = text;
    }
  }
  return out;
}

export function applyPageTranslations(
  blocks: BlockInstance[],
  translations: Record<string, string>,
): BlockInstance[] {
  return blocks.map((block) => {
    const definition = getBlockDefinition(block.type);
    if (!definition) return block;
    const prefix = `${block.id}${KEY_SEPARATOR}`;
    const own: Record<string, string> = {};
    for (const [key, text] of Object.entries(translations)) {
      if (key.startsWith(prefix)) own[key.slice(prefix.length)] = text;
    }
    if (Object.keys(own).length === 0) return block;
    return { ...block, props: applyTranslatable(block.props, definition.fields, own) };
  });
}

/* ---- protected content (admin-only) -------------------------------------------- */

/**
 * The part of a block only admins may change: all props of an `adminOnly` block,
 * otherwise the values of its raw-HTML fields. Returns null when nothing is protected.
 */
export function protectedContent(block: BlockInstance): unknown {
  const definition = getBlockDefinition(block.type);
  if (!definition) return null;
  if (definition.adminOnly) return block.props;
  const html: Record<string, unknown> = {};
  walkFields(block.props, definition.fields, (field, value, path) => {
    if (field.type === 'html' && typeof value === 'string' && value.trim() !== '') html[path] = value;
  });
  return Object.keys(html).length ? html : null;
}

/* ---- block validation --------------------------------------------------------- */

export type BlockIssue = {
  /** dotted prop path, '' for the whole block, '@animation' / '@delay' for block settings */
  path: string;
  message: string;
};

export function validateBlock(block: BlockInstance): BlockIssue[] {
  const definition = getBlockDefinition(block.type);
  if (!definition) return [{ path: '', message: `Unknown block type “${block.type}”.` }];
  const issues: BlockIssue[] = [];
  const parsed = definition.schema.safeParse(block.props ?? {});
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      issues.push({ path: issue.path.join('.'), message: issue.message });
    }
  }
  if (block.animation !== 'none' && !definition.animations.includes(block.animation)) {
    issues.push({ path: '@animation', message: `“${definition.label}” does not support this animation.` });
  }
  if (!(block.animationDelay >= 0 && block.animationDelay <= 0.6)) {
    issues.push({ path: '@delay', message: 'Delay must be between 0 and 0.6 seconds.' });
  }
  return issues;
}

/** Issues per block id (only blocks that have at least one). */
export function validateBlocks(blocks: BlockInstance[]): Record<string, BlockIssue[]> {
  const out: Record<string, BlockIssue[]> = {};
  for (const block of blocks) {
    const issues = validateBlock(block);
    if (issues.length) out[block.id] = issues;
  }
  return out;
}

/* ---- performance warning ------------------------------------------------------ */

export const MAX_MEDIA_HEAVY_BLOCKS = 12;

export type PerformanceWarning = {
  code: 'heavy-animations' | 'media-heavy' | 'first-block-animation' | 'missing-alt';
  message: string;
  blockIds: string[];
};

export function performanceWarnings(blocks: BlockInstance[]): PerformanceWarning[] {
  const warnings: PerformanceWarning[] = [];
  const visible = blocks.filter((b) => b.visibility.desktop || b.visibility.mobile);

  // Animations only run on desktop, so blocks hidden there cost nothing.
  const heavy = visible.filter((b) => b.visibility.desktop && HEAVY_ANIMATIONS.includes(b.animation));
  if (heavy.length > MAX_HEAVY_BLOCKS_PER_PAGE) {
    warnings.push({
      code: 'heavy-animations',
      message: `${heavy.length} sections use heavy animations (pinned scroll, parallax, mask reveal). Keep it to ${MAX_HEAVY_BLOCKS_PER_PAGE} or fewer so scrolling stays smooth.`,
      blockIds: heavy.map((b) => b.id),
    });
  }

  const media = visible.filter((b) => getBlockDefinition(b.type)?.mediaHeavy);
  if (media.length > MAX_MEDIA_HEAVY_BLOCKS) {
    warnings.push({
      code: 'media-heavy',
      message: `${media.length} image / video heavy sections on one page. More than ${MAX_MEDIA_HEAVY_BLOCKS} slows the page down on mobile data – consider splitting the page.`,
      blockIds: media.map((b) => b.id),
    });
  }

  const first = visible[0];
  if (first && first.animation !== 'none' && first.animation !== 'parallax') {
    warnings.push({
      code: 'first-block-animation',
      message:
        'The first section holds the largest element on screen (LCP). Set its animation to “None” (or “Parallax”) so it is never delayed.',
      blockIds: [first.id],
    });
  }

  const missingAlt: string[] = [];
  for (const block of visible) {
    const definition = getBlockDefinition(block.type);
    if (!definition) continue;
    let missing = false;
    walkFields(block.props, definition.fields, (field, value) => {
      if (field.type !== 'image' || !isRecord(value)) return;
      const url = typeof value.url === 'string' ? value.url.trim() : '';
      const alt = typeof value.alt === 'string' ? value.alt.trim() : '';
      if (url !== '' && alt === '') missing = true;
    });
    if (missing) missingAlt.push(block.id);
  }
  if (missingAlt.length) {
    warnings.push({
      code: 'missing-alt',
      message: `${missingAlt.length} section${missingAlt.length === 1 ? ' has' : 's have'} an image without alt text. Alt text is required for accessibility and image search.`,
      blockIds: missingAlt,
    });
  }
  return warnings;
}

/* ---- DTOs shared by the server actions and the editor ---------------------------- */

export type SelectOption = { value: string; label: string };
export type ProductOption = { id: string; name: string; slug: string; status: string };
export type SavedSection = { id: string; name: string; block: BlockInstance; createdAt: string };
