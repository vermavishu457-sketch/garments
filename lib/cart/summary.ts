import 'server-only';

import type { SiteSettings } from '@/lib/data/settings-schema';
import { evaluateCoupon, type CouponResult } from '@/lib/pricing/coupons';
import { computeTotals } from '@/lib/pricing/gst';
import { createAdminClient } from '@/lib/supabase/admin';
import { bulkCustomizationCharges } from './customization';
import { lineNeedsQuote, type CartView } from './service';

export type CartCouponCheck = CouponResult | { ok: false; reason: 'not_found' };

/**
 * Check a coupon against a cart with what is known before checkout (items value,
 * channel, this buyer's history when signed in). Checkout validates again with
 * the final contact details before the order is created.
 */
export async function evaluateCartCoupon(
  code: string,
  view: CartView,
  userId: string | null,
): Promise<CartCouponCheck> {
  const supabase = createAdminClient();
  const { data: coupon } = await supabase
    .from('coupons')
    .select('*')
    .eq('code', code.trim().toUpperCase())
    .maybeSingle();
  if (!coupon) return { ok: false, reason: 'not_found' };

  let redemptionsByBuyer = 0;
  let previousOrders = 0;
  if (userId) {
    const [redemptions, orders] = await Promise.all([
      supabase
        .from('coupon_redemptions')
        .select('id', { count: 'exact', head: true })
        .eq('coupon_id', coupon.id)
        .eq('user_id', userId),
      supabase
        .from('orders')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .neq('status', 'cancelled'),
    ]);
    redemptionsByBuyer = redemptions.count ?? 0;
    previousOrders = orders.count ?? 0;
  }
  return evaluateCoupon(coupon, {
    itemsValue: view.itemsValue,
    channel: view.kind === 'bulk' ? 'b2b' : 'd2c',
    redemptionsByBuyer,
    previousOrders,
  });
}

export type CartSummary = {
  /** Σ qty × unit price, in the cart's price terms (retail incl. GST, bulk excl. GST) */
  itemsValue: number;
  coupon: { code: string; discount: number; freeShipping: boolean } | null;
  /** the saved coupon stopped being valid (cart changed, expired …) */
  couponProblem: Extract<CartCouponCheck, { ok: false }>['reason'] | null;
  discount: number;
  /** bulk: customization charges (excl. GST) from Site settings → Customization */
  customizationCharges: number;
  /** retail: GST contained in the total · bulk: GST added on top */
  gstAmount: number;
  /** payable before shipping */
  total: number;
  /** retail only, when a free-shipping threshold is configured */
  freeShipping: { threshold: number; remaining: number } | null;
  /** some bulk lines have no visible price → the cart must go through a quote */
  needsQuote: boolean;
};

/** Live order summary for the cart page. GST via computeTotals (place of supply unknown until checkout). */
export async function getCartSummary(
  view: CartView,
  settings: SiteSettings,
  userId: string | null,
): Promise<CartSummary> {
  const retail = view.kind === 'retail';
  let coupon: CartSummary['coupon'] = null;
  let couponProblem: CartSummary['couponProblem'] = null;
  if (view.couponCode && view.lines.length > 0) {
    const check = await evaluateCartCoupon(view.couponCode, view, userId);
    if (check.ok) coupon = { code: check.code, discount: check.discount, freeShipping: check.freeShipping };
    else couponProblem = check.reason;
  }

  const charges = retail
    ? []
    : bulkCustomizationCharges(
        view.lines.filter((l) => !lineNeedsQuote(view.kind, l)),
        settings.customization,
      );
  const totals = computeTotals({
    lines: view.lines.map((l) => ({
      key: l.id,
      qty: l.qty,
      unitPrice: l.unitPrice,
      gstPercent: l.gstPercent,
    })),
    pricesIncludeGst: retail,
    discount: coupon?.discount ?? 0,
    charges,
    sellerState: settings.brand.state || null,
    buyerState: null,
  });

  const threshold = settings.shipping.free_above;
  const afterDiscount = totals.display.items - totals.display.discount;
  return {
    itemsValue: totals.display.items,
    coupon,
    couponProblem,
    discount: totals.display.discount,
    customizationCharges: totals.display.charges,
    gstAmount: totals.gstAmount,
    total: totals.total,
    freeShipping:
      retail && threshold && threshold > 0
        ? { threshold, remaining: Math.max(0, threshold - afterDiscount) }
        : null,
    needsQuote: view.lines.some((l) => lineNeedsQuote(view.kind, l)),
  };
}
