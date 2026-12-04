'use client';

/**
 * Payroll statutory reports (Display More Reports → Payroll Reports → Statutory Reports,
 * shown when F11 "Enable Payroll Statutory" is on):
 *
 *   report.pf-monthly                 {from?, to?}   PF Monthly Statement; F8 ECR file (EPFO ECR 2.0 text)
 *   report.esi-monthly                {from?, to?}   ESI Monthly Contribution; F8 MC template (CSV)
 *   report.pt-computation             {from?, to?}   Professional Tax computation
 *   report.form-24q                   {fy?, quarter?} Form 24Q Annexure I (Annexure II in Q4, F8)
 *   report.form-16                    {employeeId?, fy?} Form 16 Part B (salary and tax of the year)
 *   report.payroll-stat-computation   {from?, to?}   liability / paid / balance of PF, ESI, PT, TDS
 *
 * Every report: company + period caption, F2/Alt+F2 period (24Q / Form 16: F4), Esc back,
 * Enter drills down, Ctrl+E export, Ctrl+P print, right button bar, mouse.
 */
import { useMemo, useState } from 'react';
import {
  annualTax,
  ecrText,
  esiMcRows,
  esiMonthly,
  ESI_MC_COLUMNS,
  form24qAnnexure1,
  fyStartOf,
  pfMonthly,
  ptComputation,
  quarterPeriod,
  statLiability,
  statutoryConfig,
  STATUTORY_PAY_TYPES,
  STATUTORY_TYPE_TITLE,
  payrollTotals,
  type StatTaxId,
} from '@/lib/tally/engine/payroll-statutory';
import { addDays, addMonths, formatAmount, formatDate, round2 } from '@/lib/tally/format';
import type { ISODate, StatutoryPayType } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import { useKeys } from '../../core/keys';
import type { ScreenProps } from '../../core/screens';
import { ReportTable, type Column, type Row } from '../../ui/Report';
import { pickFromList, useReportQuit } from '../reports-books/common';
import { downloadFile } from '../utilities/files';
import { toCsv } from '../utilities/io';
import { usePayroll } from './common';
import {
  amt,
  Head,
  payPeriodText,
  periodButtons,
  PayrollPick,
  pickOther,
  usePeriod,
  WIDE_NAME,
} from './reports';

const num = (n: number) => formatAmount(n);

function fileMonth(from: ISODate): string {
  return from.slice(0, 7).replace('-', '');
}

/* ===================================================== PF monthly statement */

