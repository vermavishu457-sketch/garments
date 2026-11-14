import { cookies, draftMode } from 'next/headers';
import { redirect } from 'next/navigation';
import type { NextRequest } from 'next/server';
import { localePath } from '@/lib/i18n/routing';
import { PREVIEW_COOKIE, PREVIEW_TOKEN_TTL_SECONDS, getPageRow } from '@/lib/pagebuilder/drafts';
import { verifyToken } from '@/lib/security/tokens';

/**
 * Shareable draft-preview link:  /api/preview?token=<signed token>
 *
 * Verifies the HMAC-signed, expiring token (created by the editor's "Preview"
 * button), turns on Next.js Draft Mode for this browser, remembers the token in
 * an httpOnly cookie (it names the ONE page this visitor may preview) and
 * redirects to the preview page. No account needed; nothing is indexed.
 */
export const dynamic = 'force-dynamic';

function invalid(): Response {
  return new Response('This preview link is invalid or has expired.', {
    status: 401,
    headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });
}

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token');
  let pageId: string | null = null;
  try {
    const payload = verifyToken<{ page: string }>(token);
    pageId = typeof payload?.page === 'string' ? payload.page : null;
  } catch {
    pageId = null; // APP_SECRET missing in production
  }
  if (!token || !pageId) return invalid();

  const page = await getPageRow(pageId);
  if (!page) return invalid();

  (await draftMode()).enable();
  (await cookies()).set(PREVIEW_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: PREVIEW_TOKEN_TTL_SECONDS,
  });
  redirect(localePath(page.locale, `/preview/${pageId}`));
}
