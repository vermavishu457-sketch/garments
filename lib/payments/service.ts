import 'server-only';

import { notify } from '@/lib/notifications';
import { addOrderEvent, amountRequiredToConfirm, transitionOrder, type Order } from '@/lib/orders/service';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, formatINR, ok, type ActionResult } from '@/lib/utils';
import type { Enums, Json, Tables } from '@/types/database';

export type Payment = Tables<'payments'>;

/**
 * Payment ledger service. `orders.amount_paid` / `balance_due` are derived from
 * the `payments` table by a database trigger, so every function here only
 * inserts/updates ledger rows and then lets `settleOrder` move the order forward.
 */

/** After any ledger change: confirm the order once enough money has been received. */
export async function settleOrder(orderId: string, actorId: string | null = null): Promise<Order | null> {
  const supabase = createAdminClient();
  const { data: order } = await supabase.from('orders').select('*').eq('id', orderId).maybeSingle();
  if (!order) return null;

  const awaiting = order.status === 'pending_payment' || order.status === 'payment_verification';
  if (
    awaiting &&
    Number(order.amount_paid) + 0.5 >= amountRequiredToConfirm(order) &&
    Number(order.amount_paid) > 0
  ) {
    const result = await transitionOrder(orderId, 'confirmed', {
      actorId,
      note:
        order.channel === 'b2b' && Number(order.balance_due) > 0
          ? 'Advance received. Order confirmed for production.'
          : 'Payment received. Order confirmed.',
      silent: true,
    });
    if (result.ok) {
      // B2B / made-to-order work is queued for the production board.
      if (order.channel === 'b2b') {
        await supabase
          .from('production_jobs')
          .upsert(
            { order_id: orderId, status: 'queued' },
            { onConflict: 'order_id', ignoreDuplicates: true },
          );
      }
      return result.data;
    }
  }
  return order;
}

/**
 * Record a gateway payment that Razorpay reports as CAPTURED. Idempotent on
 * `provider_payment_id`, so webhook retries and the browser callback racing the
 * webhook can never double count.
 */
export async function recordCapturedPayment(input: {
  orderId: string;
  amount: number;
  providerPaymentId: string;
  providerOrderId?: string | null;
  kind?: Enums<'payment_kind'>;
  raw?: Json;
}): Promise<ActionResult<{ payment: Payment; created: boolean }>> {
  const supabase = createAdminClient();
  const { data: existing } = await supabase
    .from('payments')
    .select('*')
    .eq('provider_payment_id', input.providerPaymentId)
    .maybeSingle();
  if (existing) {
    if (existing.status !== 'captured') {
      await supabase
        .from('payments')
        .update({ status: 'captured', paid_at: new Date().toISOString() })
        .eq('id', existing.id);
      await settleOrder(input.orderId);
    }
    return ok({ payment: existing, created: false });
  }

  const { data: payment, error } = await supabase
    .from('payments')
    .insert({
      order_id: input.orderId,
      method: 'razorpay',
      kind: input.kind ?? 'full',
      amount: input.amount,
      status: 'captured',
      provider_payment_id: input.providerPaymentId,
      provider_order_id: input.providerOrderId ?? null,
      paid_at: new Date().toISOString(),
      raw: input.raw ?? null,
    })
    .select('*')
    .single();
  if (error) {
    // unique violation → another request recorded it first
    if (error.code === '23505') {
      const { data: again } = await supabase
        .from('payments')
        .select('*')
        .eq('provider_payment_id', input.providerPaymentId)
        .maybeSingle();
      if (again) return ok({ payment: again, created: false });
    }
    console.error('[payments] failed to record payment', error);
    return fail('Could not record the payment.');
  }

  await addOrderEvent(input.orderId, {
    type: 'payment',
    note: `Payment of ${formatINR(input.amount, { paise: true })} received online.`,
  });
  await settleOrder(input.orderId);
  await notify({ type: 'payment.received', orderId: input.orderId, paymentId: payment.id });
  return ok({ payment, created: true });
}

