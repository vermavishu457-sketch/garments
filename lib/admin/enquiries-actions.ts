'use server';

import { z } from 'zod';
import { parseInput, staffAction } from '@/lib/actions';
import { ENQUIRY_STATUSES, ENQUIRY_STATUS_LABELS } from '@/lib/admin/enquiries';
import { audit } from '@/lib/audit';
import { notify } from '@/lib/notifications';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, truncate, type ActionResult } from '@/lib/utils';

/** Mutations for the enquiries inbox. Every action: permission check → Zod → service role → audit. */

const replySchema = z.object({
  enquiry_id: z.string().uuid(),
  subject: z.string().trim().min(3, 'Add a subject').max(150),
  body: z.string().trim().min(10, 'Write a reply').max(5000),
});

/**
 * Reply by e-mail: store the reply on the thread, then let the notification
 * dispatcher send it (`enquiry.reply`). The enquiry moves to "replied".
 */
export async function replyToEnquiry(formData: FormData): Promise<ActionResult<{ replyId: string }>> {
  return staffAction('enquiries', async (user) => {
    const input = parseInput(replySchema, formData);
    if (!input.ok) return input.error;
    const supabase = createAdminClient();
    const { data: enquiry } = await supabase
      .from('enquiries')
      .select('id, email, status, name')
      .eq('id', input.data.enquiry_id)
      .maybeSingle();
    if (!enquiry) return fail('This enquiry no longer exists.');
    if (!enquiry.email) {
      return fail('This enquiry has no e-mail address. Reply on WhatsApp or by phone instead.');
    }

    const { data: reply, error } = await supabase
      .from('enquiry_replies')
      .insert({
        enquiry_id: enquiry.id,
        author_id: user.id,
        channel: 'email',
        subject: input.data.subject,
        body: input.data.body,
      })
      .select('id')
      .single();
    if (error) throw new Error(error.message);

    // never throws; the dispatcher stamps `sent_at` once the mail has gone out
    await notify({ type: 'enquiry.reply', enquiryId: enquiry.id, replyId: reply.id });
    const { data: sent } = await supabase
      .from('enquiry_replies')
      .select('sent_at')
      .eq('id', reply.id)
      .maybeSingle();
    const delivered = Boolean(sent?.sent_at);

    // only a reply that actually left moves the enquiry out of "new"
    if (delivered && enquiry.status === 'new') {
      await supabase.from('enquiries').update({ status: 'replied' }).eq('id', enquiry.id);
    }
    await audit(user, 'enquiry.reply', {
      entityType: 'enquiry',
      entityId: enquiry.id,
      summary: `${delivered ? 'Replied to' : 'Reply saved but not sent to'} ${enquiry.name}: ${truncate(input.data.subject, 80)}`,
      diff: { reply_id: reply.id, to: enquiry.email, delivered },
    });
    return ok(
      { replyId: reply.id },
      delivered
        ? `Reply sent to ${enquiry.email}`
        : 'Reply saved, but the e-mail has NOT been sent. Check Settings → Message log, then contact the customer another way.',
    );
  });
}

const statusSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(['new', 'replied', 'closed', 'spam']),
});

export async function setEnquiryStatus(id: string, status: string): Promise<ActionResult> {
  return staffAction('enquiries', async (user) => {
    const input = parseInput(statusSchema, { id, status });
    if (!input.ok) return input.error;
    if (!ENQUIRY_STATUSES.includes(input.data.status)) return fail('Unknown status.');
    const supabase = createAdminClient();
    const { data: before } = await supabase
      .from('enquiries')
      .select('status, name')
      .eq('id', input.data.id)
      .maybeSingle();
    if (!before) return fail('This enquiry no longer exists.');
    if (before.status === input.data.status) return ok(undefined);
    const { error } = await supabase
      .from('enquiries')
      .update({ status: input.data.status })
      .eq('id', input.data.id);
    if (error) throw new Error(error.message);
    await audit(user, 'enquiry.status', {
      entityType: 'enquiry',
      entityId: input.data.id,
      summary: `Enquiry from ${before.name}: ${ENQUIRY_STATUS_LABELS[before.status]} → ${ENQUIRY_STATUS_LABELS[input.data.status]}`,
      diff: { status: { from: before.status, to: input.data.status } },
    });
    return ok(undefined, `Marked as ${ENQUIRY_STATUS_LABELS[input.data.status].toLowerCase()}`);
  });
}

const assignSchema = z.object({ id: z.string().uuid(), assignee: z.string().uuid().nullable() });

export async function assignEnquiry(id: string, assignee: string | null): Promise<ActionResult> {
  return staffAction('enquiries', async (user) => {
    const input = parseInput(assignSchema, { id, assignee: assignee || null });
    if (!input.ok) return input.error;
    const supabase = createAdminClient();
    let assigneeName = 'nobody';
    if (input.data.assignee) {
      // only team members who can open the inbox may be assigned
      const { data: staff } = await supabase
        .from('profiles')
        .select('full_name, email, role, staff_permissions')
        .eq('id', input.data.assignee)
        .maybeSingle();
      const allowed =
        staff &&
        (staff.role === 'admin' || (staff.role === 'staff' && staff.staff_permissions.includes('enquiries')));
      if (!allowed) return fail('That person cannot be assigned enquiries.');
      assigneeName = staff.full_name || staff.email || 'staff';
    }
    const { data: before } = await supabase
      .from('enquiries')
      .select('assigned_to')
      .eq('id', input.data.id)
      .maybeSingle();
    if (!before) return fail('This enquiry no longer exists.');
    const { error } = await supabase
      .from('enquiries')
      .update({ assigned_to: input.data.assignee })
      .eq('id', input.data.id);
    if (error) throw new Error(error.message);
    await audit(user, 'enquiry.assign', {
      entityType: 'enquiry',
      entityId: input.data.id,
      summary: `Assigned to ${assigneeName}`,
      diff: { assigned_to: { from: before.assigned_to, to: input.data.assignee } },
    });
    return ok(undefined, input.data.assignee ? `Assigned to ${assigneeName}` : 'Unassigned');
  });
}

const noteSchema = z.object({
  enquiry_id: z.string().uuid(),
  body: z.string().trim().min(2, 'Write a note').max(2000),
});

export async function addEnquiryNote(formData: FormData): Promise<ActionResult> {
  return staffAction('enquiries', async (user) => {
    const input = parseInput(noteSchema, formData);
    if (!input.ok) return input.error;
    const supabase = createAdminClient();
    const { data: enquiry } = await supabase
      .from('enquiries')
      .select('id')
      .eq('id', input.data.enquiry_id)
      .maybeSingle();
    if (!enquiry) return fail('This enquiry no longer exists.');
    const { error } = await supabase.from('internal_notes').insert({
      entity_type: 'enquiry',
      entity_id: enquiry.id,
      author_id: user.id,
      body: input.data.body,
    });
    if (error) throw new Error(error.message);
    await audit(user, 'enquiry.note', {
      entityType: 'enquiry',
      entityId: enquiry.id,
      summary: truncate(input.data.body, 120),
    });
    return ok(undefined, 'Note added');
  });
}
