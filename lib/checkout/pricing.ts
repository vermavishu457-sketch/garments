import 'server-only';

import type { SessionUser } from '@/lib/auth/session';
import { bulkCustomizationCharges } from '@/lib/cart/customization';
import { getCartView, lineNeedsQuote, type CartKind, type CartView } from '@/lib/cart/service';
import { getSiteSettings } from '@/lib/data/settings';
import type { SiteSettings } from '@/lib/data/settings-schema';
import { getShippingConfig } from '@/lib/shipping/config';
import { lookupPincode, type PincodeLookup } from '@/lib/shipping/pincode';
import { estimateDeliveryDates } from '@/lib/shipping/rules';
import { round2 } from '@/lib/utils';
import { PINCODE_REGEX } from '@/lib/validation/india';
import { isIndianState } from '@/lib/india/states';
import { calculateCheckout, type CheckoutCalc, type CheckoutPaymentMethod } from './calc';
import { loadCouponForBuyer } from './coupons';
import type { CheckoutSummary } from './types';

export type PriceCheckoutInput = {
  kind: CartKind;
  user: SessionUser | null;
  pincode?: string | null;
  /** state typed / selected by the customer; a reliable PIN lookup overrides it */
  state?: string | null;
  paymentMethod?: CheckoutPaymentMethod | null;
  /** guest contact: used for per-buyer coupon limits and first-order checks */
  contact?: { email?: string | null; phone?: string | null };
};

export type PricedCheckout = {
  cart: CartView;
  calc: CheckoutCalc;
  settings: SiteSettings;
  /** coupons.id of the applied coupon (for the redemption row) */
  couponId: string | null;
  charges: Array<{ label: string; amount: number; gstPercent: number }>;
  /** the place of supply actually used (PIN lookup wins over what was typed) */
  state: string | null;
  lookup: PincodeLookup | null;
  /** bulk lines without a visible price: the cart has to go through a quote instead */
  needsQuote: boolean;
  /** a bulk product's total quantity is below its minimum order quantity */
  belowMoq: boolean;
};

/**
 * THE price of a checkout. Everything is re-read on the server (cart lines and prices,
 * shipping rules, PIN rules, coupon + this buyer's history, settings); nothing from the
 * browser except the PIN code / state / payment method being priced. Used by the live
 * summary and by placeOrderAction, so the two can never disagree.
 */
export async function priceCheckout(input: PriceCheckoutInput): Promise<PricedCheckout> {
  const pincode = input.pincode && PINCODE_REGEX.test(input.pincode) ? input.pincode : null;
  const [cart, settings, shipping, lookup] = await Promise.all([
    getCartView(input.kind),
    getSiteSettings(),
    getShippingConfig(),
    pincode ? lookupPincode(pincode) : null,
  ]);
  const channel = input.kind === 'bulk' ? 'b2b' : 'd2c';

  // A state from the courier / India Post is authoritative: shipping zones and the
  // CGST+SGST vs IGST split must not depend on what the browser sends.
  const typedState = input.state && isIndianState(input.state) ? input.state : null;
  const reliable = lookup && (lookup.source === 'courier' || lookup.source === 'india-post');
  const state = (reliable ? lookup.state : null) ?? typedState ?? lookup?.state ?? null;

  const coupon =
    cart.couponCode && cart.lines.length > 0
      ? await loadCouponForBuyer(cart.couponCode, {
          userId: input.user?.id ?? null,
          email: input.contact?.email ?? input.user?.email ?? null,
          phone: input.contact?.phone ?? input.user?.profile.phone ?? null,
        })
      : null;

  const priced = cart.lines.filter((line) => !lineNeedsQuote(cart.kind, line));
  const charges = channel === 'b2b' ? bulkCustomizationCharges(priced, settings.customization) : [];

  const calc = calculateCheckout({
    channel,
    lines: priced.map((l) => ({
      id: l.id,
      qty: l.qty,
      unitPrice: l.unitPrice,
      gstPercent: l.gstPercent,
      weightGrams: l.weightGrams,
      stockQty: l.stockQty,
      madeToOrder: l.madeToOrder,
    })),
    charges,
    sellerState: settings.brand.state || null,
    buyerState: state,
    shipping: {
      settings: shipping.settings,
      zones: shipping.zones,
      pincodeRule: lookup?.rule ?? null,
      courier: lookup?.courier ?? null,
    },
    coupon,
    paymentMethod: input.paymentMethod ?? null,
    advancePercent: settings.commerce.advance_percent,
  });

  return {
    cart,
    calc,
    settings,
    couponId: calc.coupon && coupon?.row ? coupon.row.id : null,
    charges,
    state,
    lookup,
    needsQuote: priced.length !== cart.lines.length,
    belowMoq: channel === 'b2b' && hasProductBelowMoq(cart),
  };
}

