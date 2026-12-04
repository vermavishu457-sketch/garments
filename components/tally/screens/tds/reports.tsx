'use client';

/**
 * TDS / TCS reports (Display More Reports → Statutory Reports → TDS Reports / TCS Reports):
 *
 *   report.tds-outstanding  {tax, natureId?}   Outstandings: nature-wise deducted / paid / payable /
 *                                              not deducted / interest u/s 201(1A) (206C(7) for TCS);
 *                                              Enter → the deductions of that nature (Enter → voucher)
 *   report.tds-computation  {tax}              party × nature: assessable, deductible, deducted, difference
 *   report.tds-return       {form}             Form 26Q / 27Q / 27EQ for a quarter: F5 deductees,
 *                                              F6 challans, F7 exceptions
 *   report.tds-challans     {tax}              Challan Reconciliation: Enter sets BSR code / challan no. / date
 *   report.tds-certificate  {tax, partyId?}    Form 16A / 27D: deductees of the quarter → certificate
 *                                              (Ctrl+P prints it)
 *
 * Every report: company + period caption, F2 / Alt+F2 period (+ / − next), Esc back, Enter drills
 * down, Ctrl+E export, Ctrl+P print, right button bar, mouse (click selects, double-click opens).
 */
import { useMemo, useState } from 'react';
import type { Books } from '@/lib/tally/engine/books';
import {
  isValidTan,
  quarterLabel,
  quarterOf,
  returnDueDate,
  statBook,
  statCertificate,
  challanOf,
  statComputation,
  statIndex,
  statOutstanding,
  statParties,
  statReturn,
  type ReturnForm,
  type StatDeduction,
  type StatTax,
} from '@/lib/tally/engine/tds';
import {
  amountInWords,
  formatAmount,
  formatDate,
  formatDateLong,
  formatPeriod,
  round2,
} from '@/lib/tally/format';
import type { ISODate, Voucher } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally, type TallyApp } from '../../core/app';
import { useReportExport } from '../../core/export';
import { useKeys } from '../../core/keys';
import type { ScreenProps } from '../../core/screens';
import { DialogFrame } from '../../ui/Dialog';
import { DateInput, TextInput, TForm } from '../../ui/Form';
import { ReportCaption, ReportTable, type Column, type Row } from '../../ui/Report';
import { ReportHead, usePeriodKeys, useReportQuit } from '../reports-books/common';
import { escapeHtml } from '../utilities/io';
import { printHtml } from '../utilities/files';
import { fitColumns, natureLabel, useNarrow } from './common';

type Period = { from: ISODate; to: ISODate };
const amt = (n: number | undefined | null) => (n ? formatAmount(n) : '');
const taxOf = (t: unknown): StatTax => (t === 'TCS' ? 'TCS' : 'TDS');

function usePeriod(initial: () => Period): [Period, (p: Period) => void] {
  const [period, setPeriod] = useState<Period>(initial);
  usePeriodKeys(period, setPeriod, 'period');
  useReportQuit();
  return [period, setPeriod];
}

/** The quarter around the current date (Form 26Q / 27Q / 27EQ / 16A default). */
function quarterAround(date: ISODate): Period {
  const q = quarterOf(date);
  return { from: q.from, to: q.to };
}

const baseButtons = [
  { key: 'F2', label: 'Period' },
  { key: 'F3', label: 'Company' },
];

function Caption({ period }: { period: Period }) {
  const app = useTally();
  return (
    <ReportCaption company={app.company?.data.name ?? ''} period={formatPeriod(period.from, period.to)} />
  );
}

function openVoucher(nav: ReturnType<typeof useNav>, voucherId: string) {
  nav.push('voucher.entry', { voucherId });
}

/* ========================================================== outstandings */

