'use server';

import { z } from 'zod';
import { DEFAULT_PAGES } from '@/content/pages';
import { staffAction } from '@/lib/actions';
import { isAiTranslateConfigured, translateToHindi } from '@/lib/ai/translate';
import { audit } from '@/lib/audit';
import type { SessionUser } from '@/lib/auth/session';
import { CACHE_TAGS, invalidate } from '@/lib/cache';
import { SITE_URL } from '@/lib/env';
import { locales, type Locale } from '@/lib/i18n/routing';
import { signToken } from '@/lib/security/tokens';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, uid, type ActionResult } from '@/lib/utils';
import type { Json } from '@/types/database';
import {
  PREVIEW_TOKEN_TTL_SECONDS,
  defaultBlocks,
  getPageRow,
  insertVersion,
  isBuiltInSlug,
  listVersions,
  loadBaseDoc,
  loadPage,
  publishDraft,
  readDraftSettings,
  settingsFromPage,
  writeDraft,
  type PageRow,
  type PublishResult,
} from './drafts';
import { isDeepEqual, type EditorDoc, type VersionSummary } from './history';
import { getBlockDefinition } from './registry';
import { buildTemplateBlocks, getPageTemplate } from './templates';
import { blockInstanceSchema, blocksSchema, parseBlocks, type BlockInstance } from './types';
import {
  MAX_BLOCKS_PER_PAGE,
  applyPageTranslations,
  collectPageTranslatables,
  draftSettingsSchema,
  isReservedSlug,
  isTranslatableText,
  protectedContent,
  slugSchema,
  type PageSettings,
  type ProductOption,
  type SavedSection,
  type SelectOption,
} from './validation';

/**
 * Page-builder server actions. Every action runs through
 * `staffAction('content', …)` (role + permission checked on the server) and
 * writes to the audit log.
 */

const idSchema = z.string().uuid();
const localeSchema = z.enum(locales);
const docSchema = z.object({ blocks: blocksSchema.max(MAX_BLOCKS_PER_PAGE), settings: draftSettingsSchema });
const MAX_DRAFT_BYTES = 2_000_000;
/** Autosave runs every few seconds; one audit row per editing burst is enough. */
const DRAFT_AUDIT_WINDOW_MS = 10 * 60_000;

const asJson = (value: unknown): Json => value as Json;
const NOT_FOUND = 'This page no longer exists.';

/** Staff (non-admins) may not add or change admin-only blocks / raw HTML. */
function protectedViolation(
  user: SessionUser,
  incoming: BlockInstance[],
  before: BlockInstance[],
): string | null {
  if (user.profile.role === 'admin') return null;
  const previous = new Map(before.map((b) => [b.id, b]));
  for (const block of incoming) {
    const content = protectedContent(block);
    if (content === null) continue;
    const old = previous.get(block.id);
    if (!old || old.type !== block.type || !isDeepEqual(protectedContent(old), content)) {
      const definition = getBlockDefinition(block.type);
      return definition?.adminOnly
        ? `Only admins can add or change “${definition.label}” sections.`
        : 'Only admins can add or change custom HTML.';
    }
  }
  return null;
}

function withFreshIds(blocks: BlockInstance[]): BlockInstance[] {
  return blocks.map((block) => ({ ...block, id: uid('blk') }));
}

/* ---- pages list ----------------------------------------------------------------- */

