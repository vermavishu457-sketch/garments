import 'server-only';

import { getSiteSettings } from '@/lib/data/settings';
import { ensureProformaNumber } from '@/lib/documents/numbers';
import { notify } from '@/lib/notifications';
import { createOrder, type CreateOrderItem } from '@/lib/orders/service';
import { generateQuotePdf } from '@/lib/pdf/generate';
import {
  advanceAmount,
  buildQuoteLines,
  quoteLineUnitTotal,
  type QuoteCharge,
  type QuoteLine,
  type QuoteProductInfo,
} from '@/lib/pricing/tiers';
import { storeBytes } from '@/lib/storage/uploads';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, type ActionResult } from '@/lib/utils';
import { addressSnapshotSchema, type AddressSnapshot } from '@/lib/validation/india';
import type { Enums, Json, Tables } from '@/types/database';
import {
  addDays,
  matrixSummary,
  parseQuoteCharges,
  parseQuoteItems,
  parseQuoteLines,
  quotationInputSchema,
  todayIST,
} from './schema';
import { quotationTotals } from './totals';

type Quote = Tables<'quotes'>;
type QuoteStatus = Enums<'quote_status'>;

/** CONTRACT (implemented by the B2B module; used by the admin quote pipeline and the customer quote pages). */
export type QuotationInput = {
  lines: QuoteLine[];
  charges: QuoteCharge[];
  /** GST-exclusive freight */
  shipping_charge: number;
  advance_percent: number;
  lead_time_days: number | null;
  payment_terms: string;
  terms: string;
  /** yyyy-mm-dd */
  quote_valid_until: string;
};

export type QuotationTotals = {
  subtotal: number;
  gst_amount: number;
  shipping_charge: number;
  quoted_amount: number;
};

/** Statuses in which the seller may still edit / (re)send the quotation. */
const EDITABLE: QuoteStatus[] = ['new', 'in_review', 'quoted', 'negotiating'];
/** Statuses from which a quotation can become an order. */
const CONVERTIBLE: QuoteStatus[] = ['quoted', 'negotiating', 'accepted'];

async function loadQuote(quoteId: string): Promise<Quote | null> {
  const { data } = await createAdminClient().from('quotes').select('*').eq('id', quoteId).maybeSingle();
  return data;
}

/** Quote engine first pass: price the buyer's request from price_tiers + customization charges. Does not save. */
export async function priceQuoteRequest(
  quoteId: string,
): Promise<ActionResult<{ lines: QuoteLine[]; charges: QuoteCharge[] }>> {
  const supabase = createAdminClient();
  const { data: quote } = await supabase.from('quotes').select('id, items').eq('id', quoteId).maybeSingle();
  if (!quote) return fail('Quote not found.');
  const items = parseQuoteItems(quote.items);
  if (items.length === 0) return fail('This request has no products to price.');

  const ids = [...new Set(items.map((item) => item.product_id).filter((id): id is string => Boolean(id)))];
  const products = new Map<string, QuoteProductInfo>();
  if (ids.length > 0) {
    // price_tiers are not readable by anon / customers (RLS) → service role, server only
    const [productRows, tierRows] = await Promise.all([
      supabase.from('products').select('id, name_en, hsn_code, gst_percent, moq').in('id', ids),
      supabase
        .from('price_tiers')
        .select('product_id, min_qty, max_qty, price_per_piece')
        .in('product_id', ids),
    ]);
    for (const row of productRows.data ?? []) {
      products.set(row.id, {
        id: row.id,
        name: row.name_en,
        hsn_code: row.hsn_code,
        gst_percent: Number(row.gst_percent),
        moq: row.moq,
        tiers: (tierRows.data ?? [])
          .filter((tier) => tier.product_id === row.id)
          .map((tier) => ({
            min_qty: tier.min_qty,
            max_qty: tier.max_qty,
            price_per_piece: Number(tier.price_per_piece),
          })),
      });
    }
  }

  const settings = await getSiteSettings();
  return ok(
    buildQuoteLines(
      items.map((item) => ({
        product_id: item.product_id ?? '',
        product_name: item.product_name,
        matrix: item.matrix,
        total_qty: item.matrix.reduce((sum, cell) => sum + cell.qty, 0),
        customization: item.customization,
      })),
      products,
      settings.customization,
    ),
  );
}

