/**
 * RLS · the public surface: what a signed-out visitor (anon key) can read, and the
 * two "earned" permissions — wholesale tiers for approved B2B buyers and reviews for
 * verified buyers.
 */
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { affected, ANON, bootWorld, count, expectDenied, run, truth, visible, type World } from './helpers';

let db: PGlite;
let w: World;

beforeAll(async () => {
  ({ db, w } = await bootWorld());
});
afterAll(async () => {
  await db.close();
});

/** Tables with public content: anon sees exactly these rows (drafts / inactive rows excluded). */
const PUBLIC_CONTENT: Array<[table: string, expected: (i: World['ids']) => string[]]> = [
  ['products', (i) => [i.product, i.madeToOrder]],
  ['product_variants', (i) => [i.variant, i.variantL, i.mtoVariant]],
  ['categories', (i) => [i.category]],
  ['collections', (i) => [i.collection]],
  ['size_charts', (i) => [i.sizeChart]],
  ['product_reviews', (i) => [i.approvedReview]],
  ['pages', (i) => [i.livePage]],
  ['page_versions', (i) => [i.liveVersion]],
  ['media', (i) => [i.publicMedia]],
  ['navigation', (i) => [i.navItem]],
  ['redirects', (i) => [i.redirect]],
  ['faqs', (i) => [i.faq]],
  ['blog_posts', (i) => [i.livePost]],
  ['testimonials', (i) => [i.liveTestimonial]],
  ['client_logos', (i) => [i.liveLogo]],
  ['shipping_zones', (i) => [i.zone]],
];

/** RLS returns zero rows to anon. */
const PRIVATE_TABLES = [
  'profiles',
  'addresses',
  'internal_notes',
  'carts',
  'cart_items',
  'orders',
  'order_items',
  'order_events',
  'payments',
  'refunds',
  'shipments',
  'return_requests',
  'production_jobs',
  'order_feedback',
  'quotes',
  'quote_messages',
  'samples',
  'enquiries',
  'enquiry_replies',
  'page_drafts',
  'blocks_library',
  'coupons',
  'coupon_redemptions',
  'pincode_rules',
  'notifications',
  'notification_reads',
  'message_log',
  'audit_log',
];

/** No table privilege at all for anon (the API answers "permission denied"). */
const NO_GRANT_FOR_ANON = [
  'price_tiers',
  'number_series',
  'order_otps',
  'webhook_events',
  'rate_limits',
  'email_suppressions',
  // Accounts books (/admin/tally): authenticated reads need the 'accounts' permission (RLS);
  // writes only through tally_push(). See tests/rls/tally*.test.ts.
  'tally_records',
];

const OTHER_PUBLIC = ['collection_products', 'site_settings', 'translations'];

describe('every table is accounted for', () => {
  it('a new table must be classified here before it ships', async () => {
    const tables = await truth<{ tablename: string }>(
      db,
      `select tablename from pg_tables where schemaname = 'public'`,
    );
    const classified = [
      ...PUBLIC_CONTENT.map(([t]) => t),
      ...PRIVATE_TABLES,
      ...NO_GRANT_FOR_ANON,
      ...OTHER_PUBLIC,
    ];
    expect(new Set(classified).size).toBe(classified.length);
    expect(tables.map((t) => t.tablename).sort()).toEqual([...classified].sort());
  });
});

