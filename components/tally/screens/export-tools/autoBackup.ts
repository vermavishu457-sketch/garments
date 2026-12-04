/**
 * Automatic backups: the first Save (Ctrl+S) of a day takes a snapshot of every
 * company — the same backup JSON as Alt+Y → Backup, compressed into a .zip —
 * and keeps the last 7 days per company (configurable: F12 on the Backup /
 * Automatic Backups screens).
 *
 * Snapshots live in their own IndexedDB database, `tally-backups:<userKey>`
 * (separate from the books, so clearing or repairing the books never removes
 * them). Settings are per browser and user (localStorage).
 */
import { todayISO } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import type { TallyStore } from '@/lib/tally/store/store';
import type { ISODate } from '@/lib/tally/types';
import { isZip, unzip, zip } from '@/lib/tally/export/zip';
import { decodeText } from '../utilities/files';
import { backupCompanyName, sealBackup } from '../security/vault-backup';
import {
  backupFileName,
  buildBackup,
  parseBackup,
  serializeBackup,
  type BackupFile,
  type Parsed,
} from '../utilities/io';

export interface AutoBackupSettings {
  enabled: boolean;
  /** Days kept per company. */
  keep: number;
}

export interface SnapshotInfo {
  id: string;
  companyId: string;
  companyName: string;
  day: ISODate;
  createdAt: string;
  records: number;
  /** Size of the compressed file in bytes. */
  size: number;
  fileName: string;
}

export const DEFAULT_SETTINGS: AutoBackupSettings = { enabled: true, keep: 7 };

const settingsKey = (userKey: string) => `tally-auto-backup:${userKey}`;
export const backupDbName = (userKey: string) => `tally-backups:${userKey}`;

export function readSettings(userKey: string): AutoBackupSettings {
  try {
    const raw = globalThis.localStorage?.getItem(settingsKey(userKey));
    if (!raw) return { ...DEFAULT_SETTINGS };
    const v = JSON.parse(raw) as Partial<AutoBackupSettings>;
    return {
      enabled: v.enabled !== false,
      keep: Math.min(60, Math.max(1, Math.round(Number(v.keep) || DEFAULT_SETTINGS.keep))),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function writeSettings(userKey: string, s: AutoBackupSettings): void {
  try {
    globalThis.localStorage?.setItem(settingsKey(userKey), JSON.stringify(s));
  } catch {
    // Private mode: the defaults apply.
  }
  emit();
}

/* --------------------------------------------------------------- change feed */

let version = 0;
const listeners = new Set<() => void>();
function emit() {
  version++;
  for (const l of listeners) l();
}
export const subscribeBackups = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const backupsVersion = () => version;

/* --------------------------------------------------------------- IndexedDB */

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function openDb(userKey: string): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    let r: IDBOpenDBRequest;
    try {
      r = indexedDB.open(backupDbName(userKey), 1);
    } catch {
      resolve(null);
      return;
    }
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => resolve(null);
    r.onblocked = () => resolve(null);
  });
}

export async function listSnapshots(userKey: string): Promise<SnapshotInfo[]> {
  const db = await openDb(userKey);
  if (!db) return [];
  try {
    const all = await req(
      db.transaction('meta', 'readonly').objectStore('meta').getAll() as IDBRequest<SnapshotInfo[]>,
    );
    return all.sort((a, b) =>
      a.day !== b.day ? (a.day < b.day ? 1 : -1) : a.companyName.localeCompare(b.companyName),
    );
  } finally {
    db.close();
  }
}

export async function readSnapshotBytes(userKey: string, id: string): Promise<Uint8Array | null> {
  const db = await openDb(userKey);
  if (!db) return null;
  try {
    const v = await req(
      db.transaction('files', 'readonly').objectStore('files').get(id) as IDBRequest<
        Uint8Array | ArrayBuffer | undefined
      >,
    );
    if (!v) return null;
    return v instanceof Uint8Array ? v : new Uint8Array(v);
  } finally {
    db.close();
  }
}

export async function deleteSnapshot(userKey: string, id: string): Promise<void> {
  const db = await openDb(userKey);
  if (!db) return;
  try {
    const tx = db.transaction(['meta', 'files'], 'readwrite');
    tx.objectStore('meta').delete(id);
    tx.objectStore('files').delete(id);
    await done(tx);
  } finally {
    db.close();
  }
  emit();
}

