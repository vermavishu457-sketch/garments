'use client';

/**
 * Dashboard (TallyPrime 4.0+): tiles for Sales / Purchase trend (line charts), Cash
 * In/Out Flow, Trading Details, Assets / Liabilities, Cash / Bank balances,
 * Receivables / Payables, Accounting Ratios and the top debtors. Arrow keys (and
 * Ctrl+Up / Ctrl+Down) move the orange focus between tiles; Enter opens the report
 * behind a tile; F2 / Alt+F2 change the period.
 */
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { formatAmount, formatPeriod } from '@/lib/tally/format';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import { ScreenActiveContext, useKeys } from '../../core/keys';
import type { ScreenProps } from '../../core/screens';
import {
  cachedProfitAndLoss,
  flowModel,
  groupClosing,
  groupTrend,
  ratioModel,
  topLedgers,
  type TrendPoint,
} from './model';
import { drcr, useReportPeriod } from './shared';

interface Tile {
  key: string;
  title: string;
  open: () => void;
  body: ReactNode;
  /** Rows for export. */
  rows: [string, string][];
}

/** TallyPrime's trend tile: a steel-blue line with a dot per month (month labels below). */
function Trend({ points, label }: { points: TrendPoint[]; label: string }) {
  const max = Math.max(1, ...points.map((p) => Math.abs(p.value)));
  const n = points.length;
  // x at the centre of each month slot (matches the labels row), y from the top (0..100).
  const xy = points.map((p, i) => ({
    p,
    x: ((i + 0.5) / Math.max(1, n)) * 100,
    y: 100 - (Math.abs(p.value) / max) * 100,
  }));
  return (
    <>
      <div className="t-dash-chart is-line" role="img" aria-label={label}>
        <svg className="t-dash-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polyline points={xy.map((d) => `${d.x},${d.y}`).join(' ')} />
        </svg>
        {xy.map(({ p, x, y }) => (
          <span
            key={p.key}
            className={`t-dash-dot ${p.value < 0 ? 'is-neg' : ''}`}
            style={{ left: `${x}%`, top: `${y}%` }}
            title={`${p.label}: ${formatAmount(Math.abs(p.value))}`}
          />
        ))}
      </div>
      <div className="t-dash-labels">
        {points.map((p) => (
          <span key={p.key}>{p.label.slice(0, 3)}</span>
        ))}
      </div>
      <div className="t-dash-legend">■ Nett Transactions</div>
    </>
  );
}

function Table({ head, rows }: { head: [string, string]; rows: [string, string][] }) {
  return (
    <div className="t-dash-table">
      <div className="t-dash-th">{head[0]}</div>
      <div className="t-dash-th t-dash-num">{head[1]}</div>
      {rows.map(([a, b], i) => (
        <div key={i} style={{ display: 'contents' }}>
          <div>{a}</div>
          <div className="t-dash-num">{b}</div>
        </div>
      ))}
    </div>
  );
}

