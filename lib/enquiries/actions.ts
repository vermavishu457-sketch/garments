'use server';

import { getTranslations } from 'next-intl/server';
import { formDataToObject, publicAction } from '@/lib/actions';
import { getSessionUser } from '@/lib/auth/session';
import { notify } from '@/lib/notifications';
import { botFieldsFromFormData, checkBot } from '@/lib/security/bot';
import { LIMITS, rateLimit } from '@/lib/security/rate-limit';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, type ActionResult } from '@/lib/utils';
import { ENQUIRY_ERROR_KEYS, enquirySchema, type EnquiryErrorKey } from './schema';

const isErrorKey = (value: string): value is EnquiryErrorKey =>
  (ENQUIRY_ERROR_KEYS as readonly string[]).includes(value);

/**
 * Public enquiry / dealership / catalog-download form (contact-form block).
 * Guest allowed, so every protection is here on the server: rate limit per IP,
 * honeypot + timing (+ Turnstile when configured), Zod validation, plain-text
 * sanitising. The row is written with the service role only after all of that.
 */
export async function submitEnquiryAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  return publicAction(async () => {
    const locale = formData.get('language') === 'hi' ? 'hi' : 'en';
    const t = await getTranslations({ locale, namespace: 'forms' });

    const limited = await rateLimit('enquiry', LIMITS.enquiry);
    if (!limited.ok) return fail(t('errors.rateLimited'));

    const bot = await checkBot(botFieldsFromFormData(formData));
    if (!bot.ok) return fail(t('errors.bot'));

    const parsed = enquirySchema.safeParse(formDataToObject(formData));
    if (!parsed.success) {
      const fieldErrors: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? '');
        if (!field || fieldErrors[field]) continue;
        fieldErrors[field] = [isErrorKey(issue.message) ? t(`errors.${issue.message}`) : t('errors.generic')];
      }
      return fail(t('errors.check'), fieldErrors);
    }
    const input = parsed.data;

    // Link the enquiry to the account when the visitor happens to be signed in (lets them see it later).
    let userId: string | null = null;
    try {
      userId = (await getSessionUser())?.id ?? null;
    } catch {
      userId = null;
    }

    const { data, error } = await createAdminClient()
      .from('enquiries')
      .insert({
        name: input.name,
        phone: input.phone,
        email: input.email || null,
        // the inbox is English-only, so the stand-in text for message-less catalog leads is too
        message: input.message || 'Catalog download request',
        type: input.type,
        source: input.source || null,
        utm_source: input.utm_source || null,
        utm_medium: input.utm_medium || null,
        utm_campaign: input.utm_campaign || null,
        utm_term: input.utm_term || null,
        utm_content: input.utm_content || null,
        language: input.language,
        user_id: userId,
        meta: {
          business_name: input.business_name || null,
          city: input.city || null,
          gst_number: input.gst_number || null,
          // explicit, unbundled opt-in for WhatsApp / e-mail updates (DPDP Act): store what and when
          consent_updates: input.consent,
          consent_at: input.consent ? new Date().toISOString() : null,
        },
      })
      .select('id')
      .single();
    if (error || !data) {
      console.error('[enquiry] insert failed', error?.message);
      return fail(t('errors.generic'));
    }

    await notify({ type: 'enquiry.received', enquiryId: data.id });
    return ok({ id: data.id }, t('enquiry.sent'));
  });
}
