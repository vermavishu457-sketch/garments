'use server';

import { rateLimit } from '@/lib/security/rate-limit';
import { fail, ok, type ActionResult } from '@/lib/utils';
import { PINCODE_REGEX } from '@/lib/validation/india';
import { getShippingConfig } from './config';
import { lookupPincode } from './pincode';
import { estimateDeliveryDates, quoteShipping } from './rules';

/** CONTRACT (implemented by the checkout/shipping module; used by the product page pincode check). */
export type PincodeCheck = {
  serviceable: boolean;
  city: string | null;
  state: string | null;
  /** shipping charge the customer pays (₹, GST-inclusive) */
  charge: number;
  isFree: boolean;
  freeAbove: number | null;
  codAvailable: boolean;
  /** ISO dates of the estimated delivery window */
  etaMin: string;
  etaMax: string;
};

const clamp = (value: unknown, min: number, max: number, fallback: number): number => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
};

/**
 * "Can you deliver to my PIN code, what does it cost and when?" – PIN lookup +
 * our shipping rules + the courier's serviceability (when a courier is connected).
 * Works in demo mode too (global shipping settings only).
 */
export async function checkPincodeAction(
  pincode: string,
  options?: { orderValue?: number; weightGrams?: number; madeToOrderDays?: number },
): Promise<ActionResult<PincodeCheck>> {
  try {
    const pin = String(pincode ?? '').trim();
    if (!PINCODE_REGEX.test(pin)) return fail('Enter a valid 6-digit PIN code');
    const limited = await rateLimit('pincode', { max: 30, windowSeconds: 60 });
    if (!limited.ok) return fail('Too many requests. Please try again in a minute.');

    const orderValue = clamp(options?.orderValue, 0, 10_000_000, 0);
    const weightGrams = clamp(options?.weightGrams, 1, 500_000, 500);
    const extraDays = Math.round(clamp(options?.madeToOrderDays, 0, 120, 0));

    const [config, lookup] = await Promise.all([getShippingConfig(), lookupPincode(pin)]);
    const quote = quoteShipping({
      settings: config.settings,
      zones: config.zones,
      state: lookup.state,
      weightGrams,
      orderValue,
      pincodeRule: lookup.rule,
    });
    const eta = estimateDeliveryDates(quote.etaMinDays + extraDays, quote.etaMaxDays + extraDays);

    return ok({
      // an unknown PIN (no state from any source) is treated as not serviceable
      serviceable: quote.serviceable && lookup.state !== null && (lookup.courier?.serviceable ?? true),
      city: lookup.city,
      state: lookup.state,
      charge: quote.charge,
      isFree: quote.isFree,
      freeAbove: quote.freeAbove,
      codAvailable: quote.cod.available && (lookup.courier?.codAvailable ?? true),
      etaMin: eta.min.toISOString(),
      etaMax: eta.max.toISOString(),
    });
  } catch (error) {
    console.error('[shipping] pincode check failed', error);
    return fail('We could not check this PIN code. Please try again.');
  }
}
