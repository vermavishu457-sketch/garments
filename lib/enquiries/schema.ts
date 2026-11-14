import 'server-only';

import { z } from 'zod';
import { sanitizePlainText } from '@/lib/sanitize';
import { normalizePhone } from '@/lib/utils';
import { MOBILE_REGEX, validateGstin } from '@/lib/validation/india';

export const ENQUIRY_TYPES = ['general', 'bulk', 'custom', 'complaint', 'dealership', 'catalog'] as const;
export type EnquiryType = (typeof ENQUIRY_TYPES)[number];

/**
 * Plain text only, trimmed and capped. sanitize-html escapes `&` and `"` in its text
 * output; these values are stored and shown as TEXT (never as HTML), so those two are
 * restored — otherwise "T-shirts & hoodies" would reach the inbox as "T-shirts &amp; hoodies".
 * `<` / `>` stay escaped.
 */
const text = (max: number) =>
  z.unknown().transform((value) =>
    typeof value === 'string'
      ? sanitizePlainText(value, max * 2)
          .replace(/&quot;/g, '"')
          .replace(/&amp;/g, '&')
          .slice(0, max)
      : '',
  );

/**
 * Public enquiry form input. Error messages are KEYS of `forms.errors.*` so the
 * action can answer in the visitor's language.
 */
export const enquirySchema = z
  .object({
    type: z.enum(ENQUIRY_TYPES).catch('general'),
    language: z.enum(['en', 'hi']).catch('en'),
    name: text(80).pipe(z.string().min(2, 'name')),
    phone: z
      .unknown()
      .transform((value) => normalizePhone(typeof value === 'string' ? value : ''))
      .pipe(z.string().regex(MOBILE_REGEX, 'phone')),
    email: text(160).refine((v) => v === '' || z.string().email().safeParse(v).success, 'email'),
    message: text(4000),
    business_name: text(120),
    city: text(80),
    gst_number: text(20)
      .transform((v) => v.toUpperCase().replace(/\s+/g, ''))
      .refine((v) => v === '' || validateGstin(v).valid, 'gstNumber'),
    consent: z.unknown().transform((value) => value === true || value === 'on' || value === 'true'),
    /** page path the form was sent from – only a site-relative path is kept */
    source: text(300).transform((v) => (/^\/[^\s]*$/.test(v) ? v : '')),
    utm_source: text(120),
    utm_medium: text(120),
    utm_campaign: text(120),
    utm_term: text(120),
    utm_content: text(120),
  })
  .superRefine((data, ctx) => {
    // A catalog download is a one-tap lead form: no message needed.
    if (data.type !== 'catalog' && data.message.length < 3) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['message'], message: 'message' });
    }
    if (data.type === 'dealership') {
      if (data.business_name.length < 2) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['business_name'], message: 'businessName' });
      }
      if (data.city.length < 2) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['city'], message: 'city' });
      }
    }
  });
export type EnquiryInput = z.infer<typeof enquirySchema>;

export const ENQUIRY_ERROR_KEYS = [
  'name',
  'phone',
  'email',
  'message',
  'businessName',
  'city',
  'gstNumber',
] as const;
export type EnquiryErrorKey = (typeof ENQUIRY_ERROR_KEYS)[number];
