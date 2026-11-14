import 'server-only';

import { customerOf, profileMap, staffList, todayIST, type StaffOption } from '@/lib/admin/orders';
import type { OrderStatus, ProductionStatus } from '@/lib/orders/state-machine';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import type { Enums } from '@/types/database';

/** Read side of the production board. */

/** A job stays on the board while its order is still inside the factory. */
export const BOARD_ORDER_STATUSES: OrderStatus[] = ['confirmed', 'in_production', 'qc', 'packed', 'on_hold'];

export type JobCard = {
  id: string;
  /** kanban column = production stage */
  column: ProductionStatus;
  title: string;
  orderId: string;
  orderNumber: string;
  orderStatus: OrderStatus;
  channel: Enums<'sales_channel'>;
  customer: string;
  pieces: number;
  plannedStart: string | null;
  plannedEnd: string | null;
  actualStart: string | null;
  actualEnd: string | null;
  progress: number;
  assigneeId: string | null;
  assigneeName: string | null;
  notes: string | null;
  expectedDispatch: string | null;
  /** planned end has passed and the job is not ready (or it finished after the plan) */
  late: boolean;
};

export type OrderWithoutJob = {
  id: string;
  orderNumber: string;
  channel: Enums<'sales_channel'>;
  status: OrderStatus;
  customer: string;
  pieces: number;
  createdAt: string;
};

export type ProductionBoardData = {
  jobs: JobCard[];
  withoutJob: OrderWithoutJob[];
  staff: StaffOption[];
  today: string;
};

async function piecesByOrder(orderIds: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (orderIds.length === 0) return map;
  const { data } = await createAdminClient()
    .from('order_items')
    .select('order_id, qty')
    .in('order_id', orderIds);
  for (const row of data ?? []) map.set(row.order_id, (map.get(row.order_id) ?? 0) + row.qty);
  return map;
}

export async function getProductionBoard(): Promise<ProductionBoardData> {
  const today = todayIST();
  if (!isAdminClientConfigured()) return { jobs: [], withoutJob: [], staff: [], today };
  const supabase = createAdminClient();
  const orderColumns =
    'id, order_number, status, channel, user_id, guest_name, guest_email, guest_phone, shipping_address, expected_dispatch_date, created_at';

  const [jobsResult, candidates, staff] = await Promise.all([
    supabase
      .from('production_jobs')
      .select(`*, orders!inner(${orderColumns})`)
      .in('orders.status', BOARD_ORDER_STATUSES)
      .order('planned_end', { ascending: true, nullsFirst: false })
      .limit(500),
    supabase
      .from('orders')
      .select(orderColumns)
      .in('status', ['confirmed', 'in_production'])
      .order('created_at', { ascending: true })
      .limit(200),
    staffList(),
  ]);
  if (jobsResult.error) console.error('[admin/production] board failed', jobsResult.error);
  const jobs = jobsResult.data ?? [];
  const haveJob = new Set(jobs.map((job) => job.order_id));
  const orphans = (candidates.data ?? []).filter((order) => !haveJob.has(order.id));

  const [pieces, people] = await Promise.all([
    piecesByOrder([...jobs.map((job) => job.order_id), ...orphans.map((order) => order.id)]),
    profileMap([...jobs.map((job) => job.orders.user_id), ...orphans.map((order) => order.user_id)]),
  ]);
  const staffName = new Map(staff.map((s) => [s.id, s.name]));

  return {
    today,
    staff,
    jobs: jobs.map((job) => {
      const customer = customerOf(job.orders, people);
      const late = Boolean(
        job.planned_end &&
        (job.status === 'ready' ? (job.actual_end ?? today) > job.planned_end : today > job.planned_end),
      );
      return {
        id: job.id,
        column: job.status,
        title: job.orders.order_number,
        orderId: job.order_id,
        orderNumber: job.orders.order_number,
        orderStatus: job.orders.status,
        channel: job.orders.channel,
        customer: customer.business ?? customer.name,
        pieces: pieces.get(job.order_id) ?? 0,
        plannedStart: job.planned_start,
        plannedEnd: job.planned_end,
        actualStart: job.actual_start,
        actualEnd: job.actual_end,
        progress: job.progress_percent,
        assigneeId: job.assignee_id,
        assigneeName: (job.assignee_id && staffName.get(job.assignee_id)) || null,
        notes: job.notes,
        expectedDispatch: job.orders.expected_dispatch_date,
        late,
      };
    }),
    withoutJob: orphans.map((order) => {
      const customer = customerOf(order, people);
      return {
        id: order.id,
        orderNumber: order.order_number,
        channel: order.channel,
        status: order.status,
        customer: customer.business ?? customer.name,
        pieces: pieces.get(order.id) ?? 0,
        createdAt: order.created_at,
      };
    }),
  };
}
