'use server';

import { z } from 'zod';
import { parseInput, staffAction } from '@/lib/actions';
import { audit } from '@/lib/audit';
import { CACHE_TAGS, invalidate } from '@/lib/cache';
import { parseCsv } from '@/lib/csv';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, type ActionResult } from '@/lib/utils';
import { cleanFromPath, cleanToPath, createsLoop, type RedirectRule } from './redirect-rules';
import { optionalId } from './shared';

const redirectSchema = z.object({
  id: optionalId,
  from_path: z.string().trim().min(1, 'Enter the old path'),
  to_path: z.string().trim().min(1, 'Enter where it should go'),
  status_code: z.coerce.number().refine((code) => code === 301 || code === 302, 'Choose 301 or 302'),
  is_active: z.boolean().default(false),
});

async function activeRules(exceptId?: string): Promise<RedirectRule[]> {
  const { data } = await createAdminClient()
    .from('redirects')
    .select('id, from_path, to_path')
    .eq('is_active', true)
    .limit(5000);
  return (data ?? [])
    .filter((row) => row.id !== exceptId)
    .map((row) => ({ from: row.from_path, to: row.to_path }));
}

export async function saveRedirect(formData: FormData): Promise<ActionResult<{ id: string }>> {
  return staffAction('content', async (user) => {
    const input = parseInput(redirectSchema, formData);
    if (!input.ok) return input.error;
    const { id, status_code, is_active } = input.data;

    const from = cleanFromPath(input.data.from_path);
    if (!from.ok) return fail('Please check the highlighted fields.', { from_path: [from.error] });
    const to = cleanToPath(input.data.to_path);
    if (!to.ok) return fail('Please check the highlighted fields.', { to_path: [to.error] });
    if (from.path === to.path) {
      return fail('Please check the highlighted fields.', { to_path: ['A path cannot redirect to itself'] });
    }

    const supabase = createAdminClient();
    let duplicate = supabase.from('redirects').select('id').eq('from_path', from.path);
    if (id) duplicate = duplicate.neq('id', id);
    if ((await duplicate.maybeSingle()).data) {
      return fail('Please check the highlighted fields.', {
        from_path: ['A redirect from this path already exists'],
      });
    }
    if (is_active && createsLoop({ from: from.path, to: to.path }, await activeRules(id))) {
      return fail('Please check the highlighted fields.', {
        to_path: ['This would create a redirect loop with an existing rule'],
      });
    }

    const row = { from_path: from.path, to_path: to.path, status_code, is_active };
    const { data, error } = id
      ? await supabase.from('redirects').update(row).eq('id', id).select('id').maybeSingle()
      : await supabase.from('redirects').insert(row).select('id').maybeSingle();
    if (error || !data) return fail('Could not save the redirect.');

    await audit(user, id ? 'redirect.update' : 'redirect.create', {
      entityType: 'redirect',
      entityId: data.id,
      summary: `${from.path} → ${to.path} (${status_code}${is_active ? '' : ', inactive'})`,
    });
    invalidate(CACHE_TAGS.redirects);
    return ok({ id: data.id }, 'Redirect saved. It takes effect within a minute.');
  });
}

export async function setRedirectActive(id: string, active: boolean): Promise<ActionResult> {
  return staffAction('content', async (user) => {
    if (!z.string().uuid().safeParse(id).success) return fail('Invalid redirect.');
    const supabase = createAdminClient();
    const { data: row } = await supabase
      .from('redirects')
      .select('from_path, to_path')
      .eq('id', id)
      .maybeSingle();
    if (!row) return fail('This redirect no longer exists.');
    if (active && createsLoop({ from: row.from_path, to: row.to_path }, await activeRules(id))) {
      return fail('Turning this on would create a redirect loop with another active rule.');
    }
    const { error } = await supabase.from('redirects').update({ is_active: active }).eq('id', id);
    if (error) return fail('Could not update the redirect.');
    await audit(user, 'redirect.update', {
      entityType: 'redirect',
      entityId: id,
      summary: `${row.from_path}: ${active ? 'activated' : 'deactivated'}`,
    });
    invalidate(CACHE_TAGS.redirects);
    return ok(undefined, active ? 'Redirect is on' : 'Redirect is off');
  });
}

