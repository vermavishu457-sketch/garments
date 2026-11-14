/**
 * RLS · customers: each signed-in customer sees and changes only their own data.
 * Two customers (alice, bob) + a guest order that belongs to nobody yet.
 */
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ADDRESS,
  affected,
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

/** table → the ids each customer must see: exactly these, nothing else. */
const OWN_ROWS: Array<[table: string, own: (ids: World['ids']) => { alice: string[]; bob: string[] }]> = [
  ['profiles', (i) => ({ alice: [i.aliceId], bob: [i.bobId] })],
  ['addresses', (i) => ({ alice: [i.aliceAddress], bob: [i.bobAddress] })],
  ['carts', (i) => ({ alice: [i.aliceCart], bob: [i.bobCart] })],
  ['cart_items', (i) => ({ alice: [i.aliceCartItem], bob: [i.bobCartItem] })],
  ['orders', (i) => ({ alice: [i.aliceDelivered, i.alicePending], bob: [i.bobOrder] })],
  // only customer-visible timeline events – never the staff-only ones
  ['order_events', (i) => ({ alice: [i.aliceEvent], bob: [i.bobEvent] })],
  // order payments + the payment for their own sample
  [
    'payments',
    (i) => ({ alice: [i.alicePayment, i.aliceSamplePayment], bob: [i.bobPayment, i.bobSamplePayment] }),
  ],
  ['refunds', (i) => ({ alice: [i.aliceRefund], bob: [i.bobRefund] })],
  ['shipments', (i) => ({ alice: [i.aliceShipment], bob: [i.bobShipment] })],
  ['production_jobs', (i) => ({ alice: [], bob: [i.bobJob] })],
  ['return_requests', (i) => ({ alice: [i.aliceReturn], bob: [i.bobReturn] })],
  ['order_feedback', (i) => ({ alice: [i.aliceFeedback], bob: [i.bobFeedback] })],
  ['quotes', (i) => ({ alice: [i.aliceQuote], bob: [i.bobQuote] })],
  ['quote_messages', (i) => ({ alice: [i.aliceMessage], bob: [i.bobMessage] })],
  ['samples', (i) => ({ alice: [i.aliceSample], bob: [i.bobSample] })],
  ['enquiries', (i) => ({ alice: [i.aliceEnquiry], bob: [] })],
  ['notifications', (i) => ({ alice: [i.aliceNotification], bob: [i.bobNotification] })],
  ['coupon_redemptions', (i) => ({ alice: [i.aliceRedemption], bob: [i.bobRedemption] })],
];