export function StatOutstandingScreen({
  params,
}: ScreenProps<{ tax?: StatTax; natureId?: string; from?: ISODate; to?: ISODate }>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const narrow = useNarrow();
  const tax = taxOf(params.tax);
  const [period] = usePeriod(() =>
    params.from && params.to
      ? { from: params.from, to: params.to }
      : { from: app.period.from, to: app.period.to },
  );
  // Interest is worked out up to the end of the period, or today when the period runs on.
  const asOn = period.to < app.date ? period.to : app.date;
  const title = `${tax} Outstandings`;

  const summary = useMemo(
    () => (params.natureId ? [] : statOutstanding(books, tax, period.from, period.to, asOn)),
    [books, tax, period, asOn, params.natureId],
  );
  const detail = useMemo(() => {
    if (!params.natureId) return null;
    const book = statBook(books, tax, asOn);
    return {
      deductions: book.deductions.filter(
        (d) => d.natureId === params.natureId && d.date >= period.from && d.date <= period.to,
      ),
      shortfalls: book.shortfalls.filter(
        (s) => s.natureId === params.natureId && s.date >= period.from && s.date <= period.to,
      ),
    };
  }, [books, tax, asOn, period, params.natureId]);

  const partyName = (id: string) => books.ledgers.get(id)?.data.name ?? '';
  let columns: Column[];
  let rows: Row[];
  let totals: Record<string, string> | null = null;
  const exportCols: string[] = [];
  const exportRows: (string | number | null)[][] = [];
  if (!detail) {
    columns = [
      { key: 'name', label: 'Particulars' },
      { key: 'deducted', label: tax === 'TDS' ? 'Deducted' : 'Collected', width: 110, align: 'right' },
      { key: 'paid', label: 'Paid', width: 110, align: 'right' },
      { key: 'payable', label: 'Payable', width: 110, align: 'right' },
      { key: 'short', label: tax === 'TDS' ? 'Not Deducted' : 'Not Collected', width: 110, align: 'right' },
      { key: 'interest', label: 'Interest', width: 100, align: 'right' },
    ];
    rows = summary.map((r) => ({
      key: r.natureId,
      onEnter: () =>
        nav.push('report.tds-outstanding', { tax, natureId: r.natureId, from: period.from, to: period.to }),
      cells: {
        name: `${r.name} (${r.section})`,
        deducted: amt(r.deducted),
        paid: amt(r.paid),
        payable: amt(r.payable),
        short: amt(r.notDeducted),
        interest: amt(r.interest),
      },
    }));
    const sum = (k: 'deducted' | 'paid' | 'payable' | 'notDeducted' | 'interest') =>
      round2(summary.reduce((s, r) => s + r[k], 0));
    totals = {
      name: 'Grand Total',
      deducted: amt(sum('deducted')),
      paid: amt(sum('paid')),
      payable: amt(sum('payable')),
      short: amt(sum('notDeducted')),
      interest: amt(sum('interest')),
    };
    exportCols.push(
      'Nature of Payment',
      'Section',
      'Deducted',
      'Paid',
      'Payable',
      'Not Deducted',
      'Interest',
    );
    for (const r of summary)
      exportRows.push([r.name, r.section, r.deducted, r.paid, r.payable, r.notDeducted, r.interest]);
  } else {
    columns = [
      { key: 'date', label: 'Date', width: 80 },
      { key: 'no', label: 'Vch No.', width: 70 },
      { key: 'name', label: 'Party' },
      { key: 'base', label: 'Assessable', width: 105, align: 'right' },
      { key: 'tax', label: tax, width: 90, align: 'right' },
      { key: 'due', label: 'Due On', width: 80 },
      { key: 'paid', label: 'Paid', width: 90, align: 'right' },
      { key: 'balance', label: 'Balance', width: 90, align: 'right' },
      { key: 'months', label: 'Months', width: 60, align: 'right' },
      { key: 'interest', label: 'Interest', width: 85, align: 'right' },
    ];
    rows = [
      ...detail.deductions.map((d) => ({
        key: `d:${d.voucherId}:${d.partyId}`,
        onEnter: () => openVoucher(nav, d.voucherId),
        cells: {
          date: formatDate(d.date),
          no: d.number,
          name: d.deductibleOn
            ? `${partyName(d.partyId)} (deductible ${formatDate(d.deductibleOn)})`
            : partyName(d.partyId),
          base: amt(d.base),
          tax: amt(d.tax_),
          due: formatDate(d.dueDate),
          paid: amt(d.paid),
          balance: amt(d.balance),
          months:
            d.lateMonths || d.lateDeductionMonths
              ? String(Math.max(d.lateMonths, d.lateDeductionMonths))
              : '',
          interest: amt(round2(d.interest + d.lateDeductionInterest)),
        },
      })),
      ...detail.shortfalls.map((s) => ({
        key: `s:${s.voucherId}:${s.partyId}`,
        italic: true,
        onEnter: () => openVoucher(nav, s.voucherId),
        cells: {
          date: formatDate(s.date),
          no: s.number,
          name: `${partyName(s.partyId)} — ${tax === 'TDS' ? 'not deducted' : 'not collected'}`,
          base: amt(s.base),
          tax: amt(s.amount),
          due: '',
          paid: '',
          balance: amt(s.amount),
          months: s.months ? String(s.months) : '',
          interest: amt(s.interest),
        },
      })),
    ];
    const list = detail.deductions;
    const t = (f: (x: StatDeduction) => number) => round2(list.reduce((s, d) => s + f(d), 0));
    totals = {
      name: 'Total',
      tax: amt(t((d) => d.tax_)),
      paid: amt(t((d) => d.paid)),
      balance: amt(round2(t((d) => d.balance) + detail.shortfalls.reduce((s, x) => s + x.amount, 0))),
      interest: amt(
        round2(
          t((d) => d.interest + d.lateDeductionInterest) +
            detail.shortfalls.reduce((s, x) => s + x.interest, 0),
        ),
      ),
    };
    exportCols.push(
      'Date',
      'Vch No.',
      'Party',
      'Assessable',
      tax,
      'Due On',
      'Paid',
      'Balance',
      'Months',
      'Interest',
    );
    for (const d of detail.deductions)
      exportRows.push([
        formatDate(d.date),
        d.number,
        partyName(d.partyId),
        d.base,
        d.tax_,
        formatDate(d.dueDate),
        d.paid,
        d.balance,
        Math.max(d.lateMonths, d.lateDeductionMonths),
        round2(d.interest + d.lateDeductionInterest),
      ]);
    for (const s of detail.shortfalls)
      exportRows.push([
        formatDate(s.date),
        s.number,
        `${partyName(s.partyId)} (not deducted)`,
        s.base,
        s.amount,
        '',
        null,
        s.amount,
        s.months,
        s.interest,
      ]);
  }

  useButtons([
    ...baseButtons,
    { key: 'F4', label: tax === 'TDS' ? 'TCS' : 'TDS' },
    { key: 'Ctrl+Q', label: 'Quit', bar: 'bottom' },
    { key: 'Enter', label: detail ? 'Alter' : 'Display', bar: 'bottom', disabled: rows.length === 0 },
  ]);
  useKeys((k) => {
    if (k.combo === 'F4' && !k.inInput) {
      nav.replace('report.tds-outstanding', {
        tax: tax === 'TDS' ? 'TCS' : 'TDS',
        from: period.from,
        to: period.to,
      });
      return true;
    }
    return false;
  });
  const sub = detail ? natureLabel(books, tax, params.natureId) : `Interest as on ${formatDate(asOn)}`;
  useReportExport(() => ({
    title,
    subtitle: `${sub} — ${formatPeriod(period.from, period.to)}`,
    columns: exportCols,
    rows: exportRows,
  }));

  return (
    <div className="t-rb-screen" data-testid="t-tds-outstanding">
      <ReportTable
        headerTop={
          <ReportHead
            title={title}
            sub={sub}
            right={app.company?.data.name}
            rightSub={formatPeriod(period.from, period.to)}
          />
        }
        columns={fitColumns(
          columns,
          narrow,
          detail ? ['date', 'name', 'tax', 'balance', 'interest'] : ['name', 'payable', 'interest'],
        )}
        rows={rows}
        totals={totals}
        emptyText={`No ${tax} ${tax === 'TDS' ? 'deducted' : 'collected'} in this period.`}
        testId="t-tds-outstanding-table"
      />
    </div>
  );
}

