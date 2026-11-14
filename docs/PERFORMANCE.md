# Performance

How the animated site stays fast, how that is enforced, and how to measure it. No performance numbers are
quoted in this document on purpose: the tables in section 8 are templates to fill with **your** measurements.

## 1. Targets and budgets

| Metric                                             | Target        | Enforced by                                                                      |
| -------------------------------------------------- | ------------- | -------------------------------------------------------------------------------- |
| Lighthouse Performance, mobile                     | ≥ 90          | `lighthouserc.json` (CI job `lighthouse`)                                        |
| Lighthouse Performance, desktop                    | ≥ 95          | `lighthouserc.desktop.json`                                                      |
| Lighthouse SEO                                     | 100           | both configs                                                                     |
| Lighthouse Accessibility                           | ≥ 95          | both configs                                                                     |
| LCP (mobile, lab)                                  | ≤ 2000 ms     | both configs                                                                     |
| CLS                                                | ≤ 0.05        | both configs                                                                     |
| INP (field)                                        | < 200 ms      | Real-user monitoring (section 6). Lab proxy: TBT ≤ 200 ms in Lighthouse CI       |
| Initial JavaScript per public page                 | ≤ 190 kB gzip | `npm run perf:budget` (`BUDGET` at the top of `scripts/check-bundle-budget.mjs`) |
| Render-blocking CSS per public page                | ≤ 40 kB gzip  | `npm run perf:budget`                                                            |
| Any single image in `/public`                      | ≤ 400 kB      | `npm run perf:budget`                                                            |
| GSAP / ScrollTrigger / Lenis / three in initial JS | none          | `npm run perf:mobile-bundle`                                                     |

Pages measured by Lighthouse CI: `/`, `/products/t-shirts`,
`/products/t-shirts/classic-crew-neck-t-shirt-180-gsm`, `/bulk-order`, `/how-to-order` (all exist in demo mode,
so CI needs no backend).

Changing a budget is a deliberate act: edit the constant / config in a pull request and say why.

## 2. How the motion architecture guarantees zero animation JavaScript on mobile

Rule: **desktop gets the show, mobile gets speed.** Details in `components/motion/README.md`.

1. **One gate.** `DESKTOP_MOTION_QUERY` in `components/motion/use-desktop-motion.ts`:
   `(min-width: 1024px) and (pointer: fine) and (prefers-reduced-motion: no-preference)`. The hook returns
   `false` on the server and during hydration, so the server HTML is always the static version.
2. **Server-rendered content.** Animated sections are server components (`components/motion/primitives.tsx`)
   that output plain, visible HTML with `data-motion="…"` attributes. Nothing is hidden in CSS or in the SSR
   markup, so the page is complete with JavaScript disabled and for crawlers. Split text keeps the real words in
   the DOM.
3. **The only loader.** `MotionRuntime` (about 1 kB, in the public layout) does nothing unless the gate matches.
   On a qualifying desktop it waits for `load` + `requestIdleCallback`, then calls `import('./engine')`.
   `engine.ts` is the only file that imports `gsap`, `gsap/ScrollTrigger` and `lenis`, and it does so with
   dynamic `import()`. Phones, tablets, touch laptops and reduced-motion users never execute that import, so the
   browser never requests those chunks.
4. **Heavy extras** (the optional Three.js hero, the hero background video) go through
   `desktopOnly(() => import('./Heavy'))` in `components/motion/DesktopOnly.tsx`: same gate, same idle delay,
   with a server-rendered fallback (poster image) that stays in place everywhere else.
5. **Lint wall.** ESLint `no-restricted-imports` (`eslint.config.mjs`) makes a static import of `gsap`,
   `gsap/ScrollTrigger`, `lenis`, `three` or `@react-three/fiber` an error anywhere outside the motion layer, so
   a future change cannot pull them into a shared chunk by accident.
6. **Build-time proof.** `npm run perf:mobile-bundle` (section 4) inspects the built output and fails CI if any
   script referenced by the prerendered HTML contains those libraries, and also fails if no lazy chunk contains
   them (which would mean the check is looking at the wrong thing).
