import 'server-only';

import { ensureInvoiceNumber } from '@/lib/documents/numbers';
import { notify } from '@/lib/notifications';
import { addOrderEvent, transitionOrder, type Order } from '@/lib/orders/service';
import { isPaidStatus } from '@/lib/orders/state-machine';
import { createAdminClient } from '@/lib/supabase/admin';
import { formatINR } from '@/lib/utils';
import type { Enums, Json } from '@/types/database';
import { fromPaise, type RazorpayPayment, type RazorpayRefund } from './razorpay';
import { recordCapturedPayment, recordFailedPayment, recordRefund } from './service';

/**
 * Turns verified Razorpay entities into ledger rows. Three callers, one code path:
 *   · the signature-verified webhook (source of truth),
 *   · the browser callback AFTER the payment was re-fetched from the Razorpay API,
 *   · the reconcile cron (payments fetched from the Razorpay API).
 * Amounts always come from the Razorpay entity, never from the browser. Everything
 * here is idempotent on the Razorpay payment / refund id.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ReconcileOutcome = {
  outcome: 'recorded' | 'duplicate' | 'ignored';
  orderId: string | null;
  detail?: string;
};

/** Only what we need for support – never card / bank details. */
function safeRaw(payment: RazorpayPayment): Json {
  return {
    id: payment.id,
    order_id: payment.order_id,
    amount: payment.amount,
    currency: payment.currency,
    status: payment.status,
    method: payment.method,
  };
}

/** Our order for a Razorpay payment: notes.order_id first, then the Razorpay order id. */
export async function resolveOrderForPayment(
  payment: Pick<RazorpayPayment, 'order_id' | 'notes'>,
  trustedOrderId?: string | null,
): Promise<Order | null> {
  const supabase = createAdminClient();
  for (const candidate of [trustedOrderId, payment.notes?.order_id]) {
    if (candidate && UUID_RE.test(candidate)) {
      const { data } = await supabase.from('orders').select('*').eq('id', candidate).maybeSingle();
      if (data) return data;
    }
  }
  if (!payment.order_id) return null;
  const { data: byRazorpayId } = await supabase
    .from('orders')
    .select('*')
    .eq('razorpay_order_id', payment.order_id)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (byRazorpayId) return byRazorpayId;
  // an earlier Razorpay order of the same order (retry created a newer one)
  const { data: earlier } = await supabase
    .from('payments')
    .select('order_id')
    .eq('provider_order_id', payment.order_id)
    .not('order_id', 'is', null)
    .limit(1)
    .maybeSingle();
  if (!earlier?.order_id) return null;
  const { data } = await supabase.from('orders').select('*').eq('id', earlier.order_id).maybeSingle();
  return data;
}

/** advance until the order is confirmed, balance afterwards; retail is always paid in full */
export function paymentKindFor(
  order: Pick<Order, 'channel' | 'status' | 'advance_due' | 'total'>,
): Extract<Enums<'payment_kind'>, 'full' | 'advance' | 'balance'> {
  if (order.channel !== 'b2b' || Number(order.advance_due) >= Number(order.total)) return 'full';
  return order.status === 'pending_payment' || order.status === 'payment_verification'
    ? 'advance'
    : 'balance';
}

async function recordSampleCapture(payment: RazorpayPayment, sampleId: string): Promise<ReconcileOutcome> {
  const supabase = createAdminClient();
  const { data: sample } = await supabase
    .from('samples')
    .select('id, status')
    .eq('id', sampleId)
    .maybeSingle();
  if (!sample) return { outcome: 'ignored', orderId: null, detail: `sample ${sampleId} not found` };
  const { error } = await supabase.from('payments').insert({
    sample_id: sample.id,
    method: 'razorpay',
    kind: 'sample',
    amount: fromPaise(payment.amount),
    status: 'captured',
    provider_payment_id: payment.id,
    provider_order_id: payment.order_id,
    paid_at: new Date().toISOString(),
    raw: safeRaw(payment),
  });
  if (error) {
    if (error.code === '23505') return { outcome: 'duplicate', orderId: null };
    throw new Error(`Could not record sample payment ${payment.id}: ${error.message}`);
  }
  await supabase.from('samples').update({ status: 'paid' }).eq('id', sample.id).eq('status', 'requested');
  await notify({ type: 'sample.status', sampleId: sample.id });
  return { outcome: 'recorded', orderId: null, detail: `sample ${sample.id}` };
}

/**
 * Record a payment Razorpay reports as CAPTURED. Throws only when the ledger write
 * itself fails (so the webhook answers 5xx and Razorpay retries).
 */
