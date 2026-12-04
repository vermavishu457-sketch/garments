'use client';

/**
 * Job Work Reports (Display More Reports → Statements of Inventory → Job Work Reports, Go To):
 *
 *   report.jw-order-book {kind}          Job Work Out / In Order Book
 *   report.jw-material-register {base}   Material Movement Register (Material Out / Material In)
 *   report.jw-outstanding {kind}         Job Work Outstandings (per job worker and order)
 *   report.jw-stock {kind}               Stock with Job Worker (out) / Stock of Principal (in)
 *   report.jw-analysis {kind}            Job Work Analysis (consumption vs BoM, variance, scrap)
 *   report.itc04                         ITC-04 (Table 4 / Table 5A; JSON and .xlsx export)
 *
 * Every report: company / period caption, F2 / Alt+F2 period, Enter drill-down, Esc back,
 * Ctrl+F filter, Ctrl+R / Ctrl+U lines, Ctrl+H change view, Ctrl+E export, Ctrl+P print.
 */
import './job-work.css';
import { useMemo, useState, type ReactNode } from 'react';
import {
  itc04,
  itc04Json,
  itc04Period,
  jobOrders,
  jobOutstandings,
  jobWorkAnalysis,
  materialMovements,
  stockWithThirdParty,
  type Itc04Frequency,
  type JobKind,
  type JobOrderStatus,
} from '@/lib/tally/engine/job-work';
import type { Books } from '@/lib/tally/engine/books';
import { formatAmount, formatDate, formatPeriod, round2 } from '@/lib/tally/format';
import type { JobWorkRole } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import type { ButtonDef, ScreenProps } from '../../core/screens';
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
} from '../reports-inventory/common';
import type { ViewChoice } from '../reports-inventory/views';
import { downloadFile } from '../utilities/files';
import { xlsxWorkbook } from './xlsx';

interface PeriodParams {
  from?: string;
  to?: string;
}

/** Ctrl+H Change View between the job work reports. */
export const JOB_WORK_VIEWS: ViewChoice[] = [
  {
    id: 'jwo-book',
    label: 'Job Work Out Order Book',
    screen: 'report.jw-order-book',
    params: { kind: 'out' },
  },
  { id: 'jwi-book', label: 'Job Work In Order Book', screen: 'report.jw-order-book', params: { kind: 'in' } },
  {
    id: 'mat-out',
    label: 'Material Out Register',
    screen: 'report.jw-material-register',
    params: { base: 'Material Out' },
  },
  {
    id: 'mat-in',
    label: 'Material In Register',
    screen: 'report.jw-material-register',
    params: { base: 'Material In' },
  },
  {
    id: 'jwo-os',
    label: 'Job Work Out Outstandings',
    screen: 'report.jw-outstanding',
    params: { kind: 'out' },
  },
  {
    id: 'jwi-os',
    label: 'Job Work In Outstandings',
    screen: 'report.jw-outstanding',
    params: { kind: 'in' },
  },
  { id: 'stk-jw', label: 'Stock with Job Worker', screen: 'report.jw-stock', params: { kind: 'out' } },
  { id: 'stk-pr', label: 'Stock of Principal', screen: 'report.jw-stock', params: { kind: 'in' } },
  { id: 'analysis', label: 'Job Work Analysis', screen: 'report.jw-analysis', params: { kind: 'out' } },
  { id: 'itc04', label: 'ITC-04', screen: 'report.itc04' },
];

const EXCEPTIONS: ViewChoice[] = [
  { id: 'neg', label: 'Negative Stock', screen: 'report.negative-stock' },
  {
    id: 'jwo-os',
    label: 'Job Work Out Outstandings',
    screen: 'report.jw-outstanding',
    params: { kind: 'out' },
  },
];

const kindOf = (k: unknown): JobKind => (k === 'in' ? 'in' : 'out');

function partyName(books: Books, id: string | null | undefined): string {
  return (id && books.ledgers.get(id)?.data.name) || '(No party)';
}

function itemName(books: Books, id: string): string {
  return books.stockItems.get(id)?.data.name ?? '(deleted item)';
}

/** Quantity of an item with its unit (blank for zero). */
function qOf(books: Books, itemId: string, qty: number): string {
  const unitId = books.stockItems.get(itemId)?.data.unitId;
  return fq(qty, books.unitSymbol(unitId), books.unitDecimals(unitId));
}

function FilterNote({ filter, label }: { filter: ReportFilter; label: string }) {
  if (!isFilterActive(filter)) return null;
  return <div className="t-jw-filter">Filter: {filterText(filter, label)}</div>;
}