7. **Runtime proof.** The Playwright mobile project asserts that no downloaded JavaScript contains the animation
   libraries, and the desktop project asserts the lazy chunk **is** requested after load
   ([TESTING.md](TESTING.md)).

What mobile gets instead: CSS transitions, CSS scroll-snap carousels, and an optional CSS-only entry fade using
scroll-driven animations (`animation-timeline: view()` behind `@supports`, in `app/globals.css`), disabled under
`prefers-reduced-motion`.

### LCP protection

- The first block of a page is never animated or delayed. Primitives accept `lcp` / `disabled`, and the CSS
  fade skips `[data-motion-lcp]`.
- The desktop engine hides an element for an entry animation only if it is **below the fold** when the engine
  starts; anything already in the viewport (hero, LCP) is left untouched.
- The hero image is a server-rendered `next/image` with `priority` (emits `fetchpriority="high"` and a
  preload); the headline is server-rendered text.
- Only `transform` and `opacity` are animated, so animation cannot cause layout shift.

## 3. Other performance decisions

- **Static / ISR public pages** in both languages; admin changes revalidate by cache tag (`lib/cache.ts`). No
  cookies or per-request work on public pages (`proxy.ts` only does auth work for `/account`, `/admin` and the
  auth pages).
- **Images**: `next/image` through `SiteImage` (`components/blocks/shared/SiteImage.tsx`): AVIF then WebP,
  explicit `sizes`, fixed aspect-ratio boxes (no CLS), blurhash placeholders for photos, long cache TTL
  (`next.config.ts → images`). Upload photos at 1600–2400 px on the long edge; the optimiser makes the smaller
  variants.
- **Video**: short, compressed, muted, loaded lazily on desktop only; phones get the poster image.
- **Fonts**: `next/font` (self-hosted, `display: swap`, no third-party request). The Devanagari font is not
  preloaded; only Hindi pages download it.
- **Third-party scripts** (GA4, Meta Pixel, Turnstile, Razorpay Checkout) load only after consent and / or on
  interaction, never in the critical path. Razorpay's script loads on the payment step only.
- **Client JavaScript**: server components by default; `optimizePackageImports` for icon / chart barrels; only
  the `common`, `forms`, `cart` message namespaces are sent to the client; admin-only libraries (editor, charts,
  drag and drop) live in admin routes and never reach public pages.
- **Page builder guard**: the editor warns when a page uses more than `MAX_HEAVY_BLOCKS_PER_PAGE` heavy
  animation presets (`lib/pagebuilder/types.ts`), and animation delay is clamped to 0.6 s.

## 4. Running the tools

All of these work in demo mode (no Supabase keys).

```bash
npm run build                      # production build (required first)

npm run perf:mobile-bundle         # proves GSAP / ScrollTrigger / Lenis / three are not in initial JS
npm run perf:budget                # initial-JS gzip per page + /public image sizes against BUDGET

npm run lhci                                            # Lighthouse CI, mobile  (lighthouserc.json)
npm run lhci -- --config=lighthouserc.desktop.json      # Lighthouse CI, desktop

npm run analyze                    # bundle analyzer treemaps (ANALYZE=true next build --webpack)
```

- **`perf:mobile-bundle`** (`scripts/check-mobile-bundle.mjs`): for each prerendered page under
  `.next/server/app` (the two home pages must exist; category, product, `/bulk-order`, `/how-to-order` and any
  other `.html` are included when present) it collects every `<script src>`, `modulepreload` / script preload
  link and every chunk path in the inlined RSC payload, reads those files from `.next/static` and searches them
  for library fingerprints that survive minification (`SIGNATURES` at the top of the script; plain "lenis" is
  not used because UI components legitimately carry `data-lenis-prevent`). It fails when
  - a page's initial JavaScript contains GSAP, ScrollTrigger, Lenis or three.js;
  - no chunk containing GSAP, ScrollTrigger and Lenis exists anywhere in `.next/static` (the engine must ship
    as separate lazy chunks; three.js is optional and only reported);
  - a fingerprint no longer matches the installed library in `node_modules` (so a library upgrade cannot turn
    the check into a no-op).

  Report: `.next/perf/mobile-bundle.json`. A failure names the page, the chunk and the library; the usual
  cause is a static import of an animation library or of a module that imports one. Fix the import (use the
  motion primitives or `desktopOnly`), do not relax the check. Limit: this is a static check of what the HTML
  references. A chunk fetched at runtime by mistake is caught by `tests/e2e/demo/animation-bundle.spec.ts`,
  which inspects real network requests on a phone profile.

