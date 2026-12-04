'use client';

/**
 * Edit Log reports (Display More Reports → Edit Log, Go To):
 *
 *   report.edit-log-vouchers   Voucher Edit Log — vouchers of the period with their changes (F2/Alt+F2 period)
 *   report.edit-log-masters    Master Edit Log — masters with their changes, by type
 *   report.edit-log {recordId} Edit Log of one voucher / master: Version, Action, Altered By, Date, Time
 *                              (Enter → report.edit-log-version, read only)
 *
 * The log can be read, exported (Ctrl+E) and printed (Ctrl+P), never altered or deleted.
 */
import { useMemo, useState } from 'react';
import { formatDate, formatPeriod } from '@/lib/tally/format';
import {
  editLogEnabled,
  loggedRecords,
  logByRecord,
  versionsOf,
  type LoggedRecord,
} from '@/lib/tally/store/edit-log';
import type { ISODate, Kind, Voucher } from '@/lib/tally/types';
import { useBooks, useButtons, useNav, useTally, useTitle } from '../../core/app';
import { useReportExport } from '../../core/export';
import type { Column } from '../../ui/Report';
import { ReportHead, usePeriodKeys, useReportQuit } from '../reports-books/common';
import { exportRows, VirtualTable, type VRow } from '../reports-books/VirtualTable';
import {
  actionLabel,
  KIND_ONE,
  masterLogSections,
  masterName,
  stamp,
  voucherInfo,
  voucherLogRows,
} from './logic';
import './edit-log.css';

const VOUCHER_KINDS: ReadonlySet<Kind> = new Set<Kind>(['voucher']);

function useLogOff(): string | undefined {
  const books = useBooks();
  return editLogEnabled(books.data)
    ? undefined
    : 'Edit Log is not enabled for this company (F11: Company Features → Enable Edit Log).';
}

const listButtons = (hasRow: boolean) => [
  { key: 'F2', label: 'Period' },
  { key: 'F3', label: 'Company' },
  { key: 'Ctrl+Q', label: 'Quit', bar: 'bottom' as const },
  { key: 'Enter', label: 'Display', bar: 'bottom' as const, disabled: !hasRow },
];

/* ======================================================= Voucher Edit Log */

export function VoucherEditLog() {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const off = useLogOff();
  const [period, setPeriod] = useState<{ from: ISODate; to: ISODate }>(() => ({ ...app.period }));
  usePeriodKeys(period, setPeriod, 'period');
  useReportQuit();
  const logList = app.store.list(books.companyId, 'editLog');
  const records = useMemo(
    () => loggedRecords(app.store, books.companyId, VOUCHER_KINDS),
    // the log slice and the books (current vouchers) are what the list is made of
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [app.store, books, logList],
  );
  const list = useMemo(
    () => voucherLogRows(books, records, period.from, period.to),
    [books, records, period],
  );
  useButtons(listButtons(list.length > 0));

  const columns: Column[] = [
    { key: 'date', label: 'Date', width: 90 },
    { key: 'part', label: <span className="t-rb-letter">Particulars</span> },
    { key: 'type', label: 'Vch Type', width: 130 },
    { key: 'no', label: 'Vch No.', width: 80 },
    { key: 'ver', label: 'Version', width: 70, align: 'right' },
    { key: 'action', label: 'Last Action', width: 100 },
    { key: 'user', label: 'Altered By', width: 150 },
    { key: 'on', label: 'Altered On', width: 150 },
  ];
  const rows = useMemo<VRow[]>(
    () =>
      list.map((r) => {
        const s = stamp(r.lastAt);
        return {
          key: r.recordId,
          className: r.deleted ? 't-el-deleted' : undefined,
          cells: {
            date: formatDate(r.info.date),
            part: (
              <span className="t-rb-part">
                {r.info.particulars}
                {r.deleted ? <span className="t-el-note">(Deleted)</span> : null}
              </span>
            ),
            type: r.info.type,
            no: r.info.number,
            ver: String(r.versions),
            action: actionLabel(r.lastAction),
            user: r.lastUser,
            on: `${s.date} ${s.time}`,
          },
          text: {
            date: formatDate(r.info.date),
            part: `${r.info.particulars}${r.deleted ? ' (Deleted)' : ''}`,
            type: r.info.type,
            no: r.info.number,
            ver: r.versions,
            action: actionLabel(r.lastAction),
            user: r.lastUser,
            on: `${s.date} ${s.time}`,
          },
          onEnter: () => nav.push('report.edit-log', { recordId: r.recordId }),
        };
      }),
    [list, nav],
  );
  useReportExport(() => ({
    title: 'Voucher Edit Log',
    subtitle: formatPeriod(period.from, period.to),
    columns: [
      'Date',
      'Particulars',
      'Vch Type',
      'Vch No.',
      'Version',
      'Last Action',
      'Altered By',
      'Altered On',
    ],
    rows: exportRows(columns, rows),
  }));

  return (
    <div className="t-rb-screen" data-testid="t-edit-log-vouchers">
      <VirtualTable
        columns={columns}
        rows={rows}
        headerTop={
          <ReportHead
            title="Voucher Edit Log"
            sub={off ?? `${list.length} voucher${list.length === 1 ? '' : 's'} with changes`}
            right={formatPeriod(period.from, period.to)}
            rightSub={books.company.data.name}
          />
        }
        emptyText="No voucher of this period has been created or changed while the Edit Log was on."
        testId="t-edit-log-vouchers-table"
      />
    </div>
  );
}

