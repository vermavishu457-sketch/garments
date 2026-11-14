/** Types shared by the checkout server actions and client components (no runtime code). */
import type { CheckoutChannel, CheckoutPaymentMethod, CodBlockReason, CouponFailReason } from './calc';

export type CheckoutSummary = {
  kind: 'retail' | 'bulk';
  channel: CheckoutChannel;
  pricesIncludeGst: boolean;
  lines: Array<{
    id: string;
    name: string;
    variantLabel: string;
    image: string | null;
    qty: number;
    unitPrice: number;
    lineValue: number;
    madeToOrder: boolean;
    outOfStock: boolean;
  }>;
  itemCount: number;
  /** Σ qty × price as shown (D2C incl. GST, B2B excl. GST) */
  itemsValue: number;
  /** B2B customization charges (excl. GST) */
  charges: number;
  coupon: { code: string; discount: number; freeShipping: boolean } | null;
  couponError: CouponFailReason | null;
  couponCode: string | null;
  discount: number;
  shipping: {
    /** false until a PIN code has been checked (the charge is then an estimate) */
    known: boolean;
    serviceable: boolean;
    charge: number;
    isFree: boolean;
    freeAbove: number | null;
    amountToFree: number;
    etaMin: string;
    etaMax: string;
  };
  cod: { available: boolean; fee: number; reason: CodBlockReason | null };
  codFee: number;
  tax: {
    /** taxable value of everything (goods − discount + shipping + COD fee) */
    taxable: number;
    cgst: number;
    sgst: number;
    igst: number;
    gst: number;
    isInterState: boolean;
    placeOfSupply: string | null;
  };
  total: number;
  advancePercent: number;
  advanceDue: number;
  payNow: number;
  paymentMethod: CheckoutPaymentMethod | null;
  hasMadeToOrder: boolean;
  blockers: Array<'empty' | 'quote' | 'moq' | 'stock' | 'unserviceable'>;
};

/** Everything the browser needs to open Razorpay Standard Checkout for one of our orders. */
export type RazorpayCheckoutData = {
  keyId: string;
  razorpayOrderId: string;
  /** paise */
  amount: number;
  currency: 'INR';
  name: string;
  description: string;
  prefill: { name: string; email: string; contact: string };
  notes: { order_id: string; order_number: string; kind: string };
  orderId: string;
  /** guest access token (null for signed-in owners) */
  token: string | null;
};

export type PlaceOrderResult = {
  orderId: string;
  orderNumber: string;
  /** what the browser does next: open Razorpay, go to the pay page, or go to the confirmation page */
  next: 'razorpay' | 'pay' | 'confirmation';
  payUrl: string;
  confirmationUrl: string;
  token: string | null;
  razorpay: RazorpayCheckoutData | null;
};

export type PaymentState = {
  /** paid = enough money received (order confirmed) · pending = still confirming · unpaid = nothing captured */
  status: 'paid' | 'pending' | 'unpaid';
  orderStatus: string;
  confirmationUrl: string;
};
