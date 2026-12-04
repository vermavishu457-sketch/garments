'use client';

/**
 * Shared pieces of the accounting master screens:
 *
 *  · MasterHost — where a form lives: a full screen (create / alter / display) or a
 *    "(Secondary)" dialog opened with Alt+C from a list. The form calls host.done(id)
 *    after saving and host.quit() on Esc.
 *  · MasterShell — screen chrome (right button bar, Alt+D delete, F10 other masters,
 *    PageUp/PageDown previous/next master) or the dialog frame.
 *  · useMasterState — form state + save into the store.
 *  · Option lists (List of Groups / Ledgers / …) memoised per Books version.
 *  · openMasterCreateDialog — registry-based so forms can open each other (Alt+C in
 *    "Under") without import cycles; quick-create.tsx registers every form.
 */
import './masters.css';
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import type { Books } from '@/lib/tally/engine/books';
import { newId } from '@/lib/tally/ids';
import { makeRecord } from '@/lib/tally/store/store';
import type { KindData, MasterKind, TallyRecord } from '@/lib/tally/types';
import { useButtons, useNav, useTally, type TallyApp } from '../../core/app';
import { keyDispatcher, PRIORITY, useKeys } from '../../core/keys';
import { AlertBox, CloseButton } from '../../ui/Dialog';
import type { ListOption } from '../../ui/ListPopup';
import { deleteBlocker, KIND_LABEL, nameOf, type AccountingMasterKind } from './logic';
import { useEditLogButton } from '../edit-log/EditLogButton';
import { canRemove } from '../security/ui';

export type MasterMode = 'create' | 'alter' | 'display';

export interface MasterHost {
  mode: MasterMode;
  /** Rendered as a "(Secondary)" dialog over another screen. */
  dialog: boolean;
  /** After a successful save (create or alter). */
  done(id: string): void;
  /** Esc / ✕ (after "Quit?" when the form is dirty). */
  quit(): void;
}

/** Props every accounting master form takes. */
export interface MasterFormProps {
  host: MasterHost;
  /** Record id (alter / display). */
  id?: string;
  /** Name typed in the list before Alt+C. */
  initialName?: string;
  /** Field defaults for a new master, e.g. { groupId } / { parentId }. */
  defaults?: Record<string, unknown>;
}

export type MasterForm = ComponentType<MasterFormProps>;

/* ---------------------------------------------------------------- titles */

export function masterTitle(kind: AccountingMasterKind, host: Pick<MasterHost, 'mode' | 'dialog'>): string {
  const label = KIND_LABEL[kind].one;
  const action = host.mode === 'create' ? 'Creation' : host.mode === 'alter' ? 'Alteration' : 'Display';
  return `${label} ${action}${host.dialog ? ' (Secondary)' : ''}`;
}

/* ------------------------------------------------------------------ state */

export function useMasterState<K extends AccountingMasterKind>(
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
  // Latest data for the "did it really change?" check (an unchanged value is not an edit).
  const latest = useRef(data);
  useLayoutEffect(() => {
    latest.current = data;
  });

  const patch = useCallback((p: Partial<KindData[K]>) => {
    const before = latest.current;
    const changed = (Object.keys(p) as (keyof KindData[K])[]).some((k) => !Object.is(before[k], p[k]));
    latest.current = { ...before, ...p };
    setData((d) => ({ ...d, ...p }));
    if (changed) setDirty(true);
  }, []);
  const set = useCallback(<F extends keyof KindData[K]>(field: F, value: KindData[K][F]) => {
    const changed = !Object.is(latest.current[field], value);
    latest.current = { ...latest.current, [field]: value };
    setData((d) => ({ ...d, [field]: value }));
    if (changed) setDirty(true);
  }, []);

  /** Write the record; returns its id. */
  const save = useCallback(
    (next: KindData[K]): string => {
      const existing = id ? app.store.get<K>(id) : undefined;
      const record: TallyRecord<K> = existing
        ? { ...existing, data: next }
        : makeRecord(app.companyId!, kind, next, newId());
      app.store.put(record);
      app.notify(
        `${KIND_LABEL[kind].one} "${nameOf(kind, next)}" ${existing ? 'altered' : 'created'}.`,
        'success',
      );
      return record.id;
    },
    [app, id, kind],
  );

  return { data, setData, patch, set, dirty, save };
}