- **`perf:budget`** (`scripts/check-bundle-budget.mjs`): sums the gzip size (level 9) of the same initial
  files per page, compares it with `BUDGET.initialJsGzipKb` (per-route exceptions go in
  `initialJsGzipKbByRoute`), checks CSS against `initialCssGzipKb`, and lists every image in `/public` above
  `publicImageMaxKb`. Staff-only and internal routes (`/admin`, `/account`, `/dev`) are not part of the public
  budget. Report: `.next/perf/bundle-budget.json`. Exits non-zero when a budget is exceeded.
- Both scripts accept `--dir <path>` to analyse another build directory.
- **Lighthouse CI** starts the built site itself (`npm run start`, port 3000), runs each URL three times and
  asserts the thresholds in section 1 (performance, LCP and TBT on the median run; SEO, accessibility and CLS
  on the worst run). Reports land in `.lighthouseci/mobile` and `.lighthouseci/desktop`. The mobile profile is
  Lighthouse's default: a mid-range phone with 4× CPU slowdown on a simulated slow 4G connection, which is
  harsher than most real 4G in India; the ≤ 2000 ms LCP target is assessed under it and is intentionally
  strict. Do not relax the throttling to make a run pass. Run it on a quiet machine; lab numbers vary with
  CPU load.
- **Bundle analyzer** opens treemaps for the client, server and edge bundles. Use it to answer "what is in this
  chunk" when `perf:budget` fails. It uses the webpack build because the analyzer plugin needs it; treat sizes
  as relative, and use `perf:budget` for the real numbers of the Turbopack build.

CI (`.github/workflows/ci.yml`) runs the build, both `perf:*` scripts (uploading `.next/perf` as an artifact) in
the `verify` job, Lighthouse mobile + desktop in the `lighthouse` job, and the Playwright bundle assertions in
the `e2e` job.

### When a budget fails

1. Read the failure line: it names the page and by how much it is over. `.next/perf/bundle-budget.json` lists
   the five largest files of each page.
2. `npm run analyze` and find what is inside the offending chunk.
3. Usual causes and fixes, in order of likelihood:
   - a client component imported into a public server page that could stay on the server → move the
     interactive part into a small leaf client component;
   - an admin-only library (editor, charts, drag and drop, PDF) reached from shared code → import it only
     inside admin routes or behind `next/dynamic`;
   - a new message namespace sent to every page → wrap only the subtree that needs it in
     `NextIntlClientProvider` (docs/ARCHITECTURE.md → i18n);
   - a barrel import that defeats tree-shaking → import the member's own path or add the package to
     `optimizePackageImports` in `next.config.ts`;
   - an image committed to `/public` above the limit → resize / convert it, or upload it to the media library
     so `next/image` serves AVIF / WebP variants.
4. Raise a budget only when the bytes buy something a buyer notices, in the same pull request, with a line in
   section 8.1 recording the before / after numbers.

## 5. Manual checks before launch

- [ ] Chrome DevTools → Network, throttled "Fast 4G", mobile emulation: no request for a chunk containing
      `gsap` / `lenis` / `three`; total JS transferred is within budget.
- [ ] Desktop: the animation chunk is requested **after** `load`, not before.
- [ ] DevTools → Rendering → "Emulate CSS prefers-reduced-motion": page is fully visible, nothing animates.
- [ ] JavaScript disabled: all text, images and links of every section are visible.
- [ ] Performance panel on a mid-range Android phone (or 4× CPU throttle): no long tasks over 200 ms during
      scroll; tap response feels instant.
- [ ] LCP element (Lighthouse → "Largest Contentful Paint element") is the hero image or headline, and its
      request has `fetchpriority=high`.
- [ ] Real product photos uploaded, then Lighthouse re-run (placeholders are SVG and flatter the numbers).

## 6. Real-user monitoring (RUM)

Lab scores are a gate; real users are the truth.

