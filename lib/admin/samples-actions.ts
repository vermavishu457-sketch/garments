'use server';

import { z } from 'zod';
import { parseInput, staffAction } from '@/lib/actions';
import { audit } from '@/lib/audit';
import { notify } from '@/lib/notifications';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, formatINR, ok, round2, type ActionResult } from '@/lib/utils';

/** Admin sample workflow: requested → (charges set) → paid → dispatched → approved / rejected. */
const id = z.string().uuid();
const money = z.coerce.number().min(0, 'Cannot be negative').max(1_000_000);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null));

async function loadSample(sampleId: string) {
  const { data } = await createAdminClient().from('samples').select('*').eq('id', sampleId).maybeSingle();
  return data;
}

const chargesSchema = z.object({
  sample_id: id,
  sample_charge: money,
  shipping_charge: money,
  refundable_against_order: z.boolean().optional().default(false),
});

export async function setSampleChargesAction(formData: FormData): Promise<ActionResult> {
  return staffAction('quotes', async (user) => {
    const input = parseInput(chargesSchema, formData);
    if (!input.ok) return input.error;
    const { sample_id, ...charges } = input.data;
    const sample = await loadSample(sample_id);
    if (!sample) return fail('Sample not found.');
    if (sample.status !== 'requested') return fail('Charges can only be changed before the sample is paid.');
    const patch = {
      sample_charge: round2(charges.sample_charge),
      shipping_charge: round2(charges.shipping_charge),
      refundable_against_order: charges.refundable_against_order,
    };
    const { error } = await createAdminClient().from('samples').update(patch).eq('id', sample_id);
    if (error) return fail('Could not save the charges.');
    await audit(user, 'sample.charges', {
      entityType: 'sample',
      entityId: sample_id,
      summary: `${sample.sample_number}: charge ${formatINR(patch.sample_charge)} + shipping ${formatINR(patch.shipping_charge)}`,
      diff: {
        from: {
          sample_charge: sample.sample_charge,
          shipping_charge: sample.shipping_charge,
          refundable_against_order: sample.refundable_against_order,
        },
        to: patch,
      },
    });
    // tells the buyer what to pay
    await notify({ type: 'sample.status', sampleId: sample_id });
    return ok(undefined, 'Sample charges saved. The buyer has been told the amount.');
  });
}

const paidSchema = z.object({
  sample_id: id,
  // verify a proof the buyer submitted, or record money received directly
  payment_id: id
    .or(z.literal(''))
    .optional()
    .transform((v) => (v ? v : null)),
  amount: z.coerce.number().positive('Enter the amount').max(1_000_000).optional(),
  method: z.enum(['upi', 'bank_transfer', 'cash', 'cheque']).optional(),
  reference: optionalText(40),
});

export async function markSamplePaidAction(formData: FormData): Promise<ActionResult> {
  return staffAction('quotes', async (user) => {
    const input = parseInput(paidSchema, formData);
    if (!input.ok) return input.error;
    const data = input.data;
    const supabase = createAdminClient();
    const sample = await loadSample(data.sample_id);
    if (!sample) return fail('Sample not found.');
    if (sample.status !== 'requested') return fail('This sample is already marked paid.');
    const due = round2(Number(sample.sample_charge) + Number(sample.shipping_charge));
    const now = new Date().toISOString();
    let received = 0;

    if (data.payment_id) {
      const { data: payment } = await supabase
        .from('payments')
        .select('*')
        .eq('id', data.payment_id)
        .eq('sample_id', sample.id)
        .maybeSingle();
      if (!payment || payment.status !== 'pending') return fail('This payment has already been processed.');
      if (Number(payment.amount) + 0.5 < due)
        return fail(
          `The payment (${formatINR(Number(payment.amount))}) is less than the sample charge (${formatINR(due)}).`,
        );
      const { data: updated } = await supabase
        .from('payments')
        .update({ status: 'captured', verified_by: user.id, verified_at: now, paid_at: now })
        .eq('id', payment.id)
        .eq('status', 'pending')
        .select('id')
        .maybeSingle();
      if (!updated) return fail('This payment has already been processed.');
      received = Number(payment.amount);
    } else if (due > 0) {
      if (!data.amount || !data.method) return fail('Enter the amount and how it was received.');
      if (data.amount + 0.5 < due)
        return fail(`The amount is less than the sample charge (${formatINR(due)}).`, {
          amount: ['Less than the charge'],
        });
      if (data.method !== 'cash' && !data.reference)
        return fail('Enter the UTR / cheque number.', { reference: ['Required for this method'] });
      const { error } = await supabase.from('payments').insert({
        sample_id: sample.id,
        method: data.method,
        kind: 'sample',
        amount: round2(data.amount),
        status: 'captured',
        utr_number: data.reference?.toUpperCase() ?? null,
        verified_by: user.id,
        verified_at: now,
        paid_at: now,
      });
      if (error) {
        if (error.code === '23505') return fail('A payment with this reference number already exists.');
        return fail('Could not record the payment.');
      }
      received = round2(data.amount);
    }

    const { data: moved } = await supabase
      .from('samples')
      .update({ status: 'paid' })
      .eq('id', sample.id)
      .eq('status', 'requested')
      .select('id')
      .maybeSingle();
    if (!moved) return fail('The sample was updated by someone else. Please refresh.');
    await audit(user, 'sample.paid', {
      entityType: 'sample',
      entityId: sample.id,
      summary: `${sample.sample_number}: ${due > 0 ? `${formatINR(received)} received` : 'free sample approved for dispatch'}`,
      diff: { payment_id: data.payment_id, method: data.method ?? null, reference: data.reference },
    });
    await notify({ type: 'sample.status', sampleId: sample.id });
    return ok(undefined, 'Sample marked paid.');
  });
}