export function PfMonthlyScreen({ params }: ScreenProps<{ from?: ISODate; to?: ISODate }>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const pay = usePayroll();
  const [period] = usePeriod(params ?? {}, true);
  const st = useMemo(() => pfMonthly(pay, books, period.from, period.to), [pay, books, period]);
  const cfg = statutoryConfig(books.company.data);
  const columns: Column[] = [
    { key: 'name', label: 'Name of Employee', width: WIDE_NAME },
    { key: 'uan', label: 'UAN', width: 130 },
    { key: 'gross', label: 'Gross Wages', width: 110, align: 'right' },
    { key: 'epfW', label: 'EPF Wages', width: 90, align: 'right' },
    { key: 'epsW', label: 'EPS Wages', width: 90, align: 'right' },
    { key: 'edliW', label: 'EDLI Wages', width: 90, align: 'right' },
    { key: 'ee', label: 'EPF', sub: "Employee's", width: 80, align: 'right' },
    { key: 'eps', label: 'EPS', sub: 'A/c 10', width: 80, align: 'right' },
    { key: 'er', label: 'EPF-EPS', sub: "Employer's", width: 80, align: 'right' },
    { key: 'ncp', label: 'NCP Days', width: 64, align: 'right' },
    { key: 'edli', label: 'EDLI', sub: 'A/c 21', width: 70, align: 'right' },
    { key: 'admin', label: 'Admin', sub: 'A/c 2', width: 70, align: 'right' },
  ];
  const rows: Row[] = st.rows.map((r) => ({
    key: r.employeeId,
    className: r.uan ? undefined : 't-pr-warn',
    cells: {
      name: r.name,
      uan: r.uan || '(no UAN)',
      gross: num(r.gross),
      epfW: num(r.epfWages),
      epsW: amt(r.epsWages),
      edliW: num(r.edliWages),
      ee: amt(r.ee),
      eps: amt(r.eps),
      er: amt(r.erEpf),
      ncp: r.ncpDays ? String(r.ncpDays) : '',
      edli: amt(r.edli),
      admin: amt(r.admin),
    },
    onEnter: () =>
      nav.push('report.pay-slip', { employeeId: r.employeeId, from: period.from, to: period.to }),
  }));
  const t = st.totals;
  const exportEcr = () => {
    if (!st.rows.length) {
      app.notify('No PF contributions in this period.', 'error');
      return;
    }
    const text = ecrText(st);
    if (!text) {
      app.notify('No member has a UAN: enter UANs in the Employee masters.', 'error');
      return;
    }
    downloadFile(
      `${text}\n`,
      `ECR_${cfg.pf.establishmentCode || 'PF'}_${fileMonth(period.from)}.txt`,
      'text/plain',
    );
    app.notify(
      st.missingUan.length
        ? `ECR file saved. Left out (no UAN): ${st.missingUan.join(', ')}.`
        : `ECR file saved (${st.rows.length} member${st.rows.length > 1 ? 's' : ''}).`,
      st.missingUan.length ? 'info' : 'success',
    );
  };
  useReportExport(() => ({
    title: 'PF Monthly Statement',
    subtitle: payPeriodText(period.from, period.to),
    columns: [
      'Name of Employee',
      'UAN',
      'Gross Wages',
      'EPF Wages',
      'EPS Wages',
      'EDLI Wages',
      'EPF (Employee)',
      'EPS (A/c 10)',
      'EPF-EPS (Employer)',
      'NCP Days',
      'EDLI (A/c 21)',
      'Admin (A/c 2)',
    ],
    rows: [
      ...st.rows.map((r) => [
        r.name,
        r.uan,
        r.gross,
        r.epfWages,
        r.epsWages,
        r.edliWages,
        r.ee,
        r.eps,
        r.erEpf,
        r.ncpDays,
        r.edli,
        r.admin,
      ]),
      [
        'Total',
        '',
        t.gross,
        t.epfWages,
        t.epsWages,
        t.edliWages,
        t.ee,
        t.eps,
        t.erEpf,
        t.ncpDays,
        t.edli,
        t.admin,
      ],
      ['A/c 1', '', null, null, null, null, st.accounts.ac1, null, null, null, null, null],
      [
        'A/c 2 (admin, minimum applied)',
        '',
        null,
        null,
        null,
        null,
        st.accounts.ac2,
        null,
        null,
        null,
        null,
        null,
      ],
      ['A/c 10', '', null, null, null, null, st.accounts.ac10, null, null, null, null, null],
      ['A/c 21', '', null, null, null, null, st.accounts.ac21, null, null, null, null, null],
      ['A/c 22', '', null, null, null, null, st.accounts.ac22, null, null, null, null, null],
      ['Total challan', '', null, null, null, null, st.accounts.total, null, null, null, null, null],
    ],
  }));
  useButtons(
    periodButtons([
      { key: 'F8', label: 'ECR File', action: exportEcr },
      { key: 'Enter', label: 'Pay Slip', bar: 'bottom' },
    ]),
  );
  useKeys((k) => {
    if (k.combo === 'F8') {
      exportEcr();
      return true;
    }
    return false;
  });
  return (
    <div className="t-rb-screen t-pr-report" data-testid="t-pr-pfmonthly">
      <Head
        title="PF Monthly Statement"
        sub={`Establishment code: ${cfg.pf.establishmentCode || '(not set)'}`}
        period={period}
      />
      <ReportTable
        columns={columns}
        rows={rows}
        totals={
          st.rows.length
            ? {
                name: <span className="t-spaced">Grand Total</span>,
                gross: num(t.gross),
                epfW: num(t.epfWages),
                epsW: num(t.epsWages),
                edliW: num(t.edliWages),
                ee: <span data-testid="t-pr-pf-ee-total">{num(t.ee)}</span>,
                eps: num(t.eps),
                er: num(t.erEpf),
                ncp: t.ncpDays ? String(t.ncpDays) : '',
                edli: num(t.edli),
                admin: num(t.admin),
              }
            : null
        }
        emptyText="No PF contributions in this period. (F2: change period)"
        testId="t-pr-pfmonthly-table"
        className="t-pr-wide"
      />
      {st.rows.length ? (
        <div className="t-pr-rfoot" data-testid="t-pr-pf-accounts">
          <span>
            A/c 1 <b>{num(st.accounts.ac1)}</b>
          </span>
          <span>
            A/c 2 <b>{num(st.accounts.ac2)}</b>
          </span>
          <span>
            A/c 10 <b>{num(st.accounts.ac10)}</b>
          </span>
          <span>
            A/c 21 <b>{num(st.accounts.ac21)}</b>
          </span>
          <span>
            A/c 22 <b>{num(st.accounts.ac22)}</b>
          </span>
          <span>
            Total challan <b data-testid="t-pr-pf-challan">{num(st.accounts.total)}</b>
          </span>
        </div>
      ) : null}
    </div>
  );
}

/* ====================================================== ESI monthly contribution */

