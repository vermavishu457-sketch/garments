import 'server-only';

import { headers } from 'next/headers';
import type { SessionUser } from '@/lib/auth/session';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import type { Json } from '@/types/database';

/**
 * Write one row to `audit_log`. Call it from EVERY admin mutation:
 *   await audit(user, 'product.update', { entityType: 'product', entityId: id, summary: 'Updated price', diff })
 * Never throws: an audit failure must not undo the action that already happened.
 */
export async function audit(
  actor: Pick<SessionUser, 'id' | 'email'> | null,
  action: string,
  details: { entityType?: string; entityId?: string | null; summary?: string; diff?: Json } = {},
): Promise<void> {
  if (!isAdminClientConfigured()) return;
  try {
    let ip: string | null = null;
    let userAgent: string | null = null;
    try {
      const h = await headers();
      ip = h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? h.get('x-real-ip');
      userAgent = h.get('user-agent')?.slice(0, 300) ?? null;
    } catch {
      // not in a request scope (cron / script)
    }
    await createAdminClient()
      .from('audit_log')
      .insert({
        actor_id: actor?.id ?? null,
        actor_email: actor?.email ?? null,
        action,
        entity_type: details.entityType ?? null,
        entity_id: details.entityId ?? null,
        summary: details.summary ?? null,
        diff: details.diff ?? null,
        ip,
        user_agent: userAgent,
      });
  } catch (error) {
    console.error('[audit] failed to write audit log', error);
  }
}
