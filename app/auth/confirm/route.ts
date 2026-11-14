import type { NextRequest } from 'next/server';
import { afterSignIn } from '@/lib/account/post-sign-in';
import { cookieLocale, seeOther } from '@/lib/account/redirect';
import { emailOtpTypeSchema, safeNextPath } from '@/lib/auth/schemas';
import { isSupabaseConfigured } from '@/lib/env';
import { localePath, splitLocale } from '@/lib/i18n/routing';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * GET /auth/confirm?token_hash=…&type=signup|recovery|email|…&next=…
 * For e-mail templates that link straight to this site (recommended, works on any device):
 *   {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email            (Confirm signup)
 *   {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery         (Reset password)
 * Verifies the one-time token, starts the session and forwards to `next`
 * (recovery links go to /reset-password).
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const next = safeNextPath(params.get('next'));
  const locale = next ? splitLocale(next).locale : cookieLocale(request);
  const toLogin = (reason: 'link' | 'demo') => seeOther(`${localePath(locale, '/login')}?error=${reason}`);

  if (!isSupabaseConfigured) return toLogin('demo');
  const tokenHash = params.get('token_hash');
  const type = emailOtpTypeSchema.safeParse(params.get('type'));
  if (!tokenHash || !type.success) return toLogin('link');

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.verifyOtp({ type: type.data, token_hash: tokenHash });
    if (error || !data.user) return toLogin('link');
    await afterSignIn(supabase, data.user);
    const fallback = type.data === 'recovery' ? '/reset-password' : '/account';
    return seeOther(next ?? localePath(locale, fallback));
  } catch (error) {
    console.error('[auth] confirm failed', error);
    return toLogin('link');
  }
}
