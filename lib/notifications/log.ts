import 'server-only';

import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import type { Enums, Json } from '@/types/database';
import { redact } from './routing';

export type SendResult = {
  status: Extract<Enums<'message_status'>, 'sent' | 'failed' | 'skipped'>;
  providerId?: string | null;
  error?: string | null;
};

export type LogEntry = SendResult & {
  channel: Enums<'message_channel'>;
  /** template key, e.g. 'order_confirmation' */
  template: string;
  recipient: string;
  subject?: string | null;
  related?: { type: string; id: string } | null;
  payload?: Json;
};

/**
 * Every outbound message (sent, failed or skipped) gets one row in `message_log`
 * (Admin → Message log). The payload is always passed through `redact()` so one-time
 * codes and tokens are never stored. Logging must never break a send.
 */
export async function logMessage(entry: LogEntry): Promise<void> {
  if (!isAdminClientConfigured()) return;
  try {
    const { error } = await createAdminClient()
      .from('message_log')
      .insert({
        channel: entry.channel,
        template: entry.template,
        recipient: entry.recipient.slice(0, 320),
        subject: entry.subject ?? null,
        status: entry.status,
        provider_id: entry.providerId ?? null,
        error: entry.error ? entry.error.slice(0, 1000) : null,
        related_type: entry.related?.type ?? null,
        related_id: entry.related?.id ?? null,
        payload: redact(entry.payload),
      });
    if (error) console.error('[notify] could not write message_log', error.message);
  } catch (error) {
    console.error('[notify] could not write message_log', error);
  }
}
