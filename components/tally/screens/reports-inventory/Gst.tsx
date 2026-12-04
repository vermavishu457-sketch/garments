'use client';

/**
 * Statutory reports:
 *   report.gstr1 {section?}      GSTR-1 return summary → section (invoice list / nil matrix /
 *                                document summary / uncertain / not relevant) → voucher
 *   report.gstr3b {section?}     GSTR-3B (3.1, 3.2, 4, 5, 6.1 payment) → documents → voucher
 *   report.gst-hsn {direction?, hsn?}  HSN/SAC summary (outward / inward) → vouchers of one HSN
 */
import { useMemo, useState } from 'react';
import {
  gstr1,
  gstr3b,
  GSTR1_LABELS,
  hsnSummary,
  hsnVouchers,
  type GstDirection,
  type GstDoc,
  type Gstr1SectionId,
  type Gstr3bRowId,
  type SectionDoc,
} from '@/lib/tally/engine/gst-reports';
import { formatAmount, formatDate, formatPeriod, round2 } from '@/lib/tally/format';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import type { ScreenProps } from '../../core/screens';
import {
  applyFilter,
  chooseView,
  CompanyCaption,
  fa,
  filterText,
  fq,
  isFilterActive,
  NO_FILTER,
  passes,
  reportButtons,
  Spaced,
  tableExport,
  useReportKeys,
  useReportPeriod,
  useTableState,
  VTable,
  type ReportFilter,
  type VColumn,
  type VRow,
} from './common';
import { GST_EXCEPTIONS, GST_VIEWS } from './views';
import { exportReturnJson } from '../gst-filing/actions';

interface GstParams {
  section?: string;
  from?: string;
  to?: string;
}

const AMT = 108;

function useGstKeys(
  period: ReturnType<typeof useReportPeriod>,
  filter: ReportFilter | null,
  setFilter: ((f: ReportFilter) => void) | null,
  extra: Record<string, (() => void) | undefined> = {},
) {
  const app = useTally();
  const nav = useNav();
  const openFilter =
    filter && setFilter
      ? () => void applyFilter(app, filter, 'Taxable value').then((f) => f && setFilter(f))
      : undefined;
  useReportKeys({
    F2: period.change,
    'Alt+F2': period.change,
    'Ctrl+H': () => chooseView(app, nav, 'Change View', GST_VIEWS, 'replace'),
    'Ctrl+J': () => chooseView(app, nav, 'Exception Reports', GST_EXCEPTIONS, 'push'),
    'Ctrl+L': () => app.notify('This view has no options to save.', 'info'),
    'Ctrl+F': openFilter,
    'Alt+F': filter && isFilterActive(filter) ? openFilter : undefined,
    ...extra,
  });
}

function gstButtons(opts: {
  filterActive?: boolean;
  filter?: boolean;
  hiddenCount: number;
  fkeys?: Parameters<typeof reportButtons>[0]['fkeys'];
}) {
  return reportButtons({
    fkeys: opts.fkeys,
    filterActive: opts.filterActive,
    hiddenCount: opts.hiddenCount,
    configure: false,
  }).filter((b) => opts.filter !== false || (b.key !== 'Ctrl+F' && b.key !== 'Alt+F'));
}

const TAX_COLS = (count: boolean): VColumn[] => [
  ...(count ? [{ key: 'count', label: 'Voucher Count', width: 90, rule: true } satisfies VColumn] : []),
  { key: 'taxable', label: 'Taxable Amount', width: AMT + 12, rule: !count },
  { key: 'igst', label: 'IGST', width: AMT },
  { key: 'cgst', label: 'CGST', width: AMT },
  { key: 'sgst', label: 'SGST/UTGST', width: AMT },
  { key: 'cess', label: 'Cess', width: 80 },
  { key: 'tax', label: 'Tax Amount', width: AMT },
];

function amounts(t: {
  taxable: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  tax: number;
}) {
  return {
    cells: {
      taxable: fa(t.taxable),
      igst: fa(t.igst),
      cgst: fa(t.cgst),
      sgst: fa(t.sgst),
      cess: fa(t.cess),
      tax: fa(t.tax),
    },
    raw: { taxable: t.taxable, igst: t.igst, cgst: t.cgst, sgst: t.sgst, cess: t.cess, tax: t.tax },
  };
}

/* -------------------------------------------------------- document list -- */

