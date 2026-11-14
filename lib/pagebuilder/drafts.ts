import 'server-only';

import { DEFAULT_PAGES } from '@/content/pages';
import { audit } from '@/lib/audit';
import { CACHE_TAGS, invalidate } from '@/lib/cache';
import { slugToPath } from '@/lib/data/pages';
import { locales, type Locale } from '@/lib/i18n/routing';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import { fail, ok, type ActionResult } from '@/lib/utils';
import type { Json, Tables } from '@/types/database';
import type { EditorDoc, VersionSummary } from './history';
import { getBlockDefinition } from './registry';
import { blocksSchema, parseBlocks, type BlockInstance } from './types';
import {
  MAX_BLOCKS_PER_PAGE,
  draftSettingsSchema,
  isReservedSlug,
  pageSettingsSchema,
  validateBlocks,
  type PageSettings,
} from './validation';

/**
 * Page-builder persistence (trusted server code – callers authorise first).
 *
 *   pages          one row per (slug, locale): settings + pointer to the live version
 *   page_versions  immutable snapshots: every Publish, every "Save version"
 *   page_drafts    the autosaved working copy (staff-only table, never public)
 *
 * A draft row exists only while there are unpublished changes: Publish and
 * "Discard draft" delete it. The editor loads  draft → live version → built-in
 * default content, in that order.
 */

export type PageRow = Tables<'pages'>;
type Actor = { id: string; email: string | null } | null;

export const PREVIEW_COOKIE = 'pb_preview_token';
export const PREVIEW_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60;

export function isBuiltInSlug(slug: string): boolean {
  return Object.hasOwn(DEFAULT_PAGES, slug);
}

/** Built-in content for (slug, locale), or null when there is none. */
export function defaultBlocks(slug: string, locale: Locale): BlockInstance[] | null {
  const def = DEFAULT_PAGES[slug]?.[locale];
  return def ? parseBlocks(def.blocks) : null;
}

export function settingsFromPage(page: PageRow): PageSettings {
  const toggles = (page.schema_toggles ?? {}) as Record<string, unknown>;
  return {
    title: page.title,
    slug: page.slug,
    seoTitle: page.seo_title ?? '',
    seoDescription: page.seo_description ?? '',
    ogImage: page.og_image ?? '',
    canonical: page.canonical ?? '',
    noindex: page.noindex,
    schemaToggles: {
      faq: toggles.faq !== false,
      breadcrumb: toggles.breadcrumb !== false,
      howto: toggles.howto === true,
    },
    translationPending: false,
  };
}

/** Draft settings = the page's current settings overlaid with whatever the draft changed. */
export function readDraftSettings(value: unknown, page: PageRow): PageSettings {
  const base = settingsFromPage(page);
  const parsed = draftSettingsSchema.partial().safeParse(value ?? {});
  if (!parsed.success) return base;
  const merged = { ...base };
  for (const [key, entry] of Object.entries(parsed.data)) {
    if (entry !== undefined) Object.assign(merged, { [key]: entry });
  }
  return merged;
}

const asJson = (value: unknown): Json => value as Json;

/* ---- loading ------------------------------------------------------------------ */

async function versionBlocks(versionId: string | null): Promise<BlockInstance[] | null> {
  if (!versionId) return null;
  const { data } = await createAdminClient()
    .from('page_versions')
    .select('blocks')
    .eq('id', versionId)
    .maybeSingle();
  return data ? parseBlocks(data.blocks) : null;
}

export async function getPageRow(id: string): Promise<PageRow | null> {
  if (!isAdminClientConfigured()) return null;
  const { data } = await createAdminClient().from('pages').select('*').eq('id', id).maybeSingle();
  return data;
}

