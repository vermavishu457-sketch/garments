'use client';

/**
 * Common small dialogs: Change Date (F2), Change Period (Alt+F2), and the
 * "Go To / Switch To" search list (Alt+G / Ctrl+G, §3.21).
 */
import { useEffect, useMemo, useState } from 'react';
import { formatDate } from '@/lib/tally/format';
import type { ISODate } from '@/lib/tally/types';
import type { TallyApp } from '../core/app';
import { PRIORITY, useKeys } from '../core/keys';
import type { GotoEntry } from '../core/screens';
import { DialogFrame } from './Dialog';
import { DateInput, TForm } from './Form';
import { filterOptions, PickBox, useListView, type ListOption } from './ListPopup';

export function ChangeDateDialog({
  initial,
  title = 'Change Date',
  label = 'Date',
  onDone,
}: {
  initial: ISODate;
  title?: string;
  label?: string;
  onDone: (d: ISODate | undefined) => void;
}) {
  const [date, setDate] = useState<ISODate>(initial);
  return (
    <DialogFrame title={title} width={320} className="t-dialog-date" onClose={() => onDone(undefined)}>
      <TForm onAccept={() => onDone(date)} onQuit={() => onDone(undefined)} confirmAccept={false}>
        <DateInput
          label={label}
          value={date}
          onChange={setDate}
          reference={initial}
          labelWidth={60}
          testId="t-date-input"
        />
      </TForm>
    </DialogFrame>
  );
}

export function ChangePeriodDialog({
  from: initialFrom,
  to: initialTo,
  onDone,
}: {
  from: ISODate;
  to: ISODate;
  onDone: (p: { from: ISODate; to: ISODate } | undefined) => void;
}) {
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
  return (
    <DialogFrame
      title="Change Period"
      width={360}
      className="t-dialog-period"
      onClose={() => onDone(undefined)}
    >
      <TForm
        onAccept={() => {
          if (to < from) return false;
          onDone({ from, to });
        }}
        onQuit={() => onDone(undefined)}
        confirmAccept={false}
      >
        <DateInput
          label="From"
          value={from}
          onChange={setFrom}
          reference={initialFrom}
          labelWidth={60}
          testId="t-period-from"
        />
        <DateInput
          label="To"
          value={to}
          onChange={setTo}
          reference={initialTo}
          labelWidth={60}
          min={from}
          testId="t-period-to"
        />
      </TForm>
    </DialogFrame>
  );
}

export function changeDate(app: TallyApp, initial = app.date, title?: string): Promise<ISODate | undefined> {
  return app.openDialog<ISODate>((close) => (
    <ChangeDateDialog initial={initial} title={title} onDone={(d) => close(d)} />
  ));
}

export function changePeriod(app: TallyApp, from = app.period.from, to = app.period.to) {
  return app.openDialog<{ from: ISODate; to: ISODate }>((close) => (
    <ChangePeriodDialog from={from} to={to} onDone={(p) => close(p)} />
  ));
}

/* ------------------------------------------------------------------ Go To */

type GotoRow =
  | { kind: 'action'; id: string; label: string; entry?: GotoEntry }
  | { kind: 'group'; id: string; label: string; open: boolean }
  | { kind: 'item'; id: string; label: string; entry: GotoEntry; sub?: string };

/** Groups start collapsed in long lists (TallyPrime opens only the first, "Common Reports"). */
const COLLAPSE_AFTER = 40;

/**
 * Go To (Alt+G) / Switch To (Ctrl+G): a centred "Go To" box with an amber input
 * and the "List of Reports" under it. Typing filters across every group; Enter
 * opens; Enter / Alt+Enter on a group heading expands or collapses it; "Expand
 * All" opens every group. Esc clears the typed text, then closes.
 */
