# Testing

Four layers, from fastest to slowest. The first three need **no accounts, no Docker and no network**: they run
in demo mode with an in-memory Postgres, which is also what CI does.

| Layer                         | Command                                                                       | Needs                                        | Runs in CI                   |
| ----------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------- | ---------------------------- |
| Static checks                 | `npm run typecheck`, `npm run lint`                                           | nothing                                      | `verify`                     |
| Migrations + RLS invariants   | `npm run db:check`                                                            | nothing                                      | `verify`                     |
| Unit tests                    | `npx vitest run tests/unit`                                                   | nothing                                      | `verify`                     |
| RLS + database function suite | `npm run test:rls`                                                            | nothing                                      | `verify`                     |
| Build checks                  | `npm run build`, then `npm run perf:mobile-bundle`, `npm run perf:budget`     | nothing                                      | `verify`                     |
| Lighthouse CI                 | `npm run lhci` (mobile), `npm run lhci -- --config=lighthouserc.desktop.json` | a build                                      | `lighthouse`                 |
| Browser tests, demo mode      | `npm run build && npm run test:e2e`                                           | Chromium (`npx playwright install chromium`) | `e2e` (non-blocking)         |
| Browser tests, backend flows  | `E2E_SUPABASE=1 … npm run test:e2e`                                           | a disposable Supabase project + keys         | no (run before each release) |

`npm run test` runs unit + RLS together (`vitest run`). `npm run test:watch` re-runs on change.

---

## 1. Unit tests (`tests/unit`)

Pure logic, no I/O. Table-driven where the rules are tabular.

