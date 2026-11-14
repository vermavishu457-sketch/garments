import { expect, type Page } from '@playwright/test';

/**
 * Razorpay Standard Checkout in TEST MODE.
 *
 * Requirements (see docs/TESTING.md):
 *   · NEXT_PUBLIC_RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are `rzp_test_…` keys.
 *   · The webhook (/api/webhooks/razorpay) must be reachable by Razorpay, i.e.
 *     run against a deployed preview (E2E_BASE_URL) or a tunnel. Without it the
 *     order is confirmed later by /api/cron/reconcile-payments instead.
 *
 * Test instruments documented by Razorpay (no real money moves):
 *   · UPI ID   success@razorpay   → payment succeeds   (failure@razorpay → fails)
 *   · Card     4111 1111 1111 1111, any future expiry, any CVV, then "Success" on the mock bank page
 *
 * The widget below lives in an iframe served by Razorpay and its markup is NOT
 * ours — it changes without notice. Everything specific to it is kept in this
 * one function, uses visible text only, and the specs assert on OUR pages
 * before and after it.
 */
export const RAZORPAY_FRAME = 'iframe.razorpay-checkout-frame';

export const RAZORPAY_TEST_UPI_SUCCESS = 'success@razorpay';

export async function completeRazorpayTestPayment(page: Page, contactPhone: string): Promise<void> {
  await expect(page.locator(RAZORPAY_FRAME), 'Razorpay checkout should open').toBeVisible({
    timeout: 30_000,
  });
  const checkout = page.frameLocator(RAZORPAY_FRAME).first();

  // Step 0 – contact details. Skipped by Razorpay when our checkout prefills phone + e-mail.
  const upiOption = checkout.getByText(/^UPI\b/).first();
  const contact = checkout.locator('input[type="tel"]').first();
  await expect(upiOption.or(contact).first()).toBeVisible({ timeout: 30_000 });
  if (!(await upiOption.isVisible())) {
    await contact.fill(contactPhone);
    await checkout
      .getByRole('button', { name: /continue|proceed/i })
      .first()
      .click();
  }

  // Step 1 – pay by UPI ID with the always-successful test handle.
  await upiOption.click();
  const upiId = checkout.getByPlaceholder(/@|upi id/i).first();
  await upiId.fill(RAZORPAY_TEST_UPI_SUCCESS);
  await checkout
    .getByRole('button', { name: /pay|verify/i })
    .last()
    .click();

  // Razorpay closes its iframe and calls our handler once the test payment is authorised.
  await expect(page.locator(RAZORPAY_FRAME), 'Razorpay checkout should close after paying').toBeHidden({
    timeout: 60_000,
  });
}
