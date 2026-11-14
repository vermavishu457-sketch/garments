import 'server-only';

import { ilikeTerm, istRange, param, type SearchParams } from '@/lib/admin/list';
import { isIndianState } from '@/lib/india/states';
import { ORDER_STATUSES, type OrderStatus } from '@/lib/orders/state-machine';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import { addressSnapshotSchema, type AddressSnapshot } from '@/lib/validation/india';
import type { Json, Tables } from '@/types/database';

/**
 * Read side of the admin order screens (+ a few helpers shared by the quotes,
 * samples, returns, production and dispatch screens: staff list, profile lookup,
 * internal notes, private-file links). Callers authorise with requirePermission().
 */
export type Order = Tables<'orders'>;

export type PersonLite = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  business_name: string | null;
  gst_number: string | null;
  role: Tables<'profiles'>['role'];
  b2b_status: Tables<'profiles'>['b2b_status'];
};

/** orders.user_id points at auth.users, so profiles are looked up separately (no PostgREST embed). */
export async function profileMap(ids: Array<string | null | undefined>): Promise<Map<string, PersonLite>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  const map = new Map<string, PersonLite>();
  if (unique.length === 0 || !isAdminClientConfigured()) return map;
  const { data } = await createAdminClient()
    .from('profiles')
    .select('id, full_name, email, phone, business_name, gst_number, role, b2b_status')
    .in('id', unique);
  for (const p of data ?? []) {
    map.set(p.id, {
      id: p.id,
      name: p.full_name || p.email || p.phone || 'Customer',
      email: p.email,
      phone: p.phone,
      business_name: p.business_name,
      gst_number: p.gst_number,
      role: p.role,
      b2b_status: p.b2b_status,
    });
  }
  return map;
}

export type StaffOption = { id: string; name: string };

export async function staffList(): Promise<StaffOption[]> {
  if (!isAdminClientConfigured()) return [];
  const { data } = await createAdminClient()
    .from('profiles')
    .select('id, full_name, email')
    .in('role', ['admin', 'staff'])
    .order('full_name');
  return (data ?? []).map((p) => ({ id: p.id, name: p.full_name || p.email || 'Staff' }));
}

