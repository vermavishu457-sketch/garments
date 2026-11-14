'use server';

import { z } from 'zod';
import { parseInput, staffAction } from '@/lib/actions';
import { parseAddress, refundedOrPending, type NoteEntity } from '@/lib/admin/orders';
import { audit } from '@/lib/audit';
import type { Permission } from '@/lib/auth/permissions';
import { ensureInvoiceNumber } from '@/lib/documents/numbers';
import { addOrderEvent, amountRequiredToConfirm, transitionOrder } from '@/lib/orders/service';
import {
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  isPaidStatus,
  type OrderStatus,
} from '@/lib/orders/state-machine';
import { createRazorpayRefund, isRazorpayConfigured } from '@/lib/payments/razorpay';
import { recordManualPayment, recordRefund, verifyManualPayment } from '@/lib/payments/service';
import { correctShippingAddress } from '@/lib/shipping/service';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, formatDate, formatINR, ok, round2, type ActionResult } from '@/lib/utils';
import { phoneSchema, pincodeSchema, stateSchema } from '@/lib/validation/india';

/** Admin order mutations. Every action: permission check → Zod → service call → audit. */

const id = z.string().uuid();
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null));
const flag = z.boolean().optional().default(false);

async function loadOrder(orderId: string) {
  const { data } = await createAdminClient().from('orders').select('*').eq('id', orderId).maybeSingle();
  return data;
}

/* ---- status ------------------------------------------------------------------ */

const statusSchema = z.object({
  order_id: id,
  to: z.enum(ORDER_STATUSES as [OrderStatus, ...OrderStatus[]]),
  note: optionalText(1000),
  customer_visible: flag,
});

export async function updateOrderStatusAction(formData: FormData): Promise<ActionResult> {
  return staffAction('orders', async (user) => {
    const input = parseInput(statusSchema, formData);
    if (!input.ok) return input.error;
    const { order_id, to, note, customer_visible } = input.data;
    const order = await loadOrder(order_id);
    if (!order) return fail('Order not found.');

    if (to === 'cancelled' || to === 'on_hold')
      return fail('Use the "Cancel order" / "Put on hold" actions for this.');
    if (
      to === 'confirmed' &&
      (order.status === 'pending_payment' || order.status === 'payment_verification')
    ) {
      // An order is confirmed by money (verified payment), a COD phone confirmation or credit terms — never by hand.
      if (order.payment_method === 'cod' && !order.cod_confirmed_at)
        return fail('Confirm this COD order by phone first ("Confirm COD").');
      const required = amountRequiredToConfirm(order);
      if (Number(order.amount_paid) + 0.5 < required)
        return fail(
          `${formatINR(required)} must be received first. Record or verify the payment and the order confirms automatically.`,
        );
    }
    if (to === 'dispatched' && order.status === 'packed') {
      const { count } = await createAdminClient()
        .from('shipments')
        .select('id', { count: 'exact', head: true })
        .eq('order_id', order_id)
        .neq('status', 'cancelled');
      if (!count) return fail('Create the shipment in Dispatch first, then mark it dispatched there.');
    }
    if (to === 'refunded' && Number(order.amount_paid) > 0 && Number(order.amount_refunded) <= 0)
      return fail('Issue the refund first. The order moves to "Refunded" once the money has gone back.');

    const result = await transitionOrder(order_id, to, {
      actorId: user.id,
      note,
      customerVisible: customer_visible,
      // a staff-only timeline entry must not trigger a customer e-mail / WhatsApp
      silent: !customer_visible,
    });
    if (!result.ok) return result;
    await audit(user, 'order.status', {
      entityType: 'order',
      entityId: order_id,
      summary: `${order.order_number}: ${order.status} → ${to}`,
      diff: { from: order.status, to, note, customer_visible },
    });
    return ok(undefined, `Order moved to "${ORDER_STATUS_LABELS[to].en}".`);
  });
}

const holdSchema = z.object({ order_id: id, note: z.string().trim().min(3, 'Say why').max(1000) });

