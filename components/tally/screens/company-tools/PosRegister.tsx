'use client';

/**
 * report.pos-register { from?, to? } — POS Register (Display More Reports → Account Books →
 * POS Register, or Go To): every POS invoice of the period with the amount received by each
 * payment mode (Cash, Card, UPI/Cheque, Gift Voucher) and the bill total. Enter opens the
 * invoice (POS screen), F2 / Alt+F2 change the period, Ctrl+E exports, Ctrl+P prints.
 */
import { useMemo, type CSSProperties } from 'react';
import { formatDate } from '@/lib/tally/format';
import type { ISODate } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import type { ScreenProps } from '../../core/screens';
import type { Column } from '../../ui/Report';
import { amt, Caption, GrandTotal, useAdvPeriod } from '../adv-accounts/common';
import { exportRows, VirtualTable, type VRow } from '../reports-books/VirtualTable';
import { posRegister } from './pos';
import './company-tools.css';

export interface PosRegisterParams {
  from?: ISODate;
  to?: ISODate;
}

export function PosRegister({ params }: ScreenProps<PosRegisterParams>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useAdvPeriod(params);
  const reg = useMemo(() => posRegister(books, period.from, period.to), [books, period.from, period.to]);

  const columns: Column[] = [
    { key: 'date', label: 'Date', width: 80 },
    { key: 'name', label: 'Particulars' },
    { key: 'no', label: 'Vch No.', width: 84 },
    { key: 'cash', label: 'Cash', width: 104, align: 'right' },
    { key: 'card', label: 'Card', width: 104, align: 'right' },
    { key: 'upi', label: 'UPI/Cheque', width: 104, align: 'right' },
    { key: 'gift', label: 'Gift Voucher', width: 104, align: 'right' },
    { key: 'total', label: 'Total', width: 116, align: 'right' },
  ];
  const rows = useMemo<VRow[]>(
    () =>
      reg.rows.map((r) => ({
        key: r.voucherId,
        onEnter: () => nav.push('voucher.entry', { voucherId: r.voucherId }),
        cells: {
          date: formatDate(r.date),
          name: r.customer,
          no: r.number,
          cash: amt(r.cash),
          card: amt(r.card),
          upi: amt(r.upi),
          gift: amt(r.gift),
          total: amt(r.total),
        },
        text: {
          date: formatDate(r.date),
          name: r.customer,
          no: r.number,
          cash: r.cash || null,
          card: r.card || null,
          upi: r.upi || null,
          gift: r.gift || null,
          total: r.total,
        },
      })),
    [reg, nav],
  );

  useButtons([
    { key: 'F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
    { key: 'Enter', label: 'Alter', bar: 'bottom', disabled: rows.length === 0 },
  ]);
  useReportExport(() => ({
    title: 'POS Register',
    subtitle: period.text,
    columns: ['Date', 'Particulars', 'Vch No.', 'Cash', 'Card', 'UPI/Cheque', 'Gift Voucher', 'Total'],
    rows: [
      ...exportRows(columns, rows),
      [
        '',
        'Grand Total',
        '',
        reg.totals.cash,
        reg.totals.card,
        reg.totals.upi,
        reg.totals.gift,
        reg.totals.total,
      ],
    ],
  }));

  return (
    <div className="t-ct-screen" data-testid="t-ct-pos-register">
      <div className="t-ct-context">
        <span>
          <b>{app.company?.data.name}</b>
        </span>
        <span>{period.text}</span>
      </div>
      {/* Narrow windows scroll the mode columns sideways instead of clipping them. */}
      <div className="t-ct-scroll-x" style={{ '--t-ct-min': '660px' } as CSSProperties}>
        <VirtualTable
          columns={columns}
          rows={rows}
          headerTop={<Caption period={period.text} />}
          totals={{
            name: <GrandTotal />,
            cash: amt(reg.totals.cash),
            card: amt(reg.totals.card),
            upi: amt(reg.totals.upi),
            gift: amt(reg.totals.gift),
            total: amt(reg.totals.total),
          }}
          emptyText={`No POS invoices in ${app.company?.data.name ?? 'this company'} for this period.`}
          testId="t-ct-pos-register-table"
        />
      </div>
    </div>
  );
}
