import 'server-only';

import { notify } from '@/lib/notifications';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, type ActionResult } from '@/lib/utils';
import type { Json, Tables } from '@/types/database';
import { canTransition, type OrderStatus } from './state-machine';

export type Order = Tables<'orders'>;

export type CreateOrderInput = {
  user_id: string | null;
  guest_name?: string | null;
  guest_email?: string | null;
  guest_phone?: string | null;
  channel: 'd2c' | 'b2b';
  status?: OrderStatus;
  subtotal: number;
  discount: number;
  coupon_code?: string | null;
  shipping_charge: number;
  cod_fee: number;
  cgst_amount: number;
  sgst_amount: number;
  igst_amount: number;
  gst_amount: number;
  total: number;
  advance_percent?: number;
  advance_due?: number;
  payment_method?: Tables<'orders'>['payment_method'];
  payment_terms?: string | null;
  credit_due_date?: string | null;
  shipping_address: Json;
  billing_address?: Json | null;
  place_of_supply?: string | null;
  buyer_gst_number?: string | null;
  customer_notes?: string | null;
  expected_dispatch_date?: string | null;
  quote_id?: string | null;
  language?: 'en' | 'hi';
};

export type CreateOrderItem = {
  product_id: string | null;
  variant_id: string | null;
  sku: string | null;
  name: string;
  variant_label?: string | null;
  hsn_code?: string | null;
  image?: string | null;
  qty: number;
  /** taxable unit price (GST-exclusive) */
  unit_price: number;
  gst_percent: number;
  /** taxable line value after discount */
  line_total: number;
  customization?: Json;
};

/**
 * Create an order atomically (order + items + first timeline event + stock
 * reservation) via the `create_order` SQL function. Amounts must come from
 * lib/pricing (computeTotals) on the server — never from the client.
 */
export async function createOrder(
  input: CreateOrderInput,
  items: CreateOrderItem[],
): Promise<ActionResult<Order>> {
  if (items.length === 0) return fail('The order has no items.');
  const { data, error } = await createAdminClient().rpc('create_order', {
    p_order: input as unknown as Json,
    p_items: items as unknown as Json,
  });
  if (error) {
    if (error.message.includes('INSUFFICIENT_STOCK')) {
      const sku = error.message.split('INSUFFICIENT_STOCK:')[1]?.trim() ?? '';
      return fail(`Sorry, ${sku || 'an item'} just went out of stock. Please update your cart.`);
    }
    console.error('[orders] create_order failed', error);
    return fail('We could not create your order. Please try again.');
  }
  return ok(data);
}

export async function addOrderEvent(
  orderId: string,
  event: {
    type: string;
    note?: string | null;
    actorId?: string | null;
    customerVisible?: boolean;
    fromStatus?: OrderStatus | null;
    toStatus?: OrderStatus | null;
  },
): Promise<void> {
  const { error } = await createAdminClient()
    .from('order_events')
    .insert({
      order_id: orderId,
      actor_id: event.actorId ?? null,
      event_type: event.type,
      note: event.note ?? null,
      is_customer_visible: event.customerVisible ?? true,
      from_status: event.fromStatus ?? null,
      to_status: event.toStatus ?? null,
    });
  if (error) console.error('[orders] failed to add event', error);
}

/** Statuses in which a retail order still holds reserved stock that a cancellation must release. */
const RESTOCK_FROM: OrderStatus[] = [
  'pending_payment',
  'payment_verification',
  'confirmed',
  'packed',
  'on_hold',
];

/**
 * The ONLY way order status changes. Validates the transition against the state
 * machine, records the timeline event, releases reserved stock on cancellation
 * and notifies the customer.
 */
export async function transitionOrder(
  orderId: string,
  to: OrderStatus,
  options: {
    actorId?: string | null;
    note?: string | null;
    customerVisible?: boolean;
    silent?: boolean;
    reason?: string | null;
  } = {},
): Promise<ActionResult<Order>> {
  const supabase = createAdminClient();
  const { data: order, error } = await supabase.from('orders').select('*').eq('id', orderId).maybeSingle();
  if (error || !order) return fail('Order not found.');
  if (order.status === to) return ok(order);
  if (!canTransition(order.status, to)) {
    return fail(`An order that is "${order.status}" cannot be moved to "${to}".`);
  }

  const patch: Partial<Order> = { status: to };
  if (to === 'on_hold') patch.status_before_hold = order.status;
  if (order.status === 'on_hold') patch.status_before_hold = null;
  if (to === 'cancelled' && options.reason) patch.cancelled_reason = options.reason;

  // Optimistic concurrency: only update if the status has not changed underneath us.
  const { data: updated, error: updateError } = await supabase
    .from('orders')
    .update(patch)
    .eq('id', orderId)
    .eq('status', order.status)
    .select('*')
    .maybeSingle();
  if (updateError || !updated)
    return fail('The order was updated by someone else. Please refresh and try again.');

  if (to === 'cancelled' && RESTOCK_FROM.includes(order.status)) {
    const { error: restockError } = await supabase.rpc('restock_order', { p_order_id: orderId });
    if (restockError) console.error('[orders] restock failed', restockError);
  }

  // A cancelled order that was never paid gives its coupon use back (usage limits stay accurate).
  if (to === 'cancelled' && Number(order.amount_paid) <= 0 && order.coupon_code) {
    const { error: couponError } = await supabase.from('coupon_redemptions').delete().eq('order_id', orderId);
    if (couponError) console.error('[orders] coupon release failed', couponError);
  }

  await addOrderEvent(orderId, {
    type: 'status_change',
    fromStatus: order.status,
    toStatus: to,
    note: options.note ?? options.reason ?? null,
    actorId: options.actorId ?? null,
    customerVisible: options.customerVisible ?? true,
  });

  if (!options.silent) {
    await notify({
      type: 'order.status',
      orderId,
      status: to,
      note: options.note ?? options.reason ?? undefined,
    });
  }
  return ok(updated);
}

/** Amount that must be received before the order is confirmed / production starts. */
export function amountRequiredToConfirm(
  order: Pick<Order, 'channel' | 'total' | 'advance_due' | 'payment_method'>,
): number {
  if (order.payment_method === 'cod' || order.payment_method === 'credit') return 0;
  return order.channel === 'b2b' ? Number(order.advance_due) : Number(order.total);
}
