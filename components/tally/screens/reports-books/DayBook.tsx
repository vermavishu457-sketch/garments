'use client';

/**
 * Day Book (SPEC §3.14) and the voucher lists built on it: a register's month
 * drill-down (report.register-vouchers) and the exception registers (Optional /
 * Cancelled / Post-Dated vouchers, Voucher Verification).
 *
 * Columns: Date, Particulars, Vch Type, Vch No., Debit Amount / Inwards Qty,
 * Credit Amount / Outwards Qty. Enter alters the voucher; Alt+F1 / Alt+F5 toggle
 * the detailed view (ledger lines under each voucher).
 */
import { useMemo, useState, type ReactNode } from 'react';
import { formatAmount, formatDate } from '@/lib/tally/format';
import type { ISODate, TallyRecord } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import { useKeys } from '../../core/keys';
import type { Column } from '../../ui/Report';
import {
  cancelVouchers,
  deleteVouchers,
  handleLineKeys,
  periodText,
  pickFromList,
  ReportHead,
  readView,
  saveView,
  useLineState,
  usePeriodKeys,
  useReportQuit,
  voucherButtons,
  type PickOption,
} from './common';
import { describeFilter, isFilterActive, openFilter, openYesNo, type TextFilter } from './dialogs';
import { openExceptionReports } from './Exceptions';
import {
  dayBookLine,
  registerFilter,
  registerTitle,
  voucherDetailLines,
  voucherFilterFn,
  VOUCHER_FILTER_TITLES,
  type DayBookLine,
  type RegisterBase,
  type VoucherFilter,
} from './logic';
import { exportRows, VirtualTable, type VRow } from './VirtualTable';

export interface VoucherListParams {
  from?: ISODate;
  to?: ISODate;
  voucherTypeId?: string;
  base?: RegisterBase;
  filter?: VoucherFilter;
}

type Mode = 'daybook' | 'register' | 'exception';

interface View {
  detailed: boolean;
  narration: boolean;
  inventory: boolean;
  billWise: boolean;
  stripe: boolean;
  showOptional: boolean;
  showCancelled: boolean;
}

const DEFAULT_VIEW: View = {
  detailed: false,
  narration: false,
  inventory: true,
  billWise: false,
  stripe: false,
  showOptional: false,
  showCancelled: true,
};

const COLUMNS: Column[] = [
  // TallyPrime: Date, Vch Type and Vch No. captions are regular; Particulars and the amounts bold.
  { key: 'date', label: <span className="t-rb-th-plain">Date</span>, width: 86, align: 'right' },
  { key: 'part', label: 'Particulars' },
  { key: 'type', label: <span className="t-rb-th-plain">Vch Type</span>, width: 150 },
  { key: 'no', label: <span className="t-rb-th-plain">Vch No.</span>, width: 120, align: 'right' },
  { key: 'dr', label: 'Debit Amount', sub: 'Inwards Qty', width: 140, align: 'right' },
  { key: 'cr', label: 'Credit Amount', sub: 'Outwards Qty', width: 140, align: 'right' },
];

export function DayBook({ params }: { params: VoucherListParams }) {
  return <VoucherList params={params} mode="daybook" />;
}

export function RegisterVouchers({ params }: { params: VoucherListParams }) {
  return <VoucherList params={params} mode="register" />;
}

export function ExceptionVouchers({ params }: { params: VoucherListParams }) {
  return <VoucherList params={params} mode="exception" />;
}

