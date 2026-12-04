'use client';

/**
 * GST return filing:
 *
 *   gst.filing {ret?: 'R1' | 'R3B', view?: 'issues', from?, to?}
 *       Return (F4) + period (F2 / Alt+F2), the sections that go into the portal JSON with
 *       their counts and totals (Enter → the GSTR-1 / GSTR-3B report section), "Not ready for
 *       filing" (Enter → the list; Enter on a line → the voucher / ledger / stock item / unit to
 *       correct), Alt+J Export JSON (returns_<MMYYYY>_R1_<GSTIN>.json / _R3B_), F8 Filing Status
 *       (Filed with ARN + date of filing), F5 Return Status.
 *   gst.return-status {from?}
 *       GSTR-1 / GSTR-3B status of every month of the financial year; Enter → gst.filing,
 *       F8 → Filing Status of the highlighted month.
 *
 * Figures: lib/tally/engine/gst-filing.ts (built from the GSTR-1 / GSTR-3B report engine).
 */
import { useMemo, useState, type ReactNode } from 'react';
import { financialYearStart } from '@/lib/tally/defaults';
import {
  FIX_LABELS,
  filingOf,
  gstr1Filing,
  gstr3bFiling,
  RETURN_NAME,
  returnPeriod,
  type FilingIssue,
  type FilingSection,
  type ReturnCode,
} from '@/lib/tally/engine/gst-filing';
import { periodLabel, periodOf } from '@/lib/tally/engine/gst-returns';
import {
  endOfMonth,
  formatDate,
  formatPeriod,
  fyEnd,
  monthsOfPeriod,
  round2,
  startOfMonth,
} from '@/lib/tally/format';
import type { ISODate } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import type { ButtonDef, ScreenProps } from '../../core/screens';
import { changePeriod } from '../../ui/Dialogs';
import {
  AMT,
  chooseView,
  CompanyCaption,
  fa,
  pickOne,
  reportButtons,
  Spaced,
  Stat,
  tableExport,
  taxColumns,
  useReportKeys,
  useTableState,
  VTable,
  type VColumn,
  type VRow,
} from '../adv-gst/shared';
import type { ViewChoice } from '../reports-inventory/views';
import { exportReturnJson, openFilingStatus, openFix, RETURN_CHOICES } from './actions';

export interface FilingParams {
  ret?: ReturnCode;
  view?: 'issues';
  from?: string;
  to?: string;
}

export function filingTitle(p: FilingParams): string {
  const name = RETURN_NAME[p.ret === 'R3B' ? 'R3B' : 'R1'];
  return p.view === 'issues' ? `${name} — Not Ready for Filing` : `${name} — Export JSON`;
}

/** Ctrl+H: the filing screens and the GST return reports. */
const FILING_VIEWS: ViewChoice[] = [
  { id: 'f1', label: 'GSTR-1 — Export JSON', screen: 'gst.filing', params: { ret: 'R1' } },
  { id: 'f3', label: 'GSTR-3B — Export JSON', screen: 'gst.filing', params: { ret: 'R3B' } },
  { id: 'st', label: 'Return Filing Status', screen: 'gst.return-status' },
  { id: 'ch', label: 'Challan Reconciliation', screen: 'gst.challan-recon' },
  { id: 'g1', label: 'GSTR-1', screen: 'report.gstr1' },
  { id: 'g3', label: 'GSTR-3B', screen: 'report.gstr3b' },
];

/**
 * Return period: a drill-down keeps its own; otherwise the current period when it is a month
 * (or a GSTR-1 quarter), else the month of the current date.
 */
function useFilingPeriod(params: FilingParams, ret: ReturnCode) {
  const app = useTally();
  const [p, setP] = useState<{ from: ISODate; to: ISODate }>(() => {
    if (params.from && params.to) return { from: params.from, to: params.to };
    if (returnPeriod(app.period.from, app.period.to, ret)) return app.period;
    const m = startOfMonth(app.date);
    return { from: m, to: endOfMonth(m) };
  });
  const change = () => void changePeriod(app, p.from, p.to).then((r) => r && setP(r));
  return { ...p, change };
}

