# Payments test checklist (Razorpay test mode, COD, bank transfer)

Run this list in **Razorpay test mode** before going live, and again after any change to checkout,
webhooks or the payment ledger. Nothing here moves real money.

## 0. How payments work on this site (read once)

| Rule                                                                                                                                                                                                                                                                                                      | Where                                                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| The order is created first with status `pending_payment`.                                                                                                                                                                                                                                                 | `lib/checkout/actions.ts → placeOrderAction`                               |
| Totals are computed on the server by one function; the browser never sends an amount.                                                                                                                                                                                                                     | `lib/checkout/pricing.ts → priceCheckout`, `lib/checkout/calc.ts`          |
| An online payment is recorded only when Razorpay itself says it is `captured`: from the signature-verified **webhook** (source of truth), from the browser callback **after** our server re-fetched the payment from the Razorpay API, or from the reconcile cron. All three use one idempotent function. | `lib/payments/reconcile.ts → recordRazorpayCapture`                        |
| `orders.amount_paid / balance_due` are derived from the `payments` table by a DB trigger.                                                                                                                                                                                                                 | migration `0004_orders.sql`                                                |
| Card / UPI / bank details are typed inside Razorpay's window. We never see or store them (webhook payloads are trimmed before they are logged).                                                                                                                                                           | `components/checkout/useRazorpay.ts`, `app/api/webhooks/razorpay/route.ts` |
| Bank transfer / UPI to our account is confirmed only by staff. COD is confirmed by a one-time code or a staff call.                                                                                                                                                                                       | `lib/payments/service.ts`, `lib/checkout/orders.ts`                        |

## 1. Setup

1. Razorpay Dashboard → switch to **Test Mode** → Account & Settings → API Keys → generate keys.
2. `.env.local`:
   ```
   NEXT_PUBLIC_RAZORPAY_KEY_ID=rzp_test_xxxxxxxx
   RAZORPAY_KEY_SECRET=xxxxxxxx
   RAZORPAY_WEBHOOK_SECRET=<a long random string you choose>
   APP_SECRET=<random, signs guest order links>
   CRON_SECRET=<random>
   ```
3. **Webhook** (Dashboard → Account & Settings → Webhooks → Add New Webhook):
   - URL: `https://<your-domain>/api/webhooks/razorpay`
     (local testing: expose the dev server with `ngrok http 3000` / `cloudflared tunnel` and use that HTTPS URL)
   - Secret: exactly the value of `RAZORPAY_WEBHOOK_SECRET`
   - Active events: `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed`
     (`refund.created` is optional; `payment.authorized` is ignored on purpose)
   - Test mode and live mode have **separate** webhooks and secrets. Repeat this for live.
4. Razorpay Dashboard → Account & Settings → Payment Capture → **Automatic capture** (the site also
   sends `payment_capture: 1` with every order).
5. Admin → Settings: brand **state** (drives CGST+SGST vs IGST), shipping rules, COD settings,
   bank details + UPI ID, advance %, `payment_reconcile_hours`.
6. Cron (Vercel Cron or any scheduler, header `Authorization: Bearer $CRON_SECRET`):
   - `GET /api/cron/reconcile-payments` every 15–30 min
   - `GET /api/cron/abandoned-carts` hourly

Test instruments (Razorpay docs → "Test Cards / Test UPI"): success UPI `success@razorpay`, failure UPI
`failure@razorpay`; domestic test cards from the Razorpay docs with any future expiry, any CVV, OTP as shown
on the mock bank page. In test mode net banking shows a mock page with **Success** / **Failure** buttons.

For every scenario check four places: the **customer page**, the **order in Admin**, the tables
(`orders`, `payments`, `order_events`, `webhook_events`) and the **notification log**.

## 2. Online payment scenarios

### 2.1 Success (happy path)

- [ ] Add a retail product → `/checkout` → enter a PIN code: city/state auto-fill, shipping charge and ETA appear,
      tax breakup shows CGST+SGST for your own state and IGST for another state.
- [ ] Pay with `success@razorpay`.
- [ ] Browser lands on `/order/ORD-…` with "Thank you! Your order is confirmed."
- [ ] `orders.status = confirmed`, `amount_paid = total`, `balance_due = 0`, `razorpay_order_id` set,
      `gst_invoice_number` issued.
- [ ] Exactly **one** `payments` row (`status captured`, `provider_payment_id = pay_…`) even though the
      browser callback, `payment.captured` and `order.paid` all reported it.
