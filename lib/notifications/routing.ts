/**
 * Pure routing rules for notifications (unit-tested in tests/unit/notifications-routing.test.ts).
 * No Supabase, no env, no I/O: the dispatcher loads the data and asks these
 * functions "may this message go out on this channel, to whom, in which language?".
 */
import type { Enums, Json } from '@/types/database';
import type { NotificationEvent, NotificationEventType } from './events';

export type Lang = 'en' | 'hi';
export type MessageCategory = 'transactional' | 'marketing';

/* ---- language ---------------------------------------------------------------- */

/** First valid locale wins: pickLanguage(order.language, profile.preferred_language) → 'en' | 'hi'. */
export function pickLanguage(...candidates: unknown[]): Lang {
  for (const candidate of candidates) {
    if (candidate === 'en' || candidate === 'hi') return candidate;
  }
  return 'en';
}

/* ---- categories -------------------------------------------------------------- */

/** Marketing-type events need explicit consent and honour the suppression list. Everything else is transactional. */
export const MARKETING_EVENTS: readonly NotificationEventType[] = ['cart.abandoned', 'review.request'];

export function categoryFor(type: NotificationEventType): MessageCategory {
  return MARKETING_EVENTS.includes(type) ? 'marketing' : 'transactional';
}

/* ---- addresses --------------------------------------------------------------- */

const EMAIL_RE = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

export function normalizeEmail(value: string | null | undefined): string | null {
  const email = (value ?? '').trim().toLowerCase();
  return EMAIL_RE.test(email) ? email : null;
}

/** WhatsApp Cloud API wants the number in international format without "+": 91XXXXXXXXXX. */
export function toWhatsAppNumber(value: string | null | undefined): string | null {
  const digits = (value ?? '').replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  return null;
}

/** STAFF_ALERT_EMAILS (comma separated env) + the private `staff_emails` setting, valid and de-duplicated. */
export function staffRecipients(
  envList: string | null | undefined,
  settingList: readonly string[] | null | undefined,
): string[] {
  const all = [...(envList ?? '').split(/[,;\s]+/), ...(settingList ?? [])];
  const seen = new Set<string>();
  for (const raw of all) {
    const email = normalizeEmail(raw);
    if (email) seen.add(email);
  }
  return [...seen];
}

/* ---- preferences & consent --------------------------------------------------- */

export type NotificationPrefs = { email: boolean; whatsapp: boolean; in_app: boolean };
export const DEFAULT_PREFS: NotificationPrefs = { email: true, whatsapp: false, in_app: true };

/** profiles.notification_prefs is jsonb: tolerate anything, fall back to the column default per key. */
export function parsePrefs(value: unknown): NotificationPrefs {
  const record = typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {};
  const read = (key: keyof NotificationPrefs): boolean => {
    const v = (record as Record<string, unknown>)[key];
    return typeof v === 'boolean' ? v : DEFAULT_PREFS[key];
  };
  return { email: read('email'), whatsapp: read('whatsapp'), in_app: read('in_app') };
}

/**
 * Consent ticked on a public form and stored in a jsonb column (enquiries.meta, quotes.utm).
 *  - `whatsapp_opt_in` / `marketing_opt_in` (canonical), `<kind>_consent`, or a nested
 *    `consent: { whatsapp, marketing }` object;
 *  - `consent_updates` — the enquiry form's "send me updates on WhatsApp / e-mail" box — counts as
 *    WhatsApp consent for replies about that enquiry, never as marketing consent.
 * Only `true` (or the string 'true', because quotes.utm is a string map) counts.
 */
export function formConsent(meta: unknown, kind: 'whatsapp' | 'marketing'): boolean {
  if (typeof meta !== 'object' || meta === null || Array.isArray(meta)) return false;
  const record = meta as Record<string, unknown>;
  const yes = (value: unknown): boolean => value === true || value === 'true';
  if (yes(record[`${kind}_opt_in`]) || yes(record[`${kind}_consent`])) return true;
  if (kind === 'whatsapp' && yes(record.consent_updates)) return true;
  const nested = record.consent;
  return (
    typeof nested === 'object' &&
    nested !== null &&
    !Array.isArray(nested) &&
    yes((nested as Record<string, unknown>)[kind])
  );
}

/* ---- recipient ---------------------------------------------------------------- */

/** The profile columns the router needs (a subset of `profiles`). */
export type ProfileLike = {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  preferred_language: string;
  whatsapp_opt_in: boolean;
  marketing_opt_in: boolean;
  notification_prefs: unknown;
};

export type Recipient = {
  /** null for guests → no in-app notification */
  userId: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  locale: Lang;
  whatsappOptIn: boolean;
  marketingOptIn: boolean;
  inApp: boolean;
};

/**
 * Who a customer message goes to. Contact details typed on the order / quote / enquiry win over the
 * profile (that is where the customer asked to be reached); consent is the profile's opt-in OR the
 * box ticked on the form; language is the first valid candidate, then the profile's, then English.
 */
export function buildRecipient(input: {
  profile?: ProfileLike | null;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  /** e.g. [order.language] – checked before profile.preferred_language */
  languages?: unknown[];
  formWhatsappConsent?: boolean;
  formMarketingConsent?: boolean;
}): Recipient {
  const profile = input.profile ?? null;
  return {
    userId: profile?.id ?? null,
    name: input.name?.trim() || profile?.full_name?.trim() || null,
    email: normalizeEmail(input.email) ?? normalizeEmail(profile?.email),
    phone: toWhatsAppNumber(input.phone) ? (input.phone ?? null) : (profile?.phone ?? input.phone ?? null),
    locale: pickLanguage(...(input.languages ?? []), profile?.preferred_language),
    whatsappOptIn: Boolean(profile?.whatsapp_opt_in) || Boolean(input.formWhatsappConsent),
    marketingOptIn: Boolean(profile?.marketing_opt_in) || Boolean(input.formMarketingConsent),
    inApp: parsePrefs(profile?.notification_prefs).in_app,
  };
}

