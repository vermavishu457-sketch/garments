import 'server-only';

import { ilikeTerm, listParams, param, type ListParams, type SearchParams } from '@/lib/admin/list';
import { isIndianState, sameState } from '@/lib/india/states';
import { isPaidStatus } from '@/lib/orders/state-machine';
import { createAdminClient } from '@/lib/supabase/admin';
import { round2 } from '@/lib/utils';
import { validateGstin, type GstinCheck } from '@/lib/validation/india';
import type { Enums, Tables } from '@/types/database';

/** Reads for Customers & B2B accounts. Callers authorise first (`requirePermission('customers')`). */

export type Profile = Tables<'profiles'>;
export type B2bStatus = Enums<'b2b_status'>;

export const CREDIT_TERMS = [0, 15, 30, 45, 60] as const;
export const creditTermsLabel = (days: number): string =>
  days === 0 ? 'No credit (advance)' : `Net ${days} days`;

export const B2B_STATUS_LABELS: Record<B2bStatus, string> = {
  none: 'Retail',
  pending: 'B2B pending',
  approved: 'B2B approved',
  rejected: 'B2B rejected',
};
export const BUSINESS_TYPE_LABELS: Record<Enums<'business_type'>, string> = {
  retailer: 'Retailer',
  wholesaler: 'Wholesaler',
  brand: 'Brand',
  school: 'School',
  corporate: 'Corporate',
  other: 'Other',
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/* ---- GSTIN review ------------------------------------------------------------------ */

export const GST_PORTAL_SEARCH_URL = 'https://services.gst.gov.in/services/searchtp';

export type GstReview = {
  gstin: string | null;
  check: GstinCheck | null;
  /** state encoded in the GSTIN vs the state on the profile (null when either is unknown) */
  stateMatches: boolean | null;
  /** PAN embedded in the GSTIN vs the PAN on the profile (null when no PAN was given) */
  panMatches: boolean | null;
};

/**
 * Offline GSTIN checks: format, checksum, state code. This catches typos and
 * made-up numbers but does NOT prove the registration is active; staff confirm
 * that on the GST portal (linked from the approvals queue).
 */
export function reviewGstin(profile: Pick<Profile, 'gst_number' | 'state' | 'pan'>): GstReview {
  const gstin = profile.gst_number?.trim().toUpperCase() || null;
  if (!gstin) return { gstin: null, check: null, stateMatches: null, panMatches: null };
  const check = validateGstin(gstin);
  if (!check.valid) return { gstin, check, stateMatches: null, panMatches: null };
  return {
    gstin,
    check,
    stateMatches: check.stateName && profile.state ? sameState(check.stateName, profile.state) : null,
    panMatches: profile.pan ? profile.pan.trim().toUpperCase() === check.pan : null,
  };
}

/* ---- list ---------------------------------------------------------------------------- */

export type CustomerFilters = {
  q?: string;
  role?: 'customer' | 'b2b';
  b2b?: B2bStatus;
  state?: string;
  orders?: 'yes' | 'no';
};

export function customerFilters(searchParams: SearchParams): CustomerFilters {
  const role = param(searchParams, 'role');
  const b2b = param(searchParams, 'b2b');
  const state = param(searchParams, 'state');
  const orders = param(searchParams, 'orders');
  return {
    q: param(searchParams, 'q'),
    role: role === 'customer' || role === 'b2b' ? role : undefined,
    b2b: b2b && Object.hasOwn(B2B_STATUS_LABELS, b2b) ? (b2b as B2bStatus) : undefined,
    state: state && isIndianState(state) ? state : undefined,
    orders: orders === 'yes' || orders === 'no' ? orders : undefined,
  };
}

const LIST_COLUMNS =
  'id, full_name, email, phone, role, business_name, gst_number, business_type, b2b_status, city, state, credit_limit, credit_terms_days, created_at';
export type CustomerListRow = Pick<
  Profile,
  | 'id'
  | 'full_name'
  | 'email'
  | 'phone'
  | 'role'
  | 'business_name'
  | 'gst_number'
  | 'business_type'
  | 'b2b_status'
  | 'city'
  | 'state'
  | 'credit_limit'
  | 'credit_terms_days'
  | 'created_at'
>;

export type OrderStats = { orders: number; spent: number; outstanding: number };

/**
 * `profiles` has no foreign key to `orders` (both point at auth.users), so the
 * "has orders" segment cannot be a join. It is resolved from the most recent
 * buyers instead, capped so the id list stays well inside URL limits.
 */
const BUYER_ID_CAP = 300;
async function recentBuyerIds(): Promise<{ ids: string[]; capped: boolean }> {
  const { data } = await createAdminClient()
    .from('orders')
    .select('user_id')
    .not('user_id', 'is', null)
    .neq('status', 'cancelled')
    .order('created_at', { ascending: false })
    .limit(4000);
  const ids = [...new Set((data ?? []).map((o) => o.user_id).filter((id): id is string => Boolean(id)))];
  return { ids: ids.slice(0, BUYER_ID_CAP), capped: ids.length > BUYER_ID_CAP };
}

async function filteredQuery(filters: CustomerFilters, withCount: boolean) {
  let query = createAdminClient()
    .from('profiles')
    .select(LIST_COLUMNS, withCount ? { count: 'exact' } : undefined)
    .order('created_at', { ascending: false });
  // staff and admins are managed in Team & roles, not here
  query = filters.role ? query.eq('role', filters.role) : query.in('role', ['customer', 'b2b']);
  if (filters.b2b) query = query.eq('b2b_status', filters.b2b);
  if (filters.state) query = query.eq('state', filters.state);
  if (filters.q) {
    const term = ilikeTerm(filters.q);
    query = query.or(
      `full_name.ilike.${term},email.ilike.${term},phone.ilike.${term},business_name.ilike.${term},gst_number.ilike.${term}`,
    );
  }
  let approximate = false;
  let empty = false;
  if (filters.orders) {
    const buyers = await recentBuyerIds();
    approximate = buyers.capped;
    if (filters.orders === 'yes') {
      if (buyers.ids.length === 0) empty = true;
      else query = query.in('id', buyers.ids);
    } else if (buyers.ids.length > 0) {
      query = query.not('id', 'in', `(${buyers.ids.join(',')})`);
    }
  }
  return { query, approximate, empty };
}

async function orderStatsFor(userIds: string[]): Promise<Map<string, OrderStats>> {
  const stats = new Map<string, OrderStats>();
  if (userIds.length === 0) return stats;
  const { data } = await createAdminClient()
    .from('orders')
    .select('user_id, status, total, balance_due')
    .in('user_id', userIds)
    .neq('status', 'cancelled')
    .limit(5000);
  for (const order of data ?? []) {
    if (!order.user_id) continue;
    const entry = stats.get(order.user_id) ?? { orders: 0, spent: 0, outstanding: 0 };
    entry.orders += 1;
    if (isPaidStatus(order.status)) entry.spent = round2(entry.spent + Number(order.total));
    if (order.status !== 'refunded')
      entry.outstanding = round2(entry.outstanding + Number(order.balance_due));
    stats.set(order.user_id, entry);
  }
  return stats;
}

export async function listCustomers(searchParams: SearchParams): Promise<{
  rows: CustomerListRow[];
  total: number;
  params: ListParams;
  filters: CustomerFilters;
  stats: Map<string, OrderStats>;
  /** the "has orders" segment only knows the most recent buyers */
  approximate: boolean;
}> {
  const params = listParams(searchParams);
  const filters = customerFilters(searchParams);
  const { query, approximate, empty } = await filteredQuery(filters, true);
  if (empty) return { rows: [], total: 0, params, filters, stats: new Map(), approximate };
  const { data, count, error } = await query.range(params.from, params.to);
  if (error) console.error('[customers] list:', error.message);
  const rows = data ?? [];
  return {
    rows,
    total: count ?? 0,
    params,
    filters,
    stats: await orderStatsFor(rows.map((r) => r.id)),
    approximate,
  };
}

export const CUSTOMER_EXPORT_LIMIT = 5000;

export async function customersForExport(
  searchParams: SearchParams,
): Promise<{ headers: string[]; rows: Array<Array<string | number | null>> }> {
  const { query, empty } = await filteredQuery(customerFilters(searchParams), false);
  const headers = [
    'Name',
    'E-mail',
    'Phone',
    'Account type',
    'B2B status',
    'Business name',
    'Business type',
    'GSTIN',
    'City',
    'State',
    'Credit limit',
    'Credit terms (days)',
    'Joined (IST)',
  ];
  if (empty) return { headers, rows: [] };
  const { data, error } = await query.limit(CUSTOMER_EXPORT_LIMIT);
  if (error) throw new Error(error.message);
  return {
    headers,
    rows: data.map((r) => [
      r.full_name,
      r.email,
      r.phone,
      r.role,
      B2B_STATUS_LABELS[r.b2b_status],
      r.business_name,
      r.business_type ? BUSINESS_TYPE_LABELS[r.business_type] : '',
      r.gst_number,
      r.city,
      r.state,
      Number(r.credit_limit),
      r.credit_terms_days,
      new Date(r.created_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }),
    ]),
  };
}

