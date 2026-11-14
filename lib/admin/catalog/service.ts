import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import { fail, type ActionResult } from '@/lib/utils';
import type { Database } from '@/types/database';
import type { FaqInput } from './schemas';

/** Helpers shared by the catalog server actions (not actions themselves). */

export type Db = SupabaseClient<Database>;

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Like lib/actions parseInput, but errors inside list sections keep their row:
 * `variants: ["Row 3 (retail price): Enter a price"]` instead of a bare "Enter a price".
 */
export function parseEditorInput<S extends z.ZodTypeAny>(
  schema: S,
  input: unknown,
): { ok: true; data: z.infer<S> } | { ok: false; error: ActionResult<never> } {
  const parsed = schema.safeParse(input);
  if (parsed.success) return { ok: true, data: parsed.data };
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of parsed.error.issues) {
    const [head, index, leaf] = issue.path;
    const key = String(head ?? 'form');
    const where =
      typeof index === 'number'
        ? `Row ${index + 1}${typeof leaf === 'string' ? ` (${leaf.replace(/_/g, ' ')})` : ''}: `
        : '';
    const list = (fieldErrors[key] ??= []);
    if (list.length < 12) list.push(`${where}${issue.message}`);
  }
  return { ok: false, error: fail('Please check the highlighted fields.', fieldErrors) };
}

/** Postgres error → sentence a shop owner can act on. */
export function dbMessage(
  error: { code?: string; message: string; details?: string | null },
  what: string,
): string {
  if (error.code === '23505')
    return `${what}: that value is already in use (${error.details ?? error.message}).`;
  if (error.code === '23503')
    return `${what}: a linked record no longer exists. Reload the page and try again.`;
  if (error.code === '23514') return `${what}: a value is outside the allowed range (${error.message}).`;
  return `${what}: ${error.message}`;
}

/** Is `slug` free in `table` (ignoring the row being edited)? */
export async function slugTaken(
  db: Db,
  table: 'products' | 'categories' | 'collections',
  slug: string,
  ignoreId?: string | null,
): Promise<boolean> {
  let query = db.from(table).select('id').eq('slug', slug);
  if (ignoreId) query = query.neq('id', ignoreId);
  const { data } = await query.limit(1);
  return (data ?? []).length > 0;
}

/** `base`, `base-2`, `base-3` … – first one that is free. */
export async function freeSlug(
  db: Db,
  table: 'products' | 'categories' | 'collections',
  base: string,
): Promise<string> {
  const stem = base.slice(0, 72).replace(/-+$/, '');
  for (let n = 1; n < 200; n++) {
    const candidate = n === 1 ? stem : `${stem}-${n}`;
    if (!(await slugTaken(db, table, candidate))) return candidate;
  }
  return `${stem}-${Date.now().toString(36)}`;
}

/**
 * Make the FAQs of one product / category match the editor: update rows that still
 * exist, insert new ones, delete the rest. Ids that do not belong to this owner are
 * treated as new rows, so a forged id can never overwrite another FAQ.
 */
export async function syncFaqs(
  db: Db,
  scope: 'product' | 'category',
  refId: string,
  faqs: FaqInput[],
): Promise<string | null> {
  const { data: current, error: readError } = await db
    .from('faqs')
    .select('id')
    .eq('scope', scope)
    .eq('ref_id', refId);
  if (readError) return dbMessage(readError, 'FAQs');
  const owned = new Set((current ?? []).map((row) => row.id));
  const rows = faqs.map((faq, index) => ({
    id: faq.id && owned.has(faq.id) ? faq.id : null,
    scope,
    ref_id: refId,
    question_en: faq.question_en,
    question_hi: faq.question_hi,
    answer_en: faq.answer_en,
    answer_hi: faq.answer_hi,
    is_active: faq.is_active,
    sort_order: index,
  }));
  const keep = new Set(rows.map((row) => row.id).filter((id): id is string => id !== null));
  const remove = [...owned].filter((id) => !keep.has(id));
  if (remove.length) {
    const { error } = await db.from('faqs').delete().in('id', remove);
    if (error) return dbMessage(error, 'FAQs');
  }
  const updates = rows.flatMap((row) => (row.id ? [{ ...row, id: row.id }] : []));
  if (updates.length) {
    const { error } = await db.from('faqs').upsert(updates, { onConflict: 'id' });
    if (error) return dbMessage(error, 'FAQs');
  }
  const inserts = rows.filter((row) => !row.id).map(({ id: _id, ...row }) => row);
  if (inserts.length) {
    const { error } = await db.from('faqs').insert(inserts);
    if (error) return dbMessage(error, 'FAQs');
  }
  return null;
}

/** Read every row of a query in pages (PostgREST caps one response at 1000 rows). */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  pageSize = 1000,
  maxRows = 100_000,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < maxRows; from += pageSize) {
    const { data, error } = await page(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }
  return out;
}
