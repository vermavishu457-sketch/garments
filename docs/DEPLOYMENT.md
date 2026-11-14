# Deployment guide (Vercel + Supabase)

Work through this once for a **staging** deployment (Razorpay test keys, a `staging.` subdomain) and again for
**production**. Then go through [LAUNCH-CHECKLIST.md](LAUNCH-CHECKLIST.md).

Contents: [Supabase](#1-supabase) · [Vercel](#2-vercel) · [Environment variables](#3-environment-variables) ·
[Domain](#4-domain) · [E-mail DNS](#5-e-mail-resend-spf-dkim-dmarc) · [Razorpay](#6-razorpay) ·
[Shipping webhook](#7-shipping-webhook) · [Cron jobs](#8-cron-jobs) · [Backups](#9-backups-and-point-in-time-recovery) ·
[Sentry](#10-error-monitoring-sentry) · [Uptime](#11-uptime-monitoring) · [Search Console](#12-search-console-and-analytics) ·
[Releases and rollback](#13-releases-and-rollback)

---

## 1. Supabase

1. Create the project (Mumbai `ap-south-1`). Use a separate project for staging and production.
2. Push the schema from your machine:

   ```bash
   npx supabase login
   npx supabase link --project-ref <ref>
   npm run db:push
   ```

   This creates all tables, RLS policies, functions and the five storage buckets. Verify in the dashboard:
   Database → Tables shows "RLS enabled" on every table; Storage shows `media` (public) and `quote-files`,
   `payment-proofs`, `documents`, `returns` (private).

3. Authentication
   - **URL configuration**: Site URL `https://<your-domain>`; Redirect URLs `https://<your-domain>/auth/callback`
     and `https://<your-domain>/auth/confirm` (add the same two paths for staging and `http://localhost:3000`).
   - **Email**: configure custom SMTP (Resend: host `smtp.resend.com`, port 465, user `resend`, password = API
     key) so confirmation and reset mails come from your domain. In Authentication → Email templates, change
     the links to `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email` (Confirm signup) and
     `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery` (Reset password); the default
     links (which land on `/auth/callback`) also work but only in the browser that started the flow.
   - **Phone**: enable and connect your SMS provider (Twilio built in; MSG91 through the "Send SMS" hook).
     Complete DLT registration for the OTP template. Set OTP expiry to 5–10 minutes.
   - **Google**: add the OAuth client ID / secret. In Google Cloud the authorised redirect URI is
     `https://<ref>.supabase.co/auth/v1/callback`.
   - Auth → Rate limits: keep the defaults or lower them; the app adds its own limits on top
     (`lib/security/rate-limit.ts`).
4. Do **not** run `npm run db:seed` against production unless you want the labelled demo catalog there. If you
   do, remove it before launch with `npm run db:seed -- --remove`.
5. Create the first admin: sign up on the deployed site, then from your machine with the production keys in
   `.env.local`: `npm run admin:promote -- you@example.com`.

## 2. Vercel

1. Import the Git repository in Vercel. Framework preset: Next.js. Build command `npm run build`, install
   command `npm ci`, Node.js 22.x. No output directory override.
2. Function region: **Mumbai (bom1)** (Project Settings → Functions) so server code sits next to the database.
3. Add the environment variables (next section) for Production and Preview. Preview deployments should point at
   the **staging** Supabase project and Razorpay **test** keys, never at production.
4. Deploy. The first production build prerenders public pages in both languages; data changes made in the admin
   are picked up through tag revalidation, so no redeploy is needed for content.
5. `vercel.json` in the repo registers the cron jobs (section 8).

## 3. Environment variables

The full table with sources is in the [README](../README.md#3-environment-variables). Minimum for production:

| Group    | Variables                                                                                                  |
| -------- | ---------------------------------------------------------------------------------------------------------- |
| Site     | `NEXT_PUBLIC_SITE_URL` (`https://<your-domain>`, no trailing slash)                                        |
| Supabase | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`                   |
| Security | `APP_SECRET` (the app refuses to sign tokens in production without it), `CRON_SECRET`, `REVALIDATE_SECRET` |
| Payments | `NEXT_PUBLIC_RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`                            |
| E-mail   | `RESEND_API_KEY`, `EMAIL_FROM`, `STAFF_ALERT_EMAILS` (optional `EMAIL_REPLY_TO`)                           |
| Shipping | `SHIPPING_PROVIDER` plus that provider's keys (or leave `manual`)                                          |
| Optional | WhatsApp Cloud API, `ANTHROPIC_API_KEY`, GA4 / Meta Pixel IDs, Turnstile keys, `SENTRY_DSN`                |

Rules:

- Generate each secret separately (`openssl rand -hex 32`); never reuse staging secrets in production.
- Mark `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `APP_SECRET`, `CRON_SECRET`
  as **Sensitive** in Vercel.
- `NEXT_PUBLIC_*` values are inlined at build time: changing one needs a redeploy.
- Rotating `APP_SECRET` invalidates outstanding preview links, guest order / quote links and unconfirmed OTPs.

## 4. Domain

1. Vercel → Project → Domains → add `yourdomain.in` and `www.yourdomain.in`; choose one as primary (the other
   redirects with 308).
2. At your registrar add the records Vercel shows (apex `A 76.76.21.21`, `www` `CNAME cname.vercel-dns.com`, or
   use Vercel nameservers). TLS certificates are issued automatically.
3. Set `NEXT_PUBLIC_SITE_URL` to the primary domain and redeploy.
4. Update Supabase Auth Site URL / redirect URLs, the Google OAuth client, the Razorpay webhook URL and the
   courier webhook URL to the new domain.
5. The app sends `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`. Only submit the
   domain to <https://hstspreload.org> once **every** subdomain is HTTPS-only; it is hard to undo.

## 5. E-mail (Resend): SPF, DKIM, DMARC

1. Resend → Domains → Add domain. Use a sending subdomain if you prefer (for example `mail.yourdomain.in`).
2. Add the DNS records Resend shows, exactly as displayed (values are unique to your account):

   | Purpose           | Type | Host (typical)      | Value                                               |
   | ----------------- | ---- | ------------------- | --------------------------------------------------- |
   | SPF (return path) | TXT  | `send`              | `v=spf1 include:amazonses.com ~all`                 |
   | Bounce handling   | MX   | `send`              | `feedback-smtp.<region>.amazonses.com`, priority 10 |
   | DKIM              | TXT  | `resend._domainkey` | the public key from the dashboard                   |
   | DMARC             | TXT  | `_dmarc`            | `v=DMARC1; p=none; rua=mailto:dmarc@yourdomain.in`  |

3. Wait for "Verified" in Resend, then set `EMAIL_FROM` to an address on that domain.
4. DMARC rollout: start with `p=none` and read the aggregate reports for two weeks; move to `p=quarantine`, then
   `p=reject` once only Resend (and your mailbox provider) send as your domain. If you already have an SPF
   record on the same host, merge the `include:` into it; a host must not have two SPF records.
5. Send a test order and check the result at <https://www.mail-tester.com> and in Gmail → "Show original"
   (SPF, DKIM and DMARC should all say PASS).
6. Use the same domain for Supabase Auth SMTP so login mails are aligned too.

## 6. Razorpay

Test mode first (staging), then live.

1. Complete KYC and activate the account; enable the payment methods you want (UPI, cards, netbanking, wallets).
2. Account & Settings → API keys → generate. `rzp_test_…` for staging, `rzp_live_…` for production. Put the key
   ID in `NEXT_PUBLIC_RAZORPAY_KEY_ID` and the secret in `RAZORPAY_KEY_SECRET`.
3. Account & Settings → Webhooks → Add:
   - URL: `https://<your-domain>/api/webhooks/razorpay`
   - Secret: a random string → also `RAZORPAY_WEBHOOK_SECRET`
   - Events: `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed`
4. How the site treats payments (so you know what to test):
   - The webhook body is verified with HMAC-SHA256 over the **raw** body (`verifyWebhookSignature` in
     `lib/payments/razorpay.ts`); an invalid signature is rejected.
   - Each event id is stored in `webhook_events` (unique per provider + event id) and each gateway payment id is
     unique in `payments.provider_payment_id`, so retries cannot double count.
   - An order becomes paid **only** through the verified webhook (or the reconcile cron that asks Razorpay
     directly), never from the browser redirect.
5. Staging test: pay with a test UPI ID / test card, confirm the order moves to Confirmed, replay the webhook
   from the Razorpay dashboard (nothing should change), issue a refund from the admin.
6. Going live: swap the three variables to live values, create the **live-mode** webhook (test and live
   webhooks are separate), redeploy, place one real low-value order and refund it.
7. Settlement account, GST details on Razorpay invoices and the statement descriptor are set in the Razorpay
   dashboard, not in this app.

## 7. Shipping webhook

Only when `SHIPPING_PROVIDER` is `shiprocket` or `delhivery` (with `manual`, staff enter courier + AWB and no
webhook exists).

- URL: `https://<your-domain>/api/webhooks/shipping` (`app/api/webhooks/shipping/route.ts`; one URL for both
  couriers, the adapter selected by `SHIPPING_PROVIDER` parses the payload).
- Authentication: the provider must send the shared token you set in `SHIPROCKET_WEBHOOK_TOKEN` /
  `DELHIVERY_WEBHOOK_TOKEN`; a request without the right token is answered with 401. Shiprocket: Settings →
  API → Webhooks, put the token in the `x-api-key` header field. Delhivery: ask your account manager to enable
  push tracking to the URL with the token in `x-api-key` (or `Authorization: Token <token>`).
- Events are de-duplicated through `webhook_events`, and tracking updates move the shipment / order status
  (dispatched → out for delivery → delivered, RTO handling).
- Test: create one shipment on staging, trigger a status update, check the order timeline and the customer
  notification.

## 8. Cron jobs

`vercel.json` schedules (times are UTC):

| Path                             | Schedule       | Purpose                                                                |
| -------------------------------- | -------------- | ---------------------------------------------------------------------- |
| `/api/cron/reconcile-payments`   | `*/15 * * * *` | Ask Razorpay about pending online payments the webhook may have missed |
| `/api/cron/abandoned-carts`      | `0 * * * *`    | Reminder for carts with contact details + consent                      |
| `/api/cron/daily-summary`        | `30 3 * * *`   | Staff summary at 09:00 IST                                             |
| `/api/cron/overdue-reminders`    | `0 4 * * *`    | Balance / credit due reminders at 09:30 IST                            |
| `/api/preview/publish-scheduled` | `*/10 * * * *` | Publish pages whose scheduled time has passed                          |

- Every job requires `Authorization: Bearer $CRON_SECRET` (`lib/security/cron.ts`). Vercel adds this header
  automatically when the `CRON_SECRET` environment variable exists. Without the secret the routes answer 401.
- Crons run on the **production** deployment only.
- The Vercel Hobby plan allows only once-a-day crons. Use the Pro plan, or keep the two daily jobs on Vercel and
  call the frequent ones from an external scheduler (cron-job.org, GitHub Actions `schedule`, Supabase
  `pg_cron` + `pg_net`) with the same Bearer header.
- Manual test: `curl -i -H "Authorization: Bearer $CRON_SECRET" https://<your-domain>/api/cron/daily-summary`.

## 9. Backups and point-in-time recovery

- **Database**: Supabase takes daily backups on paid plans (retention depends on the plan; check Database →
  Backups). The Free plan has no restorable backups: do not run production on it.
- **PITR**: enable the Point-in-Time Recovery add-on for production (Database → Backups → Point in time). It
  lets you restore to any second inside the retention window, which matters for an order / payment ledger.
- **Independent copy**: schedule a weekly logical dump to storage you control:

  ```bash
  npx supabase db dump --linked -f backup-$(date +%F).sql            # schema
  npx supabase db dump --linked --data-only -f data-$(date +%F).sql  # data
  ```

- **Storage** (product media, payment proofs, quote files, documents) is **not** part of database backups. Sync
  the buckets periodically (Supabase Storage is S3-compatible: `rclone` / `aws s3 sync` with S3 access keys from
  Storage → Settings).
- **Restore drill**: once before launch and then twice a year, restore the latest backup into a scratch project,
  point a preview deployment at it and open an order. A backup that has never been restored is not a backup.
- **Schema** is in Git (`supabase/migrations`). Never edit the production schema in the dashboard; add a
  migration and run `npm run db:push`.

## 10. Error monitoring (Sentry)

### Built in (no SDK)

`instrumentation.ts` exports `onRequestError`. For every failed server request (pages, route handlers, server
actions) it writes one structured JSON line to the logs (`"event":"request_error"`, searchable in Vercel → Logs)
and, when `SENTRY_DSN` is set, forwards the error to Sentry's envelope endpoint with `fetch`
(`lib/monitoring/sentry.ts`, `captureException(error, context?)`). It never throws, waits at most two seconds
for Sentry, and adds no client JavaScript. Query strings, cookies and `Authorization` headers are never sent
(they can carry signed order / quote / preview tokens); `redirect()` / `notFound()` are not reported.

Code that catches and swallows its own errors (webhooks, cron jobs, notification fan-out) can report them
through the same path: `await reportError(error, { route: 'cron:reconcile-payments', extra: { orderId } })`
from `@/lib/monitoring`.

Setup: create a Sentry project (platform Next.js), copy the DSN into `SENTRY_DSN`, redeploy, trigger an error on
staging and confirm it appears.

Limits of the built-in forwarder: server errors only, no source-mapped stack traces, no browser errors, no
performance tracing, no release tracking.

### Recommended upgrade: full `@sentry/nextjs`

Do this when you want browser errors, readable stack traces and tracing.

1. `npx @sentry/wizard@latest -i nextjs` (or `npm i @sentry/nextjs` and follow the manual steps below).
2. Files the SDK needs:
   - `instrumentation.ts` – in `register()` import `./sentry.server.config` when `NEXT_RUNTIME === 'nodejs'` and
     `./sentry.edge.config` when `'edge'`; replace the body of `onRequestError` with
     `export const onRequestError = Sentry.captureRequestError;`
   - `sentry.server.config.ts`, `sentry.edge.config.ts` – `Sentry.init({ dsn: process.env.SENTRY_DSN,
tracesSampleRate: 0.1, sendDefaultPii: false })`
   - `instrumentation-client.ts` – `Sentry.init({ dsn: process.env.NEXT_PUBLIC_SENTRY_DSN, tracesSampleRate: 0.1 })`
     and `export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;`
   - `app/global-error.tsx` – call `Sentry.captureException(error)` in an effect.
   - `next.config.ts` – wrap the export: `withSentryConfig(config, { org, project, silent: !process.env.CI,
tunnelRoute: '/monitoring' })`.
3. Environment: `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, and in Vercel `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`,
   `SENTRY_PROJECT` for source-map upload during the build.
4. **CSP**: the browser SDK posts to `https://*.ingest.sentry.io`, which the current `connect-src` does not
   allow. Either use `tunnelRoute` (requests go to your own origin, no CSP change, also survives ad blockers) or
   add the ingest host to `connect-src` in `next.config.ts`.
5. **Performance**: the browser SDK adds JavaScript to every page. Keep Session Replay off on public pages, keep
   `tracesSampleRate` low, and re-run `npm run perf:budget` and Lighthouse CI after adding it. If the budget
   fails, load the client SDK only in the `(account)` and `(admin)` route groups.
6. **Privacy**: keep `sendDefaultPii: false`, scrub phone numbers / addresses in `beforeSend`, and mention Sentry
   as a processor in the privacy policy.
7. To avoid double reporting once the SDK is in place, make `captureException` in `lib/monitoring/sentry.ts`
   delegate to `Sentry.captureException` (keep `reportError` and its structured log line – other code calls it).

## 11. Uptime monitoring

Use any external monitor (Better Stack, UptimeRobot, Checkly, Pingdom) from an Indian or Singapore location:

| Check           | URL                                 | Expect                            | Interval |
| --------------- | ----------------------------------- | --------------------------------- | -------- |
| Home page       | `https://<your-domain>/`            | 200 + your brand name in the body | 1–5 min  |
| Hindi home page | `https://<your-domain>/hi`          | 200                               | 5 min    |
| A product page  | one real product URL                | 200 + product name                | 5 min    |
| Sitemap         | `https://<your-domain>/sitemap.xml` | 200                               | 30 min   |
| Supabase        | <https://status.supabase.com> feed  | subscribe                         | –        |
| Razorpay        | <https://status.razorpay.com> feed  | subscribe                         | –        |

Also: alert on TLS certificate expiry and domain expiry, send alerts to phone (SMS / WhatsApp / call), not only
e-mail, and enable Vercel → Observability alerts for error-rate spikes. Check Razorpay Dashboard → Webhooks for
failed deliveries weekly; Razorpay disables a webhook that keeps failing.

## 12. Search Console and analytics

1. <https://search.google.com/search-console> → add a **Domain** property (DNS TXT verification covers
   `www` and non-`www`). Alternatively paste the HTML-tag code into Admin → Settings → Site settings → SEO
   (Google site verification); the root layout renders it.
2. Submit `https://<your-domain>/sitemap.xml`. Check that `robots.txt` allows crawling and that staging /
   preview deployments are not indexed (Vercel preview URLs send `X-Robots-Tag: noindex` by default).
3. URL Inspection → test the home page, a category, a product and `/hi`: rendered HTML must contain the full
   text (it does without JavaScript) and the hreflang pair.
4. Bing Webmaster Tools: import from Search Console, or paste its code into the same SEO settings section.
5. Rich results test (<https://search.google.com/test/rich-results>) on a product and the FAQ pages.
6. GA4 / Meta Pixel: set `NEXT_PUBLIC_GA_MEASUREMENT_ID` / `NEXT_PUBLIC_META_PIXEL_ID`. They load only after the
   visitor consents. Link GA4 to Search Console.
7. Google Business Profile: create / claim it and add the link in Site settings → Social.
8. Enable **Speed Insights** in the Vercel project for real-user Core Web Vitals (docs/PERFORMANCE.md).

## 13. Releases and rollback

- `main` deploys to production; every pull request gets a preview deployment and must pass CI
  (`.github/workflows/ci.yml`: lint, typecheck, `db:check`, unit + RLS tests, demo-mode build, bundle checks,
  Lighthouse CI). The Playwright job runs the demo-mode specs too but is marked `continue-on-error` until you
  have seen it stable on your runners; make it blocking by deleting that line. Protect `main` in GitHub
  (Settings → Branches) and require the `verify` and `lighthouse` checks.
- **Database changes**: add a migration file, run `npm run db:check` and `npm run db:types`, push to staging
  (`npm run db:push`), test, then push to production **before** deploying code that needs it. Write migrations
  so the previous code version still works (add columns first, drop later).
- **Rollback (code)**: Vercel → Deployments → previous deployment → "Instant Rollback".
- **Rollback (data)**: PITR restore (section 9). Prefer a forward-fix migration when possible.
- **Secrets rotation**: rotate `SUPABASE_SERVICE_ROLE_KEY` (Supabase → API → roll), Razorpay keys and webhook
  secret, `CRON_SECRET`, `APP_SECRET` at least yearly and whenever someone with access leaves. Redeploy after
  each change.
