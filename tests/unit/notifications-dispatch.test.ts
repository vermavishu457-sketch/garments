/**
 * Dispatcher wiring, exercised against an in-memory stand-in for the Supabase admin client and a
 * captured e-mail transport: who gets what, what is skipped, what is logged — without a database.
 */
import { render } from '@react-email/components';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmailMessage } from '@/lib/notifications/email';

type Row = Record<string, unknown>;

/** Minimal PostgREST-style query builder over arrays (only what the dispatcher uses). */
function createFakeDb(tables: Record<string, Row[]>) {
  class Query implements PromiseLike<{ data: unknown; error: null; count: number | null }> {
    private filters: Array<(row: Row) => boolean> = [];
    private operation: 'select' | 'insert' | 'update' = 'select';
    private values: Row | null = null;
    private single = false;
    private head = false;
    constructor(private readonly table: string) {}
    private get rows(): Row[] {
      return (tables[this.table] ??= []);
    }
    select(_columns?: string, options?: { head?: boolean }) {
      if (options?.head) this.head = true;
      return this;
    }
    insert(values: Row) {
      this.operation = 'insert';
      this.values = values;
      return this;
    }
    update(values: Row) {
      this.operation = 'update';
      this.values = values;
      return this;
    }
    eq(column: string, value: unknown) {
      this.filters.push((row) => row[column] === value);
      return this;
    }
    in(column: string, values: unknown[]) {
      this.filters.push((row) => values.includes(row[column]));
      return this;
    }
    is(column: string, value: unknown) {
      this.filters.push((row) => (row[column] ?? null) === value);
      return this;
    }
    not() {
      return this;
    }
    order() {
      return this;
    }
    limit() {
      return this;
    }
    maybeSingle() {
      this.single = true;
      return this;
    }
    private run() {
      if (this.operation === 'insert') {
        this.rows.push({ ...this.values });
        return { data: null, error: null, count: null };
      }
      const matched = this.rows.filter((row) => this.filters.every((test) => test(row)));
      if (this.operation === 'update') {
        for (const row of matched) Object.assign(row, this.values);
        return { data: null, error: null, count: null };
      }
      if (this.head) return { data: null, error: null, count: matched.length };
      return { data: this.single ? (matched[0] ?? null) : matched, error: null, count: null };
    }
    then<A, B>(
      onFulfilled?:
        ((value: { data: unknown; error: null; count: number | null }) => A | PromiseLike<A>) | null,
      onRejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
    ): PromiseLike<A | B> {
      return Promise.resolve(this.run()).then(onFulfilled, onRejected);
    }
  }
  return { from: (table: string) => new Query(table) };
}

const state = vi.hoisted(() => ({
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  sent: [] as Array<{
    to: string | string[];
    subject: string;
    html: string;
    headers?: Record<string, string>;
  }>,
  emailConfigured: true,
  adminConfigured: true,
}));

vi.mock('@/lib/supabase/admin', () => ({
  isAdminClientConfigured: () => state.adminConfigured,
  createAdminClient: () => createFakeDb(state.tables),
}));

vi.mock('@/lib/data/settings', async () => {
  const { parseSettings } = await import('@/lib/data/settings-schema');
  return {
    getSiteSettings: async () => parseSettings([{ key: 'brand', value: { name: 'Test Garments' } }]),
    getPrivateSetting: async () => ({
      staff_emails: ['team@factory.in'],
      daily_summary: true,
      whatsapp_api_enabled: false,
    }),
  };
});

vi.mock('@/lib/notifications/email', () => ({
  isEmailConfigured: () => state.emailConfigured,
  sendEmail: async (message: EmailMessage) => {
    state.sent.push({
      to: message.to,
      subject: message.subject,
      html: await render(message.react),
      headers: message.headers,
    });
    return { status: 'sent', providerId: 'email_1' };
  },
}));

const { dispatch } = await import('@/lib/notifications/dispatch');

const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const CART_ID = '22222222-2222-4222-8222-222222222222';

function guestOrder(overrides: Row = {}): Row {
  return {
    id: ORDER_ID,
    order_number: 'ORD-2026-00012',
    user_id: null,
    guest_name: 'Ravi Kumar',
    guest_email: 'ravi@shop.in',
    guest_phone: '9876543210',
    channel: 'd2c',
    status: 'pending_payment',
    subtotal: 1000,
    discount: 0,
    shipping_charge: 50,
    cod_fee: 0,
    cgst_amount: 25,
    sgst_amount: 25,
    igst_amount: 0,
    total: 1100,
    amount_paid: 0,
    balance_due: 1100,
    advance_due: 1100,
    payment_method: 'razorpay',
    credit_due_date: null,
    shipping_address: {
      name: 'Ravi Kumar',
      line1: '12 Mall Road',
      city: 'Ludhiana',
      state: 'Punjab',
      pincode: '141001',
    },
    gst_invoice_number: null,
    proforma_number: null,
    customer_notes: null,
    expected_dispatch_date: null,
    quote_id: null,
    cancelled_reason: null,
    language: 'en',
    created_at: '2026-11-14T06:30:00Z',
    ...overrides,
  };
}

