'use client';

/**
 * Screen wrappers of the payroll masters:
 *   <kind>.create {name?, defaults?}  <kind>.alter {id}  <kind>.display {id}  <kind>.list
 * kind ∈ employeeGroup, employee, payHead, attendanceType.
 *
 * The list ("Chart of Accounts" style): typing filters, Up/Down move, Enter alters,
 * Ctrl+Enter displays, Alt+C creates, Alt+D deletes, Ctrl+E exports.
 */
import { useMemo, useState } from 'react';
import { ATTENDANCE_TYPE_LABEL, attendanceUnit, CALCULATION_LABEL } from '@/lib/tally/engine/payroll';
import { formatDate } from '@/lib/tally/format';
import { useBooks, useButtons, useNav, useStoreVersion, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import type { ScreenProps } from '../../core/screens';
import { ReportTable, type Column, type Row } from '../../ui/Report';
import { filterOptions, PickValue } from '../../ui/ListPopup';
import type { MasterForm, MasterHost, MasterMode } from '../masters/common';
import { deletePayrollMaster, PAYROLL_KIND_INFO, usePayroll, type PayrollKind } from './common';

interface CreateParams {
  name?: string;
  defaults?: Record<string, unknown>;
}

function CreateScreen({ Form, params }: { Form: MasterForm; params: CreateParams }) {
  const nav = useNav();
  const [round, setRound] = useState(0);
  const host = useMemo<MasterHost>(
    () => ({ mode: 'create', dialog: false, done: () => setRound((n) => n + 1), quit: () => nav.pop() }),
    [nav],
  );
  return (
    <Form
      key={round}
      host={host}
      initialName={round === 0 ? params.name : undefined}
      defaults={round === 0 ? params.defaults : undefined}
    />
  );
}

function RecordScreen({
  Form,
  kind,
  mode,
  id,
}: {
  Form: MasterForm;
  kind: PayrollKind;
  mode: Exclude<MasterMode, 'create'>;
  id: string;
}) {
  const app = useTally();
  const nav = useNav();
  useStoreVersion();
  const host = useMemo<MasterHost>(
    () => ({ mode, dialog: false, done: () => nav.pop(), quit: () => nav.pop() }),
    [mode, nav],
  );
  const record = app.store.get(id);
  if (!record || record.kind !== kind) {
    return (
      <div className="t-missing" data-testid="t-master-missing">
        <p>This {PAYROLL_KIND_INFO[kind].label.toLowerCase()} no longer exists.</p>
        <p className="t-muted">Press Esc to go back.</p>
      </div>
    );
  }
  return <Form key={id} host={host} id={id} />;
}

export function makePayrollScreens(kind: PayrollKind, Form: MasterForm) {
  function Create({ params }: ScreenProps<CreateParams>) {
    return <CreateScreen Form={Form} params={params ?? {}} />;
  }
  function Alter({ params }: ScreenProps<{ id: string }>) {
    return <RecordScreen Form={Form} kind={kind} mode="alter" id={params.id} />;
  }
  function Display({ params }: ScreenProps<{ id: string }>) {
    return <RecordScreen Form={Form} kind={kind} mode="display" id={params.id} />;
  }
  function List() {
    return <PayrollList kind={kind} />;
  }
  Create.displayName = `${kind}.create`;
  Alter.displayName = `${kind}.alter`;
  Display.displayName = `${kind}.display`;
  List.displayName = `${kind}.list`;
  return { create: Create, alter: Alter, display: Display, list: List };
}

/* ------------------------------------------------------------------ list */

const COLUMNS: Record<PayrollKind, Column[]> = {
  employeeGroup: [
    { key: 'name', label: 'Name' },
    { key: 'under', label: 'Under', width: 220 },
    { key: 'count', label: 'Employees', width: 100, align: 'right' },
  ],
  employee: [
    { key: 'name', label: 'Name' },
    { key: 'no', label: 'Emp. No.', width: 90 },
    { key: 'designation', label: 'Designation', width: 150 },
    { key: 'under', label: 'Under', width: 170 },
    { key: 'doj', label: 'Date of Joining', width: 110, align: 'right' },
  ],
  payHead: [
    { key: 'name', label: 'Name' },
    { key: 'type', label: 'Pay Head Type', width: 230 },
    { key: 'calc', label: 'Calculation Type', width: 160 },
    { key: 'under', label: 'Under', width: 170 },
  ],
  attendanceType: [
    { key: 'name', label: 'Name' },
    { key: 'type', label: 'Attendance Type', width: 230 },
    { key: 'unit', label: 'Unit', width: 90 },
  ],
};

function PayrollList({ kind }: { kind: PayrollKind }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const pay = usePayroll();
  const info = PAYROLL_KIND_INFO[kind];
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState<string | null>(null);

  const all = useMemo(() => {
    const groupName = (id: string | null | undefined) =>
      id ? (pay.groups.get(id)?.data.name ?? '') : 'Primary';
    switch (kind) {
      case 'employeeGroup': {
        const counts = new Map<string, number>();
        for (const e of pay.employees.values())
          if (e.data.groupId) counts.set(e.data.groupId, (counts.get(e.data.groupId) ?? 0) + 1);
        return [...pay.groups.values()].map((g) => ({
          id: g.id,
          name: g.data.name,
          cells: {
            name: g.data.name,
            under: groupName(g.data.parentId),
            count: String(counts.get(g.id) ?? 0),
          },
        }));
      }
      case 'employee':
        return [...pay.employees.values()].map((e) => ({
          id: e.id,
          name: e.data.name,
          cells: {
            name: e.data.name,
            no: e.data.employeeNo ?? '',
            designation: e.data.designation ?? '',
            under: groupName(e.data.groupId),
            doj: formatDate(e.data.joinedOn),
          },
        }));
      case 'payHead':
        return [...pay.payHeads.values()].map((p) => ({
          id: p.id,
          name: p.data.name,
          cells: {
            name: p.data.name,
            type: p.data.payHeadType,
            calc: CALCULATION_LABEL[p.data.calculation ?? 'user-defined'],
            under: p.data.groupId ? (books.groups.get(p.data.groupId)?.data.name ?? '') : '',
          },
        }));
      case 'attendanceType':
        return [...pay.attendanceTypes.values()].map((t) => ({
          id: t.id,
          name: t.data.name,
          cells: {
            name: t.data.name,
            type: ATTENDANCE_TYPE_LABEL[t.data.type],
            unit: attendanceUnit(t.data),
          },
        }));
    }
  }, [kind, pay, books]);

  const sorted = useMemo(() => [...all].sort((a, b) => a.name.localeCompare(b.name)), [all]);
  const shown = useMemo(() => {
    if (!query.trim()) return sorted;
    const keep = new Set(
      filterOptions(
        sorted.map((r) => ({ id: r.id, label: r.name })),
        query,
      ).map((o) => o.id),
    );
    return sorted.filter((r) => keep.has(r.id));
  }, [sorted, query]);

  const rows: Row[] = shown.map((r) => ({
    key: r.id,
    cells: r.cells,
    onEnter: () => nav.push(`${kind}.alter`, { id: r.id }),
  }));
  const current = shown.find((r) => r.id === cursor) ?? shown[0] ?? null;

  useReportExport(() => ({
    title: info.list,
    subtitle: app.company?.data.name,
    columns: COLUMNS[kind].map((c) => String(c.label)),
    rows: shown.map((r) =>
      COLUMNS[kind].map((c) => String((r.cells as Record<string, string>)[c.key] ?? '')),
    ),
  }));

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    {
      key: 'Alt+C',
      label: `Create ${info.label}`,
      action: () => nav.push(`${kind}.create`, query.trim() ? { name: query.trim() } : {}),
    },
    {
      key: 'Alt+D',
      label: 'Delete',
      disabled: !current,
      action: () => current && void deletePayrollMaster(app, kind, current.id),
    },
    { key: 'Ctrl+Q', label: 'Quit', bar: 'bottom', action: () => nav.pop() },
    { key: 'Enter', label: 'Alter', bar: 'bottom', disabled: !current },
    { key: 'Ctrl+Enter', label: 'Display', bar: 'bottom', disabled: !current },
  ]);

  const onKey = (combo: string, row: Row | null): boolean => {
    switch (combo) {
      case 'Alt+C':
        nav.push(`${kind}.create`, query.trim() ? { name: query.trim() } : {});
        return true;
      case 'Alt+D':
        if (row) void deletePayrollMaster(app, kind, row.key);
        return true;
      case 'Ctrl+Enter':
        if (row) nav.push(`${kind}.display`, { id: row.key });
        return true;
      case 'Ctrl+Q':
        nav.pop();
        return true;
      case 'Backspace':
        if (!query) return false;
        setQuery((q) => q.slice(0, -1));
        return true;
      case 'Esc':
        if (!query) return false;
        setQuery('');
        return true;
      case 'Space':
        if (!query) return false;
        setQuery((q) => `${q} `);
        return true;
    }
    if (combo.length === 1) {
      setQuery((q) => q + combo);
      return true;
    }
    return false;
  };

  return (
    <div className="t-pr-list" data-testid={`t-pr-list-${kind}`}>
      <div className="t-pr-list-head">
        <div className="t-pr-list-title">{info.list}</div>
        <div className="t-pr-list-find">
          {query ? (
            <PickValue value={query} testId="t-pr-list-query" />
          ) : (
            <span className="t-pr-muted">Type to search · Alt+C: Create</span>
          )}
        </div>
        <div className="t-pr-list-company">
          <b>{app.company?.data.name}</b>
          <div>
            {shown.length} of {sorted.length}
          </div>
        </div>
      </div>
      <ReportTable
        columns={COLUMNS[kind]}
        rows={rows}
        onCursorChange={(r) => setCursor(r?.key ?? null)}
        onKey={onKey}
        emptyText={
          sorted.length
            ? 'No matching masters.'
            : `No ${info.plural.toLowerCase()} yet. Press Alt+C to create one.`
        }
        testId={`t-pr-table-${kind}`}
      />
    </div>
  );
}
