import 'server-only';

import { getSiteSettings } from '@/lib/data/settings';
import { serverEnv } from '@/lib/env';
import { safeEqual, sha256 } from '@/lib/security/tokens';
import { isRecord, normalizePhone } from '@/lib/utils';
import { PINCODE_REGEX } from '@/lib/validation/india';
import type {
  CreatedShipment,
  CreateShipmentInput,
  NormalizedShipmentStatus,
  ParsedWebhook,
  ServiceabilityResult,
  ShippingProvider,
  TrackingEvent,
  TrackingResult,
} from './provider';

/**
 * Shiprocket adapter (https://apidocs.shiprocket.in).
 *
 * ⚠️  Written from the public API reference and NOT yet exercised against a live
 * Shiprocket account. Before go-live: create one test shipment end-to-end
 * (create → AWB → label → pickup → webhook) and adjust the field mapping if the
 * account returns a different shape. Every endpoint path lives in ENDPOINTS.
 *
 * Env: SHIPROCKET_EMAIL / SHIPROCKET_PASSWORD (an "API user", not the panel login),
 *      SHIPROCKET_PICKUP_LOCATION (pickup nickname from Settings → Pickup Addresses),
 *      SHIPROCKET_WEBHOOK_TOKEN (sent by Shiprocket in the `x-api-key` header).
 */
const BASE_URL = 'https://apiv2.shiprocket.in/v1/external';
const ENDPOINTS = {
  login: '/auth/login',
  serviceability: '/courier/serviceability/',
  pickupLocations: '/settings/company/pickup',
  createOrder: '/orders/create/adhoc',
  assignAwb: '/courier/assign/awb',
  generatePickup: '/courier/generate/pickup',
  generateLabel: '/courier/generate/label',
  generateManifest: '/manifests/generate',
  printManifest: '/manifests/print',
  trackAwb: (awb: string) => `/courier/track/awb/${encodeURIComponent(awb)}`,
  cancelShipment: '/orders/cancel/shipment/awbs',
} as const;
const TIMEOUT_MS = 15_000;
/** Shiprocket tokens live 240 h; refresh a day early. */
const TOKEN_TTL_MS = 9 * 24 * 60 * 60 * 1000;

let cachedToken: { value: string; expiresAt: number } | null = null;
let cachedPickupPincode: { value: string | null; expiresAt: number } | null = null;

async function login(): Promise<string> {
  const { SHIPROCKET_EMAIL: email, SHIPROCKET_PASSWORD: password } = serverEnv();
  if (!email || !password) throw new Error('Shiprocket is not configured (SHIPROCKET_EMAIL / PASSWORD).');
  const res = await fetch(`${BASE_URL}${ENDPOINTS.login}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => ({}))) as { token?: string; message?: string };
  if (!res.ok || !json.token) throw new Error(`Shiprocket login failed: ${json.message ?? res.status}`);
  cachedToken = { value: json.token, expiresAt: Date.now() + TOKEN_TTL_MS };
  return json.token;
}

async function token(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now()) return cachedToken.value;
  return login();
}

async function request<T>(
  path: string,
  init: { method?: 'GET' | 'POST'; body?: unknown; query?: Record<string, string | number> } = {},
  retry = true,
): Promise<T> {
  const url = new URL(`${BASE_URL}${path}`);
  for (const [key, value] of Object.entries(init.query ?? {})) url.searchParams.set(key, String(value));
  const res = await fetch(url, {
    method: init.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token()}` },
    body: init.body ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 401 && retry) {
    cachedToken = null; // token revoked / expired early → log in again once
    return request<T>(path, init, false);
  }
  const json = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (!res.ok) throw new Error(`Shiprocket ${res.status} ${path}: ${json.message ?? 'request failed'}`);
  return json;
}

const str = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== ''
    ? value.trim()
    : typeof value === 'number'
      ? String(value)
      : null;
const num = (value: unknown): number | null => {
  const n = typeof value === 'string' ? Number(value) : typeof value === 'number' ? value : NaN;
  return Number.isFinite(n) ? n : null;
};

