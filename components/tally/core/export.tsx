'use client';

/**
 * CONTRACT: report screens register the table they show, so the utilities area
 * can export it (Ctrl+E / Alt+E → Current), print it (Ctrl+P / Alt+P) or share
 * it (Alt+M) without knowing anything about the report.
 *
 *   useReportExport(() => ({
 *     title: 'Trial Balance',
 *     subtitle: '1-Apr-26 to 31-Mar-27',
 *     columns: ['Particulars', 'Debit', 'Credit'],
 *     rows: [['Capital Account', '', 100000], …],
 *   }));
 *
 * The callback runs only when an export is requested (cheap to register).
 *
 * Optional extras (all additive):
 *   · boldRows — rows printed bold in Excel / PDF (default: lines starting with "Total" / "Grand Total").
 *   · supports / applied — export options the report can apply ('detailed', 'narration', 'opening');
 *     the Ctrl+E Export screen shows them and calls the callback again with the chosen values:
 *       useReportExport((opts) => build({ detailed: opts?.detailed ?? view.detailed }))
 *   · xml — the report's own XML (Data Interchange); otherwise a generic table XML is written.
 *
 * Vouchers register the voucher on screen with useVoucherExport(), so Ctrl+E / Ctrl+M /
 * Ctrl+Alt+W on a voucher produce its PDF (invoice layout for Sales / Purchase).
 */
import { useContext, useLayoutEffect, useRef } from 'react';
import type { Books } from '@/lib/tally/engine/books';
import type { TallyRecord } from '@/lib/tally/types';
import { ScreenInstanceContext, useScreen } from './app';

export type ExportOption = 'detailed' | 'narration' | 'opening';
export type ExportOptions = Partial<Record<ExportOption, boolean>>;

export interface ExportTable {
  title: string;
  subtitle?: string;
  columns: string[];
  /** Numbers stay numbers (for Excel/CSV); strings are printed as-is. */
  rows: (string | number | null)[][];
  /** Rows (indices into `rows`) printed bold in Excel / PDF. */
  boldRows?: number[];
  /** Export options this report can apply (Ctrl+E shows them). */
  supports?: ExportOption[];
  /** The values those options have in this table (default: false). */
  applied?: ExportOptions;
  /** The report's own XML (Data Interchange). */
  xml?: () => string;
}

type Getter = (opts?: ExportOptions) => ExportTable;
const exporters = new Map<number, Getter>();

export function useReportExport(get: Getter): void {
  const screen = useScreen();
  const ref = useRef(get);
  useLayoutEffect(() => {
    ref.current = get;
  });
  useLayoutEffect(() => {
    exporters.set(screen.instance, (opts) => ref.current(opts));
    return () => {
      exporters.delete(screen.instance);
    };
  }, [screen.instance]);
}

/** The exportable table of a screen instance (the top screen), or null. */
export function getExportFor(instance: number, opts?: ExportOptions): ExportTable | null {
  return exporters.get(instance)?.(opts) ?? null;
}

/* ---------------------------------------------------------------- vouchers */

export interface VoucherExport {
  books: Books;
  voucher: TallyRecord<'voucher'>;
}

const voucherExporters = new Map<number, () => VoucherExport | null>();

/** Register the voucher shown by a screen (read only when an export / share is requested). */
export function useVoucherExport(get: () => VoucherExport | null): void {
  // Null-safe: a voucher form rendered outside a screen (e.g. in a dialog) registers nothing.
  const instance = useContext(ScreenInstanceContext)?.instance ?? null;
  const ref = useRef(get);
  useLayoutEffect(() => {
    ref.current = get;
  });
  useLayoutEffect(() => {
    if (instance === null) return;
    voucherExporters.set(instance, () => ref.current());
    return () => {
      voucherExporters.delete(instance);
    };
  }, [instance]);
}

/** The voucher a screen instance shows, or null. */
export function getVoucherFor(instance: number): VoucherExport | null {
  return voucherExporters.get(instance)?.() ?? null;
}