/* ------------------------------------------------------------------ shell */

/** Ask "Cannot delete" or "Delete?" and remove the master. Resolves true when deleted. */
export async function deleteMaster(app: TallyApp, kind: AccountingMasterKind, id: string): Promise<boolean> {
  if (!app.companyId) return false;
  const blocker = deleteBlocker(app.store, app.companyId, kind, id);
  if (blocker) {
    await app.openDialog((close) => <AlertBox message={blocker} onClose={() => close()} />);
    return false;
  }
  const rec = app.store.get(id);
  if (!canRemove(app, rec)) return false; // security: Access Denied
  const yes = await app.confirm('Delete?', { defaultYes: false });
  if (!yes) return false;
  app.store.remove(id);
  app.notify(`${KIND_LABEL[kind].one} "${rec ? nameOf(kind, rec.data) : ''}" deleted.`, 'success');
  return true;
}

/** Records of a kind ordered by name (PageUp / PageDown order). */
function orderedIds(app: TallyApp, kind: AccountingMasterKind): string[] {
  if (!app.companyId) return [];
  return app.store
    .list(app.companyId, kind)
    .map((r) => ({ id: r.id, n: nameOf(kind, r.data) }))
    .sort((a, b) => a.n.localeCompare(b.n))
    .map((x) => x.id);
}

