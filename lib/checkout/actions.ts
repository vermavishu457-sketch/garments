'use server';

import { z } from 'zod';
import { formDataToObject, publicAction } from '@/lib/actions';
import { getSessionUser, isApprovedB2B, type SessionUser } from '@/lib/auth/session';
import { getCartView, markCartConverted } from '@/lib/cart/service';
import type { Locale } from '@/lib/i18n/routing';
import { notify } from '@/lib/notifications';
import { createOrder, transitionOrder, type CreateOrderItem, type Order } from '@/lib/orders/service';
import {
  fetchRazorpayOrderPayments,
  fetchRazorpayPayment,
  isRazorpayConfigured,
  verifyCheckoutSignature,
} from '@/lib/payments/razorpay';
import {
  paymentKindFor,
  recordRazorpayCapture,
  recordRazorpayFailure,
  resolveOrderForPayment,
} from '@/lib/payments/reconcile';
import { submitBankTransfer } from '@/lib/payments/service';
import { botFieldsFromFormData, checkBot } from '@/lib/security/bot';
import { LIMITS, rateLimit } from '@/lib/security/rate-limit';
import { storeFile, validateUpload } from '@/lib/storage/uploads';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, formatINR, normalizePhone, ok, round2, type ActionResult } from '@/lib/utils';
import type { Json } from '@/types/database';
import { getAccessibleOrder, orderPaths } from './access';
import { redeemCoupon } from './coupons';
import { actionI18n, translateFieldErrors, type Translator } from './i18n';
import { paymentMethodsFor } from './methods';
import { amountDueNow, checkCodOtp, paymentStateOf, sendCodOtp, startRazorpayPayment } from './orders';
import { priceCheckout, toCheckoutSummary } from './pricing';
import {
  bankTransferSchema,
  cartKindSchema,
  checkoutSchema,
  orderRefSchema,
  razorpayCallbackSchema,
  summaryRequestSchema,
  type SummaryRequest,
} from './schema';
import type { CheckoutSummary, PaymentState, PlaceOrderResult, RazorpayCheckoutData } from './types';

/* =============================================================================
   Checkout server actions. Rules that hold for every action here:
     · the visitor is resolved on the server (verified session or the httpOnly cart cookie);
     · prices / totals are recomputed by priceCheckout() — nothing from the browser is trusted;
     · an order is only ever marked paid from a Razorpay payment that the Razorpay API or
       the signed webhook reports as captured, or by staff verifying a bank transfer.
   ============================================================================= */

type Ctx = { t: Translator; locale: Locale; user: SessionUser | null };

async function checkoutAction<T>(
  localeHint: unknown,
  handler: (ctx: Ctx) => Promise<ActionResult<T>>,
): Promise<ActionResult<T>> {
  return publicAction(async () => {
    const [{ t, locale }, user] = await Promise.all([
      actionI18n('checkout', localeHint),
      getSessionUser().catch(() => null),
    ]);
    return handler({ t, locale, user });
  });
}

export type SummaryResponse = {
  summary: CheckoutSummary;
  /** city / state resolved from the PIN code (auto-fill) */
  address: { city: string | null; state: string | null } | null;
};

async function summarize(input: z.infer<typeof summaryRequestSchema>, user: SessionUser | null) {
  const priced = await priceCheckout({
    kind: input.kind,
    user,
    pincode: input.pincode ?? null,
    state: input.state ?? null,
    paymentMethod: input.paymentMethod ?? null,
    contact: { email: input.email ?? null, phone: input.phone ?? null },
  });
  const response: SummaryResponse = {
    summary: toCheckoutSummary(priced),
    address: priced.lookup ? { city: priced.lookup.city, state: priced.state } : null,
  };
  return { priced, response };
}

/** Live order summary (tax breakup, shipping, COD, coupon) for the address / payment method being edited. */
export async function getCheckoutSummaryAction(
  input: SummaryRequest,
): Promise<ActionResult<SummaryResponse>> {
  return checkoutAction(undefined, async ({ t, user }) => {
    if (!(await rateLimit('checkout-summary', { max: 90, windowSeconds: 60 })).ok)
      return fail(t('errors.rateLimited'));
    const parsed = summaryRequestSchema.safeParse(input);
    if (!parsed.success) return fail(t('errors.checkFields'));
    if (parsed.data.kind === 'bulk' && !isApprovedB2B(user)) return fail(t('errors.b2bOnly'));
    return ok((await summarize(parsed.data, user)).response);
  });
}

const couponCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9_-]{3,30}$/);

/** Apply a coupon with the full checkout context (guest contact → first-order / per-buyer rules). */
export async function applyCheckoutCouponAction(
  input: SummaryRequest & { code: string },
): Promise<ActionResult<SummaryResponse>> {
  return checkoutAction(undefined, async ({ t, user }) => {
    if (!(await rateLimit('coupon', LIMITS.coupon)).ok) return fail(t('errors.rateLimited'));
    const parsed = summaryRequestSchema.safeParse(input);
    const code = couponCodeSchema.safeParse(input?.code);
    if (!parsed.success) return fail(t('errors.checkFields'));
    if (!code.success) return fail(t('coupon.errors.not_found'));
    if (parsed.data.kind === 'bulk' && !isApprovedB2B(user)) return fail(t('errors.b2bOnly'));

    const cart = await getCartView(parsed.data.kind);
    if (!cart.id || cart.lines.length === 0) return fail(t('errors.emptyCart'));
    const supabase = createAdminClient();
    // Save, price with the one pricing function, and roll back if the coupon does not hold.
    await supabase.from('carts').update({ coupon_code: code.data }).eq('id', cart.id);
    const { priced, response } = await summarize(parsed.data, user);
    if (!priced.calc.coupon) {
      await supabase.from('carts').update({ coupon_code: cart.couponCode }).eq('id', cart.id);
      return fail(t(`coupon.errors.${priced.calc.couponError ?? 'not_found'}`));
    }
    return ok(response, t('coupon.applied', { code: priced.calc.coupon.code }));
  });
}

export async function removeCheckoutCouponAction(
  input: SummaryRequest,
): Promise<ActionResult<SummaryResponse>> {
  return checkoutAction(undefined, async ({ t, user }) => {
    const parsed = summaryRequestSchema.safeParse(input);
    if (!parsed.success) return fail(t('errors.checkFields'));
    if (parsed.data.kind === 'bulk' && !isApprovedB2B(user)) return fail(t('errors.b2bOnly'));
    const cart = await getCartView(parsed.data.kind);
    if (cart.id) await createAdminClient().from('carts').update({ coupon_code: null }).eq('id', cart.id);
    return ok((await summarize(parsed.data, user)).response, t('coupon.removed'));
  });
}

const contactSchema = z.object({
  kind: cartKindSchema,
  consent: z.boolean(),
  email: z.string().trim().toLowerCase().email().max(160).nullish().catch(null),
  phone: z.string().trim().max(20).nullish(),
});

/**
 * Abandoned-cart reminders need consent: the contact is stored on the cart only while
 * the box is ticked, and wiped when it is unticked.
 */
export async function saveCheckoutContactAction(input: {
  kind: 'retail' | 'bulk';
  consent: boolean;
  email?: string | null;
  phone?: string | null;
}): Promise<ActionResult> {
  return checkoutAction(undefined, async ({ t }) => {
    if (!(await rateLimit('checkout-contact', { max: 30, windowSeconds: 600 })).ok)
      return fail(t('errors.rateLimited'));
    const parsed = contactSchema.safeParse(input);
    if (!parsed.success) return fail(t('errors.checkFields'));
    const cart = await getCartView(parsed.data.kind);
    if (!cart.id) return ok(undefined);
    const phone = normalizePhone(parsed.data.phone);
    const consent = parsed.data.consent && Boolean(parsed.data.email || phone.length === 10);
    await createAdminClient()
      .from('carts')
      .update({
        reminder_consent: consent,
        contact_email: consent ? (parsed.data.email ?? null) : null,
        contact_phone: consent && phone.length === 10 ? phone : null,
      })
      .eq('id', cart.id);
    return ok(undefined);
  });
}

/* ---- place order -------------------------------------------------------------- */