function DocListView({
  title,
  docs,
  from,
  to,
  showIssues,
  period,
  testId,
}: {
  title: string;
  docs: SectionDoc[];
  from: string;
  to: string;
  showIssues?: boolean;
  period: ReturnType<typeof useReportPeriod>;
  testId: string;
}) {
  const nav = useNav();
  const [filter, setFilter] = useState<ReportFilter>(NO_FILTER);
  const table = useTableState();
  const columns: VColumn[] = [
    { key: 'date', label: 'Date', width: 82 },
    { key: 'party', label: 'Particulars' },
    { key: 'gstin', label: 'GSTIN/UIN', width: 150 },
    { key: 'type', label: 'Vch Type', width: 104 },
    { key: 'no', label: 'Vch No.', width: 70, align: 'right' },
    ...TAX_COLS(false),
    { key: 'inv', label: 'Invoice Amount', width: AMT + 8 },
    ...(showIssues
      ? [
          {
            key: 'issue',
            label: 'Correction needed',
            width: 260,
            align: 'left',
            rule: true,
          } satisfies VColumn,
        ]
      : []),
  ];
  const rows = useMemo<VRow[]>(
    () =>
      docs
        .filter((d) => passes(filter, `${d.doc.partyName} ${d.doc.number} ${d.doc.gstin}`, d.taxable))
        .map((d, i) => {
          const a = amounts(d);
          return {
            key: `${d.doc.voucherId}#${i}`,
            cells: {
              date: formatDate(d.doc.date),
              party: d.doc.partyName,
              gstin: d.doc.gstin,
              type: d.doc.voucherType,
              no: d.doc.number,
              ...a.cells,
              inv: fa(d.invoiceValue),
              issue: d.doc.issues.join('; '),
            },
            raw: {
              date: formatDate(d.doc.date),
              party: d.doc.partyName,
              gstin: d.doc.gstin,
              type: d.doc.voucherType,
              no: d.doc.number,
              ...a.raw,
              inv: d.invoiceValue,
              issue: d.doc.issues.join('; '),
            },
            onEnter: () => nav.push('voucher.entry', { voucherId: d.doc.voucherId }),
          };
        }),
    [docs, filter, nav],
  );
  const sum = (k: 'taxable' | 'igst' | 'cgst' | 'sgst' | 'cess' | 'tax' | 'invoiceValue') =>
    round2(
      docs
        .filter((d) => passes(filter, `${d.doc.partyName} ${d.doc.number} ${d.doc.gstin}`, d.taxable))
        .reduce((s, d) => s + d[k], 0),
    );
  const totalsRaw = {
    taxable: sum('taxable'),
    igst: sum('igst'),
    cgst: sum('cgst'),
    sgst: sum('sgst'),
    cess: sum('cess'),
    tax: sum('tax'),
    inv: sum('invoiceValue'),
  };
  const totals = {
    date: <Spaced>Total</Spaced>,
    taxable: fa(totalsRaw.taxable),
    igst: fa(totalsRaw.igst),
    cgst: fa(totalsRaw.cgst),
    sgst: fa(totalsRaw.sgst),
    cess: fa(totalsRaw.cess),
    tax: fa(totalsRaw.tax),
    inv: fa(totalsRaw.inv),
  };
  useGstKeys(period, filter, setFilter);
  useButtons(gstButtons({ filterActive: isFilterActive(filter), hiddenCount: table.hidden.flat().length }));
  const periodText = formatPeriod(from, to);
  useReportExport(() =>
    tableExport(
      title,
      periodText,
      columns,
      rows,
      { ...totals, date: 'Total' },
      { date: 'Total', ...totalsRaw },
    ),
  );
  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--t-panel-bg)' }}
      data-testid={testId}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 8px' }}>
        <b>{title}</b>
        <span>{periodText}</span>
      </div>
      {isFilterActive(filter) ? (
        <div style={{ padding: '0 8px 2px', fontStyle: 'italic' }}>
          Filter: {filterText(filter, 'Taxable value')}
        </div>
      ) : null}
      <div style={{ flex: 1, minHeight: 0 }}>
        <VTable
          columns={columns}
          rows={rows}
          totals={totals}
          leftCols={5}
          state={table}
          emptyText="No vouchers."
          testId="t-gst-table"
        />
      </div>
    </div>
  );
}

function asSectionDocs(docs: GstDoc[]): SectionDoc[] {
  return docs.map((doc) => {
    const sign: 1 | -1 = doc.direction === 'outward' && doc.note === 'credit' ? -1 : 1;
    return {
      doc,
      sign,
      taxable: sign * doc.taxable,
      igst: sign * doc.igst,
      cgst: sign * doc.cgst,
      sgst: sign * doc.sgst,
      cess: sign * doc.cess,
      tax: sign * doc.tax,
      invoiceValue: sign * doc.invoiceValue,
    };
  });
}

/* ---------------------------------------------------------------- GSTR-1 -- */