/** PIN code of the configured pickup location (needed for rate / serviceability checks). */
async function pickupPincode(): Promise<string | null> {
  if (cachedPickupPincode && cachedPickupPincode.expiresAt > Date.now()) return cachedPickupPincode.value;
  let value: string | null = null;
  try {
    const wanted = serverEnv().SHIPROCKET_PICKUP_LOCATION?.toLowerCase();
    const json = await request<{ data?: { shipping_address?: unknown[] } }>(ENDPOINTS.pickupLocations);
    const locations = (json.data?.shipping_address ?? []).filter(isRecord);
    const match =
      locations.find((l) => str(l.pickup_location)?.toLowerCase() === wanted) ??
      locations.find((l) => num(l.is_primary_location) === 1) ??
      locations[0];
    value = str(match?.pin_code);
  } catch (error) {
    console.error('[shiprocket] could not load pickup locations', error);
  }
  if (!value) {
    const fallback = (await getSiteSettings()).contact.pincode;
    value = PINCODE_REGEX.test(fallback) ? fallback : null;
  }
  cachedPickupPincode = { value, expiresAt: Date.now() + 6 * 60 * 60 * 1000 };
  return value;
}

/** Shiprocket `shipment_status_id` / `current_status_id` → our status. */
const STATUS_BY_ID: Record<number, NormalizedShipmentStatus> = {
  1: 'label_created', // AWB assigned
  2: 'label_created', // label generated
  3: 'pickup_scheduled',
  4: 'pickup_scheduled', // pickup queued
  5: 'pickup_scheduled', // manifest generated
  6: 'in_transit', // shipped
  7: 'delivered',
  8: 'cancelled',
  9: 'rto_initiated',
  10: 'rto_delivered',
  12: 'delivery_failed', // lost
  13: 'pickup_scheduled', // pickup error
  14: 'rto_delivered', // RTO acknowledged
  15: 'pickup_scheduled', // pickup rescheduled
  16: 'cancelled', // cancellation requested
  17: 'out_for_delivery',
  18: 'in_transit',
  19: 'pickup_scheduled', // out for pickup
  20: 'pickup_scheduled', // pickup exception
  21: 'delivery_failed', // undelivered
  22: 'in_transit', // delayed
  23: 'delivered', // partial delivered
  24: 'delivery_failed', // destroyed
  25: 'delivery_failed', // damaged
  38: 'in_transit', // reached destination hub
  39: 'in_transit', // misrouted
  40: 'rto_initiated', // RTO NDR
  41: 'rto_initiated', // RTO out for delivery
  42: 'in_transit', // picked up
  45: 'cancelled', // cancelled before dispatch
  46: 'rto_initiated', // RTO in transit
  48: 'in_transit', // reached warehouse
  51: 'in_transit', // handover to courier
  52: 'label_created', // shipment booked
};

export function normalizeShiprocketStatus(id: unknown, label: unknown): NormalizedShipmentStatus {
  const byId = STATUS_BY_ID[num(id) ?? -1];
  if (byId) return byId;
  const text = (str(label) ?? '').toLowerCase();
  if (text.includes('rto') && (text.includes('deliver') || text.includes('acknowledg')))
    return 'rto_delivered';
  if (text.includes('rto')) return 'rto_initiated';
  if (text.includes('out for delivery')) return 'out_for_delivery';
  if (text.includes('undelivered') || text.includes('lost') || text.includes('damaged'))
    return 'delivery_failed';
  if (text.includes('delivered')) return 'delivered';
  if (text.includes('cancel')) return 'cancelled';
  if (text.includes('pickup') || text.includes('manifest')) return 'pickup_scheduled';
  if (text.includes('awb') || text.includes('label') || text.includes('booked')) return 'label_created';
  if (text.includes('transit') || text.includes('shipped') || text.includes('picked')) return 'in_transit';
  return 'pending';
}