/** Open a page for editing; a built-in page gets its database row + draft on first use. */
export async function openPageForEdit(input: {
  slug: string;
  locale: Locale;
}): Promise<ActionResult<{ id: string }>> {
  return staffAction('content', async (user) => {
    const parsed = z.object({ slug: slugSchema, locale: localeSchema }).safeParse(input);
    if (!parsed.success) return fail('Unknown page.');
    const { slug, locale } = parsed.data;
    const supabase = createAdminClient();
    const { data: existing } = await supabase
      .from('pages')
      .select('id')
      .eq('slug', slug)
      .eq('locale', locale)
      .maybeSingle();
    if (existing) return ok({ id: existing.id });

    const def = DEFAULT_PAGES[slug]?.[locale];
    if (!def) return fail('This page has no built-in content for that language.');
    const { data: page, error } = await supabase
      .from('pages')
      .insert({
        slug,
        locale,
        title: def.title,
        status: 'draft',
        template: def.template ?? null,
        seo_title: def.seoTitle ?? null,
        seo_description: def.seoDescription ?? null,
        noindex: def.noindex ?? false,
        is_system: true,
        created_by: user.id,
      })
      .select('*')
      .single();
    if (error || !page) return fail('Could not open the page for editing. Please try again.');
    await writeDraft(page, { blocks: parseBlocks(def.blocks), settings: settingsFromPage(page) }, user.id);
    await audit(user, 'page.create', {
      entityType: 'page',
      entityId: page.id,
      summary: `Started editing the built-in page “${def.title}” (${locale})`,
    });
    return ok({ id: page.id });
  });
}

export async function createPage(input: {
  template: string;
  title: string;
  slug: string;
  locale: Locale;
}): Promise<ActionResult<{ id: string }>> {
  return staffAction('content', async (user) => {
    const parsed = z
      .object({
        template: z.string().min(1),
        title: z.string().trim().min(2, 'Give the page a title').max(160),
        slug: slugSchema,
        locale: localeSchema,
      })
      .safeParse(input);
    if (!parsed.success) {
      const fieldErrors = parsed.error.flatten().fieldErrors as Record<string, string[]>;
      return fail('Please check the highlighted fields.', fieldErrors);
    }
    const { template, title, slug, locale } = parsed.data;
    if (!getPageTemplate(template)) return fail('Unknown template.');
    if (isReservedSlug(slug) || isBuiltInSlug(slug)) {
      return fail('Please check the highlighted fields.', {
        slug: [`“/${slug}” is already used by the site. Choose a different address.`],
      });
    }
    const supabase = createAdminClient();
    const { data: clash } = await supabase.from('pages').select('id').eq('slug', slug).limit(1);
    if (clash?.length) {
      return fail('Please check the highlighted fields.', {
        slug: ['Another page already uses this address.'],
      });
    }
    const { data: page, error } = await supabase
      .from('pages')
      .insert({ slug, locale, title, status: 'draft', template, created_by: user.id })
      .select('*')
      .single();
    if (error || !page) return fail('Could not create the page. Please try again.');
    await writeDraft(
      page,
      { blocks: buildTemplateBlocks(template, title), settings: settingsFromPage(page) },
      user.id,
    );
    await audit(user, 'page.create', {
      entityType: 'page',
      entityId: page.id,
      summary: `Created page “${title}” (/${slug}, ${locale}) from the “${template}” template`,
    });
    return ok({ id: page.id }, 'Page created');
  });
}

export async function duplicatePage(pageId: string): Promise<ActionResult<{ id: string }>> {
  return staffAction('content', async (user) => {
    if (!idSchema.safeParse(pageId).success) return fail(NOT_FOUND);
    const source = await loadPage(pageId);
    if (!source) return fail(NOT_FOUND);
    const violation = protectedViolation(user, withFreshIds(source.doc.blocks), []);
    if (violation) return fail(violation);

    const supabase = createAdminClient();
    const base = `${source.page.slug}-copy`.slice(0, 110);
    let slug = base;
    for (let n = 2; n < 50; n++) {
      const { data: clash } = await supabase.from('pages').select('id').eq('slug', slug).limit(1);
      if (!clash?.length && !isBuiltInSlug(slug)) break;
      slug = `${base}-${n}`;
    }
    const title = `${source.doc.settings.title || source.page.title} (copy)`.slice(0, 160);
    const { data: page, error } = await supabase
      .from('pages')
      .insert({
        slug,
        locale: source.page.locale,
        title,
        status: 'draft',
        template: source.page.template,
        seo_title: source.doc.settings.seoTitle || null,
        seo_description: source.doc.settings.seoDescription || null,
        og_image: source.doc.settings.ogImage || null,
        noindex: source.doc.settings.noindex,
        schema_toggles: asJson(source.doc.settings.schemaToggles),
        created_by: user.id,
      })
      .select('*')
      .single();
    if (error || !page) return fail('Could not duplicate the page. Please try again.');
    await writeDraft(
      page,
      {
        blocks: withFreshIds(source.doc.blocks),
        settings: { ...source.doc.settings, title, slug, canonical: '' },
      },
      user.id,
    );
    await audit(user, 'page.duplicate', {
      entityType: 'page',
      entityId: page.id,
      summary: `Duplicated “${source.page.title}” as /${slug}`,
    });
    return ok({ id: page.id }, 'Page duplicated');
  });
}

