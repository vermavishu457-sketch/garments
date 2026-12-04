'use client';

/**
 * Import (Alt+O) and Export (Alt+E) of masters and transactions:
 *   · Tally XML (files exported from TallyPrime / Tally.ERP 9 — "Open Tally File")
 *   · JSON in this software's backup format
 *   · CSV for ledgers and stock items (with a downloadable template)
 *   · bank statement CSV → bank reconciliation (auto-match)
 */
import './utilities.css';
import { useEffect, useMemo, useState } from 'react';
import { getBooks } from '@/lib/tally/engine/books';
import { formatPeriod, todayISO } from '@/lib/tally/format';
import {
  buildTallyXml,
  decodeTallyBytes,
  isTallyBinaryFile,
  parseTallyXml,
  TALLY_BINARY_NOTICE,
  type TallyEncoding,
  type TallyImportResult,
} from '@/lib/tally/tallyxml';
import type { ISODate, TallyRecord } from '@/lib/tally/types';
import { importNote, withEditLogImport } from '@/lib/tally/store/edit-log';
import { useButtons, useMaybeBooks, useNav, useStoreVersion, useTally } from '../../core/app';
import { useKeys } from '../../core/keys';
import { ChoiceInput, SelectInput, TextInput, TForm, useForm } from '../../ui/Form';
import { DropZone, FileField, InfoRows, KindCounts, Warnings } from './fields';
import { decodeText, downloadCsv, downloadFile } from './files';
import {
  applyBankDates,
  backupFileName,
  bankLedgers,
  bankLines,
  buildBackup,
  countKinds,
  importLedgerRows,
  importStockItemRows,
  ledgerCsvTemplate,
  ledgersToCsvRows,
  matchStatement,
  mergeIntoCompany,
  parseBackup,
  parseBankStatement,
  parseCsv,
  restoreAsNew,
  restoreReplace,
  safeFileName,
  serializeBackup,
  stockItemCsvTemplate,
  stockItemsToCsvRows,
  tableToExcelHtml,
  toCsv,
  uniqueCompanyName,
  vouchersToCsvRows,
  type BackupFile,
  type StatementMatch,
} from './io';

/* ================================================================= import */

type ImportFormat = 'tally' | 'json' | 'csv-ledgers' | 'csv-items' | 'bank';
export type ImportType = 'tally' | 'masters' | 'transactions' | 'bank' | 'json' | 'csv-ledgers' | 'csv-items';
type ImportMode = 'new' | 'merge' | 'replace';

const FORMAT_LABEL: Record<ImportFormat, string> = {
  tally: 'Tally XML (exported from TallyPrime / Tally.ERP 9)',
  json: 'JSON (backup / export of this software)',
  'csv-ledgers': 'CSV / Excel — Ledgers',
  'csv-items': 'CSV / Excel — Stock Items',
  bank: 'Bank statement (CSV)',
};

const ACCEPT: Record<ImportFormat, string> = {
  tally: '.xml,.txt,text/xml,application/xml',
  json: '.json,application/json',
  'csv-ledgers': '.csv,.txt,text/csv',
  'csv-items': '.csv,.txt,text/csv',
  bank: '.csv,.txt,text/csv',
};

function formatsFor(type: ImportType): ImportFormat[] {
  switch (type) {
    case 'masters':
      return ['tally', 'json', 'csv-ledgers', 'csv-items'];
    case 'transactions':
      return ['tally', 'json'];
    default:
      return [type];
  }
}

export function importTitle(p: { type?: ImportType }): string {
  switch (p.type) {
    case 'tally':
      return 'Open Tally File (XML)';
    case 'transactions':
      return 'Import Transactions';
    case 'bank':
      return 'Import Bank Statement';
    default:
      return 'Import Masters';
  }
}

interface Preview {
  format: ImportFormat;
  counts: Record<string, number>;
  warnings: string[];
  /** tally */
  tally?: {
    text: string;
    encoding: TallyEncoding;
    bom: boolean;
    result: TallyImportResult;
    companyName: string;
  };
  /** json */
  backup?: BackupFile;
  /** csv */
  rows?: string[][];
  /** bank */
  matches?: StatementMatch[];
  statementLines?: number;
}

