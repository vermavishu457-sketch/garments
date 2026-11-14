# Garments manufacturer website

Production website for an Indian garments **manufacturer**: B2B bulk orders first (RFQ → quotation → advance →
production → dispatch), D2C retail second (cart → checkout → Razorpay / bank transfer / COD), in English and
Hindi, with an admin panel and a page builder.

Stack: Next.js 16 (App Router, React 19) · Supabase (Postgres, Auth, Storage, RLS) · Tailwind 3.4 · next-intl ·
Razorpay · Resend · GSAP + Lenis on desktop only. Architecture and conventions: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

| Document                                             | What it covers                                                         |
| ---------------------------------------------------- | ---------------------------------------------------------------------- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)         | Folder map, data-access rules, auth, i18n, design system, motion rules |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)             | Vercel + Supabase step by step, DNS, Razorpay live mode, monitoring    |
| [docs/LAUNCH-CHECKLIST.md](docs/LAUNCH-CHECKLIST.md) | Everything to tick off before going live                               |
| [docs/SECURITY.md](docs/SECURITY.md)                 | Threat model, RLS model, headers / CSP, known gaps                     |
| [docs/PERFORMANCE.md](docs/PERFORMANCE.md)           | Budgets, zero-animation-JS-on-mobile guarantee, Lighthouse CI, RUM     |
| [docs/TESTING.md](docs/TESTING.md)                   | Unit, RLS and Playwright suites and the env they need                  |

---

## 1. Quick start (demo mode, no accounts needed)

Requires Node.js ≥ 20.9 (CI uses Node 22).

```bash
npm install
cp .env.example .env.local      # leave the Supabase keys empty for now
npm run dev                     # http://localhost:3000  (Hindi: http://localhost:3000/hi)
```

Without the Supabase keys the site runs in **demo mode**: public pages render from the labelled sample catalog
in `lib/demo/catalog.ts` and the default page content in `content/pages/*`. A ribbon at the top says so. Every
action that would write (enquiry, quote, checkout, login, admin) returns a friendly "connect Supabase" message
instead of failing. `/account` and `/admin` redirect to `/login`.

Checks that need no backend:

```bash
npm run typecheck && npm run lint
npm run db:check        # applies every migration to an in-memory Postgres and checks RLS is on everywhere
npm run test            # unit tests + RLS test suite (in-memory Postgres, no Docker)
```

## 2. Connect Supabase

1. **Create a project** at <https://supabase.com/dashboard> (region: Mumbai `ap-south-1` is closest to your
   buyers). Note the database password.
2. **Keys** → Project Settings → API. Put them in `.env.local`:
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only).
   Also set `APP_SECRET` (`openssl rand -hex 32`).
3. **Link the CLI and push the schema**

   ```bash
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npm run db:push          # applies supabase/migrations/*.sql (schema, RLS policies, functions, storage)
   ```

   **Storage buckets come from the migrations** (`20260101000009_storage.sql`): `media` (public) and
   `quote-files`, `payment-proofs`, `documents`, `returns` (private). Do not create them by hand.

4. **Auth providers** (Dashboard → Authentication)
   - **URL configuration**: Site URL = your site (`http://localhost:3000` locally). Redirect URLs:
     `<site>/auth/callback` (OAuth, magic links) and `<site>/auth/confirm` (e-mail confirmation, password
     reset) for both `http://localhost:3000` and `https://<your-domain>`.
   - **Email**: enabled by default. For production set custom SMTP (Resend SMTP works) so auth mails come from
     your domain and are not limited by Supabase's built-in sender. Recommended: point the e-mail templates
     straight at this site so links work on any device (`app/auth/confirm/route.ts`):
     `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email` (Confirm signup) and
     `…&type=recovery` (Reset password).
   - **Phone OTP**: enable the Phone provider and connect an SMS provider. Twilio is built in; MSG91 (common in
     India) is connected through Supabase's "Send SMS" auth hook. SMS to Indian numbers needs DLT registration
     of your sender ID and OTP template with the provider. Until this is done, phone login will not deliver codes.
   - **Google**: create an OAuth client (Google Cloud Console → Credentials → Web application). Authorised
     redirect URI: `https://<your-project-ref>.supabase.co/auth/v1/callback`. Paste the client ID and secret
     into Supabase → Authentication → Providers → Google.