/* ---- B2B approvals queue ---------------------------------------------------------------- */

export type B2bApplication = { profile: Profile; gst: GstReview; reviewer: string | null };

export async function listB2bApplications(
  status: Exclude<B2bStatus, 'none'>,
  searchParams: SearchParams,
): Promise<{ rows: B2bApplication[]; total: number; params: ListParams }> {
  const params = listParams(searchParams, 10);
  const supabase = createAdminClient();
  const { data, count, error } = await supabase
    .from('profiles')
    .select('*', { count: 'exact' })
    .eq('b2b_status', status)
    // pending: oldest application first (first come, first served); decided: most recent first
    .order(status === 'pending' ? 'updated_at' : 'b2b_reviewed_at', {
      ascending: status === 'pending',
      nullsFirst: false,
    })
    .range(params.from, params.to);
  if (error) console.error('[customers] b2b queue:', error.message);
  const profiles = data ?? [];
  const reviewerIds = [
    ...new Set(profiles.map((p) => p.b2b_reviewed_by).filter((id): id is string => Boolean(id))),
  ];
  const { data: reviewers } = reviewerIds.length
    ? await supabase.from('profiles').select('id, full_name, email').in('id', reviewerIds)
    : { data: [] };
  const names = new Map((reviewers ?? []).map((r) => [r.id, r.full_name || r.email || 'Staff']));
  return {
    rows: profiles.map((profile) => ({
      profile,
      gst: reviewGstin(profile),
      reviewer: profile.b2b_reviewed_by ? (names.get(profile.b2b_reviewed_by) ?? null) : null,
    })),
    total: count ?? 0,
    params,
  };
}