export function GotoDialog({
  title,
  entries,
  onDone,
  listTitle = 'List of Reports',
  common,
  commonTitle = 'Common Reports',
  shortcuts,
}: {
  title: string;
  entries: GotoEntry[];
  onDone: (entry: GotoEntry | undefined) => void;
  /** Title of the list under the box. */
  listTitle?: string;
  /** Labels of entries repeated in a first "Common Reports" group (in this order). Typing still lists each entry once. */
  common?: string[];
  commonTitle?: string;
  /** Right-aligned action rows above "Expand All" (e.g. Create Voucher / Create Master / Alter Master). */
  shortcuts?: GotoEntry[];
}) {
  const [query, setQuery] = useState('');
  const groups = useMemo(() => {
    const map = new Map<string, GotoEntry[]>();
    if (common?.length) {
      const picked = common
        .map((label) => entries.find((e) => e.label === label))
        .filter((e): e is GotoEntry => Boolean(e));
      if (picked.length) map.set(commonTitle, picked);
    }
    for (const e of entries) map.set(e.group, [...(map.get(e.group) ?? []), e]);
    return [...map.entries()];
  }, [entries, common, commonTitle]);
  const hasCommon = groups[0]?.[0] === commonTitle && Boolean(common?.length);
  const [open, setOpen] = useState<Set<string>>(() =>
    entries.length <= COLLAPSE_AFTER
      ? new Set(groups.map(([g]) => g))
      : new Set(groups.slice(0, 1).map(([g]) => g)),
  );
  const allOpen = groups.every(([g]) => open.has(g));

  const rows = useMemo<GotoRow[]>(() => {
    const q = query.trim().toLowerCase();
    if (q) {
      const items: (ListOption & { entry: GotoEntry })[] = [];
      groups.forEach(([, list], gi) => {
        if (gi === 0 && hasCommon) return; // the same entries are listed under their own groups
        list.forEach((entry, ei) => items.push({ id: `e${gi}-${ei}`, label: entry.label, entry }));
      });
      const hits = filterOptions(items, query) as typeof items;
      const seen = new Set(hits.map((h) => h.id));
      const extra = items.filter(
        (o) => !seen.has(o.id) && `${o.entry.keywords ?? ''} ${o.entry.group}`.toLowerCase().includes(q),
      );
      return [...hits, ...extra].map((o) => ({
        kind: 'item',
        id: o.id,
        label: o.label,
        entry: o.entry,
        sub: o.entry.group,
      }));
    }
    const out: GotoRow[] = [];
    groups.forEach(([group, list], gi) => {
      const isOpen = open.has(group);
      out.push({ kind: 'group', id: `g${gi}`, label: group, open: isOpen });
      if (isOpen)
        list.forEach((entry, ei) =>
          out.push({ kind: 'item', id: `e${gi}-${ei}`, label: entry.label, entry }),
        );
    });
    return out;
  }, [groups, open, query, hasCommon]);

  const actions = useMemo<GotoRow[]>(() => {
    if (query.trim()) return [];
    const out: GotoRow[] = (shortcuts ?? []).map((entry, i) => ({
      kind: 'action',
      id: `s${i}`,
      label: entry.label,
      entry,
    }));
    if (groups.length >= 2)
      out.push({ kind: 'action', id: 'expand', label: allOpen ? 'Collapse All' : 'Expand All' });
    return out;
  }, [query, groups.length, allOpen, shortcuts]);
  const selectable = useMemo(() => [...actions, ...rows], [actions, rows]);
  const [cursor, setCursor] = useState<string | null>(null);
  const current =
    selectable.find((r) => r.id === cursor) ?? rows.find((r) => r.kind === 'item') ?? selectable[0] ?? null;

  const toggleGroup = (label: string, focusFirst: boolean) => {
    const willOpen = !open.has(label);
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });
    if (willOpen && focusFirst) {
      const gi = groups.findIndex(([g]) => g === label);
      setCursor(`e${gi}-0`);
    } else {
      setCursor(`g${groups.findIndex(([g]) => g === label)}`);
    }
  };
  const toggleAll = () => setOpen(allOpen ? new Set() : new Set(groups.map(([g]) => g)));

  const activate = (row: GotoRow | null, alt = false) => {
    if (!row) return;
    if (row.kind === 'item') {
      if (!alt) onDone(row.entry);
    } else if (row.kind === 'group') toggleGroup(row.label, !alt);
    else if (row.entry) {
      if (!alt) onDone(row.entry);
    } else toggleAll();
  };

  const move = (delta: number) => {
    if (!selectable.length) return;
    const i = current ? selectable.indexOf(current) : -1;
    const n = Math.max(0, Math.min(selectable.length - 1, i + delta));
    setCursor(selectable[n]!.id);
  };

  useKeys(
    (k) => {
      switch (k.combo) {
        case 'Esc':
          if (query) {
            setQuery('');
            setCursor(null);
          } else onDone(undefined);
          return true;
        case 'Up':
          move(-1);
          return true;
        case 'Down':
          move(1);
          return true;
        case 'PageDown':
          move(15);
          return true;
        case 'PageUp':
          move(-15);
          return true;
        case 'Ctrl+Home':
          if (selectable[0]) setCursor(selectable[0].id);
          return true;
        case 'Ctrl+End':
          if (selectable.length) setCursor(selectable[selectable.length - 1]!.id);
          return true;
        case 'Enter':
          activate(current);
          return true;
        case 'Alt+Enter':
          if (current?.kind === 'group') activate(current, true);
          return true;
        // The search box keeps the cursor: Tab must not wander to ✕ or to the screen behind.
        case 'Tab':
          move(1);
          return true;
        case 'Shift+Tab':
          move(-1);
          return true;
      }
      return false;
    },
    { modal: true, priority: PRIORITY.dialog },
  );

  const { ref, innerRef, view } = useListView(rows.length);
  const currentId = current?.id ?? null;
  useEffect(() => {
    const el = ref.current;
    if (!el || !currentId) return;
    const row = el.querySelector<HTMLElement>(`[data-row="${CSS.escape(currentId)}"]`);
    if (!row) return;
    if (row.offsetTop < el.scrollTop) el.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > el.scrollTop + el.clientHeight)
      el.scrollTop = row.offsetTop + row.offsetHeight - el.clientHeight;
  }, [currentId, ref]);
  const below =
    view.rowH && view.height
      ? Math.max(0, rows.length - Math.floor((view.top + view.height) / view.rowH))
      : 0;

  return (
    <div className="t-dialog-backdrop is-dim t-goto-backdrop">
      <div
        className="t-goto t-select-center"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid="t-goto"
      >
        <PickBox heading={title} onClose={() => onDone(undefined)}>
          <input
            className="t-pickbox-input"
            autoFocus
            value={query}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => {
              setQuery(e.target.value);
              setCursor(null);
            }}
            onBlur={(e) => {
              // A click on the dialog's blank parts must not leave typing with nowhere to go.
              const el = e.currentTarget;
              requestAnimationFrame(() => {
                if (el.isConnected && (!document.activeElement || document.activeElement === document.body))
                  el.focus();
              });
            }}
            aria-label="Search"
          />
        </PickBox>
        <div className="t-list is-inline" role="listbox" aria-label={listTitle}>
          <div className="t-list-title">{listTitle}</div>
          {actions.length ? (
            <div className="t-list-actions">
              {actions.map((a) => (
                <div
                  key={a.id}
                  className={`t-list-action ${a === current ? 'is-active' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setCursor(a.id)}
                  onClick={() => activate(a)}
                >
                  {a.label}
                </div>
              ))}
            </div>
          ) : null}
          <div className={`t-list-items ${query.trim() ? '' : 'has-groups'}`} ref={ref}>
            <div ref={innerRef}>
              {rows.map((r) =>
                r.kind === 'group' ? (
                  <div
                    key={r.id}
                    data-row={r.id}
                    className={`t-list-header is-group ${r === current ? 'is-active' : ''}`}
                    aria-expanded={r.open}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setCursor(r.id)}
                    onClick={() => activate(r)}
                  >
                    {r.label}
                  </div>
                ) : (
                  <div
                    key={r.id}
                    data-row={r.id}
                    role="option"
                    aria-selected={r === current}
                    className={`t-list-item ${r === current ? 'is-active' : ''}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setCursor(r.id)}
                    onClick={() => activate(r)}
                  >
                    <span className="t-list-label">{r.label}</span>
                    {r.kind === 'item' && r.sub ? <span className="t-list-sub">{r.sub}</span> : null}
                  </div>
                ),
              )}
              {rows.length === 0 ? <div className="t-list-empty">No matching reports</div> : null}
            </div>
          </div>
          {below > 0 ? (
            <div className="t-list-more" aria-hidden="true">
              {below}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function dateLabel(d: ISODate): string {
  return formatDate(d);
}
