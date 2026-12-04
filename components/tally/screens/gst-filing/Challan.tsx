'use client';

/**
 * Challan Reconciliation:
 *
 *   gst.challan-recon {taxType?, view?: 'pending' | 'reconciled', from?, to?}
 *
 * Stat payments (Payment vouchers made with Ctrl+F → Stat Payment) of the period with their
 * challan details. Enter → Challan Details (CPIN, challan date, CIN, BRN, bank — the provider's
 * fields); Ctrl+Enter → the payment voucher. A payment is reconciled once the bank's CIN / BRN
 * (or the challan no.) and the challan date are filled in. F4 → Tax Type.
 */
import { useMemo } from 'react';
import { challanRows, type ChallanRow } from '@/lib/tally/engine/gst-filing';
import { statTax, statTaxes } from '@/lib/tally/engine/stat-payment';
import { formatDate, formatPeriod, round2 } from '@/lib/tally/format';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import type { ScreenProps } from '../../core/screens';
import {
  AMT,
  chooseView,
  CompanyCaption,
  fa,
  pickOne,
  reportButtons,
  Spaced,
  Stat,
  tableExport,
  useReportKeys,
  useReportPeriod,
  useTableState,
  VTable,
  type VColumn,
  type VRow,
} from '../adv-gst/shared';
import { openChallanDetails } from './Stat';

interface Params {
  taxType?: string;
  view?: 'pending' | 'reconciled';
  from?: string;
  to?: string;
}

const VIEW_LABEL = { pending: 'Not Reconciled', reconciled: 'Reconciled' } as const;

export function challanTitle(p: Params): string {
  return p.view ? `Challan Reconciliation — ${VIEW_LABEL[p.view]}` : 'Challan Reconciliation';
}

function challanNo(r: ChallanRow): string {
  return r.challan.cpin || r.challan.challanNo || '';
}

export function ChallanReconScreen({ params }: ScreenProps<Params>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useReportPeriod(params);
  const { from, to } = period;
  const table = useTableState();
  const all = useMemo(() => challanRows(books, from, to, params.taxType), [books, from, to, params.taxType]);
  const shown = useMemo(
    () =>
      params.view === 'pending'
        ? all.filter((r) => !r.reconciled)
        : params.view === 'reconciled'
          ? all.filter((r) => r.reconciled)
          : all,
    [all, params.view],
  );
  const reconciled = all.filter((r) => r.reconciled).length;

  const columns: VColumn[] = [
    { key: 'date', label: 'Date', width: 82 },
    { key: 'part', label: 'Particulars' },
    { key: 'no', label: 'Vch No.', width: 70, align: 'right' },
    { key: 'amount', label: 'Amount', width: AMT, rule: true },
    { key: 'challan', label: 'CPIN / Challan No.', width: 150, align: 'left', rule: true },
    { key: 'cdate', label: 'Challan Date', width: 100, align: 'left' },
    { key: 'cin', label: 'CIN / BRN', width: 170, align: 'left' },
    { key: 'status', label: 'Status', width: 132, align: 'left', rule: true },
  ];
  const rows = useMemo<VRow[]>(
    () =>
      shown.map((r) => {
        const label = statTax(r.taxType)?.label ?? r.taxType;
        const opt = statTax(r.taxType)
          ?.options?.(books, books.companyId)
          .find((o) => o.value === r.option)?.label;
        const part = `${label}${opt && r.option !== 'tax' ? ` ${opt}` : ''} for ${formatPeriod(r.from, r.to)}`;
        const cells = {
          date: formatDate(r.date),
          part,
          no: r.number,
          amount: fa(r.amount),
          challan: challanNo(r),
          cdate: r.challan.challanDate ? formatDate(r.challan.challanDate) : '',
          cin: r.challan.cin || r.challan.brn || '',
          status: r.reconciled ? 'Reconciled' : 'Not Reconciled',
        };
        return {
          key: r.voucherId,
          cells: {
            ...cells,
            status: (
              <span className={r.reconciled ? 't-agst-status-generated' : 't-agst-status-pending'}>
                {cells.status}
              </span>
            ),
          },
          raw: { ...cells, amount: r.amount },
          onEnter: () => void openChallanDetails(app, r.voucherId),
        };
      }),
    [shown, app, books],
  );
  const total = round2(shown.reduce((s, r) => s + r.amount, 0));
  const totals = { date: <Spaced>Total</Spaced>, amount: fa(total) };

  const views = [
    { id: 'all', label: 'All Challans', screen: 'gst.challan-recon', params: { taxType: params.taxType } },
    {
      id: 'pending',
      label: VIEW_LABEL.pending,
      screen: 'gst.challan-recon',
      params: { taxType: params.taxType, view: 'pending' },
    },
    {
      id: 'reconciled',
      label: VIEW_LABEL.reconciled,
      screen: 'gst.challan-recon',
      params: { taxType: params.taxType, view: 'reconciled' },
    },
  ];
  useReportKeys({
    F2: period.change,
    'Alt+F2': period.change,
    F4: () =>
      void pickOne(
        app,
        'List of Tax Types',
        [
          { id: '__all__', label: 'All Tax Types' },
          ...statTaxes().map((p) => ({ id: p.id, label: p.label })),
        ],
        params.taxType ?? '__all__',
      ).then(
        (id) =>
          id &&
          nav.replace('gst.challan-recon', {
            ...params,
            taxType: id === '__all__' ? undefined : id,
          }),
      ),
    'Ctrl+H': () => chooseView(app, nav, 'Change View', views, 'replace'),
    'Ctrl+J': () => nav.push('gst.challan-recon', { ...params, view: 'pending', from, to }),
    'Ctrl+L': () => app.notify('This view has no options to save.', 'info'),
  });
  useButtons(
    reportButtons({
      f4: 'Tax Type',
      configure: false,
      hiddenCount: table.hidden.flat().length,
    })
      .filter((b) => b.key !== 'Ctrl+F' && b.key !== 'Alt+F' && b.key !== 'Ctrl+B')
      .concat([{ key: 'Enter', label: 'Challan', bar: 'bottom' }]),
  );
  const periodText = formatPeriod(from, to);
  const title = challanTitle(params);
  useReportExport(() =>
    tableExport(
      title,
      periodText,
      columns,
      rows,
      { ...totals, date: 'Total' },
      { date: 'Total', amount: total },
    ),
  );
  return (
    <div className="t-agst-screen" data-testid="t-challan-recon">
      <div className="t-agst-strip">
        <Stat
          label="Tax Type"
          value={params.taxType ? (statTax(params.taxType)?.label ?? params.taxType) : 'All'}
        />
        <Stat label="Payments" value={all.length} testId="t-challan-count" />
        <Stat label="Reconciled" value={reconciled} testId="t-challan-reconciled" />
        <Stat label="Not Reconciled" value={all.length - reconciled} testId="t-challan-pending" />
        <span className="t-agst-note">Enter: Challan Details · Ctrl+Enter: Voucher</span>
      </div>
      <div className="t-agst-body">
        <VTable
          columns={columns}
          rows={rows}
          totals={totals}
          state={table}
          leftCols={3}
          onKey={(combo, row) => {
            if (combo !== 'Ctrl+Enter' || !row) return false;
            nav.push('voucher.entry', { voucherId: row.key });
            return true;
          }}
          captionRight={<CompanyCaption sub={title} period={periodText} />}
          emptyText="No statutory payments in this period (Payment voucher → Ctrl+F: Stat Payment)."
          testId="t-challan-table"
        />
      </div>
    </div>
  );
}