function VoucherList({ params, mode }: { params: VoucherListParams; mode: Mode }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const viewId = `report.${mode}`;
  const filterKind: VoucherFilter | undefined =
    mode === 'exception' ? (params.filter ?? 'optional') : undefined;

  const [view, setView] = useState<View>(() =>
    readView(viewId, {
      ...DEFAULT_VIEW,
      showOptional: mode === 'exception',
    }),
  );
  const [period, setPeriod] = useState<{ from: ISODate; to: ISODate }>(() => {
    if (mode === 'daybook') {
      const from = params.from ?? app.date;
      return { from, to: params.to ?? from };
    }
    if (mode === 'register') return { from: params.from ?? app.period.from, to: params.to ?? app.period.to };
    const last = books.vouchers[books.vouchers.length - 1]?.data.date ?? app.period.to;
    return {
      from: books.booksFrom < app.period.from ? books.booksFrom : app.period.from,
      to: last > app.period.to ? last : app.period.to,
    };
  });
  const [typeId, setTypeId] = useState<string | null>(
    mode === 'daybook' ? (params.voucherTypeId ?? null) : null,
  );
  const [filter, setFilter] = useState<TextFilter | null>(null);
  const lines = useLineState();

  /* ---------------------------------------------------------------- data */

  const baseLines = useMemo<DayBookLine[]>(() => {
    const keepRegister =
      mode === 'register'
        ? registerFilter(books, { base: params.base, voucherTypeId: params.voucherTypeId })
        : null;
    const keepException = filterKind ? voucherFilterFn(books, filterKind) : null;
    const optionalWanted = view.showOptional || filterKind === 'optional' || params.base === 'Optional';
    const cancelledWanted = view.showCancelled || filterKind === 'cancelled';
    const out: DayBookLine[] = [];
    const list = books.vouchers;
    // Vouchers are date-sorted: binary search the first one in the period.
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid]!.data.date < period.from) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < list.length; i++) {
      const v = list[i]!;
      if (v.data.date > period.to) break;
      if (keepRegister && !keepRegister(v)) continue;
      if (keepException && !keepException(v)) continue;
      if (typeId && v.data.voucherTypeId !== typeId) continue;
      if (v.data.isOptional && !optionalWanted) continue;
      if (v.data.isCancelled && !cancelledWanted) continue;
      out.push(dayBookLine(books, v));
    }
    return out;
  }, [
    books,
    mode,
    params.base,
    params.voucherTypeId,
    filterKind,
    view.showOptional,
    view.showCancelled,
    period.from,
    period.to,
    typeId,
  ]);

  const shownLines = useMemo(() => {
    let out = baseLines;
    if (lines.hidden.size) out = out.filter((l) => !lines.hidden.has(l.voucherId));
    if (isFilterActive(filter)) {
      const q = filter.text.trim().toLowerCase();
      out = out.filter((l) => {
        const amt = Math.max(l.debit, l.credit);
        if (filter.min !== null && amt < filter.min) return false;
        if (filter.max !== null && amt > filter.max) return false;
        if (!q) return true;
        return (
          l.particulars.toLowerCase().includes(q) ||
          l.number.toLowerCase().includes(q) ||
          l.typeName.toLowerCase().includes(q) ||
          l.narration.toLowerCase().includes(q)
        );
      });
    }
    return out;
  }, [baseLines, lines.hidden, filter]);

  const rows = useMemo<VRow[]>(() => {
    const out: VRow[] = [];
    for (const l of shownLines) {
      // Detailed view: a blank line between voucher blocks, like TallyPrime (tools).
      if (view.detailed && out.length)
        out.push({ key: `${l.voucherId}#gap`, cells: {}, className: 't-rb-gap' });
      // Enter / double-click → onOpen below (no per-row closures over nav: it changes on every push).
      // Cells are built on first read: with 20k vouchers only the rows scrolled into view ever are.
      out.push(new DayBookRow(l));
      if (view.detailed || (view.narration && l.narration)) {
        const v = books.voucherById.get(l.voucherId);
        if (!v || l.cancelled) continue;
        const details = view.detailed
          ? voucherDetailLines(books, v, {
              inventory: view.inventory,
              billWise: view.billWise,
              narration: view.narration,
              skipEntryId: l.particularsEntryId,
            })
          : [{ type: 'narration' as const, name: l.narration, text: '' }];
        details.forEach((d, i) => {
          out.push({
            key: `${l.voucherId}#${i}`,
            cells: {
              part:
                d.type === 'narration' ? (
                  <span className="t-rb-narr">{d.name}</span>
                ) : (
                  <div className={`t-rb-dl is-${d.type}`}>
                    <span className="t-rb-dl-name">{d.name}</span>
                    <span className="t-rb-dl-text">{d.text}</span>
                  </div>
                ),
            },
            text: { part: d.text ? `${d.name}  ${d.text}` : d.name },
          });
        });
      }
    }
    return out;
  }, [shownLines, view.detailed, view.narration, view.inventory, view.billWise, books]);

  /* ------------------------------------------------------------- captions */

  const typeName = typeId ? books.voucherTypes.get(typeId)?.data.name : undefined;
  let heading: string;
  let sub: string | undefined;
  if (mode === 'daybook') {
    heading = 'Day Book';
    sub = typeName ? `Voucher Type: ${typeName}` : undefined;
  } else if (mode === 'register') {
    heading = registerTitle(books, { base: params.base, voucherTypeId: params.voucherTypeId });
    sub = 'Voucher Register';
  } else {
    heading = VOUCHER_FILTER_TITLES[filterKind ?? 'optional'];
  }
  if (isFilterActive(filter)) sub = `${sub ? `${sub} · ` : ''}Filtered: ${describeFilter(filter)}`;

  useReportExport(() => ({
    title: heading,
    subtitle: periodText(period.from, period.to),
    columns: ['Date', 'Particulars', 'Vch Type', 'Vch No.', 'Debit Amount', 'Credit Amount'],
    rows: exportRows(COLUMNS, rows),
  }));

  /* ---------------------------------------------------------------- keys */

  usePeriodKeys(period, (p) => setPeriod(p), mode === 'daybook' ? 'day' : 'period');
  useReportQuit(() => {
    if (lines.marked.size) {
      lines.clearMarks();
      return true;
    }
    if (isFilterActive(filter)) {
      setFilter(null);
      return true;
    }
    return false;
  });

  const typeOptions = (): PickOption[] => {
    const used = new Set(books.vouchers.map((v) => v.data.voucherTypeId));
    const types = [...books.voucherTypes.values()]
      .filter((t) => t.data.isActive || used.has(t.id))
      .sort((a, b) => a.data.name.localeCompare(b.data.name));
    return [
      { id: '__all__', label: 'All Vouchers', special: true },
      ...types.map((t) => ({ id: t.id, label: t.data.name })),
    ];
  };

  const configure = async () => {
    const v = await openYesNo<View>(
      app,
      'Configuration',
      [
        { key: 'narration', label: 'Show Narrations' },
        { key: 'detailed', label: 'Show in Detailed format' },
        { key: 'inventory', label: 'Show Inventory details' },
        { key: 'billWise', label: 'Show Bill-wise details' },
        { key: 'stripe', label: 'Enable Stripe View' },
      ],
      view,
    );
    if (v) setView(v);
  };

  const basis = async () => {
    const v = await openYesNo<View>(
      app,
      'Basis of Values',
      [
        { key: 'showOptional', label: 'Include Optional vouchers' },
        { key: 'showCancelled', label: 'Include Cancelled vouchers' },
      ],
      view,
    );
    if (v) setView(v);
  };

  const changeView = async () => {
    const options: PickOption[] = [
      { id: 'toggle', label: view.detailed ? 'Condensed' : 'Detailed', hint: 'Alt+F1' },
      { id: 'daybook', label: 'Day Book' },
      { id: 'statistics', label: 'Statistics' },
      { id: 'cash-bank', label: 'Cash/Bank Book(s)' },
      { id: 'exceptions', label: 'Exception Reports', hint: 'Ctrl+J' },
      { id: 'sales', label: 'Sales Register' },
      { id: 'purchase', label: 'Purchase Register' },
      { id: 'payment', label: 'Payment Register' },
      { id: 'receipt', label: 'Receipt Register' },
      { id: 'journal', label: 'Journal Register' },
    ];
    const id = await pickFromList(app, {
      heading: 'Change View',
      company: app.company?.data.name,
      listTitle: 'List of Views',
      options,
    });
    const reg: Record<string, string> = {
      sales: 'Sales',
      purchase: 'Purchase',
      payment: 'Payment',
      receipt: 'Receipt',
      journal: 'Journal',
    };
    if (id === 'toggle') setView((s) => ({ ...s, detailed: !s.detailed }));
    else if (id === 'daybook') nav.replace('report.daybook', { from: period.from, to: period.to });
    else if (id === 'statistics') nav.push('report.statistics');
    else if (id === 'cash-bank') nav.push('report.cash-bank');
    else if (id === 'exceptions') void openExceptionReports(app, nav, 'daybook');
    else if (id && reg[id]) nav.push('report.register', { base: reg[id] });
  };

  useKeys((k) => {
    if (k.inInput) return false;
    switch (k.combo) {
      case 'F4':
        void pickFromList(app, {
          heading: 'Change Voucher Type',
          company: app.company?.data.name,
          listTitle: 'List of Voucher Types',
          options: typeOptions(),
          initialId: typeId ?? '__all__',
        }).then((id) => {
          if (id) setTypeId(id === '__all__' ? null : id);
        });
        return true;
      case 'Alt+F1':
      case 'Alt+F5':
        setView((s) => ({ ...s, detailed: !s.detailed }));
        return true;
      case 'Ctrl+J':
        void openExceptionReports(app, nav, 'daybook');
        return true;
      case 'Ctrl+B':
        void basis();
        return true;
      case 'Ctrl+H':
        void changeView();
        return true;
      case 'Ctrl+L':
        saveView(app, viewId, view);
        return true;
      case 'Ctrl+F':
      case 'Alt+F':
      case 'Alt+F12': // range filter of TallyPrime ≤ 2.1 / ERP 9
      case 'Ctrl+F12': // value filter of TallyPrime ≤ 2.1 / ERP 9
        void openFilter(app, filter).then((f) => {
          if (f) setFilter(isFilterActive(f) ? f : null);
        });
        return true;
      case 'F12':
        void configure();
        return true;
      case 'F7':
      case 'F8':
        return true; // Show Profit / Columnar: not available in Day Book
    }
    return false;
  });

  const onRowKey = (combo: string, row: VRow | null): boolean => {
    const id = row?.key ?? null;
    const targets = lines.marked.size ? [...lines.marked] : id ? [id] : [];
    const v: TallyRecord<'voucher'> | undefined = id ? books.voucherById.get(id) : undefined;
    switch (combo) {
      case 'Ctrl+Enter':
        if (id) nav.push('voucher.entry', { voucherId: id });
        return true;
      case 'Alt+D':
        void deleteVouchers(app, targets).then((ok) => ok && lines.clearMarks());
        return true;
      case 'Alt+X':
        void cancelVouchers(app, targets).then((ok) => ok && lines.clearMarks());
        return true;
      case 'Alt+A': {
        const p: Record<string, unknown> = { date: v?.data.date ?? period.to };
        if (v) p.voucherTypeId = v.data.voucherTypeId;
        else if (typeId) p.voucherTypeId = typeId;
        else if (params.voucherTypeId) p.voucherTypeId = params.voucherTypeId;
        else if (params.base && params.base !== 'Optional') p.base = params.base;
        nav.push('voucher.entry', p);
        return true;
      }
      case 'Alt+2':
        if (id) nav.push('voucher.entry', { duplicateOf: id });
        return true;
      case 'Alt+I':
        if (id) nav.push('voucher.entry', { insertBefore: id });
        return true;
    }
    return handleLineKeys(combo, id, lines, () => shownLines.map((l) => l.voucherId));
  };

  useButtons([
    { key: 'F2', label: mode === 'daybook' ? 'Date' : 'Period' },
    { key: 'F3', label: 'Company' },
    { key: 'F4', label: 'Voucher Type', disabled: mode !== 'daybook' },
    { key: '-', label: '' },
    { key: 'F5', label: '', disabled: true },
    { key: 'F6', label: '', disabled: true },
    { key: 'F7', label: 'Show Profit', disabled: true },
    { key: 'F8', label: 'Columnar', disabled: true },
    { key: 'F9', label: '', disabled: true },
    { key: 'F10', label: '', disabled: true },
    { key: '-', label: '' },
    { key: 'Ctrl+B', label: 'Basis of Values' },
    { key: 'Ctrl+H', label: 'Change View' },
    { key: 'Ctrl+J', label: 'Exception Reports' },
    { key: 'Ctrl+L', label: 'Save View' },
    { key: '-', label: '' },
    { key: 'Ctrl+F', label: 'Apply Filter' },
    { key: 'Alt+F', label: 'Filter Details', disabled: !isFilterActive(filter) },
    { key: 'F12', label: 'Configure' },
    ...voucherButtons({ hasRow: shownLines.length > 0, hidden: lines.hiddenCount }),
  ]);

  const empty =
    mode === 'daybook'
      ? `No vouchers ${period.from === period.to ? `on ${formatDate(period.from)}` : 'in this period'}. Press F2 to change the date or Alt+F2 for a period.`
      : 'No vouchers in this period. Press F2 to change the period.';

  return (
    <div className="t-rb-screen" data-testid={mode === 'daybook' ? 't-daybook' : `t-${mode}-vouchers`}>
      <VirtualTable
        columns={COLUMNS}
        rows={rows}
        marked={lines.marked}
        onToggleMark={lines.toggleMark}
        onKey={onRowKey}
        stripe={view.stripe}
        headerTop={<ReportHead title={heading} sub={sub} right={periodText(period.from, period.to)} />}
        emptyText={empty}
        testId="t-daybook-table"
        onOpen={(row) => nav.push('voucher.entry', { voucherId: row.key })}
      />
    </div>
  );
}

