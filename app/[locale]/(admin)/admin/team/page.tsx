import { ShieldCheck, UserPlus, Users } from 'lucide-react';
import { PageHeader, Panel } from '@/components/admin/ui';
import { ActionButton, ActionForm, FieldError, FormError, SubmitButton } from '@/components/forms/ActionForm';
import { Badge } from '@/components/ui/badge';
import { Field } from '@/components/ui/field';
import { Input, NativeSelect } from '@/components/ui/input';
import { Alert, EmptyState } from '@/components/ui/misc';
import { grantablePermissions, listTeam, type TeamMember } from '@/lib/admin/team';
import {
  inviteTeamMember,
  removeTeamMember,
  setTeamRole,
  updateTeamPermissions,
} from '@/lib/admin/team-actions';
import { PERMISSIONS, PERMISSION_LABELS, type Permission } from '@/lib/auth/permissions';
import { requirePermission } from '@/lib/auth/session';
import { isSupabaseConfigured } from '@/lib/env';
import { isAdminClientConfigured } from '@/lib/supabase/admin';
import { formatDate } from '@/lib/utils';
import { PermissionChecklist } from './PermissionChecklist';

export const metadata = { title: 'Team & roles' };

export default async function TeamPage() {
  const user = await requirePermission('team');
  const configured = isSupabaseConfigured && isAdminClientConfigured();
  const members = configured ? await listTeam() : [];
  const actorIsAdmin = user.profile.role === 'admin';
  const grantable = grantablePermissions(user);
  const admins = members.filter((m) => m.role === 'admin').length;

  return (
    <>
      <PageHeader
        title="Team & roles"
        description="Admins can use every area. Staff see only the areas ticked for them; the check is enforced on the server for every page and action."
      />

      {!configured ? (
        <Alert tone="warning" title="Supabase is not connected">
          Add the Supabase keys (including the service role key) to manage the team.
        </Alert>
      ) : (
        <div className="space-y-6">
          <Panel
            title={
              <span className="inline-flex items-center gap-2">
                <UserPlus className="size-4" aria-hidden="true" />
                Invite or promote
              </span>
            }
            description="If the e-mail already has an account it is promoted; otherwise an invitation e-mail is sent."
          >
            <ActionForm action={inviteTeamMember} resetOnSuccess className="space-y-5">
              <div className="grid gap-4 md:grid-cols-3">
                <Field id="invite-email" label="E-mail" required>
                  <Input
                    id="invite-email"
                    name="email"
                    type="email"
                    autoComplete="off"
                    required
                    placeholder="name@company.com"
                  />
                  <FieldError name="email" />
                </Field>
                <Field id="invite-name" label="Full name" hint="Used for new invitations only.">
                  <Input id="invite-name" name="full_name" autoComplete="off" maxLength={80} />
                  <FieldError name="full_name" />
                </Field>
                <Field
                  id="invite-role"
                  label="Role"
                  hint={
                    actorIsAdmin
                      ? 'Admins get every area, including this one.'
                      : 'Only admins can add admins.'
                  }
                >
                  <NativeSelect id="invite-role" name="role" defaultValue="staff">
                    <option value="staff">Staff (selected areas)</option>
                    {actorIsAdmin ? <option value="admin">Admin (everything)</option> : null}
                  </NativeSelect>
                  <FieldError name="role" />
                </Field>
              </div>
              <PermissionChecklist idPrefix="invite" selected={[]} grantable={grantable} />
              <FieldError name="permissions" />
              <p className="text-xs text-muted-foreground">
                Promoting an existing customer or B2B buyer account replaces its role, so use a work e-mail
                that is not used for buying. Ticked areas are ignored for admins.
              </p>
              <FormError />
              <SubmitButton>Send invite / promote</SubmitButton>
            </ActionForm>
          </Panel>

          <Panel
            title={
              <span className="inline-flex items-center gap-2">
                <Users className="size-4" aria-hidden="true" />
                Team members
              </span>
            }
            description={`${members.length} member${members.length === 1 ? '' : 's'} · ${admins} admin${admins === 1 ? '' : 's'}`}
            padded={false}
          >
            {members.length === 0 ? (
              <EmptyState
                className="m-5"
                title="No team members yet"
                description="Invite someone above, or run `npm run admin:promote -- you@example.com` to create the first admin."
              />
            ) : (
              <ul className="divide-y divide-border">
                {members.map((member) => (
                  <MemberRow
                    key={member.id}
                    member={member}
                    isSelf={member.id === user.id}
                    actorIsAdmin={actorIsAdmin}
                    lastAdmin={member.role === 'admin' && admins <= 1}
                    grantable={grantable}
                  />
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}
    </>
  );
}

function MemberRow({
  member,
  isSelf,
  actorIsAdmin,
  lastAdmin,
  grantable,
}: {
  member: TeamMember;
  isSelf: boolean;
  actorIsAdmin: boolean;
  lastAdmin: boolean;
  grantable: Permission[];
}) {
  const name = member.full_name || member.email || 'Unnamed account';
  const isAdmin = member.role === 'admin';
  // Non-admins manage staff only; nobody edits their own access.
  const canManage = !isSelf && (actorIsAdmin || !isAdmin);
  const held = PERMISSIONS.filter((p) => p === 'dashboard' || member.staff_permissions.includes(p));

  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 font-semibold">
            <span className="truncate">{name}</span>
            <Badge variant={isAdmin ? 'default' : 'neutral'} className="capitalize">
              {member.role}
            </Badge>
            {isSelf ? <Badge variant="outline">You</Badge> : null}
          </p>
          <p className="mt-0.5 break-all text-sm text-muted-foreground">
            {[member.email, member.phone].filter(Boolean).join(' · ') || 'No contact details'}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Account created {formatDate(member.created_at)}
          </p>
        </div>
        {canManage ? (
          <div className="flex flex-wrap items-center gap-2">
            {actorIsAdmin ? (
              isAdmin ? (
                <ActionButton
                  action={setTeamRole.bind(null, member.id, 'staff')}
                  confirm={`Change ${name} from admin to staff? They will keep only the areas ticked for them.`}
                  variant="outline"
                  size="sm"
                  disabled={lastAdmin}
                >
                  Make staff
                </ActionButton>
              ) : (
                <ActionButton
                  action={setTeamRole.bind(null, member.id, 'admin')}
                  confirm={`Give ${name} full admin access to every area, including team, settings and the audit log?`}
                  variant="outline"
                  size="sm"
                >
                  <ShieldCheck aria-hidden="true" />
                  Make admin
                </ActionButton>
              )
            ) : null}
            <ActionButton
              action={removeTeamMember.bind(null, member.id)}
              confirm={`Remove ${name} from the team? They lose all admin access immediately; their account stays as a normal customer.`}
              variant="destructive"
              size="sm"
              disabled={lastAdmin}
            >
              Remove
            </ActionButton>
          </div>
        ) : null}
      </div>

      {isAdmin ? (
        <p className="mt-3 text-sm text-muted-foreground">
          All areas.{lastAdmin ? ' This is the only admin, so the role cannot be changed or removed.' : ''}
        </p>
      ) : (
        <>
          <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Permissions">
            {held.map((permission) => (
              <li key={permission}>
                <Badge variant="outline" className="capitalize" title={PERMISSION_LABELS[permission]}>
                  {permission}
                </Badge>
              </li>
            ))}
          </ul>
          {canManage ? (
            <details className="group mt-3">
              <summary className="inline-flex min-h-9 cursor-pointer items-center text-sm font-semibold text-brand-strong underline-offset-4 hover:underline">
                Edit permissions
              </summary>
              <ActionForm action={updateTeamPermissions} className="mt-3 space-y-4">
                <input type="hidden" name="id" value={member.id} />
                <PermissionChecklist
                  idPrefix={`member-${member.id}`}
                  selected={member.staff_permissions}
                  grantable={grantable}
                />
                {!actorIsAdmin ? (
                  <p className="text-xs text-muted-foreground">
                    You can only add or remove areas you have yourself; the others stay as they are.
                  </p>
                ) : null}
                <FormError />
                <SubmitButton size="sm">Save permissions</SubmitButton>
              </ActionForm>
            </details>
          ) : isSelf ? (
            <p className="mt-3 text-xs text-muted-foreground">You cannot change your own access.</p>
          ) : null}
        </>
      )}
    </li>
  );
}