export async function holdOrderAction(formData: FormData): Promise<ActionResult> {
  return staffAction('orders', async (user) => {
    const input = parseInput(holdSchema, formData);
    if (!input.ok) return input.error;
    const order = await loadOrder(input.data.order_id);
    if (!order) return fail('Order not found.');
    const result = await transitionOrder(order.id, 'on_hold', {
      actorId: user.id,
      note: input.data.note,
      customerVisible: false,
      silent: true,
    });
    if (!result.ok) return result;
    await audit(user, 'order.hold', {
      entityType: 'order',
      entityId: order.id,
      summary: `${order.order_number} put on hold: ${input.data.note}`,
    });
    return ok(undefined, 'Order put on hold.');
  });
}

export async function releaseOrderAction(orderId: string): Promise<ActionResult> {
  return staffAction('orders', async (user) => {
    if (!id.safeParse(orderId).success) return fail('Order not found.');
    const order = await loadOrder(orderId);
    if (!order) return fail('Order not found.');
    if (order.status !== 'on_hold') return fail('This order is not on hold.');
    const back = order.status_before_hold ?? 'confirmed';
    const result = await transitionOrder(order.id, back, {
      actorId: user.id,
      note: 'Hold released.',
      customerVisible: false,
      silent: true,
    });
    if (!result.ok) return result;
    await audit(user, 'order.release', {
      entityType: 'order',
      entityId: order.id,
      summary: `${order.order_number} released from hold → ${back}`,
    });
    return ok(undefined, `Hold released. Order is back to "${ORDER_STATUS_LABELS[back].en}".`);
  });
}

const cancelSchema = z.object({
  order_id: id,
  reason: z.string().trim().min(3, 'Enter the reason').max(500),
});

export async function cancelOrderAction(formData: FormData): Promise<ActionResult> {
  return staffAction('orders', async (user) => {
    const input = parseInput(cancelSchema, formData);
    if (!input.ok) return input.error;
    const order = await loadOrder(input.data.order_id);
    if (!order) return fail('Order not found.');
    const result = await transitionOrder(order.id, 'cancelled', {
      actorId: user.id,
      reason: input.data.reason,
    });
    if (!result.ok) return result;
    await audit(user, 'order.cancel', {
      entityType: 'order',
      entityId: order.id,
      summary: `${order.order_number} cancelled: ${input.data.reason}`,
    });
    return ok(
      undefined,
      Number(order.amount_paid) > 0
        ? 'Order cancelled. Money was received on it — issue the refund below.'
        : 'Order cancelled.',
    );
  });
}

export async function confirmCodAction(orderId: string): Promise<ActionResult> {
  return staffAction('orders', async (user) => {
    if (!id.safeParse(orderId).success) return fail('Order not found.');
    const order = await loadOrder(orderId);
    if (!order) return fail('Order not found.');
    if (order.payment_method !== 'cod') return fail('This is not a cash-on-delivery order.');
    if (order.status !== 'pending_payment' && order.status !== 'payment_verification')
      return fail('This order has already been processed.');
    const supabase = createAdminClient();
    if (!order.cod_confirmed_at) {
      const { error } = await supabase
        .from('orders')
        .update({ cod_confirmed_at: new Date().toISOString() })
        .eq('id', order.id);
      if (error) return fail('Could not save the confirmation.');
    }
    const result = await transitionOrder(order.id, 'confirmed', {
      actorId: user.id,
      note: 'Cash-on-delivery order confirmed by phone.',
    });
    if (!result.ok) return result;
    await audit(user, 'order.cod_confirm', {
      entityType: 'order',
      entityId: order.id,
      summary: `${order.order_number} COD confirmed by phone`,
    });
    return ok(undefined, 'COD order confirmed.');
  });
}

/* ---- payments ---------------------------------------------------------------- */

const paymentSchema = z.object({
  order_id: id,
  amount: z.coerce.number().positive('Enter the amount').max(100_000_000),
  method: z.enum(['bank_transfer', 'upi', 'cheque', 'cash', 'cod']),
  kind: z.enum(['advance', 'balance', 'full', 'other']).default('other'),
  reference: optionalText(40),
  notes: optionalText(500),
});

