import 'server-only';

import { PERMISSIONS, type Permission } from '@/lib/auth/permissions';
import type { SessionUser } from '@/lib/auth/session';
import { createAdminClient } from '@/lib/supabase/admin';
import type { Tables } from '@/types/database';

export type TeamMember = Pick<
  Tables<'profiles'>,
  'id' | 'full_name' | 'email' | 'phone' | 'role' | 'staff_permissions' | 'created_at' | 'updated_at'
>;

const TEAM_COLUMNS = 'id, full_name, email, phone, role, staff_permissions, created_at, updated_at';

/** Everyone who can open /admin: admins first, then staff by name. */
export async function listTeam(): Promise<TeamMember[]> {
  const { data, error } = await createAdminClient()
    .from('profiles')
    .select(TEAM_COLUMNS)
    .in('role', ['admin', 'staff'])
    .order('role', { ascending: false })
    .order('full_name', { ascending: true, nullsFirst: false })
    .limit(200);
  if (error) {
    console.error('[team] failed to list team', error.message);
    return [];
  }
  return data;
}

export async function getTeamMember(id: string): Promise<TeamMember | null> {
  const { data } = await createAdminClient().from('profiles').select(TEAM_COLUMNS).eq('id', id).maybeSingle();
  return data;
}

export async function countAdmins(): Promise<number> {
  const { count } = await createAdminClient()
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('role', 'admin');
  return count ?? 0;
}

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}

/**
 * Areas the acting user may hand out. Admins can grant everything; a staff member
 * with the `team` permission can only pass on areas they hold themselves, so the
 * team screen can never be used to escalate beyond one's own access.
 */
export function grantablePermissions(actor: Pick<SessionUser, 'profile'>): Permission[] {
  if (actor.profile.role === 'admin') return [...PERMISSIONS];
  return actor.profile.staff_permissions.filter(isPermission);
}