| File                       | What it pins down                                                                                                                                                                                                                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gst.test.ts`              | CGST + SGST halves vs IGST, inclusive (D2C) vs exclusive (B2B) prices, discount allocation across lines, shipping / COD taxed at the highest goods rate, the identity `total = subtotal − discount + shipping + cod + gst` on 500 random carts, paise rounding, `amountInWords` up to crore |
| `tiers.test.ts`            | `tierFor` boundaries, `validateTiers`, customization cost, `buildQuoteLines` (every `needs_review` case), `advanceAmount`                                                                                                                                                                   |
| `coupons.test.ts`          | Every failure reason, boundary dates, percent cap, flat, free shipping                                                                                                                                                                                                                      |
| `shipping-rules.test.ts`   | Zones, rest-of-India fallback, flat vs weight slabs, free threshold, COD reasons and their priority, blocked pincodes                                                                                                                                                                       |
| `state-machine.test.ts`    | The full 13 × 13 order transition matrix, reachability, hold / release symmetry, `customerCanCancel`, timeline helpers, production-stage mapping                                                                                                                                            |
| `india-validation.test.ts` | GSTIN checksum (known-valid numbers; every single-character tampering is caught), phone normalisation, PIN codes, `guessStateFromPincode`, state ↔ GST code                                                                                                                                 |
| `csv.test.ts`              | RFC-4180 round trip, quoting, formula-injection escaping, download headers                                                                                                                                                                                                                  |
| `sanitize.test.ts`         | 25 XSS payloads against both sanitisers, allowed markup kept, iframe host allow-list, inline-style allow-list, plain text                                                                                                                                                                   |
| `uploads.test.ts`          | Magic-byte sniffing (JPEG, PNG, WebP, AVIF, MP4, WebM, PDF, AI, ZIP, SVG; unknown → null), size limits, disguised executables, unsafe SVGs                                                                                                                                                  |
| `pagebuilder-core.test.ts` | `parseBlocks` drops malformed entries; `createBlock` defaults validate for **every** registered block; every built-in page in `content/pages` parses in English and Hindi with every block's props valid                                                                                    |
| `settings.test.ts`         | `parseSettings` defaults (placeholders, no invented statistics, COD off), coercion, a corrupt row falls back to defaults                                                                                                                                                                    |

Other files in `tests/unit` (auth rules, notifications, PDF documents, page-builder history / validation, …)
belong to their feature modules and follow the same conventions.

`server-only` is aliased to an empty stub in `vitest.config.ts` so server modules can be imported in plain Node.

## 2. RLS and database suite (`tests/rls`)

Runs every migration in `supabase/migrations` against **PGlite** (real Postgres compiled to WebAssembly) with
Supabase's roles stubbed (`scripts/lib/local-db.ts`), then looks at the data the way an API request would:
`asRole(db, 'anon' | 'authenticated' | 'service_role', userId, …)` switches the Postgres role and sets the JWT
`sub` claim, so the real policies, grants, triggers and functions are exercised.

`tests/rls/helpers.ts` seeds one small world per test file: two customers (alice, bob), an approved B2B buyer,
a pending and a rejected applicant, staff **without** the `settings` / `audit` permissions, staff **with** them,
an admin, a guest order, and in every table at least one row that should be public and one that must stay
hidden.

| File                   | Proves                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `customers.test.ts`    | A customer reads only their own profile, addresses, cart, orders, order items, **customer-visible** order events, payments, refunds, shipments, quotes, quote messages, samples, returns, notifications; cannot read another user's row even by id; cannot insert / update / delete orders, payments, refunds, quotes; may write only addresses, cart, a buyer message on their own quote and the read state of their notifications                                                                                                                        |
| `profiles.test.ts`     | No self-promotion: `role`, `b2b_status`, `credit_limit`, `credit_terms_days`, `staff_permissions`, review fields are restored by `protect_profile_columns`; the only allowed move is none / rejected → pending; staff cannot promote themselves; an admin approval takes effect immediately; signup metadata cannot set a role                                                                                                                                                                                                                             |
| `public.test.ts`       | anon sees only published products, active variants of published products, active categories, published pages and **only the live page version**, approved reviews, approved + permission testimonials, public `site_settings` keys; nothing from `page_drafts`, `price_tiers`, enquiries, coupons, `audit_log`, `internal_notes`, `message_log`; anon cannot write to any table; only **approved** B2B buyers read `price_tiers`; a review needs a delivered order containing the product. One test fails if a new table is added without being classified |
| `staff.test.ts`        | Staff read and write operational tables; only the `settings` permission writes `site_settings`; only `audit` reads `audit_log`, and nobody can alter it through the API; storage bucket policies; demotion removes access at once                                                                                                                                                                                                                                                                                                                          |
| `service-only.test.ts` | `number_series`, `order_otps`, `webhook_events`, `rate_limits`, `email_suppressions` are unreadable and unwritable for anon and every signed-in role; `create_order`, `next_number`, `check_rate_limit`, `claim_guest_records`, `restock_order`, `recompute_order_payment_totals`, `refresh_product_facets` cannot be executed by them; catalog invariants (RLS on every table, exactly six API-callable functions, every `SECURITY DEFINER` function pins `search_path`, no views)                                                                        |
| `functions.test.ts`    | As the service role: `create_order` creates items + first event, reserves stock, raises `INSUFFICIENT_STOCK` and rolls everything back; the payments / refunds triggers keep `amount_paid`, `amount_refunded`, `balance_due` right across insert / update / delete; `next_number` is gap-free per series and year; `check_rate_limit` blocks after max; `claim_guest_records` attaches guest orders only for a **verified** e-mail / phone                                                                                                                 |
| `seed.test.ts`         | Every row `npm run db:seed` would send is accepted by the schema; the result is public but flagged demo; `supabase/seed.sql` applies cleanly and repeatably                                                                                                                                                                                                                                                                                                                                                                                                |

Each file boots its own database (a few seconds), so files are independent and can run in parallel.

### Known defects tracked by the suites

Three tests are written with `it.fails`: they assert the **correct** behaviour and pass only while the defect
exists. When the code is fixed the test starts failing with "expected to fail"; change `it.fails` to `it`.

| Test                                                                                 | Defect                                                                                                                                                   | Fix lives in                                             |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `tests/rls/customers.test.ts` → "cannot rewrite their own row into the staff feed"   | The `notifications: mark own read` policy lets a user rewrite any column of their own notification, including `audience = 'staff'` (see SECURITY.md §11) | a new migration (column grant on `read_at` or a trigger) |
| `tests/rls/functions.test.ts` → "never truncates a number that outgrows the padding" | `next_number()` uses `lpad()`, which truncates: the 100,000th number of a series in a year repeats number 10,000 and violates the unique constraint      | a new migration                                          |
| `tests/unit/csv.test.ts` → "keeps negative NUMBERS numeric"                          | `toCsv` prefixes numeric cells such as `-500` with an apostrophe, turning refund amounts into text in the accountant's sheet                             | `lib/csv.ts`                                             |

### Adding a table or policy

1. Write the migration, run `npm run db:check` and `npm run db:types`.
2. `tests/rls/public.test.ts` will fail until the table is listed in exactly one of `PUBLIC_CONTENT`,
   `PRIVATE_TABLES`, `NO_GRANT_FOR_ANON` or `OTHER_PUBLIC`. That is deliberate.
3. Seed a visible and a hidden row in `tests/rls/helpers.ts` and add the ownership row to `OWN_ROWS` in
   `customers.test.ts` if customers can read it.

## 3. Build checks

```bash
npm run build
npm run perf:mobile-bundle    # GSAP / ScrollTrigger / Lenis / three.js must not be in any page's initial JS
npm run perf:budget           # ≤ 190 kB gzip initial JS per public page, no image > 400 kB in /public
```

Both read `.next` and write JSON reports to `.next/perf/`. Details and what to do on failure:
[PERFORMANCE.md](PERFORMANCE.md#4-running-the-tools). `--dir <path>` points either script at another build
directory.

## 4. Browser tests (Playwright, `tests/e2e`)

```bash
npx playwright install chromium     # once
npm run build                       # the specs run against the production build, never `next dev`
npm run test:e2e                    # starts `npm run start` on port 3100 and runs both projects
npx playwright test --project=mobile-chromium tests/e2e/demo/animation-bundle.spec.ts
npx playwright show-report          # after a failure
```

`playwright.config.ts`: projects `desktop-chromium` (1440 × 900) and `mobile-chromium` (Pixel 7), server on
port **3100** (`PORT`), retries and traces on CI. A production build is required because dev mode ships
different chunks, which would make the bundle assertions meaningless.

Chromium only, on purpose: the production CSP contains `upgrade-insecure-requests`, which Chromium does not
apply to `http://localhost` but Safari does. To test in WebKit / Firefox, run against an HTTPS deployment with
`E2E_BASE_URL`.

