'use client';

/**
 * Alt+K → User Roles (TallyPrime "Security Levels"):
 *   security.roles   Name of User Role + "List of User Roles" (Create, Owner, Data Entry, custom)
 *   security.role    User Role Creation / Alteration {id?}:
 *
 *     Name of User Role                          : Accountant
 *     Use Level for Security Settings            : Data Entry
 *     Days allowed for back dated vouchers       : 7
 *     Set Time for Auto Logout (in minutes)      : 15
 *     ── Disallow the following Facilities ──    ── Allow the following Facilities ──
 *     Type of Access   List of Facilities        Type of Access   List of Facilities
 *     Alter            All Vouchers              Display          Financial Statements
 *     ♦ End of List                              ♦ End of List
 *
 * The predefined Owner has every right and cannot be altered; Data Entry's lists can be changed.
 */
import { useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { newId } from '@/lib/tally/ids';
import { isSecured, rolesOf, usersOf } from '@/lib/tally/security/guard';
import {
  ACCESS_CHOICES,
  ACCESS_LABELS,
  accessesOf,
  entryOf,
  FACILITIES,
  parseEntry,
  type Access,
} from '@/lib/tally/security/permissions';
import type { SecurityRole, TallyRecord } from '@/lib/tally/types';
import { useButtons, useNav, useStoreVersion, useTally } from '../../core/app';
import { useKeys } from '../../core/keys';
import { ChoiceInput, NumberInput, SelectInput, TextInput, TForm, useForm, withNone } from '../../ui/Form';
import { filterOptions, ListPopup, PickBox, PickValue, type ListOption } from '../../ui/ListPopup';
import { ensureRoles } from './ops';
import { canWrite } from './ui';

/* ------------------------------------------------------------ pick a role */

export function UserRolePick() {
  const app = useTally();
  const nav = useNav();
  useStoreVersion();
  const companyId = app.companyId!;
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState<string | null>(null);
  const roles = rolesOf(app.store, companyId);
  const options = useMemo<ListOption[]>(
    () =>
      [...roles]
        .sort(
          (a, b) =>
            Number(Boolean(b.data.predefined)) - Number(Boolean(a.data.predefined)) ||
            a.data.name.localeCompare(b.data.name),
        )
        .map((r) => ({ id: r.id, label: r.data.name, sub: r.data.predefined ? 'Predefined' : undefined })),
    [roles],
  );
  const filtered = useMemo(() => filterOptions(options, query), [options, query]);
  const current = filtered.find((o) => o.id === highlight) ?? filtered[0] ?? null;

  const create = () => {
    if (!isSecured(app.store, companyId) && !roles.length) ensureRoles(app.store, companyId);
    nav.replace('security.role', {});
  };
  const open = (id: string) => nav.replace('security.role', { id });

  useKeys((k) => {
    const idx = current ? filtered.indexOf(current) : -1;
    switch (k.combo) {
      case 'Up':
        if (idx > 0) setHighlight(filtered[idx - 1]!.id);
        return true;
      case 'Down':
        if (idx < filtered.length - 1) setHighlight(filtered[idx + 1]!.id);
        return true;
      case 'Enter':
        if (current) open(current.id);
        else create();
        return true;
      case 'Alt+C':
        create();
        return true;
      case 'Backspace':
        setQuery((q) => q.slice(0, -1));
        return true;
      case 'Space':
        if (k.inInput) return false;
        setQuery((q) => `${q} `);
        setHighlight(null);
        return true;
      case 'Esc':
        if (!query) return false;
        setQuery('');
        setHighlight(null);
        return true;
    }
    if (k.char && !k.inInput) {
      setQuery((q) => q + k.char);
      setHighlight(null);
      return true;
    }
    return false;
  });

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
  ]);

  return (
    <div className="t-pick t-select-center" data-testid="t-role-pick">
      <PickBox heading="Name of User Role">
        <PickValue value={query} testId="t-role-query" />
      </PickBox>
      <ListPopup
        inline
        title="List of User Roles"
        options={filtered}
        highlightId={current?.id ?? null}
        onPick={open}
        onHover={setHighlight}
        onCreate={create}
        footer={roles.length ? undefined : 'Owner and Data Entry are created with Security Control.'}
      />
    </div>
  );
}

