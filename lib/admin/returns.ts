import 'server-only';

import { z } from 'zod';
import { ilikeTerm, param, type SearchParams } from '@/lib/admin/list';
import { customerOf, getNotes, profileMap, type NoteView, type PersonLite } from '@/lib/admin/orders';
import type { StatusTone } from '@/lib/orders/state-machine';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import type { Enums, Json, Tables } from '@/types/database';

/** Read side of the admin returns / exchanges / defect-claims screens. */
export type ReturnRequest = Tables<'return_requests'>;
export type ReturnStatus = Enums<'return_status'>;
export type ReturnKind = Enums<'return_type'>;

export const RETURN_STATUSES: ReturnStatus[] = [
  'requested',
  'approved',
  'rejected',
  'received',
  'refunded',
  'exchanged',
  'closed',
];
export const RETURN_TYPES: ReturnKind[] = ['return', 'exchange', 'defect_claim'];
export const RETURN_STATUS_LABELS: Record<ReturnStatus, string> = {
  requested: 'Requested',
  approved: 'Approved',
  rejected: 'Rejected',
  received: 'Goods received',
  refunded: 'Refunded',
  exchanged: 'Exchanged',
  closed: 'Closed',
};
export const RETURN_STATUS_TONE: Record<ReturnStatus, StatusTone> = {
  requested: 'warning',
  approved: 'info',
  rejected: 'danger',
  received: 'info',
  refunded: 'success',
  exchanged: 'success',
  closed: 'neutral',
};
export const RETURN_TYPE_LABELS: Record<ReturnKind, string> = {
  return: 'Return',
  exchange: 'Exchange',
  defect_claim: 'Defect claim',
};

/** What staff may do next with a request. */
export const RETURN_NEXT: Record<ReturnStatus, ReturnStatus[]> = {
  requested: ['approved', 'rejected'],
  approved: ['received', 'rejected', 'closed'],
  received: ['refunded', 'exchanged', 'closed'],
  rejected: ['closed'],
  refunded: ['closed'],
  exchanged: ['closed'],
  closed: [],
};

const ORDER_COLUMNS =
  'id, order_number, status, channel, total, amount_paid, amount_refunded, user_id, guest_name, guest_email, guest_phone, shipping_address';
type OrderLite = Pick<
  Tables<'orders'>,
  | 'id'
  | 'order_number'
  | 'status'
  | 'channel'
  | 'total'
  | 'amount_paid'
  | 'amount_refunded'
  | 'user_id'
  | 'guest_name'
  | 'guest_email'
  | 'guest_phone'
  | 'shipping_address'
>;

export type ReturnRow = ReturnRequest & { orders: OrderLite; customer: string };

export type ReturnFilters = { q?: string; status?: ReturnStatus; type?: ReturnKind };

export function returnFilters(searchParams: SearchParams): ReturnFilters {
  const status = param(searchParams, 'status');
  const type = param(searchParams, 'type');
  return {
    q: param(searchParams, 'q'),
    status: RETURN_STATUSES.includes(status as ReturnStatus) ? (status as ReturnStatus) : undefined,
    type: RETURN_TYPES.includes(type as ReturnKind) ? (type as ReturnKind) : undefined,
  };
}

export async function fetchReturns(
  filters: ReturnFilters,
  range: { from: number; to: number },
): Promise<{ rows: ReturnRow[]; total: number }> {
  if (!isAdminClientConfigured()) return { rows: [], total: 0 };
  let query = createAdminClient()
    .from('return_requests')
    .select(`*, orders!inner(${ORDER_COLUMNS})`, { count: 'exact' });
  if (filters.status) query = query.eq('status', filters.status);
  if (filters.type) query = query.eq('type', filters.type);
  if (filters.q) query = query.ilike('orders.order_number', ilikeTerm(filters.q));
  const { data, count, error } = await query
    .order('created_at', { ascending: false })
    .range(range.from, range.to);
  if (error) console.error('[admin/returns] list failed', error);
  const people = await profileMap((data ?? []).map((r) => r.orders.user_id));
  return {
    rows: (data ?? []).map((r) => {
      const customer = customerOf(r.orders, people);
      return { ...r, customer: customer.business ?? customer.name };
    }),
    total: count ?? 0,
  };
}

const returnItemSchema = z.object({ order_item_id: z.string(), qty: z.coerce.number().catch(1) });

export type ReturnDetail = {
  request: ReturnRequest;
  order: OrderLite;
  customer: { name: string; email: string | null; phone: string | null };
  items: Array<{ name: string; variant: string | null; qty: number; orderedQty: number | null }>;
  photoCount: number;
  refunds: Array<Pick<Tables<'refunds'>, 'id' | 'amount' | 'status' | 'created_at'>>;
  handler: PersonLite | null;
  notes: NoteView[];
};

function countPhotos(value: Json): number {
  return Array.isArray(value) ? value.length : 0;
}

export async function getReturnDetail(id: string): Promise<ReturnDetail | null> {
  if (!isAdminClientConfigured() || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = createAdminClient();
  const { data: request } = await supabase.from('return_requests').select('*').eq('id', id).maybeSingle();
  if (!request) return null;
  const [order, orderItems, refunds, notes] = await Promise.all([
    supabase.from('orders').select(ORDER_COLUMNS).eq('id', request.order_id).maybeSingle(),
    supabase.from('order_items').select('id, name, variant_label, qty').eq('order_id', request.order_id),
    supabase
      .from('refunds')
      .select('id, amount, status, created_at')
      .eq('order_id', request.order_id)
      .order('created_at', { ascending: false }),
    getNotes('return', id),
  ]);
  if (!order.data) return null;
  const people = await profileMap([order.data.user_id, request.handled_by]);
  const customer = customerOf(order.data, people);
  const itemById = new Map((orderItems.data ?? []).map((item) => [item.id, item]));
  const requested = Array.isArray(request.items) ? request.items : [];
  const items = requested.flatMap((entry) => {
    const parsed = returnItemSchema.safeParse(entry);
    if (!parsed.success) return [];
    const item = itemById.get(parsed.data.order_item_id);
    return [
      {
        name: item?.name ?? 'Item no longer on the order',
        variant: item?.variant_label ?? null,
        qty: parsed.data.qty,
        orderedQty: item?.qty ?? null,
      },
    ];
  });
  return {
    request,
    order: order.data,
    customer: { name: customer.business ?? customer.name, email: customer.email, phone: customer.phone },
    items,
    photoCount: countPhotos(request.photos),
    refunds: refunds.data ?? [],
    handler: (request.handled_by && people.get(request.handled_by)) || null,
    notes,
  };
}
