/**
 * Database functions and triggers, called the way trusted server code calls them
 * (service role): atomic order creation + stock, the payment ledger, document
 * numbering, rate limiting, guest-record claiming, counters and facets.
 */
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestUser } from '@/scripts/lib/local-db';
import { ADDRESS, bootWorld, insert, run, SERVICE, truth, user, type World } from './helpers';

let db: PGlite;
let w: World;

beforeAll(async () => {
  ({ db, w } = await bootWorld());
});
afterAll(async () => {
  await db.close();
});

const one = async <R>(sql: string, params: unknown[] = []): Promise<R> =>
  (await truth<R>(db, sql, params))[0]!;
const stock = async (variantId: string) =>
  (
    await one<{ stock_qty: number }>(`select stock_qty from public.product_variants where id = $1`, [
      variantId,
    ])
  ).stock_qty;

type OrderRow = {
  id: string;
  order_number: string;
  status: string;
  channel: string;
  total: string;
  balance_due: string;
  amount_paid: string;
  amount_refunded: string;
  advance_due: string;
  advance_percent: string;
  user_id: string | null;
};

const ORDER_COLUMNS = `id::text, order_number, status::text, channel::text, total::text, balance_due::text,
  amount_paid::text, amount_refunded::text, advance_due::text, advance_percent::text, user_id::text`;

function createOrder(order: Record<string, unknown>, items: Array<Record<string, unknown>>) {
  return run<OrderRow>(
    db,
    SERVICE,
    `select ${ORDER_COLUMNS} from public.create_order($1::jsonb, $2::jsonb)`,
    [JSON.stringify({ shipping_address: ADDRESS, ...order }), JSON.stringify(items)],
  );
}

const orderRow = (id: string) =>
  one<OrderRow>(`select ${ORDER_COLUMNS} from public.orders where id = $1`, [id]);