/* ============================================================ computation */

export function StatComputationScreen({ params }: ScreenProps<{ tax?: StatTax }>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const narrow = useNarrow();
  const tax = taxOf(params.tax);
  const [period] = usePeriod(() => ({ from: app.period.from, to: app.period.to }));
  const list = useMemo(() => statComputation(books, tax, period.from, period.to), [books, tax, period]);
  const title = `${tax} Computation`;
  const columns: Column[] = [
    { key: 'name', label: 'Particulars' },
    { key: 'pan', label: 'PAN', width: 100 },
    { key: 'nature', label: tax === 'TDS' ? 'Nature of Payment' : 'Nature of Goods', width: 210 },
    { key: 'assessable', label: 'Assessable', width: 115, align: 'right' },
    { key: 'deductible', label: tax === 'TDS' ? 'Deductible' : 'Collectable', width: 100, align: 'right' },
    { key: 'deducted', label: tax === 'TDS' ? 'Deducted' : 'Collected', width: 100, align: 'right' },
    { key: 'diff', label: 'Difference', width: 100, align: 'right' },
  ];
  const rows: Row[] = list.map((r) => {
    const party = books.ledgers.get(r.partyId)?.data;
    return {
      key: `${r.partyId}|${r.natureId}`,
      onEnter: () => nav.push('report.ledger-vouchers', { ledgerId: r.partyId }),
      cells: {
        name: party?.name ?? '',
        pan: party?.pan || 'Not available',
        nature: natureLabel(books, tax, r.natureId),
        assessable: amt(r.assessable),
        deductible: amt(r.deductible),
        deducted: amt(r.deducted),
        diff: r.difference
          ? r.difference > 0
            ? formatAmount(r.difference)
            : `(-)${formatAmount(-r.difference)}`
          : '',
      },
    };
  });
  const sum = (k: 'assessable' | 'deductible' | 'deducted' | 'difference') =>
    round2(list.reduce((s, r) => s + r[k], 0));
  useButtons([
    ...baseButtons,
    { key: 'F4', label: tax === 'TDS' ? 'TCS' : 'TDS' },
    { key: 'Ctrl+Q', label: 'Quit', bar: 'bottom' },
    { key: 'Enter', label: 'Display', bar: 'bottom', disabled: rows.length === 0 },
  ]);
  useKeys((k) => {
    if (k.combo === 'F4' && !k.inInput) {
      nav.replace('report.tds-computation', { tax: tax === 'TDS' ? 'TCS' : 'TDS' });
      return true;
    }
    return false;
  });
  useReportExport(() => ({
    title,
    subtitle: formatPeriod(period.from, period.to),
    columns: ['Party', 'PAN', 'Nature', 'Assessable', 'Deductible', 'Deducted', 'Difference'],
    rows: list.map((r) => [
      books.ledgers.get(r.partyId)?.data.name ?? '',
      books.ledgers.get(r.partyId)?.data.pan ?? '',
      natureLabel(books, tax, r.natureId),
      r.assessable,
      r.deductible,
      r.deducted,
      r.difference,
    ]),
  }));
  return (
    <div className="t-rb-screen" data-testid="t-tds-computation">
      <ReportTable
        columns={fitColumns(columns, narrow, ['name', 'deductible', 'deducted', 'diff'])}
        rows={rows}
        headerTop={<Caption period={period} />}
        totals={{
          name: 'Grand Total',
          assessable: amt(sum('assessable')),
          deductible: amt(sum('deductible')),
          deducted: amt(sum('deducted')),
          diff: amt(sum('difference')),
        }}
        emptyText={`No ${tax} transactions in this period.`}
        testId="t-tds-computation-table"
      />
    </div>
  );
}

/* ======================================================= quarterly returns */

type ReturnView = 'deductees' | 'challans' | 'exceptions';

