import 'server-only';

import { cache } from 'react';
import { redirect } from 'next/navigation';
import { isSupabaseConfigured } from '@/lib/env';
import { createClient } from '@/lib/supabase/server';
import type { Tables } from '@/types/database';
import { can, isStaffRole, type Permission } from './permissions';

export type Profile = Tables<'profiles'>;

export type SessionUser = {
  id: string;
  email: string | null;
  phone: string | null;
  profile: Profile;
};

export class AuthError extends Error {
  constructor(
    message: string,
    public readonly code: 'UNAUTHENTICATED' | 'FORBIDDEN',
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

/**
 * The signed-in user + profile, verified with the Supabase Auth server
 * (`getUser()`, never the unverified cookie). Memoised per request.
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  if (!isSupabaseConfigured) return null;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: existing } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
  let profile = existing;
  if (!profile) {
    // The auth trigger normally creates the row; self-heal if it is missing.
    const { data: created } = await supabase
      .from('profiles')
      .insert({ id: user.id, email: user.email ?? null, phone: user.phone ?? null })
      .select('*')
      .maybeSingle();
    profile = created;
  }
  if (!profile) return null;
  return { id: user.id, email: user.email ?? null, phone: user.phone || null, profile };
});

/* ---- Guards for PAGES / LAYOUTS (redirect) -------------------------------- */

export async function requireUser(nextPath?: string): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect(`/login${nextPath ? `?next=${encodeURIComponent(nextPath)}` : ''}`);
  return user;
}

export async function requireStaff(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect('/login?next=/admin');
  if (!isStaffRole(user.profile.role)) redirect('/account?denied=admin');
  return user;
}

export async function requirePermission(permission: Permission): Promise<SessionUser> {
  const user = await requireStaff();
  if (!can(user.profile, permission)) redirect('/admin?denied=' + permission);
  return user;
}

/* ---- Guards for SERVER ACTIONS / ROUTE HANDLERS (throw) -------------------- */

export async function assertUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new AuthError('Please sign in to continue.', 'UNAUTHENTICATED');
  return user;
}

export async function assertPermission(permission: Permission): Promise<SessionUser> {
  const user = await assertUser();
  if (!can(user.profile, permission)) {
    throw new AuthError('You do not have permission to do this.', 'FORBIDDEN');
  }
  return user;
}

export async function assertAdmin(): Promise<SessionUser> {
  const user = await assertUser();
  if (user.profile.role !== 'admin') throw new AuthError('Admins only.', 'FORBIDDEN');
  return user;
}

export function isApprovedB2B(user: SessionUser | null): boolean {
  return Boolean(user && user.profile.role === 'b2b' && user.profile.b2b_status === 'approved');
}
