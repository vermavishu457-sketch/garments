'use client';

/**
 * Payroll Reports (Display More Reports → Payroll Reports, shown when payroll is on):
 *
 *   report.pay-slip           {employeeId?, from?, to?}  printable Pay Slip (Ctrl+P), F4 employee, PgUp/PgDn employee
 *   report.pay-sheet          {from?, to?, groupId?}     employees × pay heads, totals; Enter → Pay Slip
 *   report.attendance-sheet   {from?, to?, groupId?}     employees × attendance/production types
 *   report.payroll-statement  {payHeadId?, from?, to?}  one pay head, employee-wise; F4 pay head; Enter → Pay Slip
 *   report.employee-breakup   {employeeId?, from?, to?}  Employee Pay Head Breakup: pay heads × months; F4 employee
 *   report.payroll-register   {from?, to?}               month-wise; Enter → report.payroll-vouchers
 *   report.payroll-vouchers   {from, to}                 payroll vouchers of a month; Enter alters the voucher
 *   report.payroll-pick       {kind, next}               "Name of Employee / Pay Head" before a report
 *
 * Every report: company + period caption, F2/Alt+F2 period, + / − next period,
 * Ctrl+E export / Ctrl+P print, Esc back, works with the mouse.
 */
import { useMemo, useState } from 'react';
import type { Books } from '@/lib/tally/engine/books';
import {
  attendanceSheet,
  attendanceUnit,
  employeeBreakup,
  payHeadEffect,
  paySheet,
  paySlip,
  payrollRegister,
  payrollStatement,
  payTotals,
  type Payroll,
  type PaySlip,
} from '@/lib/tally/engine/payroll';
import {
  amountInWords,
  endOfMonth,
  formatAmount,
  formatDate,
  formatPeriod,
  MONTHS_LONG,
  parseISO,
  startOfMonth,
} from '@/lib/tally/format';
import type { ISODate } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally, type TallyApp } from '../../core/app';
import { useReportExport } from '../../core/export';
import { useKeys } from '../../core/keys';
import type { ButtonDef, ScreenProps } from '../../core/screens';
import { filterOptions, ListPopup, PickBox, PickValue, type ListOption } from '../../ui/ListPopup';
import { ReportCaption, ReportTable, type Column, type Row } from '../../ui/Report';
import { pickFromList, usePeriodKeys, useReportQuit } from '../reports-books/common';
import { escapeHtml } from '../utilities/io';
import { printHtml } from '../utilities/files';
import { nameOptions, usePayroll } from './common';

type Period = { from: ISODate; to: ISODate };

/** "April 2026" for a whole month, else "1-Apr-26 to 30-Apr-26". */
export function payPeriodText(from: ISODate, to: ISODate): string {
  if (from === startOfMonth(from) && to === endOfMonth(from)) {
    const { y, m } = parseISO(from);
    return `${MONTHS_LONG[m - 1]} ${y}`;
  }
  return formatPeriod(from, to);
}

/** Default month of the monthly reports: the month of the last payroll voucher up to the current date, else the current month. */
function defaultMonth(app: TallyApp, books: Books): Period {
  const upTo = app.date;
  const list = books.vouchersIn(books.booksFrom, upTo, ['Payroll', 'Attendance']);
  const last = list[list.length - 1];
  const d = last ? last.data.date : upTo;
  return { from: startOfMonth(d), to: endOfMonth(d) };
}

export function usePeriod(
  params: { from?: ISODate; to?: ISODate },
  monthly: boolean,
): [Period, (p: Period) => void] {
  const app = useTally();
  const books = useBooks();
  const [period, setPeriod] = useState<Period>(() =>
    params.from && params.to
      ? { from: params.from, to: params.to }
      : monthly
        ? defaultMonth(app, books)
        : { from: app.period.from, to: app.period.to },
  );
  usePeriodKeys(period, setPeriod, 'period');
  useReportQuit();
  return [period, setPeriod];
}

export function Head({ title, sub, period }: { title: string; sub?: string; period: Period }) {
  const app = useTally();
  return (
    <div className="t-rb-head t-pr-rhead">
      <div className="t-rb-head-left">
        <div className="t-rb-head-title" data-testid="t-pr-report-title">
          {title}
        </div>
        {sub ? <div className="t-rb-head-sub">{sub}</div> : null}
      </div>
      <div className="t-rb-head-right">
        <div className="t-rb-head-period">
          <b>{app.company?.data.name}</b>
        </div>
        <div className="t-rb-head-sub" data-testid="t-pr-report-period">
          {payPeriodText(period.from, period.to)}
        </div>
      </div>
    </div>
  );
}