describe('anon (signed-out visitor)', () => {
  it.each(PUBLIC_CONTENT)('%s: only published / active rows', async (table, expected) => {
    expect(await visible(db, ANON, table)).toEqual([...expected(w.ids)].sort());
  });

  it.each(PRIVATE_TABLES.map((t) => [t]))('%s: no rows', async (table) => {
    expect(await count(db, ANON, table)).toBe(0);
  });

  it.each(NO_GRANT_FOR_ANON.map((t) => [t]))('%s: permission denied', async (table) => {
    await expectDenied(run(db, ANON, `select * from public.${table} limit 1`));
    await expectDenied(run(db, ANON, `select count(*) from public.${table}`));
  });

  it('draft and archived products are invisible, even by id or slug', async () => {
    for (const id of [w.ids.draftProduct, w.ids.archivedProduct]) {
      expect(await count(db, ANON, 'products', `id = '${id}'`)).toBe(0);
    }
    expect(await count(db, ANON, 'products', `slug = 'secret-hoodie'`)).toBe(0);
    expect(await count(db, ANON, 'products', `status <> 'published'`)).toBe(0);
  });

  it('variants: active variants of published products only', async () => {
    expect(await count(db, ANON, 'product_variants', `id = '${w.ids.inactiveVariant}'`)).toBe(0);
    // an ACTIVE variant of a DRAFT product would leak an unreleased SKU and price
    expect(await count(db, ANON, 'product_variants', `id = '${w.ids.draftVariant}'`)).toBe(0);
    expect(await count(db, ANON, 'product_variants', `sku = 'HOOD-BLK-M'`)).toBe(0);
  });

  it('search never returns unpublished products', async () => {
    const hits = async (q: string) =>
      (await run<{ slug: string }>(db, ANON, `select slug from public.search_products($1)`, [q])).map(
        (r) => r.slug,
      );
    expect(await hits('tee')).toEqual(['classic-tee']);
    expect(await hits('hoodie')).toEqual([]);
    expect(await hits('secret')).toEqual([]);
    expect(await hits('polo')).toEqual([]);
  });

  it('pages: published pages and ONLY their live version', async () => {
    expect(await visible(db, ANON, 'pages', 'slug')).toEqual(['about']);
    const versions = await run<{ id: string; title: string }>(
      db,
      ANON,
      `select id::text, blocks -> 0 -> 'props' ->> 'title' as title from public.page_versions`,
    );
    expect(versions).toEqual([{ id: w.ids.liveVersion, title: 'LIVE' }]);
    // older history, a newer unpublished snapshot and a draft page’s version all stay private
    for (const id of [w.ids.oldVersion, w.ids.newerVersion, w.ids.draftPageVersion]) {
      expect(await count(db, ANON, 'page_versions', `id = '${id}'`)).toBe(0);
    }
    expect(await count(db, ANON, 'pages', `id = '${w.ids.draftPage}'`)).toBe(0);
  });

  it('page_drafts (the autosaved working copy) are never readable', async () => {
    expect(await count(db, ANON, 'page_drafts')).toBe(0);
    expect(await count(db, ANON, 'page_drafts', `page_id = '${w.ids.livePage}'`)).toBe(0);
    expect((await truth(db, `select 1 from public.page_drafts`)).length).toBe(1);
  });

  it('unpublishing a page hides its version immediately', async () => {
    await truth(db, `update public.pages set status = 'draft' where id = $1`, [w.ids.livePage]);
    try {
      expect(await count(db, ANON, 'pages')).toBe(0);
      expect(await count(db, ANON, 'page_versions')).toBe(0);
    } finally {
      await truth(db, `update public.pages set status = 'published' where id = $1`, [w.ids.livePage]);
    }
  });

  it('site_settings: public keys only', async () => {
    expect(await visible(db, ANON, 'site_settings', 'key')).toEqual(['contact', 'shipping']);
    expect(await count(db, ANON, 'site_settings', `key = 'notifications'`)).toBe(0);
    expect(await count(db, ANON, 'site_settings', 'not is_public')).toBe(0);
  });

  it('blog: published posts whose publish time has passed', async () => {
    expect(await count(db, ANON, 'blog_posts', `id = '${w.ids.draftPost}'`)).toBe(0);
    expect(await count(db, ANON, 'blog_posts', `id = '${w.ids.scheduledPost}'`)).toBe(0);
  });

  it('testimonials and client logos need approval AND recorded permission', async () => {
    for (const id of [w.ids.noPermissionTestimonial, w.ids.pendingTestimonial, w.ids.hiddenTestimonial]) {
      expect(await count(db, ANON, 'testimonials', `id = '${id}'`)).toBe(0);
    }
    for (const id of [w.ids.noPermissionLogo, w.ids.inactiveLogo]) {
      expect(await count(db, ANON, 'client_logos', `id = '${id}'`)).toBe(0);
    }
  });

  it('reviews: approved only', async () => {
    expect(await count(db, ANON, 'product_reviews', `status <> 'approved'`)).toBe(0);
  });

  it('media: only the public bucket’s library rows', async () => {
    expect(await count(db, ANON, 'media', `id = '${w.ids.privateMedia}'`)).toBe(0);
  });

  it('hidden categories, collections, navigation, redirects, FAQs and zones stay hidden', async () => {
    const hidden: Array<[string, string]> = [
      ['categories', w.ids.hiddenCategory],
      ['collections', w.ids.hiddenCollection],
      ['navigation', w.ids.hiddenNavItem],
      ['redirects', w.ids.hiddenRedirect],
      ['faqs', w.ids.hiddenFaq],
      ['shipping_zones', w.ids.hiddenZone],
    ];
    for (const [table, id] of hidden) expect(await count(db, ANON, table, `id = '${id}'`), table).toBe(0);
  });

  it('cannot write to ANY table', async () => {
    const tables = await truth<{ tablename: string }>(
      db,
      `select tablename from pg_tables where schemaname = 'public'`,
    );
    expect(tables.length).toBeGreaterThan(50);
    for (const { tablename } of tables) {
      await expectDenied(run(db, ANON, `insert into public.${tablename} default values`));
      await expectDenied(run(db, ANON, `delete from public.${tablename}`));
      const privileges = await truth<{ ins: boolean; upd: boolean; del: boolean; trunc: boolean }>(
        db,
        `select has_table_privilege('anon', $1, 'insert') as ins, has_table_privilege('anon', $1, 'update') as upd,
                has_table_privilege('anon', $1, 'delete') as del, has_table_privilege('anon', $1, 'truncate') as trunc`,
        [`public.${tablename}`],
      );
      expect(privileges[0], tablename).toEqual({ ins: false, upd: false, del: false, trunc: false });
    }
  });

  it('role helper functions answer "no" for anon', async () => {
    const [flags] = await run<{
      staff: boolean;
      admin: boolean;
      perm: boolean;
      b2b: boolean;
      bought: boolean;
    }>(
      db,
      ANON,
      `select public.is_staff() as staff, public.is_admin() as admin, public.has_permission('settings') as perm,
              public.is_approved_b2b() as b2b, public.has_purchased($1) as bought`,
      [w.ids.product],
    );
    expect(flags).toEqual({ staff: false, admin: false, perm: false, b2b: false, bought: false });
  });
});