export function Gstr1Screen({ params }: ScreenProps<GstParams>) {
  const books = useBooks();
  const period = useReportPeriod(params);
  const { from, to } = period;
  const r = useMemo(() => gstr1(books, from, to), [books, from, to]);
  const section = params.section;
  if (section === 'nil') return <NilView r={r} period={period} />;
  if (section === 'docs') return <DocSummaryView r={r} period={period} />;
  if (section === 'not-relevant') return <NotRelevantView ids={r.notRelevantIds} period={period} />;
  if (section === 'uncertain') {
    return (
      <DocListView
        title="Uncertain Transactions (Corrections needed)"
        docs={asSectionDocs(r.uncertain)}
        from={from}
        to={to}
        showIssues
        period={period}
        testId="t-gstr1-section"
      />
    );
  }
  if (section === 'included') {
    const docs = r.sections
      .filter((s) => s.id !== 'nil' && s.id !== 'hsn' && s.id !== 'docs')
      .flatMap((s) => s.docs);
    return (
      <DocListView
        title="Included in Return"
        docs={docs}
        from={from}
        to={to}
        period={period}
        testId="t-gstr1-section"
      />
    );
  }
  const sec = r.sections.find((s) => s.id === section);
  if (sec)
    return (
      <DocListView
        title={sec.label}
        docs={sec.docs}
        from={from}
        to={to}
        period={period}
        testId="t-gstr1-section"
      />
    );
  return <Gstr1Summary r={r} period={period} />;
}

function Gstr1Summary({
  r,
  period,
}: {
  r: ReturnType<typeof gstr1>;
  period: ReturnType<typeof useReportPeriod>;
}) {
  const nav = useNav();
  const books = useBooks();
  const table = useTableState();
  const { from, to } = period;
  const drill = { from, to };
  const columns: VColumn[] = [
    { key: 'name', label: <Spaced>Particulars</Spaced>, exportLabel: 'Particulars' },
    ...TAX_COLS(true),
    { key: 'inv', label: 'Invoice Amount', width: AMT + 12 },
  ];
  const rows: VRow[] = [];
  rows.push({ key: 'h-sum', cells: { name: 'Returns Summary' }, bold: true });
  const stat = (key: string, label: string, n: number, section?: string) =>
    rows.push({
      key,
      level: 1,
      cells: { name: label, count: String(n) },
      raw: { name: label, count: n },
      onEnter: section ? () => nav.push('report.gstr1', { section, ...drill }) : undefined,
      selectable: true,
    });
  stat('s-total', 'Total number of vouchers for the period', r.stats.total);
  stat('s-incl', 'Included in Return', r.stats.included, 'included');
  stat('s-nr', 'Not relevant for this Return', r.stats.notRelevant, 'not-relevant');
  stat('s-unc', 'Uncertain Transactions (Corrections needed)', r.stats.uncertain, 'uncertain');
  rows.push({ key: 'gap1', cells: {} });
  rows.push({ key: 'h-tab', cells: { name: 'Return View' }, bold: true });
  for (const s of r.sections) {
    if (s.id === 'hsn' || s.id === 'docs') continue;
    const a = amounts(s.totals);
    rows.push({
      key: `sec-${s.id}`,
      level: 1,
      cells: { name: s.label, count: String(s.totals.count), ...a.cells, inv: fa(s.totals.invoiceValue) },
      raw: { name: s.label, count: s.totals.count, ...a.raw, inv: s.totals.invoiceValue },
      onEnter: () => nav.push('report.gstr1', { section: s.id, ...drill }),
    });
  }
  const t = amounts(r.total);
  rows.push({
    key: 'total',
    cells: { name: 'Total', count: String(r.total.count), ...t.cells, inv: fa(r.total.invoiceValue) },
    raw: { name: 'Total', count: r.total.count, ...t.raw, inv: r.total.invoiceValue },
    bold: true,
    ruleAbove: true,
    selectable: true,
  });
  rows.push({ key: 'gap2', cells: {} });
  const hsn = r.sections.find((s) => s.id === 'hsn')!;
  const ha = amounts(hsn.totals);
  rows.push({
    key: 'sec-hsn',
    level: 1,
    cells: {
      name: GSTR1_LABELS.hsn,
      count: String(hsn.totals.count),
      ...ha.cells,
      inv: fa(hsn.totals.invoiceValue),
    },
    raw: { name: GSTR1_LABELS.hsn, count: hsn.totals.count, ...ha.raw, inv: hsn.totals.invoiceValue },
    onEnter: () => nav.push('report.gst-hsn', { direction: 'outward', ...drill }),
  });
  const docs = r.sections.find((s) => s.id === 'docs')!;
  rows.push({
    key: 'sec-docs',
    level: 1,
    cells: { name: GSTR1_LABELS.docs, count: String(docs.totals.count) },
    raw: { name: GSTR1_LABELS.docs, count: docs.totals.count },
    onEnter: () => nav.push('report.gstr1', { section: 'docs', ...drill }),
  });

  // Alt+J: GSTR-1 JSON for the GST portal (gst-filing).
  const app = useTally();
  useGstKeys(period, null, null, { 'Alt+J': () => void exportReturnJson(app, books, 'R1', from, to) });
  useButtons([
    ...gstButtons({ filter: false, hiddenCount: table.hidden.flat().length }),
    { key: 'Alt+J', label: 'Export JSON' },
  ]);
  const periodText = formatPeriod(from, to);
  useReportExport(() => tableExport('GSTR-1', periodText, columns, rows));
  const gstin = books.data.gstin;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }} data-testid="t-gstr1">
      {!books.data.features.gst ? (
        <div style={{ padding: '2px 8px', fontStyle: 'italic', background: 'var(--t-panel-bg)' }}>
          GST is not enabled for this company (F11: Features).
        </div>
      ) : null}
      <div style={{ flex: 1, minHeight: 0 }}>
        <VTable
          columns={columns}
          rows={rows}
          state={table}
          captionLeft={
            <span>
              GSTIN/UIN: <b>{gstin || 'Not specified'}</b>
            </span>
          }
          captionRight={<CompanyCaption period={periodText} />}
          testId="t-gst-table"
        />
      </div>
    </div>
  );
}

