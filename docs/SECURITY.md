# Security

Threat-model summary and the controls that answer it. File references point at the code that enforces each
control, so a reviewer can check the claim. Report a vulnerability privately to the site owner (the support
e-mail in Site settings); do not open a public issue.

## 1. What we protect and from whom

| Asset                                                        | Main threats                                                             | Primary controls (section)                                  |
| ------------------------------------------------------------ | ------------------------------------------------------------------------ | ----------------------------------------------------------- |
| Customer data: profiles, addresses, orders, quotes, payments | One customer reading another's data; scraping through the API            | RLS (2), server-side authorisation (4)                      |
| Money: order totals, payment status, refunds, credit         | Marking an order paid without paying; price tampering; replayed webhooks | Server-computed totals, webhook signature + idempotency (7) |
| Admin panel                                                  | Privilege escalation, staff over-reach, stolen session                   | Role layers (4), profile column guard (2), audit log (10)   |
| Private files: payment proofs, logos / tech packs, invoices  | Direct download by URL, malicious uploads                                | Private buckets, signed URLs, upload validation (6)         |
| Wholesale price tiers, draft pages, internal notes           | Leaks to competitors / anonymous visitors                                | RLS + revoked grants (2)                                    |
| Public forms, OTP, checkout                                  | Spam, enumeration, brute force, SMS / e-mail pumping                     | Rate limiting + bot protection (5)                          |
| Secrets (service-role key, Razorpay secret, app secret)      | Leak to the browser or the repo                                          | Secrets handling (9)                                        |
| Visitors' browsers                                           | XSS, clickjacking, mixed content                                         | CSP + headers (8), HTML sanitising                          |

