'use server';

import { z } from 'zod';
import { parseInput, staffAction } from '@/lib/actions';
import { OPEN_SHIPMENT, TRANSIT_SHIPMENT } from '@/lib/admin/dispatch';
import { audit } from '@/lib/audit';
import { transitionOrder } from '@/lib/orders/service';
import { getShippingProvider } from '@/lib/shipping/provider';
import {
  applyTrackingUpdate,
  batchLabels,
  createShipmentForOrder,
  markDispatched,
  recordManualShipment,
  syncTracking,
} from '@/lib/shipping/service';
import { storeFile, validateUpload, type ValidatedFile } from '@/lib/storage/uploads';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, type ActionResult } from '@/lib/utils';

/**
 * Dispatch actions. Shipments, hand-over, tracking and RTO logic live in
 * lib/shipping/service.ts; these wrappers add the permission check, validation,
 * batch handling and the audit trail.
 */
const id = z.string().uuid();
const ids = z.array(id).min(1, 'Select at least one order').max(50, 'Select at most 50 at a time');
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null));

type BatchResult = { done: number; failed: Array<{ ref: string; error: string }> };

function batchMessage(result: BatchResult, verb: string): string {
  const failed = result.failed.length
    ? ` ${result.failed.length} failed: ${result.failed
        .slice(0, 3)
        .map((f) => `${f.ref} (${f.error})`)
        .join('; ')}${result.failed.length > 3 ? ' …' : ''}`
    : '';
  return `${result.done} ${verb}.${failed}`;
}

/** A confirmed ready-stock order becomes "Packed" the moment its shipment is created (customer milestone). */
async function ensurePacked(
  orderId: string,
  staffId: string,
): Promise<ActionResult<{ orderNumber: string }>> {
  const { data: order } = await createAdminClient()
    .from('orders')
    .select('id, order_number, status')
    .eq('id', orderId)
    .maybeSingle();
  if (!order) return fail('Order not found.');
  if (order.status === 'confirmed') {
    const packed = await transitionOrder(order.id, 'packed', { actorId: staffId });
    if (!packed.ok) return fail(packed.error);
  } else if (order.status !== 'packed' && order.status !== 'returned' && order.status !== 'dispatched') {
    // 'returned' / 'dispatched' = re-dispatch after RTO or a failed delivery
    return fail(`Order ${order.order_number} is not ready to dispatch.`);
  }
  return ok({ orderNumber: order.order_number });
}

async function hasOpenShipment(orderId: string): Promise<boolean> {
  const { count } = await createAdminClient()
    .from('shipments')
    .select('id', { count: 'exact', head: true })
    .eq('order_id', orderId)
    .in('status', OPEN_SHIPMENT);
  return Boolean(count);
}

/* ---- automated courier: create shipments in batch ------------------------------ */

const createSchema = z
  .array(
    z.object({
      orderId: id,
      weightGrams: z.coerce.number().int().min(10, 'Weight is too low').max(500_000),
      l: z.coerce.number().min(1).max(300),
      b: z.coerce.number().min(1).max(300),
      h: z.coerce.number().min(1).max(300),
    }),
  )
  .min(1, 'Select at least one order')
  .max(50, 'Select at most 50 at a time');