const nextFrame = () => new Promise<void>((r) => setTimeout(r, 30));

export function DataImport({ params }: { params: { type?: ImportType; ledgerId?: string } }) {
  const app = useTally();
  const nav = useNav();
  useStoreVersion();
  const books = useMaybeBooks();
  const type: ImportType = params.type ?? 'masters';
  const formats = formatsFor(type);
  const [format, setFormatState] = useState<ImportFormat>(formats[0]!);
  const [fileName, setFileName] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<ImportMode>('new');
  const [companyName, setCompanyName] = useState('');
  const [bankId, setBankId] = useState<string | null>(params.ledgerId ?? null);
  const [jsonPick, setJsonPick] = useState('__all__');

  const needsCompany = format === 'csv-ledgers' || format === 'csv-items' || format === 'bank';
  const banks = useMemo(
    () => (books ? bankLedgers(books).map((l) => ({ id: l.id, label: l.data.name })) : []),
    [books],
  );

  const setFormat = (f: ImportFormat) => {
    if (f === format) return;
    setFormatState(f);
    setPreview(null);
    setFileName(null);
    setError(null);
  };

  const existingNames = () => app.store.companies().map((c) => c.data.name);

  const load = async (file: File) => {
    setFileName(file.name);
    setError(null);
    setPreview(null);
    if (format === 'tally' && isTallyBinaryFile(file.name)) {
      setError(TALLY_BINARY_NOTICE);
      return;
    }
    if (needsCompany && !app.companyId) {
      setError('Open a company first (F3), then import into it.');
      return;
    }
    setLoading(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      await nextFrame(); // let "Reading file…" paint before a long parse
      switch (format) {
        case 'tally': {
          const { text, encoding, bom } = decodeTallyBytes(bytes);
          if (!text.trimStart().startsWith('<')) {
            setError(
              'This is not an XML file. In TallyPrime use Export → Masters / Transactions with Format: XML (Data Interchange).',
            );
            return;
          }
          const result = parseTallyXml(text, { books: null, fileName: file.name, encoding, bom });
          if (!hasTallyData(result.counts)) {
            setError(
              'No Tally masters or vouchers were found in this file. Choose an XML file exported from TallyPrime / Tally.ERP 9 (Export → Masters / Transactions → Format: XML (Data Interchange)).',
            );
            return;
          }
          const name = result.companyName || file.name.replace(/\.[^.]+$/, '');
          setPreview({
            format,
            counts: result.counts,
            warnings: result.warnings,
            tally: { text, encoding, bom, result, companyName: name },
          });
          const sameAsOpen = Boolean(
            app.company && app.company.data.name.trim().toLowerCase() === name.trim().toLowerCase(),
          );
          setMode(sameAsOpen ? 'merge' : 'new');
          setCompanyName(uniqueCompanyName(name, existingNames(), 'Imported'));
          return;
        }
        case 'json': {
          const parsed = parseBackup(decodeText(bytes));
          if (!parsed.ok) {
            setError(parsed.error);
            return;
          }
          const file0 = parsed.value;
          setPreview({
            format,
            counts: countKinds(file0.companies.flatMap((c) => c.records)) as Record<string, number>,
            warnings: parsed.warnings,
            backup: file0,
          });
          const single = file0.companies.length === 1 ? file0.companies[0]! : null;
          setJsonPick(single ? single.id : '__all__');
          setMode(single && app.store.get(single.id) ? 'replace' : 'new');
          setCompanyName(
            uniqueCompanyName(
              file0.companies[0]!.name,
              existingNames(),
              file0.scope === 'all' ? 'Restored' : 'Imported',
            ),
          );
          return;
        }
        case 'csv-ledgers':
        case 'csv-items': {
          const rows = parseCsv(decodeText(bytes));
          const dry =
            format === 'csv-ledgers'
              ? importLedgerRows(app.store, app.companyId!, rows)
              : importStockItemRows(app.store, app.companyId!, rows);
          setPreview({
            format,
            rows,
            counts: {
              created: dry.created,
              altered: dry.updated,
              skipped: dry.skipped,
              autoCreated: dry.extra,
            },
            warnings: dry.warnings,
          });
          return;
        }
        case 'bank': {
          if (!bankId || !books) {
            setError('Select the bank ledger first.');
            return;
          }
          const { lines, warnings } = parseBankStatement(parseCsv(decodeText(bytes)), app.date);
          if (!lines.length) {
            setError(warnings[0] ?? 'No transactions were found in the statement.');
            return;
          }
          const { matches, unmatched } = matchStatement(lines, bankLines(books, bankId));
          setPreview({
            format,
            statementLines: lines.length,
            matches,
            counts: { statementLines: lines.length, matched: matches.length, notMatched: unmatched.length },
            warnings: [
              ...warnings,
              ...unmatched
                .slice(0, 200)
                .map(
                  (l) =>
                    `Row ${l.row}: ${l.date} ${l.description || l.ref} ${l.amount > 0 ? 'deposit' : 'withdrawal'} ${Math.abs(l.amount).toFixed(2)} — no matching entry in the books.`,
                ),
            ],
          });
          return;
        }
      }
    } catch (e) {
      setError(`Could not read the file: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setLoading(false);
    }
  };

  const accept = async () => {
    if (!preview) {
      app.notify(error ?? 'Choose a file first.', 'error');
      return false;
    }
    switch (preview.format) {
      case 'tally': {
        const t = preview.tally!;
        if (mode === 'merge' && app.companyId) {
          const result = parseTallyXml(t.text, {
            books: getBooks(app.store, app.companyId),
            fileName: fileName ?? undefined,
            encoding: t.encoding,
            bom: t.bom,
          });
          withEditLogImport('import', importNote('Tally XML import', fileName), () =>
            app.store.putMany(result.records),
          );
          app.notify(
            `Merged into "${app.company?.data.name}": ${summary(result.counts, result.records.length)}`,
            'success',
          );
          nav.pop();
          return;
        }
        const records = renameCompany(t.result.records, companyName);
        const company = records.find((r) => r.kind === 'company');
        if (!company) {
          app.notify('The file did not contain any company data to import.', 'error');
          return false;
        }
        withEditLogImport('import', importNote('Tally XML import', fileName), () =>
          app.store.putMany(records),
        );
        app.selectCompany(company.id);
        app.notify(
          `Company "${(company as TallyRecord<'company'>).data.name}" imported: ${summary(t.result.counts, records.length)}`,
          'success',
        );
        nav.home();
        return;
      }
      case 'json': {
        const file = preview.backup!;
        const chosen =
          jsonPick === '__all__' ? file.companies : file.companies.filter((c) => c.id === jsonPick);
        if (mode === 'merge' && app.companyId) {
          const result = mergeIntoCompany(
            app.store,
            app.companyId,
            chosen.flatMap((c) => c.records),
          );
          withEditLogImport('import', importNote('Data import', fileName), () =>
            app.store.putMany(result.records),
          );
          app.notify(
            `Merged into "${app.company?.data.name}": ${result.records.length} new record(s), ${result.matched} already present.${result.warnings.length ? ` ${result.warnings[0]}` : ''}`,
            'success',
          );
          nav.pop();
          return;
        }
        if (mode === 'replace' && chosen.length === 1 && app.store.get(chosen[0]!.id)) {
          const yes = await app.confirm(
            `Replace "${app.store.get<'company'>(chosen[0]!.id)?.data.name}" with the data in the file?`,
            { defaultYes: false },
          );
          if (!yes) return false;
          withEditLogImport('restore', importNote('Data replaced from', fileName), () =>
            app.store.putMany(restoreReplace(app.store, chosen[0]!)),
          );
          app.selectCompany(chosen[0]!.id);
          app.notify(`"${chosen[0]!.name}" replaced from the file.`, 'success');
          nav.home();
          return;
        }
        const names = existingNames();
        let first: string | null = null;
        for (const c of chosen) {
          const records = restoreAsNew(c, names, chosen.length === 1 ? companyName : undefined);
          const company = records.find((r) => r.kind === 'company') as TallyRecord<'company'>;
          names.push(company.data.name);
          withEditLogImport('restore', importNote('Data import', fileName), () => app.store.putMany(records));
          first ??= company.id;
        }
        if (first) app.selectCompany(first);
        app.notify(`${chosen.length} compan${chosen.length === 1 ? 'y' : 'ies'} imported as new.`, 'success');
        nav.home();
        return;
      }
      case 'csv-ledgers':
      case 'csv-items': {
        if (!app.companyId) return false;
        const result =
          preview.format === 'csv-ledgers'
            ? importLedgerRows(app.store, app.companyId, preview.rows!)
            : importStockItemRows(app.store, app.companyId, preview.rows!);
        if (!result.records.length) {
          app.notify('Nothing to import — see the messages below.', 'error');
          return false;
        }
        withEditLogImport('import', importNote('CSV import', fileName), () =>
          app.store.putMany(result.records),
        );
        app.notify(
          `${result.created} created, ${result.updated} altered${result.extra ? `, ${result.extra} group/unit/category created` : ''}${result.skipped ? `, ${result.skipped} skipped` : ''}.`,
          'success',
        );
        nav.pop();
        return;
      }
      case 'bank': {
        if (!books || !bankId) return false;
        const matches = preview.matches ?? [];
        if (!matches.length) {
          app.notify('No statement line matched an unreconciled entry.', 'error');
          return false;
        }
        const changes = new Map<string, ISODate | null>(matches.map((m) => [m.key, m.line.date]));
        app.store.putMany(applyBankDates(books, changes));
        app.notify(
          `Bank date set on ${matches.length} entr${matches.length === 1 ? 'y' : 'ies'}.`,
          'success',
        );
        nav.replace('utility.brs', { ledgerId: bankId });
        return;
      }
    }
  };

  const downloadTemplate = () => {
    if (format === 'csv-ledgers') downloadCsv(ledgerCsvTemplate(), 'Ledgers-Template.csv');
    else if (format === 'csv-items') downloadCsv(stockItemCsvTemplate(), 'Stock-Items-Template.csv');
    else return false;
    app.notify('Template downloaded — fill it in Excel, save as CSV and import it here.', 'success');
    return true;
  };

  const isCsv = format === 'csv-ledgers' || format === 'csv-items';
  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    ...(isCsv ? [{ key: 'Alt+T', label: 'Template', action: downloadTemplate }] : []),
    { key: 'Ctrl+A', label: 'Accept' },
  ]);
  useKeys((k) => {
    if (k.combo === 'Alt+T' && isCsv) {
      downloadTemplate();
      return true;
    }
    return false;
  });

  const modeChoices: { value: ImportMode; label: string }[] = [];
  if (preview?.format === 'tally' || preview?.format === 'json') {
    const single = preview.backup
      ? jsonPick === '__all__'
        ? preview.backup.companies.length === 1
          ? preview.backup.companies[0]
          : null
        : preview.backup.companies.find((c) => c.id === jsonPick)
      : null;
    if (single && app.store.get(single.id))
      modeChoices.push({
        value: 'replace',
        label: `Replace "${app.store.get<'company'>(single.id)?.data.name}"`,
      });
    modeChoices.push({ value: 'new', label: 'New company' });
    if (app.company)
      modeChoices.push({ value: 'merge', label: `Merge into current company — ${app.company.data.name}` });
  }
  const effectiveMode: ImportMode = modeChoices.some((c) => c.value === mode)
    ? mode
    : (modeChoices[0]?.value ?? 'new');
  const jsonCompanies = preview?.backup?.companies ?? [];
  const showName =
    effectiveMode === 'new' &&
    (preview?.format === 'tally' ||
      (preview?.format === 'json' && (jsonPick !== '__all__' || jsonCompanies.length === 1)));

  return (
    <div className="t-ut-page" data-testid="t-import">
      <TForm onAccept={accept} acceptQuestion="Import?" dirty={Boolean(preview)}>
        <div className="t-form-title">{importTitle({ type })}</div>
        {formats.length > 1 ? (
          <ChoiceInput
            label="File format"
            title="File Formats"
            value={format}
            onChange={setFormat}
            choices={formats.map((f) => ({ value: f, label: FORMAT_LABEL[f] }))}
            labelWidth={220}
            testId="t-import-format"
          />
        ) : (
          <InfoRows rows={[['File format', FORMAT_LABEL[format]]]} />
        )}
        {format === 'bank' ? (
          <SelectInput
            label="Bank"
            title="List of Bank Accounts"
            options={banks}
            value={bankId}
            onChange={(v) => {
              setBankId(v);
              setPreview(null);
              setFileName(null);
            }}
            required
            labelWidth={220}
            testId="t-import-bank"
          />
        ) : null}
        <FileField
          label="File to import"
          accept={ACCEPT[format]}
          fileName={fileName}
          onFile={(f) => void load(f)}
          labelWidth={220}
          testId="t-import-file"
        />
        {needsCompany && !app.company ? (
          <p className="t-ut-error">Open a company first (F3) — the data is imported into it.</p>
        ) : null}
        {loading ? (
          <p className="t-ut-note" role="status">
            Reading file…
          </p>
        ) : null}
        {error ? (
          <p className="t-ut-error" role="alert" data-testid="t-import-error">
            {error}
          </p>
        ) : null}
        {preview ? (
          <>
            {preview.tally ? (
              <InfoRows
                rows={[
                  ['Company in the file', preview.tally.companyName],
                  ['Encoding', preview.tally.encoding.toUpperCase()],
                ]}
              />
            ) : null}
            {preview.format === 'json' && jsonCompanies.length > 1 ? (
              <ChoiceInput
                label="Company"
                title="Companies in the File"
                value={jsonPick}
                onChange={setJsonPick}
                labelWidth={220}
                choices={[
                  { value: '__all__', label: `All (${jsonCompanies.length})` },
                  ...jsonCompanies.map((c) => ({ value: c.id, label: c.name })),
                ]}
              />
            ) : null}
            {modeChoices.length > 1 ? (
              <ChoiceInput
                label="Import as"
                title="Import as"
                value={effectiveMode}
                onChange={setMode}
                choices={modeChoices}
                labelWidth={220}
                testId="t-import-mode"
              />
            ) : modeChoices.length === 1 ? (
              <InfoRows rows={[['Import as', modeChoices[0]!.label]]} />
            ) : null}
            {showName ? (
              <TextInput
                label="Name of new company"
                value={companyName}
                onChange={setCompanyName}
                required
                labelWidth={220}
                testId="t-import-name"
              />
            ) : null}
            <KindCounts
              counts={preview.counts}
              title={
                preview.format === 'bank'
                  ? 'Statement'
                  : preview.format.startsWith('csv')
                    ? 'Result'
                    : 'Records in the file'
              }
            />
            <Warnings warnings={preview.warnings} />
            <p className="t-ut-note">
              {preview.format === 'bank'
                ? 'Matched entries get the statement date as their Bank Date. Review them in Bank Reconciliation.'
                : preview.format.startsWith('csv')
                  ? 'Existing masters with the same name are altered; new ones are created.'
                  : effectiveMode === 'merge'
                    ? 'Masters with the same name are matched; new masters and vouchers are added to the current company.'
                    : effectiveMode === 'replace'
                      ? 'The company is put back exactly as in the file.'
                      : 'A new company is created with all the masters and vouchers in the file.'}{' '}
              Press Enter / Ctrl+A to import{app.mode === 'cloud' ? ', then Save (Ctrl+S) to upload' : ''}.
            </p>
          </>
        ) : !loading ? (
          <>
            <DropZone onFile={(f) => void load(f)} text="…or drop the file here" />
            <p className="t-ut-note">{importHelp(format)}</p>
          </>
        ) : null}
      </TForm>
    </div>
  );
}

function importHelp(format: ImportFormat): string {
  switch (format) {
    case 'tally':
      return 'In TallyPrime: Alt+E (Export) → Masters or Transactions → Format: XML (Data Interchange) → Export. In Tally.ERP 9: Display → List of Accounts / Day Book → Alt+E → Format: XML. Then choose that .xml file here.';
    case 'json':
      return 'A .json file made with Alt+Y → Backup or Alt+E → Masters / Transactions → JSON.';
    case 'csv-ledgers':
      return 'Columns: Name, Under (group), Opening Balance, Dr/Cr, Alias, Mailing Name, Address, State, Pincode, Phone, E-mail, PAN, GSTIN, … Press Alt+T for a template.';
    case 'csv-items':
      return 'Columns: Name, Under (stock group), Category, Units, HSN/SAC, GST Rate (%), Opening Quantity, Opening Rate, Opening Value … Press Alt+T for a template.';
    case 'bank':
      return 'Download the statement from your bank as CSV (or save the Excel statement as CSV). Columns like Date, Narration, Chq./Ref.No., Withdrawal, Deposit are recognised.';
  }
}

/** The file held at least one Tally master, voucher or other Tally object. */
function hasTallyData(counts: Record<string, number>): boolean {
  const meta = new Set(['created', 'altered', 'unchanged', 'autoCreated']);
  return Object.entries(counts).some(([k, n]) => !meta.has(k) && n > 0);
}

function renameCompany(records: TallyRecord[], name: string): TallyRecord[] {
  const trimmed = name.trim();
  if (!trimmed) return records;
  return records.map((r) =>
    r.kind === 'company'
      ? ({ ...r, data: { ...(r as TallyRecord<'company'>).data, name: trimmed } } as TallyRecord)
      : r,
  );
}

function summary(counts: Record<string, number>, total: number): string {
  const parts: string[] = [];
  if (counts.ledger) parts.push(`${counts.ledger} ledger(s)`);
  if (counts.stockItem) parts.push(`${counts.stockItem} stock item(s)`);
  if (counts.voucher) parts.push(`${counts.voucher} voucher(s)`);
  return parts.length ? `${parts.join(', ')} (${total} record(s) in all).` : `${total} record(s).`;
}

/* ================================================================= export */

type ExportFormat =
  'xml' | 'json' | 'csv' | 'xls' | 'csv-ledgers' | 'csv-items' | 'xls-ledgers' | 'xls-items';
export type ExportType = 'tally' | 'masters' | 'transactions';

const EXPORT_LABEL: Record<ExportFormat, string> = {
  xml: 'Tally XML (Data Interchange) — opens in TallyPrime',
  json: 'JSON (this software)',
  csv: 'CSV (Comma Separated)',
  xls: 'Excel (.xls)',
  'csv-ledgers': 'CSV — Ledgers',
  'csv-items': 'CSV — Stock Items',
  'xls-ledgers': 'Excel — Ledgers',
  'xls-items': 'Excel — Stock Items',
};

export function exportTitle(p: { type?: ExportType }): string {
  return p.type === 'tally'
    ? 'Export in Tally Format (XML)'
    : p.type === 'transactions'
      ? 'Export Transactions'
      : 'Export Masters';
}

export function DataExport({ params }: { params: { type?: ExportType } }) {
  const app = useTally();
  const books = useMaybeBooks();
  const type: ExportType = params.type ?? 'masters';
  const formats: ExportFormat[] =
    type === 'tally'
      ? ['xml']
      : type === 'masters'
        ? ['xml', 'json', 'csv-ledgers', 'csv-items', 'xls-ledgers', 'xls-items']
        : ['xml', 'json', 'csv', 'xls'];
  const [format, setFormat] = useState<ExportFormat>(formats[0]!);
  const [scope, setScope] = useState<'all' | 'masters' | 'vouchers'>(
    type === 'masters' ? 'masters' : type === 'transactions' ? 'vouchers' : 'all',
  );
  const [encoding, setEncoding] = useState<'auto' | TallyEncoding>('auto');
  const [xmlPeriod, setXmlPeriod] = useState<'all' | 'period'>('all');
  /** Bumped after every export: the cursor goes back to the first field, value selected. */
  const [exported, setExported] = useState(0);
  const { from, to } = app.period;
  const company = app.company?.data.name ?? '';
  const date = todayISO();

  const periodBased = type === 'transactions' && format !== 'xml';
  const fileName = (() => {
    const who = safeFileName(company);
    switch (format) {
      case 'xml':
        return `${who}-${scope === 'masters' ? 'Masters' : scope === 'vouchers' ? 'Transactions' : 'Masters-and-Transactions'}.xml`;
      case 'json':
        return backupFileName(
          {
            format: 'tally-books-backup',
            version: 1,
            scope: type === 'transactions' ? 'transactions' : 'masters',
            createdAt: '',
            companies: [{ id: '', name: company, records: [] }],
          },
          date,
        );
      case 'csv':
      case 'xls':
        return `${who}-Transactions-${from}-to-${to}.${format}`;
      case 'csv-ledgers':
      case 'xls-ledgers':
        return `${who}-Ledgers-${date}.${format.slice(0, 3)}`;
      case 'csv-items':
      case 'xls-items':
        return `${who}-Stock-Items-${date}.${format.slice(0, 3)}`;
    }
  })();

  useButtons([
    { key: 'F2', label: 'Date' },
    { key: 'Alt+F2', label: 'Period' },
    { key: 'F3', label: 'Company' },
    { key: '-', label: '' },
    { key: 'Ctrl+A', label: 'Export' },
  ]);

  const accept = () => {
    if (!books || !app.companyId) {
      app.notify('Open a company first (F3).', 'error');
      return false;
    }
    try {
      switch (format) {
        case 'xml': {
          const out = buildTallyXml(books, {
            scope,
            encoding: encoding === 'auto' ? undefined : encoding,
            // Deleted originals go out as ACTION="Delete"; vouchers only from the period when chosen.
            store: app.store,
            ...(xmlPeriod === 'period' && scope !== 'masters' ? { from, to } : {}),
          });
          if (!out.bytes.length) {
            app.notify('Nothing was exported.', 'error');
            return false;
          }
          const name =
            out.filename && !/^(Master|Transactions)\.xml$/i.test(out.filename) ? out.filename : fileName;
          downloadFile(new Blob([out.bytes as BlobPart], { type: out.mime }), name, out.mime);
          app.notify(
            `Exported "${name}". In TallyPrime: Alt+O (Import) → Masters / Transactions → choose this file.`,
            'success',
          );
          setExported((n) => n + 1);
          return;
        }
        case 'json': {
          const file = buildBackup(app.store, [app.companyId], {
            scope: type === 'transactions' ? 'transactions' : 'masters',
            source: app.brand,
            period: { from, to },
          });
          downloadFile(serializeBackup(file), fileName, 'application/json');
          break;
        }
        case 'csv':
          downloadCsv(toCsv(vouchersToCsvRows(books, from, to)), fileName);
          break;
        case 'xls': {
          const rows = vouchersToCsvRows(books, from, to);
          downloadFile(
            tableToExcelHtml(asTable(`Transactions ${formatPeriod(from, to)}`, rows), company),
            fileName,
            'application/vnd.ms-excel',
          );
          break;
        }
        case 'csv-ledgers':
          downloadCsv(toCsv(ledgersToCsvRows(app.store, app.companyId)), fileName);
          break;
        case 'csv-items':
          downloadCsv(toCsv(stockItemsToCsvRows(app.store, app.companyId)), fileName);
          break;
        case 'xls-ledgers':
          downloadFile(
            tableToExcelHtml(asTable('Ledgers', ledgersToCsvRows(app.store, app.companyId)), company),
            fileName,
            'application/vnd.ms-excel',
          );
          break;
        case 'xls-items':
          downloadFile(
            tableToExcelHtml(asTable('Stock Items', stockItemsToCsvRows(app.store, app.companyId)), company),
            fileName,
            'application/vnd.ms-excel',
          );
          break;
      }
      app.notify(`Exported "${fileName}".`, 'success');
      setExported((n) => n + 1);
    } catch (e) {
      app.notify(`Export failed: ${e instanceof Error ? e.message : String(e)}`, 'error');
      return false;
    }
  };

  const counts = books
    ? [
        ['Ledgers', books.ledgers.size],
        ['Stock Items', books.stockItems.size],
        ['Vouchers', periodBased ? books.vouchersIn(from, to).length : books.vouchers.length],
      ]
    : [];

  return (
    <div className="t-ut-page" data-testid="t-export">
      <TForm onAccept={accept} acceptQuestion="Export?">
        <FocusFirstAfter token={exported} />
        <div className="t-form-title">{exportTitle({ type })}</div>
        <InfoRows rows={[['Company', company || '(none — press F3)']]} />
        {formats.length > 1 ? (
          <ChoiceInput
            label="Format"
            title="Export Formats"
            value={format}
            onChange={setFormat}
            choices={formats.map((f) => ({ value: f, label: EXPORT_LABEL[f] }))}
            labelWidth={220}
            testId="t-export-format"
          />
        ) : (
          <InfoRows rows={[['Format', EXPORT_LABEL[format]]]} />
        )}
        {format === 'xml' && type === 'tally' ? (
          <ChoiceInput
            label="Export"
            title="Type of Data"
            value={scope}
            onChange={setScope}
            labelWidth={220}
            testId="t-export-scope"
            choices={[
              { value: 'all', label: 'Masters and Transactions' },
              { value: 'masters', label: 'Masters' },
              { value: 'vouchers', label: 'Transactions' },
            ]}
          />
        ) : null}
        {format === 'xml' && scope !== 'masters' ? (
          <ChoiceInput
            label="Vouchers"
            title="Vouchers to Export"
            value={xmlPeriod}
            onChange={setXmlPeriod}
            labelWidth={220}
            testId="t-export-period"
            choices={[
              { value: 'all', label: 'All vouchers' },
              { value: 'period', label: `Current period: ${formatPeriod(from, to)} (Alt+F2 to change)` },
            ]}
          />
        ) : null}
        {format === 'xml' ? (
          <ChoiceInput
            label="Encoding"
            title="Encoding"
            value={encoding}
            onChange={setEncoding}
            labelWidth={220}
            choices={[
              { value: 'auto', label: 'Same as the imported Tally file (else Unicode)' },
              { value: 'utf-16le', label: 'Unicode (UTF-16)' },
              { value: 'utf-8', label: 'UTF-8' },
            ]}
          />
        ) : null}
        <InfoRows
          rows={[
            ...(periodBased
              ? ([['Period', `${formatPeriod(from, to)} (Alt+F2 to change)`]] as [string, string][])
              : []),
            ...counts.map(([k, n]) => [k, Number(n).toLocaleString('en-IN')] as [string, string]),
            ['File name', fileName],
          ]}
        />
        <p className="t-ut-note">
          {format === 'xml'
            ? 'Books that came from Tally are written back in the same structure and encoding, so TallyPrime imports them as they were. Press Enter / Ctrl+A to export.'
            : 'The file is saved to your Downloads folder. Press Enter / Ctrl+A to export.'}
        </p>
      </TForm>
    </div>
  );
}

/**
 * After an export the screen stays open (another format can be exported): put the cursor
 * back on the first field with its value selected, so typing replaces it as in Tally
 * instead of appending to the old value.
 */
function FocusFirstAfter({ token }: { token: number }) {
  const form = useForm();
  useEffect(() => {
    if (token) form?.focusFirst();
  }, [token, form]);
  return null;
}

function asTable(title: string, rows: (string | number | null | undefined)[][]) {
  const [head = [], ...rest] = rows;
  return {
    title,
    columns: head.map((c) => String(c ?? '')),
    rows: rest.map((r) => r.map((c) => (c === undefined ? null : c))),
  };
}
