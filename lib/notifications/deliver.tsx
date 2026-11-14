import 'server-only';

import type { ReactElement } from 'react';
import type { EmailContext, EmailTemplate } from '@/emails/components';
import { StaffAlert } from '@/emails/StaffAlert';
import type { Json } from '@/types/database';
import { emailContext, supportEmail, suppressionFor, type Base } from './context';
import { sendEmail, type EmailAttachment } from './email';
import { absoluteUrl } from './links';
import { logMessage } from './log';
import {
  SKIP_REASON_TEXT,
  categoryFor,
  emailDecision,
  inAppDecision,
  normalizeEmail,
  redactedEventPayload,
  whatsappDecision,
  type Lang,
  type Recipient,
} from './routing';
import { sendWhatsAppTemplate } from './whatsapp';
import {
  WHATSAPP_TEMPLATES,
  buildTemplatePayload,
  isTemplateEnabled,
  type WhatsAppTemplateKey,
  type WhatsAppTemplatePayload,
} from './whatsapp-templates';

type Related = { type: string; id: string };

export type RenderedEmail = { subject: string; react: ReactElement };

/** `mail(OrderConfirmation, props)` → subject + element, with the props checked against the template. */
export function mail<P>(template: EmailTemplate<P>, props: P): RenderedEmail {
  const Template = template;
  return { subject: template.subject(props), react: <Template {...(props as P & object)} /> };
}

export type WhatsAppSpec = {
  key: WhatsAppTemplateKey;
  build: (to: string, lang: Lang) => WhatsAppTemplatePayload | null;
  /** false for one-time codes (authentication template, requested by the customer) */
  requiresOptIn: boolean;
};

/** `wa('order_update', { customer_name, order_number, status_text, link })` – variables are type-checked per template. */
export function wa<K extends WhatsAppTemplateKey>(
  key: K,
  values: Record<(typeof WHATSAPP_TEMPLATES)[K]['params'][number], string | number | null | undefined>,
  options: { requiresOptIn?: boolean } = {},
): WhatsAppSpec {
  return {
    key,
    build: (to, lang) => buildTemplatePayload(key, to, lang, values),
    requiresOptIn: options.requiresOptIn ?? true,
  };
}

export type CustomerMessage = {
  /** message_log.template, e.g. 'order_confirmation' */
  template: string;
  related: Related;
  /**
   * Built only when the mail is really going out. Receives the brand + signed footer links and the
   * PDFs that were actually generated, so the copy never says "invoice attached" when it is not.
   */
  email?: (ctx: EmailContext, attachments: EmailAttachment[]) => RenderedEmail;
  /** PDFs to attach (generated lazily; a failed or missing PDF never blocks the mail) */
  attachments?: () => Promise<EmailAttachment[]>;
  whatsapp?: WhatsAppSpec;
  /** in-app notification for customers with an account (already in the customer's language) */
  inApp?: { type: string; title: string; body?: string | null; href?: string | null };
};

export type DeliveryReport = { email: 'sent' | 'failed' | 'skipped' | 'none' };

/**
 * Fan one customer message out to e-mail, WhatsApp and the in-app bell. The three channels are
 * independent: one failing or being skipped never affects the others, and each attempt is logged.
 */