/** Mark a gateway attempt as failed (shown on the order so the customer can retry). */
export async function recordFailedPayment(input: {
  orderId: string;
  amount: number;
  providerPaymentId: string;
  providerOrderId?: string | null;
  reason?: string | null;
  raw?: Json;
}): Promise<void> {
  const supabase = createAdminClient();
  const { data: existing } = await supabase
    .from('payments')
    .select('id, status')
    .eq('provider_payment_id', input.providerPaymentId)
    .maybeSingle();
  if (existing) return; // never downgrade a captured payment
  await supabase.from('payments').insert({
    order_id: input.orderId,
    method: 'razorpay',
    amount: input.amount,
    status: 'failed',
    provider_payment_id: input.providerPaymentId,
    provider_order_id: input.providerOrderId ?? null,
    notes: input.reason ?? null,
    raw: input.raw ?? null,
  });
  await addOrderEvent(input.orderId, {
    type: 'payment',
    note: `Online payment attempt failed${input.reason ? `: ${input.reason}` : ''}. You can retry from your order page.`,
  });
}

/** Buyer says "I have paid by bank transfer / UPI" and gives the UTR (+ optional screenshot). Needs staff verification. */
export async function submitBankTransfer(input: {
  orderId: string;
  amount: number;
  utr: string;
  method: 'bank_transfer' | 'upi';
  proofPath?: string | null;
  submittedBy?: string | null;
  kind?: Enums<'payment_kind'>;
}): Promise<ActionResult<Payment>> {
  const supabase = createAdminClient();
  const utr = input.utr.trim().toUpperCase();
  if (!/^[A-Z0-9]{8,30}$/.test(utr))
    return fail('Enter a valid UTR / reference number (8–30 letters and digits).');
  if (input.amount <= 0) return fail('Enter the amount you paid.');

  const { data: payment, error } = await supabase
    .from('payments')
    .insert({
      order_id: input.orderId,
      method: input.method,
      kind: input.kind ?? 'full',
      amount: input.amount,
      status: 'pending',
      utr_number: utr,
      proof_url: input.proofPath ?? null,
      submitted_by: input.submittedBy ?? null,
    })
    .select('*')
    .single();
  if (error) {
    if (error.code === '23505') return fail('This UTR / reference number has already been submitted.');
    console.error('[payments] bank transfer submit failed', error);
    return fail('Could not save your payment details. Please try again.');
  }

  await transitionOrder(input.orderId, 'payment_verification', {
    actorId: input.submittedBy ?? null,
    note: `Payment of ${formatINR(input.amount, { paise: true })} submitted (UTR ${utr}). We are verifying it.`,
    silent: true,
  });
  await notify({ type: 'payment.submitted', orderId: input.orderId, paymentId: payment.id });
  return ok(payment);
}

/** Staff verifies (or rejects) a bank-transfer / UPI payment proof. */
export async function verifyManualPayment(input: {
  paymentId: string;
  staffId: string;
  approve: boolean;
  reason?: string | null;
}): Promise<ActionResult<Payment>> {
  const supabase = createAdminClient();
  const { data: payment } = await supabase
    .from('payments')
    .select('*')
    .eq('id', input.paymentId)
    .maybeSingle();
  if (!payment || !payment.order_id) return fail('Payment not found.');
  if (payment.status !== 'pending') return fail('This payment has already been processed.');

  const { data: updated, error } = await supabase
    .from('payments')
    .update({
      status: input.approve ? 'captured' : 'rejected',
      verified_by: input.staffId,
      verified_at: new Date().toISOString(),
      paid_at: input.approve ? new Date().toISOString() : null,
      notes: input.reason ?? payment.notes,
    })
    .eq('id', payment.id)
    .eq('status', 'pending')
    .select('*')
    .maybeSingle();
  if (error || !updated) return fail('Could not update the payment.');

  if (input.approve) {
    await addOrderEvent(payment.order_id, {
      type: 'payment',
      actorId: input.staffId,
      note: `Payment of ${formatINR(Number(payment.amount), { paise: true })} verified.`,
    });
    await settleOrder(payment.order_id, input.staffId);
    await notify({ type: 'payment.received', orderId: payment.order_id, paymentId: payment.id });
  } else {
    await addOrderEvent(payment.order_id, {
      type: 'payment',
      actorId: input.staffId,
      note: `We could not verify the payment with UTR ${payment.utr_number ?? ''}${input.reason ? `: ${input.reason}` : ''}. Please check and submit again.`,
    });
    // back to "awaiting payment" when nothing else is waiting for verification
    const { count } = await supabase
      .from('payments')
      .select('id', { count: 'exact', head: true })
      .eq('order_id', payment.order_id)
      .eq('status', 'pending');
    if (!count)
      await transitionOrder(payment.order_id, 'pending_payment', {
        actorId: input.staffId,
        silent: true,
        customerVisible: false,
      });
    await notify({
      type: 'payment.rejected',
      orderId: payment.order_id,
      paymentId: payment.id,
      reason: input.reason ?? undefined,
    });
  }
  return ok(updated);
}