/** What the page shows without a draft: the live version, else the built-in default, else nothing. */
export async function loadBaseDoc(
  page: PageRow,
): Promise<{ doc: EditorDoc; source: 'published' | 'default' | 'empty' }> {
  const settings = settingsFromPage(page);
  const published = await versionBlocks(page.published_version_id);
  if (published) return { doc: { blocks: published, settings }, source: 'published' };
  const builtIn = defaultBlocks(page.slug, page.locale);
  if (builtIn) return { doc: { blocks: builtIn, settings }, source: 'default' };
  return { doc: { blocks: [], settings }, source: 'empty' };
}

export type LoadedPage = {
  page: PageRow;
  doc: EditorDoc;
  source: 'draft' | 'published' | 'default' | 'empty';
  hasDraft: boolean;
  isBuiltIn: boolean;
  /** the other language versions of this slug */
  siblings: Array<{ locale: Locale; id: string | null; hasDefault: boolean }>;
};

export async function loadPage(id: string): Promise<LoadedPage | null> {
  const page = await getPageRow(id);
  if (!page) return null;
  const supabase = createAdminClient();
  const [{ data: draft }, { data: others }] = await Promise.all([
    supabase.from('page_drafts').select('blocks, settings').eq('page_id', id).maybeSingle(),
    supabase.from('pages').select('id, locale').eq('slug', page.slug).neq('id', id),
  ]);
  const siblings = locales
    .filter((locale) => locale !== page.locale)
    .map((locale) => ({
      locale,
      id: others?.find((row) => row.locale === locale)?.id ?? null,
      hasDefault: Boolean(DEFAULT_PAGES[page.slug]?.[locale]),
    }));
  const common = { page, isBuiltIn: isBuiltInSlug(page.slug) || page.is_system, siblings };
  if (draft) {
    return {
      ...common,
      doc: { blocks: parseBlocks(draft.blocks), settings: readDraftSettings(draft.settings, page) },
      source: 'draft',
      hasDraft: true,
    };
  }
  const base = await loadBaseDoc(page);
  return { ...common, ...base, hasDraft: false };
}

/** Blocks for the preview route: a specific version (staff "view"), else draft → live → default. */
export async function loadPreview(
  pageId: string,
  versionId?: string,
): Promise<{ page: PageRow; blocks: BlockInstance[]; updatedAt: string | null; isDraft: boolean } | null> {
  const page = await getPageRow(pageId);
  if (!page) return null;
  const supabase = createAdminClient();
  if (versionId) {
    const { data } = await supabase
      .from('page_versions')
      .select('blocks, created_at')
      .eq('id', versionId)
      .eq('page_id', pageId)
      .maybeSingle();
    if (!data) return null;
    return { page, blocks: parseBlocks(data.blocks), updatedAt: data.created_at, isDraft: false };
  }
  const { data: draft } = await supabase
    .from('page_drafts')
    .select('blocks, updated_at')
    .eq('page_id', pageId)
    .maybeSingle();
  if (draft) return { page, blocks: parseBlocks(draft.blocks), updatedAt: draft.updated_at, isDraft: true };
  const base = await loadBaseDoc(page);
  return { page, blocks: base.doc.blocks, updatedAt: page.published_at, isDraft: false };
}

/* ---- writing ------------------------------------------------------------------ */

export async function writeDraft(
  page: PageRow,
  doc: EditorDoc,
  userId: string | null,
): Promise<string | null> {
  const { error } = await createAdminClient()
    .from('page_drafts')
    .upsert(
      {
        page_id: page.id,
        blocks: asJson(doc.blocks),
        settings: asJson(doc.settings),
        base_version_id: page.published_version_id,
        updated_by: userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'page_id' },
    );
  return error ? error.message : null;
}