/* ------------------------------------------------------------ role form */

interface Line {
  key: string;
  access: Access | null;
  facility: string | null;
}

const blank = (): Line => ({ key: newId(), access: null, facility: null });

function withTrailing(lines: Line[]): Line[] {
  const out = lines.filter((l, i) => l.access || i === lines.length - 1);
  if (!out.length || out[out.length - 1]!.access) out.push(blank());
  return out;
}

function toLines(entries: readonly string[]): Line[] {
  return withTrailing(
    entries
      .map(parseEntry)
      .filter((e): e is NonNullable<typeof e> => Boolean(e))
      .map((e) => ({ key: newId(), access: e.access === 'use' ? 'all' : e.access, facility: e.facility })),
  );
}

function toEntries(lines: readonly Line[]): string[] {
  const out: string[] = [];
  for (const l of lines) {
    if (!l.access || !l.facility) continue;
    const e = entryOf(l.access, l.facility);
    if (!out.includes(e)) out.push(e);
  }
  return out;
}

const BASES = [
  { value: 'data-entry' as const, label: 'Data Entry' },
  { value: 'owner' as const, label: 'Owner' },
];

export function UserRoleForm({ params }: { params: { id?: string } }) {
  const app = useTally();
  useStoreVersion();
  const companyId = app.companyId!;
  const record = params.id ? app.store.get<'securityRole'>(params.id) : undefined;
  if (params.id && !record) return <div className="t-missing">This user role no longer exists.</div>;
  return <RoleEditor key={params.id ?? 'new'} companyId={companyId} record={record} />;
}