describe('a signed-in customer sees the same public catalog as anon (no extra drafts)', () => {
  it.each(PUBLIC_CONTENT.filter(([t]) => t !== 'product_reviews'))('%s', async (table, expected) => {
    expect(await visible(db, w.actors.bob, table)).toEqual([...expected(w.ids)].sort());
  });

  it('own reviews are visible to their author whatever the status', async () => {
    // alice wrote the pending review; the rejected one belongs to someone else
    expect(await visible(db, w.actors.alice, 'product_reviews')).toEqual(
      [w.ids.approvedReview, w.ids.pendingReview].sort(),
    );
    expect(await visible(db, w.actors.pending, 'product_reviews')).toEqual(
      [w.ids.approvedReview, w.ids.rejectedReview].sort(),
    );
  });

  it('cannot change catalog or content', async () => {
    expect(
      await affected(db, w.actors.bob, `update public.products set status = 'published' where id = $1`, [
        w.ids.draftProduct,
      ]),
    ).toBe(0);
    expect(
      await affected(db, w.actors.bob, `update public.product_variants set retail_price = 1 where id = $1`, [
        w.ids.variant,
      ]),
    ).toBe(0);
    expect(
      await affected(db, w.actors.bob, `update public.product_variants set stock_qty = 9999 where id = $1`, [
        w.ids.variant,
      ]),
    ).toBe(0);
    expect(
      await affected(db, w.actors.bob, `delete from public.products where id = $1`, [w.ids.product]),
    ).toBe(0);
    expect(
      await affected(db, w.actors.bob, `update public.pages set title = 'Hacked' where id = $1`, [
        w.ids.livePage,
      ]),
    ).toBe(0);
    expect(
      await affected(db, w.actors.bob, `update public.page_versions set blocks = '[]' where id = $1`, [
        w.ids.liveVersion,
      ]),
    ).toBe(0);
    expect(
      await affected(db, w.actors.bob, `update public.site_settings set value = '{}' where key = 'contact'`),
    ).toBe(0);
    expect(
      await affected(
        db,
        w.actors.bob,
        `update public.testimonials set status = 'approved', permission_confirmed = true`,
      ),
    ).toBe(0);
    expect(await affected(db, w.actors.bob, `update public.shipping_zones set base_rate = 0`)).toBe(0);
    expect(await affected(db, w.actors.bob, `update public.coupons set value = 100`)).toBe(0);
    await expectDenied(
      run(
        db,
        w.actors.bob,
        `insert into public.testimonials (name, quote_en, status, permission_confirmed) values ('Fake', 'Best factory', 'approved', true)`,
      ),
    );
    await expectDenied(
      run(
        db,
        w.actors.bob,
        `insert into public.client_logos (name, logo, is_active, permission_confirmed) values ('Nike', '/x.svg', true, true)`,
      ),
    );
    await expectDenied(
      run(
        db,
        w.actors.bob,
        `insert into public.redirects (from_path, to_path) values ('/checkout', 'https://evil.example')`,
      ),
    );
    await expectDenied(
      run(
        db,
        w.actors.bob,
        `insert into public.price_tiers (product_id, min_qty, price_per_piece) values ($1, 1, 1)`,
        [w.ids.product],
      ),
    );
  });
});

