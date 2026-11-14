'use server';

import { z } from 'zod';
import { returnWindow, isOpenReturn } from '@/lib/account/order-rules';
import { formDataToObject, userAction } from '@/lib/actions';
import type { SessionUser } from '@/lib/auth/session';
import { hasCustomization, parseCustomization } from '@/lib/cart/customization';
import { releaseCoupon } from '@/lib/checkout/coupons';
import { actionI18n, translateFieldErrors } from '@/lib/checkout/i18n';
import { getSiteSettings } from '@/lib/data/settings';
import { notify } from '@/lib/notifications';
import { LIMITS, rateLimit } from '@/lib/security/rate-limit';
import { storeFile, validateUpload, type ValidatedFile } from '@/lib/storage/uploads';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import { fail, formatINR, ok, type ActionResult } from '@/lib/utils';
import { addOrderEvent, transitionOrder, type Order } from './service';
import { customerCanCancel } from './state-machine';

/**
 * Customer-initiated order actions (used by the account order page and the
 * public tracking page). Each one re-checks ownership on the server.
 */
const DEMO_MESSAGE = 'Demo mode: connect Supabase (see README) to enable this.';
const blank = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);

/** The order, only if it belongs to the signed-in customer. */
async function ownOrder(user: SessionUser, orderId: unknown): Promise<Order | null> {
  const id = z.string().uuid().safeParse(orderId);
  if (!id.success) return null;
  const { data } = await createAdminClient().from('orders').select('*').eq('id', id.data).maybeSingle();
  return data && data.user_id === user.id ? data : null;
}

/** Cancel an order before it is produced / dispatched (see customerCanCancel). */
export async function cancelOrderAction(orderId: string, reason: string): Promise<ActionResult> {
  return userAction(async (user) => {
    if (!isAdminClientConfigured()) return fail(DEMO_MESSAGE);
    const { t } = await actionI18n('tracking');
    if (!(await rateLimit('order-cancel', { max: 10, windowSeconds: 600 })).ok)
      return fail(t('actions.rateLimited'));
    const parsedReason = z.string().trim().min(3).max(500).safeParse(reason);
    if (!parsedReason.success) return fail(t('actions.cancel.reasonRequired'));
    const order = await ownOrder(user, orderId);
    if (!order) return fail(t('actions.notFound'));
    if (!customerCanCancel(order.status, order.channel)) return fail(t('actions.cancel.tooLate'));

    const supabase = createAdminClient();
    const cancelled = await transitionOrder(order.id, 'cancelled', {
      actorId: user.id,
      reason: `Cancelled by customer: ${parsedReason.data}`,
    });
    if (!cancelled.ok) return fail(t('actions.cancel.failed'));
    await releaseCoupon(order.id);

    // A label may already exist for a confirmed retail order: withdraw it so the parcel is not picked up.
    const { data: shipments } = await supabase
      .from('shipments')
      .select('id, awb, provider, status')
      .eq('order_id', order.id)
      .in('status', ['pending', 'label_created', 'pickup_scheduled']);
    for (const shipment of shipments ?? []) {
      if (shipment.awb && shipment.provider && shipment.provider !== 'manual') {
        try {
          const provider =
            shipment.provider === 'shiprocket'
              ? (await import('@/lib/shipping/shiprocket')).shiprocketProvider
              : (await import('@/lib/shipping/delhivery')).delhiveryProvider;
          await provider.cancel(shipment.awb);
        } catch (error) {
          console.error('[orders] could not cancel the courier shipment', error);
        }
      }
      await supabase.from('shipments').update({ status: 'cancelled' }).eq('id', shipment.id);
    }

    const paid = Number(order.amount_paid);
    if (paid > 0) {
      await addOrderEvent(order.id, {
        type: 'refund',
        note: `We will refund ${formatINR(paid, { paise: true })} to your original payment method. Once the refund is initiated, banks usually take 5–7 working days to credit it.`,
      });
      return ok(undefined, t('actions.cancel.doneRefund', { amount: formatINR(paid, { paise: true }) }));
    }
    if (order.status === 'payment_verification') {
      await addOrderEvent(order.id, {
        type: 'refund',
        note: 'If the bank transfer you reported has reached us, we will refund it after verification.',
      });
      return ok(undefined, t('actions.cancel.doneVerification'));
    }
    return ok(undefined, t('actions.cancel.done'));
  });
}

