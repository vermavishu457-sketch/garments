'use client';

/**
 * report.bills-pending { kind: 'sales' | 'purchase', asOf? }
 *
 * Sales Bills Pending: Delivery Notes whose goods are not yet invoiced ("To Bill") and
 * Sales invoices whose goods are not yet delivered ("To Deliver"), matched by tracking
 * number. Purchase Bills Pending: Receipt Notes vs Purchase invoices ("To Receive").
 * Party-wise with item lines (quantities, rate, value). Enter opens the voucher.
 * F2 as-on date, F4 Sales ↔ Purchase, F5 cycles All / To Bill / To Deliver.
 */
import { useMemo, useState } from 'react';
import { formatDate, formatQty, round2 } from '@/lib/tally/format';
import type { ISODate } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import { useKeys } from '../../core/keys';
import type { Column } from '../../ui/Report';
import { asOnText, ReportHead, usePeriodKeys } from '../reports-books/common';
import { exportRows, VirtualTable, type VRow } from '../reports-books/VirtualTable';
import { amt } from './common';
import { billsPending, billsPendingTitle, type BillsPendingKind, type PendingStatus } from './logic';

export interface BillsPendingParams {
  kind?: BillsPendingKind;
  asOf?: ISODate;
}

type Filter = 'all' | PendingStatus;

function statusText(s: PendingStatus, kind: BillsPendingKind): string {
  return s === 'to-bill' ? 'To Bill' : kind === 'sales' ? 'To Deliver' : 'To Receive';
}

export function BillsPending({ params }: { params: BillsPendingParams }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const kind: BillsPendingKind = params.kind === 'purchase' ? 'purchase' : 'sales';
  const [period, setPeriod] = useState<{ from: ISODate; to: ISODate }>(() => ({
    from: app.period.from,
    to: params.asOf ?? app.date,
  }));
  const [filter, setFilter] = useState<Filter>('all');
  usePeriodKeys(period, setPeriod, 'date');
  const asOf = period.to;
  const parties = useMemo(() => billsPending(books, kind, asOf), [books, kind, asOf]);
  const noteLabel = kind === 'sales' ? 'Delivered' : 'Received';

  const columns: Column[] = [
    { key: 'date', label: 'Date', width: 86 },
    { key: 'track', label: 'Tracking No.', width: 120 },
    { key: 'name', label: 'Particulars' },
    { key: 'status', label: 'Status', width: 90 },
    { key: 'note', label: noteLabel, width: 100, align: 'right' },
    { key: 'billed', label: 'Billed', width: 100, align: 'right' },
    { key: 'pending', label: 'Pending', width: 100, align: 'right' },
    { key: 'rate', label: 'Rate', width: 100, align: 'right' },
    { key: 'value', label: 'Value', width: 130, align: 'right' },
  ];

  const { rows, total } = useMemo(() => {
    const out: VRow[] = [];
    let sum = 0;
    for (const p of parties) {
      const lines = filter === 'all' ? p.lines : p.lines.filter((l) => l.status === filter);
      if (!lines.length) continue;
      const value = round2(lines.reduce((s, l) => s + l.value, 0));
      sum += value;
      out.push({
        key: `p:${p.partyId ?? ''}`,
        className: 't-aa-party',
        cells: { name: p.name, value: amt(value) },
        text: { name: p.name, value },
      });
      for (const l of lines) {
        const item = books.stockItems.get(l.stockItemId);
        const unit = books.unitSymbol(item?.data.unitId);
        const dec = books.unitDecimals(item?.data.unitId);
        const q = (n: number) => (n ? formatQty(n, unit, dec) : '');
        const v = books.voucherById.get(l.voucherId);
        out.push({
          key: l.key,
          level: 1,
          onEnter: () => nav.push('voucher.entry', { voucherId: l.voucherId }),
          cells: {
            date: formatDate(l.date),
            track: l.trackingNo,
            name: (
              <>
                {item?.data.name ?? '(deleted item)'}
                <span className="t-rb-tag">
                  {v ? `${books.voucherTypeName(v)} ${l.voucherNo}` : l.voucherNo}
                </span>
              </>
            ),
            status: statusText(l.status, kind),
            note: q(l.noteQty),
            billed: q(l.billedQty),
            pending: q(l.pendingQty),
            rate: amt(l.rate),
            value: amt(l.value),
          },
          text: {
            date: formatDate(l.date),
            track: l.trackingNo,
            name: item?.data.name ?? '',
            status: statusText(l.status, kind),
            note: l.noteQty || null,
            billed: l.billedQty || null,
            pending: l.pendingQty,
            rate: l.rate || null,
            value: l.value,
          },
        });
      }
    }
    return { rows: out, total: round2(sum) };
  }, [parties, filter, books, nav, kind]);

  const title = billsPendingTitle(kind);
  const filterText =
    filter === 'all'
      ? undefined
      : filter === 'to-bill'
        ? 'Bills to make only'
        : `Goods to ${kind === 'sales' ? 'deliver' : 'receive'} only`;

  useKeys((k) => {
    if (k.inInput) return false;
    switch (k.combo) {
      case 'F4':
        nav.replace('report.bills-pending', { kind: kind === 'sales' ? 'purchase' : 'sales', asOf });
        return true;
      case 'F5':
        setFilter((f) => (f === 'all' ? 'to-bill' : f === 'to-bill' ? 'to-deliver' : 'all'));
        return true;
    }
    return false;
  });
  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: 'F4', label: kind === 'sales' ? 'Purchase' : 'Sales' },
    {
      key: 'F5',
      label:
        filter === 'all'
          ? 'To Bill'
          : filter === 'to-bill'
            ? kind === 'sales'
              ? 'To Deliver'
              : 'To Receive'
            : 'All Lines',
    },
    { key: 'Enter', label: 'Alter', bar: 'bottom', disabled: rows.length === 0 },
  ]);
  useReportExport(() => ({
    title,
    subtitle: `${filterText ? `${filterText} — ` : ''}${asOnText(asOf)}`,
    columns: [
      'Date',
      'Tracking No.',
      'Particulars',
      'Status',
      noteLabel,
      'Billed',
      'Pending',
      'Rate',
      'Value',
    ],
    rows: [...exportRows(columns, rows), ['', '', 'Grand Total', '', null, null, null, null, total]],
  }));

  return (
    <div className="t-aa-screen" data-testid={`t-aa-bills-pending-${kind}`}>
      <VirtualTable
        columns={columns}
        rows={rows}
        headerTop={
          <ReportHead
            title={title}
            sub={filterText}
            right={app.company?.data.name}
            rightSub={asOnText(asOf)}
          />
        }
        totals={{ name: <span className="t-rb-letter">Grand Total</span>, value: amt(total) }}
        emptyText={
          kind === 'sales'
            ? 'No pending delivery notes or undelivered invoices.'
            : 'No pending receipt notes or unreceived purchases.'
        }
        testId="t-aa-bills-pending-table"
      />
    </div>
  );
}
