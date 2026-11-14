import 'server-only';

import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import { normalizeEmail } from './routing';

const CATEGORY = 'marketing';

/** Is the address unsubscribed from marketing mail? null when the list cannot be read (demo mode). */
export async function isMarketingSuppressed(email: string): Promise<boolean | null> {
  const address = normalizeEmail(email);
  if (!address || !isAdminClientConfigured()) return null;
  const { data, error } = await createAdminClient()
    .from('email_suppressions')
    .select('categories')
    .eq('email', address)
    .maybeSingle();
  if (error) return null;
  return Boolean(data && (data.categories.includes(CATEGORY) || data.categories.includes('all')));
}

/**
 * Unsubscribe / re-subscribe an address from MARKETING mail (transactional mail is unaffected).
 *  - `email_suppressions` is the source of truth for every address, including guests;
 *  - when the address belongs to an account, `profiles.marketing_opt_in` is kept in step so the
 *    preferences page shows the same answer.
 * Callers must have proven control of the address (signed unsubscribe token, or the signed-in owner).
 */
export async function setMarketingSubscription(email: string, subscribed: boolean): Promise<boolean> {
  const address = normalizeEmail(email);
  if (!address || !isAdminClientConfigured()) return false;
  const db = createAdminClient();
  const { data: existing, error: readError } = await db
    .from('email_suppressions')
    .select('categories, reason')
    .eq('email', address)
    .maybeSingle();
  if (readError) return false;

  if (subscribed) {
    // Other categories (e.g. 'all' after a hard bounce) stay untouched.
    const remaining = (existing?.categories ?? []).filter((category) => category !== CATEGORY);
    const { error } = !existing
      ? { error: null }
      : remaining.length === 0
        ? await db.from('email_suppressions').delete().eq('email', address)
        : await db.from('email_suppressions').update({ categories: remaining }).eq('email', address);
    if (error) return false;
  } else {
    const categories = [...new Set([...(existing?.categories ?? []), CATEGORY])];
    const { error } = await db
      .from('email_suppressions')
      .upsert(
        { email: address, reason: existing?.reason ?? 'unsubscribed', categories },
        { onConflict: 'email' },
      );
    if (error) return false;
  }

  // Supabase Auth stores e-mail addresses in lower case, so an exact match is enough.
  const { error: profileError } = await db
    .from('profiles')
    .update({ marketing_opt_in: subscribed })
    .eq('email', address);
  if (profileError) console.error('[unsubscribe] could not update the profile', profileError.message);
  return true;
}
