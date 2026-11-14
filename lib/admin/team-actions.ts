'use server';

import { z } from 'zod';
import { parseInput, staffAction } from '@/lib/actions';
import { countAdmins, getTeamMember, grantablePermissions, isPermission } from '@/lib/admin/team';
import { audit } from '@/lib/audit';
import { PERMISSIONS, type Permission } from '@/lib/auth/permissions';
import type { SessionUser } from '@/lib/auth/session';
import { SITE_URL } from '@/lib/env';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, ok, type ActionResult } from '@/lib/utils';

/*
 * Team & roles. Everything here runs with the service role because the
 * `protect_profile_columns` trigger refuses role / permission changes from any
 * other caller. Authorisation rules (all enforced below, never in the UI only):
 *   · only admins may grant or revoke the admin role, or touch an admin account
 *   · staff with the `team` permission manage staff only, and can hand out only
 *     the areas they hold themselves
 *   · nobody can change their own role or remove themselves
 *   · the last admin can never be demoted or removed
 */

const permissionsField = z
  .preprocess(
    (value) => (value === undefined || value === null ? [] : Array.isArray(value) ? value : [value]),
    z.array(z.enum(PERMISSIONS)),
  )
  .transform((list) => [...new Set(list)]);

const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid e-mail address').max(200),
  full_name: z
    .string()
    .trim()
    .max(80)
    .optional()
    .transform((v) => (v ? v : undefined)),
  role: z.enum(['staff', 'admin']).default('staff'),
  permissions: permissionsField,
});

const permissionsSchema = z.object({ id: z.string().uuid(), permissions: permissionsField });
const roleSchema = z.object({ id: z.string().uuid(), role: z.enum(['staff', 'admin']) });
const idSchema = z.object({ id: z.string().uuid() });

/**
 * What ends up stored: admins set exactly what they ticked; a non-admin can only
 * add/remove areas they hold, so anything else the member already had is kept.
 */
function resolvePermissions(actor: SessionUser, requested: Permission[], existing: string[]): Permission[] {
  if (actor.profile.role === 'admin') return requested;
  const own = new Set<string>(grantablePermissions(actor));
  const kept = existing.filter(isPermission).filter((p) => !own.has(p));
  return [...new Set([...requested.filter((p) => own.has(p)), ...kept])];
}

/** LIKE wildcards in an e-mail (`_`, `%`) must match literally. */
function exactIlike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

const displayName = (m: { full_name: string | null; email: string | null }) =>
  m.full_name || m.email || 'this member';

/** Invite a new person by e-mail, or promote an existing customer account to the team. */
export async function inviteTeamMember(
  formData: FormData,
): Promise<ActionResult<{ id: string; invited: boolean }>> {
  return staffAction('team', async (user) => {
    const input = parseInput(inviteSchema, formData);
    if (!input.ok) return input.error;
    const { email, full_name, role } = input.data;
    const actorIsAdmin = user.profile.role === 'admin';
    if (role === 'admin' && !actorIsAdmin) return fail('Only an admin can grant the admin role.');

    const supabase = createAdminClient();
    const permissions = role === 'admin' ? [] : resolvePermissions(user, input.data.permissions, []);

    const { data: existing, error: lookupError } = await supabase
      .from('profiles')
      .select('id, full_name, email, role')
      .ilike('email', exactIlike(email))
      .limit(1)
      .maybeSingle();
    if (lookupError) return fail('Could not look up this e-mail. Please try again.');

    if (existing) {
      if (existing.role === 'admin' || existing.role === 'staff') {
        return fail(`${displayName(existing)} is already on the team. Edit their access in the list below.`, {
          email: ['Already a team member'],
        });
      }
      const { error } = await supabase
        .from('profiles')
        .update({ role, staff_permissions: permissions })
        .eq('id', existing.id);
      if (error) return fail('Could not update this account. Please try again.');
      await audit(user, 'team.invite', {
        entityType: 'profile',
        entityId: existing.id,
        summary: `Promoted ${email} from ${existing.role} to ${role}`,
        diff: { role: { from: existing.role, to: role }, permissions },
      });
      return ok({ id: existing.id, invited: false }, `${displayName(existing)} is now ${role}.`);
    }

    // No account yet → Supabase Auth sends the invitation e-mail; the auth trigger creates the profile row.
    const { data: invited, error: inviteError } = await supabase.auth.admin.inviteUserByEmail(email, {
      redirectTo: `${SITE_URL}/auth/callback?next=/admin`,
      data: full_name ? { full_name } : undefined,
    });
    if (inviteError || !invited.user) {
      const exists =
        inviteError?.code === 'email_exists' || /already.*registered/i.test(inviteError?.message ?? '');
      return fail(
        exists
          ? 'An account with this e-mail already exists but has no matching profile. Ask them to sign in once, then try again.'
          : `The invitation could not be sent${inviteError?.message ? `: ${inviteError.message}` : '.'}`,
      );
    }

    const { error: profileError } = await supabase.from('profiles').upsert(
      {
        id: invited.user.id,
        email,
        role,
        staff_permissions: permissions,
        ...(full_name ? { full_name } : {}),
      },
      { onConflict: 'id' },
    );
    if (profileError) {
      console.error('[team] invite sent but the profile update failed', profileError.message);
      return fail(
        'The invitation was sent, but their access could not be saved. Find them in Customers and try again.',
      );
    }
    await audit(user, 'team.invite', {
      entityType: 'profile',
      entityId: invited.user.id,
      summary: `Invited ${email} as ${role}`,
      diff: { role: { from: null, to: role }, permissions },
    });
    return ok({ id: invited.user.id, invited: true }, `Invitation sent to ${email}.`);
  });
}