function istDatePlusDays(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toLocaleDateString('en-CA', {
    timeZone: 'Asia/Kolkata',
  });
}

async function saveNewAddress(
  userId: string,
  address: {
    name: string;
    phone: string;
    line1: string;
    line2: string | null;
    city: string;
    state: string;
    pincode: string;
  },
): Promise<void> {
  const supabase = createAdminClient();
  const { data: existing } = await supabase.from('addresses').select('line1, pincode').eq('user_id', userId);
  const rows = existing ?? [];
  const duplicate = rows.some(
    (a) => a.pincode === address.pincode && a.line1.trim().toLowerCase() === address.line1.toLowerCase(),
  );
  if (duplicate || rows.length >= 10) return;
  const { error } = await supabase
    .from('addresses')
    .insert({ user_id: userId, label: 'Home', ...address, is_default: rows.length === 0 });
  if (error) console.error('[checkout] could not save the address', error);
}

/**
 * Create the order from the visitor's cart and start the chosen payment.
 * FormData: see checkoutSchema (+ the BotFields honeypot / timer).
 */
export async function placeOrderAction(formData: FormData): Promise<ActionResult<PlaceOrderResult>> {
  return checkoutAction(formData.get('locale'), async ({ t, locale, user }) => {
    if (!(await rateLimit('checkout', LIMITS.checkout)).ok) return fail(t('errors.rateLimited'));
    const bot = await checkBot(botFieldsFromFormData(formData));
    if (!bot.ok) return fail(t(bot.reason === 'captcha' ? 'errors.captcha' : 'errors.bot'));

    const parsed = checkoutSchema.safeParse(formDataToObject(formData));
    if (!parsed.success)
      return fail(t('errors.checkFields'), translateFieldErrors(parsed.error.flatten().fieldErrors, t));
    const input = parsed.data;
    if (input.kind === 'bulk' && !isApprovedB2B(user)) return fail(t('errors.b2bOnly'));

    const supabase = createAdminClient();
    let address = {
      name: input.name,
      phone: input.phone,
      line1: input.line1,
      line2: input.line2 ?? null,
      city: input.city,
      state: input.state,
      pincode: input.pincode,
    };
    if (input.address_id) {
      // A saved address is read from the database, not from the form.
      const { data: saved } = user
        ? await supabase
            .from('addresses')
            .select('*')
            .eq('id', input.address_id)
            .eq('user_id', user.id)
            .maybeSingle()
        : { data: null };
      if (!saved) return fail(t('errors.addressNotFound'));
      address = {
        name: saved.name,
        phone: saved.phone,
        line1: saved.line1,
        line2: saved.line2,
        city: saved.city,
        state: saved.state,
        pincode: saved.pincode,
      };
    }
    const email = input.email ?? user?.email ?? null;

    const priced = await priceCheckout({
      kind: input.kind,
      user,
      pincode: address.pincode,
      state: address.state,
      paymentMethod: input.payment_method,
      contact: { email, phone: address.phone },
    });
    const { cart, calc, settings } = priced;
    if (!cart.id || cart.lines.length === 0) return fail(t('errors.emptyCart'));
    if (priced.needsQuote) return fail(t('errors.needsQuote'));
    if (priced.belowMoq) return fail(t('errors.belowMoq'));
    if (calc.stockIssues.length) return fail(t('errors.stock'));
    if (!calc.shipping.serviceable)
      return fail(t('errors.unserviceable'), { pincode: [t('errors.unserviceable')] });
    if (
      !paymentMethodsFor(settings, calc.cod.available)[input.payment_method] ||
      calc.paymentMethod !== input.payment_method
    )
      return fail(t('errors.methodUnavailable'), { payment_method: [t('errors.methodUnavailable')] });
    if (!(calc.totals.total > 0)) return fail(t('errors.generic'));
    // The customer must have seen the amount they are about to be charged.
    if (Math.abs(calc.totals.total - input.expected_total) > 0.01)
      return fail(t('errors.totalChanged'), { expected_total: [t('errors.totalChanged')] });

    // Place of supply: the PIN lookup wins over the typed state (see priceCheckout).
    const state = priced.state ?? address.state;
    const channel = calc.channel;
    const gstNumber = input.gstin ?? (channel === 'b2b' ? (user?.profile.gst_number ?? null) : null);
    const businessName =
      input.business_name ?? (channel === 'b2b' ? (user?.profile.business_name ?? null) : null);
    const shippingAddress = {
      ...address,
      state,
      country: 'IN',
      email,
      business_name: businessName,
      gst_number: gstNumber,
    };
    const billingAddress = input.billing_same
      ? shippingAddress
      : {
          ...shippingAddress,
          name: input.billing_name ?? address.name,
          line1: input.billing_line1 ?? address.line1,
          line2: input.billing_line2 ?? null,
          city: input.billing_city ?? address.city,
          state: input.billing_state ?? state,
          pincode: input.billing_pincode ?? address.pincode,
        };

    const cartLines = new Map(cart.lines.map((line) => [line.id, line]));
    const items: CreateOrderItem[] = [];
    for (const line of calc.totals.lines) {
      const source = cartLines.get(line.key);
      if (!source) continue;
      items.push({
        product_id: source.productId,
        variant_id: source.variantId,
        sku: source.sku,
        name: source.name,
        variant_label: source.variantLabel,
        hsn_code: source.hsnCode,
        image: source.image,
        qty: source.qty,
        unit_price: line.unitTaxable,
        gst_percent: source.gstPercent,
        line_total: line.taxable,
        customization: source.customization,
      });
    }
    // B2B customization charges are invoiced as their own lines (they are part of the taxable subtotal).
    for (const charge of priced.charges) {
      if (charge.amount <= 0) continue;
      items.push({
        product_id: null,
        variant_id: null,
        sku: null,
        name: charge.label,
        qty: 1,
        unit_price: round2(charge.amount),
        gst_percent: charge.gstPercent,
        line_total: round2(charge.amount),
        customization: { kind: 'charge' },
      });
    }

    const { totals } = calc;
    const created = await createOrder(
      {
        user_id: user?.id ?? null,
        guest_name: user ? null : address.name,
        guest_email: user ? null : email,
        guest_phone: user ? null : address.phone,
        channel,
        status: 'pending_payment',
        subtotal: totals.subtotal,
        discount: totals.discount,
        coupon_code: calc.coupon?.code ?? null,
        shipping_charge: totals.shippingCharge,
        cod_fee: totals.codFee,
        cgst_amount: totals.cgst,
        sgst_amount: totals.sgst,
        igst_amount: totals.igst,
        gst_amount: totals.gstAmount,
        total: totals.total,
        advance_percent: calc.advancePercent,
        advance_due: calc.advanceDue,
        payment_method: input.payment_method,
        payment_terms:
          channel === 'b2b' && calc.advancePercent < 100 ? `${calc.advancePercent}% advance` : null,
        shipping_address: shippingAddress as Json,
        billing_address: billingAddress as Json,
        place_of_supply: state,
        buyer_gst_number: gstNumber,
        customer_notes: input.notes ?? null,
        expected_dispatch_date:
          channel === 'd2c' && !cart.lines.some((l) => l.madeToOrder)
            ? istDatePlusDays(settings.shipping.dispatch_days)
            : null,
        language: locale,
      },
      items,
    );
    if (!created.ok) return fail(created.error);
    const order = created.data;

    // One cart → one order. If a second submit (double tap, two tabs) converted the cart first,
    // this order is withdrawn again, which also puts its reserved stock back.
    await markCartConverted(cart.id, order.id);
    const { data: claimedCart } = await supabase
      .from('carts')
      .select('converted_order_id')
      .eq('id', cart.id)
      .maybeSingle();
    if (claimedCart && claimedCart.converted_order_id !== order.id) {
      await transitionOrder(order.id, 'cancelled', {
        reason: 'Duplicate submission of the same cart.',
        silent: true,
        customerVisible: false,
      });
      return fail(t('errors.duplicate'));
    }

    if (calc.coupon && priced.couponId) {
      await redeemCoupon({
        couponId: priced.couponId,
        orderId: order.id,
        userId: user?.id ?? null,
        contact: address.phone,
        amount: calc.coupon.discount,
      });
    }
    if (user && !input.address_id) await saveNewAddress(user.id, { ...address, state });

    const paths = orderPaths(order);
    const result: PlaceOrderResult = {
      orderId: order.id,
      orderNumber: order.order_number,
      next: 'confirmation',
      payUrl: paths.pay,
      confirmationUrl: paths.confirmation,
      token: paths.token,
      razorpay: null,
    };

    if (input.payment_method === 'cod') {
      await sendCodOtp(order.id);
      await notify({ type: 'order.placed', orderId: order.id });
      return ok(result, t('placed.cod'));
    }
    if (input.payment_method === 'bank_transfer') {
      await notify({ type: 'order.placed', orderId: order.id });
      return ok({ ...result, next: 'pay' }, t('placed.bank'));
    }

    // Razorpay: the order waits as pending_payment until a payment is captured.
    if (calc.payNow <= 0) return ok(result);
    try {
      const started = await startRazorpayPayment(order);
      if (started.status === 'ready') return ok({ ...result, next: 'razorpay', razorpay: started.data });
    } catch (error) {
      console.error('[checkout] could not create the Razorpay order', error);
    }
    // The order exists; the customer can retry the payment from the pay page.
    return ok({ ...result, next: 'pay' }, t('placed.payLater'));
  });
}