/** MOQ applies to a product's total quantity across sizes and colours (same rule as the cart page). */
function hasProductBelowMoq(cart: CartView): boolean {
  const totals = new Map<string, { qty: number; moq: number }>();
  for (const line of cart.lines) {
    const entry = totals.get(line.productId) ?? { qty: 0, moq: line.moq };
    entry.qty += line.qty;
    totals.set(line.productId, entry);
  }
  return [...totals.values()].some((entry) => entry.qty < entry.moq);
}

/** Serializable summary for the client (customer-facing figures + the tax breakup). */
export function toCheckoutSummary(priced: PricedCheckout): CheckoutSummary {
  const { cart, calc, needsQuote, belowMoq } = priced;
  const { totals } = calc;
  const eta = estimateDeliveryDates(calc.shipping.etaMinDays, calc.shipping.etaMaxDays);
  const afterDiscount = round2(totals.display.items - totals.display.discount);
  const blockers: CheckoutSummary['blockers'] = [];
  if (cart.lines.length === 0) blockers.push('empty');
  if (needsQuote) blockers.push('quote');
  if (belowMoq) blockers.push('moq');
  if (calc.stockIssues.length) blockers.push('stock');
  if (priced.lookup && !calc.shipping.serviceable) blockers.push('unserviceable');

  return {
    kind: cart.kind,
    channel: calc.channel,
    pricesIncludeGst: calc.pricesIncludeGst,
    lines: cart.lines.map((l) => ({
      id: l.id,
      name: l.name,
      variantLabel: l.variantLabel,
      image: l.image,
      qty: l.qty,
      unitPrice: l.unitPrice,
      lineValue: round2(l.qty * l.unitPrice),
      madeToOrder: l.madeToOrder,
      outOfStock: calc.stockIssues.includes(l.id),
    })),
    itemCount: cart.itemCount,
    itemsValue: totals.display.items,
    charges: totals.display.charges,
    coupon: calc.coupon,
    couponError: cart.couponCode && !calc.coupon ? (calc.couponError ?? 'not_found') : null,
    couponCode: cart.couponCode,
    discount: totals.display.discount,
    shipping: {
      known: Boolean(priced.lookup),
      serviceable: calc.shipping.serviceable,
      charge: totals.display.shipping,
      isFree: calc.shipping.isFree,
      freeAbove: calc.shipping.freeAbove,
      amountToFree:
        calc.shipping.freeAbove !== null && !calc.shipping.isFree
          ? Math.max(0, round2(calc.shipping.freeAbove - afterDiscount))
          : 0,
      etaMin: eta.min.toISOString(),
      etaMax: eta.max.toISOString(),
    },
    cod: calc.cod,
    codFee: totals.display.codFee,
    tax: {
      taxable: round2(totals.subtotal - totals.discount + totals.shippingCharge + totals.codFee),
      cgst: totals.cgst,
      sgst: totals.sgst,
      igst: totals.igst,
      gst: totals.gstAmount,
      isInterState: totals.isInterState,
      placeOfSupply: priced.state,
    },
    total: totals.total,
    advancePercent: calc.advancePercent,
    advanceDue: calc.advanceDue,
    payNow: calc.payNow,
    paymentMethod: calc.paymentMethod,
    hasMadeToOrder: cart.lines.some((l) => l.madeToOrder),
    blockers,
  };
}