function NilView({ r, period }: { r: ReturnType<typeof gstr1>; period: ReturnType<typeof useReportPeriod> }) {
  const table = useTableState();
  const nav = useNav();
  const { from, to } = period;
  const columns: VColumn[] = [
    { key: 'name', label: 'Description' },
    { key: 'nil', label: 'Nil Rated Supplies', width: 150, rule: true },
    { key: 'exempt', label: 'Exempted (other than Nil rated/non-GST supply)', width: 220 },
    { key: 'nongst', label: 'Non-GST Supplies', width: 150 },
  ];
  const cells: [string, string, keyof typeof r.nil][] = [
    ['ir', 'Inter-State supplies to registered persons', 'interRegistered'],
    ['ar', 'Intra-State supplies to registered persons', 'intraRegistered'],
    ['iu', 'Inter-State supplies to unregistered persons', 'interUnregistered'],
    ['au', 'Intra-State supplies to unregistered persons', 'intraUnregistered'],
  ];
  const nilDocs = r.sections.find((s) => s.id === 'nil')?.docs ?? [];
  const rows: VRow[] = cells.map(([key, label, k]) => ({
    key,
    cells: {
      name: label,
      nil: fa(r.nil[k].nilRated),
      exempt: fa(r.nil[k].exempt),
      nongst: fa(r.nil[k].nonGst),
    },
    raw: { name: label, nil: r.nil[k].nilRated, exempt: r.nil[k].exempt, nongst: r.nil[k].nonGst },
    selectable: true,
  }));
  rows.push({ key: 'gap', cells: {} });
  rows.push({ key: 'hv', cells: { name: 'Vouchers' }, bold: true });
  for (const d of nilDocs) {
    rows.push({
      key: `v-${d.doc.voucherId}`,
      level: 1,
      cells: {
        name: `${formatDate(d.doc.date)}  ${d.doc.partyName}  (${d.doc.voucherType} ${d.doc.number})`,
        nil: fa(d.sign * d.doc.nilRated),
        exempt: fa(d.sign * d.doc.exempt),
        nongst: fa(d.sign * d.doc.nonGst),
      },
      onEnter: () => nav.push('voucher.entry', { voucherId: d.doc.voucherId }),
    });
  }
  const tot = (k: 'nilRated' | 'exempt' | 'nonGst') =>
    round2(cells.reduce((s, [, , c]) => s + r.nil[c][k], 0));
  const totals = {
    name: <Spaced>Total</Spaced>,
    nil: fa(tot('nilRated')),
    exempt: fa(tot('exempt')),
    nongst: fa(tot('nonGst')),
  };
  useGstKeys(period, null, null);
  useButtons(gstButtons({ filter: false, hiddenCount: table.hidden.flat().length }));
  const periodText = formatPeriod(from, to);
  useReportExport(() =>
    tableExport(GSTR1_LABELS.nil, periodText, columns, rows, { ...totals, name: 'Total' }),
  );
  return (
    <div style={{ height: '100%' }} data-testid="t-gstr1-nil">
      <VTable
        columns={columns}
        rows={rows}
        totals={totals}
        state={table}
        captionRight={<CompanyCaption sub={GSTR1_LABELS.nil} period={periodText} />}
        testId="t-gst-table"
      />
    </div>
  );
}

