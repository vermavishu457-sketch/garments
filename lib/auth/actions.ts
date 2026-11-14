'use server';

/**
 * Authentication server actions (Supabase Auth: e-mail + password, phone OTP, Google).
 *
 * HOW ROLES ARE ENFORCED (customer · b2b · staff · admin) — four layers, none trusts the client:
 *
 *  1. proxy.ts            First gate. `/account/*` needs a session; `/admin/*` needs
 *                         profiles.role admin|staff (else → /account?denied=admin). Signed-in
 *                         visitors are bounced away from /login, /signup, /otp, /forgot-password.
 *  2. Layout / page guards (lib/auth/session.ts) `requireUser()` in the account layout,
 *                         `requireStaff()` in the admin layout, `requirePermission('orders')` in
 *                         each admin page. They verify the JWT with `auth.getUser()` and read the
 *                         role from `profiles` on the server.
 *  3. Action wrappers     (lib/actions.ts) `userAction` (any signed-in customer), `staffAction(permission)`
 *                         (admin, or staff holding that permission), `publicAction` (guests; rate
 *                         limit + bot check + Zod). Every mutation re-checks, whatever the UI showed.
 *  4. Postgres RLS        Customers read/write only their own rows; staff policies use is_staff() /
 *                         has_permission(); wholesale `price_tiers` need is_approved_b2b().
 *
 *  customer  default role of every new auth user (trigger `handle_new_user`).
 *  b2b       a customer whose business application was approved. A customer can only move
 *            `b2b_status` none|rejected → pending (lib/account/actions.ts → applyForBusinessAction);
 *            the trigger `protect_profile_columns` silently reverts any other change to role,
 *            b2b_status, credit_limit, credit_terms_days or staff_permissions. Approval (role = 'b2b',
 *            b2b_status = 'approved') is an admin action with the service role.
 *  staff     set by an admin in Admin → Team; areas limited by `profiles.staff_permissions`.
 *  admin     everything; first admin is created with `npm run admin:promote -- you@example.com`.
 *
 * Nothing in this file can change a role: sign-up metadata only carries name, phone and language.
 */

import { unstable_rethrow } from 'next/navigation';
import { actionI18n, parseForm, type Translator } from '@/lib/account/i18n';
import { afterSignIn } from '@/lib/account/post-sign-in';
import { isStaffRole } from '@/lib/auth/permissions';
import { SITE_URL, isSupabaseConfigured } from '@/lib/env';
import { localePath, type Locale } from '@/lib/i18n/routing';
import { botFieldsFromFormData, checkBot } from '@/lib/security/bot';
import { LIMITS, rateLimit } from '@/lib/security/rate-limit';
import { createClient } from '@/lib/supabase/server';
import { fail, ok, type ActionResult } from '@/lib/utils';
import {
  authErrorKey,
  forgotPasswordSchema,
  loginSchema,
  newPasswordSchema,
  phoneOtpRequestSchema,
  phoneOtpVerifySchema,
  safeNextPath,
  signupSchema,
  toE164,
} from './schemas';

type Ctx = { locale: Locale; t: Translator };

/** Shared shell: translated messages, demo-mode guard, no thrown errors reaching the client. */
async function authAction<T>(
  localeHint: unknown,
  handler: (ctx: Ctx) => Promise<ActionResult<T>>,
): Promise<ActionResult<T>> {
  const ctx = await actionI18n('auth', localeHint);
  if (!isSupabaseConfigured) return fail(ctx.t('errors.demo'));
  try {
    return await handler(ctx);
  } catch (error) {
    unstable_rethrow(error);
    console.error('[auth] unexpected error', error);
    return fail(ctx.t('errors.generic'));
  }
}

/** Where to go after sign-in: the validated `?next=`, else /admin for staff, else /account. */
function destination(next: string | undefined, locale: Locale, role: string | null): string {
  return safeNextPath(next) ?? localePath(locale, isStaffRole(role) ? '/admin' : '/account');
}

/** Supabase redirects back here (PKCE); the route handler exchanges the code and forwards to `next`. */
function callbackUrl(next: string): string {
  return `${SITE_URL}/auth/callback?next=${encodeURIComponent(next)}`;
}

/* ---- e-mail + password ------------------------------------------------------------- */

export async function signInWithPasswordAction(
  formData: FormData,
): Promise<ActionResult<{ redirectTo: string }>> {
  return authAction(formData.get('locale'), async ({ locale, t }) => {
    const input = parseForm(loginSchema, formData, t);
    if (!input.ok) return input.error;
    const { email, password, next } = input.data;

    // per IP and per account, so one address cannot be brute-forced from many IPs
    const [byIp, byEmail] = await Promise.all([
      rateLimit('login', LIMITS.login),
      rateLimit('login:id', { ...LIMITS.login, identifier: email }),
    ]);
    if (!byIp.ok || !byEmail.ok) return fail(t('errors.rateLimited'));

    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.user) return fail(t(authErrorKey(error ?? {})));

    const { role } = await afterSignIn(supabase, data.user);
    return ok({ redirectTo: destination(next, locale, role) }, t('login.success'));
  });
}

