'use client';

/**
 * Alt+K → Users and Passwords (security.users): one editable table, like TallyPrime —
 *
 *   User Role        Name of User        Password        Repeat Password
 *   Owner            admin               (unchanged)
 *   Data Entry       clerk               ••••            ••••
 *   ♦ End of List
 *
 * The administrator's row keeps the Owner role. Ctrl+D removes a line. Passwords are hashed
 * (PBKDF2-SHA256) when the table is accepted; existing passwords are never shown.
 * When the company has no Security Control yet, the screen first offers to turn it on.
 */
import { useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { newId } from '@/lib/tally/ids';
import { isSecured, rolesOf, sessions, usersOf } from '@/lib/tally/security/guard';
import type { TallyRecord } from '@/lib/tally/types';
import { useButtons, useNav, useStoreVersion, useTally } from '../../core/app';
import { useKeys } from '../../core/keys';
import { FormSection, SelectInput, TextInput, TForm, useForm, withNone, YesNoInput } from '../../ui/Form';
import type { ListOption } from '../../ui/ListPopup';
import {
  administratorOf,
  ensureRoles,
  MIN_PASSWORD,
  passwordProblem,
  setAdministrator,
  userRecord,
} from './ops';
import { canWrite } from './ui';

interface UserRow {
  key: string;
  id: string | null;
  roleId: string | null;
  name: string;
  password: string;
  repeat: string;
  administrator: boolean;
}

const blankRow = (): UserRow => ({
  key: newId(),
  id: null,
  roleId: null,
  name: '',
  password: '',
  repeat: '',
  administrator: false,
});

function withTrailing(rows: UserRow[]): UserRow[] {
  const out = rows.filter((r, i) => r.roleId || r.administrator || i === rows.length - 1);
  const last = out[out.length - 1];
  if (!last || last.roleId || last.administrator) out.push(blankRow());
  return out;
}

const HONEST_NOTE =
  'Security Control is enforced by this app: it decides what each user may do in these books. Who may ' +
  'open the cloud copy at all is decided by the site sign-in (Supabase row-level security). Passwords ' +
  'are stored only as salted PBKDF2-SHA256 hashes.';

export function UsersAndPasswords() {
  const app = useTally();
  useStoreVersion();
  const companyId = app.companyId!;
  if (!isSecured(app.store, companyId)) return <EnableSecurity companyId={companyId} />;
  return <UsersTable key={companyId} companyId={companyId} />;
}

/* ------------------------------------------------- turn Security Control on */

function EnableSecurity({ companyId }: { companyId: string }) {
  const app = useTally();
  const nav = useNav();
  const [on, setOn] = useState(true);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  useButtons([{ key: 'Ctrl+A', label: 'Accept' }]);
  const accept = async () => {
    if (!on) {
      nav.pop();
      return;
    }
    if (!name.trim()) {
      app.notify('Username (Administrator) cannot be empty.', 'error');
      return false;
    }
    const problem = passwordProblem(password, repeat);
    if (problem) {
      app.notify(problem, 'error');
      return false;
    }
    // The administrator (Owner) is stored first; then the company asks for a login from now on.
    await setAdministrator(app, companyId, name, password);
    const company = app.store.get<'company'>(companyId);
    if (!company) return false;
    app.store.put({ ...company, data: { ...company.data, securityControl: true } });
    app.notify('Security Control is on. Add the users of this company now.', 'success');
    return true;
  };
  return (
    <div className="t-sec-page" data-testid="t-sec-enable">
      <TForm onAccept={accept} dirty={Boolean(name || password)}>
        <div className="t-sec-heading">Users and Passwords</div>
        <FormSection title="Security">
          <YesNoInput
            label="Control User Access to Company Data"
            value={on}
            onChange={setOn}

            testId="t-sec-enable-on"
          />
          {on ? (
            <>
              <TextInput
                label="Username (Administrator)"
                value={name}
                onChange={setName}
                maxLength={60}
                indent={1}

                testId="t-sec-enable-admin"
              />
              <TextInput
                label="Password"
                type="password"
                value={password}
                onChange={setPassword}
                maxLength={128}
                indent={1}

                testId="t-sec-enable-password"
              />
              <TextInput
                label="Confirm Password"
                type="password"
                value={repeat}
                onChange={setRepeat}
                maxLength={128}
                indent={1}

                testId="t-sec-enable-repeat"
              />
            </>
          ) : null}
        </FormSection>
        <div className="t-sec-rule" />
        <div className="t-sec-note">
          When this is on, opening the company asks for a user name and password, and each user can do only
          what their user role allows. The administrator has the Owner role.
        </div>
        <div className="t-sec-note">{HONEST_NOTE}</div>
      </TForm>
    </div>
  );
}

/* ------------------------------------------------------------ the table */

function UsersTable({ companyId }: { companyId: string }) {
  const app = useTally();
  const nav = useNav();
  const [rows, setRows] = useState<UserRow[]>(() => {
    const users = usersOf(app.store, companyId);
    const admin = users.find((u) => u.data.administrator);
    const others = users.filter((u) => u !== admin).sort((a, b) => a.data.name.localeCompare(b.data.name));
    const toRow = (u: TallyRecord<'securityUser'>): UserRow => ({
      key: u.id,
      id: u.id,
      roleId: u.data.roleId,
      name: u.data.name,
      password: '',
      repeat: '',
      administrator: Boolean(u.data.administrator),
    });
    return withTrailing([...(admin ? [toRow(admin)] : []), ...others.map(toRow)]);
  });
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const roles = rolesOf(app.store, companyId);
  const roleOptions = useMemo<ListOption[]>(
    () =>
      [...roles]
        .sort(
          (a, b) =>
            Number(Boolean(b.data.predefined)) - Number(Boolean(a.data.predefined)) ||
            a.data.name.localeCompare(b.data.name),
        )
        .map((r) => ({ id: r.id, label: r.data.name })),
    [roles],
  );
  const roleOptionsEnd = useMemo(() => withNone(roleOptions, '♦ End of List'), [roleOptions]);

  const change = (fn: (rows: UserRow[]) => UserRow[]) => {
    setRows((s) => withTrailing(fn(s)));
    setDirty(true);
  };
  const patch = (key: string, p: Partial<UserRow>) =>
    change((s) => s.map((r) => (r.key === key ? { ...r, ...p } : r)));

  const removeLine = () => {
    const el = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-user-row]');
    const key = el?.dataset.userRow;
    const row = rows.find((r) => r.key === key);
    if (!row || (!row.roleId && !row.id)) {
      app.notify('Move to a user line to remove it (Ctrl+D).');
      return;
    }
    if (row.administrator) {
      app.notify('The administrator cannot be removed.', 'error');
      return;
    }
    if (row.id && row.id === sessions.get(companyId)?.userId) {
      app.notify('You cannot remove the user you are logged in as.', 'error');
      return;
    }
    flushSync(() => change((s) => s.filter((r) => r.key !== key)));
  };

  useKeys((k) => {
    if (k.combo === 'Ctrl+D') {
      removeLine();
      return true;
    }
    if (k.combo === 'Alt+R') {
      nav.push('security.roles');
      return true;
    }
    return false;
  });

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Ctrl+A', label: 'Accept' },
    { key: 'Ctrl+D', label: 'Remove Line' },
    { key: 'Alt+R', label: 'User Roles' },
  ]);

  const accept = async () => {
    if (saving) return false;
    const live = rows.filter((r) => r.roleId || r.administrator);
    const seen = new Set<string>();
    for (const r of live) {
      const name = r.name.trim();
      if (!name) {
        app.notify('Name of User cannot be empty.', 'error');
        return false;
      }
      const lower = name.toLowerCase();
      if (seen.has(lower)) {
        app.notify(`User "${name}" is entered twice.`, 'error');
        return false;
      }
      seen.add(lower);
      if (!r.id || r.password || r.repeat) {
        const problem = passwordProblem(r.password, r.repeat, `Password of ${name}`);
        if (problem) {
          app.notify(problem, 'error');
          return false;
        }
      }
    }
    const owner = ensureRoles(app.store, companyId).owner;
    const admin = administratorOf(app.store, companyId);
    const before = usersOf(app.store, companyId);
    const removed = before.filter((u) => !live.some((r) => r.id === u.id));
    setSaving(true);
    try {
      const records: TallyRecord[] = [];
      for (const r of live) {
        const data = {
          name: r.name.trim(),
          roleId: r.administrator ? owner : r.roleId,
          administrator: r.administrator || undefined,
        };
        const id = r.id ?? newId();
        const prev = r.id ? app.store.get<'securityUser'>(r.id) : undefined;
        if (r.password) records.push(await userRecord(companyId, id, data, r.password));
        else if (prev && (prev.data.name !== data.name || prev.data.roleId !== data.roleId))
          records.push({ ...prev, data: { ...prev.data, ...data } });
      }
      for (const u of removed) if (u.id !== admin?.id) records.push({ ...u, deleted: true });
      if (!records.length) {
        nav.pop();
        return;
      }
      if (!canWrite(app, records)) return false;
      app.store.putMany(records);
      const me = sessions.get(companyId);
      const mine = me && records.find((x) => x.id === me.userId && !x.deleted);
      if (me && mine) {
        const d = mine.data as { name: string; roleId: string | null };
        sessions.start({ ...me, userName: d.name, roleId: d.roleId });
      }
      app.notify(`Users and Passwords saved (${live.length} user(s)).`, 'success');
      nav.pop();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="t-sec-page" data-testid="t-sec-users">
      <TForm onAccept={accept} dirty={dirty}>
        <div className="t-sec-heading">Users and Passwords</div>
        <div className="t-sec-grid t-sec-users">
          <div className="t-sec-grid-row is-caption">
            <span>User Role</span>
            <span>Name of User</span>
            <span>Password</span>
            <span>Repeat Password</span>
          </div>
          <UserLines rows={rows} roleOptions={roleOptions} roleOptionsEnd={roleOptionsEnd} patch={patch} />
        </div>
        {saving ? <div className="t-sec-note">Saving (hashing the passwords)…</div> : null}
        <div className="t-sec-rule" />
        <div className="t-sec-note">
          Passwords need at least {MIN_PASSWORD} characters. Leave Password empty to keep a user&apos;s
          present password. The User Role decides what the user may do (Alt+K → User Roles).
        </div>
        <div className="t-sec-note">{HONEST_NOTE}</div>
      </TForm>
    </div>
  );
}

