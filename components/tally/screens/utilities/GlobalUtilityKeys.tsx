'use client';

/**
 * App-wide utility keys, mounted once in the Shell:
 *   Ctrl+E      Export the current report (Export screen: Excel .xlsx, PDF, CSV, JSON, XML, HTML)
 *               or the current voucher (PDF)
 *   Ctrl+P      Print the current report: the Print screen (P: Print through the browser's
 *               print preview, S: Save as PDF — a direct PDF download)
 *   Ctrl+M      E-mail the current report / voucher as a PDF (Web Share with the file;
 *               fallback: download + mail draft)
 *   Ctrl+Alt+W  WhatsApp the current report / voucher (same, fallback: download + WhatsApp)
 *   Ctrl+F1     Keyboard shortcuts (help)
 *
 * Screens that handle these keys themselves (vouchers print their own layout)
 * get them first: this runs just above the Shell's global priority.
 *
 * Also takes the automatic daily backup after a Save (export-tools/autoBackup).
 */
import './utilities.css';
import { useEffect, useState } from 'react';
import { onAfterSave, useNav, useTally, type TallyApp } from '../../core/app';
import {
  getExportFor,
  getVoucherFor,
  type ExportOption,
  type ExportOptions,
  type ExportTable,
  type VoucherExport,
} from '../../core/export';
import { PRIORITY, useKeys } from '../../core/keys';
import { DialogFrame } from '../../ui/Dialog';
import { ChoiceInput, TextInput, TForm, YesNoInput } from '../../ui/Form';
import { takeDailySnapshots } from '../export-tools/autoBackup';
import {
  companyHeader,
  defaultBaseName,
  FORMAT_CHOICES,
  ORIENTATION_CHOICES,
  pdfBytes,
  renderTable,
  saveBytes,
  type FileFormat,
  type Orientation,
} from '../export-tools/render';
import { shareVoucherPdf, voucherPdfName, vouchersPdf } from '../export-tools/voucherPdf';
import { InfoRows } from './fields';
import { printHtml, shareFile, type ShareChannel } from './files';
import { safeFileName, tableToPrintHtml, tableToText } from './io';

const NOTHING =
  'This screen has nothing to export. Open a report (e.g. Trial Balance, Day Book) and try again, or use Alt+E → Masters / Transactions.';

export function GlobalUtilityKeys() {
  const app = useTally();
  const nav = useNav();
  const top = nav.stack[nav.stack.length - 1]!;

  // Automatic backups: the first Save of a day snapshots each company (Alt+Y → Restore → Automatic Backups).
  useEffect(() => onAfterSave((store) => void takeDailySnapshots(store)), []);

  useKeys(
    (k) => {
      switch (k.combo) {
        case 'Ctrl+E':
          void exportCurrent(app, top.instance);
          return true;
        case 'Ctrl+P':
          void printCurrent(app, top.instance);
          return true;
        case 'Ctrl+M':
          void shareCurrent(app, top.instance, 'email');
          return true;
        case 'Ctrl+Alt+W':
          void shareCurrent(app, top.instance, 'whatsapp');
          return true;
        case 'Ctrl+F1':
          if (top.screen !== 'help.shortcuts') nav.push('help.shortcuts');
          return true;
      }
      return false;
    },
    { priority: PRIORITY.global + 1 },
  );
  return null;
}

function tableOf(app: TallyApp, instance: number, opts?: ExportOptions): ExportTable | null {
  try {
    const t = getExportFor(instance, opts);
    return t && t.columns.length ? t : null;
  } catch (error) {
    app.notify(
      `Could not read the report: ${error instanceof Error ? error.message : String(error)}`,
      'error',
    );
    return null;
  }
}

function voucherOf(instance: number): VoucherExport | null {
  try {
    return getVoucherFor(instance);
  } catch {
    return null;
  }
}

function failed(app: TallyApp, what: string, error: unknown): void {
  app.notify(`Could not ${what}: ${error instanceof Error ? error.message : String(error)}`, 'error');
}

/* ----------------------------------------------------------------- export */

interface ExportChoice {
  format: FileFormat;
  name: string;
  orientation: Orientation;
  options: ExportOptions;
}

const OPTION_LABELS: Record<ExportOption, string> = {
  detailed: 'Show detailed (Alt+F1)',
  narration: 'Show narrations',
  opening: 'Show opening balances',
};

