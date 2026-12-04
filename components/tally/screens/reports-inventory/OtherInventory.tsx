'use client';

/**
 * Statements of Inventory:
 *   report.movement-analysis {stockItemId?}   item-wise inwards / outwards; an item shows its parties
 *   report.reorder-status {stockGroupId?}     closing + pending orders vs reorder level
 *   report.negative-stock                     items (and godowns) below zero
 *   report.order-outstanding {kind}           Sales / Purchase order outstandings (ordered vs delivered)
 */
import { useMemo, useState } from 'react';
import {
  movementAnalysis,
  negativeStock,
  orderOutstanding,
  reorderStatus,
  type OrderKind,
  type OrderLine,
} from '@/lib/tally/engine/inventory-reports';
import { formatAmount, formatDate, formatPeriod, round2 } from '@/lib/tally/format';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import type { ScreenProps } from '../../core/screens';
import type { ListOption } from '../../ui/ListPopup';
import {
  applyFilter,
  chooseView,
  CompanyCaption,
  fa,
  filterText,
  fq,
  fr,
  isFilterActive,
  NO_FILTER,
  passes,
  pickOne,
  reportButtons,
  Spaced,
  tableExport,
  useReportKeys,
  useReportPeriod,
  useSavedView,
  useTableState,
  VTable,
  type ReportFilter,
  type VColumn,
  type VRow,
} from './common';
import { INVENTORY_EXCEPTIONS, INVENTORY_VIEWS } from './views';

interface PeriodParams {
  from?: string;
  to?: string;
}

function FilterNote({ filter, label }: { filter: ReportFilter; label: string }) {
  if (!isFilterActive(filter)) return null;
  return (
    <div style={{ padding: '2px 8px', fontStyle: 'italic', background: 'var(--t-panel-bg)' }}>
      Filter: {filterText(filter, label)}
    </div>
  );
}

/** Keys shared by these reports: period, views, filter. */
function useCommonKeys(
  period: ReturnType<typeof useReportPeriod>,
  filter: ReportFilter,
  setFilter: (f: ReportFilter) => void,
  valueLabel: string,
  extra: Record<string, (() => void) | undefined>,
) {
  const app = useTally();
  const nav = useNav();
  const openFilter = () => void applyFilter(app, filter, valueLabel).then((f) => f && setFilter(f));
  useReportKeys({
    F2: period.change,
    'Alt+F2': period.change,
    'Ctrl+H': () => chooseView(app, nav, 'Change View', INVENTORY_VIEWS, 'replace'),
    'Ctrl+J': () => chooseView(app, nav, 'Exception Reports', INVENTORY_EXCEPTIONS, 'push'),
    'Ctrl+F': openFilter,
    'Alt+F': isFilterActive(filter) ? openFilter : undefined,
    ...extra,
  });
}

/* ---------------------------------------------------- movement analysis --- */