- [ ] `webhook_events` has the events with `status = processed`.
- [ ] Stock of the variant went down by the quantity. Cart is empty.
- [ ] `order.placed` and `payment.received` notifications were sent once each.

### 2.2 Failed payment, then retry

- [ ] Pay with `failure@razorpay` (or press **Failure** on the mock bank page).
- [ ] Razorpay shows the error and lets the customer retry inside its window; our page shows the reason.
- [ ] Close the Razorpay window → browser goes to `/checkout/pay/<orderId>`: "Your last payment attempt did
      not go through", amount due, **Pay** button and (if configured) the bank-transfer panel.
- [ ] `payments` has a `failed` row; `orders.status` is still `pending_payment`; no `order.placed` message was sent.
- [ ] Press Pay → succeed → order confirmed; `payments` now has one failed and one captured row.
- [ ] From the account (My orders → Pay) the same pay page opens for the signed-in owner without a token.

### 2.3 Customer closes the window without paying

- [ ] Close Razorpay immediately. Order stays `pending_payment`; the pay page opens.
- [ ] Opening `/checkout` again shows an empty cart (the cart became this order — retry from the pay page).

### 2.4 Pending / late-captured payment

- [ ] In test mode choose a method that stays pending (e.g. UPI collect, do not approve for a minute; or
      temporarily set Payment Capture to **Manual** and pay, so the payment stays `authorized`).
- [ ] The page shows **"Confirming your payment…"** and polls. It never shows "paid".
- [ ] `orders.status` remains `pending_payment` while Razorpay says `authorized`.
- [ ] Capture the payment in the Razorpay dashboard (or approve the collect request) → the webhook arrives →
      the open page moves to the confirmation page by itself; a closed page shows "confirmed" when reopened.
- [ ] If nothing is captured within 2 minutes the page says "still being confirmed … you do not need to pay
      again" and links to the order page.
- [ ] Pressing **Pay** again while a payment is `authorized` does **not** open a second payment; it says the
      earlier payment is still being confirmed.

### 2.5 Money deducted but order still pending (webhook lost)

- [ ] Disable the webhook in the dashboard (or stop the tunnel). Pay successfully and **close the tab before
      Razorpay returns** (so the browser callback never runs).
- [ ] Order is `pending_payment` although Razorpay shows the payment as captured.
- [ ] Open `/order/ORD-…` within 30 minutes → the page checks Razorpay directly and flips to confirmed. **or**
- [ ] Call `GET /api/cron/reconcile-payments` with the cron header → response `captured: 1`; order confirmed,
      one `payments` row, `order.placed` sent.
- [ ] Re-enable the webhook; Razorpay's retry of the old event answers 200 and adds nothing (see 2.6).

### 2.6 Webhook retry / duplicate delivery

- [ ] In Dashboard → Webhooks → open a delivered `payment.captured` event → **Resend**.
- [ ] Response is `200 {"ok":true,"duplicate":true}`; no new `payments` row, `amount_paid` unchanged,
      no second notification.
- [ ] Make the handler fail once (e.g. stop the database briefly): response `500`, `webhook_events.status = failed`.
      The next retry processes it (`processed`) and records the payment exactly once.

### 2.7 Signature mismatch

- [ ] `curl -X POST https://<domain>/api/webhooks/razorpay -H "x-razorpay-signature: deadbeef" -d '{"event":"payment.captured"}'`
      → `401 Invalid signature`; nothing written anywhere.
- [ ] Put a wrong `RAZORPAY_WEBHOOK_SECRET` in env and pay: webhooks are rejected with 401 (visible as failures
      in the Razorpay dashboard); the order is still confirmed through the browser confirmation / reconcile cron.
      Restore the secret.
- [ ] Browser callback with a tampered signature (edit `razorpay_signature` in dev tools before the action call):
      the action answers "We could not verify this payment"; nothing is recorded.
- [ ] Change the amount in the browser (dev tools) before Razorpay opens: Razorpay refuses, because the amount
      belongs to the Razorpay order created by our server.

### 2.8 Unpaid order is released

- [ ] Leave an online order unpaid. After `payment_reconcile_hours` the reconcile cron cancels it
      (`cancelled`, reason "Online payment was not completed in time"), stock is restored, the coupon use is
      released, and the customer gets no message.
- [ ] A payment captured **after** that (pay from an old tab) is still recorded and the order gets a staff-only
      event "ATTENTION … captured after this order was cancelled" → refund it from Admin.