export async function createShipmentsAction(
  rows: Array<{ orderId: string; weightGrams: number; l: number; b: number; h: number }>,
): Promise<ActionResult<BatchResult>> {
  return staffAction('dispatch', async (user) => {
    const parsed = createSchema.safeParse(rows);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Check the weights and dimensions.');
    const provider = await getShippingProvider();
    if (!provider.automated)
      return fail('No courier API is connected. Enter the courier and AWB by hand for each order.');

    const result: BatchResult = { done: 0, failed: [] };
    // one at a time: courier APIs rate-limit, and a failure must not hide the others
    for (const row of parsed.data) {
      const ready = await ensurePacked(row.orderId, user.id);
      if (!ready.ok) {
        result.failed.push({ ref: row.orderId.slice(0, 8), error: ready.error });
        continue;
      }
      if (await hasOpenShipment(row.orderId)) {
        result.failed.push({ ref: ready.data.orderNumber, error: 'already has a shipment' });
        continue;
      }
      const created = await createShipmentForOrder(row.orderId, {
        weightGrams: row.weightGrams,
        dimensionsCm: { l: row.l, b: row.b, h: row.h },
        staffId: user.id,
      });
      if (!created.ok) {
        result.failed.push({ ref: ready.data.orderNumber, error: created.error });
        continue;
      }
      result.done += 1;
      await audit(user, 'shipment.create', {
        entityType: 'order',
        entityId: row.orderId,
        summary: `${ready.data.orderNumber}: ${created.data.courier ?? provider.name} AWB ${created.data.awb ?? '—'}`,
        diff: {
          shipment_id: created.data.id,
          weight_grams: row.weightGrams,
          dimensions: { l: row.l, b: row.b, h: row.h },
        },
      });
    }
    if (result.done === 0) return fail(batchMessage(result, 'shipments created'));
    return ok(result, batchMessage(result, `shipment${result.done === 1 ? '' : 's'} created`));
  });
}

/* ---- manual courier / transport ------------------------------------------------ */

const MAX_DOC_BYTES = 5 * 1024 * 1024; // two files stay under the 12 MB server-action body limit

const manualSchema = z
  .object({
    order_id: id,
    mode: z.enum(['courier', 'transport']),
    courier: optionalText(60),
    awb: optionalText(40),
    tracking_url: z
      .string()
      .trim()
      .url('Enter a full link starting with https://')
      .max(500)
      .refine((v) => /^https:\/\//i.test(v), 'Enter a full link starting with https://')
      .or(z.literal(''))
      .optional()
      .transform((v) => (v ? v : null)),
    transporter_name: optionalText(80),
    lr_number: optionalText(40),
    eway_bill_number: optionalText(20),
    weight_kg: z.coerce.number().min(0).max(50_000).optional(),
    dispatch_now: z.boolean().optional().default(false),
  })
  .superRefine((v, ctx) => {
    const need = (field: 'courier' | 'awb' | 'transporter_name' | 'lr_number', message: string) => {
      if (!v[field]) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message });
    };
    if (v.mode === 'courier') {
      need('courier', 'Enter the courier name');
      need('awb', 'Enter the AWB / tracking number');
    } else {
      need('transporter_name', 'Enter the transporter');
      need('lr_number', 'Enter the LR number');
    }
    if (v.eway_bill_number && !/^\d{12}$/.test(v.eway_bill_number.replace(/\s/g, '')))
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['eway_bill_number'],
        message: 'An e-way bill number has 12 digits',
      });
  });

async function readDoc(formData: FormData, field: string, label: string) {
  const file = formData.get(field);
  if (!(file instanceof File) || file.size === 0) return { ok: true as const, file: null };
  if (file.size > MAX_DOC_BYTES) return { ok: false as const, error: `${label} is too large (max 5 MB).` };
  const check = await validateUpload(file, 'documents');
  if (!check.ok) return { ok: false as const, error: `${label}: ${check.error}` };
  return { ok: true as const, file: check.file as ValidatedFile | null };
}

