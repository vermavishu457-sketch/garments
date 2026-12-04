'use client';

/**
 * Trial Balance and Group Summary: Particulars | (Opening Balance) | (Transactions
 * Debit / Credit) | Closing Balance Debit / Credit, Grand Total. Group lines show the
 * gross Dr and Cr balances of the ledgers below them, like Tally.
 *
 * Keys: Enter drills (group → Group Summary, ledger → Ledger Vouchers), Alt+F1
 * detailed / condensed, Shift+Enter expands one line, F4 Group, F5 Ledger-wise /
 * Group-wise, F12 column options, Ctrl+R / Ctrl+U / Alt+U hide / restore lines.
 */
import { useMemo, useRef, useState } from 'react';
import { addDays, formatPeriod } from '@/lib/tally/format';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import type { ScreenProps } from '../../core/screens';
import { groupTable, trialTable, type BalRow } from './model';
import {
  amt,
  configure,
  ContextLine,
  drcr,
  FinHead,
  financialViews,
  gridTemplate,
  groupOptions,
  pick,
  PickScreen,
  Spaced,
  useChangeView,
  useCursor,
  useKeySet,
  useReportPeriod,
  VirtualBody,
  type FinCol,
} from './shared';
import { handleMarkKey } from '../tools/marks';

/** Above this many lines (a group with thousands of ledgers) only the rows in view are rendered. */
const WINDOW_ROWS = 400;

interface Cfg extends Record<string, boolean> {
  detailed: boolean;
  ledgerWise: boolean;
  showOpening: boolean;
  showTransactions: boolean;
  includeZero: boolean;
}

interface DisplayRow {
  key: string;
  row: BalRow;
  level: number;
  /** Top-level line of the table. */
  top: boolean;
}

function cellsOf(row: BalRow, cfg: Cfg, nett: boolean): Record<string, string> {
  const out: Record<string, string> = {};
  if (cfg.showOpening) out.opening = drcr(row.opening);
  if (cfg.showTransactions) {
    out.debit = amt(row.debit);
    out.credit = amt(row.credit);
  }
  if (nett || row.kind !== 'group') {
    out.cdr = row.closing > 0 ? amt(row.closing) : '';
    out.ccr = row.closing < 0 ? amt(-row.closing) : '';
  } else {
    out.cdr = amt(row.grossDr);
    out.ccr = amt(row.grossCr);
  }
  return out;
}

function columnsOf(cfg: Cfg): FinCol[] {
  const cols: FinCol[] = [];
  if (cfg.showOpening) cols.push({ key: 'opening', label: 'Opening Balance', width: 150 });
  if (cfg.showTransactions) {
    cols.push({ key: 'debit', label: 'Debit', width: 130, group: 'Transactions' });
    cols.push({ key: 'credit', label: 'Credit', width: 130, group: 'Transactions' });
  }
  cols.push({ key: 'cdr', label: 'Debit', width: 140, group: 'Closing Balance' });
  cols.push({ key: 'ccr', label: 'Credit', width: 140, group: 'Closing Balance' });
  return cols;
}

