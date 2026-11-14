'use server';

import { z } from 'zod';
import { parseInput, staffAction } from '@/lib/actions';
import { audit } from '@/lib/audit';
import { notify } from '@/lib/notifications';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, formatINR, ok, truncate, type ActionResult } from '@/lib/utils';

/**
 * Customer & B2B account mutations. Role, approval and credit columns are
 * protected by the `protect_profile_columns` trigger, so they can only be
 * changed here: on the server, with the service role, after the permission check.
 */

const creditFields = {
  credit_limit: z.coerce
    .number({ invalid_type_error: 'Enter an amount' })
    .min(0, 'Cannot be negative')
    .max(100_000_000, 'Too large')
    .default(0),
  credit_terms_days: z.coerce
    .number()
    .refine((v) => [0, 15, 30, 45, 60].includes(v), 'Choose one of the listed terms')
    .default(0),
};

const approveSchema = z.object({ id: z.string().uuid(), ...creditFields });

export async function approveB2b(formData: FormData): Promise<ActionResult> {
  return staffAction('customers', async (user) => {
    const input = parseInput(approveSchema, formData);
    if (!input.ok) return input.error;
    const supabase = createAdminClient();
    const { data: profile } = await supabase
      .from('profiles')
      .select('id, role, b2b_status, business_name, full_name, credit_limit, credit_terms_days')
      .eq('id', input.data.id)
      .maybeSingle();
    if (!profile) return fail('This account no longer exists.');
    if (profile.b2b_status === 'approved') return fail('This account is already approved.');
    if (profile.b2b_status === 'none') return fail('This customer has not applied for a business account.');

    const { error } = await supabase
      .from('profiles')
      .update({
        // never touch a staff / admin role: they keep their admin access
        role: profile.role === 'customer' ? 'b2b' : profile.role,
        b2b_status: 'approved',
        b2b_reviewed_at: new Date().toISOString(),
        b2b_reviewed_by: user.id,
        credit_limit: input.data.credit_limit,
        credit_terms_days: input.data.credit_terms_days,
      })
      .eq('id', profile.id);
    if (error) throw new Error(error.message);

    await notify({ type: 'b2b.approved', userId: profile.id });
    const name = profile.business_name || profile.full_name || 'account';
    await audit(user, 'b2b.approve', {
      entityType: 'profile',
      entityId: profile.id,
      summary: `Approved B2B account: ${name}`,
      diff: {
        b2b_status: { from: profile.b2b_status, to: 'approved' },
        credit_limit: input.data.credit_limit,
        credit_terms_days: input.data.credit_terms_days,
      },
    });
    return ok(undefined, `${name} approved`);
  });
}

const rejectSchema = z.object({
  id: z.string().uuid(),
  reason: z.string().trim().min(5, 'Give the applicant a reason').max(500),
});

/** Reject a pending application, or revoke an approved account (role goes back to customer, credit to zero). */
export async function rejectB2b(formData: FormData): Promise<ActionResult> {
  return staffAction('customers', async (user) => {
    const input = parseInput(rejectSchema, formData);
    if (!input.ok) return input.error;
    const supabase = createAdminClient();
    const { data: profile } = await supabase
      .from('profiles')
      .select('id, role, b2b_status, business_name, full_name')
      .eq('id', input.data.id)
      .maybeSingle();
    if (!profile) return fail('This account no longer exists.');
    if (profile.b2b_status !== 'pending' && profile.b2b_status !== 'approved') {
      return fail('There is no application to reject on this account.');
    }
    const revoked = profile.b2b_status === 'approved';

    const { error } = await supabase
      .from('profiles')
      .update({
        role: profile.role === 'b2b' ? 'customer' : profile.role,
        b2b_status: 'rejected',
        b2b_reviewed_at: new Date().toISOString(),
        b2b_reviewed_by: user.id,
        credit_limit: 0,
        credit_terms_days: 0,
      })
      .eq('id', profile.id);
    if (error) throw new Error(error.message);

    // the reason has no column of its own: keep it with the customer's staff notes
    await supabase.from('internal_notes').insert({
      entity_type: 'customer',
      entity_id: profile.id,
      author_id: user.id,
      body: `B2B ${revoked ? 'access revoked' : 'application rejected'}: ${input.data.reason}`,
    });
    await notify({ type: 'b2b.rejected', userId: profile.id, reason: input.data.reason });
    const name = profile.business_name || profile.full_name || 'account';
    await audit(user, revoked ? 'b2b.revoke' : 'b2b.reject', {
      entityType: 'profile',
      entityId: profile.id,
      summary: `${revoked ? 'Revoked' : 'Rejected'} B2B account: ${name}`,
      diff: { b2b_status: { from: profile.b2b_status, to: 'rejected' }, reason: input.data.reason },
    });
    return ok(undefined, revoked ? `${name}: B2B access revoked` : `${name} rejected`);
  });
}

const creditSchema = z.object({ id: z.string().uuid(), ...creditFields });

export async function updateCredit(formData: FormData): Promise<ActionResult> {
  return staffAction('customers', async (user) => {
    const input = parseInput(creditSchema, formData);
    if (!input.ok) return input.error;
    const supabase = createAdminClient();
    const { data: profile } = await supabase
      .from('profiles')
      .select('id, b2b_status, credit_limit, credit_terms_days, business_name, full_name')
      .eq('id', input.data.id)
      .maybeSingle();
    if (!profile) return fail('This account no longer exists.');
    if (profile.b2b_status !== 'approved') {
      return fail('Credit can only be given to an approved B2B account.');
    }
    const { error } = await supabase
      .from('profiles')
      .update({ credit_limit: input.data.credit_limit, credit_terms_days: input.data.credit_terms_days })
      .eq('id', profile.id);
    if (error) throw new Error(error.message);
    await audit(user, 'customer.credit', {
      entityType: 'profile',
      entityId: profile.id,
      summary: `Credit for ${profile.business_name || profile.full_name || 'account'}: ${formatINR(input.data.credit_limit)}, net ${input.data.credit_terms_days} days`,
      diff: {
        credit_limit: { from: Number(profile.credit_limit), to: input.data.credit_limit },
        credit_terms_days: { from: profile.credit_terms_days, to: input.data.credit_terms_days },
      },
    });
    return ok(undefined, 'Credit terms saved');
  });
}

const noteSchema = z.object({
  customer_id: z.string().uuid(),
  body: z.string().trim().min(2, 'Write a note').max(2000),
});

export async function addCustomerNote(formData: FormData): Promise<ActionResult> {
  return staffAction('customers', async (user) => {
    const input = parseInput(noteSchema, formData);
    if (!input.ok) return input.error;
    const supabase = createAdminClient();
    const { data: profile } = await supabase
      .from('profiles')
      .select('id')
      .eq('id', input.data.customer_id)
      .maybeSingle();
    if (!profile) return fail('This account no longer exists.');
    const { error } = await supabase.from('internal_notes').insert({
      entity_type: 'customer',
      entity_id: profile.id,
      author_id: user.id,
      body: input.data.body,
    });
    if (error) throw new Error(error.message);
    await audit(user, 'customer.note', {
      entityType: 'profile',
      entityId: profile.id,
      summary: truncate(input.data.body, 120),
    });
    return ok(undefined, 'Note added');
  });
}