export async function recordRazorpayCapture(
  payment: RazorpayPayment,
  trustedOrderId?: string | null,
): Promise<ReconcileOutcome> {
  if (payment.status !== 'captured')
    return { outcome: 'ignored', orderId: null, detail: `status ${payment.status}` };
  if (payment.currency !== 'INR' || !(payment.amount > 0))
    return { outcome: 'ignored', orderId: null, detail: 'unexpected currency / amount' };

  const sampleId = payment.notes?.sample_id;
  if (payment.notes?.kind === 'sample' && sampleId && UUID_RE.test(sampleId))
    return recordSampleCapture(payment, sampleId);

  const order = await resolveOrderForPayment(payment, trustedOrderId);
  if (!order) {
    console.error(`[payments] captured payment ${payment.id} matches no order`, payment.order_id);
    return { outcome: 'ignored', orderId: null, detail: 'no matching order' };
  }

  const amount = fromPaise(payment.amount);
  const result = await recordCapturedPayment({
    orderId: order.id,
    amount,
    providerPaymentId: payment.id,
    providerOrderId: payment.order_id,
    kind: paymentKindFor(order),
    raw: safeRaw(payment),
  });
  if (!result.ok) throw new Error(`Could not record payment ${payment.id}: ${result.error}`);
  if (!result.data.created) return { outcome: 'duplicate', orderId: order.id };

  const supabase = createAdminClient();
  const { data: fresh } = await supabase.from('orders').select('*').eq('id', order.id).maybeSingle();
  if (!fresh) return { outcome: 'recorded', orderId: order.id };

  if (fresh.status === 'cancelled' || fresh.status === 'refunded') {
    // Money arrived after the order was released (late capture). Staff must refund or re-create it.
    await addOrderEvent(fresh.id, {
      type: 'payment',
      customerVisible: false,
      note: `ATTENTION: ${formatINR(amount, { paise: true })} was captured (${payment.id}) after this order was ${fresh.status}. Refund the payment or re-create the order.`,
    });
    return { outcome: 'recorded', orderId: order.id, detail: 'captured after cancellation' };
  }

  // A website order paid online becomes "real" for the customer with its first captured payment.
  if (fresh.payment_method === 'razorpay' && fresh.quote_id === null) {
    const { count } = await supabase
      .from('payments')
      .select('id', { count: 'exact', head: true })
      .eq('order_id', fresh.id)
      .eq('status', 'captured');
    if (count === 1) await notify({ type: 'order.placed', orderId: fresh.id });
  }
  // Retail: the tax invoice number is issued once the order is paid.
  if (fresh.channel === 'd2c' && isPaidStatus(fresh.status)) await ensureInvoiceNumber(fresh.id);
  return { outcome: 'recorded', orderId: order.id };
}

export async function recordRazorpayFailure(
  payment: RazorpayPayment,
  trustedOrderId?: string | null,
): Promise<ReconcileOutcome> {
  if (payment.notes?.kind === 'sample') return { outcome: 'ignored', orderId: null, detail: 'sample' };
  const order = await resolveOrderForPayment(payment, trustedOrderId);
  if (!order) return { outcome: 'ignored', orderId: null, detail: 'no matching order' };
  if (!(payment.amount > 0)) return { outcome: 'ignored', orderId: order.id, detail: 'no amount' };
  await recordFailedPayment({
    orderId: order.id,
    amount: fromPaise(payment.amount),
    providerPaymentId: payment.id,
    providerOrderId: payment.order_id,
    reason: payment.error_description ?? null,
    raw: safeRaw(payment),
  });
  return { outcome: 'recorded', orderId: order.id };
}

/** Refund created in the Razorpay dashboard or from our admin panel → refunds ledger (idempotent on the refund id). */
export async function recordRazorpayRefund(refund: RazorpayRefund): Promise<ReconcileOutcome> {
  const supabase = createAdminClient();
  const { data: payment } = await supabase
    .from('payments')
    .select('id, order_id')
    .eq('provider_payment_id', refund.payment_id)
    .maybeSingle();
  if (!payment?.order_id) return { outcome: 'ignored', orderId: null, detail: 'payment not in our ledger' };

  const result = await recordRefund({
    orderId: payment.order_id,
    paymentId: payment.id,
    amount: fromPaise(refund.amount),
    status: refund.status,
    providerRefundId: refund.id,
  });
  if (!result.ok) throw new Error(`Could not record refund ${refund.id}: ${result.error}`);

  if (refund.status === 'processed') {
    // A cancelled / returned order whose money has gone back completely is closed as "refunded".
    const { data: order } = await supabase
      .from('orders')
      .select('status, amount_paid, amount_refunded')
      .eq('id', payment.order_id)
      .maybeSingle();
    if (
      order &&
      (order.status === 'cancelled' || order.status === 'returned') &&
      Number(order.amount_paid) > 0 &&
      Number(order.amount_refunded) + 0.5 >= Number(order.amount_paid)
    ) {
      await transitionOrder(payment.order_id, 'refunded', { silent: true });
    }
  }
  return { outcome: 'recorded', orderId: payment.order_id };
}
