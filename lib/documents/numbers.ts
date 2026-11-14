import 'server-only';

import { getSiteSettings } from '@/lib/data/settings';
import { createAdminClient } from '@/lib/supabase/admin';

/**
 * Document number series (gap-free per calendar year, generated in Postgres):
 *   Proforma  PI-2026-00001   · issued when a B2B order is created from a quote
 *   Invoice   INV-2026-00001  · issued once, when the order is confirmed/paid (D2C) or dispatched (B2B)
 *   Credit    CN-2026-00001   · issued with a refund
 * Each function is idempotent: an order keeps the number it was first given.
 */
export async function ensureProformaNumber(orderId: string): Promise<string | null> {
  const supabase = createAdminClient();
  const { data: order } = await supabase
    .from('orders')
    .select('proforma_number')
    .eq('id', orderId)
    .maybeSingle();
  if (!order) return null;
  if (order.proforma_number) return order.proforma_number;
  const { commerce } = await getSiteSettings();
  const { data: number } = await supabase.rpc('next_number', {
    p_series: 'proforma',
    p_prefix: commerce.proforma_prefix,
  });
  if (!number) return null;
  const { data: updated } = await supabase
    .from('orders')
    .update({ proforma_number: number })
    .eq('id', orderId)
    .is('proforma_number', null)
    .select('proforma_number')
    .maybeSingle();
  if (updated?.proforma_number) return updated.proforma_number;
  const { data: again } = await supabase
    .from('orders')
    .select('proforma_number')
    .eq('id', orderId)
    .maybeSingle();
  return again?.proforma_number ?? null;
}

export async function ensureInvoiceNumber(orderId: string): Promise<string | null> {
  const supabase = createAdminClient();
  const { data: order } = await supabase
    .from('orders')
    .select('gst_invoice_number')
    .eq('id', orderId)
    .maybeSingle();
  if (!order) return null;
  if (order.gst_invoice_number) return order.gst_invoice_number;
  const { commerce } = await getSiteSettings();
  const { data: number } = await supabase.rpc('next_number', {
    p_series: 'invoice',
    p_prefix: commerce.invoice_prefix,
  });
  if (!number) return null;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const { data: updated } = await supabase
    .from('orders')
    .update({ gst_invoice_number: number, invoice_date: today })
    .eq('id', orderId)
    .is('gst_invoice_number', null)
    .select('gst_invoice_number')
    .maybeSingle();
  if (updated?.gst_invoice_number) return updated.gst_invoice_number;
  const { data: again } = await supabase
    .from('orders')
    .select('gst_invoice_number')
    .eq('id', orderId)
    .maybeSingle();
  return again?.gst_invoice_number ?? null;
}

export async function ensureCreditNoteNumber(refundId: string): Promise<string | null> {
  const supabase = createAdminClient();
  const { data: refund } = await supabase
    .from('refunds')
    .select('credit_note_number')
    .eq('id', refundId)
    .maybeSingle();
  if (!refund) return null;
  if (refund.credit_note_number) return refund.credit_note_number;
  const { commerce } = await getSiteSettings();
  const { data: number } = await supabase.rpc('next_number', {
    p_series: 'credit_note',
    p_prefix: commerce.credit_note_prefix,
  });
  if (!number) return null;
  await supabase
    .from('refunds')
    .update({ credit_note_number: number })
    .eq('id', refundId)
    .is('credit_note_number', null);
  const { data: again } = await supabase
    .from('refunds')
    .select('credit_note_number')
    .eq('id', refundId)
    .maybeSingle();
  return again?.credit_note_number ?? null;
}