describe('create_order', () => {
  const line = (
    variantId: string | null,
    productId: string,
    qty: number,
    extra: Record<string, unknown> = {},
  ) => ({
    product_id: productId,
    variant_id: variantId,
    sku: 'TEE-BLK-M',
    name: 'Classic Tee',
    variant_label: 'Black / M',
    hsn_code: '6109',
    qty,
    unit_price: 475.24,
    gst_percent: 5,
    line_total: Math.round(475.24 * qty * 100) / 100,
    ...extra,
  });

  it('creates the order, its items and the first timeline event, and reserves stock', async () => {
    const before = await stock(w.ids.variant);
    const [order] = await createOrder(
      {
        user_id: w.ids.aliceId,
        channel: 'd2c',
        subtotal: 950.48,
        gst_amount: 47.52,
        cgst_amount: 23.76,
        sgst_amount: 23.76,
        shipping_charge: 50,
        total: 1048,
        payment_method: 'razorpay',
        place_of_supply: 'Punjab',
        language: 'hi',
        customer_notes: 'Please pack well',
      },
      [line(w.ids.variant, w.ids.product, 2, { customization: { logo: 'print' } })],
    );

    expect(order!.order_number).toMatch(/^ORD-20\d\d-00001$/);
    expect(order).toMatchObject({
      status: 'pending_payment',
      channel: 'd2c',
      total: '1048.00',
      // nothing is paid yet: the full amount is due, and by default the full amount is the advance
      balance_due: '1048.00',
      amount_paid: '0.00',
      advance_percent: '100.00',
      advance_due: '1048.00',
      user_id: w.ids.aliceId,
    });

    const items = await truth<{
      name: string;
      qty: number;
      unit_price: string;
      line_total: string;
      customization: unknown;
      variant_id: string;
    }>(
      db,
      `select name, qty, unit_price::text, line_total::text, customization, variant_id::text from public.order_items where order_id = $1`,
      [order!.id],
    );
    expect(items).toEqual([
      {
        name: 'Classic Tee',
        qty: 2,
        unit_price: '475.24',
        line_total: '950.48',
        customization: { logo: 'print' },
        variant_id: w.ids.variant,
      },
    ]);

    const events = await truth(
      db,
      `select event_type, to_status::text, note, is_customer_visible, actor_id::text from public.order_events where order_id = $1`,
      [order!.id],
    );
    expect(events).toEqual([
      {
        event_type: 'status_change',
        to_status: 'pending_payment',
        note: 'Order placed',
        is_customer_visible: true,
        actor_id: w.ids.aliceId,
      },
    ]);

    expect(await stock(w.ids.variant)).toBe(before - 2);
    const saved = await one<{ language: string; place_of_supply: string; customer_notes: string }>(
      `select language::text, place_of_supply, customer_notes from public.orders where id = $1`,
      [order!.id],
    );
    expect(saved).toEqual({ language: 'hi', place_of_supply: 'Punjab', customer_notes: 'Please pack well' });
  });

  it('the customer can see the new order through RLS straight away', async () => {
    const rows = await run<{ order_number: string }>(
      db,
      w.actors.alice,
      `select order_number from public.orders where order_number like 'ORD-20%'`,
    );
    expect(rows).toHaveLength(1);
  });

  it('guest checkout: no user, contact details stored', async () => {
    const [order] = await createOrder(
      {
        guest_name: 'Ravi',
        guest_email: 'ravi@example.com',
        guest_phone: '9811100033',
        total: 499,
        user_id: '',
      },
      [line(w.ids.variant, w.ids.product, 1)],
    );
    expect(order!.user_id).toBeNull();
    expect(order!.order_number).toMatch(/-00002$/);
  });

  it('raises INSUFFICIENT_STOCK and rolls EVERYTHING back (no order, no items, no stock change, no number used)', async () => {
    const beforeM = await stock(w.ids.variant);
    const beforeL = await stock(w.ids.variantL);
    const orders = (await one<{ n: number }>(`select count(*)::int as n from public.orders`)).n;
    const items = (await one<{ n: number }>(`select count(*)::int as n from public.order_items`)).n;
    const events = (await one<{ n: number }>(`select count(*)::int as n from public.order_events`)).n;

    // first line is fine, second line asks for more than exists → the first decrement must be undone too
    await expect(
      createOrder({ user_id: w.ids.aliceId, total: 5000 }, [
        line(w.ids.variant, w.ids.product, 1),
        line(w.ids.variantL, w.ids.product, beforeL + 1, { sku: 'TEE-BLK-L' }),
      ]),
    ).rejects.toThrow(/INSUFFICIENT_STOCK:TEE-BLK-L/);

    expect(await stock(w.ids.variant)).toBe(beforeM);
    expect(await stock(w.ids.variantL)).toBe(beforeL);
    expect((await one<{ n: number }>(`select count(*)::int as n from public.orders`)).n).toBe(orders);
    expect((await one<{ n: number }>(`select count(*)::int as n from public.order_items`)).n).toBe(items);
    expect((await one<{ n: number }>(`select count(*)::int as n from public.order_events`)).n).toBe(events);

    // order numbers stay gap-free: the failed attempt did not consume one
    const [next] = await createOrder({ user_id: w.ids.aliceId, total: 100 }, [
      line(w.ids.variantL, w.ids.product, 1),
    ]);
    expect(next!.order_number).toMatch(/-00003$/);
  });

  it('can sell exactly the last piece, then refuses the next buyer', async () => {
    const left = await stock(w.ids.variantL);
    await createOrder({ user_id: w.ids.bobId, total: 100 }, [line(w.ids.variantL, w.ids.product, left)]);
    expect(await stock(w.ids.variantL)).toBe(0);
    await expect(
      createOrder({ user_id: w.ids.aliceId, total: 100 }, [line(w.ids.variantL, w.ids.product, 1)]),
    ).rejects.toThrow(/INSUFFICIENT_STOCK/);
    expect(await stock(w.ids.variantL)).toBe(0);
  });

  it('made-to-order products do not need or consume stock', async () => {
    expect(await stock(w.ids.mtoVariant)).toBe(0);
    const [order] = await createOrder({ user_id: w.ids.aliceId, total: 8990 }, [
      line(w.ids.mtoVariant, w.ids.madeToOrder, 10),
    ]);
    expect(order!.status).toBe('pending_payment');
    expect(await stock(w.ids.mtoVariant)).toBe(0);
  });

  it('B2B orders are produced to order: stock is untouched, advance terms are stored', async () => {
    const before = await stock(w.ids.variant);
    const [order] = await createOrder(
      {
        user_id: w.ids.b2bId,
        channel: 'b2b',
        total: 105000,
        advance_percent: 50,
        advance_due: 52500,
        payment_method: 'bank_transfer',
        payment_terms: '50% advance, balance before dispatch',
        quote_id: w.ids.b2bQuote,
        buyer_gst_number: '27AAPFU0939F1ZV',
      },
      [
        line(w.ids.variant, w.ids.product, 500),
        { name: 'Screen setup', qty: 1, unit_price: 1500, gst_percent: 18, line_total: 1500 },
      ],
    );
    expect(order).toMatchObject({
      channel: 'b2b',
      advance_percent: '50.00',
      advance_due: '52500.00',
      balance_due: '105000.00',
    });
    expect(await stock(w.ids.variant)).toBe(before);
    const linked = await one<{ quote_id: string }>(`select quote_id::text from public.orders where id = $1`, [
      order!.id,
    ]);
    expect(linked.quote_id).toBe(w.ids.b2bQuote);
  });

  it('rejects invalid input instead of creating a half-valid order', async () => {
    await expect(
      createOrder({ total: 100 }, [{ name: 'x', qty: 0, unit_price: 1, line_total: 0 }]),
    ).rejects.toThrow(/check constraint|violates/i);
    await expect(createOrder({ total: 100, status: 'made_up' }, [])).rejects.toThrow(
      /invalid input value for enum/i,
    );
    // no shipping address at all → NOT NULL violation, nothing is created
    await expect(
      run(db, SERVICE, `select id from public.create_order($1::jsonb, '[]'::jsonb)`, [
        JSON.stringify({ total: 100 }),
      ]),
    ).rejects.toThrow(/null value|not-null/i);
    expect(
      (
        await one<{ n: number }>(
          `select count(*)::int as n from public.orders where total = 100 and shipping_address is null`,
        )
      ).n,
    ).toBe(0);
  });
});