/* ---- channel eligibility ------------------------------------------------------ */

export type SkipReason =
  | 'no_address'
  | 'no_marketing_consent'
  | 'suppressed'
  | 'email_not_configured'
  | 'no_phone'
  | 'no_template'
  | 'not_opted_in'
  | 'whatsapp_api_disabled'
  | 'whatsapp_api_not_configured'
  | 'in_app_disabled'
  | 'no_account';

export type Decision = { send: true } | { send: false; reason: SkipReason };
const skip = (reason: SkipReason): Decision => ({ send: false, reason });

export const SKIP_REASON_TEXT: Record<SkipReason, string> = {
  no_address: 'No e-mail address on file',
  no_marketing_consent: 'Customer has not opted in to marketing e-mails',
  suppressed: 'Address is on the suppression list (unsubscribed / bounced)',
  email_not_configured: 'RESEND_API_KEY is not set',
  no_phone: 'No valid mobile number on file',
  no_template: 'No approved WhatsApp template for this message',
  not_opted_in: 'Customer has not opted in to WhatsApp updates',
  whatsapp_api_disabled: 'WhatsApp Business API is switched off in settings',
  whatsapp_api_not_configured: 'WHATSAPP_CLOUD_API_TOKEN / WHATSAPP_PHONE_NUMBER_ID are not set',
  in_app_disabled: 'Customer switched in-app notifications off',
  no_account: 'Guest (no account)',
};

/**
 * E-mail rules:
 *  - transactional mail always goes out when we have an address (unless the address hard-bounced /
 *    complained, i.e. is suppressed for 'transactional' or 'all');
 *  - marketing mail needs consent AND must not be suppressed for 'marketing'.
 */
export function emailDecision(input: {
  address: string | null | undefined;
  category: MessageCategory;
  marketingConsent: boolean;
  /** email_suppressions.categories for this address, or null when it is not on the list */
  suppressedCategories: readonly string[] | null | undefined;
  providerConfigured: boolean;
}): Decision {
  if (!normalizeEmail(input.address)) return skip('no_address');
  if (input.category === 'marketing' && !input.marketingConsent) return skip('no_marketing_consent');
  const suppressed = input.suppressedCategories ?? [];
  if (suppressed.includes('all') || suppressed.includes(input.category)) return skip('suppressed');
  if (!input.providerConfigured) return skip('email_not_configured');
  return { send: true };
}

/**
 * WhatsApp Business API rules: an approved template exists, the customer opted in, and the API is
 * both configured (env) and enabled (Admin → Settings). One-time codes use an authentication
 * template and do not need the marketing-style opt-in (`requiresOptIn: false`).
 */
export function whatsappDecision(input: {
  phone: string | null | undefined;
  optedIn: boolean;
  hasTemplate: boolean;
  apiEnabled: boolean;
  apiConfigured: boolean;
  requiresOptIn?: boolean;
}): Decision {
  if (!toWhatsAppNumber(input.phone)) return skip('no_phone');
  if (!input.hasTemplate) return skip('no_template');
  if ((input.requiresOptIn ?? true) && !input.optedIn) return skip('not_opted_in');
  if (!input.apiEnabled) return skip('whatsapp_api_disabled');
  if (!input.apiConfigured) return skip('whatsapp_api_not_configured');
  return { send: true };
}

export function inAppDecision(input: { userId: string | null | undefined; inAppEnabled: boolean }): Decision {
  if (!input.userId) return skip('no_account');
  if (!input.inAppEnabled) return skip('in_app_disabled');
  return { send: true };
}

/* ---- order status → customer message ------------------------------------------ */

type OrderStatus = Enums<'order_status'>;

/**
 * `order.status` is fired on every transition. These statuses are announced by a dedicated event
 * (order.dispatched, refund.processed, payment.*, order.production) or are internal, so the generic
 * status message is skipped for them to avoid double messages.
 */
const SILENT_STATUSES: readonly OrderStatus[] = [
  'pending_payment',
  'payment_verification',
  'dispatched',
  'refunded',
  'qc',
];

export function statusNeedsMessage(status: OrderStatus, options: { hasProductionJob: boolean }): boolean {
  if (SILENT_STATUSES.includes(status)) return false;
  // Orders on the production board get stage-by-stage `order.production` updates instead.
  if (status === 'in_production' && options.hasProductionJob) return false;
  return true;
}

/* ---- log payloads ------------------------------------------------------------- */

const SECRET_KEY_RE = /code|otp|token|secret|password|authorization/i;
export const REDACTED = '[redacted]';

/** Deep copy with every secret-looking key masked. Used for everything written to message_log.payload. */
export function redact(value: Json | undefined): Json {
  if (value === undefined || value === null) return null;
  if (Array.isArray(value)) return value.map((item) => redact(item));
  if (typeof value === 'object') {
    const out: { [key: string]: Json } = {};
    for (const [key, inner] of Object.entries(value)) {
      out[key] = SECRET_KEY_RE.test(key) ? REDACTED : redact(inner);
    }
    return out;
  }
  return value;
}

/** The event as stored in message_log.payload: one-time codes and tokens never reach the log. */
export function redactedEventPayload(event: NotificationEvent): Json {
  return redact({ ...event } as Json);
}
