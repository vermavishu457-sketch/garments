import { z } from 'zod';
import { recordRazorpayCapture, recordRazorpayFailure, recordRazorpayRefund } from '@/lib/payments/reconcile';
import { verifyWebhookSignature, type RazorpayPayment, type RazorpayRefund } from '@/lib/payments/razorpay';
import { claimWebhookEvent, finishWebhookEvent } from '@/lib/payments/webhook-events';
import { sha256 } from '@/lib/security/tokens';
import { isAdminClientConfigured } from '@/lib/supabase/admin';
import type { Json } from '@/types/database';

/**
 * Razorpay webhook — THE source of truth for online payments.
 *
 *   1. The signature is checked against the RAW body (HMAC-SHA256, RAZORPAY_WEBHOOK_SECRET).
 *   2. Each event is claimed once in `webhook_events` (x-razorpay-event-id); duplicates → 200.
 *   3. Amounts and ids are taken only from the verified payload.
 *   4. Our order is resolved from notes.order_id (fallback: the Razorpay order id).
 *   5. A handler failure answers 500 so Razorpay retries (it does, for 24 h); handlers are idempotent.
 *
 * Events to enable in the Razorpay dashboard: payment.captured, payment.failed, order.paid,
 * refund.processed, refund.failed (refund.created is accepted too). See docs/PAYMENTS-TEST-CHECKLIST.md.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const notesSchema = z
  .union([z.record(z.unknown()), z.array(z.unknown())])
  .nullish()
  .transform((notes): Record<string, string> => {
    // Razorpay sends `[]` for empty notes
    if (!notes || Array.isArray(notes)) return {};
    return Object.fromEntries(
      Object.entries(notes).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
    );
  });

const paymentSchema = z.object({
  id: z.string().min(1),
  order_id: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
  amount: z.number().int().nonnegative(),
  currency: z.string(),
  status: z.enum(['created', 'authorized', 'captured', 'refunded', 'failed']),
  method: z
    .string()
    .nullish()
    .transform((v) => v ?? ''),
  error_description: z.string().nullish(),
  notes: notesSchema,
});

const refundSchema = z.object({
  id: z.string().min(1),
  payment_id: z.string().min(1),
  amount: z.number().int().positive(),
  status: z.enum(['pending', 'processed', 'failed']),
});

const entity = <S extends z.ZodTypeAny>(schema: S) => z.object({ entity: schema });
const eventSchema = z.object({
  event: z.string(),
  payload: z
    .object({
      payment: entity(paymentSchema).optional(),
      order: entity(z.object({ id: z.string(), notes: notesSchema })).optional(),
      refund: entity(refundSchema).optional(),
    })
    .passthrough(),
});

/** Keep only what support needs in webhook_events (no card / bank / contact details). */
function auditPayload(event: z.infer<typeof eventSchema>): Json {
  const { payment, order, refund } = event.payload;
  return {
    event: event.event,
    payment: payment
      ? {
          id: payment.entity.id,
          order_id: payment.entity.order_id,
          amount: payment.entity.amount,
          status: payment.entity.status,
          method: payment.entity.method,
          notes: payment.entity.notes,
        }
      : null,
    order: order ? { id: order.entity.id, notes: order.entity.notes } : null,
    refund: refund ? { ...refund.entity } : null,
  };
}

async function handle(event: z.infer<typeof eventSchema>): Promise<'processed' | 'ignored'> {
  const payment = event.payload.payment?.entity as RazorpayPayment | undefined;
  // order.paid carries the Razorpay order with the notes OUR server set when creating it.
  const trustedOrderId = event.payload.order?.entity.notes.order_id ?? null;

  switch (event.event) {
    case 'payment.captured':
    case 'order.paid': {
      if (!payment) return 'ignored';
      const result = await recordRazorpayCapture(payment, trustedOrderId);
      return result.outcome === 'ignored' ? 'ignored' : 'processed';
    }
    case 'payment.failed': {
      if (!payment) return 'ignored';
      const result = await recordRazorpayFailure(payment, trustedOrderId);
      return result.outcome === 'ignored' ? 'ignored' : 'processed';
    }
    case 'refund.created':
    case 'refund.processed':
    case 'refund.failed': {
      const refund = event.payload.refund?.entity as RazorpayRefund | undefined;
      if (!refund) return 'ignored';
      const result = await recordRazorpayRefund(refund);
      return result.outcome === 'ignored' ? 'ignored' : 'processed';
    }
    default:
      return 'ignored'; // e.g. payment.authorized: nothing is paid until it is captured
  }
}

export async function POST(request: Request): Promise<Response> {
  if (!isAdminClientConfigured()) return new Response('Not configured', { status: 503 });

  const rawBody = await request.text();
  if (!verifyWebhookSignature(rawBody, request.headers.get('x-razorpay-signature'))) {
    return new Response('Invalid signature', { status: 401 });
  }

  let parsed: z.infer<typeof eventSchema>;
  try {
    parsed = eventSchema.parse(JSON.parse(rawBody));
  } catch {
    // Authentic but not a shape we understand: acknowledge so Razorpay does not retry forever.
    return Response.json({ ok: true, ignored: 'unrecognised payload' });
  }

  const eventId = request.headers.get('x-razorpay-event-id')?.slice(0, 200) || sha256(rawBody);
  let claim: Awaited<ReturnType<typeof claimWebhookEvent>>;
  try {
    claim = await claimWebhookEvent({
      provider: 'razorpay',
      eventId,
      eventType: parsed.event,
      payload: auditPayload(parsed),
    });
  } catch (error) {
    console.error('[razorpay webhook] could not claim event', error);
    return new Response('Temporary failure', { status: 500 });
  }
  if (claim === 'duplicate') return Response.json({ ok: true, duplicate: true });

  try {
    const status = await handle(parsed);
    await finishWebhookEvent('razorpay', eventId, status);
    return Response.json({ ok: true, status });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'handler failed';
    console.error(`[razorpay webhook] ${parsed.event} failed`, error);
    await finishWebhookEvent('razorpay', eventId, 'failed', message);
    return new Response('Handler failed', { status: 500 });
  }
}
