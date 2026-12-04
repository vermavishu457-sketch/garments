'use client';

/**
 * List of Accounts (groups with their ledgers, indented, with opening balances)
 * and Statistics (number of vouchers of each type in the period, and number of
 * masters of each kind).
 */
import { useMemo, useState } from 'react';
import { formatDrCr } from '@/lib/tally/format';
import type { ISODate, MasterKind } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import { useKeys } from '../../core/keys';
import type { Column } from '../../ui/Report';
import { SCREENS } from '../registry';
import {
  handleLineKeys,
  periodText,
  ReportHead,
  summaryButtons,
  useLineState,
  usePeriodKeys,
  useReportQuit,
} from './common';
import { listOfAccounts, voucherStatistics } from './logic';
import { exportRows, VirtualTable, type VRow } from './VirtualTable';

/** Open a master in display (if available) or alteration. */
function masterScreen(kind: string): string | null {
  if (SCREENS[`${kind}.display`]) return `${kind}.display`;
  if (SCREENS[`${kind}.alter`]) return `${kind}.alter`;
  return null;
}

/* --------------------------------------------------------- list of accounts */

export function ListOfAccounts() {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const [ledgersShown, setLedgersShown] = useState(true);
  const lines = useLineState();
  useReportQuit(() => {
    if (lines.marked.size) {
      lines.clearMarks();
      return true;
    }
    return false;
  });

  const all = useMemo(() => listOfAccounts(books), [books]);
  const columns: Column[] = [
    { key: 'name', label: <span className="t-rb-letter">Particulars</span> },
    { key: 'under', label: 'Under', width: 230 },
    { key: 'op', label: 'Opening Balance', width: 170, align: 'right' },
  ];
  const rows = useMemo<VRow[]>(
    () =>
      all
        .filter((a) => (ledgersShown || a.kind === 'group') && !lines.hidden.has(a.key))
        .map((a) => ({
          key: a.key,
          level: a.level,
          bold: a.kind === 'group' && a.level === 0,
          italic: a.kind === 'ledger',
          onEnter: () => {
            const s = masterScreen(a.kind);
            if (s) nav.push(s, { id: a.id });
            else app.notify('Master display is not available.', 'error');
          },
          cells: { name: a.name, under: a.under, op: a.kind === 'ledger' ? formatDrCr(a.opening) : '' },
          text: { name: a.name, under: a.under, op: a.kind === 'ledger' ? a.opening : null },
        })),
    [all, ledgersShown, lines.hidden, nav, app],
  );

  useReportExport(() => ({
    title: 'List of Accounts',
    subtitle: app.company?.data.name,
    columns: ['Particulars', 'Under', 'Opening Balance'],
    rows: exportRows(columns, rows),
  }));

  useKeys((k) => {
    if (k.inInput) return false;
    if (k.combo === 'Alt+F1' || k.combo === 'Alt+F5') {
      setLedgersShown((v) => !v);
      return true;
    }
    if (k.combo === 'Alt+C') {
      if (SCREENS['ledger.create']) nav.push('ledger.create');
      return true;
    }
    return false;
  });

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Alt+F1', label: ledgersShown ? 'Groups Only' : 'Show Ledgers' },
    { key: 'Alt+C', label: 'New Ledger' },
    ...summaryButtons({ hasRow: rows.length > 0, hidden: lines.hiddenCount }),
  ]);

  return (
    <div className="t-rb-screen" data-testid="t-list-of-accounts">
      <VirtualTable
        columns={columns}
        rows={rows}
        marked={lines.marked}
        onToggleMark={lines.toggleMark}
        onKey={(combo, row) => handleLineKeys(combo, row?.key ?? null, lines, () => rows.map((r) => r.key))}
        headerTop={<ReportHead title="List of Accounts" right={app.company?.data.name} />}
      />
    </div>
  );
}

/* --------------------------------------------------------------- statistics */

