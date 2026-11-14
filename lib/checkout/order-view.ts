import 'server-only';

import type { TimelineEvent } from '@/components/orders/OrderTimeline';
import type { Order } from '@/lib/orders/service';
import { createAdminClient } from '@/lib/supabase/admin';
import type { Tables } from '@/types/database';

export type OrderView = {
  order: Order;
  items: Tables<'order_items'>[];
  /** customer-visible events only, oldest first */
  events: TimelineEvent[];
  shipments: Tables<'shipments'>[];
  job: Tables<'production_jobs'> | null;
  /** any line is made to order → the timeline shows the production steps */
  madeToOrder: boolean;
  /** latest bank-transfer / UPI payment still waiting for verification */
  pendingPayment: Pick<Tables<'payments'>, 'id' | 'amount' | 'utr_number' | 'created_at'> | null;
  /** the most recent online attempt failed and nothing was captured after it */
  lastAttemptFailed: boolean;
};

/**
 * Everything the confirmation, pay and public tracking pages show about one order.
 * Call only AFTER the viewer was authorised (owner, signed token, or order number + phone).
 */
export async function loadOrderView(order: Order): Promise<OrderView> {
  const supabase = createAdminClient();
  const [items, events, shipments, job, payments] = await Promise.all([
    supabase
      .from('order_items')
      .select('*')
      .eq('order_id', order.id)
      .order('created_at', { ascending: true }),
    supabase
      .from('order_events')
      .select('id, event_type, to_status, note, created_at')
      .eq('order_id', order.id)
      .eq('is_customer_visible', true)
      .order('created_at', { ascending: true }),
    supabase
      .from('shipments')
      .select('*')
      .eq('order_id', order.id)
      .neq('status', 'cancelled')
      .order('created_at', { ascending: true }),
    supabase.from('production_jobs').select('*').eq('order_id', order.id).maybeSingle(),
    supabase
      .from('payments')
      .select('id, amount, status, method, utr_number, created_at')
      .eq('order_id', order.id)
      .order('created_at', { ascending: false })
      .limit(10),
  ]);

  const productIds = [
    ...new Set((items.data ?? []).map((i) => i.product_id).filter((id): id is string => !!id)),
  ];
  const { data: products } = productIds.length
    ? await supabase.from('products').select('id, made_to_order').in('id', productIds)
    : { data: [] };

  const paymentRows = payments.data ?? [];
  const pending = paymentRows.find((p) => p.status === 'pending' && p.method !== 'razorpay') ?? null;
  const latestOnline = paymentRows.find((p) => p.method === 'razorpay') ?? null;

  return {
    order,
    items: items.data ?? [],
    events: events.data ?? [],
    shipments: shipments.data ?? [],
    job: job.data ?? null,
    madeToOrder: (products ?? []).some((p) => p.made_to_order),
    pendingPayment: pending
      ? {
          id: pending.id,
          amount: pending.amount,
          utr_number: pending.utr_number,
          created_at: pending.created_at,
        }
      : null,
    lastAttemptFailed: latestOnline?.status === 'failed',
  };
}