function filingButtons(extra: ButtonDef[], hiddenCount: number, fkeys: ButtonDef[]): ButtonDef[] {
  return reportButtons({
    f4: 'Return',
    fkeys,
    configure: false,
    hiddenCount,
    extra,
  }).filter((b) => b.key !== 'Ctrl+F' && b.key !== 'Alt+F' && b.key !== 'Ctrl+B');
}

export function GstFilingScreen({ params }: ScreenProps<FilingParams>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const ret: ReturnCode = params.ret === 'R3B' ? 'R3B' : 'R1';
  const period = useFilingPeriod(params, ret);
  const { from, to } = period;
  const table = useTableState();
  const f = useMemo(
    () => (ret === 'R1' ? gstr1Filing(books, from, to) : gstr3bFiling(books, from, to)),
    [books, ret, from, to],
  );
  const fp = returnPeriod(from, to, ret);
  const filing = fp ? filingOf(books.data, RETURN_NAME[ret], fp) : undefined;
  const issuesView = params.view === 'issues';
  const errors = f.issues.filter((i) => i.severity === 'error');
  const warnings = f.issues.length - errors.length;
  const notReady = new Set(errors.map((i) => i.voucherId ?? 'company')).size;

  const doExport = () => void exportReturnJson(app, books, ret, from, to);
  const status = () => void openFilingStatus(app, ret, from, to);
  const showIssues = () => nav.push('gst.filing', { ret, view: 'issues', from, to });
  useReportKeys({
    F2: period.change,
    'Alt+F2': period.change,
    F4: () =>
      void pickOne(
        app,
        'Select Return',
        RETURN_CHOICES.map((r) => ({ id: r.id, label: r.label })),
        ret,
      ).then((id) => id && id !== ret && nav.replace('gst.filing', { ...params, ret: id, from, to })),
    F5: () => nav.push('gst.return-status', { from: financialYearStart(from) }),
    F8: status,
    'Alt+J': doExport,
    'Ctrl+H': () => chooseView(app, nav, 'Change View', FILING_VIEWS, 'replace'),
    'Ctrl+J': issuesView ? undefined : showIssues,
    'Ctrl+L': () => app.notify('This view has no options to save.', 'info'),
  });
  useButtons(
    filingButtons([{ key: 'Alt+J', label: 'Export JSON' }], table.hidden.flat().length, [
      { key: 'F5', label: 'Return Status' },
      { key: 'F8', label: 'Filing Status' },
    ]),
  );

  const periodText = formatPeriod(from, to);
  const caption = (
    <span>
      GSTIN/UIN: <b>{books.data.gstin || 'Not specified'}</b>
    </span>
  );
  const strip = (
    <div className="t-agst-strip" data-testid="t-filing-strip">
      <Stat label="Return" value={RETURN_NAME[ret]} testId="t-filing-ret" />
      <Stat
        label="Period"
        value={fp ? `${periodLabel(fp)} (${fp})` : 'Not a return period'}
        testId="t-filing-fp"
      />
      <Stat
        label="Status"
        value={filing ? `Filed on ${formatDate(filing.filedOn)} · ARN ${filing.arn}` : 'Not Filed'}
        testId="t-filing-status"
      />
      <Stat label="Ready" value={f.ready} testId="t-filing-ready" />
      <Stat label="Not ready" value={notReady} testId="t-filing-notready" />
      <span className="t-agst-note">Alt+J: Export JSON · F8: Filing Status</span>
    </div>
  );

  if (issuesView)
    return (
      <IssuesView
        issues={f.issues}
        title={`${RETURN_NAME[ret]} — Not Ready for Filing`}
        periodText={periodText}
        caption={caption}
        strip={strip}
        table={table}
      />
    );

  return (
    <SummaryView
      ret={ret}
      sections={f.sections}
      total={f.total}
      ready={f.ready}
      notReady={notReady}
      warnings={warnings}
      filingText={filing ? `Filed on ${formatDate(filing.filedOn)}, ARN ${filing.arn}` : 'Not Filed'}
      onIssues={showIssues}
      onStatus={status}
      periodText={periodText}
      caption={caption}
      strip={strip}
      table={table}
    />
  );
}

