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
 * Delhivery B2C ("Express") adapter (https://one.delhivery.com/developer-portal).
 *
 * ⚠️  Written from the public API reference and NOT yet exercised against a live
 * Delhivery account. Before go-live: run one shipment end-to-end (staging tokens
 * need BASE_URL = https://staging-express.delhivery.com) and adjust the mapping.
 * Every endpoint path lives in ENDPOINTS.
 *
 * Env: DELHIVERY_API_TOKEN, DELHIVERY_PICKUP_NAME (registered warehouse name, exact
 *      spelling), DELHIVERY_WEBHOOK_TOKEN (shared secret Delhivery sends with scan pushes).
 */
const BASE_URL = 'https://track.delhivery.com';
const ENDPOINTS = {
  pincode: '/c/api/pin-codes/json/',
  rate: '/api/kinko/v1/invoice/charges/.json',
  create: '/api/cmu/create.json',
  packingSlip: '/api/p/packing_slip',
  pickupRequest: '/fm/request/new/',
  track: '/api/v1/packages/json/',
  edit: '/api/p/edit',
} as const;
const TIMEOUT_MS = 15_000;

function authHeader(): string {
  const token = serverEnv().DELHIVERY_API_TOKEN;
  if (!token) throw new Error('Delhivery is not configured (DELHIVERY_API_TOKEN).');
  return `Token ${token}`;
}

async function request<T>(
  path: string,
  init: {
    method?: 'GET' | 'POST';
    query?: Record<string, string | number>;
    json?: unknown;
    form?: Record<string, string>;
  } = {},
): Promise<T> {
  const url = new URL(`${BASE_URL}${path}`);
  for (const [key, value] of Object.entries(init.query ?? {})) url.searchParams.set(key, String(value));
  const res = await fetch(url, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: authHeader(),
      Accept: 'application/json',
      ...(init.json ? { 'Content-Type': 'application/json' } : {}),
      ...(init.form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
    },
    body: init.json ? JSON.stringify(init.json) : init.form ? new URLSearchParams(init.form) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text();
  let json: unknown = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text.slice(0, 300) };
  }
  if (!res.ok) throw new Error(`Delhivery ${res.status} ${path}: ${text.slice(0, 200)}`);
  return json as T;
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

/** Delhivery timestamps are IST without an offset ("2024-08-05T10:14:24.502"). */
function toIso(value: unknown): string {
  const raw = str(value);
  if (!raw) return new Date().toISOString();
  const normalised = raw.replace(' ', 'T');
  const date = new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(normalised) ? normalised : `${normalised}+05:30`);
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

const FAILURE_HINTS =
  /unavailable|not available|refus|reject|incomplete|incorrect|wrong address|address issue|not attempted|could not|unable|closed|out of delivery area|no such|door lock|reschedul|undeliver|payment not ready|cash not ready/i;

/**
 * Delhivery reports a `StatusType` (UD forward · DL final · RT return · PP/PU reverse
 * pickup · CN cancelled · LT lost) plus a `Status` text.
 */
export function normalizeDelhiveryStatus(
  statusType: unknown,
  status: unknown,
  instructions?: unknown,
): NormalizedShipmentStatus {
  const type = (str(statusType) ?? '').toUpperCase();
  const text = (str(status) ?? '').toLowerCase();
  if (type === 'CN' || text.startsWith('cancel')) return 'cancelled';
  if (type === 'LT' || text === 'lost') return 'delivery_failed';
  if (type === 'DL') {
    if (text === 'rto') return 'rto_delivered';
    return 'delivered'; // "Delivered" (and "DTO" for reverse shipments)
  }
  if (type === 'RT' || text === 'rto' || text === 'returned') return 'rto_initiated';
  if (text === 'manifested') return 'label_created';
  if (text === 'not picked') return 'pickup_scheduled';
  if (text === 'dispatched') return 'out_for_delivery';
  if (text === 'pending')
    return FAILURE_HINTS.test(str(instructions) ?? '') ? 'delivery_failed' : 'in_transit';
  if (text === 'in transit' || type === 'PU' || type === 'PP' || type === 'UD') return 'in_transit';
  return 'pending';
}

/** Pick-up tomorrow morning (IST) – Delhivery needs a future slot; staff can change it in the panel. */
function nextPickupSlot(): { date: string; time: string; iso: string } {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const date = tomorrow.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  return { date, time: '11:00:00', iso: new Date(`${date}T11:00:00+05:30`).toISOString() };
}

export const delhiveryProvider: ShippingProvider = {
  name: 'delhivery',
  automated: true,

  async checkServiceability(input): Promise<ServiceabilityResult | null> {
    const json = await request<{ delivery_codes?: unknown[] }>(ENDPOINTS.pincode, {
      query: { filter_codes: input.pincode },
    });
    const entry = (json.delivery_codes ?? []).filter(isRecord)[0];
    const postal = isRecord(entry?.postal_code) ? entry.postal_code : null;
    if (!postal) return { serviceable: false, codAvailable: false };
    const yes = (value: unknown) => (str(value) ?? '').toUpperCase() === 'Y';

    // Freight estimate is optional: it needs the origin PIN and is only informational.
    let rate: number | null = null;
    try {
      const origin = (await getSiteSettings()).contact.pincode;
      if (PINCODE_REGEX.test(origin)) {
        const charges = await request<unknown>(ENDPOINTS.rate, {
          query: {
            md: 'S',
            ss: 'Delivered',
            o_pin: origin,
            d_pin: input.pincode,
            cgm: Math.max(Math.round(input.weightGrams), 50),
            pt: input.cod ? 'COD' : 'Pre-paid',
            cod: input.cod ? Math.round(input.orderValue) : 0,
          },
        });
        const first = Array.isArray(charges) ? charges.filter(isRecord)[0] : null;
        rate = num(first?.total_amount);
      }
    } catch {
      rate = null;
    }

    return {
      serviceable: yes(postal.pre_paid) || yes(postal.cod),
      codAvailable: yes(postal.cod),
      rate,
      etaDays: null,
      city: str(postal.district) ?? str(postal.city),
      // Delhivery returns a state code here ("HR"); the PIN lookup falls back to India Post for the name.
      state: null,
    };
  },

  async createShipment(input: CreateShipmentInput): Promise<CreatedShipment> {
    const pickupName = serverEnv().DELHIVERY_PICKUP_NAME;
    if (!pickupName) throw new Error('DELHIVERY_PICKUP_NAME is not set.');
    const settings = await getSiteSettings();
    const quantity = input.items.reduce((sum, item) => sum + item.qty, 0);
    const shipment = {
      name: input.address.name,
      add: [input.address.line1, input.address.line2].filter(Boolean).join(', '),
      pin: input.address.pincode,
      city: input.address.city,
      state: input.address.state,
      country: 'India',
      phone: normalizePhone(input.address.phone),
      order: input.orderNumber,
      payment_mode: input.cod ? 'COD' : 'Prepaid',
      cod_amount: input.cod ? input.codAmount : 0,
      total_amount: input.declaredValue,
      order_date: input.orderDate,
      products_desc: input.items
        .map((item) => `${item.name} x ${item.qty}`)
        .join(', ')
        .slice(0, 480),
      hsn_code: [...new Set(input.items.map((item) => item.hsn).filter(Boolean))].join(','),
      quantity,
      weight: Math.max(Math.round(input.weightGrams), 50),
      shipment_length: input.dimensionsCm.l,
      shipment_width: input.dimensionsCm.b,
      shipment_height: input.dimensionsCm.h,
      seller_name: settings.brand.legal_name,
      seller_gst_tin: settings.legal.gstin,
      shipping_mode: 'Surface',
      address_type: 'home',
    };
    const json = await request<{ success?: boolean; rmk?: string; packages?: unknown[] }>(ENDPOINTS.create, {
      method: 'POST',
      // Delhivery expects a form post: format=json&data=<json>
      form: {
        format: 'json',
        data: JSON.stringify({ shipments: [shipment], pickup_location: { name: pickupName } }),
      },
    });
    const pkg = (json.packages ?? []).filter(isRecord)[0];
    const waybill = str(pkg?.waybill);
    if (!waybill || (str(pkg?.status) ?? '').toLowerCase() === 'fail') {
      const remarks = Array.isArray(pkg?.remarks) ? pkg.remarks.join(' ') : str(pkg?.remarks);
      throw new Error(`Delhivery did not create the shipment: ${remarks || json.rmk || 'unknown reason'}`);
    }

    let labelUrl: string | null = null;
    try {
      labelUrl = await delhiveryProvider.getLabelUrl([waybill]);
    } catch (error) {
      console.error('[delhivery] packing slip failed', error);
    }
    return {
      providerOrderId: input.orderNumber,
      providerShipmentId: waybill, // Delhivery identifies a package by its waybill
      awb: waybill,
      courier: 'Delhivery',
      labelUrl,
      trackingUrl: `https://www.delhivery.com/track-v2/package/${waybill}`,
    };
  },

  async schedulePickup(providerShipmentIds) {
    const pickupName = serverEnv().DELHIVERY_PICKUP_NAME;
    if (!pickupName || providerShipmentIds.length === 0) return { scheduledAt: null };
    const slot = nextPickupSlot();
    await request<unknown>(ENDPOINTS.pickupRequest, {
      method: 'POST',
      json: {
        pickup_location: pickupName,
        pickup_date: slot.date,
        pickup_time: slot.time,
        expected_package_count: providerShipmentIds.length,
      },
    });
    return { scheduledAt: slot.iso };
  },

  /** Packing slip (shipping label) PDF. Delhivery returns one link per waybill, so only single labels have a URL. */
  async getLabelUrl(providerShipmentIds) {
    if (providerShipmentIds.length !== 1) return null; // batches are merged by lib/shipping/service
    const json = await request<{ packages?: unknown[] }>(ENDPOINTS.packingSlip, {
      query: { wbns: providerShipmentIds[0]!, pdf: 'true' },
    });
    const pkg = (json.packages ?? []).filter(isRecord)[0];
    return str(pkg?.pdf_download_link);
  },

  async getManifestUrl() {
    return null; // Delhivery has no manifest document API; the pickup request is the hand-over record
  },

  async track(awb): Promise<TrackingResult | null> {
    const json = await request<{ ShipmentData?: unknown[] }>(ENDPOINTS.track, { query: { waybill: awb } });
    const first = (json.ShipmentData ?? []).filter(isRecord)[0];
    const shipment = isRecord(first?.Shipment) ? first.Shipment : null;
    if (!shipment) return null;
    const status = isRecord(shipment.Status) ? shipment.Status : {};
    const events = (Array.isArray(shipment.Scans) ? shipment.Scans : [])
      .filter(isRecord)
      .map((scan) => (isRecord(scan.ScanDetail) ? scan.ScanDetail : scan))
      .map((scan): TrackingEvent => ({
        at: toIso(scan.ScanDateTime ?? scan.StatusDateTime),
        status: str(scan.Scan) ?? '',
        location: str(scan.ScannedLocation),
        description: str(scan.Instructions),
      }))
      .sort((a, b) => a.at.localeCompare(b.at));
    return {
      status: normalizeDelhiveryStatus(status.StatusType, status.Status, status.Instructions),
      events,
      trackingUrl: `https://www.delhivery.com/track-v2/package/${awb}`,
    };
  },

  async cancel(awb) {
    try {
      await request<unknown>(ENDPOINTS.edit, {
        method: 'POST',
        json: { waybill: awb, cancellation: 'true' },
      });
      return true;
    } catch (error) {
      console.error('[delhivery] cancel failed', error);
      return false;
    }
  },

  /**
   * Scan push ("webhook") – enabled by Delhivery support for your account. Ask them to send
   * our shared secret as `x-api-key: <DELHIVERY_WEBHOOK_TOKEN>` (or `Authorization: Token …`).
   */
  async parseWebhook(headers, rawBody): Promise<ParsedWebhook | null> {
    const expected = serverEnv().DELHIVERY_WEBHOOK_TOKEN;
    const received =
      headers.get('x-api-key') ??
      headers
        .get('authorization')
        ?.replace(/^(token|bearer)\s+/i, '')
        .trim() ??
      null;
    if (!expected || !received || !safeEqual(received, expected)) return null;
    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return null;
    }
    const shipment = isRecord(body) && isRecord(body.Shipment) ? body.Shipment : null;
    const awb = str(shipment?.AWB);
    const status = shipment && isRecord(shipment.Status) ? shipment.Status : null;
    if (!awb || !status) return null;
    const label = str(status.Status) ?? '';
    const normalized = normalizeDelhiveryStatus(status.StatusType, label, status.Instructions);
    const at = toIso(status.StatusDateTime);
    return {
      eventId: sha256(`${awb}|${str(status.StatusType) ?? ''}|${label}|${str(status.StatusDateTime) ?? at}`),
      awb,
      status: normalized,
      event: {
        at,
        status: label,
        location: str(status.StatusLocation),
        description: str(status.Instructions) ?? label,
      },
      reason:
        normalized === 'delivery_failed' || normalized === 'rto_initiated'
          ? (str(status.Instructions) ?? label)
          : null,
    };
  },
};
