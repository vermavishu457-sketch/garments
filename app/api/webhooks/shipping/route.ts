import { getShippingProvider } from '@/lib/shipping/provider';
import { applyTrackingUpdate } from '@/lib/shipping/service';
import { claimWebhookEvent, finishWebhookEvent } from '@/lib/payments/webhook-events';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';

/**
 * Courier tracking webhook (Shiprocket / Delhivery scan push).
 *   · authenticity: the provider adapter checks the shared token header (parseWebhook → null = reject)
 *   · idempotent on (provider, event id) through `webhook_events`
 *   · the shipment is found by AWB; applyTrackingUpdate moves the shipment and the order
 *
 * URL to register with the courier: https://<your-domain>/api/webhooks/shipping
 * (Shiprocket refuses URLs containing "shiprocket", "kartrocket", "sr" or "kr" — this one is fine.)
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function POST(request: Request): Promise<Response> {
  if (!isAdminClientConfigured()) return new Response('Not configured', { status: 503 });

  const provider = await getShippingProvider();
  const rawBody = await request.text();
  const parsed = await provider.parseWebhook(request.headers, rawBody).catch(() => null);
  if (!parsed) return new Response('Unauthorized', { status: 401 });

  let claim: Awaited<ReturnType<typeof claimWebhookEvent>>;
  try {
    claim = await claimWebhookEvent({
      provider: provider.name,
      eventId: parsed.eventId,
      eventType: parsed.status,
      payload: { awb: parsed.awb, status: parsed.status, event: parsed.event, reason: parsed.reason ?? null },
    });
  } catch (error) {
    console.error('[shipping webhook] could not claim event', error);
    return new Response('Temporary failure', { status: 500 });
  }
  if (claim === 'duplicate') return Response.json({ ok: true, duplicate: true });

  try {
    const { data: shipment } = await createAdminClient()
      .from('shipments')
      .select('id')
      .eq('awb', parsed.awb)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!shipment) {
      // An AWB we do not know (created in the courier panel): acknowledge, nothing to update.
      await finishWebhookEvent(provider.name, parsed.eventId, 'ignored', 'unknown AWB');
      return Response.json({ ok: true, ignored: 'unknown awb' });
    }
    const result = await applyTrackingUpdate(shipment.id, {
      status: parsed.status,
      event: parsed.event,
      reason: parsed.reason ?? null,
    });
    if (!result.ok) throw new Error(result.error);
    await finishWebhookEvent(provider.name, parsed.eventId, 'processed');
    return Response.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'handler failed';
    console.error('[shipping webhook] failed', error);
    await finishWebhookEvent(provider.name, parsed.eventId, 'failed', message);
    return new Response('Handler failed', { status: 500 });
  }
}
