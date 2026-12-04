'use client';

/**
 * report.outstanding-ageing { kind: 'receivables' | 'payables' | 'ledger', ledgerId?, asOf?, config? }
 *
 * Ageing Analysis of pending bills (lib/tally/engine/bills.ts pendingBills) into day
 * buckets (default 0-30, 30-60, 60-90, 90-180, > 180) by bill date or due date.
 * Receivables / Payables: one line per party with its bucket totals and a Grand Total;
 * Enter on a party → its bills (kind 'ledger'); Enter on a bill → the voucher that raised it.
 * F2 as-on date, F4 Receivables ↔ Payables (or another ledger), F12 buckets / basis.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { formatAmount, formatDate } from '@/lib/tally/format';
import type { ISODate } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally, type TallyApp } from '../../core/app';
import { useReportExport } from '../../core/export';
import { useKeys } from '../../core/keys';
import { DialogFrame } from '../../ui/Dialog';
import { ChoiceInput, NumberInput, TForm } from '../../ui/Form';
import { ReportTable, type Column, type Row } from '../../ui/Report';
import { asOnText, pickFromList, usePeriodKeys } from '../reports-books/common';
import { Caption, ContextBar, GrandTotal } from './common';
import {
  ageingRows,
  ageingTotals,
  bucketLabels,
  DEFAULT_AGEING,
  type AgeingBasis,
  type AgeingConfig,
  type AgeingKind,
} from './logic';

export interface AgeingParams {
  kind?: AgeingKind;
  ledgerId?: string | null;
  asOf?: ISODate;
  config?: AgeingConfig;
}

export function ageingTitle(p: AgeingParams): string {
  switch (p.kind) {
    case 'payables':
      return 'Ageing Analysis: Payables';
    case 'ledger':
      return 'Ageing Analysis: Ledger';
    default:
      return 'Ageing Analysis: Receivables';
  }
}

/** Signed amount: blank for zero, (-) when against the report's side. */
function num(n: number): string {
  return n ? formatAmount(n, { blankZero: true }) : '';
}

export function Ageing({ params }: { params: AgeingParams }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const kind: AgeingKind = params.kind ?? 'receivables';
  const [period, setPeriod] = useState<{ from: ISODate; to: ISODate }>(() => ({
    from: app.period.from,
    to: params.asOf ?? app.date,
  }));
  const [config, setConfig] = useState<AgeingConfig>(params.config ?? DEFAULT_AGEING);
  usePeriodKeys(period, setPeriod, 'date');
  const asOf = period.to;
  const ledgerId = params.ledgerId ?? null;
  const parties = useMemo(
    () => ageingRows(books, { kind, ledgerId, asOf, config }),
    [books, kind, ledgerId, asOf, config],
  );
  const labels = useMemo(() => bucketLabels(config.bounds), [config.bounds]);
  const totals = useMemo(() => ageingTotals(parties, labels.length), [parties, labels.length]);
  const billView = kind === 'ledger';
  const ledgerName = ledgerId ? (books.ledgers.get(ledgerId)?.data.name ?? '') : '';

  const columns: Column[] = billView
    ? [
        { key: 'date', label: 'Date', width: 86 },
        { key: 'name', label: 'Ref. No.' },
        { key: 'due', label: 'Due on', width: 86 },
        { key: 'age', label: 'Age (days)', width: 70, align: 'right' },
        { key: 'total', label: 'Pending Amount', width: 130, align: 'right' },
        ...labels.map<Column>((l, i) => ({ key: `b${i}`, label: l, width: 112, align: 'right' })),
      ]
    : [
        { key: 'name', label: 'Particulars' },
        { key: 'total', label: 'Pending Amount', width: 130, align: 'right' },
        ...labels.map<Column>((l, i) => ({ key: `b${i}`, label: l, width: 112, align: 'right' })),
      ];

  const rows = useMemo<Row[]>(() => {
    if (billView) {
      return parties.flatMap((p) =>
        p.bills.map((b) => ({
          key: b.key,
          cells: {
            date: formatDate(b.date),
            name: b.name,
            due: formatDate(b.dueDate),
            age: String(b.age),
            total: num(b.amount),
            [`b${b.bucket}`]: num(b.amount),
          },
          onEnter: () => {
            if (b.voucherId) nav.push('voucher.entry', { voucherId: b.voucherId });
            else nav.push('ledger.alter', { id: b.ledgerId });
          },
        })),
      );
    }
    return parties.map((p) => ({
      key: p.ledgerId,
      cells: {
        name: p.name,
        total: num(p.total),
        ...Object.fromEntries(p.buckets.map((v, i) => [`b${i}`, num(v)])),
      },
      onEnter: () =>
        nav.push('report.outstanding-ageing', { kind: 'ledger', ledgerId: p.ledgerId, asOf, config }),
    }));
  }, [parties, billView, nav, asOf, config]);

  const foot: Record<string, ReactNode> = {
    name: <GrandTotal />,
    total: num(totals.total),
    ...Object.fromEntries(totals.buckets.map((v, i) => [`b${i}`, num(v)])),
  };

  const title = ageingTitle({ kind });
  const basisText = `Ageing by ${config.basis === 'due-date' ? 'Due Date' : 'Bill Date'}`;

  const switchTarget = () => {
    if (kind === 'ledger') {
      const ids: string[] = [];
      for (const name of ['Sundry Debtors', 'Sundry Creditors']) {
        const g = books.groupByName(name);
        if (g) ids.push(...books.ledgersUnder(g.id));
      }
      const options = ids
        .map((id) => books.ledgers.get(id)!)
        .filter((l) => l.data.billWise)
        .map((l) => ({ id: l.id, label: l.data.name }))
        .sort((a, b) => a.label.localeCompare(b.label));
      void pickFromList(app, {
        heading: 'Name of Ledger',
        listTitle: 'List of Ledger Accounts',
        options,
        initialId: ledgerId,
      }).then(
        (id) =>
          id && nav.replace('report.outstanding-ageing', { kind: 'ledger', ledgerId: id, asOf, config }),
      );
      return;
    }
    nav.replace('report.outstanding-ageing', {
      kind: kind === 'receivables' ? 'payables' : 'receivables',
      asOf,
      config,
    });
  };

  useKeys((k) => {
    if (k.inInput) return false;
    switch (k.combo) {
      case 'F4':
        switchTarget();
        return true;
      case 'F12':
        void configureAgeing(app, config).then((c) => c && setConfig(c));
        return true;
    }
    return false;
  });
  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: 'F4', label: kind === 'ledger' ? 'Ledger' : kind === 'receivables' ? 'Payables' : 'Receivables' },
    { key: 'F12', label: 'Configure' },
    { key: 'Enter', label: billView ? 'Alter' : 'Bills', bar: 'bottom', disabled: rows.length === 0 },
  ]);
  useReportExport(() => ({
    title: billView ? `Ageing Analysis: ${ledgerName}` : title,
    subtitle: `${basisText} — ${asOnText(asOf)}`,
    columns: billView
      ? ['Date', 'Ref. No.', 'Due on', 'Age (days)', 'Pending Amount', ...labels]
      : ['Particulars', 'Pending Amount', ...labels],
    rows: [
      ...(billView
        ? parties.flatMap((p) =>
            p.bills.map((b) => [
              formatDate(b.date),
              b.name,
              formatDate(b.dueDate),
              b.age,
              b.amount,
              ...labels.map((_, i) => (i === b.bucket ? b.amount : null)),
            ]),
          )
        : parties.map((p) => [p.name, p.total, ...p.buckets.map((v) => v || null)])),
      [
        ...(billView ? ['Grand Total', '', '', null] : ['Grand Total']),
        totals.total,
        ...totals.buckets.map((v) => v || null),
      ],
    ],
  }));

  return (
    <div className="t-aa-screen" data-testid={`t-aa-ageing-${kind}`}>
      <ContextBar
        left={
          billView ? (
            <>
              Ledger: <b data-testid="t-aa-ageing-ledger">{ledgerName || 'Select a ledger (F4)'}</b>
            </>
          ) : (
            <b>{title}</b>
          )
        }
        right={<span data-testid="t-aa-ageing-basis">{basisText}</span>}
      />
      <ReportTable
        columns={columns}
        rows={rows}
        headerTop={<Caption period={asOnText(asOf)} />}
        totals={foot}
        emptyText={billView && !ledgerId ? 'Press F4 to select a ledger.' : 'No pending bills.'}
        testId="t-aa-ageing-table"
      />
    </div>
  );
}

