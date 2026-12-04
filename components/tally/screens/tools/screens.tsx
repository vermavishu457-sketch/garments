'use client';

/**
 * Screens of the "tools" area (report frame, Esc goes back, Ctrl+E / Ctrl+P export & print):
 *
 *   tools.notifications   Ctrl+Alt+N  Notifications (unsaved changes, conflicts, post-dated, negatives …)
 *   tools.rewrite         Ctrl+Alt+R  Rewrite Data — result of rebuilding the company's indexes
 *   tools.build-info      Ctrl+Alt+B  Build Information
 *   tools.tdl             Ctrl+Alt+T  TDL & Add-On Details
 */
import { useMemo, useSyncExternalStore } from 'react';
import { formatDate, formatPeriod } from '@/lib/tally/format';
import { useButtons, useMaybeBooks, useNav, useTally } from '../../core/app';
import { useReportExport } from '../../core/export';
import { ReportCaption, ReportTable, type Column, type Row } from '../../ui/Report';
import type { RewriteIssue } from './logic';
import './tools.css';

/** Build stamp shown by Ctrl+Alt+B (bumped with each release of the books app). */
export const BUILD_INFO = {
  release: '6.2 (compatible)',
  build: '2026.12',
  dataFormat: 'Tally XML (TallyPrime 4.x–6.x, Tally.ERP 9), JSON backup',
};

interface InfoRow {
  key: string;
  label: string;
  value: string;
  bold?: boolean;
  heading?: boolean;
  onEnter?: () => void;
}

function InfoReport({
  title,
  rows,
  valueLabel = 'Details',
  testId,
  caption,
}: {
  title: string;
  rows: InfoRow[];
  valueLabel?: string;
  testId: string;
  caption?: string;
}) {
  const app = useTally();
  const columns: Column[] = [
    { key: 'label', label: 'Particulars' },
    { key: 'value', label: valueLabel, width: 'minmax(0, 45%)' },
  ];
  const tableRows: Row[] = rows.map((r) => ({
    key: r.key,
    level: r.heading ? 0 : 1,
    bold: r.bold || r.heading,
    cells: {
      label: r.heading ? <span className="t-tools-head">{r.label}</span> : r.label,
      value: r.value,
    },
    onEnter: r.onEnter,
    selectable: !r.heading,
  }));
  useReportExport(() => ({
    title,
    subtitle: caption,
    columns: ['Particulars', valueLabel],
    rows: rows.map((r) => [r.label, r.value]),
  }));
  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
  ]);
  return (
    <div className="t-tools-report" data-testid={testId}>
      <ReportTable
        columns={columns}
        rows={tableRows}
        headerTop={<ReportCaption company={app.company?.data.name ?? app.brand} period={caption} />}
      />
    </div>
  );
}

/* ----------------------------------------------------------- notifications */

export function NotificationsScreen() {
  const app = useTally();
  const nav = useNav();
  const books = useMaybeBooks();
  const status = useSyncExternalStore(app.sync.subscribe, app.sync.getStatus, app.sync.getStatus);
  const dirty = app.store.dirtyCount();
  const conflicts = app.store.conflictedRows().length;

  const counts = useMemo(() => {
    if (!books) return null;
    let postDated = 0;
    let optional = 0;
    let cancelled = 0;
    for (const v of books.vouchers) {
      if (books.isPendingPostDated(v)) postDated++;
      if (v.data.isOptional) optional++;
      if (v.data.isCancelled) cancelled++;
    }
    return { postDated, optional, cancelled };
  }, [books]);

  const rows: InfoRow[] = [];
  rows.push({ key: 'h-data', label: 'Data', value: '', heading: true });
  rows.push({
    key: 'dirty',
    label: 'Changes not saved yet',
    value: dirty ? `${dirty} (press Ctrl+S to save)` : 'None — everything is saved',
    bold: dirty > 0,
    onEnter: dirty ? () => void app.save() : undefined,
  });
  rows.push({
    key: 'conflicts',
    label: 'Sync conflicts',
    value: conflicts ? `${conflicts} to review` : 'None',
    bold: conflicts > 0,
    onEnter: conflicts ? () => nav.push('data.sync') : undefined,
  });
  rows.push({
    key: 'sync',
    label: 'Synchronisation',
    value:
      app.mode === 'local'
        ? 'Local mode (books kept in this browser)'
        : status.phase === 'error'
          ? `Error: ${status.error ?? ''}`
          : status.phase === 'idle'
            ? 'Up to date'
            : status.phase,
    onEnter: app.mode === 'cloud' ? () => nav.push('data.sync') : undefined,
  });
  if (books && counts) {
    rows.push({ key: 'h-books', label: `Books of ${books.data.name}`, value: '', heading: true });
    rows.push({
      key: 'postdated',
      label: 'Post-dated vouchers waiting for their date',
      value: counts.postDated ? String(counts.postDated) : 'None',
      onEnter: counts.postDated ? () => nav.push('utility.post-dated') : undefined,
    });
    rows.push({
      key: 'optional',
      label: 'Optional vouchers',
      value: counts.optional ? String(counts.optional) : 'None',
      onEnter: counts.optional
        ? () => nav.push('report.exception-vouchers', { filter: 'optional' })
        : undefined,
    });
    rows.push({
      key: 'cancelled',
      label: 'Cancelled vouchers',
      value: counts.cancelled ? String(counts.cancelled) : 'None',
      onEnter: counts.cancelled
        ? () => nav.push('report.exception-vouchers', { filter: 'cancelled' })
        : undefined,
    });
    rows.push({
      key: 'negative-ledgers',
      label: 'Negative ledgers',
      value: 'Show report',
      onEnter: () => nav.push('report.negative-ledgers'),
    });
    rows.push({
      key: 'negative-stock',
      label: 'Negative stock',
      value: 'Show report',
      onEnter: () => nav.push('report.negative-stock'),
    });
  }
  rows.push({ key: 'h-app', label: 'Application', value: '', heading: true });
  rows.push({ key: 'updates', label: 'Updates', value: 'This is the latest release' });
  return (
    <InfoReport
      title="Notifications"
      rows={rows}
      valueLabel="Status"
      testId="t-tools-notifications"
      caption={formatDate(app.date)}
    />
  );
}

