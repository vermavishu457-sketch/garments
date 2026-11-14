'use server';

import { z } from 'zod';
import { parseInput, staffAction } from '@/lib/actions';
import { audit } from '@/lib/audit';
import { CACHE_TAGS, invalidate } from '@/lib/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, truncate, type ActionResult } from '@/lib/utils';
import { FAQ_SCOPE_VALUES } from './faq-scopes';
import { idList, optionalId, optionalText, persistOrder } from './shared';

const faqSchema = z.object({
  id: optionalId,
  scope: z.enum(FAQ_SCOPE_VALUES),
  question_en: z.string().trim().min(5, 'Enter the question').max(300),
  question_hi: optionalText(300),
  answer_en: z.string().trim().min(5, 'Enter the answer').max(3000),
  answer_hi: optionalText(3000),
  is_active: z.boolean().default(false),
  sort_order: z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    z.coerce.number().int().min(0).max(9999).optional(),
  ),
});

/** Create / update a FAQ in one of the page-level groups (product & category FAQs are edited on those screens). */
export async function saveFaq(formData: FormData): Promise<ActionResult<{ id: string }>> {
  return staffAction('content', async (user) => {
    const input = parseInput(faqSchema, formData);
    if (!input.ok) return input.error;
    const { id, sort_order, ...faq } = input.data;
    const supabase = createAdminClient();

    let order = sort_order;
    if (order === undefined && !id) {
      // new questions go to the end of their group
      const { data: last } = await supabase
        .from('faqs')
        .select('sort_order')
        .eq('scope', faq.scope)
        .is('ref_id', null)
        .order('sort_order', { ascending: false })
        .limit(1)
        .maybeSingle();
      order = (last?.sort_order ?? -1) + 1;
    }
    const row = { ...faq, ...(order !== undefined ? { sort_order: order } : {}) };

    const { data, error } = id
      ? await supabase.from('faqs').update(row).eq('id', id).is('ref_id', null).select('id').maybeSingle()
      : await supabase.from('faqs').insert(row).select('id').maybeSingle();
    if (error || !data) return fail('Could not save the question.');

    await audit(user, id ? 'faq.update' : 'faq.create', {
      entityType: 'faq',
      entityId: data.id,
      summary: `${faq.scope}: ${truncate(faq.question_en, 80)}`,
    });
    invalidate(CACHE_TAGS.faqs);
    return ok({ id: data.id }, 'Question saved');
  });
}

export async function setFaqActive(id: string, active: boolean): Promise<ActionResult> {
  return staffAction('content', async (user) => {
    if (!z.string().uuid().safeParse(id).success) return fail('Invalid question.');
    const { error } = await createAdminClient().from('faqs').update({ is_active: active }).eq('id', id);
    if (error) return fail('Could not update the question.');
    await audit(user, 'faq.update', {
      entityType: 'faq',
      entityId: id,
      summary: active ? 'Shown on the site' : 'Hidden from the site',
    });
    invalidate(CACHE_TAGS.faqs);
    return ok(undefined, active ? 'Question is live' : 'Question hidden');
  });
}

export async function deleteFaq(id: string): Promise<ActionResult> {
  return staffAction('content', async (user) => {
    if (!z.string().uuid().safeParse(id).success) return fail('Invalid question.');
    const supabase = createAdminClient();
    const { data: faq } = await supabase.from('faqs').select('question_en').eq('id', id).maybeSingle();
    const { error } = await supabase.from('faqs').delete().eq('id', id);
    if (error) return fail('Could not delete the question.');
    await audit(user, 'faq.delete', {
      entityType: 'faq',
      entityId: id,
      summary: `Deleted: ${truncate(faq?.question_en ?? id, 80)}`,
    });
    invalidate(CACHE_TAGS.faqs);
    return ok(undefined, 'Question deleted');
  });
}

/** Persist the drag-and-drop order of one group. */
export async function reorderFaqs(ids: string[]): Promise<ActionResult> {
  return staffAction('content', async (user) => {
    const parsed = idList.safeParse(ids);
    if (!parsed.success) return fail('Invalid order.');
    const supabase = createAdminClient();
    const saved = await persistOrder(parsed.data, (id, index) =>
      supabase.from('faqs').update({ sort_order: index }).eq('id', id),
    );
    if (!saved) return fail('Could not save the new order.');
    await audit(user, 'faq.reorder', {
      entityType: 'faq',
      summary: `Reordered ${parsed.data.length} questions`,
    });
    invalidate(CACHE_TAGS.faqs);
    return ok(undefined, 'Order saved');
  });
}