export function StatReturnScreen({
  params,
}: ScreenProps<{ form?: ReturnForm; from?: ISODate; to?: ISODate }>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const narrow = useNarrow();
  const form: ReturnForm = params.form === '27Q' || params.form === '27EQ' ? params.form : '26Q';
  const [period] = usePeriod(() =>
    params.from && params.to ? { from: params.from, to: params.to } : quarterAround(app.date),
  );
  const [view, setView] = useState<ReturnView>('deductees');
  const data = useMemo(
    () => statReturn(books, form, period.from, period.to, app.date),
    [books, form, period, app.date],
  );
  const tax = data.tax;
  const party = tax === 'TDS' ? 'Deductee' : 'Collectee';
  const title = `Form ${form}`;
  const details = tax === 'TDS' ? books.data.tdsDetails : (books.data.tcsDetails ?? books.data.tdsDetails);

  let columns: Column[];
  let rows: Row[];
  let exportCols: string[];
  let exportRows: (string | number | null)[][];
  if (view === 'deductees') {
    columns = [
      { key: 'sl', label: 'Sl', width: 36, align: 'right' },
      { key: 'name', label: `${party} Name` },
      { key: 'pan', label: 'PAN', width: 100 },
      { key: 'code', label: 'Code', width: 46 },
      { key: 'section', label: 'Section', width: 70 },
      { key: 'date', label: tax === 'TDS' ? 'Credited' : 'Debited', width: 92 },
      { key: 'amount', label: 'Amount', width: 105, align: 'right' },
      { key: 'rate', label: 'Rate', width: 56, align: 'right' },
      { key: 'tax', label: tax === 'TDS' ? 'TDS' : 'TCS', width: 85, align: 'right' },
      { key: 'challan', label: 'Chln', width: 56, align: 'right' },
      { key: 'remark', label: 'Rmk', width: 56 },
    ];
    rows = data.deductees.map((d) => ({
      key: `${d.sl}`,
      onEnter: () => openVoucher(nav, d.voucherId),
      cells: {
        sl: d.sl,
        name: d.name,
        pan: d.pan,
        code: d.code,
        section: d.sectionCode,
        date: formatDate(d.date),
        amount: amt(d.amount),
        rate: `${d.rate}%`,
        tax: amt(d.tax),
        challan: d.challanSl || '',
        remark: d.remark,
      },
    }));
    exportCols = [
      'Sl',
      'Name',
      'PAN',
      'Code',
      'Section',
      'Date of payment/credit',
      'Amount',
      'Rate',
      'Tax',
      'Date of deduction',
      'Challan Sl',
      'Remark',
    ];
    exportRows = data.deductees.map((d) => [
      d.sl,
      d.name,
      d.pan,
      d.code,
      d.sectionCode,
      formatDate(d.date),
      d.amount,
      d.rate,
      d.tax,
      formatDate(d.deductedOn),
      d.challanSl || null,
      d.remark,
    ]);
  } else if (view === 'challans') {
    columns = [
      { key: 'sl', label: 'Sl', width: 36, align: 'right' },
      { key: 'date', label: 'Vch Date', width: 80 },
      { key: 'no', label: 'Vch No.', width: 66 },
      { key: 'section', label: 'Section', width: 70 },
      { key: 'tax', label: 'Tax', width: 100, align: 'right' },
      { key: 'interest', label: 'Interest', width: 80, align: 'right' },
      { key: 'total', label: 'Total', width: 100, align: 'right' },
      { key: 'bsr', label: 'BSR Code', width: 86 },
      { key: 'challan', label: 'Challan No.', width: 90 },
      { key: 'cdate', label: 'Challan Date', width: 92 },
    ];
    rows = data.challans.map((c) => ({
      key: c.voucherId,
      onEnter: () => void editChallan(app, books, c.voucherId, tax),
      cells: {
        sl: c.sl,
        date: formatDate(c.date),
        no: c.number,
        section: c.section,
        tax: amt(c.tax),
        interest: amt(c.interest),
        total: amt(c.total),
        bsr: c.bsrCode || '—',
        challan: c.challanNo || '—',
        cdate: c.challanDate ? formatDate(c.challanDate) : '—',
      },
    }));
    exportCols = [
      'Sl',
      'Vch Date',
      'Vch No.',
      'Section',
      'Tax',
      'Interest',
      'Total',
      'BSR Code',
      'Challan No.',
      'Challan Date',
    ];
    exportRows = data.challans.map((c) => [
      c.sl,
      formatDate(c.date),
      c.number,
      c.section,
      c.tax,
      c.interest,
      c.total,
      c.bsrCode,
      c.challanNo,
      c.challanDate ? formatDate(c.challanDate) : '',
    ]);
  } else {
    columns = [
      { key: 'sl', label: 'Sl', width: 36, align: 'right' },
      { key: 'text', label: 'Exception' },
    ];
    rows = data.exceptions.map((e, i) => ({
      key: `${i}`,
      onEnter: () => {
        if (e.kind === 'tan') nav.push('features');
        else if (e.kind === 'pan' && e.partyId) nav.push('ledger.alter', { id: e.partyId });
        else if (e.kind === 'challan' && e.voucherId) void editChallan(app, books, e.voucherId, tax);
        else if (e.voucherId) openVoucher(nav, e.voucherId);
      },
      cells: { sl: i + 1, text: e.text },
    }));
    exportCols = ['Sl', 'Exception'];
    exportRows = data.exceptions.map((e, i) => [i + 1, e.text]);
  }

  useButtons([
    ...baseButtons,
    { key: 'F5', label: `${party}s`, disabled: view === 'deductees' },
    { key: 'F6', label: 'Challans', disabled: view === 'challans' },
    { key: 'F7', label: `Exceptions (${data.exceptions.length})`, disabled: view === 'exceptions' },
    { key: 'Ctrl+Q', label: 'Quit', bar: 'bottom' },
    {
      key: 'Enter',
      label: view === 'challans' ? 'Challan' : 'Display',
      bar: 'bottom',
      disabled: rows.length === 0,
    },
  ]);
  useKeys((k) => {
    if (k.inInput) return false;
    if (k.combo === 'F5') return (setView('deductees'), true);
    if (k.combo === 'F6') return (setView('challans'), true);
    if (k.combo === 'F7') return (setView('exceptions'), true);
    return false;
  });
  const viewTitle =
    view === 'deductees' ? `${party} Details` : view === 'challans' ? 'Challan Details' : 'Exceptions';
  useReportExport(() => ({
    title: `${title} — ${viewTitle}`,
    subtitle: `${quarterLabel(period.from)} — TAN ${details?.tan ?? 'not set'}`,
    columns: exportCols,
    rows: exportRows,
  }));
  const tan = details?.tan && isValidTan(details.tan) ? details.tan : 'Not set (F11)';
  return (
    <div className="t-rb-screen" data-testid={`t-tds-return-${form}`}>
      <ReportTable
        headerTop={
          <ReportHead
            title={`${title} — ${viewTitle}`}
            sub={
              <>
                TAN: <b data-testid="t-tds-return-tan">{tan}</b> · {quarterLabel(period.from)} · Due on{' '}
                {formatDate(returnDueDate(tax, period.from))} · {data.deductees.length} {party.toLowerCase()}{' '}
                record(s) · {tax} {formatAmount(data.totals.tax)} · Deposited{' '}
                {formatAmount(data.totals.deposited)}
              </>
            }
            right={app.company?.data.name}
            rightSub={formatPeriod(period.from, period.to)}
          />
        }
        columns={fitColumns(
          columns,
          narrow,
          view === 'deductees'
            ? ['sl', 'name', 'pan', 'tax', 'remark']
            : view === 'challans'
              ? ['sl', 'date', 'tax', 'bsr', 'challan']
              : ['sl', 'text'],
        )}
        rows={rows}
        totals={
          view === 'deductees'
            ? { name: 'Total', amount: amt(data.totals.amount), tax: amt(data.totals.tax) }
            : view === 'challans'
              ? { date: 'Total', tax: amt(data.totals.deposited), total: amt(data.totals.deposited) }
              : null
        }
        emptyText={
          view === 'exceptions'
            ? 'No exceptions: the statement is ready.'
            : view === 'challans'
              ? 'No challans for this quarter.'
              : `No ${tax} ${tax === 'TDS' ? 'deducted' : 'collected'} in this quarter.`
        }
        testId={`t-tds-return-${view}`}
      />
    </div>
  );
}

