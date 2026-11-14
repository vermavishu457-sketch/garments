# Architecture & conventions

Read this before changing code. It records the decisions that keep the site fast, secure and consistent.

## Stack (pinned on purpose)

| Piece      | Version / note                                                                                                                                 |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Next.js    | **16** App Router, Turbopack, React 19. `proxy.ts` (not `middleware.ts`). `params` / `searchParams` / `cookies()` / `headers()` are **async**. |
| TypeScript | 5.9 strict. **No `any`** (ESLint error).                                                                                                       |
| Tailwind   | **3.4** with `tailwind.config.ts` tokens. shadcn-style components are hand-written in `components/ui` (no CLI needed).                         |
| Zod        | **v3** API (`import { z } from 'zod'`).                                                                                                        |
| Supabase   | `@supabase/ssr` + `@supabase/supabase-js` v2. Types generated into `types/database.ts`.                                                        |
| i18n       | `next-intl` 4. English at `/…`, Hindi at `/hi/…`.                                                                                              |
| Animation  | GSAP + ScrollTrigger + Lenis, desktop only, lazy. `motion` only inside admin / desktop-only lazy chunks.                                       |

## Folder map

```
app/[locale]/(public)   public site (static / ISR). Header, footer, MotionRuntime.
app/[locale]/(auth)     login, signup, OTP, reset
app/[locale]/(account)  customer account (needs login)
app/[locale]/(admin)    /admin (role admin | staff) – English only
app/api                 webhooks, cron, documents, feeds, forms
app/auth                auth callback + signout route handlers (outside the locale segment)
components/blocks       page-builder blocks: <type>/schema.ts + component (+ editor.tsx)
components/motion       desktop-only animation layer (see its README)
components/ui           design-system primitives        components/forms  ActionForm, SubmitButton …
components/admin        admin shell + UI kit            components/catalog, layout, seo, cms
content/pages           default (built-in) page content, en + hi
lib/supabase            server.ts (as user) · public.ts (anon, cacheable) · admin.ts (service role) · client.ts (browser)
lib/auth                session guards + permissions
lib/data                cached public reads (settings, catalog, pages, content)
lib/pricing             GST engine, tiers / quote engine, coupons      lib/shipping  rules + courier providers
lib/orders, lib/payments  order state machine + services, Razorpay, payment ledger
lib/pagebuilder         block types, registry                         lib/seo  metadata + JSON-LD
lib/notifications       notify(event) contract                        lib/security  rate limit, bot check, tokens
supabase/migrations     SQL (schema, RLS, storage)     scripts/  db:check, db:types, seed, admin:promote
messages/<locale>/<namespace>.json   UI strings
```

The brief asked for `app/(public)` etc. They live under `app/[locale]/…` because a `[locale]` segment is what
lets every public page be **statically rendered in both languages** with correct `<html lang>` and hreflang.

## Data access rules

1. **Public, cacheable reads** (products, categories, pages, settings, blog): `lib/data/*` using
   `createPublicClient()` (anon, no cookies) inside `unstable_cache` with tags from `lib/cache.ts`.
   Never call `cookies()`/`headers()`/`createClient()` in a public page – that would make it dynamic.
2. **As the signed-in user** (account pages): `await createClient()` from `lib/supabase/server` – RLS applies.
3. **Trusted server code** (admin actions, webhooks, guest checkout, public forms): `createAdminClient()`
   (service role, bypasses RLS) **only after** authorising with `staffAction` / `userAction` / signature check /
   validation + rate limit. `lib/supabase/admin.ts` is `server-only`.
4. After any admin mutation that affects public pages: `invalidate(CACHE_TAGS.x)` (`lib/cache.ts`).
5. Demo mode: `isSupabaseConfigured === false` → public pages render from `lib/demo/catalog.ts`; everything
   that writes returns a friendly "connect Supabase" message. Guard with `isSupabaseConfigured` /
   `isAdminClientConfigured()`; never crash.
6. Money columns come back from PostgREST as numbers; wrap with `Number()` when in doubt. jsonb columns are
   `Json` – parse with Zod before use.

