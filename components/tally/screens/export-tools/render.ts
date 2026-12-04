/**
 * export-tools: turning report tables into files (Excel .xlsx, PDF, CSV, JSON,
 * XML, HTML) and saving / sharing them. The heavy writers (pdf-lib, the xlsx
 * zip) are loaded on first use, so they stay out of the app's first download.
 */
import { formatDate, todayISO } from '@/lib/tally/format';
import type { CompanyHeader, ReportTable } from '@/lib/tally/export/table';
import type { TallyRecord } from '@/lib/tally/types';
import type { ExportTable } from '../../core/export';
import { CSV_BOM, downloadFile } from '../utilities/files';
import { escapeHtml, safeFileName, tableToCsv, tableToJson, tableToPrintHtml } from '../utilities/io';

export type FileFormat = 'xlsx' | 'pdf' | 'csv' | 'json' | 'xml' | 'html';
export type Orientation = 'auto' | 'portrait' | 'landscape';

export const FORMAT_CHOICES: { value: FileFormat; label: string }[] = [
  { value: 'xlsx', label: 'Excel (Spreadsheet)' },
  { value: 'pdf', label: 'PDF' },
  { value: 'csv', label: 'CSV (Comma Delimited)' },
  { value: 'json', label: 'JSON (Data Interchange)' },
  { value: 'xml', label: 'XML (Data Interchange)' },
  { value: 'html', label: 'HTML (Web Publishing)' },
];

export const MIME: Record<FileFormat, string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
  csv: 'text/csv;charset=utf-8',
  json: 'application/json',
  xml: 'application/xml',
  html: 'text/html;charset=utf-8',
};

export const ORIENTATION_CHOICES: { value: Orientation; label: string }[] = [
  { value: 'auto', label: 'Automatic (Landscape when wide)' },
  { value: 'portrait', label: 'Portrait' },
  { value: 'landscape', label: 'Landscape' },
];

/** Company block for printed / exported reports (mailing name, address, GSTIN). */
export function companyHeader(company: TallyRecord<'company'> | null | undefined): CompanyHeader | undefined {
  if (!company) return undefined;
  const c = company.data;
  const tail = [c.state, c.pincode].filter(Boolean).join(' - ');
  const address = [c.address ?? '', tail]
    .map((s) => s.trim())
    .filter(Boolean)
    .join('\n');
  return { name: c.mailingName || c.name, address: address || undefined, gstin: c.gstin || undefined };
}

export function printedOn(): string {
  return `Printed on ${formatDate(todayISO())}`;
}

function asReport(t: ExportTable): ReportTable {
  return { title: t.title, subtitle: t.subtitle, columns: t.columns, rows: t.rows, boldRows: t.boldRows };
}

export async function xlsxBytes(
  tables: ExportTable[],
  company: CompanyHeader | undefined,
  application?: string,
): Promise<Uint8Array> {
  const { tablesToXlsx } = await import('@/lib/tally/export/xlsx');
  return tablesToXlsx(
    tables.map((t) => ({ table: asReport(t) })),
    { company, application },
  );
}

export async function pdfBytes(
  tables: ExportTable[],
  company: CompanyHeader | undefined,
  orientation: Orientation = 'auto',
  author?: string,
): Promise<Uint8Array> {
  const { tablesToPdf } = await import('@/lib/tally/export/pdf');
  return tablesToPdf(tables.map(asReport), { company, orientation, footerNote: printedOn(), author });
}

/** XML (Data Interchange): the report's own XML, else ENVELOPE / HEADER / BODY / LINE with one tag per column. */
export function tableToXml(t: ExportTable, company?: string): string {
  if (t.xml) return t.xml();
  const tag = (c: string, i: number) => {
    const s = c
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '')
      .replace(/^[0-9]+/, '');
    return s || `COLUMN${i + 1}`;
  };
  const used = new Map<string, number>();
  const tags = t.columns.map((c, i) => {
    const base = tag(c, i);
    const n = used.get(base) ?? 0;
    used.set(base, n + 1);
    return n ? `${base}${n + 1}` : base;
  });
  const esc = (s: string) => escapeHtml(s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''));
  const value = (v: string | number | null | undefined) =>
    typeof v === 'number' ? (Math.round(v * 100) / 100).toFixed(2) : esc(v ?? '');
  const lines = t.rows.map(
    (r) => `  <LINE>${tags.map((g, i) => `<${g}>${value(r[i])}</${g}>`).join('')}</LINE>`,
  );
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<ENVELOPE>',
    ' <HEADER>',
    company ? `  <COMPANY>${esc(company)}</COMPANY>` : '',
    `  <REPORTNAME>${esc(t.title)}</REPORTNAME>`,
    t.subtitle ? `  <PERIOD>${esc(t.subtitle)}</PERIOD>` : '',
    ` </HEADER>`,
    ' <BODY>',
    ...lines,
    ' </BODY>',
    '</ENVELOPE>',
    '',
  ]
    .filter((l) => l !== '')
    .join('\n');
}

/** Save bytes / text as a download. */
export function saveBytes(data: Uint8Array | string, filename: string, mime: string): void {
  downloadFile(
    typeof data === 'string' ? data : new Blob([data as BlobPart], { type: mime }),
    filename,
    mime,
  );
}

/** Build one report in a format: bytes / text, file name and type. */
export async function renderTable(
  table: ExportTable,
  format: FileFormat,
  opts: {
    baseName: string;
    company?: CompanyHeader;
    orientation?: Orientation;
    application?: string;
  },
): Promise<{ data: Uint8Array | string; filename: string; mime: string }> {
  const base = safeFileName(opts.baseName.trim() || table.title);
  const filename = `${base}.${format}`;
  const mime = MIME[format];
  switch (format) {
    case 'xlsx':
      return { data: await xlsxBytes([table], opts.company, opts.application), filename, mime };
    case 'pdf':
      return {
        data: await pdfBytes([table], opts.company, opts.orientation, opts.application),
        filename,
        mime,
      };
    case 'csv':
      return { data: CSV_BOM + tableToCsv(table), filename, mime };
    case 'json':
      return { data: tableToJson(table), filename, mime };
    case 'xml':
      return { data: tableToXml(table, opts.company?.name), filename, mime };
    case 'html':
      return { data: tableToPrintHtml(table, opts.company?.name), filename, mime };
  }
}

/** "Trial-Balance-2026-12-04". */
export function defaultBaseName(title: string, date = todayISO()): string {
  return `${safeFileName(title)}-${date}`;
}
