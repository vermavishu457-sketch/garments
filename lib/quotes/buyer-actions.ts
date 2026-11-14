'use server';

import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { formDataToObject, publicAction, userAction } from '@/lib/actions';
import { isLocale, type Locale } from '@/lib/i18n/routing';
import { rateLimit } from '@/lib/security/rate-limit';
import { storeFile, validateUpload } from '@/lib/storage/uploads';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import { fail, ok, type ActionResult } from '@/lib/utils';
import {
  optionalGstinSchema,
  phoneSchema,
  pincodeSchema,
  stateSchema,
  type AddressSnapshot,
} from '@/lib/validation/india';
import { resolveBuyerQuote } from './access';
import { MAX_RFQ_FILE_BYTES, type QuoteFile } from './schema';
import { convertQuoteToOrder, expireQuoteIfDue, postQuoteMessage, setQuoteStatus } from './service';

/* =============================================================================
   Buyer actions on a quotation: accept, negotiate (message thread), reject.
   Every action re-checks on the server that the caller owns the quote (signed-in
   owner) or holds its private access token (guest link) – see resolveBuyerQuote.
   ============================================================================= */

const toLocale = (value: unknown): Locale => (isLocale(value) ? value : 'en');
const BUYER_LIMIT = { max: 30, windowSeconds: 10 * 60 };
const MAX_ATTACHMENTS = 3;

const refSchema = z.object({
  quote_id: z.string().uuid().optional(),
  token: z.string().uuid().optional(),
});

const addressFields = {
  name: z.string().trim().min(2).max(80),
  phone: phoneSchema,
  line1: z.string().trim().min(5).max(120),
  line2: z.string().trim().max(120).optional().default(''),
  city: z.string().trim().min(2).max(60),
  state: stateSchema,
  pincode: pincodeSchema,
};

const acceptSchema = refSchema.extend({
  ...addressFields,
  business_name: z.string().trim().max(120).optional().default(''),
  gst_number: optionalGstinSchema,
  billing_same: z.boolean().optional().default(false),
  billing_name: z.string().trim().max(80).optional().default(''),
  billing_line1: z.string().trim().max(120).optional().default(''),
  billing_line2: z.string().trim().max(120).optional().default(''),
  billing_city: z.string().trim().max(60).optional().default(''),
  billing_state: z.string().trim().max(60).optional().default(''),
  billing_pincode: z.string().trim().max(6).optional().default(''),
});

function fieldErrorsOf(error: z.ZodError, message: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? '');
    if (field && !out[field]) out[field] = [message];
  }
  return out;
}

/**
 * Accept the quotation → B2B order + proforma invoice → advance payment.
 * Needs a signed-in buyer (the order must belong to an account). A guest who
 * signs in from their private link claims the quote here.
 * FormData: quote_id | token, name, phone, line1, line2, city, state, pincode, business_name,
 *           gst_number, billing_same ('on') or billing_*, locale
 */
export async function acceptQuoteAction(
  formData: FormData,
): Promise<ActionResult<{ orderId: string; orderNumber: string; next: string }>> {
  const t = await getTranslations({ locale: toLocale(formData.get('locale')), namespace: 'b2b.errors' });
  return userAction(async (user) => {
    if (!isAdminClientConfigured()) return fail(t('unavailable'));
    const parsed = acceptSchema.safeParse(formDataToObject(formData));
    if (!parsed.success) return fail(t('address'), fieldErrorsOf(parsed.error, t('fieldInvalid')));
    const input = parsed.data;

    const access = await resolveBuyerQuote({ quoteId: input.quote_id, token: input.token });
    if (!access) return fail(t('notFound'));
    const { quote } = access;
    if (quote.user_id && quote.user_id !== user.id) return fail(t('notFound'));

    const email = user.email ?? quote.contact_email ?? null;
    const shipping: AddressSnapshot = {
      name: input.name,
      phone: input.phone,
      line1: input.line1,
      line2: input.line2 || null,
      city: input.city,
      state: input.state,
      pincode: input.pincode,
      country: 'IN',
      email,
      business_name: input.business_name || quote.business_name,
      gst_number: input.gst_number ?? quote.gst_number,
    };
    let billing = shipping;
    if (!input.billing_same) {
      const checked = z
        .object({
          name: addressFields.name,
          line1: addressFields.line1,
          city: addressFields.city,
          state: stateSchema,
          pincode: pincodeSchema,
        })
        .safeParse({
          name: input.billing_name,
          line1: input.billing_line1,
          city: input.billing_city,
          state: input.billing_state,
          pincode: input.billing_pincode,
        });
      if (!checked.success) {
        const errors: Record<string, string[]> = {};
        for (const issue of checked.error.issues)
          errors[`billing_${String(issue.path[0])}`] = [t('fieldInvalid')];
        return fail(t('address'), errors);
      }
      billing = { ...shipping, ...checked.data, line2: input.billing_line2 || null };
    }

    // A guest's quote becomes this account's quote the moment they accept it while signed in.
    if (!quote.user_id) {
      const { data: claimed } = await createAdminClient()
        .from('quotes')
        .update({ user_id: user.id })
        .eq('id', quote.id)
        .is('user_id', null)
        .select('id')
        .maybeSingle();
      if (!claimed) return fail(t('notFound'));
    }

    const result = await convertQuoteToOrder(quote.id, {
      actorId: user.id,
      shippingAddress: shipping,
      billingAddress: billing,
    });
    if (!result.ok) {
      // service messages are English; show the localised reason for the cases a buyer can hit
      return fail(
        quote.quote_valid_until && result.error.includes('expired') ? t('expired') : t('acceptFailed'),
      );
    }

    const { data: order } = await createAdminClient()
      .from('orders')
      .select('status, advance_due, amount_paid')
      .eq('id', result.data.orderId)
      .maybeSingle();
    const payNow =
      order?.status === 'pending_payment' && Number(order.advance_due) > Number(order.amount_paid);
    return ok({
      ...result.data,
      // approved credit buyers have nothing to pay now → straight to the order page
      next: payNow ? `/checkout/pay/${result.data.orderId}` : `/account/orders/${result.data.orderId}`,
    });
  });
}