Out of scope for the application (owner's responsibility): security of the Supabase, Vercel, Razorpay, Resend
and registrar accounts (use 2FA on all of them), staff devices, and the courier's systems.

## 2. Row Level Security model

Source: `supabase/migrations/20260101000008_rls.sql` (+ `…0009_storage.sql`). `npm run db:check` fails the
build if any table in `public` has RLS disabled or has no policy without being listed as service-only. The RLS
test suite (`tests/rls`, `npm run test:rls`) proves the rules below against a real Postgres engine.

- **RLS is enabled on every table.** The browser only ever holds the anon key or a user JWT.
- **anon** has `SELECT` only, and policies limit it to: published products, active variants of published
  products, active categories / collections, published pages and **only the live version** of each page,
  published blog posts, approved reviews, testimonials that are approved **and** have permission confirmed,
  client logos that are active with permission, active FAQs / navigation / shipping zones / redirects, and
  `site_settings` rows with `is_public = true`.
- **authenticated customers** additionally see only their own rows: profile, addresses, carts, orders and
  order items, customer-visible order events, payments, refunds, shipments, production status, returns, quotes
  and quote messages, samples, enquiries, coupon redemptions, notifications.
- **No customer write policies exist on money tables.** Orders, order items, payments, refunds, quotes,
  enquiries, samples, returns and coupons are written only by server code with the service role after
  validation. A customer can write: own addresses, own cart, own profile (guarded, see below), a message on
  their own quote, a review for a product from one of their **delivered** orders (`has_purchased()`), and the
  read state of their own notifications.
- **Never readable by anon / customers**: `page_drafts`, `internal_notes`, `audit_log`, `message_log`, `coupons`,
  `pincode_rules`, `enquiry_replies`, `blocks_library`, private `site_settings` rows. Staff notes live in a
  separate table (`internal_notes`) precisely so that "customer can read own order row" can never leak them.
- **Wholesale `price_tiers`**: readable by staff and by **approved** B2B buyers (`is_approved_b2b()`); the table
  grant is revoked from `anon` entirely. When the owner chooses to show prices publicly or as a range, the server
  renders them with the service role.
- **Service-only tables** (RLS on, no policies, grants revoked from `anon` and `authenticated`):
  `number_series`, `order_otps`, `webhook_events`, `rate_limits`, `email_suppressions`.
- **Functions**: `EXECUTE` is revoked from `public`, `anon` and `authenticated` on every function, then granted
  back only for the read-only helpers (`is_admin`, `is_staff`, `has_permission`, `is_approved_b2b`,
  `has_purchased`, `search_products`). `create_order`, `next_number`, `check_rate_limit`,
  `claim_guest_records`, `restock_order`, `recompute_order_payment_totals`, `refresh_product_facets` are callable
  by the service role only.
- **Privilege-escalation guard**: trigger `protect_profile_columns` (migration 0002) runs on every profile
  insert / update that is not made by the service role or an admin and resets `role`, `credit_limit`,
  `credit_terms_days`, `staff_permissions`, `b2b_reviewed_*` to their old values. The only status change a user
  may make is `b2b_status` `none` / `rejected` → `pending` (applying for a business account).
- **Derived money columns**: `orders.amount_paid`, `amount_refunded`, `balance_due` are recomputed by trigger
  from the `payments` / `refunds` ledger, so no code path can set "paid" directly.

### Staff access: what RLS does and does not enforce

Stated plainly: **RLS for staff is role-based, not permission-based.** Any profile with role `staff` or `admin`
passes `is_staff()` and can read and write the operational tables (catalog, orders, payments, quotes, CMS …) at
the database level. The **per-area staff permissions** (`profiles.staff_permissions`: orders, products, content
…) are enforced in the **server layer**: `requirePermission()` in every admin page and
`staffAction('<permission>', …)` in every server action (`lib/auth/session.ts`, `lib/actions.ts`,
`lib/auth/permissions.ts`).

Two areas are enforced in RLS as well: writing `site_settings` needs `has_permission('settings')` and reading
`audit_log` needs `has_permission('audit')`.

Consequence: a staff member who bypasses the UI and talks to the Supabase API directly with their own session
is limited by role, not by area. Treat every staff account as trusted for operational data, give the `staff`
role only to employees, and use the audit log. If you need database-level separation between staff areas,
replace `is_staff()` with `has_permission('<area>')` in the relevant policies (a migration, plus RLS tests).

## 3. Service-role usage rules

The service-role key bypasses RLS. Rules (see `lib/supabase/admin.ts`, docs/ARCHITECTURE.md "Data access rules"):

1. `createAdminClient()` is `server-only`; importing it from a client component fails the build.
2. It is called **only after** the request has been authorised: `staffAction` / `userAction` (session verified
   with `auth.getUser()`), a verified webhook signature, a valid cron secret, a valid signed token, or a public
   form that passed Zod validation + rate limit + bot check.
3. When acting for a customer with the service role, every query filters by that user's id explicitly; nothing
   relies on RLS in that path.
4. Public, cacheable reads use the anon client (`lib/supabase/public.ts`); account pages use the user's own
   session (`lib/supabase/server.ts`) so RLS applies as a second line of defence.
5. The key exists only in Vercel env vars and local `.env.local` (git-ignored). Scripts that use it
   (`db:seed`, `admin:promote`) run on a developer machine, never in the browser.

## 4. Role enforcement layers

A request to `/admin/*` or an admin mutation passes four independent checks:

| Layer                   | Where                                                          | What it checks                                                                                          |
| ----------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 1. Edge gate            | `proxy.ts`                                                     | `/account/*` needs a session; `/admin/*` needs role `admin` or `staff` (JWT validated with `getUser()`) |
| 2. Page / layout guard  | `requireUser`, `requireStaff`, `requirePermission`             | Re-reads `profiles.role` + `staff_permissions` on the server; redirects otherwise                       |
| 3. Action / route guard | `staffAction`, `userAction`, `assertPermission`, `assertAdmin` | Same check for every mutation; errors never leak details to the client                                  |
| 4. Database             | RLS + `protect_profile_columns`                                | Role-based policies; role columns cannot be self-edited                                                 |

Roles are never read from the client, from JWT custom claims or from cookies the user can edit: always from
`profiles` on the server. Admin UI being hidden is a convenience, not a control.

## 5. Rate limiting and bot protection

- **Rate limiter**: `rateLimit(bucket, { max, windowSeconds })` in `lib/security/rate-limit.ts`, backed by the
  Postgres function `check_rate_limit` (fixed window, shared across serverless instances), keyed by bucket +
  client IP (or an explicit identifier such as a phone number). Falls back to an in-memory window when the
  database is unavailable.

  | Bucket    | Limit       | Bucket     | Limit       |
  | --------- | ----------- | ---------- | ----------- |
  | `enquiry` | 5 / 10 min  | `checkout` | 10 / 10 min |
  | `quote`   | 5 / 30 min  | `track`    | 20 / 10 min |
  | `otp`     | 5 / 10 min  | `upload`   | 20 / 10 min |
  | `login`   | 10 / 10 min | `coupon`   | 15 / 10 min |
  | `signup`  | 5 / 30 min  | `search`   | 60 / 1 min  |
  | `review`  | 5 / 60 min  |            |             |

- **Bot check**: `checkBot()` in `lib/security/bot.ts` on public forms (enquiry, RFQ, OTP, checkout):
  honeypot field (`company_website` must stay empty), minimum fill time of 2.5 s, and a Cloudflare Turnstile
  token when the Turnstile keys are configured.
- **Protection points**: contact / enquiry forms, quote request (RFQ) and its file uploads, login, signup, OTP
  request and verification, checkout and coupon application, order tracking lookup, review submission, instant
  search.
- **One-time codes** (COD confirmation, order lookup): 6 digits from a CSPRNG, only an HMAC hash is stored
  (`order_otps.code_hash`), with expiry, attempt counter and single use (`lib/security/tokens.ts`).
- **Order enumeration**: order and quote numbers are sequential, so guest access never relies on the number
  alone: it needs the phone number / OTP or an HMAC-signed, expiring token; quotes use an unguessable
  `access_token` (UUID).
- Supabase Auth applies its own limits to sign-in, sign-up and OTP sending. Keep them on.
- **COD abuse**: COD is off by default; when enabled it is limited by an order-value cap and per-pincode blocks
  (`pincode_rules`), and can require OTP confirmation.

## 6. File uploads and storage

`lib/storage/uploads.ts`:

- **Validation before storage**: size limit per bucket, then **magic-byte sniffing** of the content
  (`sniffKind`). The browser-supplied file name and MIME type are never trusted; the stored content type is
  derived from the sniffed kind and must be on the bucket's allow-list.
- **SVG** files are rejected if they contain `<script>`, event-handler attributes, `javascript:` URLs,
  `<foreignObject>`, `<iframe>`, `<embed>` or `<object>`.
- **Random names**: files are stored as `<owner folder>/<uuid>.<ext>`; the original name is kept only as
  sanitised metadata. No overwrite (`upsert: false`).
- **Buckets** (migration 0009) repeat the size and MIME limits at the storage layer:

  | Bucket           | Visibility  | Max size | Content                                         |
  | ---------------- | ----------- | -------- | ----------------------------------------------- |
  | `media`          | public read | 50 MB    | Product / page images and videos (staff upload) |
  | `quote-files`    | private     | 20 MB    | Buyer logos, designs, tech packs                |
  | `payment-proofs` | private     | 5 MB     | Bank-transfer screenshots                       |
  | `documents`      | private     | 20 MB    | Quote PDFs, invoices, LR copies, e-way bills    |
  | `returns`        | private     | 10 MB    | Return / defect-claim photos                    |

- **Private buckets** have no customer storage policies at all. Uploads go through server routes (service role)
  after validation and rate limiting; downloads are **short-lived signed URLs** (`signedUrl()`, 5 minutes by
  default) issued only after the server has checked that the viewer owns the order / quote or is staff.
- Staff can read private buckets directly (`is_staff()` storage policies); only staff can write to `media`.
- Not included: antivirus scanning. Staff should treat buyer uploads (ZIP, AI, PDF) as untrusted files.

## 7. Webhooks, payments, cron

- **Razorpay webhook** (`/api/webhooks/razorpay`): HMAC-SHA256 of the **raw** body with
  `RAZORPAY_WEBHOOK_SECRET`, compared in constant time (`verifyWebhookSignature`). No valid signature → no
  processing.
- **Idempotency**: every event is recorded in `webhook_events` with a unique `(provider, event_id)`; gateway
  payments are unique on `payments.provider_payment_id`; bank-transfer UTR numbers are unique among pending /
  captured payments. Retries and the browser callback racing the webhook cannot double count
  (`recordCapturedPayment` in `lib/payments/service.ts`).
- **Paid means verified**: an order is confirmed only by the verified webhook, by the reconcile cron asking
  Razorpay's API, or by a staff member verifying a manual payment (audited). The browser's checkout callback
  signature is verified too (`verifyCheckoutSignature`) but is treated as a UX hint.
- **Amounts are computed on the server** (`lib/pricing/gst.ts → computeTotals`, tier and coupon engines); the
  client never sends a price that is trusted. Card data never touches this app (Razorpay Standard Checkout).
- **Shipping webhooks**: authenticated with a shared token (`SHIPROCKET_WEBHOOK_TOKEN` /
  `DELHIVERY_WEBHOOK_TOKEN`) compared in constant time, de-duplicated through `webhook_events`.
- **Cron routes** (`/api/cron/*`, scheduled publish): `Authorization: Bearer $CRON_SECRET`, constant-time
  compare (`lib/security/cron.ts`); 401 when the secret is missing or wrong.
- **Revalidation endpoint** (`POST /api/revalidate`): requires `REVALIDATE_SECRET` (body, Bearer header or
  `x-revalidate-secret`), compared in constant time, rate limited, and accepts only known cache tags.
- **Signed links** (draft preview, guest order / quote access, unsubscribe): HMAC-SHA256 with `APP_SECRET`,
  with expiry (`signToken` / `verifyToken`). The app refuses to run token code in production without
  `APP_SECRET`.

## 8. Headers and Content-Security-Policy

Set for every route in `next.config.ts`:

| Header                      | Value                                                                   |
| --------------------------- | ----------------------------------------------------------------------- |
| `Content-Security-Policy`   | see below                                                               |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains; preload`                          |
| `X-Content-Type-Options`    | `nosniff`                                                               |
| `X-Frame-Options`           | `SAMEORIGIN` (plus `frame-ancestors 'self'` in the CSP)                 |
| `Referrer-Policy`           | `strict-origin-when-cross-origin`                                       |
| `Permissions-Policy`        | camera, microphone, geolocation off; `payment` only for self + Razorpay |

`X-Powered-By` is disabled.

CSP directives: `default-src 'self'`; `script-src 'self' 'unsafe-inline'` + Razorpay Checkout, Google Tag
Manager, Meta, Cloudflare Turnstile, Vercel Speed Insights; `style-src 'self' 'unsafe-inline'`; `img-src` self,
data, blob, the Supabase project, GA / Meta beacons, YouTube thumbnails; `connect-src` self, the Supabase
project (HTTPS + WSS), Razorpay, GA, Meta, Vercel vitals; `frame-src` self, Razorpay, YouTube, Google (maps),
Turnstile; `frame-ancestors 'self'`; `form-action 'self'`; `base-uri 'self'`; `object-src 'none'`;
`upgrade-insecure-requests` in production. `'unsafe-eval'` is allowed in development only.

### The `'unsafe-inline'` trade-off (documented decision)

A strict CSP uses a per-request nonce on every script. A nonce must be different for each response, which forces
every page to be rendered dynamically. This site's public pages are **statically rendered / ISR** on purpose
(that is how it meets the LCP < 2.0 s mobile target and survives traffic spikes), and Next.js emits small inline
scripts for hydration data that cannot carry a nonce in a cached page. We therefore allow inline scripts and
compensate:

- Every other directive is an explicit allow-list: an injected `<script src>` from an unknown host, an injected
  form posting elsewhere, a `<base>` tag, an `<object>` or framing by another site are all blocked.
- No user-generated HTML is rendered unsanitised. Rich text and the admin-only "Custom HTML" block go through
  `sanitize-html` allow-lists (`lib/sanitize.ts`: no scripts, no event handlers, no `javascript:` URLs, iframes
  only from YouTube / Vimeo / Google). Public form input is stored as plain text (`sanitizePlainText`) and
  rendered by React, which escapes it.
- No third-party script runs before consent, and the allow-listed script hosts are limited to payment,
  analytics and bot-protection vendors.
- CSV exports neutralise formula injection (`lib/csv.ts`).

If you later need a nonce-based CSP for the authenticated areas (which are dynamic anyway), generate the nonce
in `proxy.ts` for `/account` and `/admin` only and keep the static policy for public pages.

## 9. Secrets handling

- All secrets come from environment variables, read through `lib/env.ts`. `serverEnv()` throws if called in the
  browser; only `NEXT_PUBLIC_*` values are bundled for the client.
- `.env*` files are git-ignored (except `.env.example`, which contains no values). Never commit real keys; if
  one is committed, rotate it immediately (history rewriting is not enough).
- Vercel: mark secrets as Sensitive, scope production secrets to the Production environment, and give Preview
  deployments staging credentials only.
- The anon key is public by design; its power is limited entirely by RLS.
- Rotate the service-role key, Razorpay key + webhook secret, `APP_SECRET` and `CRON_SECRET` yearly and whenever
  a person with access leaves (docs/DEPLOYMENT.md section 13).
- CI needs no production secrets: the pipeline builds and tests in demo mode with an in-memory database.

## 10. Audit log

- `audit(user, 'entity.action', { entityType, entityId, summary, diff })` (`lib/audit.ts`) is called from every
  admin mutation and records actor, action, entity, a diff, IP and user agent in `audit_log`.
- The table has **no** insert / update / delete policy: only the service role can write, nobody can edit or
  delete through the API, and reading requires the `audit` permission (admins, or staff explicitly granted it).
- Viewer: Admin → Settings → Audit log. Outbound e-mail / WhatsApp / SMS is logged separately in `message_log`
  (Admin → Settings → Message log).
- An audit write failure never blocks the action that already happened; it is logged to the server console.
- Recommended: review role changes, B2B approvals, manual payment verifications, refunds and settings changes
  weekly.

## 11. Known gaps (low severity, accepted or to be fixed)

Found while writing the RLS suite. Neither exposes another user's data. Gap 1 is pinned by a test marked
`it.fails` in `tests/rls/customers.test.ts` (it turns red, asking to be un-marked, the day the policy is fixed);
gap 2 is covered by `tests/rls/profiles.test.ts`, which proves that guest orders cannot be claimed through an
edited profile e-mail.

1. **`notifications: mark own read` does not restrict columns.** The `UPDATE` policy on `public.notifications`
   only requires `user_id = auth.uid()`, so a signed-in user can rewrite any column of **their own**
   notification rows, including `title`, `body`, `href`, and `audience`. Setting `audience = 'staff'` makes that
   row appear in the staff notification feed with attacker-chosen text and link (a phishing vector against
   staff). Recommended fix (new migration): `revoke update on public.notifications from authenticated;` then
   `grant update (read_at) on public.notifications to authenticated;`, or a `BEFORE UPDATE` trigger that resets
   every column except `read_at` for non-service callers. Until fixed: the admin UI must render notification
   text as plain text and treat `href` values that are not internal paths as untrusted.
2. **Users can edit the denormalised `profiles.email` / `profiles.phone`.** The self-update policy plus
   `protect_profile_columns` protect role, credit and permission columns but not the contact copies.
   `auth.users` stays authoritative (`claim_guest_records` reads the verified values from `auth.users`). Rule:
   never use `profiles.email` / `profiles.phone` for a trust decision (ownership, guest-order claiming, password
   reset); use them for display and notifications only. Optional hardening: extend the trigger to keep these two
   columns in sync with `auth.users`.

3. **`next_number()` truncates after 99,999 numbers per series per year** (availability, not confidentiality).
   The function formats with `lpad(n, 5, '0')`, and `lpad` cuts a longer string, so the 100,000th order /
   invoice number of a year would repeat number 10,000 and be rejected by the unique constraint: order creation
   would start failing. Fix in a new migration: pad only when the number is shorter than the pad width. Pinned
   by an `it.fails` test in `tests/rls/functions.test.ts`.
4. **`create_order()` trusts its caller for shape.** It is service-role only and the server validates input
   with Zod first, but the function itself accepts a JSON `null` shipping address (stored as JSON null, which
   passes the `NOT NULL` column constraint). Keep validating before the call; optional hardening: a
   `CHECK (jsonb_typeof(shipping_address) = 'object')` constraint.
5. **`restock_order()` is not idempotent.** Calling it twice for the same order adds the stock back twice. The
   order state machine allows only one cancellation, so call it only from `transitionOrder()`.

Design limits to be aware of (not bugs): staff RLS is role-based (section 2); the in-memory rate-limit fallback
is per server instance; there is no antivirus scan on uploads; `'unsafe-inline'` in the CSP (section 8).

## 12. Data protection (DPDP Act 2023): notes for the owner

Guidance only, **not legal advice**. Have a lawyer review the Privacy Policy and these practices.

- **Notice and consent**: collect personal data with a clear notice in English and Hindi at the point of
  collection (signup, checkout, enquiry, quote). Marketing e-mail / WhatsApp is opt-in
  (`profiles.marketing_opt_in`, `whatsapp_opt_in`, cart `reminder_consent`); analytics and the Meta Pixel load
  only after cookie consent. Consent must be as easy to withdraw as to give (unsubscribe links,
  `email_suppressions`).
- **Purpose limitation and minimisation**: use data only to fulfil orders, quotes and support, plus what the
  person consented to. Do not add form fields you do not need. Payment card data is never stored here.
- **Data-principal requests**: be ready to give a person a copy of their data (profile, addresses, orders,
  quotes: all keyed by the user id, exportable from Supabase), correct it, and erase it on request. Deleting the
  auth user cascades to profile, addresses, carts and notifications; orders and invoices are kept with the user
  link removed because tax law requires retention.
- **Retention**: define periods and write them in the Privacy Policy. Typical: invoices and order records for
  the period GST / income-tax law requires (commonly 8 years), enquiries and unconverted quotes 12–24 months,
  abandoned carts 90 days, logs (`message_log`, `rate_limits`, `webhook_events`) 6–12 months. Purge on a
  schedule.
- **Security safeguards**: the controls in this document, 2FA on all vendor accounts, least-privilege staff
  roles, backups with tested restores.
- **Breach notification**: keep a short incident procedure: contain, assess what was exposed, notify the Data
  Protection Board and affected people as the Act and its rules require, rotate secrets, record the incident.
- **Processors**: list them in the Privacy Policy (Supabase, Vercel, Razorpay, Resend, the courier, Meta /
  WhatsApp, Google Analytics, the SMS provider, Sentry if enabled, Anthropic if AI translation is used) and note
  which store data outside India.
- **Grievance contact**: publish a named contact (e-mail + postal address) for privacy requests on the Privacy
  and Contact pages and answer within the timelines the rules prescribe.
- **Children**: the site sells to adults and businesses; do not knowingly collect data from children. School
  uniform orders are placed by the institution or a parent.

## 13. Operational checklist

- [ ] 2FA on Supabase, Vercel, Razorpay, Resend, GitHub, registrar, Sentry.
- [ ] Only named people have the `admin` role; staff have the minimum permissions.
- [ ] `npm run db:check` and `npm run test:rls` pass after every migration (a new table must be classified in
      `tests/rls/public.test.ts` before the suite is green again: see docs/TESTING.md).
- [ ] Razorpay webhook secret, `APP_SECRET`, `CRON_SECRET` set in production and different from staging.
- [ ] Supabase "Leaked password protection" and e-mail confirmation enabled.
- [ ] `npm audit --omit=dev` reviewed monthly; Dependabot / Renovate enabled.
- [ ] Restore drill done (docs/DEPLOYMENT.md section 9).
