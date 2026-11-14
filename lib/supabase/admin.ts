import 'server-only';

import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js';
import { publicEnv, serverEnv } from '@/lib/env';
import type { Database } from '@/types/database';

let adminClient: SupabaseClient<Database> | null = null;

export function isAdminClientConfigured(): boolean {
  return Boolean(publicEnv.NEXT_PUBLIC_SUPABASE_URL && serverEnv().SUPABASE_SERVICE_ROLE_KEY);
}

/**
 * SERVICE-ROLE client. BYPASSES RLS.
 * Only for trusted server code AFTER the caller has been authorised
 * (requireStaff / requirePermission / signature-verified webhook / validated
 * public form). Never import from a Client Component ("server-only" enforces it).
 */
export function createAdminClient(): SupabaseClient<Database> {
  const key = serverEnv().SUPABASE_SERVICE_ROLE_KEY;
  if (!publicEnv.NEXT_PUBLIC_SUPABASE_URL || !key) {
    throw new Error('Supabase service role is not configured (SUPABASE_SERVICE_ROLE_KEY).');
  }
  adminClient ??= createSupabaseClient<Database>(publicEnv.NEXT_PUBLIC_SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return adminClient;
}
