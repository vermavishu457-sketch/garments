import 'server-only';

import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js';
import { isSupabaseConfigured, publicEnv } from '@/lib/env';
import type { Database } from '@/types/database';

let publicClient: SupabaseClient<Database> | null = null;

/**
 * Cookie-less anon client for PUBLIC, cacheable reads (published products,
 * categories, pages, blog). It never touches cookies/headers, so pages that use
 * it stay statically rendered / ISR. RLS still applies (anon role).
 * Returns null in demo mode (no Supabase keys).
 */
export function createPublicClient(): SupabaseClient<Database> | null {
  if (!isSupabaseConfigured) return null;
  publicClient ??= createSupabaseClient<Database>(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL!,
    publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  );
  return publicClient;
}
