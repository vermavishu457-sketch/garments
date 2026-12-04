import type { NextRequest } from 'next/server';
import { cookieLocale, seeOther } from '@/lib/account/redirect';
import { isSupabaseConfigured } from '@/lib/env';
import { isLocale, localePath } from '@/lib/i18n/routing';
import { isStaffRole } from '@/lib/auth/permissions';
import { createClient } from '@/lib/supabase/server';
import { forgetBooksResponse } from '@/lib/tally/signout';

export const dynamic = 'force-dynamic';

/**
 * POST /auth/signout  (plain <form method="post">, works without JavaScript)
 * Ends the session and goes home. POST only: a GET must never sign anyone out
 * (link prefetchers, <img> tags). The session cookies are SameSite=Lax, so a
 * cross-site form cannot act on a signed-in visitor either.
 *
 * A signed-in admin / staff member gets a tiny page instead of a bare redirect: it
 * deletes this browser's copy of their accounts books (IndexedDB, /admin/tally cloud
 * mode) before going home, so the books do not stay readable on a shared computer
 * (lib/tally/signout.ts). Without JavaScript it continues home straight away.
 * Customers can never hold cloud books, so they keep the plain redirect.
 */
export async function POST(request: NextRequest) {
  let locale = cookieLocale(request);
  try {
    const posted = (await request.formData()).get('locale');
    if (isLocale(posted)) locale = posted;
  } catch {
    // no form body: keep the cookie locale
  }

  let userId: string | null = null;
  if (isSupabaseConfigured) {
    try {
      const supabase = await createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        // Read the role before signing out (RLS needs the session).
        const { data: profile } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', user.id)
          .maybeSingle();
        if (isStaffRole(profile?.role)) userId = user.id;
      }
      await supabase.auth.signOut();
    } catch (error) {
      console.error('[auth] signout failed', error);
    }
  }
  const home = localePath(locale, '/');
  return userId ? forgetBooksResponse(userId, home) : seeOther(home);
}

export function GET() {
  return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'POST' } });
}
