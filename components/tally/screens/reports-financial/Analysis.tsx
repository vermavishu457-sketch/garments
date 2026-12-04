'use client';

/**
 * Ratio Analysis (Principal Groups | Principal Ratios) and Cash Flow / Funds Flow
 * (month-wise Inflow / Outflow / Nett Flow → month summary by group and ledger →
 * Ledger Vouchers).
 */
import { useMemo, useRef, useState } from 'react';
import { formatAmount, formatPeriod } from '@/lib/tally/format';
import { useBooks, useButtons, useNav, useTally, useTitle } from '../../core/app';
import { useReportExport } from '../../core/export';
import type { ScreenProps } from '../../core/screens';
import { flowByLedger, flowModel, ratioModel } from './model';
import {
  amt,
  drcr,
  FinHead,
  financialViews,
  gridTemplate,
  Spaced,
  useChangeView,
  useCursor,
  useKeySet,
  useReportPeriod,
  type FinCol,
} from './shared';
import { TwoSided, type Part, type SideLine } from './Statements';

/* ---------------------------------------------------------- ratio analysis -- */

const ratio = (n: number | null) => (n === null ? '' : `${formatAmount(n)} : 1`);
const pct = (n: number | null) => (n === null ? '' : `${formatAmount(n)} %`);
const times = (n: number | null) => (n === null ? '' : formatAmount(n));
const daysText = (n: number | null) => (n === null ? '' : `${formatAmount(n)} days`);

interface RatioItem {
  key: string;
  name: string;
  value: string;
  formula?: string;
  /** Second line with a bold value, e.g. "(due till today)". */
  sub?: { name: string; value: string };
  open?: () => void;
}

