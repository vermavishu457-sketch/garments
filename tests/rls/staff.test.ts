/**
 * RLS · staff and admin.
 *
 * Database model: any staff member (role staff | admin) can work with operational
 * tables; the two areas with a database-level permission gate are
 *   · site_settings  → needs the 'settings' permission to WRITE
 *   · audit_log      → needs the 'audit' permission to READ (and nobody can write it via the API)
 * Finer per-area permissions (orders vs products vs content …) are enforced in the
 * server layer (lib/actions.ts → staffAction) – see docs/SECURITY.md.
 */
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ADDRESS,
  affected,
  ANON,
  bootWorld,
  count,
  expectDenied,
  run,
  truth,
  visible,
  type World,
} from './helpers';

let db: PGlite;
let w: World;

beforeAll(async () => {
  ({ db, w } = await bootWorld());
});
afterAll(async () => {
  await db.close();
});

describe('role helper functions', () => {
  it.each([
    ['admin', { staff: true, admin: true, orders: true, settings: true, audit: true, team: true }],
    ['staff', { staff: true, admin: false, orders: true, settings: false, audit: false, team: false }],
    ['manager', { staff: true, admin: false, orders: false, settings: true, audit: true, team: false }],
    ['alice', { staff: false, admin: false, orders: false, settings: false, audit: false, team: false }],
    ['b2b', { staff: false, admin: false, orders: false, settings: false, audit: false, team: false }],
  ] as const)('%s', async (actorKey, expected) => {
    const [flags] = await run(
      db,
      w.actors[actorKey],
      `select public.is_staff() as staff, public.is_admin() as admin, public.has_permission('orders') as orders,
              public.has_permission('settings') as settings, public.has_permission('audit') as audit,
              public.has_permission('team') as team`,
    );
    expect(flags).toEqual(expected);
  });

  it('a customer with leftover staff_permissions is still not staff', async () => {
    await truth(db, `update public.profiles set staff_permissions = '{settings,audit}' where id = $1`, [
      w.ids.bobId,
    ]);
    try {
      const [flags] = await run(
        db,
        w.actors.bob,
        `select public.is_staff() as staff, public.has_permission('settings') as settings`,
      );
      expect(flags).toEqual({ staff: false, settings: false });
      expect(await count(db, w.actors.bob, 'audit_log')).toBe(0);
    } finally {
      await truth(db, `update public.profiles set staff_permissions = '{}' where id = $1`, [w.ids.bobId]);
    }
  });
});

describe('staff can read operational data', () => {
  it.each([
    ['orders', 5],
    ['order_items', 5],
    ['order_events', 5],
    ['payments', 5],
    ['refunds', 2],
    ['shipments', 2],
    ['production_jobs', 2],
    ['return_requests', 2],
    ['order_feedback', 2],
    ['quotes', 4],
    ['quote_messages', 2],
    ['samples', 2],
    ['enquiries', 2],
    ['enquiry_replies', 1],
    ['internal_notes', 2],
    ['profiles', 8],
    ['addresses', 2],
    ['products', 4],
    ['product_variants', 5],
    ['price_tiers', 2],
    ['categories', 2],
    ['collections', 2],
    ['product_reviews', 3],
    ['pages', 2],
    ['page_versions', 4],
    ['page_drafts', 1],
    ['blocks_library', 1],
    ['media', 2],
    ['navigation', 2],
    ['redirects', 2],
    ['faqs', 2],
    ['blog_posts', 3],
    ['testimonials', 4],
    ['client_logos', 3],
    ['coupons', 1],
    ['coupon_redemptions', 2],
    ['shipping_zones', 2],
    ['pincode_rules', 1],
    ['message_log', 1],
    ['site_settings', 3],
  ])('%s: all %d rows', async (table, rows) => {
    expect(await count(db, w.actors.staff, table)).toBe(rows);
    expect(await count(db, w.actors.admin, table)).toBe(rows);
  });

  it('including guest orders, staff-only timeline events and private settings', async () => {
    expect(await count(db, w.actors.staff, 'orders', 'user_id is null')).toBe(1);
    expect(await count(db, w.actors.staff, 'order_events', 'not is_customer_visible')).toBe(2);
    expect(await visible(db, w.actors.staff, 'site_settings', 'key')).toEqual([
      'contact',
      'notifications',
      'shipping',
    ]);
  });

  it('notifications: the staff feed, not customers’ personal notifications', async () => {
    expect(await visible(db, w.actors.staff, 'notifications')).toEqual([w.ids.staffNotification]);
    expect(await visible(db, w.actors.admin, 'notifications')).toEqual([w.ids.staffNotification]);
  });

  it('carts are private even from staff (abandoned-cart jobs use the service role)', async () => {
    expect(await count(db, w.actors.staff, 'carts')).toBe(0);
    expect(await count(db, w.actors.staff, 'cart_items')).toBe(0);
  });
});