### 2.9 Refund

- [ ] Admin → order → Refund (full, then on another order partial). Razorpay test dashboard shows the refund.
- [ ] `refund.processed` webhook → `refunds.status = processed`, `orders.amount_refunded` updated,
      `refund.processed` notification sent once. Resending the webhook changes nothing.
- [ ] A cancelled / returned order that is fully refunded moves to `refunded`.
- [ ] A refund created directly in the Razorpay dashboard also appears in the order's ledger.

### 2.10 B2B advance and balance

- [ ] Approved B2B buyer → bulk cart → `/checkout?cart=bulk`: prices excl. GST, GST added, advance (settings %)
      shown as "to pay now". A guest or a non-approved account is redirected to the cart.
- [ ] Pay the advance → order `confirmed`, payment `kind = advance`, `balance_due` = total − advance,
      a production job is queued.
- [ ] `/checkout/pay/<orderId>` now shows **Balance to pay**; paying it records `kind = balance`, `balance_due = 0`.

### 2.11 Coupons and totals

- [ ] First-order coupon works for a new phone/e-mail, is refused for a buyer with an earlier order.
- [ ] Free-shipping coupon removes the shipping charge; percent coupon respects max discount and minimum order.
- [ ] Deactivate the coupon in Admin while the checkout is open → Place order answers "Prices or charges
      changed…" and the summary refreshes without the discount.
- [ ] Sum check on the confirmation page / invoice: `total = taxable + CGST + SGST (+ IGST)`.

## 3. Cash on delivery (only when enabled in Admin → Settings → Shipping)

- [ ] COD is offered only for retail, order value ≤ `cod_max_order`, and PIN codes that are not blocked
      (Admin → Shipping → PIN code rules). The COD fee is shown and added to the total.
- [ ] Place a COD order → status `pending_payment`, confirmation page asks for the 6-digit code,
      `order_otps` has a row with a **hash** (never the code), `order.otp` notification sent.
- [ ] Wrong code 5 times → "Too many wrong attempts"; **Send a new code** issues a fresh one
      (max 5 codes per 10 minutes per order).
- [ ] Code older than 10 minutes → "expired".
- [ ] Correct code → `cod_confirmed_at` set, order `confirmed`, customer notified.
- [ ] Code never entered → order stays `pending_payment`; staff confirm it from Admin after a phone call.
- [ ] After delivery staff record the COD remittance as a payment (Admin → order → Record payment, method COD).

## 4. Bank transfer / UPI to our account

- [ ] Checkout → "Bank transfer / UPI" → pay page shows bank details, UPI ID and a QR. Scanning the QR in a
      UPI app pre-fills payee, amount and the order number.
- [ ] Submit a UTR (+ screenshot) → order `payment_verification`, `payments` row `pending` with the UTR,
      screenshot stored in the private `payment-proofs` bucket, staff alerted (`payment.submitted`).
- [ ] The same UTR cannot be submitted twice ("already been submitted").
- [ ] An amount above the balance is refused; an invalid file type / a file over 5 MB is refused.
- [ ] Admin → Payments → **Verify** → order `confirmed`, `amount_paid` updated, customer notified.
- [ ] Admin → **Reject** (wrong UTR) → order back to `pending_payment`, customer told to re-submit; the pay
      page accepts a new UTR.
- [ ] A guest opens the pay page only with the signed link (`?t=…`); without it they are sent to sign in.

## 5. Shipping webhook (after choosing the courier)

- [ ] `SHIPPING_PROVIDER` + the provider keys are set; webhook URL `https://<domain>/api/webhooks/shipping`
      with the shared token (`x-api-key`) registered with the courier.
- [ ] Wrong / missing token → `401`. Same event twice → second one `duplicate`.
- [ ] Picked up → order `dispatched` + invoice number + dispatch message; out for delivery; delivered;
      failed attempt keeps the order `dispatched` with a visible note; RTO → order `returned`, stock restored
      when the parcel is back.

> The Shiprocket and Delhivery adapters were written from the public API documentation and have **not** been
> run against live courier accounts yet. Do one real shipment end to end before relying on them.

## 6. Go-live

- [ ] Replace test keys with live keys; create the **live** webhook with a new secret.
- [ ] Make one real ₹1–₹10 order, pay, and refund it from Admin.
- [ ] Confirm both cron jobs are scheduled and return `{"ok":true}`.
- [ ] Razorpay Dashboard → Webhooks shows no failed deliveries for 24 hours.