export function RatioAnalysisScreen({ params }: ScreenProps<{ from?: string; to?: string }>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useReportPeriod(params);
  const { from, to } = period;
  const r = ratioModel(books, from, to, app.date);
  const caption = formatPeriod(from, to);
  const changeView = useChangeView(financialViews(from, to));

  const groupId = (name: string) => books.groupByName(name)?.id;
  const summary = (name: string) => () => {
    const id = groupId(name);
    if (id) nav.push('report.group-summary', { groupId: id, from, to });
  };

  const left: (RatioItem | null)[] = [
    {
      key: 'wc',
      name: 'Working Capital',
      value: drcr(r.workingCapital),
      formula: '(Current Assets-Current Liabilities)',
      open: () => nav.push('report.balance-sheet', { from, to }),
    },
    { key: 'cash', name: 'Cash-in-Hand', value: drcr(r.cashInHand), open: summary('Cash-in-Hand') },
    { key: 'bank', name: 'Bank Accounts', value: drcr(r.bankAccounts), open: summary('Bank Accounts') },
    { key: 'od', name: 'Bank OD A/c', value: drcr(r.bankOD), open: summary('Bank OD A/c') },
    null,
    {
      key: 'dr',
      name: 'Sundry Debtors',
      value: drcr(r.debtors),
      sub: { name: '(due till today)', value: drcr(r.debtorsDue) },
      open: summary('Sundry Debtors'),
    },
    {
      key: 'cr',
      name: 'Sundry Creditors',
      value: drcr(r.creditors),
      sub: { name: '(due till today)', value: drcr(r.creditorsDue) },
      open: summary('Sundry Creditors'),
    },
    null,
    { key: 'sales', name: 'Sales Accounts', value: drcr(-r.sales), open: summary('Sales Accounts') },
    { key: 'purc', name: 'Purchase Accounts', value: drcr(r.purchase), open: summary('Purchase Accounts') },
    {
      key: 'stock',
      name: 'Stock-in-Hand',
      value: drcr(r.stock),
      open: () => nav.push('report.stock-summary', { date: to, from, to }),
    },
    {
      key: 'np',
      name: 'Nett Profit',
      value: drcr(-r.netProfit),
      open: () => nav.push('report.profit-loss', { from, to }),
    },
    null,
    {
      key: 'wct',
      name: 'Wkg. Capital Turnover',
      value: times(r.wcTurnover),
      formula: '(Sales Accounts / Working Capital)',
    },
    {
      key: 'it',
      name: 'Inventory Turnover',
      value: times(r.inventoryTurnover),
      formula: '(Sales Accounts / Closing Stock)',
    },
  ];
  const right: (RatioItem | null)[] = [
    {
      key: 'cur',
      name: 'Current Ratio',
      value: ratio(r.currentRatio),
      formula: '(Current Assets : Current Liabilities)',
    },
    {
      key: 'quick',
      name: 'Quick Ratio',
      value: ratio(r.quickRatio),
      formula: '(Current Assets-Stock-in-Hand : Current Liabilities)',
    },
    {
      key: 'de',
      name: 'Debt/Equity Ratio',
      value: ratio(r.debtEquity),
      formula: '(Loans (Liability) : Capital Account + Nett Profit)',
    },
    {
      key: 'gp',
      name: 'Gross Profit %',
      value: pct(r.gpPct),
      open: () => nav.push('report.profit-loss', { from, to }),
    },
    {
      key: 'npp',
      name: 'Nett Profit %',
      value: pct(r.npPct),
      open: () => nav.push('report.profit-loss', { from, to }),
    },
    {
      key: 'oc',
      name: 'Operating Cost %',
      value: pct(r.operatingCostPct),
      formula: '(as percentage of Sales Accounts)',
    },
    {
      key: 'recv',
      name: 'Recv. Turnover in days',
      value: daysText(r.recvDays),
      formula: '(payment performance of Debtors)',
    },
    null,
    {
      key: 'roi',
      name: 'Return on Investment %',
      value: pct(r.roiPct),
      formula: '(Nett Profit / Capital Account + Nett Profit )',
    },
    {
      key: 'rowc',
      name: 'Return on Wkg. Capital %',
      value: pct(r.rowcPct),
      formula: '(Nett Profit / Working Capital) %',
    },
  ];

  const toLines = (prefix: string, items: (RatioItem | null)[]): SideLine[] => {
    const out: SideLine[] = [];
    items.forEach((it, i) => {
      if (!it) {
        out.push({ key: `${prefix}gap${i}`, name: '', level: 0, focus: false });
        return;
      }
      out.push({
        key: `${prefix}${it.key}`,
        name: it.name,
        main: it.value,
        bold: true,
        level: 0,
        focus: true,
      });
      if (it.formula)
        out.push({ key: `${prefix}${it.key}-f`, name: it.formula, italic: true, level: 1, focus: false });
      if (it.sub)
        out.push({
          key: `${prefix}${it.key}-s`,
          name: it.sub.name,
          main: it.sub.value,
          level: 1,
          focus: false,
          boldMain: true,
        });
    });
    return out;
  };
  const leftLines = toLines('L:', left);
  const rightLines = toLines('R:', right);
  const parts: Part[] = [{ left: leftLines, right: rightLines }];
  const items = new Map([...left, ...right].filter((x): x is RatioItem => Boolean(x)).map((x) => [x.key, x]));

  useButtons([
    { key: 'F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Ctrl+H', label: 'Change View' },
  ]);

  useReportExport(() => {
    const rows: (string | number | null)[][] = [];
    const n = Math.max(leftLines.length, rightLines.length);
    for (let i = 0; i < n; i++) {
      const a = leftLines[i];
      const b = rightLines[i];
      rows.push([a?.name ?? '', a?.main ?? '', b?.name ?? '', b?.main ?? '']);
    }
    return {
      title: 'Ratio Analysis',
      subtitle: caption,
      columns: ['Principal Groups', '', 'Principal Ratios', ''],
      rows,
    };
  });

  return (
    <TwoSided
      parts={parts}
      heads={['Principal Groups', 'Principal Ratios']}
      caption={caption}
      totals={null}
      onEnter={(l) => items.get(l.key.slice(2))?.open?.()}
      extraKeys={(combo) => {
        switch (combo) {
          case 'F2':
          case 'Alt+F2':
            period.change();
            return true;
          case 'Ctrl+H':
            changeView();
            return true;
        }
        return false;
      }}
      testId="t-ratio"
    />
  );
}

