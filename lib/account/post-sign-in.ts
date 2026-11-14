import 'server-only';

import type { SupabaseClient, User } from '@supabase/supabase-js';
import { normalizeIndianMobile } from '@/lib/auth/schemas';
import { createAdminClient, isAdminClientConfigured } from '@/lib/supabase/admin';
import type { Database, TablesUpdate } from '@/types/database';

/**
 * Runs once after every successful sign-in (password, phone OTP, Google, e-mail link).
 * Never throws: a failure here must not block the sign-in.
 *
 *  1. Guest orders / quotes placed with the same VERIFIED e-mail or phone are attached
 *     to the account (`claim_guest_records` checks email_confirmed_at / phone_confirmed_at
 *     itself and is callable by the service role only).
 *  2. Profile tidy-up as the user (RLS): 10-digit phone (Auth stores '9198…'), and the
 *     optional phone / name captured on the sign-up form.
 */
export async function afterSignIn(
  supabase: SupabaseClient<Database>,
  user: Pick<User, 'id' | 'phone' | 'user_metadata'>,
): Promise<{ role: string | null }> {
  if (isAdminClientConfigured()) {
    try {
      const { error } = await createAdminClient().rpc('claim_guest_records', { p_user_id: user.id });
      if (error) console.error('[auth] claim_guest_records failed:', error.message);
    } catch (error) {
      console.error('[auth] claim_guest_records failed', error);
    }
  }

  try {
    const { data: profile } = await supabase
      .from('profiles')
      .select('role, full_name, phone')
      .eq('id', user.id)
      .maybeSingle();
    if (!profile) return { role: null };

    const meta = user.user_metadata ?? {};
    const metaPhone = typeof meta.phone === 'string' ? meta.phone : null;
    const metaName =
      typeof meta.full_name === 'string' ? meta.full_name : typeof meta.name === 'string' ? meta.name : null;

    const patch: TablesUpdate<'profiles'> = {};
    const phone = normalizeIndianMobile(profile.phone ?? user.phone ?? metaPhone);
    if (phone && profile.phone !== phone) patch.phone = phone;
    if (!profile.full_name && metaName?.trim()) patch.full_name = metaName.trim().slice(0, 80);
    if (Object.keys(patch).length > 0) {
      await supabase.from('profiles').update(patch).eq('id', user.id);
    }
    return { role: profile.role };
  } catch (error) {
    console.error('[auth] profile sync failed', error);
    return { role: null };
  }
}
