'use server';

import { z } from 'zod';
import { parseInput, staffAction } from '@/lib/actions';
import { QUOTE_STATUSES, parseLines } from '@/lib/admin/quotes';
import { audit } from '@/lib/audit';
import { QUOTE_STATUS_LABELS } from '@/lib/orders/state-machine';
import type { QuoteCharge, QuoteLine } from '@/lib/pricing/tiers';
import {
  convertQuoteToOrder,
  postQuoteMessage,
  priceQuoteRequest,
  saveQuotation,
  sendQuotation,
  setQuoteStatus,
  type QuotationInput,
  type QuotationTotals,
} from '@/lib/quotes/service';
import { storeFile, validateUpload, type ValidatedFile } from '@/lib/storage/uploads';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, formatINR, ok, round2, type ActionResult } from '@/lib/utils';
import { phoneSchema, pincodeSchema, stateSchema, type AddressSnapshot } from '@/lib/validation/india';
import type { Enums } from '@/types/database';

/**
 * Admin quote pipeline. Pricing, saving, sending and converting are done by the
 * B2B module (lib/quotes/service.ts); these actions add the permission check,
 * input validation, pipeline rules and the audit trail.
 */
const id = z.string().uuid();
type QuoteStatus = Enums<'quote_status'>;

/** Mirrors lib/quotes/service.ts: a quotation can be edited / sent only while the deal is open. */
const EDITABLE: QuoteStatus[] = ['new', 'in_review', 'quoted', 'negotiating'];
const editableHint = (status: QuoteStatus) =>
  `A quote that is "${QUOTE_STATUS_LABELS[status].en}" is locked. Reopen it (move it to In review) to change or resend the quotation.`;

async function loadQuote(quoteId: string) {
  const { data } = await createAdminClient().from('quotes').select('*').eq('id', quoteId).maybeSingle();
  return data;
}

/* ---- pipeline ---------------------------------------------------------------- */

/** Board drag / "Move to" select / the Reject and Reopen buttons. */
export async function moveQuoteAction(quoteId: string, status: string): Promise<ActionResult> {
  return staffAction('quotes', async (user) => {
    const parsed = z
      .object({ quoteId: id, status: z.enum(QUOTE_STATUSES as [QuoteStatus, ...QuoteStatus[]]) })
      .safeParse({ quoteId, status });
    if (!parsed.success) return fail('Unknown quote status.');
    const to = parsed.data.status;
    const quote = await loadQuote(quoteId);
    if (!quote) return fail('Quote not found.');
    if (quote.status === to) return ok(undefined);

    if (quote.status === 'converted') return fail('This quote is already an order and cannot be moved.');
    if (to === 'converted')
      return fail('Open the quote and use "Convert to order" (it needs a delivery address).');
    if (to === 'expired') return fail('Quotes expire automatically after their validity date.');
    const hasQuotation = quote.quoted_amount !== null && parseLines(quote.lines).length > 0;
    if (to === 'quoted' && !quote.quoted_at)
      return fail('Open the quote, price it and press "Send to buyer". That moves it to Quoted.');
    if ((to === 'accepted' || to === 'negotiating') && !hasQuotation)
      return fail('There is no quotation yet. Price and send it first.');

    const result = await setQuoteStatus(quoteId, to, user.id);
    if (!result.ok) return result;
    await audit(user, 'quote.status', {
      entityType: 'quote',
      entityId: quoteId,
      summary: `${quote.quote_number}: ${quote.status} → ${to}`,
      diff: { from: quote.status, to },
    });
    return ok(undefined, `${quote.quote_number} → ${QUOTE_STATUS_LABELS[to].en}.`);
  });
}

const assignSchema = z.object({
  quote_id: id,
  assigned_to: id
    .or(z.literal(''))
    .optional()
    .transform((v) => (v ? v : null)),
});

export async function assignQuoteAction(formData: FormData): Promise<ActionResult> {
  return staffAction('quotes', async (user) => {
    const input = parseInput(assignSchema, formData);
    if (!input.ok) return input.error;
    const { quote_id, assigned_to } = input.data;
    const supabase = createAdminClient();
    const quote = await loadQuote(quote_id);
    if (!quote) return fail('Quote not found.');
    let name = 'nobody';
    if (assigned_to) {
      const { data: staff } = await supabase
        .from('profiles')
        .select('full_name, email, role')
        .eq('id', assigned_to)
        .maybeSingle();
      if (!staff || (staff.role !== 'admin' && staff.role !== 'staff'))
        return fail('Choose a staff member.', { assigned_to: ['Not a staff member'] });
      name = staff.full_name || staff.email || 'staff';
    }
    const { error } = await supabase.from('quotes').update({ assigned_to }).eq('id', quote_id);
    if (error) return fail('Could not assign the quote.');
    await audit(user, 'quote.assign', {
      entityType: 'quote',
      entityId: quote_id,
      summary: `${quote.quote_number} assigned to ${name}`,
      diff: { from: quote.assigned_to, to: assigned_to },
    });
    return ok(undefined, assigned_to ? `Assigned to ${name}.` : 'Assignment cleared.');
  });
}

