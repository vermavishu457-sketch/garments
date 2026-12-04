'use client';

/**
 * Salary Details (screen 'payroll.salary' { employeeId } | { groupId }): the pay
 * heads and rates of an employee or employee group, effective from a date.
 *
 *   Effective From : 1-Apr-26
 *   Pay Head        Rate    Per     Pay Head Type             Calculation Type
 *   Basic Pay   30,000.00   Months  Earnings for Employees    On Attendance
 *   HRA                             Earnings for Employees    As Computed Value
 *   ♦ End of List
 *
 * Keys: Enter moves on (End of List ends the lines → Accept ?), Ctrl+A accepts,
 * Ctrl+D removes the line, Alt+N adds a new effective date (copy of the current
 * lines), Alt+R removes the shown effective date, PageUp / PageDown step between
 * effective dates, Esc quits ("Quit ?" when changed). An employee without his own
 * details shows the group's (inherited); accepting saves them as his own.
 *
 * Also 'payroll.salary.pick': "List of Employees / Groups" to choose whose details.
 */
import { useMemo, useState } from 'react';
import { CALCULATION_LABEL, latestStructure, type Payroll } from '@/lib/tally/engine/payroll';
import { formatDate } from '@/lib/tally/format';
import type {
  Employee,
  EmployeeGroup,
  ISODate,
  PayHead,
  SalaryLine,
  SalaryStructure,
} from '@/lib/tally/types';
import { useButtons, useNav, useTally, useTitle } from '../../core/app';
import { useKeys } from '../../core/keys';
import type { ScreenProps } from '../../core/screens';
import { AmountInput, DateInput, SelectInput, TForm, withNone } from '../../ui/Form';
import { filterOptions, ListPopup, PickBox, PickValue, type ListOption } from '../../ui/ListPopup';
import { openMasterCreateDialog } from '../masters/quick-create';
import { END_OF_LIST, nameOptions, usePayroll } from './common';

interface Params {
  employeeId?: string;
  groupId?: string;
}

type Draft = { effectiveFrom: ISODate; lines: SalaryLine[] };

export function SalaryDetails({ params }: ScreenProps<Params>) {
  const app = useTally();
  const pay = usePayroll();
  const ownerId = params.employeeId ?? params.groupId ?? '';
  const isEmployee = Boolean(params.employeeId);
  const owner = isEmployee ? pay.employees.get(ownerId) : pay.groups.get(ownerId);
  if (!owner) {
    return (
      <div className="t-missing" data-testid="t-pr-salary-missing">
        <p>This {isEmployee ? 'employee' : 'employee group'} no longer exists.</p>
        <p className="t-muted">Press Esc to go back.</p>
      </div>
    );
  }
  return <SalaryForm key={ownerId} ownerId={ownerId} isEmployee={isEmployee} today={app.date} />;
}

