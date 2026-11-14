# SEO, GEO and analytics launch checklist

Work through this once before launch and repeat the "Weekly routine" every week. Replace
`https://www.example.com` with your live domain (`NEXT_PUBLIC_SITE_URL`).

## 0. What the site already generates

| URL                                                                                                  | What it is                                                                                                 | Source                           |
| ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `/sitemap.xml`                                                                                       | Pages, categories, products (with images), blog, landing pages. hreflang only where real Hindi exists.     | `app/sitemap.ts`                 |
| `/image-sitemap.xml`                                                                                 | Product and category images                                                                                | `app/image-sitemap.xml/route.ts` |
| `/robots.txt`                                                                                        | Blocks admin / account / cart / checkout / API; allows GPTBot, ClaudeBot, PerplexityBot, Google-Extended … | `app/robots.ts`                  |
| `/llms.txt`, `/llms-full.txt`                                                                        | Company, products, MOQ, public prices, how to order, contact – Markdown for AI assistants                  | `lib/seo/llms.ts`                |
| `/feeds/google-merchant.xml`                                                                         | Google Merchant Center feed, one item per variant                                                          | `lib/seo/merchant-feed.ts`       |
| `/api/og?title=…`                                                                                    | Dynamic Open Graph image (1200×630)                                                                        | `app/api/og/route.tsx`           |
| `/manufacturer/<type>-manufacturer-in-<city>`, `/bulk-<type>-manufacturers`, `/private-label-<type>` | Landing pages generated from the catalog                                                                   | `lib/seo/programmatic.tsx`       |
| `POST /api/revalidate`                                                                               | On-demand cache refresh for external tools (`REVALIDATE_SECRET`)                                           | `app/api/revalidate/route.ts`    |

Everything is cached for one hour and refreshed immediately when the admin publishes.

**Before anything is indexed, make sure that:**

- [ ] `NEXT_PUBLIC_SITE_URL` is the final `https://` domain (it is used in every canonical, sitemap and feed URL).
- [ ] Admin → Settings → Brand, Contact and Legal are saved with real values. Until Brand is saved the site
      omits contact details from `llms.txt` and structured data, and no city landing pages are generated.
- [ ] Demo products are removed (Admin → Products → "Remove demo data"). Demo rows are never put in the
      sitemap, feed or `llms.txt` of a connected site, but real products must exist for those files to have content.
- [ ] The "Draft policy – review before launch" notes on `/payments`, `/shipping` and `/returns` are reviewed and removed.
- [ ] `/robots.txt` on the live domain shows `Sitemap:` lines with the live domain, not `localhost`.

## 1. Google Search Console

1. Open <https://search.google.com/search-console> → **Add property** → **Domain** (covers http/https and www).
   Verify with the DNS TXT record. If you cannot edit DNS, use a **URL-prefix** property with the HTML tag
   method and paste the code into Admin → Settings → SEO → "Google site verification".
2. **Sitemaps** → submit `sitemap.xml`, then `image-sitemap.xml`. Status must read "Success".
3. **URL inspection** → test the home page, one category, one product, `/how-to-order` and `/hi/how-to-order`.
   Check "Page is indexable", the user-declared canonical and that the rendered HTML contains the text.
4. **Settings → Crawl stats** after a week: no spikes of 5xx or "blocked by robots.txt" on public URLs.
5. **Pages** report: `/cart`, `/checkout`, `/account`, `/admin` must appear only as "Blocked by robots.txt" or
   "Excluded by noindex", never as indexed.
6. Link the property to GA4 (GA4 Admin → Product links → Search Console).

## 2. Bing Webmaster Tools

1. <https://www.bing.com/webmasters> → **Import from Google Search Console** (fastest), or add the site
   manually and paste the `msvalidate.01` code into Admin → Settings → SEO → "Bing site verification".
2. Submit `https://www.example.com/sitemap.xml`.
3. Bing powers ChatGPT search and Copilot answers, so this step matters for AI visibility as well.

## 3. Rich Results Test, one URL per template

Test at <https://search.google.com/test/rich-results> and, for types Google does not preview, at
<https://validator.schema.org>. Fix every error; warnings about optional fields you do not have (for example
`aggregateRating` with no reviews) are expected, because the site never invents data.

| Template      | URL to test                            | Expected types                                                                        |
| ------------- | -------------------------------------- | ------------------------------------------------------------------------------------- |
| Home          | `/`                                    | `Organization` + `LocalBusiness`, `WebSite` with `SearchAction`                       |
| Product       | `/products/<category>/<slug>`          | `Product` with `Offer` / `AggregateOffer`, shipping + return policy, `BreadcrumbList` |
| Category      | `/products/<category>`                 | `BreadcrumbList`; `ItemList` / `FAQPage` where the page has them                      |
| FAQ           | `/how-to-order`                        | `FAQPage`                                                                             |
| HowTo         | `/bulk-order`                          | `HowTo` ("How to place a bulk order")                                                 |
| Breadcrumb    | any inner page                         | `BreadcrumbList`                                                                      |
| Organization  | `/` and `/contact`                     | Name, address, phone identical to the footer; GSTIN as `taxID`                        |
| Article       | `/blog/<slug>`                         | `Article` with author, `datePublished`, `dateModified`                                |
| Video         | `/factory` (after a video is uploaded) | `VideoObject` with thumbnail; add the upload date in the block if Google asks         |
| Landing pages | `/bulk-<category>-manufacturers`       | `BreadcrumbList`, `ItemList`, `FAQPage`                                               |