describe('restock_order', () => {
  it('puts reserved stock back for a released retail order, once per call', async () => {
    const before = await stock(w.ids.variant);
    const [order] = await createOrder({ user_id: w.ids.bobId, total: 1497 }, [
      {
        product_id: w.ids.product,
        variant_id: w.ids.variant,
        name: 'Classic Tee',
        qty: 3,
        unit_price: 499,
        line_total: 1497,
      },
      {
        product_id: w.ids.madeToOrder,
        variant_id: w.ids.mtoVariant,
        name: 'Uniform',
        qty: 5,
        unit_price: 899,
        line_total: 4495,
      },
    ]);
    expect(await stock(w.ids.variant)).toBe(before - 3);

    await run(db, SERVICE, `select public.restock_order($1)`, [order!.id]);
    expect(await stock(w.ids.variant)).toBe(before);
    // made-to-order lines never reserved anything, so nothing is added
    expect(await stock(w.ids.mtoVariant)).toBe(0);
  });

  it('does nothing for B2B orders', async () => {
    const before = await stock(w.ids.variant);
    await run(db, SERVICE, `select public.restock_order($1)`, [w.ids.b2bOrder]);
    expect(await stock(w.ids.variant)).toBe(before);
  });
});

describe('payment ledger → orders.amount_paid / balance_due', () => {
  let orderId: string;
  const totals = async () => {
    const o = await orderRow(orderId);
    return { paid: o.amount_paid, refunded: o.amount_refunded, due: o.balance_due };
  };
  const pay = (row: Record<string, unknown>) =>
    insert(db, 'payments', { order_id: orderId, method: 'razorpay', ...row });

  beforeAll(async () => {
    orderId = await insert(db, 'orders', {
      order_number: 'ORD-LEDGER-1',
      user_id: w.ids.aliceId,
      shipping_address: ADDRESS,
      total: 10000,
      balance_due: 10000,
    });
  });

  it('a payment that is only created / pending / failed does not count', async () => {
    await pay({ amount: 5000, status: 'created', provider_order_id: 'order_1' });
    await pay({ amount: 5000, status: 'failed' });
    await pay({ amount: 5000, status: 'pending', method: 'bank_transfer', utr_number: 'UTR111' });
    expect(await totals()).toEqual({ paid: '0.00', refunded: '0.00', due: '10000.00' });
  });

  it('capturing the advance updates paid and balance (webhook marks the row captured)', async () => {
    await truth(
      db,
      `update public.payments set status = 'captured', provider_payment_id = 'pay_1', paid_at = now() where provider_order_id = 'order_1'`,
    );
    expect(await totals()).toEqual({ paid: '5000.00', refunded: '0.00', due: '5000.00' });
  });

  it('a webhook retry cannot double count: the same gateway payment id is rejected', async () => {
    await expect(pay({ amount: 5000, status: 'captured', provider_payment_id: 'pay_1' })).rejects.toThrow(
      /duplicate key|unique/i,
    );
    expect(await totals()).toEqual({ paid: '5000.00', refunded: '0.00', due: '5000.00' });
  });

  it('staff verifying the bank transfer settles the balance', async () => {
    await truth(
      db,
      `update public.payments set status = 'captured', verified_by = $1, verified_at = now() where utr_number = 'UTR111'`,
      [w.ids.staffId],
    );
    expect(await totals()).toEqual({ paid: '10000.00', refunded: '0.00', due: '0.00' });
  });

  it('the same UTR cannot be submitted twice while one is pending or captured', async () => {
    await expect(
      pay({ amount: 5000, status: 'pending', method: 'bank_transfer', utr_number: 'UTR111' }),
    ).rejects.toThrow(/duplicate key|unique/i);
  });

  it('…but a rejected UTR can be re-submitted', async () => {
    await pay({ amount: 100, status: 'rejected', method: 'bank_transfer', utr_number: 'UTR222' });
    await expect(
      pay({ amount: 100, status: 'rejected', method: 'bank_transfer', utr_number: 'UTR222' }),
    ).resolves.toBeTruthy();
  });

  it('overpayment never produces a negative balance', async () => {
    const extra = await pay({ amount: 250, status: 'captured', method: 'cash' });
    expect(await totals()).toEqual({ paid: '10250.00', refunded: '0.00', due: '0.00' });
    await truth(db, `delete from public.payments where id = $1`, [extra]);
    expect(await totals()).toEqual({ paid: '10000.00', refunded: '0.00', due: '0.00' });
  });

  it('un-verifying a payment (captured → rejected) restores the balance', async () => {
    await truth(db, `update public.payments set status = 'rejected' where utr_number = 'UTR111'`);
    expect(await totals()).toEqual({ paid: '5000.00', refunded: '0.00', due: '5000.00' });
    await truth(db, `update public.payments set status = 'captured' where utr_number = 'UTR111'`);
    expect(await totals()).toEqual({ paid: '10000.00', refunded: '0.00', due: '0.00' });
  });

  it('refunds count only once processed, and deleting one is reflected', async () => {
    const refund = await insert(db, 'refunds', {
      order_id: orderId,
      amount: 1500,
      status: 'pending',
      reason: 'Short shipment',
    });
    expect((await totals()).refunded).toBe('0.00');
    await truth(db, `update public.refunds set status = 'processed', processed_at = now() where id = $1`, [
      refund,
    ]);
    expect(await totals()).toEqual({ paid: '10000.00', refunded: '1500.00', due: '0.00' });
    await insert(db, 'refunds', { order_id: orderId, amount: 500, status: 'failed' });
    expect((await totals()).refunded).toBe('1500.00');
    await truth(db, `delete from public.refunds where id = $1`, [refund]);
    expect((await totals()).refunded).toBe('0.00');
  });

  it('changing the order total (e.g. revised quantity) recomputes the balance', async () => {
    await truth(db, `update public.orders set total = 12000 where id = $1`, [orderId]);
    expect(await totals()).toEqual({ paid: '10000.00', refunded: '0.00', due: '2000.00' });
    await truth(db, `update public.orders set total = 9000 where id = $1`, [orderId]);
    expect((await totals()).due).toBe('0.00');
    await truth(db, `update public.orders set total = 10000 where id = $1`, [orderId]);
  });

  it('moving a payment to another order recomputes both orders', async () => {
    const other = await insert(db, 'orders', {
      order_number: 'ORD-LEDGER-2',
      shipping_address: ADDRESS,
      total: 5000,
      balance_due: 5000,
    });
    await truth(
      db,
      `update public.payments set order_id = $1 where utr_number = 'UTR111' and status = 'captured'`,
      [other],
    );
    expect(await totals()).toEqual({ paid: '5000.00', refunded: '0.00', due: '5000.00' });
    const moved = await orderRow(other);
    expect([moved.amount_paid, moved.balance_due]).toEqual(['5000.00', '0.00']);
  });

  it('sample payments (no order) do not break the trigger', async () => {
    await expect(
      insert(db, 'payments', {
        sample_id: w.ids.aliceSample,
        method: 'upi',
        kind: 'sample',
        amount: 300,
        status: 'captured',
      }),
    ).resolves.toBeTruthy();
  });

  it('a payment must belong to an order or a sample and be positive', async () => {
    await expect(insert(db, 'payments', { method: 'upi', amount: 100 })).rejects.toThrow(/check constraint/i);
    await expect(pay({ amount: 0 })).rejects.toThrow(/check constraint/i);
    await expect(pay({ amount: -100 })).rejects.toThrow(/check constraint/i);
  });

  it('seeded ledger rows were derived correctly too', async () => {
    const delivered = await orderRow(w.ids.aliceDelivered);
    expect([delivered.amount_paid, delivered.amount_refunded, delivered.balance_due]).toEqual([
      '1050.00',
      '100.00',
      '0.00',
    ]);
    const bob = await orderRow(w.ids.bobOrder);
    expect([bob.amount_paid, bob.amount_refunded, bob.balance_due]).toEqual(['0.00', '0.00', '1050.00']);
  });
});