5. **Seed demo data (optional but useful for a first look at the admin)**

   ```bash
   npm run db:seed
   ```

   Safe to repeat: a second run only adds what is missing and never overwrites rows you have edited. It
   inserts the demo catalog (categories, size charts, products, variants, price tiers, FAQs — all flagged
   `is_demo = true` and labelled in the UI), four shipping zones named "Sample – edit me …" (created
   **inactive**, so sample rates are never charged before you review them), and the built-in pages from
   `content/pages` as published pages (version 1, English + Hindi) so they are editable in Admin → Pages.
   It deliberately writes **no** site settings: the missing `brand` row is what keeps the placeholder ribbon
   up until you save your real brand details.

   | Command                        | Effect                                                               |
   | ------------------------------ | -------------------------------------------------------------------- |
   | `npm run db:seed -- --dry-run` | Print what would be written; needs no keys and touches nothing       |
   | `npm run db:seed -- --reset`   | Also put demo rows you have edited back to the shipped sample values |
   | `npm run db:seed -- --remove`  | Delete the demo catalog and the sample zones again (pages are kept)  |

   The same removal is available in Admin → Products → "Remove demo data".

   SQL-only alternative for a local `supabase db reset`: `supabase/seed.sql`.

6. **Make yourself admin**: sign up on the site first (`/signup`), then

   ```bash
   npm run admin:promote -- you@example.com            # role admin
   npm run admin:promote -- helper@example.com staff --permissions=orders,products
   npm run admin:promote -- former@example.com customer   # take admin / staff access away again
   ```

   Then open `/admin` (sign out and in again if you were already signed in). Running the command without
   arguments lists the staff permission names.

7. Optional: regenerate types from the live project with `npm run db:types:remote` (the committed
   `types/database.ts` is generated from the migrations with `npm run db:types`).

Local Supabase (Docker) also works: `supabase/config.toml` is included, so `npx supabase start` then
`npx supabase db reset` gives you a local stack with the migrations and `supabase/seed.sql` applied.

## 3. Environment variables

Copy `.env.example` to `.env.local`. Nothing is required for demo mode. `NEXT_PUBLIC_*` values are visible in
the browser; everything else is server only (read through `lib/env.ts`).