export function parseAddress(value: Json | null | undefined): AddressSnapshot | null {
  const parsed = addressSnapshotSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Who the order is for: the account profile when there is one, else the guest / shipping details. */
export function customerOf(
  order: Pick<Order, 'user_id' | 'guest_name' | 'guest_email' | 'guest_phone' | 'shipping_address'>,
  profiles?: Map<string, PersonLite>,
): { name: string; email: string | null; phone: string | null; business: string | null; isGuest: boolean } {
  const profile = order.user_id ? profiles?.get(order.user_id) : undefined;
  const address = parseAddress(order.shipping_address);
  return {
    name: profile?.name ?? order.guest_name ?? address?.name ?? 'Customer',
    email: profile?.email ?? order.guest_email ?? address?.email ?? null,
    phone: profile?.phone ?? order.guest_phone ?? address?.phone ?? null,
    business: profile?.business_name ?? address?.business_name ?? null,
    isGuest: !order.user_id,
  };
}

/** Human-readable list of the options chosen in a `customization` jsonb (logo, labels, notes …). */
export function customizationSummary(value: unknown): string[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return [];
  const out: string[] = [];
  for (const [key, v] of Object.entries(value)) {
    if (v === null || v === undefined || v === false || v === '' || v === 'none') continue;
    const label = key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
    if (v === true) out.push(label);
    else if (typeof v === 'string' || typeof v === 'number') out.push(`${label}: ${v}`);
  }
  return out;
}

/* ---- internal notes ---------------------------------------------------------- */

export type NoteEntity = 'order' | 'quote' | 'sample' | 'production_job' | 'return';
export type NoteView = { id: string; body: string; author: string; created_at: string };

export async function getNotes(entityType: NoteEntity, entityId: string): Promise<NoteView[]> {
  if (!isAdminClientConfigured()) return [];
  const { data } = await createAdminClient()
    .from('internal_notes')
    .select('id, body, author_id, created_at')
    .eq('entity_type', entityType)
    .eq('entity_id', entityId)
    .order('created_at', { ascending: false })
    .limit(100);
  const authors = await profileMap((data ?? []).map((n) => n.author_id));
  return (data ?? []).map((n) => ({
    id: n.id,
    body: n.body,
    author: (n.author_id && authors.get(n.author_id)?.name) || 'Staff',
    created_at: n.created_at,
  }));
}

/* ---- private files ----------------------------------------------------------- */

export type PrivateFileKind = 'proof' | 'quote' | 'message' | 'lr' | 'eway' | 'return';

/**
 * Link to a file in a private bucket. The route looks the storage path up from the
 * database row (never from the URL), checks the staff permission and redirects to
 * a short-lived signed URL — so links on a stale page never leak or expire.
 */
export function privateFileHref(kind: PrivateFileKind, id: string, index?: number): string {
  return `/admin/orders/file?kind=${kind}&id=${id}${index === undefined ? '' : `&i=${index}`}`;
}

/* ---- list -------------------------------------------------------------------- */

export const PAYMENT_STATES = ['unpaid', 'partial', 'paid', 'cod'] as const;
export type PaymentState = (typeof PAYMENT_STATES)[number];
export const PAYMENT_STATE_LABELS: Record<PaymentState, string> = {
  unpaid: 'Unpaid',
  partial: 'Partly paid',
  paid: 'Paid in full',
  cod: 'Cash on delivery',
};

export type OrderFilters = {
  q?: string;
  channel?: 'd2c' | 'b2b';
  status?: OrderStatus;
  payment?: PaymentState;
  state?: string;
  from?: string;
  to?: string;
};

export function orderFilters(searchParams: SearchParams): OrderFilters {
  const channel = param(searchParams, 'channel');
  const status = param(searchParams, 'status');
  const payment = param(searchParams, 'payment');
  const state = param(searchParams, 'state');
  return {
    q: param(searchParams, 'q'),
    channel: channel === 'd2c' || channel === 'b2b' ? channel : undefined,
    status: ORDER_STATUSES.includes(status as OrderStatus) ? (status as OrderStatus) : undefined,
    payment: PAYMENT_STATES.includes(payment as PaymentState) ? (payment as PaymentState) : undefined,
    state: state && isIndianState(state) ? state : undefined,
    from: param(searchParams, 'from'),
    to: param(searchParams, 'to'),
  };
}

export function paymentStateOf(
  order: Pick<Order, 'amount_paid' | 'balance_due' | 'payment_method'>,
): PaymentState {
  const paid = Number(order.amount_paid);
  if (paid > 0 && Number(order.balance_due) <= 0) return 'paid';
  if (paid > 0) return 'partial';
  return order.payment_method === 'cod' ? 'cod' : 'unpaid';
}

/** One page of orders for the current filters (also used, page by page, by the CSV export). */
export async function fetchOrders(
  filters: OrderFilters,
  range: { from: number; to: number },
): Promise<{ rows: Order[]; total: number }> {
  if (!isAdminClientConfigured()) return { rows: [], total: 0 };
  let query = createAdminClient().from('orders').select('*', { count: 'exact' });

  if (filters.channel) query = query.eq('channel', filters.channel);
  if (filters.status) query = query.eq('status', filters.status);
  if (filters.payment === 'cod') query = query.eq('payment_method', 'cod');
  if (filters.payment === 'paid') query = query.gt('amount_paid', 0).lte('balance_due', 0);
  if (filters.payment === 'partial') query = query.gt('amount_paid', 0).gt('balance_due', 0);
  if (filters.payment === 'unpaid')
    query = query.eq('amount_paid', 0).or('payment_method.is.null,payment_method.neq.cod');
  if (filters.state) {
    // validated against the list of Indian states above, so it is safe inside the filter string
    query = query.or(`place_of_supply.eq."${filters.state}",shipping_address->>state.eq."${filters.state}"`);
  }
  const dates = istRange(filters.from, filters.to);
  if (dates.gte) query = query.gte('created_at', dates.gte);
  if (dates.lt) query = query.lt('created_at', dates.lt);
  if (filters.q) {
    const term = ilikeTerm(filters.q);
    query = query.or(
      [
        `order_number.ilike.${term}`,
        `guest_name.ilike.${term}`,
        `guest_phone.ilike.${term}`,
        `guest_email.ilike.${term}`,
        `shipping_address->>name.ilike.${term}`,
        `shipping_address->>phone.ilike.${term}`,
        `gst_invoice_number.ilike.${term}`,
      ].join(','),
    );
  }

  const { data, count, error } = await query
    .order('created_at', { ascending: false })
    .range(range.from, range.to);
  if (error) {
    console.error('[admin/orders] list failed', error);
    return { rows: [], total: 0 };
  }
  return { rows: data ?? [], total: count ?? 0 };
}

/* ---- detail ------------------------------------------------------------------ */

export type OrderDetail = {
  order: Order;
  items: Tables<'order_items'>[];
  events: Tables<'order_events'>[];
  payments: Tables<'payments'>[];
  refunds: Tables<'refunds'>[];
  shipments: Tables<'shipments'>[];
  job: Tables<'production_jobs'> | null;
  returns: Tables<'return_requests'>[];
  quote: Pick<Tables<'quotes'>, 'id' | 'quote_number'> | null;
  people: Map<string, PersonLite>;
  notes: NoteView[];
};

export async function getOrderDetail(id: string): Promise<OrderDetail | null> {
  if (!isAdminClientConfigured() || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = createAdminClient();
  const { data: order } = await supabase.from('orders').select('*').eq('id', id).maybeSingle();
  if (!order) return null;

  const [items, events, payments, refunds, shipments, job, returns, quote, notes] = await Promise.all([
    supabase.from('order_items').select('*').eq('order_id', id).order('created_at'),
    supabase.from('order_events').select('*').eq('order_id', id).order('created_at', { ascending: false }),
    supabase.from('payments').select('*').eq('order_id', id).order('created_at', { ascending: false }),
    supabase.from('refunds').select('*').eq('order_id', id).order('created_at', { ascending: false }),
    supabase.from('shipments').select('*').eq('order_id', id).order('created_at', { ascending: false }),
    supabase.from('production_jobs').select('*').eq('order_id', id).maybeSingle(),
    supabase.from('return_requests').select('*').eq('order_id', id).order('created_at', { ascending: false }),
    order.quote_id
      ? supabase.from('quotes').select('id, quote_number').eq('id', order.quote_id).maybeSingle()
      : Promise.resolve({ data: null }),
    getNotes('order', id),
  ]);

  const people = await profileMap([
    order.user_id,
    job.data?.assignee_id,
    ...(events.data ?? []).map((e) => e.actor_id),
    ...(payments.data ?? []).flatMap((p) => [p.verified_by, p.submitted_by]),
    ...(refunds.data ?? []).map((r) => r.created_by),
  ]);

  return {
    order,
    items: items.data ?? [],
    events: events.data ?? [],
    payments: payments.data ?? [],
    refunds: refunds.data ?? [],
    shipments: shipments.data ?? [],
    job: job.data ?? null,
    returns: returns.data ?? [],
    quote: quote.data ?? null,
    people,
    notes,
  };
}

/** Money already promised back to the customer (pending gateway refunds count, failed ones do not). */
export function refundedOrPending(refunds: Array<Pick<Tables<'refunds'>, 'amount' | 'status'>>): number {
  return refunds.filter((r) => r.status !== 'failed').reduce((sum, r) => sum + Number(r.amount), 0);
}

/* ---- payments waiting for verification ---------------------------------------- */

export type PendingPayment = Tables<'payments'> & {
  order: Pick<
    Order,
    | 'id'
    | 'order_number'
    | 'channel'
    | 'total'
    | 'balance_due'
    | 'advance_due'
    | 'amount_paid'
    | 'user_id'
    | 'guest_name'
    | 'guest_email'
    | 'guest_phone'
    | 'shipping_address'
  > | null;
  sample: Pick<Tables<'samples'>, 'id' | 'sample_number' | 'product_name'> | null;
};

export async function fetchPendingPayments(range: {
  from: number;
  to: number;
}): Promise<{ rows: PendingPayment[]; total: number; people: Map<string, PersonLite> }> {
  if (!isAdminClientConfigured()) return { rows: [], total: 0, people: new Map() };
  const supabase = createAdminClient();
  const { data, count } = await supabase
    .from('payments')
    .select('*', { count: 'exact' })
    .eq('status', 'pending')
    .order('created_at', { ascending: true })
    .range(range.from, range.to);
  const payments = data ?? [];
  const orderIds = payments.map((p) => p.order_id).filter((v): v is string => Boolean(v));
  const sampleIds = payments.map((p) => p.sample_id).filter((v): v is string => Boolean(v));
  const [orders, samples] = await Promise.all([
    orderIds.length
      ? supabase
          .from('orders')
          .select(
            'id, order_number, channel, total, balance_due, advance_due, amount_paid, user_id, guest_name, guest_email, guest_phone, shipping_address',
          )
          .in('id', orderIds)
      : Promise.resolve({ data: [] }),
    sampleIds.length
      ? supabase.from('samples').select('id, sample_number, product_name').in('id', sampleIds)
      : Promise.resolve({ data: [] }),
  ]);
  const orderById = new Map((orders.data ?? []).map((o) => [o.id, o]));
  const sampleById = new Map((samples.data ?? []).map((s) => [s.id, s]));
  const people = await profileMap((orders.data ?? []).map((o) => o.user_id));
  return {
    rows: payments.map((p) => ({
      ...p,
      order: (p.order_id && orderById.get(p.order_id)) || null,
      sample: (p.sample_id && sampleById.get(p.sample_id)) || null,
    })),
    total: count ?? 0,
    people,
  };
}

/** Today's date in IST as yyyy-mm-dd (planned / actual dates, "late" checks). */
export function todayIST(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}
