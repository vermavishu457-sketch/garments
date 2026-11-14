import 'server-only';

import { getSiteSettings } from '@/lib/data/settings';
import type { SiteSettings } from '@/lib/data/settings-schema';
import { ensureCreditNoteNumber, ensureProformaNumber } from '@/lib/documents/numbers';
import type { InvoiceKind } from '@/lib/documents/urls';
import { advanceAmount, quoteLineUnitTotal } from '@/lib/pricing/tiers';
import { parseQuoteCharges, parseQuoteLines } from '@/lib/quotes/schema';
import { quotationTotals } from '@/lib/quotes/totals';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import { round2 } from '@/lib/utils';
import { addressSnapshotSchema } from '@/lib/validation/india';
import {
  buildCreditNotePdf,
  buildInvoicePdf,
  buildPackingSlipPdf,
  buildQuotePdf,
  type PartyInfo,
  type SellerInfo,
} from './documents';
import { mergePdfDocuments } from './layout';

/**
 * CONTRACT (B2B/documents module). Each function loads the record with the
 * service role and returns PDF bytes, or null when the record does not exist
 * (or the document cannot be issued yet). Callers authorise the viewer first –
 * see lib/pdf/access.ts and app/api/documents/*.
 */

function sellerOf(settings: SiteSettings): SellerInfo {
  const { brand, contact, legal } = settings;
  return {
    name: brand.legal_name || brand.name,
    addressLines: [
      contact.address_line1,
      contact.address_line2,
      [contact.city, contact.state || brand.state, contact.pincode].filter(Boolean).join(', '),
    ].filter(Boolean),
    phone: contact.phone,
    email: contact.email,
    gstin: legal.gstin,
    pan: legal.pan,
    // brand.state drives CGST/SGST vs IGST everywhere (lib/pricing/gst.ts)
    state: brand.state || contact.state,
  };
}

function partyOf(address: unknown, fallbackName = 'Customer'): PartyInfo {
  const parsed = addressSnapshotSchema.safeParse(address);
  if (!parsed.success) return { name: fallbackName, addressLines: [] };
  const a = parsed.data;
  return {
    name: a.name || fallbackName,
    business: a.business_name,
    addressLines: [a.line1, a.line2 ?? '', [a.city, a.pincode].filter(Boolean).join(' - ')].filter(Boolean),
    phone: a.phone,
    email: a.email,
    gstin: a.gst_number,
    state: a.state,
  };
}

export async function generateInvoicePdf(orderId: string, kind: InvoiceKind): Promise<Uint8Array | null> {
  if (!isAdminClientConfigured()) return null;
  const supabase = createAdminClient();
  const [{ data: order }, { data: items }, settings] = await Promise.all([
    supabase.from('orders').select('*').eq('id', orderId).maybeSingle(),
    supabase.from('order_items').select('*').eq('order_id', orderId).order('created_at'),
    getSiteSettings(),
  ]);
  if (!order || !items || items.length === 0) return null;

  // A tax invoice exists only once its number has been issued (lib/documents/numbers.ts);
  // the proforma number is issued lazily the first time the document is needed.
  const number =
    kind === 'tax'
      ? order.gst_invoice_number
      : (order.proforma_number ?? (await ensureProformaNumber(orderId)));
  if (!number) return null;

  const shipTo = partyOf(order.shipping_address, order.guest_name ?? 'Customer');
  const billTo = order.billing_address ? partyOf(order.billing_address, shipTo.name) : shipTo;
  return buildInvoicePdf({
    kind,
    seller: sellerOf(settings),
    billTo,
    shipTo,
    bank: settings.bank,
    number,
    date: kind === 'tax' ? (order.invoice_date ?? order.created_at) : order.created_at,
    orderNumber: order.order_number,
    orderDate: order.created_at,
    placeOfSupply: order.place_of_supply ?? shipTo.state ?? null,
    buyerGstin: order.buyer_gst_number,
    amounts: {
      subtotal: Number(order.subtotal),
      discount: Number(order.discount),
      shipping_charge: Number(order.shipping_charge),
      cod_fee: Number(order.cod_fee),
      cgst_amount: Number(order.cgst_amount),
      sgst_amount: Number(order.sgst_amount),
      igst_amount: Number(order.igst_amount),
      gst_amount: Number(order.gst_amount),
      total: Number(order.total),
    },
    items: items.map((item) => ({
      name: item.name,
      // B2B lines carry the whole size-colour breakdown here; too long for an invoice row
      variant_label: item.variant_label && item.variant_label.length <= 60 ? item.variant_label : null,
      hsn_code: item.hsn_code,
      qty: item.qty,
      unit_price: Number(item.unit_price),
      gst_percent: Number(item.gst_percent),
      line_total: Number(item.line_total),
    })),
    amountPaid: Number(order.amount_paid),
    balanceDue: Number(order.balance_due),
    advancePercent: Number(order.advance_percent),
    advanceDue: Number(order.advance_due),
    paymentTerms: order.payment_terms,
    creditDueDate: order.credit_due_date,
    terms: order.channel === 'b2b' ? settings.commerce.bulk_terms : '',
  });
}