function DocSummaryView({
  r,
  period,
}: {
  r: ReturnType<typeof gstr1>;
  period: ReturnType<typeof useReportPeriod>;
}) {
  const table = useTableState();
  const nav = useNav();
  const { from, to } = period;
  const columns: VColumn[] = [
    { key: 'nature', label: 'Nature of Document' },
    { key: 'vt', label: 'Voucher Type', width: 160, align: 'left' },
    { key: 'from', label: 'Sr. No. From', width: 120, rule: true },
    { key: 'to', label: 'Sr. No. To', width: 120 },
    { key: 'total', label: 'Total Number', width: 110 },
    { key: 'cancelled', label: 'Cancelled', width: 100 },
    { key: 'net', label: 'Net Issued', width: 100 },
  ];
  const rows: VRow[] = r.docSummary.map((d, i) => ({
    key: `d${i}`,
    cells: {
      nature: d.nature,
      vt: d.voucherType,
      from: d.from,
      to: d.to,
      total: String(d.total),
      cancelled: String(d.cancelled),
      net: String(d.netIssued),
    },
    raw: {
      nature: d.nature,
      vt: d.voucherType,
      from: d.from,
      to: d.to,
      total: d.total,
      cancelled: d.cancelled,
      net: d.netIssued,
    },
    onEnter: () => nav.push('report.gstr1', { section: 'included', from, to }),
  }));
  const totals = {
    nature: <Spaced>Total</Spaced>,
    total: String(r.docSummary.reduce((s, d) => s + d.total, 0)),
    cancelled: String(r.docSummary.reduce((s, d) => s + d.cancelled, 0)),
    net: String(r.docSummary.reduce((s, d) => s + d.netIssued, 0)),
  };
  useGstKeys(period, null, null);
  useButtons(gstButtons({ filter: false, hiddenCount: table.hidden.flat().length }));
  const periodText = formatPeriod(from, to);
  useReportExport(() =>
    tableExport(GSTR1_LABELS.docs, periodText, columns, rows, { ...totals, nature: 'Total' }),
  );
  return (
    <div style={{ height: '100%' }} data-testid="t-gstr1-docs">
      <VTable
        columns={columns}
        rows={rows}
        totals={totals}
        leftCols={2}
        state={table}
        captionRight={<CompanyCaption sub={GSTR1_LABELS.docs} period={periodText} />}
        emptyText="No outward documents in this period."
        testId="t-gst-table"
      />
    </div>
  );
}

function NotRelevantView({ ids, period }: { ids: string[]; period: ReturnType<typeof useReportPeriod> }) {
  const books = useBooks();
  const nav = useNav();
  const table = useTableState();
  const [filter, setFilter] = useState<ReportFilter>(NO_FILTER);
  const { from, to } = period;
  const columns: VColumn[] = [
    { key: 'date', label: 'Date', width: 82 },
    { key: 'part', label: 'Particulars' },
    { key: 'type', label: 'Vch Type', width: 140 },
    { key: 'no', label: 'Vch No.', width: 80, align: 'right' },
    { key: 'amt', label: 'Amount', width: 140, rule: true },
  ];
  const rows = useMemo<VRow[]>(() => {
    const out: VRow[] = [];
    for (const id of ids) {
      const v = books.voucherById.get(id);
      if (!v) continue;
      const part = books.particularsOf(v);
      const amt = books.voucherAmount(v);
      if (!passes(filter, `${part} ${v.data.number}`, amt)) continue;
      out.push({
        key: id,
        cells: {
          date: formatDate(v.data.date),
          part,
          type: books.voucherTypeName(v),
          no: v.data.number,
          amt: fa(amt),
        },
        raw: { date: formatDate(v.data.date), part, type: books.voucherTypeName(v), no: v.data.number, amt },
        onEnter: () => nav.push('voucher.entry', { voucherId: id }),
      });
    }
    return out;
  }, [ids, books, filter, nav]);
  useGstKeys(period, filter, setFilter);
  useButtons(gstButtons({ filterActive: isFilterActive(filter), hiddenCount: table.hidden.flat().length }));
  const periodText = formatPeriod(from, to);
  useReportExport(() => tableExport('Not relevant for GSTR-1', periodText, columns, rows));
  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--t-panel-bg)' }}
      data-testid="t-gstr1-section"
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 8px' }}>
        <b>Not relevant for this Return</b>
        <span>{periodText}</span>
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>
        <VTable
          columns={columns}
          rows={rows}
          leftCols={4}
          state={table}
          emptyText="No vouchers."
          testId="t-gst-table"
        />
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- GSTR-3B -- */

