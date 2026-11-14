import 'server-only';

import type { SiteSettings } from '@/lib/data/settings-schema';
import { isRazorpayConfigured } from '@/lib/payments/razorpay';
import { isValidVpa } from '@/lib/payments/upi';
import type { CheckoutPaymentMethod } from './calc';

/** "Pay to our account" needs real bank details or a UPI ID in Admin → Settings → Bank. */
export function bankTransferAvailable(bank: SiteSettings['bank']): boolean {
  return Boolean((bank.account_number && bank.ifsc) || isValidVpa(bank.upi_id));
}

/** Which payment methods this checkout may offer (COD comes from the priced checkout). */
export function paymentMethodsFor(
  settings: SiteSettings,
  codAvailable: boolean,
): Record<CheckoutPaymentMethod, boolean> {
  return {
    razorpay: isRazorpayConfigured(),
    bank_transfer: bankTransferAvailable(settings.bank),
    cod: codAvailable,
  };
}
