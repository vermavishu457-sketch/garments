import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import type { EmailContext } from '@/emails/components';
import { getPrivateSetting, getSiteSettings } from '@/lib/data/settings';
import type { SiteSettings } from '@/lib/data/settings-schema';
import { SITE_URL, serverEnv } from '@/lib/env';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import { whatsappLink } from '@/lib/utils';
import type { Database, Tables } from '@/types/database';
import { isEmailConfigured } from './email';
import type { NotificationEvent } from './events';
import { absoluteUrl, preferencesUrl, unsubscribeUrl } from './links';
import {
  buildRecipient,
  formConsent,
  staffRecipients,
  type Lang,
  type MessageCategory,
  type Recipient,
} from './routing';
import { isWhatsAppApiConfigured } from './whatsapp';

export type Db = SupabaseClient<Database>;

/** Everything one dispatch needs, loaded once per event. */
export type Base = {
  db: Db;
  event: NotificationEvent;
  settings: SiteSettings;
  /** STAFF_ALERT_EMAILS + the private `staff_emails` setting, de-duplicated */
  staffEmails: string[];
  emailConfigured: boolean;
  whatsappConfigured: boolean;
  /** Admin → Settings → Notifications → "WhatsApp Business API" toggle */
  whatsappEnabled: boolean;
};

/** null in demo mode (no service-role key): there is nothing to load and nowhere to log. */
export async function loadBase(event: NotificationEvent): Promise<Base | null> {
  if (!isAdminClientConfigured()) return null;
  const [settings, privateSettings] = await Promise.all([
    getSiteSettings(),
    getPrivateSetting('notifications'),
  ]);
  return {
    db: createAdminClient(),
    event,
    settings,
    staffEmails: staffRecipients(serverEnv().STAFF_ALERT_EMAILS, privateSettings.staff_emails),
    emailConfigured: isEmailConfigured(),
    whatsappConfigured: isWhatsAppApiConfigured(),
    whatsappEnabled: privateSettings.whatsapp_api_enabled,
  };
}

/* ---- e-mail context (brand block + footer links) -------------------------------- */

// Until the client fills in Admin → Settings, contact fields hold obvious placeholders; never mail those out.
const realPhone = (value: string): string | null => (/[1-9]/.test(value.replace(/^\+91/, '')) ? value : null);
const realEmail = (value: string): string | null => (value && !value.endsWith('@example.com') ? value : null);

export function supportEmail(settings: SiteSettings): string | null {
  return realEmail(settings.contact.support_email) ?? realEmail(settings.contact.email);
}

export function emailContext(
  base: Base,
  locale: Lang,
  /** recipient address for the signed footer links; null for staff alerts */
  address: string | null,
  category: MessageCategory = 'transactional',
): EmailContext {
  const { brand, contact } = base.settings;
  const whatsapp = realPhone(contact.whatsapp);
  const logo = brand.logo_url
    ? brand.logo_url.startsWith('/')
      ? `${SITE_URL}${brand.logo_url}`
      : brand.logo_url
    : null;
  const hasAddress = /[1-9]/.test(contact.pincode);
  return {
    locale,
    brand: {
      name: brand.name,
      logoUrl: logo,
      siteUrl: absoluteUrl(locale, '/'),
      email: supportEmail(base.settings),
      phone: realPhone(contact.phone),
      whatsappUrl: whatsapp ? whatsappLink(whatsapp) : null,
      address: hasAddress
        ? [contact.address_line1, contact.address_line2, contact.city, contact.state, contact.pincode]
            .filter(Boolean)
            .join(', ')
        : '',
    },
    preferencesUrl: address ? preferencesUrl(address, locale) : null,
    unsubscribeUrl: address && category === 'marketing' ? unsubscribeUrl(address, locale) : null,
  };
}

/* ---- loaders ---------------------------------------------------------------------- */

export type Profile = Tables<'profiles'>;
export type Order = Tables<'orders'>;
export type Quote = Tables<'quotes'>;

export async function loadProfile(db: Db, userId: string | null | undefined): Promise<Profile | null> {
  if (!userId) return null;
  const { data } = await db.from('profiles').select('*').eq('id', userId).maybeSingle();
  return data;
}

type AddressLike = { name?: string | null; phone?: string | null };
const asAddress = (value: unknown): AddressLike =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as AddressLike) : {};

export async function loadOrder(
  db: Db,
  orderId: string,
): Promise<{ order: Order; profile: Profile | null; customer: Recipient } | null> {
  const { data: order } = await db.from('orders').select('*').eq('id', orderId).maybeSingle();
  if (!order) return null;
  const profile = await loadProfile(db, order.user_id);
  const address = asAddress(order.shipping_address);
  const customer = buildRecipient({
    profile,
    name: order.guest_name ?? address.name,
    email: order.guest_email,
    phone: order.guest_phone ?? address.phone,
    languages: [order.language],
  });
  return { order, profile, customer };
}

export async function loadQuote(
  db: Db,
  quoteId: string,
): Promise<{ quote: Quote; profile: Profile | null; customer: Recipient } | null> {
  const { data: quote } = await db.from('quotes').select('*').eq('id', quoteId).maybeSingle();
  if (!quote) return null;
  const profile = await loadProfile(db, quote.user_id);
  const customer = buildRecipient({
    profile,
    name: quote.contact_name,
    email: quote.contact_email,
    phone: quote.contact_phone,
    languages: [quote.language],
    // `quotes` has no consent column: the RFQ form stores the tick boxes next to the UTM data.
    formWhatsappConsent: formConsent(quote.utm, 'whatsapp'),
    formMarketingConsent: formConsent(quote.utm, 'marketing'),
  });
  return { quote, profile, customer };
}

/** email_suppressions.categories for the address, or null when it is not suppressed. */
export async function suppressionFor(db: Db, email: string): Promise<string[] | null> {
  const { data } = await db.from('email_suppressions').select('categories').eq('email', email).maybeSingle();
  return data ? data.categories : null;
}

/** Has one of these templates already been logged for this record? (guards events that two code paths may both fire) */
export async function alreadyLogged(db: Db, templates: string[], relatedId: string): Promise<boolean> {
  const { count } = await db
    .from('message_log')
    .select('id', { count: 'exact', head: true })
    .in('template', templates)
    .eq('related_id', relatedId);
  return Boolean(count);
}
