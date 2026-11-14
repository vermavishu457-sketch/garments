import 'server-only';

import { z } from 'zod';
import { ensureInvoiceNumber } from '@/lib/documents/numbers';
import { getSiteSettings } from '@/lib/data/settings';
import { sameState } from '@/lib/india/states';
import { notify } from '@/lib/notifications';
import { addOrderEvent, transitionOrder, type Order } from '@/lib/orders/service';
import { canTransition, type OrderStatus } from '@/lib/orders/state-machine';
import { signedUrl, storeBytes } from '@/lib/storage/uploads';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, round2, type ActionResult } from '@/lib/utils';
import { addressSnapshotSchema, phoneSchema, pincodeSchema, stateSchema } from '@/lib/validation/india';
import type { Json, Tables } from '@/types/database';
import {
  fallbackTrackingUrl,
  getShippingProvider,
  type NormalizedShipmentStatus,
  type ShippingProvider,
  type TrackingEvent,
} from './provider';

/** CONTRACT (implemented by the checkout/shipping module; used by admin dispatch + shipping webhooks). */
export type Shipment = Tables<'shipments'>;

/* ---- helpers ------------------------------------------------------------------ */

/** The adapter that created a shipment (not necessarily today's SHIPPING_PROVIDER). */
async function providerFor(name: string | null): Promise<ShippingProvider> {
  if (name === 'shiprocket') return (await import('./shiprocket')).shiprocketProvider;
  if (name === 'delhivery') return (await import('./delhivery')).delhiveryProvider;
  return (await import('./manual')).manualProvider;
}

const trackingEventSchema = z.object({
  at: z.string(),
  status: z.string(),
  location: z.string().nullish(),
  description: z.string().nullish(),
});

function readEvents(value: Json): TrackingEvent[] {
  const parsed = z.array(trackingEventSchema).safeParse(value);
  return parsed.success ? parsed.data : [];
}

/** Merge tracking events without duplicates, oldest first (capped so the row stays small). */
function mergeEvents(existing: TrackingEvent[], incoming: TrackingEvent[]): TrackingEvent[] {
  const byKey = new Map<string, TrackingEvent>();
  for (const event of [...existing, ...incoming]) {
    const at = Number.isNaN(new Date(event.at).getTime()) ? new Date().toISOString() : event.at;
    byKey.set(`${at}|${event.status}|${event.description ?? ''}`, { ...event, at });
  }
  return [...byKey.values()].sort((a, b) => a.at.localeCompare(b.at)).slice(-200);
}

const RANK: Record<NormalizedShipmentStatus, number> = {
  pending: 0,
  label_created: 1,
  pickup_scheduled: 2,
  in_transit: 3,
  out_for_delivery: 4,
  delivery_failed: 4,
  rto_initiated: 5,
  delivered: 6,
  rto_delivered: 6,
  cancelled: 7,
};
const IN_MOTION: NormalizedShipmentStatus[] = ['in_transit', 'out_for_delivery', 'delivery_failed'];

/**
 * Couriers resend and reorder scans. A shipment never moves backwards (a late
 * "in transit" scan must not undo "delivered"), except inside the
 * in-transit ⇄ out-for-delivery ⇄ failed-attempt loop.
 */
export function resolveShipmentStatus(
  current: NormalizedShipmentStatus,
  incoming: NormalizedShipmentStatus,
): NormalizedShipmentStatus {
  if (current === incoming) return current;
  if (current === 'delivered' || current === 'rto_delivered' || current === 'cancelled') return current;
  if (current === 'rto_initiated')
    return incoming === 'rto_delivered' || incoming === 'delivered' ? incoming : current;
  if (incoming === 'cancelled') return RANK[current] < RANK.in_transit ? 'cancelled' : current;
  if (IN_MOTION.includes(current) && IN_MOTION.includes(incoming)) return incoming;
  return RANK[incoming] >= RANK[current] ? incoming : current;
}

/** Forward path an order walks on its way out of the factory. */
const FULFILMENT_PATH: OrderStatus[] = [
  'confirmed',
  'in_production',
  'qc',
  'packed',
  'dispatched',
  'out_for_delivery',
  'delivered',
];

/**
 * Move an order forward to `target` through the state machine, taking the allowed
 * intermediate steps silently (e.g. confirmed → packed → dispatched for ready stock).
 */