export async function recordPaymentAction(formData: FormData): Promise<ActionResult> {
  return staffAction('orders', async (user) => {
    const input = parseInput(paymentSchema, formData);
    if (!input.ok) return input.error;
    const data = input.data;
    const order = await loadOrder(data.order_id);
    if (!order) return fail('Order not found.');
    if (order.status === 'cancelled' || order.status === 'refunded')
      return fail('This order is cancelled. Payments cannot be recorded on it.');
    if (data.amount > Number(order.balance_due) + 0.5)
      return fail(`The amount is more than the balance due (${formatINR(Number(order.balance_due))}).`, {
        amount: ['More than the balance due'],
      });
    if (
      (data.method === 'bank_transfer' || data.method === 'upi' || data.method === 'cheque') &&
      !data.reference
    )
      return fail('Enter the UTR / cheque number.', { reference: ['Required for this method'] });

    const result = await recordManualPayment({
      orderId: order.id,
      amount: round2(data.amount),
      method: data.method,
      reference: data.reference,
      notes: data.notes,
      staffId: user.id,
      kind: data.kind,
    });
    if (!result.ok) return result;
    await audit(user, 'payment.record', {
      entityType: 'order',
      entityId: order.id,
      summary: `${order.order_number}: ${formatINR(data.amount)} received by ${data.method}`,
      diff: {
        payment_id: result.data.id,
        amount: data.amount,
        method: data.method,
        reference: data.reference,
      },
    });
    return ok(undefined, `Payment of ${formatINR(data.amount)} recorded.`);
  });
}

const verifySchema = z.object({
  payment_id: id,
  decision: z.enum(['approve', 'reject']),
  reason: optionalText(300),
});

/** Verify / reject a bank-transfer or UPI proof submitted by the buyer (order payments). */
export async function verifyPaymentAction(formData: FormData): Promise<ActionResult> {
  return staffAction('orders', async (user) => {
    const input = parseInput(verifySchema, formData);
    if (!input.ok) return input.error;
    const { payment_id, decision, reason } = input.data;
    if (decision === 'reject' && !reason)
      return fail('Say why the payment could not be verified.', { reason: ['Required when rejecting'] });
    const result = await verifyManualPayment({
      paymentId: payment_id,
      staffId: user.id,
      approve: decision === 'approve',
      reason,
    });
    if (!result.ok) return result;
    await audit(user, decision === 'approve' ? 'payment.verify' : 'payment.reject', {
      entityType: 'order',
      entityId: result.data.order_id,
      summary: `${formatINR(Number(result.data.amount))} (UTR ${result.data.utr_number ?? '—'}) ${decision === 'approve' ? 'verified' : 'rejected'}`,
      diff: { payment_id, reason },
    });
    return ok(
      undefined,
      decision === 'approve' ? 'Payment verified.' : 'Payment rejected. The buyer was told.',
    );
  });
}

/* ---- refunds ----------------------------------------------------------------- */

const refundSchema = z.object({
  order_id: id,
  payment_id: id,
  amount: z.coerce.number().positive('Enter the amount').max(100_000_000),
  reason: z.string().trim().min(3, 'Enter the reason').max(300),
  // generated once per form render, so a double click / retry can never refund twice
  refund_key: z.string().uuid(),
});