function RoleEditor({ companyId, record }: { companyId: string; record?: TallyRecord<'securityRole'> }) {
  const app = useTally();
  const nav = useNav();
  const initial: SecurityRole = record?.data ?? { name: '', base: 'data-entry', allow: [], disallow: [] };
  const isOwner = Boolean(initial.predefined && initial.base === 'owner');
  const [name, setName] = useState(initial.name);
  const [base, setBase] = useState<'owner' | 'data-entry'>(initial.base === 'owner' ? 'owner' : 'data-entry');
  const [backDays, setBackDays] = useState<number | null>(initial.backDays ?? null);
  const [logout, setLogout] = useState<number | null>(initial.autoLogoutMinutes ?? null);
  const [disallow, setDisallow] = useState<Line[]>(() => toLines(initial.disallow));
  const [allow, setAllow] = useState<Line[]>(() => toLines(initial.allow));
  const [dirty, setDirty] = useState(false);

  const voucherTypes = app.store.list(companyId, 'voucherType');
  const facilityOptions = useMemo<ListOption[]>(() => {
    const out: ListOption[] = [];
    let section = '';
    const push = (id: string, label: string, sec: string) => {
      if (sec !== section) {
        out.push({ id: `h:${sec}`, label: sec, header: true });
        section = sec;
      }
      out.push({ id, label });
    };
    push('vch:*', 'All Vouchers', 'Vouchers');
    for (const vt of [...voucherTypes].sort((a, b) => a.data.name.localeCompare(b.data.name)))
      push(`vch:${vt.id}`, vt.data.name, 'Vouchers');
    for (const f of FACILITIES) if (f.id !== 'vch:*') push(f.id, f.label, f.section);
    return out;
  }, [voucherTypes]);
  const facilityLabel = (id: string | null) =>
    id ? (facilityOptions.find((o) => o.id === id)?.label ?? 'Voucher type (deleted)') : '';

  const users = usersOf(app.store, companyId).filter((u) => u.data.roleId === record?.id);

  const deleteRole = async () => {
    if (!record || initial.predefined) {
      app.notify(
        initial.predefined ? 'A predefined user role cannot be deleted.' : 'Nothing to delete yet.',
        'error',
      );
      return;
    }
    if (users.length) {
      app.notify(`This user role is given to ${users.length} user(s); change their role first.`, 'error');
      return;
    }
    if (!(await app.confirm('Delete?', { defaultYes: false }))) return;
    const gone = { ...record, deleted: true };
    if (!canWrite(app, [gone])) return;
    app.store.putMany([gone]);
    app.notify(`User role ${initial.name} deleted.`, 'success');
    nav.pop();
  };

  const removeLine = () => {
    const el = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-role-line]');
    const [which, key] = (el?.dataset.roleLine ?? '').split(':');
    if (!key) {
      app.notify('Move to a facility line to remove it (Ctrl+D).');
      return;
    }
    const setter = which === 'allow' ? setAllow : setDisallow;
    flushSync(() => {
      setter((s) => withTrailing(s.filter((l) => l.key !== key)));
      setDirty(true);
    });
  };

  useKeys((k) => {
    if (k.combo === 'Alt+D') {
      void deleteRole();
      return true;
    }
    if (k.combo === 'Ctrl+D' && !isOwner) {
      removeLine();
      return true;
    }
    return false;
  });

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Ctrl+A', label: 'Accept' },
    { key: 'Ctrl+D', label: 'Remove Line', disabled: isOwner },
    { key: 'Alt+D', label: 'Delete', disabled: !record || Boolean(initial.predefined) },
  ]);

  const accept = () => {
    if (isOwner) {
      nav.pop();
      return;
    }
    const trimmed = name.trim();
    if (!trimmed) {
      app.notify('Name of User Role cannot be empty.', 'error');
      return false;
    }
    const clash = rolesOf(app.store, companyId).find(
      (r) => r.id !== record?.id && r.data.name.trim().toLowerCase() === trimmed.toLowerCase(),
    );
    if (clash) {
      app.notify(`A user role named "${trimmed}" already exists.`, 'error');
      return false;
    }
    const data: SecurityRole = {
      ...initial,
      name: initial.predefined ? initial.name : trimmed,
      base: initial.predefined ? initial.base : base,
      disallow: toEntries(disallow),
      allow: toEntries(allow),
      backDays: backDays === null ? null : Math.max(0, Math.floor(backDays)),
      autoLogoutMinutes: logout && logout > 0 ? logout : undefined,
    };
    const rec: TallyRecord<'securityRole'> = record
      ? { ...record, data }
      : {
          id: newId(),
          companyId,
          kind: 'securityRole',
          data,
          deleted: false,
          updatedAt: new Date().toISOString(),
        };
    if (!canWrite(app, [rec])) return false;
    app.store.put(rec);
    app.notify(`User role ${data.name} ${record ? 'altered' : 'created'}.`, 'success');
    nav.pop();
  };

  const touch =
    <T,>(fn: (v: T) => void) =>
    (v: T) => {
      fn(v);
      setDirty(true);
    };

  return (
    <div className="t-sec-page" data-testid="t-role-form">
      <TForm onAccept={accept} dirty={dirty}>
        <div className="t-sec-heading">{record ? 'User Role Alteration' : 'User Role Creation'}</div>
        <TextInput
          label="Name of User Role"
          value={name}
          onChange={touch(setName)}
          maxLength={60}
          disabled={Boolean(initial.predefined)}
          skip={Boolean(initial.predefined)}
          required={!initial.predefined}
          testId="t-role-name"
        />
        {isOwner ? (
          <div className="t-sec-note" data-testid="t-role-owner">
            Owner has every right in this company (all vouchers, masters, reports, the Data menu, F11, F12 and
            Security Control). It cannot be altered.
          </div>
        ) : (
          <>
            {initial.predefined ? null : (
              <ChoiceInput
                label="Use Level for Security Settings"
                title="Security Levels"
                value={base}
                onChange={touch(setBase)}
                choices={BASES}
                testId="t-role-base"
              />
            )}
            <NumberInput
              label="Days allowed for back dated vouchers"
              value={backDays}
              onChange={touch(setBackDays)}
              decimals={0}
              min={0}
              testId="t-role-backdays"
            />
            <NumberInput
              label="Set Time for Auto Logout (in minutes)"
              value={logout}
              onChange={touch(setLogout)}
              decimals={2}
              min={0}
              testId="t-role-logout"
            />
            <div className="t-sec-lists">
              <FacilityGrid
                title="Disallow the following Facilities"
                which="disallow"
                lines={disallow}
                onChange={(fn) => {
                  setDisallow((s) => withTrailing(fn(s)));
                  setDirty(true);
                }}
                facilityOptions={facilityOptions}
                facilityLabel={facilityLabel}
              />
              <FacilityGrid
                title="Allow the following Facilities"
                which="allow"
                lines={allow}
                onChange={(fn) => {
                  setAllow((s) => withTrailing(fn(s)));
                  setDirty(true);
                }}
                facilityOptions={facilityOptions}
                facilityLabel={facilityLabel}
                last
              />
            </div>
            <div className="t-sec-rule" />
            <div className="t-sec-note">
              {base === 'data-entry'
                ? 'Based on Data Entry: vouchers and masters can be created but not altered or deleted; no financial statements, exports, Data menu, F11/F12 or Security Control — unless allowed here.'
                : 'Based on Owner: every right, except what is disallowed here.'}{' '}
              An exact facility (e.g. a voucher type) wins over its &quot;All …&quot; line. Cancelling a
              voucher needs the Delete right.{' '}
              {users.length ? `Users with this role: ${users.map((u) => u.data.name).join(', ')}.` : ''}
            </div>
          </>
        )}
      </TForm>
    </div>
  );
}

