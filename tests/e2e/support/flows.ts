import { expect, type Locator, type Page } from '@playwright/test';
import { PRODUCT_PATH, runId, testPhone } from './env';
import { acceptDialogs, chooseOption, choice, fillIfEmpty, TINY_PNG, waitForBotTimer } from './forms';
import { expectAfterReload } from './navigation';

/**
 * Building blocks shared by the backend specs. Each function is one step a real
 * person performs, written against roles and visible wording where the wording is
 * stable, and against form field names where it is the server action's contract.
 */

export const ORDER_NUMBER = /ORD-\d{4}-\d{5}/;
export const QUOTE_NUMBER = /QT-\d{4}-\d{5}/;

/**
 * Customer-facing wording.
 *   STATUS   → the status pill (ORDER_STATUS_LABELS / quote status labels)
 *   TIMELINE → the progress steps on the account order page (messages: account.order.steps)
 */
export const STATUS = {
  awaitingPayment: /Awaiting payment|भुगतान बाकी/,
  verifyingPayment: /Verifying payment|भुगतान की जाँच/,
  // states an order can be in once its payment is recorded
  paid: /Confirmed|Packed|In production|ऑर्डर कन्फ़र्म|पैक हो गया|उत्पादन में/,
  quoteSent: /Quotation sent|कोटेशन भेजा गया/,
  quoteReceived: /Request received|In review|preparing your quotation/i,
  quoteAccepted: /Accepted|Order placed|Order \S+ created|स्वीकृत|ऑर्डर/,
} as const;

export const TIMELINE = {
  /** first step: the order exists but is not confirmed (unpaid, or payment being verified) */
  placed: /Order placed/,
  confirmedOrLater: /Confirmed|In production|Quality check|Packed|Dispatched/,
} as const;

export type Buyer = {
  name: string;
  phone: string;
  email: string;
  business: string;
  line1: string;
  city: string;
  state: string;
  pincode: string;
};

export function testBuyer(email: string): Buyer {
  const id = runId();
  return {
    name: `E2E Buyer ${id}`,
    phone: testPhone(),
    email,
    business: `E2E Traders ${id}`,
    line1: '12 Test Market Road',
    city: 'Ludhiana',
    state: 'Punjab',
    pincode: '141001',
  };
}

async function firstMatch(page: Page, pattern: RegExp, timeout = 30_000): Promise<string> {
  const node = page.getByText(pattern).first();
  await expect(node, `text matching ${pattern}`).toBeVisible({ timeout });
  const match = pattern.exec((await node.textContent()) ?? '');
  expect(match, `text matching ${pattern}`).not.toBeNull();
  return match![0];
}

/**
 * The line under the title of the public order page (/order/<number>) and the
 * payment page (/checkout/pay/<id>): "Order number ORD-… · date · <status pill>".
 * Scoped this tightly because status words also appear in running text.
 */
export function orderStatusLine(page: Page, orderNumber: string): Locator {
  return page.getByRole('main').locator('header p').filter({ hasText: orderNumber }).last();
}

/**
 * The step the progress timeline on the ACCOUNT order page marks as current
 * (components/orders/OrderTimeline: `<li aria-current="step">`). The timeline lists
 * every step, so "Confirmed" is on screen even for an unpaid order — only the
 * current step says where the order really is.
 */
export function currentTimelineStep(scope: Page | Locator): Locator {
  return scope.locator('li[aria-current="step"]').first();
}

/** Open an order from the customer's order list (newest first) and return its number. */
export async function openAccountOrder(customer: Page, orderNumber?: string): Promise<string> {
  await customer.goto('/account/orders');
  const link = customer
    .getByRole('main')
    .getByRole('link', { name: orderNumber ? new RegExp(orderNumber) : ORDER_NUMBER })
    .first();
  const number = ORDER_NUMBER.exec((await link.textContent()) ?? '')?.[0];
  expect(number, 'order number in the account order list').toBeTruthy();
  await link.click();
  await expect(customer).toHaveURL(/\/account\/orders\/[0-9a-f-]{36}/);
  return number!;
}

