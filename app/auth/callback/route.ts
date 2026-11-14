import type { NextRequest } from 'next/server';
import { afterSignIn } from '@/lib/account/post-sign-in';
import { cookieLocale, seeOther } from '@/lib/account/redirect';
import { isStaffRole } from '@/lib/auth/permissions';
import { safeNextPath } from '@/lib/auth/schemas';
import { isSupabaseConfigured } from '@/lib/env';
import { localePath, splitLocale } from '@/lib/i18n/routing';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * GET /auth/callback?code=…&next=…
 * Landing URL for Google sign-in and for the links in Supabase's default e-mails
 * (confirm sign-up, reset password). Exchanges the PKCE code for a session cookie,
 * attaches guest orders / quotes to the account, then forwards to the validated `next`.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const next = safeNextPath(params.get('next'));
  const locale = next ? splitLocale(next).locale : cookieLocale(request);
  const toLogin = (reason: 'link' | 'oauth' | 'demo') =>
    seeOther(`${localePath(locale, '/login')}?error=${reason}`);

  if (!isSupabaseConfigured) return toLogin('demo');
  const code = params.get('code');
  // no code: the provider reported an error or the visitor pressed "Cancel" on Google
  if (!code) return toLogin(params.get('error') ? 'oauth' : 'link');

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    // Fails when the link is old, already used, or opened in a different browser
    // than the one that started the flow (the PKCE verifier lives in a cookie).
    if (error || !data.user) return toLogin('link');
    const { role } = await afterSignIn(supabase, data.user);
    return seeOther(next ?? localePath(locale, isStaffRole(role) ? '/admin' : '/account'));
  } catch (error) {
    console.error('[auth] callback failed', error);
    return toLogin('link');
  }
}
