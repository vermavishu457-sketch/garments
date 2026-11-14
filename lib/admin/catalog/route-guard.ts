import 'server-only';

import { AuthError, assertPermission, type SessionUser } from '@/lib/auth/session';
import type { Permission } from '@/lib/auth/permissions';
import { isSupabaseConfigured } from '@/lib/env';
import { isAdminClientConfigured } from '@/lib/supabase/admin';

const noStore = { 'Cache-Control': 'private, no-store' };

function json(status: number, error: string): Response {
  return Response.json({ error }, { status, headers: noStore });
}

/**
 * Guard for admin ROUTE HANDLERS (CSV export / import): verified session + permission,
 * read from `profiles` on the server. Returns the user, or the Response to send back.
 * State-changing requests must also come from this site (same-origin check).
 */
export async function guardAdminRoute(
  request: Request,
  permission: Permission,
): Promise<{ user: SessionUser } | { response: Response }> {
  if (!isSupabaseConfigured || !isAdminClientConfigured())
    return { response: json(503, 'Demo mode: connect Supabase (see README) to enable this.') };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const origin = request.headers.get('origin');
    const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
    let originHost: string | null = null;
    try {
      originHost = origin ? new URL(origin).host : null;
    } catch {
      originHost = null;
    }
    if (!originHost || originHost !== host) return { response: json(403, 'Cross-site request blocked.') };
  }
  try {
    return { user: await assertPermission(permission) };
  } catch (error) {
    if (error instanceof AuthError)
      return { response: json(error.code === 'UNAUTHENTICATED' ? 401 : 403, error.message) };
    throw error;
  }
}