function SummaryView({
  ret,
  sections,
  total,
  ready,
  notReady,
  warnings,
  filingText,
  onIssues,
  onStatus,
  periodText,
  caption,
  strip,
  table,
}: {
  ret: ReturnCode;
  sections: FilingSection[];
  total: number;
  ready: number;
  notReady: number;
  warnings: number;
  filingText: string;
  onIssues: () => void;
  onStatus: () => void;
  periodText: string;
  caption: ReactNode;
  strip: ReactNode;
  table: ReturnType<typeof useTableState>;
}) {
  const nav = useNav();
  const columns: VColumn[] = [
    { key: 'name', label: <Spaced>Particulars</Spaced>, exportLabel: 'Particulars' },
    { key: 'table', label: 'Table', width: 124, align: 'left', rule: true },
    { key: 'count', label: 'Voucher Count', width: 90 },
    ...taxColumns({ total: false }),
    { key: 'value', label: ret === 'R1' ? 'Invoice Value' : 'Total', width: AMT + 12 },
  ];
  const rows = useMemo<VRow[]>(() => {
    const out: VRow[] = [{ key: 'h-sum', cells: { name: 'Returns Summary' }, bold: true }];
    const stat = (key: string, label: string, n: number, onEnter?: () => void) =>
      out.push({
        key,
        level: 1,
        cells: { name: label, count: String(n) },
        raw: { name: label, count: n },
        onEnter,
        selectable: true,
      });
    stat('s-total', 'Total number of vouchers for the period', total);
    stat('s-ready', ret === 'R1' ? 'Included in the JSON (ready for filing)' : 'Ready for filing', ready);
    stat('s-notready', 'Not ready for filing (corrections needed)', notReady, onIssues);
    stat('s-warn', 'Warnings (included, check before filing)', warnings, onIssues);
    out.push({ key: 'gap1', cells: {} });
    out.push({ key: 'h-ret', cells: { name: 'Return View (JSON)' }, bold: true });
    for (const s of sections) {
      const cells = {
        name: s.label,
        table: s.table,
        count: String(s.count),
        taxable: fa(s.taxable),
        igst: fa(s.igst),
        cgst: fa(s.cgst),
        sgst: fa(s.sgst),
        cess: fa(s.cess),
        value: fa(s.value),
      };
      out.push({
        key: `sec-${s.id}`,
        level: 1,
        cells,
        raw: {
          name: s.label,
          table: s.table,
          count: s.count,
          taxable: s.taxable,
          igst: s.igst,
          cgst: s.cgst,
          sgst: s.sgst,
          cess: s.cess,
          value: s.value,
        },
        onEnter: s.drill ? () => nav.push(s.drill!.screen, s.drill!.params) : undefined,
        selectable: true,
      });
    }
    out.push({ key: 'gap2', cells: {} });
    out.push({ key: 'h-status', cells: { name: 'Return Status' }, bold: true });
    out.push({
      key: 's-status',
      level: 1,
      cells: { name: filingText },
      raw: { name: filingText },
      onEnter: onStatus,
    });
    return out;
  }, [sections, total, ready, notReady, warnings, filingText, onIssues, onStatus, nav, ret]);
  const liability = sections.filter((s) =>
    ret === 'R1'
      ? ['b2b', 'b2cl', 'b2cs', 'cdnr', 'cdnur', 'exp'].includes(s.id)
      : ['osup_det', 'osup_zero', 'isup_rev'].includes(s.id),
  );
  const sum = (k: 'taxable' | 'igst' | 'cgst' | 'sgst' | 'cess') =>
    round2(liability.reduce((s, x) => s + x[k], 0));
  const totals = {
    name: <Spaced>Total Liability</Spaced>,
    taxable: fa(sum('taxable')),
    igst: fa(sum('igst')),
    cgst: fa(sum('cgst')),
    sgst: fa(sum('sgst')),
    cess: fa(sum('cess')),
  };
  const title = `${RETURN_NAME[ret]} — Export JSON`;
  useReportExport(() =>
    tableExport(
      title,
      periodText,
      columns,
      rows,
      { ...totals, name: 'Total Liability' },
      {
        name: 'Total Liability',
        taxable: sum('taxable'),
        igst: sum('igst'),
        cgst: sum('cgst'),
        sgst: sum('sgst'),
        cess: sum('cess'),
      },
    ),
  );
  return (
    <div className="t-agst-screen" data-testid="t-gst-filing" data-ret={ret}>
      {strip}
      <div className="t-agst-body">
        <VTable
          columns={columns}
          rows={rows}
          totals={totals}
          state={table}
          leftCols={2}
          captionLeft={caption}
          captionRight={<CompanyCaption sub={RETURN_NAME[ret]} period={periodText} />}
          testId="t-gst-filing-table"
        />
      </div>
    </div>
  );
}