describe('next_number', () => {
  const next = async (series: string, prefix: string, pad?: number) =>
    (
      await run<{ n: string }>(
        db,
        SERVICE,
        pad === undefined
          ? `select public.next_number($1, $2) as n`
          : `select public.next_number($1, $2, $3) as n`,
        pad === undefined ? [series, prefix] : [series, prefix, pad],
      )
    )[0]!.n;

  it('is sequential within a series and formatted PREFIX-YEAR-00001', async () => {
    const year = (
      await one<{ y: number }>(`select extract(year from (now() at time zone 'Asia/Kolkata'))::int as y`)
    ).y;
    expect(await next('quote', 'QT')).toBe(`QT-${year}-00001`);
    expect(await next('quote', 'QT')).toBe(`QT-${year}-00002`);
    expect(await next('quote', 'QT')).toBe(`QT-${year}-00003`);
  });

  it('every series has its own counter', async () => {
    const proforma = await next('proforma', 'PI');
    expect(proforma).toMatch(/^PI-\d{4}-00001$/);
    expect(await next('quote', 'QT')).toMatch(/-00004$/);
    // the invoice series was seeded at 41
    expect(await next('invoice', 'INV')).toMatch(/^INV-\d{4}-00042$/);
  });

  it('honours the padding width', async () => {
    expect(await next('credit_note', 'CN', 3)).toMatch(/^CN-\d{4}-001$/);
    expect(await next('credit_note', 'CN', 8)).toMatch(/^CN-\d{4}-00000002$/);
  });

  // KNOWN BUG in supabase/migrations/20260101000004_orders.sql (reported to the coordinator –
  // migrations are not owned by the test module): next_number() formats with
  // lpad(v_next::text, p_pad, '0'), and lpad() TRUNCATES a string that is longer than the pad.
  // With the default pad of 5, the 100,000th number of a series in one year becomes "…-10000",
  // a duplicate of number 10,000 → unique violation on orders.order_number / invoice numbers,
  // so order creation fails from then on. Fix: only pad when the number is shorter than p_pad,
  // e.g.  case when length(v_next::text) >= p_pad then v_next::text else lpad(…) end.
  // `it.fails` passes while the bug exists; once the migration is fixed, change it to `it`.
  it('never truncates a number that outgrows the padding', async () => {
    await truth(
      db,
      `insert into public.number_series (series, year, last_value)
      values ('overflow', extract(year from (now() at time zone 'Asia/Kolkata'))::int, 99999)`,
    );
    expect(await next('overflow', 'ORD')).toMatch(/^ORD-\d{4}-100000$/);
  });

  it('a new year starts again from 1 (per series, per year)', async () => {
    await truth(
      db,
      `insert into public.number_series (series, year, last_value) values ('quote', 2020, 777)`,
    );
    expect(await next('quote', 'QT')).toMatch(/-00005$/);
    const rows = await truth<{ year: number; last_value: number }>(
      db,
      `select year, last_value from public.number_series where series = 'quote' order by year`,
    );
    expect(rows[0]).toEqual({ year: 2020, last_value: 777 });
    expect(rows[1]!.last_value).toBe(5);
  });

  it('issues 200 numbers with no gaps or duplicates', async () => {
    const numbers: string[] = [];
    for (let i = 0; i < 200; i++) numbers.push(await next('bulk-test', 'T'));
    expect(new Set(numbers).size).toBe(200);
    expect(numbers.at(-1)).toMatch(/-00200$/);
  });
});