export async function deletePage(pageId: string): Promise<ActionResult> {
  return staffAction('content', async (user) => {
    if (!idSchema.safeParse(pageId).success) return fail(NOT_FOUND);
    const page = await getPageRow(pageId);
    if (!page) return fail(NOT_FOUND);
    if (page.is_system || isBuiltInSlug(page.slug)) return fail('Built-in pages cannot be deleted.');
    const { error } = await createAdminClient().from('pages').delete().eq('id', pageId);
    if (error) return fail('Could not delete the page. Please try again.');
    invalidate(CACHE_TAGS.pages, CACHE_TAGS.page(page.slug));
    await audit(user, 'page.delete', {
      entityType: 'page',
      entityId: pageId,
      summary: `Deleted page “${page.title}” (/${page.slug}, ${page.locale})`,
    });
    return ok(undefined, 'Page deleted');
  });
}

/** Create the other language version of a page (same slug). Content starts from the built-in translation, else a copy. */
export async function createLanguageVersion(pageId: string): Promise<ActionResult<{ id: string }>> {
  return staffAction('content', async (user) => {
    if (!idSchema.safeParse(pageId).success) return fail(NOT_FOUND);
    const source = await loadPage(pageId);
    if (!source) return fail(NOT_FOUND);
    const locale = locales.find((l) => l !== source.page.locale);
    if (!locale) return fail('No other language is configured.');
    const existing = source.siblings.find((s) => s.locale === locale);
    if (existing?.id) return ok({ id: existing.id });

    const def = DEFAULT_PAGES[source.page.slug]?.[locale];
    const { data: page, error } = await createAdminClient()
      .from('pages')
      .insert({
        slug: source.page.slug,
        locale,
        title: def?.title ?? source.doc.settings.title ?? source.page.title,
        status: 'draft',
        template: source.page.template,
        seo_title: def?.seoTitle ?? null,
        seo_description: def?.seoDescription ?? null,
        og_image: source.page.og_image,
        noindex: source.page.noindex,
        schema_toggles: source.page.schema_toggles,
        is_system: source.page.is_system || isBuiltInSlug(source.page.slug),
        created_by: user.id,
      })
      .select('*')
      .single();
    if (error || !page) return fail('Could not create the language version. Please try again.');
    await writeDraft(
      page,
      { blocks: defaultBlocks(page.slug, locale) ?? source.doc.blocks, settings: settingsFromPage(page) },
      user.id,
    );
    await audit(user, 'page.create', {
      entityType: 'page',
      entityId: page.id,
      summary: `Created the ${locale} version of “${source.page.title}”`,
    });
    return ok({ id: page.id }, 'Language version created');
  });
}

/* ---- editor: draft, publish, versions --------------------------------------------- */