/* ===================================================== challan reconciliation */

function cleanStrings(o: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(o)) if (v) out[k] = v;
  return out;
}

/** Challan details sub-screen of a TDS / TCS payment voucher; saves voucher.tdsChallan. */
export async function editChallan(
  app: TallyApp,
  books: Books,
  voucherId: string,
  tax: StatTax = 'TDS',
): Promise<boolean> {
  const rec = app.store.get<'voucher'>(voucherId);
  if (!rec) return false;
  const result = await app.openDialog<NonNullable<Voucher['tdsChallan']>>((close) => (
    <ChallanDialog
      title={`Challan Details — ${books.voucherTypeName(rec)} No. ${rec.data.number} (${formatDate(rec.data.date)})`}
      initial={challanOf(rec.data, tax) ?? {}}
      date={rec.data.date}
      onDone={(c) => close(c)}
    />
  ));
  if (!result) return false;
  const latest = app.store.get<'voucher'>(voucherId) ?? rec;
  app.store.put({
    ...latest,
    data: {
      ...latest.data,
      tdsChallan: { ...result, tax },
      // Keep the Stat Payment sub-screen's copy (gst-filing) in step.
      ...(latest.data.stat?.taxType === tax
        ? { stat: { ...latest.data.stat, challan: { ...latest.data.stat.challan, ...cleanStrings(result) } } }
        : {}),
      alteredAt: new Date().toISOString(),
    },
  });
  app.notify('Challan details saved.', 'success');
  return true;
}

function ChallanDialog({
  title,
  initial,
  date,
  onDone,
}: {
  title: string;
  initial: NonNullable<Voucher['tdsChallan']>;
  date: ISODate;
  onDone: (c: NonNullable<Voucher['tdsChallan']> | undefined) => void;
}) {
  const [c, setC] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const set = (p: Partial<NonNullable<Voucher['tdsChallan']>>) => {
    setC((x) => ({ ...x, ...p }));
    setDirty(true);
  };
  const LW = '11em';
  return (
    <DialogFrame title={title} width={520} onClose={() => onDone(undefined)}>
      <TForm
        onAccept={() => onDone(c)}
        onQuit={() => onDone(undefined)}
        dirty={dirty}
        testId="t-tds-challan-form"
      >
        <TextInput
          label="BSR Code"
          value={c.bsrCode ?? ''}
          onChange={(v) => set({ bsrCode: v.trim() || undefined })}
          validate={(v) => (v && !/^\d{7}$/.test(v.trim()) ? 'BSR code must be 7 digits' : null)}
          maxLength={7}
          labelWidth={LW}
          testId="t-tds-challan-bsr"
        />
        <TextInput
          label="Challan Serial No."
          value={c.challanNo ?? ''}
          onChange={(v) => set({ challanNo: v.trim() || undefined })}
          validate={(v) => (v && !/^\d{1,5}$/.test(v.trim()) ? 'Challan serial no. is up to 5 digits' : null)}
          maxLength={5}
          labelWidth={LW}
          testId="t-tds-challan-no"
        />
        <DateInput
          label="Challan Date"
          value={c.challanDate ?? null}
          onChange={(v) => set({ challanDate: v })}
          reference={date}
          required={false}
          labelWidth={LW}
          testId="t-tds-challan-date"
        />
        <TextInput
          label="Bank Name"
          value={c.bankName ?? ''}
          onChange={(v) => set({ bankName: v || undefined })}
          labelWidth={LW}
          testId="t-tds-challan-bank"
        />
      </TForm>
    </DialogFrame>
  );
}