/* ------------------------------------------------------------------ retail */

/** Fills whichever address / contact fields the current screen shows and leaves pre-filled ones alone. */
export async function fillContactAndAddress(scope: Page | Locator, buyer: Buyer): Promise<void> {
  await fillIfEmpty(scope, /^(your |full )?name|contact (person|name)|नाम/i, buyer.name);
  await fillIfEmpty(scope, /phone|mobile|whatsapp|मोबाइल|फ़ोन/i, buyer.phone);
  await fillIfEmpty(scope, /e-?mail|ईमेल/i, buyer.email);
  await fillIfEmpty(scope, /business name|company name|shop name|व्यवसाय|दुकान/i, buyer.business);
  await fillIfEmpty(scope, /address line 1|house|street|flat|^address|पता/i, buyer.line1);
  await fillIfEmpty(scope, /city|शहर/i, buyer.city);
  await fillIfEmpty(scope, /pin ?code|पिन/i, buyer.pincode);
  await chooseOption(scope, /state|राज्य/i, new RegExp(`^${buyer.state}$`));
}

/**
 * Product page → choose the retail (single piece) mode, a colour and a size → add to cart.
 * Proves the header cart badge updates (HeaderActions listens for the cart event).
 */
export async function addRetailProductToCart(page: Page, path: string = PRODUCT_PATH): Promise<string> {
  await page.goto(path);
  const main = page.getByRole('main');
  const productName = ((await main.getByRole('heading', { level: 1 }).textContent()) ?? '').trim();
  expect(productName).not.toBe('');

  // Buy box (components/catalog/product): retail tab → colour and size radios → "Add to cart".
  // Retried as a whole: these are client islands, so early clicks can land before hydration.
  const retail = choice(main, /buy for myself|retail|single piece|रिटेल|एक पीस/i);
  const colour = main.getByRole('radio', { name: /^black$/i }).first();
  const size = main.getByRole('radio', { name: 'M', exact: true }).first();
  await expect(async () => {
    if ((await retail.isVisible()) && (await retail.getAttribute('aria-selected')) === 'false')
      await retail.click();
    // Demo catalog: colours Black/White/Navy…, sizes S–XXL. Pick a common combination when offered.
    if (await colour.isVisible()) {
      await colour.click();
      await expect(colour).toHaveAttribute('aria-checked', 'true', { timeout: 1_000 });
    }
    if (await size.isVisible()) {
      await size.click();
      await expect(size).toHaveAttribute('aria-checked', 'true', { timeout: 1_000 });
    }
  }, 'choose colour and size').toPass({ timeout: 20_000 });

  await main
    .getByRole('button', { name: /^add to (cart|bag)$|कार्ट में (जोड़ें|डालें)/i })
    .first()
    .click();
  await expect(
    page.getByRole('banner').getByRole('link', { name: /(cart|कार्ट) \(\d+\)/i }),
    'header cart badge should show the new item',
  ).toBeVisible();
  return productName;
}

/**
 * Cart → "Proceed to checkout" → contact + delivery address → payment method → place the order
 * (components/checkout/CheckoutForm, a single-page form).
 *
 * Fields are addressed by their form names (`name`, `phone`, `pincode`, …,
 * `payment_method`): they are the contract of the place-order server action and
 * identical in English and Hindi. A customer with a saved address gets it
 * pre-selected (hidden inputs), in which case there is nothing to type.
 *
 * With `razorpay` the Razorpay checkout opens on top of this page; with
 * `bank_transfer` the browser moves on to the payment page.
 */