describe('check_rate_limit', () => {
  const hit = async (key: string, max: number, windowSeconds = 3600) =>
    (
      await run<{ ok: boolean }>(db, SERVICE, `select public.check_rate_limit($1, $2, $3) as ok`, [
        key,
        max,
        windowSeconds,
      ])
    )[0]!.ok;

  it('allows up to max requests in a window, then blocks', async () => {
    const results: boolean[] = [];
    for (let i = 0; i < 7; i++) results.push(await hit('otp:9811100001', 5));
    expect(results).toEqual([true, true, true, true, true, false, false]);
  });

  it('keys are independent (another phone / IP is not affected)', async () => {
    expect(await hit('otp:9811100002', 5)).toBe(true);
    expect(await hit('enquiry:9811100001', 1)).toBe(true);
    expect(await hit('enquiry:9811100001', 1)).toBe(false);
  });

  it('a new window starts with a fresh allowance', async () => {
    expect(await hit('otp:9811100001', 5)).toBe(false);
    // simulate time passing: push the stored window into the past
    await truth(
      db,
      `update public.rate_limits set window_start = window_start - interval '2 hours' where key = 'otp:9811100001'`,
    );
    expect(await hit('otp:9811100001', 5)).toBe(true);
  });

  it('max = 0 blocks everything', async () => {
    expect(await hit('blocked', 0)).toBe(false);
  });
});