/** Keys every job work report shares: period, views, filter, save view. */
function useJwKeys(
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
    'Ctrl+H': () => chooseView(app, nav, 'Change View', JOB_WORK_VIEWS, 'replace'),
    'Ctrl+J': () => chooseView(app, nav, 'Exception Reports', EXCEPTIONS, 'push'),
    'Ctrl+F': openFilter,
    'Alt+F': isFilterActive(filter) ? openFilter : undefined,
    ...extra,
  });
}

function jwButtons(opts: {
  fkeys?: ButtonDef[];
  filter: ReportFilter;
  hidden: number;
  extra?: ButtonDef[];
}): ButtonDef[] {
  return reportButtons({
    fkeys: opts.fkeys,
    filterActive: isFilterActive(opts.filter),
    hiddenCount: opts.hidden,
    configure: false,
    extra: opts.extra,
  });
}

function Frame({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <div className="t-jw-report" data-testid={testId}>
      {children}
    </div>
  );
}

/* ======================================================= order book ====== */

export function JwOrderBookScreen({ params }: ScreenProps<PeriodParams & { kind?: JobKind }>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const kind = kindOf(params.kind);
  const period = useReportPeriod(params);
  const { from, to } = period;
  const table = useTableState();
  const [filter, setFilter] = useState<ReportFilter>(NO_FILTER);
  const [view, setView, saveView] = useSavedView(`jw-book-${kind}`, { detailed: true });

  const columns: VColumn[] = [
    { key: 'date', label: 'Date', width: 82 },
    { key: 'name', label: 'Particulars' },
    { key: 'no', label: 'Order No.', width: 100 },
    { key: 'due', label: 'Due on', width: 82 },
    { key: 'qty', label: 'Quantity', width: 120, rule: true },
    { key: 'rate', label: 'Rate', width: 90, italic: true },
    { key: 'val', label: 'Value', width: 120 },
  ];

  const { rows, total } = useMemo(() => {
    const out: VRow[] = [];
    let total = 0;
    for (const o of jobOrders(books, kind)) {
      if (o.data.date < from || o.data.date > to) continue;
      const party = partyName(books, o.data.partyLedgerId);
      const value = round2(o.data.inventoryEntries.reduce((s, e) => s + (e.amount || 0), 0));
      if (!passes(filter, `${party} ${o.data.number}`, value)) continue;
      total += value;
      const open = () => nav.push('voucher.entry', { voucherId: o.id });
      out.push({
        key: o.id,
        cells: { date: formatDate(o.data.date), name: <b>{party}</b>, no: o.data.number, val: fa(value) },
        raw: { date: formatDate(o.data.date), name: party, no: o.data.number, val: value },
        onEnter: open,
      });
      if (!view.detailed) continue;
      o.data.inventoryEntries.forEach((e, i) => {
        if (!e.stockItemId) return;
        out.push({
          key: `${o.id}|${i}`,
          level: 1,
          italic: true,
          cells: {
            name: itemName(books, e.stockItemId),
            due: formatDate(e.dueOn),
            qty: qOf(books, e.stockItemId, e.qty),
            rate: fr(e.rate),
            val: fa(e.amount),
          },
          raw: {
            name: itemName(books, e.stockItemId),
            due: formatDate(e.dueOn),
            qty: e.qty,
            rate: e.rate,
            val: e.amount,
          },
          onEnter: open,
        });
      });
    }
    return { rows: out, total: round2(total) };
  }, [books, kind, from, to, filter, view.detailed, nav]);

  const title = kind === 'out' ? 'Job Work Out Order Book' : 'Job Work In Order Book';
  useJwKeys(period, filter, setFilter, 'Order value', {
    'Alt+F1': () => setView({ ...view, detailed: !view.detailed }),
    'Ctrl+L': () =>
      app.notify(saveView() ? 'View saved.' : 'Could not save the view in this browser.', 'success'),
  });
  useButtons(
    jwButtons({
      fkeys: [{ key: 'Alt+F1', label: view.detailed ? 'Condensed' : 'Detailed' }],
      filter,
      hidden: table.hidden.flat().length,
    }),
  );
  const periodText = formatPeriod(from, to);
  useReportExport(() =>
    tableExport(
      title,
      periodText,
      columns,
      rows,
      { name: 'Grand Total', val: fa(total) },
      {
        name: 'Grand Total',
        val: total,
      },
    ),
  );
  return (
    <Frame testId="t-jw-order-book">
      <FilterNote filter={filter} label="Order value" />
      <div className="t-jw-fill">
        <VTable
          columns={columns}
          rows={rows}
          leftCols={4}
          totals={{ name: <Spaced>Grand Total</Spaced>, val: fa(total) }}
          state={table}
          captionLeft={<b>{title}</b>}
          captionRight={<CompanyCaption period={periodText} />}
          emptyText="No job work orders in this period."
          testId="t-jw-table"
        />
      </div>
    </Frame>
  );
}