export async function placeOrderFromCart(
  page: Page,
  buyer: Buyer,
  productName: string,
  method: 'razorpay' | 'bank_transfer' = 'razorpay',
): Promise<void> {
  await page.goto('/cart');
  const cart = page.getByRole('main');
  await expect(cart.getByText(productName).first(), 'cart line item').toBeVisible();
  await cart
    .getByRole('link', { name: /checkout|चेकआउट/i })
    .first()
    .click();
  await expect(page).toHaveURL(/\/checkout$/);

  const form = page.locator('form').filter({ has: page.locator('input[name="payment_method"]') });
  await expect(form).toBeVisible();
  const openedAt = Date.now();

  const typeIfEmpty = async (name: string, value: string) => {
    const input = form.locator(`input[name="${name}"]:visible`).first();
    if ((await input.count()) > 0 && (await input.inputValue()) === '') await input.fill(value);
  };
  // Retried: a controlled React form drops anything typed before hydration; a second pass refills it.
  await expect(async () => {
    await typeIfEmpty('email', buyer.email);
    await typeIfEmpty('name', buyer.name);
    await typeIfEmpty('phone', buyer.phone);
    await typeIfEmpty('pincode', buyer.pincode); // also triggers the serviceability check
    const state = form.locator('select[name="state"]:visible').first();
    if ((await state.count()) > 0 && (await state.inputValue()) === '')
      await state.selectOption({ label: buyer.state });
    await typeIfEmpty('line1', buyer.line1);
    await typeIfEmpty('city', buyer.city);
    // every required field holds a value (typed here, or carried by a saved address)
    for (const name of ['name', 'phone', 'pincode', 'line1', 'city', 'state']) {
      await expect(form.locator(`[name="${name}"]`).first()).not.toHaveValue('', { timeout: 1_000 });
    }
  }, 'fill the delivery details').toPass({ timeout: 20_000 });

  await form.locator(`input[name="payment_method"][value="${method}"]`).check();
  await waitForBotTimer(openedAt);
  // the button is disabled while totals for the chosen pincode / payment method are recalculated
  const place = form.locator('button[type="submit"]').last();
  await expect(place).toBeEnabled({ timeout: 20_000 });
  await place.click();
}

/* --------------------------------------------------------------------- RFQ */

const WIZARD_NEXT = /^(continue|next|आगे|जारी रखें)/i;
const WIZARD_SUBMIT = /send (quote )?request|submit|request (a |my )?quot|भेजें/i;

/**
 * Fills the multi-step "Request a quote" wizard on /bulk-order#quote
 * (components/blocks/quote-form/QuoteWizard) and returns the request number
 * shown on the confirmation (QT-YYYY-NNNNN).
 *
 * Steps: your details → products (search the catalog, "Add <name>") → quantity
 * per size and colour → customization → delivery → review → "Send quote request".
 * The loop fills whatever the current step shows and presses Continue, so it
 * does not depend on the number or order of steps. Optional steps keep their defaults.
 */
export async function submitQuoteRequest(page: Page, buyer: Buyer): Promise<string> {
  await page.goto('/bulk-order#quote');
  const form = page.locator('#quote');
  await expect(form, 'quote form section (#quote)').toBeVisible();
  const openedAt = Date.now();

  for (let step = 0; step < 10; step++) {
    // your details
    await fillContactAndAddress(form, buyer);
    await chooseOption(form, /type of business|business type|व्यवसाय का प्रकार/i, /retail|रिटेल/i);

    // products: search the catalog and add one (skipped once something is selected)
    const search = form.getByRole('searchbox').first();
    const selected = form.getByRole('button', { name: /^(remove|हटाएँ) /i });
    if ((await search.isVisible()) && (await selected.count()) === 0) {
      await search.fill('Classic Crew Neck');
      await form
        .getByRole('button', { name: /^Add .*Crew Neck/i })
        .first()
        .click();
      await expect(selected.first(), 'product added to the request').toBeVisible();
    }

    // quantities: 40 pieces in the first six size/colour cells = 240, above the demo MOQ of 100
    const cells = form.getByRole('spinbutton', { name: /^Quantity for /i });
    const count = Math.min(await cells.count(), 6);
    for (let i = 0; i < count; i++) {
      const cell = cells.nth(i);
      if ((await cell.isVisible()) && ['', '0'].includes(await cell.inputValue())) await cell.fill('40');
    }

    // delivery / notes (optional; marks the request as a test for the sales team)
    await fillIfEmpty(form, /anything else|notes|टिप्पणी/i, 'Automated E2E quote request. Please ignore.');

    const submit = form.getByRole('button', { name: WIZARD_SUBMIT }).first();
    if (await submit.isVisible()) {
      await waitForBotTimer(openedAt);
      await submit.click();
      break;
    }
    await form.getByRole('button', { name: WIZARD_NEXT }).first().click();
  }
  return firstMatch(page, QUOTE_NUMBER);
}