async function advanceOrder(
  orderId: string,
  target: OrderStatus,
  options: { actorId?: string | null; note?: string | null; notifyCustomer: boolean },
): Promise<ActionResult<Order>> {
  const supabase = createAdminClient();
  for (let step = 0; step < FULFILMENT_PATH.length; step++) {
    const { data: order } = await supabase.from('orders').select('*').eq('id', orderId).maybeSingle();
    if (!order) return fail('Order not found.');
    if (order.status === target) return ok(order);

    let next: OrderStatus | undefined;
    if (canTransition(order.status, target)) next = target;
    else {
      const from = FULFILMENT_PATH.indexOf(order.status);
      const to = FULFILMENT_PATH.indexOf(target);
      if (from >= 0 && to > from) {
        next = FULFILMENT_PATH.slice(from + 1, to + 1)
          .reverse()
          .find((status) => canTransition(order.status, status));
      }
    }
    if (!next) {
      return fail(
        `Order ${order.order_number} is "${order.status.replace(/_/g, ' ')}" and cannot be moved to "${target.replace(/_/g, ' ')}".`,
      );
    }
    const isFinal = next === target;
    const result = await transitionOrder(orderId, next, {
      actorId: options.actorId ?? null,
      note: isFinal ? (options.note ?? null) : null,
      silent: !isFinal || !options.notifyCustomer,
      customerVisible: isFinal,
    });
    if (!result.ok || isFinal) return result;
  }
  return fail('The order could not be updated.');
}

const SHIPPED_ORDER: OrderStatus[] = ['dispatched', 'out_for_delivery', 'delivered'];

/** Order → dispatched (once): issues the tax invoice number and sends the "dispatched" message with the AWB. */
async function dispatchOrder(
  order: Pick<Order, 'id' | 'status'>,
  shipment: Shipment,
  actorId: string | null,
  alwaysNotify: boolean,
): Promise<ActionResult> {
  const alreadyShipped = SHIPPED_ORDER.includes(order.status);
  if (!alreadyShipped) {
    const reference =
      shipment.mode === 'transport'
        ? [shipment.transporter_name, shipment.lr_number ? `LR ${shipment.lr_number}` : null]
        : [shipment.courier, shipment.awb ? `AWB ${shipment.awb}` : null];
    const moved = await advanceOrder(order.id, 'dispatched', {
      actorId,
      note: `Dispatched${reference.filter(Boolean).length ? ` via ${reference.filter(Boolean).join(', ')}` : ''}.`,
      // the dedicated order.dispatched message (with tracking link) replaces the generic status message
      notifyCustomer: false,
    });
    if (!moved.ok) return fail(moved.error);
    await ensureInvoiceNumber(order.id);
  }
  if (!alreadyShipped || alwaysNotify) {
    await notify({ type: 'order.dispatched', orderId: order.id, shipmentId: shipment.id });
  }
  return ok(undefined);
}

async function loadShipment(shipmentId: string): Promise<Shipment | null> {
  const { data } = await createAdminClient().from('shipments').select('*').eq('id', shipmentId).maybeSingle();
  return data;
}

const NOT_SHIPPABLE: OrderStatus[] = [
  'pending_payment',
  'payment_verification',
  'cancelled',
  'refunded',
  'on_hold',
  'delivered',
];
const ACTIVE_SHIPMENT: NormalizedShipmentStatus[] = [
  'pending',
  'label_created',
  'pickup_scheduled',
  'in_transit',
  'out_for_delivery',
  'delivery_failed',
];

/* ---- create ------------------------------------------------------------------- */

