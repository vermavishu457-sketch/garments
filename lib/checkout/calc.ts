/**
 * Checkout price calculation — PURE (no I/O), unit-tested in tests/unit/checkout-pricing.test.ts.
 *
 * `lib/checkout/pricing.ts → priceCheckout()` loads the cart, settings, shipping rules and
 * coupon from the database and calls this. The live summary and order creation both go
 * through it, so what the customer sees is exactly what the order is created with.
 *
 *   D2C (retail cart): prices, shipping and COD fee are GST-inclusive.
 *   B2B (bulk cart):   tier prices, customization charges and freight are GST-exclusive;
 *                      an advance (settings.commerce.advance_percent) confirms the order.
 */
import { evaluateCoupon, type CouponContext, type CouponResult, type CouponRow } from '@/lib/pricing/coupons';
import { computeTotals, type Totals } from '@/lib/pricing/gst';
import { advanceAmount } from '@/lib/pricing/tiers';
import {
  quoteShipping,
  type PincodeRule,
  type ShippingQuote,
  type ShippingSettings,
  type ShippingZone,
} from '@/lib/shipping/rules';
import { round2 } from '@/lib/utils';

export type CheckoutPaymentMethod = 'razorpay' | 'bank_transfer' | 'cod';
export type CheckoutChannel = 'd2c' | 'b2b';

export type CalcLine = {
  id: string;
  qty: number;
  /** D2C: GST-inclusive retail price · B2B: GST-exclusive tier price */
  unitPrice: number;
  gstPercent: number;
  weightGrams: number;
  stockQty: number;
  madeToOrder: boolean;
};

export type CouponFailReason = Extract<CouponResult, { ok: false }>['reason'] | 'not_found';
export type CodBlockReason = NonNullable<ShippingQuote['cod']['reason']> | 'channel' | 'courier';

export type CheckoutCalcInput = {
  channel: CheckoutChannel;
  lines: CalcLine[];
  /** B2B customization charges (GST-exclusive), from lib/cart/customization */
  charges?: Array<{ label: string; amount: number; gstPercent: number }>;
  sellerState: string | null;
  /** shipping state = place of supply (null until the address is known) */
  buyerState: string | null;
  shipping: {
    settings: ShippingSettings;
    zones: ShippingZone[];
    pincodeRule?: PincodeRule;
    /** courier API answer for the PIN code, when a courier is connected */
    courier?: { serviceable: boolean; codAvailable: boolean } | null;
  };
  /** coupon row + this buyer's history; `row: null` = code not found */
  coupon?: {
    row: CouponRow | null;
    redemptionsByBuyer: number;
    previousOrders: number;
  } | null;
  paymentMethod: CheckoutPaymentMethod | null;
  /** B2B advance % (ignored for D2C, which is always paid in full) */
  advancePercent: number;
  now?: Date;
};

export type CheckoutCalc = {
  channel: CheckoutChannel;
  pricesIncludeGst: boolean;
  itemCount: number;
  weightGrams: number;
  coupon: { code: string; discount: number; freeShipping: boolean } | null;
  couponError: CouponFailReason | null;
  shipping: {
    serviceable: boolean;
    /** charge in the cart's price terms (D2C incl. GST, B2B excl. GST) */
    charge: number;
    isFree: boolean;
    freeAbove: number | null;
    zone: string | null;
    etaMinDays: number;
    etaMaxDays: number;
  };
  cod: { available: boolean; fee: number; reason: CodBlockReason | null };
  /** the method the totals were computed for (COD is dropped when it is not allowed) */
  paymentMethod: CheckoutPaymentMethod | null;
  totals: Totals;
  advancePercent: number;
  /** amount needed to confirm the order (B2B advance, otherwise the total) */
  advanceDue: number;
  /** amount to collect online right now (0 for COD) */
  payNow: number;
  /** ids of ready-stock retail lines that exceed the available stock */
  stockIssues: string[];
};

