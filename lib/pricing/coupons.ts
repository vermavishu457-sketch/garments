import { round2 } from '@/lib/utils';
import type { Tables } from '@/types/database';

export type CouponRow = Pick<
  Tables<'coupons'>,
  | 'code'
  | 'type'
  | 'value'
  | 'min_order_value'
  | 'max_discount'
  | 'usage_limit'
  | 'per_user_limit'
  | 'used_count'
  | 'first_order_only'
  | 'channel'
  | 'starts_at'
  | 'ends_at'
  | 'is_active'
>;

export type CouponContext = {
  /** items value in customer-facing terms (GST-inclusive for D2C) */
  itemsValue: number;
  channel: 'd2c' | 'b2b';
  /** how many times this buyer already used this coupon */
  redemptionsByBuyer: number;
  /** number of previous non-cancelled orders by this buyer */
  previousOrders: number;
  now?: Date;
};

export type CouponResult =
  | { ok: true; code: string; discount: number; freeShipping: boolean }
  | {
      ok: false;
      reason:
        | 'inactive'
        | 'not_started'
        | 'expired'
        | 'usage_limit'
        | 'per_user_limit'
        | 'min_order'
        | 'first_order_only'
        | 'channel';
    };

export function evaluateCoupon(coupon: CouponRow, ctx: CouponContext): CouponResult {
  const now = ctx.now ?? new Date();
  if (!coupon.is_active) return { ok: false, reason: 'inactive' };
  if (coupon.starts_at && new Date(coupon.starts_at) > now) return { ok: false, reason: 'not_started' };
  if (coupon.ends_at && new Date(coupon.ends_at) < now) return { ok: false, reason: 'expired' };
  if (coupon.channel && coupon.channel !== ctx.channel) return { ok: false, reason: 'channel' };
  if (coupon.usage_limit !== null && coupon.used_count >= coupon.usage_limit)
    return { ok: false, reason: 'usage_limit' };
  if (ctx.redemptionsByBuyer >= coupon.per_user_limit) return { ok: false, reason: 'per_user_limit' };
  if (coupon.first_order_only && ctx.previousOrders > 0) return { ok: false, reason: 'first_order_only' };
  if (ctx.itemsValue < Number(coupon.min_order_value)) return { ok: false, reason: 'min_order' };

  if (coupon.type === 'free_shipping')
    return { ok: true, code: coupon.code, discount: 0, freeShipping: true };

  let discount =
    coupon.type === 'percent' ? (ctx.itemsValue * Number(coupon.value)) / 100 : Number(coupon.value);
  if (coupon.max_discount !== null) discount = Math.min(discount, Number(coupon.max_discount));
  discount = Math.min(round2(discount), ctx.itemsValue);
  return { ok: true, code: coupon.code, discount, freeShipping: false };
}

export const COUPON_ERROR_KEYS: Record<Extract<CouponResult, { ok: false }>['reason'], string> = {
  inactive: 'This coupon is not active.',
  not_started: 'This coupon is not active yet.',
  expired: 'This coupon has expired.',
  usage_limit: 'This coupon has been fully used.',
  per_user_limit: 'You have already used this coupon.',
  min_order: 'Your order is below the minimum value for this coupon.',
  first_order_only: 'This coupon is only for your first order.',
  channel: 'This coupon cannot be used for this type of order.',
};
