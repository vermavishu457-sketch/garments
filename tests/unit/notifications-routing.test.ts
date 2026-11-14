import { describe, expect, it } from 'vitest';
import type { NotificationEvent } from '@/lib/notifications/events';
import {
  REDACTED,
  buildRecipient,
  categoryFor,
  emailDecision,
  formConsent,
  inAppDecision,
  normalizeEmail,
  parsePrefs,
  pickLanguage,
  redact,
  redactedEventPayload,
  staffRecipients,
  statusNeedsMessage,
  toWhatsAppNumber,
  whatsappDecision,
  type ProfileLike,
} from '@/lib/notifications/routing';
import {
  WHATSAPP_TEMPLATES,
  buildTemplatePayload,
  cleanTemplateParam,
} from '@/lib/notifications/whatsapp-templates';

const profile: ProfileLike = {
  id: 'user-1',
  full_name: 'Asha Verma',
  email: 'Asha@Example.com',
  phone: '919876543210',
  preferred_language: 'hi',
  whatsapp_opt_in: false,
  marketing_opt_in: false,
  notification_prefs: { email: true, whatsapp: false, in_app: true },
};

describe('language choice', () => {
  it('uses the first valid locale', () => {
    expect(pickLanguage('hi', 'en')).toBe('hi');
    expect(pickLanguage(undefined, null, 'hi')).toBe('hi');
  });

  it('ignores junk and falls back to English', () => {
    expect(pickLanguage('fr', 42, {})).toBe('en');
    expect(pickLanguage()).toBe('en');
  });

  it('prefers the language of the order / quote over the profile', () => {
    expect(buildRecipient({ profile, languages: ['en'] }).locale).toBe('en');
    expect(buildRecipient({ profile, languages: [undefined] }).locale).toBe('hi');
    expect(buildRecipient({ profile: null }).locale).toBe('en');
  });
});

describe('recipient', () => {
  it('prefers the contact typed on the record, then the profile', () => {
    const guest = buildRecipient({ name: 'Ravi', email: ' Ravi@Shop.in ', phone: '98765 43210' });
    expect(guest).toMatchObject({ userId: null, name: 'Ravi', email: 'ravi@shop.in', phone: '98765 43210' });

    const member = buildRecipient({ profile, email: null, phone: null });
    expect(member).toMatchObject({
      userId: 'user-1',
      name: 'Asha Verma',
      email: 'asha@example.com',
      phone: '919876543210',
    });
  });

  it('treats an invalid address as missing', () => {
    expect(buildRecipient({ email: 'not-an-email' }).email).toBeNull();
  });

  it('combines account opt-ins with consent ticked on the form', () => {
    expect(buildRecipient({ profile }).whatsappOptIn).toBe(false);
    expect(buildRecipient({ profile, formWhatsappConsent: true }).whatsappOptIn).toBe(true);
    expect(buildRecipient({ profile: { ...profile, whatsapp_opt_in: true } }).whatsappOptIn).toBe(true);
    expect(buildRecipient({ formMarketingConsent: true }).marketingOptIn).toBe(true);
  });

  it('reads the in-app preference, defaulting to on', () => {
    expect(buildRecipient({ profile }).inApp).toBe(true);
    expect(buildRecipient({ profile: { ...profile, notification_prefs: { in_app: false } } }).inApp).toBe(
      false,
    );
    expect(buildRecipient({ profile: { ...profile, notification_prefs: null } }).inApp).toBe(true);
  });
});

describe('preferences and form consent', () => {
  it('parses notification_prefs defensively', () => {
    expect(parsePrefs(null)).toEqual({ email: true, whatsapp: false, in_app: true });
    expect(parsePrefs('nonsense')).toEqual({ email: true, whatsapp: false, in_app: true });
    expect(parsePrefs({ whatsapp: true, in_app: 'yes' })).toEqual({
      email: true,
      whatsapp: true,
      in_app: true,
    });
  });

  it('only an explicit yes counts as consent', () => {
    expect(formConsent({ whatsapp_opt_in: true }, 'whatsapp')).toBe(true);
    expect(formConsent({ whatsapp_opt_in: 'true' }, 'whatsapp')).toBe(true); // quotes.utm is a string map
    expect(formConsent({ consent: { marketing: true } }, 'marketing')).toBe(true);
    expect(formConsent({ whatsapp_opt_in: 'yes' }, 'whatsapp')).toBe(false);
    expect(formConsent({ whatsapp_opt_in: 1 }, 'whatsapp')).toBe(false);
    expect(formConsent({ whatsapp_opt_in: true }, 'marketing')).toBe(false);
    expect(formConsent(null, 'whatsapp')).toBe(false);
    expect(formConsent([], 'whatsapp')).toBe(false);
  });

  it('the enquiry form\'s "updates" box is WhatsApp consent, never marketing consent', () => {
    expect(formConsent({ consent_updates: true, consent_at: '2026-11-14T06:30:00Z' }, 'whatsapp')).toBe(true);
    expect(formConsent({ consent_updates: true }, 'marketing')).toBe(false);
    expect(formConsent({ consent_updates: false }, 'whatsapp')).toBe(false);
  });
});