export async function deliverToCustomer(
  base: Base,
  to: Recipient,
  message: CustomerMessage,
): Promise<DeliveryReport> {
  const category = categoryFor(base.event.type);
  const payload: Json = { event: redactedEventPayload(base.event), category, language: to.locale };
  const log = { template: message.template, related: message.related, payload };

  const emailPart = async (): Promise<DeliveryReport['email']> => {
    if (!message.email) return 'none';
    const address = normalizeEmail(to.email);
    const decision = emailDecision({
      address,
      category,
      marketingConsent: to.marketingOptIn,
      suppressedCategories: address ? await suppressionFor(base.db, address) : null,
      providerConfigured: base.emailConfigured,
    });
    if (!decision.send || !address) {
      // Skips are logged too, so the order's message history answers "why did the customer not get it?"
      await logMessage({
        ...log,
        channel: 'email',
        recipient: address ?? '(no e-mail address)',
        status: 'skipped',
        error: SKIP_REASON_TEXT[decision.send ? 'no_address' : decision.reason],
      });
      return 'skipped';
    }
    const ctx = emailContext(base, to.locale, address, category);
    const attachments = message.attachments
      ? await message.attachments().catch((error: unknown) => {
          console.error(`[notify] attachment for ${message.template} failed`, error);
          return [];
        })
      : [];
    const { subject, react } = message.email(ctx, attachments);
    const result = await sendEmail({
      to: address,
      subject,
      react,
      brandName: base.settings.brand.name,
      fallbackReplyTo: supportEmail(base.settings),
      attachments,
      // RFC 8058 one-click unsubscribe: required by Gmail / Yahoo for promotional mail.
      headers: ctx.unsubscribeUrl
        ? {
            'List-Unsubscribe': `<${ctx.unsubscribeUrl}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          }
        : undefined,
    });
    await logMessage({
      ...log,
      ...result,
      channel: 'email',
      recipient: address,
      subject,
      payload: { ...(payload as object), attachments: attachments.map((file) => file.filename) },
    });
    return result.status;
  };

  const whatsappPart = async (): Promise<void> => {
    const spec = message.whatsapp;
    if (!spec) return;
    const decision = whatsappDecision({
      phone: to.phone,
      optedIn: to.whatsappOptIn,
      hasTemplate: isTemplateEnabled(spec.key),
      apiEnabled: base.whatsappEnabled,
      apiConfigured: base.whatsappConfigured,
      requiresOptIn: spec.requiresOptIn,
    });
    const waLog = {
      ...log,
      channel: 'whatsapp' as const,
      payload: { ...(payload as object), whatsapp_template: WHATSAPP_TEMPLATES[spec.key].name },
    };
    const request = decision.send && to.phone ? spec.build(to.phone, to.locale) : null;
    if (!decision.send || !request) {
      await logMessage({
        ...waLog,
        recipient: to.phone ?? '(no mobile number)',
        status: 'skipped',
        error: SKIP_REASON_TEXT[decision.send ? 'no_phone' : decision.reason],
      });
      return;
    }
    const result = await sendWhatsAppTemplate(request);
    await logMessage({ ...waLog, ...result, recipient: request.to });
  };

  const inAppPart = async (): Promise<void> => {
    if (!message.inApp) return;
    if (!inAppDecision({ userId: to.userId, inAppEnabled: to.inApp }).send || !to.userId) return;
    const { error } = await base.db.from('notifications').insert({
      audience: 'user',
      user_id: to.userId,
      type: message.inApp.type,
      title: message.inApp.title,
      body: message.inApp.body ?? null,
      href: message.inApp.href ?? null,
    });
    await logMessage({
      ...log,
      channel: 'in_app',
      recipient: to.userId,
      subject: message.inApp.title,
      status: error ? 'failed' : 'sent',
      error: error?.message,
    });
  };

  const [email] = await Promise.all([
    emailPart().catch((error: unknown) => {
      console.error(`[notify] e-mail channel failed for ${message.template}`, error);
      return 'failed' as const;
    }),
    whatsappPart().catch((error: unknown) =>
      console.error(`[notify] WhatsApp channel failed for ${message.template}`, error),
    ),
    inAppPart().catch((error: unknown) =>
      console.error(`[notify] in-app channel failed for ${message.template}`, error),
    ),
  ]);
  return { email };
}

export type StaffAlertMessage = {
  template: string;
  related: Related;
  /** in-app `type` used by the admin bell to pick an icon / sound: 'order' | 'quote' | 'enquiry' | 'payment' | 'return' | 'sample' | 'b2b' */
  type: string;
  title: string;
  intro?: string | null;
  facts?: Array<[label: string, value: string | null | undefined]>;
  /** the customer's own words */
  body?: string | null;
  /** admin path, e.g. /admin/orders/<id> */
  href: string;
  actionLabel: string;
};

/**
 * Things the team must act on: a row in the staff notification feed (Realtime → admin bell) and one
 * e-mail to every staff alert address.
 */
export async function alertStaff(base: Base, alert: StaffAlertMessage): Promise<void> {
  const payload: Json = { event: redactedEventPayload(base.event) };
  const log = { template: alert.template, related: alert.related, payload };

  const inApp = async (): Promise<void> => {
    const { error } = await base.db.from('notifications').insert({
      audience: 'staff',
      user_id: null,
      type: alert.type,
      title: alert.title,
      body: alert.intro ?? null,
      href: alert.href,
    });
    if (error) console.error('[notify] could not create the staff notification', error.message);
  };

  const email = async (): Promise<void> => {
    if (base.staffEmails.length === 0) {
      await logMessage({
        ...log,
        channel: 'email',
        recipient: 'staff',
        status: 'skipped',
        error: 'No staff alert addresses (STAFF_ALERT_EMAILS / Settings → Notifications)',
      });
      return;
    }
    const { subject, react } = mail(StaffAlert, {
      ctx: emailContext(base, 'en', null),
      title: alert.title,
      intro: alert.intro ?? null,
      facts: alert.facts ?? [],
      body: alert.body ?? null,
      actionUrl: absoluteUrl('en', alert.href),
      actionLabel: alert.actionLabel,
    });
    const result = base.emailConfigured
      ? await sendEmail({ to: base.staffEmails, subject, react, brandName: base.settings.brand.name })
      : ({ status: 'skipped', error: SKIP_REASON_TEXT.email_not_configured } as const);
    await Promise.all(
      base.staffEmails.map((recipient) =>
        logMessage({ ...log, ...result, channel: 'email', recipient, subject }),
      ),
    );
  };

  await Promise.all([
    inApp().catch((error: unknown) =>
      console.error(`[notify] staff in-app failed for ${alert.template}`, error),
    ),
    email().catch((error: unknown) =>
      console.error(`[notify] staff e-mail failed for ${alert.template}`, error),
    ),
  ]);
}
