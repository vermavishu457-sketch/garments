import { customerCredentials, isDesktopProject } from '../support/env';
import {
  acceptQuotationAndGetOrder,
  adminOpenQuote,
  adminSendQuotation,
  currentTimelineStep,
  customerOpenQuote,
  openAccountOrder,
  orderStatusLine,
  QUOTE_NUMBER,
  STATUS,
  submitQuoteRequest,
  testBuyer,
  TIMELINE,
  type Buyer,
} from '../support/flows';
import { expect, test } from '../support/session';

/**
 * B2B journey: buyer requests a quote (RFQ) → staff prices and sends the
 * quotation → buyer accepts → it becomes an order waiting for the advance.
 * Two actors, two browser contexts. Desktop only: the staff side of the flow is
 * a desktop tool, and one run per pipeline keeps the test project tidy.
 */
test.skip(!process.env.E2E_SUPABASE, 'needs a Supabase test project');
test.describe.configure({ mode: 'serial' });

test.describe('RFQ → quotation → order', () => {
  let buyer: Buyer;
  let quoteNumber = '';
  let orderNumber = '';

  test.beforeEach(({}, testInfo) => {
    test.skip(!isDesktopProject(testInfo), 'desktop project only');
  });

  test('buyer submits a quote request from /bulk-order', async ({ customerPage }) => {
    buyer = testBuyer(customerCredentials().email);
    quoteNumber = await submitQuoteRequest(customerPage, buyer);
    expect(quoteNumber).toMatch(QUOTE_NUMBER);

    // It shows up in the buyer's account straight away, waiting for the sales team.
    await customerOpenQuote(customerPage, quoteNumber);
    await expect(customerPage.getByRole('main').getByText(STATUS.quoteReceived).first()).toBeVisible();
  });

  test('staff see the request with the buyer details and send a quotation', async ({ adminPage }) => {
    test.skip(!quoteNumber, 'depends on the quote request');
    await adminOpenQuote(adminPage, quoteNumber);
    // the size × colour quantities the buyer typed reach the sales team as a grid
    await expect(
      adminPage.getByRole('table', { name: /Quantities by colour and size/i }).first(),
    ).toBeVisible();

    await adminSendQuotation(adminPage, quoteNumber);
  });

  test('buyer sees the quotation with GST and advance terms, and accepts it', async ({
    customerPage,
    adminPage,
  }) => {
    test.skip(!quoteNumber, 'depends on the quotation');
    await customerOpenQuote(customerPage, quoteNumber);
    const quote = customerPage.getByRole('main');
    await expect(quote.getByText(STATUS.quoteSent).first()).toBeVisible();
    // a written quotation: price, tax and payment terms are spelled out
    await expect(quote.getByText(/₹\s?[\d,]+/).first()).toBeVisible();
    await expect(quote.getByText(/GST/).first()).toBeVisible();
    await expect(quote.getByText(/advance|एडवांस/i).first()).toBeVisible();

    orderNumber = await acceptQuotationAndGetOrder(customerPage, adminPage, quoteNumber, buyer);
    expect(orderNumber).toMatch(/^ORD-\d{4}-\d{5}$/);
  });

  test('the order waits for the advance payment and the quote is locked', async ({
    customerPage,
    adminPage,
  }) => {
    test.skip(!orderNumber, 'depends on the accepted quotation');
    await customerPage.goto(`/order/${orderNumber}`);
    // not paid yet: production starts only after the advance is received and verified
    await expect(orderStatusLine(customerPage, orderNumber)).toContainText(STATUS.awaitingPayment);
    await expect(customerPage.getByRole('main').locator('a[href*="/checkout/pay/"]').first()).toBeVisible();

    await openAccountOrder(customerPage, orderNumber);
    await expect(currentTimelineStep(customerPage.getByRole('main'))).toHaveText(TIMELINE.placed);

    // the quotation can no longer be edited once it is an order
    await adminOpenQuote(adminPage, quoteNumber);
    await expect(adminPage.getByText(/converted to an order/i).first()).toBeVisible();
    await expect(
      adminPage.getByRole('button', { name: /^Send (to buyer|revised quotation)$/ }),
    ).toBeDisabled();
    await expect(adminPage.getByText(orderNumber).first()).toBeVisible();
  });
});