function SalaryForm({
  ownerId,
  isEmployee,
  today,
}: {
  ownerId: string;
  isEmployee: boolean;
  today: ISODate;
}) {
  const app = useTally();
  const nav = useNav();
  const pay = usePayroll();
  const owner = (isEmployee ? pay.employees.get(ownerId) : pay.groups.get(ownerId))!;
  const ownerData = owner.data as Employee | EmployeeGroup;

  // Initial structures: own ones, else (employee) the inherited group's as a starting point.
  const [init] = useState(() => {
    const own = [...(ownerData.salary ?? [])].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
    if (own.length) return { list: own, inheritedFrom: null as string | null };
    if (isEmployee) {
      const eff = pay.structureFor(ownerId, '9999-12-31');
      if (eff?.inherited)
        return {
          list: [{ effectiveFrom: eff.structure.effectiveFrom, lines: [...eff.structure.lines] }],
          inheritedFrom: eff.ownerId,
        };
    }
    const from = isEmployee ? ((ownerData as Employee).joinedOn ?? today) : today;
    return {
      list: [{ effectiveFrom: from, lines: [] }] as SalaryStructure[],
      inheritedFrom: null as string | null,
    };
  });
  const [list, setList] = useState<Draft[]>(init.list);
  const [index, setIndex] = useState(() => {
    const cur = latestStructure(init.list, today);
    const i = cur ? init.list.indexOf(cur) : -1;
    return i >= 0 ? i : init.list.length - 1;
  });
  const [dirty, setDirty] = useState(false);
  const [round, setRound] = useState(0);
  const draft = list[index] ?? list[0]!;

  useTitle(isEmployee ? 'Employee Salary Details' : 'Employee Group Salary Details');

  const update = (fn: (d: Draft) => Draft) => {
    setList((l) => l.map((d, i) => (i === index ? fn(d) : d)));
    setDirty(true);
  };
  const setLine = (i: number, p: Partial<SalaryLine>) =>
    update((d) => {
      const lines = [...d.lines];
      if (i >= lines.length) lines.push({ payHeadId: '', rate: 0, ...p });
      else lines[i] = { ...lines[i]!, ...p };
      return { ...d, lines };
    });
  const removeLine = () => {
    const el = document.activeElement as HTMLElement | null;
    const row = el?.closest<HTMLElement>('[data-sline]');
    const i = row ? Number(row.dataset.sline) : -1;
    if (i < 0 || i >= draft.lines.length) return false;
    update((d) => ({ ...d, lines: d.lines.filter((_, k) => k !== i) }));
    return true;
  };

  const headOptions = useMemo(() => nameOptions([...pay.payHeads.values()]), [pay]);
  const headOptionsEnd = useMemo(() => withNone(headOptions, END_OF_LIST), [headOptions]);

  const accept = () => {
    const cleaned = list
      .map((d) => ({ effectiveFrom: d.effectiveFrom, lines: d.lines.filter((l) => l.payHeadId) }))
      .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
    const dates = new Set<string>();
    for (const s of cleaned) {
      if (dates.has(s.effectiveFrom)) {
        app.notify(`Two salary structures are effective from ${formatDate(s.effectiveFrom)}.`, 'error');
        return false;
      }
      dates.add(s.effectiveFrom);
    }
    const seen = new Set<string>();
    for (const l of cleaned.flatMap((s) => s.lines.map((x) => `${s.effectiveFrom}|${x.payHeadId}`))) {
      if (seen.has(l)) {
        app.notify('A pay head appears twice in the same salary structure.', 'error');
        return false;
      }
      seen.add(l);
    }
    const rec = app.store.get(ownerId);
    if (!rec) return false;
    app.store.put({
      ...rec,
      data: { ...(rec.data as Employee), salary: cleaned, defineSalary: true },
    } as typeof rec);
    app.notify(`Salary details of "${ownerData.name}" saved.`, 'success');
    nav.pop();
  };

  const newDate = () => {
    const last = list[list.length - 1]!;
    const date = today > last.effectiveFrom ? today : last.effectiveFrom;
    setList((l) => [
      ...l,
      {
        effectiveFrom: date === last.effectiveFrom ? nextDay(date) : date,
        lines: draft.lines.map((x) => ({ ...x })),
      },
    ]);
    setIndex(list.length);
    setDirty(true);
    setRound((r) => r + 1);
  };
  const removeDate = async () => {
    if (list.length <= 1) {
      app.notify('At least one effective date is needed. Remove the lines instead (Ctrl+D).');
      return;
    }
    if (
      !(await app.confirm(`Remove the salary details effective from ${formatDate(draft.effectiveFrom)}?`, {
        defaultYes: false,
      }))
    )
      return;
    setList((l) => l.filter((_, i) => i !== index));
    setIndex((i) => Math.max(0, i - 1));
    setDirty(true);
    setRound((r) => r + 1);
  };
  const step = (delta: number) => {
    const n = index + delta;
    if (n < 0 || n >= list.length) {
      app.notify(delta < 0 ? 'This is the first effective date.' : 'This is the last effective date.');
      return;
    }
    setIndex(n);
    setRound((r) => r + 1);
  };

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Alt+N', label: 'New Effective Date', action: newDate },
    {
      key: 'Alt+R',
      label: 'Remove Effective Date',
      action: () => void removeDate(),
      disabled: list.length <= 1,
    },
    { key: 'PageUp', label: 'Previous Date', disabled: index === 0 },
    { key: 'PageDown', label: 'Next Date', disabled: index >= list.length - 1 },
    { key: 'Ctrl+D', label: 'Remove Line' },
    { key: '-', label: '' },
    { key: 'Ctrl+A', label: 'Accept' },
  ]);

  useKeys((k) => {
    switch (k.combo) {
      case 'Alt+N':
        newDate();
        return true;
      case 'Alt+R':
        void removeDate();
        return true;
      case 'Ctrl+D':
        return removeLine();
      case 'PageUp':
        step(-1);
        return true;
      case 'PageDown':
        step(1);
        return true;
    }
    return false;
  });

  const lines = [...draft.lines, null];
  const inheritedName = init.inheritedFrom ? pay.groups.get(init.inheritedFrom)?.data.name : null;
  const groupName = isEmployee
    ? pay.groups.get((ownerData as Employee).groupId ?? '')?.data.name
    : pay.groups.get((ownerData as EmployeeGroup).parentId ?? '')?.data.name;

  return (
    <div className="t-mform t-pr-salary" data-testid="t-pr-salary">
      <TForm key={round} onAccept={accept} dirty={dirty} testId="t-pr-salary-form">
        <div className="t-pr-salary-head">
          <div>
            <span className="t-pr-lbl">Name</span>
            <span className="t-colon">:</span>
            <b data-testid="t-pr-salary-name">{ownerData.name}</b>
          </div>
          <div>
            <span className="t-pr-lbl">Under</span>
            <span className="t-colon">:</span>
            <b>{groupName ?? 'Primary'}</b>
          </div>
          {inheritedName && !dirty ? (
            <div className="t-pr-note">
              (Salary details of the group &quot;{inheritedName}&quot; — accept to keep them as this
              employee&apos;s own.)
            </div>
          ) : null}
          {list.length > 1 ? (
            <div className="t-pr-dates" data-testid="t-pr-salary-dates">
              Effective dates:{' '}
              {list.map((d, i) => (
                <button
                  type="button"
                  key={`${d.effectiveFrom}-${i}`}
                  className={`t-pr-date-chip ${i === index ? 'is-active' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setIndex(i);
                    setRound((r) => r + 1);
                  }}
                >
                  {formatDate(d.effectiveFrom)}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div className="t-pr-salary-eff">
          <DateInput
            label="Effective From"
            value={draft.effectiveFrom}
            onChange={(v) => update((d) => ({ ...d, effectiveFrom: v }))}
            labelWidth="9em"
            testId="t-pr-salary-from"
          />
        </div>
        <div className="t-pr-grid t-pr-salary-grid" data-testid="t-pr-salary-grid">
          <div className="t-pr-grid-head t-pr-salary-row">
            <span>Pay Head</span>
            <span className="is-num">Rate</span>
            <span>Per</span>
            <span>Pay Head Type</span>
            <span>Calculation Type</span>
            <span>Computed On</span>
          </div>
          {lines.map((l, i) => {
            const ph = l ? pay.payHeads.get(l.payHeadId)?.data : undefined;
            const calc = ph?.calculation ?? 'user-defined';
            const noRate = !ph || calc === 'computed';
            const isLast = i === lines.length - 1;
            return (
              <div className="t-pr-grid-row t-pr-salary-row" key={`l${i}`} data-sline={i}>
                <SelectInput
                  bare
                  label="Pay Head"
                  title="List of Pay Heads"
                  options={isLast ? headOptionsEnd : headOptions}
                  value={l?.payHeadId || null}
                  emptyLabel={isLast ? END_OF_LIST : undefined}
                  onChange={(v) => {
                    if (v) setLine(i, { payHeadId: v, rate: l?.rate ?? 0 });
                    else if (!isLast) update((d) => ({ ...d, lines: d.lines.filter((_, k) => k !== i) }));
                  }}
                  onCreate={(typed) => openMasterCreateDialog(app, 'payHead', typed)}
                  testId={`t-pr-salary-head-${i}`}
                />
                <AmountInput
                  bare
                  label="Rate"
                  value={l && !noRate ? l.rate : null}
                  onChange={(v) => setLine(i, { rate: v ?? 0 })}
                  skip={noRate}
                  disabled={noRate}
                  testId={`t-pr-salary-rate-${i}`}
                />
                <span className="t-pr-cell">
                  {ph && calc !== 'computed' && calc !== 'user-defined'
                    ? calc === 'on-production'
                      ? 'Unit'
                      : ph.calculationPeriod === 'days'
                        ? 'Days'
                        : 'Months'
                    : ''}
                </span>
                <span className="t-pr-cell">{ph?.payHeadType ?? ''}</span>
                <span className="t-pr-cell">{ph ? CALCULATION_LABEL[calc] : ''}</span>
                <span className="t-pr-cell t-pr-muted">
                  {ph && calc === 'computed' ? computedText(pay, ph) : ''}
                </span>
              </div>
            );
          })}
        </div>
      </TForm>
    </div>
  );
}

function nextDay(date: ISODate): ISODate {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** "12 % of Basic Pay" style text for a computed head. */
export function computedText(pay: Payroll, ph: PayHead): string {
  const basis =
    ph.computeOn === 'earnings'
      ? 'Current Earnings'
      : ph.computeOn === 'deductions'
        ? 'Current Deductions'
        : ph.computeOn === 'subtotal'
          ? 'Current Sub Total'
          : [
              ...(ph.computeAdd ?? []).map((id) => pay.payHeads.get(id)?.data.name ?? ''),
              ...(ph.computeSubtract ?? []).map((id) => `− ${pay.payHeads.get(id)?.data.name ?? ''}`),
            ]
              .join(' + ')
              .replace(/\+ −/g, '−');
  const first = ph.slabs?.[0];
  const rate = first ? (first.type === 'percentage' ? `${first.value} %` : `${first.value}`) : '';
  return `${rate}${ph.slabs && ph.slabs.length > 1 ? ' (slabs)' : ''} on ${basis}`;
}

/* ------------------------------------------------------------- picker */

/** 'payroll.salary.pick': choose an employee or group, Enter opens its Salary Details. */
export function SalaryPick() {
  const nav = useNav();
  const pay = usePayroll();
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState<string | null>(null);
  const options = useMemo<ListOption[]>(() => {
    const groups = nameOptions([...pay.groups.values()]).map((o) => ({
      ...o,
      id: `g:${o.id}`,
      sub: 'Group',
    }));
    const emps = nameOptions([...pay.employees.values()]).map((o) => ({ ...o, id: `e:${o.id}` }));
    return [
      ...(groups.length ? [{ id: 'h-g', label: 'Employee Groups', header: true }, ...groups] : []),
      ...(emps.length ? [{ id: 'h-e', label: 'Employees', header: true }, ...emps] : []),
    ];
  }, [pay]);
  const filtered = useMemo(() => filterOptions(options, query), [options, query]);
  const selectable = filtered.filter((o) => !o.header);
  const current = selectable.find((o) => o.id === highlight) ?? selectable[0] ?? null;
  const open = (id: string) => {
    if (id.startsWith('g:')) nav.replace('payroll.salary', { groupId: id.slice(2) });
    else if (id.startsWith('e:')) nav.replace('payroll.salary', { employeeId: id.slice(2) });
  };
  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
  ]);
  useKeys((k) => {
    const i = current ? selectable.indexOf(current) : -1;
    switch (k.combo) {
      case 'Up':
        if (i > 0) setHighlight(selectable[i - 1]!.id);
        return true;
      case 'Down':
        if (i < selectable.length - 1) setHighlight(selectable[i + 1]!.id);
        return true;
      case 'Enter':
        if (current) open(current.id);
        return true;
      case 'Backspace':
        setQuery((q) => q.slice(0, -1));
        return true;
      case 'Space':
        setQuery((q) => `${q} `);
        return true;
      case 'Esc':
        if (!query) return false;
        setQuery('');
        return true;
    }
    if (k.char && !k.inInput) {
      setQuery((q) => q + k.char);
      setHighlight(null);
      return true;
    }
    return false;
  });
  return (
    <div className="t-pick t-select-center" data-testid="t-pr-salary-pick">
      <PickBox heading="Salary Details of">
        <PickValue value={query} testId="t-pr-salary-pick-query" />
      </PickBox>
      <ListPopup
        inline
        title="List of Employees / Groups"
        options={filtered}
        highlightId={current?.id ?? null}
        onPick={open}
        onHover={setHighlight}
      />
    </div>
  );
}
