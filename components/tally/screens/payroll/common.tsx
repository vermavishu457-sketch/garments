'use client';

/**
 * Shared pieces of the payroll area: master kinds, the form shell (screen chrome
 * or "(Secondary)" dialog), form state, option lists and delete.
 *
 * Forms take the same props as the accounting master forms (MasterFormProps), so
 * they plug into registerMasterDialog / openMasterCreateDialog (Alt+C anywhere).
 */
import '../masters/masters.css';
import './payroll.css';
import { useCallback, useState, type ReactNode } from 'react';
import { getPayroll, payrollDeleteBlocker, type Payroll } from '@/lib/tally/engine/payroll';
import { getBooks } from '@/lib/tally/engine/books';
import { newId } from '@/lib/tally/ids';
import { makeRecord } from '@/lib/tally/store/store';
import type { KindData, TallyRecord } from '@/lib/tally/types';
import { useButtons, useNav, useStoreVersion, useTally, type TallyApp } from '../../core/app';
import { keyDispatcher, useKeys } from '../../core/keys';
import type { ButtonDef } from '../../core/screens';
import { AlertBox, CloseButton } from '../../ui/Dialog';
import type { ListOption } from '../../ui/ListPopup';
import type { MasterHost } from '../masters/common';
import { useEditLogButton } from '../edit-log/EditLogButton';
import { canRemove } from '../security/ui';

export type PayrollKind = 'employeeGroup' | 'employee' | 'payHead' | 'attendanceType';

export const PAYROLL_KINDS: readonly PayrollKind[] = [
  'employeeGroup',
  'employee',
  'payHead',
  'attendanceType',
];

export const PAYROLL_KIND_INFO: Record<
  PayrollKind,
  { label: string; plural: string; list: string; keywords: string }
> = {
  employeeGroup: {
    label: 'Employee Group',
    plural: 'Employee Groups',
    list: 'List of Employee Groups',
    keywords: 'payroll staff category department',
  },
  employee: {
    label: 'Employee',
    plural: 'Employees',
    list: 'List of Employees',
    keywords: 'payroll staff worker salary',
  },
  payHead: {
    label: 'Pay Head',
    plural: 'Pay Heads',
    list: 'List of Pay Heads',
    keywords: 'payroll salary earning deduction basic hra pf',
  },
  attendanceType: {
    label: 'Attendance/Production Type',
    plural: 'Attendance/Production Types',
    list: 'List of Attendance/Production Types',
    keywords: 'payroll attendance leave present absent production',
  },
};

export const PRIMARY_LABEL = '♦ Primary';
export const NOT_APPLICABLE = '♦ Not Applicable';
export const END_OF_LIST = '♦ End of List';

/** Payroll masters of the open company (stable object until a payroll kind changes). */
export function usePayroll(): Payroll {
  const app = useTally();
  useStoreVersion();
  return getPayroll(app.store, app.companyId!);
}

export function payrollTitle(kind: PayrollKind, host: Pick<MasterHost, 'mode' | 'dialog'>): string {
  const action = host.mode === 'create' ? 'Creation' : host.mode === 'alter' ? 'Alteration' : 'Display';
  return `${PAYROLL_KIND_INFO[kind].label} ${action}${host.dialog ? ' (Secondary)' : ''}`;
}

/* ------------------------------------------------------------------ state */

export function usePayrollMaster<K extends PayrollKind>(
  kind: K,
  id: string | undefined,
  init: () => KindData[K],
) {
  const app = useTally();
  const [data, setData] = useState<KindData[K]>(() => {
    const existing = id ? app.store.get<K>(id) : undefined;
    return existing ? existing.data : init();
  });
  const [dirty, setDirty] = useState(false);
  const patch = useCallback((p: Partial<KindData[K]>) => {
    setData((d) => ({ ...d, ...p }));
    setDirty(true);
  }, []);
  const set = useCallback(<F extends keyof KindData[K]>(field: F, value: KindData[K][F]) => {
    setData((d) => ({ ...d, [field]: value }));
    setDirty(true);
  }, []);
  /** Write the record (plus any related records, e.g. a pay head's ledger); returns its id. */
  const save = useCallback(
    (next: KindData[K], extra: TallyRecord[] = [], recordId?: string): string => {
      const existing = id ? app.store.get<K>(id) : undefined;
      const record: TallyRecord<K> = existing
        ? { ...existing, data: next }
        : makeRecord(app.companyId!, kind, next, recordId ?? newId());
      app.store.putMany([...extra, record]);
      app.notify(
        `${PAYROLL_KIND_INFO[kind].label} "${(next as { name: string }).name}" ${existing ? 'altered' : 'created'}.`,
        'success',
      );
      return record.id;
    },
    [app, id, kind],
  );
  return { data, setData, patch, set, dirty, save };
}

/* ----------------------------------------------------------------- delete */

export async function deletePayrollMaster(app: TallyApp, kind: PayrollKind, id: string): Promise<boolean> {
  if (!app.companyId) return false;
  const books = getBooks(app.store, app.companyId);
  const blocker = payrollDeleteBlocker(app.store, books, kind, id);
  if (blocker) {
    await app.openDialog((close) => <AlertBox message={blocker} onClose={() => close()} />);
    return false;
  }
  const rec = app.store.get(id);
  if (!canRemove(app, rec)) return false; // security: Access Denied
  if (!(await app.confirm('Delete?', { defaultYes: false }))) return false;
  app.store.remove(id);
  app.notify(
    `${PAYROLL_KIND_INFO[kind].label} "${(rec?.data as { name?: string } | undefined)?.name ?? ''}" deleted.`,
    'success',
  );
  return true;
}