/* ---- Razorpay ----------------------------------------------------------------- */

async function loadOrder(
  input: unknown,
  user: SessionUser | null,
): Promise<{ order: Order; token: string | null } | null> {
  const parsed = orderRefSchema.safeParse(input);
  if (!parsed.success) return null;
  const order = await getAccessibleOrder({ id: parsed.data.orderId }, parsed.data.token, user);
  return order ? { order, token: parsed.data.token ?? null } : null;
}

/** Paths for the caller: whoever came in with a signed link keeps it (e.g. a signed-out owner from an e-mail). */
function pathsFor(order: Order, token: string | null | undefined) {
  return orderPaths(order, { withToken: Boolean(token) || order.user_id === null });
}

function stateOf(order: Order, token: string | null, status?: PaymentState['status']): PaymentState {
  return {
    status: status ?? paymentStateOf(order),
    orderStatus: order.status,
    confirmationUrl: pathsFor(order, token).confirmation,
  };
}

async function reload(orderId: string, fallback: Order): Promise<Order> {
  const { data } = await createAdminClient().from('orders').select('*').eq('id', orderId).maybeSingle();
  return data ?? fallback;
}

/** Pay page: (re)start an online payment for the amount due now (retry, B2B advance or balance). */
export async function startPaymentAction(input: {
  orderId: string;
  token?: string | null;
}): Promise<ActionResult<{ razorpay: RazorpayCheckoutData | null; state: PaymentState }>> {
  return checkoutAction(undefined, async ({ t, user }) => {
    if (!(await rateLimit('pay-start', { max: 20, windowSeconds: 600 })).ok)
      return fail(t('errors.rateLimited'));
    const found = await loadOrder(input, user);
    if (!found) return fail(t('errors.orderNotFound'));
    let started;
    try {
      started = await startRazorpayPayment(found.order);
    } catch (error) {
      console.error('[checkout] could not create the Razorpay order', error);
      return fail(t('pay.errors.start'));
    }
    const order = await reload(found.order.id, found.order);
    switch (started.status) {
      case 'ready':
        return ok({ razorpay: started.data, state: stateOf(order, found.token) });
      case 'paid':
        return ok({ razorpay: null, state: stateOf(order, found.token, 'paid') }, t('pay.alreadyPaid'));
      case 'confirming':
        return ok({ razorpay: null, state: stateOf(order, found.token, 'pending') }, t('pay.confirming'));
      case 'nothing_due':
        return fail(t('pay.errors.nothingDue'));
      default:
        return fail(t('pay.errors.unavailable'));
    }
  });
}