export function EsiMonthlyScreen({ params }: ScreenProps<{ from?: ISODate; to?: ISODate }>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const pay = usePayroll();
  const [period] = usePeriod(params ?? {}, true);
  const esi = useMemo(() => esiMonthly(pay, books, period.from, period.to), [pay, books, period]);
  const cfg = statutoryConfig(books.company.data);
  const columns: Column[] = [
    { key: 'name', label: 'Name of Employee', width: WIDE_NAME },
    { key: 'ip', label: 'IP Number', width: 110 },
    { key: 'days', label: 'Days Paid', width: 70, align: 'right' },
    { key: 'wages', label: 'Total Monthly Wages', width: 120, align: 'right' },
    { key: 'ee', label: "Employee's", sub: 'Contribution', width: 96, align: 'right' },
    { key: 'er', label: "Employer's", sub: 'Contribution', width: 96, align: 'right' },
    { key: 'total', label: 'Total', width: 96, align: 'right' },
    { key: 'reason', label: 'Reason Code', width: 70, align: 'right' },
    { key: 'lwd', label: 'Last Working Day', width: 96 },
  ];
  const rows: Row[] = esi.rows.map((r) => ({
    key: r.employeeId,
    className: r.ipNumber ? undefined : 't-pr-warn',
    cells: {
      name: r.name,
      ip: r.ipNumber || '(no IP No.)',
      days: String(r.days),
      wages: num(r.wages),
      ee: amt(r.ee),
      er: amt(r.er),
      total: num(round2(r.ee + r.er)),
      reason: String(r.reasonCode),
      lwd: r.lastWorkingDay ? formatDate(r.lastWorkingDay) : '',
    },
    onEnter: () =>
      nav.push('report.pay-slip', { employeeId: r.employeeId, from: period.from, to: period.to }),
  }));
  const exportMc = () => {
    if (!esi.rows.length) {
      app.notify('No ESI contributions in this period.', 'error');
      return;
    }
    const csv = toCsv([[...ESI_MC_COLUMNS], ...esiMcRows(esi.rows)]);
    downloadFile(csv, `ESI_MC_${cfg.esi.employerCode || 'ESI'}_${fileMonth(period.from)}.csv`, 'text/csv');
    app.notify(
      esi.missingIp.length
        ? `MC template saved. No IP number: ${esi.missingIp.join(', ')}.`
        : 'MC template saved (open it in Excel and save as .xls for the ESIC portal).',
      esi.missingIp.length ? 'info' : 'success',
    );
  };
  useReportExport(() => ({
    title: 'ESI Monthly Contribution',
    subtitle: payPeriodText(period.from, period.to),
    columns: [...ESI_MC_COLUMNS, "Employee's Contribution", "Employer's Contribution"],
    rows: [
      ...esiMcRows(esi.rows).map((r, i) => [...r, esi.rows[i]!.ee, esi.rows[i]!.er]),
      ['', 'Total', null, esi.totals.wages, null, '', esi.totals.ee, esi.totals.er],
    ],
  }));
  useButtons(
    periodButtons([
      { key: 'F8', label: 'MC Template', action: exportMc },
      { key: 'Enter', label: 'Pay Slip', bar: 'bottom' },
    ]),
  );
  useKeys((k) => {
    if (k.combo === 'F8') {
      exportMc();
      return true;
    }
    return false;
  });
  return (
    <div className="t-rb-screen t-pr-report" data-testid="t-pr-esimonthly">
      <Head
        title="ESI Monthly Contribution"
        sub={`Employer code: ${cfg.esi.employerCode || '(not set)'}`}
        period={period}
      />
      <ReportTable
        columns={columns}
        rows={rows}
        totals={
          esi.rows.length
            ? {
                name: <span className="t-spaced">Grand Total</span>,
                wages: num(esi.totals.wages),
                ee: <span data-testid="t-pr-esi-ee-total">{num(esi.totals.ee)}</span>,
                er: num(esi.totals.er),
                total: num(esi.totals.total),
              }
            : null
        }
        emptyText="No ESI contributions in this period. (F2: change period)"
        testId="t-pr-esimonthly-table"
        className="t-pr-wide"
      />
    </div>
  );
}

/* ========================================================== PT computation */

