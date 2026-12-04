'use client';

/**
 * Cash/Bank Book(s): Cash-in-Hand, Bank Accounts and Bank OD A/c with their
 * ledgers — Opening, Debit, Credit and Closing for the period. Enter on a ledger
 * opens Ledger Vouchers; on a group, its Group Summary. Alt+F1 shows/hides ledgers.
 */
import { useMemo, useState } from 'react';
import { formatAmount, formatDrCr, round2 } from '@/lib/tally/format';
import type { ISODate } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import { useKeys } from '../../core/keys';
import type { Column } from '../../ui/Report';
import {
  handleLineKeys,
  periodText,
  ReportHead,
  summaryButtons,
  useLineState,
  usePeriodKeys,
  useReportQuit,
} from './common';
import { openExceptionReports, resolveScreen } from './Exceptions';
import { cashBankSummary } from './logic';
import { exportRows, VirtualTable, type VRow } from './VirtualTable';

const COLUMNS: Column[] = [
  { key: 'name', label: <span className="t-rb-letter">Particulars</span> },
  { key: 'op', label: 'Opening Balance', width: 160, align: 'right' },
  { key: 'dr', label: 'Debit', sub: 'Transactions', width: 140, align: 'right' },
  { key: 'cr', label: 'Credit', sub: 'Transactions', width: 140, align: 'right' },
  { key: 'cl', label: 'Closing Balance', width: 160, align: 'right' },
];

export function CashBank({ params }: { params: { from?: ISODate; to?: ISODate } }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const [period, setPeriod] = useState<{ from: ISODate; to: ISODate }>(() => ({
    from: params.from ?? app.period.from,
    to: params.to ?? app.period.to,
  }));
  const [detailed, setDetailed] = useState(true);
  const lines = useLineState();
  usePeriodKeys(period, setPeriod, 'period');
  useReportQuit(() => {
    if (lines.marked.size) {
      lines.clearMarks();
      return true;
    }
    return false;
  });

  const groups = useMemo(
    () => cashBankSummary(books, period.from, period.to),
    [books, period.from, period.to],
  );

  const rows = useMemo<VRow[]>(() => {
    const out: VRow[] = [];
    const ledgerScreen = () => resolveScreen('report.ledger-vouchers');
    const groupScreen = () => resolveScreen('report.group-summary');
    for (const g of groups) {
      if (lines.hidden.has(g.groupId)) continue;
      out.push({
        key: g.groupId,
        bold: true,
        onEnter: () => {
          const s = groupScreen();
          if (s) nav.push(s, { groupId: g.groupId, from: period.from, to: period.to });
          else setDetailed((d) => !d);
        },
        cells: {
          name: g.name,
          op: formatDrCr(g.opening),
          dr: formatAmount(g.debit, { blankZero: true }),
          cr: formatAmount(g.credit, { blankZero: true }),
          cl: formatDrCr(g.closing),
        },
        text: { name: g.name, op: g.opening, dr: g.debit, cr: g.credit, cl: g.closing },
      });
      if (!detailed) continue;
      for (const l of g.ledgers) {
        if (lines.hidden.has(l.ledgerId)) continue;
        out.push({
          key: l.ledgerId,
          level: 1,
          italic: true,
          onEnter: () => {
            const s = ledgerScreen();
            if (s) nav.push(s, { ledgerId: l.ledgerId, from: period.from, to: period.to });
            else app.notify('Ledger Vouchers is not available.', 'error');
          },
          cells: {
            name: l.name,
            op: formatDrCr(l.opening),
            dr: formatAmount(l.debit, { blankZero: true }),
            cr: formatAmount(l.credit, { blankZero: true }),
            cl: formatDrCr(l.closing),
          },
          text: { name: l.name, op: l.opening, dr: l.debit, cr: l.credit, cl: l.closing },
        });
      }
    }
    return out;
  }, [groups, detailed, lines.hidden, nav, period.from, period.to, app]);

  const total = useMemo(() => {
    const sum = (k: 'opening' | 'debit' | 'credit' | 'closing') =>
      round2(groups.reduce((s, g) => s + g[k], 0));
    return { opening: sum('opening'), debit: sum('debit'), credit: sum('credit'), closing: sum('closing') };
  }, [groups]);

  useReportExport(() => ({
    title: 'Cash/Bank Summary',
    subtitle: periodText(period.from, period.to),
    columns: ['Particulars', 'Opening Balance', 'Debit', 'Credit', 'Closing Balance'],
    rows: [
      ...exportRows(COLUMNS, rows),
      ['Grand Total', total.opening, total.debit, total.credit, total.closing],
    ],
  }));

  useKeys((k) => {
    if (k.inInput) return false;
    switch (k.combo) {
      case 'Alt+F1':
      case 'Alt+F5':
      case 'Ctrl+H':
        setDetailed((d) => !d);
        return true;
      case 'Ctrl+J':
        void openExceptionReports(app, nav, 'accounts');
        return true;
    }
    return false;
  });

  useButtons([
    { key: 'F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Ctrl+J', label: 'Exception Reports' },
    { key: '-', label: '' },
    { key: 'Ctrl+H', label: 'Change View' },
    ...summaryButtons({ hasRow: rows.length > 0, hidden: lines.hiddenCount }),
  ]);

  return (
    <div className="t-rb-screen" data-testid="t-cash-bank">
      <VirtualTable
        columns={COLUMNS}
        rows={rows}
        totals={{
          name: <span className="t-rb-letter">Grand Total</span>,
          op: formatDrCr(total.opening),
          dr: formatAmount(total.debit, { blankZero: true }),
          cr: formatAmount(total.credit, { blankZero: true }),
          cl: formatDrCr(total.closing),
        }}
        marked={lines.marked}
        onToggleMark={lines.toggleMark}
        onKey={(combo, row) => handleLineKeys(combo, row?.key ?? null, lines, () => rows.map((r) => r.key))}
        headerTop={<ReportHead title="Cash/Bank Summary" right={periodText(period.from, period.to)} />}
        emptyText="No cash or bank ledgers."
      />
    </div>
  );
}