/** Per-order shipment entered by hand: courier + AWB, or transporter + LR number (+ LR copy, e-way bill). */
export async function manualShipmentAction(formData: FormData): Promise<ActionResult> {
  return staffAction('dispatch', async (user) => {
    const input = parseInput(manualSchema, formData);
    if (!input.ok) return input.error;
    const data = input.data;
    const [lr, eway] = await Promise.all([
      readDoc(formData, 'lr_copy', 'LR copy'),
      readDoc(formData, 'eway_bill', 'E-way bill'),
    ]);
    if (!lr.ok) return fail(lr.error);
    if (!eway.ok) return fail(eway.error);

    const ready = await ensurePacked(data.order_id, user.id);
    if (!ready.ok) return fail(ready.error);
    if (await hasOpenShipment(data.order_id))
      return fail('This order already has a shipment waiting for hand-over. Mark it dispatched instead.');

    const folder = `shipments/${data.order_id}`;
    const lrPath = lr.file ? (await storeFile('documents', folder, lr.file)).path : null;
    const ewayPath = eway.file ? (await storeFile('documents', folder, eway.file)).path : null;

    const transport = data.mode === 'transport';
    const created = await recordManualShipment(data.order_id, {
      mode: data.mode,
      courier: transport ? null : data.courier,
      awb: transport ? null : data.awb,
      trackingUrl: data.tracking_url,
      transporterName: transport ? data.transporter_name : null,
      lrNumber: transport ? data.lr_number : null,
      lrCopyPath: lrPath,
      ewayBillNumber: data.eway_bill_number?.replace(/\s/g, '') ?? null,
      ewayBillPath: ewayPath,
      weightGrams: data.weight_kg ? Math.round(data.weight_kg * 1000) : null,
      staffId: user.id,
    });
    if (!created.ok) return created;
    await audit(user, 'shipment.manual', {
      entityType: 'order',
      entityId: data.order_id,
      summary: transport
        ? `${ready.data.orderNumber}: ${data.transporter_name} LR ${data.lr_number}`
        : `${ready.data.orderNumber}: ${data.courier} AWB ${data.awb}`,
      diff: {
        shipment_id: created.data.id,
        eway_bill_number: data.eway_bill_number,
        lr_copy: Boolean(lrPath),
        eway_bill: Boolean(ewayPath),
      },
    });

    if (data.dispatch_now) {
      const dispatched = await markDispatched(created.data.id, user.id);
      if (!dispatched.ok)
        return fail(`Shipment saved, but it could not be marked dispatched: ${dispatched.error}`);
      await audit(user, 'shipment.dispatch', {
        entityType: 'order',
        entityId: data.order_id,
        summary: `${ready.data.orderNumber} dispatched`,
      });
      return ok(undefined, `${ready.data.orderNumber} dispatched. The customer has the tracking details.`);
    }
    return ok(undefined, 'Shipment saved. Mark it dispatched when it leaves.');
  });
}

/* ---- labels, hand-over ----------------------------------------------------------- */

export async function batchLabelsAction(
  shipmentIds: string[],
): Promise<ActionResult<{ labelUrl: string | null; manifestUrl: string | null }>> {
  return staffAction('dispatch', async (user) => {
    const parsed = ids.safeParse(shipmentIds);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Select the shipments to print.');
    const result = await batchLabels(parsed.data);
    if (!result.ok) return result;
    if (!result.data.labelUrl && !result.data.manifestUrl)
      return fail('The courier did not return a label or manifest for these shipments.');
    await audit(user, 'shipment.labels', {
      entityType: 'shipment',
      summary: `Pickup scheduled and labels / manifest generated for ${parsed.data.length} shipment${parsed.data.length === 1 ? '' : 's'}`,
      diff: { shipment_ids: parsed.data },
    });
    return ok(result.data, 'Pickup scheduled. Labels and manifest are ready to print.');
  });
}

export async function markDispatchedAction(shipmentIds: string[]): Promise<ActionResult<BatchResult>> {
  return staffAction('dispatch', async (user) => {
    const parsed = ids.safeParse(shipmentIds);
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Select the shipments to dispatch.');
    const result: BatchResult = { done: 0, failed: [] };
    for (const shipmentId of parsed.data) {
      const dispatched = await markDispatched(shipmentId, user.id);
      if (!dispatched.ok) {
        result.failed.push({ ref: shipmentId.slice(0, 8), error: dispatched.error });
        continue;
      }
      result.done += 1;
      await audit(user, 'shipment.dispatch', {
        entityType: 'order',
        entityId: dispatched.data.order_id,
        summary: `Dispatched: ${dispatched.data.mode === 'transport' ? `LR ${dispatched.data.lr_number ?? '—'}` : `AWB ${dispatched.data.awb ?? '—'}`}`,
        diff: { shipment_id: shipmentId },
      });
    }
    if (result.done === 0) return fail(batchMessage(result, 'dispatched'));
    return ok(
      result,
      batchMessage(result, `order${result.done === 1 ? '' : 's'} dispatched. Customers were notified`),
    );
  });
}

/* ---- tracking, delivery failures, RTO --------------------------------------------- */

