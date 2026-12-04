'use client';

/**
 * Shared pieces of the books reports: the report header block, the bottom-bar
 * keys, a "List of …" pick dialog (F4 / Ctrl+J / Ctrl+H popups), period
 * keys (F2 / Alt+F2 / + / −), voucher actions (delete / cancel) and saved views.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { formatDate, formatPeriod } from '@/lib/tally/format';
import type { ISODate } from '@/lib/tally/types';
import { useNav, useTally, type TallyApp } from '../../core/app';
import { PRIORITY, useKeys } from '../../core/keys';
import type { ButtonDef } from '../../core/screens';
import { CloseButton } from '../../ui/Dialog';
import { changeDate, changePeriod } from '../../ui/Dialogs';
import { filterOptions, type ListOption } from '../../ui/ListPopup';
import { shiftPeriod } from './logic';
import './books.css';

/* ------------------------------------------------------------ header block */

/** "Day Book            For 30-Jan-24" block under the title strip. */
export function ReportHead({
  title,
  sub,
  right,
  rightSub,
}: {
  title: ReactNode;
  sub?: ReactNode;
  right?: ReactNode;
  rightSub?: ReactNode;
}) {
  return (
    <div className="t-rb-head">
      <div className="t-rb-head-left">
        <div className="t-rb-head-title">{title}</div>
        {sub ? <div className="t-rb-head-sub">{sub}</div> : null}
      </div>
      <div className="t-rb-head-right">
        {right ? <div className="t-rb-head-period">{right}</div> : null}
        {rightSub ? <div className="t-rb-head-sub">{rightSub}</div> : null}
      </div>
    </div>
  );
}

/** "For 1-Apr-26" for one day, else "1-Apr-26 to 31-Mar-27". */
export function periodText(from: ISODate, to: ISODate): string {
  return from === to ? `For ${formatDate(from)}` : formatPeriod(from, to);
}

/* --------------------------------------------------------------- bottom bar */

/**
 * Bottom-bar keys of voucher lists (Day Book, registers) for the Shell's bottom bar
 * (it has 7 screen slots: Q, Enter, Space, A, D, X, R). Duplicate / Insert /
 * Restore Line go to the right bar.
 */
export function voucherButtons(opts: { hasRow: boolean; hidden: number }): ButtonDef[] {
  const { hasRow, hidden } = opts;
  return [
    { key: 'Ctrl+Q', label: 'Quit', bar: 'bottom' },
    { key: 'Enter', label: 'Alter', bar: 'bottom', disabled: !hasRow },
    { key: 'Space', label: 'Select', bar: 'bottom', disabled: !hasRow },
    { key: 'Alt+A', label: 'Add Vch', bar: 'bottom' },
    { key: 'Alt+D', label: 'Delete', bar: 'bottom', disabled: !hasRow },
    { key: 'Alt+X', label: 'Cancel Vch', bar: 'bottom', disabled: !hasRow },
    { key: 'Ctrl+R', label: 'Remove Line', bar: 'bottom', disabled: !hasRow },
    { key: '-', label: '' },
    { key: 'Alt+2', label: 'Duplicate Vch', disabled: !hasRow },
    { key: 'Alt+I', label: 'Insert Vch', disabled: !hasRow },
    { key: 'Ctrl+U', label: 'Restore Line', disabled: hidden === 0 },
  ];
}

/** Bottom-bar keys of summary reports (no voucher actions). */
export function summaryButtons(opts: { hasRow: boolean; hidden: number; enterLabel?: string }): ButtonDef[] {
  return [
    { key: 'Ctrl+Q', label: 'Quit', bar: 'bottom' },
    { key: 'Enter', label: opts.enterLabel ?? 'Display', bar: 'bottom', disabled: !opts.hasRow },
    { key: 'Space', label: 'Select', bar: 'bottom', disabled: !opts.hasRow },
    { key: 'Ctrl+R', label: 'Remove Line', bar: 'bottom', disabled: !opts.hasRow },
    { key: 'Ctrl+U', label: 'Restore Line', bar: 'bottom', disabled: opts.hidden === 0 },
    { key: 'Alt+U', label: 'Restore All', bar: 'bottom', disabled: opts.hidden === 0 },
  ];
}

