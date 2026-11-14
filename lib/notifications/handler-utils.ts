import 'server-only';

import type { EmailAddress, EmailItem, EmailTotals } from '@/emails/components';
import { generateInvoicePdf } from '@/lib/pdf/generate';
import { formatINR } from '@/lib/utils';
import type { Enums } from '@/types/database';
import type { Base, Db, Order } from './context';
import type { EmailAttachment } from './email';
import type { NotificationEvent, NotificationEventType } from './events';
import type { Lang } from './routing';

export type EventOf<T extends NotificationEventType> = Extract<NotificationEvent, { type: T }>;
export type Handler<T extends NotificationEventType> = (base: Base, event: EventOf<T>) => Promise<void>;

/** Short bilingual strings for WhatsApp variables and in-app notifications. */
export const say = (locale: Lang, en: string, hi: string): string => (locale === 'hi' ? hi : en);
export const money = (value: number | null | undefined): string =>
  formatINR(Number(value ?? 0), { paise: true });

export const PAYMENT_METHOD_LABELS: Record<Enums<'payment_method'>, { en: string; hi: string }> = {
  razorpay: { en: 'Online payment (Razorpay)', hi: 'ऑनलाइन भुगतान (Razorpay)' },
  upi: { en: 'UPI', hi: 'UPI' },
  bank_transfer: { en: 'Bank transfer (NEFT / RTGS / IMPS)', hi: 'बैंक ट्रांसफ़र (NEFT / RTGS / IMPS)' },
  cod: { en: 'Cash on delivery', hi: 'कैश ऑन डिलीवरी' },
  cheque: { en: 'Cheque', hi: 'चेक' },
  cash: { en: 'Cash', hi: 'नकद' },
  credit: { en: 'Credit terms', hi: 'क्रेडिट शर्तें' },
};

export function paymentMethodLabel(method: Enums<'payment_method'> | null, locale: Lang): string | null {
  return method ? PAYMENT_METHOD_LABELS[method][locale] : null;
}

export function orderTotals(order: Order): EmailTotals {
  return {
    subtotal: Number(order.subtotal),
    discount: Number(order.discount),
    shipping: Number(order.shipping_charge),
    codFee: Number(order.cod_fee),
    cgst: Number(order.cgst_amount),
    sgst: Number(order.sgst_amount),
    igst: Number(order.igst_amount),
    total: Number(order.total),
    paid: Number(order.amount_paid),
    balance: Number(order.amount_paid) > 0 ? Number(order.balance_due) : 0,
  };
}

/** jsonb address snapshot → the fields the e-mail address block prints (anything else is ignored). */
export function toEmailAddress(value: unknown): EmailAddress | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const text = (key: string): string | null =>
    typeof record[key] === 'string' ? (record[key] as string) : null;
  return {
    name: text('name'),
    business_name: text('business_name'),
    phone: text('phone'),
    line1: text('line1'),
    line2: text('line2'),
    city: text('city'),
    state: text('state'),
    pincode: text('pincode'),
    gst_number: text('gst_number'),
  };
}

export async function orderItems(db: Db, orderId: string): Promise<EmailItem[]> {
  const { data } = await db
    .from('order_items')
    .select('name, variant_label, qty, line_total')
    .eq('order_id', orderId)
    .order('created_at');
  return (data ?? []).map((item) => ({
    name: item.name,
    variant: item.variant_label,
    qty: item.qty,
    amount: Number(item.line_total),
  }));
}

const fileSafe = (value: string): string => value.replace(/[^A-Za-z0-9._-]+/g, '-');

/** Tax invoice / proforma PDF from the documents module; [] when it cannot be generated. */
export async function invoiceAttachment(
  order: Order,
  kind: 'tax' | 'proforma' | null,
): Promise<EmailAttachment[]> {
  if (!kind) return [];
  const bytes = await generateInvoicePdf(order.id, kind);
  if (!bytes || bytes.byteLength === 0) return [];
  const number = (kind === 'tax' ? order.gst_invoice_number : order.proforma_number) ?? order.order_number;
  return [{ filename: `${kind === 'tax' ? 'Invoice' : 'Proforma'}-${fileSafe(number)}.pdf`, content: bytes }];
}

/** Which invoice goes with a payment mail: the tax invoice once it is numbered, else a proforma for B2B. */
export function invoiceKindFor(order: Order): 'tax' | 'proforma' | null {
  if (order.gst_invoice_number) return 'tax';
  return order.channel === 'b2b' ? 'proforma' : null;
}

/** Staff may type a reply as rich text; mails and WhatsApp need plain text with the line breaks kept. */
export function plainText(value: string): string {
  if (!/<[a-z][^>]*>/i.test(value)) return value.trim();
  return value
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|div|li|h[1-6])\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export const excerpt = (value: string | null | undefined, max = 140): string | null => {
  const text = (value ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};
