import { customerCredentials, isDesktopProject, runId } from '../support/env';
import {
  adminVerifyPayment,
  createOrderFromQuote,
  currentTimelineStep,
  openAccountOrder,
  orderStatusLine,
  STATUS,
  submitBankTransferProof,
  testBuyer,
  TIMELINE,
} from '../support/flows';
import { expectAfterReload } from '../support/navigation';
import { expect, test } from '../support/session';

/**
 * Manual payment (NEFT / RTGS / UPI to the bank account) for a bulk order:
 * buyer submits UTR + proof → order shows "Verifying payment" → staff verify it
 * on Admin → Payments → order is confirmed. Until staff verify, nothing is
 * counted as paid: a typed UTR is a claim, not money.
 */
test.skip(!process.env.E2E_SUPABASE, 'needs a Supabase test project');

test('bank transfer is only counted after staff verify it', async ({ customerPage, adminPage }, testInfo) => {
  test.skip(!isDesktopProject(testInfo), 'desktop project only');
  test.setTimeout(240_000);

  const buyer = testBuyer(customerCredentials().email);
  // 16–22 alphanumerics like a real NEFT/RTGS reference; unique so the "one UTR, one payment" index never collides
  const utr = `E2EUTR${runId().toUpperCase()}${Date.now()}`.slice(0, 22);

  const { orderNumber } = await test.step('an accepted quotation becomes an order', () =>
    createOrderFromQuote(customerPage, adminPage, buyer));

  await test.step('buyer submits the UTR and a proof image', async () => {
    await submitBankTransferProof(customerPage, orderNumber, utr);
    // back on the order page: the claim is recorded, but it is not money yet
    await expect(orderStatusLine(customerPage, orderNumber)).toContainText(STATUS.verifyingPayment);
    await expect(orderStatusLine(customerPage, orderNumber)).not.toContainText(STATUS.paid);

    await openAccountOrder(customerPage, orderNumber);
    // still on the first step of the timeline: production has not been released
    await expect(currentTimelineStep(customerPage.getByRole('main'))).toHaveText(TIMELINE.placed);
  });

  await test.step('staff find it in "Payments to verify" and verify it', async () => {
    await adminVerifyPayment(adminPage, utr);
  });

  await test.step('the order is confirmed for the buyer', async () => {
    await customerPage.goto(`/order/${orderNumber}`);
    await expectAfterReload(
      customerPage,
      async () => {
        await expect(orderStatusLine(customerPage, orderNumber)).toContainText(STATUS.paid, {
          timeout: 3_000,
        });
      },
      { timeout: 60_000, message: 'order should be confirmed after the payment is verified' },
    );
    await expect(orderStatusLine(customerPage, orderNumber)).not.toContainText(STATUS.verifyingPayment);

    await openAccountOrder(customerPage, orderNumber);
    await expect(currentTimelineStep(customerPage.getByRole('main'))).toHaveText(TIMELINE.confirmedOrLater);
  });

  await test.step('staff see the verified payment on the order', async () => {
    await adminPage.goto(`/admin/orders?q=${encodeURIComponent(orderNumber)}`);
    await adminPage.getByRole('link', { name: orderNumber }).first().click();
    await expect(adminPage.getByText(utr).first()).toBeVisible();
    await expect(adminPage.getByText(/Confirmed|In production/).first()).toBeVisible();
  });
});