/** Save the seller's quotation (admin may override every line price). Computes and stores totals. */
export async function saveQuotation(
  quoteId: string,
  input: QuotationInput,
  staffId: string,
): Promise<ActionResult<QuotationTotals>> {
  const parsed = quotationInputSchema.safeParse(input);
  if (!parsed.success) {
    return fail(
      parsed.error.issues[0]?.message ?? 'Please check the quotation.',
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }
  const data = parsed.data;
  if (data.quote_valid_until < todayIST()) return fail('The validity date is in the past.');

  const quote = await loadQuote(quoteId);
  if (!quote) return fail('Quote not found.');
  if (!EDITABLE.includes(quote.status)) {
    return fail(`A quote that is "${quote.status}" can no longer be edited.`);
  }

  const settings = await getSiteSettings();
  const totals = quotationTotals(
    { lines: data.lines, charges: data.charges, shipping: data.shipping_charge },
    settings.brand.state,
    quote.state,
  );
  const result: QuotationTotals = {
    subtotal: totals.subtotal,
    gst_amount: totals.gstAmount,
    shipping_charge: totals.shippingCharge,
    quoted_amount: totals.total,
  };

  const { error } = await createAdminClient()
    .from('quotes')
    .update({
      lines: data.lines as unknown as Json,
      charges: data.charges as unknown as Json,
      ...result,
      advance_percent: data.advance_percent,
      lead_time_days: data.lead_time_days,
      payment_terms: data.payment_terms || null,
      terms: data.terms || null,
      quote_valid_until: data.quote_valid_until,
      status: quote.status === 'new' ? 'in_review' : quote.status,
      assigned_to: quote.assigned_to ?? staffId,
    })
    .eq('id', quoteId);
  if (error) {
    console.error('[quotes] saveQuotation failed', error);
    return fail('Could not save the quotation.');
  }
  return ok(result, 'Quotation saved');
}

/** Generate the branded quote PDF, mark the quote `quoted`, e-mail / WhatsApp it to the buyer. */
export async function sendQuotation(quoteId: string, staffId: string): Promise<ActionResult> {
  const quote = await loadQuote(quoteId);
  if (!quote) return fail('Quote not found.');
  if (!EDITABLE.includes(quote.status)) return fail(`A quote that is "${quote.status}" cannot be sent.`);
  if (parseQuoteLines(quote.lines).length === 0 || quote.quoted_amount === null) {
    return fail('Save the quotation (prices, validity) before sending it.');
  }
  if (!quote.quote_valid_until || quote.quote_valid_until < todayIST()) {
    return fail('Set a validity date in the future before sending.');
  }

  const supabase = createAdminClient();
  const quotedAt = new Date().toISOString();
  // A revised quotation must carry today's date, so re-stamp it before rendering. A first
  // quotation has no date yet (the PDF then prints "now"); stamping it early would show
  // draft prices on the buyer's page before the PDF exists.
  if (quote.quoted_at) await supabase.from('quotes').update({ quoted_at: quotedAt }).eq('id', quoteId);

  let pdfPath: string;
  try {
    const pdf = await generateQuotePdf(quoteId);
    if (!pdf) throw new Error('no PDF');
    // A revised quotation overwrites the previous file: the buyer always downloads the latest.
    pdfPath = (
      await storeBytes('documents', `quotes/${quote.id}/${quote.quote_number}.pdf`, pdf, 'application/pdf')
    ).path;
  } catch (error) {
    console.error('[quotes] quote PDF failed', error);
    if (quote.quoted_at) {
      await supabase.from('quotes').update({ quoted_at: quote.quoted_at }).eq('id', quoteId);
    }
    return fail('Could not generate the quotation PDF. Please try again.');
  }

  const { error } = await supabase
    .from('quotes')
    .update({
      status: 'quoted',
      quoted_at: quotedAt,
      quote_pdf_url: pdfPath,
      assigned_to: quote.assigned_to ?? staffId,
    })
    .eq('id', quoteId);
  if (error) return fail('Could not update the quote.');

  await supabase.from('quote_messages').insert({
    quote_id: quoteId,
    sender_id: staffId,
    sender_role: 'system',
    body:
      quote.status === 'quoted' || quote.status === 'negotiating'
        ? 'Revised quotation sent.'
        : 'Quotation sent.',
  });
  await notify({ type: 'quote.sent', quoteId });
  return ok(undefined, 'Quotation sent to the buyer');
}

/** Lazy expiry: a quote past its validity date is marked `expired` the first time anyone touches it. */
export async function expireQuoteIfDue(
  quote: Pick<Quote, 'id' | 'status' | 'quote_valid_until'>,
): Promise<boolean> {
  if (!['quoted', 'negotiating'].includes(quote.status)) return quote.status === 'expired';
  if (!quote.quote_valid_until || quote.quote_valid_until >= todayIST()) return false;
  await createAdminClient()
    .from('quotes')
    .update({ status: 'expired' })
    .eq('id', quote.id)
    .in('status', ['quoted', 'negotiating']);
  return true;
}

/** Credit terms: only when the approved buyer's unused limit covers this order. */
async function creditTermsFor(userId: string | null, orderTotal: number): Promise<number> {
  if (!userId) return 0;
  const supabase = createAdminClient();
  const { data: profile } = await supabase
    .from('profiles')
    .select('b2b_status, credit_limit, credit_terms_days')
    .eq('id', userId)
    .maybeSingle();
  if (!profile || profile.b2b_status !== 'approved' || profile.credit_terms_days <= 0) return 0;
  const { data: open } = await supabase
    .from('orders')
    .select('balance_due')
    .eq('user_id', userId)
    .eq('payment_method', 'credit')
    .gt('balance_due', 0)
    .not('status', 'in', '(cancelled,refunded,returned)');
  const used = (open ?? []).reduce((sum, order) => sum + Number(order.balance_due), 0);
  return orderTotal <= Number(profile.credit_limit) - used ? profile.credit_terms_days : 0;
}

/** Buyer (or staff on their behalf) accepts → creates the B2B order + proforma and returns it for advance payment. */
export async function convertQuoteToOrder(
  quoteId: string,
  options: { actorId: string | null; shippingAddress?: AddressSnapshot; billingAddress?: AddressSnapshot },
): Promise<ActionResult<{ orderId: string; orderNumber: string }>> {
  const supabase = createAdminClient();
  const quote = await loadQuote(quoteId);
  if (!quote) return fail('Quote not found.');

  if (quote.status === 'converted' && quote.converted_order_id) {
    // double click / retry → hand back the order that already exists
    const { data: existing } = await supabase
      .from('orders')
      .select('id, order_number')
      .eq('id', quote.converted_order_id)
      .maybeSingle();
    if (existing) return ok({ orderId: existing.id, orderNumber: existing.order_number });
  }
  if (await expireQuoteIfDue(quote)) {
    return fail('This quotation has expired. Please ask us for a fresh quote.');
  }
  if (!CONVERTIBLE.includes(quote.status)) {
    return fail('This quotation cannot be accepted in its current status.');
  }
  const lines = parseQuoteLines(quote.lines);
  if (lines.length === 0) return fail('This quotation has no priced lines yet.');

  // Delivery address: the buyer's (required when they accept online), else the quote contact for staff conversions.
  const fallback = addressSnapshotSchema.safeParse({
    name: quote.contact_name,
    phone: quote.contact_phone,
    line1: quote.business_name ?? '',
    city: quote.city ?? '',
    state: quote.state ?? '',
    pincode: '',
    email: quote.contact_email,
    business_name: quote.business_name,
    gst_number: quote.gst_number,
  });
  const shipping =
    options.shippingAddress ?? (quote.city && quote.state && fallback.success ? fallback.data : null);
  if (!shipping) return fail('Please provide the delivery address.');
  const billing = options.billingAddress ?? shipping;

  const settings = await getSiteSettings();
  const charges = parseQuoteCharges(quote.charges).filter((c) => Number(c.amount) > 0);
  // Same computation as the saved quotation, with the real place of supply (delivery state).
  const totals = quotationTotals(
    { lines, charges, shipping: Number(quote.shipping_charge ?? 0) },
    settings.brand.state,
    shipping.state || quote.state,
  );

  const requested = parseQuoteItems(quote.items);
  const items: CreateOrderItem[] = lines.map((line, i) => {
    const request = line.product_id
      ? requested.find((item) => item.product_id === line.product_id)
      : undefined;
    return {
      product_id: line.product_id,
      variant_id: null,
      sku: null,
      name: line.description,
      variant_label: request ? matrixSummary(request.matrix) : null,
      hsn_code: line.hsn_code,
      image: null,
      qty: line.qty,
      unit_price: quoteLineUnitTotal(line),
      gst_percent: Number(line.gst_percent),
      line_total: totals.lines[i]?.taxable ?? 0,
      customization: request
        ? ({ matrix: request.matrix, ...request.customization } as unknown as Json)
        : ({} as Json),
    };
  });
  // Setup / digitising charges become order items so the invoice adds up to the order total.
  for (const charge of charges) {
    items.push({
      product_id: null,
      variant_id: null,
      sku: null,
      name: charge.label,
      variant_label: null,
      hsn_code: null,
      image: null,
      qty: 1,
      unit_price: Number(charge.amount),
      gst_percent: Number(charge.gst_percent),
      line_total: Number(charge.amount),
    });
  }

  // Claim the quote before creating the order so two simultaneous "Accept" clicks cannot both convert it.
  if (quote.status !== 'accepted') {
    const { data: claimed } = await supabase
      .from('quotes')
      .update({ status: 'accepted', responded_at: new Date().toISOString() })
      .eq('id', quoteId)
      .in('status', ['quoted', 'negotiating'])
      .select('id')
      .maybeSingle();
    if (!claimed) return fail('This quotation is already being processed. Please refresh the page.');
  }

  const today = todayIST();
  const dispatchDate = quote.lead_time_days ? addDays(today, quote.lead_time_days) : null;
  const creditDays = await creditTermsFor(quote.user_id, totals.total);
  const onCredit = creditDays > 0;
  const advancePercent = onCredit ? 0 : Number(quote.advance_percent);

  const created = await createOrder(
    {
      user_id: quote.user_id,
      guest_name: quote.user_id ? null : quote.contact_name,
      guest_email: quote.user_id ? null : quote.contact_email,
      guest_phone: quote.user_id ? null : quote.contact_phone,
      channel: 'b2b',
      // Approved credit buyers skip the advance: the order is confirmed straight away.
      status: onCredit ? 'confirmed' : 'pending_payment',
      subtotal: totals.subtotal,
      discount: 0,
      shipping_charge: totals.shippingCharge,
      cod_fee: 0,
      cgst_amount: totals.cgst,
      sgst_amount: totals.sgst,
      igst_amount: totals.igst,
      gst_amount: totals.gstAmount,
      total: totals.total,
      advance_percent: advancePercent,
      advance_due: onCredit ? 0 : advanceAmount(totals.total, advancePercent),
      ...(onCredit
        ? {
            payment_method: 'credit' as const,
            // credit period runs from the planned dispatch (invoice) date
            credit_due_date: addDays(dispatchDate ?? today, creditDays),
          }
        : {}),
      payment_terms: quote.payment_terms ?? (onCredit ? `Net ${creditDays} days` : null),
      shipping_address: shipping as unknown as Json,
      billing_address: billing as unknown as Json,
      place_of_supply: shipping.state || quote.state,
      buyer_gst_number: billing.gst_number || quote.gst_number,
      customer_notes: quote.customer_notes,
      expected_dispatch_date: dispatchDate,
      quote_id: quote.id,
      language: quote.language,
    },
    items,
  );
  if (!created.ok) return created;
  const order = created.data;

  await ensureProformaNumber(order.id);
  if (onCredit) {
    await supabase
      .from('production_jobs')
      .upsert({ order_id: order.id, status: 'queued' }, { onConflict: 'order_id', ignoreDuplicates: true });
  }
  await supabase
    .from('quotes')
    .update({ status: 'converted', converted_order_id: order.id, responded_at: new Date().toISOString() })
    .eq('id', quoteId);
  await supabase.from('quote_messages').insert({
    quote_id: quoteId,
    sender_id: options.actorId,
    sender_role: 'system',
    body: `Quotation accepted. Order ${order.order_number} created.`,
  });
  await notify({ type: 'quote.accepted', quoteId, orderId: order.id });
  return ok({ orderId: order.id, orderNumber: order.order_number }, 'Quotation accepted');
}

export async function setQuoteStatus(
  quoteId: string,
  status: Enums<'quote_status'>,
  _actorId: string | null,
): Promise<ActionResult> {
  const quote = await loadQuote(quoteId);
  if (!quote) return fail('Quote not found.');
  if (quote.status === status) return ok(undefined);
  if (quote.status === 'converted') return fail('This quote has already been converted to an order.');
  if (status === 'converted') return fail('Use "Convert to order" to convert a quote.');

  const now = new Date().toISOString();
  const { error } = await createAdminClient()
    .from('quotes')
    .update({
      status,
      ...(status === 'accepted' || status === 'rejected' ? { responded_at: now } : {}),
      ...(status === 'quoted' && !quote.quoted_at ? { quoted_at: now } : {}),
    })
    .eq('id', quoteId);
  if (error) return fail('Could not update the quote.');
  if (status === 'rejected') await notify({ type: 'quote.rejected', quoteId });
  return ok(undefined, 'Quote updated');
}

/** Negotiation thread message (buyer ↔ sales). `attachments` = [{ path, name, size, mime }] in the private bucket. */
export async function postQuoteMessage(
  quoteId: string,
  message: {
    senderId: string | null;
    senderRole: 'buyer' | 'staff' | 'system';
    body: string;
    attachments?: Array<{ path: string; name: string; size: number; mime: string }>;
  },
): Promise<ActionResult<{ id: string }>> {
  const body = message.body.trim();
  if (body.length < 1) return fail('Write a message first.');
  if (body.length > 5000) return fail('The message is too long (max 5000 characters).');

  const supabase = createAdminClient();
  const { data: quote } = await supabase.from('quotes').select('id, status').eq('id', quoteId).maybeSingle();
  if (!quote) return fail('Quote not found.');

  const { data: row, error } = await supabase
    .from('quote_messages')
    .insert({
      quote_id: quoteId,
      sender_id: message.senderId,
      sender_role: message.senderRole,
      body,
      attachments: (message.attachments ?? []) as unknown as Json,
    })
    .select('id')
    .single();
  if (error || !row) {
    console.error('[quotes] message insert failed', error);
    return fail('Could not send the message.');
  }

  // A buyer replying to a quotation means the price / terms are under discussion.
  if (message.senderRole === 'buyer' && quote.status === 'quoted') {
    await supabase.from('quotes').update({ status: 'negotiating' }).eq('id', quoteId).eq('status', 'quoted');
  }
  if (message.senderRole !== 'system') {
    await notify({ type: 'quote.message', quoteId, messageId: row.id, from: message.senderRole });
  }
  return ok({ id: row.id }, 'Message sent');
}
