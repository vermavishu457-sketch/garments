'use server';

import { isSupabaseConfigured } from '@/lib/env';
import { createClient } from '@/lib/supabase/server';
import { isLocale } from './routing';

/**
 * Remember the visitor's language on their profile (the NEXT_LOCALE cookie is
 * set by the locale proxy). No-op for guests and in demo mode.
 */
export async function savePreferredLanguage(locale: string): Promise<void> {
  if (!isLocale(locale) || !isSupabaseConfigured) return;
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    await supabase.from('profiles').update({ preferred_language: locale }).eq('id', user.id);
  } catch {
    // preference only – never block navigation
  }
}
