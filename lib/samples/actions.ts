'use server';

import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { formDataToObject, publicAction } from '@/lib/actions';
import { getSessionUser } from '@/lib/auth/session';
import { getSiteSettings } from '@/lib/data/settings';
import { isLocale, type Locale } from '@/lib/i18n/routing';
import { notify } from '@/lib/notifications';
import { resolveBuyerQuote, type Sample } from '@/lib/quotes/access';
import { parseQuoteItems } from '@/lib/quotes/schema';
import { rateLimit } from '@/lib/security/rate-limit';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, round2, type ActionResult } from '@/lib/utils';
import { phoneSchema, pincodeSchema, stateSchema, type AddressSnapshot } from '@/lib/validation/india';
import type { Json } from '@/types/database';

/* =============================================================================
   Optional paid sample before a bulk order (step 4 of the B2B journey).
   The charge, whether it is adjusted against the bulk order, and the courier
   charge come from Site settings (CONFIRM values) – never hard-coded.
   ============================================================================= */

const toLocale = (value: unknown): Locale => (isLocale(value) ? value : 'en');
const SAMPLE_LIMIT = { max: 15, windowSeconds: 10 * 60 };
const MAX_SAMPLE_QTY = 10;

/** The sample belongs to the caller: signed-in owner, or guest holding the quote's access token. */
async function resolveBuyerSample(
  sampleId: string,
  token?: string,
): Promise<{ sample: Sample; userId: string | null } | null> {
  const supabase = createAdminClient();
  const { data: sample } = await supabase.from('samples').select('*').eq('id', sampleId).maybeSingle();
  if (!sample) return null;
  const user = await getSessionUser().catch(() => null);
  if (user && sample.user_id === user.id) return { sample, userId: user.id };
  if (token && sample.quote_id) {
    const access = await resolveBuyerQuote({ token });
    if (access && access.quote.id === sample.quote_id) return { sample, userId: user?.id ?? null };
  }
  return null;
}

const requestSchema = z.object({
  quote_id: z.string().uuid().optional(),
  token: z.string().uuid().optional(),
  item_index: z.coerce.number().int().min(0).max(50),
  variant_label: z.string().trim().max(120).optional().default(''),
  qty: z.coerce.number().int().min(1).max(MAX_SAMPLE_QTY),
  name: z.string().trim().min(2).max(80),
  phone: phoneSchema,
  line1: z.string().trim().min(5).max(120),
  line2: z.string().trim().max(120).optional().default(''),
  city: z.string().trim().min(2).max(60),
  state: stateSchema,
  pincode: pincodeSchema,
});

/**
 * Request a sample of a product on a quotation.
 * FormData: quote_id | token, item_index (position in the quote's items), variant_label, qty,
 *           name, phone, line1, line2, city, state, pincode, locale
 */
export async function requestSampleAction(
  formData: FormData,
): Promise<ActionResult<{ id: string; sampleNumber: string }>> {
  const t = await getTranslations({ locale: toLocale(formData.get('locale')), namespace: 'b2b.errors' });
  return publicAction(async () => {
    const limited = await rateLimit('sample', SAMPLE_LIMIT);
    if (!limited.ok) return fail(t('rateLimited'));
    const parsed = requestSchema.safeParse(formDataToObject(formData));
    if (!parsed.success) {
      const errors: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) errors[String(issue.path[0])] ??= [t('fieldInvalid')];
      return fail(t('check'), errors);
    }
    const input = parsed.data;

    const access = await resolveBuyerQuote({ quoteId: input.quote_id, token: input.token });
    if (!access) return fail(t('notFound'));
    const { quote, user } = access;
    if (!['quoted', 'negotiating', 'accepted'].includes(quote.status)) return fail(t('sampleNotAvailable'));
    const item = parseQuoteItems(quote.items)[input.item_index];
    if (!item) return fail(t('check'));

    const supabase = createAdminClient();
    const { count } = await supabase
      .from('samples')
      .select('id', { count: 'exact', head: true })
      .eq('quote_id', quote.id)
      .in('status', ['requested', 'paid']);
    if ((count ?? 0) >= 5) return fail(t('sampleLimit'));

    const settings = await getSiteSettings();
    const address: AddressSnapshot = {
      name: input.name,
      phone: input.phone,
      line1: input.line1,
      line2: input.line2 || null,
      city: input.city,
      state: input.state,
      pincode: input.pincode,
      country: 'IN',
      email: quote.contact_email,
      business_name: quote.business_name,
      gst_number: quote.gst_number,
    };

    const { data: sampleNumber, error: numberError } = await supabase.rpc('next_number', {
      p_series: 'sample',
      p_prefix: 'SMP',
    });
    if (numberError || !sampleNumber) return fail(t('saveFailed'));

    const { data: sample, error } = await supabase
      .from('samples')
      .insert({
        sample_number: sampleNumber,
        quote_id: quote.id,
        user_id: quote.user_id ?? user?.id ?? null,
        product_id: item.product_id,
        product_name: item.product_name,
        variant_label: input.variant_label || null,
        qty: input.qty,
        customization: item.customization as unknown as Json,
        // per-piece sample charge × pieces; courier at the flat rate. Staff can adjust both in the admin.
        sample_charge: round2(settings.commerce.sample_charge * input.qty),
        shipping_charge: settings.shipping.mode === 'flat' ? settings.shipping.flat_rate : 0,
        refundable_against_order: settings.commerce.sample_refundable_against_order,
        shipping_address: address as unknown as Json,
      })
      .select('id, sample_number')
      .single();
    if (error || !sample) {
      console.error('[samples] insert failed', error);
      return fail(t('saveFailed'));
    }
    await notify({ type: 'sample.status', sampleId: sample.id });
    return ok({ id: sample.id, sampleNumber: sample.sample_number });
  });
}

