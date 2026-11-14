'use server';

import { z } from 'zod';
import { parseInput, staffAction } from '@/lib/actions';
import {
  RETURN_NEXT,
  RETURN_STATUSES,
  RETURN_STATUS_LABELS,
  RETURN_TYPE_LABELS,
  type ReturnStatus,
} from '@/lib/admin/returns';
import { audit } from '@/lib/audit';
import { notify } from '@/lib/notifications';
import { addOrderEvent, transitionOrder } from '@/lib/orders/service';
import { canTransition } from '@/lib/orders/state-machine';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, type ActionResult } from '@/lib/utils';

const schema = z.object({
  return_id: z.string().uuid(),
  status: z.enum(RETURN_STATUSES as [ReturnStatus, ...ReturnStatus[]]),
  resolution_notes: z
    .string()
    .trim()
    .max(2000)
    .optional()
    .transform((v) => (v ? v : null)),
});

/** Approve / reject / mark received / refunded / exchanged / close a return, exchange or defect claim. */
export async function updateReturnAction(formData: FormData): Promise<ActionResult> {
  return staffAction('orders', async (user) => {
    const input = parseInput(schema, formData);
    if (!input.ok) return input.error;
    const { return_id, status, resolution_notes } = input.data;
    const supabase = createAdminClient();
    const { data: request } = await supabase
      .from('return_requests')
      .select('*')
      .eq('id', return_id)
      .maybeSingle();
    if (!request) return fail('Return request not found.');
    if (!RETURN_NEXT[request.status].includes(status))
      return fail(
        `A request that is "${RETURN_STATUS_LABELS[request.status]}" cannot be marked "${RETURN_STATUS_LABELS[status]}".`,
      );
    if (status === 'rejected' && !resolution_notes)
      return fail('Tell the customer why the request is rejected.', {
        resolution_notes: ['Required when rejecting'],
      });

    const { data: order } = await supabase
      .from('orders')
      .select('id, order_number, status')
      .eq('id', request.order_id)
      .maybeSingle();
    if (!order) return fail('The order of this request no longer exists.');

    if (status === 'refunded') {
      // "Refunded" must be true: the money goes back through the order's refund action first.
      const { count } = await supabase
        .from('refunds')
        .select('id', { count: 'exact', head: true })
        .eq('order_id', order.id)
        .neq('status', 'failed')
        .gte('created_at', request.created_at);
      if (!count)
        return fail(
          `Issue the refund on order ${order.order_number} first, then mark this request refunded.`,
        );
    }

    const { data: updated, error } = await supabase
      .from('return_requests')
      .update({
        status,
        resolution_notes: resolution_notes ?? request.resolution_notes,
        handled_by: user.id,
      })
      .eq('id', return_id)
      .eq('status', request.status)
      .select('id')
      .maybeSingle();
    if (error || !updated) return fail('This request was just updated by someone else. Please refresh.');

    // A full return that has physically come back flips the order to "Returned" (partial returns leave it delivered).
    let orderMoved = false;
    if (status === 'received' && request.type === 'return' && canTransition(order.status, 'returned')) {
      const { data: items } = await supabase.from('order_items').select('id, qty').eq('order_id', order.id);
      const ordered = (items ?? []).reduce((sum, item) => sum + item.qty, 0);
      const returned = (Array.isArray(request.items) ? request.items : []).reduce<number>((sum, entry) => {
        const qty = entry && typeof entry === 'object' && !Array.isArray(entry) ? Number(entry.qty) : 0;
        return sum + (Number.isFinite(qty) ? qty : 0);
      }, 0);
      if (returned >= ordered) {
        // silent: the customer is told through the `return.status` notification below
        orderMoved = (await transitionOrder(order.id, 'returned', { actorId: user.id, silent: true })).ok;
      }
    }

    await addOrderEvent(order.id, {
      type: 'return',
      actorId: user.id,
      note: `${RETURN_TYPE_LABELS[request.type]} request: ${RETURN_STATUS_LABELS[status].toLowerCase()}.${resolution_notes ? ` ${resolution_notes}` : ''}`,
    });
    await audit(user, 'return.status', {
      entityType: 'return',
      entityId: return_id,
      summary: `${order.order_number}: ${request.type} ${request.status} → ${status}`,
      diff: { from: request.status, to: status, resolution_notes, order_marked_returned: orderMoved },
    });
    await notify({ type: 'return.status', returnId: return_id });
    return ok(
      undefined,
      `Marked "${RETURN_STATUS_LABELS[status]}".${orderMoved ? ' The order is now "Returned".' : ''}${
        status === 'received' && request.type !== 'exchange' ? ' Issue the refund from the order page.' : ''
      }`,
    );
  });
}
