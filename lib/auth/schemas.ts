/**
 * Auth input schemas + pure helpers (no server imports → unit-tested in tests/unit/auth-schemas.test.ts).
 *
 * Zod messages here are i18n KEYS (`errors.*` in the `auth` namespace), not prose:
 * the server actions translate them into the visitor's language (en / hi).
 */
import { z } from 'zod';
import { MOBILE_REGEX } from '@/lib/validation/india';

/* ---- phone -------------------------------------------------------------------- */

/**
 * '+91 98765-43210', '09876543210', '919876543210' → '9876543210'.
 * Returns null for anything that is not a 10-digit Indian mobile number (starts 6-9).
 */
export function normalizeIndianMobile(input: string | null | undefined): string | null {
  let digits = (input ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return MOBILE_REGEX.test(digits) ? digits : null;
}

/** Supabase Auth wants E.164. */
export function toE164(mobile10: string): string {
  return `+91${mobile10}`;
}

export const mobileSchema = z
  .string({ required_error: 'errors.phoneInvalid' })
  .trim()
  .transform((value, ctx) => {
    const mobile = normalizeIndianMobile(value);
    if (!mobile) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'errors.phoneInvalid' });
      return z.NEVER;
    }
    return mobile;
  });

/** Empty → undefined, otherwise a valid mobile. */
export const optionalMobileSchema = z
  .string()
  .trim()
  .optional()
  .transform((value, ctx) => {
    if (!value) return undefined;
    const mobile = normalizeIndianMobile(value);
    if (!mobile) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'errors.phoneInvalid' });
      return z.NEVER;
    }
    return mobile;
  });

/* ---- e-mail / password ---------------------------------------------------------- */

export const emailSchema = z
  .string({ required_error: 'errors.emailRequired' })
  .trim()
  .toLowerCase()
  .min(1, 'errors.emailRequired')
  .max(254, 'errors.emailInvalid')
  .email('errors.emailInvalid');

export const PASSWORD_MIN = 8;
/** bcrypt (Supabase Auth) only hashes the first 72 bytes. */
export const PASSWORD_MAX = 72;

/** 8–72 characters with at least one letter and one digit. */
export const passwordSchema = z
  .string({ required_error: 'errors.passwordMin' })
  .min(PASSWORD_MIN, 'errors.passwordMin')
  .max(PASSWORD_MAX, 'errors.passwordMax')
  .refine((value) => /\p{L}/u.test(value) && /\d/.test(value), 'errors.passwordWeak');

export const localeSchema = z.enum(['en', 'hi']).catch('en');

/* ---- forms ---------------------------------------------------------------------- */

const nextField = z.string().max(2000).optional();

export const loginSchema = z.object({
  email: emailSchema,
  // no strength rules on sign-in: older passwords must keep working
  password: z
    .string({ required_error: 'errors.passwordRequired' })
    .min(1, 'errors.passwordRequired')
    .max(200),
  next: nextField,
  locale: localeSchema,
});

export const signupSchema = z.object({
  full_name: z
    .string({ required_error: 'errors.nameRequired' })
    .trim()
    .min(2, 'errors.nameRequired')
    .max(80, 'errors.nameTooLong'),
  email: emailSchema,
  password: passwordSchema,
  phone: optionalMobileSchema,
  next: nextField,
  locale: localeSchema,
});

export const phoneOtpRequestSchema = z.object({
  phone: mobileSchema,
  locale: localeSchema,
});

export const phoneOtpVerifySchema = z.object({
  phone: mobileSchema,
  token: z
    .string({ required_error: 'errors.otpInvalid' })
    .transform((value) => value.replace(/\s/g, ''))
    .pipe(z.string().regex(/^\d{6}$/, 'errors.otpInvalid')),
  next: nextField,
  locale: localeSchema,
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
  locale: localeSchema,
});

export const newPasswordSchema = z
  .object({
    password: passwordSchema,
    confirm_password: z.string({ required_error: 'errors.passwordMismatch' }),
    locale: localeSchema,
  })
  .refine((value) => value.password === value.confirm_password, {
    path: ['confirm_password'],
    message: 'errors.passwordMismatch',
  });

/** Link types Supabase e-mails can carry (`/auth/confirm?token_hash=…&type=…`). */
export const emailOtpTypeSchema = z.enum([
  'signup',
  'invite',
  'magiclink',
  'recovery',
  'email_change',
  'email',
]);

/* ---- safe redirect target ---------------------------------------------------------- */

/**
 * `?next=` may only point back into this site. Accepts root-relative paths
 * ('/account/orders?page=2'); rejects absolute URLs, protocol-relative '//host',
 * backslash tricks ('/\host'), control characters and our own auth endpoints
 * (which would loop). Returns the normalised path or null.
 */
export function safeNextPath(next: unknown): string | null {
  if (typeof next !== 'string') return null;
  const value = next.trim();
  if (value.length === 0 || value.length > 1000) return null;
  if (!value.startsWith('/') || value.startsWith('//')) return null;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    // backslashes are treated as '/' by browsers; control characters are stripped by them
    if (code === 0x5c || code < 0x20 || code === 0x7f) return null;
  }
  let url: URL;
  try {
    url = new URL(value, 'http://internal.invalid');
  } catch {
    return null;
  }
  if (url.origin !== 'http://internal.invalid') return null;
  if (/^\/(auth|api)(\/|$)/.test(url.pathname)) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

/* ---- Supabase Auth error → message key ------------------------------------------------ */

export type AuthErrorLike = { code?: string | null; status?: number | null; message?: string | null };

/** Map a Supabase Auth error to an `auth.errors.*` key (never show raw provider text to customers). */
export function authErrorKey(error: AuthErrorLike): string {
  const code = error.code ?? '';
  const message = (error.message ?? '').toLowerCase();
  if (error.status === 429 || code.startsWith('over_') || message.includes('rate limit')) {
    return 'errors.rateLimited';
  }
  switch (code) {
    case 'invalid_credentials':
      return 'errors.invalidCredentials';
    case 'email_not_confirmed':
      return 'errors.emailNotConfirmed';
    case 'phone_not_confirmed':
      return 'errors.phoneNotConfirmed';
    case 'user_already_exists':
    case 'email_exists':
    case 'phone_exists':
      return 'errors.accountExists';
    case 'weak_password':
      return 'errors.passwordWeak';
    case 'same_password':
      return 'errors.samePassword';
    case 'otp_expired':
      return 'errors.otpExpired';
    case 'otp_disabled':
    case 'signup_disabled':
    case 'email_provider_disabled':
      return 'errors.signupDisabled';
    case 'phone_provider_disabled':
    case 'sms_send_failed':
      return 'errors.smsUnavailable';
    case 'provider_disabled':
    case 'oauth_provider_not_supported':
      return 'errors.providerUnavailable';
    case 'user_banned':
      return 'errors.accountBlocked';
    case 'session_not_found':
    case 'session_expired':
    case 'user_not_found':
      return 'errors.sessionExpired';
    default:
      break;
  }
  if (message.includes('invalid login credentials')) return 'errors.invalidCredentials';
  if (message.includes('token has expired') || message.includes('invalid otp')) return 'errors.otpExpired';
  return 'errors.generic';
}