export async function syncTrackingAction(shipmentId: string): Promise<ActionResult> {
  return staffAction('dispatch', async () => {
    if (!id.safeParse(shipmentId).success) return fail('Shipment not found.');
    const result = await syncTracking(shipmentId);
    if (!result.ok) return result;
    return ok(undefined, `Tracking updated: ${result.data.status.replace(/_/g, ' ')}.`);
  });
}

/** Pull tracking for everything on the road (courier API only). */
export async function syncAllTrackingAction(): Promise<ActionResult<BatchResult>> {
  return staffAction('dispatch', async (user) => {
    const provider = await getShippingProvider();
    if (!provider.automated) return fail('No courier API is connected, so tracking is updated by hand.');
    const { data: shipments } = await createAdminClient()
      .from('shipments')
      .select('id, awb')
      .in('status', TRANSIT_SHIPMENT)
      .eq('provider', provider.name)
      .not('awb', 'is', null)
      .order('updated_at', { ascending: true })
      .limit(40);
    const result: BatchResult = { done: 0, failed: [] };
    for (const shipment of shipments ?? []) {
      const synced = await syncTracking(shipment.id);
      if (synced.ok) result.done += 1;
      else result.failed.push({ ref: shipment.awb ?? shipment.id.slice(0, 8), error: synced.error });
    }
    await audit(user, 'shipment.sync', {
      entityType: 'shipment',
      summary: batchMessage(result, 'shipments synced'),
    });
    if (result.done === 0 && result.failed.length > 0) return fail(batchMessage(result, 'synced'));
    return ok(result, batchMessage(result, `shipment${result.done === 1 ? '' : 's'} synced`));
  });
}

const MANUAL_UPDATES = {
  in_transit: 'Re-attempt requested',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  delivery_failed: 'Delivery failed',
  rto_initiated: 'Return to origin started',
  rto_delivered: 'Returned to origin (received back)',
} as const;
type ManualUpdate = keyof typeof MANUAL_UPDATES;

const trackingSchema = z.object({
  shipment_id: id,
  status: z.enum(Object.keys(MANUAL_UPDATES) as [ManualUpdate, ...ManualUpdate[]]),
  reason: optionalText(300),
});

/** Manual tracking update: delivered, delivery failed, RTO initiated / received back, re-attempt. */
export async function trackingUpdateAction(formData: FormData): Promise<ActionResult> {
  return staffAction('dispatch', async (user) => {
    const input = parseInput(trackingSchema, formData);
    if (!input.ok) return input.error;
    const { shipment_id, status, reason } = input.data;
    if ((status === 'delivery_failed' || status === 'rto_initiated') && !reason)
      return fail('Enter the reason given by the courier.', { reason: ['Required'] });
    const { data: shipment } = await createAdminClient()
      .from('shipments')
      .select('id, order_id, status, awb, lr_number')
      .eq('id', shipment_id)
      .maybeSingle();
    if (!shipment) return fail('Shipment not found.');
    if (shipment.status === status) return ok(undefined, 'Already up to date.');
    if (shipment.status === 'delivered' || shipment.status === 'cancelled')
      return fail('This shipment is closed.');

    const result = await applyTrackingUpdate(shipment_id, {
      status,
      event: {
        at: new Date().toISOString(),
        status: MANUAL_UPDATES[status],
        location: null,
        description: `${reason ? `${reason} · ` : ''}Updated by staff`,
      },
      reason,
      actorId: user.id,
    });
    if (!result.ok) return result;
    // The shipping service never moves a shipment backwards; say so instead of pretending it worked.
    if (result.data.status !== status)
      return fail(
        `This shipment is "${result.data.status.replace(/_/g, ' ')}" and cannot be changed to "${MANUAL_UPDATES[status].toLowerCase()}".`,
      );
    await audit(user, 'shipment.tracking', {
      entityType: 'order',
      entityId: shipment.order_id,
      summary: `${shipment.awb ?? shipment.lr_number ?? 'Shipment'}: ${shipment.status} → ${status}${reason ? ` (${reason})` : ''}`,
      diff: { shipment_id, from: shipment.status, to: status, reason },
    });
    return ok(undefined, `${MANUAL_UPDATES[status]}.`);
  });
}