export function PtComputationScreen({ params }: ScreenProps<{ from?: ISODate; to?: ISODate }>) {
  const nav = useNav();
  const books = useBooks();
  const pay = usePayroll();
  const [period] = usePeriod(params ?? {}, true);
  const pt = useMemo(() => ptComputation(pay, books, period.from, period.to), [pay, books, period]);
  const cfg = statutoryConfig(books.company.data);
  const columns: Column[] = [
    { key: 'name', label: 'Name of Employee' },
    { key: 'gross', label: 'Gross Salary', width: 120, align: 'right' },
    { key: 'slab', label: 'PT as per Slab', width: 120, align: 'right' },
    { key: 'ded', label: 'PT Deducted', width: 120, align: 'right' },
    { key: 'diff', label: 'Difference', width: 110, align: 'right' },
  ];
  const rows: Row[] = pt.rows.map((r) => ({
    key: r.employeeId,
    className: r.deducted !== r.asPerSlab ? 't-pr-warn' : undefined,
    cells: {
      name: r.name,
      gross: num(r.gross),
      slab: amt(r.asPerSlab),
      ded: amt(r.deducted),
      diff: amt(round2(r.asPerSlab - r.deducted)),
    },
    onEnter: () =>
      nav.push('report.pay-slip', { employeeId: r.employeeId, from: period.from, to: period.to }),
  }));
  useReportExport(() => ({
    title: 'Professional Tax Computation',
    subtitle: `${payPeriodText(period.from, period.to)} · ${pt.state}`,
    columns: ['Name of Employee', 'Gross Salary', 'PT as per Slab', 'PT Deducted', 'Difference'],
    rows: [
      ...pt.rows.map((r) => [r.name, r.gross, r.asPerSlab, r.deducted, round2(r.asPerSlab - r.deducted)]),
      [
        'Total',
        pt.totals.gross,
        pt.totals.asPerSlab,
        pt.totals.deducted,
        round2(pt.totals.asPerSlab - pt.totals.deducted),
      ],
    ],
  }));
  useButtons(periodButtons([{ key: 'Enter', label: 'Pay Slip', bar: 'bottom' }]));
  return (
    <div className="t-rb-screen t-pr-report" data-testid="t-pr-ptcomp">
      <Head
        title="Professional Tax Computation"
        sub={`State: ${pt.state || '(not set)'}${cfg.pt.registrationNo ? ` · Registration No.: ${cfg.pt.registrationNo}` : ''}`}
        period={period}
      />
      <ReportTable
        columns={columns}
        rows={rows}
        totals={
          pt.rows.length
            ? {
                name: <span className="t-spaced">Grand Total</span>,
                gross: num(pt.totals.gross),
                slab: num(pt.totals.asPerSlab),
                ded: <span data-testid="t-pr-pt-total">{num(pt.totals.deducted)}</span>,
                diff: amt(round2(pt.totals.asPerSlab - pt.totals.deducted)),
              }
            : null
        }
        emptyText="No Professional Tax in this period. (F2: change period)"
        testId="t-pr-ptcomp-table"
      />
    </div>
  );
}

/* ================================================================ Form 24Q */

type Quarter = 1 | 2 | 3 | 4;

function quarterOf(date: ISODate): Quarter {
  const m = Number(date.slice(5, 7));
  return (m >= 4 && m <= 6 ? 1 : m >= 7 && m <= 9 ? 2 : m >= 10 ? 3 : 4) as Quarter;
}

function fyText(fy: ISODate): string {
  const y = Number(fy.slice(0, 4));
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}

