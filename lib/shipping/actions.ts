'use server';

import { fail, type ActionResult } from '@/lib/utils';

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

export async function checkPincodeAction(
  _pincode: string,
  _options?: { orderValue?: number; weightGrams?: number; madeToOrderDays?: number },
): Promise<ActionResult<PincodeCheck>> {
  return fail('Not available yet.');
}