- **Vercel Speed Insights** (`@vercel/speed-insights`): enable it in the Vercel project. It reports LCP, CLS,
  INP, FCP and TTFB per route and device class from real visits, with percentiles. It sets no cookies.
- **web-vitals → GA4** (`web-vitals` package): when GA4 is configured and the visitor has consented, Core Web
  Vitals are sent as GA4 events so they can be segmented by page, device, language and campaign.
- Both are mounted by `components/analytics/Analytics.tsx` in the public layout and load after the page is
  interactive.
- **Search Console → Core Web Vitals** (CrUX field data) is the view Google uses for ranking; it needs a few
  weeks of traffic before it shows data.

Judge the 75th percentile on mobile: LCP < 2.0 s (Google's "good" threshold is 2.5 s; this project's target is
stricter), INP < 200 ms, CLS < 0.05.

## 7. Weekly performance report routine

Automated part: `.github/workflows/weekly-performance.yml` runs every Monday 03:30 UTC (09:00 IST) and on manual
dispatch (Actions → Weekly performance report → Run workflow; an optional URL input overrides the target). It
runs Lighthouse mobile + desktop against the repository variable `PRODUCTION_URL` when that is set (GitHub →
Settings → Secrets and variables → Actions → Variables), otherwise against a local demo build. Each run writes
a score table (performance, accessibility, SEO, LCP, CLS, TBT per page) to the workflow run summary and
uploads the HTML / JSON reports as an artifact kept for 90 days. The job goes red when a threshold is missed,
which is the alert.

Human part (15 minutes, same day):

1. Open the workflow run, download the artifact, note the five pages' scores in the log table (section 8.2).
2. Open Vercel Speed Insights, last 7 days, mobile: note p75 LCP / INP / CLS for the site and the worst route.
3. Compare with last week. Investigate any of: a Lighthouse category dropping 3+ points, p75 LCP above 2.0 s,
   p75 INP above 200 ms, CLS above 0.05, initial JS growing more than 10 kB on a page.
4. Usual suspects, in order: a new large image uploaded without resizing or with `priority` misused, a new
   third-party script, a new client component on a public page, a page-builder page with many heavy animation
   presets, slower TTFB from an uncached query.
5. File an issue with the report link for anything that regressed; fix before adding features.

## 8. Before / after numbers

**Templates. Do not fill these with estimates.** Record real runs only, with the date, the commit and how the
number was obtained (Lighthouse CI median of 3 runs, or Speed Insights p75 over 7 days).

### 8.0 Recorded during the build (demo mode, local machine)

Real Lighthouse 12 runs on 2026-11-14 against `next start` on localhost in **demo mode** (no database,
SVG placeholder images, no third-party scripts). One run per page, not a median. Treat them as a
baseline for the code, not as production numbers: real photos, Supabase latency, analytics and the
hosting region all change the result, so re-measure on the deployed site.

Mobile, **applied** throttling (`--throttling-method=devtools`: slow 4G 1.6 Mbps, 150 ms RTT, 4× CPU):

| Page                 | Perf | SEO | A11y | LCP (ms) | CLS   | TBT (ms) |
| -------------------- | ---- | --- | ---- | -------- | ----- | -------- |
| `/`                  | 99   | 100 | 100  | 1796     | 0.008 | 64       |
| product page         | 99   | 100 | 100  | 1674     | 0.000 | 46       |
| `/bulk-order`        | 99   | 100 | 100  | 1707     | 0.000 | 57       |
| `/products/t-shirts` | 99   | 100 | 100  | 1659     | 0.000 | 55       |
| `/how-to-order`      | 98   | 100 | 100  | 1809     | 0.001 | 46       |

Mobile, Lighthouse's default **simulated** throttling on the same build: performance 90–92, LCP
3248–3561 ms, CLS ≤ 0.008, TBT ≤ 70 ms. On localhost every request finishes within ~100 ms, so the
simulator cannot tell which resources the LCP really waited for and over-estimates it; that is why
`lighthouserc.json` uses applied (`devtools`) throttling. Expect CI numbers to vary with runner speed.

Desktop preset: performance 100, SEO 100, accessibility 100 on all five pages (LCP 673–797 ms, CLS 0, TBT 0).