describe('staff can write operational tables', () => {
  const WRITES: Array<[label: string, sql: string, params: (i: World['ids']) => unknown[]]> = [
    [
      'confirm an order',
      `update public.orders set status = 'confirmed' where id = $1`,
      (i) => [i.alicePending],
    ],
    [
      'add a staff-only timeline note',
      `insert into public.order_events (order_id, actor_id, event_type, note, is_customer_visible) values ($1, auth.uid(), 'note', 'Called customer', false)`,
      (i) => [i.alicePending],
    ],
    [
      'record a manual payment',
      `insert into public.payments (order_id, method, amount, status, verified_by, verified_at) values ($1, 'cash', 500, 'captured', auth.uid(), now())`,
      (i) => [i.alicePending],
    ],
    [
      'verify a bank transfer',
      `update public.payments set status = 'captured', verified_by = auth.uid(), verified_at = now() where id = $1`,
      (i) => [i.bobPayment],
    ],
    [
      'process a refund',
      `update public.refunds set status = 'processed' where id = $1`,
      (i) => [i.bobRefund],
    ],
    [
      'create a shipment',
      `insert into public.shipments (order_id, provider, awb) values ($1, 'manual', 'AWB-NEW')`,
      (i) => [i.alicePending],
    ],
    [
      'move a production job',
      `update public.production_jobs set status = 'finishing', progress_percent = 70 where id = $1`,
      (i) => [i.b2bJob],
    ],
    [
      'approve a return',
      `update public.return_requests set status = 'approved', handled_by = auth.uid() where id = $1`,
      (i) => [i.aliceReturn],
    ],
    [
      'price a quote',
      `update public.quotes set status = 'quoted', quoted_amount = 21000, quoted_at = now() where id = $1`,
      (i) => [i.bobQuote],
    ],
    [
      'reply in a quote thread',
      `insert into public.quote_messages (quote_id, sender_id, sender_role, body) values ($1, auth.uid(), 'staff', 'We can do ₹198.')`,
      (i) => [i.bobQuote],
    ],
    [
      'update a sample',
      `update public.samples set status = 'dispatched', awb = 'AWB-S' where id = $1`,
      (i) => [i.bobSample],
    ],
    [
      'close an enquiry',
      `update public.enquiries set status = 'replied', assigned_to = auth.uid() where id = $1`,
      (i) => [i.anonEnquiry],
    ],
    [
      'log an enquiry reply',
      `insert into public.enquiry_replies (enquiry_id, author_id, body) values ($1, auth.uid(), 'Sent catalogue')`,
      (i) => [i.anonEnquiry],
    ],
    [
      'add an internal note',
      `insert into public.internal_notes (entity_type, entity_id, author_id, body) values ('quote', $1, auth.uid(), 'Negotiable to 195')`,
      (i) => [i.bobQuote],
    ],
    [
      'publish a product',
      `update public.products set status = 'published', published_at = now() where id = $1`,
      (i) => [i.draftProduct],
    ],
    [
      'create a product',
      `insert into public.products (slug, name_en) values ('new-polo', 'New Polo')`,
      () => [],
    ],
    ['change stock', `update public.product_variants set stock_qty = 25 where id = $1`, (i) => [i.variantL]],
    [
      'edit a price tier',
      `update public.price_tiers set price_per_piece = 205 where id = $1`,
      (i) => [i.tier],
    ],
    ['add a category', `insert into public.categories (slug, name_en) values ('polos', 'Polos')`, () => []],
    [
      'moderate a review',
      `update public.product_reviews set status = 'approved' where id = $1`,
      (i) => [i.pendingReview],
    ],
    [
      'save a page draft',
      `update public.page_drafts set blocks = '[]', updated_by = auth.uid() where page_id = $1`,
      (i) => [i.livePage],
    ],
    [
      'snapshot a page version',
      `insert into public.page_versions (page_id, version_number, blocks, created_by) values ($1, 4, '[]', auth.uid())`,
      (i) => [i.livePage],
    ],
    ['publish a page', `update public.pages set status = 'published' where id = $1`, (i) => [i.draftPage]],
    [
      'save a reusable block',
      `insert into public.blocks_library (name, block) values ('Hero', '{"id": "h", "type": "hero"}')`,
      () => [],
    ],
    [
      'register media',
      `insert into public.media (path, url, alt) values ('factory/floor.webp', 'https://cdn.example/floor.webp', 'Factory floor')`,
      () => [],
    ],
    ['edit navigation', `update public.navigation set label_en = 'Shop' where id = $1`, (i) => [i.navItem]],
    [
      'add a redirect',
      `insert into public.redirects (from_path, to_path) values ('/tees', '/products/t-shirts')`,
      () => [],
    ],
    [
      'edit a FAQ',
      `update public.faqs set answer_en = 'MOQ is on every product page.' where id = $1`,
      (i) => [i.faq],
    ],
    [
      'write a blog post',
      `insert into public.blog_posts (slug, title) values ('fabric-care', 'Fabric care')`,
      () => [],
    ],
    [
      'approve a testimonial',
      `update public.testimonials set status = 'approved' where id = $1`,
      (i) => [i.pendingTestimonial],
    ],
    [
      'create a coupon',
      `insert into public.coupons (code, type, value) values ('DIWALI5', 'percent', 5)`,
      () => [],
    ],
    [
      'edit a shipping zone',
      `update public.shipping_zones set base_rate = 60 where id = $1`,
      (i) => [i.zone],
    ],
    [
      'block COD for a pincode',
      `insert into public.pincode_rules (pincode, reason) values ('110098', 'RTO')`,
      () => [],
    ],
    [
      'override a UI string',
      `update public.translations set hi = 'कोटेशन पाएँ' where key = 'common.cta'`,
      () => [],
    ],
  ];

  it.each(WRITES)('%s', async (_label, sql, params) => {
    expect(await affected(db, w.actors.staff, sql, params(w.ids))).toBe(1);
  });

  it('create an order by hand (phone order)', async () => {
    const rows = await run(
      db,
      w.actors.staff,
      `insert into public.orders (order_number, guest_name, guest_phone, shipping_address, total, channel)
       values ('ORD-PHONE-1', 'Walk-in', '9811100055', $1, 2100, 'b2b') returning id`,
      [ADDRESS],
    );
    expect(rows).toHaveLength(1);
  });

  it('the staff notification feed is read-only through the API (rows come from the server)', async () => {
    await expectDenied(
      run(
        db,
        w.actors.staff,
        `insert into public.notifications (audience, type, title) values ('staff', 'order', 'x')`,
      ),
    );
    await expectDenied(
      run(db, w.actors.staff, `update public.notifications set title = 'x' where id = $1`, [
        w.ids.staffNotification,
      ]),
    );
    // per-staff read state is their own
    expect(
      await affected(
        db,
        w.actors.staff,
        `insert into public.notification_reads (notification_id, user_id) values ($1, auth.uid())`,
        [w.ids.staffNotification],
      ),
    ).toBe(1);
    await expectDenied(
      run(
        db,
        w.actors.staff,
        `insert into public.notification_reads (notification_id, user_id) values ($1, $2)`,
        [w.ids.staffNotification, w.ids.managerId],
      ),
    );
    expect(await count(db, w.actors.manager, 'notification_reads')).toBe(0);
  });

  it('message_log is read-only for staff; order feedback cannot be edited', async () => {
    await expectDenied(
      run(
        db,
        w.actors.staff,
        `insert into public.message_log (channel, template, recipient) values ('email', 'x', 'x@example.com')`,
      ),
    );
    expect(await affected(db, w.actors.staff, `delete from public.message_log`)).toBe(0);
    expect(await affected(db, w.actors.staff, `update public.order_feedback set rating = 5`)).toBe(0);
  });
});

