import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { PageEditor } from '@/components/pagebuilder/Editor';
import { isAiTranslateConfigured } from '@/lib/ai/translate';
import { requirePermission } from '@/lib/auth/session';
import { getSiteSettings } from '@/lib/data/settings';
import { SITE_URL } from '@/lib/env';
import { localePath } from '@/lib/i18n/routing';
import { defaultBlocks, loadPage } from '@/lib/pagebuilder/drafts';
import { fillBrand } from '@/lib/seo/metadata';
import { isAdminClientConfigured } from '@/lib/supabase/admin';

export const metadata: Metadata = { title: 'Edit page' };

/**
 * Server actions called from this route (autosave, publish, AI translation) run
 * under this limit. Translating a long page makes several API calls in a row.
 */
export const maxDuration = 300;

type Props = { params: Promise<{ id: string }> };

/** Admin → Pages → editor. Loads draft → live version → built-in content and hands it to the client editor. */
export default async function PageEditorRoute({ params }: Props) {
  const user = await requirePermission('content');
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success || !isAdminClientConfigured()) notFound();

  const [loaded, settings] = await Promise.all([loadPage(id), getSiteSettings()]);
  if (!loaded) notFound();
  const { page } = loaded;

  return (
    <PageEditor
      // A different page (or language version) is a different editing session.
      key={page.id}
      page={{
        id: page.id,
        slug: page.slug,
        locale: page.locale,
        status: page.status,
        slugLocked: loaded.isBuiltIn,
        isBuiltIn: loaded.isBuiltIn,
        publishedAt: page.published_at,
        scheduledAt: page.scheduled_publish_at,
        canDiscard: Boolean(page.published_version_id) || defaultBlocks(page.slug, page.locale) !== null,
      }}
      initialDoc={loaded.doc}
      hasDraft={loaded.hasDraft}
      previewPath={localePath(page.locale, `/preview/${page.id}`)}
      siblings={loaded.siblings}
      isAdmin={user.profile.role === 'admin'}
      aiConfigured={isAiTranslateConfigured()}
      seo={{
        siteUrl: SITE_URL,
        titleTemplate: fillBrand(settings.seo.title_template, settings),
        defaultDescription:
          page.locale === 'hi' ? settings.brand.description_hi : settings.brand.description_en,
        tokens: {
          brand: settings.brand.name,
          city: settings.brand.city,
          state: settings.brand.state,
          phone: settings.contact.phone,
          email: settings.contact.email,
          year: String(new Date().getFullYear()),
        },
      }}
    />
  );
}