export function StatChallansScreen({ params }: ScreenProps<{ tax?: StatTax }>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const narrow = useNarrow();
  const tax = taxOf(params.tax);
  const [period] = usePeriod(() => ({ from: app.period.from, to: app.period.to }));
  const list = useMemo(() => {
    const byVoucher = new Map<
      string,
      { voucherId: string; date: ISODate; number: string; amount: number; ledgers: Set<string> }
    >();
    for (const p of statIndex(books, tax).paid) {
      if (p.date < period.from || p.date > period.to) continue;
      const cur = byVoucher.get(p.voucherId) ?? {
        voucherId: p.voucherId,
        date: p.date,
        number: p.number,
        amount: 0,
        ledgers: new Set<string>(),
      };
      cur.amount = round2(cur.amount + p.amount);
      cur.ledgers.add(books.ledgers.get(p.ledgerId)?.data.name ?? '');
      byVoucher.set(p.voucherId, cur);
    }
    return [...byVoucher.values()];
  }, [books, tax, period]);
  const challanFor = (id: string) => {
    const v = books.voucherById.get(id);
    return v ? challanOf(v.data, tax) : undefined;
  };
  const columns: Column[] = [
    { key: 'date', label: 'Date', width: 80 },
    { key: 'no', label: 'Vch No.', width: 70 },
    { key: 'name', label: 'Particulars' },
    { key: 'amount', label: 'Amount', width: 110, align: 'right' },
    { key: 'bsr', label: 'BSR Code', width: 90 },
    { key: 'challan', label: 'Challan No.', width: 90 },
    { key: 'cdate', label: 'Challan Date', width: 92 },
    { key: 'bank', label: 'Bank', width: 130 },
  ];
  const [cursor, setCursor] = useState<string | null>(null);
  const rows: Row[] = list.map((p) => {
    const c = challanFor(p.voucherId);
    return {
      key: p.voucherId,
      onEnter: () => void editChallan(app, books, p.voucherId, tax),
      cells: {
        date: formatDate(p.date),
        no: p.number,
        name: [...p.ledgers].join(', '),
        amount: amt(p.amount),
        bsr: c?.bsrCode ?? '',
        challan: c?.challanNo ?? '',
        cdate: c?.challanDate ? formatDate(c.challanDate) : '',
        bank: c?.bankName ?? '',
      },
    };
  });
  const missing = list.filter((p) => {
    const c = challanFor(p.voucherId);
    return !c?.bsrCode || !c.challanNo || !c.challanDate;
  }).length;
  useButtons([
    ...baseButtons,
    { key: 'F4', label: tax === 'TDS' ? 'TCS' : 'TDS' },
    { key: 'Ctrl+Q', label: 'Quit', bar: 'bottom' },
    { key: 'Enter', label: 'Challan', bar: 'bottom', disabled: rows.length === 0 },
    { key: 'Ctrl+Enter', label: 'Alter Vch', bar: 'bottom', disabled: rows.length === 0 },
  ]);
  useKeys((k) => {
    if (k.inInput) return false;
    if (k.combo === 'F4') {
      nav.replace('report.tds-challans', { tax: tax === 'TDS' ? 'TCS' : 'TDS' });
      return true;
    }
    if (k.combo === 'Ctrl+Enter' && cursor) {
      openVoucher(nav, cursor);
      return true;
    }
    return false;
  });
  useReportExport(() => ({
    title: `Challan Reconciliation (${tax})`,
    subtitle: formatPeriod(period.from, period.to),
    columns: ['Date', 'Vch No.', 'Particulars', 'Amount', 'BSR Code', 'Challan No.', 'Challan Date', 'Bank'],
    rows: list.map((p) => {
      const c = challanFor(p.voucherId);
      return [
        formatDate(p.date),
        p.number,
        [...p.ledgers].join(', '),
        p.amount,
        c?.bsrCode ?? '',
        c?.challanNo ?? '',
        c?.challanDate ? formatDate(c.challanDate) : '',
        c?.bankName ?? '',
      ];
    }),
  }));
  return (
    <div className="t-rb-screen" data-testid="t-tds-challans">
      <ReportTable
        headerTop={
          <ReportHead
            title={`Challan Reconciliation (${tax})`}
            sub={
              missing
                ? `${missing} payment(s) without challan details — Enter to fill them in`
                : 'All challans reconciled'
            }
            right={app.company?.data.name}
            rightSub={formatPeriod(period.from, period.to)}
          />
        }
        columns={fitColumns(columns, narrow, ['date', 'name', 'amount', 'challan'])}
        rows={rows}
        onCursorChange={(r) => setCursor(r?.key ?? null)}
        totals={{ name: 'Total', amount: amt(round2(list.reduce((s, p) => s + p.amount, 0))) }}
        emptyText={`No ${tax} payments in this period. Pay ${tax} with a Payment voucher (Ctrl+F: Stat Payment).`}
        testId="t-tds-challans-table"
      />
    </div>
  );
}

/* ======================================================== Form 16A / 27D */

