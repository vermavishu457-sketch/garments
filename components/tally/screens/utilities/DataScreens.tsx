'use client';

/**
 * Data (Alt+Y): Backup, Restore, Synchronisation status, Repair.
 */
import './utilities.css';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { formatDateWithDay } from '@/lib/tally/format';
import { localBooksKeyFor } from '@/lib/tally/access';
import { openLocalDb } from '@/lib/tally/store/idb';
import type { Kind, TallyRecord } from '@/lib/tally/types';
import { importNote, withEditLogImport } from '@/lib/tally/store/edit-log';
import { useButtons, useNav, useStoreVersion, useTally, type TallyApp } from '../../core/app';
import { useKeys } from '../../core/keys';
import { DialogFrame } from '../../ui/Dialog';
import { ChoiceInput, TextInput, TForm } from '../../ui/Form';
import {
  forgetLocalCompanies,
  localBooksRecords,
  readLocalBooks,
  RepairBlockedError,
  repairLocalCopy,
  syncRows,
  timeText,
  type SyncRow,
} from './cloud';
import { DropZone, FileField, InfoRows, KindCounts, Warnings } from './fields';
import { downloadFile } from './files';
import {
  backupFileName,
  buildBackup,
  countKinds,
  KIND_LABELS,
  restoreAsNew,
  restoreReplace,
  serializeBackup,
  uniqueCompanyName,
  type BackupFile,
} from './io';
import { FootRow, VirtualTable, type VColumn } from './VirtualTable';
import { parseBackupBytes, zipBackup } from '../export-tools/autoBackup';
import { configureAutoBackups } from '../export-tools/screens';
import { openVaultBackupBytes, sealBackup, vaultRestored } from '../security/backup';
import { backupCompanyName } from '../security/vault-backup';

const DATA_BUTTONS = [
  { key: 'F2', label: 'Date' },
  { key: 'F3', label: 'Company' },
  { key: '-', label: '' },
  { key: 'Ctrl+A', label: 'Accept' },
];

/* ================================================================ backup */

export function DataBackup() {
  const app = useTally();
  const nav = useNav();
  useStoreVersion();
  const companies = app.store.companies();
  const [which, setWhich] = useState<'current' | 'all'>(app.companyId ? 'current' : 'all');
  // export-tools: JSON or the same JSON compressed into a .zip; F12 configures automatic backups.
  const [format, setFormat] = useState<'json' | 'zip'>('json');
  const ids = which === 'current' && app.companyId ? [app.companyId] : companies.map((c) => c.id);
  const recordCount = ids.reduce((n, id) => n + countCompany(app, id), 0);
  const name = backupFileName({
    format: 'tally-books-backup',
    version: 1,
    scope: 'all',
    createdAt: '',
    // security: a TallyVault company's name stays out of the file name.
    companies: ids.map((id) => ({
      id,
      name: backupCompanyName(app.store, id, app.store.get<'company'>(id)?.data.name ?? ''),
      records: [],
    })),
  });

  useButtons([
    ...DATA_BUTTONS,
    { key: 'F12', label: 'Configure', action: () => void configureAutoBackups(app) },
  ]);
  useKeys((k) => {
    if (k.combo !== 'F12') return false;
    void configureAutoBackups(app);
    return true;
  });

  const accept = async () => {
    if (!ids.length) {
      app.notify('There is no company to back up.', 'error');
      return false;
    }
    // security: TallyVault companies stay encrypted in the backup (and locked ones are included).
    const file = await sealBackup(app.store, buildBackup(app.store, ids, { source: app.brand }), {
      includeLocked: which === 'all',
    });
    const saved = format === 'zip' ? name.replace(/.json$/, '.zip') : name;
    if (format === 'zip')
      downloadFile(new Blob([(await zipBackup(file, name)) as BlobPart]), saved, 'application/zip');
    else downloadFile(serializeBackup(file), name, 'application/json');
    const n = file.companies.reduce((s, c) => s + c.records.length, 0);
    app.notify(`Backup saved as "${saved}" (${n.toLocaleString('en-IN')} records).`, 'success');
    nav.pop();
  };

  const choices = [
    ...(app.company
      ? [{ value: 'current' as const, label: `Current company — ${app.company.data.name}` }]
      : []),
    { value: 'all' as const, label: `All companies (${companies.length})` },
  ];

  return (
    <div className="t-ut-page" data-testid="t-backup">
      <TForm onAccept={accept} acceptQuestion="Back up now?">
        <div className="t-form-title">Backup</div>
        <ChoiceInput
          label="Back up"
          title="Companies"
          value={which}
          onChange={setWhich}
          choices={choices}
          labelWidth={220}
          testId="t-backup-which"
        />
        <ChoiceInput
          label="Format"
          title="Backup Format"
          value={format}
          onChange={setFormat}
          choices={[
            { value: 'json', label: 'JSON file (.json)' },
            { value: 'zip', label: 'Compressed (.zip)' },
          ]}
          labelWidth={220}
          testId="t-backup-format"
        />
        <InfoRows
          rows={[
            ['Records', recordCount.toLocaleString('en-IN')],
            ['File name', format === 'zip' ? name.replace(/.json$/, '.zip') : name],
            ['Saved to', "Your browser's Downloads folder"],
          ]}
        />
        <p className="t-ut-note">
          The backup is a single JSON file with every master and voucher. Keep it somewhere safe (another
          drive, e-mail, cloud storage). Restore it with Alt+Y → Restore on any computer.
        </p>
      </TForm>
    </div>
  );
}

