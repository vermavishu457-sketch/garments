'use client';

/**
 * Voucher registers (Sales / Purchase / Payment / Receipt / Contra / Journal /
 * Credit Note / Debit Note / Memorandum / Reversing Journal / Optional, and the
 * inventory registers): month-wise Debit, Credit and Closing Balance. Enter on a
 * month opens that month's vouchers (report.register-vouchers), Enter there
 * opens the voucher.
 *
 * Also: Voucher Clearing Statement (bills settled by Agst Ref in a period).
 */
import { useMemo, useState } from 'react';
import { formatAmount, formatDate, formatDrCr } from '@/lib/tally/format';
import type { ISODate } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import { useKeys } from '../../core/keys';
import type { Column } from '../../ui/Report';
import {
  handleLineKeys,
  periodText,
  pickFromList,
  ReportHead,
  summaryButtons,
  useLineState,
  usePeriodKeys,
  useReportQuit,
  type PickOption,
} from './common';
import { openExceptionReports } from './Exceptions';
import { clearingLines, registerIsValued, registerMonths, registerTitle, type RegisterBase } from './logic';
import { exportRows, VirtualTable, type VRow } from './VirtualTable';

export interface RegisterParams {
  base?: RegisterBase;
  voucherTypeId?: string;
  from?: ISODate;
  to?: ISODate;
}

