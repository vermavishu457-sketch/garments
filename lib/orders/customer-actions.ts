'use server';

import { fail, type ActionResult } from '@/lib/utils';

/**
 * Customer-initiated order actions (used by the account order page and the
 * public tracking page). Each one re-checks ownership on the server.
 */

/** Cancel an order before it is produced / dispatched (see customerCanCancel). */
export async function cancelOrderAction(_orderId: string, _reason: string): Promise<ActionResult> {
  return fail('Not available yet.');
}

/**
 * Request a return / exchange / defect claim.
 * FormData: order_id, type ('return'|'exchange'|'defect_claim'), reason, items (JSON [{order_item_id, qty}]), photos (File[])
 */
export async function requestReturnAction(_formData: FormData): Promise<ActionResult<{ id: string }>> {
  return fail('Not available yet.');
}

/**
 * Delivery feedback. FormData: order_id, rating (1-5), quality_rating?, delivery_rating?, comments?, allow_testimonial ('on')
 */
export async function submitOrderFeedbackAction(_formData: FormData): Promise<ActionResult> {
  return fail('Not available yet.');
}