export function calculateCheckout(input: CheckoutCalcInput): CheckoutCalc {
  const { channel, lines } = input;
  const inclusive = channel === 'd2c';
  const itemsValue = round2(lines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0));
  const itemCount = lines.reduce((sum, l) => sum + l.qty, 0);
  const weightGrams = lines.reduce((sum, l) => sum + l.qty * Math.max(l.weightGrams, 0), 0);

  // 1. Coupon (validated against the items value before shipping, like every Indian store does).
  let coupon: CheckoutCalc['coupon'] = null;
  let couponError: CouponFailReason | null = null;
  if (input.coupon) {
    if (!input.coupon.row) couponError = 'not_found';
    else {
      const ctx: CouponContext = {
        itemsValue,
        channel,
        redemptionsByBuyer: input.coupon.redemptionsByBuyer,
        previousOrders: input.coupon.previousOrders,
        now: input.now,
      };
      const result = evaluateCoupon(input.coupon.row, ctx);
      if (result.ok)
        coupon = { code: result.code, discount: result.discount, freeShipping: result.freeShipping };
      else couponError = result.reason;
    }
  }
  const discount = coupon?.discount ?? 0;
  const orderValue = round2(itemsValue - discount);

  // 2. Shipping + COD eligibility from our rules, narrowed by the courier's answer.
  const quote = quoteShipping({
    settings: input.shipping.settings,
    zones: input.shipping.zones,
    state: input.buyerState,
    weightGrams,
    orderValue,
    pincodeRule: input.shipping.pincodeRule ?? null,
    couponFreeShipping: coupon?.freeShipping ?? false,
  });
  const courier = input.shipping.courier ?? null;
  const serviceable = quote.serviceable && (courier?.serviceable ?? true);

  let cod: CheckoutCalc['cod'] = {
    available: quote.cod.available,
    fee: quote.cod.available ? quote.cod.fee : 0,
    reason: quote.cod.reason ?? null,
  };
  if (channel === 'b2b') cod = { available: false, fee: 0, reason: 'channel' };
  else if (cod.available && courier && !courier.codAvailable)
    cod = { available: false, fee: 0, reason: 'courier' };
  if (!serviceable) cod = { available: false, fee: 0, reason: cod.reason ?? 'pincode' };

  const paymentMethod = input.paymentMethod === 'cod' && !cod.available ? null : input.paymentMethod;
  const codFee = paymentMethod === 'cod' ? cod.fee : 0;

  // 3. GST: the one engine. Place of supply = shipping state.
  const totals = computeTotals({
    lines: lines.map((l) => ({ key: l.id, qty: l.qty, unitPrice: l.unitPrice, gstPercent: l.gstPercent })),
    pricesIncludeGst: inclusive,
    discount,
    shipping: serviceable ? quote.charge : 0,
    codFee,
    charges: channel === 'b2b' ? (input.charges ?? []) : [],
    sellerState: input.sellerState,
    buyerState: input.buyerState,
  });

  // 4. What has to be paid, and when.
  const advancePercent = channel === 'b2b' ? Math.min(Math.max(input.advancePercent, 0), 100) : 100;
  const advanceDue = channel === 'b2b' ? advanceAmount(totals.total, advancePercent) : totals.total;
  const payNow = paymentMethod === 'cod' ? 0 : advanceDue;

  return {
    channel,
    pricesIncludeGst: inclusive,
    itemCount,
    weightGrams,
    coupon,
    couponError,
    shipping: {
      serviceable,
      charge: serviceable ? quote.charge : 0,
      isFree: serviceable && quote.isFree,
      freeAbove: quote.freeAbove,
      zone: quote.zone,
      etaMinDays: quote.etaMinDays,
      etaMaxDays: quote.etaMaxDays,
    },
    cod,
    paymentMethod,
    totals,
    advancePercent,
    advanceDue,
    payNow,
    stockIssues: lines
      .filter((l) => channel === 'd2c' && !l.madeToOrder && l.qty > l.stockQty)
      .map((l) => l.id),
  };
}