export function Register({ params }: { params: RegisterParams }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const [period, setPeriod] = useState<{ from: ISODate; to: ISODate }>(() => ({
    from: params.from ?? app.period.from,
    to: params.to ?? app.period.to,
  }));
  const [spec, setSpec] = useState<{ base?: RegisterBase; voucherTypeId?: string }>(() => ({
    base: params.voucherTypeId ? undefined : (params.base ?? 'Sales'),
    voucherTypeId: params.voucherTypeId,
  }));
  const lines = useLineState();
  usePeriodKeys(period, setPeriod, 'period');
  useReportQuit(() => {
    if (lines.marked.size) {
      lines.clearMarks();
      return true;
    }
    return false;
  });

  const summary = useMemo(
    () => registerMonths(books, spec, period.from, period.to),
    [books, spec, period.from, period.to],
  );
  const valued = registerIsValued(books, spec);
  const title = registerTitle(books, spec);

  const columns: Column[] = valued
    ? [
        { key: 'name', label: <span className="t-rb-letter">Particulars</span> },
        { key: 'dr', label: 'Debit', sub: 'Transactions', width: 150, align: 'right' },
        { key: 'cr', label: 'Credit', sub: 'Transactions', width: 150, align: 'right' },
        { key: 'cl', label: 'Closing Balance', width: 170, align: 'right' },
      ]
    : [
        { key: 'name', label: <span className="t-rb-letter">Particulars</span> },
        { key: 'count', label: 'No. of Vouchers', width: 160, align: 'right' },
      ];

  const rows = useMemo<VRow[]>(
    () =>
      summary.months
        .filter((m) => !lines.hidden.has(m.from))
        .map((m) => ({
          key: m.from,
          onEnter: () =>
            nav.push('report.register-vouchers', {
              base: spec.base,
              voucherTypeId: spec.voucherTypeId,
              from: m.from,
              to: m.to,
            }),
          cells: {
            name: <span className="t-rb-part">{m.label}</span>,
            dr: formatAmount(m.debit, { blankZero: true }),
            cr: formatAmount(m.credit, { blankZero: true }),
            cl: m.count || m.closing ? formatDrCr(m.closing) : '',
            count: m.count ? String(m.count) : '',
          },
          text: { name: m.label, dr: m.debit, cr: m.credit, cl: m.closing, count: m.count },
        })),
    [summary, lines.hidden, nav, spec],
  );

  const totals = valued
    ? {
        name: <span className="t-rb-letter">Grand Total</span>,
        dr: formatAmount(summary.debit, { blankZero: true }),
        cr: formatAmount(summary.credit, { blankZero: true }),
        cl: formatDrCr(summary.closing),
      }
    : { name: <span className="t-rb-letter">Grand Total</span>, count: String(summary.count) };

  useReportExport(() => ({
    title,
    subtitle: periodText(period.from, period.to),
    columns: valued
      ? ['Particulars', 'Debit', 'Credit', 'Closing Balance']
      : ['Particulars', 'No. of Vouchers'],
    rows: [
      ...exportRows(columns, rows),
      valued
        ? ['Grand Total', summary.debit, summary.credit, summary.closing]
        : ['Grand Total', summary.count],
    ],
  }));

  useKeys((k) => {
    if (k.inInput) return false;
    switch (k.combo) {
      case 'F4': {
        const used = new Set(books.vouchers.map((v) => v.data.voucherTypeId));
        const options: PickOption[] = [...books.voucherTypes.values()]
          .filter((t) => t.data.isActive || used.has(t.id))
          .sort((a, b) => a.data.name.localeCompare(b.data.name))
          .map((t) => ({ id: t.id, label: t.data.name }));
        void pickFromList(app, {
          heading: 'Change Voucher Type',
          company: app.company?.data.name,
          listTitle: 'List of Voucher Types',
          options,
          initialId: spec.voucherTypeId ?? null,
        }).then((id) => id && setSpec({ voucherTypeId: id }));
        return true;
      }
      case 'Ctrl+J':
        void openExceptionReports(app, nav, 'daybook');
        return true;
    }
    return false;
  });

  useButtons([
    { key: 'F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
    { key: 'F4', label: 'Voucher Type' },
    { key: '-', label: '' },
    { key: 'Ctrl+J', label: 'Exception Reports' },
    ...summaryButtons({ hasRow: rows.length > 0, hidden: lines.hiddenCount }),
  ]);

  return (
    <div className="t-rb-screen" data-testid="t-register">
      <VirtualTable
        columns={columns}
        rows={rows}
        totals={totals}
        marked={lines.marked}
        onToggleMark={lines.toggleMark}
        onKey={(combo, row) => handleLineKeys(combo, row?.key ?? null, lines, () => rows.map((r) => r.key))}
        headerTop={<ReportHead title={title} right={periodText(period.from, period.to)} />}
      />
    </div>
  );
}

/* ------------------------------------------------- voucher clearing statement */

export function VoucherClearing() {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const [period, setPeriod] = useState<{ from: ISODate; to: ISODate }>(() => ({ ...app.period }));
  const lines = useLineState();
  usePeriodKeys(period, setPeriod, 'period');
  useReportQuit();
  const list = useMemo(() => clearingLines(books, period.from, period.to), [books, period.from, period.to]);
  useButtons([
    { key: 'F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
    ...summaryButtons({ hasRow: list.length > 0, hidden: lines.hiddenCount, enterLabel: 'Alter' }),
  ]);
  const columns: Column[] = [
    { key: 'date', label: 'Date', width: 86, align: 'right' },
    { key: 'party', label: 'Particulars' },
    { key: 'bill', label: 'Bill Ref.', width: 150 },
    { key: 'type', label: 'Vch Type', width: 140 },
    { key: 'no', label: 'Vch No.', width: 110, align: 'right' },
    { key: 'amt', label: 'Amount Cleared', width: 160, align: 'right' },
  ];
  const rows = useMemo<VRow[]>(
    () =>
      list
        .filter((l) => !lines.hidden.has(l.key))
        .map((l) => ({
          key: l.key,
          onEnter: () => nav.push('voucher.entry', { voucherId: l.voucherId }),
          cells: {
            date: formatDate(l.date),
            party: <span className="t-rb-part">{l.partyName}</span>,
            bill: l.billName,
            type: <span className="t-rb-type">{l.typeName}</span>,
            no: l.number,
            amt: formatDrCr(l.amount),
          },
          text: {
            date: formatDate(l.date),
            party: l.partyName,
            bill: l.billName,
            type: l.typeName,
            no: l.number,
            amt: l.amount,
          },
        })),
    [list, lines.hidden, nav],
  );
  useReportExport(() => ({
    title: 'Voucher Clearing Statement',
    subtitle: periodText(period.from, period.to),
    columns: ['Date', 'Particulars', 'Bill Ref.', 'Vch Type', 'Vch No.', 'Amount Cleared'],
    rows: exportRows(columns, rows),
  }));
  return (
    <div className="t-rb-screen" data-testid="t-voucher-clearing">
      <VirtualTable
        columns={columns}
        rows={rows}
        marked={lines.marked}
        onToggleMark={lines.toggleMark}
        onKey={(combo, row) => handleLineKeys(combo, row?.key ?? null, lines, () => rows.map((r) => r.key))}
        headerTop={
          <ReportHead title="Voucher Clearing Statement" right={periodText(period.from, period.to)} />
        }
        emptyText="No bills were cleared in this period."
      />
    </div>
  );
}
