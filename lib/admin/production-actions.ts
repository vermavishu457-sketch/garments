'use server';

import { z } from 'zod';
import { parseInput, staffAction } from '@/lib/actions';
import { todayIST } from '@/lib/admin/orders';
import { audit } from '@/lib/audit';
import { notify } from '@/lib/notifications';
import { addOrderEvent, transitionOrder } from '@/lib/orders/service';
import {
  ORDER_STATUS_LABELS,
  PRODUCTION_LABELS,
  PRODUCTION_PROGRESS,
  PRODUCTION_STAGES,
  canTransition,
  orderStatusForProduction,
  type OrderStatus,
  type ProductionStatus,
} from '@/lib/orders/state-machine';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, type ActionResult } from '@/lib/utils';
import type { Json } from '@/types/database';

const id = z.string().uuid();
const stageSchema = z.enum(PRODUCTION_STAGES as [ProductionStatus, ...ProductionStatus[]]);

/** Forward path of an order through the factory; a card dragged several stages ahead walks it step by step. */
const FACTORY_PATH: OrderStatus[] = ['confirmed', 'in_production', 'qc', 'packed'];

/**
 * Bring the order status in line with the production stage, when the state
 * machine allows it. Returns a warning (not an error) when it cannot.
 */
async function syncOrderStatus(
  orderId: string,
  current: OrderStatus,
  stage: ProductionStatus,
  actorId: string,
): Promise<string | null> {
  if (stage === 'queued') return null; // queued work has not started: the order stays "Confirmed"
  const target = orderStatusForProduction(stage);
  if (current === target) return null;
  // The customer hears about the stage through the `order.production` notification, so these are silent.
  const options = { actorId, silent: true, customerVisible: true };

  const from = FACTORY_PATH.indexOf(current);
  const to = FACTORY_PATH.indexOf(target);
  if (from >= 0 && to > from) {
    for (const step of FACTORY_PATH.slice(from + 1, to + 1)) {
      const result = await transitionOrder(orderId, step, options);
      if (!result.ok) return result.error;
    }
    return null;
  }
  if (canTransition(current, target)) {
    const result = await transitionOrder(orderId, target, options);
    return result.ok ? null : result.error;
  }
  return `The order stays "${ORDER_STATUS_LABELS[current].en}" (it cannot move to "${ORDER_STATUS_LABELS[target].en}" from there).`;
}

/** Kanban move: update the job, sync the order status, tell the buyer. */
export async function moveJobAction(jobId: string, stage: string): Promise<ActionResult> {
  return staffAction('production', async (user) => {
    const parsed = z.object({ jobId: id, stage: stageSchema }).safeParse({ jobId, stage });
    if (!parsed.success) return fail('Unknown production stage.');
    const to = parsed.data.stage;
    const supabase = createAdminClient();
    const { data: job } = await supabase.from('production_jobs').select('*').eq('id', jobId).maybeSingle();
    if (!job) return fail('Production job not found.');
    if (job.status === to) return ok(undefined);
    const { data: order } = await supabase
      .from('orders')
      .select('id, order_number, status')
      .eq('id', job.order_id)
      .maybeSingle();
    if (!order) return fail('The order of this job no longer exists.');
    if (['cancelled', 'refunded', 'returned', 'delivered'].includes(order.status))
      return fail(`Order ${order.order_number} is ${ORDER_STATUS_LABELS[order.status].en.toLowerCase()}.`);

    const today = todayIST();
    const history = Array.isArray(job.stage_history) ? job.stage_history : [];
    const entry: Json = { status: to, at: new Date().toISOString(), by: user.id };
    const { data: updated, error } = await supabase
      .from('production_jobs')
      .update({
        status: to,
        progress_percent: PRODUCTION_PROGRESS[to],
        stage_history: [...history, entry],
        // work starts the first time a job leaves the queue; it ends when it is ready
        actual_start: to === 'queued' ? job.actual_start : (job.actual_start ?? today),
        actual_end: to === 'ready' ? today : null,
      })
      .eq('id', job.id)
      .eq('status', job.status) // someone else moved it meanwhile → refuse instead of overwriting
      .select('id')
      .maybeSingle();
    if (error || !updated)
      return fail('This job was just moved by someone else. The board has been refreshed.');

    const warning =
      order.status === 'on_hold'
        ? 'The order is on hold, so its status was not changed.'
        : await syncOrderStatus(order.id, order.status, to, user.id);
    await addOrderEvent(order.id, {
      type: 'production',
      actorId: user.id,
      note: `Production: ${PRODUCTION_LABELS[to].en}.`,
      customerVisible: to !== 'queued',
    });
    if (to !== 'queued') await notify({ type: 'order.production', orderId: order.id, stage: to });
    await audit(user, 'production.move', {
      entityType: 'production_job',
      entityId: job.id,
      summary: `${order.order_number}: ${job.status} → ${to}`,
      diff: { from: job.status, to, order_status_warning: warning },
    });
    return ok(
      undefined,
      `${order.order_number} → ${PRODUCTION_LABELS[to].en}.${warning ? ` ${warning}` : ''}`,
    );
  });
}

const optionalDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date')
  .or(z.literal(''))
  .optional()
  .transform((v) => (v ? v : null));

const jobSchema = z
  .object({
    job_id: id,
    planned_start: optionalDate,
    planned_end: optionalDate,
    progress_percent: z.coerce.number().int().min(0).max(100),
    assignee_id: id
      .or(z.literal(''))
      .optional()
      .transform((v) => (v ? v : null)),
    notes: z
      .string()
      .trim()
      .max(1000)
      .optional()
      .transform((v) => (v ? v : null)),
  })
  .refine((v) => !v.planned_start || !v.planned_end || v.planned_end >= v.planned_start, {
    message: 'The planned end must be on or after the planned start',
    path: ['planned_end'],
  });

/** Card detail drawer: plan dates, fine-tune progress, assign, customer-visible note. */
export async function updateJobAction(formData: FormData): Promise<ActionResult> {
  return staffAction('production', async (user) => {
    const input = parseInput(jobSchema, formData);
    if (!input.ok) return input.error;
    const { job_id, ...patch } = input.data;
    const supabase = createAdminClient();
    const { data: job } = await supabase.from('production_jobs').select('*').eq('id', job_id).maybeSingle();
    if (!job) return fail('Production job not found.');
    if (patch.assignee_id) {
      const { data: assignee } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', patch.assignee_id)
        .maybeSingle();
      if (!assignee || (assignee.role !== 'admin' && assignee.role !== 'staff'))
        return fail('Choose a staff member.', { assignee_id: ['Not a staff member'] });
    }
    const { error } = await supabase.from('production_jobs').update(patch).eq('id', job_id);
    if (error) return fail('Could not save the job.');
    await audit(user, 'production.update', {
      entityType: 'production_job',
      entityId: job_id,
      summary: 'Production job updated',
      diff: {
        from: {
          planned_start: job.planned_start,
          planned_end: job.planned_end,
          progress_percent: job.progress_percent,
          assignee_id: job.assignee_id,
          notes: job.notes,
        },
        to: patch,
      },
    });
    return ok(undefined, 'Production job saved.');
  });
}

/** Queue a confirmed order that has no production job yet (retail made-to-order, or a B2B order confirmed on credit). */
export async function createJobAction(orderId: string): Promise<ActionResult> {
  return staffAction('production', async (user) => {
    if (!id.safeParse(orderId).success) return fail('Order not found.');
    const supabase = createAdminClient();
    const { data: order } = await supabase
      .from('orders')
      .select('id, order_number, status')
      .eq('id', orderId)
      .maybeSingle();
    if (!order) return fail('Order not found.');
    if (order.status !== 'confirmed' && order.status !== 'in_production')
      return fail('Only confirmed orders can be queued for production.');
    const first: Json = { status: 'queued', at: new Date().toISOString(), by: user.id };
    const { data: job, error } = await supabase
      .from('production_jobs')
      .insert({ order_id: order.id, status: 'queued', stage_history: [first] })
      .select('id')
      .single();
    if (error) {
      if (error.code === '23505') return fail('This order already has a production job.');
      return fail('Could not create the production job.');
    }
    await audit(user, 'production.create', {
      entityType: 'production_job',
      entityId: job.id,
      summary: `${order.order_number} queued for production`,
    });
    return ok(undefined, `${order.order_number} added to the queue.`);
  });
}