export function MovementAnalysisScreen({ params }: ScreenProps<PeriodParams & { stockItemId?: string }>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useReportPeriod(params);
  const { from, to } = period;
  const [filter, setFilter] = useState<ReportFilter>(NO_FILTER);
  const table = useTableState();
  const all = useMemo(() => movementAnalysis(books, from, to), [books, from, to]);
  const item = params.stockItemId ? all.find((m) => m.itemId === params.stockItemId) : undefined;
  const itemName = params.stockItemId ? (books.stockItems.get(params.stockItemId)?.data.name ?? '') : '';

  const summaryCols: VColumn[] = [
    { key: 'name', label: <Spaced>Particulars</Spaced>, exportLabel: 'Particulars' },
    { key: 'iQ', label: 'Quantity', group: 'Movement Inward', width: 140, rule: true },
    { key: 'iR', label: 'Eff. Rate', group: 'Movement Inward', width: 100, italic: true },
    { key: 'iV', label: 'Value', group: 'Movement Inward', width: 140 },
    { key: 'uQ', label: 'Quantity', group: 'Movement Outward', width: 140, rule: true },
    { key: 'uR', label: 'Eff. Rate', group: 'Movement Outward', width: 100, italic: true },
    { key: 'uV', label: 'Value', group: 'Movement Outward', width: 140 },
  ];
  const partyCols: VColumn[] = [
    { key: 'name', label: <Spaced>Particulars</Spaced>, exportLabel: 'Particulars' },
    { key: 'q', label: 'Quantity', width: 150, rule: true },
    { key: 'br', label: 'Basic Rate', width: 120, italic: true },
    { key: 'er', label: 'Effective Rate', width: 120, italic: true },
    { key: 'v', label: 'Value', width: 150 },
  ];

  const rows = useMemo<VRow[]>(() => {
    if (!params.stockItemId) {
      return all
        .filter((m) => passes(filter, m.name, m.outValue))
        .map((m) => ({
          key: m.itemId,
          cells: {
            name: m.name,
            iQ: fq(m.inQty, m.unit, m.decimals),
            iR: m.inQty ? fr(m.inValue / m.inQty) : '',
            iV: fa(m.inValue),
            uQ: fq(m.outQty, m.unit, m.decimals),
            uR: m.outQty ? fr(m.outValue / m.outQty) : '',
            uV: fa(m.outValue),
          },
          raw: { name: m.name, iQ: m.inQty, iV: m.inValue, uQ: m.outQty, uV: m.outValue },
          onEnter: () => nav.push('report.movement-analysis', { stockItemId: m.itemId, from, to }),
        }));
    }
    if (!item) return [];
    const out: VRow[] = [];
    const section = (title: string, list: typeof item.inward, qty: number, value: number, side: string) => {
      out.push({ key: `h-${side}`, cells: { name: title }, bold: true, selectable: true });
      for (const p of list) {
        if (!passes(filter, p.name, p.value)) continue;
        out.push({
          key: `${side}-${p.ledgerId ?? p.name}`,
          level: 1,
          cells: {
            name: p.name,
            q: fq(p.qty, item.unit, item.decimals),
            br: fr(p.basicRate),
            er: fr(p.effectiveRate),
            v: fa(p.value),
          },
          raw: { name: p.name, q: p.qty, br: p.basicRate, er: p.effectiveRate, v: p.value },
          onEnter: p.ledgerId
            ? () => nav.push('report.ledger-vouchers', { ledgerId: p.ledgerId, from, to })
            : undefined,
          selectable: true,
        });
      }
      out.push({
        key: `t-${side}`,
        cells: {
          name: 'Total',
          q: fq(qty, item.unit, item.decimals),
          er: qty ? fr(value / qty) : '',
          v: fa(value),
        },
        raw: { name: 'Total', q: qty, v: value },
        bold: true,
        ruleAbove: true,
        selectable: true,
      });
    };
    section('Movement Inward', item.inward, item.inQty, item.inValue, 'in');
    out.push({ key: 'gap', cells: {} });
    section('Movement Outward', item.outward, item.outQty, item.outValue, 'out');
    return out;
  }, [all, item, params.stockItemId, filter, nav, from, to]);

  const columns = params.stockItemId ? partyCols : summaryCols;
  const totals = params.stockItemId
    ? null
    : {
        name: <Spaced>Grand Total</Spaced>,
        iV: fa(round2(all.reduce((s, m) => s + m.inValue, 0))),
        uV: fa(round2(all.reduce((s, m) => s + m.outValue, 0))),
      };

  useCommonKeys(period, filter, setFilter, params.stockItemId ? 'Value' : 'Outward value', {
    F4: () => {
      const opts: ListOption[] = all.map((m) => ({ id: m.itemId, label: m.name }));
      void pickOne(app, 'List of Stock Items', opts, params.stockItemId).then(
        (id) => id && nav.replace('report.movement-analysis', { ...params, stockItemId: id }),
      );
    },
    'Ctrl+L': () => app.notify('This view has no options to save.', 'info'),
  });
  useButtons(
    reportButtons({
      f4: 'Stock Item',
      filterActive: isFilterActive(filter),
      hiddenCount: table.hidden.flat().length,
      configure: false,
    }),
  );
  const periodText = formatPeriod(from, to);
  const title = params.stockItemId ? `Item Movement Analysis — ${itemName}` : 'Movement Analysis';
  useReportExport(() =>
    tableExport(title, periodText, columns, rows, totals ? { ...totals, name: 'Grand Total' } : null),
  );

  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', height: '100%' }}
      data-testid="t-movement-analysis"
    >
      <FilterNote filter={filter} label={params.stockItemId ? 'Value' : 'Outward value'} />
      <div style={{ flex: 1, minHeight: 0 }}>
        <VTable
          columns={columns}
          rows={rows}
          totals={totals}
          state={table}
          captionRight={
            <CompanyCaption
              sub={params.stockItemId ? `Stock Item: ${itemName}` : undefined}
              period={periodText}
            />
          }
          emptyText="No stock movement in this period."
          testId="t-inv-table"
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------- reorder status --- */

export function ReorderStatusScreen({ params }: ScreenProps<PeriodParams & { stockGroupId?: string }>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useReportPeriod(params);
  const { from, to } = period;
  const [view, setView, saveView] = useSavedView('inv-reorder', { all: false });
  const [filter, setFilter] = useState<ReportFilter>(NO_FILTER);
  const table = useTableState();
  const lines = useMemo(
    () => reorderStatus(books, to, { stockGroupId: params.stockGroupId, all: view.all }),
    [books, to, params.stockGroupId, view.all],
  );

  const w = 104;
  const columns: VColumn[] = [
    { key: 'name', label: <Spaced>Particulars</Spaced>, exportLabel: 'Particulars' },
    { key: 'cl', label: 'Closing Stock', width: w, rule: true },
    { key: 'po', label: 'Purc. Orders Pending', width: w, rule: true },
    { key: 'so', label: 'Sales Orders Pending', width: w },
    { key: 'nett', label: 'Nett Available', width: w, rule: true },
    { key: 'rl', label: 'Reorder Level', width: w, rule: true },
    { key: 'sf', label: 'Shortfall', width: w },
    { key: 'mo', label: 'Min. Order Qty', width: w, rule: true },
    { key: 'op', label: 'Order to be Placed', width: w + 10 },
  ];
  const rows = useMemo<VRow[]>(
    () =>
      lines
        .filter((l) => passes(filter, l.name, l.orderToPlace))
        .map((l) => {
          const q = (n: number) => fq(n, l.unit, l.decimals);
          return {
            key: l.itemId,
            cells: {
              name: l.name,
              cl: q(l.closing),
              po: q(l.purchaseOrdersPending),
              so: q(l.salesOrdersPending),
              nett: q(l.nettAvailable),
              rl: q(l.reorderLevel),
              sf: q(l.shortfall),
              mo: q(l.minOrderQty),
              op: l.orderToPlace ? <b>{q(l.orderToPlace)}</b> : '',
            },
            raw: {
              name: l.name,
              cl: l.closing,
              po: l.purchaseOrdersPending,
              so: l.salesOrdersPending,
              nett: l.nettAvailable,
              rl: l.reorderLevel,
              sf: l.shortfall,
              mo: l.minOrderQty,
              op: l.orderToPlace,
            },
            onEnter: () => nav.push('report.stock-item', { stockItemId: l.itemId, from, to }),
          };
        }),
    [lines, filter, nav, from, to],
  );

  useCommonKeys(period, filter, setFilter, 'Order to be placed', {
    F4: () => {
      const opts: ListOption[] = [
        { id: '__primary__', label: '♦ Primary', special: true },
        ...[...books.stockGroups.values()]
          .sort((a, b) => a.data.name.localeCompare(b.data.name))
          .map((g) => ({ id: g.id, label: g.data.name })),
      ];
      void pickOne(app, 'List of Stock Groups', opts, params.stockGroupId ?? '__primary__').then(
        (id) =>
          id &&
          nav.replace('report.reorder-status', {
            ...params,
            stockGroupId: id === '__primary__' ? undefined : id,
          }),
      );
    },
    F5: () => setView({ ...view, all: !view.all }),
    'Ctrl+L': () =>
      app.notify(saveView() ? 'View saved.' : 'Could not save the view in this browser.', 'success'),
  });
  useButtons(
    reportButtons({
      f4: 'Stock Group',
      fkeys: [{ key: 'F5', label: view.all ? 'Reorder Items' : 'All Items' }],
      filterActive: isFilterActive(filter),
      hiddenCount: table.hidden.flat().length,
      configure: false,
    }),
  );
  const groupName = params.stockGroupId ? books.stockGroups.get(params.stockGroupId)?.data.name : undefined;
  const periodText = `as at ${formatDate(to)}`;
  useReportExport(() =>
    tableExport(`Reorder Status${groupName ? ` — ${groupName}` : ''}`, periodText, columns, rows),
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }} data-testid="t-reorder-status">
      <FilterNote filter={filter} label="Order to be placed" />
      <div style={{ flex: 1, minHeight: 0 }}>
        <VTable
          columns={columns}
          rows={rows}
          state={table}
          captionRight={<CompanyCaption sub={groupName} period={periodText} />}
          emptyText={
            view.all
              ? 'No stock items.'
              : 'No stock item has a reorder level or minimum order quantity. Press F5 to show all items.'
          }
          testId="t-inv-table"
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------- negative stock --- */

export function NegativeStockScreen({ params }: ScreenProps<PeriodParams>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useReportPeriod(params);
  const { from, to } = period;
  const [filter, setFilter] = useState<ReportFilter>(NO_FILTER);
  const table = useTableState();
  const lines = useMemo(() => negativeStock(books, to), [books, to]);
  const columns: VColumn[] = [
    { key: 'name', label: <Spaced>Particulars</Spaced>, exportLabel: 'Particulars' },
    { key: 'q', label: 'Quantity', group: 'Closing Balance', width: 150, rule: true },
    { key: 'r', label: 'Rate', group: 'Closing Balance', width: 110, italic: true },
    { key: 'v', label: 'Value', group: 'Closing Balance', width: 150 },
  ];
  const rows = useMemo<VRow[]>(() => {
    const out: VRow[] = [];
    for (const l of lines) {
      if (!passes(filter, l.name, l.closing.value)) continue;
      const open = () => nav.push('report.stock-vouchers', { stockItemId: l.itemId, from, to });
      out.push({
        key: l.itemId,
        cells: {
          name: l.name,
          q: fq(l.closing.qty, l.unit, l.decimals),
          r: l.closing.qty ? fr(l.closing.rate) : '',
          v: fa(l.closing.value),
        },
        raw: { name: l.name, q: l.closing.qty, r: l.closing.rate, v: l.closing.value },
        onEnter: open,
      });
      for (const g of l.godowns) {
        out.push({
          key: `${l.itemId}|${g.godownId}`,
          level: 1,
          italic: true,
          cells: { name: g.name, q: fq(g.qty, l.unit, l.decimals) },
          raw: { name: `  ${g.name}`, q: g.qty },
          onEnter: () =>
            nav.push('report.stock-vouchers', { stockItemId: l.itemId, godownId: g.godownId, from, to }),
        });
      }
    }
    return out;
  }, [lines, filter, nav, from, to]);

  useCommonKeys(period, filter, setFilter, 'Value', {
    'Ctrl+L': () => app.notify('This view has no options to save.', 'info'),
  });
  useButtons(
    reportButtons({
      filterActive: isFilterActive(filter),
      hiddenCount: table.hidden.flat().length,
      configure: false,
    }),
  );
  const periodText = `as at ${formatDate(to)}`;
  useReportExport(() => tableExport('Negative Stock', periodText, columns, rows));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }} data-testid="t-negative-stock">
      <FilterNote filter={filter} label="Value" />
      <div style={{ flex: 1, minHeight: 0 }}>
        <VTable
          columns={columns}
          rows={rows}
          state={table}
          captionRight={<CompanyCaption period={periodText} />}
          emptyText="No stock item has negative stock."
          testId="t-inv-table"
        />
      </div>
    </div>
  );
}

