'use client';

/**
 * Ledger Vouchers, Group Vouchers and the Monthly Summary of a ledger / group.
 *
 * Ledger Vouchers: Date | Particulars (the other ledger, or "(as per details)") |
 * Vch Type | Vch No. | Debit | Credit, then Opening Balance / Current Total / Closing
 * Balance. The list is windowed so ledgers with tens of thousands of vouchers stay
 * instant. Enter opens the voucher; F4 changes the ledger; F5 Monthly; + / − next /
 * previous ledger; Alt+F1 detailed (all ledger lines of each voucher).
 */
import { useMemo, useRef, useState } from 'react';
import { formatDate, formatPeriod } from '@/lib/tally/format';
import type { Books } from '@/lib/tally/engine/books';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import type { ScreenProps } from '../../core/screens';
import { columnWidth } from '../../ui/Report';
import { forexCellText, ledgerCurrencyId, voucherForexOf } from '@/lib/tally/engine/forex';
import { groupVouchers, ledgerVouchers, monthlySummary, type VoucherLine } from './model';
import {
  amt,
  configure,
  ContextLine,
  drcr,
  FinHead,
  gridTemplate,
  groupOptions,
  ledgerOptions,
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

type Target = { kind: 'ledger'; id: string } | { kind: 'group'; id: string };

interface DRow {
  key: string;
  /** Voucher row (focusable) or a detail / narration line under it. */
  type: 'voucher' | 'detail' | 'narration';
  line: VoucherLine;
  text?: string;
  amount?: number;
}

function nameOf(books: Books, t: Target): string {
  return t.kind === 'ledger'
    ? (books.ledgers.get(t.id)?.data.name ?? '')
    : (books.groups.get(t.id)?.data.name ?? '');
}

function VoucherReport({
  target,
  params,
  testId,
}: {
  target: Target;
  params: { from?: string; to?: string };
  testId: string;
}) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useReportPeriod(params);
  const { from, to } = period;
  const [cfg, setCfg] = useState({ detailed: false, narration: false, running: false, forex: true });
  // Forex ledger (multi-currency): "Forex Amount" column, F12 "Show Forex details" (forex area).
  const fxLedger =
    target.kind === 'ledger' &&
    books.data.features.multiCurrency &&
    Boolean(ledgerCurrencyId(books, target.id));
  const showFx = fxLedger && cfg.forex;
  const fxText = (voucherId: string) =>
    showFx ? forexCellText(books, voucherForexOf(books, voucherId, target.id)) : '';
  const hidden = useKeySet();
  const list =
    target.kind === 'ledger'
      ? ledgerVouchers(books, target.id, from, to)
      : groupVouchers(books, target.id, from, to);
  const name = nameOf(books, target);

  const { detailed, narration } = cfg;
  const display = useMemo(() => {
    const out: DRow[] = [];
    for (const line of list.lines) {
      if (hidden.set.has(line.key)) continue;
      out.push({ key: line.key, type: 'voucher', line });
      if (detailed) {
        line.details.forEach((d, i) =>
          out.push({ key: `${line.key}#${i}`, type: 'detail', line, text: d.name, amount: d.amount }),
        );
      }
      if ((detailed || narration) && line.narration)
        out.push({ key: `${line.key}#n`, type: 'narration', line, text: line.narration });
    }
    return out;
  }, [list, detailed, narration, hidden.set]);
  const keys = useMemo(() => display.filter((d) => d.type === 'voucher').map((d) => d.key), [display]);
  const rowIndex = useMemo(() => new Map(display.map((d, i) => [d.key, i])), [display]);
  const byKey = useMemo(() => new Map(list.lines.map((l) => [l.key, l])), [list]);

  const open = (key: string) => {
    const l = byKey.get(key);
    if (l) nav.push('voucher.entry', { voucherId: l.voucherId });
  };

  const step = (delta: number) => {
    if (target.kind !== 'ledger') return;
    // Sorted on demand (memoised in Books): with thousands of ledgers this is too slow for every open.
    const ledgerList = books.ledgerIdsByName();
    const i = ledgerList.indexOf(target.id);
    const next = ledgerList[i + delta];
    if (next) nav.replace('report.ledger-vouchers', { ledgerId: next, from, to });
  };

  const changeView = useChangeView([
    target.kind === 'ledger'
      ? {
          label: 'Ledger Monthly Summary',
          group: 'Ledger',
          screen: 'report.ledger-monthly',
          params: { ledgerId: target.id, from, to },
        }
      : {
          label: 'Group Monthly Summary',
          group: 'Group',
          screen: 'report.ledger-monthly',
          params: { groupId: target.id, from, to },
        },
    ...(target.kind === 'group'
      ? [
          {
            label: 'Group Summary',
            group: 'Group',
            screen: 'report.group-summary',
            params: { groupId: target.id, from, to },
          },
        ]
      : []),
    {
      label: 'Trial Balance',
      group: 'Financial Statements',
      screen: 'report.trial-balance',
      params: { from, to },
    },
    {
      label: 'Balance Sheet',
      group: 'Financial Statements',
      screen: 'report.balance-sheet',
      params: { from, to },
    },
    {
      label: 'Profit & Loss A/c',
      group: 'Financial Statements',
      screen: 'report.profit-loss',
      params: { from, to },
    },
  ]);

  const cur = useCursor({
    keys,
    onEnter: open,
    onKey: (combo, key) => {
      switch (combo) {
        case 'F2':
        case 'Alt+F2':
          period.change();
          return true;
        case 'F4':
          if (target.kind === 'ledger') {
            void pick(app, 'List of Ledgers', ledgerOptions(books), target.id).then((id) => {
              if (id) nav.replace('report.ledger-vouchers', { ledgerId: id, from, to });
            });
          } else {
            void pick(app, 'List of Groups', groupOptions(books), target.id).then((id) => {
              if (id) nav.replace('report.group-vouchers', { groupId: id, from, to });
            });
          }
          return true;
        case 'F5':
          nav.replace(
            'report.ledger-monthly',
            target.kind === 'ledger' ? { ledgerId: target.id, from, to } : { groupId: target.id, from, to },
          );
          return true;
        case '+':
        case '=':
          step(1);
          return true;
        case '-':
          step(-1);
          return true;
        case 'Alt+F1':
        case 'Alt+F5':
          setCfg((c) => ({ ...c, detailed: !c.detailed }));
          return true;
        case 'Ctrl+H':
          changeView();
          return true;
        case 'F12':
          void configure(
            app,
            `Configuration: ${target.kind === 'ledger' ? 'Ledger' : 'Group'} Vouchers`,
            [
              { key: 'detailed', label: 'Show in Detailed format' },
              { key: 'narration', label: 'Show Narrations' },
              { key: 'running', label: 'Show Running Balance' },
              ...(fxLedger ? [{ key: 'forex' as const, label: 'Show Forex details' }] : []),
            ],
            cfg,
          ).then((v) => v && setCfg(v));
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
    { key: 'F4', label: target.kind === 'ledger' ? 'Ledger' : 'Group' },
    { key: '-', label: '' },
    { key: 'F5', label: 'Monthly' },
    { key: 'Alt+F1', label: cfg.detailed ? 'Condensed' : 'Detailed' },
    { key: '-', label: '' },
    { key: 'Ctrl+H', label: 'Change View' },
    { key: '-', label: '' },
    { key: 'Ctrl+R', label: 'Remove Line' },
    { key: 'Ctrl+U', label: 'Restore Line', disabled: hidden.set.size === 0 },
    { key: 'Alt+U', label: 'Restore All', disabled: hidden.set.size === 0 },
    { key: '-', label: '' },
    { key: 'F12', label: 'Configure' },
  ]);

  const cols = [
    { key: 'date', label: 'Date', w: 86, align: 'left' },
    { key: 'part', label: 'Particulars', w: 0, align: 'left' },
    { key: 'type', label: 'Vch Type', w: 130, align: 'left' },
    { key: 'no', label: 'Vch No.', w: 100, align: 'right' },
    { key: 'dr', label: 'Debit', w: 130, align: 'right' },
    { key: 'cr', label: 'Credit', w: 130, align: 'right' },
    ...(cfg.running ? ([{ key: 'bal', label: 'Balance', w: 150, align: 'right' }] as const) : []),
    ...(showFx ? ([{ key: 'fx', label: 'Forex Amount', w: 190, align: 'right' }] as const) : []),
  ] as const;
  const template = cols.map((c) => (c.w ? columnWidth(c.w) : 'minmax(0,1fr)')).join(' ');
  const periodText = formatPeriod(from, to);
  const cursorIndex = cur.cursor ? (rowIndex.get(cur.cursor) ?? -1) : -1;

  useReportExport(() => ({
    title: `${target.kind === 'ledger' ? 'Ledger' : 'Group'} Vouchers: ${name}`,
    subtitle: periodText,
    columns: [
      'Date',
      'Particulars',
      'Vch Type',
      'Vch No.',
      'Debit',
      'Credit',
      ...(cfg.running ? ['Balance'] : []),
      ...(showFx ? ['Forex Amount'] : []),
    ],
    rows: [
      ...list.lines
        .filter((l) => !hidden.set.has(l.key))
        .map((l) => [
          formatDate(l.date),
          l.particulars,
          l.vchType,
          l.vchNo,
          l.debit || null,
          l.credit || null,
          ...(cfg.running ? [drcr(l.balance)] : []),
          ...(showFx ? [fxText(l.voucherId)] : []),
        ]),
      [
        '',
        'Opening Balance',
        '',
        '',
        list.opening > 0 ? list.opening : null,
        list.opening < 0 ? -list.opening : null,
      ],
      ['', 'Current Total', '', '', list.debit || null, list.credit || null],
      [
        '',
        'Closing Balance',
        '',
        '',
        list.closing > 0 ? list.closing : null,
        list.closing < 0 ? -list.closing : null,
      ],
    ],
  }));

  const renderRow = (i: number) => {
    const d = display[i]!;
    const l = d.line;
    if (d.type !== 'voucher') {
      return (
        <div key={d.key} className="t-fin-row t-fin-i" style={{ gridTemplateColumns: template }}>
          <div />
          <div
            style={{ paddingLeft: `calc(var(--t-indent, 18px) * ${d.type === 'detail' ? 1.4 : 0.7})` }}
            className={d.type === 'narration' ? 't-fin-muted' : ''}
          >
            {d.type === 'detail' ? (
              <>
                {d.text}
                <span className="t-fin-muted"> &nbsp;{drcr(d.amount)}</span>
              </>
            ) : (
              d.text
            )}
          </div>
          {cols.slice(2).map((c) => (
            <div key={c.key} />
          ))}
        </div>
      );
    }
    return (
      <div
        key={d.key}
        data-row={d.key}
        role="row"
        className={`t-fin-row is-link ${d.key === cur.cursor ? 'is-active' : ''}`}
        style={{ gridTemplateColumns: template }}
        onClick={() => cur.setCursor(d.key)}
        onDoubleClick={() => open(d.key)}
      >
        <div>{formatDate(l.date)}</div>
        <div className="t-fin-b">{l.particulars}</div>
        <div className="t-fin-b">{l.vchType}</div>
        <div className="t-fin-num">{l.vchNo}</div>
        <div className="t-fin-num t-fin-b">{amt(l.debit)}</div>
        <div className="t-fin-num t-fin-b">{amt(l.credit)}</div>
        {cfg.running ? <div className="t-fin-num">{drcr(l.balance)}</div> : null}
        {showFx ? <div className="t-fin-num">{fxText(l.voucherId)}</div> : null}
      </div>
    );
  };

  const footRow = (label: string, signedOrPair: number | [number, number], bold = false, testKey = '') => {
    const [dr, cr] = Array.isArray(signedOrPair)
      ? signedOrPair
      : [signedOrPair > 0 ? signedOrPair : 0, signedOrPair < 0 ? -signedOrPair : 0];
    return (
      <div
        className={`t-fin-row ${bold ? 't-fin-b' : ''}`}
        style={{ gridTemplateColumns: template }}
        data-testid={testKey || undefined}
      >
        <div />
        <div />
        <div style={{ gridColumn: '3 / 5', textAlign: 'right' }}>{label} :</div>
        <div className="t-fin-num">{amt(dr)}</div>
        <div className="t-fin-num">{amt(cr)}</div>
        {cfg.running ? <div /> : null}
        {showFx ? <div /> : null}
      </div>
    );
  };

  return (
    <div className="t-fin" data-testid={testId}>
      <ContextLine label={target.kind === 'ledger' ? 'Ledger' : 'Group'} name={name} right={periodText} />
      <div className="t-fin-head t-fin-colhead" style={{ gridTemplateColumns: template }}>
        {cols.map((c) => (
          <div
            key={c.key}
            className={`${c.key === 'date' || c.key === 'type' || c.key === 'no' ? '' : 't-fin-b'} t-align-${c.align}`}
            style={{ textAlign: c.align }}
          >
            {c.label}
          </div>
        ))}
      </div>
      {display.length === 0 ? (
        <div className="t-fin-body">
          <div className="t-fin-empty">No vouchers in this period.</div>
        </div>
      ) : (
        <VirtualBody
          count={display.length}
          cursorIndex={cursorIndex}
          render={renderRow}
          testId={`${testId}-body`}
        />
      )}
      <div className="t-fin-totals" data-testid={`${testId}-totals`}>
        {footRow('Opening Balance', list.opening, false, `${testId}-opening`)}
        {footRow('Current Total', [list.debit, list.credit], false, `${testId}-current`)}
        {footRow('Closing Balance', list.closing, true, `${testId}-closing`)}
      </div>
    </div>
  );
}

export function LedgerVouchersScreen({
  params,
}: ScreenProps<{ ledgerId?: string; from?: string; to?: string }>) {
  const books = useBooks();
  const nav = useNav();
  const options = useMemo(() => ledgerOptions(books), [books]);
  if (!params.ledgerId || !books.ledgers.get(params.ledgerId)) {
    return (
      <PickScreen
        label="Name of Ledger"
        title="List of Ledger Accounts"
        options={options}
        onPick={(id) => nav.replace('report.ledger-vouchers', { ...params, ledgerId: id })}
      />
    );
  }
  return (
    <VoucherReport
      key={params.ledgerId}
      target={{ kind: 'ledger', id: params.ledgerId }}
      params={params}
      testId="t-ledger-vouchers"
    />
  );
}

export function GroupVouchersScreen({
  params,
}: ScreenProps<{ groupId?: string; from?: string; to?: string }>) {
  const books = useBooks();
  const nav = useNav();
  const options = useMemo(() => groupOptions(books), [books]);
  if (!params.groupId || !books.groups.get(params.groupId)) {
    return (
      <PickScreen
        label="Name of Group"
        title="List of Groups"
        options={options}
        onPick={(id) => nav.replace('report.group-vouchers', { ...params, groupId: id })}
      />
    );
  }
  return (
    <VoucherReport
      key={params.groupId}
      target={{ kind: 'group', id: params.groupId }}
      params={params}
      testId="t-group-vouchers"
    />
  );
}

/* ---------------------------------------------------------- monthly summary -- */

function MonthlyReport({ target, params }: { target: Target; params: { from?: string; to?: string } }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useReportPeriod(params);
  const { from, to } = period;
  const bodyRef = useRef<HTMLDivElement>(null);
  const ms = monthlySummary(
    books,
    target.kind === 'ledger' ? { ledgerId: target.id } : { groupId: target.id },
    from,
    to,
  );
  const keys = useMemo(() => ms.months.map((m) => m.key), [ms]);
  const name = nameOf(books, target);

  const open = (key: string) => {
    const m = ms.months.find((x) => x.key === key);
    if (!m) return;
    if (target.kind === 'ledger')
      nav.push('report.ledger-vouchers', { ledgerId: target.id, from: m.from, to: m.to });
    else nav.push('report.group-vouchers', { groupId: target.id, from: m.from, to: m.to });
  };

  const changeView = useChangeView([
    target.kind === 'ledger'
      ? {
          label: 'Ledger Vouchers',
          group: 'Ledger',
          screen: 'report.ledger-vouchers',
          params: { ledgerId: target.id, from, to },
        }
      : {
          label: 'Group Vouchers',
          group: 'Group',
          screen: 'report.group-vouchers',
          params: { groupId: target.id, from, to },
        },
    ...(target.kind === 'group'
      ? [
          {
            label: 'Group Summary',
            group: 'Group',
            screen: 'report.group-summary',
            params: { groupId: target.id, from, to },
          },
        ]
      : []),
  ]);

  const cur = useCursor({
    keys,
    bodyRef,
    onEnter: open,
    onKey: (combo) => {
      switch (combo) {
        case 'F2':
        case 'Alt+F2':
          period.change();
          return true;
        case 'F4':
          if (target.kind === 'ledger') {
            void pick(app, 'List of Ledgers', ledgerOptions(books), target.id).then((id) => {
              if (id) nav.replace('report.ledger-monthly', { ledgerId: id, from, to });
            });
          } else {
            void pick(app, 'List of Groups', groupOptions(books), target.id).then((id) => {
              if (id) nav.replace('report.ledger-monthly', { groupId: id, from, to });
            });
          }
          return true;
        case 'F5':
          nav.replace(
            target.kind === 'ledger' ? 'report.ledger-vouchers' : 'report.group-vouchers',
            target.kind === 'ledger' ? { ledgerId: target.id, from, to } : { groupId: target.id, from, to },
          );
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
    { key: 'F4', label: target.kind === 'ledger' ? 'Ledger' : 'Group' },
    { key: '-', label: '' },
    { key: 'F5', label: 'Vouchers' },
    { key: '-', label: '' },
    { key: 'Ctrl+H', label: 'Change View' },
  ]);

  const cols: FinCol[] = [
    { key: 'dr', label: 'Debit', width: 140, group: 'Transactions' },
    { key: 'cr', label: 'Credit', width: 140, group: 'Transactions' },
    { key: 'bal', label: 'Closing Balance', width: 170 },
  ];
  const template = gridTemplate(cols);
  const periodText = formatPeriod(from, to);

  useReportExport(() => ({
    title: `Monthly Summary: ${name}`,
    subtitle: periodText,
    columns: ['Particulars', 'Debit', 'Credit', 'Closing Balance'],
    rows: [
      ['Opening Balance', null, null, drcr(ms.opening)],
      ...ms.months.map((m) => [m.label, m.debit || null, m.credit || null, drcr(m.closing)]),
      ['Grand Total', ms.debit || null, ms.credit || null, drcr(ms.closing)],
    ],
  }));

  return (
    <div className="t-fin" data-testid="t-ledger-monthly">
      <ContextLine label={target.kind === 'ledger' ? 'Ledger' : 'Group'} name={name} right={periodText} />
      <FinHead company={app.company?.data.name ?? ''} period={periodText} cols={cols} template={template} />
      <div className="t-fin-body" ref={bodyRef} role="grid">
        <div className="t-fin-gap" />
        <div className="t-fin-row t-fin-i" style={{ gridTemplateColumns: template }}>
          <div>Opening Balance</div>
          <div />
          <div />
          <div className="t-fin-num">{drcr(ms.opening)}</div>
        </div>
        {ms.months.map((m) => (
          <div
            key={m.key}
            data-row={m.key}
            role="row"
            className={`t-fin-row is-link ${m.key === cur.cursor ? 'is-active' : ''}`}
            style={{ gridTemplateColumns: template }}
            onClick={() => cur.setCursor(m.key)}
            onDoubleClick={() => open(m.key)}
          >
            <div>{m.label}</div>
            <div className="t-fin-num">{amt(m.debit)}</div>
            <div className="t-fin-num">{amt(m.credit)}</div>
            <div className="t-fin-num">{drcr(m.closing)}</div>
          </div>
        ))}
      </div>
      <div
        className="t-fin-foot"
        style={{ gridTemplateColumns: template }}
        data-testid="t-ledger-monthly-total"
      >
        <div className="t-fin-foot-label">
          <Spaced>Grand Total</Spaced>
        </div>
        <div className="t-fin-num">{amt(ms.debit)}</div>
        <div className="t-fin-num">{amt(ms.credit)}</div>
        <div className="t-fin-num">{drcr(ms.closing)}</div>
      </div>
    </div>
  );
}

export function LedgerMonthlyScreen({
  params,
}: ScreenProps<{ ledgerId?: string; groupId?: string; from?: string; to?: string }>) {
  const books = useBooks();
  const nav = useNav();
  const options = useMemo(() => ledgerOptions(books), [books]);
  if (params.groupId && books.groups.get(params.groupId)) {
    return (
      <MonthlyReport
        key={`g${params.groupId}`}
        target={{ kind: 'group', id: params.groupId }}
        params={params}
      />
    );
  }
  if (!params.ledgerId || !books.ledgers.get(params.ledgerId)) {
    return (
      <PickScreen
        label="Name of Ledger"
        title="List of Ledger Accounts"
        options={options}
        onPick={(id) => nav.replace('report.ledger-monthly', { ...params, ledgerId: id })}
      />
    );
  }
  return (
    <MonthlyReport key={params.ledgerId} target={{ kind: 'ledger', id: params.ledgerId }} params={params} />
  );
}