/* ------------------------------------------------------------ rewrite data */

export interface RewriteResult {
  companyName: string;
  records: number;
  masters: number;
  vouchers: number;
  ms: number;
  issues: RewriteIssue[];
  at: string;
}

export function RewriteScreen({ params }: { params: { result?: RewriteResult } }) {
  const r = params.result;
  const rows: InfoRow[] = r
    ? [
        { key: 'h', label: 'Rewrite completed', value: '', heading: true },
        { key: 'company', label: 'Company', value: r.companyName, bold: true },
        { key: 'records', label: 'Records rewritten', value: String(r.records) },
        { key: 'masters', label: 'Masters', value: String(r.masters) },
        { key: 'vouchers', label: 'Vouchers', value: String(r.vouchers) },
        { key: 'index', label: 'Indexes and balances', value: 'Rebuilt' },
        { key: 'time', label: 'Time taken', value: `${r.ms} ms` },
        {
          key: 'issues',
          label: 'Problems found',
          value: r.issues.length ? String(r.issues.length) : 'None',
          bold: r.issues.length > 0,
        },
        ...(r.issues.length ? [{ key: 'h2', label: 'Problems', value: '', heading: true }] : []),
        ...r.issues.slice(0, 500).map((x, i) => ({
          key: `i${i}`,
          label: `${x.kind}: ${x.name}`,
          value: x.problem,
        })),
      ]
    : [{ key: 'none', label: 'Nothing was rewritten', value: 'Open a company and press Ctrl+Alt+R' }];
  return (
    <InfoReport
      title="Rewrite Data"
      rows={rows}
      valueLabel="Result"
      testId="t-tools-rewrite"
      caption={r ? new Date(r.at).toLocaleString('en-IN') : undefined}
    />
  );
}

/* ------------------------------------------------------- build information */

export function BuildInfoScreen() {
  const app = useTally();
  const books = useMaybeBooks();
  const rows: InfoRow[] = [
    { key: 'h1', label: 'Product', value: '', heading: true },
    { key: 'product', label: 'Product', value: `${app.brand} Accounts Books`, bold: true },
    { key: 'release', label: 'Release', value: BUILD_INFO.release },
    { key: 'build', label: 'Build', value: BUILD_INFO.build },
    { key: 'format', label: 'Data exchange', value: BUILD_INFO.dataFormat },
    { key: 'h2', label: 'This computer', value: '', heading: true },
    {
      key: 'mode',
      label: 'Mode',
      value: app.mode === 'cloud' ? 'Cloud (saved to the server)' : 'Local (this browser)',
    },
    { key: 'user', label: 'User', value: app.user.name || app.user.email || 'Not signed in' },
    { key: 'records', label: 'Records in the local store', value: String(app.store.size()) },
    { key: 'companies', label: 'Companies', value: String(app.store.companies().length) },
    { key: 'language', label: 'Display / data entry language', value: 'English' },
    {
      key: 'browser',
      label: 'Browser',
      value: typeof navigator !== 'undefined' ? navigator.userAgent.replace(/^Mozilla\/5\.0 /, '') : '',
    },
  ];
  if (books) {
    rows.push({ key: 'h3', label: 'Company', value: '', heading: true });
    rows.push({ key: 'company', label: 'Company', value: books.data.name, bold: true });
    rows.push({
      key: 'period',
      label: 'Current period',
      value: formatPeriod(app.period.from, app.period.to),
    });
    rows.push({ key: 'vouchers', label: 'Vouchers', value: String(books.vouchers.length) });
    rows.push({ key: 'ledgers', label: 'Ledgers', value: String(books.ledgers.size) });
  }
  return <InfoReport title="Build Information" rows={rows} testId="t-tools-build" />;
}

/* --------------------------------------------------------- TDL / add-ons */

const BUILT_IN: [string, string][] = [
  ['Accounting, inventory and GST', 'Built in'],
  ['Payroll', 'Built in'],
  ['Tally XML import / export', 'Built in'],
  ['Calculator (Ctrl+N)', 'Built in'],
  ['GSTIN validation (Alt+L)', 'Built in, offline'],
];

export function TdlScreen() {
  const rows: InfoRow[] = [
    { key: 'h1', label: 'TDLs & Add-Ons', value: '', heading: true },
    { key: 'loaded', label: 'Loaded TDL files', value: 'None' },
    {
      key: 'support',
      label: 'Loading TDL / TCP files',
      value: 'Not supported — features are built into the app',
    },
    { key: 'h2', label: 'Built-in Modules', value: '', heading: true },
    ...BUILT_IN.map(([label, value], i) => ({ key: `b${i}`, label, value })),
  ];
  return <InfoReport title="TDL & Add-On Details" rows={rows} valueLabel="Status" testId="t-tools-tdl" />;
}
