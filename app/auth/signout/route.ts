import type { NextRequest } from 'next/server';
import { cookieLocale, seeOther } from '@/lib/account/redirect';
import { isSupabaseConfigured } from '@/lib/env';
import { isLocale, localePath } from '@/lib/i18n/routing';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * POST /auth/signout  (plain <form method="post">, works without JavaScript)
 * Ends the session and goes home. POST only: a GET must never sign anyone out
 * (link prefetchers, <img> tags). The session cookies are SameSite=Lax, so a
 * cross-site form cannot act on a signed-in visitor either.
 */
export async function POST(request: NextRequest) {
  let locale = cookieLocale(request);
  try {
    const posted = (await request.formData()).get('locale');
    if (isLocale(posted)) locale = posted;
  } catch {
    // no form body: keep the cookie locale
  }

  if (isSupabaseConfigured) {
    try {
      const supabase = await createClient();
      await supabase.auth.signOut();
    } catch (error) {
      console.error('[auth] signout failed', error);
    }
  }
  return seeOther(localePath(locale, '/'));
}

export function GET() {
  return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'POST' } });
}