/* ---------------------------------------------------------- F12 config */

const BASIS_CHOICES: { value: AgeingBasis; label: string }[] = [
  { value: 'bill-date', label: 'Bill Date' },
  { value: 'due-date', label: 'Due Date' },
];

function AgeingConfigDialog({
  initial,
  onDone,
}: {
  initial: AgeingConfig;
  onDone: (c: AgeingConfig | undefined) => void;
}) {
  const app = useTally();
  const [basis, setBasis] = useState<AgeingBasis>(initial.basis);
  const [bounds, setBounds] = useState<(number | null)[]>(() => {
    const b: (number | null)[] = [...initial.bounds];
    while (b.length < 4) b.push(null);
    return b.slice(0, 6);
  });
  const accept = () => {
    const clean = bounds.filter((b): b is number => b !== null && b > 0).map((b) => Math.round(b));
    for (let i = 1; i < clean.length; i++) {
      if (clean[i]! <= clean[i - 1]!) {
        app.notify('Each period must end after the one before it.', 'error');
        return false;
      }
    }
    if (!clean.length) {
      app.notify('Give at least one period.', 'error');
      return false;
    }
    onDone({ basis, bounds: clean });
  };
  return (
    <DialogFrame
      title="Ageing Analysis"
      width={420}
      onClose={() => onDone(undefined)}
      className="t-aa-config"
    >
      <TForm
        onAccept={accept}
        onQuit={() => onDone(undefined)}
        confirmAccept={false}
        testId="t-aa-ageing-config"
      >
        <ChoiceInput
          label="Ageing by"
          title="Ageing by"
          choices={BASIS_CHOICES}
          value={basis}
          onChange={setBasis}
          labelWidth={200}
          testId="t-aa-ageing-basis-input"
        />
        {bounds.map((b, i) => (
          <NumberInput
            key={i}
            label={`Period ${i + 1} up to (days)`}
            value={b}
            onChange={(v) => setBounds((x) => x.map((y, j) => (j === i ? v : y)))}
            decimals={0}
            min={0}
            labelWidth={200}
            width={70}
            testId={`t-aa-ageing-bound-${i}`}
          />
        ))}
      </TForm>
    </DialogFrame>
  );
}

function configureAgeing(app: TallyApp, initial: AgeingConfig): Promise<AgeingConfig | undefined> {
  return app.openDialog<AgeingConfig>((close) => (
    <AgeingConfigDialog initial={initial} onDone={(c) => close(c)} />
  ));
}