export async function saveDraft(pageId: string, doc: EditorDoc): Promise<ActionResult<{ savedAt: string }>> {
  return staffAction('content', async (user) => {
    const parsed = docSchema.safeParse(doc);
    if (!idSchema.safeParse(pageId).success || !parsed.success) {
      return fail('The draft could not be saved because it contains invalid data.');
    }
    if (JSON.stringify(parsed.data).length > MAX_DRAFT_BYTES) {
      return fail('This page is too large to save. Remove some sections or shorten long text.');
    }
    const page = await getPageRow(pageId);
    if (!page) return fail(NOT_FOUND);
    const supabase = createAdminClient();
    const { data: existing } = await supabase
      .from('page_drafts')
      .select('blocks, updated_at, updated_by')
      .eq('page_id', pageId)
      .maybeSingle();

    if (user.profile.role !== 'admin') {
      const before = existing ? parseBlocks(existing.blocks) : (await loadBaseDoc(page)).doc.blocks;
      const violation = protectedViolation(user, parsed.data.blocks, before);
      if (violation) return fail(violation);
    }

    const settings: PageSettings = { ...parsed.data.settings };
    // The address of a built-in page is fixed; never trust the client for that.
    if (page.is_system || isBuiltInSlug(page.slug)) settings.slug = page.slug;

    const error = await writeDraft(page, { blocks: parsed.data.blocks, settings }, user.id);
    if (error) {
      console.error('[pagebuilder] draft save failed', error);
      return fail('Could not save the draft. Please try again.');
    }
    const sameBurst =
      existing?.updated_by === user.id &&
      Date.now() - new Date(existing.updated_at).getTime() < DRAFT_AUDIT_WINDOW_MS;
    if (!sameBurst) {
      await audit(user, 'page.draft.save', {
        entityType: 'page',
        entityId: pageId,
        summary: `Edited the draft of “${page.title}” (${page.locale})`,
      });
    }
    return ok({ savedAt: new Date().toISOString() });
  });
}

/** Publish the stored draft (the editor flushes its autosave first). */
export async function publishPage(pageId: string): Promise<ActionResult<PublishResult>> {
  return staffAction('content', async (user) => {
    if (!idSchema.safeParse(pageId).success) return fail(NOT_FOUND);
    return publishDraft(pageId, user);
  });
}

/** Named snapshot of the current draft without publishing it. */
export async function saveVersion(
  pageId: string,
  label: string,
): Promise<ActionResult<{ versionNumber: number }>> {
  return staffAction('content', async (user) => {
    const cleanLabel = z.string().trim().max(120).safeParse(label);
    if (!idSchema.safeParse(pageId).success || !cleanLabel.success) return fail('Label is too long.');
    const page = await loadPage(pageId);
    if (!page) return fail(NOT_FOUND);
    const version = await insertVersion(pageId, page.doc.blocks, {
      label: cleanLabel.data || 'Saved version',
      userId: user.id,
    });
    if (!version) return fail('Could not save the version. Please try again.');
    await audit(user, 'page.version.save', {
      entityType: 'page',
      entityId: pageId,
      summary: `Saved version ${version.versionNumber} of “${page.page.title}”${cleanLabel.data ? ` (${cleanLabel.data})` : ''}`,
    });
    return ok({ versionNumber: version.versionNumber }, `Saved as version ${version.versionNumber}`);
  });
}

export async function listPageVersions(pageId: string): Promise<ActionResult<VersionSummary[]>> {
  return staffAction('content', async () => {
    if (!idSchema.safeParse(pageId).success) return fail(NOT_FOUND);
    const page = await getPageRow(pageId);
    if (!page) return fail(NOT_FOUND);
    return ok(await listVersions(page));
  });
}

export async function getVersionBlocks(
  pageId: string,
  versionId: string,
): Promise<ActionResult<{ blocks: BlockInstance[]; versionNumber: number }>> {
  return staffAction('content', async () => {
    if (!idSchema.safeParse(pageId).success || !idSchema.safeParse(versionId).success)
      return fail('Version not found.');
    const { data } = await createAdminClient()
      .from('page_versions')
      .select('blocks, version_number')
      .eq('id', versionId)
      .eq('page_id', pageId)
      .maybeSingle();
    if (!data) return fail('Version not found.');
    return ok({ blocks: parseBlocks(data.blocks), versionNumber: data.version_number });
  });
}

