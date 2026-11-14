import 'server-only';

import { publicEnv } from '@/lib/env';
import { getSiteSettings } from '@/lib/data/settings';
import { notify } from '@/lib/notifications';
import { amountRequiredToConfirm, type Order } from '@/lib/orders/service';
import {
  createRazorpayOrder,
  fetchRazorpayOrderPayments,
  isRazorpayConfigured,
  toPaise,
} from '@/lib/payments/razorpay';
import { paymentKindFor, recordRazorpayCapture } from '@/lib/payments/reconcile';
import { generateOtp, hashOtp, safeEqual } from '@/lib/security/tokens';
import { createAdminClient } from '@/lib/supabase/admin';
import { normalizePhone, round2 } from '@/lib/utils';
import { addressSnapshotSchema } from '@/lib/validation/india';
import { orderPaths } from './access';
import type { PaymentState, RazorpayCheckoutData } from './types';

const AWAITING: ReadonlyArray<Order['status']> = ['pending_payment', 'payment_verification'];
const CLOSED: ReadonlyArray<Order['status']> = ['cancelled', 'refunded', 'returned', 'on_hold'];

/**
 * What the customer should pay online right now:
 *   not yet confirmed → what is needed to confirm (B2B advance, otherwise the total) minus what was received
 *   confirmed onwards → the balance.
 * COD orders pay the courier; closed orders pay nothing.
 */
export function amountDueNow(order: Order): number {
  if (CLOSED.includes(order.status) || order.payment_method === 'cod') return 0;
  if (AWAITING.includes(order.status)) {
    const required = amountRequiredToConfirm(order);
    return Math.max(0, round2(required - Number(order.amount_paid)));
  }
  return Math.max(0, round2(Number(order.balance_due)));
}

/** paid = confirmed onwards · pending = a bank transfer is being verified · unpaid = nothing confirmed yet */
export function paymentStateOf(order: Pick<Order, 'status'>): PaymentState['status'] {
  if (order.status === 'payment_verification') return 'pending';
  if (order.status === 'pending_payment' || CLOSED.includes(order.status)) return 'unpaid';
  return 'paid';
}

/** True while an online payment made at checkout may still be on its way from the bank. */
export function isAwaitingRecentOnlinePayment(order: Order, windowMs = 30 * 60 * 1000): boolean {
  return (
    order.status === 'pending_payment' &&
    order.payment_method === 'razorpay' &&
    Boolean(order.razorpay_order_id) &&
    Date.now() - new Date(order.created_at).getTime() < windowMs
  );
}

/** A just-placed order that is real for the customer: the moment to count it as a purchase in analytics. */
export function isFreshPurchase(order: Order, windowMs = 24 * 60 * 60 * 1000): boolean {
  if (['cancelled', 'refunded', 'returned'].includes(order.status)) return false;
  if (order.status === 'pending_payment' && order.payment_method === 'razorpay') return false;
  return Date.now() - new Date(order.created_at).getTime() < windowMs;
}

/** Name / e-mail / phone to pre-fill Razorpay with (order snapshot, never the browser). */
export function orderContact(order: Order): { name: string; email: string; phone: string } {
  const address = addressSnapshotSchema.safeParse(order.shipping_address);
  const a = address.success ? address.data : null;
  return {
    name: a?.name ?? order.guest_name ?? '',
    email: a?.email ?? order.guest_email ?? '',
    phone: normalizePhone(a?.phone ?? order.guest_phone ?? ''),
  };
}

export type StartPayment =
  | { status: 'ready'; data: RazorpayCheckoutData }
  | { status: 'paid' | 'confirming' | 'nothing_due' | 'unavailable' };

/**
 * Create a Razorpay order for the amount due now and remember it on the order.
 * Before creating a new one we look at the previous Razorpay order: a captured
 * payment is recorded (no second charge), an authorised one means "still confirming".
 */