describe('claim_guest_records', () => {
  const claim = async (userId: string) =>
    (await run<{ n: number }>(db, SERVICE, `select public.claim_guest_records($1) as n`, [userId]))[0]!.n;
  const owner = async (table: 'orders' | 'quotes', id: string) =>
    (await one<{ user_id: string | null }>(`select user_id::text from public.${table} where id = $1`, [id]))
      .user_id;

  it('does nothing for a user whose e-mail does not match', async () => {
    expect(await claim(w.ids.aliceId)).toBe(0);
    expect(await owner('orders', w.ids.guestOrder)).toBeNull();
  });

  it('does nothing while the matching e-mail is NOT verified', async () => {
    const [{ id }] = (await truth<{ id: string }>(
      db,
      `insert into auth.users (email, phone) values ('GUEST.buyer@example.com', '+919811100009') returning id::text`,
    )) as [{ id: string }];
    expect(await claim(id)).toBe(0);
    expect(await owner('orders', w.ids.guestOrder)).toBeNull();
    expect(await owner('quotes', w.ids.guestQuote)).toBeNull();

    // …after verification (case-insensitive match) the guest order AND quote are attached
    await truth(db, `update auth.users set email_confirmed_at = now() where id = $1`, [id]);
    expect(await claim(id)).toBe(2);
    expect(await owner('orders', w.ids.guestOrder)).toBe(id);
    expect(await owner('quotes', w.ids.guestQuote)).toBe(id);

    // the new owner now sees them through RLS; calling again is a no-op
    const rows = await run<{ order_number: string }>(
      db,
      user('claimer', id),
      `select order_number from public.orders`,
    );
    expect(rows.map((r) => r.order_number)).toEqual(['ORD-T-0005']);
    expect(await claim(id)).toBe(0);
  });

  it('never re-assigns records that already belong to someone', async () => {
    const thief = await createTestUser(db, { email: 'thief@example.com' });
    await truth(db, `update auth.users set email = 'alice2@example.com' where id = $1`, [thief]);
    const aliceOrders = (
      await one<{ n: number }>(`select count(*)::int as n from public.orders where user_id = $1`, [
        w.ids.aliceId,
      ])
    ).n;
    // give alice's existing order a guest e-mail equal to the thief's verified address
    await truth(db, `update public.orders set guest_email = 'alice2@example.com' where id = $1`, [
      w.ids.aliceDelivered,
    ]);
    expect(await claim(thief)).toBe(0);
    expect(
      (
        await one<{ n: number }>(`select count(*)::int as n from public.orders where user_id = $1`, [
          w.ids.aliceId,
        ])
      ).n,
    ).toBe(aliceOrders);
  });

  it('matches a verified phone in any format (+91, spaces), but not an unverified one', async () => {
    const orderId = await insert(db, 'orders', {
      order_number: 'ORD-GUEST-PHONE',
      guest_name: 'Phone Guest',
      guest_phone: '+91 98222-00011',
      shipping_address: ADDRESS,
      total: 500,
    });
    const [{ id }] = (await truth<{ id: string }>(
      db,
      `insert into auth.users (phone) values ('919822200011') returning id::text`,
    )) as [{ id: string }];
    expect(await claim(id)).toBe(0);
    await truth(db, `update auth.users set phone_confirmed_at = now() where id = $1`, [id]);
    expect(await claim(id)).toBe(1);
    expect(await owner('orders', orderId)).toBe(id);
  });

  it('an unknown user id is harmless', async () => {
    expect(await claim('00000000-0000-0000-0000-000000000000')).toBe(0);
  });
});

