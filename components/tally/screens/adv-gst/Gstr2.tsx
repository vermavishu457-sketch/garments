'use client';

/**
 * GSTR-2A / GSTR-2B reconciliation:
 *
 *   report.gstr2a {section?, from?, to?}   report.gstr2b {section?, from?, to?}
 *
 * Alt+O imports the JSON downloaded from the GST portal (either layout) for a return
 * period and stores it as 'gstPortal' records; the summary reconciles it with the
 * purchase-side vouchers of the period (Matched / Mismatched / Available only in
 * Portal / Available only in Books + ITC). Enter on a status opens its list; Enter on
 * a line opens the voucher. Alt+D deletes the imported data of the period.
 */
import { useMemo, useState } from 'react';
import {
  bookPurchases,
  importedPeriods,
  parsePortalJson,
  periodLabel,
  periodOf,
  periodRange,
  portalLines,
  portalRecords,
  RECON_LABELS,
  reconcile,
  type ParsedPortal,
  type ReconRow,
  type ReconStatus,
  type ReconTotals,
} from '@/lib/tally/engine/gst-returns';
import { formatAmount, formatDate, formatPeriod, round2 } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import type { GstPortal, GstPortalInvoice } from '@/lib/tally/types';
import { useBooks, useButtons, useList, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import type { ScreenProps } from '../../core/screens';
import { decodeText, pickFile, readBytes } from '../utilities/files';
import {
  applyFilter,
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
  Stat,
  tableExport,
  taxColumns,
  useReportKeys,
  useReportPeriod,
  useTableState,
  VTable,
  type ReportFilter,
  type VColumn,
  type VRow,
} from './shared';

type ReturnType2 = GstPortal['returnType'];

interface Params {
  section?: ReconStatus;
  from?: string;
  to?: string;
}

const STATUSES: ReconStatus[] = ['matched', 'mismatched', 'portal', 'books'];

function screenOf(rt: ReturnType2): string {
  return rt === 'GSTR-2A' ? 'report.gstr2a' : 'report.gstr2b';
}

/** Most frequent invoice month of a file without a return period. */
function dominantPeriod(invoices: GstPortalInvoice[]): string {
  const count = new Map<string, number>();
  for (const i of invoices) if (i.date) count.set(periodOf(i.date), (count.get(periodOf(i.date)) ?? 0) + 1);
  let best = '';
  let n = 0;
  for (const [p, c] of count) if (c > n) [best, n] = [p, c];
  return best;
}

/** "Differences: SGST (Portal 125.00, Books 120.00); Invoice Date (Portal 8-Apr-26, Books 6-Apr-26)". */
function diffText(r: ReconRow): string {
  const v = (field: string, x: string | number) =>
    typeof x === 'number' ? formatAmount(x) : field.includes('Date') ? formatDate(x) : x;
  return `Differences: ${r.diffs.map((d) => `${d.field} (Portal ${v(d.field, d.portal)}, Books ${v(d.field, d.books)})`).join('; ')}`;
}

function heads(t: { taxable: number; igst: number; cgst: number; sgst: number; cess: number }) {
  const tax = round2(t.igst + t.cgst + t.sgst + t.cess);
  return {
    cells: {
      taxable: fa(t.taxable),
      igst: fa(t.igst),
      cgst: fa(t.cgst),
      sgst: fa(t.sgst),
      cess: fa(t.cess),
      tax: fa(tax),
    },
    raw: { taxable: t.taxable, igst: t.igst, cgst: t.cgst, sgst: t.sgst, cess: t.cess, tax },
  };
}

export function Gstr2aScreen(props: ScreenProps<Params>) {
  return <Gstr2Screen {...props} returnType="GSTR-2A" />;
}

export function Gstr2bScreen(props: ScreenProps<Params>) {
  return <Gstr2Screen {...props} returnType="GSTR-2B" />;
}

function Gstr2Screen({ params, returnType }: ScreenProps<Params> & { returnType: ReturnType2 }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const period = useReportPeriod(params);
  const { from, to } = period;
  const records = useList('gstPortal');
  const portal = useMemo(() => portalLines(records, returnType, from, to), [records, returnType, from, to]);
  const book = useMemo(() => bookPurchases(books, from, to), [books, from, to]);
  const recon = useMemo(() => reconcile(portal, book), [portal, book]);
  const imported = useMemo(() => importedPeriods(records, returnType), [records, returnType]);
  const inRange = useMemo(
    () =>
      imported.filter((p) => {
        const r = periodRange(p.period);
        return r.from >= from.slice(0, 8) + '01' && r.from <= to;
      }),
    [imported, from, to],
  );

  const doImport = () => {
    const companyId = app.companyId;
    if (!companyId) return;
    void pickFile('.json,application/json').then(async (file) => {
      if (!file) return;
      let parsed: ParsedPortal;
      try {
        parsed = parsePortalJson(decodeText(await readBytes(file)));
      } catch (error) {
        app.notify(error instanceof Error ? error.message : String(error), 'error');
        return;
      }
      const company = (books.data.gstin || '').toUpperCase();
      if (parsed.gstin && company && parsed.gstin !== company) {
        const go = await app.confirm(
          `The file is for GSTIN ${parsed.gstin}, not ${company}. Import anyway?`,
          { defaultYes: false },
        );
        if (!go) return;
      }
      const p = parsed.period || dominantPeriod(parsed.invoices) || periodOf(from);
      const all = app.store.list(companyId, 'gstPortal');
      if (all.some((r) => r.data.returnType === returnType && r.data.period === p)) {
        const replace = await app.confirm(
          `${returnType} for ${periodLabel(p)} is already imported. Replace it?`,
        );
        if (!replace) return;
      }
      const { put, remove } = portalRecords(
        all,
        companyId,
        {
          returnType,
          period: p,
          gstin: parsed.gstin || company,
          invoices: parsed.invoices,
          fileName: file.name,
        },
        newId,
      );
      app.store.putMany(put);
      for (const id of remove) app.store.remove(id);
      const range = periodRange(p);
      // Reconcile the return period (as TallyPrime does after an import).
      const moved = !period.local && (from !== range.from || to !== range.to);
      if (moved) app.setPeriod(range.from, range.to);
      const layout = parsed.returnType !== returnType ? ` (${parsed.returnType} layout)` : '';
      const skipped = parsed.skipped.length ? ` Not reconciled: ${parsed.skipped.join(', ')}.` : '';
      app.notify(
        `Imported ${parsed.invoices.length} invoice(s)/note(s) of ${returnType} for ${periodLabel(p)}${layout}.${skipped}`,
        'success',
      );
    });
  };

  const doDelete = () => {
    if (!inRange.length) {
      app.notify(`No ${returnType} data is imported for ${formatPeriod(from, to)}.`, 'info');
      return;
    }
    const label = inRange.map((p) => periodLabel(p.period)).join(', ');
    void app
      .confirm(`Delete the imported ${returnType} data for ${label}?`, { defaultYes: false })
      .then((yes) => {
        if (!yes) return;
        const periods = new Set(inRange.map((p) => p.period));
        for (const r of records)
          if (r.data.returnType === returnType && periods.has(r.data.period)) app.store.remove(r.id);
        app.notify(`Deleted the ${returnType} data for ${label}.`, 'success');
      });
  };

  const keys = {
    'Alt+O': doImport,
    'Alt+D': doDelete,
    'Ctrl+H': () =>
      chooseView(
        app,
        nav,
        'Change View',
        [
          ...STATUSES.map((s) => ({
            id: s,
            label: RECON_LABELS[s],
            screen: screenOf(returnType),
            params: { section: s, from, to },
          })),
          { id: 'sum', label: `${returnType} Summary`, screen: screenOf(returnType), params: {} },
          ...GST_REPORT_VIEWS.filter((v) => v.screen !== screenOf(returnType)),
        ],
        'replace',
      ),
    'Ctrl+J': () =>
      chooseView(
        app,
        nav,
        'Exception Reports',
        (['mismatched', 'portal', 'books'] as ReconStatus[]).map((s) => ({
          id: s,
          label: RECON_LABELS[s],
          screen: screenOf(returnType),
          params: { section: s, from, to },
        })),
        'push',
      ),
  };

  if (params.section && STATUSES.includes(params.section)) {
    return (
      <SectionView
        returnType={returnType}
        status={params.section}
        rows={recon.byStatus[params.section]}
        period={period}
        keys={keys}
      />
    );
  }
  return (
    <SummaryView
      returnType={returnType}
      recon={recon}
      period={period}
      keys={keys}
      imported={inRange}
      portalCount={portal.length}
    />
  );
}

type Keys = Record<string, () => void>;

function useGst2Chrome(
  period: ReturnType<typeof useReportPeriod>,
  keys: Keys,
  opts: { filter?: ReportFilter; setFilter?: (f: ReportFilter) => void; hidden: number; canDelete: boolean },
) {
  const app = useTally();
  const openFilter =
    opts.filter && opts.setFilter
      ? () => void applyFilter(app, opts.filter!, 'Taxable value').then((f) => f && opts.setFilter!(f))
      : undefined;
  useReportKeys({
    F2: period.change,
    'Alt+F2': period.change,
    'Ctrl+L': () => app.notify('This view has no options to save.', 'info'),
    'Ctrl+F': openFilter,
    'Alt+F': opts.filter && isFilterActive(opts.filter) ? openFilter : undefined,
    ...keys,
  });
  useButtons(
    reportButtons({
      configure: false,
      filterActive: Boolean(opts.filter && isFilterActive(opts.filter)),
      hiddenCount: opts.hidden,
      extra: [
        { key: 'Alt+O', label: 'Import Portal File' },
        { key: 'Alt+D', label: 'Delete Portal Data', disabled: !opts.canDelete },
      ],
    }).filter((b) => opts.filter || (b.key !== 'Ctrl+F' && b.key !== 'Alt+F')),
  );
}

/* ---------------------------------------------------------------- summary */

function SummaryView({
  returnType,
  recon,
  period,
  keys,
  imported,
  portalCount,
}: {
  returnType: ReturnType2;
  recon: ReturnType<typeof reconcile>;
  period: ReturnType<typeof useReportPeriod>;
  keys: Keys;
  imported: ReturnType<typeof importedPeriods>;
  portalCount: number;
}) {
  const nav = useNav();
  const books = useBooks();
  const table = useTableState();
  const { from, to } = period;
  const columns: VColumn[] = [
    { key: 'name', label: <Spaced>Particulars</Spaced>, exportLabel: 'Particulars' },
    ...taxColumns({ count: true }),
  ];
  const rows: VRow[] = [];
  rows.push({ key: 'h-sum', cells: { name: 'Returns Summary' }, bold: true });
  rows.push({
    key: 's-books',
    level: 1,
    cells: { name: 'Total number of vouchers in Books', count: String(recon.booksCount) },
    raw: { name: 'Total number of vouchers in Books', count: recon.booksCount },
    selectable: true,
  });
  rows.push({
    key: 's-portal',
    level: 1,
    cells: { name: `Total number of invoices/notes in ${returnType} (Portal)`, count: String(portalCount) },
    raw: { name: `Total number of invoices/notes in ${returnType}`, count: portalCount },
    selectable: true,
  });
  rows.push({ key: 'gap1', cells: {} });
  rows.push({ key: 'h-status', cells: { name: 'Reconciliation Status' }, bold: true });
  for (const s of STATUSES) {
    const t: ReconTotals = s === 'portal' ? recon.totals[s].portal : recon.totals[s].books;
    const a = heads(t);
    rows.push({
      key: `st-${s}`,
      level: 1,
      cells: { name: RECON_LABELS[s], count: String(recon.byStatus[s].length), ...a.cells },
      raw: { name: RECON_LABELS[s], count: recon.byStatus[s].length, ...a.raw },
      onEnter: () => nav.push(screenOf(returnType), { section: s, from, to }),
    });
  }
  rows.push({ key: 'gap2', cells: {} });
  rows.push({ key: 'h-itc', cells: { name: 'Input Tax Credit' }, bold: true });
  const itcRow = (
    key: string,
    name: string,
    h: { igst: number; cgst: number; sgst: number; cess: number },
    bold = false,
  ) => {
    const tax = round2(h.igst + h.cgst + h.sgst + h.cess);
    rows.push({
      key,
      level: 1,
      bold,
      cells: { name, igst: fa(h.igst), cgst: fa(h.cgst), sgst: fa(h.sgst), cess: fa(h.cess), tax: fa(tax) },
      raw: { name, igst: h.igst, cgst: h.cgst, sgst: h.sgst, cess: h.cess, tax },
      selectable: true,
    });
  };
  itcRow('itc-portal', `As per ${returnType} (Portal)`, recon.itc.portal);
  itcRow('itc-books', 'As per Books', recon.itc.books);
  itcRow('itc-diff', 'Difference', recon.itc.difference, true);

  useGst2Chrome(period, keys, { hidden: table.hidden.flat().length, canDelete: imported.length > 0 });
  const periodText = formatPeriod(from, to);
  useReportExport(() => tableExport(returnType, periodText, columns, rows));
  const importedText = imported.length
    ? imported.map((p) => `${periodLabel(p.period)} (${p.count})`).join(', ')
    : 'Not imported';
  return (
    <div className="t-agst-screen" data-testid="t-gstr2">
      {!books.data.features.gst ? (
        <div className="t-agst-warn">GST is not enabled for this company (F11: Features).</div>
      ) : null}
      <div className="t-agst-strip">
        <Stat label={`${returnType} imported`} value={importedText} testId="t-gstr2-imported" />
        <span className="t-agst-note">Alt+O: Import the JSON downloaded from the GST portal</span>
      </div>
      <div className="t-agst-body">
        <VTable
          columns={columns}
          rows={rows}
          state={table}
          captionLeft={
            <span>
              GSTIN/UIN: <b>{books.data.gstin || 'Not specified'}</b>
            </span>
          }
          captionRight={<CompanyCaption sub={`${returnType} Reconciliation`} period={periodText} />}
          testId="t-gstr2-table"
        />
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- section */

function SectionView({
  returnType,
  status,
  rows: list,
  period,
  keys,
}: {
  returnType: ReturnType2;
  status: ReconStatus;
  rows: ReconRow[];
  period: ReturnType<typeof useReportPeriod>;
  keys: Keys;
}) {
  const nav = useNav();
  const books = useBooks();
  const table = useTableState();
  const [filter, setFilter] = useState<ReportFilter>(NO_FILTER);
  const { from, to } = period;
  const nameByGstin = useMemo(() => {
    const m = new Map<string, string>();
    for (const l of books.ledgers.values()) if (l.data.gstin) m.set(l.data.gstin.toUpperCase(), l.data.name);
    return m;
  }, [books]);

  const columns: VColumn[] = [
    { key: 'date', label: 'Date', width: 82 },
    { key: 'party', label: 'Particulars' },
    { key: 'gstin', label: 'GSTIN/UIN', width: 128 },
    { key: 'invno', label: 'Invoice No.', width: 96 },
    { key: 'type', label: 'Vch Type', width: 86 },
    { key: 'no', label: 'Vch No.', width: 64, align: 'right' },
    ...taxColumns(),
  ];

  const { rows, totals } = useMemo(() => {
    const out: VRow[] = [];
    const tot = { taxable: 0, igst: 0, cgst: 0, sgst: 0, cess: 0 };
    for (const r of list) {
      const b = r.book;
      const p = r.portal;
      const party = b?.partyName ?? p?.tradeName ?? nameByGstin.get(p?.ctin ?? '') ?? '';
      const gstin = b?.gstin ?? p?.ctin ?? '';
      const number = b?.number ?? p?.number ?? '';
      const main = b ?? p!;
      if (!passes(filter, `${party} ${gstin} ${number}`, main.taxable)) continue;
      const a = heads(main);
      tot.taxable += main.taxable;
      tot.igst += main.igst;
      tot.cgst += main.cgst;
      tot.sgst += main.sgst;
      tot.cess += main.cess;
      const type = b
        ? b.voucherType
        : p!.kind === 'note'
          ? p!.noteType === 'D'
            ? 'Debit Note'
            : 'Credit Note'
          : 'Invoice';
      const date = formatDate(b ? b.voucherDate : p!.date);
      out.push({
        key: r.key,
        cells: {
          date,
          party: party || gstin,
          gstin,
          invno: number,
          type,
          no: b?.voucherNumber ?? '',
          ...a.cells,
        },
        raw: {
          date,
          party: party || gstin,
          gstin,
          invno: number,
          type,
          no: b?.voucherNumber ?? '',
          ...a.raw,
        },
        onEnter: b ? () => nav.push('voucher.entry', { voucherId: b.voucherId }) : undefined,
        selectable: true,
      });
      if (r.status === 'mismatched' && p) {
        const pa = heads(p);
        out.push({
          key: `${r.key}-p`,
          level: 1,
          italic: true,
          spanLeft: true,
          cells: { date: `As per Portal: ${p.number}, ${formatDate(p.date)}`, ...pa.cells },
          raw: { date: `As per Portal: ${p.number}, ${formatDate(p.date)}`, ...pa.raw },
        });
        out.push({
          key: `${r.key}-d`,
          level: 1,
          italic: true,
          spanLeft: true,
          cells: { date: <span className="t-agst-diff">{diffText(r)}</span> },
          raw: { date: diffText(r) },
        });
      }
    }
    return { rows: out, totals: tot };
  }, [list, filter, nameByGstin, nav]);

  const tt = heads({
    taxable: round2(totals.taxable),
    igst: round2(totals.igst),
    cgst: round2(totals.cgst),
    sgst: round2(totals.sgst),
    cess: round2(totals.cess),
  });
  const footer = { date: <Spaced>Total</Spaced>, ...tt.cells };
  useGst2Chrome(period, keys, { filter, setFilter, hidden: table.hidden.flat().length, canDelete: true });
  const periodText = formatPeriod(from, to);
  const title = `${returnType} — ${RECON_LABELS[status]}`;
  useReportExport(() =>
    tableExport(title, periodText, columns, rows, { ...footer, date: 'Total' }, { date: 'Total', ...tt.raw }),
  );
  return (
    <div className="t-agst-screen" data-testid="t-gstr2-section" data-status={status}>
      {isFilterActive(filter) ? (
        <div className="t-agst-warn">Filter: {filterText(filter, 'Taxable value')}</div>
      ) : null}
      <div className="t-agst-body">
        <VTable
          columns={columns}
          rows={rows}
          totals={footer}
          leftCols={6}
          state={table}
          captionLeft={<b>{RECON_LABELS[status]}</b>}
          captionRight={
            <CompanyCaption
              sub={`${returnType}${status === 'portal' ? ' (amounts as per Portal)' : ' (amounts as per Books)'}`}
              period={periodText}
            />
          }
          emptyText="No invoices."
          testId="t-gstr2-table"
        />
      </div>
    </div>
  );
}