describe('site_settings: writing needs the "settings" permission', () => {
  const insertSetting = (actor: World['actors'][keyof World['actors']], key: string) =>
    run(
      db,
      actor,
      `insert into public.site_settings (key, value, updated_by) values ($1, '{"name": "x"}', auth.uid()) returning key`,
      [key],
    );

  it('staff WITHOUT the permission can read but not insert / update / delete', async () => {
    expect(await count(db, w.actors.staff, 'site_settings')).toBe(3);
    await expectDenied(insertSetting(w.actors.staff, 'brand'));
    expect(
      await affected(
        db,
        w.actors.staff,
        `update public.site_settings set value = '{"cod_enabled": true}' where key = 'shipping'`,
      ),
    ).toBe(0);
    expect(
      await affected(
        db,
        w.actors.staff,
        `update public.site_settings set is_public = true where key = 'notifications'`,
      ),
    ).toBe(0);
    expect(await affected(db, w.actors.staff, `delete from public.site_settings where key = 'contact'`)).toBe(
      0,
    );
    const [row] = await truth<{ value: { cod_enabled: boolean } }>(
      db,
      `select value from public.site_settings where key = 'shipping'`,
    );
    expect(row!.value.cod_enabled).toBe(false);
  });

  it('staff WITH the permission can', async () => {
    expect(await insertSetting(w.actors.manager, 'announcement')).toEqual([{ key: 'announcement' }]);
    expect(
      await affected(
        db,
        w.actors.manager,
        `update public.site_settings set value = '{"cod_enabled": true}' where key = 'shipping'`,
      ),
    ).toBe(1);
    expect(
      await affected(db, w.actors.manager, `delete from public.site_settings where key = 'announcement'`),
    ).toBe(1);
  });

  it('admins can', async () => {
    expect(await insertSetting(w.actors.admin, 'brand')).toEqual([{ key: 'brand' }]);
    expect(
      await affected(
        db,
        w.actors.admin,
        `update public.site_settings set value = '{"name": "Real Brand"}' where key = 'brand'`,
      ),
    ).toBe(1);
  });

  it('customers and anon cannot', async () => {
    await expectDenied(insertSetting(w.actors.alice, 'seo'));
    await expectDenied(insertSetting(w.actors.b2b, 'seo'));
    await expectDenied(insertSetting(ANON, 'seo'));
    expect(
      await affected(db, w.actors.alice, `update public.site_settings set value = '{}' where key = 'brand'`),
    ).toBe(0);
  });
});