function IssuesView({
  issues,
  title,
  periodText,
  caption,
  strip,
  table,
}: {
  issues: FilingIssue[];
  title: string;
  periodText: string;
  caption: ReactNode;
  strip: ReactNode;
  table: ReturnType<typeof useTableState>;
}) {
  const nav = useNav();
  const app = useTally();
  const columns: VColumn[] = [
    { key: 'date', label: 'Date', width: 82 },
    { key: 'party', label: 'Particulars' },
    { key: 'type', label: 'Vch Type', width: 104 },
    { key: 'no', label: 'Vch No.', width: 96, align: 'right' },
    { key: 'value', label: 'Value', width: AMT, rule: true },
    { key: 'status', label: 'Status', width: 80, align: 'left', rule: true },
    { key: 'issue', label: 'Correction needed', width: 380, align: 'left' },
    { key: 'fix', label: 'Correct in', width: 84, align: 'left' },
  ];
  const rows = useMemo<VRow[]>(
    () =>
      issues.map((i) => {
        const cells = {
          date: formatDate(i.date),
          party: i.party,
          type: i.voucherType,
          no: i.number,
          value: i.voucherId ? fa(i.value) : '',
          status: i.severity === 'error' ? 'Not ready' : 'Warning',
          issue: i.message,
          fix: FIX_LABELS[i.fix.kind],
        };
        return {
          key: i.key,
          cells: {
            ...cells,
            status: (
              <span className={i.severity === 'error' ? 't-agst-status-cancelled' : 't-agst-status-pending'}>
                {cells.status}
              </span>
            ),
            issue: <span title={i.message}>{i.message}</span>,
          },
          raw: { ...cells, value: i.voucherId ? i.value : null },
          onEnter: () => openFix(app, nav, i),
        };
      }),
    [issues, nav, app],
  );
  useReportExport(() => tableExport(title, periodText, columns, rows));
  return (
    <div className="t-agst-screen" data-testid="t-gst-filing-issues">
      {strip}
      <div className="t-agst-body">
        <VTable
          columns={columns}
          rows={rows}
          state={table}
          leftCols={4}
          captionLeft={caption}
          captionRight={<CompanyCaption sub="Not Ready for Filing" period={periodText} />}
          emptyText="All the vouchers are ready for filing."
          testId="t-gst-filing-table"
        />
      </div>
    </div>
  );
}

/* ---------------------------------------------------------- return status */