/* ------------------------------------------------------------------ backup */

/** A backup file (JSON or the .zip holding it) → the parsed backup. */
export async function parseBackupBytes(bytes: Uint8Array): Promise<Parsed<BackupFile>> {
  if (isZip(bytes)) {
    let files;
    try {
      files = await unzip(bytes);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    const json = files.find((f) => /\.json$/i.test(f.name)) ?? files[0];
    if (!json) return { ok: false, error: 'The .zip file is empty.' };
    return parseBackup(decodeText(json.data));
  }
  return parseBackup(decodeText(bytes));
}

/** The compressed backup (.zip with the JSON inside). */
export async function zipBackup(file: BackupFile, jsonName = backupFileName(file)): Promise<Uint8Array> {
  return zip([{ name: jsonName, data: serializeBackup(file) }]);
}

let running: Promise<number> | null = null;

/**
 * After a Save: snapshot every company that has no snapshot for today, then keep
 * the newest `keep` days per company. Resolves with the number of snapshots taken.
 */
export function takeDailySnapshots(
  store: TallyStore,
  opts: { day?: ISODate; force?: boolean } = {},
): Promise<number> {
  if (running) return running;
  running = (async () => {
    try {
      return await snapshotNow(store, opts);
    } catch {
      return 0;
    } finally {
      running = null;
    }
  })();
  return running;
}

async function snapshotNow(store: TallyStore, opts: { day?: ISODate; force?: boolean }): Promise<number> {
  const userKey = store.userKey;
  const settings = readSettings(userKey);
  if (!settings.enabled && !opts.force) return 0;
  const companies = store.companies();
  if (!companies.length) return 0;
  const day = opts.day ?? todayISO();
  const existing = await listSnapshots(userKey);
  const taken = new Set(existing.filter((s) => s.day === day).map((s) => s.companyId));
  let count = 0;
  for (const c of companies) {
    if (taken.has(c.id) && !opts.force) continue;
    // Let the screen breathe between companies (a big company takes a moment to serialise).
    await new Promise((r) => setTimeout(r, 0));
    // security: a TallyVault company's snapshot is stored encrypted, like its books.
    const file = await sealBackup(store, buildBackup(store, [c.id], { source: 'automatic backup' }));
    const records = file.companies[0]?.records.length ?? 0;
    const name = backupFileName(file, day);
    const bytes = await zipBackup(file, name);
    const info: SnapshotInfo = {
      id: newId(),
      companyId: c.id,
      companyName: backupCompanyName(store, c.id, c.data.name),
      day,
      createdAt: new Date().toISOString(),
      records,
      size: bytes.length,
      fileName: name.replace(/\.json$/, '.zip'),
    };
    const db = await openDb(userKey);
    if (!db) return count;
    try {
      const tx = db.transaction(['meta', 'files'], 'readwrite');
      // One snapshot per company per day: replace today's (forced) one.
      for (const old of existing.filter((s) => s.companyId === c.id && s.day === day)) {
        tx.objectStore('meta').delete(old.id);
        tx.objectStore('files').delete(old.id);
      }
      tx.objectStore('meta').put(info);
      tx.objectStore('files').put(bytes, info.id);
      await done(tx);
    } finally {
      db.close();
    }
    count++;
  }
  await prune(userKey, settings.keep);
  emit();
  return count;
}

/** Keep the newest `keep` days per company. */
export async function prune(userKey: string, keep: number): Promise<void> {
  const all = await listSnapshots(userKey);
  const byCompany = new Map<string, SnapshotInfo[]>();
  for (const s of all) byCompany.set(s.companyId, [...(byCompany.get(s.companyId) ?? []), s]);
  const drop: string[] = [];
  for (const list of byCompany.values()) {
    const days = [...new Set(list.map((s) => s.day))].sort().reverse();
    const kept = new Set(days.slice(0, keep));
    for (const s of list) if (!kept.has(s.day)) drop.push(s.id);
  }
  if (!drop.length) return;
  const db = await openDb(userKey);
  if (!db) return;
  try {
    const tx = db.transaction(['meta', 'files'], 'readwrite');
    for (const id of drop) {
      tx.objectStore('meta').delete(id);
      tx.objectStore('files').delete(id);
    }
    await done(tx);
  } finally {
    db.close();
  }
}