export function StatCertificateScreen({
  params,
}: ScreenProps<{ tax?: StatTax; partyId?: string; from?: ISODate; to?: ISODate }>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const narrow = useNarrow();
  const tax = taxOf(params.tax);
  const form = tax === 'TDS' ? 'Form 16A' : 'Form 27D';
  const [period] = usePeriod(() =>
    params.from && params.to ? { from: params.from, to: params.to } : quarterAround(app.date),
  );
  const parties = useMemo(
    () => (params.partyId ? [] : statParties(books, tax, period.from, period.to, app.date)),
    [books, tax, period, app.date, params.partyId],
  );
  const cert = useMemo(
    () =>
      params.partyId ? statCertificate(books, tax, params.partyId, period.from, period.to, app.date) : null,
    [books, tax, params.partyId, period, app.date],
  );
  const print = () => {
    if (cert) printHtml(certificateHtml(books, cert, form));
  };
  useButtons([
    ...baseButtons,
    ...(cert ? [{ key: 'Ctrl+P', label: 'Print', action: print }] : []),
    { key: 'Ctrl+Q', label: 'Quit', bar: 'bottom' },
    ...(!cert
      ? [{ key: 'Enter', label: 'Display', bar: 'bottom' as const, disabled: parties.length === 0 }]
      : []),
  ]);
  useKeys((k) => {
    if (k.combo === 'Ctrl+P' && cert) {
      print();
      return true;
    }
    return false;
  });

  const partyRows = useMemo(
    () =>
      parties.map((id) => ({ id, cert: statCertificate(books, tax, id, period.from, period.to, app.date) })),
    [parties, books, tax, period, app.date],
  );
  useReportExport(() =>
    cert
      ? {
          title: `${form} — ${books.ledgers.get(cert.partyId)?.data.name ?? ''}`,
          subtitle: formatPeriod(period.from, period.to),
          columns: ['Section', 'Nature', 'Date', 'Vch No.', 'Amount paid/credited', tax],
          rows: cert.rows.map((r) => [r.section, r.name, formatDate(r.date), r.number, r.amount, r.tax]),
        }
      : {
          title: form,
          subtitle: formatPeriod(period.from, period.to),
          columns: ['Party', 'PAN', 'Amount', tax, 'Deposited'],
          rows: partyRows.map((p) => [
            books.ledgers.get(p.id)?.data.name ?? '',
            books.ledgers.get(p.id)?.data.pan ?? '',
            p.cert.totalAmount,
            p.cert.totalTax,
            p.cert.totalDeposited,
          ]),
        },
  );

  if (!cert) {
    const columns: Column[] = [
      { key: 'name', label: tax === 'TDS' ? 'Deductee' : 'Collectee' },
      { key: 'pan', label: 'PAN', width: 110 },
      { key: 'amount', label: 'Amount', width: 120, align: 'right' },
      { key: 'tax', label: tax, width: 110, align: 'right' },
      { key: 'dep', label: 'Deposited', width: 110, align: 'right' },
    ];
    const rows: Row[] = partyRows.map((p) => ({
      key: p.id,
      onEnter: () =>
        nav.push('report.tds-certificate', { tax, partyId: p.id, from: period.from, to: period.to }),
      cells: {
        name: books.ledgers.get(p.id)?.data.name ?? '',
        pan: books.ledgers.get(p.id)?.data.pan || 'Not available',
        amount: amt(p.cert.totalAmount),
        tax: amt(p.cert.totalTax),
        dep: amt(p.cert.totalDeposited),
      },
    }));
    return (
      <div className="t-rb-screen" data-testid="t-tds-certificates">
        <ReportTable
          headerTop={
            <ReportHead
              title={form}
              sub={quarterLabel(period.from)}
              right={app.company?.data.name}
              rightSub={formatPeriod(period.from, period.to)}
            />
          }
          columns={fitColumns(columns, narrow, ['name', 'tax', 'dep'])}
          rows={rows}
          emptyText={`No ${tax} ${tax === 'TDS' ? 'deducted' : 'collected'} in this period.`}
          testId="t-tds-certificates-table"
        />
      </div>
    );
  }

  const party = books.ledgers.get(cert.partyId)?.data;
  const details = tax === 'TDS' ? books.data.tdsDetails : (books.data.tcsDetails ?? books.data.tdsDetails);
  const columns: Column[] = [
    { key: 'section', label: 'Section', width: 80 },
    { key: 'name', label: tax === 'TDS' ? 'Nature of Payment' : 'Nature of Goods' },
    { key: 'date', label: 'Date', width: 86 },
    { key: 'no', label: 'Vch No.', width: 70 },
    {
      key: 'amount',
      label: tax === 'TDS' ? 'Amount Paid/Credited' : 'Amount Received/Debited',
      width: 150,
      align: 'right',
    },
    { key: 'tax', label: tax === 'TDS' ? 'Tax Deducted' : 'Tax Collected', width: 120, align: 'right' },
  ];
  const rows: Row[] = [
    ...cert.rows.map((r, i) => ({
      key: `r${i}`,
      selectable: true,
      cells: {
        section: r.section,
        name: r.name,
        date: formatDate(r.date),
        no: r.number,
        amount: amt(r.amount),
        tax: amt(r.tax),
      },
    })),
    ...(cert.challans.length
      ? [
          { key: 'ch', bold: true, ruleAbove: true, cells: { name: 'Tax deposited (challans)' } },
          ...cert.challans.map((c, i) => ({
            key: `c${i}`,
            selectable: true,
            level: 1,
            cells: {
              section: '',
              name: `Challan ${c.challanNo || '(not entered)'} — BSR ${c.bsrCode || '(not entered)'}`,
              date: formatDate(c.date),
              no: c.number,
              tax: amt(c.amount),
            },
          })),
        ]
      : []),
  ];
  return (
    <div className="t-rb-screen" data-testid="t-tds-certificate">
      <ReportTable
        headerTop={
          <ReportHead
            title={`${form} — ${party?.name ?? ''}`}
            sub={
              <>
                {tax === 'TDS' ? 'Deductee' : 'Collectee'} PAN: <b>{party?.pan || 'Not available'}</b> ·{' '}
                {tax === 'TDS' ? 'Deductor' : 'Collector'} TAN: <b>{details?.tan || 'Not set'}</b> ·{' '}
                {quarterLabel(period.from)}
              </>
            }
            right={app.company?.data.name}
            rightSub={formatPeriod(period.from, period.to)}
          />
        }
        columns={fitColumns(columns, narrow, ['section', 'name', 'amount', 'tax'])}
        rows={rows}
        totals={{ name: 'Total', amount: amt(cert.totalAmount), tax: amt(cert.totalTax) }}
        emptyText="Nothing to certify in this period."
        testId="t-tds-certificate-table"
      />
    </div>
  );
}