/* ================================================== material register ==== */

const ROLE_LABEL: Record<JobWorkRole, string> = {
  issue: 'Sent',
  'issue-in': 'Sent',
  receive: 'Received',
  consume: 'Consumed',
  return: 'Returned',
  'return-out': 'Returned',
  scrap: 'Scrap',
  produce: 'Produced',
  deliver: 'Delivered',
};

export function JwMaterialRegisterScreen({
  params,
}: ScreenProps<PeriodParams & { base?: 'Material Out' | 'Material In' }>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const base = params.base === 'Material In' ? 'Material In' : 'Material Out';
  const period = useReportPeriod(params);
  const { from, to } = period;
  const table = useTableState();
  const [filter, setFilter] = useState<ReportFilter>(NO_FILTER);
  const [view, setView, saveView] = useSavedView(`jw-reg-${base}`, { detailed: true });

  const columns: VColumn[] = [
    { key: 'date', label: 'Date', width: 82 },
    { key: 'name', label: 'Particulars' },
    { key: 'no', label: 'Vch No.', width: 80 },
    { key: 'order', label: 'Order No.', width: 90 },
    { key: 'type', label: 'Type', width: 86 },
    { key: 'godown', label: 'Godown', width: 130 },
    { key: 'qty', label: 'Quantity', width: 120, rule: true },
    { key: 'val', label: 'Value', width: 120 },
  ];

  const { rows, total } = useMemo(() => {
    const lines = materialMovements(books, base, from, to);
    const byVoucher = new Map<string, typeof lines>();
    for (const l of lines) {
      const list = byVoucher.get(l.voucherId);
      if (list) list.push(l);
      else byVoucher.set(l.voucherId, [l]);
    }
    const out: VRow[] = [];
    let total = 0;
    for (const [vid, list] of byVoucher) {
      const first = list[0]!;
      const party = partyName(books, first.partyId);
      const value = round2(list.filter((l) => l.role !== 'consume').reduce((s, l) => s + l.value, 0));
      if (!passes(filter, `${party} ${first.number} ${first.orderNo}`, value)) continue;
      total += value;
      const open = () => nav.push('voucher.entry', { voucherId: vid });
      out.push({
        key: vid,
        cells: {
          date: formatDate(first.date),
          name: <b>{party}</b>,
          no: first.number,
          order: first.orderNo,
          val: fa(value),
        },
        raw: {
          date: formatDate(first.date),
          name: party,
          no: first.number,
          order: first.orderNo,
          val: value,
        },
        onEnter: open,
      });
      if (!view.detailed) continue;
      list.forEach((l, i) => {
        out.push({
          key: `${vid}|${i}`,
          level: 1,
          italic: true,
          cells: {
            name: itemName(books, l.itemId),
            type: l.role ? ROLE_LABEL[l.role] : '',
            godown: (l.godownId && books.godowns.get(l.godownId)?.data.name) || '',
            qty: qOf(books, l.itemId, l.qty),
            val: fa(l.value),
          },
          raw: {
            name: itemName(books, l.itemId),
            type: l.role ? ROLE_LABEL[l.role] : '',
            godown: (l.godownId && books.godowns.get(l.godownId)?.data.name) || '',
            qty: l.qty,
            val: l.value,
          },
          onEnter: open,
        });
      });
    }
    return { rows: out, total: round2(total) };
  }, [books, base, from, to, filter, view.detailed, nav]);

  const title = `${base} Register`;
  useJwKeys(period, filter, setFilter, 'Value', {
    'Alt+F1': () => setView({ ...view, detailed: !view.detailed }),
    F5: () =>
      nav.replace('report.jw-material-register', {
        base: base === 'Material Out' ? 'Material In' : 'Material Out',
      }),
    'Ctrl+L': () =>
      app.notify(saveView() ? 'View saved.' : 'Could not save the view in this browser.', 'success'),
  });
  useButtons(
    jwButtons({
      fkeys: [
        { key: 'F5', label: base === 'Material Out' ? 'Material In' : 'Material Out' },
        { key: 'Alt+F1', label: view.detailed ? 'Condensed' : 'Detailed' },
      ],
      filter,
      hidden: table.hidden.flat().length,
    }),
  );
  const periodText = formatPeriod(from, to);
  useReportExport(() =>
    tableExport(
      title,
      periodText,
      columns,
      rows,
      { name: 'Grand Total', val: fa(total) },
      {
        name: 'Grand Total',
        val: total,
      },
    ),
  );
  return (
    <Frame testId="t-jw-material-register">
      <FilterNote filter={filter} label="Value" />
      <div className="t-jw-fill">
        <VTable
          columns={columns}
          rows={rows}
          leftCols={6}
          totals={{ name: <Spaced>Grand Total</Spaced>, val: fa(total) }}
          state={table}
          captionLeft={<b>{title}</b>}
          captionRight={<CompanyCaption period={periodText} />}
          emptyText={`No ${base} vouchers in this period.`}
          testId="t-jw-table"
        />
      </div>
    </Frame>
  );
}