/** Insert an immutable snapshot with the next version number (retries if two saves race). */
export async function insertVersion(
  pageId: string,
  blocks: BlockInstance[],
  options: { label?: string | null; isPublished?: boolean; userId?: string | null },
): Promise<{ id: string; versionNumber: number } | null> {
  const supabase = createAdminClient();
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: last } = await supabase
      .from('page_versions')
      .select('version_number')
      .eq('page_id', pageId)
      .order('version_number', { ascending: false })
      .limit(1)
      .maybeSingle();
    const versionNumber = (last?.version_number ?? 0) + 1;
    const { data, error } = await supabase
      .from('page_versions')
      .insert({
        page_id: pageId,
        version_number: versionNumber,
        blocks: asJson(blocks),
        label: options.label?.trim() || null,
        is_published: options.isPublished ?? false,
        created_by: options.userId ?? null,
      })
      .select('id')
      .single();
    if (data) return { id: data.id, versionNumber };
    if (error?.code !== '23505') {
      console.error('[pagebuilder] could not save version', error?.message);
      return null;
    }
  }
  return null;
}

export async function listVersions(page: PageRow): Promise<VersionSummary[]> {
  const supabase = createAdminClient();
  const { data: versions } = await supabase
    .from('page_versions')
    .select('id, version_number, label, is_published, created_by, created_at')
    .eq('page_id', page.id)
    .order('version_number', { ascending: false })
    .limit(100);
  const authorIds = [
    ...new Set((versions ?? []).map((v) => v.created_by).filter((id): id is string => !!id)),
  ];
  const { data: authors } = authorIds.length
    ? await supabase.from('profiles').select('id, full_name, email').in('id', authorIds)
    : { data: [] };
  const names = new Map((authors ?? []).map((a) => [a.id, a.full_name || a.email || 'Staff']));
  return (versions ?? []).map((v) => ({
    id: v.id,
    versionNumber: v.version_number,
    label: v.label,
    isPublished: v.is_published,
    isLive: page.status === 'published' && page.published_version_id === v.id,
    author: v.created_by ? (names.get(v.created_by) ?? null) : null,
    createdAt: v.created_at,
  }));
}

/* ---- publish ------------------------------------------------------------------ */

export type PublishResult = { versionNumber: number; slug: string; publishedAt: string };

/**
 * Publish the stored draft: validate → snapshot into page_versions → point the
 * page at it and apply the draft's settings → drop the draft → revalidate.
 * Shared by the Publish button and the scheduled-publish cron.
 */