export async function deleteRedirect(id: string): Promise<ActionResult> {
  return staffAction('content', async (user) => {
    if (!z.string().uuid().safeParse(id).success) return fail('Invalid redirect.');
    const supabase = createAdminClient();
    const { data: row } = await supabase
      .from('redirects')
      .select('from_path, to_path')
      .eq('id', id)
      .maybeSingle();
    const { error } = await supabase.from('redirects').delete().eq('id', id);
    if (error) return fail('Could not delete the redirect.');
    await audit(user, 'redirect.delete', {
      entityType: 'redirect',
      entityId: id,
      summary: `Deleted ${row?.from_path ?? id} → ${row?.to_path ?? ''}`,
    });
    invalidate(CACHE_TAGS.redirects);
    return ok(undefined, 'Redirect deleted');
  });
}

export type RedirectImportResult = { imported: number; skipped: Array<{ line: number; reason: string }> };

const MAX_IMPORT_ROWS = 2000;

/**
 * CSV import: columns `from,to,status` (header row optional, status defaults to 301).
 * Every row passes the same checks as the form; bad rows are skipped and reported.
 */
export async function importRedirects(formData: FormData): Promise<ActionResult<RedirectImportResult>> {
  return staffAction('content', async (user) => {
    const file = formData.get('file');
    const pasted = String(formData.get('csv') ?? '');
    let text = pasted;
    if (file instanceof File && file.size > 0) {
      if (file.size > 1024 * 1024) return fail('The CSV file is too large (max 1 MB).');
      text = await file.text();
    }
    const rows = parseCsv(text);
    if (rows.length === 0) return fail('Choose a CSV file or paste some rows first.');
    if (/^from/i.test(rows[0]?.[0]?.trim() ?? '')) rows.shift(); // header row
    if (rows.length > MAX_IMPORT_ROWS) return fail(`Import at most ${MAX_IMPORT_ROWS} rows at a time.`);

    const supabase = createAdminClient();
    const { data: existing } = await supabase
      .from('redirects')
      .select('from_path, to_path, is_active')
      .limit(10000);
    const taken = new Set((existing ?? []).map((row) => row.from_path));
    const active: RedirectRule[] = (existing ?? [])
      .filter((row) => row.is_active)
      .map((row) => ({ from: row.from_path, to: row.to_path }));

    const skipped: RedirectImportResult['skipped'] = [];
    const accepted: Array<{ from_path: string; to_path: string; status_code: number; is_active: boolean }> =
      [];
    rows.forEach((cells, index) => {
      const line = index + 1;
      const from = cleanFromPath(cells[0] ?? '');
      if (!from.ok) return void skipped.push({ line, reason: `from: ${from.error}` });
      const to = cleanToPath(cells[1] ?? '');
      if (!to.ok) return void skipped.push({ line, reason: `to: ${to.error}` });
      const status = (cells[2] ?? '').trim() === '' ? 301 : Number(cells[2]);
      if (status !== 301 && status !== 302)
        return void skipped.push({ line, reason: 'status must be 301 or 302' });
      if (from.path === to.path) return void skipped.push({ line, reason: 'redirects to itself' });
      if (taken.has(from.path))
        return void skipped.push({ line, reason: 'a redirect from this path already exists' });
      const rule = { from: from.path, to: to.path };
      if (createsLoop(rule, active))
        return void skipped.push({ line, reason: 'would create a redirect loop' });
      taken.add(from.path);
      active.push(rule);
      accepted.push({ from_path: from.path, to_path: to.path, status_code: status, is_active: true });
    });

    if (accepted.length > 0) {
      const { error } = await supabase.from('redirects').insert(accepted);
      if (error) return fail('Could not import the redirects. Nothing was saved.');
      await audit(user, 'redirect.import', {
        entityType: 'redirect',
        summary: `Imported ${accepted.length} redirects from CSV (${skipped.length} skipped)`,
      });
      invalidate(CACHE_TAGS.redirects);
    }
    return ok(
      { imported: accepted.length, skipped },
      accepted.length > 0 ? `${accepted.length} redirects imported` : 'No rows could be imported',
    );
  });
}
