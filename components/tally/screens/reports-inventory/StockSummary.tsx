'use client';

/**
 * Stock Summary (report.stock-summary {stockGroupId?}), Godown Summary
 * (report.godown-summary {godownId?}) and Stock Category Summary
 * (report.stock-category-summary {categoryId?}) — one tree report:
 *
 *   Particulars | [Opening] [Inwards] [Outwards] Closing Balance (Quantity / Rate / Value)
 *
 * Enter on a group/category/godown drills into it; on an item opens the Stock Item
 * Monthly Summary. Alt+F1 / Alt+F5 detailed, Shift+Enter expands one line,
 * F4 picks the group (godown / category), F5 item-wise, F6 monthly, F7 profit,
 * F8 valuation, F9 orders, F12 columns.
 */
import { useMemo, useState } from 'react';
import {
  godownList,
  pendingOrderQty,
  stockSummary,
  categorySummary,
  valuationLabel,
  VALUATIONS,
  type ItemPeriod,
  type QtyValue,
  type StockLine,
  type Valuation,
} from '@/lib/tally/engine/inventory-reports';
import { formatMonth, formatPeriod, monthsOfPeriod, round2 } from '@/lib/tally/format';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import type { ScreenProps } from '../../core/screens';
import { changePeriod } from '../../ui/Dialogs';
import type { ListOption } from '../../ui/ListPopup';
import {
  applyFilter,
  chooseView,
  CompanyCaption,
  configure,
  fa,
  filterText,
  fq,
  fr,
  isFilterActive,
  NO_FILTER,
  passes,
  pickOne,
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
} from './common';
import { INVENTORY_EXCEPTIONS, INVENTORY_VIEWS } from './views';

export type TreeMode = 'stock' | 'godown' | 'category';

export interface TreeParams {
  stockGroupId?: string;
  godownId?: string;
  categoryId?: string;
  from?: string;
  to?: string;
}

interface TreeView {
  opening: boolean;
  inwards: boolean;
  outwards: boolean;
  closing: boolean;
  detailed: boolean;
  itemWise: boolean;
  showProfit: boolean;
  showOrders: boolean;
  hideZero: boolean;
  valuation: Valuation;
}

const DEFAULT_VIEW: TreeView = {
  opening: false,
  inwards: false,
  outwards: false,
  closing: true,
  detailed: false,
  itemWise: false,
  showProfit: false,
  showOrders: false,
  hideZero: false,
  valuation: 'default',
};

/** A compared column added with Alt+C / Alt+N: closing balance for another period or godown. */
interface ExtraColumn {
  from: string;
  to: string;
  label: string;
  godownId?: string;
}

const CONFIG_FIELDS = [
  { key: 'opening', label: 'Show Opening Balance' },
  { key: 'inwards', label: 'Show Inwards' },
  { key: 'outwards', label: 'Show Outwards' },
  { key: 'closing', label: 'Show Closing Balance' },
  { key: 'detailed', label: 'Show detailed (expand all groups)' },
  { key: 'itemWise', label: 'Show stock items only (item-wise)' },
  { key: 'showProfit', label: 'Show gross profit on outwards' },
  { key: 'showOrders', label: 'Show pending orders' },
  { key: 'hideZero', label: 'Hide items with zero balance' },
] as const;

function lineName(l: StockLine) {
  return l.name;
}

