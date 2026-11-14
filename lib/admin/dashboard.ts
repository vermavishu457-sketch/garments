import 'server-only';

import { param, type SearchParams } from '@/lib/admin/list';
import { can, type RoleLike } from '@/lib/auth/permissions';
import { createAdminClient } from '@/lib/supabase/admin';
import { round2 } from '@/lib/utils';

/**
 * Dashboard aggregations. Everything runs on the server with the service-role
 * client AFTER `requirePermission('dashboard')`; each query is bounded by the
 * period and a row limit, and a failing query degrades to 0 / [] instead of
 * taking the dashboard down.
 */

/* ---- periods (IST) ---------------------------------------------------------- */

const IST_OFFSET_MS = 5.5 * 3_600_000;
const DAY_MS = 86_400_000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_CUSTOM_DAYS = 366;

export const PERIOD_KEYS = ['today', '7d', '30d', 'month', 'custom'] as const;
export type PeriodKey = (typeof PERIOD_KEYS)[number];
export const PERIOD_LABELS: Record<PeriodKey, string> = {
  today: 'Today',
  '7d': '7 days',
  '30d': '30 days',
  month: 'This month',
  custom: 'Custom',
};

export type Period = {
  key: PeriodKey;
  /** first and last day (inclusive), yyyy-mm-dd in IST */
  from: string;
  to: string;
  /** UTC instants for `created_at >= gte and created_at < lt` */
  gte: string;
  lt: string;
  days: number;
  label: string;
};

/** yyyy-mm-dd of an instant in IST. */
export function istDay(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  return new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function addDays(day: string, amount: number): string {
  return new Date(new Date(`${day}T00:00:00Z`).getTime() + amount * DAY_MS).toISOString().slice(0, 10);
}

function istStart(day: string): string {
  return new Date(`${day}T00:00:00+05:30`).toISOString();
}

function dayLabel(day: string): string {
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(`${day}T00:00:00Z`),
  );
}

export function makePeriod(key: PeriodKey, from: string, to: string): Period {
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;
  return {
    key,
    from,
    to,
    gte: istStart(from),
    lt: istStart(addDays(to, 1)),
    days,
    label: from === to ? dayLabel(from) : `${dayLabel(from)} – ${dayLabel(to)}`,
  };
}

export function todayPeriod(now: Date = new Date()): Period {
  const today = istDay(now);
  return makePeriod('today', today, today);
}

export function yesterdayPeriod(now: Date = new Date()): Period {
  const yesterday = addDays(istDay(now), -1);
  return makePeriod('custom', yesterday, yesterday);
}

/** `?period=today|7d|30d|month|custom&from=&to=` → a bounded IST period (default: last 7 days). */
export function resolvePeriod(searchParams: SearchParams, now: Date = new Date()): Period {
  const today = istDay(now);
  const raw = param(searchParams, 'period');
  const key: PeriodKey = PERIOD_KEYS.includes(raw as PeriodKey) ? (raw as PeriodKey) : '7d';
  if (key === 'today') return makePeriod('today', today, today);
  if (key === '30d') return makePeriod('30d', addDays(today, -29), today);
  if (key === 'month') return makePeriod('month', `${today.slice(0, 7)}-01`, today);
  if (key === 'custom') {
    const from = param(searchParams, 'from');
    const to = param(searchParams, 'to') ?? today;
    if (from && DAY_RE.test(from) && DAY_RE.test(to) && !Number.isNaN(Date.parse(from)) && from <= to) {
      // keep the aggregation bounded: at most one year per view
      const minFrom = addDays(to, -(MAX_CUSTOM_DAYS - 1));
      return makePeriod('custom', from < minFrom ? minFrom : from, to);
    }
  }
  return makePeriod('7d', addDays(today, -6), today);
}

/* ---- access ------------------------------------------------------------------ */

export type DashboardAccess = {
  enquiries: boolean;
  quotes: boolean;
  /** order pipeline counts (orders / production / dispatch staff) */
  orders: boolean;
  /** revenue, pending payments, balance due, sales charts */
  money: boolean;
  products: boolean;
  customers: boolean;
};