export async function publishDraft(
  pageId: string,
  actor: Actor,
  options: { scheduled?: boolean } = {},
): Promise<ActionResult<PublishResult>> {
  const supabase = createAdminClient();
  const page = await getPageRow(pageId);
  if (!page) return fail('This page no longer exists.');

  const { data: draft } = await supabase
    .from('page_drafts')
    .select('blocks, settings')
    .eq('page_id', pageId)
    .maybeSingle();

  let blocksInput: unknown;
  let settingsInput: PageSettings;
  if (draft) {
    blocksInput = draft.blocks;
    settingsInput = readDraftSettings(draft.settings, page);
  } else if (page.status === 'published') {
    return fail('There are no unpublished changes on this page.');
  } else {
    // Never published and no draft: publish the built-in content as it is.
    blocksInput = defaultBlocks(page.slug, page.locale);
    settingsInput = settingsFromPage(page);
    if (!blocksInput) return fail('This page has no content yet.');
  }

  const parsedBlocks = blocksSchema.safeParse(blocksInput);
  if (!parsedBlocks.success) return fail('The draft is damaged and cannot be published. Restore a version.');
  const blocks = parsedBlocks.data;
  if (blocks.length === 0) return fail('Add at least one section before publishing.');
  if (blocks.length > MAX_BLOCKS_PER_PAGE)
    return fail(`A page can have at most ${MAX_BLOCKS_PER_PAGE} sections.`);

  const parsedSettings = pageSettingsSchema.safeParse(settingsInput);
  if (!parsedSettings.success) {
    const first = parsedSettings.error.issues[0];
    return fail(`Page settings: ${first?.message ?? 'please check the page settings'}.`);
  }
  const settings = parsedSettings.data;

  const issues = validateBlocks(blocks);
  const broken = blocks.filter((b) => issues[b.id]);
  if (broken.length) {
    const names = [...new Set(broken.map((b) => getBlockDefinition(b.type)?.label ?? b.type))].join(', ');
    return fail(`Fix the highlighted sections before publishing (${names}).`);
  }

  // Machine translation is never published without a human review.
  if (settings.translationPending) {
    return fail('Review the AI translation and tick “I have reviewed this translation” before publishing.');
  }

  const slugChanged = settings.slug !== page.slug;
  if (slugChanged) {
    if (isBuiltInSlug(page.slug) || page.is_system)
      return fail('The address of a built-in page cannot change.');
    if (isReservedSlug(settings.slug) || isBuiltInSlug(settings.slug))
      return fail(`“/${settings.slug}” is used by another part of the site. Choose a different address.`);
    const { data: clash } = await supabase.from('pages').select('id').eq('slug', settings.slug).limit(1);
    if (clash?.length) return fail(`Another page already uses “/${settings.slug}”.`);
  }

  const version = await insertVersion(pageId, blocks, {
    isPublished: true,
    label: options.scheduled ? 'Scheduled publish' : null,
    userId: actor?.id ?? null,
  });
  if (!version) return fail('Could not save the new version. Please try again.');

  const publishedAt = new Date().toISOString();
  const { error } = await supabase
    .from('pages')
    .update({
      published_version_id: version.id,
      status: 'published',
      published_at: publishedAt,
      scheduled_publish_at: null,
      title: settings.title,
      slug: settings.slug,
      seo_title: settings.seoTitle || null,
      seo_description: settings.seoDescription || null,
      og_image: settings.ogImage || null,
      canonical: settings.canonical || null,
      noindex: settings.noindex,
      schema_toggles: asJson(settings.schemaToggles),
      translation_reviewed: true,
    })
    .eq('id', pageId);
  if (error) {
    console.error('[pagebuilder] publish failed', error.message);
    return fail('Could not publish the page. Please try again.');
  }

  if (slugChanged) {
    // Language versions are linked by slug, so they move together; the old address redirects.
    await supabase.from('pages').update({ slug: settings.slug }).eq('slug', page.slug);
    if (page.status === 'published') {
      const from = slugToPath(page.slug);
      const to = slugToPath(settings.slug);
      await supabase.from('redirects').delete().eq('from_path', to);
      await supabase
        .from('redirects')
        .upsert(
          { from_path: from, to_path: to, status_code: 301, is_active: true },
          { onConflict: 'from_path' },
        );
      invalidate(CACHE_TAGS.redirects);
    }
  }

  await supabase.from('page_drafts').delete().eq('page_id', pageId);
  invalidate(CACHE_TAGS.pages, CACHE_TAGS.page(page.slug), CACHE_TAGS.page(settings.slug));

  await audit(actor, options.scheduled ? 'page.publish.scheduled' : 'page.publish', {
    entityType: 'page',
    entityId: pageId,
    summary: `Published “${settings.title}” (${page.locale}) as version ${version.versionNumber}`,
    diff: asJson({
      version: version.versionNumber,
      slug: slugChanged ? { from: page.slug, to: settings.slug } : settings.slug,
      blocks: blocks.length,
    }),
  });
  return ok(
    { versionNumber: version.versionNumber, slug: settings.slug, publishedAt },
    `Published – version ${version.versionNumber} is live.`,
  );
}

/**
 * Publish every page whose scheduled time has passed. Call it from a cron job
 * (GET /api/preview/publish-scheduled with `Authorization: Bearer $CRON_SECRET`,
 * e.g. every 5–10 minutes in vercel.json).
 */