const logs = () => state.tables.message_log ?? [];
const logFor = (channel: string, template: string) =>
  logs().filter((row) => row.channel === channel && row.template === template);

beforeEach(() => {
  state.tables = {
    orders: [guestOrder()],
    order_items: [
      { order_id: ORDER_ID, name: 'Polo T-Shirt', variant_label: 'Black / L', qty: 2, line_total: 1000 },
    ],
    message_log: [],
    notifications: [],
    email_suppressions: [],
    order_otps: [],
  };
  state.sent = [];
  state.emailConfigured = true;
  state.adminConfigured = true;
});

describe('dispatch', () => {
  it('order.placed → customer confirmation + staff alert, each channel logged', async () => {
    await dispatch({ type: 'order.placed', orderId: ORDER_ID });

    const customerMail = state.sent.find((mail) => mail.to === 'ravi@shop.in');
    expect(customerMail?.subject).toBe('Order ORD-2026-00012 received – Test Garments');
    expect(customerMail?.html).toContain('/track?order=ORD-2026-00012'); // guest → public tracking page
    expect(customerMail?.html).toContain('/unsubscribe?t='); // preferences link in every mail
    expect(customerMail?.headers).toBeUndefined(); // transactional: no List-Unsubscribe

    const staffMail = state.sent.find((mail) => Array.isArray(mail.to));
    expect(staffMail?.to).toEqual(['team@factory.in']);
    expect(staffMail?.html).toContain('/admin/orders/');

    expect(logFor('email', 'order_confirmation')).toMatchObject([
      { recipient: 'ravi@shop.in', status: 'sent' },
    ]);
    // the customer never opted in to WhatsApp → skipped, with the reason
    expect(logFor('whatsapp', 'order_confirmation')).toMatchObject([
      { recipient: '9876543210', status: 'skipped', error: expect.stringContaining('not opted in') },
    ]);
    expect(logFor('email', 'staff_new_order')).toMatchObject([
      { recipient: 'team@factory.in', status: 'sent' },
    ]);
    // guest → no personal in-app row, but the team feed gets one
    expect(state.tables.notifications).toMatchObject([
      { audience: 'staff', type: 'order', href: `/admin/orders/${ORDER_ID}` },
    ]);
  });

  it('writes in the language of the order', async () => {
    state.tables.orders = [guestOrder({ language: 'hi' })];
    await dispatch({ type: 'order.placed', orderId: ORDER_ID });
    const customerMail = state.sent.find((mail) => mail.to === 'ravi@shop.in');
    expect(customerMail?.subject).toMatch(/[ऀ-ॿ]/);
    expect(customerMail?.html).toContain('/hi/track?order=');
  });

  it('logs "skipped" when Resend is not configured or the customer has no address', async () => {
    state.emailConfigured = false;
    await dispatch({ type: 'order.placed', orderId: ORDER_ID });
    expect(state.sent).toHaveLength(0);
    expect(logFor('email', 'order_confirmation')).toMatchObject([
      { status: 'skipped', recipient: 'ravi@shop.in' },
    ]);

    state.tables.message_log = [];
    state.tables.orders = [guestOrder({ guest_email: null })];
    await dispatch({ type: 'order.placed', orderId: ORDER_ID });
    expect(logFor('email', 'order_confirmation')).toMatchObject([
      { status: 'skipped', error: expect.stringContaining('No e-mail address') },
    ]);
  });

  it('signed-in customers also get an in-app notification unless they switched it off', async () => {
    const profile = {
      id: 'user-1',
      full_name: 'Asha Verma',
      email: 'asha@shop.in',
      phone: '919876543210',
      preferred_language: 'en',
      whatsapp_opt_in: false,
      marketing_opt_in: false,
      notification_prefs: { email: true, whatsapp: false, in_app: true },
    };
    state.tables.profiles = [profile];
    state.tables.orders = [
      guestOrder({ user_id: 'user-1', guest_email: null, guest_name: null, guest_phone: null }),
    ];
    await dispatch({ type: 'order.status', orderId: ORDER_ID, status: 'packed' });
    expect(state.tables.notifications).toMatchObject([
      { audience: 'user', user_id: 'user-1', href: `/account/orders/${ORDER_ID}` },
    ]);

    state.tables.notifications = [];
    profile.notification_prefs.in_app = false;
    await dispatch({ type: 'order.status', orderId: ORDER_ID, status: 'out_for_delivery' });
    expect(state.tables.notifications).toHaveLength(0);
  });

  it('order.status stays silent for statuses that have their own event', async () => {
    await dispatch({ type: 'order.status', orderId: ORDER_ID, status: 'dispatched' });
    await dispatch({ type: 'order.status', orderId: ORDER_ID, status: 'pending_payment' });
    expect(state.sent).toHaveLength(0);
    expect(logs()).toHaveLength(0);
  });

  it('order.otp → the code is mailed but never reaches the log', async () => {
    await dispatch({ type: 'order.otp', orderId: ORDER_ID, code: '482913', purpose: 'cod_confirm' });
    expect(state.sent).toHaveLength(1);
    expect(state.sent[0]?.html).toContain('482913');
    expect(state.sent[0]?.subject).not.toContain('482913');
    expect(logs().length).toBeGreaterThan(0);
    expect(JSON.stringify(logs())).not.toContain('482913');
    expect(logFor('email', 'order_otp')[0]?.payload).toMatchObject({ event: { code: '[redacted]' } });
  });

  describe('cart.abandoned (marketing)', () => {
    const cart = (overrides: Row = {}): Row => ({
      id: CART_ID,
      user_id: null,
      kind: 'retail',
      contact_email: 'ravi@shop.in',
      contact_phone: '9876543210',
      reminder_consent: false,
      reminder_sent_at: null,
      converted_order_id: null,
      ...overrides,
    });
    const items = [
      {
        cart_id: CART_ID,
        qty: 2,
        products: { name_en: 'Polo T-Shirt', name_hi: null },
        product_variants: { color: 'Black', size: 'L' },
      },
    ];

    it('is not sent without reminder consent', async () => {
      state.tables.carts = [cart()];
      state.tables.cart_items = items;
      await dispatch({ type: 'cart.abandoned', cartId: CART_ID });
      expect(state.sent).toHaveLength(0);
      expect(logFor('email', 'abandoned_cart')).toMatchObject([
        { status: 'skipped', error: expect.stringContaining('not opted in') },
      ]);
      expect(state.tables.carts[0]?.reminder_sent_at).toBeNull();
    });

    it('is not sent to an unsubscribed address even with consent', async () => {
      state.tables.carts = [cart({ reminder_consent: true })];
      state.tables.cart_items = items;
      state.tables.email_suppressions = [{ email: 'ravi@shop.in', categories: ['marketing'] }];
      await dispatch({ type: 'cart.abandoned', cartId: CART_ID });
      expect(state.sent).toHaveLength(0);
      expect(logFor('email', 'abandoned_cart')).toMatchObject([
        { status: 'skipped', error: expect.stringContaining('suppression list') },
      ]);
    });

    it('goes out once with consent, with one-click unsubscribe headers', async () => {
      state.tables.carts = [cart({ reminder_consent: true })];
      state.tables.cart_items = items;
      await dispatch({ type: 'cart.abandoned', cartId: CART_ID });
      expect(state.sent).toHaveLength(1);
      expect(state.sent[0]?.headers?.['List-Unsubscribe']).toMatch(
        /^<https?:\/\/.+\/api\/unsubscribe\?t=.+>$/,
      );
      expect(state.sent[0]?.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
      expect(state.sent[0]?.html).toContain('/cart');
      expect(state.tables.carts[0]?.reminder_sent_at).toEqual(expect.any(String));
    });

    it('does nothing for a cart that became an order', async () => {
      state.tables.carts = [cart({ reminder_consent: true, converted_order_id: ORDER_ID })];
      state.tables.cart_items = items;
      await dispatch({ type: 'cart.abandoned', cartId: CART_ID });
      expect(state.sent).toHaveLength(0);
    });
  });

  it('never throws — unknown records and demo mode are no-ops', async () => {
    await expect(dispatch({ type: 'order.placed', orderId: 'missing' })).resolves.toBeUndefined();
    await expect(dispatch({ type: 'quote.sent', quoteId: 'missing' })).resolves.toBeUndefined();
    state.adminConfigured = false;
    await expect(dispatch({ type: 'order.placed', orderId: ORDER_ID })).resolves.toBeUndefined();
    expect(state.sent).toHaveLength(0);
  });

  it('a crashing handler is caught and logged, not rethrown', async () => {
    state.tables.orders = [guestOrder({ shipping_address: null, total: 'not-a-number' })];
    // force a failure inside the handler: order_items lookup explodes
    Object.defineProperty(state.tables, 'order_items', {
      get() {
        throw new Error('database unavailable');
      },
      configurable: true,
    });
    await expect(dispatch({ type: 'order.placed', orderId: ORDER_ID })).resolves.toBeUndefined();
    expect(
      logs().some((row) => row.status === 'failed' && String(row.template).startsWith('dispatch:')),
    ).toBe(true);
  });
});
