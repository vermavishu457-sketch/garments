'use client';

/**
 * Stock Ageing Analysis (Statements of Inventory → Ageing Analysis):
 *
 *   report.ageing-analysis {stockGroupId?, stockItemId?, date?, bounds?}
 *
 * Closing quantity of every item split by the age of the inward lots it still holds
 * (outwards consume the oldest lots first — FIFO): 0–45, 45–90, 90–180, > 180 days by
 * default (F12 / Alt+C change the periods). Values at the default valuation (average cost).
 * Enter on a group drills into it; on an item shows its inward lots; on a lot opens the voucher.
 * F2 date, F4 stock group, Ctrl+E export, Esc back.
 */
import { useMemo, useState, type ReactNode } from 'react';
import {
  ageingAnalysis,
  bucketLabels,
  bucketOf,
  DEFAULT_AGE_BOUNDS,
  remainingLots,
} from '@/lib/tally/engine/stock-adv';
import { daysBetween, formatDate, round2 } from '@/lib/tally/format';
import { useBooks, useButtons, useNav, useTally, type TallyApp } from '../../core/app';
import { useReportExport } from '../../core/export';
import type { ScreenProps } from '../../core/screens';
import { DialogFrame } from '../../ui/Dialog';
import { changeDate } from '../../ui/Dialogs';
import { NumberInput, TForm } from '../../ui/Form';
import {
  CompanyCaption,
  fa,
  fq,
  fr,
  pickOne,
  Spaced,
  tableExport,
  useReportKeys,
  useTableState,
  VTable,
  type VColumn,
  type VRow,
} from '../reports-inventory/common';
import './adv-inventory.css';
import { advReportButtons } from './chrome';

export interface AgeingParams {
  stockGroupId?: string | null;
  stockItemId?: string;
  date?: string;
  bounds?: number[];
}

function validBounds(b: unknown): number[] | null {
  if (!Array.isArray(b) || !b.length) return null;
  const n = b.map(Number);
  for (let i = 0; i < n.length; i++) if (!(n[i]! > 0) || (i > 0 && n[i]! <= n[i - 1]!)) return null;
  return n;
}

export function AgeingScreen({ params }: ScreenProps<AgeingParams>) {
  const app = useTally();
  const [date, setDate] = useState(params.date ?? app.date);
  const [bounds, setBounds] = useState<number[]>(() => validBounds(params.bounds) ?? [...DEFAULT_AGE_BOUNDS]);
  const changeAsOn = () => void changeDate(app, date, 'Stock as on').then((d) => d && setDate(d));
  const changeBounds = () => void editBounds(app, bounds).then((b) => b && setBounds(b));
  return params.stockItemId ? (
    <ItemLots
      itemId={params.stockItemId}
      date={date}
      bounds={bounds}
      onDate={changeAsOn}
      onBounds={changeBounds}
    />
  ) : (
    <GroupAgeing
      groupId={params.stockGroupId ?? null}
      date={date}
      bounds={bounds}
      onDate={changeAsOn}
      onBounds={changeBounds}
    />
  );
}

