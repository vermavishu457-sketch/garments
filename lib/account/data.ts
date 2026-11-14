import 'server-only';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import type { Enums, Tables } from '@/types/database';

/**
 * Reads for the customer account area. Everything runs AS THE SIGNED-IN USER
 * (cookie client → RLS). Every query still filters on the user's id: a staff
 * member's RLS lets them read all orders, but "My orders" must show only theirs.
 */

const ORDER_LIST_COLUMNS =
  'id, order_number, status, channel, total, amount_paid, balance_due, payment_method, created_at, proforma_number, gst_invoice_number, invoice_date';

export type OrderListRow = Pick<
  Tables<'orders'>,
  | 'id'
  | 'order_number'
  | 'status'
  | 'channel'
  | 'total'
  | 'amount_paid'
  | 'balance_due'
  | 'payment_method'
  | 'created_at'
  | 'proforma_number'
  | 'gst_invoice_number'
  | 'invoice_date'
>;

export const ORDERS_PAGE_SIZE = 10;

const OPEN_QUOTE_STATUSES: Enums<'quote_status'>[] = ['new', 'in_review', 'quoted', 'negotiating'];

export async function getAccountOverview(
  userId: string,
): Promise<{ recentOrders: OrderListRow[]; orderCount: number; openQuotes: number }> {
  const supabase = await createClient();
  const [orders, quotes] = await Promise.all([
    supabase
      .from('orders')
      .select(ORDER_LIST_COLUMNS, { count: 'exact' })
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(5),
    supabase
      .from('quotes')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .in('status', OPEN_QUOTE_STATUSES),
  ]);
  if (orders.error) console.error('[account] overview orders:', orders.error.message);
  return {
    recentOrders: orders.data ?? [],
    orderCount: orders.count ?? 0,
    openQuotes: quotes.count ?? 0,
  };
}

export async function listOrders(
  userId: string,
  page: number,
): Promise<{ rows: OrderListRow[]; total: number }> {
  const supabase = await createClient();
  const from = (page - 1) * ORDERS_PAGE_SIZE;
  const { data, count, error } = await supabase
    .from('orders')
    .select(ORDER_LIST_COLUMNS, { count: 'exact' })
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .range(from, from + ORDERS_PAGE_SIZE - 1);
  if (error) console.error('[account] list orders:', error.message);
  return { rows: data ?? [], total: count ?? 0 };
}

export type OrderDetail = {
  order: Tables<'orders'>;
  items: Tables<'order_items'>[];
  events: Pick<Tables<'order_events'>, 'id' | 'event_type' | 'to_status' | 'note' | 'created_at'>[];
  payments: Tables<'payments'>[];
  shipments: Tables<'shipments'>[];
  productionJob: Tables<'production_jobs'> | null;
  returns: Tables<'return_requests'>[];
  feedback: Tables<'order_feedback'> | null;
  /** best known delivery time (courier confirmation, else the "delivered" timeline event) */
  deliveredAt: string | null;
};

export async function getOrderDetail(userId: string, orderId: string): Promise<OrderDetail | null> {
  if (!z.string().uuid().safeParse(orderId).success) return null;
  const supabase = await createClient();
  const { data: order } = await supabase
    .from('orders')
    .select('*')
    .eq('id', orderId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!order) return null;

  const [items, events, payments, shipments, job, returns, feedback] = await Promise.all([
    supabase.from('order_items').select('*').eq('order_id', order.id).order('created_at'),
    supabase
      .from('order_events')
      .select('id, event_type, to_status, note, created_at')
      .eq('order_id', order.id)
      .eq('is_customer_visible', true)
      .order('created_at', { ascending: false }),
    // 'created' = a gateway attempt that was never completed; not a payment the customer made
    supabase
      .from('payments')
      .select('*')
      .eq('order_id', order.id)
      .neq('status', 'created')
      .order('created_at', { ascending: false }),
    supabase.from('shipments').select('*').eq('order_id', order.id).order('created_at', { ascending: false }),
    supabase.from('production_jobs').select('*').eq('order_id', order.id).maybeSingle(),
    supabase
      .from('return_requests')
      .select('*')
      .eq('order_id', order.id)
      .order('created_at', { ascending: false }),
    supabase.from('order_feedback').select('*').eq('order_id', order.id).maybeSingle(),
  ]);

  const shipmentRows = shipments.data ?? [];
  const eventRows = events.data ?? [];
  const deliveredAt =
    shipmentRows
      .map((s) => s.delivered_at)
      .filter((value): value is string => Boolean(value))
      .sort()
      .at(-1) ??
    eventRows.find((e) => e.to_status === 'delivered')?.created_at ??
    (order.status === 'delivered' ? order.updated_at : null);

  return {
    order,
    items: items.data ?? [],
    events: eventRows,
    payments: payments.data ?? [],
    shipments: shipmentRows.filter((s) => s.status !== 'cancelled'),
    productionJob: job.data ?? null,
    returns: returns.data ?? [],
    feedback: feedback.data ?? null,
    deliveredAt,
  };
}

/** Orders that have a proforma and / or a GST tax invoice. */
export async function listInvoiceOrders(userId: string): Promise<OrderListRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('orders')
    .select(ORDER_LIST_COLUMNS)
    .eq('user_id', userId)
    .or('proforma_number.not.is.null,gst_invoice_number.not.is.null')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) console.error('[account] list invoices:', error.message);
  return data ?? [];
}

export async function listAddresses(userId: string): Promise<Tables<'addresses'>[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('addresses')
    .select('*')
    .eq('user_id', userId)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) console.error('[account] list addresses:', error.message);
  return data ?? [];
}

/** True when the user can sign in with a password (so "change password" asks for the current one). */
export async function getLoginMethods(): Promise<{ hasPassword: boolean; providers: string[] }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const raw: unknown = user?.app_metadata?.providers;
  const providers = Array.isArray(raw) ? raw.filter((p): p is string => typeof p === 'string') : [];
  return { hasPassword: providers.includes('email'), providers };
}