/* ======================================================== Master Edit Log */

export function MasterEditLog() {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  const off = useLogOff();
  useReportQuit();
  const logList = app.store.list(books.companyId, 'editLog');
  const sections = useMemo(() => {
    const recs = loggedRecords(app.store, books.companyId).filter((r) => r.kind !== 'voucher');
    // Import / restore markers live under the company: list the company even with markers only.
    if (!recs.some((r) => r.recordId === books.companyId)) {
      const markers = (logByRecord(app.store, books.companyId).get(books.companyId) ?? []).filter(
        (e) => e.data.version === 0,
      );
      const last = markers[markers.length - 1];
      if (last) {
        recs.push({
          recordId: books.companyId,
          kind: 'company',
          changes: markers.length,
          versions: 1,
          lastAction: 'import',
          lastUser: last.data.user,
          lastAt: last.data.at,
          deleted: false,
          data: books.company.data,
        });
      }
    }
    return masterLogSections(recs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.store, books, logList]);
  const count = sections.reduce((s, x) => s + x.items.length, 0);
  useButtons(listButtons(count > 0).filter((b) => b.key !== 'F2'));

  const columns: Column[] = [
    { key: 'part', label: <span className="t-rb-letter">Particulars</span> },
    { key: 'type', label: 'Type of Master', width: 150 },
    { key: 'ver', label: 'Version', width: 70, align: 'right' },
    { key: 'action', label: 'Last Action', width: 100 },
    { key: 'user', label: 'Altered By', width: 150 },
    { key: 'on', label: 'Altered On', width: 150 },
  ];
  const rows = useMemo<VRow[]>(() => {
    const out: VRow[] = [];
    for (const s of sections) {
      out.push({ key: `h:${s.kind}`, bold: true, cells: { part: s.label }, text: { part: s.label } });
      for (const r of s.items) {
        const at = stamp(r.lastAt);
        out.push({
          key: r.recordId,
          level: 1,
          className: r.deleted ? 't-el-deleted' : undefined,
          cells: {
            part: (
              <span>
                {r.name}
                {r.deleted ? <span className="t-el-note">(Deleted)</span> : null}
              </span>
            ),
            type: s.label,
            ver: String(r.versions),
            action: actionLabel(r.lastAction),
            user: r.lastUser,
            on: `${at.date} ${at.time}`,
          },
          text: {
            part: `${r.name}${r.deleted ? ' (Deleted)' : ''}`,
            type: s.label,
            ver: r.versions,
            action: actionLabel(r.lastAction),
            user: r.lastUser,
            on: `${at.date} ${at.time}`,
          },
          onEnter: () => nav.push('report.edit-log', { recordId: r.recordId }),
        });
      }
    }
    return out;
  }, [sections, nav]);
  useReportExport(() => ({
    title: 'Master Edit Log',
    subtitle: books.company.data.name,
    columns: ['Particulars', 'Type of Master', 'Version', 'Last Action', 'Altered By', 'Altered On'],
    rows: exportRows(columns, rows),
  }));

  return (
    <div className="t-rb-screen" data-testid="t-edit-log-masters">
      <VirtualTable
        columns={columns}
        rows={rows}
        headerTop={
          <ReportHead
            title="Master Edit Log"
            sub={off ?? `${count} master${count === 1 ? '' : 's'} with changes`}
            right={books.company.data.name}
          />
        }
        emptyText="No master has been created or changed while the Edit Log was on."
        testId="t-edit-log-masters-table"
      />
    </div>
  );
}

/* ================================================== Edit Log of a record */

export interface RecordLogParams {
  recordId: string;
}

/** "Sales No. 12 dated 4-Dec-26" / "Ledger: Cash". */
export function recordCaption(
  books: ReturnType<typeof useBooks>,
  kind: Kind | undefined,
  data: unknown,
): string {
  if (!data) return '';
  if (kind === 'voucher') {
    const i = voucherInfo(books, data as Voucher);
    return `${i.type}${i.number ? ` No. ${i.number}` : ''} dated ${formatDate(i.date)}${i.particulars ? ` — ${i.particulars}` : ''}`;
  }
  return `${kind ? KIND_ONE[kind] : 'Master'}: ${masterName(data)}`;
}

export function RecordEditLog({ params }: { params: RecordLogParams }) {
  const app = useTally();
  const nav = useNav();
  const books = useBooks();
  useReportQuit();
  const entries = logByRecord(app.store, books.companyId).get(params.recordId);
  const live = app.store.get(params.recordId);
  const versions = useMemo(() => versionsOf(entries ?? [], live?.data), [entries, live]);
  const kind: Kind | undefined =
    entries?.find((e) => e.data.version > 0)?.data.recordKind ?? live?.kind ?? undefined;
  const latest = live?.data ?? [...versions].reverse().find((v) => v.data)?.data;
  const caption = recordCaption(books, kind, latest);
  useTitle(
    kind === 'voucher' ? 'Voucher Edit Log' : kind && kind !== 'company' ? 'Master Edit Log' : 'Edit Log',
  );
  const chainCount = versions.filter((v) => v.version > 0).length;
  useButtons(listButtons(chainCount > 0).filter((b) => b.key !== 'F2'));

  const columns: Column[] = [
    { key: 'ver', label: 'Version', width: 80 },
    { key: 'action', label: 'Action', width: 110 },
    { key: 'user', label: 'Altered By' },
    { key: 'date', label: 'Date', width: 100 },
    { key: 'time', label: 'Time', width: 80 },
    { key: 'remarks', label: 'Remarks', width: 300 },
  ];
  const rows = useMemo<VRow[]>(
    () =>
      versions.map((v, i) => {
        const s = stamp(v.at);
        const remarks =
          v.version === 0
            ? `${v.note ?? 'Import'}${v.count ? ` (${v.count.toLocaleString('en-IN')} records)` : ''}`
            : v.action === 'original'
              ? 'Before the Edit Log was enabled'
              : v.isCurrent
                ? 'Current version'
                : v.action === 'delete'
                  ? 'Deleted'
                  : '';
        const ver = v.version === 0 ? '' : String(v.version);
        return {
          key: v.entryId ?? `v${v.version}-${i}`,
          className: v.version === 0 ? 't-el-marker' : undefined,
          cells: {
            ver,
            action: actionLabel(v.action),
            user: v.user || (v.action === 'original' ? '' : 'Guest'),
            date: s.date,
            time: s.time,
            remarks,
          },
          text: { ver, action: actionLabel(v.action), user: v.user, date: s.date, time: s.time, remarks },
          onEnter:
            v.version > 0 && v.data
              ? () => nav.push('report.edit-log-version', { recordId: params.recordId, version: v.version })
              : undefined,
        };
      }),
    [versions, nav, params.recordId],
  );
  useReportExport(() => ({
    title: 'Edit Log',
    subtitle: caption,
    columns: ['Version', 'Action', 'Altered By', 'Date', 'Time', 'Remarks'],
    rows: exportRows(columns, rows),
  }));

  return (
    <div className="t-rb-screen" data-testid="t-edit-log-record">
      <VirtualTable
        columns={columns}
        rows={rows}
        headerTop={
          <ReportHead
            title="Edit Log"
            sub={caption}
            right={`${chainCount} version${chainCount === 1 ? '' : 's'}`}
            rightSub={books.company.data.name}
          />
        }
        emptyText="No change of this record has been logged."
        testId="t-edit-log-record-table"
      />
    </div>
  );
}

export type { LoggedRecord };