function countCompany(app: TallyApp, companyId: string): number {
  let n = 1;
  for (const kind of [
    'group',
    'ledger',
    'voucherType',
    'currency',
    'costCategory',
    'costCentre',
    'stockGroup',
    'stockCategory',
    'unit',
    'godown',
    'stockItem',
    'voucher',
    'budget',
    'scenario',
    'employeeGroup',
    'employee',
    'payHead',
    'attendanceType',
    'gstPortal',
    'editLog',
    'tdsNature',
    'tcsNature',
    'securityRole',
    'securityUser',
  ] as Kind[]) {
    n += app.store.list(companyId, kind).length;
  }
  return n;
}

/* =============================================================== restore */

type RestoreMode = 'new' | 'replace';

export function DataRestore() {
  const app = useTally();
  const nav = useNav();
  useStoreVersion();
  const [fileName, setFileName] = useState<string | null>(null);
  const [file, setFile] = useState<BackupFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [pick, setPick] = useState<string>('__all__');
  const [mode, setMode] = useState<RestoreMode>('new');
  const [newName, setNewName] = useState('');

  const load = async (f: File) => {
    setFileName(f.name);
    setError(null);
    setFile(null);
    // export-tools: a compressed (.zip) backup holds the same JSON.
    // security: an encrypted (TallyVault) company in the file is opened with its password first.
    const opened = await openVaultBackupBytes(app, new Uint8Array(await f.arrayBuffer()));
    if (!opened.ok) {
      setError(opened.error);
      return;
    }
    const parsed = await parseBackupBytes(opened.bytes);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setFile(parsed.value);
    setWarnings(parsed.warnings);
    const first = parsed.value.companies[0]!;
    setPick(parsed.value.companies.length === 1 ? first.id : '__all__');
    const exists = parsed.value.companies.some((c) => app.store.get(c.id));
    setMode(exists && parsed.value.companies.length === 1 ? 'replace' : 'new');
    setNewName(
      uniqueCompanyName(
        first.name,
        app.store.companies().map((c) => c.data.name),
      ),
    );
  };

  const chosen = useMemo(
    () => (file ? (pick === '__all__' ? file.companies : file.companies.filter((c) => c.id === pick)) : []),
    [file, pick],
  );
  const single = chosen.length === 1 ? chosen[0]! : null;
  const canReplace = Boolean(single && app.store.get(single.id));
  const effectiveMode: RestoreMode = canReplace ? mode : 'new';
  const counts = useMemo(() => countKinds(chosen.flatMap((c) => c.records)), [chosen]);

  // export-tools: F6 lists the automatic (daily) backups.
  useButtons([
    ...DATA_BUTTONS,
    { key: 'F6', label: 'Auto Backups', action: () => nav.push('data.auto-backups') },
  ]);
  useKeys((k) => {
    if (k.combo !== 'F6') return false;
    nav.push('data.auto-backups');
    return true;
  });

  const accept = async () => {
    if (!file || !chosen.length) {
      app.notify(error ?? 'Choose a backup file first.', 'error');
      return false;
    }
    if (effectiveMode === 'replace' && single) {
      const yes = await app.confirm(
        `Replace "${app.store.get<'company'>(single.id)?.data.name}" with the backup? Changes made after the backup will be lost.`,
        {
          defaultYes: false,
        },
      );
      if (!yes) return false;
      await vaultRestored(app, single.id, single.id); // security: stays encrypted (TallyVault)
      withEditLogImport('restore', importNote('Restore from backup', fileName), () =>
        app.store.putMany(restoreReplace(app.store, single)),
      );
      app.selectCompany(single.id);
      app.notify(`"${single.name}" restored from the backup. Press Save to upload it.`, 'success');
      nav.home();
      return;
    }
    const names = app.store.companies().map((c) => c.data.name);
    let firstId: string | null = null;
    for (const c of chosen) {
      const records = restoreAsNew(c, names, single ? newName : undefined);
      const company = records.find((r) => r.kind === 'company')!;
      names.push((company as TallyRecord<'company'>).data.name);
      await vaultRestored(app, c.id, company.id); // security: stays encrypted (TallyVault)
      withEditLogImport('restore', importNote('Restore from backup', fileName), () =>
        app.store.putMany(records),
      );
      firstId ??= company.id;
    }
    if (firstId) app.selectCompany(firstId);
    app.notify(
      `${chosen.length === 1 ? `"${names[names.length - 1]}"` : `${chosen.length} companies`} restored as new. ${app.mode === 'cloud' ? 'Press Save to upload.' : ''}`,
      'success',
    );
    nav.home();
  };

  const companyChoices = file
    ? [
        ...(file.companies.length > 1
          ? [{ value: '__all__', label: `All companies in the file (${file.companies.length})` }]
          : []),
        ...file.companies.map((c) => ({
          value: c.id,
          label: `${c.name} (${c.records.length.toLocaleString('en-IN')} records)`,
        })),
      ]
    : [];

  return (
    <div className="t-ut-page" data-testid="t-restore">
      <TForm onAccept={accept} acceptQuestion="Restore now?" dirty={Boolean(file)}>
        <div className="t-form-title">Restore</div>
        <FileField
          label="Backup file"
          accept=".json,.zip,application/json,application/zip"
          fileName={fileName}
          onFile={(f) => void load(f)}
          labelWidth={220}
          testId="t-restore-file"
        />
        {error ? (
          <p className="t-ut-error" role="alert">
            {error}
          </p>
        ) : null}
        {file ? (
          <>
            <InfoRows
              rows={[
                [
                  'Backup taken on',
                  file.createdAt ? formatDateWithDay(file.createdAt.slice(0, 10)) : 'Unknown',
                ],
                ['Companies in the file', file.companies.map((c) => c.name).join(', ')],
              ]}
            />
            {companyChoices.length > 1 ? (
              <ChoiceInput
                label="Company to restore"
                title="Companies in the Backup"
                value={pick}
                onChange={setPick}
                choices={companyChoices}
                labelWidth={220}
              />
            ) : null}
            {canReplace ? (
              <ChoiceInput
                label="Restore as"
                title="Restore as"
                value={mode}
                onChange={setMode}
                labelWidth={220}
                testId="t-restore-mode"
                choices={[
                  { value: 'replace', label: 'Replace the existing company' },
                  { value: 'new', label: 'New company (keep the existing one)' },
                ]}
              />
            ) : null}
            {effectiveMode === 'new' && single ? (
              <TextInput
                label="Name of new company"
                value={newName}
                onChange={setNewName}
                required
                labelWidth={220}
                testId="t-restore-name"
              />
            ) : null}
            <KindCounts counts={counts} title="Records to restore" />
            <Warnings warnings={warnings} />
            <p className="t-ut-note">
              {effectiveMode === 'replace'
                ? 'The company will be put back exactly as it was in the backup.'
                : 'The backup is added as a new company with new ids; nothing existing is changed.'}{' '}
              Restored data is marked as changed —{' '}
              {app.mode === 'cloud' ? 'press Save (Ctrl+S) to upload it.' : 'it is kept in this browser.'}
            </p>
          </>
        ) : (
          <DropZone onFile={(f) => void load(f)} text="…or drop a backup file (.json or .zip) here" />
        )}
      </TForm>
    </div>
  );
}

