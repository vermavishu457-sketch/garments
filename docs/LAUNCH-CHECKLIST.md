# Launch checklist

Tick every box on **staging** first, then repeat sections 1, 4, 5, 9 and 10 on production. Setup steps are in
[DEPLOYMENT.md](DEPLOYMENT.md); where each setting lives in the admin is in the
[README](../README.md#6-placeholders-and-business-decisions-to-confirm).

## 1. Accounts and access

- [ ] Supabase, Vercel, Razorpay, Resend, GitHub, domain registrar: owned by the business (not a freelancer's
      personal account), 2FA enabled, a second owner added.
- [ ] Production Supabase project is on a paid plan with backups; PITR enabled.
- [ ] Vercel plan supports the cron schedules in `vercel.json` (Pro), or an external scheduler is configured.
- [ ] First admin created with `npm run admin:promote`; staff accounts have only the permissions they need.
- [ ] Test / demo accounts removed from production.

## 2. Business decisions (the CONFIRM list)

- [ ] MOQ per product and default MOQ per category.
- [ ] Retail prices, MRP and B2B tier prices; B2B price visibility (public / range / login / approved).
- [ ] GST rate + HSN code on every product, confirmed with your CA. GSTIN and seller **state** set (drives
      CGST + SGST vs IGST). E-invoicing / e-way-bill obligations checked with your CA.
- [ ] Advance %, balance timing, quote validity, credit terms, cancellation / deposit terms: set in settings
      **and** written in the Terms page.
- [ ] Sample charge and whether it is adjusted against the order.
- [ ] COD: on or off; fee; order-value cap; blocked pincodes.
- [ ] Shipping: flat or weight based, zones, free-shipping threshold, delivery-time table, dispatch days.
- [ ] Courier provider chosen (`SHIPPING_PROVIDER`) and account active.
- [ ] Customization charges (print, embroidery, labels, tags, packaging) and minimum quantity.
- [ ] Return window, defect-claim process and proof required.
- [ ] Lead times per product are realistic for current capacity.
- [ ] Made-to-order vs ready stock per product; stock counts shown or hidden; opening stock entered.

## 3. Content (nothing fabricated)

- [ ] Brand section saved in Admin → Settings → Site settings → the placeholder ribbon is gone.
- [ ] No "Your Brand", "Your City", `example.com`, `00000` or `{token}` text anywhere on the public site
      (search the home, about, contact, footer, invoices and e-mails).
- [ ] Demo catalog removed (`npm run db:seed -- --remove`) or every demo product replaced; no "Demo" labels.
- [ ] "Sample – edit me" shipping zones replaced with real zones.
- [ ] Real photos and videos uploaded with alt text; no `/placeholders/*.svg` left on published pages.
- [ ] Factory statistics filled in with true numbers, or left empty (empty ones stay hidden).
- [ ] Certifications listed only if you hold them, with certificate numbers.
- [ ] Testimonials and client logos only with written permission (permission box ticked); none invented.
- [ ] Size charts are your real measurements with tolerance; colour-variation disclaimer present.
- [ ] Every statement about quality checks, capacity and process on Home / About / Factory is true.
- [ ] Hindi: every public page reviewed by a Hindi speaker; AI-drafted translations marked reviewed.
- [ ] Legal pages (Terms, Privacy with DPDP wording, Shipping, Returns / Refund, Payments) reviewed by a lawyer;
      grievance contact published.
- [ ] Bank details and UPI ID double-checked by a second person (a typo sends customer money elsewhere).
- [ ] WhatsApp number, phone, e-mail, address and opening hours correct; map link opens the right place.

## 4. Payments

- [ ] Razorpay KYC complete, live mode activated, settlement account verified.
- [ ] Live keys + live webhook (`/api/webhooks/razorpay`) with its own secret; events selected.
- [ ] Staging, test mode: UPI success, card success, payment failure, user closes the popup, duplicate webhook
      replay (no double count), refund.
- [ ] Production: one real low-value order paid by UPI, confirmation e-mail received, invoice PDF correct
      (GSTIN, HSN, CGST / SGST or IGST split, amount in words), then refunded with a credit note.
- [ ] Bank transfer: customer submits UTR + screenshot → appears in Admin → Payments to verify → verify →
      order confirmed. Reject path tested too.
- [ ] B2B advance: quote accepted → advance paid → order confirmed → balance requested before dispatch.
- [ ] COD (if enabled): limit, fee, OTP / confirmation and blocked pincode behave as configured.
- [ ] Payment reconcile cron runs (an order whose webhook was blocked still becomes paid).

## 5. Orders, quotes and shipping

- [ ] Retail order end to end on a phone: product → cart → checkout → pay → order page → tracking page.
- [ ] Guest checkout works; signing up later with the same verified e-mail / phone shows the order.
- [ ] RFQ end to end: quote form with files → admin prices it → buyer receives PDF → negotiates → accepts →
      order created.
- [ ] Business signup → admin approves → wholesale prices visible to that buyer only.
- [ ] Stock decreases on a paid retail order and returns on cancellation; out-of-stock cannot be bought.
- [ ] Coupon: valid, expired, minimum order, per-user limit.
- [ ] Shipping charge and delivery estimate are right for a local, a metro and a remote pincode.
- [ ] Courier: shipment created, label prints, tracking updates the timeline (or manual AWB entry works).
- [ ] Bulk dispatch by transport: LR number / e-way bill recorded.
- [ ] Return / defect claim with photos; refund recorded.
- [ ] Order status changes only follow allowed transitions; customer cancel works only before production.

## 6. Notifications

- [ ] Resend domain verified; SPF, DKIM, DMARC pass (check a received mail's headers).
- [ ] Every e-mail received in Gmail and Outlook, not in spam, correct brand / links / language: signup
      confirmation, password reset, order placed, payment received, bank-transfer verified / rejected,
      dispatched, delivered, quote received, quotation sent, B2B approved, enquiry acknowledgement.
- [ ] Staff alerts arrive at `STAFF_ALERT_EMAILS`; daily summary arrives at 09:00 IST.
- [ ] WhatsApp click-to-chat opens the right number with the prefilled message; Cloud API templates approved
      and one real send verified (if used).
- [ ] Phone OTP SMS arrives on Jio, Airtel and Vi numbers (DLT template approved).
- [ ] Unsubscribe link works and the address lands in the suppression list.
- [ ] Admin → Settings → Message log shows sends and failures.

## 7. SEO and analytics

- [ ] `NEXT_PUBLIC_SITE_URL` is the final HTTPS domain; canonical and hreflang (`en-IN`, `hi-IN`) tags correct.
- [ ] `/robots.txt` allows crawling on production; `/sitemap.xml` lists products, categories and pages in both
      languages; `/llms.txt` has the real brand facts.
- [ ] Unique title + description on home, each category, each product; OG image set.
- [ ] Structured data valid in the Rich Results Test (Organization, Product, FAQ, Breadcrumb).
- [ ] Search Console property verified, sitemap submitted; Bing Webmaster Tools too.
- [ ] Google Business Profile claimed, with the website link.
- [ ] GA4 and Meta Pixel fire only after consent; purchase and quote-request events recorded.
- [ ] Redirects from the old website's URLs added in Admin → Content → Redirects.
- [ ] 404 page works; no broken internal links (crawl once with Screaming Frog or similar).

## 8. Performance and accessibility

- [ ] CI is green: `perf:mobile-bundle`, `perf:budget`, Lighthouse CI mobile + desktop.
- [ ] Playwright demo-mode specs pass locally (`npm run build && npm run test:e2e`) and the backend flows have
      been run once against a staging Supabase project ([TESTING.md](TESTING.md#4-browser-tests-playwright-testse2e)).
- [ ] Lighthouse re-run on production with real photos; numbers recorded in
      [PERFORMANCE.md](PERFORMANCE.md#8-before--after-numbers).
- [ ] Mobile LCP < 2.0 s, CLS < 0.05, no animation JavaScript on phones (manual checks in PERFORMANCE.md §5).
- [ ] Site fully readable with JavaScript disabled and with reduced motion.
- [ ] Keyboard only: skip link, menus, cart, checkout, quote form all usable with visible focus.
- [ ] Screen reader spot check (TalkBack or VoiceOver) on home, product, checkout in English and Hindi.
- [ ] Tested on a low-end Android phone on mobile data, iPhone Safari, and desktop Chrome / Edge / Firefox /
      Safari.
- [ ] Vercel Speed Insights enabled.

## 9. Security

- [ ] All production secrets set, unique, marked Sensitive: `SUPABASE_SERVICE_ROLE_KEY`, `APP_SECRET`,
      `CRON_SECRET`, `REVALIDATE_SECRET`, Razorpay secrets, webhook tokens.
- [ ] `npm run db:check` and `npm run test` pass on the commit being deployed.
- [ ] Supabase dashboard: RLS enabled on every table; storage buckets private except `media`.
- [ ] Logged in as a normal customer: `/admin` is refused; another customer's order URL shows nothing.
- [ ] Anonymous: a private file URL (payment proof, quote file) is not downloadable; signed links expire.
- [ ] Security headers present (check <https://securityheaders.com>); CSP reports no blocked first-party
      resource in the browser console on home, product, checkout (Razorpay popup) and admin.
- [ ] Cron endpoints return 401 without the secret.
- [ ] Rate limits trigger: submit the enquiry form repeatedly, request OTP repeatedly.
- [ ] Turnstile enabled on public forms (recommended before running ads).
- [ ] The known gaps in [SECURITY.md](SECURITY.md#11-known-gaps-low-severity-accepted-or-to-be-fixed) and the
      defects tracked with `it.fails` in [TESTING.md](TESTING.md#known-defects-tracked-by-the-suites) are fixed
      or consciously accepted.
- [ ] Supabase Auth: e-mail confirmation on, leaked-password protection on, redirect URLs limited to your
      domains.

## 10. Operations

- [ ] Backup restore drill done once; weekly independent dump + storage sync scheduled.
- [ ] Error monitoring: `SENTRY_DSN` set and a test error received (or Vercel log alerts configured).
- [ ] Uptime monitor on home, `/hi`, a product page and the sitemap; alerts go to a phone.
- [ ] Razorpay and Supabase status pages subscribed.
- [ ] Weekly performance report workflow has `PRODUCTION_URL` set; someone owns the Monday review.
- [ ] Staff trained: enquiries inbox, pricing a quote, verifying a bank transfer, production board, dispatch,
      refunds, editing a page and publishing, restoring a page version.
- [ ] Support process written down: who answers WhatsApp / phone / e-mail, in which hours, in which languages.
- [ ] Rollback plan known: Vercel Instant Rollback for code; PITR for data.
- [ ] A named person re-checks this list 7 days after launch (webhook failures, bounced mails, failed crons,
      Search Console coverage errors).

## 11. Go live

1. Freeze content changes; take a manual database backup.
2. Push migrations to production, deploy `main`.
3. Switch DNS (lower the TTL a day earlier). Wait for TLS.
4. Update Supabase Auth URLs, Google OAuth, Razorpay webhook and courier webhook to the live domain.
5. Run section 4 "Production" and one RFQ on the live site.
6. Submit the sitemap; announce.
