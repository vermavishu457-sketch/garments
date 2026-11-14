import { notify } from '@/lib/notifications';
import { rejectIfNotCron } from '@/lib/security/cron';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';

/**
 * Abandoned-cart reminders (run hourly). A cart qualifies only when the shopper
 *   · ticked the reminder consent box at checkout and left an e-mail / phone,
 *   · last touched the cart 3–72 hours ago, has not ordered, and still has items,
 *   · has not been reminded before (one reminder per cart, ever).
 * The row is claimed (reminder_sent_at) BEFORE sending, so overlapping runs cannot send twice.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const HOUR = 60 * 60 * 1000;
const BATCH = 200;

export async function GET(request: Request): Promise<Response> {
  const denied = rejectIfNotCron(request);
  if (denied) return denied;
  if (!isAdminClientConfigured()) return Response.json({ ok: true, skipped: 'Supabase is not configured' });

  const supabase = createAdminClient();
  const now = Date.now();
  const { data: carts, error } = await supabase
    .from('carts')
    .select('id, contact_email, contact_phone, cart_items(id)')
    .eq('reminder_consent', true)
    .is('reminder_sent_at', null)
    .is('converted_order_id', null)
    .lte('updated_at', new Date(now - 3 * HOUR).toISOString())
    .gte('updated_at', new Date(now - 72 * HOUR).toISOString())
    .order('updated_at', { ascending: true })
    .limit(BATCH);
  if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });

  let sent = 0;
  for (const cart of carts ?? []) {
    if (!cart.contact_email && !cart.contact_phone) continue;
    if ((cart.cart_items ?? []).length === 0) continue;
    const { data: claimed } = await supabase
      .from('carts')
      .update({ reminder_sent_at: new Date().toISOString() })
      .eq('id', cart.id)
      .is('reminder_sent_at', null)
      .is('converted_order_id', null)
      .select('id')
      .maybeSingle();
    if (!claimed) continue;
    await notify({ type: 'cart.abandoned', cartId: cart.id });
    sent += 1;
  }
  return Response.json({ ok: true, candidates: carts?.length ?? 0, sent });
}
