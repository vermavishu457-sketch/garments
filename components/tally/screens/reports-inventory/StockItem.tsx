'use client';

/**
 * Stock Item Monthly Summary (report.stock-item {stockItemId | stockGroupId | all, godownId?, from?, to?})
 * and Stock Item Vouchers (report.stock-vouchers {stockItemId, from?, to?, godownId?}).
 *
 * Without an item they first ask "Name of Item" with the List of Stock Items.
 * Monthly: Enter on a month → Stock Item Vouchers of that month (a stock group's
 * month → Stock Group Summary for the month). Vouchers: Enter → the voucher.
 * "+" / "−" step to the next / previous stock item.
 */
import { useMemo, useState } from 'react';
import {
  itemsUnderGroup,
  sortedItems,
  stockItemVouchers,
  stockMonthly,
  valuationLabel,
  VALUATIONS,
  type QtyValue,
  type Valuation,
} from '@/lib/tally/engine/inventory-reports';
import { formatDate, formatPeriod } from '@/lib/tally/format';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import { useKeys } from '../../core/keys';
import type { ScreenProps } from '../../core/screens';
import { filterOptions, ListPopup, type ListOption } from '../../ui/ListPopup';
import {
  chooseView,
  CompanyCaption,
  fa,
  fq,
  fr,
  pickOne,
  reportButtons,
  Spaced,
  tableExport,
  useReportKeys,
  useReportPeriod,
  useTableState,
  VTable,
  type VColumn,
  type VRow,
} from './common';
import { INVENTORY_EXCEPTIONS, INVENTORY_VIEWS } from './views';

export interface StockItemParams {
  stockItemId?: string;
  stockGroupId?: string;
  all?: boolean;
  godownId?: string;
  from?: string;
  to?: string;
}

/* ------------------------------------------------------------- picker ---- */

/** "Name of Item" prompt with the List of Stock Items (Enter picks, Alt+C creates). */
export function StockItemPicker({ onPick }: { onPick: (id: string) => void }) {
  const books = useBooks();
  const nav = useNav();
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState<string | null>(null);
  const options = useMemo<ListOption[]>(
    () =>
      sortedItems(books).map((i) => ({
        id: i.id,
        label: i.data.name,
        sub: i.data.groupId ? books.stockGroups.get(i.data.groupId)?.data.name : undefined,
      })),
    [books],
  );
  const filtered = useMemo(() => filterOptions(options, query), [options, query]);
  const current = filtered.find((o) => o.id === highlight) ?? filtered[0] ?? null;

  useKeys((k) => {
    const idx = current ? filtered.indexOf(current) : -1;
    switch (k.combo) {
      case 'Up':
        if (idx > 0) setHighlight(filtered[idx - 1]!.id);
        return true;
      case 'Down':
        if (idx < filtered.length - 1) setHighlight(filtered[idx + 1]!.id);
        return true;
      case 'PageDown':
        setHighlight(filtered[Math.min(filtered.length - 1, idx + 15)]?.id ?? null);
        return true;
      case 'PageUp':
        setHighlight(filtered[Math.max(0, idx - 15)]?.id ?? null);
        return true;
      case 'Enter':
        if (current) onPick(current.id);
        return true;
      case 'Alt+C':
        nav.push('stockItem.create');
        return true;
      case 'Backspace':
        setQuery((q) => q.slice(0, -1));
        setHighlight(null);
        return true;
    }
    // Space is not a "char" in the key dispatcher: type it into the name ("cotton pop").
    if (k.combo === 'Space' && !k.inInput && query) {
      setQuery((q) => `${q} `);
      setHighlight(null);
      return true;
    }
    if (k.char && !k.inInput) {
      setQuery((q) => q + k.char);
      setHighlight(null);
      return true;
    }
    return false;
  });

  return (
    <div className="t-pick" data-testid="t-item-pick">
      <div className="t-pick-prompt">
        <span className="t-label">Name of Item</span>
        <span className="t-colon">:</span>
        <span className="t-pick-query">{query}</span>
        <span className="t-caret" />
      </div>
      <ListPopup
        title="List of Stock Items"
        options={filtered}
        highlightId={current?.id ?? null}
        onPick={onPick}
        onHover={setHighlight}
        onCreate={() => nav.push('stockItem.create')}
      />
    </div>
  );
}

