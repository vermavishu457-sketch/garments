/**
 * Shipping charge rules (pure, unit-tested). Admin edits them in
 * Admin → Settings → Shipping: free shipping above ₹X, flat or weight-based,
 * state-wise zones, COD availability and pincode blocks.
 */
import { round2 } from '@/lib/utils';

export type ShippingSettings = {
  mode: 'flat' | 'weight';
  flat_rate: number;
  free_above: number | null;
  cod_enabled: boolean;
  cod_fee: number;
  cod_max_order: number;
  default_eta_min_days: number;
  default_eta_max_days: number;
  dispatch_days: number;
};

export type ShippingZone = {
  id: string;
  name: string;
  states: string[];
  base_rate: number;
  per_500g_rate: number;
  free_above: number | null;
  cod_available: boolean;
  eta_min_days: number;
  eta_max_days: number;
  is_active: boolean;
};

export type PincodeRule = { cod_blocked: boolean; delivery_blocked: boolean } | null;

export type ShippingQuoteInput = {
  settings: ShippingSettings;
  zones: ShippingZone[];
  state: string | null;
  weightGrams: number;
  /** items value after discount, customer-facing */
  orderValue: number;
  pincodeRule?: PincodeRule;
  couponFreeShipping?: boolean;
};

export type ShippingQuote = {
  serviceable: boolean;
  charge: number;
  isFree: boolean;
  freeAbove: number | null;
  zone: string | null;
  etaMinDays: number;
  etaMaxDays: number;
  cod: { available: boolean; fee: number; reason?: 'disabled' | 'limit' | 'zone' | 'pincode' };
};

export function findZone(zones: ShippingZone[], state: string | null): ShippingZone | null {
  const active = zones.filter((z) => z.is_active);
  const needle = state?.trim().toLowerCase();
  const match = needle ? active.find((z) => z.states.some((s) => s.toLowerCase() === needle)) : undefined;
  // a zone with no states is the "rest of India" fallback
  return match ?? active.find((z) => z.states.length === 0) ?? null;
}

export function quoteShipping(input: ShippingQuoteInput): ShippingQuote {
  const { settings } = input;
  const zone = findZone(input.zones, input.state);
  const freeAbove = zone?.free_above ?? settings.free_above;
  const etaMinDays = (zone?.eta_min_days ?? settings.default_eta_min_days) + settings.dispatch_days;
  const etaMaxDays = (zone?.eta_max_days ?? settings.default_eta_max_days) + settings.dispatch_days;

  let cod: ShippingQuote['cod'] = { available: true, fee: settings.cod_fee };
  if (!settings.cod_enabled) cod = { available: false, fee: 0, reason: 'disabled' };
  else if (input.pincodeRule?.cod_blocked) cod = { available: false, fee: 0, reason: 'pincode' };
  else if (zone && !zone.cod_available) cod = { available: false, fee: 0, reason: 'zone' };
  else if (input.orderValue > settings.cod_max_order) cod = { available: false, fee: 0, reason: 'limit' };

  if (input.pincodeRule?.delivery_blocked) {
    return {
      serviceable: false,
      charge: 0,
      isFree: false,
      freeAbove,
      zone: zone?.name ?? null,
      etaMinDays,
      etaMaxDays,
      cod: { available: false, fee: 0, reason: 'pincode' },
    };
  }

  let charge: number;
  if (settings.mode === 'weight' && zone) {
    const slabs = Math.max(1, Math.ceil(input.weightGrams / 500));
    charge = Number(zone.base_rate) + (slabs - 1) * Number(zone.per_500g_rate);
  } else if (zone && settings.mode === 'flat' && Number(zone.base_rate) > 0) {
    charge = Number(zone.base_rate);
  } else {
    charge = settings.flat_rate;
  }

  const isFree = Boolean(input.couponFreeShipping) || (freeAbove !== null && input.orderValue >= freeAbove);
  return {
    serviceable: true,
    charge: isFree ? 0 : round2(charge),
    isFree,
    freeAbove,
    zone: zone?.name ?? null,
    etaMinDays,
    etaMaxDays,
    cod,
  };
}

/** Estimated delivery date range from today (IST), skipping nothing – shown as an estimate. */
export function estimateDeliveryDates(
  etaMinDays: number,
  etaMaxDays: number,
  from: Date = new Date(),
): { min: Date; max: Date } {
  const day = 24 * 60 * 60 * 1000;
  return {
    min: new Date(from.getTime() + etaMinDays * day),
    max: new Date(from.getTime() + etaMaxDays * day),
  };
}
