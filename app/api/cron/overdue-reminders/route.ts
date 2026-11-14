import { NextResponse } from 'next/server';
import { istDay } from '@/lib/admin/dashboard';
import { notify } from '@/lib/notifications';
import { rejectIfNotCron } from '@/lib/security/cron';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import { formatDate, formatINR } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const EVENT_TYPE = 'overdue_reminder';
const REMIND_EVERY_DAYS = 7;
/** per run; the oldest debts go first and the rest are picked up by the next run */
const BATCH = 200;

/**
 * GET /api/cron/overdue-reminders (Vercel Cron, `Authorization: Bearer CRON_SECRET`).
 * B2B orders sold on credit whose due date has passed and that still have a
 * balance get a `payment.overdue` notification, at most once every 7 days per
 * order. The throttle is a staff-only `order_events` row, so it survives
 * restarts and shows on the order timeline in the admin.
 */
export async function GET(request: Request) {
  const rejected = rejectIfNotCron(request);
  if (rejected) return rejected;
  if (!isAdminClientConfigured()) return NextResponse.json({ ok: true, skipped: 'supabase_not_configured' });

  const supabase = createAdminClient();
  const today = istDay(new Date());
  const { data: orders, error } = await supabase
    .from('orders')
    .select('id, order_number, balance_due, credit_due_date')
    .eq('channel', 'b2b')
    .eq('is_demo', false)
    .gt('balance_due', 0)
    .lt('credit_due_date', today)
    .not('status', 'in', '(cancelled,refunded,returned,pending_payment,on_hold)')
    .order('credit_due_date', { ascending: true })
    .limit(BATCH);
  if (error) {
    console.error('[cron] overdue-reminders query failed', error.message);
    return NextResponse.json({ ok: false, error: 'query_failed' }, { status: 500 });
  }
  if (orders.length === 0) return NextResponse.json({ ok: true, overdue: 0, reminded: 0 });

  const since = new Date(Date.now() - REMIND_EVERY_DAYS * 86_400_000).toISOString();
  const { data: recent, error: recentError } = await supabase
    .from('order_events')
    .select('order_id')
    .eq('event_type', EVENT_TYPE)
    .gte('created_at', since)
    .in(
      'order_id',
      orders.map((o) => o.id),
    );
  if (recentError) {
    // without the throttle we could spam buyers: stop rather than guess
    console.error('[cron] overdue-reminders throttle lookup failed', recentError.message);
    return NextResponse.json({ ok: false, error: 'throttle_lookup_failed' }, { status: 500 });
  }
  const remindedRecently = new Set(recent.map((e) => e.order_id));

  let reminded = 0;
  for (const order of orders) {
    if (remindedRecently.has(order.id)) continue;
    // record first: if the insert fails we skip the send, so a broken log can never cause daily reminders
    const { error: eventError } = await supabase.from('order_events').insert({
      order_id: order.id,
      event_type: EVENT_TYPE,
      is_customer_visible: false,
      note: `Overdue payment reminder sent: ${formatINR(Number(order.balance_due))} was due on ${formatDate(order.credit_due_date)}`,
    });
    if (eventError) {
      console.error(
        '[cron] overdue-reminders could not record event',
        order.order_number,
        eventError.message,
      );
      continue;
    }
    await notify({ type: 'payment.overdue', orderId: order.id });
    reminded += 1;
  }

  return NextResponse.json({ ok: true, overdue: orders.length, reminded });
}