function useItemStep(stockItemId: string | undefined, go: (id: string) => void) {
  const books = useBooks();
  return (delta: number) => {
    if (!stockItemId) return;
    const list = sortedItems(books);
    const i = list.findIndex((x) => x.id === stockItemId);
    const next = list[i + delta];
    if (next) go(next.id);
  };
}

function pickGodown(
  app: ReturnType<typeof useTally>,
  books: ReturnType<typeof useBooks>,
  current: string | undefined,
) {
  const opts: ListOption[] = [
    { id: '__all__', label: '♦ All Godowns', special: true },
    ...[...books.godowns.values()]
      .sort((a, b) => a.data.name.localeCompare(b.data.name))
      .map((g) => ({ id: g.id, label: g.data.name })),
  ];
  return pickOne(app, 'List of Godowns', opts, current ?? '__all__').then((id) =>
    id === undefined ? undefined : id === '__all__' ? '' : id,
  );
}

/* ------------------------------------------------------------ monthly ---- */

export function StockItemMonthlyScreen({ params }: ScreenProps<StockItemParams>) {
  const nav = useNav();
  if (!params.stockItemId && !params.stockGroupId && !params.all) {
    return (
      <StockItemPicker onPick={(id) => nav.replace('report.stock-item', { ...params, stockItemId: id })} />
    );
  }
  return <MonthlyReport params={params} />;
}