const returnSchema = z.object({
  order_id: z.string().uuid(),
  type: z.enum(['return', 'exchange', 'defect_claim']),
  reason: z.string().trim().min(10, 'actions.return.reasonShort').max(1500),
  items: z
    .array(z.object({ order_item_id: z.string().uuid(), qty: z.coerce.number().int().min(1).max(100_000) }))
    .min(1, 'actions.return.noItems')
    .max(100),
});
const MAX_RETURN_PHOTOS = 6;

/**
 * Request a return / exchange / defect claim.
 * FormData: order_id, type ('return'|'exchange'|'defect_claim'), reason, items (JSON [{order_item_id, qty}]), photos (File[])
 */
export async function requestReturnAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  return userAction(async (user) => {
    if (!isAdminClientConfigured()) return fail(DEMO_MESSAGE);
    const { t } = await actionI18n('tracking', formData.get('locale'));
    if (!(await rateLimit('order-return', LIMITS.upload)).ok) return fail(t('actions.rateLimited'));

    const raw = formDataToObject(formData);
    let items: unknown = raw.items;
    if (typeof items === 'string') {
      try {
        items = JSON.parse(items);
      } catch {
        items = [];
      }
    }
    const parsed = returnSchema.safeParse({ ...raw, items });
    if (!parsed.success)
      return fail(t('actions.checkFields'), translateFieldErrors(parsed.error.flatten().fieldErrors, t));
    const input = parsed.data;

    const order = await ownOrder(user, input.order_id);
    if (!order) return fail(t('actions.notFound'));
    const supabase = createAdminClient();
    const [
      settings,
      { data: orderItems },
      { data: shipments },
      { data: deliveredEvent },
      { data: existing },
    ] = await Promise.all([
      getSiteSettings(),
      supabase.from('order_items').select('*').eq('order_id', order.id),
      supabase.from('shipments').select('delivered_at').eq('order_id', order.id),
      supabase
        .from('order_events')
        .select('created_at')
        .eq('order_id', order.id)
        .eq('to_status', 'delivered')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase.from('return_requests').select('status').eq('order_id', order.id),
    ]);

    const deliveredAt =
      (shipments ?? [])
        .map((s) => s.delivered_at)
        .filter((d): d is string => Boolean(d))
        .sort()
        .pop() ??
      deliveredEvent?.created_at ??
      null;
    const window = returnWindow({
      status: order.status,
      channel: order.channel,
      deliveredAt,
      windowDays: settings.commerce.return_window_days,
    });
    if (!window.open) return fail(t('actions.return.closed'));
    if ((existing ?? []).some((r) => isOpenReturn(r.status))) return fail(t('actions.return.alreadyOpen'));

    // Only goods lines can be returned, never more than was ordered.
    const byId = new Map((orderItems ?? []).filter((i) => i.product_id).map((i) => [i.id, i]));
    const requested = new Map<string, number>();
    for (const item of input.items)
      requested.set(item.order_item_id, (requested.get(item.order_item_id) ?? 0) + item.qty);
    for (const [id, qty] of requested) {
      const line = byId.get(id);
      if (!line || qty > line.qty) return fail(t('actions.return.badItems'));
    }

    // Made-to-order, customised and bulk goods are made for the buyer: defect claims only.
    const productIds = [...requested.keys()].map((id) => byId.get(id)!.product_id!);
    const { data: products } = await supabase
      .from('products')
      .select('id, made_to_order')
      .in('id', productIds);
    const madeToOrder = new Set((products ?? []).filter((p) => p.made_to_order).map((p) => p.id));
    const defectOnly =
      order.channel === 'b2b' ||
      [...requested.keys()].some((id) => {
        const line = byId.get(id)!;
        return madeToOrder.has(line.product_id!) || hasCustomization(parseCustomization(line.customization));
      });
    if (input.type !== 'defect_claim' && (defectOnly || !window.kinds.includes(input.type)))
      return fail(t('actions.return.defectOnly'));

    const files = formData.getAll('photos').filter((f): f is File => f instanceof File && f.size > 0);
    if (files.length > MAX_RETURN_PHOTOS)
      return fail(t('actions.return.tooManyPhotos', { max: MAX_RETURN_PHOTOS }));
    if (input.type === 'defect_claim' && files.length === 0)
      return fail(t('actions.return.photosRequired'), { photos: [t('actions.return.photosRequired')] });
    const validated: ValidatedFile[] = [];
    for (const file of files) {
      const checked = await validateUpload(file, 'returns');
      if (!checked.ok) return fail(checked.error, { photos: [checked.error] });
      validated.push(checked.file);
    }
    const photos: string[] = [];
    for (const file of validated) photos.push((await storeFile('returns', `orders/${order.id}`, file)).path);

    const { data: request, error } = await supabase
      .from('return_requests')
      .insert({
        order_id: order.id,
        user_id: user.id,
        type: input.type,
        reason: input.reason,
        items: [...requested].map(([order_item_id, qty]) => ({ order_item_id, qty })),
        photos,
      })
      .select('id')
      .single();
    if (error) {
      console.error('[orders] return request failed', error);
      return fail(t('actions.return.failed'));
    }

    await addOrderEvent(order.id, {
      type: 'return',
      actorId: user.id,
      note:
        input.type === 'defect_claim'
          ? 'Defect claim submitted. Our team will review the photos and contact you.'
          : `${input.type === 'exchange' ? 'Exchange' : 'Return'} requested. Our team will review it and contact you.`,
    });
    await notify({ type: 'return.requested', returnId: request.id });
    return ok({ id: request.id }, t('actions.return.done'));
  });
}