export function dashboardAccess(profile: RoleLike): DashboardAccess {
  return {
    enquiries: can(profile, 'enquiries'),
    quotes: can(profile, 'quotes'),
    orders: can(profile, 'orders') || can(profile, 'production') || can(profile, 'dispatch'),
    money: can(profile, 'orders') || can(profile, 'reports'),
    products: can(profile, 'products'),
    customers: can(profile, 'customers'),
  };
}

const FULL_ACCESS: DashboardAccess = {
  enquiries: true,
  quotes: true,
  orders: true,
  money: true,
  products: true,
  customers: true,
};

/* ---- query helpers ----------------------------------------------------------- */

type QueryError = { message: string } | null;

async function countOf(
  label: string,
  query: PromiseLike<{ count: number | null; error: QueryError }>,
): Promise<number> {
  const { count, error } = await query;
  if (error) console.error(`[dashboard] ${label}:`, error.message);
  return count ?? 0;
}

async function rowsOf<T>(
  label: string,
  query: PromiseLike<{ data: T[] | null; error: QueryError }>,
): Promise<T[]> {
  const { data, error } = await query;
  if (error) console.error(`[dashboard] ${label}:`, error.message);
  return data ?? [];
}

const sum = (values: Array<number | string | null>): number =>
  round2(values.reduce<number>((total, value) => total + Number(value ?? 0), 0));

const HEAD = { count: 'exact' as const, head: true };
/** Orders that do not count as a sale yet (same rule as lib/orders/state-machine `isPaidStatus`). */
const NOT_SOLD = '(pending_payment,payment_verification,cancelled)';
const ROW_LIMIT = 5000;

/* ---- period summary (KPI cards, "today" hints, daily summary e-mail) ---------- */

export type PeriodSummary = {
  enquiries: number;
  quotes: number;
  ordersD2c: number;
  ordersB2b: number;
  /** sum of captured payments with paid_at in the period */
  revenue: number;
  paymentsCaptured: number;
  dispatched: number;
  delivered: number;
  returns: number;
};

const EMPTY_SUMMARY: PeriodSummary = {
  enquiries: 0,
  quotes: 0,
  ordersD2c: 0,
  ordersB2b: 0,
  revenue: 0,
  paymentsCaptured: 0,
  dispatched: 0,
  delivered: 0,
  returns: 0,
};

export async function getPeriodSummary(
  period: Pick<Period, 'gte' | 'lt'>,
  access: DashboardAccess = FULL_ACCESS,
): Promise<PeriodSummary> {
  const supabase = createAdminClient();
  const { gte, lt } = period;
  const ordersIn = (channel: 'd2c' | 'b2b') =>
    supabase
      .from('orders')
      .select('id', HEAD)
      .eq('channel', channel)
      .eq('is_demo', false)
      .neq('status', 'cancelled')
      .gte('created_at', gte)
      .lt('created_at', lt);
  const movedTo = (status: 'dispatched' | 'delivered') =>
    supabase
      .from('order_events')
      .select('id', HEAD)
      .eq('to_status', status)
      .gte('created_at', gte)
      .lt('created_at', lt);

  const [enquiries, quotes, ordersD2c, ordersB2b, payments, dispatched, delivered, returns] =
    await Promise.all([
      access.enquiries
        ? countOf(
            'enquiries',
            supabase
              .from('enquiries')
              .select('id', HEAD)
              .neq('status', 'spam')
              .gte('created_at', gte)
              .lt('created_at', lt),
          )
        : 0,
      access.quotes
        ? countOf(
            'quotes',
            supabase
              .from('quotes')
              .select('id', HEAD)
              .eq('is_demo', false)
              .gte('created_at', gte)
              .lt('created_at', lt),
          )
        : 0,
      access.orders ? countOf('orders d2c', ordersIn('d2c')) : 0,
      access.orders ? countOf('orders b2b', ordersIn('b2b')) : 0,
      access.money
        ? rowsOf(
            'revenue',
            supabase
              .from('payments')
              .select('amount')
              .eq('status', 'captured')
              .gte('paid_at', gte)
              .lt('paid_at', lt)
              .limit(ROW_LIMIT * 2),
          )
        : [],
      access.orders ? countOf('dispatched', movedTo('dispatched')) : 0,
      access.orders ? countOf('delivered', movedTo('delivered')) : 0,
      access.orders
        ? countOf(
            'returns',
            supabase.from('return_requests').select('id', HEAD).gte('created_at', gte).lt('created_at', lt),
          )
        : 0,
    ]);

  return {
    ...EMPTY_SUMMARY,
    enquiries,
    quotes,
    ordersD2c,
    ordersB2b,
    revenue: sum(payments.map((p) => p.amount)),
    paymentsCaptured: payments.length,
    dispatched,
    delivered,
    returns,
  };
}