export async function generateQuotePdf(quoteId: string): Promise<Uint8Array | null> {
  if (!isAdminClientConfigured()) return null;
  const [{ data: quote }, settings] = await Promise.all([
    createAdminClient().from('quotes').select('*').eq('id', quoteId).maybeSingle(),
    getSiteSettings(),
  ]);
  if (!quote) return null;
  const lines = parseQuoteLines(quote.lines);
  if (lines.length === 0) return null; // nothing has been quoted yet
  const charges = parseQuoteCharges(quote.charges).filter((c) => Number(c.amount) > 0);
  const totals = quotationTotals(
    { lines, charges, shipping: Number(quote.shipping_charge ?? 0) },
    settings.brand.state,
    quote.state,
  );

  return buildQuotePdf({
    seller: sellerOf(settings),
    buyer: {
      name: quote.contact_name,
      business: quote.business_name,
      addressLines: [quote.city ?? ''].filter(Boolean),
      phone: quote.contact_phone,
      email: quote.contact_email,
      gstin: quote.gst_number,
      state: quote.state,
    },
    bank: settings.bank,
    number: quote.quote_number,
    date: quote.quoted_at ?? new Date(),
    validUntil: quote.quote_valid_until,
    lines: lines.map((line, i) => ({
      description: line.description,
      hsn: line.hsn_code,
      qty: line.qty,
      rate: Number(line.unit_price),
      customization: Number(line.customization_charge ?? 0),
      amount: totals.lines[i]?.taxable ?? round2(line.qty * quoteLineUnitTotal(line)),
    })),
    charges: charges.map((c) => ({ label: c.label, amount: Number(c.amount) })),
    subtotal: totals.subtotal,
    shipping: totals.shippingCharge,
    cgst: totals.cgst,
    sgst: totals.sgst,
    igst: totals.igst,
    gst: totals.gstAmount,
    interState: totals.isInterState,
    byRate: totals.byRate,
    total: totals.total,
    advancePercent: Number(quote.advance_percent),
    advanceAmount: advanceAmount(totals.total, Number(quote.advance_percent)),
    leadTimeDays: quote.lead_time_days,
    paymentTerms: quote.payment_terms ?? '',
    terms: quote.terms ?? settings.commerce.bulk_terms,
  });
}

export async function generatePackingSlipPdf(orderId: string): Promise<Uint8Array | null> {
  if (!isAdminClientConfigured()) return null;
  const supabase = createAdminClient();
  const [{ data: order }, { data: items }, settings] = await Promise.all([
    supabase.from('orders').select('*').eq('id', orderId).maybeSingle(),
    supabase.from('order_items').select('*').eq('order_id', orderId).order('created_at'),
    getSiteSettings(),
  ]);
  if (!order || !items) return null;
  // Goods only: one-off charges (screen setup, digitising) are order items without a product.
  const goods = items.filter((item) => item.product_id || item.variant_id || item.sku || item.qty > 1);
  return buildPackingSlipPdf({
    seller: sellerOf(settings),
    shipTo: partyOf(order.shipping_address, order.guest_name ?? 'Customer'),
    orderNumber: order.order_number,
    orderDate: order.created_at,
    invoiceNumber: order.gst_invoice_number,
    channel: order.channel === 'b2b' ? 'Bulk (B2B)' : 'Retail',
    notes: order.customer_notes,
    items: (goods.length > 0 ? goods : items).map((item) => ({
      sku: item.sku,
      name: item.name,
      variant: item.variant_label,
      qty: item.qty,
    })),
  });
}

export async function generateCreditNotePdf(refundId: string): Promise<Uint8Array | null> {
  if (!isAdminClientConfigured()) return null;
  const supabase = createAdminClient();
  const { data: refund } = await supabase.from('refunds').select('*').eq('id', refundId).maybeSingle();
  // A credit note documents money that has actually gone back to the buyer.
  if (!refund || refund.status !== 'processed') return null;
  const [{ data: order }, settings] = await Promise.all([
    supabase.from('orders').select('*').eq('id', refund.order_id).maybeSingle(),
    getSiteSettings(),
  ]);
  if (!order) return null;
  const number = refund.credit_note_number ?? (await ensureCreditNoteNumber(refundId));
  if (!number) return null;

  const shipTo = partyOf(order.shipping_address, order.guest_name ?? 'Customer');
  const buyer = order.billing_address ? partyOf(order.billing_address, shipTo.name) : shipTo;
  return buildCreditNotePdf({
    seller: sellerOf(settings),
    buyer: { ...buyer, gstin: buyer.gstin || order.buyer_gst_number },
    number,
    date: refund.processed_at ?? refund.created_at,
    orderNumber: order.order_number,
    invoiceNumber: order.gst_invoice_number,
    invoiceDate: order.invoice_date,
    placeOfSupply: order.place_of_supply ?? shipTo.state ?? null,
    reason: refund.reason,
    amount: Number(refund.amount),
    orderTotal: Number(order.total),
    orderCgst: Number(order.cgst_amount),
    orderSgst: Number(order.sgst_amount),
    orderIgst: Number(order.igst_amount),
  });
}

/** Concatenate several PDFs into one (batch printing of invoices / packing slips). */
export async function mergePdfs(documents: Uint8Array[]): Promise<Uint8Array> {
  return mergePdfDocuments(documents);
}
