'use client';

/**
 * GSTR-9 (annual return) for the financial year of the report period:
 *
 *   report.gstr9 {section?, from?, to?}
 *
 *   (no section)   Pt II tables 4 / 5, Pt III 6 / 7 / 8, Pt IV 9 (tax payable vs paid),
 *                  Pt VI 17 / 18 (HSN summaries)
 *   section=<row>  the vouchers behind a row (Enter → voucher)
 *   section='9'    Table 9 in the form's own columns
 */
import { useMemo, useState } from 'react';
import { gstr9, type G9Row, type Gstr9 } from '@/lib/tally/engine/gst-returns';
import { formatDate, formatPeriod, round2 } from '@/lib/tally/format';
import { useBooks, useButtons, useList, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import type { ScreenProps } from '../../core/screens';
import {
  applyFilter,
  AMT,
  chooseView,
  CompanyCaption,
  fa,
  filterText,
  GST_REPORT_VIEWS,
  isFilterActive,
  NO_FILTER,
  passes,
  reportButtons,
  Spaced,
  tableExport,
  useFyPeriod,
  useReportKeys,
  useTableState,
  VTable,
  type ReportFilter,
  type VColumn,
  type VRow,
} from './shared';

interface Params {
  section?: string;
  from?: string;
  to?: string;
}

const COLS: VColumn[] = [
  { key: 'name', label: <Spaced>Particulars</Spaced>, exportLabel: 'Particulars' },
  { key: 'taxable', label: 'Taxable Value', width: AMT + 16, rule: true },
  { key: 'cgst', label: 'Central Tax', width: AMT },
  { key: 'sgst', label: 'State Tax / UT Tax', width: AMT },
  { key: 'igst', label: 'Integrated Tax', width: AMT },
  { key: 'cess', label: 'Cess', width: 90 },
];

function fyLabel(from: string): string {
  const y = Number(from.slice(0, 4));
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}

export function titleOfGstr9(p: Params): string {
  if (!p.section) return 'GSTR-9';
  if (p.section === '9') return 'GSTR-9 — Table 9: Tax Paid';
  return `GSTR-9 — Table ${p.section.replace(/[a-z]+$/, '')}`;
}

export function Gstr9Screen({ params }: ScreenProps<Params>) {
  const books = useBooks();
  const portal = useList('gstPortal');
  const period = useFyPeriod(params);
  const { from, to } = period;
  const g = useMemo(() => gstr9(books, from, to, portal), [books, from, to, portal]);
  if (params.section === '9') return <Table9View g={g} period={period} />;
  const row = params.section
    ? g.parts.flatMap((p) => p.rows).find((r) => r.id === params.section)
    : undefined;
  if (row) return <RowVouchers row={row} period={period} />;
  return <Gstr9Summary g={g} period={period} />;
}

function useG9Chrome(
  period: ReturnType<typeof useFyPeriod>,
  hidden: number,
  filter?: { value: ReportFilter; set: (f: ReportFilter) => void },
) {
  const app = useTally();
  const nav = useNav();
  const openFilter = filter
    ? () => void applyFilter(app, filter.value, 'Taxable value').then((f) => f && filter.set(f))
    : undefined;
  useReportKeys({
    F2: period.change,
    'Alt+F2': period.change,
    'Ctrl+H': () =>
      chooseView(
        app,
        nav,
        'Change View',
        GST_REPORT_VIEWS.filter((v) => v.screen !== 'report.gstr9'),
        'replace',
      ),
    'Ctrl+L': () => app.notify('This view has no options to save.', 'info'),
    'Ctrl+F': openFilter,
    'Alt+F': filter && isFilterActive(filter.value) ? openFilter : undefined,
  });
  useButtons(
    reportButtons({
      configure: false,
      exceptions: false,
      filterActive: Boolean(filter && isFilterActive(filter.value)),
      hiddenCount: hidden,
    }).filter((b) => filter || (b.key !== 'Ctrl+F' && b.key !== 'Alt+F')),
  );
}

function amountCells(r: { taxable: number | null; cgst: number; sgst: number; igst: number; cess: number }) {
  return {
    cells: {
      taxable: r.taxable === null ? '' : fa(r.taxable),
      cgst: fa(r.cgst),
      sgst: fa(r.sgst),
      igst: fa(r.igst),
      cess: fa(r.cess),
    },
    raw: { taxable: r.taxable, cgst: r.cgst, sgst: r.sgst, igst: r.igst, cess: r.cess },
  };
}

/* ---------------------------------------------------------------- summary */

function Gstr9Summary({ g, period }: { g: Gstr9; period: ReturnType<typeof useFyPeriod> }) {
  const nav = useNav();
  const books = useBooks();
  const table = useTableState();
  const { from, to } = period;
  const rows = useMemo<VRow[]>(() => {
    const out: VRow[] = [];
    const drill = (r: G9Row) =>
      r.docs.length ? () => nav.push('report.gstr9', { section: r.id, from, to }) : undefined;
    g.parts.forEach((part, pi) => {
      out.push({ key: `part-${part.id}`, cells: { name: part.title }, bold: true, ruleAbove: pi > 0 });
      for (const r of part.rows) {
        if (r.header && r.level === 0) {
          out.push({
            key: `h-${r.id}`,
            level: 0,
            bold: true,
            cells: { name: r.label },
            raw: { name: r.label },
          });
          continue;
        }
        const a = amountCells(r);
        const subtotal = /^(4H|4M|4N|5G|5L|5M|5N|6I|6N|6O|7I|7J)$/.test(r.id);
        out.push({
          key: r.id,
          level: r.level,
          bold: subtotal,
          cells: { name: r.note ? `${r.label}  (${r.note})` : r.label, ...(r.header ? {} : a.cells) },
          raw: { name: r.label, ...(r.header ? {} : a.raw) },
          onEnter: drill(r),
          selectable: true,
        });
      }
    });
    // Pt IV — Table 9 per head (payable / cash / ITC); Enter → the full table.
    const t9 = () => nav.push('report.gstr9', { section: '9', from, to });
    const byHead = (f: (p: Gstr9['table9'][number]) => number) => {
      const h = (k: string) => g.table9.find((p) => p.head === k)!;
      return { cgst: f(h('cgst')), sgst: f(h('sgst')), igst: f(h('igst')), cess: f(h('cess')) };
    };
    out.push({
      key: 'part-IV',
      cells: { name: 'Pt. IV Details of tax paid as declared in returns filed during the financial year' },
      bold: true,
      ruleAbove: true,
    });
    out.push({
      key: 'h-9',
      bold: true,
      cells: { name: '9 Details of tax paid as declared in returns filed during the financial year' },
      onEnter: t9,
    });
    const t9row = (
      key: string,
      name: string,
      v: { cgst: number; sgst: number; igst: number; cess: number },
      bold = false,
    ) => {
      const a = amountCells({ taxable: null, ...v });
      out.push({ key, level: 1, bold, cells: { name, ...a.cells }, raw: { name, ...a.raw }, onEnter: t9 });
    };
    t9row(
      '9-payable',
      'Tax Payable',
      byHead((p) => p.payable),
      true,
    );
    t9row(
      '9-cash',
      'Paid through Cash',
      byHead((p) => p.cash),
    );
    t9row(
      '9-itc',
      'Paid through ITC',
      byHead((p) => round2(p.byIgst + p.byCgst + p.bySgst + p.byCess)),
    );
    // Pt VI — HSN summaries.
    const hsnTot = (list: Gstr9['hsnOutward']) => ({
      taxable: round2(list.reduce((s, h) => s + h.taxable, 0)),
      cgst: round2(list.reduce((s, h) => s + h.cgst, 0)),
      sgst: round2(list.reduce((s, h) => s + h.sgst, 0)),
      igst: round2(list.reduce((s, h) => s + h.igst, 0)),
      cess: round2(list.reduce((s, h) => s + h.cess, 0)),
    });
    out.push({ key: 'part-VI', cells: { name: 'Pt. VI Other Information' }, bold: true, ruleAbove: true });
    const hsnRow = (
      key: string,
      name: string,
      direction: 'outward' | 'inward',
      list: Gstr9['hsnOutward'],
    ) => {
      const a = amountCells(hsnTot(list));
      out.push({
        key,
        level: 1,
        cells: { name: `${name}  (${list.length} HSN/SAC)`, ...a.cells },
        raw: { name, ...a.raw },
        onEnter: () => nav.push('report.gst-hsn', { direction, from, to }),
      });
    };
    hsnRow('17', '17 HSN Wise Summary of outward supplies', 'outward', g.hsnOutward);
    hsnRow('18', '18 HSN Wise Summary of Inward supplies', 'inward', g.hsnInward);
    return out;
  }, [g, nav, from, to]);

  useG9Chrome(period, table.hidden.flat().length);
  const periodText = formatPeriod(from, to);
  useReportExport(() => tableExport(`GSTR-9 (FY ${fyLabel(from)})`, periodText, COLS, rows));
  return (
    <div className="t-agst-screen" data-testid="t-gstr9">
      {!books.data.features.gst ? (
        <div className="t-agst-warn">GST is not enabled for this company (F11: Features).</div>
      ) : null}
      <div className="t-agst-body">
        <VTable
          columns={COLS}
          rows={rows}
          state={table}
          captionLeft={
            <span>
              GSTIN/UIN: <b>{books.data.gstin || 'Not specified'}</b>
              <br />
              Financial Year: <b>{fyLabel(from)}</b>
            </span>
          }
          captionRight={<CompanyCaption sub="GSTR-9 Annual Return" period={periodText} />}
          testId="t-gstr9-table"
        />
      </div>
    </div>
  );
}

/* --------------------------------------------------------- row vouchers -- */

function RowVouchers({ row, period }: { row: G9Row; period: ReturnType<typeof useFyPeriod> }) {
  const nav = useNav();
  const table = useTableState();
  const [filter, setFilter] = useState<ReportFilter>(NO_FILTER);
  const { from, to } = period;
  const columns: VColumn[] = [
    { key: 'date', label: 'Date', width: 82 },
    { key: 'name', label: 'Particulars' },
    { key: 'gstin', label: 'GSTIN/UIN', width: 150 },
    { key: 'type', label: 'Vch Type', width: 104 },
    { key: 'no', label: 'Vch No.', width: 64, align: 'right' },
    ...COLS.slice(1),
  ];
  const { rows, totals } = useMemo(() => {
    const out: VRow[] = [];
    const t = { taxable: 0, cgst: 0, sgst: 0, igst: 0, cess: 0 };
    row.docs.forEach((d, i) => {
      if (!passes(filter, `${d.doc.partyName} ${d.doc.number} ${d.doc.gstin}`, d.taxable)) return;
      const v = {
        taxable: d.sign * d.taxable,
        cgst: d.sign * d.cgst,
        sgst: d.sign * d.sgst,
        igst: d.sign * d.igst,
        cess: d.sign * d.cess,
      };
      t.taxable += v.taxable;
      t.cgst += v.cgst;
      t.sgst += v.sgst;
      t.igst += v.igst;
      t.cess += v.cess;
      const a = amountCells({ ...v, taxable: row.taxable === null ? null : v.taxable });
      const base = {
        date: formatDate(d.doc.date),
        name: d.doc.partyName,
        gstin: d.doc.gstin,
        type: d.doc.voucherType,
        no: d.doc.number,
      };
      out.push({
        key: `${d.doc.voucherId}#${i}`,
        cells: { ...base, ...a.cells },
        raw: { ...base, ...a.raw },
        onEnter: () => nav.push('voucher.entry', { voucherId: d.doc.voucherId }),
      });
    });
    return { rows: out, totals: t };
  }, [row, filter, nav]);
  const ta = amountCells({
    taxable: row.taxable === null ? null : round2(totals.taxable),
    cgst: round2(totals.cgst),
    sgst: round2(totals.sgst),
    igst: round2(totals.igst),
    cess: round2(totals.cess),
  });
  const footer = { date: <Spaced>Total</Spaced>, ...ta.cells };
  useG9Chrome(period, table.hidden.flat().length, { value: filter, set: setFilter });
  const periodText = formatPeriod(from, to);
  useReportExport(() =>
    tableExport(
      `GSTR-9 — ${row.label}`,
      periodText,
      columns,
      rows,
      { ...footer, date: 'Total' },
      { date: 'Total', ...ta.raw },
    ),
  );
  return (
    <div className="t-agst-screen" data-testid="t-gstr9-vouchers">
      {isFilterActive(filter) ? (
        <div className="t-agst-warn">Filter: {filterText(filter, 'Taxable value')}</div>
      ) : null}
      <div className="t-agst-body">
        <VTable
          columns={columns}
          rows={rows}
          totals={footer}
          leftCols={5}
          state={table}
          captionLeft={<b>{row.label}</b>}
          captionRight={<CompanyCaption sub="GSTR-9" period={periodText} />}
          emptyText="No vouchers."
          testId="t-gstr9-table"
        />
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- table 9 -- */

function Table9View({ g, period }: { g: Gstr9; period: ReturnType<typeof useFyPeriod> }) {
  const table = useTableState();
  const { from, to } = period;
  const columns: VColumn[] = [
    { key: 'name', label: 'Description' },
    { key: 'payable', label: 'Tax Payable', width: 120, rule: true },
    { key: 'cash', label: 'Paid through cash', width: 120, rule: true },
    { key: 'byCgst', label: 'Central Tax', group: 'Paid through ITC', width: 104, rule: true },
    { key: 'bySgst', label: 'State Tax / UT Tax', group: 'Paid through ITC', width: 104 },
    { key: 'byIgst', label: 'Integrated Tax', group: 'Paid through ITC', width: 104 },
    { key: 'byCess', label: 'Cess', group: 'Paid through ITC', width: 84 },
  ];
  const rows: VRow[] = g.table9.map((p) => ({
    key: p.head,
    cells: {
      name: p.label,
      payable: fa(p.payable),
      cash: fa(p.cash),
      byCgst: fa(p.byCgst),
      bySgst: fa(p.bySgst),
      byIgst: fa(p.byIgst),
      byCess: fa(p.byCess),
    },
    raw: {
      name: p.label,
      payable: p.payable,
      cash: p.cash,
      byCgst: p.byCgst,
      bySgst: p.bySgst,
      byIgst: p.byIgst,
      byCess: p.byCess,
    },
    selectable: true,
  }));
  const sum = (k: 'payable' | 'cash' | 'byCgst' | 'bySgst' | 'byIgst' | 'byCess') =>
    round2(g.table9.reduce((s, p) => s + p[k], 0));
  const footer = {
    name: <Spaced>Total</Spaced>,
    payable: fa(sum('payable')),
    cash: fa(sum('cash')),
    byCgst: fa(sum('byCgst')),
    bySgst: fa(sum('bySgst')),
    byIgst: fa(sum('byIgst')),
    byCess: fa(sum('byCess')),
  };
  useG9Chrome(period, table.hidden.flat().length);
  const periodText = formatPeriod(from, to);
  useReportExport(() =>
    tableExport('GSTR-9 — 9 Details of tax paid', periodText, columns, rows, { ...footer, name: 'Total' }),
  );
  return (
    <div className="t-agst-screen" data-testid="t-gstr9-table9">
      <div className="t-agst-body">
        <VTable
          columns={columns}
          rows={rows}
          totals={footer}
          state={table}
          captionRight={
            <CompanyCaption
              sub="9 Details of tax paid as declared in returns filed during the financial year"
              period={periodText}
            />
          }
          testId="t-gstr9-table"
        />
      </div>
    </div>
  );
}
