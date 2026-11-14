import 'server-only';

import type { AddressSnapshot } from '@/lib/validation/india';
import type { QuoteCharge, QuoteLine } from '@/lib/pricing/tiers';
import { fail, type ActionResult } from '@/lib/utils';
import type { Enums } from '@/types/database';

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

/** Quote engine first pass: price the buyer's request from price_tiers + customization charges. Does not save. */
export async function priceQuoteRequest(
  _quoteId: string,
): Promise<ActionResult<{ lines: QuoteLine[]; charges: QuoteCharge[] }>> {
  return fail('Not available yet.');
}

/** Save the seller's quotation (admin may override every line price). Computes and stores totals. */
export async function saveQuotation(
  _quoteId: string,
  _input: QuotationInput,
  _staffId: string,
): Promise<ActionResult<QuotationTotals>> {
  return fail('Not available yet.');
}

/** Generate the branded quote PDF, mark the quote `quoted`, e-mail / WhatsApp it to the buyer. */
export async function sendQuotation(_quoteId: string, _staffId: string): Promise<ActionResult> {
  return fail('Not available yet.');
}

/** Buyer (or staff on their behalf) accepts → creates the B2B order + proforma and returns it for advance payment. */
export async function convertQuoteToOrder(
  _quoteId: string,
  _options: { actorId: string | null; shippingAddress?: AddressSnapshot; billingAddress?: AddressSnapshot },
): Promise<ActionResult<{ orderId: string; orderNumber: string }>> {
  return fail('Not available yet.');
}

export async function setQuoteStatus(
  _quoteId: string,
  _status: Enums<'quote_status'>,
  _actorId: string | null,
): Promise<ActionResult> {
  return fail('Not available yet.');
}

/** Negotiation thread message (buyer ↔ sales). `attachments` = [{ path, name, size, mime }] in the private bucket. */
export async function postQuoteMessage(
  _quoteId: string,
  _message: {
    senderId: string | null;
    senderRole: 'buyer' | 'staff' | 'system';
    body: string;
    attachments?: Array<{ path: string; name: string; size: number; mime: string }>;
  },
): Promise<ActionResult<{ id: string }>> {
  return fail('Not available yet.');
}