/** Decline a quotation (or withdraw a request). FormData: quote_id | token, reason, locale */
export async function rejectQuoteAction(formData: FormData): Promise<ActionResult> {
  const t = await getTranslations({ locale: toLocale(formData.get('locale')), namespace: 'b2b.errors' });
  return publicAction(async () => {
    const limited = await rateLimit('quote-buyer', BUYER_LIMIT);
    if (!limited.ok) return fail(t('rateLimited'));
    const parsed = refSchema
      .extend({ reason: z.string().trim().max(1000).optional().default('') })
      .safeParse(formDataToObject(formData));
    if (!parsed.success) return fail(t('check'));
    const access = await resolveBuyerQuote({ quoteId: parsed.data.quote_id, token: parsed.data.token });
    if (!access) return fail(t('notFound'));
    const { quote, user } = access;
    if (!['new', 'in_review', 'quoted', 'negotiating'].includes(quote.status)) return fail(t('notAllowed'));

    if (parsed.data.reason) {
      // recorded in the thread as a system line; the single alert to sales is quote.rejected below
      await postQuoteMessage(quote.id, {
        senderId: user?.id ?? null,
        senderRole: 'system',
        body: `Buyer declined the quotation. Reason: ${parsed.data.reason}`,
      });
    }
    const result = await setQuoteStatus(quote.id, 'rejected', user?.id ?? null);
    return result.ok ? ok(undefined) : fail(t('saveFailed'));
  });
}

/**
 * Negotiation message with optional attachments (private `quote-files` bucket).
 * FormData: quote_id | token, body, files (File[], max 3), locale
 */
export async function sendQuoteMessageAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  const t = await getTranslations({ locale: toLocale(formData.get('locale')), namespace: 'b2b.errors' });
  return publicAction(async () => {
    const limited = await rateLimit('quote-buyer', BUYER_LIMIT);
    if (!limited.ok) return fail(t('rateLimited'));
    const parsed = refSchema
      .extend({ body: z.string().trim().min(1).max(5000) })
      .safeParse(formDataToObject(formData));
    if (!parsed.success) return fail(t('messageEmpty'), { body: [t('messageEmpty')] });
    const access = await resolveBuyerQuote({ quoteId: parsed.data.quote_id, token: parsed.data.token });
    if (!access) return fail(t('notFound'));
    const { quote, user } = access;
    if (await expireQuoteIfDue(quote)) return fail(t('expired'));
    if (!['new', 'in_review', 'quoted', 'negotiating', 'accepted'].includes(quote.status)) {
      return fail(t('notAllowed'));
    }

    const files = formData.getAll('files').filter((f): f is File => f instanceof File && f.size > 0);
    if (files.length > MAX_ATTACHMENTS) return fail(t('tooManyFiles'));
    const attachments: QuoteFile[] = [];
    for (const file of files) {
      if (file.size > MAX_RFQ_FILE_BYTES) return fail(t('fileTooLarge'));
      const checked = await validateUpload(file, 'quote-files');
      if (!checked.ok) return fail(t('fileType'));
      try {
        const { path } = await storeFile('quote-files', `quotes/${quote.id}`, checked.file);
        attachments.push({
          path,
          name: checked.file.originalName || `file.${checked.file.ext}`,
          size: checked.file.size,
          mime: checked.file.mime,
        });
      } catch (error) {
        console.error('[quotes] attachment upload failed', error);
        return fail(t('uploadFailed'));
      }
    }

    const result = await postQuoteMessage(quote.id, {
      senderId: user?.id ?? null,
      senderRole: 'buyer',
      body: parsed.data.body,
      attachments,
    });
    return result.ok ? ok(result.data) : fail(t('saveFailed'));
  });
}