/* ---------------------------------------------------- order outstanding --- */

export function OrderOutstandingScreen({ params }: ScreenProps<PeriodParams & { kind?: OrderKind }>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const kind: OrderKind = params.kind === 'purchase' ? 'purchase' : 'sales';
  const period = useReportPeriod(params);
  const { to } = period;
  const [view, setView, saveView] = useSavedView(`inv-orders-${kind}`, { byItem: false, showAll: false });
  const [filter, setFilter] = useState<ReportFilter>(NO_FILTER);
  const table = useTableState();
  const lines = useMemo(() => orderOutstanding(books, kind, to), [books, kind, to]);
  const doneLabel = kind === 'sales' ? 'Delivered' : 'Received';

  const columns: VColumn[] = [
    { key: 'date', label: 'Date', width: 82 },
    { key: 'no', label: 'Order No.', width: 110 },
    { key: 'name', label: view.byItem ? "Party's Name" : 'Name of Item' },
    { key: 'ord', label: 'Ordered', width: 110, rule: true },
    { key: 'done', label: doneLabel, width: 110 },
    { key: 'bal', label: 'Balance', width: 110 },
    { key: 'rate', label: 'Rate', width: 90, italic: true },
    { key: 'val', label: 'Value', width: 120 },
    { key: 'due', label: 'Due on', width: 82, align: 'left' },
  ];

  const { rows, total } = useMemo(() => {
    const groups = new Map<string, { name: string; lines: OrderLine[] }>();
    for (const l of lines) {
      if (!view.showAll && l.pending <= 0) continue;
      const key = view.byItem ? l.itemId : (l.partyId ?? `n:${l.partyName}`);
      const name = view.byItem ? l.itemName : l.partyName || '(No party)';
      if (!passes(filter, `${name} ${view.byItem ? l.partyName : l.itemName}`, l.pendingValue)) continue;
      const g = groups.get(key) ?? { name, lines: [] };
      g.lines.push(l);
      groups.set(key, g);
    }
    const out: VRow[] = [];
    let total = 0;
    for (const [key, g] of [...groups.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name))) {
      const value = round2(g.lines.reduce((s, l) => s + l.pendingValue, 0));
      total += value;
      out.push({
        key: `g:${key}`,
        cells: { date: <b>{g.name}</b>, val: <b>{formatAmount(value)}</b> },
        raw: { date: g.name, val: value },
        selectable: true,
        spanLeft: true,
      });
      g.lines.forEach((l, i) => {
        const q = (n: number) => fq(n, l.unit, l.decimals);
        out.push({
          key: `${key}|${l.voucherId}|${i}`,
          cells: {
            date: formatDate(l.date),
            no: l.orderNo,
            name: view.byItem ? l.partyName : l.itemName,
            ord: q(l.ordered),
            done: q(l.delivered),
            bal: q(l.pending),
            rate: fr(l.rate),
            val: fa(l.pendingValue),
            due: formatDate(l.dueOn),
          },
          raw: {
            date: formatDate(l.date),
            no: l.orderNo,
            name: view.byItem ? l.partyName : l.itemName,
            ord: l.ordered,
            done: l.delivered,
            bal: l.pending,
            rate: l.rate,
            val: l.pendingValue,
            due: formatDate(l.dueOn),
          },
          onEnter: () => nav.push('voucher.entry', { voucherId: l.voucherId }),
        });
      });
    }
    return { rows: out, total: round2(total) };
  }, [lines, view.byItem, view.showAll, filter, nav]);

  const title = kind === 'sales' ? 'Sales Order Outstandings' : 'Purchase Order Outstandings';
  useCommonKeys(period, filter, setFilter, 'Pending value', {
    F5: () => setView({ ...view, byItem: !view.byItem }),
    F8: () => setView({ ...view, showAll: !view.showAll }),
    'Ctrl+L': () =>
      app.notify(saveView() ? 'View saved.' : 'Could not save the view in this browser.', 'success'),
  });
  useButtons(
    reportButtons({
      fkeys: [
        { key: 'F5', label: view.byItem ? 'Party-wise' : 'Item-wise' },
        { key: 'F8', label: view.showAll ? 'Pending Only' : 'Show All Orders' },
      ],
      filterActive: isFilterActive(filter),
      hiddenCount: table.hidden.flat().length,
      configure: false,
    }),
  );
  const periodText = `as at ${formatDate(to)}`;
  useReportExport(() =>
    tableExport(
      title,
      periodText,
      columns,
      rows,
      { date: 'Grand Total', val: formatAmount(total) },
      { date: 'Grand Total', val: total },
    ),
  );

  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', height: '100%' }}
      data-testid="t-order-outstanding"
    >
      <FilterNote filter={filter} label="Pending value" />
      <div style={{ flex: 1, minHeight: 0 }}>
        <VTable
          columns={columns}
          rows={rows}
          leftCols={3}
          totals={{ date: <Spaced>Grand Total</Spaced>, val: fa(total) }}
          state={table}
          captionLeft={
            <span style={{ fontWeight: 700 }}>
              {view.byItem ? 'Stock Item-wise' : 'Party-wise'}
              {view.showAll ? ' (all orders)' : ''}
            </span>
          }
          captionRight={<CompanyCaption period={periodText} />}
          emptyText="No pending orders."
          testId="t-inv-table"
        />
      </div>
    </div>
  );
}
