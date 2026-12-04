'use client';

/**
 * Outstandings: Bills Receivable / Bills Payable / Ledger / Group outstandings.
 * Bill-wise ledgers show their pending bills (Date, Ref. No., Pending Amount,
 * Due on, Overdue by days); other ledgers show their balance in one line.
 * Enter on a bill opens the voucher that raised it; on a ledger line, Ledger
 * Vouchers. F2 changes the "as on" date, F4 the ledger / group, F8 toggles
 * overdue bills only.
 */
import { useMemo, useState } from 'react';
import { formatAmount, formatDate, round2 } from '@/lib/tally/format';
import type { ISODate } from '@/lib/tally/types';
import { forexOutstandingTexts } from '@/lib/tally/engine/forex';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import { useKeys } from '../../core/keys';
import type { Column } from '../../ui/Report';
import {
  asOnText,
  handleLineKeys,
  pickFromList,
  ReportHead,
  summaryButtons,
  useLineState,
  usePeriodKeys,
  useReportQuit,
} from './common';
import { openExceptionReports, resolveScreen } from './Exceptions';
import { outstandingRows, type OutstandingKind } from './logic';
import { MoreReports } from './MoreReports';
import { exportRows, VirtualTable, type VRow } from './VirtualTable';

export interface OutstandingParams {
  kind?: OutstandingKind;
  ledgerId?: string;
  groupId?: string;
  overdueOnly?: boolean;
  asOf?: ISODate;
}

export function outstandingTitle(p: OutstandingParams): string {
  switch (p.kind) {
    case 'receivables':
      return 'Bills Receivable';
    case 'payables':
      return 'Bills Payable';
    case 'ledger':
      return 'Ledger Outstandings';
    case 'group':
      return 'Group Outstandings';
    default:
      return 'Outstandings';
  }
}

/** report.outstandings: the Outstandings menu, or the report itself when `kind` is given. */
export function Outstandings({ params }: { params: OutstandingParams }) {
  if (params.kind) return <Outstanding params={params} />;
  return <MoreReports params={{ path: 'outstandings' }} />;
}