describe('wholesale price tiers', () => {
  it('approved B2B buyers can read them', async () => {
    expect(await count(db, w.actors.b2b, 'price_tiers')).toBe(2);
    const [flag] = await run<{ ok: boolean }>(db, w.actors.b2b, `select public.is_approved_b2b() as ok`);
    expect(flag!.ok).toBe(true);
  });

  it.each([
    ['a pending applicant', 'pending'],
    ['a rejected applicant (role b2b, status rejected)', 'rejected'],
    ['a retail customer', 'alice'],
  ] as const)('%s cannot', async (_label, actorKey) => {
    expect(await count(db, w.actors[actorKey], 'price_tiers')).toBe(0);
    expect(await count(db, w.actors[actorKey], 'price_tiers', `id = '${w.ids.tier}'`)).toBe(0);
    const [flag] = await run<{ ok: boolean }>(
      db,
      w.actors[actorKey],
      `select public.is_approved_b2b() as ok`,
    );
    expect(flag!.ok).toBe(false);
  });

  it('anon has no access at all (public display is rendered server-side by setting)', async () => {
    await expectDenied(run(db, ANON, `select price_per_piece from public.price_tiers`));
  });

  it('approval gives read access only – and nothing else', async () => {
    expect(await affected(db, w.actors.b2b, `update public.price_tiers set price_per_piece = 1`)).toBe(0);
    expect(await affected(db, w.actors.b2b, `delete from public.price_tiers`)).toBe(0);
    await expectDenied(
      run(
        db,
        w.actors.b2b,
        `insert into public.price_tiers (product_id, min_qty, price_per_piece) values ($1, 1, 1)`,
        [w.ids.product],
      ),
    );
    expect(await visible(db, w.actors.b2b, 'orders')).toEqual([w.ids.b2bOrder]);
    expect(await visible(db, w.actors.b2b, 'production_jobs')).toEqual([w.ids.b2bJob]);
    expect(await count(db, w.actors.b2b, 'products', `status <> 'published'`)).toBe(0);
    expect(await count(db, w.actors.b2b, 'coupons')).toBe(0);
    expect(await count(db, w.actors.b2b, 'profiles')).toBe(1);
  });

  it('revoking approval removes access immediately', async () => {
    await truth(db, `update public.profiles set b2b_status = 'rejected' where id = $1`, [w.ids.b2bId]);
    try {
      expect(await count(db, w.actors.b2b, 'price_tiers')).toBe(0);
    } finally {
      await truth(db, `update public.profiles set b2b_status = 'approved' where id = $1`, [w.ids.b2bId]);
    }
  });
});