function ScreenChrome({
  kind,
  host,
  id,
  dirty,
}: {
  kind: AccountingMasterKind;
  host: MasterHost;
  id?: string;
  dirty: boolean;
}) {
  const app = useTally();
  const nav = useNav();
  const canDelete = host.mode === 'alter' && Boolean(id);
  // Alt+Q: Edit Log of the master being altered (edit-log area).
  const editLogButtons = useEditLogButton(host.mode === 'alter' ? id : null);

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
    ...editLogButtons,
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
        void deleteMaster(app, kind, id).then((deleted) => deleted && nav.pop());
        return true;
      case 'F10':
        void leave(() => nav.replace(host.mode === 'create' ? 'masters.create' : 'masters.alter'));
        return true;
      case 'PageUp':
      case 'PageDown': {
        if (host.mode === 'create' || !id) return false;
        const ids = orderedIds(app, kind);
        const i = ids.indexOf(id);
        const next = ids[i + (k.combo === 'PageUp' ? -1 : 1)];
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

/**
 * Frame of a master form. Screen: right button bar + keys. Dialog: the
 * "(Secondary)" box at the top-left over the dimmed screen, with ✕ (= Esc).
 */
export function MasterShell({
  kind,
  host,
  id,
  dirty,
  className = '',
  testId,
  children,
}: {
  kind: AccountingMasterKind;
  host: MasterHost;
  id?: string;
  dirty: boolean;
  className?: string;
  testId?: string;
  children: ReactNode;
}) {
  const body = (
    <div
      className={`t-mform ${host.mode === 'display' ? 'is-display' : ''} ${className}`}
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
  const title = masterTitle(kind, host);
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

/* ------------------------------------------------------- quick create */

const dialogForms = new Map<MasterKind, MasterForm>();

/** Register the creation form used by openMasterCreateDialog for a kind (other areas may add theirs). */
export function registerMasterDialog(kind: MasterKind, form: MasterForm): void {
  dialogForms.set(kind, form);
}

export function hasMasterDialog(kind: MasterKind): boolean {
  return dialogForms.has(kind);
}

/**
 * Open "<Master> Creation (Secondary)" in a dialog. Resolves with the new
 * record id, or undefined when the user quit (Esc).
 */
export function openMasterCreateDialog(
  app: TallyApp,
  kind: MasterKind,
  initialName?: string,
  defaults?: Record<string, unknown>,
): Promise<string | undefined> {
  const Form = dialogForms.get(kind);
  if (!Form) {
    app.notify(`Creating a ${kind} from here is not available yet.`, 'error');
    return Promise.resolve(undefined);
  }
  return app.openDialog<string>((close) => (
    <DialogHost Form={Form} initialName={initialName} defaults={defaults} close={close} />
  ));
}

function DialogHost({
  Form,
  initialName,
  defaults,
  close,
}: {
  Form: MasterForm;
  initialName?: string;
  defaults?: Record<string, unknown>;
  close: (result?: unknown) => void;
}) {
  const host = useMemo<MasterHost>(
    () => ({ mode: 'create', dialog: true, done: (id) => close(id), quit: () => close(undefined) }),
    [close],
  );
  return <Form host={host} initialName={initialName} defaults={defaults} />;
}

/** Wraps SelectInput's onCreate: Alt+C → secondary creation form → new id. */
export function useQuickCreate(kind: MasterKind, defaults?: () => Record<string, unknown> | undefined) {
  const app = useTally();
  return useCallback(
    (typed: string) => openMasterCreateDialog(app, kind, typed.trim() || undefined, defaults?.()),
    [app, kind, defaults],
  );
}

/* --------------------------------------------------------------- options */

export const NONE_ID = '__none__';
const ALIAS_PREFIX = 'alias:';

/** Map a picked option id back to the record id (alias rows point at their master). */
export function realId(optionId: string | null): string | null {
  if (!optionId) return null;
  return optionId.startsWith(ALIAS_PREFIX) ? optionId.slice(ALIAS_PREFIX.length) : optionId;
}

function withAliasRows<T extends { id: string; label: string; alias?: string }>(rows: T[]): ListOption[] {
  const out: ListOption[] = [];
  for (const r of rows) {
    out.push({ id: r.id, label: r.label });
    if (r.alias && r.alias.trim() && r.alias.trim().toLowerCase() !== r.label.toLowerCase()) {
      out.push({ id: `${ALIAS_PREFIX}${r.id}`, label: r.alias.trim(), sub: r.label });
    }
  }
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

/** "List of Groups" (with alias rows), optionally without some groups (self + descendants). */
export function groupOptions(books: Books, exclude?: Set<string>): ListOption[] {
  const rows = [...books.groups.values()]
    .filter((g) => !exclude?.has(g.id))
    .map((g) => ({ id: g.id, label: g.data.name, alias: g.data.alias }));
  return withAliasRows(rows);
}

/** "List of Ledger Accounts" (optionally only ledgers under some groups). */
export function ledgerOptions(books: Books, underGroups?: string[]): ListOption[] {
  const allowed = underGroups?.length
    ? new Set(
        underGroups.flatMap((name) => {
          const g = books.groupByName(name);
          return g ? books.ledgersUnder(g.id) : [];
        }),
      )
    : null;
  const rows = [...books.ledgers.values()]
    .filter((l) => !allowed || allowed.has(l.id))
    .map((l) => ({ id: l.id, label: l.data.name, alias: l.data.alias }));
  return withAliasRows(rows);
}

export function useGroupOptions(books: Books, exclude?: Set<string>): ListOption[] {
  return useMemo(() => groupOptions(books, exclude), [books, exclude]);
}

/** Parent of a group, in italics under the "Under" value ("(Current Liabilities)"). */
export function parentHint(books: Books, groupId: string | null): string {
  if (!groupId) return '';
  const g = books.groups.get(groupId);
  if (!g?.data.parentId) return g ? '(Primary)' : '';
  const p = books.groups.get(g.data.parentId);
  return p ? `(${p.data.name})` : '';
}

export const PRIMARY_LABEL = '♦ Primary';
export const NOT_APPLICABLE = '♦ Not Applicable';
export const END_OF_LIST = '♦ End of List';

/* ----------------------------------------------------------------- misc */

/** Keys that only work while a given input (by data-testid) has focus. */
export function useFieldKey(testId: string, handler: (combo: string) => boolean, active = true) {
  useKeys(
    (k) => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el.dataset.testid !== testId) return false;
      return handler(k.combo);
    },
    { priority: PRIORITY.field + 1, active },
  );
}