/** Create a courier shipment through the configured provider (AWB + label) and store the `shipments` row. */
export async function createShipmentForOrder(
  orderId: string,
  input: { weightGrams: number; dimensionsCm: { l: number; b: number; h: number }; staffId: string },
): Promise<ActionResult<Shipment>> {
  const { weightGrams, dimensionsCm } = input;
  if (!(weightGrams > 0)) return fail('Enter the package weight in grams.');
  if (!(dimensionsCm.l > 0 && dimensionsCm.b > 0 && dimensionsCm.h > 0))
    return fail('Enter the package length, breadth and height in cm.');

  const provider = await getShippingProvider();
  if (!provider.automated)
    return fail('No courier API is connected. Record the courier and AWB (or transport LR) by hand.');

  const supabase = createAdminClient();
  const [{ data: order }, { data: items }, { data: shipments }] = await Promise.all([
    supabase.from('orders').select('*').eq('id', orderId).maybeSingle(),
    supabase.from('order_items').select('*').eq('order_id', orderId),
    supabase.from('shipments').select('id, status, provider').eq('order_id', orderId),
  ]);
  if (!order || !items?.length) return fail('Order not found.');
  if (NOT_SHIPPABLE.includes(order.status))
    return fail(`Order ${order.order_number} is "${order.status.replace(/_/g, ' ')}" and cannot be shipped.`);
  if (shipments?.some((s) => s.provider === provider.name && ACTIVE_SHIPMENT.includes(s.status)))
    return fail('This order already has an active courier shipment. Cancel it before creating another.');

  const address = addressSnapshotSchema.safeParse(order.shipping_address);
  if (!address.success) return fail('The delivery address on this order is incomplete. Correct it first.');

  const cod = order.payment_method === 'cod' && Number(order.balance_due) > 0;
  let created;
  try {
    created = await provider.createShipment({
      orderId: order.id,
      orderNumber: order.order_number,
      orderDate: order.created_at,
      address: {
        name: address.data.name,
        phone: address.data.phone,
        email: address.data.email ?? order.guest_email,
        line1: address.data.line1,
        line2: address.data.line2,
        city: address.data.city,
        state: address.data.state,
        pincode: address.data.pincode,
      },
      items: items.map((item) => ({
        name: [item.name, item.variant_label].filter(Boolean).join(' – '),
        sku: item.sku ?? item.id.slice(0, 8),
        qty: item.qty,
        // couriers want the price the customer sees (GST-inclusive)
        unitPrice: round2(Number(item.unit_price) * (1 + Number(item.gst_percent) / 100)),
        hsn: item.hsn_code,
        gstPercent: Number(item.gst_percent),
      })),
      declaredValue: Number(order.total),
      cod,
      codAmount: cod ? Number(order.balance_due) : 0,
      weightGrams: Math.round(weightGrams),
      dimensionsCm,
    });
  } catch (error) {
    console.error('[shipping] createShipment failed', error);
    return fail(error instanceof Error ? error.message : 'The courier did not accept the shipment.');
  }

  const { data: shipment, error } = await supabase
    .from('shipments')
    .insert({
      order_id: order.id,
      mode: 'courier',
      provider: provider.name,
      provider_order_id: created.providerOrderId,
      provider_shipment_id: created.providerShipmentId,
      courier: created.courier,
      awb: created.awb,
      tracking_url: created.trackingUrl ?? fallbackTrackingUrl(created.courier, created.awb),
      status: created.awb ? 'label_created' : 'pending',
      weight_grams: Math.round(weightGrams),
      dimensions: dimensionsCm,
      label_url: created.labelUrl,
    })
    .select('*')
    .single();
  if (error) {
    console.error('[shipping] failed to store shipment', error);
    if (created.awb) await provider.cancel(created.awb).catch(() => false);
    return fail('The shipment was created with the courier but could not be saved. Please try again.');
  }

  await addOrderEvent(order.id, {
    type: 'shipment',
    actorId: input.staffId,
    customerVisible: false,
    note: `Courier shipment created with ${provider.name}${created.awb ? ` (AWB ${created.awb}${created.courier ? `, ${created.courier}` : ''})` : ' – AWB pending'}.`,
  });
  return ok(
    shipment,
    created.awb ? `Shipment created. AWB ${created.awb}` : 'Shipment created. AWB pending.',
  );
}