describe('audit_log: reading needs the "audit" permission; nobody edits it through the API', () => {
  it('staff WITHOUT the permission see nothing', async () => {
    expect(await count(db, w.actors.staff, 'audit_log')).toBe(0);
  });

  it('staff WITH the permission and admins can read it', async () => {
    expect(await count(db, w.actors.manager, 'audit_log')).toBe(1);
    expect(await count(db, w.actors.admin, 'audit_log')).toBe(1);
  });

  it.each(['staff', 'manager', 'admin'] as const)(
    '%s cannot insert, change or delete audit entries',
    async (actorKey) => {
      await expectDenied(
        run(
          db,
          w.actors[actorKey],
          `insert into public.audit_log (actor_id, action) values (auth.uid(), 'forged.entry')`,
        ),
      );
      expect(
        await affected(db, w.actors[actorKey], `update public.audit_log set action = 'nothing.happened'`),
      ).toBe(0);
      expect(await affected(db, w.actors[actorKey], `delete from public.audit_log`)).toBe(0);
      expect(
        (await truth(db, `select action from public.audit_log`)).map((r) => (r as { action: string }).action),
      ).toEqual(['order.status']);
    },
  );
});

describe('storage objects (private buckets)', () => {
  beforeAll(async () => {
    await truth(
      db,
      `insert into storage.objects (bucket_id, name) values
         ('media', 'products/tee.webp'),
         ('payment-proofs', 'orders/1/proof.png'),
         ('quote-files', 'quotes/1/logo.pdf'),
         ('documents', 'invoices/INV-1.pdf'),
         ('returns', 'returns/1/photo.jpg')`,
    );
  });

  const buckets = async (actor: World['actors'][keyof World['actors']] | typeof ANON) =>
    (await run<{ bucket_id: string }>(db, actor, `select bucket_id from storage.objects order by 1`)).map(
      (r) => r.bucket_id,
    );

  it('buckets: media is public, the other four are private with size and type limits', async () => {
    const rows = await truth<{
      id: string;
      public: boolean;
      file_size_limit: string;
      allowed_mime_types: string[];
    }>(db, `select id, public, file_size_limit::text, allowed_mime_types from storage.buckets order by id`);
    expect(rows.map((r) => [r.id, r.public])).toEqual([
      ['documents', false],
      ['media', true],
      ['payment-proofs', false],
      ['quote-files', false],
      ['returns', false],
    ]);
    for (const bucket of rows) {
      expect(Number(bucket.file_size_limit)).toBeGreaterThan(0);
      expect(bucket.allowed_mime_types.length).toBeGreaterThan(0);
      expect(bucket.allowed_mime_types).not.toContain('text/html');
    }
    expect(rows.find((r) => r.id === 'payment-proofs')!.file_size_limit).toBe(String(5 * 1024 * 1024));
  });

  it('anon and customers can list only the public media bucket', async () => {
    expect(await buckets(ANON)).toEqual(['media']);
    expect(await buckets(w.actors.alice)).toEqual(['media']);
    expect(await buckets(w.actors.b2b)).toEqual(['media']);
  });

  it('customers cannot upload to or delete from any bucket directly (uploads go through validated server routes)', async () => {
    for (const bucket of ['media', 'payment-proofs', 'quote-files', 'documents', 'returns']) {
      await expectDenied(
        run(
          db,
          w.actors.alice,
          `insert into storage.objects (bucket_id, name, owner) values ($1, 'x/evil.svg', auth.uid())`,
          [bucket],
        ),
      );
      await expectDenied(
        run(db, ANON, `insert into storage.objects (bucket_id, name) values ($1, 'x/evil.svg')`, [bucket]),
      );
    }
    expect(await affected(db, w.actors.alice, `delete from storage.objects`)).toBe(0);
    expect(await affected(db, w.actors.alice, `update storage.objects set name = 'x'`)).toBe(0);
  });

  it('staff can read and manage every bucket', async () => {
    expect(await buckets(w.actors.staff)).toEqual([
      'documents',
      'media',
      'payment-proofs',
      'quote-files',
      'returns',
    ]);
    expect(
      await affected(
        db,
        w.actors.staff,
        `insert into storage.objects (bucket_id, name) values ('media', 'products/new.webp')`,
      ),
    ).toBe(1);
    expect(
      await affected(
        db,
        w.actors.staff,
        `insert into storage.objects (bucket_id, name) values ('documents', 'lr/LR-1.pdf')`,
      ),
    ).toBe(1);
    expect(await affected(db, w.actors.staff, `delete from storage.objects where name = 'lr/LR-1.pdf'`)).toBe(
      1,
    );
  });
});

describe('losing the staff role removes access immediately', () => {
  it('a demoted staff member is an ordinary customer on the next request', async () => {
    expect(await count(db, w.actors.manager, 'orders')).toBeGreaterThan(0);
    await truth(db, `update public.profiles set role = 'customer' where id = $1`, [w.ids.managerId]);
    expect(await count(db, w.actors.manager, 'orders')).toBe(0);
    expect(await count(db, w.actors.manager, 'audit_log')).toBe(0);
    expect(await count(db, w.actors.manager, 'internal_notes')).toBe(0);
    expect(
      await affected(
        db,
        w.actors.manager,
        `update public.site_settings set value = '{}' where key = 'contact'`,
      ),
    ).toBe(0);
    expect(await visible(db, w.actors.manager, 'site_settings', 'key')).not.toContain('notifications');
  });
});
