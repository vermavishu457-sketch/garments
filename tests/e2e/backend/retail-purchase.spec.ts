import { customerCredentials, PAYMENT_CONFIRM_TIMEOUT_MS } from '../support/env';
import {
  addRetailProductToCart,
  currentTimelineStep,
  openAccountOrder,
  ORDER_NUMBER,
  orderStatusLine,
  placeOrderFromCart,
  STATUS,
  testBuyer,
  TIMELINE,
} from '../support/flows';
import { expectAfterReload } from '../support/navigation';
import { completeRazorpayTestPayment, RAZORPAY_FRAME } from '../support/razorpay';
import { expect, test } from '../support/session';

/**
 * D2C purchase paid with Razorpay TEST MODE.
 *
 * Needs: the seeded demo catalog (`npm run db:seed`, which also restores demo
 * stock), `rzp_test_…` keys, and Razorpay able to reach the app: after the
 * success callback our server confirms the payment with Razorpay; the signed
 * webhook (or /api/cron/reconcile-payments) covers the case where the browser
 * never comes back. An order is never marked paid on the browser's word alone.
 * Runs on both projects: phones are the main retail device.
 */
test.skip(!process.env.E2E_SUPABASE, 'needs a Supabase test project');
test.describe.configure({ mode: 'serial' });

test('customer buys a single piece and the order is confirmed after payment', async ({
  customerPage: page,
}) => {
  test.setTimeout(PAYMENT_CONFIRM_TIMEOUT_MS + 180_000);
  const buyer = testBuyer(customerCredentials().email);

  const productName = await test.step('add a product to the cart', () => addRetailProductToCart(page));

  await test.step('checkout: address, pay online, place the order', async () => {
    await placeOrderFromCart(page, buyer, productName, 'razorpay');
    // Razorpay Checkout opens over our checkout page — the order now exists, unpaid.
    await expect(page.locator(RAZORPAY_FRAME), 'Razorpay checkout should open').toBeVisible({
      timeout: 30_000,
    });
  });

  await test.step('pay in the Razorpay test checkout', async () => {
    await completeRazorpayTestPayment(page, buyer.phone);
  });

  const orderNumber = await test.step('we land on our order page once the payment is confirmed', async () => {
    // "Confirming your payment…" → our server checks with Razorpay → order confirmation page
    await expect(page).toHaveURL(/\/order\/ORD-\d{4}-\d{5}/, { timeout: PAYMENT_CONFIRM_TIMEOUT_MS });
    const number = ORDER_NUMBER.exec(page.url())![0];
    await expect(page.getByRole('main').getByText(productName).first()).toBeVisible();
    // Polled with reloads: if the bank is slow, the status flips when the webhook / reconcile job lands.
    await expectAfterReload(
      page,
      async () => {
        await expect(orderStatusLine(page, number)).toContainText(STATUS.paid, { timeout: 3_000 });
      },
      {
        timeout: PAYMENT_CONFIRM_TIMEOUT_MS,
        message: 'order should be confirmed after the Razorpay payment',
      },
    );
    await expect(orderStatusLine(page, number)).not.toContainText(STATUS.awaitingPayment);
    // nothing left to pay → no link to the payment page
    await expect(page.getByRole('main').locator('a[href*="/checkout/pay/"]')).toHaveCount(0);
    return number;
  });

  await test.step('the order is in the account, past the payment step', async () => {
    expect(await openAccountOrder(page, orderNumber)).toBe(orderNumber);
    const detail = page.getByRole('main');
    await expect(detail.getByText(productName).first()).toBeVisible();
    await expect(currentTimelineStep(detail)).toHaveText(TIMELINE.confirmedOrLater);
  });

  await test.step('the cart is empty again', async () => {
    await page.goto('/cart');
    await expect(page.getByRole('main').getByText(productName)).toHaveCount(0);
  });
});

test('leaving the Razorpay checkout without paying leaves the order unpaid and payable later', async ({
  customerPage: page,
}) => {
  test.setTimeout(180_000);
  const buyer = testBuyer(customerCredentials().email);
  const productName = await addRetailProductToCart(page);
  await placeOrderFromCart(page, buyer, productName, 'razorpay');
  await expect(page.locator(RAZORPAY_FRAME), 'Razorpay checkout should open').toBeVisible({
    timeout: 30_000,
  });

  // Walk away without paying (no gateway interaction): the newest order in the account is ours.
  const orderNumber = await openAccountOrder(page);
  const detail = page.getByRole('main');
  await expect(detail.getByText(productName).first()).toBeVisible();
  // still on the first step — nothing was paid, so nothing is confirmed
  await expect(currentTimelineStep(detail)).toHaveText(TIMELINE.placed);

  await page.goto(`/order/${orderNumber}`);
  await expect(orderStatusLine(page, orderNumber)).toContainText(STATUS.awaitingPayment);
  // the customer can come back and pay: the order page links to the payment page
  const pay = page.getByRole('main').locator('a[href*="/checkout/pay/"]').first();
  await expect(pay).toBeVisible();
  await pay.click();
  await expect(page).toHaveURL(/\/checkout\/pay\//);
  await expect(orderStatusLine(page, orderNumber)).toContainText(STATUS.awaitingPayment);
});