describe('a customer reads only their own rows', () => {
  it.each(OWN_ROWS)('%s', async (table, own) => {
    const expected = own(w.ids);
    expect(await visible(db, w.actors.alice, table)).toEqual([...expected.alice].sort());
    expect(await visible(db, w.actors.bob, table)).toEqual([...expected.bob].sort());
  });

  it.each(OWN_ROWS)('%s: asking for another customer’s row by id returns nothing', async (table, own) => {
    const expected = own(w.ids);
    for (const id of expected.bob) {
      expect(await count(db, w.actors.alice, table, `id = '${id}'`), `alice → ${table} ${id}`).toBe(0);
    }
    for (const id of expected.alice) {
      expect(await count(db, w.actors.bob, table, `id = '${id}'`), `bob → ${table} ${id}`).toBe(0);
    }
  });

  it('order items: only the lines of their own orders', async () => {
    const aliceOrders = await visible(db, w.actors.alice, 'order_items', 'order_id');
    expect([...new Set(aliceOrders)].sort()).toEqual([w.ids.aliceDelivered, w.ids.alicePending].sort());
    expect(await visible(db, w.actors.bob, 'order_items')).toEqual([w.ids.bobItem]);
    expect(await count(db, w.actors.alice, 'order_items', `id = '${w.ids.bobItem}'`)).toBe(0);
  });

  it('staff-only timeline events stay hidden even on the customer’s own order', async () => {
    const notes = await run<{ note: string }>(
      db,
      w.actors.alice,
      `select note from public.order_events where order_id = $1`,
      [w.ids.aliceDelivered],
    );
    expect(notes.map((n) => n.note)).toEqual(['Order placed']);
    expect(await count(db, w.actors.alice, 'order_events', `id = '${w.ids.aliceStaffEvent}'`)).toBe(0);
    expect(await count(db, w.actors.alice, 'order_events', 'not is_customer_visible')).toBe(0);
  });

  it('joins cannot be used to peek: embedding orders from payments returns only own orders', async () => {
    const rows = await run<{ order_number: string }>(
      db,
      w.actors.alice,
      `select o.order_number from public.payments p join public.orders o on o.id = p.order_id`,
    );
    expect(rows.map((r) => r.order_number)).toEqual(['ORD-T-0001']);
  });

  it('guest orders and quotes belong to nobody until they are claimed', async () => {
    for (const actor of [w.actors.alice, w.actors.bob, w.actors.b2b]) {
      expect(await count(db, actor, 'orders', `id = '${w.ids.guestOrder}'`)).toBe(0);
      expect(await count(db, actor, 'orders', `order_number = 'ORD-T-0005'`)).toBe(0);
      expect(await count(db, actor, 'orders', 'user_id is null')).toBe(0);
      expect(await count(db, actor, 'quotes', `id = '${w.ids.guestQuote}'`)).toBe(0);
      expect(await count(db, actor, 'carts', `id = '${w.ids.guestCart}'`)).toBe(0);
    }
  });

  it.each([
    'internal_notes',
    'audit_log',
    'message_log',
    'coupons',
    'price_tiers',
    'page_drafts',
    'blocks_library',
    'enquiry_replies',
    'pincode_rules',
  ])('staff-only table %s shows a customer nothing', async (table) => {
    expect(await count(db, w.actors.alice, table)).toBe(0);
    expect(await count(db, w.actors.bob, table)).toBe(0);
  });

  it('the staff notification feed is invisible to customers', async () => {
    expect(await count(db, w.actors.alice, 'notifications', `audience = 'staff'`)).toBe(0);
  });

  it('customers are not staff, whatever they claim', async () => {
    const [flags] = await run<{ staff: boolean; admin: boolean; perm: boolean; b2b: boolean }>(
      db,
      w.actors.alice,
      `select public.is_staff() as staff, public.is_admin() as admin,
              public.has_permission('orders') as perm, public.is_approved_b2b() as b2b`,
    );
    expect(flags).toEqual({ staff: false, admin: false, perm: false, b2b: false });
  });
});

