import 'server-only';

import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { publicEnv } from '@/lib/env';
import type { Database } from '@/types/database';

/**
 * Cookie-bound server client: acts AS THE SIGNED-IN USER, so RLS applies.
 * Use in Server Components, Server Actions and Route Handlers that need the
 * visitor's identity. Reading cookies makes the route dynamic — never use this
 * for public catalog/CMS reads (use `createPublicClient` instead).
 */
export async function createClient(): Promise<SupabaseClient<Database>> {
  if (!publicEnv.NEXT_PUBLIC_SUPABASE_URL || !publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    throw new Error('Supabase is not configured.');
  }
  const cookieStore = await cookies();
  return createServerClient<Database>(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options);
            }
          } catch {
            // Called from a Server Component: cookies are read-only there.
            // The session is refreshed by proxy.ts, so this is safe to ignore.
          }
        },
      },
    },
  );
}