/** Stand-alone printable Form 16A / 27D. */
function certificateHtml(books: Books, cert: ReturnType<typeof statCertificate>, form: string): string {
  const c = books.data;
  const tax = cert.tax;
  const details = tax === 'TDS' ? c.tdsDetails : (c.tcsDetails ?? c.tdsDetails);
  const party = books.ledgers.get(cert.partyId)?.data;
  const e = (s: string | undefined) => escapeHtml(s ?? '');
  const money = (n: number) => formatAmount(n);
  const rows = cert.rows
    .map(
      (r, i) =>
        `<tr><td>${i + 1}</td><td>${e(r.section)}</td><td>${e(r.name)}</td><td>${e(formatDate(r.date))}</td><td class="n">${money(r.amount)}</td><td class="n">${money(r.tax)}</td></tr>`,
    )
    .join('');
  const challans = cert.challans
    .map(
      (ch, i) =>
        `<tr><td>${i + 1}</td><td class="n">${money(ch.amount)}</td><td>${e(ch.bsrCode)}</td><td>${e(formatDateLong(ch.date))}</td><td>${e(ch.challanNo)}</td></tr>`,
    )
    .join('');
  const title =
    tax === 'TDS'
      ? 'FORM No. 16A — Certificate under section 203 of the Income-tax Act, 1961 for tax deducted at source'
      : 'FORM No. 27D — Certificate of collection of tax at source under section 206C(5) of the Income-tax Act, 1961';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${e(form)}</title><style>
body{font-family:Arial,sans-serif;font-size:12px;margin:24px;color:#000}
h1{font-size:14px;text-align:center;margin:0 0 4px}
.sub{text-align:center;margin-bottom:12px}
table{border-collapse:collapse;width:100%;margin:8px 0}
td,th{border:1px solid #666;padding:4px 6px;text-align:left;vertical-align:top}
th{background:#eee}.n{text-align:right}.grid td{width:50%}
.words{margin:8px 0}.sign{margin-top:36px;text-align:right}
</style></head><body>
<h1>${e(title)}</h1>
<div class="sub">Period: ${e(formatDateLong(cert.from))} to ${e(formatDateLong(cert.to))} (${e(quarterLabel(cert.from))})</div>
<table class="grid"><tr><th>Name and address of the ${tax === 'TDS' ? 'deductor' : 'collector'}</th><th>Name and address of the ${tax === 'TDS' ? 'deductee' : 'collectee'}</th></tr>
<tr><td><b>${e(c.mailingName || c.name)}</b><br>${e(c.address).replace(/\n/g, '<br>')}<br>${e(c.state)} ${e(c.pincode)}</td>
<td><b>${e(party?.mailingName || party?.name)}</b><br>${e(party?.address).replace(/\n/g, '<br>')}<br>${e(party?.state)} ${e(party?.pincode)}</td></tr>
<tr><td>PAN: ${e(c.pan)} &nbsp; TAN: ${e(details?.tan)}</td><td>PAN: ${e(party?.pan || 'PANNOTAVBL')}</td></tr></table>
<h2 style="font-size:13px">Summary of payment</h2>
<table><tr><th>Sl</th><th>Section</th><th>Nature</th><th>Date</th><th class="n">Amount</th><th class="n">Tax</th></tr>${rows}
<tr><th colspan="4">Total</th><th class="n">${money(cert.totalAmount)}</th><th class="n">${money(cert.totalTax)}</th></tr></table>
<h2 style="font-size:13px">Details of tax deposited to the credit of the Central Government through challan</h2>
<table><tr><th>Sl</th><th class="n">Tax deposited</th><th>BSR code</th><th>Date of deposit</th><th>Challan serial no.</th></tr>${challans || '<tr><td colspan="5">Not yet deposited</td></tr>'}
<tr><th>Total</th><th class="n">${money(cert.totalDeposited)}</th><th colspan="3"></th></tr></table>
<div class="words">Tax ${tax === 'TDS' ? 'deducted' : 'collected'}: <b>${e(amountInWords(cert.totalTax))}</b></div>
<h2 style="font-size:13px">Verification</h2>
<p>I, ${e(details?.responsibleName || '__________')}${details?.responsibleSonOf ? `, son/daughter of ${e(details.responsibleSonOf)}` : ''}, working in the capacity of ${e(details?.responsibleDesignation || '__________')}, do hereby certify that a sum of Rs. ${money(cert.totalTax)} has been ${tax === 'TDS' ? 'deducted' : 'collected'} and deposited to the credit of the Central Government. The information given above is true, complete and correct and is based on the books of account and other available records.</p>
<div class="sign">Place: ${e(c.state)}<br>Date: ${e(formatDateLong(books.today))}<br><br>(Signature of the person responsible)<br>${e(details?.responsibleName)}</div>
<p style="font-size:10px;color:#555">The certificate issued from TRACES (www.tdscpc.gov.in) is the one valid in law; this page summarises the books.</p>
</body></html>`;
}