function GroupAgeing({
  groupId,
  date,
  bounds,
  onDate,
  onBounds,
}: {
  groupId: string | null;
  date: string;
  bounds: number[];
  onDate: () => void;
  onBounds: () => void;
}) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const table = useTableState();
  const labels = useMemo(() => bucketLabels(bounds), [bounds]);
  const result = useMemo(() => ageingAnalysis(books, groupId, date, bounds), [books, groupId, date, bounds]);

  const columns = useMemo<VColumn[]>(() => {
    const cols: VColumn[] = [
      { key: 'name', label: <Spaced>Particulars</Spaced>, exportLabel: 'Particulars' },
      { key: 'tq', label: 'Quantity', group: 'Total Closing', width: 96, rule: true },
      { key: 'tv', label: 'Value', group: 'Total Closing', width: 104 },
    ];
    labels.forEach((l, i) => {
      cols.push({ key: `q${i}`, label: 'Quantity', group: l, width: 90, rule: true });
      cols.push({ key: `v${i}`, label: 'Value', group: l, width: 100 });
    });
    return cols;
  }, [labels]);

  const rows = useMemo<VRow[]>(
    () =>
      result.lines.map((l) => {
        const cells: Record<string, string> = { name: l.name };
        const raw: Record<string, string | number> = {
          name: l.name,
          tq: l.showQty ? l.figures.totalQty : '',
          tv: l.figures.totalValue,
        };
        cells.tq = l.showQty ? fq(l.figures.totalQty, l.unit, l.decimals) : '';
        cells.tv = fa(l.figures.totalValue);
        l.figures.qty.forEach((q, i) => {
          cells[`q${i}`] = l.showQty ? fq(q, l.unit, l.decimals) : '';
          cells[`v${i}`] = fa(l.figures.value[i]!);
          raw[`q${i}`] = l.showQty ? q : '';
          raw[`v${i}`] = l.figures.value[i]!;
        });
        return {
          key: `${l.kind}-${l.id}`,
          bold: l.kind === 'group',
          italic: l.kind === 'item',
          cells,
          raw,
          onEnter: () =>
            nav.push(
              'report.ageing-analysis',
              l.kind === 'group' ? { stockGroupId: l.id, date, bounds } : { stockItemId: l.id, date, bounds },
            ),
        };
      }),
    [result, nav, date, bounds],
  );

  const totals: Record<string, ReactNode> = {
    name: <Spaced>Grand Total</Spaced>,
    tv: fa(result.total.totalValue),
  };
  const totalsRaw: Record<string, string | number> = { name: 'Grand Total', tv: result.total.totalValue };
  result.total.value.forEach((v, i) => {
    totals[`v${i}`] = fa(v);
    totalsRaw[`v${i}`] = v;
  });

  useReportKeys({
    F2: onDate,
    'Alt+F2': onDate,
    F12: onBounds,
    'Alt+C': onBounds,
    F4: () => {
      const options = [
        { id: '__primary__', label: '♦ Primary', special: true },
        ...[...books.stockGroups.values()]
          .sort((a, b) => a.data.name.localeCompare(b.data.name))
          .map((g) => ({ id: g.id, label: g.data.name })),
      ];
      void pickOne(app, 'List of Stock Groups', options, groupId ?? '__primary__').then((id) => {
        if (!id) return;
        nav.replace('report.ageing-analysis', {
          stockGroupId: id === '__primary__' ? null : id,
          date,
          bounds,
        });
      });
    },
  });
  useButtons(
    advReportButtons({
      f2: 'Date',
      f4: 'Stock Group',
      hiddenCount: table.hidden.flat().length,
      extra: [{ key: 'Alt+C', label: 'Ageing Periods' }],
      configure: true,
      enter: 'Drill Down',
    }),
  );
  const groupName = groupId ? (books.stockGroups.get(groupId)?.data.name ?? '') : '';
  const title = groupId ? `Ageing Analysis — ${groupName}` : 'Ageing Analysis';
  useReportExport(() =>
    tableExport(
      title,
      `as on ${formatDate(date)}`,
      columns,
      rows,
      { ...totals, name: 'Grand Total' },
      totalsRaw,
    ),
  );

  return (
    <div className="t-adv-screen" data-testid="t-ageing">
      <div className="t-adv-fill">
        <VTable
          columns={columns}
          rows={rows}
          totals={totals}
          state={table}
          captionRight={
            <CompanyCaption
              sub={groupId ? `Stock Group: ${groupName}` : 'Stock Ageing Analysis'}
              period={`as on ${formatDate(date)}`}
            />
          }
          emptyText="No stock in hand."
          testId="t-ageing-table"
        />
      </div>
    </div>
  );
}

