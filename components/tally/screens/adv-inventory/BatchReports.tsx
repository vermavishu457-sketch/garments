'use client';

/**
 * Batch reports (Display More Reports → Inventory Books → Batch):
 *
 *   report.batch-summary {stockItemId?, from?, to?}   items → batches: Inwards / Outwards / Closing, expiry
 *   report.batch-vouchers {stockItemId, batch, from?, to?}   vouchers of one batch, running closing
 *
 * Enter on an item opens its batches, on a batch its vouchers, on a voucher the voucher.
 * F2/Alt+F2 period, F4 stock item, F12 configure, Ctrl+E export, Esc back.
 */
import { useMemo, useState } from 'react';
import {
  batchItems,
  batchLabel,
  batchVouchers,
  itemBatches,
  type BatchLine,
} from '@/lib/tally/engine/stock-adv';
import { formatDate, formatPeriod, round2, roundTo } from '@/lib/tally/format';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import type { ScreenProps } from '../../core/screens';
import {
  CompanyCaption,
  configure,
  fa,
  fq,
  pickOne,
  Spaced,
  tableExport,
  useReportKeys,
  useReportPeriod,
  useTableState,
  VTable,
  type VColumn,
  type VRow,
} from '../reports-inventory/common';
import './adv-inventory.css';
import { advReportButtons } from './chrome';

interface SummaryParams {
  stockItemId?: string;
  from?: string;
  to?: string;
}

const SUMMARY_COLS: VColumn[] = [
  { key: 'name', label: <Spaced>Particulars</Spaced>, exportLabel: 'Particulars' },
  { key: 'iQ', label: 'Quantity', group: 'Inwards', width: 120, rule: true },
  { key: 'iV', label: 'Value', group: 'Inwards', width: 120 },
  { key: 'oQ', label: 'Quantity', group: 'Outwards', width: 120, rule: true },
  { key: 'oV', label: 'Value', group: 'Outwards', width: 120 },
  { key: 'cQ', label: 'Quantity', group: 'Closing Balance', width: 120, rule: true },
  { key: 'cV', label: 'Value', group: 'Closing Balance', width: 120 },
  { key: 'exp', label: 'Expiry', width: 90, rule: true, align: 'right' },
];

function batchCells(b: BatchLine, unit: string, decimals: number) {
  return {
    cells: {
      name: b.label,
      iQ: fq(b.inwards.qty, unit, decimals),
      iV: fa(b.inwards.value),
      oQ: fq(b.outwards.qty, unit, decimals),
      oV: fa(b.outwards.value),
      cQ: fq(b.closing.qty, unit, decimals),
      cV: fa(b.closing.value),
      exp: formatDate(b.expiryDate),
    },
    raw: {
      name: b.label,
      iQ: b.inwards.qty,
      iV: b.inwards.value,
      oQ: b.outwards.qty,
      oV: b.outwards.value,
      cQ: b.closing.qty,
      cV: b.closing.value,
      exp: b.expiryDate ?? '',
    },
  };
}