/**
 * Called from the Razorpay success handler. The browser's word is not enough:
 * we verify the checkout signature AND re-fetch the payment from the Razorpay API,
 * and only a payment that Razorpay reports as captured for this order is recorded.
 * The webhook does the same independently; both are idempotent.
 */
export async function confirmRazorpayPaymentAction(input: {
  orderId: string;
  token?: string | null;
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}): Promise<ActionResult<PaymentState>> {
  return checkoutAction(undefined, async ({ t, user }) => {
    if (!(await rateLimit('pay-confirm', { max: 30, windowSeconds: 600 })).ok)
      return fail(t('errors.rateLimited'));
    const parsed = razorpayCallbackSchema.safeParse(input);
    if (!parsed.success) return fail(t('pay.errors.signature'));
    const found = await loadOrder(parsed.data, user);
    if (!found) return fail(t('errors.orderNotFound'));
    const { order, token } = found;

    const signed = verifyCheckoutSignature({
      razorpayOrderId: parsed.data.razorpay_order_id,
      razorpayPaymentId: parsed.data.razorpay_payment_id,
      signature: parsed.data.razorpay_signature,
    });
    if (!signed) return fail(t('pay.errors.signature'));

    let payment;
    try {
      payment = await fetchRazorpayPayment(parsed.data.razorpay_payment_id);
    } catch (error) {
      // Razorpay unreachable: the webhook / reconcile job will finish the job.
      console.error('[checkout] could not fetch the payment', error);
      return ok(stateOf(order, token, 'pending'));
    }
    if (payment.order_id !== parsed.data.razorpay_order_id) return fail(t('pay.errors.signature'));
    // The Razorpay order must be one we created for THIS order.
    const owner =
      order.razorpay_order_id === payment.order_id
        ? order
        : await resolveOrderForPayment({ order_id: payment.order_id, notes: payment.notes });
    if (owner?.id !== order.id) return fail(t('pay.errors.signature'));

    if (payment.status === 'captured') {
      await recordRazorpayCapture(payment, order.id);
      return ok(stateOf(await reload(order.id, order), token));
    }
    if (payment.status === 'failed') {
      await recordRazorpayFailure(payment, order.id);
      return fail(t('pay.errors.failed'));
    }
    // authorized / created: capture is still in progress at the bank
    return ok(stateOf(order, token, 'pending'));
  });
}

