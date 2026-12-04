'use client';

/**
 * Shared pieces of the advanced GST screens (GSTR-2A/2B, GSTR-9, e-Way Bill,
 * e-Invoice, GST Rate Setup). The windowed report table, captions, period, filter
 * and button-bar helpers come from the GST report area (reports-inventory/common).
 */
import { useState, type ReactNode } from 'react';
import { financialYearStart } from '@/lib/tally/defaults';
import { fyEnd, formatAmount } from '@/lib/tally/format';
import type { TallyApp } from '../../core/app';
import { PRIORITY, useKeys } from '../../core/keys';
import { DialogFrame } from '../../ui/Dialog';
import { downloadFile } from '../utilities/files';
import { useReportPeriod, type VColumn } from '../reports-inventory/common';
import type { ViewChoice } from '../reports-inventory/views';
import './adv-gst.css';

export {
  applyFilter,
  chooseView,
  CompanyCaption,
  fa,
  filterText,
  isFilterActive,
  NO_FILTER,
  passes,
  pickOne,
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
} from '../reports-inventory/common';

export const AMT = 108;

/** Ctrl+H "Change View" between the GST reports. */
export const GST_REPORT_VIEWS: ViewChoice[] = [
  { id: 'g1', label: 'GSTR-1', screen: 'report.gstr1' },
  { id: 'g3', label: 'GSTR-3B', screen: 'report.gstr3b' },
  { id: 'g2a', label: 'GSTR-2A', screen: 'report.gstr2a' },
  { id: 'g2b', label: 'GSTR-2B', screen: 'report.gstr2b' },
  { id: 'g9', label: 'GSTR-9', screen: 'report.gstr9' },
  { id: 'ewb', label: 'e-Way Bill', screen: 'report.eway-bill' },
  { id: 'einv', label: 'e-Invoice', screen: 'report.einvoice' },
  { id: 'rate', label: 'GST Rate Setup', screen: 'report.gst-rate-setup' },
];

/** Taxable + IGST / CGST / SGST / Cess / Tax columns (GSTR-1 / 3B order). */
export function taxColumns(
  opts: { count?: boolean; taxableLabel?: string; total?: boolean } = {},
): VColumn[] {
  return [
    ...(opts.count
      ? [{ key: 'count', label: 'Voucher Count', width: 90, rule: true } satisfies VColumn]
      : []),
    { key: 'taxable', label: opts.taxableLabel ?? 'Taxable Amount', width: AMT + 12, rule: !opts.count },
    { key: 'igst', label: 'IGST', width: AMT },
    { key: 'cgst', label: 'CGST', width: AMT },
    { key: 'sgst', label: 'SGST/UTGST', width: AMT },
    { key: 'cess', label: 'Cess', width: 80 },
    ...(opts.total === false ? [] : [{ key: 'tax', label: 'Tax Amount', width: AMT } satisfies VColumn]),
  ];
}

/** Report period snapped to the financial year (annual returns). */
export function useFyPeriod(params: { from?: string; to?: string }) {
  const p = useReportPeriod(params);
  const from = financialYearStart(p.from);
  return { ...p, from, to: fyEnd(from) };
}

/** Save a JSON file in the browser's Downloads. */
export function saveJson(data: unknown, filename: string): void {
  downloadFile(JSON.stringify(data, null, 2), filename, 'application/json');
}

/** "₹ 50,000.00". */
export function rupees(n: number): string {
  return `₹ ${formatAmount(n)}`;
}

/** A line of the GST summary box ("Pending : 12"). */
export function Stat({ label, value, testId }: { label: string; value: ReactNode; testId?: string }) {
  return (
    <span className="t-agst-stat" data-testid={testId}>
      {label} : <b>{value}</b>
    </span>
  );
}

/* ------------------------------------------------------ validation list -- */

export interface IssueGroup {
  title: string;
  issues: string[];
}

function IssuesDialog({
  title,
  groups,
  ready,
  question,
  onDone,
}: {
  title: string;
  groups: IssueGroup[];
  ready: number;
  question: string;
  onDone: (yes: boolean) => void;
}) {
  const [scroll, setScroll] = useState<HTMLDivElement | null>(null);
  useKeys(
    (k) => {
      switch (k.combo) {
        case 'y':
        case 'Y':
        case 'Enter':
        case 'Ctrl+A':
          onDone(ready > 0);
          return true;
        case 'n':
        case 'N':
        case 'Esc':
          onDone(false);
          return true;
        case 'Down':
          scroll?.scrollBy({ top: 40 });
          return true;
        case 'Up':
          scroll?.scrollBy({ top: -40 });
          return true;
        case 'PageDown':
          scroll?.scrollBy({ top: 300 });
          return true;
        case 'PageUp':
          scroll?.scrollBy({ top: -300 });
          return true;
      }
      return true;
    },
    { modal: true, priority: PRIORITY.dialog },
  );
  const count = groups.reduce((s, g) => s + g.issues.length, 0);
  return (
    <DialogFrame title={title} width={620} onClose={() => onDone(false)}>
      <div className="t-agst-issues" data-testid="t-agst-issues">
        <div className="t-agst-issues-head">
          {count
            ? `${groups.length} voucher(s) need more information (${count} item${count === 1 ? '' : 's'}):`
            : 'All the vouchers have the information needed.'}
        </div>
        <div className="t-agst-issues-list" ref={setScroll}>
          {groups.map((g, i) => (
            <div key={i} className="t-agst-issue-group">
              <div className="t-agst-issue-title">{g.title}</div>
              {g.issues.map((x, j) => (
                <div key={j} className="t-agst-issue">
                  • {x}
                </div>
              ))}
            </div>
          ))}
        </div>
        <div className="t-agst-issues-foot">
          {ready > 0 ? (
            <>
              <span>{question}</span>
              <span className="t-agst-yesno">
                <button
                  type="button"
                  className="t-agst-link"
                  onClick={() => onDone(true)}
                  data-testid="t-agst-issues-yes"
                >
                  Yes
                </button>
                {' or '}
                <button
                  type="button"
                  className="t-agst-link"
                  onClick={() => onDone(false)}
                  data-testid="t-agst-issues-no"
                >
                  No
                </button>
              </span>
            </>
          ) : (
            <>
              <span>Nothing can be exported until the information is filled in.</span>
              <button
                type="button"
                className="t-agst-link"
                onClick={() => onDone(false)}
                data-testid="t-agst-issues-no"
              >
                OK
              </button>
            </>
          )}
        </div>
      </div>
    </DialogFrame>
  );
}

/** Show what is missing before an export; resolves true to export the `ready` documents. */
export function confirmIssues(
  app: TallyApp,
  title: string,
  groups: IssueGroup[],
  ready: number,
  question: string,
): Promise<boolean> {
  return app
    .openDialog<boolean>((close) => (
      <IssuesDialog
        title={title}
        groups={groups}
        ready={ready}
        question={question}
        onDone={(yes) => close(yes)}
      />
    ))
    .then((v) => Boolean(v));
}