/** Staff: open an RFQ from the quotes list (table view, filtered by its number). */
export async function adminOpenQuote(admin: Page, quoteNumber: string): Promise<void> {
  await admin.goto(`/admin/quotes?view=table&q=${encodeURIComponent(quoteNumber)}`);
  await admin.getByRole('link', { name: quoteNumber }).first().click();
  await expect(admin).toHaveURL(/\/admin\/quotes\/[0-9a-f-]{36}/);
  await expect(admin.getByText(quoteNumber).first()).toBeVisible();
}

/** Staff: price the RFQ (tier engine first, manual price for anything it could not price) and send it. */
export async function adminSendQuotation(admin: Page, quoteNumber: string): Promise<void> {
  acceptDialogs(admin); // "Send this quotation of ₹… to …?" is a window.confirm()
  await adminOpenQuote(admin, quoteNumber);

  const prices = admin.getByLabel(/^Line \d+ price per piece/i);
  const fromTiers = admin.getByRole('button', { name: 'Price from tiers' });
  if ((await prices.count()) === 0 && (await fromTiers.isEnabled())) await fromTiers.click();
  await expect(prices.first(), 'quotation should have at least one line').toBeVisible();
  // Lines the engine could not price (below MOQ / no tier) stay at 0 and block sending: staff type a price.
  for (let i = 0; i < (await prices.count()); i++) {
    const price = prices.nth(i);
    if (!(Number(await price.inputValue()) > 0)) await price.fill('165');
  }

  await admin
    .getByRole('button', { name: /^Send to buyer$/ })
    .first()
    .click();
  // Once sent, the same button offers a revision instead.
  await expect(admin.getByRole('button', { name: 'Send revised quotation' }), 'quotation sent').toBeVisible({
    timeout: 30_000,
  });
}

/** Buyer: open one of their quotes from the account list. */
export async function customerOpenQuote(customer: Page, quoteNumber: string): Promise<void> {
  await customer.goto('/account/quotes');
  await customer
    .getByRole('main')
    .getByRole('link', { name: new RegExp(quoteNumber) })
    .first()
    .click();
  await expect(customer.getByRole('main').getByText(quoteNumber).first()).toBeVisible();
}

/**
 * Buyer accepts the quotation: "Accept quotation" opens "Confirm your order
 * details" (delivery address + invoice details) and "Accept and continue to
 * payment" creates the order and its proforma invoice.
 * If a build leaves the conversion to staff instead, the admin "Convert to
 * order" dialog is used. Returns the order number either way.
 */
export async function acceptQuotationAndGetOrder(
  customer: Page,
  admin: Page,
  quoteNumber: string,
  buyer: Buyer,
): Promise<string> {
  acceptDialogs(customer);
  await customerOpenQuote(customer, quoteNumber);
  await expect(customer.getByText(STATUS.quoteSent).first()).toBeVisible();
  await customer
    .getByRole('button', { name: /accept quotation|^accept|स्वीकार/i })
    .first()
    .click();

  const dialog = customer.getByRole('dialog');
  await expect(dialog, '"Confirm your order details" dialog').toBeVisible();
  await fillContactAndAddress(dialog, buyer);
  await dialog
    .getByRole('button', { name: /accept and continue|confirm|स्वीकार/i })
    .first()
    .click();

  // The buyer lands on the payment step or back on the quote ("Order ORD-… created").
  // Conditional on purpose: if no order shows up for the buyer, staff convert the quote.
  const orderForBuyer = customer.getByText(ORDER_NUMBER).first();
  let created = await orderForBuyer.waitFor({ state: 'visible', timeout: 20_000 }).then(
    () => true,
    () => false,
  );
  if (!created) {
    await customerOpenQuote(customer, quoteNumber);
    created = await orderForBuyer.waitFor({ state: 'visible', timeout: 5_000 }).then(
      () => true,
      () => false,
    );
  }
  if (created) return firstMatch(customer, ORDER_NUMBER);

  acceptDialogs(admin);
  await adminOpenQuote(admin, quoteNumber);
  await admin.getByRole('button', { name: 'Convert to order' }).click();
  const convert = admin.getByRole('dialog');
  await expect(convert).toBeVisible();
  await fillContactAndAddress(convert, buyer);
  await convert.getByRole('button', { name: 'Create order' }).click();
  return firstMatch(admin, ORDER_NUMBER);
}