/* ---- quotation editor -------------------------------------------------------- */

/** "Price from tiers": first-pass pricing from price_tiers + customization charges. Nothing is saved. */
export async function priceFromTiersAction(
  quoteId: string,
): Promise<ActionResult<{ lines: QuoteLine[]; charges: QuoteCharge[] }>> {
  return staffAction('quotes', async () => {
    if (!id.safeParse(quoteId).success) return fail('Quote not found.');
    const result = await priceQuoteRequest(quoteId);
    if (!result.ok) return result;
    const review = result.data.lines.filter((line) => line.needs_review).length;
    return ok(
      result.data,
      review > 0
        ? `Priced from tiers. ${review} line${review === 1 ? ' needs' : 's need'} a manual price (below MOQ or no tier).`
        : 'Priced from tiers. Review, then save.',
    );
  });
}

const money = (max: number) => z.coerce.number().min(0, 'Cannot be negative').max(max);

const quotationSchema = z.object({
  lines: z
    .array(
      z.object({
        product_id: id.nullable(),
        description: z.string().trim().min(1, 'Describe the item').max(300),
        hsn_code: z
          .string()
          .trim()
          .max(12)
          .nullable()
          .transform((v) => (v ? v : null)),
        qty: z.coerce.number().int().min(1, 'Quantity must be at least 1').max(10_000_000),
        unit_price: money(10_000_000),
        customization_charge: money(1_000_000),
        gst_percent: z.coerce.number().min(0).max(28),
        overridden: z.boolean().optional(),
        needs_review: z.boolean().optional(),
      }),
    )
    .min(1, 'Add at least one line')
    .max(100),
  charges: z
    .array(
      z.object({
        label: z.string().trim().min(1, 'Name the charge').max(120),
        amount: money(100_000_000),
        gst_percent: z.coerce.number().min(0).max(28),
      }),
    )
    .max(20),
  shipping_charge: money(100_000_000),
  advance_percent: z.coerce.number().min(0).max(100),
  lead_time_days: z.coerce.number().int().min(0).max(365).nullable(),
  payment_terms: z.string().trim().max(1000),
  terms: z.string().trim().max(4000),
  quote_valid_until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick the validity date'),
});

export async function saveQuotationAction(
  quoteId: string,
  input: QuotationInput,
): Promise<ActionResult<QuotationTotals>> {
  return staffAction('quotes', async (user) => {
    if (!id.safeParse(quoteId).success) return fail('Quote not found.');
    const parsed = quotationSchema.safeParse(input);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      const line =
        first?.path[0] === 'lines' && typeof first.path[1] === 'number' ? ` (line ${first.path[1] + 1})` : '';
      return fail(`${first?.message ?? 'Please check the quotation.'}${line}`);
    }
    const quote = await loadQuote(quoteId);
    if (!quote) return fail('Quote not found.');
    if (quote.status === 'converted') return fail('This quote is already an order. Its quotation is locked.');
    if (!EDITABLE.includes(quote.status)) return fail(editableHint(quote.status));

    const data: QuotationInput = {
      ...parsed.data,
      lines: parsed.data.lines.map((line) => ({
        ...line,
        unit_price: round2(line.unit_price),
        customization_charge: round2(line.customization_charge),
      })),
      charges: parsed.data.charges.filter((charge) => charge.amount > 0),
      shipping_charge: round2(parsed.data.shipping_charge),
    };
    const result = await saveQuotation(quoteId, data, user.id);
    if (!result.ok) return result;
    await audit(user, 'quote.save', {
      entityType: 'quote',
      entityId: quoteId,
      summary: `${quote.quote_number}: quotation saved (${formatINR(result.data.quoted_amount)})`,
      diff: {
        from: { quoted_amount: quote.quoted_amount, advance_percent: quote.advance_percent },
        to: { ...result.data, advance_percent: data.advance_percent, lines: data.lines.length },
      },
    });
    return ok(result.data, `Quotation saved: ${formatINR(result.data.quoted_amount)} incl. GST.`);
  });
}

export async function sendQuotationAction(quoteId: string): Promise<ActionResult> {
  return staffAction('quotes', async (user) => {
    if (!id.safeParse(quoteId).success) return fail('Quote not found.');
    const quote = await loadQuote(quoteId);
    if (!quote) return fail('Quote not found.');
    if (quote.status === 'converted') return fail('This quote is already an order.');
    if (!EDITABLE.includes(quote.status)) return fail(editableHint(quote.status));
    const lines = parseLines(quote.lines);
    if (lines.length === 0 || quote.quoted_amount === null)
      return fail('Save the quotation before sending it.');
    if (lines.some((line) => line.needs_review || line.unit_price <= 0))
      return fail('Some lines still need a price. Price every line before sending.');
    if (!quote.quote_valid_until) return fail('Set the "valid until" date before sending.');
    if (!quote.contact_email && !quote.contact_phone)
      return fail('This buyer has no e-mail or phone to send to.');

    const result = await sendQuotation(quoteId, user.id);
    if (!result.ok) return result;
    await audit(user, 'quote.send', {
      entityType: 'quote',
      entityId: quoteId,
      summary: `${quote.quote_number}: quotation of ${formatINR(Number(quote.quoted_amount))} sent to ${quote.contact_email ?? quote.contact_phone}`,
    });
    return ok(undefined, result.message ?? 'Quotation sent to the buyer.');
  });
}