function ItemLots({
  itemId,
  date,
  bounds,
  onDate,
  onBounds,
}: {
  itemId: string;
  date: string;
  bounds: number[];
  onDate: () => void;
  onBounds: () => void;
}) {
  const nav = useNav();
  const books = useBooks();
  const table = useTableState();
  const item = books.stockItems.get(itemId)?.data;
  const unit = books.unitSymbol(item?.unitId);
  const decimals = books.unitDecimals(item?.unitId);
  const labels = useMemo(() => bucketLabels(bounds), [bounds]);
  const lots = useMemo(() => remainingLots(books, itemId, date), [books, itemId, date]);
  const rate = books.stockBalance(itemId, date).rate;

  const columns: VColumn[] = [
    { key: 'date', label: 'Inward Date', width: 100 },
    { key: 'name', label: 'Particulars', exportLabel: 'Particulars' },
    { key: 'vch', label: 'Vch Type / No.', width: 160 },
    { key: 'q', label: 'Quantity', width: 120, rule: true },
    { key: 'r', label: 'Rate', width: 100, italic: true },
    { key: 'v', label: 'Value', width: 120 },
    { key: 'age', label: 'Age (days)', width: 90, rule: true },
    { key: 'per', label: 'Ageing Period', width: 120, align: 'right' },
  ];

  const rows = useMemo<VRow[]>(
    () =>
      lots.lots.map((l, i) => {
        const v = l.voucherId ? books.voucherById.get(l.voucherId) : undefined;
        const age = daysBetween(l.date, date);
        const value = round2(l.qty * rate);
        return {
          key: `${l.voucherId ?? 'opening'}-${i}`,
          cells: {
            date: formatDate(l.date),
            name: v ? books.particularsOf(v) : 'Opening Balance',
            vch: v ? `${books.voucherTypeName(v)} ${v.data.number}` : '',
            q: fq(l.qty, unit, decimals),
            r: fr(rate),
            v: fa(value),
            age: String(age),
            per: labels[bucketOf(age, bounds)]!,
          },
          raw: { date: l.date, q: l.qty, r: rate, v: value, age },
          onEnter: v ? () => nav.push('voucher.entry', { voucherId: v.id }) : undefined,
          selectable: true,
        };
      }),
    [lots, books, date, rate, unit, decimals, labels, bounds, nav],
  );
  const totalQty = lots.lots.reduce((s, l) => s + l.qty, 0);
  const totals = {
    name: <Spaced>Total</Spaced>,
    q: fq(totalQty, unit, decimals),
    v: fa(round2(totalQty * rate)),
  };

  useReportKeys({ F2: onDate, 'Alt+F2': onDate, F12: onBounds, 'Alt+C': onBounds });
  useButtons(
    advReportButtons({
      f2: 'Date',
      hiddenCount: table.hidden.flat().length,
      extra: [{ key: 'Alt+C', label: 'Ageing Periods' }],
      configure: true,
      enter: 'Alter',
    }),
  );
  useReportExport(() =>
    tableExport(`Ageing Analysis — ${item?.name ?? ''}`, `as on ${formatDate(date)}`, columns, rows, {
      ...totals,
      name: 'Total',
    }),
  );

  return (
    <div className="t-adv-screen" data-testid="t-ageing-lots">
      {lots.short ? (
        <div className="t-adv-note">Negative stock of {fq(lots.short, unit, decimals)} is not aged.</div>
      ) : null}
      <div className="t-adv-fill">
        <VTable
          columns={columns}
          rows={rows}
          totals={totals}
          state={table}
          leftCols={3}
          captionLeft={<div style={{ fontWeight: 700 }}>{item?.name ?? ''}</div>}
          captionRight={
            <CompanyCaption sub="Inward lots in stock (FIFO)" period={`as on ${formatDate(date)}`} />
          }
          emptyText="No stock in hand."
          testId="t-ageing-lots-table"
        />
      </div>
    </div>
  );
}

/* ---------------------------------------------------------- periods box --- */

function BoundsDialog({ initial, onDone }: { initial: number[]; onDone: (b: number[] | undefined) => void }) {
  const app = useTally();
  const [values, setValues] = useState<(number | null)[]>(() => [...initial, null].slice(0, 6));
  const accept = () => {
    const list = values.filter((v): v is number => v !== null && v > 0);
    const ok = validBounds(list);
    if (!ok) {
      app.notify('Enter ageing periods in increasing order of days (e.g. 45, 90, 180).', 'error');
      return false;
    }
    onDone(ok);
  };
  return (
    <DialogFrame title="Ageing Periods" width={420} onClose={() => onDone(undefined)}>
      <TForm
        onAccept={accept}
        onQuit={() => onDone(undefined)}
        confirmAccept={false}
        testId="t-ageing-periods"
      >
        <div className="t-adv-hint">Each period ends after the days given (blank ends the list).</div>
        {values.map((v, i) => (
          <NumberInput
            key={i}
            label={`Period ${i + 1} up to (days)`}
            labelWidth={220}
            value={v}
            decimals={0}
            min={1}
            onChange={(n) =>
              setValues((s) => {
                const next = s.slice();
                next[i] = n;
                if (i === next.length - 1 && n !== null && next.length < 6) next.push(null);
                return next;
              })
            }
            testId={`t-ageing-bound-${i}`}
          />
        ))}
      </TForm>
    </DialogFrame>
  );
}

function editBounds(app: TallyApp, initial: number[]): Promise<number[] | undefined> {
  return app.openDialog<number[]>((close) => <BoundsDialog initial={initial} onDone={(b) => close(b)} />);
}