describe('reviews: only verified buyers, always moderated', () => {
  const review = (
    actor: World['actors'][keyof World['actors']],
    productId: string,
    overrides: Record<string, unknown> = {},
  ) => {
    const row = {
      product_id: productId,
      user_id: actor.id,
      rating: 5,
      body: 'Soft fabric, colour as shown, stitching is neat.',
      is_verified_buyer: true,
      status: 'pending',
      ...overrides,
    };
    return run<{ id: string; status: string }>(
      db,
      actor,
      `insert into public.product_reviews (product_id, user_id, rating, body, is_verified_buyer, status)
       values ($1, $2, $3, $4, $5, $6) returning id::text, status::text`,
      [row.product_id, row.user_id, row.rating, row.body, row.is_verified_buyer, row.status],
    );
  };

  it('has_purchased is true only for a DELIVERED order containing the product', async () => {
    const bought = async (actorKey: keyof World['actors'], productId: string) =>
      (
        await run<{ ok: boolean }>(db, w.actors[actorKey], `select public.has_purchased($1) as ok`, [
          productId,
        ])
      )[0]!.ok;
    expect(await bought('alice', w.ids.product)).toBe(true); // delivered order
    expect(await bought('alice', w.ids.madeToOrder)).toBe(false); // never ordered it
    expect(await bought('bob', w.ids.product)).toBe(false); // ordered, but only "confirmed"
    expect(await bought('b2b', w.ids.madeToOrder)).toBe(false); // still in production
    expect(await bought('pending', w.ids.product)).toBe(false); // no orders
  });

  it('a buyer with a delivered order can submit a review; it starts as pending', async () => {
    const [created] = await review(w.actors.alice, w.ids.product);
    expect(created!.status).toBe('pending');
    // not public until staff approve it
    expect(await count(db, ANON, 'product_reviews', `id = '${created!.id}'`)).toBe(0);
    expect(await count(db, w.actors.bob, 'product_reviews', `id = '${created!.id}'`)).toBe(0);
    expect(await count(db, w.actors.alice, 'product_reviews', `id = '${created!.id}'`)).toBe(1);
  });

  it.each([
    ['someone who never bought anything', 'pending', 'product'],
    ['a buyer whose order is not delivered yet', 'b2b', 'madeToOrder'],
    ['a buyer reviewing a product that was not in their order', 'bob', 'madeToOrder'],
  ] as const)('refused: %s', async (_label, actorKey, productKey) => {
    await expectDenied(review(w.actors[actorKey], w.ids[productKey]));
  });

  it('a buyer cannot publish their own review or skip the verified flag', async () => {
    // (alice already reviewed `product` above; use a fresh buyer so only RLS can refuse)
    await truth(db, `update public.orders set status = 'delivered' where id = $1`, [w.ids.bobOrder]);
    await truth(db, `delete from public.product_reviews where user_id = $1`, [w.ids.bobId]);
    try {
      await expectDenied(review(w.actors.bob, w.ids.product, { status: 'approved' }));
      await expectDenied(review(w.actors.bob, w.ids.product, { is_verified_buyer: false }));
      // posting in someone else’s name
      await expectDenied(review(w.actors.bob, w.ids.product, { user_id: w.ids.b2bId }));
      // the honest version works
      expect((await review(w.actors.bob, w.ids.product))[0]!.status).toBe('pending');
    } finally {
      await truth(db, `update public.orders set status = 'confirmed' where id = $1`, [w.ids.bobOrder]);
    }
  });

  it('authors cannot approve, edit or delete reviews afterwards (moderation is staff-only)', async () => {
    expect(
      await affected(
        db,
        w.actors.alice,
        `update public.product_reviews set status = 'approved' where user_id = auth.uid()`,
      ),
    ).toBe(0);
    expect(
      await affected(db, w.actors.alice, `update public.product_reviews set rating = 1 where id = $1`, [
        w.ids.approvedReview,
      ]),
    ).toBe(0);
    expect(
      await affected(db, w.actors.alice, `delete from public.product_reviews where user_id = auth.uid()`),
    ).toBe(0);
    await expectDenied(
      run(
        db,
        ANON,
        `insert into public.product_reviews (product_id, user_id, rating, body) values ($1, $2, 5, 'Anonymous praise for the shop')`,
        [w.ids.product, w.ids.aliceId],
      ),
    );
  });

  it('one review per buyer per product', async () => {
    await expect(review(w.actors.alice, w.ids.product)).rejects.toThrow(/duplicate key|unique/i);
  });

  it('staff approval makes a review public', async () => {
    expect(
      await affected(
        db,
        w.actors.staff,
        `update public.product_reviews set status = 'approved', moderated_by = auth.uid(), moderated_at = now() where id = $1`,
        [w.ids.pendingReview],
      ),
    ).toBe(1);
    expect(await count(db, ANON, 'product_reviews', `id = '${w.ids.pendingReview}'`)).toBe(1);
  });
});