export async function renameVersion(pageId: string, versionId: string, label: string): Promise<ActionResult> {
  return staffAction('content', async (user) => {
    const cleanLabel = z.string().trim().max(120).safeParse(label);
    if (!idSchema.safeParse(pageId).success || !idSchema.safeParse(versionId).success || !cleanLabel.success)
      return fail('Label is too long.');
    const { data, error } = await createAdminClient()
      .from('page_versions')
      .update({ label: cleanLabel.data || null })
      .eq('id', versionId)
      .eq('page_id', pageId)
      .select('version_number')
      .maybeSingle();
    if (error || !data) return fail('Version not found.');
    await audit(user, 'page.version.label', {
      entityType: 'page',
      entityId: pageId,
      summary: `Labelled version ${data.version_number}: ${cleanLabel.data || '(no label)'}`,
    });
    return ok(undefined, 'Label saved');
  });
}

/**
 * Restore an old version into the draft. Nothing is lost: unpublished work is
 * snapshotted first, and the restored content is stored as a NEW version.
 * It goes live only when the admin publishes.
 */
export async function restoreVersion(
  pageId: string,
  versionId: string,
): Promise<ActionResult<{ blocks: BlockInstance[]; restoredFrom: number }>> {
  return staffAction('content', async (user) => {
    if (!idSchema.safeParse(pageId).success || !idSchema.safeParse(versionId).success)
      return fail('Version not found.');
    const supabase = createAdminClient();
    const page = await getPageRow(pageId);
    if (!page) return fail(NOT_FOUND);
    const [{ data: version }, { data: draft }] = await Promise.all([
      supabase
        .from('page_versions')
        .select('blocks, version_number')
        .eq('id', versionId)
        .eq('page_id', pageId)
        .maybeSingle(),
      supabase.from('page_drafts').select('blocks, settings').eq('page_id', pageId).maybeSingle(),
    ]);
    if (!version) return fail('Version not found.');
    const blocks = parseBlocks(version.blocks);

    if (draft) {
      await insertVersion(pageId, parseBlocks(draft.blocks), {
        label: `Draft before restoring v${version.version_number}`,
        userId: user.id,
      });
    }
    const restored = await insertVersion(pageId, blocks, {
      label: `Restored from v${version.version_number}`,
      userId: user.id,
    });
    if (!restored) return fail('Could not restore the version. Please try again.');
    const settings = draft ? readDraftSettings(draft.settings, page) : settingsFromPage(page);
    const error = await writeDraft(page, { blocks, settings }, user.id);
    if (error) return fail('Could not restore the version. Please try again.');
    await audit(user, 'page.version.restore', {
      entityType: 'page',
      entityId: pageId,
      summary: `Restored version ${version.version_number} of “${page.title}” into the draft (new version ${restored.versionNumber})`,
    });
    return ok(
      { blocks, restoredFrom: version.version_number },
      `Version ${version.version_number} restored into the draft. Publish to make it live.`,
    );
  });
}

/** Throw away unpublished changes: back to the live version (or the built-in content). */
export async function discardDraft(pageId: string): Promise<ActionResult<{ doc: EditorDoc }>> {
  return staffAction('content', async (user) => {
    if (!idSchema.safeParse(pageId).success) return fail(NOT_FOUND);
    const page = await getPageRow(pageId);
    if (!page) return fail(NOT_FOUND);
    const base = await loadBaseDoc(page);
    if (base.source === 'empty') {
      return fail('This page has never been published, so there is nothing to go back to.');
    }
    const supabase = createAdminClient();
    const { error } = await supabase.from('page_drafts').delete().eq('page_id', pageId);
    if (error) return fail('Could not discard the draft. Please try again.');
    if (page.scheduled_publish_at) {
      await supabase.from('pages').update({ scheduled_publish_at: null }).eq('id', pageId);
    }
    await audit(user, 'page.draft.discard', {
      entityType: 'page',
      entityId: pageId,
      summary: `Discarded the draft of “${page.title}” (${page.locale})`,
    });
    return ok({ doc: base.doc }, 'Draft discarded');
  });
}