export async function startRazorpayPayment(order: Order): Promise<StartPayment> {
  if (!isRazorpayConfigured()) return { status: 'unavailable' };
  const supabase = createAdminClient();

  if (order.razorpay_order_id) {
    try {
      const { items } = await fetchRazorpayOrderPayments(order.razorpay_order_id);
      const captured = items.filter((p) => p.status === 'captured');
      for (const payment of captured) await recordRazorpayCapture(payment, order.id);
      if (captured.length === 0 && items.some((p) => p.status === 'authorized'))
        return { status: 'confirming' };
      if (captured.length > 0) {
        const { data: fresh } = await supabase.from('orders').select('*').eq('id', order.id).maybeSingle();
        if (fresh) order = fresh;
      }
    } catch (error) {
      console.error('[checkout] could not check the previous Razorpay order', error);
    }
  }

  const due = amountDueNow(order);
  if (due <= 0) return { status: paymentStateOf(order) === 'paid' ? 'paid' : 'nothing_due' };

  const kind = paymentKindFor(order);
  const notes = { order_id: order.id, order_number: order.order_number, kind };
  const razorpayOrder = await createRazorpayOrder({
    amountRupees: due,
    // receipt must be unique per attempt and ≤ 40 chars
    receipt: `${order.order_number}-${Date.now().toString(36)}`,
    notes,
  });
  await supabase.from('orders').update({ razorpay_order_id: razorpayOrder.id }).eq('id', order.id);

  const [settings, contact] = [await getSiteSettings(), orderContact(order)];
  return {
    status: 'ready',
    data: {
      keyId: publicEnv.NEXT_PUBLIC_RAZORPAY_KEY_ID!,
      razorpayOrderId: razorpayOrder.id,
      amount: toPaise(due),
      currency: 'INR',
      name: settings.brand.name,
      description: `${order.order_number}${kind === 'advance' ? ' · advance' : kind === 'balance' ? ' · balance' : ''}`,
      prefill: { name: contact.name, email: contact.email, contact: contact.phone },
      notes,
      orderId: order.id,
      token: orderPaths(order).token,
    },
  };
}

/* ---- COD confirmation by one-time code --------------------------------------- */

const OTP_PURPOSE = 'cod_confirm';
const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;

/** New 6-digit code (older ones are retired). Only the hash is stored; the code goes out via notify(). */
export async function sendCodOtp(orderId: string): Promise<void> {
  const supabase = createAdminClient();
  const now = new Date();
  await supabase
    .from('order_otps')
    .update({ consumed_at: now.toISOString() })
    .eq('order_id', orderId)
    .eq('purpose', OTP_PURPOSE)
    .is('consumed_at', null);
  const { code, hash } = generateOtp();
  const { error } = await supabase.from('order_otps').insert({
    order_id: orderId,
    purpose: OTP_PURPOSE,
    code_hash: hash,
    expires_at: new Date(now.getTime() + OTP_TTL_MS).toISOString(),
  });
  if (error) {
    console.error('[checkout] could not store the COD code', error);
    return;
  }
  await notify({ type: 'order.otp', orderId, code, purpose: OTP_PURPOSE });
}

export type OtpCheck = 'ok' | 'wrong' | 'expired' | 'locked';

export async function checkCodOtp(orderId: string, code: string): Promise<OtpCheck> {
  const supabase = createAdminClient();
  const { data: otp } = await supabase
    .from('order_otps')
    .select('*')
    .eq('order_id', orderId)
    .eq('purpose', OTP_PURPOSE)
    .is('consumed_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!otp || new Date(otp.expires_at).getTime() < Date.now()) return 'expired';
  if (otp.attempts >= OTP_MAX_ATTEMPTS) return 'locked';

  if (!safeEqual(hashOtp(code), otp.code_hash)) {
    await supabase
      .from('order_otps')
      .update({ attempts: otp.attempts + 1 })
      .eq('id', otp.id);
    return otp.attempts + 1 >= OTP_MAX_ATTEMPTS ? 'locked' : 'wrong';
  }
  // single use: only the request that flips consumed_at wins
  const { data: consumed } = await supabase
    .from('order_otps')
    .update({ consumed_at: new Date().toISOString() })
    .eq('id', otp.id)
    .is('consumed_at', null)
    .select('id')
    .maybeSingle();
  return consumed ? 'ok' : 'expired';
}