/* ======================================================= outstandings ==== */

export function JwOutstandingScreen({ params }: ScreenProps<PeriodParams & { kind?: JobKind }>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const kind = kindOf(params.kind);
  const period = useReportPeriod(params);
  const { to } = period;
  const table = useTableState();
  const [filter, setFilter] = useState<ReportFilter>(NO_FILTER);
  const [view, setView, saveView] = useSavedView(`jw-os-${kind}`, { showAll: false });
  const fgDone = kind === 'out' ? 'Received' : 'Delivered';
  const compIn = kind === 'out' ? 'Sent' : 'Received';

  const columns: VColumn[] = [
    { key: 'name', label: 'Particulars' },
    { key: 'type', label: 'Type', width: 96 },
    { key: 'due', label: 'Due on', width: 82 },
    { key: 'ord', label: 'Ordered', width: 110, rule: true },
    { key: 'done', label: `${compIn} / ${fgDone}`, width: 116 },
    { key: 'used', label: 'Consumed', width: 104 },
    { key: 'ret', label: 'Returned', width: 100 },
    { key: 'bal', label: 'Pending', width: 110 },
  ];

  const { rows, count } = useMemo(() => {
    const list = jobOutstandings(books, kind, to, view.showAll);
    const byParty = new Map<string, JobOrderStatus[]>();
    for (const s of list) {
      const k = s.partyId ?? '';
      const l = byParty.get(k);
      if (l) l.push(s);
      else byParty.set(k, [s]);
    }
    const out: VRow[] = [];
    let count = 0;
    const parties = [...byParty.entries()].sort((a, b) =>
      partyName(books, a[0]).localeCompare(partyName(books, b[0])),
    );
    for (const [pid, orders] of parties) {
      const party = partyName(books, pid);
      const shown = orders.filter((s) => passes(filter, `${party} ${s.number}`, 0));
      if (!shown.length) continue;
      out.push({ key: `p:${pid}`, cells: { name: <b>{party}</b> }, raw: { name: party }, selectable: true });
      for (const s of shown) {
        count++;
        const open = () => nav.push('voucher.entry', { voucherId: s.orderId });
        const godown = s.godownId ? books.godowns.get(s.godownId)?.data.name : '';
        const label = `Order No. ${s.number} dt. ${formatDate(s.date)}${godown ? ` (${godown})` : ''}`;
        out.push({
          key: s.orderId,
          level: 1,
          bold: true,
          cells: { name: label, type: s.closed ? 'Closed' : '' },
          raw: { name: label, type: s.closed ? 'Closed' : '' },
          onEnter: open,
        });
        for (const f of s.finished) {
          out.push({
            key: `${s.orderId}|f|${f.itemId}`,
            level: 2,
            cells: {
              name: itemName(books, f.itemId),
              type: 'Finished',
              due: formatDate(f.dueOn),
              ord: qOf(books, f.itemId, f.ordered),
              done: qOf(books, f.itemId, f.done),
              bal: qOf(books, f.itemId, f.pending) || '0',
            },
            raw: {
              name: itemName(books, f.itemId),
              type: 'Finished',
              due: formatDate(f.dueOn),
              ord: f.ordered,
              done: f.done,
              bal: f.pending,
            },
            onEnter: open,
          });
        }
        for (const c of s.components) {
          out.push({
            key: `${s.orderId}|c|${c.itemId}`,
            level: 2,
            italic: true,
            cells: {
              name: itemName(books, c.itemId),
              type: 'Component',
              ord: qOf(books, c.itemId, c.required),
              done: qOf(books, c.itemId, c.issued),
              used: qOf(books, c.itemId, c.consumed),
              ret: qOf(books, c.itemId, c.returned),
              bal: qOf(books, c.itemId, c.balance) || '0',
            },
            raw: {
              name: itemName(books, c.itemId),
              type: 'Component',
              ord: c.required,
              done: c.issued,
              used: c.consumed,
              ret: c.returned,
              bal: c.balance,
            },
            onEnter: open,
          });
        }
      }
    }
    return { rows: out, count };
  }, [books, kind, to, view.showAll, filter, nav]);

  const title = kind === 'out' ? 'Job Work Out Order Outstandings' : 'Job Work In Order Outstandings';
  useJwKeys(period, filter, setFilter, 'Value', {
    F5: () => nav.replace('report.jw-outstanding', { kind: kind === 'out' ? 'in' : 'out' }),
    F8: () => setView({ ...view, showAll: !view.showAll }),
    'Ctrl+L': () =>
      app.notify(saveView() ? 'View saved.' : 'Could not save the view in this browser.', 'success'),
  });
  useButtons(
    jwButtons({
      fkeys: [
        { key: 'F5', label: kind === 'out' ? 'Job Work In' : 'Job Work Out' },
        { key: 'F8', label: view.showAll ? 'Pending Only' : 'Show All Orders' },
      ],
      filter,
      hidden: table.hidden.flat().length,
    }),
  );
  const periodText = `as at ${formatDate(to)}`;
  useReportExport(() => tableExport(title, periodText, columns, rows));
  return (
    <Frame testId="t-jw-outstanding">
      <FilterNote filter={filter} label="Value" />
      <div className="t-jw-fill">
        <VTable
          columns={columns}
          rows={rows}
          leftCols={3}
          state={table}
          captionLeft={
            <b>
              {kind === 'out' ? 'Job Worker-wise' : 'Principal-wise'}
              {view.showAll ? ' (all orders)' : ''} · {count} order{count === 1 ? '' : 's'}
            </b>
          }
          captionRight={<CompanyCaption period={periodText} />}
          emptyText="No pending job work orders."
          testId="t-jw-table"
        />
      </div>
    </Frame>
  );
}