/** Shared body of the Trial Balance and Group Summary. */
function BalanceReport({
  title,
  groupId,
  stock,
  params,
  testId,
}: {
  title: 'Trial Balance' | 'Group Summary';
  groupId: string | null;
  stock?: 'opening' | 'closing' | 'none';
  params: { from?: string; to?: string; ledgerWise?: boolean; detailed?: boolean };
  testId: string;
}) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useReportPeriod(params);
  const { from, to } = period;
  const [cfg, setCfg] = useState<Cfg>(() => ({
    detailed: params.detailed ?? false,
    ledgerWise: params.ledgerWise ?? false,
    showOpening: false,
    showTransactions: false,
    includeZero: false,
  }));
  const toggled = useKeySet();
  const hidden = useKeySet();
  const marked = useKeySet();
  const bodyRef = useRef<HTMLDivElement>(null);
  const group = groupId ? books.groups.get(groupId) : undefined;

  const table = groupId
    ? groupTable(books, groupId, from, to, {
        ledgerWise: cfg.ledgerWise,
        includeZero: cfg.includeZero,
        stock,
      })
    : trialTable(books, from, to, { ledgerWise: cfg.ledgerWise, includeZero: cfg.includeZero });

  const detailed = cfg.detailed;
  const display = useMemo(() => {
    const out: DisplayRow[] = [];
    for (const r of table.rows) {
      if (hidden.set.has(r.key)) continue;
      out.push({ key: r.key, row: r, level: 0, top: true });
      const open = detailed ? !toggled.set.has(r.key) : toggled.set.has(r.key);
      if (open) {
        for (const c of r.children) {
          const k = `${r.key}/${c.key}`;
          if (!hidden.set.has(k)) out.push({ key: k, row: c, level: 1, top: false });
        }
      }
    }
    return out;
  }, [table, detailed, toggled.set, hidden.set]);
  const keys = useMemo(() => display.map((d) => d.key), [display]);
  const byKey = useMemo(() => new Map(display.map((d) => [d.key, d])), [display]);

  const drill = (d: DisplayRow) => {
    const r = d.row;
    if (r.kind === 'group' && r.refId) {
      nav.push('report.group-summary', { groupId: r.refId, from, to, stock: groupId ? stock : 'opening' });
    } else if (r.kind === 'ledger' && r.refId)
      nav.push('report.ledger-vouchers', { ledgerId: r.refId, from, to });
    else if (r.kind === 'profit-loss') {
      if (from > books.booksFrom)
        nav.push('report.profit-loss', { from: books.booksFrom, to: addDays(from, -1) });
      else if (r.refId) nav.push('report.ledger-vouchers', { ledgerId: r.refId, from, to });
    } else if (r.kind === 'stock-opening') {
      const date = addDays(from, -1);
      nav.push('report.stock-summary', { date, from: date, to: date });
    } else if (r.kind === 'stock-closing') nav.push('report.stock-summary', { date: to, from, to });
  };

  const changeView = useChangeView([
    ...financialViews(from, to),
    ...(groupId
      ? [
          {
            label: 'Group Vouchers',
            group: 'Group',
            screen: 'report.group-vouchers',
            params: { groupId, from, to },
          },
          {
            label: 'Group Monthly Summary',
            group: 'Group',
            screen: 'report.ledger-monthly',
            params: { groupId, from, to },
          },
        ]
      : []),
  ]);

  const openConfig = () => {
    void configure(
      app,
      `Configuration: ${title}`,
      [
        { key: 'showOpening', label: 'Show Opening Balance' },
        { key: 'showTransactions', label: 'Show Transactions (Debit / Credit)' },
        { key: 'detailed', label: 'Show in Detailed format' },
        { key: 'ledgerWise', label: 'Show Ledgers (instead of Groups)' },
        { key: 'includeZero', label: 'Show zero balances' },
      ],
      cfg,
    ).then((v) => {
      if (v) setCfg(v);
    });
  };

  const windowed = display.length > WINDOW_ROWS;
  const cur = useCursor({
    keys,
    bodyRef: windowed ? undefined : bodyRef,
    onEnter: (k) => {
      const d = byKey.get(k);
      if (d) drill(d);
    },
    onKey: (combo, key) => {
      // Space / Shift+Space / Ctrl+Space select lines; Ctrl+R hides the selection (tools).
      if (handleMarkKey(combo, key, keys, marked, cur.setCursor, (k) => hidden.add(k))) return true;
      switch (combo) {
        case 'F2':
        case 'Alt+F2':
          period.change();
          return true;
        case 'Ctrl+B':
          // Basis of Values (tools): which balances the columns show.
          void configure(
            app,
            'Basis of Values',
            [
              { key: 'showOpening', label: 'Show Opening Balance' },
              { key: 'showTransactions', label: 'Show Transactions (Debit / Credit)' },
              { key: 'includeZero', label: 'Show zero balances' },
            ],
            cfg,
          ).then((v) => {
            if (v) setCfg(v);
          });
          return true;
        case 'F4':
          void pick(app, 'List of Groups', groupOptions(books), groupId).then((id) => {
            if (!id) return;
            // From the Trial Balance open the group on top (Esc comes back); in a Group Summary switch group.
            if (groupId) nav.replace('report.group-summary', { groupId: id, from, to, stock });
            else nav.push('report.group-summary', { groupId: id, from, to, stock: 'opening' });
          });
          return true;
        case 'F5':
          setCfg((c) => ({ ...c, ledgerWise: !c.ledgerWise }));
          return true;
        case 'Alt+F1':
        case 'Alt+F5':
          setCfg((c) => ({ ...c, detailed: !c.detailed }));
          toggled.clear();
          return true;
        case 'Shift+Enter':
          if (key && byKey.get(key)?.top) toggled.toggle(key);
          return true;
        case 'Ctrl+H':
          changeView();
          return true;
        case 'F12':
          openConfig();
          return true;
        case 'Ctrl+R':
          if (key) {
            const i = keys.indexOf(key);
            cur.setCursor(keys[i + 1] ?? keys[i - 1] ?? null);
            hidden.add(key);
          }
          return true;
        case 'Ctrl+U':
          hidden.popLast();
          return true;
        case 'Alt+U':
          hidden.clear();
          return true;
      }
      return false;
    },
  });

  useButtons([
    { key: 'F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
    { key: 'F4', label: 'Group' },
    { key: '-', label: '' },
    { key: 'F5', label: cfg.ledgerWise ? 'Group-wise' : 'Ledger-wise' },
    { key: 'Alt+F1', label: cfg.detailed ? 'Condensed' : 'Detailed' },
    { key: '-', label: '' },
    { key: 'Ctrl+B', label: 'Basis of Values' },
    { key: 'Ctrl+H', label: 'Change View' },
    { key: '-', label: '' },
    { key: 'Ctrl+R', label: 'Remove Line' },
    { key: 'Ctrl+U', label: 'Restore Line', disabled: hidden.set.size === 0 },
    { key: 'Alt+U', label: 'Restore All', disabled: hidden.set.size === 0 },
    { key: '-', label: '' },
    { key: 'F12', label: 'Configure' },
    { key: 'Space', label: 'Select', bar: 'bottom' },
  ]);

  const cols = columnsOf(cfg);
  const template = gridTemplate(cols);
  const periodText = formatPeriod(from, to);
  const company = app.company?.data.name ?? '';
  // Grand Total: the closing columns are the gross Dr / Cr of all lines (they agree).
  const totals: Record<string, string> = {
    opening: drcr(table.total.opening),
    debit: amt(table.total.debit),
    credit: amt(table.total.credit),
    cdr: amt(table.total.grossDr),
    ccr: amt(table.total.grossCr),
  };

  useReportExport(() => {
    const columns = [
      'Particulars',
      ...cols.map((c) => (c.group ? `${c.group} ${String(c.label)}` : String(c.label))),
    ];
    const rows: (string | number | null)[][] = display.map((d) => [
      `${d.level ? '   ' : ''}${d.row.name}`,
      ...cols.map((c) => numberOf(c.key, d.row)),
    ]);
    rows.push([
      'Grand Total',
      ...cols.map((c) => numberOf(c.key, { ...table.total, kind: 'group' } as BalRow, true)),
    ]);
    return {
      title: group ? `Group Summary: ${group.data.name}` : title,
      subtitle: periodText,
      columns,
      rows,
    };
  });

  const renderRow = (d: DisplayRow) => {
    const r = d.row;
    const nett = Boolean(r.refId && books.groups.get(r.refId)?.data.nettBalances);
    const cells = cellsOf(r, cfg, nett);
    const isGroupTop = d.top && r.kind === 'group';
    const bold = d.level === 0 && (r.kind === 'group' || r.kind === 'profit-loss');
    const italic =
      r.kind === 'opening-diff' ||
      r.kind === 'stock-opening' ||
      r.kind === 'stock-closing' ||
      (r.kind === 'ledger' && d.level > 0);
    // Detailed view: group totals get a 1px rule under them, and a little air above each group (TallyPrime).
    const groupHead = isGroupTop && cfg.detailed && !groupId;
    return (
      <div
        key={d.key}
        data-row={d.key}
        role="row"
        className={`t-fin-row is-link ${d.key === cur.cursor ? 'is-active' : ''} ${marked.set.has(d.key) ? 'is-marked' : ''} ${bold ? 't-fin-b' : ''} ${italic ? 't-fin-i' : ''} ${groupHead ? 't-fin-ghead' : ''}`}
        style={{ gridTemplateColumns: template }}
        onClick={() => cur.setCursor(d.key)}
        onDoubleClick={() => drill(d)}
      >
        <div style={{ paddingLeft: `calc(var(--t-cell-pad, 6px) + ${d.level} * var(--t-indent, 18px))` }}>
          {r.name}
        </div>
        {cols.map((c) => (
          <div
            key={c.key}
            className={`t-fin-num ${groupHead ? `t-fin-b ${cells[c.key] ? 't-fin-grule' : ''}` : ''}`}
          >
            {cells[c.key]}
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="t-fin" data-testid={testId}>
      {group ? <ContextLine label="Group" name={group.data.name} right={periodText} /> : null}
      <FinHead company={company} period={periodText} cols={cols} template={template} />
      {windowed ? (
        <VirtualBody count={display.length} cursorIndex={cur.index} render={(i) => renderRow(display[i]!)} />
      ) : (
        <div className="t-fin-body" ref={bodyRef} role="grid">
          <div className="t-fin-gap" />
          {display.length === 0 ? <div className="t-fin-empty">No balances in this period.</div> : null}
          {display.map(renderRow)}
        </div>
      )}
      <div className="t-fin-foot" style={{ gridTemplateColumns: template }} data-testid={`${testId}-total`}>
        <div className="t-fin-foot-label">
          <Spaced>Grand Total</Spaced>
        </div>
        {cols.map((c) => (
          <div key={c.key} className="t-fin-num" data-testid={`${testId}-total-${c.key}`}>
            {totals[c.key]}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Numeric export value of a column (signed opening; positive Dr / Cr amounts). */
function numberOf(col: string, r: BalRow, total = false): number | null {
  const v = (n: number) => (n ? n : null);
  switch (col) {
    case 'opening':
      return v(r.opening);
    case 'debit':
      return v(r.debit);
    case 'credit':
      return v(r.credit);
    case 'cdr':
      return v(r.kind === 'group' || total ? r.grossDr : r.closing > 0 ? r.closing : 0);
    case 'ccr':
      return v(r.kind === 'group' || total ? r.grossCr : r.closing < 0 ? -r.closing : 0);
  }
  return null;
}

export function TrialBalanceScreen({
  params,
}: ScreenProps<{ from?: string; to?: string; ledgerWise?: boolean; detailed?: boolean }>) {
  return <BalanceReport title="Trial Balance" groupId={null} params={params} testId="t-trial-balance" />;
}

export function GroupSummaryScreen({
  params,
}: ScreenProps<{
  groupId?: string;
  from?: string;
  to?: string;
  stock?: 'opening' | 'closing' | 'none';
  ledgerWise?: boolean;
}>) {
  const books = useBooks();
  const nav = useNav();
  const options = useMemo(() => groupOptions(books), [books]);
  if (!params.groupId || !books.groups.get(params.groupId)) {
    return (
      <PickScreen
        label="Name of Group"
        title="List of Groups"
        options={options}
        onPick={(id) => nav.replace('report.group-summary', { ...params, groupId: id })}
      />
    );
  }
  return (
    <BalanceReport
      key={params.groupId}
      title="Group Summary"
      groupId={params.groupId}
      stock={params.stock ?? 'closing'}
      params={params}
      testId="t-group-summary"
    />
  );
}
