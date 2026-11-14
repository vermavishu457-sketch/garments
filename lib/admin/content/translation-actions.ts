'use server';

import { z } from 'zod';
import { staffAction } from '@/lib/actions';
import { audit } from '@/lib/audit';
import { CACHE_TAGS, invalidate } from '@/lib/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, type ActionResult } from '@/lib/utils';
import { loadMessageDefaults, messageArguments } from './messages-flat';

const translationSchema = z.object({
  key: z.string().trim().min(3).max(200),
  en: z.string().trim().max(2000),
  hi: z.string().trim().max(2000),
});

/**
 * Save the override for one UI string. Empty = "use the default from the message
 * files"; when both languages are empty the override row is removed.
 */
export async function saveTranslation(input: { key: string; en: string; hi: string }): Promise<ActionResult> {
  return staffAction('content', async (user) => {
    const parsed = translationSchema.safeParse(input);
    if (!parsed.success) return fail('Text is too long (max 2000 characters).');
    const { key, en, hi } = parsed.data;

    const base = (await loadMessageDefaults()).find((message) => message.key === key);
    // Unknown keys (left over from a removed string) can only be cleared, never written.
    if (!base && (en !== '' || hi !== '')) return fail('This text key does not exist in the site.');

    // A placeholder the code does not supply (e.g. a typo like {brnad}) would break the sentence at runtime.
    const allowed = new Set(messageArguments(base?.en ?? ''));
    for (const [language, text] of [
      ['English', en],
      ['Hindi', hi],
    ] as const) {
      const unknown = messageArguments(text).filter((name) => !allowed.has(name));
      if (unknown.length > 0) {
        return fail(
          `${language}: {${unknown.join('}, {')}} is not available for this text. Allowed: ${
            allowed.size > 0 ? [...allowed].map((name) => `{${name}}`).join(', ') : 'none'
          }.`,
        );
      }
    }

    const supabase = createAdminClient();
    const { error } =
      en === '' && hi === ''
        ? await supabase.from('translations').delete().eq('key', key)
        : await supabase
            .from('translations')
            .upsert({ key, en: en || null, hi: hi || null, updated_by: user.id }, { onConflict: 'key' });
    if (error) return fail('Could not save the text.');

    await audit(user, 'translation.update', {
      entityType: 'translation',
      entityId: key,
      summary: en === '' && hi === '' ? `Reverted ${key} to the default` : `Changed the text of ${key}`,
      diff: { en: en || null, hi: hi || null },
    });
    invalidate(CACHE_TAGS.translations);
    return ok(undefined, en === '' && hi === '' ? 'Back to the default text' : 'Text saved');
  });
}