/** Set / clear the scheduled publish time (ISO string, or null to cancel). */
export async function schedulePublish(
  pageId: string,
  when: string | null,
): Promise<ActionResult<{ scheduledAt: string | null }>> {
  return staffAction('content', async (user) => {
    if (!idSchema.safeParse(pageId).success) return fail(NOT_FOUND);
    const page = await getPageRow(pageId);
    if (!page) return fail(NOT_FOUND);
    let scheduledAt: string | null = null;
    if (when !== null) {
      const date = new Date(when);
      if (Number.isNaN(date.getTime())) return fail('Choose a valid date and time.');
      if (date.getTime() < Date.now() + 60_000) return fail('Choose a time in the future.');
      if (date.getTime() > Date.now() + 366 * 24 * 60 * 60_000) return fail('Choose a time within one year.');
      scheduledAt = date.toISOString();
    }
    const { error } = await createAdminClient()
      .from('pages')
      .update({ scheduled_publish_at: scheduledAt })
      .eq('id', pageId);
    if (error) return fail('Could not save the schedule. Please try again.');
    await audit(user, scheduledAt ? 'page.schedule' : 'page.schedule.cancel', {
      entityType: 'page',
      entityId: pageId,
      summary: scheduledAt
        ? `Scheduled “${page.title}” to publish at ${scheduledAt}`
        : `Cancelled the scheduled publish of “${page.title}”`,
    });
    return ok({ scheduledAt }, scheduledAt ? 'Publish scheduled' : 'Schedule cancelled');
  });
}

/** Shareable draft-preview link (signed, valid 7 days). Opens through /api/preview → Next.js Draft Mode. */
export async function getPreviewLink(pageId: string): Promise<ActionResult<{ url: string }>> {
  return staffAction('content', async () => {
    if (!idSchema.safeParse(pageId).success) return fail(NOT_FOUND);
    const page = await getPageRow(pageId);
    if (!page) return fail(NOT_FOUND);
    try {
      const token = signToken({ page: pageId }, PREVIEW_TOKEN_TTL_SECONDS);
      return ok({ url: `${SITE_URL}/api/preview?token=${encodeURIComponent(token)}` });
    } catch {
      return fail('Preview links need APP_SECRET to be set on the server.');
    }
  });
}

/* ---- AI translation --------------------------------------------------------------- */

const SETTINGS_KEYS = ['title', 'seoTitle', 'seoDescription'] as const;

/**
 * "Translate with AI, then review": translate the ENGLISH version of this page
 * (draft → live → built-in) into the Hindi page's DRAFT. The Hindi draft is
 * flagged `translationPending`, which blocks Publish until an admin ticks
 * "I have reviewed this translation"; a Hindi page that was never published is
 * also marked `translation_reviewed = false`, so it cannot be served.
 */
