import type { Locale } from '@/lib/i18n/routing';
import type { Tables } from '@/types/database';

/** CONTRACT (implemented by the account module; also used by /track, order confirmation and e-mails' web views). */

/** Line items with image, variant, qty, unit price and customization summary. */
export function OrderItems(_props: { items: Tables<'order_items'>[]; locale: Locale }) {
  return null;
}

/** Totals with tax breakup (CGST+SGST or IGST), paid and balance due. */
export function OrderTotals(_props: {
  order: Pick<
    Tables<'orders'>,
    | 'subtotal'
    | 'discount'
    | 'coupon_code'
    | 'shipping_charge'
    | 'cod_fee'
    | 'cgst_amount'
    | 'sgst_amount'
    | 'igst_amount'
    | 'gst_amount'
    | 'total'
    | 'amount_paid'
    | 'amount_refunded'
    | 'balance_due'
    | 'channel'
    | 'advance_due'
    | 'payment_method'
  >;
  locale: Locale;
}) {
  return null;
}

/** Courier / transporter, AWB or LR number, tracking link and tracking events. */
export function ShipmentCard(_props: { shipment: Tables<'shipments'>; locale: Locale }) {
  return null;
}

/** Production stage + progress bar for B2B / made-to-order orders. */
export function ProductionProgress(_props: { job: Tables<'production_jobs'>; locale: Locale }) {
  return null;
}
