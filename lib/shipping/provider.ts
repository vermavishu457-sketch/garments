import 'server-only';

import { serverEnv } from '@/lib/env';

/**
 * Courier integration contract. One interface, three implementations:
 *   shiprocket.ts · delhivery.ts · manual.ts (no API: staff types courier + AWB)
 * Chosen with SHIPPING_PROVIDER (CONFIRM your provider). All dispatch code talks
 * to this interface only, so switching courier needs no other change.
 */
export type ServiceabilityResult = {
  serviceable: boolean;
  codAvailable: boolean;
  /** courier's estimate in days, when the API returns one */
  etaDays?: number | null;
  /** courier's quoted freight (₹), when available – informational, our own rules decide what the customer pays */
  rate?: number | null;
  city?: string | null;
  state?: string | null;
};

export type ShipmentAddress = {
  name: string;
  phone: string;
  email?: string | null;
  line1: string;
  line2?: string | null;
  city: string;
  state: string;
  pincode: string;
};

export type CreateShipmentInput = {
  orderId: string;
  orderNumber: string;
  orderDate: string;
  address: ShipmentAddress;
  items: Array<{
    name: string;
    sku: string;
    qty: number;
    unitPrice: number;
    hsn?: string | null;
    gstPercent?: number;
  }>;
  /** total invoice value incl. GST */
  declaredValue: number;
  cod: boolean;
  codAmount: number;
  weightGrams: number;
  dimensionsCm: { l: number; b: number; h: number };
};

export type CreatedShipment = {
  providerOrderId: string | null;
  providerShipmentId: string | null;
  awb: string | null;
  courier: string | null;
  labelUrl: string | null;
  trackingUrl: string | null;
};

export type TrackingEvent = {
  at: string;
  status: string;
  location?: string | null;
  description?: string | null;
};

/** Normalised shipment status used across providers (matches the `shipment_status` enum). */
export type NormalizedShipmentStatus =
  | 'pending'
  | 'label_created'
  | 'pickup_scheduled'
  | 'in_transit'
  | 'out_for_delivery'
  | 'delivered'
  | 'delivery_failed'
  | 'rto_initiated'
  | 'rto_delivered'
  | 'cancelled';

export type TrackingResult = {
  status: NormalizedShipmentStatus;
  events: TrackingEvent[];
  trackingUrl?: string | null;
};

export type ParsedWebhook = {
  /** unique id for idempotency (provider event id, or awb + status + timestamp) */
  eventId: string;
  awb: string;
  status: NormalizedShipmentStatus;
  event: TrackingEvent;
  reason?: string | null;
};

export interface ShippingProvider {
  readonly name: 'shiprocket' | 'delhivery' | 'manual';
  /** false → no API: shipments are entered by hand in the admin dispatch screen */
  readonly automated: boolean;
  checkServiceability(input: {
    pincode: string;
    weightGrams: number;
    cod: boolean;
    orderValue: number;
  }): Promise<ServiceabilityResult | null>;
  createShipment(input: CreateShipmentInput): Promise<CreatedShipment>;
  schedulePickup(providerShipmentIds: string[]): Promise<{ scheduledAt: string | null }>;
  getLabelUrl(providerShipmentIds: string[]): Promise<string | null>;
  getManifestUrl(providerShipmentIds: string[]): Promise<string | null>;
  track(awb: string): Promise<TrackingResult | null>;
  cancel(awb: string): Promise<boolean>;
  /** Verify (shared token / signature) and parse a tracking webhook. Returns null when it is not authentic. */
  parseWebhook(headers: Headers, rawBody: string): Promise<ParsedWebhook | null>;
}

export async function getShippingProvider(): Promise<ShippingProvider> {
  switch (serverEnv().SHIPPING_PROVIDER) {
    case 'shiprocket':
      return (await import('./shiprocket')).shiprocketProvider;
    case 'delhivery':
      return (await import('./delhivery')).delhiveryProvider;
    default:
      return (await import('./manual')).manualProvider;
  }
}

/** Public tracking link for the common Indian couriers when the provider does not return one. */
export function fallbackTrackingUrl(
  courier: string | null | undefined,
  awb: string | null | undefined,
): string | null {
  if (!awb) return null;
  const name = (courier ?? '').toLowerCase();
  if (name.includes('delhivery')) return `https://www.delhivery.com/track-v2/package/${awb}`;
  if (name.includes('bluedart') || name.includes('blue dart'))
    return `https://www.bluedart.com/tracking?trackFor=0&trackNo=${awb}`;
  if (name.includes('dtdc')) return `https://www.dtdc.in/tracking.asp?strCnno=${awb}`;
  if (name.includes('xpressbees')) return `https://www.xpressbees.com/shipment/tracking?awbNo=${awb}`;
  if (name.includes('ekart')) return `https://ekartlogistics.com/shipmenttrack/${awb}`;
  if (name.includes('india post') || name.includes('speed post'))
    return 'https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx';
  return null;
}