/** Record a shipment entered by hand: courier + AWB, or transport + LR number / e-way bill (bulk orders). */
export async function recordManualShipment(
  orderId: string,
  input: {
    mode: 'courier' | 'transport';
    courier?: string | null;
    awb?: string | null;
    trackingUrl?: string | null;
    transporterName?: string | null;
    lrNumber?: string | null;
    lrCopyPath?: string | null;
    ewayBillNumber?: string | null;
    ewayBillPath?: string | null;
    weightGrams?: number | null;
    staffId: string;
  },
): Promise<ActionResult<Shipment>> {
  const clean = (value: string | null | undefined) => value?.trim() || null;
  const courier = clean(input.courier);
  const awb = clean(input.awb);
  const transporter = clean(input.transporterName);
  const lrNumber = clean(input.lrNumber);
  const trackingUrl = clean(input.trackingUrl);

  if (input.mode === 'courier' && (!courier || !awb))
    return fail('Enter the courier name and the AWB / tracking number.');
  if (input.mode === 'transport' && (!transporter || !lrNumber))
    return fail('Enter the transporter name and the LR (lorry receipt) number.');
  if (trackingUrl && !/^https:\/\//i.test(trackingUrl))
    return fail('The tracking link must start with https://');

  const supabase = createAdminClient();
  const { data: order } = await supabase
    .from('orders')
    .select('id, order_number, status')
    .eq('id', orderId)
    .maybeSingle();
  if (!order) return fail('Order not found.');
  if (NOT_SHIPPABLE.includes(order.status))
    return fail(`Order ${order.order_number} is "${order.status.replace(/_/g, ' ')}" and cannot be shipped.`);

  const { data: shipment, error } = await supabase
    .from('shipments')
    .insert({
      order_id: order.id,
      mode: input.mode,
      provider: 'manual',
      courier: input.mode === 'courier' ? courier : null,
      awb: input.mode === 'courier' ? awb : null,
      tracking_url: trackingUrl ?? (input.mode === 'courier' ? fallbackTrackingUrl(courier, awb) : null),
      transporter_name: input.mode === 'transport' ? transporter : null,
      lr_number: input.mode === 'transport' ? lrNumber : null,
      lr_copy_url: clean(input.lrCopyPath),
      eway_bill_number: clean(input.ewayBillNumber),
      eway_bill_url: clean(input.ewayBillPath),
      weight_grams: input.weightGrams && input.weightGrams > 0 ? Math.round(input.weightGrams) : null,
      status: 'pending',
    })
    .select('*')
    .single();
  if (error) {
    console.error('[shipping] failed to store manual shipment', error);
    return fail('Could not save the shipment.');
  }

  await addOrderEvent(order.id, {
    type: 'shipment',
    actorId: input.staffId,
    customerVisible: false,
    note:
      input.mode === 'transport'
        ? `Transport shipment recorded: ${transporter}, LR ${lrNumber}${shipment.eway_bill_number ? `, e-way bill ${shipment.eway_bill_number}` : ''}.`
        : `Courier shipment recorded: ${courier}, AWB ${awb}.`,
  });
  return ok(shipment, 'Shipment saved.');
}

/* ---- dispatch & tracking ------------------------------------------------------ */

/** Hand-over to courier: shipment → in_transit, order → dispatched, tax invoice number issued, customer notified. */
export async function markDispatched(shipmentId: string, staffId: string): Promise<ActionResult<Shipment>> {
  const supabase = createAdminClient();
  const shipment = await loadShipment(shipmentId);
  if (!shipment) return fail('Shipment not found.');
  if (['in_transit', 'out_for_delivery', 'delivered'].includes(shipment.status)) return ok(shipment);
  if (['cancelled', 'rto_initiated', 'rto_delivered'].includes(shipment.status))
    return fail('This shipment was cancelled or returned. Create a new shipment to dispatch again.');
  if (shipment.mode === 'courier' && !shipment.awb)
    return fail('Add the AWB / tracking number before marking the shipment dispatched.');
  if (shipment.mode === 'transport' && !shipment.lr_number)
    return fail('Add the LR number before marking the shipment dispatched.');

  const { data: order } = await supabase
    .from('orders')
    .select('id, status')
    .eq('id', shipment.order_id)
    .maybeSingle();
  if (!order) return fail('Order not found.');

  // Order first: if it cannot be dispatched (unpaid, on hold …) the shipment stays untouched.
  const dispatched = await dispatchOrder(order, shipment, staffId, true);
  if (!dispatched.ok) return fail(dispatched.error);

  const now = new Date().toISOString();
  const { data: updated, error } = await supabase
    .from('shipments')
    .update({
      status: 'in_transit',
      shipped_at: shipment.shipped_at ?? now,
      tracking_events: mergeEvents(readEvents(shipment.tracking_events), [
        {
          at: now,
          status: 'Dispatched',
          description:
            shipment.mode === 'transport' ? 'Handed over to the transporter' : 'Handed over to the courier',
        },
      ]),
    })
    .eq('id', shipment.id)
    .select('*')
    .single();
  if (error) return fail('Could not update the shipment.');
  return ok(updated, 'Marked as dispatched. The customer has been notified.');
}

/** Apply a tracking update (webhook or manual sync): updates shipment + order status, handles delivery failure / RTO. */
export async function applyTrackingUpdate(
  shipmentId: string,
  update: {
    status: NormalizedShipmentStatus;
    event: TrackingEvent;
    reason?: string | null;
    actorId?: string | null;
  },
): Promise<ActionResult<Shipment>> {
  const supabase = createAdminClient();
  const shipment = await loadShipment(shipmentId);
  if (!shipment) return fail('Shipment not found.');
  const actorId = update.actorId ?? null;
  const reason = update.reason?.trim() || update.event.description?.trim() || null;

  const next = resolveShipmentStatus(shipment.status, update.status);
  const changed = next !== shipment.status;
  const eventAt = Number.isNaN(new Date(update.event.at).getTime())
    ? new Date().toISOString()
    : new Date(update.event.at).toISOString();

  const patch: Partial<Shipment> = {
    status: next,
    tracking_events: mergeEvents(readEvents(shipment.tracking_events), [{ ...update.event, at: eventAt }]),
  };
  if (changed && RANK[next] >= RANK.in_transit && next !== 'cancelled' && !shipment.shipped_at)
    patch.shipped_at = eventAt;
  if (changed && next === 'delivered') patch.delivered_at = eventAt;
  if (changed && next === 'delivery_failed') patch.failure_reason = reason;
  if (changed && (next === 'rto_initiated' || next === 'rto_delivered'))
    patch.rto_reason = shipment.rto_reason ?? reason;

  // Guarded on the previous status so two concurrent webhooks cannot both "win" a change (e.g. double restock).
  const { data: updated, error } = await supabase
    .from('shipments')
    .update(patch)
    .eq('id', shipment.id)
    .eq('status', shipment.status)
    .select('*')
    .maybeSingle();
  if (error) return fail('Could not update the shipment.');
  if (!updated) {
    const latest = await loadShipment(shipmentId);
    return latest ? ok(latest) : fail('Shipment not found.');
  }

  const { data: order } = await supabase
    .from('orders')
    .select('id, status')
    .eq('id', shipment.order_id)
    .maybeSingle();
  if (!order) return ok(updated);

  const effect = async (): Promise<void> => {
    switch (next) {
      case 'in_transit': {
        // courier picked the parcel up before staff pressed "Mark dispatched"
        await dispatchOrder(order, updated, actorId, false);
        return;
      }
      case 'out_for_delivery': {
        await dispatchOrder(order, updated, actorId, false);
        await advanceOrder(order.id, 'out_for_delivery', { actorId, notifyCustomer: true });
        return;
      }
      case 'delivered': {
        const { data: siblings } = await supabase
          .from('shipments')
          .select('status')
          .eq('order_id', order.id)
          .neq('id', updated.id);
        const pending = (siblings ?? []).some((s) => ACTIVE_SHIPMENT.includes(s.status));
        if (pending) {
          if (changed)
            await addOrderEvent(order.id, { type: 'shipment', note: 'One of your packages was delivered.' });
          return;
        }
        await dispatchOrder(order, updated, actorId, false);
        await advanceOrder(order.id, 'delivered', { actorId, notifyCustomer: true });
        return;
      }
      case 'delivery_failed': {
        if (!changed) return;
        await addOrderEvent(order.id, {
          type: 'shipment',
          actorId,
          note: `Delivery attempt was not successful${reason ? `: ${reason}` : ''}. The courier will try again; please keep your phone reachable.`,
        });
        // the order stays "dispatched" until the next attempt
        if (order.status === 'out_for_delivery')
          await transitionOrder(order.id, 'dispatched', { actorId, silent: true, customerVisible: false });
        return;
      }
      case 'rto_initiated':
      case 'rto_delivered': {
        if (!changed) return;
        if (order.status === 'dispatched' || order.status === 'out_for_delivery') {
          await transitionOrder(order.id, 'returned', {
            actorId,
            note: `The courier could not deliver this order and is returning it to us${reason ? ` (${reason})` : ''}. Our team will contact you.`,
          });
        }
        if (next === 'rto_delivered') {
          // goods are physically back → return ready-stock quantities to inventory (once, see guard above)
          const { error: restockError } = await supabase.rpc('restock_order', { p_order_id: order.id });
          if (restockError) console.error('[shipping] restock after RTO failed', restockError);
          await addOrderEvent(order.id, {
            type: 'shipment',
            actorId,
            customerVisible: false,
            note: 'RTO received at origin. Ready-stock items were returned to inventory.',
          });
        }
        return;
      }
      default:
        return;
    }
  };
  try {
    await effect();
  } catch (error) {
    console.error('[shipping] order update after tracking event failed', error);
  }
  return ok(updated);
}

/** Pull the latest tracking from the courier API. */
export async function syncTracking(shipmentId: string): Promise<ActionResult<Shipment>> {
  const shipment = await loadShipment(shipmentId);
  if (!shipment) return fail('Shipment not found.');
  const provider = await providerFor(shipment.provider);
  if (!provider.automated || !shipment.awb)
    return fail('This shipment has no courier API tracking. Update its status by hand.');

  let result;
  try {
    result = await provider.track(shipment.awb);
  } catch (error) {
    console.error('[shipping] tracking sync failed', error);
    return fail('The courier did not respond. Please try again.');
  }
  if (!result) return ok(shipment, 'No tracking information yet.');

  // Store the full scan history first, then let applyTrackingUpdate handle the status change.
  const events = mergeEvents(readEvents(shipment.tracking_events), result.events);
  const patch: Partial<Shipment> = { tracking_events: events };
  if (result.trackingUrl && !shipment.tracking_url) patch.tracking_url = result.trackingUrl;
  await createAdminClient().from('shipments').update(patch).eq('id', shipment.id);

  const latest = result.events[result.events.length - 1] ?? {
    at: new Date().toISOString(),
    status: result.status,
    description: 'Status synced from the courier',
  };
  return applyTrackingUpdate(shipment.id, { status: result.status, event: latest });
}

/** One PDF from several label PDFs (couriers that only return per-shipment labels). Stored privately, signed link. */
async function mergeLabelPdfs(urls: string[]): Promise<string | null> {
  try {
    const { PDFDocument } = await import('pdf-lib');
    const merged = await PDFDocument.create();
    for (const url of urls) {
      const res = await fetch(url, { signal: AbortSignal.timeout(15_000), cache: 'no-store' });
      if (!res.ok) continue;
      const source = await PDFDocument.load(await res.arrayBuffer());
      for (const page of await merged.copyPages(source, source.getPageIndices())) merged.addPage(page);
    }
    if (merged.getPageCount() === 0) return null;
    const { path } = await storeBytes(
      'documents',
      `labels/batch-${Date.now()}.pdf`,
      await merged.save(),
      'application/pdf',
    );
    return await signedUrl('documents', path, 60 * 60);
  } catch (error) {
    console.error('[shipping] could not merge labels', error);
    return null;
  }
}

/** Schedule pickup + fetch one combined label / manifest URL for several shipments (batch dispatch). */
export async function batchLabels(
  shipmentIds: string[],
): Promise<ActionResult<{ labelUrl: string | null; manifestUrl: string | null }>> {
  const ids = [...new Set(shipmentIds)].slice(0, 100);
  if (ids.length === 0) return fail('Select at least one shipment.');
  const supabase = createAdminClient();
  const { data: shipments } = await supabase.from('shipments').select('*').in('id', ids);
  const usable = (shipments ?? []).filter(
    (s) => s.provider_shipment_id && s.provider !== 'manual' && ACTIVE_SHIPMENT.includes(s.status),
  );
  if (usable.length === 0)
    return fail('None of the selected shipments were created through a courier API (no labels to print).');

  // A batch is printed per courier account; mixed selections use the provider of the first shipment.
  const providerName = usable[0]!.provider;
  const batch = usable.filter((s) => s.provider === providerName);
  const provider = await providerFor(providerName);
  const providerIds = batch.map((s) => s.provider_shipment_id!);

  let labelUrl: string | null = null;
  let manifestUrl: string | null = null;
  let scheduledAt: string | null = null;
  const errors: string[] = [];
  const toSchedule = batch.filter((s) => !s.pickup_scheduled_at).map((s) => s.provider_shipment_id!);
  try {
    if (toSchedule.length) scheduledAt = (await provider.schedulePickup(toSchedule)).scheduledAt;
  } catch (error) {
    errors.push(`Pickup: ${error instanceof Error ? error.message : 'failed'}`);
  }
  try {
    labelUrl = await provider.getLabelUrl(providerIds);
    if (!labelUrl) {
      const single = batch.map((s) => s.label_url).filter((url): url is string => Boolean(url));
      labelUrl = single.length === 1 ? single[0]! : single.length > 1 ? await mergeLabelPdfs(single) : null;
    }
  } catch (error) {
    errors.push(`Labels: ${error instanceof Error ? error.message : 'failed'}`);
  }
  try {
    manifestUrl = await provider.getManifestUrl(providerIds);
  } catch (error) {
    errors.push(`Manifest: ${error instanceof Error ? error.message : 'failed'}`);
  }

  for (const shipment of batch) {
    const patch: Partial<Shipment> = {};
    if (manifestUrl) patch.manifest_url = manifestUrl;
    if (scheduledAt && !shipment.pickup_scheduled_at) {
      patch.pickup_scheduled_at = scheduledAt;
      if (RANK[shipment.status] < RANK.pickup_scheduled) patch.status = 'pickup_scheduled';
    }
    if (Object.keys(patch).length) await supabase.from('shipments').update(patch).eq('id', shipment.id);
  }

  if (!labelUrl && !manifestUrl && errors.length) return fail(errors.join(' · '));
  const skipped = ids.length - batch.length;
  return ok(
    { labelUrl, manifestUrl },
    [
      `${batch.length} shipment${batch.length === 1 ? '' : 's'} processed`,
      skipped ? `${skipped} skipped (manual or another courier)` : null,
      ...errors,
    ]
      .filter(Boolean)
      .join(' · '),
  );
}

const addressCorrectionSchema = z.object({
  name: z.string().trim().min(2, 'Enter the full name').max(80),
  phone: phoneSchema,
  line1: z.string().trim().min(5, 'Enter house / street details').max(120),
  line2: z.string().trim().max(120).nullish(),
  city: z.string().trim().min(2, 'Enter the city').max(60),
  state: stateSchema,
  pincode: pincodeSchema,
});

/** Correct the delivery address before dispatch / after a failed delivery. */
export async function correctShippingAddress(
  orderId: string,
  address: unknown,
  staffId: string,
): Promise<ActionResult> {
  const parsed = addressCorrectionSchema.safeParse(address);
  if (!parsed.success) {
    return fail('Please check the address.', parsed.error.flatten().fieldErrors as Record<string, string[]>);
  }
  const supabase = createAdminClient();
  const { data: order } = await supabase.from('orders').select('*').eq('id', orderId).maybeSingle();
  if (!order) return fail('Order not found.');
  if (['delivered', 'cancelled', 'refunded'].includes(order.status))
    return fail('The address of a delivered, cancelled or refunded order cannot be changed.');

  const previous = addressSnapshotSchema.safeParse(order.shipping_address);
  const next = {
    ...(previous.success ? previous.data : { country: 'IN' }),
    ...parsed.data,
    line2: parsed.data.line2 || null,
  };

  const patch: Partial<Order> = { shipping_address: next };
  const stateChanged = !sameState(order.place_of_supply, next.state);
  if (stateChanged) {
    // Place of supply decides CGST+SGST vs IGST. The total tax is the same; only the split moves.
    if (order.gst_invoice_number)
      return fail(
        'The tax invoice is already issued for the original state. To deliver to another state, cancel and re-create the order.',
      );
    const { brand } = await getSiteSettings();
    const gst = Number(order.gst_amount);
    const interState = Boolean(brand.state) && !sameState(brand.state, next.state);
    const cgst = interState ? 0 : round2(gst / 2);
    patch.place_of_supply = next.state;
    patch.cgst_amount = cgst;
    patch.sgst_amount = interState ? 0 : round2(gst - cgst);
    patch.igst_amount = interState ? gst : 0;
  }

  const { error } = await supabase.from('orders').update(patch).eq('id', order.id);
  if (error) return fail('Could not update the address.');

  await addOrderEvent(order.id, {
    type: 'note',
    actorId: staffId,
    note: `Delivery address updated to ${next.city}, ${next.state} ${next.pincode}.`,
  });

  const { data: shipments } = await supabase
    .from('shipments')
    .select('status, provider')
    .eq('order_id', order.id);
  const withCourier = (shipments ?? []).some(
    (s) => s.provider !== 'manual' && ACTIVE_SHIPMENT.includes(s.status),
  );
  return ok(
    undefined,
    withCourier
      ? 'Address updated here. A courier shipment already exists: also update the address with the courier (or cancel and re-create the shipment).'
      : 'Address updated.',
  );
}