## Auth & permissions

- `getSessionUser()` (verified with `auth.getUser()`), `requireUser()`, `requireStaff()`,
  `requirePermission('orders')` in **pages/layouts**; `staffAction('orders', async (user) => …)`,
  `userAction(…)`, `publicAction(…)` (`lib/actions.ts`) in **server actions**. Roles are read from
  `profiles.role` on the server; nothing trusts the client.
- Permissions: `lib/auth/permissions.ts` (`can(profile, 'products')`). Admins have all; staff have
  `profiles.staff_permissions`.
- Every admin mutation calls `audit(user, 'entity.action', { entityType, entityId, summary, diff })`.

## Server actions pattern

```ts
'use server';
export async function saveCoupon(formData: FormData): Promise<ActionResult<{ id: string }>> {
  return staffAction('marketing', async (user) => {
    const input = parseInput(couponSchema, formData);        // Zod; returns field errors
    if (!input.ok) return input.error;
    const supabase = createAdminClient();
    …
    await audit(user, 'coupon.save', { entityType: 'coupon', entityId: id });
    return ok({ id }, 'Coupon saved');
  });
}
```

Client side: `<ActionForm action={saveCoupon}> … <FieldError name="code" /> <SubmitButton>Save</SubmitButton></ActionForm>`
or `<ActionButton action={() => archive(id)} confirm="Archive?">`. Both toast the result and `router.refresh()`.
Public forms add `<BotFields />` and the action calls `rateLimit()` + `checkBot()`.

## i18n

- Server: `const t = await getTranslations('catalog')`; client: `useTranslations('cart')`.
- Strings live in `messages/en/<ns>.json` and `messages/hi/<ns>.json` (Hindi falls back to English per key).
  Namespaces: `common nav forms catalog cart checkout auth account b2b howto tracking`. Only
  `common, forms, cart` are sent to client components by the root layout; a section that needs more wraps its
  client subtree in `<NextIntlClientProvider messages={pickMessages(await getMessages(), ['checkout'])}>`.
- Links: `import { Link, redirect, useRouter, usePathname } from '@/lib/i18n/navigation'` (locale-aware).
  Admin uses plain `next/link`.
- Every public `page.tsx` / `layout.tsx`: `const { locale } = await params; setRequestLocale(locale);`.
- Localised DB fields: `pick(locale, row.name_en, row.name_hi)`.
- Hindi must be real, reviewed content. AI drafts are saved with `translation_reviewed = false` and are not served.

## Design system

- Tokens: `ink` (charcoal), `paper` (warm off-white), `brand` (one accent – change `--brand*` in
  `app/globals.css`). Semantic shadcn tokens (`background`, `foreground`, `muted-foreground`, `border`, `card`).
- Dark sections: class `section-ink`; accent sections: `section-brand`. Inside them the semantic tokens flip,
  so use `text-muted-foreground`, `border-border`, never hard-coded greys.
- Type: `font-display` (Fraunces) for headings, `font-sans` (Inter) for UI; Hindi switches to Noto Sans
  Devanagari automatically. Sizes: `text-display-2xl … text-display-sm`, `eyebrow` class.
- Layout: `.container` (fluid, max 1440px), section spacing `py-section` / `py-section-sm`.
- Components: `components/ui/*` (Button variants `brand | default | outline | secondary | ghost | link |
destructive | whatsapp`), `Field` + `fieldAria`, `Badge`, `Card`, `Table`, `Dialog/Sheet`, `Tabs`,
  `Accordion`, `Alert`, `EmptyState`. Admin kit: `components/admin/ui.tsx` (`PageHeader`, `Panel`,
  `StatCard`, `FilterBar`, `Pagination`, `OrderStatusBadge`, `DefinitionList`).
- Images: `SiteImage` (always `fill` inside an aspect-ratio box, `sizes` required, `priority` only for LCP).
- Accessibility: WCAG AA contrast, visible focus, labels on every control, `aria-*` on icon buttons,
  44px touch targets on mobile, semantic headings (one `<h1>` per page).

## Motion rules (hard requirements)