function FacilityGrid({
  title,
  which,
  lines,
  onChange,
  facilityOptions,
  facilityLabel,
  last = false,
}: {
  title: string;
  which: 'allow' | 'disallow';
  lines: Line[];
  onChange: (fn: (lines: Line[]) => Line[]) => void;
  facilityOptions: ListOption[];
  facilityLabel: (id: string | null) => string;
  last?: boolean;
}) {
  const form = useForm();
  const accessOptions = useMemo<ListOption[]>(
    () => ACCESS_CHOICES.map((a) => ({ id: a, label: ACCESS_LABELS[a] })),
    [],
  );
  const accessOptionsEnd = useMemo(() => withNone(accessOptions, '♦ End of List'), [accessOptions]);
  const patch = (key: string, p: Partial<Line>) =>
    onChange((s) => s.map((l) => (l.key === key ? { ...l, ...p } : l)));
  return (
    <div className="t-sec-grid t-sec-facility" data-testid={`t-role-${which}`}>
      <div className="t-sec-list-title">{title}</div>
      <div className="t-sec-grid-row is-caption">
        <span>Type of Access</span>
        <span>List of Facilities</span>
      </div>
      {lines.map((l, i) => {
        const isLast = i === lines.length - 1;
        const options = l.access ? filterByAccess(facilityOptions, l.access) : facilityOptions;
        return (
          <div className="t-sec-grid-row" key={l.key} data-role-line={`${which}:${l.key}`}>
            <SelectInput
              bare
              label="Type of Access"
              title="Type of Access"
              options={isLast ? accessOptionsEnd : accessOptions}
              value={l.access}
              emptyLabel={isLast ? '♦ End of List' : undefined}
              onChange={(id) => {
                if (!id) return;
                const access = id as Access;
                const keep = l.facility && accessesOf(l.facility).includes(access as Exclude<Access, 'use'>);
                patch(l.key, { access, facility: keep ? l.facility : null });
              }}
              afterPick={(id) => {
                if (id) return true;
                if (last) {
                  queueMicrotask(() => form?.accept(true));
                  return false;
                }
                return true;
              }}
              testId={`t-role-${which}-access-${i}`}
            />
            {l.access ? (
              <SelectInput
                bare
                label="List of Facilities"
                title="List of Facilities"
                options={options}
                value={l.facility}
                displayValue={facilityLabel(l.facility)}
                onChange={(id) => {
                  if (id && !id.startsWith('h:')) patch(l.key, { facility: id });
                }}
                required="Choose a facility"
                testId={`t-role-${which}-facility-${i}`}
              />
            ) : (
              <span />
            )}
          </div>
        );
      })}
    </div>
  );
}

function filterByAccess(options: ListOption[], access: Access): ListOption[] {
  if (access === 'all') return options;
  const out: ListOption[] = [];
  let header: ListOption | null = null;
  for (const o of options) {
    if (o.header) {
      header = o;
      continue;
    }
    if (!accessesOf(o.id).includes(access as Exclude<Access, 'use'>)) continue;
    if (header) {
      out.push(header);
      header = null;
    }
    out.push(o);
  }
  return out;
}