| Variable                         | Needed for                                                                              | Where to get it / notes                                                          |
| -------------------------------- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| **Site**                         |                                                                                         |                                                                                  |
| `NEXT_PUBLIC_SITE_URL`           | Canonical URLs, sitemap, e-mail links, OG images                                        | Your public origin, no trailing slash. Falls back to the Vercel production URL   |
| **Supabase**                     |                                                                                         |                                                                                  |
| `NEXT_PUBLIC_SUPABASE_URL`       | Everything beyond demo mode                                                             | Supabase → Project Settings → API                                                |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY`  | Everything beyond demo mode                                                             | Same page (anon / publishable key). Safe in the browser; RLS applies             |
| `SUPABASE_SERVICE_ROLE_KEY`      | Admin actions, checkout, webhooks, public forms, `db:seed`, `admin:promote`             | Same page. **Bypasses RLS – never expose**                                       |
| **Razorpay**                     |                                                                                         |                                                                                  |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID`    | Online payments                                                                         | Razorpay Dashboard → Account & Settings → API keys (`rzp_test_…` / `rzp_live_…`) |
| `RAZORPAY_KEY_SECRET`            | Creating Razorpay orders, refunds, checkout signature                                   | Shown once when the key is generated                                             |
| `RAZORPAY_WEBHOOK_SECRET`        | Verifying the webhook (the only thing that marks an order paid)                         | The secret you type when creating the webhook                                    |
| **Shipping**                     |                                                                                         |                                                                                  |
| `SHIPPING_PROVIDER`              | Courier integration: `shiprocket`, `delhivery` or `manual` (default)                    | CONFIRM your provider. `manual` = staff type courier + AWB                       |
| `SHIPROCKET_EMAIL`               | Shiprocket API                                                                          | Shiprocket → Settings → API → API user                                           |
| `SHIPROCKET_PASSWORD`            | Shiprocket API                                                                          | Same API user                                                                    |
| `SHIPROCKET_PICKUP_LOCATION`     | Shiprocket shipments                                                                    | Pickup address nickname in Shiprocket (default `Primary`)                        |
| `SHIPROCKET_WEBHOOK_TOKEN`       | Authenticating Shiprocket tracking webhooks                                             | A random string you choose and enter in Shiprocket's webhook settings            |
| `DELHIVERY_API_TOKEN`            | Delhivery API                                                                           | Delhivery One → Settings → API setup                                             |
| `DELHIVERY_PICKUP_NAME`          | Delhivery shipments                                                                     | Registered warehouse / pickup name                                               |
| `DELHIVERY_WEBHOOK_TOKEN`        | Authenticating Delhivery tracking webhooks                                              | A random string you choose and share with Delhivery                              |
| **E-mail (Resend)**              |                                                                                         |                                                                                  |
| `RESEND_API_KEY`                 | Transactional e-mail                                                                    | <https://resend.com> → API keys                                                  |
| `EMAIL_FROM`                     | Sender, e.g. `"Your Brand <orders@yourdomain.in>"`                                      | Must be on a domain verified in Resend (SPF / DKIM)                              |
| `EMAIL_REPLY_TO`                 | Reply-To header (optional)                                                              | Your sales inbox                                                                 |
| `STAFF_ALERT_EMAILS`             | New enquiry / quote / order alerts, daily summary                                       | Comma-separated staff inboxes                                                    |
| **WhatsApp**                     |                                                                                         |                                                                                  |
| `WHATSAPP_CLOUD_API_TOKEN`       | Automated WhatsApp messages (optional)                                                  | Meta for Developers → WhatsApp → API setup (permanent system-user token)         |
| `WHATSAPP_PHONE_NUMBER_ID`       | Automated WhatsApp messages (optional)                                                  | Same page. Click-to-chat links need only the number in Site settings             |
| **AI translation**               |                                                                                         |                                                                                  |
| `ANTHROPIC_API_KEY`              | Admin "Translate with AI, then review" Hindi drafts (optional)                          | <https://console.anthropic.com>                                                  |
| `AI_TRANSLATE_MODEL`             | Model used for those drafts                                                             | Default in `.env.example`                                                        |
| **Analytics**                    |                                                                                         |                                                                                  |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID`  | GA4 (loaded only after consent)                                                         | GA4 → Admin → Data streams (`G-…`)                                               |
| `NEXT_PUBLIC_META_PIXEL_ID`      | Meta Pixel (loaded only after consent)                                                  | Meta Events Manager                                                              |
| **Security**                     |                                                                                         |                                                                                  |
| `APP_SECRET`                     | Signs preview links, guest order / quote tokens, OTP hashes. **Required in production** | `openssl rand -hex 32`                                                           |
| `CRON_SECRET`                    | Protects `/api/cron/*` and the scheduled-publish job                                    | `openssl rand -hex 32`. Vercel Cron sends it as a Bearer token                   |
| `REVALIDATE_SECRET`              | Protects `/api/revalidate`                                                              | `openssl rand -hex 32`                                                           |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Cloudflare Turnstile on public forms (optional)                                         | Cloudflare dashboard → Turnstile                                                 |
| `TURNSTILE_SECRET_KEY`           | Server-side Turnstile verification (optional)                                           | Same widget                                                                      |
| **Monitoring**                   |                                                                                         |                                                                                  |
| `SENTRY_DSN`                     | Forwarding server errors to Sentry (optional)                                           | Sentry → Project → Client keys (DSN)                                             |
| `NEXT_PUBLIC_SENTRY_DSN`         | Reserved for browser error reporting with the full `@sentry/nextjs` SDK                 | Same DSN. Not used by the built-in forwarder (see docs/DEPLOYMENT.md)            |

End-to-end test variables (`E2E_BASE_URL`, `E2E_SUPABASE`, `E2E_ADMIN_EMAIL`, …) are documented in
[docs/TESTING.md](docs/TESTING.md).

## 4. Scripts

| Command                      | What it does                                                                                               |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `npm run dev`                | Development server (Turbopack)                                                                             |
| `npm run build`              | Production build                                                                                           |
| `npm run start`              | Serve the production build                                                                                 |
| `npm run lint`               | ESLint (includes the rule that blocks GSAP / Lenis / three imports outside `components/motion`)            |
| `npm run lint:fix`           | ESLint with auto-fix                                                                                       |
| `npm run format`             | Prettier write                                                                                             |
| `npm run format:check`       | Prettier check                                                                                             |
| `npm run typecheck`          | `tsc --noEmit` (strict)                                                                                    |
| `npm run test`               | Vitest: unit tests + RLS suite                                                                             |
| `npm run test:watch`         | Vitest watch mode                                                                                          |
| `npm run test:rls`           | Only the RLS suite (`tests/rls`, in-memory Postgres)                                                       |
| `npm run test:e2e`           | Playwright (builds nothing: run `npm run build` first; server on port 3100)                                |
| `npm run analyze`            | Bundle analyzer report (`ANALYZE=true next build --webpack`)                                               |
| `npm run perf:mobile-bundle` | After a build: fails if GSAP / ScrollTrigger / Lenis / three are in any initial JS chunk                   |
| `npm run perf:budget`        | After a build: initial-JS gzip budget per page + image size budget for `/public`                           |
| `npm run lhci`               | Lighthouse CI, mobile (`lighthouserc.json`). Desktop: `npm run lhci -- --config=lighthouserc.desktop.json` |
| `npm run db:check`           | Apply all migrations to an in-memory Postgres and verify RLS is enabled on every table                     |
| `npm run db:types`           | Regenerate `types/database.ts` from the migrations                                                         |
| `npm run db:types:remote`    | Regenerate `types/database.ts` from the linked Supabase project                                            |
| `npm run db:push`            | Push `supabase/migrations` to the linked Supabase project                                                  |
| `npm run db:seed`            | Insert labelled demo data + default pages (`-- --dry-run`, `-- --reset`, `-- --remove`)                    |
| `npm run admin:promote`      | `-- you@example.com [admin\|staff\|customer] [--permissions=a,b]` – set a user's role (service role)       |
| `npm run prepare`            | Installs the Husky pre-commit hook (lint-staged: ESLint + Prettier on staged files)                        |

## 5. Project structure

See the folder map in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). In one line: `app/[locale]/(public|auth|account|admin)`
for pages, `app/api` for webhooks / cron / documents, `components/blocks` for page-builder blocks,
`components/motion` for the desktop-only animation layer, `lib/*` for domain logic (pricing, GST, orders,
payments, shipping, security), `supabase/migrations` for SQL, `tests/{unit,rls,e2e}` for tests.

## 6. Placeholders and business decisions to CONFIRM

Nothing in this repo is a fact about your business. Every value below ships as a neutral default or a clearly
marked sample, and is edited in the admin panel (no code change). Until the **Brand** section has been saved once,
the public site shows a "placeholder content" ribbon (`DemoRibbon` in `components/layout/SiteChrome.tsx`).

Admin paths below are the sidebar entries defined in `lib/admin/nav.ts`. The sections inside
**Settings → Site settings** correspond to the keys in `lib/data/settings-schema.ts`.

### Placeholders

| Placeholder                                              | Default shipped                                | Where to set it                                                                                                           |
| -------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `[BRAND NAME]`, legal name, tagline, description, logo   | "Your Brand", "Your Brand Garments Pvt. Ltd."  | Admin → Settings → Site settings → Brand (`/admin/settings`)                                                              |
| `[CITY, STATE]`                                          | "Your City", state empty                       | Site settings → Brand **and** Contact. The state must be picked from the list: it decides CGST + SGST vs IGST             |
| Phone, WhatsApp number, e-mails, address, hours, map     | `+91 00000 00000`, `sales@example.com`, …      | Site settings → Contact                                                                                                   |
| GSTIN, PAN, CIN, Udyam                                   | empty (hidden until set)                       | Site settings → Legal; invoice numbering in Settings → Tax & invoices (`/admin/settings/tax`)                             |
| Certifications (ISO, OEKO-TEX, GOTS, BIS …)              | empty list → section hidden                    | Site settings → Legal. Add only certificates you actually hold                                                            |
| Bank account + UPI ID (shown for bank-transfer payments) | empty                                          | Site settings → Bank                                                                                                      |
| Factory statistics (years, capacity, machines, team …)   | all `null` → the stats block hides empty items | Site settings → Stats                                                                                                     |
| Social / marketplace links                               | empty                                          | Site settings → Social                                                                                                    |
| Page text and photos (home, about, factory, legal pages) | Neutral copy + `/placeholders/*.svg` images    | Admin → Content → Pages (page builder), Admin → Content → Media library                                                   |
| Products, prices, tiers, size charts, FAQs               | Demo catalog flagged `is_demo`                 | Admin → Catalog → Products / Categories / Size charts; Admin → Content → FAQs. Remove demo: `npm run db:seed -- --remove` |
| Testimonials and client logos                            | none → blocks stay hidden                      | Admin → Marketing → Testimonials & logos (shown only when approved **and** permission confirmed)                          |
| Product reviews                                          | none                                           | Written by verified buyers, moderated in Admin → Marketing → Reviews                                                      |
| SEO title template, default OG image, site verification  | `%s \| {brand}`, none                          | Site settings → SEO                                                                                                       |
| Announcement bar                                         | off                                            | Site settings → Announcement                                                                                              |
| Sender address for e-mail                                | `"Your Brand <orders@example.com>"`            | `EMAIL_FROM` env var                                                                                                      |

### CONFIRM (decisions only you can make)

| Decision                                                                                | Default shipped                                        | Where to set it                                                                                                 |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| MOQ per product / default MOQ per category                                              | Sample values on demo rows; new products default to 50 | Admin → Catalog → Products (MOQ) and Categories (default MOQ, lead time)                                        |
| Retail prices, MRP, B2B tier prices                                                     | Sample values on demo rows                             | Admin → Catalog → Products (variants and price tiers)                                                           |
| Whether B2B tier prices are public                                                      | `login` (visible after sign-in)                        | Site settings → Catalog (`public` / `range` / `login` / `approved`); per-product override in the product editor |
| GST rate and HSN code per product                                                       | 5 % default, sample HSN on demo rows                   | Admin → Catalog → Products. Confirm rates with your CA                                                          |
| Advance % for bulk orders                                                               | 50                                                     | Site settings → Commerce (default); per quote in Admin → Sales → Quotes (RFQ)                                   |
| Quote validity (days)                                                                   | 7                                                      | Site settings → Commerce                                                                                        |
| Sample charge, refundable against order                                                 | ₹0, not refundable                                     | Site settings → Commerce                                                                                        |
| Payment auto-reconcile window "[X] hours" on How to order                               | 24                                                     | Site settings → Commerce                                                                                        |
| Return window (days), bulk / custom cancellation terms                                  | 7 days; neutral wording                                | Site settings → Commerce, and the Terms / Returns pages in Admin → Content → Pages                              |
| Credit terms for approved buyers                                                        | Credit limit ₹0, 0 days                                | Admin → Customers → B2B approvals (per buyer)                                                                   |
| COD on / off, COD fee, COD order limit                                                  | COD **off**, fee ₹0, limit ₹0                          | Admin → Settings → Shipping rules (`/admin/settings/shipping`)                                                  |
| Shipping charge: flat or weight based, free above ₹X                                    | flat ₹0, no free threshold                             | Admin → Settings → Shipping rules (zones, rates, delivery-time table)                                           |
| Pincodes with COD blocked / no delivery (high RTO)                                      | none                                                   | Admin → Settings → Shipping rules (pincode rules)                                                               |
| Courier provider (Shiprocket / Delhivery / manual)                                      | `manual`                                               | `SHIPPING_PROVIDER` env var + that provider's keys                                                              |
| Customization charges (print, embroidery, labels, tags, packaging) and minimum quantity | ₹0 each, minimum 50                                    | Site settings → Customization                                                                                   |
| Show stock counts on product pages; made-to-order per product                           | counts hidden                                          | Site settings → Catalog; "Made to order" on each product                                                        |
| Invoice / proforma / credit-note prefixes                                               | `INV`, `PI`, `CN`                                      | Admin → Settings → Tax & invoices                                                                               |
| First-order coupon, other coupons                                                       | none                                                   | Admin → Marketing → Coupons; code referenced in Site settings → Commerce                                        |
| Staff alert inboxes, daily summary on / off                                             | none, on                                               | Site settings → Notifications (private) or `STAFF_ALERT_EMAILS`                                                 |
| Legal pages (Terms, Privacy / DPDP, Shipping, Returns)                                  | Neutral starting text                                  | Admin → Content → Pages. Have a lawyer review before launch                                                     |

## 7. What still needs live credentials to be verified

Everything below is implemented and covered by unit / RLS tests where the logic is pure, but **was not exercised
against the live third-party service in this build** because that needs your accounts. Test each one on a
staging deployment before launch (the launch checklist walks through it).

| Integration                               | What to verify with real keys                                                                                                                               |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Razorpay**                              | Test-mode checkout (UPI, card), webhook delivery + signature check, duplicate webhook is ignored, refund, then repeat once in live mode with a small amount |
| **Courier APIs** (Shiprocket / Delhivery) | Serviceability check, AWB + label creation, pickup, tracking webhook → order status. `manual` mode needs no API                                             |
| **Resend**                                | Domain verification (SPF / DKIM / DMARC), that every transactional mail arrives and is not in spam, bounce handling                                         |
| **WhatsApp Cloud API**                    | Template approval by Meta, a real template send. Click-to-chat links work without it                                                                        |
| **Phone OTP** (MSG91 / Twilio)            | SMS provider + DLT template in Supabase Auth, OTP delivery to Indian numbers, rate limits                                                                   |
| **Google sign-in**                        | OAuth consent screen published, redirect URIs for the production domain                                                                                     |
| **AI translation**                        | `ANTHROPIC_API_KEY` set, draft quality reviewed by a Hindi speaker (drafts are never auto-published)                                                        |
| **Cloudflare Turnstile**                  | Widget renders on public forms and the server check passes / fails correctly                                                                                |
| **Sentry**                                | A forced server error shows up in the Sentry project                                                                                                        |
| **Vercel Cron**                           | Each job in `vercel.json` returns 200 with the cron secret and 401 without                                                                                  |
| **Lighthouse numbers**                    | Budgets are enforced in CI on placeholder images; re-measure with your real photos (docs/PERFORMANCE.md)                                                    |

## 8. Deploying

Follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), then [docs/LAUNCH-CHECKLIST.md](docs/LAUNCH-CHECKLIST.md).