describe('counters and denormalised facets', () => {
  it('coupon used_count follows redemptions', async () => {
    const used = async () =>
      (
        await one<{ used_count: number }>(`select used_count from public.coupons where id = $1`, [
          w.ids.coupon,
        ])
      ).used_count;
    expect(await used()).toBe(2);
    const redemption = await insert(db, 'coupon_redemptions', {
      coupon_id: w.ids.coupon,
      order_id: w.ids.alicePending,
      user_id: w.ids.aliceId,
      amount: 50,
    });
    expect(await used()).toBe(3);
    // one redemption per order
    await expect(
      insert(db, 'coupon_redemptions', { coupon_id: w.ids.coupon, order_id: w.ids.alicePending, amount: 50 }),
    ).rejects.toThrow(/duplicate key|unique/i);
    await truth(db, `delete from public.coupon_redemptions where id = $1`, [redemption]);
    expect(await used()).toBe(2);
  });

  it('product facets (price range, colours, sizes, stock) follow the active variants', async () => {
    const facets = () =>
      one<{ min_price: string; max_price: string; colors: string[]; sizes: string[]; total_stock: number }>(
        `select min_price::text, max_price::text, colors, sizes, total_stock from public.products where id = $1`,
        [w.ids.draftProduct],
      );
    expect(await facets()).toEqual({
      min_price: '1299.00',
      max_price: '1299.00',
      colors: ['Black'],
      sizes: ['M'],
      total_stock: 5,
    });

    const added = await insert(db, 'product_variants', {
      product_id: w.ids.draftProduct,
      sku: 'HOOD-NVY-L',
      color: 'Navy',
      size: 'L',
      retail_price: 1199,
      stock_qty: 7,
    });
    expect(await facets()).toEqual({
      min_price: '1199.00',
      max_price: '1299.00',
      colors: ['Black', 'Navy'],
      sizes: ['L', 'M'],
      total_stock: 12,
    });

    await truth(db, `update public.product_variants set is_active = false where id = $1`, [added]);
    expect((await facets()).colors).toEqual(['Black']);

    await truth(db, `delete from public.product_variants where product_id = $1`, [w.ids.draftProduct]);
    expect(await facets()).toEqual({
      min_price: null,
      max_price: null,
      colors: [],
      sizes: [],
      total_stock: 0,
    });
  });

  it('updated_at moves forward on update', async () => {
    const before = await one<{ updated_at: string }>(
      `select updated_at::text from public.products where id = $1`,
      [w.ids.product],
    );
    await truth(db, `select pg_sleep(0.01)`);
    await truth(db, `update public.products set fit = 'Regular' where id = $1`, [w.ids.product]);
    const after = await one<{ updated_at: string }>(
      `select updated_at::text from public.products where id = $1`,
      [w.ids.product],
    );
    expect(new Date(after.updated_at).getTime()).toBeGreaterThan(new Date(before.updated_at).getTime());
  });
});