export function Gstr3bScreen({ params }: ScreenProps<GstParams>) {
  const books = useBooks();
  const period = useReportPeriod(params);
  const { from, to } = period;
  const r = useMemo(() => gstr3b(books, from, to), [books, from, to]);
  if (params.section === 'payment') return <PaymentView r={r} period={period} />;
  const row = r.rows.find((x) => x.id === (params.section as Gstr3bRowId));
  if (row)
    return (
      <DocListView
        title={row.label}
        docs={row.docs}
        from={from}
        to={to}
        period={period}
        testId="t-gstr3b-section"
      />
    );
  return <Gstr3bSummary r={r} period={period} />;
}

function Gstr3bSummary({
  r,
  period,
}: {
  r: ReturnType<typeof gstr3b>;
  period: ReturnType<typeof useReportPeriod>;
}) {
  const nav = useNav();
  const books = useBooks();
  const table = useTableState();
  const { from, to } = period;
  const columns: VColumn[] = [
    { key: 'name', label: <Spaced>Particulars</Spaced>, exportLabel: 'Particulars' },
    ...TAX_COLS(false),
  ];
  const rows: VRow[] = [];
  for (const x of r.rows) {
    const a = amounts(x);
    const header = x.level === 0;
    rows.push({
      key: x.id,
      level: x.level,
      bold: header,
      ruleAbove: header && rows.length > 0,
      cells: { name: x.label, ...(header && x.id !== '3.2' ? {} : a.cells) },
      raw: { name: x.label, ...a.raw },
      onEnter: x.docs.length ? () => nav.push('report.gstr3b', { section: x.id, from, to }) : undefined,
      selectable: true,
    });
  }
  const heads = (h: { igst: number; cgst: number; sgst: number; cess: number }) => ({
    igst: fa(h.igst),
    cgst: fa(h.cgst),
    sgst: fa(h.sgst),
    cess: fa(h.cess),
    tax: fa(round2(h.igst + h.cgst + h.sgst + h.cess)),
  });
  const pay = (key: 'payable' | 'itc' | 'cash') => {
    const by = (head: 'igst' | 'cgst' | 'sgst' | 'cess') => {
      const p = r.payment.find((x) => x.head === head)!;
      return key === 'payable'
        ? p.payable
        : key === 'cash'
          ? p.cash
          : round2(p.byIgst + p.byCgst + p.bySgst + p.byCess);
    };
    return { igst: by('igst'), cgst: by('cgst'), sgst: by('sgst'), cess: by('cess') };
  };
  const toPayment = () => nav.push('report.gstr3b', { section: 'payment', from, to });
  rows.push({
    key: 'h61',
    cells: { name: '6.1 Payment of Tax' },
    bold: true,
    ruleAbove: true,
    onEnter: toPayment,
  });
  rows.push({
    key: 'p-pay',
    level: 1,
    cells: { name: 'Tax payable', ...heads(pay('payable')) },
    onEnter: toPayment,
  });
  rows.push({
    key: 'p-itc',
    level: 1,
    cells: { name: 'Paid through ITC', ...heads(pay('itc')) },
    onEnter: toPayment,
  });
  rows.push({
    key: 'p-cash',
    level: 1,
    bold: true,
    cells: { name: 'Tax payable in cash', ...heads(pay('cash')) },
    onEnter: toPayment,
  });
  rows.push({
    key: 'p-bal',
    level: 1,
    italic: true,
    cells: { name: 'ITC balance carried forward', ...heads(r.itcBalance) },
    onEnter: toPayment,
  });

  // Alt+J: GSTR-3B JSON for the GST portal (gst-filing).
  const app = useTally();
  useGstKeys(period, null, null, { 'Alt+J': () => void exportReturnJson(app, books, 'R3B', from, to) });
  useButtons([
    ...gstButtons({ filter: false, hiddenCount: table.hidden.flat().length }),
    { key: 'Alt+J', label: 'Export JSON' },
  ]);
  const periodText = formatPeriod(from, to);
  useReportExport(() => tableExport('GSTR-3B', periodText, columns, rows));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }} data-testid="t-gstr3b">
      {!books.data.features.gst ? (
        <div style={{ padding: '2px 8px', fontStyle: 'italic', background: 'var(--t-panel-bg)' }}>
          GST is not enabled for this company (F11: Features).
        </div>
      ) : null}
      <div style={{ flex: 1, minHeight: 0 }}>
        <VTable
          columns={columns}
          rows={rows}
          state={table}
          captionLeft={
            <span>
              GSTIN/UIN: <b>{books.data.gstin || 'Not specified'}</b>
            </span>
          }
          captionRight={<CompanyCaption period={periodText} />}
          totals={{ name: <Spaced>Net Tax Payable in Cash</Spaced>, tax: <b>{formatAmount(r.cashTotal)}</b> }}
          testId="t-gst-table"
        />
      </div>
    </div>
  );
}