What was fixed to get here (first mobile run of the integrated build scored 76–91, LCP 3.4–4.8 s simulated):

- Page blocks were streamed as hidden segments revealed by JavaScript → now rendered inline.
- Initial JS per public page cut from 233 kB to ≤ 190 kB gzip (home 176 kB): native `<dialog>` mobile
  menu instead of a dialog library, toasts and the quote / enquiry forms loaded lazily, no schema
  library in browser-side helpers.
- Body font no longer preloaded; the rupee sign comes from a system font (saved an 85 kB font subset).
- Placeholder artwork simplified (a fine repeating SVG pattern cost phones ~1 s of paint time).
- Link prefetching disabled on the public site (it also caused an intermittent runaway request loop).
- Missing favicon added. (`content-visibility: auto` on below-the-fold sections was tried and removed:
  it made `#quote` anchor links land in the wrong place on phones.)

### 8.1 Before / after for an optimisation

Use one copy per change (for example "replaced placeholder hero with real photo", "added Sentry SDK").

Change: `________________________` · Date: `__________` · Commit before / after: `_______` / `_______` ·
Tool: `__________`

| Page                 | Device  | Perf before | Perf after | LCP before (ms) | LCP after (ms) | CLS before | CLS after | TBT before (ms) | TBT after (ms) | Initial JS gzip before (kB) | Initial JS gzip after (kB) |
| -------------------- | ------- | ----------- | ---------- | --------------- | -------------- | ---------- | --------- | --------------- | -------------- | --------------------------- | -------------------------- |
| `/`                  | mobile  |             |            |                 |                |            |           |                 |                |                             |                            |
| `/`                  | desktop |             |            |                 |                |            |           |                 |                |                             |                            |
| `/products/t-shirts` | mobile  |             |            |                 |                |            |           |                 |                |                             |                            |
| `/products/t-shirts` | desktop |             |            |                 |                |            |           |                 |                |                             |                            |
| product page         | mobile  |             |            |                 |                |            |           |                 |                |                             |                            |
| product page         | desktop |             |            |                 |                |            |           |                 |                |                             |                            |
| `/bulk-order`        | mobile  |             |            |                 |                |            |           |                 |                |                             |                            |
| `/bulk-order`        | desktop |             |            |                 |                |            |           |                 |                |                             |                            |
| `/how-to-order`      | mobile  |             |            |                 |                |            |           |                 |                |                             |                            |
| `/how-to-order`      | desktop |             |            |                 |                |            |           |                 |                |                             |                            |

What failed and what fixed it (one line each):

- …

### 8.2 Weekly log

| Week of | Lighthouse mobile perf (min of 5 pages) | Lighthouse desktop perf (min) | SEO | Accessibility | Field p75 LCP mobile (ms) | Field p75 INP mobile (ms) | Field p75 CLS | Largest initial JS gzip (kB) | Notes / actions |
| ------- | --------------------------------------- | ----------------------------- | --- | ------------- | ------------------------- | ------------------------- | ------------- | ---------------------------- | --------------- |
|         |                                         |                               |     |               |                           |                           |               |                              |                 |
|         |                                         |                               |     |               |                           |                           |               |                              |                 |

### 8.3 Baseline at hand-over

To be filled from the first green CI run on your repository (CI job `lighthouse` prints the medians;
`.next/perf/bundle-budget.json` has the JS sizes). Not filled in here because this build was verified with
type checks, unit / RLS tests and the bundle scripts' logic, not with a recorded Lighthouse run on your
infrastructure and photos.

| Page                 | Mobile perf | Desktop perf | SEO | Accessibility | LCP mobile (ms) | CLS | TBT mobile (ms) | Initial JS gzip (kB) |
| -------------------- | ----------- | ------------ | --- | ------------- | --------------- | --- | --------------- | -------------------- |
| `/`                  |             |              |     |               |                 |     |                 |                      |
| `/products/t-shirts` |             |              |     |               |                 |     |                 |                      |
| product page         |             |              |     |               |                 |     |                 |                      |
| `/bulk-order`        |             |              |     |               |                 |     |                 |                      |
| `/how-to-order`      |             |              |     |               |                 |     |                 |                      |
