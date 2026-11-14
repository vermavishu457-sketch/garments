import 'server-only';

import { createAdminClient } from '@/lib/supabase/admin';
import type { Json } from '@/types/database';

/**
 * Webhook idempotency on (provider, event_id) in `webhook_events`.
 *   claim()  → 'new'       first delivery: process it
 *              'retry'     an earlier delivery failed or crashed mid-way: process again (handlers are idempotent)
 *              'duplicate' already handled: answer 200 and do nothing
 */
const STALE_AFTER_MS = 2 * 60 * 1000;

export async function claimWebhookEvent(input: {
  provider: string;
  eventId: string;
  eventType: string | null;
  payload: Json;
}): Promise<'new' | 'retry' | 'duplicate'> {
  const supabase = createAdminClient();
  const { error } = await supabase.from('webhook_events').insert({
    provider: input.provider,
    event_id: input.eventId,
    event_type: input.eventType,
    payload: input.payload,
  });
  if (!error) return 'new';
  if (error.code !== '23505') throw new Error(`webhook_events insert failed: ${error.message}`);

  const { data: existing } = await supabase
    .from('webhook_events')
    .select('status, created_at')
    .eq('provider', input.provider)
    .eq('event_id', input.eventId)
    .maybeSingle();
  if (!existing) return 'retry';
  if (existing.status === 'failed') return 'retry';
  if (existing.status === 'received' && Date.now() - new Date(existing.created_at).getTime() > STALE_AFTER_MS)
    return 'retry';
  return 'duplicate';
}

export async function finishWebhookEvent(
  provider: string,
  eventId: string,
  status: 'processed' | 'ignored' | 'failed',
  error?: string | null,
): Promise<void> {
  const { error: updateError } = await createAdminClient()
    .from('webhook_events')
    .update({ status, error: error?.slice(0, 1000) ?? null, processed_at: new Date().toISOString() })
    .eq('provider', provider)
    .eq('event_id', eventId);
  if (updateError) console.error('[webhook] could not update webhook_events', updateError);
}