/* ================================================================== sync */

const SYNC_COLUMNS: VColumn[] = [
  { key: 'status', label: 'Status', width: 130 },
  { key: 'company', label: 'Company', width: 200 },
  { key: 'kind', label: 'Type', width: 130 },
  { key: 'name', label: 'Name' },
  { key: 'when', label: 'Changed', width: 150 },
];

export function DataSync() {
  const app = useTally();
  const version = useStoreVersion();
  const status = useSyncExternalStore(app.sync.subscribe, app.sync.getStatus, app.sync.getStatus);
  const [cursor, setCursor] = useState(0);
  const busy = status.phase === 'pulling' || status.phase === 'pushing';

  const rows = useMemo<SyncRow[]>(() => {
    void version;
    return syncRows(app.store, status.conflicts);
  }, [app.store, status.conflicts, version]);
  const pendingCount = rows.filter((r) => r.type === 'pending').length;
  const cur = rows.length ? Math.min(cursor, rows.length - 1) : -1;

  const getLatest = () => {
    if (!app.sync.enabled) {
      app.notify('Cloud sync is not configured — the books live only in this browser.', 'error');
      return;
    }
    app.sync
      .pull()
      .then((n) =>
        app.notify(n ? `Downloaded ${n} change(s).` : 'You already have the latest data.', 'success'),
      )
      .catch((e: unknown) =>
        app.notify(`Could not download: ${e instanceof Error ? e.message : String(e)}`, 'error'),
      );
  };

  const resolve = (keep: 'mine' | 'theirs') => {
    const row = rows[cur];
    if (!row?.conflict) {
      app.notify('Select a conflict (marked "Conflict") first.', 'error');
      return;
    }
    app.sync.resolve(row.conflict, keep);
    app.notify(
      keep === 'mine' ? 'Kept your version — press Save to upload it.' : 'Kept the version from the cloud.',
      'success',
    );
  };

  const importLocal = () => {
    if (app.mode !== 'cloud') {
      app.notify('This is already the local (browser) copy.', 'error');
      return;
    }
    void importLocalBooks(app);
  };

  useButtons([
    { key: 'Ctrl+S', label: 'Save Now', action: () => void app.save(), disabled: busy },
    { key: 'F7', label: 'Get Latest', action: getLatest, disabled: busy || !app.sync.enabled },
    { key: '-', label: '' },
    { key: 'F5', label: 'Keep Mine', action: () => resolve('mine'), disabled: !status.conflicts.length },
    { key: 'F6', label: 'Keep Theirs', action: () => resolve('theirs'), disabled: !status.conflicts.length },
    ...(app.mode === 'cloud'
      ? [
          { key: '-', label: '' },
          { key: 'F8', label: 'Import Local Books', action: importLocal },
        ]
      : []),
  ]);

  useKeys((k) => {
    switch (k.combo) {
      case 'F7':
        getLatest();
        return true;
      case 'F5':
        resolve('mine');
        return true;
      case 'F6':
        resolve('theirs');
        return true;
      case 'F8':
        importLocal();
        return true;
    }
    return false;
  });

  const phaseText =
    status.phase === 'pulling'
      ? `Downloading… ${status.downloaded.toLocaleString('en-IN')} record(s)`
      : status.phase === 'pushing'
        ? `Saving… ${status.uploaded.toLocaleString('en-IN')} record(s)`
        : status.phase === 'error'
          ? `Error: ${status.error ?? ''}`
          : 'Idle';

  return (
    <div
      className="t-ut-page"
      style={{ display: 'flex', flexDirection: 'column', height: '100%' }}
      data-testid="t-sync-page"
    >
      <div className="t-form-title">Data Synchronisation</div>
      <InfoRows
        rows={[
          [
            'Mode',
            app.mode === 'cloud'
              ? 'Cloud — saved changes are shared with every signed-in admin'
              : 'Local — the books are kept in this browser only',
          ],
          ...(app.mode === 'cloud' && app.user.email
            ? ([['Signed in as', `${app.user.name} (${app.user.email})`]] as [string, string][])
            : []),
          [
            'Last synchronised',
            app.store.lastSyncAt
              ? timeText(app.store.lastSyncAt)
              : app.mode === 'cloud'
                ? 'Never'
                : 'Not applicable',
          ],
          ['Status', phaseText],
          [
            'Changes not saved',
            <span key="n" data-testid="t-sync-pending">
              {pendingCount.toLocaleString('en-IN')}
            </span>,
          ],
          [
            'Conflicts',
            status.conflicts.length ? <span className="t-ut-error">{status.conflicts.length}</span> : 'None',
          ],
        ]}
      />
      <div className="t-ut-actions">
        <button type="button" className="t-ut-btn" onClick={() => void app.save()} disabled={busy}>
          <span className="t-ut-btn-key">Ctrl+S</span>Save now
        </button>
        <button type="button" className="t-ut-btn" onClick={getLatest} disabled={busy || !app.sync.enabled}>
          <span className="t-ut-btn-key">F7</span>Get latest
        </button>
        {app.mode === 'cloud' ? (
          <button type="button" className="t-ut-btn" onClick={importLocal}>
            <span className="t-ut-btn-key">F8</span>Import books kept in this browser (local mode)
          </button>
        ) : null}
      </div>
      {app.mode === 'local' ? (
        <p className="t-ut-note">
          Changes are written to this browser immediately; Save marks them as saved. Use Alt+Y → Backup to
          keep a copy elsewhere. Sign in as an admin with the Accounts permission to sync with the cloud.
        </p>
      ) : null}
      <div style={{ flex: 1, minHeight: 200 }}>
        <VirtualTable
          columns={SYNC_COLUMNS}
          rows={rows}
          rowKey={(r) => r.key}
          cursor={cur}
          onCursor={setCursor}
          emptyText="Everything is saved."
          rowClass={(r) => (r.type === 'conflict' ? 't-sync-conflict' : '')}
          cell={(r, col, _i, isActive) => {
            switch (col) {
              case 'status':
                return r.type === 'conflict' ? (
                  <span className="t-ut-error">Conflict</span>
                ) : r.deleted ? (
                  'Deleted'
                ) : (
                  'Not saved'
                );
              case 'company':
                return r.company;
              case 'kind':
                return KIND_LABELS[r.kind]?.replace(/s$/, '').replace(/ie$/, 'y') ?? r.kind;
              case 'name':
                return r.type === 'conflict' && isActive ? (
                  <span>
                    {r.name}{' '}
                    <button type="button" className="t-ut-btn" onClick={() => resolve('mine')}>
                      F5 Keep Mine
                    </button>{' '}
                    <button type="button" className="t-ut-btn" onClick={() => resolve('theirs')}>
                      F6 Keep Theirs
                    </button>
                  </span>
                ) : (
                  r.name
                );
              case 'when':
                return r.when;
            }
            return null;
          }}
          footer={
            <FootRow
              columns={SYNC_COLUMNS}
              className="is-bold"
              cells={{ status: `${rows.length.toLocaleString('en-IN')} item(s)` }}
            />
          }
          testId="t-sync-table"
        />
      </div>
    </div>
  );
}