/* ---- "right now" snapshot ----------------------------------------------------- */

export type Snapshot = {
  enquiriesOpen: number;
  quotesPending: number;
  b2bPending: number;
  pendingPayments: { count: number; amount: number };
  balanceDue: { count: number; amount: number };
  inProduction: number;
  readyToDispatch: number;
  inTransit: number;
  returnsOpen: number;
};

export async function getSnapshot(access: DashboardAccess = FULL_ACCESS): Promise<Snapshot> {
  const supabase = createAdminClient();
  const [
    enquiriesOpen,
    quotesPending,
    b2bPending,
    pending,
    balances,
    inProduction,
    ready,
    inTransit,
    returnsOpen,
  ] = await Promise.all([
    access.enquiries
      ? countOf('enquiries open', supabase.from('enquiries').select('id', HEAD).eq('status', 'new'))
      : 0,
    access.quotes
      ? countOf(
          'quotes pending',
          supabase
            .from('quotes')
            .select('id', HEAD)
            .eq('is_demo', false)
            .in('status', ['new', 'in_review', 'negotiating']),
        )
      : 0,
    access.customers
      ? countOf('b2b pending', supabase.from('profiles').select('id', HEAD).eq('b2b_status', 'pending'))
      : 0,
    access.money
      ? rowsOf(
          'pending payments',
          supabase.from('payments').select('amount').eq('status', 'pending').limit(ROW_LIMIT),
        )
      : [],
    access.money
      ? rowsOf(
          'balance due',
          supabase
            .from('orders')
            .select('balance_due')
            .eq('channel', 'b2b')
            .eq('is_demo', false)
            .gt('balance_due', 0)
            .not('status', 'in', '(cancelled,refunded)')
            .limit(ROW_LIMIT),
        )
      : [],
    access.orders
      ? countOf(
          'in production',
          supabase.from('orders').select('id', HEAD).in('status', ['in_production', 'qc']),
        )
      : 0,
    access.orders ? countOf('ready', supabase.from('orders').select('id', HEAD).eq('status', 'packed')) : 0,
    access.orders
      ? countOf(
          'in transit',
          supabase.from('orders').select('id', HEAD).in('status', ['dispatched', 'out_for_delivery']),
        )
      : 0,
    access.orders
      ? countOf(
          'returns open',
          supabase
            .from('return_requests')
            .select('id', HEAD)
            .in('status', ['requested', 'approved', 'received']),
        )
      : 0,
  ]);

  return {
    enquiriesOpen,
    quotesPending,
    b2bPending,
    pendingPayments: { count: pending.length, amount: sum(pending.map((p) => p.amount)) },
    balanceDue: { count: balances.length, amount: sum(balances.map((o) => o.balance_due)) },
    inProduction,
    readyToDispatch: ready,
    inTransit,
    returnsOpen,
  };
}

/* ---- chart series -------------------------------------------------------------- */

export type SalesPoint = { key: string; label: string; b2b: number; d2c: number; orders: number };
export type RankedItem = { label: string; value: number; secondary?: number; href?: string };
export type ChannelSplit = {
  b2b: { orders: number; amount: number };
  d2c: { orders: number; amount: number };
};