function MonthlyReport({ params }: { params: StockItemParams }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useReportPeriod(params);
  const { from, to } = period;
  const [valuation, setValuation] = useState<Valuation>('default');
  const table = useTableState();
  const isGroup = !params.stockItemId;
  const itemIds = useMemo(
    () => (params.stockItemId ? [params.stockItemId] : itemsUnderGroup(books, params.stockGroupId ?? '')),
    [books, params.stockItemId, params.stockGroupId],
  );
  const m = useMemo(
    () => stockMonthly(books, itemIds, from, to, { godownId: params.godownId, valuation }),
    [books, itemIds, from, to, params.godownId, valuation],
  );
  const name = params.stockItemId
    ? (books.stockItems.get(params.stockItemId)?.data.name ?? '')
    : params.stockGroupId
      ? (books.stockGroups.get(params.stockGroupId)?.data.name ?? '')
      : 'All Items';
  const godownName = params.godownId ? books.godowns.get(params.godownId)?.data.name : undefined;

  const columns: VColumn[] = [
    { key: 'name', label: <Spaced>Particulars</Spaced>, exportLabel: 'Particulars' },
    { key: 'iQ', label: 'Quantity', group: 'Inwards', width: 140, rule: true },
    { key: 'iV', label: 'Value', group: 'Inwards', width: 130 },
    { key: 'uQ', label: 'Quantity', group: 'Outwards', width: 140, rule: true },
    { key: 'uV', label: 'Value', group: 'Outwards', width: 130 },
    { key: 'cQ', label: 'Quantity', group: 'Closing Balance', width: 140, rule: true },
    { key: 'cV', label: 'Value', group: 'Closing Balance', width: 130 },
  ];
  const q = (x: QtyValue) => (m.showQty ? fq(x.qty, m.unit, m.decimals) : '');
  const rows: VRow[] = [
    {
      key: 'opening',
      cells: { name: 'Opening Balance', cQ: q(m.opening), cV: fa(m.opening.value) },
      raw: { name: 'Opening Balance', cQ: m.opening.qty, cV: m.opening.value },
      italic: true,
      // Not a cursor line: like TallyPrime the cursor opens on the first month (Enter drills).
    },
    ...m.months.map<VRow>((mo) => ({
      key: mo.from,
      cells: {
        name: mo.label,
        iQ: q(mo.inwards),
        iV: fa(mo.inwards.value),
        uQ: q(mo.outwards),
        uV: fa(mo.outwards.value),
        cQ: q(mo.closing),
        cV: fa(mo.closing.value),
      },
      raw: {
        name: mo.label,
        iQ: mo.inwards.qty,
        iV: mo.inwards.value,
        uQ: mo.outwards.qty,
        uV: mo.outwards.value,
        cQ: mo.closing.qty,
        cV: mo.closing.value,
      },
      onEnter: () => {
        if (params.stockItemId)
          nav.push('report.stock-vouchers', {
            stockItemId: params.stockItemId,
            godownId: params.godownId,
            from: mo.from,
            to: mo.to,
          });
        else
          nav.push('report.stock-summary', {
            stockGroupId: params.stockGroupId || undefined,
            from: mo.from,
            to: mo.to,
          });
      },
    })),
  ];
  const totals = {
    name: <Spaced>Grand Total</Spaced>,
    iQ: q(m.inwards),
    iV: fa(m.inwards.value),
    uQ: q(m.outwards),
    uV: fa(m.outwards.value),
    cQ: q(m.closing),
    cV: fa(m.closing.value),
  };

  const step = useItemStep(params.stockItemId, (id) =>
    nav.replace('report.stock-item', { ...params, stockItemId: id }),
  );
  const pickValuation = () =>
    void pickOne(
      app,
      'Valuation Method',
      VALUATIONS.map((v) => ({ id: v.value, label: v.label })),
      valuation,
    ).then((id) => id && setValuation(id as Valuation));
  useReportKeys({
    F2: period.change,
    'Alt+F2': period.change,
    F4: () => {
      const opts = sortedItems(books).map((i) => ({ id: i.id, label: i.data.name }));
      void pickOne(app, 'List of Stock Items', opts, params.stockItemId).then(
        (id) =>
          id &&
          nav.replace('report.stock-item', {
            ...params,
            stockItemId: id,
            stockGroupId: undefined,
            all: undefined,
          }),
      );
    },
    F5: () =>
      void pickGodown(app, books, params.godownId).then(
        (g) => g !== undefined && nav.replace('report.stock-item', { ...params, godownId: g || undefined }),
      ),
    F8: pickValuation,
    'Ctrl+B': pickValuation,
    'Ctrl+H': () => chooseView(app, nav, 'Change View', INVENTORY_VIEWS, 'replace'),
    'Ctrl+J': () => chooseView(app, nav, 'Exception Reports', INVENTORY_EXCEPTIONS, 'push'),
    'Ctrl+L': () => app.notify('This view has no options to save.', 'info'),
    '+': () => step(1),
    '-': () => step(-1),
  });
  useButtons(
    reportButtons({
      f4: 'Stock Item',
      fkeys: [
        { key: 'F5', label: 'Godown' },
        { key: 'F8', label: 'Valuation' },
      ],
      basis: true,
      hiddenCount: table.hidden.flat().length,
      configure: false,
    }).filter((b) => b.key !== 'Ctrl+F' && b.key !== 'Alt+F'),
  );

  const periodText = formatPeriod(from, to);
  const sub = `${name}${godownName ? ` (${godownName})` : ''}`;
  useReportExport(() =>
    tableExport(
      `${isGroup ? 'Stock Group' : 'Stock Item'} Monthly Summary — ${sub}`,
      periodText,
      columns,
      rows,
      { ...totals, name: 'Grand Total' },
      {
        name: 'Grand Total',
        iQ: m.inwards.qty,
        iV: m.inwards.value,
        uQ: m.outwards.qty,
        uV: m.outwards.value,
        cQ: m.closing.qty,
        cV: m.closing.value,
      },
    ),
  );

  const max = Math.max(1, ...m.months.map((x) => Math.max(x.inwards.qty, x.outwards.qty)));
  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', height: '100%' }}
      data-testid="t-stock-item-monthly"
    >
      <div style={{ flex: 1, minHeight: 0 }}>
        <VTable
          columns={columns}
          rows={rows}
          totals={totals}
          state={table}
          captionRight={
            <CompanyCaption
              sub={sub}
              period={`${periodText}${valuation !== 'default' ? ` · ${valuationLabel(valuation)}` : ''}`}
            />
          }
          testId="t-inv-table"
        />
      </div>
      {m.showQty ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            gap: 6,
            height: 96,
            padding: '6px 10px 2px',
            borderTop: '1px solid var(--t-rule)',
            background: 'var(--t-panel-bg)',
          }}
          aria-hidden="true"
        >
          {m.months.map((mo) => (
            <div
              key={mo.from}
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                height: '100%',
              }}
            >
              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'flex-end',
                  gap: 2,
                  width: '100%',
                  justifyContent: 'center',
                }}
              >
                <div
                  title={`Inwards ${mo.inwards.qty}`}
                  style={{ width: '35%', height: `${(mo.inwards.qty / max) * 100}%`, background: '#d22' }}
                />
                <div
                  title={`Outwards ${mo.outwards.qty}`}
                  style={{ width: '35%', height: `${(mo.outwards.qty / max) * 100}%`, background: '#2a67b1' }}
                />
              </div>
              <div style={{ fontSize: 11 }}>{mo.label.slice(0, 3)}</div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------ vouchers ---- */