export function Form24QScreen({ params }: ScreenProps<{ fy?: ISODate; quarter?: Quarter }>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const pay = usePayroll();
  const [fy, setFy] = useState<ISODate>(() => params?.fy ?? fyStartOf(app.date));
  const [quarter, setQuarter] = useState<Quarter>(() => params?.quarter ?? quarterOf(app.date));
  const [annexure, setAnnexure] = useState<1 | 2>(1);
  const q = quarterPeriod(fy, quarter);
  const ann2 = annexure === 2 && quarter === 4;
  const rows1 = useMemo(() => form24qAnnexure1(pay, books, q.from, q.to), [pay, books, q.from, q.to]);
  const rows2 = useMemo(
    () =>
      ann2
        ? pay
            .sortedEmployees()
            .map((e) => annualTax(pay, books, e.id, fy))
            .filter((a) => a.salary.gross > 0 || a.tdsDeducted > 0)
        : [],
    [ann2, pay, books, fy],
  );
  const cfg = statutoryConfig(books.company.data);
  useReportQuit();

  const pickQuarter = async () => {
    const fys = [-1, 0, 1].map((d) => addMonths(fy, d * 12));
    const options = fys.flatMap((f) =>
      ([1, 2, 3, 4] as const).map((n) => {
        const p = quarterPeriod(f, n);
        return {
          id: `${f}|${n}`,
          label: `Q${n} ${fyText(f)}`,
          sub: `${formatDate(p.from)} to ${formatDate(p.to)}`,
        };
      }),
    );
    const id = await pickFromList(app, {
      heading: 'Quarter',
      company: app.company?.data.name,
      listTitle: 'List of Quarters',
      options,
      initialId: `${fy}|${quarter}`,
    });
    if (!id) return;
    const [f, n] = id.split('|');
    setFy(f!);
    setQuarter(Number(n) as Quarter);
    if (Number(n) !== 4) setAnnexure(1);
  };

  const columns1: Column[] = [
    { key: 'sl', label: 'Sl.', width: 40, align: 'right' },
    { key: 'name', label: 'Name of Employee', width: WIDE_NAME },
    { key: 'pan', label: 'PAN', width: 100 },
    { key: 'paid', label: 'Date of Payment', width: 96 },
    { key: 'amount', label: 'Amount Paid/Credited', width: 130, align: 'right' },
    { key: 'tds', label: 'Tax Deducted', width: 100, align: 'right' },
    { key: 'dep', label: 'Deposited on', width: 96 },
    { key: 'challan', label: 'Challan / Reference', width: 170 },
  ];
  const view1: Row[] = rows1.map((r, i) => ({
    key: `${r.employeeId}|${r.paidOn}`,
    className: r.pan ? undefined : 't-pr-warn',
    cells: {
      sl: String(i + 1),
      name: r.name,
      pan: r.pan || 'PANNOTAVBL',
      paid: formatDate(r.paidOn),
      amount: num(r.amountPaid),
      tds: amt(r.tds),
      dep: r.depositedOn ? formatDate(r.depositedOn) : '',
      challan: r.challan,
    },
    onEnter: () => nav.push('report.form-16', { employeeId: r.employeeId, fy }),
  }));
  const tot1 = {
    amount: round2(rows1.reduce((s, r) => s + r.amountPaid, 0)),
    tds: round2(rows1.reduce((s, r) => s + r.tds, 0)),
  };
  const columns2: Column[] = [
    { key: 'name', label: 'Name of Employee', width: WIDE_NAME },
    { key: 'pan', label: 'PAN', width: 100 },
    { key: 'regime', label: 'Regime', width: 60 },
    { key: 'gross', label: 'Gross Salary', width: 110, align: 'right' },
    { key: 'ded16', label: 'Deductions u/s 16', width: 110, align: 'right' },
    { key: 'via', label: 'Chapter VI-A', width: 100, align: 'right' },
    { key: 'taxable', label: 'Taxable Income', width: 110, align: 'right' },
    { key: 'tax', label: 'Tax incl. Cess', width: 100, align: 'right' },
    { key: 'tds', label: 'TDS Deducted', width: 100, align: 'right' },
    { key: 'bal', label: 'Shortfall/Excess', width: 110, align: 'right' },
  ];
  const view2: Row[] = rows2.map((a) => {
    const emp = pay.employees.get(a.employeeId)?.data;
    return {
      key: a.employeeId,
      cells: {
        name: emp?.name ?? '',
        pan: emp?.pan || 'PANNOTAVBL',
        regime: a.regime === 'new' ? 'New' : 'Old',
        gross: num(a.salary.gross),
        ded16: amt(a.salary.standardDeduction + a.salary.professionalTax),
        via: amt(a.salary.chapterVIA),
        taxable: num(a.salary.taxable),
        tax: amt(a.tax.total),
        tds: amt(a.tdsDeducted),
        bal: a.balance ? formatAmount(a.balance) : '',
      },
      onEnter: () => nav.push('report.form-16', { employeeId: a.employeeId, fy }),
    };
  });

  useReportExport(() =>
    ann2
      ? {
          title: `Form 24Q Annexure II (FY ${fyText(fy)})`,
          subtitle: `TAN ${cfg.incomeTax.tan}`,
          columns: columns2.map((c) => String(c.label)),
          rows: rows2.map((a) => {
            const emp = pay.employees.get(a.employeeId)?.data;
            return [
              emp?.name ?? '',
              emp?.pan || 'PANNOTAVBL',
              a.regime === 'new' ? 'New' : 'Old',
              a.salary.gross,
              round2(a.salary.standardDeduction + a.salary.professionalTax),
              a.salary.chapterVIA,
              a.salary.taxable,
              a.tax.total,
              a.tdsDeducted,
              a.balance,
            ];
          }),
        }
      : {
          title: `Form 24Q Annexure I (Q${quarter} FY ${fyText(fy)})`,
          subtitle: `TAN ${cfg.incomeTax.tan}`,
          columns: columns1.map((c) => String(c.label)),
          rows: [
            ...rows1.map((r, i) => [
              i + 1,
              r.name,
              r.pan || 'PANNOTAVBL',
              formatDate(r.paidOn),
              r.amountPaid,
              r.tds,
              r.depositedOn ? formatDate(r.depositedOn) : '',
              r.challan,
            ]),
            ['', 'Total', '', '', tot1.amount, tot1.tds, '', ''],
          ],
        },
  );
  useButtons([
    { key: 'F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
    { key: 'F4', label: 'Quarter', action: () => void pickQuarter() },
    {
      key: 'F8',
      label: ann2 ? 'Annexure I' : 'Annexure II',
      disabled: quarter !== 4,
      action: () => quarter === 4 && setAnnexure((a) => (a === 1 ? 2 : 1)),
    },
    { key: 'Enter', label: 'Form 16', bar: 'bottom' },
    { key: 'Ctrl+Q', label: 'Quit', bar: 'bottom' },
  ]);
  useKeys((k) => {
    switch (k.combo) {
      case 'F2':
      case 'Alt+F2':
      case 'F4':
        void pickQuarter();
        return true;
      case 'F8':
        if (quarter === 4) setAnnexure((a) => (a === 1 ? 2 : 1));
        else app.notify('Annexure II is filed with the fourth quarter.');
        return true;
    }
    return false;
  });
  const period = { from: q.from, to: q.to };
  return (
    <div className="t-rb-screen t-pr-report" data-testid="t-pr-form24q">
      <Head
        title={ann2 ? 'Form 24Q: Annexure II' : 'Form 24Q: Annexure I'}
        sub={`Q${quarter} FY ${fyText(fy)} · TAN: ${cfg.incomeTax.tan || '(not set)'}`}
        period={period}
      />
      {ann2 ? (
        <ReportTable
          key="a2"
          columns={columns2}
          rows={view2}
          emptyText="No salary paid in this year."
          testId="t-pr-24q-ann2"
          className="t-pr-wide"
        />
      ) : (
        <ReportTable
          key="a1"
          columns={columns1}
          rows={view1}
          totals={
            rows1.length
              ? {
                  name: <span className="t-spaced">Grand Total</span>,
                  amount: num(tot1.amount),
                  tds: <span data-testid="t-pr-24q-tds">{num(tot1.tds)}</span>,
                }
              : null
          }
          emptyText="No salary paid in this quarter. (F4: change quarter)"
          testId="t-pr-24q-ann1"
          className="t-pr-wide"
        />
      )}
    </div>
  );
}

/* ============================================================ Form 16 Part B */

export function Form16Screen({ params }: ScreenProps<{ employeeId?: string; fy?: ISODate }>) {
  const nav = useNav();
  if (!params?.employeeId)
    return (
      <PayrollPick params={{ kind: 'employee', next: 'report.form-16', nextParams: { fy: params?.fy } }} />
    );
  return (
    <Form16View
      key={params.employeeId}
      employeeId={params.employeeId}
      fyParam={params.fy}
      onEmployee={(id, fy) => nav.replace('report.form-16', { employeeId: id, fy })}
    />
  );
}

function Form16View({
  employeeId,
  fyParam,
  onEmployee,
}: {
  employeeId: string;
  fyParam?: ISODate;
  onEmployee: (id: string, fy: ISODate) => void;
}) {
  const app = useTally();
  const books = useBooks();
  const pay = usePayroll();
  const [fy, setFy] = useState<ISODate>(() => fyParam ?? fyStartOf(app.date));
  const a = useMemo(() => annualTax(pay, books, employeeId, fy), [pay, books, employeeId, fy]);
  const emp = pay.employees.get(employeeId)?.data;
  const order = useMemo(() => pay.sortedEmployees().map((e) => e.id), [pay]);
  const cfg = statutoryConfig(books.company.data);
  useReportQuit();
  const s = a.salary;
  const t = a.tax;
  const old = a.regime === 'old';
  const decl = emp?.taxDeclarations ?? {};
  const lines: {
    key: string;
    label: string;
    amount?: number;
    total?: number;
    level?: number;
    bold?: boolean;
  }[] = [
    { key: 'g', label: '1. Gross salary: salary as per section 17(1)', total: s.gross, bold: true },
    ...(old
      ? [{ key: 'hra', label: '2. Less: allowance exempt u/s 10 (HRA)', amount: s.hraExemption, level: 1 }]
      : []),
    { key: 'sd', label: 'Standard deduction u/s 16(ia)', amount: s.standardDeduction, level: 1 },
    ...(old
      ? [{ key: 'pt', label: 'Tax on employment u/s 16(iii)', amount: s.professionalTax, level: 1 }]
      : []),
    {
      key: 'sal',
      label: '3. Income chargeable under the head "Salaries"',
      total: s.salaryIncome,
      bold: true,
    },
    ...(old
      ? [
          {
            key: 'hl',
            label: '4. Less: interest on housing loan u/s 24(b)',
            amount: s.homeLoanInterest,
            level: 1,
          },
        ]
      : []),
    ...(old
      ? [
          { key: 'via', label: '5. Deductions under Chapter VI-A', amount: s.chapterVIA, level: 1 },
          { key: '80c', label: 'Section 80C', amount: Math.min(decl.sec80C ?? 0, 150000), level: 2 },
          {
            key: '80ccd',
            label: 'Section 80CCD(1B)',
            amount: Math.min(decl.sec80CCD1B ?? 0, 50000),
            level: 2,
          },
          { key: '80d', label: 'Section 80D', amount: Math.min(decl.sec80D ?? 0, 100000), level: 2 },
          { key: 'oth', label: 'Other deductions', amount: decl.otherDeductions ?? 0, level: 2 },
        ]
      : []),
    { key: 'ti', label: '6. Total taxable income', total: s.taxable, bold: true },
    { key: 'tax', label: '7. Tax on total income', amount: t.tax, level: 1 },
    { key: 'reb', label: '8. Rebate under section 87A', amount: t.rebate, level: 1 },
    { key: 'sur', label: '9. Surcharge', amount: t.surcharge, level: 1 },
    { key: 'cess', label: '10. Health and education cess (4%)', amount: t.cess, level: 1 },
    { key: 'pay', label: '11. Tax payable (rounded u/s 288B)', total: t.total, bold: true },
    { key: 'tds', label: '12. Tax deducted at source', total: a.tdsDeducted },
    {
      key: 'bal',
      label: a.balance >= 0 ? '13. Balance tax payable' : '13. Tax deducted in excess',
      total: Math.abs(a.balance),
      bold: true,
    },
  ];
  const columns: Column[] = [
    { key: 'name', label: 'Particulars' },
    { key: 'amount', label: 'Amount', width: 130, align: 'right' },
    { key: 'total', label: 'Total', width: 130, align: 'right' },
  ];
  const rows: Row[] = lines.map((l) => ({
    key: l.key,
    level: l.level,
    bold: l.bold,
    selectable: true,
    cells: {
      name: l.label,
      amount: l.amount !== undefined ? formatAmount(l.amount) : '',
      total:
        l.total !== undefined ? <span data-testid={`t-pr-f16-${l.key}`}>{formatAmount(l.total)}</span> : '',
    },
  }));
  useReportExport(() => ({
    title: `Form 16 Part B: ${emp?.name ?? ''}`,
    subtitle: `FY ${fyText(fy)} · PAN ${emp?.pan ?? ''} · ${old ? 'Old regime' : 'New regime (115BAC)'}`,
    columns: ['Particulars', 'Amount', 'Total'],
    rows: lines.map((l) => [l.label, l.amount ?? null, l.total ?? null]),
  }));
  const shiftFy = (d: number) => setFy((f) => addMonths(f, d * 12));
  /** PgUp / PgDn: previous / next employee (before the table's own paging). */
  const neighbour = (combo: string): boolean => {
    if (combo !== 'PageUp' && combo !== 'PageDown') return false;
    const next = order[order.indexOf(employeeId) + (combo === 'PageDown' ? 1 : -1)];
    if (next) onEmployee(next, fy);
    else app.notify(combo === 'PageDown' ? 'This is the last employee.' : 'This is the first employee.');
    return true;
  };
  useButtons([
    { key: 'F2', label: 'Year' },
    { key: 'F3', label: 'Company' },
    { key: 'F4', label: 'Employee' },
    { key: 'PageUp', label: 'Previous' },
    { key: 'PageDown', label: 'Next' },
    { key: 'Ctrl+Q', label: 'Quit', bar: 'bottom' },
  ]);
  useKeys((k) => {
    switch (k.combo) {
      case 'F2':
      case 'Alt+F2': {
        const options = [-2, -1, 0, 1].map((d) => {
          const f = addMonths(fyStartOf(app.date), d * 12);
          return { id: f, label: `FY ${fyText(f)}` };
        });
        void pickFromList(app, {
          heading: 'Financial Year',
          company: app.company?.data.name,
          listTitle: 'List of Financial Years',
          options,
          initialId: fy,
        }).then((id) => id && setFy(id));
        return true;
      }
      case '+':
      case '=':
        shiftFy(1);
        return true;
      case '-':
        shiftFy(-1);
        return true;
      case 'F4':
        void pickOther(app, pay, 'employee', employeeId).then((id) => id && onEmployee(id, fy));
        return true;
      case 'PageUp':
      case 'PageDown':
        return neighbour(k.combo);
    }
    return false;
  });
  if (!emp) return <div className="t-missing">This employee no longer exists.</div>;
  const period = { from: fy, to: addDays(addMonths(fy, 12), -1) };
  return (
    <div className="t-rb-screen t-pr-report" data-testid="t-pr-form16">
      <Head
        title={`Form 16 Part B: ${emp.name}`}
        sub={`PAN: ${emp.pan || 'PANNOTAVBL'} · ${old ? 'Old regime' : 'New regime (section 115BAC)'} · TAN: ${cfg.incomeTax.tan || '(not set)'} · Period ${formatDate(a.from)} to ${formatDate(a.to)}`}
        period={period}
      />
      <ReportTable columns={columns} rows={rows} onKey={neighbour} testId="t-pr-form16-table" />
    </div>
  );
}

/* ================================================ payroll statutory computation */

const TAXES: { tax: StatTaxId; label: string; screen: string }[] = [
  { tax: 'PF', label: 'Provident Fund', screen: 'report.pf-monthly' },
  { tax: 'ESI', label: 'Employee State Insurance', screen: 'report.esi-monthly' },
  { tax: 'PT', label: 'Professional Tax', screen: 'report.pt-computation' },
  { tax: 'Income Tax', label: 'Income Tax (TDS on Salary)', screen: 'report.form-24q' },
];

export function PayrollStatComputationScreen({ params }: ScreenProps<{ from?: ISODate; to?: ISODate }>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const pay = usePayroll();
  const [period] = usePeriod(params ?? {}, true);
  const upTo = app.date > period.to ? app.date : period.to;
  const data = useMemo(() => {
    const totals = payrollTotals(pay, books, period.from, period.to);
    const byType = new Map<StatutoryPayType, number>();
    for (const e of totals.values())
      for (const [t, v] of Object.entries(e.byType) as [StatutoryPayType, number][])
        byType.set(t, round2((byType.get(t) ?? 0) + v));
    return TAXES.map((x) => ({
      ...x,
      types: STATUTORY_PAY_TYPES.filter((t) => t.tax === x.tax && byType.get(t.type)).map((t) => ({
        type: t.type,
        amount: byType.get(t.type)!,
      })),
      liability: statLiability(pay, books, x.tax, period.from, period.to, upTo),
    }));
  }, [pay, books, period, upTo]);
  const columns: Column[] = [
    { key: 'name', label: 'Particulars' },
    { key: 'liab', label: 'Liability', width: 130, align: 'right' },
    { key: 'paid', label: 'Paid', width: 130, align: 'right' },
    { key: 'bal', label: 'Balance', width: 130, align: 'right' },
  ];
  const drill = (x: (typeof data)[number]) => () =>
    x.tax === 'Income Tax'
      ? nav.push('report.form-24q', { fy: fyStartOf(period.from), quarter: quarterOf(period.from) })
      : nav.push(x.screen, { from: period.from, to: period.to });
  const rows: Row[] = [];
  const exportRows: (string | number | null)[][] = [];
  for (const x of data) {
    const l = x.liability;
    const extra = x.tax === 'PF' ? l.adminShortfall : 0;
    exportRows.push([x.label, round2(l.accrued + extra), l.paid, round2(l.pending + extra)]);
    for (const t of x.types) exportRows.push([`  ${STATUTORY_TYPE_TITLE[t.type]}`, t.amount, null, null]);
    if (extra) exportRows.push(['  Admin charges minimum (A/c No. 2)', extra, null, null]);
    rows.push({
      key: x.tax,
      bold: true,
      cells: {
        name: x.label,
        liab: num(round2(l.accrued + extra)),
        paid: amt(l.paid),
        bal: (
          <span data-testid={`t-pr-stat-bal-${x.tax.replace(' ', '-')}`}>
            {num(round2(l.pending + extra))}
          </span>
        ),
      },
      onEnter: drill(x),
    });
    for (const t of x.types)
      rows.push({
        key: `${x.tax}|${t.type}`,
        level: 1,
        cells: { name: STATUTORY_TYPE_TITLE[t.type], liab: num(t.amount) },
        onEnter: drill(x),
      });
    if (extra)
      rows.push({
        key: `${x.tax}|min`,
        level: 1,
        italic: true,
        cells: { name: 'Admin charges minimum (A/c No. 2), paid with the challan', liab: num(extra) },
        onEnter: drill(x),
      });
  }
  const grand = data.reduce(
    (s, x) => {
      const extra = x.tax === 'PF' ? x.liability.adminShortfall : 0;
      return {
        liab: round2(s.liab + x.liability.accrued + extra),
        paid: round2(s.paid + x.liability.paid),
        bal: round2(s.bal + x.liability.pending + extra),
      };
    },
    { liab: 0, paid: 0, bal: 0 },
  );
  useReportExport(() => ({
    title: 'Payroll Statutory Computation',
    subtitle: payPeriodText(period.from, period.to),
    columns: ['Particulars', 'Liability', 'Paid', 'Balance'],
    rows: [...exportRows, ['Grand Total', grand.liab, grand.paid, grand.bal]],
  }));
  useButtons(periodButtons([{ key: 'Enter', label: 'Details', bar: 'bottom' }]));
  return (
    <div className="t-rb-screen t-pr-report" data-testid="t-pr-statcomp">
      <Head title="Payroll Statutory Computation" sub={`Paid up to ${formatDate(upTo)}`} period={period} />
      <ReportTable
        columns={columns}
        rows={rows}
        totals={{
          name: <span className="t-spaced">Grand Total</span>,
          liab: num(grand.liab),
          paid: num(grand.paid),
          bal: <span data-testid="t-pr-stat-total">{num(grand.bal)}</span>,
        }}
        testId="t-pr-statcomp-table"
      />
    </div>
  );
}