const MASTER_KINDS: {
  kind: MasterKind;
  label: string;
  feature?: 'inventory' | 'costCentres' | 'budgets' | 'multiCurrency';
}[] = [
  { kind: 'group', label: 'Groups' },
  { kind: 'ledger', label: 'Ledgers' },
  { kind: 'voucherType', label: 'Voucher Types' },
  { kind: 'currency', label: 'Currencies', feature: 'multiCurrency' },
  { kind: 'costCategory', label: 'Cost Categories', feature: 'costCentres' },
  { kind: 'costCentre', label: 'Cost Centres', feature: 'costCentres' },
  { kind: 'budget', label: 'Budgets', feature: 'budgets' },
  { kind: 'stockGroup', label: 'Stock Groups', feature: 'inventory' },
  { kind: 'stockCategory', label: 'Stock Categories', feature: 'inventory' },
  { kind: 'unit', label: 'Units', feature: 'inventory' },
  { kind: 'godown', label: 'Godowns', feature: 'inventory' },
  { kind: 'stockItem', label: 'Stock Items', feature: 'inventory' },
];

export function Statistics({ params }: { params: { from?: ISODate; to?: ISODate } }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const [period, setPeriod] = useState<{ from: ISODate; to: ISODate }>(() => ({
    from: params.from ?? app.period.from,
    to: params.to ?? app.period.to,
  }));
  usePeriodKeys(period, setPeriod, 'period');
  useReportQuit();

  const stats = useMemo(
    () => voucherStatistics(books, period.from, period.to),
    [books, period.from, period.to],
  );
  const features = books.data.features;
  const masters = MASTER_KINDS.filter((m) => !m.feature || features[m.feature]).map((m) => ({
    ...m,
    count: app.store.list(books.companyId, m.kind).length,
  }));

  const columns: Column[] = [
    { key: 'name', label: <span className="t-rb-letter">Particulars</span> },
    { key: 'count', label: 'Count', width: 120, align: 'right' },
    { key: 'cancelled', label: 'Cancelled', width: 110, align: 'right' },
  ];

  const total = stats.reduce((s, x) => s + x.count, 0);
  const rows: VRow[] = [
    {
      key: 'h-v',
      cells: { name: <span className="t-rb-stats-head">Types of Vouchers</span> },
      text: { name: 'Types of Vouchers' },
    },
    ...stats.map<VRow>((s) => ({
      key: `v:${s.voucherTypeId}`,
      level: 1,
      onEnter: () =>
        nav.push('report.register', { voucherTypeId: s.voucherTypeId, from: period.from, to: period.to }),
      cells: {
        name: s.name,
        count: s.count ? String(s.count) : '',
        cancelled: s.cancelled ? String(s.cancelled) : '',
      },
      text: { name: s.name, count: s.count, cancelled: s.cancelled || null },
    })),
    {
      key: 'v-total',
      bold: true,
      ruleAbove: true,
      cells: { name: 'Total Vouchers', count: String(total) },
      text: { name: 'Total Vouchers', count: total },
    },
    { key: 'gap', cells: {} },
    {
      key: 'h-m',
      cells: { name: <span className="t-rb-stats-head">Types of Accounts</span> },
      text: { name: 'Types of Accounts' },
    },
    ...masters.map<VRow>((m) => ({
      key: `m:${m.kind}`,
      level: 1,
      onEnter: () => {
        if (m.kind === 'ledger' || m.kind === 'group') nav.push('report.list-of-accounts');
        else if (SCREENS[`${m.kind}.list`]) nav.push(`${m.kind}.list`);
        else if (SCREENS['master.pick']) nav.push('master.pick', { kind: m.kind, target: 'display' });
      },
      cells: { name: m.label, count: String(m.count) },
      text: { name: m.label, count: m.count },
    })),
  ];

  useReportExport(() => ({
    title: 'Statistics',
    subtitle: periodText(period.from, period.to),
    columns: ['Particulars', 'Count', 'Cancelled'],
    rows: exportRows(columns, rows),
  }));

  useButtons([
    { key: 'F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
    { key: 'Ctrl+Q', label: 'Quit', bar: 'bottom' },
    { key: 'Enter', label: 'Display', bar: 'bottom' },
  ]);

  return (
    <div className="t-rb-screen" data-testid="t-statistics">
      <VirtualTable
        columns={columns}
        rows={rows}
        headerTop={<ReportHead title="Statistics" right={periodText(period.from, period.to)} />}
      />
    </div>
  );
}