export function StockItemVouchersScreen({ params }: ScreenProps<StockItemParams>) {
  const nav = useNav();
  if (!params.stockItemId) {
    return (
      <StockItemPicker
        onPick={(id) => nav.replace('report.stock-vouchers', { ...params, stockItemId: id })}
      />
    );
  }
  return <VouchersReport params={params as StockItemParams & { stockItemId: string }} />;
}

function VouchersReport({ params }: { params: StockItemParams & { stockItemId: string } }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useReportPeriod(params);
  const { from, to } = period;
  const [valuation, setValuation] = useState<Valuation>('default');
  const table = useTableState();
  const r = useMemo(
    () => stockItemVouchers(books, params.stockItemId, from, to, { godownId: params.godownId, valuation }),
    [books, params.stockItemId, from, to, params.godownId, valuation],
  );
  const item = books.stockItems.get(params.stockItemId);
  const godownName = params.godownId ? books.godowns.get(params.godownId)?.data.name : undefined;
  const q = (x: QtyValue) => fq(x.qty, r.unit, r.decimals);

  const columns: VColumn[] = [
    // TallyPrime: Date / Vch Type / Vch No. captions regular, Particulars bold; the three
    // Inwards / Outwards / Closing blocks leave Particulars about a seventh of the width.
    { key: 'date', label: <span style={{ fontWeight: 400 }}>Date</span>, exportLabel: 'Date', width: 78 },
    { key: 'part', label: 'Particulars' },
    {
      key: 'type',
      label: <span style={{ fontWeight: 400 }}>Vch Type</span>,
      exportLabel: 'Vch Type',
      width: 104,
    },
    {
      key: 'no',
      label: <span style={{ fontWeight: 400 }}>Vch No.</span>,
      exportLabel: 'Vch No.',
      width: 64,
      align: 'right',
    },
    { key: 'iQ', label: 'Quantity', group: 'Inwards', width: 90, rule: true },
    { key: 'iR', label: 'Rate', group: 'Inwards', width: 60 },
    { key: 'iV', label: 'Value', group: 'Inwards', width: 96 },
    { key: 'uQ', label: 'Quantity', group: 'Outwards', width: 90, rule: true },
    { key: 'uR', label: 'Rate', group: 'Outwards', width: 60 },
    { key: 'uV', label: 'Value', group: 'Outwards', width: 96 },
    { key: 'cQ', label: 'Quantity', group: 'Closing', width: 90, rule: true },
    { key: 'cR', label: 'Rate', group: 'Closing', width: 60 },
    { key: 'cV', label: 'Value', group: 'Closing', width: 100 },
  ];
  const qvCells = (id: string, x: QtyValue, showRate = true) => ({
    [`${id}Q`]: q(x),
    [`${id}R`]: showRate && x.qty ? fr(x.rate) : '',
    [`${id}V`]: fa(x.value),
  });
  const qvRaw = (id: string, x: QtyValue) => ({ [`${id}Q`]: x.qty, [`${id}R`]: x.rate, [`${id}V`]: x.value });
  const rows: VRow[] = [
    {
      key: 'opening',
      cells: {
        date: formatDate(from),
        part: <b>Opening Balance</b>,
        ...qvCells('i', r.opening),
        ...qvCells('c', r.opening),
        cV: <b>{fa(r.opening.value)}</b>,
      },
      raw: {
        date: formatDate(from),
        part: 'Opening Balance',
        ...qvRaw('i', r.opening),
        ...qvRaw('c', r.opening),
      },
      // Not a cursor line: the cursor opens on the first voucher, where Enter opens it.
    },
    ...r.lines.map<VRow>((l, i) => ({
      key: `${l.voucherId}#${i}`,
      cells: {
        date: formatDate(l.date),
        part: <b>{l.particulars}</b>,
        type: <b>{l.voucherType}</b>,
        no: l.voucherNo,
        ...qvCells('i', l.inwards),
        ...qvCells('u', l.outwards),
        ...qvCells('c', l.closing),
        cV: <b>{fa(l.closing.value)}</b>,
      },
      raw: {
        date: formatDate(l.date),
        part: l.particulars,
        type: l.voucherType,
        no: l.voucherNo,
        ...qvRaw('i', l.inwards),
        ...qvRaw('u', l.outwards),
        ...qvRaw('c', l.closing),
      },
      onEnter: () => nav.push('voucher.entry', { voucherId: l.voucherId }),
    })),
  ];
  const label = `Totals as per '${valuationLabel(valuation)}' valuation :`;
  const totals = {
    date: <b>{label}</b>,
    ...qvCells('i', r.totalInwards),
    uQ: fq(r.totalOutwards.qty, r.unit, r.decimals) || `0 ${r.unit}`,
    uR: r.totalOutwards.qty ? fr(r.totalOutwards.rate) : '',
    uV: fa(r.totalOutwards.value),
    ...qvCells('c', r.closing),
  };

  const step = useItemStep(params.stockItemId, (id) =>
    nav.replace('report.stock-vouchers', { ...params, stockItemId: id }),
  );
  const pickValuation = () =>
    void pickOne(
      app,
      'Valuation Method',
      VALUATIONS.map((v) => ({ id: v.value, label: v.label })),
      valuation,
    ).then((id) => id && setValuation(id as Valuation));
  useReportKeys({
    F2: period.change,
    'Alt+F2': period.change,
    F4: () => {
      const opts = sortedItems(books).map((i) => ({ id: i.id, label: i.data.name }));
      void pickOne(app, 'List of Stock Items', opts, params.stockItemId).then(
        (id) => id && nav.replace('report.stock-vouchers', { ...params, stockItemId: id }),
      );
    },
    F5: () =>
      void pickGodown(app, books, params.godownId).then(
        (g) =>
          g !== undefined && nav.replace('report.stock-vouchers', { ...params, godownId: g || undefined }),
      ),
    F8: pickValuation,
    'Ctrl+B': pickValuation,
    'Ctrl+H': () => chooseView(app, nav, 'Change View', INVENTORY_VIEWS, 'replace'),
    'Ctrl+J': () => chooseView(app, nav, 'Exception Reports', INVENTORY_EXCEPTIONS, 'push'),
    'Ctrl+L': () => app.notify('This view has no options to save.', 'info'),
    '+': () => step(1),
    '-': () => step(-1),
  });
  useButtons(
    reportButtons({
      f4: 'Stock Item',
      fkeys: [
        { key: 'F5', label: 'Godown' },
        { key: 'F8', label: 'Valuation' },
      ],
      basis: true,
      hiddenCount: table.hidden.flat().length,
      configure: false,
    }).filter((b) => b.key !== 'Ctrl+F' && b.key !== 'Alt+F'),
  );

  const periodText = formatPeriod(from, to);
  useReportExport(() =>
    tableExport(
      `Stock Item Vouchers — ${item?.data.name ?? ''}${godownName ? ` (${godownName})` : ''}`,
      periodText,
      columns,
      rows,
      { ...totals, date: label },
      {
        date: label,
        ...qvRaw('i', r.totalInwards),
        ...qvRaw('u', r.totalOutwards),
        ...qvRaw('c', r.closing),
      },
    ),
  );

  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--t-panel-bg)' }}
      data-testid="t-stock-vouchers"
    >
      <div
        style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 8px', fontSize: '1.1em' }}
      >
        <span>
          Stock Item: <b data-testid="t-stock-item-name">{item?.data.name ?? ''}</b>
          {godownName ? (
            <span style={{ marginLeft: 12 }}>
              Godown: <b>{godownName}</b>
            </span>
          ) : null}
        </span>
        <b>{periodText}</b>
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>
        <VTable
          columns={columns}
          rows={rows}
          totals={totals}
          leftCols={4}
          state={table}
          emptyText=""
          testId="t-inv-table"
        />
      </div>
    </div>
  );
}