describe('e-mail eligibility', () => {
  const base = {
    address: 'buyer@example.com',
    category: 'transactional' as const,
    marketingConsent: false,
    suppressedCategories: null,
    providerConfigured: true,
  };

  it('sends transactional mail without marketing consent', () => {
    expect(emailDecision(base)).toEqual({ send: true });
  });

  it('skips when there is no (valid) address', () => {
    expect(emailDecision({ ...base, address: null })).toEqual({ send: false, reason: 'no_address' });
    expect(emailDecision({ ...base, address: 'broken@' })).toEqual({ send: false, reason: 'no_address' });
  });

  it('skips when Resend is not configured', () => {
    expect(emailDecision({ ...base, providerConfigured: false })).toEqual({
      send: false,
      reason: 'email_not_configured',
    });
  });

  it('still sends transactional mail to an address that unsubscribed from marketing', () => {
    expect(emailDecision({ ...base, suppressedCategories: ['marketing'] })).toEqual({ send: true });
  });

  it('never mails an address suppressed for everything (hard bounce / complaint)', () => {
    expect(emailDecision({ ...base, suppressedCategories: ['all'] })).toEqual({
      send: false,
      reason: 'suppressed',
    });
  });

  it('marketing mail needs consent', () => {
    expect(emailDecision({ ...base, category: 'marketing' })).toEqual({
      send: false,
      reason: 'no_marketing_consent',
    });
    expect(emailDecision({ ...base, category: 'marketing', marketingConsent: true })).toEqual({ send: true });
  });

  it('marketing mail respects the suppression list even with consent', () => {
    expect(
      emailDecision({
        ...base,
        category: 'marketing',
        marketingConsent: true,
        suppressedCategories: ['marketing'],
      }),
    ).toEqual({ send: false, reason: 'suppressed' });
  });

  it('classifies events', () => {
    expect(categoryFor('cart.abandoned')).toBe('marketing');
    expect(categoryFor('review.request')).toBe('marketing');
    expect(categoryFor('order.placed')).toBe('transactional');
    expect(categoryFor('order.otp')).toBe('transactional');
  });
});

describe('WhatsApp eligibility', () => {
  const base = {
    phone: '9876543210',
    optedIn: true,
    hasTemplate: true,
    apiEnabled: true,
    apiConfigured: true,
  };

  it('sends only when opted in, configured, enabled and templated', () => {
    expect(whatsappDecision(base)).toEqual({ send: true });
  });

  it.each([
    [{ phone: null }, 'no_phone'],
    [{ phone: '12345' }, 'no_phone'],
    [{ hasTemplate: false }, 'no_template'],
    [{ optedIn: false }, 'not_opted_in'],
    [{ apiEnabled: false }, 'whatsapp_api_disabled'],
    [{ apiConfigured: false }, 'whatsapp_api_not_configured'],
  ] as const)('skips %j → %s', (override, reason) => {
    expect(whatsappDecision({ ...base, ...override })).toEqual({ send: false, reason });
  });

  it('one-time codes do not need the marketing-style opt-in', () => {
    expect(whatsappDecision({ ...base, optedIn: false, requiresOptIn: false })).toEqual({ send: true });
  });

  it('normalises Indian mobile numbers', () => {
    expect(toWhatsAppNumber('98765 43210')).toBe('919876543210');
    expect(toWhatsAppNumber('+91-98765-43210')).toBe('919876543210');
    expect(toWhatsAppNumber('09876543210')).toBe('919876543210');
    expect(toWhatsAppNumber('1234567890')).toBeNull();
    expect(toWhatsAppNumber('')).toBeNull();
  });
});

describe('in-app eligibility', () => {
  it('needs an account and the preference switched on', () => {
    expect(inAppDecision({ userId: 'u1', inAppEnabled: true })).toEqual({ send: true });
    expect(inAppDecision({ userId: null, inAppEnabled: true })).toEqual({
      send: false,
      reason: 'no_account',
    });
    expect(inAppDecision({ userId: 'u1', inAppEnabled: false })).toEqual({
      send: false,
      reason: 'in_app_disabled',
    });
  });
});

describe('staff recipients', () => {
  it('merges env + settings, lower-cases and de-duplicates', () => {
    expect(
      staffRecipients('Owner@Factory.in, sales@factory.in;owner@factory.in', [
        'SALES@factory.in',
        'ops@factory.in',
      ]),
    ).toEqual(['owner@factory.in', 'sales@factory.in', 'ops@factory.in']);
  });

  it('drops blanks and invalid entries', () => {
    expect(staffRecipients(' , not-an-email, ', [])).toEqual([]);
    expect(staffRecipients(undefined, null)).toEqual([]);
    expect(normalizeEmail('  A@B.co ')).toBe('a@b.co');
  });
});