/* ------------------------------------------------------------ pick dialog */

export interface PickOption extends ListOption {
  /** Shortcut hint shown on the right (e.g. "F8"). */
  hint?: string;
}

/**
 * The boxed "heading + amber input + List of …" popup (Exception Reports, Change
 * Voucher Type, Change View). Type to filter, Up/Down, Enter picks, Esc closes.
 */
export function PickListDialog({
  heading,
  company,
  listTitle,
  options,
  moreOptions,
  initialId,
  onDone,
  testId,
}: {
  heading: string;
  company?: string;
  listTitle: string;
  options: PickOption[];
  /** "Show More" switches to this list ("Show Less" back). */
  moreOptions?: PickOption[];
  initialId?: string | null;
  onDone: (id: string | undefined) => void;
  testId?: string;
}) {
  const [query, setQuery] = useState('');
  const [more, setMore] = useState(false);
  const base = more && moreOptions ? moreOptions : options;
  const filtered = useMemo(
    () => (filterOptions(base, query) as PickOption[]).filter((o) => !o.header || !query.trim()),
    [base, query],
  );
  const selectable = useMemo(() => filtered.filter((o) => !o.header), [filtered]);
  const toggleId = '__toggle_more__';
  const all: PickOption[] = useMemo(
    () =>
      moreOptions
        ? [{ id: toggleId, label: more ? 'Show Less' : 'Show More', special: true }, ...selectable]
        : selectable,
    [moreOptions, more, selectable],
  );
  const [cursorId, setCursorId] = useState<string | null>(initialId ?? null);
  const cursorIndex = Math.max(
    0,
    all.findIndex((o) => o.id === cursorId),
  );
  const firstReal = all.findIndex((o) => o.id !== toggleId);
  const index = cursorId && all.some((o) => o.id === cursorId) ? cursorIndex : firstReal >= 0 ? firstReal : 0;
  const current = all[index];

  const pick = (id: string | undefined) => {
    if (id === toggleId) {
      setMore((m) => !m);
      setCursorId(null);
      return;
    }
    onDone(id);
  };

  useKeys(
    (k) => {
      switch (k.combo) {
        case 'Esc':
          onDone(undefined);
          return true;
        case 'Up':
          if (all.length) setCursorId(all[Math.max(0, index - 1)]!.id);
          return true;
        case 'Down':
          if (all.length) setCursorId(all[Math.min(all.length - 1, index + 1)]!.id);
          return true;
        case 'PageUp':
        case 'Home':
          if (all.length) setCursorId(all[0]!.id);
          return true;
        case 'PageDown':
        case 'End':
          if (all.length) setCursorId(all[all.length - 1]!.id);
          return true;
        case 'Enter':
          if (current) pick(current.id);
          return true;
        case 'Ctrl+A':
          if (current) pick(current.id);
          return true;
      }
      return false;
    },
    { modal: true, priority: PRIORITY.dialog },
  );

  return (
    <div className="t-dialog-backdrop t-rb-pick-backdrop">
      <div
        className="t-rb-pick"
        role="dialog"
        aria-modal="true"
        aria-label={heading}
        data-testid={testId ?? 't-rb-pick'}
      >
        {company ? <div className="t-rb-pick-company">{company}</div> : null}
        <div className="t-rb-pick-box">
          <div className="t-rb-pick-heading">
            <span>{heading}</span>
            <CloseButton onClick={() => onDone(undefined)} />
          </div>
          <input
            className="t-input t-rb-pick-input"
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCursorId(null);
            }}
            aria-label={heading}
          />
        </div>
        <div className="t-rb-pick-list" role="listbox" aria-label={listTitle}>
          <div className="t-rb-pick-title">{listTitle}</div>
          <div className="t-rb-pick-items">
            {(query.trim() ? all : moreOptions ? [all[0]!, ...filtered] : filtered).map((o, i) =>
              o.header ? (
                <div key={`h${o.id}${i}`} className="t-list-header">
                  {o.label}
                </div>
              ) : (
                <div
                  key={o.id}
                  role="option"
                  aria-selected={o === current}
                  className={`t-list-item ${o === current ? 'is-active' : ''} ${o.special ? 'is-special t-rb-pick-action' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setCursorId(o.id)}
                  onClick={() => pick(o.id)}
                >
                  <span className="t-list-label">{o.label}</span>
                  {o.hint || o.sub ? <span className="t-list-sub">{o.hint ?? o.sub}</span> : null}
                </div>
              ),
            )}
            {all.length === 0 ? <div className="t-list-empty">No matching entries</div> : null}
          </div>
        </div>
      </div>
    </div>
  );
}

export function pickFromList(
  app: TallyApp,
  props: Omit<Parameters<typeof PickListDialog>[0], 'onDone'>,
): Promise<string | undefined> {
  return app.openDialog<string>((close) => <PickListDialog {...props} onDone={(id) => close(id)} />);
}

/* ---------------------------------------------------------- period keys */

export type PeriodMode = 'day' | 'period' | 'date';

/**
 * F2 / Alt+F2 / + / − for a report's own period. 'day' (Day Book): F2 picks one
 * date, Alt+F2 a period. 'period': both open Change Period. 'date' (as-on
 * reports): both change the single date.
 */
export function usePeriodKeys(
  period: { from: ISODate; to: ISODate },
  setPeriod: (p: { from: ISODate; to: ISODate }) => void,
  mode: PeriodMode,
  opts: { active?: boolean } = {},
) {
  const app = useTally();
  useKeys(
    (k) => {
      if (k.inInput) return false;
      switch (k.combo) {
        case 'F2':
          if (mode === 'period') {
            void changePeriod(app, period.from, period.to).then((p) => p && setPeriod(p));
          } else {
            void changeDate(app, period.to).then(
              (d) => d && setPeriod(mode === 'date' ? { from: period.from, to: d } : { from: d, to: d }),
            );
          }
          return true;
        case 'Alt+F2':
          if (mode === 'date') {
            void changeDate(app, period.to).then((d) => d && setPeriod({ from: period.from, to: d }));
          } else {
            void changePeriod(app, period.from, period.to).then((p) => p && setPeriod(p));
          }
          return true;
        case '+':
        case '=':
        case '-': {
          const dir = k.combo === '-' ? -1 : 1;
          if (mode === 'date') {
            const next = shiftPeriod(period.to, period.to, dir);
            setPeriod({ from: period.from, to: next.to });
          } else setPeriod(shiftPeriod(period.from, period.to, dir));
          return true;
        }
      }
      return false;
    },
    { active: opts.active },
  );
}

/** Ctrl+Q closes a report (like Esc); Esc itself is left to the Shell unless `onEsc` handles it. */
export function useReportQuit(onEsc?: () => boolean) {
  const nav = useNav();
  useKeys((k) => {
    if (k.combo === 'Ctrl+Q') {
      nav.pop();
      return true;
    }
    if (k.combo === 'Esc' && onEsc) return onEsc();
    return false;
  });
}

/* ----------------------------------------------------------- hide / mark */

/** Ctrl+R / Ctrl+U / Alt+U hidden lines and Space-marked lines of a report. */
export function useLineState() {
  const [hidden, setHidden] = useState<string[]>([]);
  const [marked, setMarked] = useState<ReadonlySet<string>>(() => new Set());
  const hiddenSet = useMemo(() => new Set(hidden), [hidden]);
  return {
    hidden: hiddenSet,
    hiddenCount: hidden.length,
    marked,
    toggleMark(key: string) {
      setMarked((m) => {
        const next = new Set(m);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
    },
    setMarked,
    clearMarks() {
      setMarked(new Set());
    },
    hide(keys: string[]) {
      if (keys.length) setHidden((h) => [...h, ...keys.filter((k) => !h.includes(k))]);
      setMarked(new Set());
    },
    restoreLast() {
      setHidden((h) => h.slice(0, -1));
    },
    restoreAll() {
      setHidden([]);
    },
  };
}

/** Handle Space-select related and hide/restore keys; returns true when handled. */
export function handleLineKeys(
  combo: string,
  rowKey: string | null,
  lines: ReturnType<typeof useLineState>,
  allKeys: () => string[],
): boolean {
  switch (combo) {
    case 'Ctrl+R': {
      const keys = lines.marked.size ? [...lines.marked] : rowKey ? [rowKey] : [];
      lines.hide(keys);
      return true;
    }
    case 'Ctrl+U':
      lines.restoreLast();
      return true;
    case 'Alt+U':
      lines.restoreAll();
      return true;
    case 'Ctrl+Space': {
      const keys = allKeys();
      lines.setMarked(lines.marked.size >= keys.length ? new Set() : new Set(keys));
      return true;
    }
    case 'Ctrl+Alt+I': {
      const keys = allKeys();
      lines.setMarked(new Set(keys.filter((k) => !lines.marked.has(k))));
      return true;
    }
  }
  return false;
}

/* --------------------------------------------------------- voucher actions */

export async function deleteVouchers(app: TallyApp, ids: string[]): Promise<boolean> {
  if (!ids.length) return false;
  const yes = await app.confirm(ids.length > 1 ? `Delete ${ids.length} vouchers?` : 'Delete?', {
    defaultYes: false,
  });
  if (!yes) return false;
  const doomed = ids
    .map((id) => app.store.get<'voucher'>(id))
    .filter((r): r is NonNullable<typeof r> => Boolean(r));
  app.store.putMany(doomed.map((r) => ({ ...r, deleted: true })));
  app.notify(doomed.length > 1 ? `${doomed.length} vouchers deleted.` : 'Voucher deleted.', 'success');
  return true;
}

export async function cancelVouchers(app: TallyApp, ids: string[]): Promise<boolean> {
  const live = ids
    .map((id) => app.store.get<'voucher'>(id))
    .filter((r): r is NonNullable<typeof r> => Boolean(r) && !r!.data.isCancelled);
  if (!live.length) return false;
  const yes = await app.confirm(live.length > 1 ? `Cancel ${live.length} vouchers?` : 'Cancel Voucher?', {
    defaultYes: false,
  });
  if (!yes) return false;
  const now = new Date().toISOString();
  app.store.putMany(live.map((r) => ({ ...r, data: { ...r.data, isCancelled: true, alteredAt: now } })));
  app.notify(live.length > 1 ? `${live.length} vouchers cancelled.` : 'Voucher cancelled.', 'success');
  return true;
}

/* -------------------------------------------------------------- saved view */

const VIEW_KEY = 'tally-books-views';

/** Read a saved view (Ctrl+L) for a report; defaults when none / storage blocked. */
export function readView<T extends object>(id: string, defaults: T): T {
  try {
    const all = JSON.parse(localStorage.getItem(VIEW_KEY) ?? '{}') as Record<string, Partial<T>>;
    return { ...defaults, ...(all[id] ?? {}) };
  } catch {
    return defaults;
  }
}

export function saveView<T extends object>(app: TallyApp, id: string, view: T): void {
  try {
    const all = JSON.parse(localStorage.getItem(VIEW_KEY) ?? '{}') as Record<string, T>;
    all[id] = view;
    localStorage.setItem(VIEW_KEY, JSON.stringify(all));
    app.notify('View saved.', 'success');
  } catch {
    app.notify('Could not save the view in this browser.', 'error');
  }
}

/* ------------------------------------------------------------- utilities */

/** Name text shown in the report header for single-date reports. */
export function asOnText(date: ISODate): string {
  return `As on ${formatDate(date)}`;
}