function UserLines({
  rows,
  roleOptions,
  roleOptionsEnd,
  patch,
}: {
  rows: UserRow[];
  roleOptions: ListOption[];
  roleOptionsEnd: ListOption[];
  patch: (key: string, p: Partial<UserRow>) => void;
}) {
  const form = useForm();
  return (
    <>
      {rows.map((r, i) => {
        const isLast = i === rows.length - 1;
        return (
          <div className="t-sec-grid-row" key={r.key} data-user-row={r.key}>
            {r.administrator ? (
              <span className="is-fixed" data-testid={`t-user-role-${i}`}>
                Owner (Administrator)
              </span>
            ) : (
              <SelectInput
                bare
                label="User Role"
                title="List of User Roles"
                options={isLast ? roleOptionsEnd : roleOptions}
                value={r.roleId}
                emptyLabel={isLast ? '♦ End of List' : undefined}
                onChange={(id) => {
                  if (id) patch(r.key, { roleId: id });
                }}
                afterPick={(id) => {
                  if (id) return true;
                  queueMicrotask(() => form?.accept(true));
                  return false;
                }}
                testId={`t-user-role-${i}`}
              />
            )}
            {r.roleId || r.administrator ? (
              <>
                <TextInput
                  bare
                  label="Name of User"
                  value={r.name}
                  onChange={(v) => patch(r.key, { name: v })}
                  maxLength={60}
                  testId={`t-user-name-${i}`}
                />
                <TextInput
                  bare
                  label="Password"
                  type="password"
                  value={r.password}
                  onChange={(v) => patch(r.key, { password: v })}
                  maxLength={128}
                  placeholder={r.id ? '(unchanged)' : ''}
                  testId={`t-user-password-${i}`}
                />
                <TextInput
                  bare
                  label="Repeat Password"
                  type="password"
                  value={r.repeat}
                  onChange={(v) => patch(r.key, { repeat: v })}
                  maxLength={128}
                  skip={!r.password}
                  testId={`t-user-repeat-${i}`}
                />
              </>
            ) : (
              <>
                <span />
                <span />
                <span />
              </>
            )}
          </div>
        );
      })}
    </>
  );
}