export function StockTreeScreen({ params, mode }: ScreenProps<TreeParams> & { mode: TreeMode }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useReportPeriod(params);
  const { from, to } = period;
  const [view, setView, saveView] = useSavedView<TreeView>(`inv-${mode}`, {
    ...DEFAULT_VIEW,
    detailed: mode === 'godown' && Boolean(params.godownId),
  });
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [filter, setFilter] = useState<ReportFilter>(NO_FILTER);
  const table = useTableState();
  const godownListMode = mode === 'godown' && !params.godownId;

  const result = useMemo(() => {
    if (godownListMode) {
      const gl = godownList(books, { from, to, valuation: view.valuation });
      return {
        lines: gl.lines.map<StockLine>((g) => ({ ...g, kind: 'godown' })),
        total: { ...gl.total, kind: 'godown', level: 0 } as StockLine,
      };
    }
    if (mode === 'category') {
      return categorySummary(books, {
        from,
        to,
        categoryId: params.categoryId,
        valuation: view.valuation,
        expandAll: view.detailed,
        expanded,
        hideZero: view.hideZero,
      });
    }
    return stockSummary(books, {
      from,
      to,
      stockGroupId: params.stockGroupId,
      godownId: mode === 'godown' ? params.godownId : undefined,
      valuation: view.valuation,
      itemWise: view.itemWise,
      expandAll: view.detailed,
      expanded,
      hideZero: view.hideZero,
    });
  }, [
    books,
    from,
    to,
    mode,
    params.stockGroupId,
    params.godownId,
    params.categoryId,
    view.valuation,
    view.itemWise,
    view.detailed,
    view.hideZero,
    expanded,
    godownListMode,
  ]);

  const orders = useMemo(
    () =>
      view.showOrders
        ? { po: pendingOrderQty(books, 'purchase', to), so: pendingOrderQty(books, 'sales', to) }
        : null,
    [books, to, view.showOrders],
  );

  /* ------------------------------- extra columns (Alt+C / Alt+A / Alt+D / Alt+N) */
  const [extra, setExtra] = useState<ExtraColumn[]>([]);
  const extraData = useMemo(() => {
    if (godownListMode || !extra.length) return [];
    return extra.map((c) => {
      const res =
        mode === 'category'
          ? categorySummary(books, {
              from: c.from,
              to: c.to,
              categoryId: params.categoryId,
              valuation: view.valuation,
              expandAll: view.detailed,
              expanded,
            })
          : stockSummary(books, {
              from: c.from,
              to: c.to,
              stockGroupId: params.stockGroupId,
              godownId: c.godownId ?? (mode === 'godown' ? params.godownId : undefined),
              valuation: view.valuation,
              itemWise: view.itemWise,
              expandAll: view.detailed,
              expanded,
            });
      const byKey = new Map(res.lines.map((l) => [`${l.kind}:${l.id}`, l]));
      return { byKey, total: res.total };
    });
  }, [
    books,
    extra,
    godownListMode,
    mode,
    params.categoryId,
    params.stockGroupId,
    params.godownId,
    view.valuation,
    view.detailed,
    view.itemWise,
    expanded,
  ]);

  /* ---------------------------------------------------------- columns */
  const columns = useMemo<VColumn[]>(() => {
    const groups =
      [view.opening, view.inwards, view.outwards, view.closing].filter(Boolean).length +
      (view.showProfit ? 1 : 0) +
      (view.showOrders ? 1 : 0);
    const wide = groups + extra.length <= 2;
    const q = wide ? 130 : 96;
    const r = wide ? 90 : 66;
    const v = wide ? 130 : 102;
    const cols: VColumn[] = [
      { key: 'name', label: <Spaced>Particulars</Spaced>, exportLabel: 'Particulars' },
    ];
    const grp = (id: string, title: string) => {
      cols.push(
        { key: `${id}Q`, label: 'Quantity', group: title, width: q, rule: true },
        { key: `${id}R`, label: 'Rate', group: title, width: r, italic: true },
        { key: `${id}V`, label: 'Value', group: title, width: v },
      );
    };
    if (view.opening) grp('o', 'Opening Balance');
    if (view.inwards) grp('i', 'Inwards');
    if (view.outwards) grp('u', 'Outwards');
    if (view.closing || groups === 0) grp('c', 'Closing Balance');
    if (view.showProfit) {
      cols.push(
        { key: 'cons', label: 'Consumption', group: 'Gross Profit', width: v, rule: true },
        { key: 'gp', label: 'Gross Profit', group: 'Gross Profit', width: v },
        { key: 'perc', label: 'Perc %', group: 'Gross Profit', width: 64 },
      );
    }
    if (view.showOrders) {
      cols.push(
        { key: 'po', label: 'Purc. Orders', group: 'Orders Pending', width: q, rule: true },
        { key: 'so', label: 'Sales Orders', group: 'Orders Pending', width: q },
        { key: 'nett', label: 'Nett Available', group: 'Orders Pending', width: q },
      );
    }
    const xq = extra.length > 3 ? 84 : q;
    const xv = extra.length > 3 ? 96 : v;
    extra.forEach((c, i) => {
      cols.push(
        { key: `x${i}Q`, label: 'Quantity', group: c.label, width: xq, rule: true },
        { key: `x${i}V`, label: 'Value', group: c.label, width: xv },
      );
    });
    return cols;
  }, [view.opening, view.inwards, view.outwards, view.closing, view.showProfit, view.showOrders, extra]);

  /* ------------------------------------------------------------- rows */
  const fill = (
    l:
      | StockLine
      | { kind: string; showQty: boolean; unit: string; decimals: number; data: ItemPeriod; id: string },
    isTotal = false,
  ) => {
    const cells: Record<string, string> = {};
    const raw: Record<string, number | null> = {};
    const put = (id: string, x: QtyValue) => {
      cells[`${id}Q`] = l.showQty ? fq(x.qty, l.unit, l.decimals) : '';
      cells[`${id}R`] = l.kind === 'item' && x.qty ? fr(x.rate) : '';
      cells[`${id}V`] = fa(x.value);
      raw[`${id}Q`] = l.showQty ? x.qty : null;
      raw[`${id}R`] = l.kind === 'item' ? x.rate : null;
      raw[`${id}V`] = x.value;
    };
    const d = l.data;
    put('o', d.opening);
    put('i', d.inwards);
    put('u', d.outwards);
    put('c', d.closing);
    cells.cons = fa(d.consumption);
    cells.gp = fa(d.grossProfit);
    const perc = d.outwards.value ? round2((d.grossProfit * 100) / d.outwards.value) : 0;
    cells.perc = perc ? `${perc.toFixed(2)}` : '';
    raw.cons = d.consumption;
    raw.gp = d.grossProfit;
    raw.perc = perc;
    if (orders && l.kind === 'item') {
      const po = orders.po.get(l.id) ?? 0;
      const so = orders.so.get(l.id) ?? 0;
      cells.po = fq(po, l.unit, l.decimals);
      cells.so = fq(so, l.unit, l.decimals);
      cells.nett = fq(d.closing.qty + po - so, l.unit, l.decimals);
      raw.po = po;
      raw.so = so;
      raw.nett = d.closing.qty + po - so;
    }
    extraData.forEach((x, i) => {
      const e = isTotal ? x.total : x.byKey.get(`${l.kind}:${l.id}`);
      if (!e) return;
      cells[`x${i}Q`] = e.showQty ? fq(e.data.closing.qty, e.unit, e.decimals) : '';
      cells[`x${i}V`] = fa(e.data.closing.value);
      raw[`x${i}Q`] = e.showQty ? e.data.closing.qty : null;
      raw[`x${i}V`] = e.data.closing.value;
    });
    return { cells, raw };
  };

  const drillParams = { from, to };
  const openLine = (l: StockLine) => {
    if (l.kind === 'item') {
      nav.push('report.stock-item', {
        stockItemId: l.id,
        godownId: mode === 'godown' ? params.godownId : undefined,
        ...drillParams,
      });
    } else if (l.kind === 'group') {
      if (mode === 'godown')
        nav.push('report.godown-summary', { godownId: params.godownId, stockGroupId: l.id, ...drillParams });
      else nav.push('report.stock-summary', { stockGroupId: l.id, ...drillParams });
    } else if (l.kind === 'category')
      nav.push('report.stock-category-summary', { categoryId: l.id, ...drillParams });
    else if (l.kind === 'godown') nav.push('report.godown-summary', { godownId: l.id, ...drillParams });
  };

  const filterOn = isFilterActive(filter);
  const rows = useMemo<VRow[]>(() => {
    const out: VRow[] = [];
    for (const l of result.lines) {
      if (filterOn && !passes(filter, lineName(l), l.data.closing.value)) continue;
      const { cells, raw } = fill(l);
      const isNode = l.kind !== 'item';
      out.push({
        key: `${l.kind}:${l.id}`,
        cells: { ...cells, name: l.name },
        raw: { ...raw, name: l.name },
        level: l.level,
        bold: isNode,
        italic: !isNode && l.level > 0,
        onEnter: () => openLine(l),
      });
    }
    return out;
    // fill/openLine read only values listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, filter, filterOn, orders, extraData, from, to, mode, params.godownId]);

  const totalFill = fill(result.total, true);
  const totals = { ...totalFill.cells, name: <Spaced>Grand Total</Spaced> };

  /* ---------------------------------------------------------- captions */
  const subtitle =
    mode === 'godown'
      ? params.godownId
        ? books.godowns.get(params.godownId)?.data.name
        : 'All Godowns'
      : mode === 'category'
        ? params.categoryId
          ? books.stockCategories.get(params.categoryId)?.data.name
          : undefined
        : params.stockGroupId
          ? books.stockGroups.get(params.stockGroupId)?.data.name
          : undefined;
  const title =
    mode === 'godown'
      ? 'Godown Summary'
      : mode === 'category'
        ? 'Stock Category Summary'
        : params.stockGroupId
          ? 'Stock Group Summary'
          : 'Stock Summary';

  /* ------------------------------------------------------------ actions */
  const pickContext = () => {
    if (mode === 'stock') {
      const opts: ListOption[] = [
        { id: '__primary__', label: '♦ Primary', special: true },
        ...[...books.stockGroups.values()]
          .sort((a, b) => a.data.name.localeCompare(b.data.name))
          .map((g) => ({ id: g.id, label: g.data.name })),
      ];
      void pickOne(app, 'List of Stock Groups', opts, params.stockGroupId ?? '__primary__').then((id) => {
        if (!id) return;
        nav.replace('report.stock-summary', {
          ...params,
          stockGroupId: id === '__primary__' ? undefined : id,
        });
      });
    } else if (mode === 'godown') {
      const opts: ListOption[] = [
        { id: '__all__', label: '♦ All Godowns', special: true },
        ...[...books.godowns.values()]
          .sort((a, b) => a.data.name.localeCompare(b.data.name))
          .map((g) => ({ id: g.id, label: g.data.name })),
      ];
      void pickOne(app, 'List of Godowns', opts, params.godownId ?? '__all__').then((id) => {
        if (!id) return;
        nav.replace('report.godown-summary', { ...params, godownId: id === '__all__' ? undefined : id });
      });
    } else {
      const opts: ListOption[] = [
        { id: '__all__', label: '♦ All Categories', special: true },
        ...[...books.stockCategories.values()]
          .sort((a, b) => a.data.name.localeCompare(b.data.name))
          .map((g) => ({ id: g.id, label: g.data.name })),
      ];
      void pickOne(app, 'List of Stock Categories', opts, params.categoryId ?? '__all__').then((id) => {
        if (!id) return;
        nav.replace('report.stock-category-summary', {
          ...params,
          categoryId: id === '__all__' ? undefined : id,
        });
      });
    }
  };

  const pickValuation = () => {
    void pickOne(
      app,
      'Valuation Method',
      VALUATIONS.map((v) => ({ id: v.value, label: v.label })),
      view.valuation,
    ).then((id) => id && setView({ ...view, valuation: id as Valuation }));
  };

  const monthly = (row: VRow | null) => {
    const [kind, id] = (row?.key ?? '').split(':');
    if (kind === 'item')
      nav.push('report.stock-item', { stockItemId: id, godownId: params.godownId, from, to });
    else if (kind === 'group') nav.push('report.stock-item', { stockGroupId: id, from, to });
    else if (mode === 'stock')
      nav.push('report.stock-item', {
        stockGroupId: params.stockGroupId ?? '',
        all: !params.stockGroupId,
        from,
        to,
      });
  };

  const newColumn = () => {
    void changePeriod(app, from, to).then(
      (p) => p && setExtra([...extra, { from: p.from, to: p.to, label: formatPeriod(p.from, p.to) }]),
    );
  };
  const extraOptions = (): ListOption[] => extra.map((c, i) => ({ id: String(i), label: c.label }));
  const alterColumn = () => {
    void pickOne(app, 'Alter Column', extraOptions()).then((id) => {
      if (id === undefined) return;
      const i = Number(id);
      const c = extra[i]!;
      void changePeriod(app, c.from, c.to).then(
        (p) =>
          p &&
          setExtra(
            extra.map((x, j) =>
              j === i
                ? { ...x, from: p.from, to: p.to, label: x.godownId ? x.label : formatPeriod(p.from, p.to) }
                : x,
            ),
          ),
      );
    });
  };
  const deleteColumn = () => {
    void pickOne(app, 'Delete Column', [
      { id: '__all__', label: '♦ All Columns', special: true },
      ...extraOptions(),
    ]).then((id) => {
      if (id === undefined) return;
      setExtra(id === '__all__' ? [] : extra.filter((_, j) => j !== Number(id)));
    });
  };
  const autoColumn = () => {
    const opts: ListOption[] = [
      { id: 'monthly', label: 'Monthly' },
      { id: 'quarterly', label: 'Quarterly' },
      { id: 'half', label: 'Half-Yearly' },
    ];
    if (books.godowns.size > 1 && mode !== 'godown')
      opts.push({ id: 'godowns', label: 'Godowns / Locations' });
    void pickOne(app, 'Auto Repeat Columns', opts).then((id) => {
      if (!id) return;
      if (id === 'godowns') {
        setExtra(
          [...books.godowns.values()]
            .sort((a, b) => a.data.name.localeCompare(b.data.name))
            .map((g) => ({ from, to, godownId: g.id, label: g.data.name })),
        );
        return;
      }
      const months = monthsOfPeriod(from, to);
      const size = id === 'monthly' ? 1 : id === 'quarterly' ? 3 : 6;
      const cols: ExtraColumn[] = [];
      for (let i = 0; i < months.length; i += size) {
        const chunk = months.slice(i, i + size);
        const first = chunk[0]!;
        const last = chunk[chunk.length - 1]!;
        cols.push({
          from: first.from,
          to: last.to,
          label:
            size === 1 ? formatMonth(first.from) : `${formatMonth(first.from)} to ${formatMonth(last.from)}`,
        });
      }
      setExtra(cols);
    });
  };

  const openFilter = () => {
    void applyFilter(app, filter, 'Closing value').then((f) => f && setFilter(f));
  };

  useReportKeys({
    F2: period.change,
    'Alt+F2': period.change,
    F4: pickContext,
    F5: mode !== 'stock' || godownListMode ? undefined : () => setView({ ...view, itemWise: !view.itemWise }),
    F7: godownListMode ? undefined : () => setView({ ...view, showProfit: !view.showProfit }),
    F8: pickValuation,
    F9: godownListMode ? undefined : () => setView({ ...view, showOrders: !view.showOrders }),
    'Alt+F1': () => setView({ ...view, detailed: !view.detailed }),
    'Alt+F5': () => setView({ ...view, detailed: !view.detailed }),
    'Ctrl+B': pickValuation,
    'Ctrl+H': () => chooseView(app, nav, 'Change View', INVENTORY_VIEWS, 'replace'),
    'Ctrl+J': () => chooseView(app, nav, 'Exception Reports', INVENTORY_EXCEPTIONS, 'push'),
    'Ctrl+L': () =>
      app.notify(saveView() ? 'View saved.' : 'Could not save the view in this browser.', 'success'),
    'Ctrl+F': openFilter,
    'Alt+F': filterOn ? openFilter : undefined,
    F12: () => {
      void configure(
        app,
        'Configuration',
        [...CONFIG_FIELDS],
        view as unknown as Record<string, boolean>,
      ).then((v) => v && setView({ ...view, ...v }));
    },
    'Alt+C': godownListMode ? undefined : newColumn,
    'Alt+A': extra.length ? alterColumn : undefined,
    'Alt+D': extra.length ? deleteColumn : undefined,
    'Alt+N': godownListMode ? undefined : autoColumn,
  });

  const onTableKey = (combo: string, row: VRow | null) => {
    if (combo === 'F6') {
      if (godownListMode) return true;
      monthly(row);
      return true;
    }
    if (combo === 'Shift+Enter' && row) {
      const [kind, id] = row.key.split(':');
      if (kind === 'item' || !id) return true;
      const next = new Set(expanded);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      setExpanded(next);
      return true;
    }
    return false;
  };

  const hiddenCount = table.hidden.flat().length;
  useButtons(
    reportButtons({
      f4: mode === 'stock' ? 'Stock Group' : mode === 'godown' ? 'Godown' : 'Stock Category',
      fkeys: [
        { key: 'F5', label: 'Stock Item-wise', disabled: mode !== 'stock' },
        { key: 'F6', label: 'Monthly', disabled: godownListMode },
        { key: 'F7', label: 'Show Profit', disabled: godownListMode },
        { key: 'F8', label: 'Valuation' },
        { key: 'F9', label: 'Orders', disabled: godownListMode },
        { key: 'Alt+F5', label: view.detailed ? 'Condensed' : 'Detailed' },
      ],
      basis: true,
      filterActive: filterOn,
      hiddenCount,
      extra: [
        { key: 'Alt+C', label: 'New Column', disabled: godownListMode },
        { key: 'Alt+A', label: 'Alter Column', disabled: !extra.length },
        { key: 'Alt+D', label: 'Delete Column', disabled: !extra.length },
        { key: 'Alt+N', label: 'Auto Column', disabled: godownListMode },
      ],
    }),
  );

  const periodText = formatPeriod(from, to);
  useReportExport(() =>
    tableExport(
      `${title}${subtitle ? ` — ${subtitle}` : ''}`,
      `${periodText}${view.valuation !== 'default' ? ` · ${valuationLabel(view.valuation)}` : ''}`,
      columns,
      rows,
      { ...totalFill.cells, name: 'Grand Total' },
      { ...totalFill.raw, name: 'Grand Total' },
    ),
  );

  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', height: '100%' }}
      data-testid={`t-${mode === 'stock' ? 'stock-summary' : mode === 'godown' ? 'godown-summary' : 'category-summary'}`}
    >
      {filterOn || view.valuation !== 'default' ? (
        <div
          className="t-inv-note"
          style={{ padding: '2px 8px', fontStyle: 'italic', background: 'var(--t-panel-bg)' }}
        >
          {filterOn ? `Filter: ${filterText(filter, 'Closing value')}` : ''}
          {filterOn && view.valuation !== 'default' ? ' · ' : ''}
          {view.valuation !== 'default' ? `Valuation: ${valuationLabel(view.valuation)}` : ''}
        </div>
      ) : null}
      <div style={{ flex: 1, minHeight: 0 }}>
        <VTable
          columns={columns}
          rows={rows}
          totals={totals}
          state={table}
          captionRight={<CompanyCaption sub={subtitle} period={periodText} />}
          onKey={onTableKey}
          emptyText={godownListMode ? 'No godowns.' : 'No stock items.'}
          testId="t-inv-table"
        />
      </div>
    </div>
  );
}

export function StockSummaryScreen(props: ScreenProps<TreeParams>) {
  return <StockTreeScreen {...props} mode="stock" />;
}

export function GodownSummaryScreen(props: ScreenProps<TreeParams>) {
  return <StockTreeScreen {...props} mode="godown" />;
}

export function CategorySummaryScreen(props: ScreenProps<TreeParams>) {
  return <StockTreeScreen {...props} mode="category" />;
}