function PaymentView({
  r,
  period,
}: {
  r: ReturnType<typeof gstr3b>;
  period: ReturnType<typeof useReportPeriod>;
}) {
  const table = useTableState();
  const { from, to } = period;
  const columns: VColumn[] = [
    { key: 'name', label: 'Description' },
    { key: 'payable', label: 'Tax Payable', width: 120, rule: true },
    { key: 'byIgst', label: 'Integrated Tax', group: 'Paid through ITC', width: 110, rule: true },
    { key: 'byCgst', label: 'Central Tax', group: 'Paid through ITC', width: 110 },
    { key: 'bySgst', label: 'State/UT Tax', group: 'Paid through ITC', width: 110 },
    { key: 'byCess', label: 'Cess', group: 'Paid through ITC', width: 90 },
    { key: 'cash', label: 'Tax paid in Cash', width: 130, rule: true },
  ];
  const rows: VRow[] = r.payment.map((p) => ({
    key: p.head,
    cells: {
      name: p.label,
      payable: fa(p.payable),
      byIgst: fa(p.byIgst),
      byCgst: fa(p.byCgst),
      bySgst: fa(p.bySgst),
      byCess: fa(p.byCess),
      cash: fa(p.cash),
    },
    raw: {
      name: p.label,
      payable: p.payable,
      byIgst: p.byIgst,
      byCgst: p.byCgst,
      bySgst: p.bySgst,
      byCess: p.byCess,
      cash: p.cash,
    },
    selectable: true,
  }));
  const sum = (k: 'payable' | 'byIgst' | 'byCgst' | 'bySgst' | 'byCess' | 'cash') =>
    round2(r.payment.reduce((s, p) => s + p[k], 0));
  const totals = {
    name: <Spaced>Total</Spaced>,
    payable: fa(sum('payable')),
    byIgst: fa(sum('byIgst')),
    byCgst: fa(sum('byCgst')),
    bySgst: fa(sum('bySgst')),
    byCess: fa(sum('byCess')),
    cash: fa(sum('cash')),
  };
  useGstKeys(period, null, null);
  useButtons(gstButtons({ filter: false, hiddenCount: table.hidden.flat().length }));
  const periodText = formatPeriod(from, to);
  useReportExport(() =>
    tableExport('GSTR-3B — 6.1 Payment of Tax', periodText, columns, rows, { ...totals, name: 'Total' }),
  );
  return (
    <div style={{ height: '100%' }} data-testid="t-gstr3b-payment">
      <VTable
        columns={columns}
        rows={rows}
        totals={totals}
        state={table}
        captionRight={<CompanyCaption sub="6.1 Payment of Tax" period={periodText} />}
        testId="t-gst-table"
      />
    </div>
  );
}

/* ----------------------------------------------------------- HSN summary -- */