/** Full RFQ journey used by more than one spec: request → quotation → acceptance → order. */
export async function createOrderFromQuote(
  customer: Page,
  admin: Page,
  buyer: Buyer,
): Promise<{ quoteNumber: string; orderNumber: string }> {
  const quoteNumber = await submitQuoteRequest(customer, buyer);
  await adminSendQuotation(admin, quoteNumber);
  const orderNumber = await acceptQuotationAndGetOrder(customer, admin, quoteNumber, buyer);
  return { quoteNumber, orderNumber };
}

/* ----------------------------------------------------------- bank transfer */

/**
 * Buyer: order page → payment page → "I have paid by bank transfer / UPI" form
 * (components/checkout/BankTransferForm): UTR + proof image. The amount is
 * pre-filled with what is due. Fields are addressed by form name (server action contract).
 */
export async function submitBankTransferProof(
  customer: Page,
  orderNumber: string,
  utr: string,
): Promise<void> {
  if (!/\/checkout\/pay\//.test(customer.url())) {
    await customer.goto(`/order/${orderNumber}`);
    await customer.getByRole('main').locator('a[href*="/checkout/pay/"]').first().click();
  }
  await expect(customer).toHaveURL(/\/checkout\/pay\//);
  await expect(orderStatusLine(customer, orderNumber)).toBeVisible();

  const form = customer.locator('form').filter({ has: customer.locator('input[name="utr"]') });
  await expect(form, 'bank transfer form (needs bank details in Admin → Settings)').toBeVisible();
  // Retried: typing before hydration would be lost; the submit handler must be attached too.
  await expect(async () => {
    await form.locator('input[name="utr"]').fill(utr);
    await expect(form.locator('input[name="utr"]')).toHaveValue(utr, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await expect(form.locator('input[name="amount"]')).not.toHaveValue('');
  // Magic-byte sniffing on the server means the proof must be a real image, not just a .png name.
  await form
    .locator('input[name="proof"]')
    .setInputFiles({ name: 'payment-proof.png', mimeType: 'image/png', buffer: TINY_PNG });
  await form.locator('button[type="submit"]').click();
  // success sends the buyer back to the order page
  await expect(customer).toHaveURL(new RegExp(`/order/${orderNumber}`), { timeout: 30_000 });
}

/** Staff: find the pending transfer by its UTR on "Payments to verify" and approve it. */
export async function adminVerifyPayment(admin: Page, utr: string): Promise<void> {
  acceptDialogs(admin);
  await admin.goto('/admin/payments');
  const row = admin.getByRole('row').filter({ hasText: utr }).first();
  await expect(row, `pending payment with UTR ${utr}`).toBeVisible();
  await row.getByRole('button', { name: 'Verify', exact: true }).click();
  // Once verified it leaves the "to verify" queue (the page refreshes after the action).
  await expectAfterReload(
    admin,
    async () => {
      await expect(
        admin.getByRole('row').filter({ hasText: utr }).getByRole('button', { name: 'Verify', exact: true }),
      ).toHaveCount(0, { timeout: 2_000 });
    },
    { timeout: 30_000, message: 'payment should no longer be waiting for verification' },
  );
}