/* ======================================================= stock with ====== */

export function JwStockScreen({ params }: ScreenProps<PeriodParams & { kind?: JobKind }>) {
  const nav = useNav();
  const books = useBooks();
  const kind = kindOf(params.kind);
  const period = useReportPeriod(params);
  const { to } = period;
  const table = useTableState();
  const [filter, setFilter] = useState<ReportFilter>(NO_FILTER);

  const columns: VColumn[] = [
    { key: 'name', label: 'Particulars' },
    { key: 'qty', label: 'Quantity', width: 130, group: 'Closing Balance', rule: true },
    { key: 'rate', label: 'Rate', width: 96, group: 'Closing Balance', italic: true },
    { key: 'val', label: 'Value', width: 130, group: 'Closing Balance' },
  ];

  const { rows, total } = useMemo(() => {
    const out: VRow[] = [];
    let total = 0;
    for (const g of stockWithThirdParty(books, kind, to)) {
      const items = g.items.filter((i) =>
        passes(filter, `${g.godown} ${itemName(books, i.itemId)}`, i.value),
      );
      if (!items.length && isFilterActive(filter)) continue;
      const parties = g.partyIds.map((p) => partyName(books, p)).join(', ');
      const value = round2(items.reduce((s, i) => s + i.value, 0));
      total += value;
      const label = parties ? `${g.godown} (${parties})` : g.godown;
      out.push({
        key: `g:${g.godownId}`,
        cells: { name: <b>{label}</b>, val: <b>{fa(value)}</b> },
        raw: { name: label, val: value },
        onEnter: () => nav.push('report.godown-summary', { godownId: g.godownId }),
      });
      for (const i of items) {
        out.push({
          key: `${g.godownId}|${i.itemId}`,
          level: 1,
          cells: {
            name: itemName(books, i.itemId),
            qty: qOf(books, i.itemId, i.qty),
            rate: fr(i.rate),
            val: fa(i.value),
          },
          raw: { name: itemName(books, i.itemId), qty: i.qty, rate: i.rate, val: i.value },
          onEnter: () => nav.push('report.stock-item', { stockItemId: i.itemId }),
        });
      }
    }
    return { rows: out, total: round2(total) };
  }, [books, kind, to, filter, nav]);

  const title = kind === 'out' ? 'Stock with Job Worker' : 'Stock of Principal';
  useJwKeys(period, filter, setFilter, 'Value', {
    F5: () => nav.replace('report.jw-stock', { kind: kind === 'out' ? 'in' : 'out' }),
  });
  useButtons(
    jwButtons({
      fkeys: [{ key: 'F5', label: kind === 'out' ? 'Stock of Principal' : 'Stock with Job Worker' }],
      filter,
      hidden: table.hidden.flat().length,
    }),
  );
  const periodText = `as at ${formatDate(to)}`;
  useReportExport(() =>
    tableExport(
      title,
      periodText,
      columns,
      rows,
      { name: 'Grand Total', val: fa(total) },
      {
        name: 'Grand Total',
        val: total,
      },
    ),
  );
  return (
    <Frame testId="t-jw-stock">
      <FilterNote filter={filter} label="Value" />
      <div className="t-jw-fill">
        <VTable
          columns={columns}
          rows={rows}
          totals={{ name: <Spaced>Grand Total</Spaced>, val: fa(total) }}
          state={table}
          captionLeft={
            <span>
              <b>{title}</b>
              <i>{kind === 'out' ? ' (our stock — in closing stock)' : ' (not our stock)'}</i>
            </span>
          }
          captionRight={<CompanyCaption period={periodText} />}
          emptyText={
            kind === 'out'
              ? 'No stock with job workers. Mark the job worker\'s godown "Our stock with third party".'
              : 'No principal\'s stock with us. Mark the godown "Third party stock with us".'
          }
          testId="t-jw-table"
        />
      </div>
    </Frame>
  );
}