const rejectPaymentSchema = z.object({
  payment_id: id,
  reason: z.string().trim().min(3, 'Enter the reason').max(300),
});

/** A sample payment proof that does not match the bank statement. */
export async function rejectSamplePaymentAction(formData: FormData): Promise<ActionResult> {
  return staffAction('quotes', async (user) => {
    const input = parseInput(rejectPaymentSchema, formData);
    if (!input.ok) return input.error;
    const supabase = createAdminClient();
    const { data: payment } = await supabase
      .from('payments')
      .update({
        status: 'rejected',
        verified_by: user.id,
        verified_at: new Date().toISOString(),
        notes: input.data.reason,
      })
      .eq('id', input.data.payment_id)
      .eq('status', 'pending')
      .not('sample_id', 'is', null)
      .select('id, sample_id, amount, utr_number')
      .maybeSingle();
    if (!payment) return fail('This payment has already been processed.');
    await audit(user, 'sample.payment_reject', {
      entityType: 'sample',
      entityId: payment.sample_id,
      summary: `Sample payment ${formatINR(Number(payment.amount))} (UTR ${payment.utr_number ?? '—'}) rejected: ${input.data.reason}`,
    });
    return ok(undefined, 'Payment rejected. Let the buyer know so they can pay again.');
  });
}

const dispatchSchema = z.object({
  sample_id: id,
  courier: z.string().trim().min(2, 'Enter the courier').max(60),
  awb: z.string().trim().min(3, 'Enter the AWB / tracking number').max(40),
});

export async function dispatchSampleAction(formData: FormData): Promise<ActionResult> {
  return staffAction('quotes', async (user) => {
    const input = parseInput(dispatchSchema, formData);
    if (!input.ok) return input.error;
    const { sample_id, courier, awb } = input.data;
    const sample = await loadSample(sample_id);
    if (!sample) return fail('Sample not found.');
    if (sample.status !== 'paid') return fail('Mark the sample paid before dispatching it.');
    const { error } = await createAdminClient()
      .from('samples')
      .update({ status: 'dispatched', courier, awb })
      .eq('id', sample_id)
      .eq('status', 'paid');
    if (error) return fail('Could not save the dispatch details.');
    await audit(user, 'sample.dispatch', {
      entityType: 'sample',
      entityId: sample_id,
      summary: `${sample.sample_number} dispatched by ${courier}, AWB ${awb}`,
    });
    await notify({ type: 'sample.status', sampleId: sample_id });
    return ok(undefined, 'Sample dispatched. The buyer has the tracking number.');
  });
}

const outcomeSchema = z.object({
  sample_id: id,
  outcome: z.enum(['approved', 'rejected']),
  feedback: optionalText(2000),
});

export async function sampleOutcomeAction(formData: FormData): Promise<ActionResult> {
  return staffAction('quotes', async (user) => {
    const input = parseInput(outcomeSchema, formData);
    if (!input.ok) return input.error;
    const { sample_id, outcome, feedback } = input.data;
    const sample = await loadSample(sample_id);
    if (!sample) return fail('Sample not found.');
    // "approved" is the buyer's verdict on a sample they received; "rejected" also closes a request we cannot fulfil
    if (outcome === 'approved' && sample.status !== 'dispatched')
      return fail('A sample can be approved after it has been dispatched.');
    if (sample.status === 'approved' || sample.status === 'rejected')
      return fail('This sample is already closed.');
    if (outcome === 'rejected' && !feedback)
      return fail('Say why.', { feedback: ['Required when rejecting'] });
    const { error } = await createAdminClient()
      .from('samples')
      .update({ status: outcome, feedback: feedback ?? sample.feedback })
      .eq('id', sample_id)
      .eq('status', sample.status);
    if (error) return fail('Could not update the sample.');
    await audit(user, `sample.${outcome}`, {
      entityType: 'sample',
      entityId: sample_id,
      summary: `${sample.sample_number} ${outcome}${feedback ? `: ${feedback.slice(0, 120)}` : ''}`,
      diff: { from: sample.status, to: outcome },
    });
    await notify({ type: 'sample.status', sampleId: sample_id });
    return ok(undefined, outcome === 'approved' ? 'Sample approved.' : 'Sample closed as rejected.');
  });
}