/** Shiprocket timestamps are IST without an offset ("2024-07-02 16:41:46" or "02 07 2024 16:41:46"). */
function toIso(value: unknown): string {
  const raw = str(value);
  if (!raw) return new Date().toISOString();
  const dmy = /^(\d{2}) (\d{2}) (\d{4}) (\d{2}:\d{2}:\d{2})$/.exec(raw);
  const normalised = dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}T${dmy[4]}` : raw.replace(' ', 'T');
  const date = new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(normalised) ? normalised : `${normalised}+05:30`);
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

function splitName(full: string): { first: string; last: string } {
  const parts = full.trim().split(/\s+/);
  return { first: parts[0] ?? full, last: parts.slice(1).join(' ') };
}

async function assignAwb(shipmentId: string): Promise<{ awb: string | null; courier: string | null }> {
  const json = await request<{ awb_assign_status?: number; response?: { data?: unknown }; message?: string }>(
    ENDPOINTS.assignAwb,
    { method: 'POST', body: { shipment_id: shipmentId } },
  );
  const data = isRecord(json.response?.data) ? json.response.data : {};
  const awb = str(data.awb_code);
  if (!awb)
    throw new Error(
      `Shiprocket could not assign an AWB: ${str(data.awb_assign_error) ?? json.message ?? 'unknown reason'}`,
    );
  return { awb, courier: str(data.courier_name) };
}

async function generateLabel(shipmentIds: string[]): Promise<string | null> {
  if (shipmentIds.length === 0) return null;
  const json = await request<{ label_created?: number; label_url?: string }>(ENDPOINTS.generateLabel, {
    method: 'POST',
    body: { shipment_id: shipmentIds },
  });
  return str(json.label_url);
}

export const shiprocketProvider: ShippingProvider = {
  name: 'shiprocket',
  automated: true,

  async checkServiceability(input): Promise<ServiceabilityResult | null> {
    const pickup = await pickupPincode();
    if (!pickup) return null; // cannot ask without an origin → caller falls back to our own rules
    const url = new URL(`${BASE_URL}${ENDPOINTS.serviceability}`);
    url.searchParams.set('pickup_postcode', pickup);
    url.searchParams.set('delivery_postcode', input.pincode);
    url.searchParams.set('weight', (Math.max(input.weightGrams, 50) / 1000).toFixed(2));
    url.searchParams.set('cod', input.cod ? '1' : '0');
    if (input.orderValue > 0) url.searchParams.set('declared_value', String(Math.round(input.orderValue)));
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${await token()}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // Shiprocket answers 404 with a message when no courier serves the PIN code.
    if (res.status === 404) return { serviceable: false, codAvailable: false };
    if (res.status === 401) cachedToken = null; // log in again on the next call
    if (!res.ok) throw new Error(`Shiprocket ${res.status} serviceability`);
    const json = (await res.json()) as { data?: { available_courier_companies?: unknown[] } };
    const couriers = (json.data?.available_courier_companies ?? []).filter(isRecord);
    if (couriers.length === 0) return { serviceable: false, codAvailable: false };
    const rates = couriers.map((c) => num(c.rate)).filter((r): r is number => r !== null);
    const etas = couriers.map((c) => num(c.estimated_delivery_days)).filter((d): d is number => d !== null);
    return {
      serviceable: true,
      codAvailable: couriers.some((c) => num(c.cod) === 1),
      rate: rates.length ? Math.min(...rates) : null,
      etaDays: etas.length ? Math.min(...etas) : null,
      city: str(couriers[0]?.city),
      state: str(couriers[0]?.state),
    };
  },

  async createShipment(input: CreateShipmentInput): Promise<CreatedShipment> {
    const pickupLocation = serverEnv().SHIPROCKET_PICKUP_LOCATION;
    if (!pickupLocation) throw new Error('SHIPROCKET_PICKUP_LOCATION is not set.');
    const { first, last } = splitName(input.address.name);
    const subTotal = input.items.reduce((sum, item) => sum + item.qty * item.unitPrice, 0);
    const created = await request<Record<string, unknown>>(ENDPOINTS.createOrder, {
      method: 'POST',
      body: {
        order_id: input.orderNumber,
        order_date: input.orderDate.slice(0, 16).replace('T', ' '),
        pickup_location: pickupLocation,
        billing_customer_name: first,
        billing_last_name: last,
        billing_address: input.address.line1,
        billing_address_2: input.address.line2 ?? '',
        billing_city: input.address.city,
        billing_pincode: input.address.pincode,
        billing_state: input.address.state,
        billing_country: 'India',
        billing_email: input.address.email ?? '',
        billing_phone: normalizePhone(input.address.phone),
        shipping_is_billing: true,
        order_items: input.items.map((item) => ({
          name: item.name.slice(0, 200),
          sku: item.sku,
          units: item.qty,
          selling_price: item.unitPrice,
          hsn: item.hsn ?? '',
          tax: item.gstPercent ?? '',
        })),
        payment_method: input.cod ? 'COD' : 'Prepaid',
        // Unit prices already include GST; charges / discounts are netted into the declared total.
        sub_total: Math.round(subTotal * 100) / 100,
        length: input.dimensionsCm.l,
        breadth: input.dimensionsCm.b,
        height: input.dimensionsCm.h,
        weight: Math.max(input.weightGrams, 50) / 1000,
      },
    });
    const providerOrderId = str(created.order_id);
    const providerShipmentId = str(created.shipment_id);
    if (!providerShipmentId) {
      throw new Error(`Shiprocket did not create the shipment: ${str(created.message) ?? 'unknown reason'}`);
    }

    // Some accounts auto-assign a courier on creation; otherwise ask for the recommended one.
    let awb = str(created.awb_code);
    let courier = str(created.courier_name);
    let labelUrl: string | null = null;
    try {
      if (!awb) ({ awb, courier } = await assignAwb(providerShipmentId));
      labelUrl = await generateLabel([providerShipmentId]);
    } catch (error) {
      // The Shiprocket order exists; staff can assign the courier in the panel and "Sync" later.
      console.error('[shiprocket] AWB / label step failed', error);
    }
    return {
      providerOrderId,
      providerShipmentId,
      awb,
      courier,
      labelUrl,
      trackingUrl: awb ? `https://shiprocket.co/tracking/${awb}` : null,
    };
  },

  async schedulePickup(providerShipmentIds) {
    if (providerShipmentIds.length === 0) return { scheduledAt: null };
    const json = await request<{ pickup_status?: number; response?: unknown }>(ENDPOINTS.generatePickup, {
      method: 'POST',
      body: { shipment_id: providerShipmentIds },
    });
    const response = isRecord(json.response) ? json.response : {};
    const raw = str(response.pickup_scheduled_date);
    return { scheduledAt: raw ? toIso(raw) : new Date().toISOString() };
  },

  async getLabelUrl(providerShipmentIds) {
    return generateLabel(providerShipmentIds);
  },

  async getManifestUrl(providerShipmentIds) {
    if (providerShipmentIds.length === 0) return null;
    const json = await request<{ status?: number; manifest_url?: string }>(ENDPOINTS.generateManifest, {
      method: 'POST',
      body: { shipment_id: providerShipmentIds },
    });
    return str(json.manifest_url);
  },

  async track(awb): Promise<TrackingResult | null> {
    const json = await request<{ tracking_data?: unknown }>(ENDPOINTS.trackAwb(awb));
    const data = isRecord(json.tracking_data) ? json.tracking_data : null;
    if (!data) return null;
    const activities = (Array.isArray(data.shipment_track_activities) ? data.shipment_track_activities : [])
      .filter(isRecord)
      .map((a): TrackingEvent => ({
        at: toIso(a.date),
        status: str(a['sr-status-label']) ?? str(a.status) ?? '',
        location: str(a.location),
        description: str(a.activity),
      }))
      .sort((a, b) => a.at.localeCompare(b.at));
    const track = (Array.isArray(data.shipment_track) ? data.shipment_track : []).filter(isRecord)[0];
    if (!track && activities.length === 0) return null;
    return {
      status: normalizeShiprocketStatus(data.shipment_status, track?.current_status),
      events: activities,
      trackingUrl: str(data.track_url),
    };
  },

  async cancel(awb) {
    try {
      await request<unknown>(ENDPOINTS.cancelShipment, { method: 'POST', body: { awbs: [awb] } });
      return true;
    } catch (error) {
      console.error('[shiprocket] cancel failed', error);
      return false;
    }
  },

  /**
   * Tracking webhook (Shiprocket → Settings → API → Webhooks). Shiprocket sends the
   * token we configured in the `x-api-key` header; nothing is accepted without it.
   * Note: Shiprocket rejects webhook URLs containing "shiprocket", "kartrocket", "sr" or "kr".
   */
  async parseWebhook(headers, rawBody): Promise<ParsedWebhook | null> {
    const expected = serverEnv().SHIPROCKET_WEBHOOK_TOKEN;
    const received = headers.get('x-api-key');
    if (!expected || !received || !safeEqual(received, expected)) return null;
    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return null;
    }
    if (!isRecord(body)) return null;
    const awb = str(body.awb);
    if (!awb) return null;
    const label = str(body.current_status) ?? str(body.shipment_status) ?? '';
    const status = normalizeShiprocketStatus(body.current_status_id ?? body.shipment_status_id, label);
    const scans = (Array.isArray(body.scans) ? body.scans : []).filter(isRecord);
    const lastScan = scans[scans.length - 1];
    const at = toIso(body.current_timestamp ?? lastScan?.date);
    return {
      eventId: sha256(`${awb}|${label}|${str(body.current_timestamp) ?? at}`),
      awb,
      status,
      event: {
        at,
        status: label,
        location: str(lastScan?.location),
        description: str(lastScan?.activity) ?? label,
      },
      reason:
        status === 'delivery_failed' || status === 'rto_initiated'
          ? (str(lastScan?.activity) ?? label)
          : null,
    };
  },
};