export async function issueRefundAction(formData: FormData): Promise<ActionResult> {
  return staffAction('orders', async (user) => {
    const input = parseInput(refundSchema, formData);
    if (!input.ok) return input.error;
    const data = input.data;
    const amount = round2(data.amount);
    const supabase = createAdminClient();
    const order = await loadOrder(data.order_id);
    if (!order) return fail('Order not found.');

    const [{ data: payment }, { data: refunds }] = await Promise.all([
      supabase.from('payments').select('*').eq('id', data.payment_id).eq('order_id', order.id).maybeSingle(),
      supabase.from('refunds').select('amount, status, payment_id').eq('order_id', order.id),
    ]);
    if (!payment || payment.status !== 'captured')
      return fail('Choose a received payment to refund against.');

    const orderRefundable = round2(Number(order.amount_paid) - refundedOrPending(refunds ?? []));
    const paymentRefundable = round2(
      Number(payment.amount) - refundedOrPending((refunds ?? []).filter((r) => r.payment_id === payment.id)),
    );
    const cap = Math.min(orderRefundable, paymentRefundable);
    if (amount > cap + 0.001)
      return fail(
        `You can refund at most ${formatINR(Math.max(cap, 0), { paise: true })} against this payment.`,
        {
          amount: ['More than the refundable amount'],
        },
      );

    let status: 'pending' | 'processed' = 'processed';
    // Manual refunds reuse the unique reference column as an idempotency key too.
    let providerRefundId = `manual_${data.refund_key}`;
    const viaGateway = payment.method === 'razorpay' && Boolean(payment.provider_payment_id);
    if (viaGateway) {
      if (!isRazorpayConfigured())
        return fail('Razorpay keys are not configured, so this refund cannot be sent.');
      try {
        const refund = await createRazorpayRefund({
          paymentId: payment.provider_payment_id!,
          amountRupees: amount,
          notes: { order_id: order.id, order_number: order.order_number },
          idempotencyKey: `refund_${data.refund_key}`,
        });
        if (refund.status === 'failed') return fail('Razorpay could not process this refund.');
        providerRefundId = refund.id;
        // Razorpay settles asynchronously: the refund webhook flips it to "processed".
        status = refund.status === 'processed' ? 'processed' : 'pending';
      } catch (error) {
        console.error('[admin/orders] razorpay refund failed', error);
        return fail(error instanceof Error ? error.message : 'Razorpay could not process this refund.');
      }
    }

    const recorded = await recordRefund({
      orderId: order.id,
      paymentId: payment.id,
      amount,
      status,
      providerRefundId,
      reason: data.reason,
      staffId: user.id,
    });
    if (!recorded.ok) return recorded;

    // Fully refunded + already cancelled / returned → close the order as "Refunded".
    let closed = false;
    if (status === 'processed') {
      const fresh = await loadOrder(order.id);
      if (
        fresh &&
        (fresh.status === 'cancelled' || fresh.status === 'returned') &&
        Number(fresh.amount_refunded) + 0.5 >= Number(fresh.amount_paid)
      ) {
        const moved = await transitionOrder(order.id, 'refunded', { actorId: user.id, silent: true });
        closed = moved.ok;
      }
    }

    await audit(user, 'refund.issue', {
      entityType: 'order',
      entityId: order.id,
      summary: `${order.order_number}: refund ${formatINR(amount, { paise: true })} (${viaGateway ? 'Razorpay' : payment.method}) – ${data.reason}`,
      diff: {
        refund_id: recorded.data.id,
        payment_id: payment.id,
        amount,
        status,
        reference: providerRefundId,
      },
    });
    return ok(
      undefined,
      viaGateway && status === 'pending'
        ? 'Refund sent to Razorpay. It shows as processed once the bank confirms (usually 5–7 working days).'
        : `Refund recorded.${closed ? ' Order closed as refunded.' : ''}`,
    );
  });
}

/* ---- documents, dates, address ----------------------------------------------- */

export async function issueInvoiceAction(orderId: string): Promise<ActionResult<{ number: string }>> {
  return staffAction('orders', async (user) => {
    if (!id.safeParse(orderId).success) return fail('Order not found.');
    const order = await loadOrder(orderId);
    if (!order) return fail('Order not found.');
    if (order.gst_invoice_number) return ok({ number: order.gst_invoice_number }, 'Invoice already issued.');
    if (!isPaidStatus(order.status)) return fail('A tax invoice can be issued once the order is confirmed.');
    const number = await ensureInvoiceNumber(order.id);
    if (!number) return fail('Could not issue the invoice number.');
    await addOrderEvent(order.id, {
      type: 'invoice',
      actorId: user.id,
      note: `Tax invoice ${number} issued.`,
      customerVisible: false,
    });
    await audit(user, 'order.invoice', {
      entityType: 'order',
      entityId: order.id,
      summary: `${order.order_number}: tax invoice ${number} issued`,
    });
    return ok({ number }, `Tax invoice ${number} issued.`);
  });
}