/** Name column of the wide (sideways-scrolling) payroll reports: never narrower than this. */
export const WIDE_NAME = 'minmax(max(130px, calc(var(--t-u, 0.711px) * 230)), 1fr)';

export const amt = (n: number | undefined) => (n ? formatAmount(n) : '');

const EFFECT_SUB: Record<ReturnType<typeof payHeadEffect>, string> = {
  earning: 'Earnings',
  deduction: 'Deductions',
  employer: "Employer's",
  none: '',
};

export const periodButtons = (extra: ButtonDef[] = []): ButtonDef[] => [
  { key: 'F2', label: 'Period' },
  { key: 'F3', label: 'Company' },
  ...extra,
  { key: 'Ctrl+Q', label: 'Quit', bar: 'bottom' },
];

/* =============================================================== picker */

/** 'report.payroll-pick' {kind: 'employee'|'payHead', next}: "Name of …" then the report. */
export function PayrollPick({
  params,
}: ScreenProps<{ kind: 'employee' | 'payHead'; next: string; nextParams?: Record<string, unknown> }>) {
  const nav = useNav();
  const pay = usePayroll();
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState<string | null>(null);
  const options = useMemo<ListOption[]>(
    () =>
      params.kind === 'payHead'
        ? nameOptions([...pay.payHeads.values()])
        : nameOptions(pay.sortedEmployees()),
    [pay, params.kind],
  );
  const filtered = useMemo(() => filterOptions(options, query), [options, query]);
  const current = filtered.find((o) => o.id === highlight) ?? filtered[0] ?? null;
  const open = (id: string) =>
    nav.replace(params.next, {
      ...(params.nextParams ?? {}),
      [params.kind === 'payHead' ? 'payHeadId' : 'employeeId']: id,
    });
  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
  ]);
  useKeys((k) => {
    const i = current ? filtered.indexOf(current) : -1;
    switch (k.combo) {
      case 'Up':
        if (i > 0) setHighlight(filtered[i - 1]!.id);
        return true;
      case 'Down':
        if (i < filtered.length - 1) setHighlight(filtered[i + 1]!.id);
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
  const label = params.kind === 'payHead' ? 'Pay Head' : 'Employee';
  return (
    <div className="t-pick t-select-center" data-testid="t-pr-pick">
      <PickBox heading={`Name of ${label}`}>
        <PickValue value={query} testId="t-pr-pick-query" />
      </PickBox>
      <ListPopup
        inline
        title={params.kind === 'payHead' ? 'List of Pay Heads' : 'List of Employees'}
        options={filtered}
        highlightId={current?.id ?? null}
        onPick={open}
        onHover={setHighlight}
      />
    </div>
  );
}

export async function pickOther(
  app: TallyApp,
  pay: Payroll,
  kind: 'employee' | 'payHead',
  current: string | undefined,
): Promise<string | undefined> {
  const options =
    kind === 'payHead' ? nameOptions([...pay.payHeads.values()]) : nameOptions(pay.sortedEmployees());
  return pickFromList(app, {
    heading: kind === 'payHead' ? 'Name of Pay Head' : 'Name of Employee',
    company: app.company?.data.name,
    listTitle: kind === 'payHead' ? 'List of Pay Heads' : 'List of Employees',
    options,
    initialId: current ?? null,
  });
}

/* ============================================================== pay slip */

export function PaySlipScreen({
  params,
}: ScreenProps<{ employeeId?: string; from?: ISODate; to?: ISODate }>) {
  const nav = useNav();
  if (!params.employeeId) {
    return (
      <PayrollPick
        params={{
          kind: 'employee',
          next: 'report.pay-slip',
          nextParams: { from: params.from, to: params.to },
        }}
      />
    );
  }
  return (
    <PaySlipView
      key={params.employeeId}
      employeeId={params.employeeId}
      params={params}
      onEmployee={(id) =>
        nav.replace('report.pay-slip', { employeeId: id, from: params.from, to: params.to })
      }
    />
  );
}

function PaySlipView({
  employeeId,
  params,
  onEmployee,
}: {
  employeeId: string;
  params: { from?: ISODate; to?: ISODate };
  onEmployee: (id: string) => void;
}) {
  const app = useTally();
  const books = useBooks();
  const pay = usePayroll();
  const [period] = usePeriod(params, true);
  const slip = useMemo(
    () => paySlip(pay, books, employeeId, period.from, period.to),
    [pay, books, employeeId, period],
  );
  const emp = pay.employees.get(employeeId)?.data;
  const order = useMemo(() => pay.sortedEmployees().map((e) => e.id), [pay]);

  const print = () => printHtml(paySlipHtml(app, pay, slip));
  useReportExport(() => ({
    title: `Pay Slip: ${emp?.name ?? ''}`,
    subtitle: payPeriodText(period.from, period.to),
    columns: ['Earnings', 'Amount', 'Deductions', 'Amount'],
    rows: slipRows(slip),
  }));
  useButtons(
    periodButtons([
      { key: 'F4', label: 'Employee' },
      { key: 'PageUp', label: 'Previous' },
      { key: 'PageDown', label: 'Next' },
      { key: 'Ctrl+P', label: 'Print', action: print },
    ]),
  );
  useKeys((k) => {
    switch (k.combo) {
      case 'Ctrl+P':
        print();
        return true;
      case 'F4':
        void pickOther(app, pay, 'employee', employeeId).then((id) => id && onEmployee(id));
        return true;
      case 'PageUp':
      case 'PageDown': {
        const next = order[order.indexOf(employeeId) + (k.combo === 'PageDown' ? 1 : -1)];
        if (next) onEmployee(next);
        else
          app.notify(k.combo === 'PageDown' ? 'This is the last employee.' : 'This is the first employee.');
        return true;
      }
    }
    return false;
  });

  if (!emp) return <div className="t-missing">This employee no longer exists.</div>;
  const groupName = emp.groupId ? pay.groups.get(emp.groupId)?.data.name : '';
  const rows = Math.max(slip.earnings.length, slip.deductions.length, 1);
  const company = app.company?.data;
  return (
    <div className="t-pr-slip-screen" data-testid="t-pr-payslip">
      <div className="t-pr-slip">
        <div className="t-pr-slip-company">{company?.name}</div>
        {company?.address ? (
          <div className="t-pr-slip-addr">{company.address.split('\n').join(', ')}</div>
        ) : null}
        <div className="t-pr-slip-title">Pay Slip for {payPeriodText(period.from, period.to)}</div>
        <div className="t-pr-slip-info">
          <div>
            <span>Name</span>: <b data-testid="t-pr-slip-name">{emp.name}</b>
          </div>
          <div>
            <span>Employee No.</span>: <b>{emp.employeeNo ?? ''}</b>
          </div>
          <div>
            <span>Designation</span>: <b>{emp.designation ?? ''}</b>
          </div>
          <div>
            <span>Group</span>: <b>{groupName ?? ''}</b>
          </div>
          <div>
            <span>Date of Joining</span>: <b>{formatDate(emp.joinedOn)}</b>
          </div>
          <div>
            <span>PAN / UAN</span>: <b>{[emp.pan, emp.uan].filter(Boolean).join(' / ')}</b>
          </div>
          {emp.bank?.accountNo ? (
            <div>
              <span>Bank A/c</span>:{' '}
              <b>{[emp.bank.accountNo, emp.bank.bankName].filter(Boolean).join(', ')}</b>
            </div>
          ) : null}
          {slip.attendance.length ? (
            <div>
              <span>Attendance</span>:{' '}
              <b>{slip.attendance.map((a) => `${a.name} ${a.value} ${a.unit}`).join(', ')}</b>
            </div>
          ) : null}
        </div>
        <table className="t-pr-slip-table" data-testid="t-pr-slip-table">
          <thead>
            <tr>
              <th>Earnings</th>
              <th className="is-num">Amount</th>
              <th>Deductions</th>
              <th className="is-num">Amount</th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: rows }, (_, i) => (
              <tr key={i}>
                <td>{slip.earnings[i]?.name ?? ''}</td>
                <td className="is-num">{slip.earnings[i] ? formatAmount(slip.earnings[i]!.amount) : ''}</td>
                <td>{slip.deductions[i]?.name ?? ''}</td>
                <td className="is-num">
                  {slip.deductions[i] ? formatAmount(slip.deductions[i]!.amount) : ''}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>Total Earnings</td>
              <td className="is-num" data-testid="t-pr-slip-earnings">
                {formatAmount(slip.totalEarnings)}
              </td>
              <td>Total Deductions</td>
              <td className="is-num" data-testid="t-pr-slip-deductions">
                {formatAmount(slip.totalDeductions)}
              </td>
            </tr>
          </tfoot>
        </table>
        <div className="t-pr-slip-net">
          Net Pay : <b data-testid="t-pr-slip-net">{formatAmount(slip.net)}</b>
        </div>
        <div className="t-pr-slip-words">{amountInWords(slip.net)}</div>
        {slip.employer.length ? (
          <div className="t-pr-slip-employer">
            Employer&apos;s contributions:{' '}
            {slip.employer.map((l) => `${l.name} ${formatAmount(l.amount)}`).join(', ')}
          </div>
        ) : null}
        {!slip.earnings.length && !slip.deductions.length ? (
          <div className="t-pr-note">
            No payroll voucher for this employee in this period (F2: change period).
          </div>
        ) : null}
      </div>
    </div>
  );
}

function slipRows(slip: PaySlip): (string | number | null)[][] {
  const rows: (string | number | null)[][] = [];
  const n = Math.max(slip.earnings.length, slip.deductions.length);
  for (let i = 0; i < n; i++) {
    rows.push([
      slip.earnings[i]?.name ?? '',
      slip.earnings[i]?.amount ?? null,
      slip.deductions[i]?.name ?? '',
      slip.deductions[i]?.amount ?? null,
    ]);
  }
  rows.push(['Total Earnings', slip.totalEarnings, 'Total Deductions', slip.totalDeductions]);
  rows.push(['Net Pay', slip.net, '', null]);
  return rows;
}

/** Stand-alone printable Pay Slip (Ctrl+P). */
export function paySlipHtml(app: TallyApp, pay: Payroll, slip: PaySlip): string {
  const emp = pay.employees.get(slip.employeeId)?.data;
  const company = app.company?.data;
  const e = escapeHtml;
  const n = Math.max(slip.earnings.length, slip.deductions.length, 1);
  const rows = Array.from({ length: n }, (_, i) => {
    const a = slip.earnings[i];
    const d = slip.deductions[i];
    return `<tr><td>${e(a?.name ?? '')}</td><td class="r">${a ? formatAmount(a.amount) : ''}</td><td>${e(d?.name ?? '')}</td><td class="r">${d ? formatAmount(d.amount) : ''}</td></tr>`;
  }).join('');
  const info = [
    ['Name', emp?.name],
    ['Employee No.', emp?.employeeNo],
    ['Designation', emp?.designation],
    ['Date of Joining', formatDate(emp?.joinedOn)],
    ['PAN', emp?.pan],
    ['UAN', emp?.uan],
    ['Bank A/c', emp?.bank?.accountNo],
    ['Attendance', slip.attendance.map((x) => `${x.name} ${x.value} ${x.unit}`).join(', ')],
  ]
    .filter(([, v]) => v)
    .map(([k, v]) => `<tr><td class="k">${e(k!)}</td><td>: <b>${e(String(v))}</b></td></tr>`)
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Pay Slip ${e(emp?.name ?? '')}</title><style>
body{font:12px Arial,Helvetica,sans-serif;color:#000;margin:18px}
h1{font-size:16px;text-align:center;margin:0}p{text-align:center;margin:2px 0}h2{font-size:13px;text-align:center;margin:8px 0}
table{border-collapse:collapse}.info td{padding:1px 6px 1px 0}.info .k{width:110px}
.pay{width:100%;margin-top:10px}.pay th{border-top:1px solid #000;border-bottom:1px solid #000;text-align:left;padding:3px 4px}
.pay td{padding:2px 4px}.pay tfoot td{border-top:1px solid #000;font-weight:bold}.r{text-align:right;white-space:nowrap}
.net{margin-top:10px;font-size:13px}.words{font-style:italic;margin-top:2px}@page{margin:12mm}
</style></head><body>
<h1>${e(company?.name ?? '')}</h1>${company?.address ? `<p>${e(company.address.split('\n').join(', '))}</p>` : ''}
<h2>Pay Slip for ${e(payPeriodText(slip.from, slip.to))}</h2>
<table class="info">${info}</table>
<table class="pay"><thead><tr><th>Earnings</th><th class="r">Amount</th><th>Deductions</th><th class="r">Amount</th></tr></thead>
<tbody>${rows}</tbody>
<tfoot><tr><td>Total Earnings</td><td class="r">${formatAmount(slip.totalEarnings)}</td><td>Total Deductions</td><td class="r">${formatAmount(slip.totalDeductions)}</td></tr></tfoot></table>
<div class="net">Net Pay : <b>${formatAmount(slip.net)}</b></div><div class="words">${e(amountInWords(slip.net))}</div>
</body></html>`;
}

/* ============================================================= pay sheet */

export function PaySheetScreen({ params }: ScreenProps<{ from?: ISODate; to?: ISODate; groupId?: string }>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const pay = usePayroll();
  const [period] = usePeriod(params, true);
  const [groupId, setGroupId] = useState<string | null>(params.groupId ?? null);
  const sheet = useMemo(
    () => paySheet(pay, books, period.from, period.to, groupId),
    [pay, books, period, groupId],
  );
  const head = (id: string) => pay.payHeads.get(id)?.data;
  const columns: Column[] = [
    { key: 'name', label: 'Employee', width: WIDE_NAME },
    ...sheet.payHeadIds.map((id) => ({
      key: id,
      label: pay.payslipName(id),
      width: 110,
      align: 'right' as const,
      sub: EFFECT_SUB[payHeadEffect(head(id))],
    })),
    { key: '__e', label: 'Total Earnings', width: 120, align: 'right' },
    { key: '__d', label: 'Total Deductions', width: 120, align: 'right' },
    { key: '__n', label: 'Net Pay', width: 120, align: 'right' },
  ];
  const rows: Row[] = sheet.rows.map((r) => ({
    key: r.employeeId,
    cells: {
      name: pay.employees.get(r.employeeId)?.data.name ?? '',
      ...Object.fromEntries(sheet.payHeadIds.map((id) => [id, amt(r.amounts.get(id))])),
      __e: amt(r.earnings),
      __d: amt(r.deductions),
      __n: <b>{formatAmount(r.net)}</b>,
    },
    onEnter: () =>
      nav.push('report.pay-slip', { employeeId: r.employeeId, from: period.from, to: period.to }),
  }));
  const totals = {
    name: <span className="t-spaced">Grand Total</span>,
    ...Object.fromEntries(sheet.payHeadIds.map((id) => [id, amt(sheet.totals.amounts.get(id))])),
    __e: formatAmount(sheet.totals.earnings),
    __d: formatAmount(sheet.totals.deductions),
    __n: <span data-testid="t-pr-sheet-net">{formatAmount(sheet.totals.net)}</span>,
  };
  useReportExport(() => ({
    title: 'Pay Sheet',
    subtitle: payPeriodText(period.from, period.to),
    columns: [
      'Employee',
      ...sheet.payHeadIds.map((id) => pay.payslipName(id)),
      'Total Earnings',
      'Total Deductions',
      'Net Pay',
    ],
    rows: [
      ...sheet.rows.map((r) => [
        pay.employees.get(r.employeeId)?.data.name ?? '',
        ...sheet.payHeadIds.map((id) => r.amounts.get(id) ?? null),
        r.earnings,
        r.deductions,
        r.net,
      ]),
      [
        'Grand Total',
        ...sheet.payHeadIds.map((id) => sheet.totals.amounts.get(id) ?? null),
        sheet.totals.earnings,
        sheet.totals.deductions,
        sheet.totals.net,
      ],
    ],
  }));
  const pickGroup = async () => {
    const options = [
      { id: '__all', label: '♦ All Items', special: true },
      ...nameOptions([...pay.groups.values()]),
    ];
    const id = await pickFromList(app, {
      heading: 'Employee Group',
      company: app.company?.data.name,
      listTitle: 'List of Employee Groups',
      options,
      initialId: groupId ?? '__all',
    });
    if (id) setGroupId(id === '__all' ? null : id);
  };
  useButtons(
    periodButtons([
      { key: 'F4', label: 'Employee Group', action: () => void pickGroup() },
      { key: 'Enter', label: 'Pay Slip', bar: 'bottom' },
    ]),
  );
  useKeys((k) => {
    if (k.combo === 'F4') {
      void pickGroup();
      return true;
    }
    return false;
  });
  return (
    <div className="t-rb-screen t-pr-report" data-testid="t-pr-paysheet">
      <Head
        title="Pay Sheet"
        sub={groupId ? `Employee group: ${pay.groups.get(groupId)?.data.name ?? ''}` : 'All employees'}
        period={period}
      />
      <ReportTable
        columns={columns}
        rows={rows}
        totals={sheet.rows.length ? totals : null}
        emptyText="No payroll vouchers in this period. (F2: change period)"
        testId="t-pr-paysheet-table"
        className="t-pr-wide"
      />
    </div>
  );
}

/* ======================================================= attendance sheet */

export function AttendanceSheetScreen({
  params,
}: ScreenProps<{ from?: ISODate; to?: ISODate; groupId?: string }>) {
  const nav = useNav();
  const books = useBooks();
  const pay = usePayroll();
  const [period] = usePeriod(params, true);
  const sheet = useMemo(
    () => attendanceSheet(pay, books, period.from, period.to, params.groupId ?? null),
    [pay, books, period, params.groupId],
  );
  const typeName = (id: string) => pay.attendanceTypes.get(id)?.data.name ?? '';
  const columns: Column[] = [
    { key: 'name', label: 'Employee' },
    ...sheet.typeIds.map((id) => ({
      key: id,
      label: typeName(id),
      width: 120,
      align: 'right' as const,
      sub: attendanceUnit(pay.attendanceTypes.get(id)?.data),
    })),
  ];
  const num = (v: number | undefined) => (v ? String(v) : '');
  const rows: Row[] = sheet.rows.map((r) => ({
    key: r.employeeId,
    cells: {
      name: pay.employees.get(r.employeeId)?.data.name ?? '',
      ...Object.fromEntries(sheet.typeIds.map((id) => [id, num(r.values.get(id))])),
    },
    onEnter: () =>
      nav.push('report.pay-slip', { employeeId: r.employeeId, from: period.from, to: period.to }),
  }));
  useReportExport(() => ({
    title: 'Attendance Sheet',
    subtitle: payPeriodText(period.from, period.to),
    columns: ['Employee', ...sheet.typeIds.map(typeName)],
    rows: [
      ...sheet.rows.map((r) => [
        pay.employees.get(r.employeeId)?.data.name ?? '',
        ...sheet.typeIds.map((id) => r.values.get(id) ?? null),
      ]),
      ['Grand Total', ...sheet.typeIds.map((id) => sheet.totals.get(id) ?? null)],
    ],
  }));
  useButtons(periodButtons());
  return (
    <div className="t-rb-screen t-pr-report" data-testid="t-pr-attsheet">
      <Head title="Attendance Sheet" period={period} />
      <ReportTable
        columns={columns}
        rows={rows}
        totals={
          sheet.rows.length
            ? {
                name: <span className="t-spaced">Grand Total</span>,
                ...Object.fromEntries(sheet.typeIds.map((id) => [id, num(sheet.totals.get(id))])),
              }
            : null
        }
        emptyText="No attendance vouchers in this period. (F2: change period)"
        testId="t-pr-attsheet-table"
      />
    </div>
  );
}

/* ====================================================== payroll statement */

export function PayrollStatementScreen({
  params,
}: ScreenProps<{ payHeadId?: string; from?: ISODate; to?: ISODate }>) {
  if (!params.payHeadId)
    return (
      <PayrollPick
        params={{
          kind: 'payHead',
          next: 'report.payroll-statement',
          nextParams: { from: params.from, to: params.to },
        }}
      />
    );
  return <PayrollStatementView key={params.payHeadId} payHeadId={params.payHeadId} params={params} />;
}

function PayrollStatementView({
  payHeadId,
  params,
}: {
  payHeadId: string;
  params: { from?: ISODate; to?: ISODate };
}) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const pay = usePayroll();
  const [period] = usePeriod(params, false);
  const st = useMemo(
    () => payrollStatement(pay, books, payHeadId, period.from, period.to),
    [pay, books, payHeadId, period],
  );
  const ph = pay.payHeads.get(payHeadId)?.data;
  const columns: Column[] = [
    { key: 'name', label: 'Employee' },
    { key: 'no', label: 'Emp. No.', width: 100 },
    { key: 'amount', label: 'Amount', width: 140, align: 'right' },
  ];
  const rows: Row[] = st.rows.map((r) => ({
    key: r.employeeId,
    cells: {
      name: pay.employees.get(r.employeeId)?.data.name ?? '',
      no: pay.employees.get(r.employeeId)?.data.employeeNo ?? '',
      amount: formatAmount(r.amount),
    },
    onEnter: () =>
      nav.push('report.employee-breakup', { employeeId: r.employeeId, from: period.from, to: period.to }),
  }));
  useReportExport(() => ({
    title: `Payroll Statement: ${ph?.name ?? ''}`,
    subtitle: payPeriodText(period.from, period.to),
    columns: ['Employee', 'Emp. No.', 'Amount'],
    rows: [
      ...st.rows.map((r) => [
        pay.employees.get(r.employeeId)?.data.name ?? '',
        pay.employees.get(r.employeeId)?.data.employeeNo ?? '',
        r.amount,
      ]),
      ['Grand Total', '', st.total],
    ],
  }));
  useButtons(periodButtons([{ key: 'F4', label: 'Pay Head' }]));
  useKeys((k) => {
    if (k.combo === 'F4') {
      void pickOther(app, pay, 'payHead', payHeadId).then(
        (id) =>
          id && nav.replace('report.payroll-statement', { payHeadId: id, from: period.from, to: period.to }),
      );
      return true;
    }
    return false;
  });
  return (
    <div className="t-rb-screen t-pr-report" data-testid="t-pr-statement">
      <Head title={`Payroll Statement: ${ph?.name ?? ''}`} sub={ph?.payHeadType} period={period} />
      <ReportTable
        columns={columns}
        rows={rows}
        headerTop={
          <ReportCaption
            company={app.company?.data.name ?? ''}
            period={payPeriodText(period.from, period.to)}
          />
        }
        totals={
          st.rows.length
            ? {
                name: <span className="t-spaced">Grand Total</span>,
                amount: <span data-testid="t-pr-statement-total">{formatAmount(st.total)}</span>,
              }
            : null
        }
        emptyText="This pay head has no amounts in this period."
        testId="t-pr-statement-table"
      />
    </div>
  );
}

/* =================================================== employee breakup */

export function EmployeeBreakupScreen({
  params,
}: ScreenProps<{ employeeId?: string; from?: ISODate; to?: ISODate }>) {
  if (!params.employeeId)
    return (
      <PayrollPick
        params={{
          kind: 'employee',
          next: 'report.employee-breakup',
          nextParams: { from: params.from, to: params.to },
        }}
      />
    );
  return <EmployeeBreakupView key={params.employeeId} employeeId={params.employeeId} params={params} />;
}

function EmployeeBreakupView({
  employeeId,
  params,
}: {
  employeeId: string;
  params: { from?: ISODate; to?: ISODate };
}) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const pay = usePayroll();
  const [period] = usePeriod(params, false);
  const br = useMemo(
    () => employeeBreakup(pay, books, employeeId, period.from, period.to),
    [pay, books, employeeId, period],
  );
  const emp = pay.employees.get(employeeId)?.data;
  const columns: Column[] = [
    { key: 'name', label: 'Pay Head', width: WIDE_NAME },
    ...br.months.map((m, i) => ({
      key: `m${i}`,
      label: m.label.slice(0, 3),
      width: 92,
      align: 'right' as const,
    })),
    { key: 'total', label: 'Total', width: 120, align: 'right' },
  ];
  const rows: Row[] = br.payHeadIds.map((id) => ({
    key: id,
    cells: {
      name: pay.payslipName(id),
      ...Object.fromEntries(br.months.map((_, i) => [`m${i}`, amt(br.amounts.get(id)?.[i])])),
      total: <b>{formatAmount(br.totals.get(id) ?? 0)}</b>,
    },
    onEnter: () => nav.push('report.payroll-statement', { payHeadId: id, from: period.from, to: period.to }),
  }));
  useReportExport(() => ({
    title: `Employee Pay Head Breakup: ${emp?.name ?? ''}`,
    subtitle: payPeriodText(period.from, period.to),
    columns: ['Pay Head', ...br.months.map((m) => m.label), 'Total'],
    rows: br.payHeadIds.map((id) => [
      pay.payslipName(id),
      ...br.months.map((_, i) => br.amounts.get(id)?.[i] ?? null),
      br.totals.get(id) ?? 0,
    ]),
  }));
  useButtons(periodButtons([{ key: 'F4', label: 'Employee' }]));
  useKeys((k) => {
    if (k.combo === 'F4') {
      void pickOther(app, pay, 'employee', employeeId).then(
        (id) =>
          id && nav.replace('report.employee-breakup', { employeeId: id, from: period.from, to: period.to }),
      );
      return true;
    }
    return false;
  });
  return (
    <div className="t-rb-screen t-pr-report" data-testid="t-pr-breakup">
      <Head title={`Employee Pay Head Breakup: ${emp?.name ?? ''}`} sub={emp?.designation} period={period} />
      <ReportTable
        columns={columns}
        rows={rows}
        emptyText="No payroll vouchers for this employee in this period."
        testId="t-pr-breakup-table"
        className="t-pr-wide"
      />
    </div>
  );
}

/* ===================================================== payroll register */

export function PayrollRegisterScreen({ params }: ScreenProps<{ from?: ISODate; to?: ISODate }>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const pay = usePayroll();
  const [period] = usePeriod(params, false);
  const reg = useMemo(() => payrollRegister(pay, books, period.from, period.to), [pay, books, period]);
  const columns: Column[] = [
    { key: 'name', label: 'Particulars' },
    { key: 'e', label: 'Earnings', width: 140, align: 'right' },
    { key: 'd', label: 'Deductions', width: 140, align: 'right' },
    { key: 'n', label: 'Net Pay', width: 140, align: 'right' },
    { key: 'v', label: 'Vouchers', width: 80, align: 'right' },
  ];
  const rows: Row[] = reg.months.map((m) => ({
    key: m.from,
    cells: {
      name: m.label,
      e: amt(m.earnings),
      d: amt(m.deductions),
      n: amt(m.net),
      v: m.vouchers ? String(m.vouchers) : '',
    },
    onEnter: () => nav.push('report.payroll-vouchers', { from: m.from, to: m.to }),
  }));
  useReportExport(() => ({
    title: 'Payroll Register',
    subtitle: payPeriodText(period.from, period.to),
    columns: ['Month', 'Earnings', 'Deductions', 'Net Pay', 'Vouchers'],
    rows: [
      ...reg.months.map((m) => [m.label, m.earnings, m.deductions, m.net, m.vouchers]),
      ['Grand Total', reg.totals.earnings, reg.totals.deductions, reg.totals.net, reg.totals.vouchers],
    ],
  }));
  useButtons(periodButtons([{ key: 'Enter', label: 'Vouchers', bar: 'bottom' }]));
  return (
    <div className="t-rb-screen t-pr-report" data-testid="t-pr-register">
      <Head title="Payroll Register" period={period} />
      <ReportTable
        columns={columns}
        rows={rows}
        headerTop={
          <ReportCaption
            company={app.company?.data.name ?? ''}
            period={formatPeriod(period.from, period.to)}
          />
        }
        totals={{
          name: <span className="t-spaced">Grand Total</span>,
          e: formatAmount(reg.totals.earnings),
          d: formatAmount(reg.totals.deductions),
          n: <span data-testid="t-pr-register-net">{formatAmount(reg.totals.net)}</span>,
          v: String(reg.totals.vouchers),
        }}
        testId="t-pr-register-table"
      />
    </div>
  );
}

/** Payroll vouchers of a period (from the register); Enter alters the voucher. */
export function PayrollVouchersScreen({ params }: ScreenProps<{ from: ISODate; to: ISODate }>) {
  const nav = useNav();
  const books = useBooks();
  const pay = usePayroll();
  const [period] = usePeriod(params, false);
  const list = useMemo(() => books.vouchersIn(period.from, period.to, ['Payroll']), [books, period]);
  const columns: Column[] = [
    { key: 'date', label: 'Date', width: 90 },
    { key: 'name', label: 'Particulars' },
    { key: 'type', label: 'Vch Type', width: 110 },
    { key: 'no', label: 'Vch No.', width: 80 },
    { key: 'emp', label: 'Employees', width: 90, align: 'right' },
    { key: 'net', label: 'Net Pay', width: 140, align: 'right' },
  ];
  const rows: Row[] = list.map((v) => {
    const net = (v.data.payroll?.employees ?? []).reduce(
      (s, e) => s + payTotals(e.lines, pay.payHeads).net,
      0,
    );
    return {
      key: v.id,
      className: v.data.isCancelled ? 'is-cancelled' : undefined,
      cells: {
        date: formatDate(v.data.date),
        name: v.data.isCancelled ? '(cancelled)' : books.particularsOf(v),
        type: books.voucherTypeName(v),
        no: v.data.number,
        emp: String(v.data.payroll?.employees.length ?? ''),
        net: v.data.isCancelled ? '' : formatAmount(net),
      },
      onEnter: () => nav.push('voucher.entry', { voucherId: v.id }),
    };
  });
  useReportExport(() => ({
    title: 'Payroll Vouchers',
    subtitle: formatPeriod(period.from, period.to),
    columns: columns.map((c) => String(c.label)),
    rows: rows.map((r) => columns.map((c) => String(r.cells[c.key] ?? ''))),
  }));
  useButtons(periodButtons([{ key: 'Enter', label: 'Alter', bar: 'bottom' }]));
  return (
    <div className="t-rb-screen t-pr-report" data-testid="t-pr-vouchers">
      <Head title="Payroll Vouchers" period={period} />
      <ReportTable
        columns={columns}
        rows={rows}
        emptyText="No payroll vouchers in this period."
        testId="t-pr-vouchers-table"
      />
    </div>
  );
}
