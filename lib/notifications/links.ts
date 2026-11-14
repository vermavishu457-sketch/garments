import 'server-only';

import { SITE_URL } from '@/lib/env';
import { localePath, type Locale } from '@/lib/i18n/routing';
import { signToken, verifyToken } from '@/lib/security/tokens';
import { normalizeEmail } from './routing';

/** Absolute, locale-prefixed URL for links inside e-mails and WhatsApp messages. */
export function absoluteUrl(locale: Locale, path: string): string {
  if (/^https?:\/\//.test(path)) return path;
  return `${SITE_URL}${localePath(locale, path)}`;
}

// Unsubscribe links must keep working long after the mail was sent.
const UNSUBSCRIBE_TTL_SECONDS = 60 * 60 * 24 * 365 * 2;
type UnsubscribePayload = { p: 'unsub'; e: string };

/** Signed token that identifies the address (no login needed, cannot be forged or enumerated). */
export function unsubscribeToken(email: string): string {
  return signToken(
    { p: 'unsub', e: email.trim().toLowerCase() } satisfies UnsubscribePayload,
    UNSUBSCRIBE_TTL_SECONDS,
  );
}

/** → the e-mail address the token was issued for, or null when it is invalid / expired. */
export function readUnsubscribeToken(token: string | null | undefined): string | null {
  const payload = verifyToken<UnsubscribePayload>(token);
  if (!payload || payload.p !== 'unsub') return null;
  return normalizeEmail(payload.e);
}

/** One-click endpoint (List-Unsubscribe header + the "Unsubscribe" link in marketing mails). */
export function unsubscribeUrl(email: string, locale: Locale): string {
  return `${SITE_URL}/api/unsubscribe?t=${encodeURIComponent(unsubscribeToken(email))}&l=${locale}`;
}

/** Footer link of every mail: a page where the reader reviews / changes e-mail preferences. */
export function preferencesUrl(email: string, locale: Locale): string {
  return `${absoluteUrl(locale, '/unsubscribe')}?t=${encodeURIComponent(unsubscribeToken(email))}`;
}
