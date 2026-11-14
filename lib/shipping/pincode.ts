import 'server-only';

import { unstable_cache } from 'next/cache';
import { serverEnv } from '@/lib/env';
import { guessStateFromPincode, STATE_NAMES } from '@/lib/india/states';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import { PINCODE_REGEX } from '@/lib/validation/india';
import { getShippingProvider, type ServiceabilityResult } from './provider';
import type { PincodeRule } from './rules';

export type PincodeLookup = {
  pincode: string;
  city: string | null;
  /** always a name from lib/india/states.ts (or null) so GST place-of-supply logic can rely on it */
  state: string | null;
  source: 'courier' | 'india-post' | 'prefix' | 'none';
  /** our own block list (Admin → Shipping → PIN code rules) */
  rule: PincodeRule;
  /** what the courier API says, when a courier is connected (null = unknown) */
  courier: { serviceable: boolean; codAvailable: boolean; etaDays: number | null } | null;
};

/** Postal / courier APIs spell a few states differently from the GST state list. */
const STATE_ALIASES: Record<string, string> = {
  'andaman & nicobar islands': 'Andaman and Nicobar Islands',
  'andaman and nicobar': 'Andaman and Nicobar Islands',
  'dadra & nagar haveli': 'Dadra and Nagar Haveli and Daman and Diu',
  'dadra and nagar haveli': 'Dadra and Nagar Haveli and Daman and Diu',
  'daman & diu': 'Dadra and Nagar Haveli and Daman and Diu',
  'daman and diu': 'Dadra and Nagar Haveli and Daman and Diu',
  'the dadra and nagar haveli and daman and diu': 'Dadra and Nagar Haveli and Daman and Diu',
  'jammu & kashmir': 'Jammu and Kashmir',
  'nct of delhi': 'Delhi',
  'new delhi': 'Delhi',
  orissa: 'Odisha',
  pondicherry: 'Puducherry',
  uttaranchal: 'Uttarakhand',
  chattisgarh: 'Chhattisgarh',
  telengana: 'Telangana',
};

export function normalizeStateName(input: string | null | undefined): string | null {
  const needle = (input ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!needle) return null;
  return STATE_NAMES.find((name) => name.toLowerCase() === needle) ?? STATE_ALIASES[needle] ?? null;
}

function titleCase(value: string): string {
  return value
    .toLowerCase()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    .trim();
}

type IndiaPostResponse = Array<{
  Status?: string;
  PostOffice?: Array<{ Name?: string; District?: string; Block?: string; State?: string }> | null;
}>;

/**
 * India Post directory (free, no key). Slow at times, so: 2.5 s timeout, and the
 * answer is cached for 30 days (a PIN code's district / state does not change).
 */
const indiaPostLookup = unstable_cache(
  async (pincode: string): Promise<{ city: string | null; state: string | null } | null> => {
    try {
      const res = await fetch(`https://api.postalpincode.in/pincode/${pincode}`, {
        signal: AbortSignal.timeout(2500),
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`India Post ${res.status}`);
      const json = (await res.json()) as IndiaPostResponse;
      const office = json[0]?.PostOffice?.[0];
      if (json[0]?.Status !== 'Success' || !office) return { city: null, state: null };
      return {
        city: office.District ? titleCase(office.District) : null,
        state: normalizeStateName(office.State),
      };
    } catch {
      // Throwing keeps a timeout out of the cache, so the next visitor retries.
      throw new Error('PINCODE_LOOKUP_UNAVAILABLE');
    }
  },
  ['pincode-india-post'],
  { revalidate: 60 * 60 * 24 * 30 },
);

export async function getPincodeRule(pincode: string): Promise<PincodeRule> {
  if (!isAdminClientConfigured()) return null;
  const { data } = await createAdminClient()
    .from('pincode_rules')
    .select('cod_blocked, delivery_blocked')
    .eq('pincode', pincode)
    .maybeSingle();
  return data ?? null;
}

/**
 * Courier serviceability for a PIN code (prepaid + COD), cached for 6 h so the live
 * checkout summary never waits on the courier API twice. Failures are not cached.
 */
const courierServiceability = unstable_cache(
  async (providerName: string, pincode: string): Promise<ServiceabilityResult | null> => {
    const provider = await getShippingProvider();
    if (!provider.automated || provider.name !== providerName) return null;
    // cod: false returns every courier; the adapters report COD support from that list
    return provider.checkServiceability({ pincode, weightGrams: 500, cod: false, orderValue: 0 });
  },
  ['courier-serviceability'],
  { revalidate: 6 * 60 * 60 },
);

/**
 * PIN code → city / state (+ our block list and the courier's serviceability).
 * Order of trust: courier API → India Post → PIN prefix guess. Never throws.
 */
export async function lookupPincode(pincode: string): Promise<PincodeLookup> {
  const result: PincodeLookup = {
    pincode,
    city: null,
    state: null,
    source: 'none',
    rule: null,
    courier: null,
  };
  if (!PINCODE_REGEX.test(pincode)) return result;

  const providerName = serverEnv().SHIPPING_PROVIDER;
  const [rule, courier] = await Promise.all([
    getPincodeRule(pincode).catch(() => null),
    providerName === 'manual'
      ? null
      : courierServiceability(providerName, pincode).catch((error: unknown) => {
          console.error('[shipping] courier serviceability check failed', error);
          return null;
        }),
  ]);
  result.rule = rule;

  if (courier) {
    result.courier = {
      serviceable: courier.serviceable,
      codAvailable: courier.codAvailable,
      etaDays: courier.etaDays ?? null,
    };
    const state = normalizeStateName(courier.state);
    if (state) {
      result.city = courier.city ? titleCase(courier.city) : null;
      result.state = state;
      result.source = 'courier';
    } else if (courier.city) {
      result.city = titleCase(courier.city);
    }
  }

  if (!result.state || !result.city) {
    const postal = await indiaPostLookup(pincode).catch(() => null);
    if (postal?.state) {
      result.state = result.state ?? postal.state;
      result.city = result.city ?? postal.city;
      if (result.source === 'none') result.source = 'india-post';
    }
  }

  if (!result.state) {
    const guess = guessStateFromPincode(pincode);
    if (guess) {
      result.state = guess;
      result.source = 'prefix';
    }
  }
  return result;
}
