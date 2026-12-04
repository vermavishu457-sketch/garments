'use client';

/**
 * Exception reports: the Ctrl+J "Exception Reports" popup (SPEC §3.24) and the
 * Negative Ledgers / Negative Stock reports it leads to. Other report screens may
 * call `openExceptionReports(app, nav, 'stock')` for their own Ctrl+J.
 */
import { useMemo, useState } from 'react';
import { formatAmount, formatDrCr, formatQty } from '@/lib/tally/format';
import type { ISODate } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally, type Nav, type TallyApp } from '../../core/app';
import { useReportExport } from '../../core/export';
import { useKeys } from '../../core/keys';
import type { Column } from '../../ui/Report';
import { SCREENS } from '../registry';
import {
  asOnText,
  handleLineKeys,
  pickFromList,
  ReportHead,
  summaryButtons,
  useLineState,
  usePeriodKeys,
  useReportQuit,
  type PickOption,
} from './common';
import { negativeLedgers, negativeStock } from './logic';
import { exportRows, VirtualTable, type VRow } from './VirtualTable';

/** Screen ids other areas may own, with the local fallback used when they don't exist. */
const FALLBACK: Record<string, string> = {
  'report.negative-stock': 'report.negative-stock-items',
};

/** The registered screen id to open for `id` (or its local fallback), or null when none exists. */
export function resolveScreen(id: string): string | null {
  if (SCREENS[id]) return id;
  const f = FALLBACK[id];
  return f && SCREENS[f] ? f : null;
}

interface ExceptionItem {
  id: string;
  label: string;
  screen: string;
  params?: Record<string, unknown>;
}

const EXCEPTIONS: ExceptionItem[] = [
  {
    id: 'optional',
    label: 'Optional Vouchers',
    screen: 'report.exception-vouchers',
    params: { filter: 'optional' },
  },
  {
    id: 'cancelled',
    label: 'Cancelled Vouchers',
    screen: 'report.exception-vouchers',
    params: { filter: 'cancelled' },
  },
  {
    id: 'post-dated',
    label: 'Post-Dated Vouchers',
    screen: 'report.exception-vouchers',
    params: { filter: 'post-dated' },
  },
  {
    id: 'memorandum',
    label: 'Memorandum Vouchers',
    screen: 'report.register',
    params: { base: 'Memorandum' },
  },
  {
    id: 'reversing',
    label: 'Reversing Journals',
    screen: 'report.register',
    params: { base: 'Reversing Journal' },
  },
  {
    id: 'unbalanced',
    label: 'Voucher Verification',
    screen: 'report.exception-vouchers',
    params: { filter: 'unbalanced' },
  },
  { id: 'neg-ledgers', label: 'Negative Ledgers', screen: 'report.negative-ledgers' },
  {
    id: 'overdue-rec',
    label: 'Overdue Receivables',
    screen: 'report.outstanding',
    params: { kind: 'receivables', overdueOnly: true },
  },
  {
    id: 'overdue-pay',
    label: 'Overdue Payables',
    screen: 'report.outstanding',
    params: { kind: 'payables', overdueOnly: true },
  },
  { id: 'neg-stock', label: 'Negative Stock Items', screen: 'report.negative-stock' },
  {
    id: 'so-out',
    label: 'Sales Order Outstanding',
    screen: 'report.order-outstanding',
    params: { kind: 'sales' },
  },
  {
    id: 'po-out',
    label: 'Purchase Order Outstanding',
    screen: 'report.order-outstanding',
    params: { kind: 'purchase' },
  },
  { id: 'reorder', label: 'Below Reorder Level', screen: 'report.reorder-status' },
];

export type ExceptionContext = 'daybook' | 'accounts' | 'stock' | 'all';

const CONTEXT_ITEMS: Record<ExceptionContext, string[]> = {
  daybook: ['optional', 'cancelled', 'post-dated', 'memorandum', 'unbalanced'],
  accounts: ['neg-ledgers', 'overdue-rec', 'overdue-pay', 'optional', 'post-dated'],
  stock: ['neg-stock', 'so-out', 'po-out', 'reorder'],
  all: EXCEPTIONS.map((e) => e.id),
};

function available(ids: string[]): PickOption[] {
  const out: PickOption[] = [];
  for (const id of ids) {
    const e = EXCEPTIONS.find((x) => x.id === id);
    if (e && resolveScreen(e.screen)) out.push({ id: e.id, label: e.label });
  }
  return out;
}

/** Ctrl+J: "Exception Reports" popup; opens the chosen report. */
export async function openExceptionReports(
  app: TallyApp,
  nav: Nav,
  context: ExceptionContext = 'all',
): Promise<void> {
  const options = available(CONTEXT_ITEMS[context]);
  const all = available(CONTEXT_ITEMS.all);
  const id = await pickFromList(app, {
    heading: 'Exception Reports',
    company: app.company?.data.name,
    listTitle: 'List of Exception Reports',
    options: options.length ? options : all,
    moreOptions: context === 'all' ? undefined : all,
    testId: 't-exception-reports',
  });
  const e = EXCEPTIONS.find((x) => x.id === id);
  if (!e) return;
  const screen = resolveScreen(e.screen);
  if (screen) nav.push(screen, e.params ?? {});
}

