'use client';

/**
 * export-tools screens:
 *   export.others          Alt+E → Others: tick several reports → one .xlsx (a sheet each),
 *                          one combined PDF, or a .zip of separate files
 *   export.multi-voucher   Alt+P → Multi Voucher: voucher type + period → one PDF of all of them
 *   data.auto-backups      Alt+Y → Restore → Automatic Backups (F6): daily snapshots, Enter restores,
 *                          Alt+D deletes, F12 configures (also F12 on the Backup screen)
 *
 * The multi-report export renders each chosen report's own screen off-screen
 * (hidden, keys inactive) and takes the table it registers with
 * useReportExport — so every file matches what Ctrl+E on that report gives.
 */
import '../utilities/utilities.css';
import { Component, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { formatDate, formatDateWithDay, formatPeriod, todayISO } from '@/lib/tally/format';
import type { ISODate, TallyRecord } from '@/lib/tally/types';
import {
  ScreenInstanceContext,
  screenChrome,
  useBooks,
  useButtons,
  useNav,
  useStoreVersion,
  useTally,
  type TallyApp,
} from '../../core/app';
import { getExportFor, type ExportTable } from '../../core/export';
import { ScreenActiveContext, useKeys } from '../../core/keys';
import type { ScreenEntry } from '../../core/screens';
import { DialogFrame } from '../../ui/Dialog';
import { changePeriod } from '../../ui/Dialogs';
import {
  ChoiceInput,
  DateInput,
  FieldRow,
  FormSection,
  NumberInput,
  SelectInput,
  TextInput,
  TForm,
  withNone,
  YesNoInput,
} from '../../ui/Form';
import type { ListOption } from '../../ui/ListPopup';
import { SCREENS } from '../registry';
import { InfoRows } from '../utilities/fields';
import {
  restoreAsNew,
  restoreReplace,
  safeFileName,
  uniqueCompanyName,
  type BackupFile,
} from '../utilities/io';
import { FootRow, VirtualTable, type VColumn } from '../utilities/VirtualTable';
import {
  backupsVersion,
  deleteSnapshot,
  listSnapshots,
  parseBackupBytes,
  readSettings,
  readSnapshotBytes,
  subscribeBackups,
  takeDailySnapshots,
  writeSettings,
  type SnapshotInfo,
} from './autoBackup';
import { companyHeader, pdfBytes, renderTable, saveBytes, xlsxBytes, type FileFormat } from './render';
import { vouchersPdf } from './voucherPdf';
import { openVaultBackupBytes, vaultRestored } from '../security/backup';

/** Label columns: TallyPrime widths on a desktop, narrower on a phone (no clipped values). */
const WIDE = 'min(22em, 48%)';
const NARROW = 'min(16em, 42%)';

/** A read-only line aligned with the form's fields (label : bold value). */
function Info({ label, width, children }: { label: string; width: string; children: ReactNode }) {
  return (
    <FieldRow label={label} labelWidth={width}>
      <b>{children}</b>
    </FieldRow>
  );
}

/* ===================================================== hidden report host */

interface Job {
  key: string;
  screen: string;
  params: Record<string, unknown>;
}

let nextFake = -1_000_000;

class Quiet extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

function Host({ entry }: { entry: ScreenEntry }) {
  const app = useTally();
  const def = SCREENS[entry.screen];
  if (!def || (def.needsCompany && !app.companyId)) return null;
  const C = def.component;
  return (
    <ScreenInstanceContext.Provider value={entry}>
      <ScreenActiveContext.Provider value={false}>
        <Quiet>
          <C params={entry.params} />
        </Quiet>
      </ScreenActiveContext.Provider>
    </ScreenInstanceContext.Provider>
  );
}

/** Renders the reports hidden, then hands back the table each one registered (null when none). */
function CollectReports({ jobs, onDone }: { jobs: Job[]; onDone: (tables: (ExportTable | null)[]) => void }) {
  const [entries] = useState<ScreenEntry[]>(() =>
    jobs.map((j) => ({ screen: j.screen, params: j.params, instance: nextFake-- })),
  );
  useEffect(() => {
    // Let the reports finish their layout effects (registration) before reading them.
    const t = setTimeout(() => {
      onDone(
        entries.map((e) => {
          try {
            const table = getExportFor(e.instance);
            return table && table.columns.length ? table : null;
          } catch {
            return null;
          }
        }),
      );
    }, 60);
    return () => {
      clearTimeout(t);
      for (const e of entries) screenChrome.drop(e.instance);
    };
  }, [entries, onDone]);
  return (
    <div hidden aria-hidden="true" data-testid="t-export-collect">
      {entries.map((e) => (
        <Host key={e.instance} entry={e} />
      ))}
    </div>
  );
}

/** Hook: `collect(jobs)` renders the reports off-screen and resolves with their tables. */
function useCollector(): {
  collect: (jobs: Job[]) => Promise<(ExportTable | null)[]>;
  host: ReactNode;
  busy: boolean;
} {
  const [pending, setPending] = useState<{
    jobs: Job[];
    resolve: (t: (ExportTable | null)[]) => void;
  } | null>(null);
  const collect = (jobs: Job[]) =>
    new Promise<(ExportTable | null)[]>((resolve) => setPending({ jobs, resolve }));
  const host = pending ? (
    <CollectReports
      jobs={pending.jobs}
      onDone={(tables) => {
        pending.resolve(tables);
        setPending(null);
      }}
    />
  ) : null;
  return { collect, host, busy: Boolean(pending) };
}

/* ======================================================== export others */

type ReportKey =
  'bs' | 'pl' | 'tb' | 'daybook' | 'ledgers' | 'stock' | 'gstr1' | 'gstr3b' | 'outstandings' | 'cashbank';

const REPORTS: { key: ReportKey; label: string }[] = [
  { key: 'bs', label: 'Balance Sheet' },
  { key: 'pl', label: 'Profit & Loss A/c' },
  { key: 'tb', label: 'Trial Balance' },
  { key: 'daybook', label: 'Day Book' },
  { key: 'ledgers', label: 'Ledger Vouchers (chosen ledgers)' },
  { key: 'stock', label: 'Stock Summary' },
  { key: 'gstr1', label: 'GSTR-1' },
  { key: 'gstr3b', label: 'GSTR-3B' },
  { key: 'outstandings', label: 'Outstandings (Receivables, Payables)' },
  { key: 'cashbank', label: 'Cash / Bank Books' },
];

type Output = 'xlsx' | 'pdf' | 'zip';

const OUTPUTS: { value: Output; label: string }[] = [
  { value: 'xlsx', label: 'Excel workbook (one sheet per report)' },
  { value: 'pdf', label: 'PDF (all reports in one file)' },
  { value: 'zip', label: 'ZIP of separate files' },
];

const ZIP_FORMATS: { value: FileFormat; label: string }[] = [
  { value: 'xlsx', label: 'Excel (Spreadsheet)' },
  { value: 'pdf', label: 'PDF' },
  { value: 'csv', label: 'CSV (Comma Delimited)' },
];

export function ExportOthers() {
  const app = useTally();
  const books = useBooks();
  const nav = useNav();
  const [picked, setPicked] = useState<Record<ReportKey, boolean>>({
    bs: true,
    pl: true,
    tb: true,
    daybook: false,
    ledgers: false,
    stock: false,
    gstr1: false,
    gstr3b: false,
    outstandings: false,
    cashbank: false,
  });
  const [ledgerIds, setLedgerIds] = useState<string[]>([]);
  const [output, setOutput] = useState<Output>('xlsx');
  const [each, setEach] = useState<FileFormat>('xlsx');
  const [name, setName] = useState(() => `Reports-${todayISO()}`);
  const { collect, host, busy } = useCollector();
  const { from, to } = app.period;

  const ledgerOptions = useMemo<ListOption[]>(
    () =>
      [...books.ledgers.values()]
        .filter((l) => l.data.groupId)
        .map((l) => ({ id: l.id, label: l.data.name }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [books],
  );
  const cashBank = useMemo(
    () =>
      [...books.ledgers.values()]
        .filter((l) => books.ledgerUnder(l.id, 'Cash-in-Hand') || books.ledgerUnder(l.id, 'Bank Accounts'))
        .sort((a, b) => a.data.name.localeCompare(b.data.name))
        .map((l) => l.id),
    [books],
  );
  const gst = Boolean(books.data.features.gst);

  const jobs = (): Job[] => {
    const out: Job[] = [];
    const push = (key: string, screen: string, params: Record<string, unknown> = {}) =>
      out.push({ key, screen, params });
    if (picked.bs) push('bs', 'report.balance-sheet');
    if (picked.pl) push('pl', 'report.profit-loss');
    if (picked.tb) push('tb', 'report.trial-balance');
    if (picked.daybook) push('daybook', 'report.daybook', { from, to });
    if (picked.ledgers)
      for (const id of ledgerIds) push(`l:${id}`, 'report.ledger-vouchers', { ledgerId: id, from, to });
    if (picked.stock) push('stock', 'report.stock-summary');
    if (picked.gstr1) push('gstr1', 'report.gstr1');
    if (picked.gstr3b) push('gstr3b', 'report.gstr3b');
    if (picked.outstandings) {
      push('rec', 'report.outstanding', { kind: 'receivables' });
      push('pay', 'report.outstanding', { kind: 'payables' });
    }
    if (picked.cashbank)
      for (const id of cashBank) push(`cb:${id}`, 'report.ledger-vouchers', { ledgerId: id, from, to });
    return out;
  };

  const accept = async () => {
    const list = jobs();
    if (picked.ledgers && !ledgerIds.length) {
      app.notify('Choose at least one ledger for Ledger Vouchers (or set it to No).', 'error');
      return false;
    }
    if (!list.length) {
      app.notify('Choose at least one report to export.', 'error');
      return false;
    }
    app.notify(`Preparing ${list.length} report(s)…`, 'info');
    const tables = (await collect(list)).filter((t): t is ExportTable => Boolean(t));
    if (!tables.length) {
      app.notify('The chosen reports have nothing to export.', 'error');
      return false;
    }
    const company = companyHeader(app.company);
    const base = safeFileName(name.trim() || `Reports-${todayISO()}`);
    try {
      if (output === 'xlsx') {
        saveBytes(
          await xlsxBytes(tables, company, app.brand),
          `${base}.xlsx`,
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        );
      } else if (output === 'pdf') {
        saveBytes(await pdfBytes(tables, company, 'auto', app.brand), `${base}.pdf`, 'application/pdf');
      } else {
        const { zip } = await import('@/lib/tally/export/zip');
        const used = new Set<string>();
        const entries = [];
        for (const t of tables) {
          let stem = safeFileName(t.title);
          for (let i = 2; used.has(stem.toLowerCase()); i++) stem = `${safeFileName(t.title)}-${i}`;
          used.add(stem.toLowerCase());
          const file = await renderTable(t, each, { baseName: stem, company, application: app.brand });
          entries.push({ name: file.filename, data: file.data });
        }
        saveBytes(await zip(entries), `${base}.zip`, 'application/zip');
      }
    } catch (error) {
      app.notify(`Could not export: ${error instanceof Error ? error.message : String(error)}`, 'error');
      return false;
    }
    app.notify(
      `Exported ${tables.length} report(s) to "${base}.${output}" in your Downloads folder.`,
      'success',
    );
    nav.pop();
  };

  // F2 here is the report period (as on TallyPrime's report screens); Alt+F2 too.
  const askPeriod = () => void changePeriod(app).then((p) => p && app.setPeriod(p.from, p.to));
  useButtons([
    { key: 'F2', label: 'Period', action: askPeriod },
    { key: '-', label: '' },
    { key: 'Ctrl+A', label: 'Export', disabled: busy },
  ]);
  useKeys((k) => {
    if (k.combo !== 'F2') return false;
    askPeriod();
    return true;
  });

  const setLedger = (i: number, id: string | null) => {
    setLedgerIds((cur) => {
      const next = [...cur];
      if (id === null || id === '__none__') next.splice(i, 1);
      else if (i >= next.length) next.push(id);
      else next[i] = id;
      return [...new Set(next)];
    });
  };

  return (
    <div className="t-ut-page" data-testid="t-export-others">
      <TForm onAccept={accept} acceptQuestion="Export?">
        <div className="t-form-title">Export Others (Multi-report)</div>
        <Info label="Company" width={WIDE}>
          {app.company?.data.name ?? ''}
        </Info>
        <Info label="Period" width={WIDE}>
          <span data-testid="t-export-others-period">{formatPeriod(from, to)}</span>{' '}
          <span className="t-muted" style={{ fontWeight: 400 }}>
            (F2 to change)
          </span>
        </Info>
        <FormSection title="Reports">
          {REPORTS.map((r) =>
            (r.key === 'gstr1' || r.key === 'gstr3b') && !gst ? null : (
              <div key={r.key}>
                <YesNoInput
                  label={r.label}
                  labelWidth={WIDE}
                  value={picked[r.key]}
                  onChange={(v) => setPicked((cur) => ({ ...cur, [r.key]: v }))}
                  testId={`t-export-others-${r.key}`}
                />
                {r.key === 'ledgers' && picked.ledgers
                  ? [...ledgerIds, null].map((id, i) => (
                      <SelectInput
                        key={i}
                        label={i === 0 ? 'Ledger' : ''}
                        labelWidth={WIDE}
                        indent={1}
                        title="List of Ledger Accounts"
                        value={id}
                        emptyLabel="End of List"
                        options={withNone(
                          ledgerOptions.filter((o) => o.id === id || !ledgerIds.includes(o.id)),
                          'End of List',
                        )}
                        onChange={(v) => setLedger(i, v)}
                        testId={`t-export-others-ledger-${i}`}
                      />
                    ))
                  : null}
              </div>
            ),
          )}
        </FormSection>
        <FormSection title="Output">
          <ChoiceInput
            label="Export as"
            labelWidth={WIDE}
            title="Output"
            value={output}
            onChange={setOutput}
            choices={OUTPUTS}
            testId="t-export-others-output"
          />
          {output === 'zip' ? (
            <ChoiceInput
              label="Format of each file"
              labelWidth={WIDE}
              title="File Formats"
              value={each}
              onChange={setEach}
              choices={ZIP_FORMATS}
              testId="t-export-others-each"
            />
          ) : null}
          <TextInput
            label="File name"
            labelWidth={WIDE}
            value={name}
            onChange={setName}
            required
            testId="t-export-others-name"
          />
        </FormSection>
        <p className="t-ut-note">
          Each report is exported exactly as it appears on its own screen for the period above. Press Ctrl+A
          to export; the file is saved in your Downloads folder.
        </p>
      </TForm>
      {host}
    </div>
  );
}

/* ================================================== multi-voucher print */

export function MultiVoucherPrint() {
  const app = useTally();
  const books = useBooks();
  const nav = useNav();
  const types = useMemo(
    () =>
      [...books.voucherTypes.values()]
        .filter((t) => t.data.isActive !== false)
        .sort((a, b) => a.data.name.localeCompare(b.data.name)),
    [books],
  );
  const [typeId, setTypeId] = useState<string | null>(
    () => types.find((t) => t.data.base === 'Sales')?.id ?? types[0]?.id ?? null,
  );
  const [from, setFrom] = useState<ISODate>(app.period.from);
  const [to, setTo] = useState<ISODate>(app.period.to);
  const vouchers = useMemo(
    () =>
      typeId
        ? books
            .vouchersIn(from, to)
            .filter((v) => v.data.voucherTypeId === typeId)
            .sort((a, b) =>
              a.data.date !== b.data.date
                ? a.data.date < b.data.date
                  ? -1
                  : 1
                : a.data.number.localeCompare(b.data.number, undefined, { numeric: true }),
            )
        : [],
    [books, typeId, from, to],
  );
  const typeName = typeId ? (books.voucherTypes.get(typeId)?.data.name ?? '') : '';
  const options = useMemo<ListOption[]>(
    () =>
      types.map((t) => ({
        id: t.id,
        label: t.data.name,
        sub: t.data.base !== t.data.name ? t.data.base : undefined,
      })),
    [types],
  );

  const accept = async () => {
    if (!vouchers.length) {
      app.notify('There are no vouchers of this type in the period.', 'error');
      return false;
    }
    const filename = `${safeFileName(typeName || 'Vouchers')}-${from}-to-${to}.pdf`;
    try {
      app.notify(`Preparing ${vouchers.length} voucher(s)…`, 'info');
      saveBytes(
        await vouchersPdf(books, vouchers, `${typeName} ${formatPeriod(from, to)}`),
        filename,
        'application/pdf',
      );
    } catch (error) {
      app.notify(`Could not print: ${error instanceof Error ? error.message : String(error)}`, 'error');
      return false;
    }
    app.notify(`Saved ${vouchers.length} voucher(s) to "${filename}" in your Downloads folder.`, 'success');
    nav.pop();
  };

  useButtons([{ key: 'Ctrl+A', label: 'Save as PDF' }]);

  return (
    <div className="t-ut-page" data-testid="t-multi-voucher">
      <TForm onAccept={accept} acceptQuestion="Print?">
        <div className="t-form-title">Multi Voucher Printing</div>
        <SelectInput
          label="Voucher Type"
          labelWidth={NARROW}
          title="List of Voucher Types"
          value={typeId}
          options={options}
          onChange={setTypeId}
          required
          testId="t-multi-voucher-type"
        />
        <DateInput
          label="From"
          labelWidth={NARROW}
          value={from}
          onChange={setFrom}
          testId="t-multi-voucher-from"
        />
        <DateInput label="To" labelWidth={NARROW} value={to} onChange={setTo} testId="t-multi-voucher-to" />
        <Info label="Vouchers to print" width={NARROW}>
          <span data-testid="t-multi-voucher-count">{vouchers.length.toLocaleString('en-IN')}</span>
        </Info>
        <Info label="Output" width={NARROW}>
          One PDF (each voucher on its own page), saved to Downloads
        </Info>
        <p className="t-ut-note">
          Sales, Purchase, Credit and Debit Notes print as tax invoices; other vouchers as voucher slips.
        </p>
      </TForm>
    </div>
  );
}

/* ====================================================== automatic backups */

const SNAP_COLUMNS: VColumn[] = [
  { key: 'day', label: 'Date', width: 'min(150px, 24%)' },
  { key: 'company', label: 'Company' },
  { key: 'records', label: 'Records', width: 'min(110px, 20%)', align: 'right' },
  { key: 'size', label: 'Size', width: 'min(100px, 18%)', align: 'right' },
  { key: 'time', label: 'Taken at', width: 'min(110px, 18%)' },
];

function sizeText(n: number): string {
  return n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

/** F12: Data Configuration — automatic backups on / off and how many days to keep. */
export async function configureAutoBackups(app: TallyApp): Promise<void> {
  const current = readSettings(app.store.userKey);
  const next = await app.openDialog<{ enabled: boolean; keep: number }>((close) => (
    <AutoBackupConfig initial={current} onDone={(r) => close(r)} />
  ));
  if (!next) return;
  writeSettings(app.store.userKey, next);
  app.notify(
    next.enabled
      ? `Automatic backups on: the last ${next.keep} day(s) are kept.`
      : 'Automatic backups are off.',
    'success',
  );
}

function AutoBackupConfig({
  initial,
  onDone,
}: {
  initial: { enabled: boolean; keep: number };
  onDone: (r: { enabled: boolean; keep: number } | undefined) => void;
}) {
  const [enabled, setEnabled] = useState(initial.enabled);
  const [keep, setKeep] = useState<number | null>(initial.keep);
  return (
    <DialogFrame title="Data Configuration" width={520} onClose={() => onDone(undefined)}>
      <TForm
        onAccept={() => onDone({ enabled, keep: Math.min(60, Math.max(1, Math.round(keep ?? 7))) })}
        onQuit={() => onDone(undefined)}
      >
        <YesNoInput
          label="Take automatic backups"
          labelWidth="min(19em, 55%)"
          value={enabled}
          onChange={setEnabled}
          testId="t-autobackup-enabled"
        />
        <NumberInput
          label="Days to keep (per company)"
          labelWidth="min(19em, 55%)"
          value={keep}
          onChange={setKeep}
          disabled={!enabled}
          testId="t-autobackup-keep"
        />
        <p className="t-ut-note" style={{ marginBottom: 0 }}>
          A snapshot of each company is taken on the first Save (Ctrl+S) of the day and kept in this browser.
        </p>
      </TForm>
    </DialogFrame>
  );
}

/** Snapshots of this user (re-read whenever one is taken or deleted). */
function useSnapshots(userKey: string): SnapshotInfo[] | null {
  const version = useSyncExternalStore(subscribeBackups, backupsVersion, backupsVersion);
  const [list, setList] = useState<SnapshotInfo[] | null>(null);
  useEffect(() => {
    let alive = true;
    void listSnapshots(userKey).then((l) => {
      if (alive) setList(l);
    });
    return () => {
      alive = false;
    };
  }, [userKey, version]);
  return list;
}

type RestoreAs = 'replace' | 'new';

function RestoreSnapshotDialog({
  snap,
  exists,
  suggested,
  onDone,
}: {
  snap: SnapshotInfo;
  exists: boolean;
  suggested: string;
  onDone: (r: { mode: RestoreAs; name: string } | undefined) => void;
}) {
  const [mode, setMode] = useState<RestoreAs>(exists ? 'replace' : 'new');
  const [name, setName] = useState(suggested);
  return (
    <DialogFrame title="Restore Automatic Backup" width={560} onClose={() => onDone(undefined)}>
      <TForm
        onAccept={() => onDone({ mode, name })}
        onQuit={() => onDone(undefined)}
        acceptQuestion="Restore?"
      >
        <Info label="Company" width="min(12em, 40%)">
          {snap.companyName}
        </Info>
        <Info label="Backup of" width="min(12em, 40%)">
          {formatDateWithDay(snap.day)}
        </Info>
        <Info label="Records" width="min(12em, 40%)">
          {snap.records.toLocaleString('en-IN')}
        </Info>
        {exists ? (
          <ChoiceInput
            label="Restore as"
            title="Restore as"
            labelWidth="min(12em, 40%)"
            value={mode}
            onChange={setMode}
            choices={[
              { value: 'replace', label: 'Replace the existing company' },
              { value: 'new', label: 'New company (keep the existing one)' },
            ]}
            testId="t-autobackup-mode"
          />
        ) : null}
        {mode === 'new' || !exists ? (
          <TextInput
            label="Name of new company"
            labelWidth="min(12em, 40%)"
            value={name}
            onChange={setName}
            required
            testId="t-autobackup-name"
          />
        ) : null}
      </TForm>
    </DialogFrame>
  );
}

export function AutoBackups() {
  const app = useTally();
  const nav = useNav();
  useStoreVersion();
  const userKey = app.store.userKey;
  const list = useSnapshots(userKey);
  const rows = list ?? [];
  const [cursor, setCursor] = useState(0);
  const settings = readSettings(userKey);
  const cur = rows.length ? Math.min(cursor, rows.length - 1) : -1;

  const restore = async (snap: SnapshotInfo | undefined) => {
    if (!snap) return;
    const exists = Boolean(app.store.get(snap.companyId));
    const suggested = uniqueCompanyName(
      `${snap.companyName} (${formatDate(snap.day)})`,
      app.store.companies().map((c) => c.data.name),
      'Restored',
    );
    const choice = await app.openDialog<{ mode: RestoreAs; name: string }>((close) => (
      <RestoreSnapshotDialog snap={snap} exists={exists} suggested={suggested} onDone={(r) => close(r)} />
    ));
    if (!choice) return;
    const stored = await readSnapshotBytes(userKey, snap.id);
    // security: a TallyVault company's snapshot is encrypted; its password opens it.
    const opened = stored ? await openVaultBackupBytes(app, stored) : null;
    if (opened && !opened.ok) {
      app.notify(opened.error, 'error');
      return;
    }
    const bytes = opened?.ok ? opened.bytes : null;
    const parsed = bytes ? await parseBackupBytes(bytes) : null;
    if (!parsed?.ok) {
      app.notify(`Could not read the backup${parsed && !parsed.ok ? `: ${parsed.error}` : '.'}`, 'error');
      return;
    }
    const file: BackupFile = parsed.value;
    const company = file.companies[0];
    if (!company) return;
    if (choice.mode === 'replace' && exists) {
      const yes = await app.confirm(
        `Replace "${app.store.get<'company'>(company.id)?.data.name}" with the backup of ${formatDate(snap.day)}? Changes made after it will be lost.`,
        { defaultYes: false },
      );
      if (!yes) return;
      await vaultRestored(app, company.id, company.id);
      app.store.putMany(restoreReplace(app.store, company));
      app.selectCompany(company.id);
      app.notify(`"${company.name}" restored to ${formatDate(snap.day)}.`, 'success');
      nav.home();
      return;
    }
    const records = restoreAsNew(
      company,
      app.store.companies().map((c) => c.data.name),
      choice.name,
    );
    const rec = records.find((r) => r.kind === 'company') as TallyRecord<'company'> | undefined;
    if (rec) await vaultRestored(app, company.id, rec.id);
    app.store.putMany(records);
    if (rec) app.selectCompany(rec.id);
    app.notify(
      `Backup of ${formatDate(snap.day)} restored as "${rec?.data.name ?? choice.name}".`,
      'success',
    );
    nav.home();
  };

  const remove = async (snap: SnapshotInfo | undefined) => {
    if (!snap) return;
    const yes = await app.confirm(`Delete the backup of ${snap.companyName} (${formatDate(snap.day)})?`, {
      defaultYes: false,
    });
    if (!yes) return;
    await deleteSnapshot(userKey, snap.id);
    app.notify('Backup deleted.', 'success');
  };

  const takeNow = async () => {
    const n = await takeDailySnapshots(app.store, { force: true });
    app.notify(
      n ? `Backup taken (${n} compan${n === 1 ? 'y' : 'ies'}).` : 'Nothing to back up.',
      n ? 'success' : 'info',
    );
  };

  useButtons([
    {
      key: 'Enter',
      label: 'Restore',
      action: () => void restore(rows[cur]),
      disabled: cur < 0,
      bar: 'bottom',
    },
    { key: 'Alt+D', label: 'Delete', action: () => void remove(rows[cur]), disabled: cur < 0 },
    { key: 'Alt+B', label: 'Back up Now', action: () => void takeNow() },
    { key: 'F12', label: 'Configure', action: () => void configureAutoBackups(app) },
  ]);
  useKeys((k) => {
    switch (k.combo) {
      case 'Alt+D':
        void remove(rows[cur]);
        return true;
      case 'Alt+B':
        void takeNow();
        return true;
      case 'F12':
        void configureAutoBackups(app);
        return true;
    }
    return false;
  });

  return (
    <div
      className="t-ut-page"
      style={{ display: 'flex', flexDirection: 'column', height: '100%' }}
      data-testid="t-auto-backups"
    >
      <div className="t-form-title">Automatic Backups</div>
      <InfoRows
        rows={[
          [
            'Automatic backups',
            settings.enabled
              ? `On — the last ${settings.keep} day(s) per company are kept`
              : 'Off (F12 to switch on)',
          ],
          ['Kept in', 'This browser (separate from the books)'],
        ]}
      />
      <div style={{ flex: 1, minHeight: 200 }}>
        <VirtualTable
          columns={SNAP_COLUMNS}
          rows={rows}
          rowKey={(r) => r.id}
          cursor={cur}
          onCursor={setCursor}
          onEnter={(r) => void restore(r)}
          emptyText={
            list === null
              ? 'Reading…'
              : 'No automatic backups yet. One is taken on the first Save (Ctrl+S) of each day.'
          }
          cell={(r, col) => {
            switch (col) {
              case 'day':
                return formatDate(r.day);
              case 'company':
                return r.companyName;
              case 'records':
                return r.records.toLocaleString('en-IN');
              case 'size':
                return sizeText(r.size);
              case 'time':
                return new Date(r.createdAt).toLocaleTimeString('en-IN', {
                  hour: '2-digit',
                  minute: '2-digit',
                });
            }
            return null;
          }}
          footer={
            <FootRow columns={SNAP_COLUMNS} className="is-bold" cells={{ day: `${rows.length} backup(s)` }} />
          }
          testId="t-auto-backups-table"
        />
      </div>
    </div>
  );
}