/**
 * Polled while "confirming your payment" is shown. With `deep` it also asks Razorpay
 * for the payments of the order (covers a delayed or missing webhook).
 */
export async function getPaymentStatusAction(input: {
  orderId: string;
  token?: string | null;
  deep?: boolean;
}): Promise<ActionResult<PaymentState>> {
  return checkoutAction(undefined, async ({ t, user }) => {
    if (!(await rateLimit('pay-status', { max: 120, windowSeconds: 600 })).ok)
      return fail(t('errors.rateLimited'));
    const found = await loadOrder(input, user);
    if (!found) return fail(t('errors.orderNotFound'));
    let { order } = found;
    if (
      input.deep === true &&
      order.status === 'pending_payment' &&
      order.razorpay_order_id &&
      isRazorpayConfigured()
    ) {
      try {
        const { items } = await fetchRazorpayOrderPayments(order.razorpay_order_id);
        for (const payment of items) {
          if (payment.status === 'captured') await recordRazorpayCapture(payment, order.id);
        }
        order = await reload(order.id, order);
      } catch (error) {
        console.error('[checkout] payment status check failed', error);
      }
    }
    return ok(stateOf(order, found.token));
  });
}

/* ---- bank transfer / UPI to our account ----------------------------------------- */

/**
 * "I have paid": UTR + optional screenshot → payment row (pending) → order goes to
 * payment_verification until staff match it with the bank statement.
 * FormData: order_id, token?, method ('bank_transfer' | 'upi'), utr, amount, proof (File, optional)
 */