const dispatchDateSchema = z.object({
  order_id: id,
  expected_dispatch_date: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date')
    .or(z.literal('')),
});

export async function setExpectedDispatchAction(formData: FormData): Promise<ActionResult> {
  return staffAction('orders', async (user) => {
    const input = parseInput(dispatchDateSchema, formData);
    if (!input.ok) return input.error;
    const order = await loadOrder(input.data.order_id);
    if (!order) return fail('Order not found.');
    const date = input.data.expected_dispatch_date || null;
    if (date === order.expected_dispatch_date) return ok(undefined, 'No change.');
    const { error } = await createAdminClient()
      .from('orders')
      .update({ expected_dispatch_date: date })
      .eq('id', order.id);
    if (error) return fail('Could not save the date.');
    if (date)
      await addOrderEvent(order.id, {
        type: 'note',
        actorId: user.id,
        note: `Expected dispatch date: ${formatDate(date)}.`,
      });
    await audit(user, 'order.expected_dispatch', {
      entityType: 'order',
      entityId: order.id,
      summary: `${order.order_number}: expected dispatch ${date ?? 'cleared'}`,
      diff: { from: order.expected_dispatch_date, to: date },
    });
    return ok(undefined, 'Expected dispatch date saved.');
  });
}

const addressSchema = z.object({
  order_id: id,
  name: z.string().trim().min(2, 'Enter the name').max(80),
  phone: phoneSchema,
  line1: z.string().trim().min(5, 'Enter house / street details').max(120),
  line2: optionalText(120),
  city: z.string().trim().min(2, 'Enter the city').max(60),
  state: stateSchema,
  pincode: pincodeSchema,
});

export async function correctAddressAction(formData: FormData): Promise<ActionResult> {
  // Dispatch staff fix addresses after a failed delivery, so either area may do this.
  const permission: Permission = formData.get('area') === 'dispatch' ? 'dispatch' : 'orders';
  return staffAction(permission, async (user) => {
    const input = parseInput(addressSchema, formData);
    if (!input.ok) return input.error;
    const { order_id, ...address } = input.data;
    const order = await loadOrder(order_id);
    if (!order) return fail('Order not found.');
    if (['delivered', 'cancelled', 'refunded'].includes(order.status))
      return fail('The address of a closed order cannot be changed.');
    const previous = parseAddress(order.shipping_address);
    // keep the fields the form does not edit (e-mail, business name, GSTIN on the snapshot)
    const next = { ...(previous ?? {}), ...address, country: previous?.country ?? 'IN' };
    const result = await correctShippingAddress(order.id, next, user.id);
    if (!result.ok) return result;
    await audit(user, 'order.address', {
      entityType: 'order',
      entityId: order.id,
      summary: `${order.order_number}: delivery address corrected`,
      diff: { from: previous ?? null, to: next },
    });
    return ok(undefined, 'Delivery address updated.');
  });
}

/* ---- internal notes (orders, quotes, samples, returns, production jobs) -------- */

const NOTE_AREA: Record<NoteEntity, Permission> = {
  order: 'orders',
  return: 'orders',
  quote: 'quotes',
  sample: 'quotes',
  production_job: 'production',
};

const noteSchema = z.object({
  entity_type: z.enum(['order', 'quote', 'sample', 'production_job', 'return']),
  entity_id: id,
  body: z.string().trim().min(1, 'Write a note').max(4000),
});

export async function addInternalNoteAction(formData: FormData): Promise<ActionResult> {
  const input = parseInput(noteSchema, formData);
  const area = input.ok ? NOTE_AREA[input.data.entity_type] : 'orders';
  return staffAction(area, async (user) => {
    if (!input.ok) return input.error;
    const { entity_type, entity_id, body } = input.data;
    const { error } = await createAdminClient()
      .from('internal_notes')
      .insert({ entity_type, entity_id, body, author_id: user.id });
    if (error) return fail('Could not save the note.');
    await audit(user, 'note.add', {
      entityType: entity_type,
      entityId: entity_id,
      summary: body.slice(0, 140),
    });
    return ok(undefined, 'Note added.');
  });
}