/** Cloud mode: copy companies from this browser's local-mode database into the signed-in user's books. */
async function importLocalBooks(app: TallyApp): Promise<void> {
  // This user's own local-mode books (kept while signed in without the Accounts permission),
  // then the ones kept without signing in. A company found in both comes from the first.
  const sources: { key: string; local: Awaited<ReturnType<typeof readLocalBooks>> }[] = [];
  try {
    for (const key of [localBooksKeyFor(app.store.userKey), 'local']) {
      const db = await openLocalDb(key);
      try {
        sources.push({ key, local: await readLocalBooks(db) });
      } finally {
        db.close();
      }
    }
  } catch (error) {
    app.notify(
      `Could not read the local books: ${error instanceof Error ? error.message : String(error)}`,
      'error',
    );
    return;
  }
  const sourceOf = new Map<string, (typeof sources)[number]>();
  for (const s of sources) for (const c of s.local.companies) if (!sourceOf.has(c.id)) sourceOf.set(c.id, s);
  const companies = sources.flatMap((s) => s.local.companies.filter((c) => sourceOf.get(c.id) === s));
  if (!companies.length) {
    app.notify('No books were found in this browser’s local mode.', 'info');
    return;
  }
  const picked = await app.openDialog<string[]>((close) => (
    <LocalBooksDialog
      companies={companies.map((c) => ({ ...c, exists: Boolean(app.store.get(c.id)) }))}
      onDone={(ids) => close(ids)}
    />
  ));
  if (!picked?.length) return;
  const records = sources.flatMap((s) =>
    localBooksRecords(
      s.local.live,
      picked.filter((id) => sourceOf.get(id) === s),
      app.store,
    ),
  );
  withEditLogImport('restore', 'Import of local books', () => app.store.putMany(records));
  const total = records.length;
  app.selectCompany(picked[0]!);
  app.notify(
    `Imported ${total.toLocaleString('en-IN')} record(s) from this browser. Press Save (Ctrl+S) to upload them.`,
    'success',
  );
  // The local copy stays readable by anyone using this browser without signing in: offer to remove it.
  await app.store.flushed();
  const forget = await app.confirm(
    'Remove the imported companies from this browser’s local books? They are now in your account.',
    {
      defaultYes: true,
    },
  );
  if (!forget) return;
  try {
    for (const s of sources) {
      const ids = picked.filter((id) => sourceOf.get(id) === s);
      if (!ids.length) continue;
      const db = await openLocalDb(s.key);
      try {
        await forgetLocalCompanies(db, ids);
      } finally {
        db.close();
      }
    }
  } catch (error) {
    app.notify(
      `Could not remove the local copy: ${error instanceof Error ? error.message : String(error)}`,
      'error',
    );
  }
}