export async function submitBankTransferAction(
  formData: FormData,
): Promise<ActionResult<{ confirmationUrl: string }>> {
  return checkoutAction(formData.get('locale'), async ({ t, user }) => {
    if (!(await rateLimit('bank-transfer', LIMITS.checkout)).ok) return fail(t('errors.rateLimited'));
    const parsed = bankTransferSchema.safeParse(formDataToObject(formData));
    if (!parsed.success)
      return fail(t('errors.checkFields'), translateFieldErrors(parsed.error.flatten().fieldErrors, t));
    const input = parsed.data;
    const order = await getAccessibleOrder({ id: input.order_id }, input.token, user);
    if (!order) return fail(t('errors.orderNotFound'));

    if (amountDueNow(order) <= 0) return fail(t('pay.errors.nothingDue'));
    // Paying more than the due advance (e.g. the full amount up front) is fine; more than the order is not.
    if (input.amount > Number(order.balance_due) + 1)
      return fail(t('pay.errors.amountTooHigh'), {
        amount: [
          t('pay.errors.amountTooHigh', { max: formatINR(Number(order.balance_due), { paise: true }) }),
        ],
      });

    let proofPath: string | null = null;
    const proof = formData.get('proof');
    if (proof instanceof File && proof.size > 0) {
      const checked = await validateUpload(proof, 'payment-proofs');
      if (!checked.ok) return fail(t('pay.errors.proof'), { proof: [checked.error] });
      proofPath = (await storeFile('payment-proofs', `orders/${order.id}`, checked.file)).path;
    }

    const firstPayment =
      order.status === 'pending_payment' && Number(order.amount_paid) === 0 && order.quote_id === null;
    const submitted = await submitBankTransfer({
      orderId: order.id,
      amount: round2(input.amount),
      utr: input.utr,
      method: input.method,
      proofPath,
      submittedBy: user?.id ?? null,
      kind: paymentKindFor(order),
    });
    if (!submitted.ok) return fail(submitted.error, { utr: [submitted.error] });

    // An order started as "pay online" that is paid by transfer instead becomes real for the customer now.
    if (firstPayment && order.payment_method === 'razorpay') {
      await createAdminClient().from('orders').update({ payment_method: input.method }).eq('id', order.id);
      await notify({ type: 'order.placed', orderId: order.id });
    }
    return ok({ confirmationUrl: pathsFor(order, input.token).confirmation }, t('pay.submitted'));
  });
}

/* ---- COD confirmation ----------------------------------------------------------- */

function awaitingCodConfirmation(order: Order): boolean {
  return order.payment_method === 'cod' && order.status === 'pending_payment' && !order.cod_confirmed_at;
}

export async function resendCodOtpAction(input: {
  orderId: string;
  token?: string | null;
}): Promise<ActionResult> {
  return checkoutAction(undefined, async ({ t, user }) => {
    const found = await loadOrder(input, user);
    if (!found) return fail(t('errors.orderNotFound'));
    if (!awaitingCodConfirmation(found.order)) return fail(t('cod.errors.notNeeded'));
    // per order, not per IP: a code can only be requested a few times in 10 minutes
    if (!(await rateLimit('cod-otp-send', { ...LIMITS.otp, identifier: found.order.id })).ok)
      return fail(t('cod.errors.tooManyCodes'));
    await sendCodOtp(found.order.id);
    return ok(undefined, t('cod.resent'));
  });
}

export async function verifyCodOtpAction(input: {
  orderId: string;
  token?: string | null;
  code: string;
}): Promise<ActionResult<{ confirmationUrl: string }>> {
  return checkoutAction(undefined, async ({ t, user }) => {
    if (!(await rateLimit('cod-otp-verify', { max: 20, windowSeconds: 600 })).ok)
      return fail(t('errors.rateLimited'));
    const found = await loadOrder(input, user);
    if (!found) return fail(t('errors.orderNotFound'));
    const { order } = found;
    const confirmationUrl = pathsFor(order, found.token).confirmation;
    if (!awaitingCodConfirmation(order)) return ok({ confirmationUrl });

    const code = String(input.code ?? '').trim();
    if (!/^\d{6}$/.test(code)) return fail(t('cod.errors.wrong'));
    const check = await checkCodOtp(order.id, code);
    if (check !== 'ok') return fail(t(`cod.errors.${check}`));

    await createAdminClient()
      .from('orders')
      .update({ cod_confirmed_at: new Date().toISOString() })
      .eq('id', order.id);
    const confirmed = await transitionOrder(order.id, 'confirmed', {
      actorId: user?.id ?? null,
      note: 'Cash on delivery order confirmed with a one-time code.',
    });
    if (!confirmed.ok) return fail(t('errors.generic'));
    return ok({ confirmationUrl }, t('cod.confirmed'));
  });
}
