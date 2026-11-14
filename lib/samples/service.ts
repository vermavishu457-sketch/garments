import 'server-only';

import { notify } from '@/lib/notifications';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, type ActionResult } from '@/lib/utils';
import type { Enums, Tables } from '@/types/database';

/**
 * Staff-side sample operations for the admin quote / sample screens. Callers
 * authorise first (`staffAction('quotes', …)`); these functions only do the work.
 */

/**
 * Verify (or reject) the UTR a buyer submitted for a sample charge. The generic
 * `verifyManualPayment` in lib/payments only handles order payments; a sample
 * payment has `sample_id` instead and moves the sample to `paid`.
 */
export async function verifySamplePayment(input: {
  paymentId: string;
  staffId: string;
  approve: boolean;
  reason?: string | null;
}): Promise<ActionResult<Tables<'payments'>>> {
  const supabase = createAdminClient();
  const { data: payment } = await supabase
    .from('payments')
    .select('*')
    .eq('id', input.paymentId)
    .maybeSingle();
  if (!payment || !payment.sample_id) return fail('Sample payment not found.');
  if (payment.status !== 'pending') return fail('This payment has already been processed.');

  const now = new Date().toISOString();
  const { data: updated, error } = await supabase
    .from('payments')
    .update({
      status: input.approve ? 'captured' : 'rejected',
      verified_by: input.staffId,
      verified_at: now,
      paid_at: input.approve ? now : null,
      notes: input.reason ?? payment.notes,
    })
    .eq('id', payment.id)
    .eq('status', 'pending')
    .select('*')
    .maybeSingle();
  if (error || !updated) return fail('Could not update the payment.');

  if (input.approve) {
    await supabase
      .from('samples')
      .update({ status: 'paid' })
      .eq('id', payment.sample_id)
      .eq('status', 'requested');
  }
  await notify({ type: 'sample.status', sampleId: payment.sample_id });
  return ok(updated, input.approve ? 'Sample payment verified' : 'Sample payment rejected');
}

/** Change a sample's status / charges / courier details (e.g. dispatch with courier + AWB). Notifies the buyer. */
export async function updateSample(
  sampleId: string,
  patch: {
    status?: Enums<'sample_status'>;
    courier?: string | null;
    awb?: string | null;
    sample_charge?: number;
    shipping_charge?: number;
    refundable_against_order?: boolean;
  },
): Promise<ActionResult<Tables<'samples'>>> {
  if (patch.sample_charge !== undefined && patch.sample_charge < 0)
    return fail('The sample charge cannot be negative.');
  if (patch.shipping_charge !== undefined && patch.shipping_charge < 0)
    return fail('The courier charge cannot be negative.');
  const { data, error } = await createAdminClient()
    .from('samples')
    .update(patch)
    .eq('id', sampleId)
    .select('*')
    .maybeSingle();
  if (error || !data) return fail('Could not update the sample.');
  if (patch.status) await notify({ type: 'sample.status', sampleId });
  return ok(data, 'Sample updated');
}