function LocalBooksDialog({
  companies,
  onDone,
}: {
  companies: { id: string; name: string; count: number; exists: boolean }[];
  onDone: (ids: string[] | undefined) => void;
}) {
  const [pick, setPick] = useState(companies.length > 1 ? '__all__' : companies[0]!.id);
  const choices = [
    ...(companies.length > 1 ? [{ value: '__all__', label: `All (${companies.length} companies)` }] : []),
    ...companies.map((c) => ({
      value: c.id,
      label: `${c.name} — ${c.count.toLocaleString('en-IN')} records${c.exists ? ' (already here: will be updated)' : ''}`,
    })),
  ];
  return (
    <DialogFrame title="Import Books from this Browser" width={560} onClose={() => onDone(undefined)}>
      <TForm
        onAccept={() => onDone(pick === '__all__' ? companies.map((c) => c.id) : [pick])}
        onQuit={() => onDone(undefined)}
        acceptQuestion="Import?"
      >
        <ChoiceInput
          label="Company"
          title="Local Companies"
          value={pick}
          onChange={setPick}
          choices={choices}
          labelWidth={110}
        />
        <p className="t-ut-note">
          The books you kept in this browser (without signing in) are copied into your account.
        </p>
      </TForm>
    </DialogFrame>
  );
}