- [ ] Product: price and availability in the structured data match what the page shows.
- [ ] Reviews: `AggregateRating` appears only on products with approved reviews.
- [ ] Hindi: repeat the Product and FAQ tests on a `/hi/…` URL.

Note: Google shows FAQ and HowTo rich results for very few sites now. The markup is still worth keeping
because Bing and AI assistants read it.

## 4. Google Merchant Center (free listings)

1. Create an account at <https://merchants.google.com> with the business name exactly as on the website. Verify
   and claim the website (the Search Console verification is reused).
2. **Business info**: address, customer-service phone and email identical to the footer.
3. **Shipping and returns**: add shipping services and the return policy at account level. They must agree
   with `/shipping` and `/returns`. The feed sends `g:shipping` only when a flat rate is saved in
   Admin → Settings → Shipping; otherwise the account-level setting applies.
4. **Products → Feeds → Add primary feed** → Country: India, Language: English → **Scheduled fetch** →
   URL `https://www.example.com/feeds/google-merchant.xml` → daily.
5. Tick **Free listings** as a destination.
6. After the first fetch open **Diagnostics** and fix item issues. Common ones:
   - _Missing GTIN_: the feed sends `identifier_exists = no` for variants without a barcode. If your garments
     have real GTINs, enter them as the variant barcode in Admin → Products.
   - _Image too small / placeholder_: upload real product photos (at least 800×800, no text overlays). SVG
     placeholders are rejected.
   - _Mismatched price_: prices come from the variant; check that the product page shows the same price.
   - _Missing `google_product_category` detail_: the feed sends 1604 (Apparel & Accessories > Clothing).
     Refine per category with a feed rule if you want better matching.
7. Only **retail-enabled, published** products are in the feed. Bulk-only styles are not eligible for Shopping.

## 5. Google Business Profile (local SEO)

1. Create or claim the profile at <https://business.google.com>. Primary category: **Clothing manufacturer**
   (add "Garment exporter", "Uniform store" or "T-shirt store" only if they are true).
2. **NAP consistency**: business name, address and phone must be character-for-character the same as
   Admin → Settings → Contact (which feeds the footer, `/contact`, structured data and `llms.txt`). Use the
   same spelling on IndiaMART, TradeIndia, Facebook, Instagram and LinkedIn.
3. Add the website URL, working hours (same as the site), real factory photos and a short description that
   mentions what you manufacture and the city.
4. Paste the profile URL into Admin → Settings → Social → "Google Business" so it is added to `sameAs`.
5. Ask real buyers for reviews. Never buy or write reviews; the website shows only approved, real reviews too.
6. Post an update when you add a new category or capacity. Answer every question in the Q&A section.

## 6. hreflang and canonicals

- [ ] View source on `/how-to-order`: `<link rel="alternate" hreflang="en-IN">`, `hi-IN` and `x-default` are
      present, and `/hi/how-to-order` lists the same three.
- [ ] Each language version's canonical points to itself.
- [ ] A page with no Hindi version (for example a landing page under `/bulk-…`) has **no** hreflang tags, and
      its `/hi/…` URL has a canonical pointing to the English URL.
- [ ] In `/sitemap.xml`, every URL with a Hindi version is listed twice (English and Hindi), each with
      `xhtml:link` alternates.
- [ ] Search Console → **International targeting / hreflang** issues (legacy report) or the Pages report shows
      no "alternate page with proper canonical" surprises for `/hi/` URLs after 2–3 weeks.
- [ ] `<html lang>` is `en-IN` on English pages and `hi-IN` on Hindi pages.

Spot-check tool: <https://technicalseo.com/tools/hreflang/>.

## 7. Core Web Vitals monitoring

Targets from the brief: **LCP < 2.0 s, CLS < 0.05, INP < 200 ms** on mobile.

| Source                           | What it tells you                                       | Where                                                               |
| -------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------- |
| Vercel Speed Insights            | Real users, per route, from day one, no cookies         | Vercel project → Speed Insights (enable it once in the dashboard)   |
| GA4 `LCP` / `CLS` / `INP` events | Real users who accepted analytics, with `metric_rating` | GA4 → Reports → Engagement → Events, or an Exploration (see below)  |
| CrUX (Chrome UX Report)          | Google's own 28-day field data, what ranking uses       | Search Console → Core Web Vitals; <https://pagespeed.web.dev>       |
| Lighthouse (lab)                 | Regressions before deploy                               | `npm run lhci`, `npm run perf:mobile-bundle`, `npm run perf:budget` |

GA4 setup for the web-vitals events (once):