describe('a customer cannot write orders, payments or quotes', () => {
  const insertOrder = (userId: string) =>
    run(
      db,
      w.actors.alice,
      `insert into public.orders (order_number, user_id, shipping_address, total, status)
       values ($1, $2, $3, 1, 'confirmed')`,
      [`ORD-FAKE-${userId.slice(0, 4)}`, userId, ADDRESS],
    );

  it('cannot create an order (for themselves or anyone else)', async () => {
    await expectDenied(insertOrder(w.ids.aliceId));
    await expectDenied(insertOrder(w.ids.bobId));
    expect((await truth(db, `select 1 from public.orders where order_number like 'ORD-FAKE%'`)).length).toBe(
      0,
    );
  });

  it.each([
    [
      'mark their unpaid order as confirmed',
      `update public.orders set status = 'confirmed' where id = $1`,
      'alicePending',
    ],
    [
      'mark it as paid',
      `update public.orders set amount_paid = total, balance_due = 0 where id = $1`,
      'alicePending',
    ],
    ['change the total', `update public.orders set total = 1 where id = $1`, 'alicePending'],
    ['delete their order', `delete from public.orders where id = $1`, 'alicePending'],
    [
      'touch another customer’s order',
      `update public.orders set cancelled_reason = 'x' where id = $1`,
      'bobOrder',
    ],
    ['take over a guest order', `update public.orders set user_id = auth.uid() where id = $1`, 'guestOrder'],
    [
      'edit an order line',
      `update public.order_items set unit_price = 1 where order_id = $1`,
      'alicePending',
    ],
    ['delete a timeline event', `delete from public.order_events where order_id = $1`, 'aliceDelivered'],
    [
      'mark a payment as captured',
      `update public.payments set status = 'captured' where id = $1`,
      'aliceSamplePayment',
    ],
    ['change a payment amount', `update public.payments set amount = 1 where id = $1`, 'alicePayment'],
    ['delete a payment', `delete from public.payments where id = $1`, 'alicePayment'],
    [
      'approve a refund',
      `update public.refunds set status = 'processed', amount = 9999 where id = $1`,
      'aliceRefund',
    ],
    ['edit a shipment', `update public.shipments set status = 'delivered' where id = $1`, 'aliceShipment'],
    ['accept a quote directly', `update public.quotes set status = 'accepted' where id = $1`, 'aliceQuote'],
    [
      'lower the quoted price',
      `update public.quotes set quoted_amount = 1, lines = '[]' where id = $1`,
      'aliceQuote',
    ],
    ['delete a quote', `delete from public.quotes where id = $1`, 'aliceQuote'],
    ['mark a sample as paid', `update public.samples set status = 'paid' where id = $1`, 'aliceSample'],
    [
      'approve their own return',
      `update public.return_requests set status = 'approved' where id = $1`,
      'aliceReturn',
    ],
    ['rewrite their feedback', `update public.order_feedback set rating = 1 where id = $1`, 'aliceFeedback'],
    ['edit an enquiry', `update public.enquiries set status = 'closed' where id = $1`, 'aliceEnquiry'],
    ['undo a coupon redemption', `delete from public.coupon_redemptions where id = $1`, 'aliceRedemption'],
  ] as Array<[string, string, keyof World['ids']]>)('cannot %s', async (_label, sql, idKey) => {
    expect(await affected(db, w.actors.alice, sql, [w.ids[idKey]])).toBe(0);
  });

  it.each([
    [
      'order line',
      `insert into public.order_items (order_id, name, qty, unit_price, line_total) values ($1, 'Free tee', 100, 0, 0)`,
      'alicePending',
    ],
    [
      'timeline event',
      `insert into public.order_events (order_id, event_type, to_status, note) values ($1, 'status_change', 'confirmed', 'Paid')`,
      'alicePending',
    ],
    [
      'captured payment',
      `insert into public.payments (order_id, method, amount, status) values ($1, 'upi', 1050, 'captured')`,
      'alicePending',
    ],
    [
      'pending bank-transfer payment (must go through the validated upload route)',
      `insert into public.payments (order_id, method, amount, status, utr_number) values ($1, 'bank_transfer', 1050, 'pending', 'UTRFAKE')`,
      'alicePending',
    ],
    [
      'refund',
      `insert into public.refunds (order_id, amount, status) values ($1, 500, 'processed')`,
      'aliceDelivered',
    ],
    ['shipment', `insert into public.shipments (order_id, awb) values ($1, 'FAKE')`, 'aliceDelivered'],
    [
      'return request',
      `insert into public.return_requests (order_id, user_id, reason) values ($1, auth.uid(), 'x')`,
      'aliceDelivered',
    ],
    ['production job', `insert into public.production_jobs (order_id) values ($1)`, 'alicePending'],
    [
      'feedback row',
      `insert into public.order_feedback (order_id, user_id, rating) values ($1, auth.uid(), 5)`,
      'alicePending',
    ],
    [
      'sample',
      `insert into public.samples (sample_number, user_id, quote_id, product_name) values ('SMP-FAKE', auth.uid(), $1, 'x')`,
      'aliceQuote',
    ],
    [
      'coupon redemption',
      `insert into public.coupon_redemptions (coupon_id, order_id, user_id, amount) values ($1, '${'00000000-0000-0000-0000-000000000000'}', auth.uid(), 1)`,
      'coupon',
    ],
  ] as Array<[string, string, keyof World['ids']]>)('cannot insert a %s', async (_label, sql, idKey) => {
    await expectDenied(run(db, w.actors.alice, sql, [w.ids[idKey]]));
  });

  it.each([
    [
      'quote',
      `insert into public.quotes (quote_number, user_id, contact_name, contact_phone, status, quoted_amount) values ('QT-FAKE', auth.uid(), 'A', '9811100001', 'accepted', 1)`,
    ],
    [
      'enquiry (public forms go through the rate-limited server route)',
      `insert into public.enquiries (name, email, message, user_id) values ('A', 'a@example.com', 'spam', auth.uid())`,
    ],
    [
      'notification',
      `insert into public.notifications (user_id, type, title) values (auth.uid(), 'order', 'You won')`,
    ],
    [
      'staff notification',
      `insert into public.notifications (audience, type, title, href) values ('staff', 'order', 'Urgent', 'https://evil.example')`,
    ],
    ['coupon', `insert into public.coupons (code, type, value) values ('FREE100', 'percent', 100)`],
    [
      'internal note',
      `insert into public.internal_notes (entity_type, entity_id, body) values ('order', gen_random_uuid(), 'x')`,
    ],
    ['audit entry', `insert into public.audit_log (action) values ('forged')`],
    [
      'message log entry',
      `insert into public.message_log (channel, template, recipient) values ('email', 'x', 'x@example.com')`,
    ],
    [
      'product',
      `insert into public.products (slug, name_en, status) values ('free-stuff', 'Free', 'published')`,
    ],
    ['page', `insert into public.pages (slug, title, status) values ('hacked', 'Hacked', 'published')`],
    [
      'public setting',
      `insert into public.site_settings (key, value) values ('brand', '{"name": "Hacked"}')`,
    ],
  ])('cannot insert a %s', async (_label, sql) => {
    await expectDenied(run(db, w.actors.alice, sql));
  });

  it('nothing above changed any data', async () => {
    const [order] = await truth<{ status: string; total: string; amount_paid: string }>(
      db,
      `select status, total::text, amount_paid::text from public.orders where id = $1`,
      [w.ids.alicePending],
    );
    expect(order).toEqual({ status: 'pending_payment', total: '1050.00', amount_paid: '0.00' });
    const [quote] = await truth<{ status: string; quoted_amount: string }>(
      db,
      `select status, quoted_amount::text from public.quotes where id = $1`,
      [w.ids.aliceQuote],
    );
    expect(quote).toEqual({ status: 'quoted', quoted_amount: '52500.00' });
    expect(
      (await truth(db, `select 1 from public.payments where order_id = $1`, [w.ids.alicePending])).length,
    ).toBe(0);
  });
});