/** Replace a staff member's per-area permissions (form: hidden `id` + `permissions[]` checkboxes). */
export async function updateTeamPermissions(formData: FormData): Promise<ActionResult> {
  return staffAction('team', async (user) => {
    const input = parseInput(permissionsSchema, formData);
    if (!input.ok) return input.error;
    const member = await getTeamMember(input.data.id);
    if (!member || member.role !== 'staff') {
      return fail(
        member?.role === 'admin' ? 'Admins already have access to every area.' : 'Team member not found.',
      );
    }
    // A staff member editing their own row would be a self-service privilege change.
    if (member.id === user.id) return fail('You cannot change your own permissions.');

    const next = resolvePermissions(user, input.data.permissions, member.staff_permissions);
    const { error } = await createAdminClient()
      .from('profiles')
      .update({ staff_permissions: next })
      .eq('id', member.id)
      .eq('role', 'staff');
    if (error) return fail('Could not save the permissions. Please try again.');
    await audit(user, 'team.permissions', {
      entityType: 'profile',
      entityId: member.id,
      summary: `Updated permissions for ${displayName(member)}`,
      diff: { permissions: { from: member.staff_permissions, to: next } },
    });
    return ok(undefined, 'Permissions saved.');
  });
}

/** Switch a team member between staff and admin. Admins only. */
export async function setTeamRole(id: string, role: 'staff' | 'admin'): Promise<ActionResult> {
  return staffAction('team', async (user) => {
    const input = parseInput(roleSchema, { id, role });
    if (!input.ok) return input.error;
    if (user.profile.role !== 'admin') return fail('Only an admin can grant or revoke the admin role.');
    if (input.data.id === user.id) return fail('You cannot change your own role.');

    const member = await getTeamMember(input.data.id);
    if (!member || (member.role !== 'staff' && member.role !== 'admin'))
      return fail('Team member not found.');
    if (member.role === input.data.role) return ok(undefined, `Already ${input.data.role}.`);
    if (member.role === 'admin' && (await countAdmins()) <= 1) {
      return fail('This is the last admin. Make someone else an admin first.');
    }

    const { error } = await createAdminClient()
      .from('profiles')
      .update({ role: input.data.role })
      .eq('id', member.id);
    if (error) return fail('Could not change the role. Please try again.');
    await audit(user, 'team.role', {
      entityType: 'profile',
      entityId: member.id,
      summary: `Changed ${displayName(member)} from ${member.role} to ${input.data.role}`,
      diff: { role: { from: member.role, to: input.data.role } },
    });
    return ok(
      undefined,
      input.data.role === 'admin'
        ? `${displayName(member)} is now an admin.`
        : `${displayName(member)} is now staff. Review their permissions.`,
    );
  });
}

/** Take someone off the team: back to a normal customer account with no admin access. */
export async function removeTeamMember(id: string): Promise<ActionResult> {
  return staffAction('team', async (user) => {
    const input = parseInput(idSchema, { id });
    if (!input.ok) return input.error;
    if (input.data.id === user.id) return fail('You cannot remove yourself from the team.');

    const member = await getTeamMember(input.data.id);
    if (!member || (member.role !== 'staff' && member.role !== 'admin'))
      return fail('Team member not found.');
    if (member.role === 'admin') {
      if (user.profile.role !== 'admin') return fail('Only an admin can remove another admin.');
      if ((await countAdmins()) <= 1) return fail('This is the last admin and cannot be removed.');
    }

    const { error } = await createAdminClient()
      .from('profiles')
      .update({ role: 'customer', staff_permissions: [] })
      .eq('id', member.id);
    if (error) return fail('Could not remove this member. Please try again.');
    await audit(user, 'team.remove', {
      entityType: 'profile',
      entityId: member.id,
      summary: `Removed ${displayName(member)} from the team`,
      diff: {
        role: { from: member.role, to: 'customer' },
        permissions: { from: member.staff_permissions, to: [] },
      },
    });
    return ok(undefined, `${displayName(member)} no longer has admin access.`);
  });
}