export function DashboardScreen({ params }: ScreenProps<{ from?: string; to?: string }>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useReportPeriod(params);
  const { from, to } = period;
  const caption = formatPeriod(from, to);
  const [focus, setFocus] = useState(0);
  const active = useContext(ScreenActiveContext);
  const gridRef = useRef<HTMLDivElement>(null);

  const gid = (name: string) => books.groupByName(name)?.id;
  const summary = (name: string) => () => {
    const id = gid(name);
    if (id) nav.push('report.group-summary', { groupId: id, from, to });
  };
  const monthly = (name: string) => () => {
    const id = gid(name);
    if (id) nav.push('report.ledger-monthly', { groupId: id, from, to });
  };

  const pl = cachedProfitAndLoss(books, from, to);
  const cash = flowModel(books, 'cash', from, to);
  const ratios = ratioModel(books, from, to, app.date);
  const sales = groupTrend(books, 'Sales Accounts', from, to);
  const purchase = groupTrend(books, 'Purchase Accounts', from, to);
  const g = (name: string) => groupClosing(books, name, from, to);
  const debtors = topLedgers(books, 'Sundry Debtors', from, to, 5);
  const banks = topLedgers(books, 'Bank Accounts', from, to, 5);

  const trading: [string, string][] = [
    ['Gross Profit', drcr(-pl.grossProfit) || '0.00'],
    ['Nett Profit', drcr(-pl.netProfit) || '0.00'],
    ['Sales Accounts', drcr(g('Sales Accounts'))],
    ['Purchase Accounts', drcr(g('Purchase Accounts'))],
  ];
  const cashBank: [string, string][] = [
    ['Cash-in-Hand', drcr(g('Cash-in-Hand'))],
    ['Bank Accounts', drcr(g('Bank Accounts'))],
    ...(gid('Bank OD A/c') && g('Bank OD A/c')
      ? ([['Bank OD A/c', drcr(g('Bank OD A/c'))]] as [string, string][])
      : []),
  ];
  const recPay: [string, string][] = [
    ['Receivables', drcr(g('Sundry Debtors'))],
    ['Payables', drcr(g('Sundry Creditors'))],
  ];
  const assets: [string, string][] = [
    ['Current Assets', drcr(ratios.currentAssets)],
    ['Current Liabilities', drcr(-ratios.currentLiabilities)],
  ];
  const flow: [string, string][] = [
    ['Nett Flow', drcr(cash.net)],
    ['Inflow', drcr(cash.inflow)],
    ['Outflow', drcr(-cash.outflow)],
  ];
  const ratioRows: [string, string][] = [
    ['Inventory Turnover', ratios.inventoryTurnover === null ? '' : formatAmount(ratios.inventoryTurnover)],
    ['Debt/Equity Ratio', ratios.debtEquity === null ? '' : `${formatAmount(ratios.debtEquity)} : 1`],
    ['Receivable Turnover in Days', ratios.recvDays === null ? '' : `${formatAmount(ratios.recvDays)} days`],
    ['Return on Investment %', ratios.roiPct === null ? '' : `${formatAmount(ratios.roiPct)} %`],
  ];
  const top: [string, string][] = debtors.map((d) => [d.name, drcr(d.closing)]);
  const bankRows: [string, string][] = banks.map((d) => [d.name, drcr(d.closing)]);

  const tiles: Tile[] = [
    {
      key: 'sales',
      title: 'Sales Trend',
      open: monthly('Sales Accounts'),
      body: <Trend points={sales} label="Sales trend" />,
      rows: sales.map((p) => [p.label, formatAmount(p.value)]),
    },
    {
      key: 'purchase',
      title: 'Purchase Trend',
      open: monthly('Purchase Accounts'),
      body: <Trend points={purchase} label="Purchase trend" />,
      rows: purchase.map((p) => [p.label, formatAmount(p.value)]),
    },
    {
      key: 'flow',
      title: 'Cash In/Out Flow',
      open: () => nav.push('report.cash-flow', { from, to }),
      body: <Table head={['Particulars', 'Amount']} rows={flow} />,
      rows: flow,
    },
    {
      key: 'trading',
      title: 'Trading Details',
      open: () => nav.push('report.profit-loss', { from, to }),
      body: <Table head={['Particulars', 'Amount']} rows={trading} />,
      rows: trading,
    },
    {
      key: 'assets',
      title: 'Assets/Liabilities',
      open: () => nav.push('report.balance-sheet', { from, to }),
      body: <Table head={['Particulars', 'Closing Balance']} rows={assets} />,
      rows: assets,
    },
    {
      key: 'recpay',
      title: 'Receivables/Payables',
      open: summary('Sundry Debtors'),
      body: <Table head={['Particulars', 'Pending Amount']} rows={recPay} />,
      rows: recPay,
    },
    {
      key: 'cashbank',
      title: 'Cash/Bank Accounts',
      open: summary('Bank Accounts'),
      body: <Table head={['Particulars', 'Closing Balance']} rows={cashBank} />,
      rows: cashBank,
    },
    {
      key: 'ratios',
      title: 'Accounting Ratios',
      open: () => nav.push('report.ratio', { from, to }),
      body: <Table head={['Particulars', '']} rows={ratioRows} />,
      rows: ratioRows,
    },
    {
      key: 'top',
      title: 'Top Debtors',
      open: summary('Sundry Debtors'),
      body: top.length ? (
        <Table head={['Particulars', 'Closing Balance']} rows={top} />
      ) : (
        <div className="t-fin-muted">No debtor balances.</div>
      ),
      rows: top,
    },
    {
      key: 'banks',
      title: 'Bank Accounts (Ledger-wise)',
      open: summary('Bank Accounts'),
      body: bankRows.length ? (
        <Table head={['Particulars', 'Closing Balance']} rows={bankRows} />
      ) : (
        <div className="t-fin-muted">No bank balances.</div>
      ),
      rows: bankRows,
    },
  ];
  const current = Math.min(focus, tiles.length - 1);

  useEffect(() => {
    if (!active) return;
    gridRef.current
      ?.querySelector<HTMLElement>(`[data-tile="${current}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [current, active]);

  /** Tiles per grid row (read from the layout when a key is pressed). */
  const perRow = () => {
    const els = gridRef.current
      ? Array.from(gridRef.current.querySelectorAll<HTMLElement>('[data-tile]'))
      : [];
    const firstTop = els[0]?.offsetTop ?? 0;
    return Math.max(1, els.filter((el) => el.offsetTop === firstTop).length);
  };

  useKeys((k) => {
    if (k.inInput) return false;
    switch (k.combo) {
      case 'Right':
      case 'Ctrl+Down':
      case 'Tab':
        setFocus((f) => Math.min(tiles.length - 1, f + 1));
        return true;
      case 'Left':
      case 'Ctrl+Up':
      case 'Shift+Tab':
        setFocus((f) => Math.max(0, f - 1));
        return true;
      case 'Down': {
        const n = perRow();
        setFocus((f) => Math.min(tiles.length - 1, f + n));
        return true;
      }
      case 'Up': {
        const n = perRow();
        setFocus((f) => Math.max(0, f - n));
        return true;
      }
      case 'Home':
        setFocus(0);
        return true;
      case 'End':
        setFocus(tiles.length - 1);
        return true;
      case 'Enter':
        tiles[current]?.open();
        return true;
      case 'F2':
      case 'Alt+F2':
        period.change();
        return true;
    }
    return false;
  });

  useButtons([
    { key: 'F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
  ]);

  useReportExport(() => ({
    title: 'Dashboard',
    subtitle: caption,
    columns: ['Tile', 'Particulars', 'Amount'],
    rows: tiles.flatMap((t) => t.rows.map(([a, b]) => [t.title, a, b])),
  }));

  return (
    <div className="t-dash" data-testid="t-dashboard">
      <div className="t-dash-grid" ref={gridRef}>
        {tiles.map((t, i) => (
          <div
            key={t.key}
            data-tile={i}
            data-testid={`t-dash-${t.key}`}
            className={`t-dash-tile ${i === current ? 'is-active' : ''}`}
            role="button"
            tabIndex={-1}
            aria-label={t.title}
            onClick={() => setFocus(i)}
            onDoubleClick={() => t.open()}
          >
            <div className="t-dash-title">{t.title}</div>
            <div className="t-dash-period">{caption}</div>
            {t.body}
          </div>
        ))}
      </div>
    </div>
  );
}