/* ================================================================ repair */

interface RepairState {
  phase: 'idle' | 'saving' | 'clearing' | 'downloading' | 'done' | 'error';
  count: number;
  error?: string;
  at?: string;
}

let repairState: RepairState = { phase: 'idle', count: 0 };
const repairListeners = new Set<() => void>();
function setRepair(s: RepairState) {
  repairState = s;
  for (const l of repairListeners) l();
}
const subscribeRepair = (l: () => void) => {
  repairListeners.add(l);
  return () => repairListeners.delete(l);
};
const getRepair = () => repairState;

async function runRepair(app: TallyApp): Promise<void> {
  if (
    repairState.phase === 'clearing' ||
    repairState.phase === 'downloading' ||
    repairState.phase === 'saving'
  )
    return;
  const companyId = app.companyId;
  try {
    const n = await repairLocalCopy(app.store, app.sync, (phase, count) => setRepair({ phase, count }));
    if (companyId && !app.store.get(companyId)) app.selectCompany(app.store.companies()[0]?.id ?? null);
    setRepair({ phase: 'done', count: n, at: new Date().toISOString() });
    app.notify(`Repair complete: ${n.toLocaleString('en-IN')} record(s) downloaded again.`, 'success');
  } catch (error) {
    setRepair({ phase: 'error', count: 0, error: error instanceof Error ? error.message : String(error) });
    app.notify(
      error instanceof RepairBlockedError
        ? 'Repair stopped: some changes could not be saved — see the Repair screen.'
        : 'Repair failed — see the Repair screen.',
      'error',
    );
  }
}