export async function exportCurrent(app: TallyApp, instance: number): Promise<void> {
  const table = tableOf(app, instance);
  if (!table) {
    const voucher = voucherOf(instance);
    if (voucher) return exportVoucher(app, voucher);
    app.notify(NOTHING, 'error');
    return;
  }
  const choice = await app.openDialog<ExportChoice>((close) => (
    <ExportDialog table={table} onDone={(r) => close(r)} />
  ));
  if (!choice) return;
  let final = table;
  const supports = table.supports ?? [];
  if (supports.some((o) => Boolean(choice.options[o]) !== Boolean(table.applied?.[o])))
    final = tableOf(app, instance, choice.options) ?? table;
  try {
    const file = await renderTable(final, choice.format, {
      baseName: choice.name,
      company: companyHeader(app.company),
      orientation: choice.orientation,
      application: app.brand,
    });
    saveBytes(file.data, file.filename, file.mime);
    app.notify(`Exported "${file.filename}" to your Downloads folder.`, 'success');
  } catch (error) {
    failed(app, 'export the report', error);
  }
}

async function exportVoucher(app: TallyApp, v: VoucherExport): Promise<void> {
  const name = voucherPdfName(v.books, v.voucher);
  try {
    saveBytes(await vouchersPdf(v.books, [v.voucher]), name, 'application/pdf');
    app.notify(`Exported "${name}" to your Downloads folder.`, 'success');
  } catch (error) {
    failed(app, 'export the voucher', error);
  }
}

function ExportDialog({
  table,
  onDone,
}: {
  table: ExportTable;
  onDone: (r: ExportChoice | undefined) => void;
}) {
  const [format, setFormat] = useState<FileFormat>('xlsx');
  const [name, setName] = useState(() => defaultBaseName(table.title));
  const [orientation, setOrientation] = useState<Orientation>('auto');
  const supports = table.supports ?? [];
  const [options, setOptions] = useState<ExportOptions>(() => ({ ...table.applied }));
  return (
    <DialogFrame title="Export" width={560} className="t-export-box" onClose={() => onDone(undefined)}>
      <TForm
        onAccept={() => onDone({ format, name, orientation, options })}
        onQuit={() => onDone(undefined)}
        acceptQuestion="Export?"
      >
        <div className="t-row">
          <span className="t-label">Report</span>
          <span className="t-colon">:</span>
          <span className="t-value" style={{ fontWeight: 700 }}>
            {table.title}
            {table.subtitle ? (
              <span className="t-muted" style={{ fontWeight: 400 }}>
                {' '}
                · {table.subtitle}
              </span>
            ) : null}
          </span>
        </div>
        <div className="t-row">
          <span className="t-label">Lines</span>
          <span className="t-colon">:</span>
          <span className="t-value">{table.rows.length.toLocaleString('en-IN')}</span>
        </div>
        <ChoiceInput
          label="File Format"
          title="File Formats"
          value={format}
          onChange={setFormat}
          choices={FORMAT_CHOICES}
          testId="t-export-dialog-format"
        />
        <TextInput label="File Name" value={name} onChange={setName} required testId="t-export-dialog-name" />
        {format === 'pdf' ? (
          <ChoiceInput
            label="Orientation"
            title="Paper Orientation"
            value={orientation}
            onChange={setOrientation}
            choices={ORIENTATION_CHOICES}
            testId="t-export-dialog-orientation"
          />
        ) : null}
        {supports.map((o) => (
          <YesNoInput
            key={o}
            label={OPTION_LABELS[o]}
            value={Boolean(options[o])}
            onChange={(v) => setOptions((cur) => ({ ...cur, [o]: v }))}
            testId={`t-export-dialog-${o}`}
          />
        ))}
        <p className="t-ut-note" style={{ marginBottom: 0 }}>
          Saved as{' '}
          <b data-testid="t-export-dialog-file">{`${safeFileName(name || table.title)}.${format}`}</b> in your
          Downloads folder.
        </p>
      </TForm>
    </DialogFrame>
  );
}

/* ------------------------------------------------------------------ print */

type PrintAction = 'print' | 'pdf';