export async function translatePageToHindi(
  pageId: string,
): Promise<ActionResult<{ id: string; translated: number }>> {
  return staffAction('content', async (user) => {
    if (!idSchema.safeParse(pageId).success) return fail(NOT_FOUND);
    if (!isAiTranslateConfigured()) {
      return fail('AI translation is not configured. Add ANTHROPIC_API_KEY to enable it.');
    }
    const current = await getPageRow(pageId);
    if (!current) return fail(NOT_FOUND);
    const supabase = createAdminClient();
    const slug = current.slug;

    // 1. English source
    let english: EditorDoc | null = null;
    let englishRow: PageRow | null = current.locale === 'en' ? current : null;
    if (!englishRow) {
      const { data } = await supabase
        .from('pages')
        .select('*')
        .eq('slug', slug)
        .eq('locale', 'en')
        .maybeSingle();
      englishRow = data;
    }
    if (englishRow) {
      english = (await loadPage(englishRow.id))?.doc ?? null;
    } else {
      const def = DEFAULT_PAGES[slug]?.en;
      if (def) {
        english = {
          blocks: parseBlocks(def.blocks),
          settings: draftSettingsSchema.parse({
            title: def.title,
            slug,
            seoTitle: def.seoTitle ?? '',
            seoDescription: def.seoDescription ?? '',
            noindex: def.noindex ?? false,
          }),
        };
      }
    }
    if (!english || english.blocks.length === 0)
      return fail('There is no English version of this page to translate.');

    // 2. Translate every human-readable string (never URLs, ids, icon names – see collectTranslatable)
    const fields = collectPageTranslatables(english.blocks);
    for (const key of SETTINGS_KEYS) {
      if (isTranslatableText(english.settings[key])) fields[`@settings::${key}`] = english.settings[key];
    }
    const result = await translateToHindi(fields, `Page “${english.settings.title}” at /${slug}`);
    if (!result.ok) return fail(result.error);
    const blocks = applyPageTranslations(english.blocks, result.data);
    const translatedSetting = (key: (typeof SETTINGS_KEYS)[number]) =>
      result.data[`@settings::${key}`] ?? english.settings[key];

    // 3. Hindi page row
    let hindi: PageRow | null = current.locale === 'hi' ? current : null;
    if (!hindi) {
      const { data } = await supabase
        .from('pages')
        .select('*')
        .eq('slug', slug)
        .eq('locale', 'hi')
        .maybeSingle();
      hindi = data;
    }
    if (!hindi) {
      const { data, error } = await supabase
        .from('pages')
        .insert({
          slug,
          locale: 'hi',
          title: translatedSetting('title').slice(0, 160),
          status: 'draft',
          template: englishRow?.template ?? null,
          is_system: (englishRow?.is_system ?? false) || isBuiltInSlug(slug),
          translation_reviewed: false,
          created_by: user.id,
        })
        .select('*')
        .single();
      if (error || !data) return fail('Could not create the Hindi page. Please try again.');
      hindi = data;
    } else {
      const { data: draft } = await supabase
        .from('page_drafts')
        .select('blocks')
        .eq('page_id', hindi.id)
        .maybeSingle();
      if (draft) {
        // Keep the Hindi work that is about to be replaced.
        await insertVersion(hindi.id, parseBlocks(draft.blocks), {
          label: 'Hindi draft before AI translation',
          userId: user.id,
        });
      }
      if (hindi.status !== 'published') {
        await supabase.from('pages').update({ translation_reviewed: false }).eq('id', hindi.id);
      }
    }

    // 4. Hindi draft – flagged for review
    const settings: PageSettings = {
      ...settingsFromPage(hindi),
      title: translatedSetting('title').slice(0, 160),
      seoTitle: translatedSetting('seoTitle').slice(0, 160),
      seoDescription: translatedSetting('seoDescription').slice(0, 400),
      ogImage: english.settings.ogImage,
      noindex: english.settings.noindex,
      schemaToggles: english.settings.schemaToggles,
      translationPending: true,
    };
    const error = await writeDraft(hindi, { blocks, settings }, user.id);
    if (error) return fail('The translation could not be saved. Please try again.');
    await audit(user, 'page.translate', {
      entityType: 'page',
      entityId: hindi.id,
      summary: `AI-translated “${english.settings.title}” to Hindi (${Object.keys(fields).length} texts) – waiting for review`,
    });
    return ok(
      { id: hindi.id, translated: Object.keys(fields).length },
      'Hindi draft created. Review it before publishing.',
    );
  });
}

/* ---- saved reusable sections --------------------------------------------------------- */

export async function listSavedSections(): Promise<ActionResult<SavedSection[]>> {
  return staffAction('content', async () => {
    const { data } = await createAdminClient()
      .from('blocks_library')
      .select('id, name, block, created_at')
      .order('name')
      .limit(200);
    const sections: SavedSection[] = [];
    for (const row of data ?? []) {
      const parsed = blockInstanceSchema.safeParse(row.block);
      if (parsed.success)
        sections.push({ id: row.id, name: row.name, block: parsed.data, createdAt: row.created_at });
    }
    return ok(sections);
  });
}