/**
 * Buyer paid the sample charge by UPI / bank transfer and submits the UTR. A
 * `pending` payment row is created for staff to verify (the sample moves to
 * `paid` only after verification).
 * FormData: sample_id, token?, utr, method ('upi' | 'bank_transfer'), locale
 */
export async function submitSamplePaymentAction(formData: FormData): Promise<ActionResult> {
  const t = await getTranslations({ locale: toLocale(formData.get('locale')), namespace: 'b2b.errors' });
  return publicAction(async () => {
    const limited = await rateLimit('sample', SAMPLE_LIMIT);
    if (!limited.ok) return fail(t('rateLimited'));
    const parsed = z
      .object({
        sample_id: z.string().uuid(),
        token: z.string().uuid().optional(),
        utr: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z0-9]{8,30}$/),
        method: z.enum(['upi', 'bank_transfer']).default('upi'),
      })
      .safeParse(formDataToObject(formData));
    if (!parsed.success) return fail(t('utr'), { utr: [t('utr')] });

    const access = await resolveBuyerSample(parsed.data.sample_id, parsed.data.token);
    if (!access) return fail(t('notFound'));
    const { sample, userId } = access;
    const amount = round2(Number(sample.sample_charge) + Number(sample.shipping_charge));
    if (sample.status !== 'requested' || amount <= 0) return fail(t('notAllowed'));

    const supabase = createAdminClient();
    const { count } = await supabase
      .from('payments')
      .select('id', { count: 'exact', head: true })
      .eq('sample_id', sample.id)
      .in('status', ['pending', 'captured']);
    if (count) return fail(t('alreadyPaid'));

    const { error } = await supabase.from('payments').insert({
      sample_id: sample.id,
      method: parsed.data.method,
      kind: 'sample',
      amount,
      status: 'pending',
      utr_number: parsed.data.utr,
      submitted_by: userId,
      notes: `Sample ${sample.sample_number}`,
    });
    if (error) {
      // unique index on UTR for pending / captured payments
      if (error.code === '23505') return fail(t('utrUsed'), { utr: [t('utrUsed')] });
      console.error('[samples] payment insert failed', error);
      return fail(t('saveFailed'));
    }
    await notify({ type: 'sample.status', sampleId: sample.id });
    return ok(undefined);
  });
}

/**
 * Approve or reject a sample after receiving it.
 * FormData: sample_id, token?, decision ('approved' | 'rejected'), feedback, locale
 */
export async function respondSampleAction(formData: FormData): Promise<ActionResult> {
  const t = await getTranslations({ locale: toLocale(formData.get('locale')), namespace: 'b2b.errors' });
  return publicAction(async () => {
    const limited = await rateLimit('sample', SAMPLE_LIMIT);
    if (!limited.ok) return fail(t('rateLimited'));
    const parsed = z
      .object({
        sample_id: z.string().uuid(),
        token: z.string().uuid().optional(),
        decision: z.enum(['approved', 'rejected']),
        feedback: z.string().trim().max(2000).optional().default(''),
      })
      .safeParse(formDataToObject(formData));
    if (!parsed.success) return fail(t('check'));
    if (parsed.data.decision === 'rejected' && parsed.data.feedback.length < 3) {
      return fail(t('feedbackRequired'), { feedback: [t('feedbackRequired')] });
    }

    const access = await resolveBuyerSample(parsed.data.sample_id, parsed.data.token);
    if (!access) return fail(t('notFound'));
    // a sample can only be judged once it has been sent
    if (access.sample.status !== 'dispatched') return fail(t('notAllowed'));

    const { data: updated } = await createAdminClient()
      .from('samples')
      .update({ status: parsed.data.decision, feedback: parsed.data.feedback || null })
      .eq('id', access.sample.id)
      .eq('status', 'dispatched')
      .select('id')
      .maybeSingle();
    if (!updated) return fail(t('saveFailed'));
    await notify({ type: 'sample.status', sampleId: access.sample.id });
    return ok(undefined);
  });
}
