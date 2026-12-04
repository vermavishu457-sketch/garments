'use client';

/**
 * Shared pieces of the TDS / TCS area: master kinds, predefined-master seeding (F11),
 * option lists, the master form shell (screen chrome or "(Secondary)" dialog) and delete.
 */
import '../masters/masters.css';
import { useCallback, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { Books } from '@/lib/tally/engine/books';
import { TCS_NATURE_SEEDS, TDS_NATURE_SEEDS, type StatTax } from '@/lib/tally/engine/tds';
import { newId } from '@/lib/tally/ids';
import { makeRecord, type TallyStore } from '@/lib/tally/store/store';
import type { CompanyFeatures, KindData, TallyRecord } from '@/lib/tally/types';
import { useButtons, useNav, useTally, type TallyApp } from '../../core/app';
import { keyDispatcher, useKeys } from '../../core/keys';
import { AlertBox, CloseButton } from '../../ui/Dialog';
import type { ListOption } from '../../ui/ListPopup';
import type { MasterHost } from '../masters/common';

export type StatKind = 'tdsNature' | 'tcsNature';
export const STAT_KINDS: readonly StatKind[] = ['tdsNature', 'tcsNature'];

export const STAT_KIND_INFO: Record<
  StatKind,
  { tax: StatTax; label: string; plural: string; list: string; keywords: string }
> = {
  tdsNature: {
    tax: 'TDS',
    label: 'TDS Nature of Payment',
    plural: 'TDS Nature of Payments',
    list: 'List of TDS Nature of Payments',
    keywords: 'tds section 194c 194j 194h 194i 194q tax deducted at source',
  },
  tcsNature: {
    tax: 'TCS',
    label: 'TCS Nature of Goods',
    plural: 'TCS Nature of Goods',
    list: 'List of TCS Nature of Goods',
    keywords: 'tcs section 206c scrap tax collected at source',
  },
};

export const NOT_APPLICABLE = '♦ Not Applicable';
export const ANY = '♦ Any';
export const NONE_ID = '__none__';

/**
 * Predefined TDS / TCS masters to add when the feature is switched on and the company has none of
 * that kind yet (TallyPrime fills "TDS Nature of Payment" the same way). Returns the new records.
 */
export function seedStatRecords(
  store: TallyStore,
  companyId: string,
  features: Pick<CompanyFeatures, 'tds' | 'tcs'>,
): TallyRecord[] {
  const out: TallyRecord[] = [];
  if (features.tds && store.list(companyId, 'tdsNature').length === 0)
    for (const n of TDS_NATURE_SEEDS) out.push(makeRecord(companyId, 'tdsNature', { ...n }, newId()));
  if (features.tcs && store.list(companyId, 'tcsNature').length === 0)
    for (const n of TCS_NATURE_SEEDS) out.push(makeRecord(companyId, 'tcsNature', { ...n }, newId()));
  return out;
}

/** "List of TDS Nature of Payments" options (active ones; `keep` stays listed even when inactive). */
export function natureOptions(books: Books, tax: StatTax, keep?: string | null): ListOption[] {
  const map = tax === 'TDS' ? books.tdsNatures : books.tcsNatures;
  return [...map.values()]
    .filter((r) => !r.data.inactive || r.id === keep)
    .sort((a, b) => a.data.section.localeCompare(b.data.section) || a.data.name.localeCompare(b.data.name))
    .map((r) => ({ id: r.id, label: r.data.name, sub: r.data.section }));
}

/** "Payment to Contractors (194C)". */
export function natureLabel(books: Books, tax: StatTax, id: string | undefined | null): string {
  if (!id) return '';
  const n = tax === 'TDS' ? books.tdsNatures.get(id)?.data : books.tcsNatures.get(id)?.data;
  return n ? `${n.name} (${n.section})` : '';
}

export function statTitle(kind: StatKind, host: Pick<MasterHost, 'mode' | 'dialog'>): string {
  const action = host.mode === 'create' ? 'Creation' : host.mode === 'alter' ? 'Alteration' : 'Display';
  return `${STAT_KIND_INFO[kind].label} ${action}${host.dialog ? ' (Secondary)' : ''}`;
}

/* ------------------------------------------------------------------ state */

export function useStatMaster<K extends StatKind>(kind: K, id: string | undefined, init: () => KindData[K]) {
  const app = useTally();
  const [data, setData] = useState<KindData[K]>(() => {
    const existing = id ? app.store.get<K>(id) : undefined;
    return existing ? existing.data : init();
  });
  const [dirty, setDirty] = useState(false);
  const set = useCallback(<F extends keyof KindData[K]>(field: F, value: KindData[K][F]) => {
    setData((d) => ({ ...d, [field]: value }));
    setDirty(true);
  }, []);
  const save = useCallback(
    (next: KindData[K]): string => {
      const existing = id ? app.store.get<K>(id) : undefined;
      const record: TallyRecord<K> = existing
        ? { ...existing, data: next }
        : makeRecord(app.companyId!, kind, next, newId());
      app.store.put(record);
      app.notify(
        `${STAT_KIND_INFO[kind].label} "${next.name}" ${existing ? 'altered' : 'created'}.`,
        'success',
      );
      return record.id;
    },
    [app, id, kind],
  );
  return { data, set, dirty, save };
}

/* ----------------------------------------------------------------- delete */

/** Why a nature cannot be deleted (ledgers use it), or null. */
export function statDeleteBlocker(app: TallyApp, kind: StatKind, id: string): string | null {
  if (!app.companyId) return null;
  const field = kind === 'tdsNature' ? 'tdsNatureId' : 'tcsNatureId';
  const used = app.store.list(app.companyId, 'ledger').find((l) => l.data[field] === id);
  if (used) return `Cannot delete: ledger "${used.data.name}" uses this ${STAT_KIND_INFO[kind].label}.`;
  return null;
}

export async function deleteStatMaster(app: TallyApp, kind: StatKind, id: string): Promise<boolean> {
  const blocker = statDeleteBlocker(app, kind, id);
  if (blocker) {
    await app.openDialog((close) => <AlertBox message={blocker} onClose={() => close()} />);
    return false;
  }
  const rec = app.store.get<StatKind>(id);
  if (!(await app.confirm('Delete?', { defaultYes: false }))) return false;
  app.store.remove(id);
  app.notify(`${STAT_KIND_INFO[kind].label} "${rec?.data.name ?? ''}" deleted.`, 'success');
  return true;
}

function orderedIds(app: TallyApp, kind: StatKind): string[] {
  if (!app.companyId) return [];
  return app.store
    .list(app.companyId, kind)
    .map((r) => ({ id: r.id, n: r.data.name }))
    .sort((a, b) => a.n.localeCompare(b.n))
    .map((x) => x.id);
}

/* ------------------------------------------------------------------ shell */

function ScreenChrome({
  kind,
  host,
  id,
  dirty,
}: {
  kind: StatKind;
  host: MasterHost;
  id?: string;
  dirty: boolean;
}) {
  const app = useTally();
  const nav = useNav();
  const canDelete = host.mode === 'alter' && Boolean(id);
  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'F10', label: 'Other Masters' },
    { key: '-', label: '' },
    ...(host.mode !== 'create'
      ? [
          { key: 'PageUp', label: 'Previous' },
          { key: 'PageDown', label: 'Next' },
        ]
      : []),
    ...(canDelete ? [{ key: 'Alt+D', label: 'Delete' }] : []),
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
        void deleteStatMaster(app, kind, id).then((deleted) => deleted && nav.pop());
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

/** Frame of a TDS / TCS master form: screen chrome, or the "(Secondary)" dialog box (Alt+C). */
export function StatShell({
  kind,
  host,
  id,
  dirty,
  testId,
  children,
}: {
  kind: StatKind;
  host: MasterHost;
  id?: string;
  dirty: boolean;
  testId?: string;
  children: ReactNode;
}) {
  const body = (
    <div
      className={`t-mform ${host.mode === 'display' ? 'is-display' : ''}`}
      data-testid={testId}
      data-mode={host.mode}
    >
      {children}
    </div>
  );
  if (!host.dialog) {
    return (
      <>
        <ScreenChrome kind={kind} host={host} id={id} dirty={dirty} />
        {body}
      </>
    );
  }
  const title = statTitle(kind, host);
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

/* ------------------------------------------------------------- phone width */

const NARROW = '(max-width: 760px)';
function subscribeNarrow(cb: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => undefined;
  const m = window.matchMedia(NARROW);
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
}

/** True on a phone-width window (the app's 760px breakpoint): reports keep their main columns only. */
export function useNarrow(): boolean {
  return useSyncExternalStore(
    subscribeNarrow,
    () => typeof window !== 'undefined' && Boolean(window.matchMedia?.(NARROW).matches),
    () => false,
  );
}

/** The columns to show: all of them, or on a phone only `keep` (so nothing runs off the screen). */
export function fitColumns<C extends { key: string }>(
  columns: C[],
  narrow: boolean,
  keep: readonly string[],
): C[] {
  return narrow ? columns.filter((c) => keep.includes(c.key)) : columns;
}