describe('data integrity constraints the app relies on', () => {
  it.each([
    [
      'GSTIN format on profiles',
      `update public.profiles set gst_number = 'NOT-A-GSTIN' where id = '${'$ALICE'}'`,
    ],
    ['negative credit limit', `update public.profiles set credit_limit = -1 where id = '${'$ALICE'}'`],
    [
      'credit terms outside the allowed set',
      `update public.profiles set credit_terms_days = 90 where id = '${'$ALICE'}'`,
    ],
    ['negative stock', `update public.product_variants set stock_qty = -1`],
    ['MRP below selling price', `update public.product_variants set mrp = retail_price - 1`],
    ['GST rate above 28%', `update public.products set gst_percent = 40`],
    ['MOQ of zero', `update public.products set moq = 0`],
    ['coupon above 100%', `update public.coupons set value = 150 where type = 'percent'`],
    [
      'lower-case coupon code',
      `insert into public.coupons (code, type, value) values ('welcome', 'flat', 10)`,
    ],
    ['advance above 100%', `update public.orders set advance_percent = 120`],
    ['invalid pincode on an address', `update public.addresses set pincode = '01234'`],
    ['invalid phone on an address', `update public.addresses set phone = '12345'`],
    ['rating above 5', `update public.product_reviews set rating = 6`],
    [
      'redirect that is not a path',
      `insert into public.redirects (from_path, to_path) values ('evil.example', '/x')`,
    ],
    ['page slug with spaces', `insert into public.pages (slug, title) values ('Bad Slug', 'x')`],
    ['enquiry without any contact detail', `insert into public.enquiries (name, message) values ('x', 'y')`],
    [
      'duplicate order number',
      `insert into public.orders (order_number, shipping_address) values ('ORD-T-0001', '{}')`,
    ],
  ])('rejects: %s', async (_label, sql) => {
    await expect(truth(db, sql.replace('$ALICE', w.ids.aliceId))).rejects.toThrow(
      /violates|constraint|duplicate/i,
    );
  });
});
