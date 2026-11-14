'use server';

import { z } from 'zod';
import { parseInput, staffAction } from '@/lib/actions';
import { audit } from '@/lib/audit';
import { CACHE_TAGS, invalidate } from '@/lib/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, type ActionResult } from '@/lib/utils';
import { idList, optionalId, optionalText, optionalUrl, persistOrder } from './shared';

/*
 * Testimonials and client logos are REAL ONLY. The public queries (and RLS) show a
 * row only when it is approved / active AND `permission_confirmed` is true, and the
 * actions below refuse to approve anything without that confirmation.
 */

const testimonialSchema = z
  .object({
    id: optionalId,
    name: z.string().trim().min(2, 'Enter the person’s name').max(80),
    designation: optionalText(80),
    company: optionalText(120),
    city: optionalText(80),
    quote_en: z.string().trim().min(10, 'Enter what they said').max(1200),
    quote_hi: optionalText(1200),
    rating: z.preprocess(
      (value) => (value === '' || value === undefined || value === null ? null : value),
      z.coerce.number().int().min(1).max(5).nullable(),
    ),
    avatar: optionalText(600),
    permission_confirmed: z.boolean().default(false),
    status: z.enum(['pending', 'approved', 'hidden']),
  })
  .superRefine((value, ctx) => {
    if (value.status === 'approved' && !value.permission_confirmed) {
      ctx.addIssue({
        code: 'custom',
        path: ['permission_confirmed'],
        message: 'Confirm that this person gave permission before approving',
      });
    }
  });

export async function saveTestimonial(formData: FormData): Promise<ActionResult<{ id: string }>> {
  return staffAction('marketing', async (user) => {
    const input = parseInput(testimonialSchema, formData);
    if (!input.ok) return input.error;
    const { id, ...row } = input.data;
    const supabase = createAdminClient();
    const { data, error } = id
      ? await supabase.from('testimonials').update(row).eq('id', id).select('id').maybeSingle()
      : await supabase.from('testimonials').insert(row).select('id').maybeSingle();
    if (error || !data) return fail('Could not save the testimonial.');
    await audit(user, id ? 'testimonial.update' : 'testimonial.create', {
      entityType: 'testimonial',
      entityId: data.id,
      summary: `${row.name}${row.company ? `, ${row.company}` : ''} → ${row.status}${
        row.permission_confirmed ? ' (permission confirmed)' : ''
      }`,
    });
    invalidate(CACHE_TAGS.testimonials);
    return ok(
      { id: data.id },
      row.status === 'approved' ? 'Testimonial approved and live' : 'Testimonial saved',
    );
  });
}

export async function deleteTestimonial(id: string): Promise<ActionResult> {
  return staffAction('marketing', async (user) => {
    if (!z.string().uuid().safeParse(id).success) return fail('Invalid testimonial.');
    const supabase = createAdminClient();
    const { data: row } = await supabase.from('testimonials').select('name').eq('id', id).maybeSingle();
    const { error } = await supabase.from('testimonials').delete().eq('id', id);
    if (error) return fail('Could not delete the testimonial.');
    await audit(user, 'testimonial.delete', {
      entityType: 'testimonial',
      entityId: id,
      summary: `Deleted testimonial from ${row?.name ?? id}`,
    });
    invalidate(CACHE_TAGS.testimonials);
    return ok(undefined, 'Testimonial deleted');
  });
}

export async function reorderTestimonials(ids: string[]): Promise<ActionResult> {
  return staffAction('marketing', async (user) => {
    const parsed = idList.safeParse(ids);
    if (!parsed.success) return fail('Invalid order.');
    const supabase = createAdminClient();
    const saved = await persistOrder(parsed.data, (id, index) =>
      supabase.from('testimonials').update({ sort_order: index }).eq('id', id),
    );
    if (!saved) return fail('Could not save the new order.');
    await audit(user, 'testimonial.reorder', {
      entityType: 'testimonial',
      summary: 'Reordered testimonials',
    });
    invalidate(CACHE_TAGS.testimonials);
    return ok(undefined, 'Order saved');
  });
}

const logoSchema = z
  .object({
    id: optionalId,
    name: z.string().trim().min(2, 'Enter the client’s name').max(120),
    logo: z.string().trim().min(1, 'Choose the logo image').max(600),
    url: optionalUrl,
    permission_confirmed: z.boolean().default(false),
    is_active: z.boolean().default(false),
  })
  .superRefine((value, ctx) => {
    if (value.is_active && !value.permission_confirmed) {
      ctx.addIssue({
        code: 'custom',
        path: ['permission_confirmed'],
        message: 'Confirm that this client allows you to show their logo before making it live',
      });
    }
  });

export async function saveClientLogo(formData: FormData): Promise<ActionResult<{ id: string }>> {
  return staffAction('marketing', async (user) => {
    const input = parseInput(logoSchema, formData);
    if (!input.ok) return input.error;
    const { id, ...row } = input.data;
    const supabase = createAdminClient();
    let sortOrder: number | undefined;
    if (!id) {
      const { data: last } = await supabase
        .from('client_logos')
        .select('sort_order')
        .order('sort_order', { ascending: false })
        .limit(1)
        .maybeSingle();
      sortOrder = (last?.sort_order ?? -1) + 1;
    }
    const { data, error } = id
      ? await supabase.from('client_logos').update(row).eq('id', id).select('id').maybeSingle()
      : await supabase
          .from('client_logos')
          .insert({ ...row, sort_order: sortOrder })
          .select('id')
          .maybeSingle();
    if (error || !data) return fail('Could not save the logo.');
    await audit(user, id ? 'client_logo.update' : 'client_logo.create', {
      entityType: 'client_logo',
      entityId: data.id,
      summary: `${row.name} → ${row.is_active ? 'live' : 'hidden'}${
        row.permission_confirmed ? ' (permission confirmed)' : ''
      }`,
    });
    invalidate(CACHE_TAGS.testimonials);
    return ok({ id: data.id }, 'Client logo saved');
  });
}

export async function deleteClientLogo(id: string): Promise<ActionResult> {
  return staffAction('marketing', async (user) => {
    if (!z.string().uuid().safeParse(id).success) return fail('Invalid logo.');
    const supabase = createAdminClient();
    const { data: row } = await supabase.from('client_logos').select('name').eq('id', id).maybeSingle();
    const { error } = await supabase.from('client_logos').delete().eq('id', id);
    if (error) return fail('Could not delete the logo.');
    await audit(user, 'client_logo.delete', {
      entityType: 'client_logo',
      entityId: id,
      summary: `Deleted client logo: ${row?.name ?? id}`,
    });
    invalidate(CACHE_TAGS.testimonials);
    return ok(undefined, 'Logo deleted');
  });
}

export async function reorderClientLogos(ids: string[]): Promise<ActionResult> {
  return staffAction('marketing', async (user) => {
    const parsed = idList.safeParse(ids);
    if (!parsed.success) return fail('Invalid order.');
    const supabase = createAdminClient();
    const saved = await persistOrder(parsed.data, (id, index) =>
      supabase.from('client_logos').update({ sort_order: index }).eq('id', id),
    );
    if (!saved) return fail('Could not save the new order.');
    await audit(user, 'client_logo.reorder', {
      entityType: 'client_logo',
      summary: 'Reordered client logos',
    });
    invalidate(CACHE_TAGS.testimonials);
    return ok(undefined, 'Order saved');
  });
}