/* ======================================================= analysis ======== */

export function JwAnalysisScreen({ params }: ScreenProps<PeriodParams & { kind?: JobKind }>) {
  const nav = useNav();
  const books = useBooks();
  const kind = kindOf(params.kind);
  const period = useReportPeriod(params);
  const { to } = period;
  const table = useTableState();
  const [filter, setFilter] = useState<ReportFilter>(NO_FILTER);

  const columns: VColumn[] = [
    { key: 'name', label: 'Particulars' },
    { key: 'std', label: 'As per BoM', width: 120, rule: true },
    { key: 'act', label: 'Actual', width: 120 },
    { key: 'var', label: 'Variance', width: 120 },
    { key: 'pct', label: 'Var %', width: 70, italic: true },
    { key: 'val', label: 'Value', width: 120 },
  ];

  const rows = useMemo(() => {
    const out: VRow[] = [];
    for (const o of jobWorkAnalysis(books, kind, to)) {
      const order = books.voucherById.get(o.orderId);
      if (!order) continue;
      const party = partyName(books, order.data.partyLedgerId);
      if (!passes(filter, `${party} ${order.data.number}`, 0)) continue;
      const open = () => nav.push('voucher.entry', { voucherId: o.orderId });
      const fg = order.data.inventoryEntries[0]?.stockItemId;
      const head = `${party} — Order No. ${order.data.number}${fg ? ` (${qOf(books, fg, o.finishedDone)} done)` : ''}`;
      out.push({ key: o.orderId, bold: true, cells: { name: head }, raw: { name: head }, onEnter: open });
      for (const l of o.lines) {
        const v = l.variance;
        out.push({
          key: `${o.orderId}|${l.itemId}`,
          level: 1,
          cells: {
            name: itemName(books, l.itemId),
            std: qOf(books, l.itemId, l.standard),
            act: qOf(books, l.itemId, l.actual),
            var: v ? `${v > 0 ? '+' : '−'}${qOf(books, l.itemId, Math.abs(v))}` : '0',
            pct: l.variancePct ? `${formatAmount(l.variancePct)}%` : '',
            val: fa(l.consumedValue),
          },
          raw: {
            name: itemName(books, l.itemId),
            std: l.standard,
            act: l.actual,
            var: v,
            pct: l.variancePct,
            val: l.consumedValue,
          },
          onEnter: open,
        });
      }
      for (const s of o.scrap) {
        const name = `Scrap / by-product: ${itemName(books, s.itemId)}`;
        out.push({
          key: `${o.orderId}|s|${s.itemId}`,
          level: 1,
          italic: true,
          cells: { name, act: qOf(books, s.itemId, s.qty), val: fa(s.value) },
          raw: { name, act: s.qty, val: s.value },
          onEnter: open,
        });
      }
    }
    return out;
  }, [books, kind, to, filter, nav]);

  const title = kind === 'out' ? 'Job Work Analysis (Job Work Out)' : 'Job Work Analysis (Job Work In)';
  useJwKeys(period, filter, setFilter, 'Value', {
    F5: () => nav.replace('report.jw-analysis', { kind: kind === 'out' ? 'in' : 'out' }),
  });
  useButtons(
    jwButtons({
      fkeys: [{ key: 'F5', label: kind === 'out' ? 'Job Work In' : 'Job Work Out' }],
      filter,
      hidden: table.hidden.flat().length,
    }),
  );
  const periodText = `as at ${formatDate(to)}`;
  useReportExport(() => tableExport(title, periodText, columns, rows));
  return (
    <Frame testId="t-jw-analysis">
      <FilterNote filter={filter} label="Value" />
      <div className="t-jw-fill">
        <VTable
          columns={columns}
          rows={rows}
          state={table}
          captionLeft={<b>Consumption vs Bill of Materials</b>}
          captionRight={<CompanyCaption period={periodText} />}
          emptyText="No material received against job work orders yet."
          testId="t-jw-table"
        />
      </div>
    </Frame>
  );
}