function orderedIds(app: TallyApp, kind: PayrollKind): string[] {
  if (!app.companyId) return [];
  return app.store
    .list(app.companyId, kind)
    .map((r) => ({ id: r.id, n: (r.data as { name: string }).name }))
    .sort((a, b) => a.n.localeCompare(b.n))
    .map((x) => x.id);
}

/* ------------------------------------------------------------------ shell */

function ScreenChrome({
  kind,
  host,
  id,
  dirty,
  extraButtons,
}: {
  kind: PayrollKind;
  host: MasterHost;
  id?: string;
  dirty: boolean;
  extraButtons?: ButtonDef[];
}) {
  const app = useTally();
  const nav = useNav();
  const canDelete = host.mode === 'alter' && Boolean(id);
  // Alt+Q: Edit Log of the master being altered (edit-log area).
  const editLogButtons = useEditLogButton(host.mode === 'alter' && !host.dialog ? id : null);
  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'F10', label: 'Other Masters' },
    { key: '-', label: '' },
    ...(extraButtons ?? []),
    ...(host.mode !== 'create'
      ? [
          { key: 'PageUp', label: 'Previous' },
          { key: 'PageDown', label: 'Next' },
        ]
      : []),
    ...(canDelete ? [{ key: 'Alt+D', label: 'Delete' }] : []),
    ...editLogButtons,
    ...(host.mode === 'display' && id ? [{ key: 'Ctrl+Enter', label: 'Alter' }] : []),
    ...(host.mode !== 'display' ? [{ key: 'Ctrl+A', label: 'Accept' }] : []),
  ]);
  const leave = async (go: () => void) => {
    if (dirty && !(await app.confirm('Quit?', { defaultYes: true }))) return;
    go();
  };
  useKeys((k) => {
    switch (k.combo) {
      case 'Alt+D':
        if (!canDelete || !id) return false;
        void deletePayrollMaster(app, kind, id).then((deleted) => deleted && nav.pop());
        return true;
      case 'F10':
        void leave(() => nav.replace(host.mode === 'create' ? 'masters.create' : 'masters.alter'));
        return true;
      case 'Ctrl+Enter':
        if (host.mode !== 'display' || !id) return false;
        nav.replace(`${kind}.alter`, { id });
        return true;
      case 'PageUp':
      case 'PageDown': {
        if (host.mode === 'create' || !id) return false;
        const ids = orderedIds(app, kind);
        const next = ids[ids.indexOf(id) + (k.combo === 'PageUp' ? -1 : 1)];
        if (!next) {
          app.notify(k.combo === 'PageUp' ? 'This is the first master.' : 'This is the last master.');
          return true;
        }
        void leave(() => nav.replace(`${kind}.${host.mode}`, { id: next }));
        return true;
      }
    }
    return false;
  });
  return null;
}

/** Frame of a payroll master form: screen chrome, or the "(Secondary)" dialog box. */
export function PayrollShell({
  kind,
  host,
  id,
  dirty,
  testId,
  extraButtons,
  children,
}: {
  kind: PayrollKind;
  host: MasterHost;
  id?: string;
  dirty: boolean;
  testId?: string;
  extraButtons?: ButtonDef[];
  children: ReactNode;
}) {
  const body = (
    <div
      className={`t-mform t-pr-form ${host.mode === 'display' ? 'is-display' : ''}`}
      data-testid={testId}
      data-mode={host.mode}
    >
      {children}
    </div>
  );
  if (!host.dialog) {
    return (
      <>
        <ScreenChrome kind={kind} host={host} id={id} dirty={dirty} extraButtons={extraButtons} />
        {body}
      </>
    );
  }
  const title = payrollTitle(kind, host);
  return (
    <div className="t-mdlg-backdrop">
      <div
        className="t-mdlg"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid="t-master-dialog"
      >
        <div className="t-mdlg-title">
          {title}
          <CloseButton onClick={() => keyDispatcher.press('Esc')} />
        </div>
        <div className="t-mdlg-body">{body}</div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- options */

/** Duplicate-name message among records of a kind (case-insensitive). */
export function duplicateName(records: readonly TallyRecord[], name: string, id?: string): string | null {
  const n = name.trim().toLowerCase();
  if (!n) return null;
  const clash = records.find(
    (r) => r.id !== id && ((r.data as { name?: string }).name ?? '').trim().toLowerCase() === n,
  );
  return clash ? `"${name.trim()}" already exists` : null;
}

/** Ids of a record and everything below it in a parent tree. */
export function subtreeIds(
  records: readonly TallyRecord[],
  rootId: string | undefined,
  parentOf: (r: TallyRecord) => string | null | undefined,
): Set<string> {
  const out = new Set<string>();
  if (!rootId) return out;
  out.add(rootId);
  let grew = true;
  while (grew) {
    grew = false;
    for (const r of records) {
      const p = parentOf(r);
      if (p && out.has(p) && !out.has(r.id)) {
        out.add(r.id);
        grew = true;
      }
    }
  }
  return out;
}

export function nameOptions(records: readonly TallyRecord[], exclude?: Set<string>): ListOption[] {
  return records
    .filter((r) => !exclude?.has(r.id))
    .map((r) => ({ id: r.id, label: (r.data as { name: string }).name }))
    .sort((a, b) => a.label.localeCompare(b.label));
}