export async function b2bStatusCounts(): Promise<Record<Exclude<B2bStatus, 'none'>, number>> {
  const supabase = createAdminClient();
  const statuses = ['pending', 'approved', 'rejected'] as const;
  const counts = await Promise.all(
    statuses.map((status) =>
      supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('b2b_status', status),
    ),
  );
  return { pending: counts[0].count ?? 0, approved: counts[1].count ?? 0, rejected: counts[2].count ?? 0 };
}

/* ---- detail -------------------------------------------------------------------------------- */

export type CustomerDetail = {
  profile: Profile;
  gst: GstReview;
  reviewer: string | null;
  addresses: Tables<'addresses'>[];
  orders: Array<
    Pick<
      Tables<'orders'>,
      | 'id'
      | 'order_number'
      | 'created_at'
      | 'channel'
      | 'status'
      | 'total'
      | 'amount_paid'
      | 'balance_due'
      | 'credit_due_date'
    >
  >;
  quotes: Array<
    Pick<
      Tables<'quotes'>,
      'id' | 'quote_number' | 'created_at' | 'status' | 'quoted_amount' | 'converted_order_id'
    >
  >;
  notes: Array<{ id: string; body: string; author: string; created_at: string }>;
  totals: OrderStats & { ordersShown: number };
};

const ORDER_HISTORY_LIMIT = 100;

export async function getCustomer(id: string): Promise<CustomerDetail | null> {
  if (!UUID_RE.test(id)) return null;
  const supabase = createAdminClient();
  const { data: profile } = await supabase.from('profiles').select('*').eq('id', id).maybeSingle();
  if (!profile) return null;

  const [addresses, orders, quotes, notes, stats] = await Promise.all([
    supabase
      .from('addresses')
      .select('*')
      .eq('user_id', id)
      .order('is_default', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(20),
    supabase
      .from('orders')
      .select(
        'id, order_number, created_at, channel, status, total, amount_paid, balance_due, credit_due_date',
      )
      .eq('user_id', id)
      .order('created_at', { ascending: false })
      .limit(ORDER_HISTORY_LIMIT),
    supabase
      .from('quotes')
      .select('id, quote_number, created_at, status, quoted_amount, converted_order_id')
      .eq('user_id', id)
      .order('created_at', { ascending: false })
      .limit(50),
    supabase
      .from('internal_notes')
      .select('id, body, author_id, created_at')
      .eq('entity_type', 'customer')
      .eq('entity_id', id)
      .order('created_at', { ascending: false })
      .limit(100),
    orderStatsFor([id]),
  ]);

  const authorIds = [
    ...new Set(
      [profile.b2b_reviewed_by, ...(notes.data ?? []).map((n) => n.author_id)].filter((v): v is string =>
        Boolean(v),
      ),
    ),
  ];
  const { data: authors } = authorIds.length
    ? await supabase.from('profiles').select('id, full_name, email').in('id', authorIds)
    : { data: [] };
  const names = new Map((authors ?? []).map((a) => [a.id, a.full_name || a.email || 'Staff']));

  return {
    profile,
    gst: reviewGstin(profile),
    reviewer: profile.b2b_reviewed_by ? (names.get(profile.b2b_reviewed_by) ?? null) : null,
    addresses: addresses.data ?? [],
    orders: orders.data ?? [],
    quotes: quotes.data ?? [],
    notes: (notes.data ?? []).map((n) => ({
      id: n.id,
      body: n.body,
      created_at: n.created_at,
      author: n.author_id ? (names.get(n.author_id) ?? 'Staff') : 'System',
    })),
    totals: {
      ...(stats.get(id) ?? { orders: 0, spent: 0, outstanding: 0 }),
      ordersShown: orders.data?.length ?? 0,
    },
  };
}