/* ======================================================= ITC-04 ========== */

const FREQ_LABEL: Record<Itc04Frequency, string> = { quarterly: 'Quarterly', 'half-yearly': 'Half-yearly' };

export function Itc04Screen({ params }: ScreenProps<PeriodParams & { freq?: Itc04Frequency }>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useReportPeriod(params);
  const [freq, setFreq] = useState<Itc04Frequency>(params.freq === 'quarterly' ? 'quarterly' : 'half-yearly');
  // The return period holding the current date (F2) when it is inside the report period, else the period start.
  const anchor = app.date >= period.from && app.date <= period.to ? app.date : period.from;
  const rp = itc04Period(anchor, freq);
  const table = useTableState();
  const [filter, setFilter] = useState<ReportFilter>(NO_FILTER);
  const data = useMemo(() => itc04(books, rp.from, rp.to), [books, rp.from, rp.to]);

  const columns: VColumn[] = [
    { key: 'name', label: 'Particulars' },
    { key: 'gstin', label: 'GSTIN of Job Worker', width: 150 },
    { key: 'ch', label: 'Challan No.', width: 90 },
    { key: 'dt', label: 'Challan Date', width: 90 },
    { key: 'qty', label: 'Quantity', width: 120, rule: true },
    { key: 'val', label: 'Taxable Value', width: 120 },
  ];

  const { rows, sentTotal } = useMemo(() => {
    const out: VRow[] = [];
    const sent = data.sent.filter((r) =>
      passes(filter, `${partyName(books, r.partyId)} ${r.description}`, r.taxable),
    );
    const received = data.received.filter((r) =>
      passes(filter, `${partyName(books, r.partyId)} ${r.description}`, 0),
    );
    const sentTotal = round2(sent.reduce((s, r) => s + r.taxable, 0));
    out.push({
      key: 't4',
      bold: true,
      cells: {
        name: '4. Inputs / capital goods sent to job worker',
        ch: String(new Set(sent.map((r) => r.voucherId)).size),
        val: fa(sentTotal),
      },
      raw: {
        name: '4. Inputs / capital goods sent to job worker',
        ch: new Set(sent.map((r) => r.voucherId)).size,
        val: sentTotal,
      },
      selectable: true,
    });
    sent.forEach((r, i) => {
      const open = () => nav.push('voucher.entry', { voucherId: r.voucherId });
      const name = `${partyName(books, r.partyId)} — ${r.description}`;
      out.push({
        key: `t4|${i}`,
        level: 1,
        cells: {
          name,
          gstin: r.gstin || r.state,
          ch: r.challanNo,
          dt: formatDate(r.challanDate),
          qty: qOf(books, r.itemId, r.qty),
          val: fa(r.taxable),
        },
        raw: {
          name,
          gstin: r.gstin || r.state,
          ch: r.challanNo,
          dt: formatDate(r.challanDate),
          qty: r.qty,
          val: r.taxable,
        },
        onEnter: open,
      });
    });
    out.push({
      key: 't5a',
      bold: true,
      ruleAbove: true,
      cells: {
        name: '5A. Goods received back from job worker',
        ch: String(new Set(received.map((r) => r.voucherId)).size),
      },
      raw: {
        name: '5A. Goods received back from job worker',
        ch: new Set(received.map((r) => r.voucherId)).size,
      },
      selectable: true,
    });
    received.forEach((r, i) => {
      const open = () => nav.push('voucher.entry', { voucherId: r.voucherId });
      const loss = r.lossQty
        ? ` (losses & wastes ${formatAmount(r.lossQty, { decimals: 2 })} ${r.lossUqc})`
        : '';
      const name = `${partyName(books, r.partyId)} — ${r.description}${loss}`;
      out.push({
        key: `t5a|${i}`,
        level: 1,
        cells: {
          name,
          gstin: r.gstin || r.state,
          ch: r.challanNo,
          dt: formatDate(r.challanDate),
          qty: qOf(books, r.itemId, r.qty),
        },
        raw: { name, gstin: r.gstin || r.state, ch: r.challanNo, dt: formatDate(r.challanDate), qty: r.qty },
        onEnter: open,
      });
    });
    return { rows: out, sentTotal };
  }, [data, filter, books, nav]);

  const gstin = books.data.gstin || 'GSTIN';
  const fileBase = `ITC04_${gstin}_${rp.code}`;
  const exportJson = () => {
    const json = itc04Json(books, data, rp.code);
    downloadFile(JSON.stringify(json, null, 2), `${fileBase}.json`, 'application/json');
    app.notify(`ITC-04 JSON saved (${fileBase}.json).`, 'success');
  };
  const exportXlsx = () => {
    const bytes = xlsxWorkbook([
      {
        name: '4',
        rows: [
          [
            'GSTIN of Job Worker',
            'State (if job worker unregistered)',
            'Challan Number',
            'Challan Date',
            'Types of Goods',
            'Description of Goods',
            'UQC',
            'Quantity',
            'Taxable Value',
            'Integrated Tax Rate (%)',
            'Central Tax Rate (%)',
            'State/UT Tax Rate (%)',
            'Cess',
          ],
          ...data.sent.map((r) => [
            r.gstin,
            r.gstin ? '' : r.state,
            r.challanNo,
            formatDate(r.challanDate),
            r.goodsType,
            r.description,
            r.uqc,
            r.qty,
            r.taxable,
            r.igstRate,
            r.cgstRate,
            r.sgstRate,
            r.cessRate,
          ]),
        ],
      },
      {
        name: '5A',
        rows: [
          [
            'GSTIN of Job Worker',
            'State (if job worker unregistered)',
            'Original Challan Number',
            'Original Challan Date',
            'Challan Number issued by job worker',
            'Challan Date issued by job worker',
            'Nature of Job Work done',
            'Description of Goods',
            'UQC',
            'Quantity',
            'Losses & Wastes UQC',
            'Losses & Wastes Quantity',
          ],
          ...data.received.map((r) => [
            r.gstin,
            r.gstin ? '' : r.state,
            r.originalChallanNo,
            r.originalChallanDate ? formatDate(r.originalChallanDate) : '',
            r.challanNo,
            formatDate(r.challanDate),
            r.nature,
            r.description,
            r.uqc,
            r.qty,
            r.lossUqc,
            r.lossQty || null,
          ]),
        ],
      },
    ]);
    downloadFile(
      bytes as BlobPart,
      `${fileBase}.xlsx`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    app.notify(`ITC-04 Excel saved (${fileBase}.xlsx).`, 'success');
  };

  useJwKeys(period, filter, setFilter, 'Taxable value', {
    F5: () => setFreq(freq === 'quarterly' ? 'half-yearly' : 'quarterly'),
    'Alt+E': exportJson,
    'Alt+X': exportXlsx,
  });
  useButtons(
    jwButtons({
      fkeys: [{ key: 'F5', label: freq === 'quarterly' ? 'Half-yearly' : 'Quarterly' }],
      filter,
      hidden: table.hidden.flat().length,
      extra: [
        { key: 'Alt+E', label: 'Export JSON' },
        { key: 'Alt+X', label: 'Export Excel' },
      ],
    }),
  );
  const periodText = `${formatPeriod(rp.from, rp.to)} (${FREQ_LABEL[freq]})`;
  useReportExport(() =>
    tableExport(
      'ITC-04',
      periodText,
      columns,
      rows,
      { name: 'Total (Table 4)', val: fa(sentTotal) },
      {
        name: 'Total (Table 4)',
        val: sentTotal,
      },
    ),
  );
  return (
    <Frame testId="t-jw-itc04">
      <FilterNote filter={filter} label="Taxable value" />
      <div className="t-jw-fill">
        <VTable
          columns={columns}
          rows={rows}
          leftCols={4}
          totals={{ name: <Spaced>Total (Table 4)</Spaced>, val: fa(sentTotal) }}
          state={table}
          captionLeft={
            <span data-testid="t-itc04-period">
              <b>Return Period: </b>
              {periodText}
            </span>
          }
          captionRight={<CompanyCaption period={`GSTIN/UIN: ${books.data.gstin || '—'}`} />}
          emptyText="No goods sent to or received from job workers in this return period."
          testId="t-jw-table"
        />
      </div>
    </Frame>
  );
}