export function ReturnStatusScreen({ params }: ScreenProps<{ from?: string }>) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const table = useTableState();
  const [fy, setFy] = useState<ISODate>(() => financialYearStart(params.from || app.date));
  const months = useMemo(() => monthsOfPeriod(fy, fyEnd(fy)), [fy]);
  const filings = books.data.gstFilings;
  const columns: VColumn[] = [
    { key: 'month', label: 'Return Period' },
    { key: 'r1', label: 'Status', group: 'GSTR-1', width: 100, align: 'left', rule: true },
    { key: 'r1arn', label: 'ARN', group: 'GSTR-1', width: 150, align: 'left' },
    { key: 'r1date', label: 'Filed On', group: 'GSTR-1', width: 86, align: 'left' },
    { key: 'r3', label: 'Status', group: 'GSTR-3B', width: 100, align: 'left', rule: true },
    { key: 'r3arn', label: 'ARN', group: 'GSTR-3B', width: 150, align: 'left' },
    { key: 'r3date', label: 'Filed On', group: 'GSTR-3B', width: 86, align: 'left' },
  ];
  const rows = useMemo<VRow[]>(
    () =>
      months.map((m) => {
        const fp = periodOf(m.from);
        const company = { ...books.data, gstFilings: filings };
        const a = filingOf(company, 'GSTR-1', fp);
        const b = filingOf(company, 'GSTR-3B', fp);
        const cells = {
          month: `${periodLabel(fp)}  (${fp})`,
          r1: a ? 'Filed' : 'Not Filed',
          r1arn: a?.arn ?? '',
          r1date: a ? formatDate(a.filedOn) : '',
          r3: b ? 'Filed' : 'Not Filed',
          r3arn: b?.arn ?? '',
          r3date: b ? formatDate(b.filedOn) : '',
        };
        const tone = (filed: boolean, text: string) => (
          <span className={filed ? 't-agst-status-generated' : 't-agst-status-pending'}>{text}</span>
        );
        return {
          key: fp,
          cells: { ...cells, r1: tone(Boolean(a), cells.r1), r3: tone(Boolean(b), cells.r3) },
          raw: cells,
          onEnter: () => nav.push('gst.filing', { ret: 'R1', from: m.from, to: m.to }),
        };
      }),
    [months, books.data, filings, nav],
  );
  const changeFy = () =>
    void changePeriod(app, fy, fyEnd(fy)).then((r) => r && setFy(financialYearStart(r.from)));
  const markFiled = (row: VRow | null) => {
    const m = months.find((x) => periodOf(x.from) === row?.key);
    if (!m) return;
    void pickOne(
      app,
      'Select Return',
      RETURN_CHOICES.map((r) => ({ id: r.id, label: r.label })),
    ).then((id) => id && void openFilingStatus(app, id as ReturnCode, m.from, m.to));
  };
  useReportKeys({
    F2: changeFy,
    'Alt+F2': changeFy,
    'Ctrl+H': () => chooseView(app, nav, 'Change View', FILING_VIEWS, 'replace'),
    'Ctrl+L': () => app.notify('This view has no options to save.', 'info'),
  });
  useButtons(
    reportButtons({
      fkeys: [{ key: 'F8', label: 'Filing Status' }],
      configure: false,
      exceptions: false,
      hiddenCount: table.hidden.flat().length,
    }).filter((b) => b.key !== 'Ctrl+F' && b.key !== 'Alt+F' && b.key !== 'Ctrl+B'),
  );
  const periodText = formatPeriod(fy, fyEnd(fy));
  useReportExport(() => tableExport('Return Filing Status', periodText, columns, rows));
  return (
    <div className="t-agst-screen" data-testid="t-gst-return-status">
      <div className="t-agst-body">
        <VTable
          columns={columns}
          rows={rows}
          state={table}
          onKey={(combo, row) => {
            if (combo !== 'F8') return false;
            markFiled(row);
            return true;
          }}
          captionLeft={
            <span>
              GSTIN/UIN: <b>{books.data.gstin || 'Not specified'}</b>
            </span>
          }
          captionRight={<CompanyCaption sub="Return Filing Status" period={periodText} />}
          testId="t-gst-return-status-table"
        />
      </div>
    </div>
  );
}