/* --------------------------------------------------------- cash / funds flow -- */

interface FlowRow {
  key: string;
  name: string;
  level: number;
  inflow: number;
  outflow: number;
  focus: boolean;
  ledgerId?: string;
  groupId?: string;
}

function FlowReport({
  kind,
  params,
}: {
  kind: 'cash' | 'funds';
  params: { from?: string; to?: string; summary?: boolean };
}) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useReportPeriod(params);
  const { from, to } = period;
  const bodyRef = useRef<HTMLDivElement>(null);
  const label = kind === 'cash' ? 'Cash Flow' : 'Funds Flow';
  const screen = kind === 'cash' ? 'report.cash-flow' : 'report.funds-flow';
  const summary = Boolean(params.summary);
  useTitle(summary ? `${label} Summary` : label);
  const [detailed, setDetailed] = useState(true);
  const collapsed = useKeySet();
  const changeView = useChangeView(financialViews(from, to));

  const model = flowModel(books, kind, from, to);
  const byLedger = summary ? flowByLedger(books, kind, from, to) : null;

  const rows = useMemo<FlowRow[]>(() => {
    if (!byLedger) {
      return model.months.map((m) => ({
        key: m.key,
        name: m.label,
        level: 0,
        inflow: m.inflow,
        outflow: m.outflow,
        focus: true,
      }));
    }
    const groups = new Map<string, { inflow: number; outflow: number; ledgers: FlowRow[] }>();
    for (const f of byLedger) {
      const l = books.ledgers.get(f.ledgerId);
      const gid = l?.data.groupId ?? '';
      const g = groups.get(gid) ?? { inflow: 0, outflow: 0, ledgers: [] };
      g.inflow += f.inflow;
      g.outflow += f.outflow;
      g.ledgers.push({
        key: f.ledgerId,
        name: l?.data.name ?? '',
        level: 1,
        inflow: f.inflow,
        outflow: f.outflow,
        focus: true,
        ledgerId: f.ledgerId,
      });
      groups.set(gid, g);
    }
    const out: FlowRow[] = [];
    const sorted = [...groups.entries()].sort((a, b) =>
      (books.groups.get(a[0])?.data.name ?? 'Primary').localeCompare(
        books.groups.get(b[0])?.data.name ?? 'Primary',
      ),
    );
    for (const [gid, g] of sorted) {
      const key = `g:${gid}`;
      out.push({
        key,
        name: books.groups.get(gid)?.data.name ?? 'Primary',
        level: 0,
        inflow: g.inflow,
        outflow: g.outflow,
        focus: true,
        groupId: gid,
      });
      const open = detailed ? !collapsed.set.has(key) : collapsed.set.has(key);
      if (open) out.push(...g.ledgers.sort((a, b) => a.name.localeCompare(b.name)));
    }
    return out;
  }, [byLedger, model, books, detailed, collapsed.set]);
  const keys = useMemo(() => rows.filter((r) => r.focus).map((r) => r.key), [rows]);
  const byKey = useMemo(() => new Map(rows.map((r) => [r.key, r])), [rows]);

  const open = (key: string) => {
    const r = byKey.get(key);
    if (!r) return;
    if (!summary) {
      const m = model.months.find((x) => x.key === key);
      if (m) nav.push(screen, { from: m.from, to: m.to, summary: true });
    } else if (r.ledgerId) nav.push('report.ledger-vouchers', { ledgerId: r.ledgerId, from, to });
    else if (r.groupId !== undefined) collapsed.toggle(key);
  };

  const cur = useCursor({
    keys,
    bodyRef,
    onEnter: open,
    onKey: (combo, key) => {
      switch (combo) {
        case 'F2':
        case 'Alt+F2':
          period.change();
          return true;
        case 'Alt+F1':
        case 'Alt+F5':
          setDetailed((d) => !d);
          collapsed.clear();
          return true;
        case 'Shift+Enter':
          if (key && byKey.get(key)?.groupId !== undefined) collapsed.toggle(key);
          return true;
        case 'Ctrl+H':
          changeView();
          return true;
      }
      return false;
    },
  });

  useButtons([
    { key: 'F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    ...(summary ? [{ key: 'Alt+F1', label: detailed ? 'Condensed' : 'Detailed' }] : []),
    { key: 'Ctrl+H', label: 'Change View' },
  ]);

  const cols: FinCol[] = [
    { key: 'in', label: 'Inflow', width: 150 },
    { key: 'out', label: 'Outflow', width: 150 },
    ...(summary ? [] : [{ key: 'net', label: 'Nett Flow', width: 160 }]),
  ];
  const template = gridTemplate(cols);
  const caption = formatPeriod(from, to);
  const totalIn = summary ? (byLedger ?? []).reduce((s, f) => s + f.inflow, 0) : model.inflow;
  const totalOut = summary ? (byLedger ?? []).reduce((s, f) => s + f.outflow, 0) : model.outflow;

  useReportExport(() => ({
    title: summary ? `${label} Summary` : label,
    subtitle: caption,
    columns: ['Particulars', 'Inflow', 'Outflow', ...(summary ? [] : ['Nett Flow'])],
    rows: [
      ...rows.map((r) => [
        `${r.level ? '   ' : ''}${r.name}`,
        r.inflow || null,
        r.outflow || null,
        ...(summary ? [] : [drcr(r.inflow - r.outflow)]),
      ]),
      ['Grand Total', totalIn || null, totalOut || null, ...(summary ? [] : [drcr(totalIn - totalOut)])],
    ],
  }));

  const testId = kind === 'cash' ? 't-cash-flow' : 't-funds-flow';
  return (
    <div className="t-fin" data-testid={testId}>
      <FinHead company={app.company?.data.name ?? ''} period={caption} cols={cols} template={template} />
      <div className="t-fin-body" ref={bodyRef} role="grid">
        <div className="t-fin-gap" />
        {rows.length === 0 ? (
          <div className="t-fin-empty">
            No {kind === 'cash' ? 'cash or bank' : 'working capital'} movements in this period.
          </div>
        ) : null}
        {rows.map((r) => (
          <div
            key={r.key}
            data-row={r.key}
            role="row"
            className={`t-fin-row is-link ${r.key === cur.cursor ? 'is-active' : ''} ${r.level === 0 && summary ? 't-fin-b' : ''} ${r.level ? 't-fin-i' : ''}`}
            style={{ gridTemplateColumns: template }}
            onClick={() => cur.setCursor(r.key)}
            onDoubleClick={() => open(r.key)}
          >
            <div style={{ paddingLeft: 6 + r.level * 18 }}>{r.name}</div>
            <div className="t-fin-num">{amt(r.inflow)}</div>
            <div className="t-fin-num">{amt(r.outflow)}</div>
            {summary ? null : <div className="t-fin-num">{drcr(r.inflow - r.outflow)}</div>}
          </div>
        ))}
      </div>
      <div className="t-fin-foot" style={{ gridTemplateColumns: template }} data-testid={`${testId}-total`}>
        <div className="t-fin-foot-label">
          <Spaced>Grand Total</Spaced>
        </div>
        <div className="t-fin-num">{amt(totalIn)}</div>
        <div className="t-fin-num">{amt(totalOut)}</div>
        {summary ? null : <div className="t-fin-num">{drcr(totalIn - totalOut)}</div>}
      </div>
      {summary ? (
        <div className="t-fin-totals">
          <div className="t-fin-row t-fin-b" style={{ gridTemplateColumns: template }}>
            <div>Nett Flow :</div>
            <div />
            <div className="t-fin-num">{drcr(totalIn - totalOut)}</div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function CashFlowScreen({ params }: ScreenProps<{ from?: string; to?: string; summary?: boolean }>) {
  return <FlowReport kind="cash" params={params} />;
}

export function FundsFlowScreen({ params }: ScreenProps<{ from?: string; to?: string; summary?: boolean }>) {
  return <FlowReport kind="funds" params={params} />;
}