export async function publishScheduledPages(): Promise<{
  published: Array<{ id: string; slug: string; versionNumber: number }>;
  failed: Array<{ id: string; slug: string; reason: string }>;
}> {
  const published: Array<{ id: string; slug: string; versionNumber: number }> = [];
  const failed: Array<{ id: string; slug: string; reason: string }> = [];
  if (!isAdminClientConfigured()) return { published, failed };
  const supabase = createAdminClient();
  const { data: due } = await supabase
    .from('pages')
    .select('id, slug, title')
    .not('scheduled_publish_at', 'is', null)
    .lte('scheduled_publish_at', new Date().toISOString())
    .limit(50);
  for (const page of due ?? []) {
    const result = await publishDraft(page.id, null, { scheduled: true });
    if (result.ok) {
      published.push({ id: page.id, slug: page.slug, versionNumber: result.data.versionNumber });
      continue;
    }
    // Do not retry a failing page on every run: clear the schedule and leave a trace for the team.
    await supabase.from('pages').update({ scheduled_publish_at: null }).eq('id', page.id);
    await audit(null, 'page.publish.scheduled_failed', {
      entityType: 'page',
      entityId: page.id,
      summary: `Scheduled publish of “${page.title}” failed: ${result.error}`,
    });
    failed.push({ id: page.id, slug: page.slug, reason: result.error });
  }
  return { published, failed };
}

/* ---- pages list ----------------------------------------------------------------- */

export type PageLocaleState = {
  locale: Locale;
  /** null → only the built-in default exists (no database row yet) */
  id: string | null;
  title: string;
  state: 'builtin' | 'draft' | 'published' | 'changes';
  /** an AI translation is waiting for review */
  needsReview: boolean;
  publishedAt: string | null;
  scheduledAt: string | null;
};

export type AdminPageEntry = {
  slug: string;
  title: string;
  isBuiltIn: boolean;
  locales: Partial<Record<Locale, PageLocaleState>>;
};

/** Every page the site has: database rows + built-in defaults, grouped by slug. */
export async function listAdminPages(): Promise<AdminPageEntry[]> {
  const entries = new Map<string, AdminPageEntry>();
  for (const [slug, def] of Object.entries(DEFAULT_PAGES)) {
    const entry: AdminPageEntry = { slug, title: def.en.title, isBuiltIn: true, locales: {} };
    for (const locale of locales) {
      const localized = def[locale];
      if (!localized) continue;
      entry.locales[locale] = {
        locale,
        id: null,
        title: localized.title,
        state: 'builtin',
        needsReview: false,
        publishedAt: null,
        scheduledAt: null,
      };
    }
    entries.set(slug, entry);
  }

  if (isAdminClientConfigured()) {
    const supabase = createAdminClient();
    const [{ data: rows }, { data: drafts }] = await Promise.all([
      supabase
        .from('pages')
        .select(
          'id, slug, locale, title, status, is_system, translation_reviewed, published_at, scheduled_publish_at',
        )
        .order('slug')
        .limit(2000),
      supabase.from('page_drafts').select('page_id, settings').limit(2000),
    ]);
    const draftById = new Map((drafts ?? []).map((d) => [d.page_id, d.settings]));
    for (const row of rows ?? []) {
      const entry = entries.get(row.slug) ?? {
        slug: row.slug,
        title: row.title,
        isBuiltIn: row.is_system,
        locales: {},
      };
      const draftSettings = draftById.get(row.id) as Record<string, unknown> | undefined;
      const hasDraft = draftById.has(row.id);
      entry.locales[row.locale] = {
        locale: row.locale,
        id: row.id,
        title: row.title,
        state: row.status === 'published' ? (hasDraft ? 'changes' : 'published') : 'draft',
        needsReview: draftSettings?.translationPending === true || !row.translation_reviewed,
        publishedAt: row.published_at,
        scheduledAt: row.scheduled_publish_at,
      };
      if (row.locale === 'en') entry.title = row.title;
      entries.set(row.slug, entry);
    }
  }

  // Built-in pages first (in their natural order), then custom pages A–Z.
  const all = [...entries.values()];
  return [...all.filter((e) => e.isBuiltIn), ...all.filter((e) => !e.isBuiltIn)];
}