### 4a. Demo-mode specs (`tests/e2e/demo`) — no backend

| Spec                       | Checks                                                                                                                                       |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `home.spec.ts`             | One H1, hero CTA → `/bulk-order#quote`, headings present in the raw server HTML, LCP image has `fetchpriority=high` and is not lazy          |
| `no-javascript.spec.ts`    | With JavaScript disabled every section heading and every `[data-motion]` element is visible (opacity 1) on home en + hi, product, bulk-order |
| `language.spec.ts`         | `/` ↔ `/hi` keeps the equivalent page, `<html lang="hi-IN">`, hreflang + canonical, no Accept-Language redirect                              |
| `reduced-motion.spec.ts`   | `prefers-reduced-motion`: everything visible, no animation library downloaded                                                                |
| `animation-bundle.spec.ts` | Mobile: no JS response body contains GSAP / ScrollTrigger / Lenis / three. Desktop: the engine chunk **is** requested, and only after `load` |
| `keyboard-a11y.spec.ts`    | Skip link, mega menu by Tab with visible focus, mobile drawer focus trap, landmarks, single H1, accessible names and labels (no axe)         |
| `seo-files.spec.ts`        | `robots.txt`, `sitemap.xml`, `llms.txt` (and the full / image variants) answer 200 with expected markers                                     |
| `catalog.spec.ts`          | Category page; product page shows price, MOQ and the retail / bulk toggle; Product + Breadcrumb JSON-LD                                      |
| `bulk-order.spec.ts`       | `/bulk-order` shows the quote form at `#quote`; `/how-to-order` in both languages                                                            |
| `not-found.spec.ts`        | Real 404 status in both languages; `/account` and `/admin` redirect to login                                                                 |

### 4b. Backend specs (`tests/e2e/backend`) — need a Supabase **test** project

Every spec starts with `test.skip(!process.env.E2E_SUPABASE, 'needs a Supabase test project')`, so they are
skipped in demo mode and in CI.

| Spec                      | Flow                                                                                                                                 |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `retail-purchase.spec.ts` | Product → cart → checkout → Razorpay **test mode** (UPI `success@razorpay`) → order page shows paid; an unpaid attempt stays payable |
| `rfq-quote-order.spec.ts` | Buyer submits an RFQ → admin prices and sends the quotation → buyer accepts → order awaiting advance                                 |
| `bank-transfer.spec.ts`   | Buyer submits UTR + proof image → "Verifying payment" → admin verifies in Admin → Payments → order confirmed                         |
| `admin-product.spec.ts`   | Create a product with variants in the admin, publish, see it on the public site                                                      |
| `page-builder.spec.ts`    | New page, add block, undo, redo, preview (staff only), publish, publish again, restore the earlier version                           |
| `hindi-account.spec.ts`   | Switch the account area to Hindi; it stays Hindi across orders / quotes / business pages and a reload                                |