export function DataRepair() {
  const app = useTally();
  const nav = useNav();
  useStoreVersion();
  const state = useSyncExternalStore(subscribeRepair, getRepair, getRepair);
  const running = state.phase === 'saving' || state.phase === 'clearing' || state.phase === 'downloading';
  const dirty = app.store.dirtyCount();

  const start = async () => {
    if (app.mode !== 'cloud' || !app.sync.enabled) {
      app.notify('Repair is available only when the books are synchronised with the cloud.', 'error');
      return;
    }
    if (running) return;
    const question =
      dirty > 0
        ? `Repair now? Your ${dirty} unsaved change(s) will be saved to the cloud first, then this computer's copy is downloaded again.`
        : "Repair now? This computer's copy of the books is deleted and downloaded again from the cloud.";
    const yes = await app.confirm(question, { defaultYes: false });
    if (!yes) return;
    // Screens below may show records that disappear for a moment — keep only Gateway + this screen.
    nav.home();
    nav.push('data.repair');
    void runRepair(app);
  };

  useButtons(
    app.mode === 'cloud'
      ? [{ key: 'Ctrl+A', label: 'Repair', action: () => void start(), disabled: running }]
      : [],
  );
  useKeys((k) => {
    if ((k.combo === 'Enter' || k.combo === 'Ctrl+A') && app.mode === 'cloud') {
      void start();
      return true;
    }
    if (k.combo === 'Esc' && running) {
      app.notify('Please wait — the repair is still running.', 'error');
      return true;
    }
    return false;
  });

  const phaseText: Record<RepairState['phase'], string> = {
    idle: '',
    saving: 'Saving your unsaved changes to the cloud…',
    clearing: "Removing this computer's copy…",
    downloading: `Downloading the books again… ${state.count.toLocaleString('en-IN')} record(s)`,
    done: `Done — ${state.count.toLocaleString('en-IN')} record(s) downloaded${state.at ? ` at ${timeText(state.at)}` : ''}.`,
    error: `Repair failed: ${(state.error ?? '').replace(/\.$/, '')}. Your data in the cloud is safe; press Enter to try again.`,
  };

  return (
    <div className="t-ut-page" data-testid="t-repair">
      <div className="t-form-title">Repair</div>
      {app.mode !== 'cloud' ? (
        <>
          <p>
            Repair downloads a fresh copy of the books from the cloud. This browser is in <b>local mode</b>{' '}
            (cloud sync is not configured or you are not signed in), so the books exist only here and there is
            nothing to download.
          </p>
          <p className="t-ut-note">
            To protect local books, take a backup regularly with Alt+Y → Backup. Press Esc to go back.
          </p>
        </>
      ) : (
        <>
          <p>
            Use Repair when the figures on this computer look wrong or incomplete: this computer&apos;s copy
            is removed and downloaded again from the cloud. Saved data is not affected.
          </p>
          <InfoRows
            rows={[
              ['Records on this computer', app.store.size().toLocaleString('en-IN')],
              ['Unsaved changes', `${dirty.toLocaleString('en-IN')}${dirty ? ' (will be saved first)' : ''}`],
              ['Last synchronised', app.store.lastSyncAt ? timeText(app.store.lastSyncAt) : 'Never'],
            ]}
          />
          {state.phase !== 'idle' ? (
            <p
              className={state.phase === 'error' ? 't-ut-error' : state.phase === 'done' ? 't-ut-ok' : ''}
              role="status"
              data-testid="t-repair-status"
            >
              {phaseText[state.phase]}
            </p>
          ) : null}
          {!running ? (
            <div className="t-ut-actions">
              <button type="button" className="t-ut-btn" onClick={() => void start()}>
                <span className="t-ut-btn-key">Enter</span>Repair now
              </button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