1. GA4 Admin → Custom definitions → create **event-scoped** dimensions `metric_rating` and `metric_id`, and
   custom metrics `metric_value` (standard) and `metric_delta` (standard).
2. Explore → Free form: rows `Event name` (filter: LCP, CLS, INP) and `Page path`; values: average
   `metric_value`; breakdown `metric_rating`. Save it as "Core Web Vitals by page".

CrUX needs a few weeks of traffic before it shows data. Until then, rely on Speed Insights.

## 8. Analytics and consent

- [ ] `NEXT_PUBLIC_GA_MEASUREMENT_ID` (GA4, `G-…`) and, if you advertise on Meta, `NEXT_PUBLIC_META_PIXEL_ID`
      are set in Vercel. With neither set, no banner is shown and nothing loads.
- [ ] First visit in a private window: the consent banner appears a moment after load. Before a choice, the
      Network tab shows **no** request to `googletagmanager.com` or `facebook.net`.
- [ ] "Essential only": still no such requests on later pages. "Accept analytics": `gtag/js` (and
      `fbevents.js`) load, and GA4 → Realtime shows the visit and `page_view` on every navigation.
- [ ] GA4 Admin → Data collection: Consent mode shows `analytics_storage` signals. Ad signals stay denied by
      design (the banner asks for analytics only).
- [ ] The privacy policy names Google Analytics and, if used, the Meta Pixel.
- [ ] Mark conversions in GA4: `purchase`, `generate_lead` (quote / contact forms), `contact_click`.

## 9. GEO: visibility in AI answers

- [ ] Open `/llms.txt` and `/llms-full.txt` on the live domain. Check the company description, city, MOQ,
      lead times and contact details. Everything comes from the admin panel; fix it there, not in the file.
- [ ] Wholesale prices appear in `llms.txt` only when Admin → Settings → Catalog → "B2B price visibility" is
      **public** or **range**. To publish a general statement instead ("T-shirts from ₹X per piece for 500+"),
      fill in Admin → Settings → SEO → "Public price note".
- [ ] `/robots.txt` lists GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot, Google-Extended and CCBot as allowed.
      If you use Cloudflare or another WAF, make sure its "block AI bots" switch is **off**.
- [ ] Each category and product page opens with a factual two-to-three sentence summary (what, where, MOQ,
      fabric, GSM, lead time). Keep these current in Admin → Products; assistants quote them.
- [ ] Monthly: ask ChatGPT, Perplexity, Gemini and Copilot "t-shirt manufacturer in <your city>" and "<brand>
      MOQ". Note whether you are cited and which page is used; improve the page that should have answered.

## 10. Listings and backlinks

- [ ] **IndiaMART** and **TradeIndia**: complete the company profile with the same name, address and phone,
      add the website URL, and list products with the same names as on the site. Paste the profile URLs into
      Admin → Settings → Social so they become `sameAs` links.
- [ ] Other relevant profiles: Justdial, Sulekha, ExportersIndia, LinkedIn company page, and your local
      garment or hosiery manufacturers' association directory.
- [ ] Ask existing clients, fabric suppliers and associations that list members to link to the site.
- [ ] Do not buy links or use link networks. A few real, relevant links are worth more and carry no risk.

## 11. Weekly routine (about 20 minutes)

1. **Search Console → Performance**: last 7 days against the previous 7. Note clicks, impressions, average
   position, and the top five rising and falling queries and pages.
2. **Search Console → Pages / Core Web Vitals**: any new errors or "poor" URLs.
3. **Speed Insights**: LCP, CLS and INP at the 75th percentile on mobile, and the three slowest routes.
4. **GA4**: sessions by channel, quote requests (`generate_lead`), purchases, and the web-vitals exploration.
5. **Merchant Center → Diagnostics**: disapproved items.
6. Write it down in one table so trends are visible:

| Week of | Clicks | Impressions | Avg. position | LCP p75 (mobile) | CLS p75 | INP p75 | Quote requests | Orders | Notes / actions |
| ------- | ------ | ----------- | ------------- | ---------------- | ------- | ------- | -------------- | ------ | --------------- |
|         |        |             |               |                  |         |         |                |        |                 |

7. Pick one action for the next week: a page to improve, a missing product photo, a new FAQ from a real
   buyer question, or a performance fix. Record before and after numbers in the Notes column.

## 12. On-demand revalidation for external tools

```bash
curl -X POST https://www.example.com/api/revalidate \
  -H 'Content-Type: application/json' \
  -d '{"secret":"<REVALIDATE_SECRET>","tags":["products","product:classic-tee","pages","settings"]}'
```

Accepted tags: `settings`, `navigation`, `translations`, `pages`, `products`, `categories`, `collections`,
`faqs`, `blog`, `testimonials`, `reviews`, `shipping`, `redirects`, `page:<slug>`, `product:<slug>`. For a
Supabase database webhook, send the secret in an `x-revalidate-secret` header and the tags in the JSON body.
The admin panel already refreshes the cache on every publish; this endpoint is only for changes made outside it.