export async function saveSection(name: string, block: BlockInstance): Promise<ActionResult<{ id: string }>> {
  return staffAction('content', async (user) => {
    const parsedName = z.string().trim().min(1, 'Give the section a name').max(80).safeParse(name);
    const parsedBlock = blockInstanceSchema.safeParse(block);
    if (!parsedName.success) return fail(parsedName.error.issues[0]?.message ?? 'Invalid name.');
    if (!parsedBlock.success || !getBlockDefinition(parsedBlock.data.type))
      return fail('This section cannot be saved.');
    const { data, error } = await createAdminClient()
      .from('blocks_library')
      .insert({ name: parsedName.data, block: asJson(parsedBlock.data), created_by: user.id })
      .select('id')
      .single();
    if (error || !data) return fail('Could not save the section. Please try again.');
    await audit(user, 'page.section.save', {
      entityType: 'blocks_library',
      entityId: data.id,
      summary: `Saved reusable section “${parsedName.data}” (${parsedBlock.data.type})`,
    });
    // pages that embed this saved section are cached under the pages tag
    invalidate(CACHE_TAGS.pages);
    return ok({ id: data.id }, 'Saved to “Saved sections”');
  });
}

export async function deleteSavedSection(id: string): Promise<ActionResult> {
  return staffAction('content', async (user) => {
    if (!idSchema.safeParse(id).success) return fail('Section not found.');
    const { data, error } = await createAdminClient()
      .from('blocks_library')
      .delete()
      .eq('id', id)
      .select('name')
      .maybeSingle();
    if (error || !data) return fail('Section not found.');
    await audit(user, 'page.section.delete', {
      entityType: 'blocks_library',
      entityId: id,
      summary: `Deleted reusable section “${data.name}”`,
    });
    // pages that embed this saved section are cached under the pages tag
    invalidate(CACHE_TAGS.pages);
    return ok(undefined, 'Section deleted');
  });
}

/* ---- pickers ------------------------------------------------------------------------- */

export async function listCategoryOptions(): Promise<ActionResult<SelectOption[]>> {
  return staffAction('content', async () => {
    const { data } = await createAdminClient()
      .from('categories')
      .select('slug, name_en, is_active')
      .order('sort_order')
      .order('name_en')
      .limit(500);
    return ok(
      (data ?? []).map((c) => ({ value: c.slug, label: c.is_active ? c.name_en : `${c.name_en} (hidden)` })),
    );
  });
}

/** Product search for the "hand-picked products" field; `ids` resolves already selected products. */
export async function searchProductOptions(input: {
  q?: string;
  ids?: string[];
}): Promise<ActionResult<ProductOption[]>> {
  return staffAction('content', async () => {
    const parsed = z
      .object({ q: z.string().trim().max(80).optional(), ids: z.array(idSchema).max(48).optional() })
      .safeParse(input);
    if (!parsed.success) return ok([]);
    const supabase = createAdminClient();
    let query = supabase.from('products').select('id, name_en, slug, status');
    if (parsed.data.ids) {
      if (parsed.data.ids.length === 0) return ok([]);
      query = query.in('id', parsed.data.ids);
    } else {
      // Strip characters that have a meaning in PostgREST filters / LIKE patterns.
      const term = (parsed.data.q ?? '').replace(/[%_,()\\*]/g, ' ').trim();
      if (term) query = query.ilike('name_en', `%${term}%`);
      query = query.neq('status', 'archived');
    }
    const { data } = await query.order('name_en').limit(parsed.data.ids ? 48 : 20);
    return ok((data ?? []).map((p) => ({ id: p.id, name: p.name_en, slug: p.slug, status: p.status })));
  });
}