1. Mobile / touch / reduced-motion ship **zero animation JS**: CSS transitions, CSS scroll-snap, the CSS-only
   `[data-motion]` fade in `globals.css`.
2. Desktop animation = server-rendered HTML + `data-motion` attributes from `components/motion` primitives,
   enhanced by `engine.ts` (lazy, after idle). Never import `gsap`, `lenis`, `three` anywhere else (ESLint blocks it).
3. Content is visible without JS. Never set `opacity: 0` / `display: none` on content in CSS or SSR.
4. The first block / LCP element is never animated or delayed; LCP image uses `priority`.
5. Only `transform` and `opacity` animate. No layout shift.

## Performance guard-rails (learned during the build)

- `PageBlocks` awaits each block inline — **no `<Suspense>` around blocks**. A suspended block is streamed as
  a hidden segment that needs JavaScript to appear, which breaks no-JS visitors and non-rendering crawlers.
- `Link` from `lib/i18n/navigation` has `prefetch` **off** by default (data cost on phones, and an intermittent
  runaway prefetch loop seen with Next 16.4 on the default-locale home page while the desktop engine ran).
- Heavy client components (RFQ wizard, enquiry form) are loaded through small `*Lazy.tsx` client wrappers so
  they are not in every CMS page's initial JS. `toast` (components/ui/toaster) imports sonner on first use.
- Client components must not import modules that pull in Zod just for a constant: use
  `lib/validation/patterns.ts`, `lib/cart/customization-defaults.ts`; `lib/env.ts` is dependency-free.
- `npm run perf:budget` (190 kB gzip initial JS per public page) and `npm run perf:mobile-bundle` run in CI.

## Page builder

- A page = `page_versions.blocks` JSON: `{ id, type, props, animation, animationSpeed, animationDelay, visibility, style }[]`.
- Block definition (`components/blocks/<type>/schema.ts`, `defineBlock`): Zod schema, defaults, editor `fields`,
  allowed animations. Registered in `lib/pagebuilder/registry.ts` (isomorphic) and
  `components/blocks/registry.server.tsx` (render components).
- `PageBlocks` validates props, isolates each block (try/catch + error boundary) and replaces `{brand}`, `{city}`,
  `{state}`, `{phone}`, `{email}`, `{year}` tokens.
- Drafts live in `page_drafts` (staff-only); Publish snapshots to `page_versions` and calls `invalidate`.
- Built-in pages render from `content/pages/*` until first published from the admin.

## Money, GST, orders

- `lib/pricing/gst.ts → computeTotals()` is the only place totals are computed. D2C prices are GST-inclusive,
  B2B tier prices GST-exclusive. Stored amounts are taxable values; `total = subtotal − discount + shipping_charge + cod_fee + gst_amount`.
- Orders are created with `createOrder()` (atomic SQL function). Status changes only through `transitionOrder()`.
- `orders.amount_paid / balance_due` are derived by trigger from `payments`; use `lib/payments/service.ts`
  (`recordCapturedPayment`, `submitBankTransfer`, `verifyManualPayment`, `recordManualPayment`, `recordRefund`).
- An order is marked paid **only** by the verified Razorpay webhook or a staff-verified manual payment.
- Notifications: `await notify({ type: 'order.placed', orderId })` – never throws.
- Documents: `lib/documents/urls.ts` (invoice / proforma / quote PDF URLs), `lib/documents/numbers.ts`.

## Never fabricate

No invented reviews, clients, certifications, prices or statistics. Demo data is flagged `is_demo` and labelled
in the UI; testimonials / client logos / stats stay hidden until real values exist.

## Commands

```
npm run dev | build | start      npm run typecheck | lint | format
npm run test                     unit + RLS tests (in-memory Postgres, no Docker)
npm run db:check                 apply all migrations to in-memory Postgres + RLS invariants
npm run db:types                 regenerate types/database.ts from migrations
npm run db:seed                  insert labelled demo data + default pages
npm run admin:promote -- you@example.com
npm run test:e2e                 Playwright
npm run perf:mobile-bundle       proves GSAP / Lenis / three are absent from initial JS
```