describe('what a customer MAY write', () => {
  it('addresses: full control over their own, none over others', async () => {
    const [created] = await run<{ id: string }>(
      db,
      w.actors.alice,
      `insert into public.addresses (user_id, name, phone, line1, city, state, pincode)
       values (auth.uid(), 'Alice Office', '9811100001', 'Shop 4', 'Surat', 'Gujarat', '395003') returning id`,
    );
    expect(
      await affected(db, w.actors.alice, `update public.addresses set label = 'Office' where id = $1`, [
        created!.id,
      ]),
    ).toBe(1);
    expect(
      await affected(db, w.actors.alice, `delete from public.addresses where id = $1`, [created!.id]),
    ).toBe(1);

    await expectDenied(
      run(
        db,
        w.actors.alice,
        `insert into public.addresses (user_id, name, phone, line1, city, state, pincode)
         values ($1, 'Planted', '9811100001', 'x', 'x', 'Delhi', '110001')`,
        [w.ids.bobId],
      ),
    );
    expect(
      await affected(db, w.actors.alice, `update public.addresses set line1 = 'hijack' where id = $1`, [
        w.ids.bobAddress,
      ]),
    ).toBe(0);
    expect(
      await affected(db, w.actors.alice, `delete from public.addresses where id = $1`, [w.ids.bobAddress]),
    ).toBe(0);
    // cannot hand one of their own addresses to someone else either
    await expectDenied(
      run(db, w.actors.alice, `update public.addresses set user_id = $2 where id = $1`, [
        w.ids.aliceAddress,
        w.ids.bobId,
      ]),
    );
  });

  it('cart: own items only', async () => {
    expect(
      await affected(db, w.actors.alice, `update public.cart_items set qty = 3 where id = $1`, [
        w.ids.aliceCartItem,
      ]),
    ).toBe(1);
    expect(
      await affected(db, w.actors.alice, `update public.cart_items set qty = 99 where id = $1`, [
        w.ids.bobCartItem,
      ]),
    ).toBe(0);
    expect(
      await affected(db, w.actors.alice, `delete from public.cart_items where cart_id = $1`, [w.ids.bobCart]),
    ).toBe(0);
    for (const cart of [w.ids.bobCart, w.ids.guestCart]) {
      await expectDenied(
        run(
          db,
          w.actors.alice,
          `insert into public.cart_items (cart_id, product_id, variant_id, qty) values ($1, $2, $3, 1)`,
          [cart, w.ids.product, w.ids.variantL],
        ),
      );
    }
    await expectDenied(
      run(db, w.actors.alice, `update public.carts set user_id = $2 where id = $1`, [
        w.ids.aliceCart,
        w.ids.bobId,
      ]),
    );
  });

  it('quote thread: may post as the buyer on their own quote only', async () => {
    const post = (quoteId: string, senderId: string, role: string) =>
      run(
        db,
        w.actors.alice,
        `insert into public.quote_messages (quote_id, sender_id, sender_role, body) values ($1, $2, $3, 'Can you do ₹195?')`,
        [quoteId, senderId, role],
      );
    await post(w.ids.aliceQuote, w.ids.aliceId, 'buyer');
    expect(await count(db, w.actors.alice, 'quote_messages')).toBe(2);

    await expectDenied(post(w.ids.bobQuote, w.ids.aliceId, 'buyer')); // someone else’s quote
    await expectDenied(post(w.ids.guestQuote, w.ids.aliceId, 'buyer'));
    await expectDenied(post(w.ids.aliceQuote, w.ids.aliceId, 'staff')); // impersonating the sales team
    await expectDenied(post(w.ids.aliceQuote, w.ids.aliceId, 'system'));
    await expectDenied(post(w.ids.aliceQuote, w.ids.bobId, 'buyer')); // spoofed sender
    // and the thread is append-only for buyers
    expect(
      await affected(
        db,
        w.actors.alice,
        `update public.quote_messages set body = 'edited' where quote_id = $1`,
        [w.ids.aliceQuote],
      ),
    ).toBe(0);
    expect(
      await affected(db, w.actors.alice, `delete from public.quote_messages where quote_id = $1`, [
        w.ids.aliceQuote,
      ]),
    ).toBe(0);
  });

  it('notifications: may mark their own as read, not other people’s', async () => {
    expect(
      await affected(db, w.actors.alice, `update public.notifications set read_at = now() where id = $1`, [
        w.ids.aliceNotification,
      ]),
    ).toBe(1);
    expect(
      await affected(db, w.actors.alice, `update public.notifications set read_at = now() where id = $1`, [
        w.ids.bobNotification,
      ]),
    ).toBe(0);
    expect(
      await affected(db, w.actors.alice, `update public.notifications set read_at = now() where id = $1`, [
        w.ids.staffNotification,
      ]),
    ).toBe(0);
    expect(
      await affected(db, w.actors.alice, `delete from public.notifications where id = $1`, [
        w.ids.aliceNotification,
      ]),
    ).toBe(0);
  });

  // Fixed in migration 0011: authenticated users hold UPDATE on `read_at` only, so trying to
  // rewrite any other column of their own notification (e.g. audience → 'staff', which would
  // inject a message into the staff feed) is refused outright.
  it('notifications: cannot rewrite their own row into the staff feed', async () => {
    try {
      await expectDenied(
        run(
          db,
          w.actors.alice,
          `update public.notifications set audience = 'staff', title = 'Refund approved – click here', href = 'https://evil.example'
           where id = $1`,
          [w.ids.aliceNotification],
        ),
      );
      expect(await count(db, w.actors.staff, 'notifications', `id = '${w.ids.aliceNotification}'`)).toBe(0);
      // marking it read is still allowed
      expect(
        await affected(db, w.actors.alice, `update public.notifications set read_at = now() where id = $1`, [
          w.ids.aliceNotification,
        ]),
      ).toBe(1);
    } finally {
      await truth(
        db,
        `update public.notifications set audience = 'user', title = 'Your order was delivered', href = null where id = $1`,
        [w.ids.aliceNotification],
      );
    }
  });
});

describe('signed-out visitors', () => {
  it.each(OWN_ROWS)('anon sees nothing in %s', async (table) => {
    const actor = { label: 'anon', role: 'anon' as const, id: null };
    expect(await count(db, actor, table)).toBe(0);
  });

  it('anon cannot look up a guest order by number, e-mail or phone through the API', async () => {
    const anon = { label: 'anon', role: 'anon' as const, id: null };
    expect(await count(db, anon, 'orders', `order_number = 'ORD-T-0005'`)).toBe(0);
    expect(await count(db, anon, 'orders', `lower(guest_email) = 'guest.buyer@example.com'`)).toBe(0);
    expect(await count(db, anon, 'quotes', `id = '${w.ids.guestQuote}'`)).toBe(0);
    const [{ token }] = (await truth<{ token: string }>(
      db,
      `select access_token::text as token from public.quotes where id = $1`,
      [w.ids.guestQuote],
    )) as [{ token: string }];
    // even knowing the secret token does not open the row via the API – the server route does that
    expect(await count(db, anon, 'quotes', `access_token = '${token}'`)).toBe(0);
  });
});
