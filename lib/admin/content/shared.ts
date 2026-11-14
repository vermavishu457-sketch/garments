import { z } from 'zod';

/** Small Zod helpers shared by the admin content actions (isomorphic). */

/** optional text → trimmed string or null */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters`)
    .nullish()
    .transform((value) => (value ? value : null));

/** '' / missing → undefined, otherwise a uuid */
export const optionalId = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value ? value : undefined))
  .pipe(z.string().uuid().optional());

export const idList = z.array(z.string().uuid()).min(1).max(500);

/** Links editors may enter: site paths, absolute URLs, mailto/tel, in-page anchors. */
export const hrefSchema = z
  .string()
  .trim()
  .min(1, 'Enter a link')
  .max(500)
  .refine(
    (value) => /^(\/(?!\/)|https?:\/\/|mailto:|tel:|#)/i.test(value),
    'Start with / for a page on this site, or a full https:// address',
  );

export const optionalUrl = z
  .string()
  .trim()
  .max(500)
  .nullish()
  .transform((value) => (value ? value : null))
  .refine(
    (value) => value === null || /^https?:\/\//i.test(value),
    'Enter a full address starting with https://',
  );

/** Run one small UPDATE per row to persist a drag-and-drop order. Returns false if any failed. */
export async function persistOrder(
  ids: string[],
  update: (id: string, index: number) => PromiseLike<{ error: unknown }>,
): Promise<boolean> {
  const results = await Promise.all(ids.map((id, index) => update(id, index)));
  return results.every((result) => !result.error);
}