export type DashboardCharts = {
  granularity: 'day' | 'month';
  sales: SalesPoint[];
  salesTotal: number;
  channels: ChannelSplit;
  topProducts: RankedItem[];
  topStates: RankedItem[];
  /** true when a row limit was hit, so the charts under-count */
  truncated: boolean;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function bucketLabel(key: string): string {
  const [year, month, day] = key.split('-');
  const name = MONTHS[Number(month) - 1] ?? '';
  return day ? `${Number(day)} ${name}` : `${name} ${year?.slice(2)}`;
}

/** Every day (or month) in the period, so quiet days show as gaps instead of disappearing. */
function emptyBuckets(period: Period, granularity: 'day' | 'month'): Map<string, SalesPoint> {
  const buckets = new Map<string, SalesPoint>();
  for (let day = period.from; day <= period.to; day = addDays(day, 1)) {
    const key = granularity === 'day' ? day : day.slice(0, 7);
    if (!buckets.has(key)) buckets.set(key, { key, label: bucketLabel(key), b2b: 0, d2c: 0, orders: 0 });
  }
  return buckets;
}

type Tally = { value: number; secondary: number; href?: string };

function topN(totals: Map<string, Tally>, limit: number): RankedItem[] {
  return [...totals.entries()]
    .map(([label, t]) => ({
      label,
      value: round2(t.value),
      secondary: t.secondary,
      href: t.href,
    }))
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);
}

export async function getSalesCharts(period: Period): Promise<DashboardCharts> {
  const supabase = createAdminClient();
  const granularity: 'day' | 'month' = period.days > 62 ? 'month' : 'day';

  const [orders, items] = await Promise.all([
    rowsOf(
      'sales orders',
      supabase
        .from('orders')
        .select('created_at, channel, total, shipping_address')
        .eq('is_demo', false)
        .not('status', 'in', NOT_SOLD)
        .gte('created_at', period.gte)
        .lt('created_at', period.lt)
        .order('created_at', { ascending: true })
        .limit(ROW_LIMIT),
    ),
    rowsOf(
      'top products',
      supabase
        .from('order_items')
        .select('name, product_id, qty, line_total, orders!inner(created_at, status, is_demo)')
        .eq('orders.is_demo', false)
        .not('orders.status', 'in', NOT_SOLD)
        .gte('orders.created_at', period.gte)
        .lt('orders.created_at', period.lt)
        .limit(ROW_LIMIT * 2),
    ),
  ]);

  const buckets = emptyBuckets(period, granularity);
  const channels: ChannelSplit = { b2b: { orders: 0, amount: 0 }, d2c: { orders: 0, amount: 0 } };
  const states = new Map<string, Tally>();

  for (const order of orders) {
    const total = Number(order.total ?? 0);
    const day = istDay(order.created_at);
    const bucket = buckets.get(granularity === 'day' ? day : day.slice(0, 7));
    if (bucket) {
      bucket[order.channel] = round2(bucket[order.channel] + total);
      bucket.orders += 1;
    }
    channels[order.channel].orders += 1;
    channels[order.channel].amount = round2(channels[order.channel].amount + total);

    const address = order.shipping_address;
    const state =
      address && typeof address === 'object' && !Array.isArray(address) && typeof address.state === 'string'
        ? address.state.trim()
        : '';
    if (state) {
      const entry = states.get(state) ?? {
        value: 0,
        secondary: 0,
        href: `/admin/orders?state=${encodeURIComponent(state)}&from=${period.from}&to=${period.to}`,
      };
      entry.value += total;
      entry.secondary += 1;
      states.set(state, entry);
    }
  }

  // group by product id (the item name is only a snapshot; a renamed product still merges)
  const products = new Map<string, Tally & { label: string }>();
  for (const item of items) {
    const id = item.product_id ?? `name:${item.name}`;
    const entry = products.get(id) ?? {
      value: 0,
      secondary: 0,
      href: item.product_id ? `/admin/products/${item.product_id}` : undefined,
      label: item.name,
    };
    entry.value += Number(item.line_total ?? 0);
    entry.secondary += item.qty;
    products.set(id, entry);
  }
  // the chart is keyed by display name: two products sharing a name get a suffix
  const productsByName = new Map<string, Tally>();
  for (const entry of products.values()) {
    let label = entry.label;
    for (let n = 2; productsByName.has(label); n++) label = `${entry.label} (${n})`;
    productsByName.set(label, entry);
  }

  const sales = [...buckets.values()];
  return {
    granularity,
    sales,
    salesTotal: round2(channels.b2b.amount + channels.d2c.amount),
    channels,
    topProducts: topN(productsByName, 8),
    topStates: topN(states, 8),
    truncated: orders.length >= ROW_LIMIT || items.length >= ROW_LIMIT * 2,
  };
}

