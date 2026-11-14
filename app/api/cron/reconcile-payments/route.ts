import { releaseCoupon } from '@/lib/checkout/coupons';
import { getSiteSettings } from '@/lib/data/settings';
import { transitionOrder } from '@/lib/orders/service';
import { fetchRazorpayOrderPayments, isRazorpayConfigured } from '@/lib/payments/razorpay';
import { recordRazorpayCapture } from '@/lib/payments/reconcile';
import { rejectIfNotCron } from '@/lib/security/cron';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';

/**
 * Safety net behind the Razorpay webhook (run every 15–30 min):
 *   1. "Money deducted but order still pending": for every order awaiting an online payment,
 *      ask Razorpay for the payments of its Razorpay order and record the captured ones.
 *   2. Retail orders whose online payment was never completed are cancelled after
 *      settings.commerce.payment_reconcile_hours, which puts the reserved stock back on sale.
 *      (Bank-transfer, COD and B2B orders are never cancelled automatically.)
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const BATCH = 80;
/** stop starting new Razorpay calls before the function's time limit; the next run continues */
const TIME_BUDGET_MS = 45_000;

export async function GET(request: Request): Promise<Response> {
  const denied = rejectIfNotCron(request);
  if (denied) return denied;
  if (!isAdminClientConfigured() || !isRazorpayConfigured())
    return Response.json({ ok: true, skipped: 'Supabase or Razorpay is not configured' });

  const supabase = createAdminClient();
  const { commerce } = await getSiteSettings();
  const cutoff = Date.now() - commerce.payment_reconcile_hours * 60 * 60 * 1000;

  const { data: orders, error } = await supabase
    .from('orders')
    .select('id, order_number, channel, payment_method, razorpay_order_id, amount_paid, created_at')
    .eq('status', 'pending_payment')
    .not('razorpay_order_id', 'is', null)
    // newest first: a payment captured minutes ago matters most; expired retail orders leave the
    // list once cancelled, so they are reached too
    .order('created_at', { ascending: false })
    .limit(BATCH);
  if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });

  const startedAt = Date.now();
  const summary = { checked: 0, captured: 0, cancelled: 0, waiting: 0, errors: 0 };
  for (const order of orders ?? []) {
    if (Date.now() - startedAt > TIME_BUDGET_MS) break;
    summary.checked += 1;
    try {
      const { items } = await fetchRazorpayOrderPayments(order.razorpay_order_id!);
      const captured = items.filter((p) => p.status === 'captured');
      for (const payment of captured) {
        const result = await recordRazorpayCapture(payment, order.id);
        if (result.outcome === 'recorded') summary.captured += 1;
      }
      if (captured.length > 0) continue;

      // An authorised payment may still be captured (or auto-refunded) by the bank: keep waiting.
      const inFlight = items.some((p) => p.status === 'authorized');
      const expired = new Date(order.created_at).getTime() < cutoff;
      if (
        !inFlight &&
        expired &&
        order.channel === 'd2c' &&
        order.payment_method === 'razorpay' &&
        Number(order.amount_paid) === 0
      ) {
        const cancelled = await transitionOrder(order.id, 'cancelled', {
          reason: 'Online payment was not completed in time. No money was received.',
          silent: true, // the customer never got an order confirmation, so no cancellation message either
        });
        if (cancelled.ok && cancelled.data.status === 'cancelled') {
          await releaseCoupon(order.id);
          summary.cancelled += 1;
        }
      } else {
        summary.waiting += 1;
      }
    } catch (err) {
      summary.errors += 1;
      console.error(`[cron] reconcile failed for ${order.order_number}`, err);
    }
  }
  return Response.json({ ok: true, ...summary });
}