const rating = z.coerce.number().int().min(1).max(5);
const feedbackSchema = z.object({
  order_id: z.string().uuid(),
  rating,
  quality_rating: z.preprocess(blank, rating.optional()),
  delivery_rating: z.preprocess(blank, rating.optional()),
  comments: z.preprocess(blank, z.string().trim().max(1500).optional()),
  allow_testimonial: z.boolean().default(false),
});

/**
 * Delivery feedback. FormData: order_id, rating (1-5), quality_rating?, delivery_rating?, comments?, allow_testimonial ('on')
 */
export async function submitOrderFeedbackAction(formData: FormData): Promise<ActionResult> {
  return userAction(async (user) => {
    if (!isAdminClientConfigured()) return fail(DEMO_MESSAGE);
    const { t } = await actionI18n('tracking', formData.get('locale'));
    if (!(await rateLimit('order-feedback', LIMITS.review)).ok) return fail(t('actions.rateLimited'));
    const parsed = feedbackSchema.safeParse(formDataToObject(formData));
    if (!parsed.success) return fail(t('actions.feedback.ratingRequired'));
    const input = parsed.data;

    const order = await ownOrder(user, input.order_id);
    if (!order) return fail(t('actions.notFound'));
    if (order.status !== 'delivered') return fail(t('actions.feedback.notDelivered'));

    // order_feedback has no customer write policy: written with the service role after the owner check above.
    const { error } = await createAdminClient()
      .from('order_feedback')
      .upsert(
        {
          order_id: order.id,
          user_id: user.id,
          rating: input.rating,
          quality_rating: input.quality_rating ?? null,
          delivery_rating: input.delivery_rating ?? null,
          comments: input.comments ?? null,
          allow_testimonial: input.allow_testimonial,
        },
        { onConflict: 'order_id' },
      );
    if (error) {
      console.error('[orders] feedback failed', error);
      return fail(t('actions.feedback.failed'));
    }
    return ok(undefined, t('actions.feedback.done'));
  });
}