export function BatchSummaryScreen({ params }: ScreenProps<SummaryParams>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useReportPeriod(params);
  const { from, to } = period;
  const table = useTableState();
  const [opts, setOpts] = useState({ zero: false });
  const itemIds = useMemo(
    () => (params.stockItemId ? [params.stockItemId] : batchItems(books)),
    [books, params.stockItemId],
  );
  const single = Boolean(params.stockItemId);

  const { rows, totalValue } = useMemo(() => {
    const out: VRow[] = [];
    let total = 0;
    for (const id of itemIds) {
      const item = books.stockItems.get(id)?.data;
      if (!item) continue;
      const unit = books.unitSymbol(item.unitId);
      const decimals = books.unitDecimals(item.unitId);
      // Opening batches are "inwards" of the period when the period starts at books beginning.
      const list = itemBatches(books, id, from <= books.booksFrom ? null : from, to).filter(
        (b) => opts.zero || b.closing.qty !== 0 || b.inwards.qty !== 0 || b.outwards.qty !== 0,
      );
      if (!list.length && !single) continue;
      let iQ = 0;
      let iV = 0;
      let oQ = 0;
      let oV = 0;
      let cQ = 0;
      let cV = 0;
      for (const b of list) {
        iQ += b.inwards.qty;
        iV += b.inwards.value;
        oQ += b.outwards.qty;
        oV += b.outwards.value;
        cQ += b.closing.qty;
        cV += b.closing.value;
      }
      total += cV;
      if (!single) {
        out.push({
          key: `i-${id}`,
          bold: true,
          cells: {
            name: item.name,
            iQ: fq(roundTo(iQ, 4), unit, decimals),
            iV: fa(round2(iV)),
            oQ: fq(roundTo(oQ, 4), unit, decimals),
            oV: fa(round2(oV)),
            cQ: fq(roundTo(cQ, 4), unit, decimals),
            cV: fa(round2(cV)),
          },
          raw: {
            name: item.name,
            iQ: roundTo(iQ, 4),
            iV: round2(iV),
            oQ: roundTo(oQ, 4),
            oV: round2(oV),
            cQ: roundTo(cQ, 4),
            cV: round2(cV),
          },
          onEnter: () => nav.push('report.batch-summary', { stockItemId: id, from, to }),
        });
      }
      for (const b of list) {
        out.push({
          key: `b-${id}-${b.name}`,
          level: single ? 0 : 1,
          italic: !single,
          ...batchCells(b, unit, decimals),
          onEnter: () => nav.push('report.batch-vouchers', { stockItemId: id, batch: b.name, from, to }),
        });
      }
    }
    return { rows: out, totalValue: round2(total) };
  }, [itemIds, books, from, to, opts.zero, single, nav]);

  const itemName = params.stockItemId ? (books.stockItems.get(params.stockItemId)?.data.name ?? '') : '';
  const totals = { name: <Spaced>Grand Total</Spaced>, cV: fa(totalValue) };

  useReportKeys({
    F2: period.change,
    'Alt+F2': period.change,
    F4: () => {
      const options = batchItems(books).map((id) => ({ id, label: books.stockItems.get(id)!.data.name }));
      if (!options.length) {
        app.notify('No stock item is maintained in batches.', 'info');
        return;
      }
      void pickOne(app, 'List of Stock Items', options, params.stockItemId).then(
        (id) => id && nav.replace('report.batch-summary', { ...params, stockItemId: id }),
      );
    },
    F12: () =>
      void configure(
        app,
        'Configuration',
        [{ key: 'zero', label: 'Show batches with zero balance' }],
        opts,
      ).then((v) => v && setOpts({ zero: Boolean(v.zero) })),
  });
  useButtons(
    advReportButtons({
      f2: 'Period',
      f4: 'Stock Item',
      configure: true,
      hiddenCount: table.hidden.flat().length,
      enter: single ? 'Vouchers' : 'Batches',
    }),
  );
  const periodText = formatPeriod(from, to);
  useReportExport(() =>
    tableExport(
      single ? `Batch Summary — ${itemName}` : 'Batch Summary',
      periodText,
      SUMMARY_COLS,
      rows,
      { ...totals, name: 'Grand Total' },
      {
        name: 'Grand Total',
        cV: totalValue,
      },
    ),
  );

  return (
    <div className="t-adv-screen" data-testid="t-batch-summary">
      {!books.data.features.batches ? (
        <div className="t-adv-note">
          Batches are not enabled (F11: Enable Batches). Batches already entered are shown.
        </div>
      ) : null}
      <div className="t-adv-fill">
        <VTable
          columns={SUMMARY_COLS}
          rows={rows}
          totals={totals}
          state={table}
          captionRight={
            <CompanyCaption sub={single ? `Stock Item: ${itemName}` : undefined} period={periodText} />
          }
          emptyText="No batch-wise stock."
          testId="t-batch-table"
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ vouchers --- */

interface VouchersParams {
  stockItemId: string;
  batch: string;
  from?: string;
  to?: string;
}

const VOUCHER_COLS: VColumn[] = [
  { key: 'date', label: 'Date', width: 90 },
  { key: 'name', label: 'Particulars', exportLabel: 'Particulars' },
  { key: 'type', label: 'Vch Type', width: 130 },
  { key: 'no', label: 'Vch No.', width: 80 },
  { key: 'in', label: 'Inwards', width: 130, rule: true },
  { key: 'out', label: 'Outwards', width: 130, rule: true },
  { key: 'bal', label: 'Closing', width: 130, rule: true },
];

export function BatchVouchersScreen({ params }: ScreenProps<VouchersParams>) {
  const nav = useNav();
  const books = useBooks();
  const period = useReportPeriod(params);
  const { from, to } = period;
  const table = useTableState();
  const item = books.stockItems.get(params.stockItemId)?.data;
  const unit = books.unitSymbol(item?.unitId);
  const decimals = books.unitDecimals(item?.unitId);
  const data = useMemo(
    () => batchVouchers(books, params.stockItemId, params.batch ?? '', from, to),
    [books, params.stockItemId, params.batch, from, to],
  );

  const rows = useMemo<VRow[]>(() => {
    const out: VRow[] = [
      {
        key: 'opening',
        cells: { name: 'Opening Balance', bal: fq(data.opening, unit, decimals) },
        raw: { name: 'Opening Balance', bal: data.opening },
        italic: true,
        selectable: true,
      },
    ];
    for (const l of data.lines) {
      out.push({
        key: `${l.voucherId}-${out.length}`,
        cells: {
          date: formatDate(l.date),
          name: l.particulars,
          type: l.voucherType,
          no: l.number,
          in: fq(l.inQty, unit, decimals),
          out: fq(l.outQty, unit, decimals),
          bal: fq(l.closing, unit, decimals) || '0',
        },
        raw: {
          date: l.date,
          name: l.particulars,
          type: l.voucherType,
          no: l.number,
          in: l.inQty,
          out: l.outQty,
          bal: l.closing,
        },
        onEnter: () => nav.push('voucher.entry', { voucherId: l.voucherId }),
      });
    }
    return out;
  }, [data, unit, decimals, nav]);

  const inQ = roundTo(
    data.lines.reduce((s, l) => s + l.inQty, 0),
    4,
  );
  const outQ = roundTo(
    data.lines.reduce((s, l) => s + l.outQty, 0),
    4,
  );
  const totals = {
    name: <Spaced>Total</Spaced>,
    in: fq(inQ, unit, decimals),
    out: fq(outQ, unit, decimals),
    bal: fq(data.closing, unit, decimals),
  };

  useReportKeys({ F2: period.change, 'Alt+F2': period.change });
  useButtons(advReportButtons({ f2: 'Period', hiddenCount: table.hidden.flat().length, enter: 'Alter' }));
  const periodText = formatPeriod(from, to);
  const sub = `${item?.name ?? ''} — Batch: ${batchLabel(params.batch)}`;
  useReportExport(() =>
    tableExport(
      `Batch Vouchers — ${sub}`,
      periodText,
      VOUCHER_COLS,
      rows,
      { ...totals, name: 'Total' },
      { name: 'Total', in: inQ, out: outQ, bal: data.closing },
    ),
  );

  return (
    <div className="t-adv-screen" data-testid="t-batch-vouchers">
      <div className="t-adv-fill">
        <VTable
          columns={VOUCHER_COLS}
          rows={rows}
          totals={totals}
          state={table}
          leftCols={4}
          captionLeft={<div style={{ fontWeight: 700 }}>{sub}</div>}
          captionRight={<CompanyCaption period={periodText} />}
          emptyText="No vouchers."
          testId="t-batch-vouchers-table"
        />
      </div>
    </div>
  );
}
