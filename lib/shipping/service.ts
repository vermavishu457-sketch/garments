import 'server-only';

import { fail, type ActionResult } from '@/lib/utils';
import type { Tables } from '@/types/database';
import type { NormalizedShipmentStatus, TrackingEvent } from './provider';

/** CONTRACT (implemented by the checkout/shipping module; used by admin dispatch + shipping webhooks). */
export type Shipment = Tables<'shipments'>;

/** Create a courier shipment through the configured provider (AWB + label) and store the `shipments` row. */
export async function createShipmentForOrder(
  _orderId: string,
  _input: { weightGrams: number; dimensionsCm: { l: number; b: number; h: number }; staffId: string },
): Promise<ActionResult<Shipment>> {
  return fail('Not available yet.');
}

/** Record a shipment entered by hand: courier + AWB, or transport + LR number / e-way bill (bulk orders). */
export async function recordManualShipment(
  _orderId: string,
  _input: {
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
  return fail('Not available yet.');
}

/** Hand-over to courier: shipment → in_transit, order → dispatched, tax invoice number issued, customer notified. */
export async function markDispatched(_shipmentId: string, _staffId: string): Promise<ActionResult<Shipment>> {
  return fail('Not available yet.');
}

/** Apply a tracking update (webhook or manual sync): updates shipment + order status, handles delivery failure / RTO. */
export async function applyTrackingUpdate(
  _shipmentId: string,
  _update: {
    status: NormalizedShipmentStatus;
    event: TrackingEvent;
    reason?: string | null;
    actorId?: string | null;
  },
): Promise<ActionResult<Shipment>> {
  return fail('Not available yet.');
}

/** Pull the latest tracking from the courier API. */
export async function syncTracking(_shipmentId: string): Promise<ActionResult<Shipment>> {
  return fail('Not available yet.');
}

/** Schedule pickup + fetch one combined label / manifest URL for several shipments (batch dispatch). */
export async function batchLabels(
  _shipmentIds: string[],
): Promise<ActionResult<{ labelUrl: string | null; manifestUrl: string | null }>> {
  return fail('Not available yet.');
}

/** Correct the delivery address before dispatch / after a failed delivery. */
export async function correctShippingAddress(
  _orderId: string,
  _address: unknown,
  _staffId: string,
): Promise<ActionResult> {
  return fail('Not available yet.');
}