export function Outstanding({ params }: { params: OutstandingParams }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const kind: OutstandingKind = params.kind ?? 'receivables';
  const [period, setPeriod] = useState<{ from: ISODate; to: ISODate }>(() => ({
    from: app.period.from,
    to: params.asOf ?? app.date,
  }));
  const [target, setTarget] = useState<{ ledgerId?: string; groupId?: string }>(() => ({
    ledgerId: params.ledgerId,
    groupId: params.groupId,
  }));
  const [overdueOnly, setOverdueOnly] = useState(Boolean(params.overdueOnly));
  const lines = useLineState();
  const asOf = period.to;
  usePeriodKeys(period, setPeriod, 'date');
  useReportQuit(() => {
    if (lines.marked.size) {
      lines.clearMarks();
      return true;
    }
    return false;
  });

  const list = useMemo(
    () =>
      outstandingRows(books, { kind, ledgerId: target.ledgerId, groupId: target.groupId, asOf, overdueOnly }),
    [books, kind, target.ledgerId, target.groupId, asOf, overdueOnly],
  );
  const showParty = kind !== 'ledger';
  // Forex ledgers (multi-currency): pending amount in the ledger's currency (forex area).
  const fx = useMemo(() => forexOutstandingTexts(books, list, asOf), [books, list, asOf]);

  const columns: Column[] = [
    { key: 'date', label: 'Date', width: 86, align: 'right' },
    { key: 'ref', label: 'Ref. No.', width: showParty ? 150 : undefined },
    ...(showParty ? [{ key: 'party', label: "Party's Name" } as Column] : []),
    { key: 'dr', label: 'Pending Amount', sub: 'Debit', width: 140, align: 'right' },
    { key: 'cr', label: '', sub: 'Credit', width: 140, align: 'right' },
    ...(fx.size ? [{ key: 'fx', label: 'Forex Amount', width: 150, align: 'right' } as Column] : []),
    { key: 'due', label: 'Due on', width: 92, align: 'right' },
    { key: 'over', label: 'Overdue', sub: 'by days', width: 84, align: 'right' },
  ];

  const rows = useMemo<VRow[]>(
    () =>
      list
        .filter((r) => !lines.hidden.has(r.key))
        .map((r) => ({
          key: r.key,
          onEnter: () => {
            if (r.voucherId) nav.push('voucher.entry', { voucherId: r.voucherId });
            else {
              const s = resolveScreen('report.ledger-vouchers');
              if (s) nav.push(s, { ledgerId: r.ledgerId });
              else app.notify('Ledger Vouchers is not available.', 'error');
            }
          },
          cells: {
            date: r.date ? formatDate(r.date) : '',
            ref: r.ledgerWise ? <span className="t-rb-tag">{r.ref || 'Ledger balance'}</span> : r.ref,
            party: <span className="t-rb-part">{r.partyName}</span>,
            dr: r.amount > 0 ? formatAmount(r.amount) : '',
            cr: r.amount < 0 ? formatAmount(-r.amount) : '',
            fx: fx.get(r.key) ?? '',
            due: r.dueOn ? formatDate(r.dueOn) : '',
            over: r.overdueDays > 0 ? String(r.overdueDays) : '',
          },
          text: {
            date: r.date ? formatDate(r.date) : '',
            ref: r.ref || (r.ledgerWise ? 'Ledger balance' : ''),
            party: r.partyName,
            dr: r.amount > 0 ? r.amount : null,
            cr: r.amount < 0 ? -r.amount : null,
            fx: fx.get(r.key) ?? '',
            due: r.dueOn ? formatDate(r.dueOn) : '',
            over: r.overdueDays || null,
          },
        })),
    [list, lines.hidden, nav, app, fx],
  );

  const totals = useMemo(() => {
    let dr = 0;
    let cr = 0;
    for (const r of list) {
      if (lines.hidden.has(r.key)) continue;
      if (r.amount > 0) dr += r.amount;
      else cr -= r.amount;
    }
    return { dr: round2(dr), cr: round2(cr) };
  }, [list, lines.hidden]);

  const title = outstandingTitle({ kind });
  let sub: string | undefined;
  if (kind === 'ledger')
    sub = target.ledgerId
      ? `Ledger: ${books.ledgers.get(target.ledgerId)?.data.name ?? ''}`
      : 'Select a ledger (F4)';
  if (kind === 'group')
    sub = target.groupId
      ? `Group: ${books.groups.get(target.groupId)?.data.name ?? ''}`
      : 'Select a group (F4)';
  if (overdueOnly) sub = `${sub ? `${sub} · ` : ''}Overdue bills only`;

  useReportExport(() => ({
    title,
    subtitle: `${sub ? `${sub} — ` : ''}${asOnText(asOf)}`,
    columns: [
      'Date',
      'Ref. No.',
      ...(showParty ? ["Party's Name"] : []),
      'Pending Dr',
      'Pending Cr',
      ...(fx.size ? ['Forex Amount'] : []),
      'Due on',
      'Overdue by days',
    ],
    rows: [
      ...exportRows(columns, rows),
      ['', 'Total', ...(showParty ? [''] : []), totals.dr, totals.cr, ...(fx.size ? [''] : []), '', ''],
    ],
  }));

  const pickTarget = () => {
    if (kind === 'ledger') {
      const options = [...books.ledgers.values()]
        .filter((l) => !l.data.special)
        .sort((a, b) => a.data.name.localeCompare(b.data.name))
        .map((l) => ({
          id: l.id,
          label: l.data.name,
          sub: books.groups.get(l.data.groupId ?? '')?.data.name,
        }));
      void pickFromList(app, {
        heading: 'Name of Ledger',
        listTitle: 'List of Ledger Accounts',
        options,
        initialId: target.ledgerId,
      }).then((id) => id && setTarget({ ledgerId: id }));
      return true;
    }
    if (kind === 'group') {
      const options = [...books.groups.values()]
        .sort((a, b) => a.data.name.localeCompare(b.data.name))
        .map((g) => ({ id: g.id, label: g.data.name }));
      void pickFromList(app, {
        heading: 'Name of Group',
        listTitle: 'List of Groups',
        options,
        initialId: target.groupId,
      }).then((id) => id && setTarget({ groupId: id }));
      return true;
    }
    // Receivables ↔ Payables
    nav.replace('report.outstanding', {
      kind: kind === 'receivables' ? 'payables' : 'receivables',
      overdueOnly,
      asOf,
    });
    return true;
  };

  useKeys((k) => {
    if (k.inInput) return false;
    switch (k.combo) {
      case 'F4':
        return pickTarget();
      case 'F8':
        setOverdueOnly((v) => !v);
        return true;
      case 'F6': {
        // Ageing Analysis of the same bills (adv-accounts area).
        const ageing = resolveScreen('report.outstanding-ageing');
        if (!ageing) return false;
        nav.push(
          ageing,
          kind === 'ledger'
            ? { kind: 'ledger', ledgerId: target.ledgerId, asOf }
            : { kind: kind === 'payables' ? 'payables' : 'receivables', asOf },
        );
        return true;
      }
      case 'Ctrl+J':
        void openExceptionReports(app, nav, 'accounts');
        return true;
    }
    return false;
  });

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    {
      key: 'F4',
      label:
        kind === 'ledger'
          ? 'Ledger'
          : kind === 'group'
            ? 'Group'
            : kind === 'receivables'
              ? 'Payables'
              : 'Receivables',
    },
    { key: '-', label: '' },
    ...(resolveScreen('report.outstanding-ageing') ? [{ key: 'F6', label: 'Ageing' }] : []),
    { key: 'F8', label: overdueOnly ? 'All Bills' : 'Overdue Bills' },
    { key: '-', label: '' },
    { key: 'Ctrl+J', label: 'Exception Reports' },
    ...summaryButtons({ hasRow: rows.length > 0, hidden: lines.hiddenCount }),
  ]);

  const empty =
    (kind === 'ledger' && !target.ledgerId) || (kind === 'group' && !target.groupId)
      ? `Press F4 to select a ${kind}.`
      : overdueOnly
        ? 'No overdue bills.'
        : 'Nothing outstanding.';

  return (
    <div className="t-rb-screen" data-testid="t-outstanding">
      <VirtualTable
        columns={columns}
        rows={rows}
        totals={{
          date: '',
          ref: showParty ? '' : <span className="t-rb-letter">Total</span>,
          party: <span className="t-rb-letter">Total</span>,
          dr: formatAmount(totals.dr, { blankZero: true }),
          cr: formatAmount(totals.cr, { blankZero: true }),
        }}
        marked={lines.marked}
        onToggleMark={lines.toggleMark}
        onKey={(combo, row) => handleLineKeys(combo, row?.key ?? null, lines, () => rows.map((r) => r.key))}
        headerTop={<ReportHead title={title} sub={sub} right={asOnText(asOf)} />}
        emptyText={empty}
      />
    </div>
  );
}