export async function signUpAction(
  formData: FormData,
): Promise<ActionResult<{ redirectTo: string | null; email: string }>> {
  return authAction(formData.get('locale'), async ({ locale, t }) => {
    const input = parseForm(signupSchema, formData, t);
    if (!input.ok) return input.error;
    const { email, password, full_name, phone, next } = input.data;

    if (!(await rateLimit('signup', LIMITS.signup)).ok) return fail(t('errors.rateLimited'));
    if (!(await checkBot(botFieldsFromFormData(formData))).ok) return fail(t('errors.bot'));

    const target = safeNextPath(next) ?? localePath(locale, '/account');
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: callbackUrl(target),
        // read by the `handle_new_user` trigger (name, language) and afterSignIn (phone)
        data: { full_name, preferred_language: locale, ...(phone ? { phone } : {}) },
      },
    });
    if (error) return fail(t(authErrorKey(error)));

    // E-mail confirmation switched off in Supabase → we already have a session.
    if (data.session && data.user) {
      await afterSignIn(supabase, data.user);
      return ok({ redirectTo: target, email }, t('signup.successSignedIn'));
    }
    // Confirmation required. Supabase answers the same way for an address that is
    // already registered, so this message never reveals whether an account exists.
    return ok({ redirectTo: null, email }, t('signup.successConfirm'));
  });
}

/* ---- phone OTP ------------------------------------------------------------------------ */

export async function requestPhoneOtpAction(formData: FormData): Promise<ActionResult<{ phone: string }>> {
  return authAction(formData.get('locale'), async ({ locale, t }) => {
    const input = parseForm(phoneOtpRequestSchema, formData, t);
    if (!input.ok) return input.error;
    const { phone } = input.data;

    // Each SMS costs money: limit per IP and per number, and keep bots out.
    const [byIp, byPhone] = await Promise.all([
      rateLimit('otp', LIMITS.otp),
      rateLimit('otp:id', { ...LIMITS.otp, identifier: phone }),
    ]);
    if (!byIp.ok || !byPhone.ok) return fail(t('errors.rateLimited'));
    if (!(await checkBot(botFieldsFromFormData(formData))).ok) return fail(t('errors.bot'));

    const supabase = await createClient();
    const { error } = await supabase.auth.signInWithOtp({
      phone: toE164(phone),
      options: { shouldCreateUser: true, data: { preferred_language: locale } },
    });
    if (error) return fail(t(authErrorKey(error)));
    return ok({ phone }, t('otp.sent', { phone: maskPhone(phone) }));
  });
}

export async function verifyPhoneOtpAction(
  formData: FormData,
): Promise<ActionResult<{ redirectTo: string }>> {
  return authAction(formData.get('locale'), async ({ locale, t }) => {
    const input = parseForm(phoneOtpVerifySchema, formData, t);
    if (!input.ok) return input.error;
    const { phone, token, next } = input.data;

    // 6 digits = 1,000,000 codes: cap the guesses per number (Supabase also expires the code).
    const limited = await rateLimit('otp:verify', { ...LIMITS.login, identifier: phone });
    if (!limited.ok) return fail(t('errors.rateLimited'));

    const supabase = await createClient();
    const { data, error } = await supabase.auth.verifyOtp({ phone: toE164(phone), token, type: 'sms' });
    if (error || !data.user) {
      const key = error ? authErrorKey(error) : 'errors.otpExpired';
      return fail(t(key === 'errors.generic' ? 'errors.otpExpired' : key));
    }

    const { role } = await afterSignIn(supabase, data.user);
    return ok({ redirectTo: destination(next, locale, role) }, t('login.success'));
  });
}

/* ---- Google ------------------------------------------------------------------------------ */

/** Returns the Google consent URL; the browser navigates to it. The PKCE verifier is stored in a cookie. */
export async function signInWithGoogleAction(
  next: string | null,
  localeHint: string,
): Promise<ActionResult<{ url: string }>> {
  return authAction(localeHint, async ({ locale, t }) => {
    if (!(await rateLimit('login', LIMITS.login)).ok) return fail(t('errors.rateLimited'));
    const target = safeNextPath(next) ?? localePath(locale, '/account');
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: callbackUrl(target), skipBrowserRedirect: true },
    });
    if (error || !data.url) return fail(t(error ? authErrorKey(error) : 'errors.providerUnavailable'));
    return ok({ url: data.url });
  });
}

/* ---- forgot / reset password ------------------------------------------------------------------ */

export async function requestPasswordResetAction(formData: FormData): Promise<ActionResult> {
  return authAction(formData.get('locale'), async ({ locale, t }) => {
    const input = parseForm(forgotPasswordSchema, formData, t);
    if (!input.ok) return input.error;
    const { email } = input.data;

    const [byIp, byEmail] = await Promise.all([
      rateLimit('reset', LIMITS.otp),
      rateLimit('reset:id', { ...LIMITS.otp, identifier: email }),
    ]);
    if (!byIp.ok || !byEmail.ok) return fail(t('errors.rateLimited'));
    if (!(await checkBot(botFieldsFromFormData(formData))).ok) return fail(t('errors.bot'));

    const supabase = await createClient();
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: callbackUrl(localePath(locale, '/reset-password')),
    });
    // Same answer whether or not the address has an account (and whatever Supabase said),
    // so this form cannot be used to find out who is registered.
    if (error) console.error('[auth] resetPasswordForEmail:', error.code ?? error.message);
    return ok(undefined, t('forgot.sent'));
  });
}

/** Set a new password. Needs the session created by the recovery link (see /auth/callback, /auth/confirm). */
export async function updatePasswordAction(
  formData: FormData,
): Promise<ActionResult<{ redirectTo: string }>> {
  return authAction(formData.get('locale'), async ({ locale, t }) => {
    const input = parseForm(newPasswordSchema, formData, t);
    if (!input.ok) return input.error;

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return fail(t('errors.sessionExpired'));

    const { error } = await supabase.auth.updateUser({ password: input.data.password });
    if (error) return fail(t(authErrorKey(error)));

    const { role } = await afterSignIn(supabase, user);
    return ok({ redirectTo: destination(undefined, locale, role) }, t('reset.success'));
  });
}

/** 98765 43210 → ••••••3210 (toast text; never echo the full number back). */
function maskPhone(phone: string): string {
  return `••••••${phone.slice(-4)}`;
}