describe('order status → customer message', () => {
  it('stays silent for statuses that have their own event or are internal', () => {
    for (const status of [
      'pending_payment',
      'payment_verification',
      'dispatched',
      'refunded',
      'qc',
    ] as const) {
      expect(statusNeedsMessage(status, { hasProductionJob: false })).toBe(false);
    }
  });

  it('announces the customer-facing milestones', () => {
    for (const status of ['confirmed', 'packed', 'out_for_delivery', 'delivered', 'cancelled'] as const) {
      expect(statusNeedsMessage(status, { hasProductionJob: false })).toBe(true);
    }
  });

  it('leaves "in production" to the stage updates when the order is on the production board', () => {
    expect(statusNeedsMessage('in_production', { hasProductionJob: true })).toBe(false);
    expect(statusNeedsMessage('in_production', { hasProductionJob: false })).toBe(true);
  });
});

describe('WhatsApp template payload', () => {
  it('builds the Cloud API body with variables in template order', () => {
    const payload = buildTemplatePayload('dispatch_update', '98765 43210', 'hi', {
      tracking_link: 'https://example.com/track',
      customer_name: 'Asha',
      order_number: 'ORD-2026-00012',
      carrier: 'Delhivery',
      tracking_number: 'AWB123',
    });
    expect(payload).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '919876543210',
      type: 'template',
      template: {
        name: 'dispatch_update',
        language: { code: 'hi' },
        components: [
          {
            type: 'body',
            parameters: ['Asha', 'ORD-2026-00012', 'Delhivery', 'AWB123', 'https://example.com/track'].map(
              (text) => ({ type: 'text', text }),
            ),
          },
        ],
      },
    });
  });

  it('sends exactly as many variables as the template declares', () => {
    for (const key of ['order_update', 'payment_update', 'dispatch_update', 'quote_update'] as const) {
      const values = Object.fromEntries(WHATSAPP_TEMPLATES[key].params.map((name) => [name, 'x']));
      const payload = buildTemplatePayload(key, '9876543210', 'en', values as never);
      expect(payload?.template.name).toBe(key);
      expect(payload?.template.language.code).toBe('en');
      expect(payload?.template.components[0]?.parameters).toHaveLength(WHATSAPP_TEMPLATES[key].params.length);
    }
  });

  it('never sends empty or multi-line variables (the API rejects them)', () => {
    expect(cleanTemplateParam(null)).toBe('-');
    expect(cleanTemplateParam('  ')).toBe('-');
    expect(cleanTemplateParam('Line one\nLine   two\t!')).toBe('Line one Line two !');
    const payload = buildTemplatePayload('order_update', '9876543210', 'en', {
      customer_name: null,
      order_number: 'ORD-1',
      status_text: 'Packed',
      link: 'https://example.com',
    });
    expect(payload?.template.components[0]?.parameters[0]).toEqual({ type: 'text', text: '-' });
  });

  it('returns null for a number WhatsApp cannot reach', () => {
    expect(
      buildTemplatePayload('order_update', '12345', 'en', {
        customer_name: 'A',
        order_number: 'B',
        status_text: 'C',
        link: 'D',
      }),
    ).toBeNull();
  });

  it('authentication templates repeat the code on the button', () => {
    const payload = buildTemplatePayload('otp_code', '9876543210', 'en', { code: '482913' });
    expect(payload?.template.components).toEqual([
      { type: 'body', parameters: [{ type: 'text', text: '482913' }] },
      { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: '482913' }] },
    ]);
  });
});

describe('log payload redaction', () => {
  it('never stores the one-time code of an order.otp event', () => {
    const event: NotificationEvent = {
      type: 'order.otp',
      orderId: 'order-1',
      code: '482913',
      purpose: 'cod_confirm',
    };
    const payload = redactedEventPayload(event);
    expect(payload).toEqual({
      type: 'order.otp',
      orderId: 'order-1',
      code: REDACTED,
      purpose: 'cod_confirm',
    });
    expect(JSON.stringify(payload)).not.toContain('482913');
  });

  it('keeps ordinary events intact', () => {
    const event: NotificationEvent = {
      type: 'order.status',
      orderId: 'order-1',
      status: 'packed',
      note: 'Box 2 of 2',
    };
    expect(redactedEventPayload(event)).toEqual(event);
  });

  it('masks secret-looking keys at any depth', () => {
    const payload = redact({
      event: { type: 'order.otp', code: '111222' },
      headers: [{ Authorization: 'Bearer abc' }],
      access_token: 'tok',
      language: 'hi',
    });
    expect(payload).toEqual({
      event: { type: 'order.otp', code: REDACTED },
      headers: [{ Authorization: REDACTED }],
      access_token: REDACTED,
      language: 'hi',
    });
    expect(redact(undefined)).toBeNull();
  });
});
