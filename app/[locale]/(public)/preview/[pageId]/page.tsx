import type { Metadata } from 'next';
import { cookies, draftMode } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { z } from 'zod';
import { PageBlocks } from '@/components/blocks/BlockRenderer';
import { PreviewBridge } from '@/components/pagebuilder/PreviewBridge';
import { can } from '@/lib/auth/permissions';
import { getSessionUser } from '@/lib/auth/session';
import { slugToPath } from '@/lib/data/pages';
import { localePath, type Locale } from '@/lib/i18n/routing';
import { PREVIEW_COOKIE, loadPreview } from '@/lib/pagebuilder/drafts';
import { verifyToken } from '@/lib/security/tokens';
import { isAdminClientConfigured } from '@/lib/supabase/admin';

/**
 * Draft preview: renders the page's DRAFT with the same server components as
 * the live site, inside the public layout (header / footer), so what the admin
 * sees is exactly what will be published.
 *
 * Who may see it:
 *   · signed-in staff with the "content" permission (the editor's iframe), or
 *   · anyone holding a signed, expiring token: `?token=…` on this URL, or the
 *     cookie set by /api/preview together with Next.js Draft Mode (shareable link).
 * Always dynamic, never indexed.
 */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Draft preview',
  robots: { index: false, follow: false, nocache: true },
};

type Props = {
  params: Promise<{ locale: string; pageId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

function tokenAllows(token: string | undefined, pageId: string): boolean {
  try {
    return verifyToken<{ page: string }>(token)?.page === pageId;
  } catch {
    return false; // APP_SECRET missing in production → no token access
  }
}

function Denied() {
  return (
    <section className="container py-section text-center">
      <h1 className="font-display text-display-sm">This preview link is not valid</h1>
      <p className="mx-auto mt-4 max-w-md text-muted-foreground">
        Preview links expire after 7 days. Ask the person who shared it for a new link, or sign in to the
        admin.
      </p>
    </section>
  );
}

export default async function DraftPreviewPage({ params, searchParams }: Props) {
  const { locale: rawLocale, pageId } = await params;
  const locale = rawLocale as Locale;
  setRequestLocale(locale);
  const query = await searchParams;
  if (!z.string().uuid().safeParse(pageId).success || !isAdminClientConfigured()) notFound();

  const user = await getSessionUser().catch(() => null);
  const isStaff = Boolean(user && can(user.profile, 'content'));
  let viaToken = false;
  if (!isStaff) {
    const queryToken = first(query.token);
    viaToken = tokenAllows(queryToken, pageId);
    if (!viaToken && (await draftMode()).isEnabled) {
      viaToken = tokenAllows((await cookies()).get(PREVIEW_COOKIE)?.value, pageId);
    }
    if (!viaToken) return <Denied />;
  }

  // "View" in the version history: staff can render one specific stored version.
  const versionId = isStaff ? first(query.version) : undefined;
  const preview = await loadPreview(
    pageId,
    versionId && z.string().uuid().safeParse(versionId).success ? versionId : undefined,
  );
  if (!preview) notFound();

  // Each page row belongs to one language; make the URL (and <html lang>) match it.
  if (preview.page.locale !== locale) {
    const search = new URLSearchParams();
    for (const key of ['token', 'version']) {
      const value = first(query[key]);
      if (value) search.set(key, value);
    }
    const suffix = search.size ? `?${search.toString()}` : '';
    redirect(`${localePath(preview.page.locale, `/preview/${pageId}`)}${suffix}`);
  }

  const livePath = localePath(preview.page.locale, slugToPath(preview.page.slug));
  return (
    <>
      <PreviewBridge
        label={`${versionId ? 'Saved version' : preview.isDraft ? 'Draft preview' : 'Preview'} · ${preview.page.title}`}
        exitHref={`/api/preview/exit?to=${encodeURIComponent(livePath)}`}
        showExit={viaToken}
      />
      <PageBlocks blocks={preview.blocks} locale={locale} preview updatedAt={preview.updatedAt} />
    </>
  );
}