export function GstHsnScreen({
  params,
}: ScreenProps<GstParams & { direction?: GstDirection; hsn?: string }>) {
  const nav = useNav();
  const books = useBooks();
  const period = useReportPeriod(params);
  const { from, to } = period;
  const direction: GstDirection = params.direction === 'inward' ? 'inward' : 'outward';
  const [filter, setFilter] = useState<ReportFilter>(NO_FILTER);
  const table = useTableState();
  const summary = useMemo(() => hsnSummary(books, from, to, direction), [books, from, to, direction]);
  const lines = useMemo(
    () => (params.hsn !== undefined ? hsnVouchers(books, from, to, direction, params.hsn) : []),
    [books, from, to, direction, params.hsn],
  );

  const summaryCols: VColumn[] = [
    { key: 'hsn', label: 'HSN/SAC', width: 100 },
    { key: 'desc', label: 'Description' },
    { key: 'uqc', label: 'UQC', width: 110, align: 'left' },
    { key: 'qty', label: 'Total Quantity', width: 110, rule: true },
    { key: 'rate', label: 'Rate', width: 56 },
    ...TAX_COLS(false).map((c) => (c.key === 'taxable' ? { ...c, label: 'Taxable Value', rule: true } : c)),
    { key: 'total', label: 'Total Value', width: AMT + 8 },
  ];
  const voucherCols: VColumn[] = [
    { key: 'date', label: 'Date', width: 82 },
    { key: 'party', label: 'Particulars' },
    { key: 'type', label: 'Vch Type', width: 110 },
    { key: 'no', label: 'Vch No.', width: 70, align: 'right' },
    { key: 'qty', label: 'Quantity', width: 100, rule: true },
    { key: 'rate', label: 'Rate', width: 56 },
    ...TAX_COLS(false).map((c) => (c.key === 'taxable' ? { ...c, label: 'Taxable Value', rule: true } : c)),
  ];

  const rows = useMemo<VRow[]>(() => {
    if (params.hsn !== undefined) {
      return lines
        .filter((l) => passes(filter, `${l.doc.partyName} ${l.doc.number}`, l.taxable))
        .map((l, i) => {
          const a = amounts({ ...l, tax: round2(l.igst + l.cgst + l.sgst + l.cess) });
          return {
            key: `${l.doc.voucherId}#${i}`,
            cells: {
              date: formatDate(l.doc.date),
              party: l.doc.partyName,
              type: l.doc.voucherType,
              no: l.doc.number,
              qty: l.qty ? String(l.qty) : '',
              rate: `${l.rate}%`,
              ...a.cells,
            },
            raw: {
              date: formatDate(l.doc.date),
              party: l.doc.partyName,
              type: l.doc.voucherType,
              no: l.doc.number,
              qty: l.qty,
              rate: l.rate,
              ...a.raw,
            },
            onEnter: () => nav.push('voucher.entry', { voucherId: l.doc.voucherId }),
          };
        });
    }
    return summary
      .filter((h) => passes(filter, `${h.hsn} ${h.description}`, h.taxable))
      .map((h) => {
        const a = amounts(h);
        return {
          key: h.key,
          cells: {
            hsn: h.hsn || '(Not specified)',
            desc: h.description,
            uqc: h.uqc,
            qty: h.uqc === 'NA' ? '' : fq(h.qty, '', 2),
            rate: `${h.rate}%`,
            ...a.cells,
            total: fa(h.totalValue),
          },
          raw: {
            hsn: h.hsn,
            desc: h.description,
            uqc: h.uqc,
            qty: h.qty,
            rate: h.rate,
            ...a.raw,
            total: h.totalValue,
          },
          onEnter: () => nav.push('report.gst-hsn', { direction, hsn: h.hsn, from, to }),
        };
      });
  }, [params.hsn, lines, summary, filter, nav, direction, from, to]);

  const src = params.hsn !== undefined ? lines : summary;
  const sum = (k: 'taxable' | 'igst' | 'cgst' | 'sgst' | 'cess') => round2(src.reduce((s, x) => s + x[k], 0));
  const totalsRaw = {
    taxable: sum('taxable'),
    igst: sum('igst'),
    cgst: sum('cgst'),
    sgst: sum('sgst'),
    cess: sum('cess'),
    tax: round2(sum('igst') + sum('cgst') + sum('sgst') + sum('cess')),
    total: round2(sum('taxable') + sum('igst') + sum('cgst') + sum('sgst') + sum('cess')),
  };
  const firstKey = params.hsn !== undefined ? 'date' : 'hsn';
  const totals = {
    [firstKey]: <Spaced>Total</Spaced>,
    taxable: fa(totalsRaw.taxable),
    igst: fa(totalsRaw.igst),
    cgst: fa(totalsRaw.cgst),
    sgst: fa(totalsRaw.sgst),
    cess: fa(totalsRaw.cess),
    tax: fa(totalsRaw.tax),
    total: fa(totalsRaw.total),
  };

  useGstKeys(period, filter, setFilter, {
    F5: () =>
      nav.replace('report.gst-hsn', {
        ...params,
        direction: direction === 'outward' ? 'inward' : 'outward',
        hsn: undefined,
      }),
  });
  useButtons(
    gstButtons({
      filterActive: isFilterActive(filter),
      hiddenCount: table.hidden.flat().length,
      fkeys: [{ key: 'F5', label: direction === 'outward' ? 'Inward Supplies' : 'Outward Supplies' }],
    }),
  );
  const periodText = formatPeriod(from, to);
  const title = `HSN/SAC Summary — ${direction === 'outward' ? 'Outward Supplies' : 'Inward Supplies'}${params.hsn !== undefined ? ` — ${params.hsn || '(Not specified)'}` : ''}`;
  const columns = params.hsn !== undefined ? voucherCols : summaryCols;
  useReportExport(() =>
    tableExport(
      title,
      periodText,
      columns,
      rows,
      { ...totals, [firstKey]: 'Total' },
      { [firstKey]: 'Total', ...totalsRaw },
    ),
  );

  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--t-panel-bg)' }}
      data-testid="t-gst-hsn"
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 8px' }}>
        <b>{title}</b>
        <span>{periodText}</span>
      </div>
      {isFilterActive(filter) ? (
        <div style={{ padding: '0 8px 2px', fontStyle: 'italic' }}>
          Filter: {filterText(filter, 'Taxable value')}
        </div>
      ) : null}
      <div style={{ flex: 1, minHeight: 0 }}>
        <VTable
          columns={columns}
          rows={rows}
          totals={totals}
          leftCols={params.hsn !== undefined ? 4 : 3}
          state={table}
          emptyText="No GST transactions in this period."
          testId="t-gst-table"
        />
      </div>
    </div>
  );
}

export type { Gstr1SectionId };
