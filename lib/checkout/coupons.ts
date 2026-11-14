import 'server-only';

import { createAdminClient } from '@/lib/supabase/admin';
import { normalizePhone } from '@/lib/utils';
import type { Tables } from '@/types/database';

export type Buyer = { userId: string | null; email: string | null; phone: string | null };

type OrderState = Pick<Tables<'orders'>, 'id' | 'status' | 'payment_method' | 'amount_paid'>;

/**
 * An order "counts" for first-order / per-buyer coupon rules unless it was cancelled
 * or is an online-payment attempt that was never paid (the customer may simply be retrying).
 */
function countsAsOrder(order: OrderState): boolean {
  if (order.status === 'cancelled') return false;
  return !(
    order.status === 'pending_payment' &&
    order.payment_method === 'razorpay' &&
    Number(order.amount_paid) === 0
  );
}

function identifiers(buyer: Buyer): { email: string | null; phone: string | null } {
  const email = buyer.email?.trim().toLowerCase() || null;
  const phone = normalizePhone(buyer.phone);
  return { email, phone: phone.length === 10 ? phone : null };
}

/** Coupon row + how often this buyer (account, phone or e-mail) used it + their earlier orders. */
export async function loadCouponForBuyer(
  code: string,
  buyer: Buyer,
): Promise<{ row: Tables<'coupons'> | null; redemptionsByBuyer: number; previousOrders: number }> {
  const supabase = createAdminClient();
  const normalized = code.trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,30}$/.test(normalized)) return { row: null, redemptionsByBuyer: 0, previousOrders: 0 };
  const { data: row } = await supabase.from('coupons').select('*').eq('code', normalized).maybeSingle();
  if (!row) return { row: null, redemptionsByBuyer: 0, previousOrders: 0 };

  const { email, phone } = identifiers(buyer);
  const contacts = [email, phone].filter((v): v is string => Boolean(v));
  const orderColumns = 'id, status, payment_method, amount_paid';

  const [byUser, byPhone, byEmail, redeemedByUser, redeemedByContact] = await Promise.all([
    buyer.userId ? supabase.from('orders').select(orderColumns).eq('user_id', buyer.userId) : null,
    phone ? supabase.from('orders').select(orderColumns).eq('guest_phone', phone) : null,
    email
      ? supabase
          .from('orders')
          .select(orderColumns)
          .ilike('guest_email', email.replace(/[%_\\]/g, '\\$&'))
      : null,
    buyer.userId
      ? supabase
          .from('coupon_redemptions')
          .select('order_id')
          .eq('coupon_id', row.id)
          .eq('user_id', buyer.userId)
      : null,
    contacts.length
      ? supabase.from('coupon_redemptions').select('order_id').eq('coupon_id', row.id).in('contact', contacts)
      : null,
  ]);

  const orders = new Map<string, OrderState>();
  for (const result of [byUser, byPhone, byEmail]) for (const o of result?.data ?? []) orders.set(o.id, o);

  const redeemedOrderIds = [
    ...new Set([...(redeemedByUser?.data ?? []), ...(redeemedByContact?.data ?? [])].map((r) => r.order_id)),
  ];
  const missing = redeemedOrderIds.filter((id) => !orders.has(id));
  if (missing.length) {
    const { data } = await supabase.from('orders').select(orderColumns).in('id', missing);
    for (const o of data ?? []) orders.set(o.id, o);
  }

  return {
    row,
    redemptionsByBuyer: redeemedOrderIds.filter((id) => {
      const order = orders.get(id);
      return order ? countsAsOrder(order) : true;
    }).length,
    previousOrders: [...orders.values()].filter(countsAsOrder).length,
  };
}

/** Record that an order used a coupon (the trigger bumps coupons.used_count). */
export async function redeemCoupon(input: {
  couponId: string;
  orderId: string;
  userId: string | null;
  contact: string | null;
  amount: number;
}): Promise<void> {
  const { error } = await createAdminClient().from('coupon_redemptions').insert({
    coupon_id: input.couponId,
    order_id: input.orderId,
    user_id: input.userId,
    contact: input.contact,
    amount: input.amount,
  });
  if (error && error.code !== '23505') console.error('[checkout] coupon redemption failed', error);
}

/** Give a coupon use back when its order is cancelled before anything was paid. */
export async function releaseCoupon(orderId: string): Promise<void> {
  const { error } = await createAdminClient().from('coupon_redemptions').delete().eq('order_id', orderId);
  if (error) console.error('[checkout] coupon release failed', error);
}