/** Staff records money received outside the gateway (cash, cheque, verified transfer, COD remittance). */
export async function recordManualPayment(input: {
  orderId: string;
  amount: number;
  method: Extract<Enums<'payment_method'>, 'bank_transfer' | 'upi' | 'cheque' | 'cash' | 'cod'>;
  reference?: string | null;
  notes?: string | null;
  staffId: string;
  kind?: Enums<'payment_kind'>;
}): Promise<ActionResult<Payment>> {
  if (input.amount <= 0) return fail('Amount must be greater than zero.');
  const supabase = createAdminClient();
  const now = new Date().toISOString();
  const { data: payment, error } = await supabase
    .from('payments')
    .insert({
      order_id: input.orderId,
      method: input.method,
      kind: input.kind ?? 'other',
      amount: input.amount,
      status: 'captured',
      utr_number: input.reference?.trim().toUpperCase() || null,
      notes: input.notes ?? null,
      verified_by: input.staffId,
      verified_at: now,
      paid_at: now,
    })
    .select('*')
    .single();
  if (error) {
    if (error.code === '23505') return fail('A payment with this reference number already exists.');
    return fail('Could not record the payment.');
  }
  await addOrderEvent(input.orderId, {
    type: 'payment',
    actorId: input.staffId,
    note: `Payment of ${formatINR(input.amount, { paise: true })} received (${input.method.replace('_', ' ')}).`,
  });
  await settleOrder(input.orderId, input.staffId);
  await notify({ type: 'payment.received', orderId: input.orderId, paymentId: payment.id });
  return ok(payment);
}

/** Upsert a refund row (admin action or Razorpay refund webhook). */
export async function recordRefund(input: {
  orderId: string;
  paymentId?: string | null;
  amount: number;
  status: Enums<'refund_status'>;
  providerRefundId?: string | null;
  reason?: string | null;
  staffId?: string | null;
}): Promise<ActionResult<Tables<'refunds'>>> {
  const supabase = createAdminClient();
  const processedAt = input.status === 'processed' ? new Date().toISOString() : null;
  if (input.providerRefundId) {
    const { data: existing } = await supabase
      .from('refunds')
      .select('*')
      .eq('provider_refund_id', input.providerRefundId)
      .maybeSingle();
    if (existing) {
      if (existing.status === input.status) return ok(existing);
      const { data: updated } = await supabase
        .from('refunds')
        .update({ status: input.status, processed_at: processedAt })
        .eq('id', existing.id)
        .select('*')
        .single();
      if (updated && input.status === 'processed')
        await notify({ type: 'refund.processed', orderId: input.orderId, refundId: updated.id });
      return updated ? ok(updated) : fail('Could not update the refund.');
    }
  }
  const { data: refund, error } = await supabase
    .from('refunds')
    .insert({
      order_id: input.orderId,
      payment_id: input.paymentId ?? null,
      amount: input.amount,
      status: input.status,
      provider_refund_id: input.providerRefundId ?? null,
      reason: input.reason ?? null,
      created_by: input.staffId ?? null,
      processed_at: processedAt,
    })
    .select('*')
    .single();
  if (error) return fail('Could not record the refund.');
  await addOrderEvent(input.orderId, {
    type: 'refund',
    actorId: input.staffId ?? null,
    note: `Refund of ${formatINR(input.amount, { paise: true })} ${input.status === 'processed' ? 'processed' : 'initiated'}.`,
  });
  if (input.status === 'processed')
    await notify({ type: 'refund.processed', orderId: input.orderId, refundId: refund.id });
  return ok(refund);
}