/* --------------------------------------------------------- negative ledgers */

export function NegativeLedgers() {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const [period, setPeriod] = useState<{ from: ISODate; to: ISODate }>(() => ({
    from: app.period.from,
    to: app.date,
  }));
  const lines = useLineState();
  usePeriodKeys(period, setPeriod, 'date');
  useReportQuit(() => {
    if (lines.marked.size) {
      lines.clearMarks();
      return true;
    }
    return false;
  });
  useKeys((k) => {
    if (k.combo === 'Ctrl+J') {
      void openExceptionReports(app, nav, 'accounts');
      return true;
    }
    return false;
  });
  const list = useMemo(() => negativeLedgers(books, period.to), [books, period.to]);
  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Ctrl+J', label: 'Exception Reports' },
    ...summaryButtons({ hasRow: list.length > 0, hidden: lines.hiddenCount }),
  ]);

  const columns: Column[] = [
    { key: 'name', label: <span className="t-rb-letter">Particulars</span> },
    { key: 'group', label: 'Under', width: 220 },
    { key: 'bal', label: 'Closing Balance', width: 170, align: 'right' },
  ];
  const rows = useMemo<VRow[]>(
    () =>
      list
        .filter((l) => !lines.hidden.has(l.ledgerId))
        .map((l) => ({
          key: l.ledgerId,
          cells: {
            name: <span className="t-rb-part">{l.name}</span>,
            group: l.groupName,
            bal: formatDrCr(l.balance),
          },
          text: { name: l.name, group: l.groupName, bal: l.balance },
          onEnter: () => {
            const s = resolveScreen('report.ledger-vouchers');
            if (s) nav.push(s, { ledgerId: l.ledgerId });
          },
        })),
    [list, lines.hidden, nav],
  );
  useReportExport(() => ({
    title: 'Negative Ledgers',
    subtitle: asOnText(period.to),
    columns: ['Particulars', 'Under', 'Closing Balance'],
    rows: exportRows(columns, rows),
  }));

  return (
    <div className="t-rb-screen" data-testid="t-negative-ledgers">
      <VirtualTable
        columns={columns}
        rows={rows}
        marked={lines.marked}
        onToggleMark={lines.toggleMark}
        onKey={(combo, row) => handleLineKeys(combo, row?.key ?? null, lines, () => rows.map((r) => r.key))}
        headerTop={<ReportHead title="Negative Ledgers" right={asOnText(period.to)} />}
        emptyText="No ledger has a negative balance."
      />
    </div>
  );
}

/* ----------------------------------------------------------- negative stock */

export function NegativeStockItems() {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const [period, setPeriod] = useState<{ from: ISODate; to: ISODate }>(() => ({
    from: app.period.from,
    to: app.date,
  }));
  const lines = useLineState();
  usePeriodKeys(period, setPeriod, 'date');
  useReportQuit();
  useKeys((k) => {
    if (k.combo === 'Ctrl+J') {
      void openExceptionReports(app, nav, 'stock');
      return true;
    }
    return false;
  });
  const list = useMemo(() => negativeStock(books, period.to), [books, period.to]);
  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Ctrl+J', label: 'Exception Reports' },
    ...summaryButtons({ hasRow: list.length > 0, hidden: lines.hiddenCount }),
  ]);
  const columns: Column[] = [
    { key: 'name', label: <span className="t-rb-letter">Particulars</span> },
    { key: 'qty', label: 'Quantity', width: 140, align: 'right' },
    { key: 'rate', label: 'Rate', width: 120, align: 'right' },
    { key: 'value', label: 'Value', width: 150, align: 'right' },
  ];
  const rows = useMemo<VRow[]>(
    () =>
      list
        .filter((l) => !lines.hidden.has(l.stockItemId))
        .map((l) => ({
          key: l.stockItemId,
          cells: {
            name: <span className="t-rb-part">{l.name}</span>,
            qty: formatQty(l.qty, l.unit, l.decimals),
            rate: formatAmount(l.rate),
            value: formatAmount(l.value),
          },
          text: { name: l.name, qty: l.qty, rate: l.rate, value: l.value },
          onEnter: () => {
            const s = resolveScreen('report.stock-item');
            if (s) nav.push(s, { stockItemId: l.stockItemId });
          },
        })),
    [list, lines.hidden, nav],
  );
  useReportExport(() => ({
    title: 'Negative Stock',
    subtitle: asOnText(period.to),
    columns: ['Particulars', 'Quantity', 'Rate', 'Value'],
    rows: exportRows(columns, rows),
  }));
  return (
    <div className="t-rb-screen" data-testid="t-negative-stock">
      <VirtualTable
        columns={columns}
        rows={rows}
        marked={lines.marked}
        onToggleMark={lines.toggleMark}
        onKey={(combo, row) => handleLineKeys(combo, row?.key ?? null, lines, () => rows.map((r) => r.key))}
        headerTop={<ReportHead title="Negative Stock" right={asOnText(period.to)} />}
        emptyText="No stock item has a negative quantity."
      />
    </div>
  );
}