Environment:

| Variable                                      | Purpose                                                                                             |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `E2E_SUPABASE`                                | Any non-empty value enables the backend specs                                                       |
| `E2E_ADMIN_EMAIL`, `E2E_ADMIN_PASSWORD`       | A confirmed user promoted with `npm run admin:promote -- <email>`                                   |
| `E2E_CUSTOMER_EMAIL`, `E2E_CUSTOMER_PASSWORD` | A confirmed ordinary customer                                                                       |
| `E2E_BASE_URL`                                | Run against an already deployed site instead of starting a local server (e.g. a Vercel preview)     |
| `E2E_PRODUCT_PATH`, `E2E_CATEGORY_PATH`       | Override the demo product / category used by the flows (defaults: the seeded classic crew-neck tee) |
| `E2E_PAYMENT_TIMEOUT_MS`                      | How long to wait for the Razorpay webhook / reconcile job (default 120000)                          |

Setting up the test project (once):

1. Create a **separate** Supabase project (never production: the specs create orders, quotes, a product and a
   page, and use demo stock).
2. Put its keys and Razorpay **test** keys (`rzp_test_…`) in `.env.local`, then `npm run db:push` and
   `npm run db:seed`.
3. Sign up the two users on the site, confirm their e-mails, promote the admin.
4. Save bank details in Admin → Settings → Site settings → Bank (the bank-transfer form only renders then), and
   turn on the sample shipping zones or set a flat rate if you want a shipping charge in the flow.
5. Razorpay must be able to reach the app for the webhook: run against a deployed preview (`E2E_BASE_URL`), or
   use a tunnel, or rely on `/api/cron/reconcile-payments` being called while the test waits.
6. `npm run build && E2E_SUPABASE=1 E2E_ADMIN_EMAIL=… E2E_ADMIN_PASSWORD=… E2E_CUSTOMER_EMAIL=…
E2E_CUSTOMER_PASSWORD=… npm run test:e2e` (the backend specs run with one worker so they do not race).

Notes: sign-in happens once per role per worker and is reused (the login form is rate limited to 10 attempts
per 10 minutes per IP). The Razorpay popup is the gateway's own markup; the one helper that drives it
(`tests/e2e/support/razorpay.ts`) is the place to adjust if Razorpay changes its checkout. Each retail run uses
one or two units of demo stock.

**Status of this suite:** the specs type-check, lint and are collected by Playwright (`npx playwright test
--list`), but they were written while the pages were being built and **have not been executed** in this build.
Expect to adjust a few locators on the first run; the demo-mode specs should be made green before launch and
then set as a required check (remove `continue-on-error` from the `e2e` job in `.github/workflows/ci.yml`).

## 5. Lighthouse CI

`lighthouserc.json` (mobile) and `lighthouserc.desktop.json` start the built site and measure `/`,
`/products/t-shirts`, `/products/t-shirts/classic-crew-neck-t-shirt-180-gsm`, `/bulk-order`, `/how-to-order`
three times each. Assertions: performance ≥ 0.90 (mobile) / ≥ 0.95 (desktop), SEO = 1, accessibility ≥ 0.95,
LCP ≤ 2000 ms, CLS ≤ 0.05, TBT ≤ 200 ms. Reports are written to `.lighthouseci/`. See
[PERFORMANCE.md](PERFORMANCE.md).

## 6. What automated tests cannot cover

These need real accounts and a person; they are in [LAUNCH-CHECKLIST.md](LAUNCH-CHECKLIST.md) and
[PAYMENTS-TEST-CHECKLIST.md](PAYMENTS-TEST-CHECKLIST.md): Razorpay live mode and webhook delivery, courier
APIs, e-mail deliverability (SPF / DKIM / DMARC), WhatsApp templates, phone OTP delivery, Google sign-in, a
screen-reader pass, and Lighthouse with real photographs.

## 7. Conventions

- Tests assert behaviour, not implementation; a failing test names the business rule in its title.
- A test that exposes a bug in code its author does not own keeps the correct expectation and is marked
  `it.fails` with a comment explaining the defect and the fix (see the table above). Never weaken the
  expectation to make a suite green.
- No network in unit / RLS tests. No sleeps in browser tests (`expect.poll`, `waitForResponse`).
- Money is compared as exact paise values; database numerics are read as text (`::text`) to avoid float noise.