/** A Day Book row whose cells / export text are made when first read (VRow-compatible). */
class DayBookRow implements VRow {
  readonly key: string;
  readonly focusable = true;
  private madeCells?: Record<string, ReactNode>;
  private madeText?: Record<string, string | number | null>;

  constructor(private readonly line: DayBookLine) {
    this.key = line.voucherId;
  }

  get cells(): Record<string, ReactNode> {
    const l = this.line;
    return (this.madeCells ??= {
      date: formatDate(l.date),
      part: particularsCell(l),
      type: <span className="t-rb-type">{l.typeName}</span>,
      no: l.number,
      dr: l.debit ? (
        <span className="t-rb-amt">{formatAmount(l.debit)}</span>
      ) : (
        <span className="t-rb-qty">{l.inQty}</span>
      ),
      cr: l.credit ? (
        <span className="t-rb-amt">{formatAmount(l.credit)}</span>
      ) : (
        <span className="t-rb-qty">{l.outQty}</span>
      ),
    });
  }

  get text(): Record<string, string | number | null> {
    const l = this.line;
    return (this.madeText ??= {
      date: formatDate(l.date),
      part: l.cancelled ? '(cancelled)' : l.particulars,
      type: l.typeName,
      no: l.number,
      dr: l.debit || l.inQty || null,
      cr: l.credit || l.outQty || null,
    });
  }
}

function particularsCell(l: DayBookLine): ReactNode {
  if (l.cancelled) return <span className="t-rb-cancel">(cancelled)</span>;
  return (
    <>
      <span className="t-rb-part">{l.particulars}</span>
      {l.optional ? <span className="t-rb-tag">(Optional)</span> : null}
      {l.postDated ? <span className="t-rb-tag">(Post-Dated)</span> : null}
    </>
  );
}