/* ---- convert to order (on the buyer's behalf) ---------------------------------- */

const convertSchema = z.object({
  quote_id: id,
  name: z.string().trim().min(2, 'Enter the name').max(80),
  phone: phoneSchema,
  line1: z.string().trim().min(5, 'Enter house / street details').max(120),
  line2: z.string().trim().max(120).optional(),
  city: z.string().trim().min(2, 'Enter the city').max(60),
  state: stateSchema,
  pincode: pincodeSchema,
});

export async function convertQuoteAction(
  formData: FormData,
): Promise<ActionResult<{ orderId: string; orderNumber: string }>> {
  return staffAction('quotes', async (user) => {
    const input = parseInput(convertSchema, formData);
    if (!input.ok) return input.error;
    const { quote_id, ...address } = input.data;
    const quote = await loadQuote(quote_id);
    if (!quote) return fail('Quote not found.');
    if (quote.status === 'converted' || quote.converted_order_id)
      return fail('This quote is already an order.');
    if (quote.status === 'expired')
      return fail('This quotation has expired. Reopen it, extend "Valid until" and send it again first.');
    if (!['quoted', 'negotiating', 'accepted'].includes(quote.status))
      return fail('Send the quotation to the buyer before converting it to an order.');
    if (quote.quoted_amount === null || parseLines(quote.lines).length === 0)
      return fail('There is no saved quotation to convert.');

    const shippingAddress: AddressSnapshot = {
      ...address,
      line2: address.line2 || null,
      country: 'IN',
      email: quote.contact_email,
      business_name: quote.business_name,
      gst_number: quote.gst_number,
    };
    const result = await convertQuoteToOrder(quote_id, { actorId: user.id, shippingAddress });
    if (!result.ok) return result;
    await audit(user, 'quote.convert', {
      entityType: 'quote',
      entityId: quote_id,
      summary: `${quote.quote_number} converted to order ${result.data.orderNumber} on the buyer's behalf`,
      diff: { order_id: result.data.orderId, shipping_address: shippingAddress },
    });
    return ok(result.data, `Order ${result.data.orderNumber} created. The buyer can now pay the advance.`);
  });
}

/* ---- negotiation thread ------------------------------------------------------ */

const MAX_ATTACHMENTS = 3;
const MAX_TOTAL_BYTES = 10 * 1024 * 1024; // stays under the 12 MB server-action body limit

const messageSchema = z.object({ quote_id: id, body: z.string().trim().min(1, 'Write a message').max(5000) });

export async function postStaffMessageAction(formData: FormData): Promise<ActionResult> {
  return staffAction('quotes', async (user) => {
    const input = parseInput(messageSchema, formData);
    if (!input.ok) return input.error;
    const { quote_id, body } = input.data;
    const quote = await loadQuote(quote_id);
    if (!quote) return fail('Quote not found.');

    const files = formData.getAll('files').filter((f): f is File => f instanceof File && f.size > 0);
    if (files.length > MAX_ATTACHMENTS) return fail(`Attach at most ${MAX_ATTACHMENTS} files.`);
    if (files.reduce((sum, f) => sum + f.size, 0) > MAX_TOTAL_BYTES)
      return fail('Attachments are too large (max 10 MB in total).');
    // validate everything first so a bad file never leaves half an upload behind
    const validated: ValidatedFile[] = [];
    for (const file of files) {
      const check = await validateUpload(file, 'quote-files');
      if (!check.ok) return fail(`${file.name}: ${check.error}`);
      validated.push(check.file);
    }
    const attachments: Array<{ path: string; name: string; size: number; mime: string }> = [];
    for (const file of validated) {
      const { path } = await storeFile('quote-files', `${quote_id}/thread`, file);
      attachments.push({ path, name: file.originalName, size: file.size, mime: file.mime });
    }

    const result = await postQuoteMessage(quote_id, {
      senderId: user.id,
      senderRole: 'staff',
      body,
      attachments,
    });
    if (!result.ok) return result;
    await audit(user, 'quote.message', {
      entityType: 'quote',
      entityId: quote_id,
      summary: `${quote.quote_number}: message to buyer${attachments.length ? ` (+${attachments.length} file${attachments.length === 1 ? '' : 's'})` : ''}`,
    });
    return ok(undefined, 'Message sent to the buyer.');
  });
}