export async function printCurrent(app: TallyApp, instance: number): Promise<void> {
  const table = tableOf(app, instance);
  if (!table) {
    const voucher = voucherOf(instance);
    if (voucher) {
      const { printVoucher } = await import('../vouchers/extras');
      printVoucher(app, voucher.books, voucher.voucher);
      return;
    }
    window.print();
    return;
  }
  const action = await app.openDialog<PrintAction>((close) => (
    <PrintDialog table={table} onDone={(r) => close(r)} />
  ));
  if (action === 'print') printHtml(tableToPrintHtml(table, app.company?.data.name));
  else if (action === 'pdf') await savePdf(app, table);
}

async function savePdf(app: TallyApp, table: ExportTable): Promise<void> {
  const filename = `${defaultBaseName(table.title)}.pdf`;
  try {
    saveBytes(
      await pdfBytes([table], companyHeader(app.company), 'auto', app.brand),
      filename,
      'application/pdf',
    );
    app.notify(`Saved "${filename}" to your Downloads folder.`, 'success');
  } catch (error) {
    failed(app, 'save the PDF', error);
  }
}

/** TallyPrime's Print screen for a report: P / Enter prints (browser preview), S saves a PDF. */
function PrintDialog({
  table,
  onDone,
}: {
  table: ExportTable;
  onDone: (r: PrintAction | undefined) => void;
}) {
  useKeys(
    (k) => {
      switch (k.combo) {
        case 'p':
        case 'P':
        case 'Enter':
        case 'Ctrl+A':
        case 'Ctrl+P':
        case 'i':
        case 'I':
          onDone('print');
          return true;
        case 's':
        case 'S':
          onDone('pdf');
          return true;
        case 'Esc':
        case 'Ctrl+Q':
          onDone(undefined);
          return true;
      }
      return true; // the box owns the keyboard
    },
    { modal: true, priority: PRIORITY.dialog },
  );
  const wide = table.columns.length > 5;
  return (
    <DialogFrame title="Print" width={520} className="t-print-box" onClose={() => onDone(undefined)}>
      <div data-testid="t-print-dialog">
        <InfoRows
          rows={[
            ['Report', <b key="r">{table.title}</b>],
            ...(table.subtitle ? ([['Period', table.subtitle]] as [string, string][]) : []),
            ['Lines', table.rows.length.toLocaleString('en-IN')],
            ['Paper', `A4 ${wide ? 'Landscape' : 'Portrait'} (automatic)`],
            ['Printer', 'Chosen in the print preview'],
          ]}
        />
        <div className="t-ut-actions">
          <button
            type="button"
            className="t-ut-btn"
            onClick={() => onDone('print')}
            data-testid="t-print-dialog-print"
          >
            <span className="t-ut-btn-key">P</span>Print
          </button>
          <button
            type="button"
            className="t-ut-btn"
            onClick={() => onDone('pdf')}
            data-testid="t-print-dialog-pdf"
          >
            <span className="t-ut-btn-key">S</span>Save as PDF
          </button>
          <button type="button" className="t-ut-btn" onClick={() => onDone(undefined)}>
            <span className="t-ut-btn-key">Esc</span>Cancel
          </button>
        </div>
      </div>
    </DialogFrame>
  );
}

/* ------------------------------------------------------------------ share */

export async function shareCurrent(app: TallyApp, instance: number, channel: ShareChannel): Promise<void> {
  const table = tableOf(app, instance);
  const voucher = table ? null : voucherOf(instance);
  if (!table && !voucher) {
    app.notify(NOTHING.replace('export', 'share'), 'error');
    return;
  }
  let result: 'shared' | 'cancelled' | 'fallback';
  try {
    if (table) {
      const company = app.company?.data.name;
      const data = await pdfBytes([table], companyHeader(app.company), 'auto', app.brand);
      result = await shareFile(
        {
          data: new Blob([data as BlobPart], { type: 'application/pdf' }),
          filename: `${defaultBaseName(table.title)}.pdf`,
          mime: 'application/pdf',
        },
        { title: company ? `${table.title} — ${company}` : table.title, body: tableToText(table) },
        channel,
      );
    } else result = await shareVoucherPdf(voucher!.books, voucher!.voucher, channel);
  } catch (error) {
    failed(app, 'share the PDF', error);
    return;
  }
  if (result === 'shared') app.notify('Shared.', 'success');
  else if (result === 'fallback') app.notify('The PDF was downloaded — attach it to the message.', 'info');
}