export async function getEnquirySources(period: Period): Promise<RankedItem[]> {
  const rows = await rowsOf(
    'enquiry sources',
    createAdminClient()
      .from('enquiries')
      .select('utm_source, source')
      .neq('status', 'spam')
      .gte('created_at', period.gte)
      .lt('created_at', period.lt)
      .limit(ROW_LIMIT),
  );
  const totals = new Map<string, number>();
  for (const row of rows) {
    // campaign traffic is labelled by utm_source; everything else by the form / page it came from
    const label = row.utm_source?.trim().toLowerCase() || row.source?.trim() || 'Direct / unknown';
    totals.set(label, (totals.get(label) ?? 0) + 1);
  }
  const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  const top = ranked.slice(0, 7).map(([label, value]) => ({ label, value }));
  const rest = ranked.slice(7).reduce((total, [, value]) => total + value, 0);
  return rest > 0 ? [...top, { label: 'Other', value: rest }] : top;
}

/* ---- low stock ------------------------------------------------------------------ */

export type LowStockRow = {
  id: string;
  sku: string;
  variant: string;
  stock: number;
  productId: string;
  productName: string;
};

export async function getLowStock(
  threshold: number,
  limit = 10,
): Promise<{ rows: LowStockRow[]; total: number }> {
  const { data, count, error } = await createAdminClient()
    .from('product_variants')
    .select('id, sku, color, size, stock_qty, products!inner(id, name_en, made_to_order, status)', {
      count: 'exact',
    })
    .eq('is_active', true)
    .lte('stock_qty', threshold)
    .eq('products.made_to_order', false)
    .neq('products.status', 'archived')
    .order('stock_qty', { ascending: true })
    .limit(limit);
  if (error) console.error('[dashboard] low stock:', error.message);
  return {
    total: count ?? 0,
    rows: (data ?? []).map((row) => ({
      id: row.id,
      sku: row.sku,
      variant: `${row.color} / ${row.size}`,
      stock: row.stock_qty,
      productId: row.products.id,
      productName: row.products.name_en,
    })),
  };
}

/* ---- everything for the dashboard page ------------------------------------------- */

export type DashboardData = {
  period: Period;
  summary: PeriodSummary;
  /** today's numbers, shown as hints when a longer period is selected */
  today: PeriodSummary | null;
  snapshot: Snapshot;
  charts: DashboardCharts | null;
  enquirySources: RankedItem[] | null;
  lowStock: { rows: LowStockRow[]; total: number; threshold: number } | null;
  demoOrders: number;
};

export async function getDashboard(
  period: Period,
  access: DashboardAccess,
  lowStockThreshold: number,
): Promise<DashboardData> {
  const supabase = createAdminClient();
  const [summary, today, snapshot, charts, enquirySources, lowStock, demoOrders] = await Promise.all([
    getPeriodSummary(period, access),
    period.key === 'today' ? null : getPeriodSummary(todayPeriod(), access),
    getSnapshot(access),
    access.money ? getSalesCharts(period) : null,
    access.enquiries ? getEnquirySources(period) : null,
    access.products ? getLowStock(lowStockThreshold) : null,
    // demo (seeded) orders are left out of every figure; say so instead of silently hiding them
    access.orders
      ? countOf(
          'demo orders',
          supabase
            .from('orders')
            .select('id', HEAD)
            .eq('is_demo', true)
            .gte('created_at', period.gte)
            .lt('created_at', period.lt),
        )
      : 0,
  ]);
  return {
    period,
    summary,
    today,
    snapshot,
    charts,
    enquirySources,
    lowStock: lowStock ? { ...lowStock, threshold: lowStockThreshold } : null,
    demoOrders,
  };
}
