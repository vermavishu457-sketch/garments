/**
 * TallyStore — the in-memory + IndexedDB copy of the books.
 *
 *  · Reads are synchronous from memory (instant UI, no loading states per screen).
 *  · Writes update memory synchronously, notify React, and are flushed to
 *    IndexedDB in one batched transaction a tick later. Every local write marks
 *    the row `dirty` until the Save button pushes it to Supabase.
 *  · Other tabs of the same user are kept in step through a BroadcastChannel.
 *
 * Sync (pull/push) lives in ./sync.ts; this class only offers the hooks it needs.
 */
import type { Kind, KindData, LocalRow, RemoteRow, TallyRecord } from '../types';
import { openLocalDb, memoryDb, type LocalDb } from './idb';
import { isEnvelope } from '../security/crypto';
import { TallyVault } from '../security/vault';

type Listener = () => void;

/** See TallyStore.setWriteHook. */
export type WriteHook = (records: readonly TallyRecord[], store: TallyStore) => TallyRecord[] | void;

const key = (companyId: string, kind: Kind) => `${companyId}|${kind}`;

export class TallyStore {
  private db: LocalDb = memoryDb();
  private rows = new Map<string, LocalRow>();
  /** companyId|kind → live (non-deleted) rows. */
  private index = new Map<string, Map<string, LocalRow>>();
  private listCache = new Map<string, TallyRecord[]>();
  private kindVersions = new Map<string, number>();
  private dirty = new Set<string>();
  private pending = new Map<string, LocalRow>();
  private flushScheduled = false;
  private flushPromise: Promise<void> = Promise.resolve();
  private listeners = new Set<Listener>();
  private channel: BroadcastChannel | null = null;
  private opened = false;
  /** In-flight open() (React StrictMode mounts twice; both calls must share one open). */
  private opening: { userKey: string; promise: Promise<void> } | null = null;
  private writeHook: WriteHook | null = null;

  /**
   * TallyVault (lib/tally/security/vault.ts): encrypts a vault company's rows on their way to
   * IndexedDB and the cloud, and keeps the rows of a company still locked here out of memory.
   */
  readonly vault = new TallyVault();
  /**
   * Security Control (lib/tally/security/guard.ts): checked before every local write
   * (put / putMany / remove …); it throws to refuse the whole write. null = no checks.
   */
  writeGuard: ((records: readonly TallyRecord[], store: TallyStore) => void) | null = null;

  /** Bumped on every change (any record). */
  version = 0;
  /** Highest server seq fully downloaded. */
  lastSeq = 0;
  lastSyncAt: string | null = null;
  userKey = 'local';

  /* ------------------------------------------------------------- lifecycle */

  async open(userKey: string, opts: { db?: LocalDb } = {}): Promise<void> {
    if (this.opened && this.userKey === userKey) return;
    if (this.opening?.userKey === userKey) return this.opening.promise;
    const promise = this.doOpen(userKey, opts).finally(() => {
      if (this.opening?.promise === promise) this.opening = null;
    });
    this.opening = { userKey, promise };
    return promise;
  }

  private async doOpen(userKey: string, opts: { db?: LocalDb }): Promise<void> {
    // Writes still queued belong to the database being closed (another user's books).
    if (this.opened) await this.flushed();
    this.close();
    this.userKey = userKey;
    this.db = this.vault.wrapDb(opts.db ?? (await openLocalDb(userKey)));
    const all = await this.db.getAll();
    this.rows.clear();
    this.index.clear();
    this.dirty.clear();
    for (const row of all) this.indexRow(row);
    this.lastSeq = (await this.db.getMeta<number>('lastSeq')) ?? 0;
    this.lastSyncAt = (await this.db.getMeta<string>('lastSyncAt')) ?? null;
    this.listCache.clear();
    this.opened = true;

    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(`tally-books:${userKey}`);
      this.channel.onmessage = (event: MessageEvent<{ ids?: string[]; lastSeq?: number }>) => {
        void this.onBroadcast(event.data);
      };
    }
    this.bump();
  }

  close(): void {
    this.channel?.close();
    this.channel = null;
    if (this.opened) this.db.close();
    this.opened = false;
  }

  /** Wait until every local write has reached IndexedDB. */
  async flushed(): Promise<void> {
    await this.flushPromise;
    if (this.pending.size > 0) await this.flush();
  }

  /* ------------------------------------------------------------- subscribe */

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getVersion = (): number => this.version;

  /** Version of one (company, kind) slice — lets screens skip work when unrelated data changes. */
  kindVersion(companyId: string, kind: Kind): number {
    return this.kindVersions.get(key(companyId, kind)) ?? 0;
  }

  private bump(): void {
    this.version++;
    for (const listener of this.listeners) listener();
  }

  /* ----------------------------------------------------------------- reads */

  get<K extends Kind = Kind>(id: string | null | undefined): TallyRecord<K> | undefined {
    if (!id) return undefined;
    const row = this.rows.get(id);
    if (!row || row.deleted) return undefined;
    return row as unknown as TallyRecord<K>;
  }

  /** Includes deleted rows (for sync / diagnostics). */
  getRow(id: string): LocalRow | undefined {
    return this.rows.get(id);
  }

  /** Live records of one kind in one company. The returned array is cached and stable until that slice changes. */
  list<K extends Kind>(companyId: string, kind: K): TallyRecord<K>[] {
    const k = key(companyId, kind);
    const cached = this.listCache.get(k);
    if (cached) return cached as TallyRecord<K>[];
    const slice = this.index.get(k);
    const arr = slice ? ([...slice.values()] as unknown as TallyRecord<K>[]) : [];
    this.listCache.set(k, arr as TallyRecord[]);
    return arr;
  }

  companies(): TallyRecord<'company'>[] {
    const out: TallyRecord<'company'>[] = [];
    for (const row of this.rows.values()) {
      if (row.kind === 'company' && !row.deleted) out.push(row as unknown as TallyRecord<'company'>);
    }
    return out.sort((a, b) => a.data.name.localeCompare(b.data.name));
  }

  /** Count of rows changed locally and not yet saved to the cloud. */
  dirtyCount(): number {
    return this.dirty.size;
  }

  dirtyRows(): LocalRow[] {
    return [...this.dirty].map((id) => this.rows.get(id)!).filter(Boolean);
  }

  /** Rows that a pull found changed remotely while they were dirty here. */
  conflictedRows(): LocalRow[] {
    return this.dirtyRows().filter((r) => r.remoteSeq !== undefined && r.remoteSeq !== r.seq);
  }

  size(): number {
    return this.rows.size;
  }

  /* ---------------------------------------------------------------- writes */

  /** Create or update a record locally (marks it dirty). Returns the stored record. */
  put<K extends Kind>(record: TallyRecord<K>): TallyRecord<K> {
    return this.putMany([record])[0] as TallyRecord<K>;
  }

  putMany(records: TallyRecord[]): TallyRecord[] {
    const now = new Date().toISOString();
    const out: TallyRecord[] = [];
    // Security Control: refuses the write before anything changes (throws).
    this.writeGuard?.(records, this);
    // Write hook (Edit Log): sees the batch before it is applied; its records are written with it.
    const extra = this.writeHook?.(records, this) ?? [];
    for (const record of extra.length ? [...records, ...extra] : records) {
      const prev = this.rows.get(record.id);
      const row: LocalRow = {
        id: record.id,
        companyId: record.kind === 'company' ? record.id : record.companyId,
        kind: record.kind,
        data: normalizeData(record.data),
        deleted: Boolean(record.deleted),
        updatedAt: now,
        seq: prev?.seq ?? 0,
        dirty: 1,
        remoteSeq: prev?.remoteSeq,
        rev: (prev?.rev ?? 0) + 1,
      };
      if (prev?.sent && !prev.seq) row.sent = 1;
      this.indexRow(row, prev);
      this.queueWrite(row);
      out.push(row as unknown as TallyRecord);
    }
    this.bump();
    return extra.length ? out.slice(0, records.length) : out;
  }

  /**
   * Optional hook called by every local write (put / putMany / remove / removeCompany / restore),
   * never by rows applied from a sync pull or another tab. It may return records to write in the
   * same batch (the Edit Log's entries, lib/tally/store/edit-log.ts). null removes it.
   */
  setWriteHook(hook: WriteHook | null): void {
    this.writeHook = hook;
  }

  /** Delete (tombstone) a record. */
  remove(id: string): void {
    const row = this.rows.get(id);
    if (!row || row.deleted) return;
    this.putMany([{ ...row, deleted: true } as TallyRecord]);
  }

  /** Delete a company and everything in it. */
  removeCompany(companyId: string): void {
    const doomed: TallyRecord[] = [];
    for (const row of this.rows.values()) {
      if (row.companyId === companyId && !row.deleted)
        doomed.push({ ...(row as TallyRecord), deleted: true });
    }
    if (doomed.length) this.putMany(doomed);
  }

  /* ------------------------------------------------------------ sync hooks */

  /** Apply rows downloaded from the cloud. Local unsaved edits are never overwritten. */
  applyRemote(remote: RemoteRow[]): { applied: number; conflicted: number } {
    let applied = 0;
    let conflicted = 0;
    for (const r of remote) {
      const prev = this.rows.get(r.id);
      // TallyVault: a row still encrypted here (its company is locked on this device, or was
      // encrypted on another one) is stored on disk as it came and kept out of memory.
      if (isEnvelope(r.data) && !r.deleted && !(prev && prev.dirty)) {
        const row: LocalRow = {
          id: r.id,
          companyId: r.kind === 'company' ? r.id : r.company_id,
          kind: r.kind,
          data: r.data as unknown as LocalRow['data'],
          deleted: false,
          updatedAt: r.updated_at,
          seq: r.seq,
          dirty: 0,
          rev: prev?.rev ?? 0,
        };
        if (prev) this.forgetInMemory(prev);
        this.vault.parkFromRemote(row);
        this.queueWrite(row);
        applied++;
        continue;
      }
      if (prev && prev.dirty) {
        const sameRecord =
          prev.kind === r.kind && prev.companyId === (r.kind === 'company' ? r.id : r.company_id);
        // Tombstones carry no data in the cloud: two deletes of the same record always match.
        if (
          prev.seq !== r.seq &&
          prev.deleted === r.deleted &&
          sameRecord &&
          (r.deleted || sameJson(prev.data, r.data))
        ) {
          // The cloud already holds exactly this edit (our own save whose answer never
          // arrived, or the same change made elsewhere): it is saved, not a conflict.
          const row: LocalRow = {
            ...prev,
            seq: r.seq,
            dirty: 0,
            remoteSeq: undefined,
            updatedAt: r.updated_at,
          };
          if (r.deleted) row.data = {} as LocalRow['data'];
          this.indexRow(row, prev);
          this.queueWrite(row);
          applied++;
          continue;
        }
        if (prev.seq !== r.seq) {
          // Changed on another device while edited here: keep ours, remember theirs exists.
          const row: LocalRow = { ...prev, remoteSeq: r.seq };
          this.rows.set(row.id, row);
          this.replaceInIndex(row);
          this.queueWrite(row);
          conflicted++;
        }
        continue;
      }
      if (prev && prev.seq >= r.seq && prev.dirty === 0) continue; // already have it
      const row: LocalRow = {
        id: r.id,
        companyId: r.kind === 'company' ? r.id : r.company_id,
        kind: r.kind,
        // Older cloud tombstones may still hold the deleted record's details: never keep them.
        data: (r.deleted ? {} : r.data) as unknown as LocalRow['data'],
        deleted: r.deleted,
        updatedAt: r.updated_at,
        seq: r.seq,
        dirty: 0,
        rev: prev?.rev ?? 0,
      };
      this.indexRow(row, prev);
      this.queueWrite(row);
      applied++;
    }
    if (applied || conflicted) this.bump();
    return { applied, conflicted };
  }

  /**
   * After a successful push: record the server seq of each saved row. A row that
   * was edited again while the push was in flight stays dirty (with the new base seq).
   */
  markPushed(applied: { id: string; seq: number }[], sentRevs: Map<string, number>): void {
    for (const { id, seq } of applied) {
      const prev = this.rows.get(id);
      if (!prev) continue;
      const stillSame = sentRevs.get(id) === prev.rev;
      const row: LocalRow = { ...prev, seq, dirty: stillSame ? 0 : 1, remoteSeq: undefined };
      // A saved delete keeps no data (it was only needed until the cloud confirmed the delete).
      if (stillSame && prev.deleted) row.data = {} as LocalRow['data'];
      this.rows.set(id, row);
      if (stillSame) this.dirty.delete(id);
      this.replaceInIndex(row);
      this.queueWrite(row);
    }
    this.bump();
  }

  /**
   * Before a push: flag never-synced rows (seq 0) as possibly on the server, so deleting one
   * later is uploaded even when this push's answer is lost. Sync metadata only (the record
   * and its data are unchanged), so the row is updated in place without re-indexing.
   */
  markSent(ids: string[]): void {
    for (const id of ids) {
      const row = this.rows.get(id);
      if (!row || row.seq !== 0 || row.sent) continue;
      row.sent = 1;
      this.queueWrite(row);
    }
  }

  /** Conflict: keep the cloud version (drop the local edit). */
  acceptRemote(remote: RemoteRow): void {
    const prev = this.rows.get(remote.id);
    const row: LocalRow = {
      id: remote.id,
      companyId: remote.kind === 'company' ? remote.id : remote.company_id,
      kind: remote.kind,
      data: (remote.deleted ? {} : remote.data) as unknown as LocalRow['data'],
      deleted: remote.deleted,
      updatedAt: remote.updated_at,
      seq: remote.seq,
      dirty: 0,
      rev: (prev?.rev ?? 0) + 1,
    };
    this.indexRow(row, prev);
    this.queueWrite(row);
    this.bump();
  }

  /** Conflict: keep the local version — rebase it on the cloud seq so the next save overwrites. */
  keepLocal(id: string, remoteSeq: number): void {
    const prev = this.rows.get(id);
    if (!prev) return;
    const row: LocalRow = { ...prev, seq: remoteSeq, remoteSeq: undefined, dirty: 1 };
    this.rows.set(id, row);
    this.dirty.add(id);
    this.replaceInIndex(row);
    this.queueWrite(row);
    this.bump();
  }

  async setLastSeq(seq: number): Promise<void> {
    this.lastSeq = seq;
    this.lastSyncAt = new Date().toISOString();
    await this.db.setMeta('lastSeq', seq);
    await this.db.setMeta('lastSyncAt', this.lastSyncAt);
    this.channel?.postMessage({ lastSeq: seq });
    this.bump();
  }

  /** Forget the local copy entirely (next open downloads everything again). */
  async clearLocal(): Promise<void> {
    await this.flushed();
    await this.db.clear();
    this.rows.clear();
    this.index.clear();
    this.listCache.clear();
    this.dirty.clear();
    this.lastSeq = 0;
    this.lastSyncAt = null;
    // Versions only ever go up (a reset could make a memo keyed on an old version look fresh).
    for (const k of [...this.kindVersions.keys()]) this.touch(k);
    this.bump();
  }

  /** Local-only mode: there is no cloud, so "saved" just means "on this computer". */
  markAllClean(): void {
    if (this.dirty.size === 0) return;
    for (const id of [...this.dirty]) {
      const prev = this.rows.get(id);
      if (!prev) continue;
      const row: LocalRow = { ...prev, dirty: 0, remoteSeq: undefined };
      if (prev.deleted) row.data = {} as LocalRow['data']; // a saved delete keeps no data
      this.rows.set(id, row);
      this.replaceInIndex(row);
      this.queueWrite(row);
    }
    this.dirty.clear();
    this.bump();
  }

  /** Replace all local data with a backup (Data → Restore). Restored rows are dirty so Save uploads them. */
  restore(records: TallyRecord[]): void {
    this.putMany(records);
  }

  /**
   * Rewrite Data (Ctrl+Alt+R): rebuild the in-memory index of one company from its rows, so
   * every list of it is regenerated. No record changes (nothing becomes dirty). Returns the
   * number of live records of the company.
   */
  reindex(companyId: string): number {
    const prefix = `${companyId}|`;
    for (const k of [...this.index.keys()]) {
      if (!k.startsWith(prefix)) continue;
      this.index.delete(k);
      this.touch(k);
    }
    let live = 0;
    for (const row of this.rows.values()) {
      if (row.companyId !== companyId) continue;
      this.replaceInIndex(row);
      if (!row.deleted) live++;
    }
    this.bump();
    return live;
  }

  /* --------------------------------------------------------- TallyVault hooks */

  /** Unlock: rows decrypted from disk come into memory as they were stored (never over newer ones). */
  adoptRows(rows: readonly LocalRow[]): void {
    let n = 0;
    for (const row of rows) {
      const prev = this.rows.get(row.id);
      if (prev && (prev.dirty || prev.seq > row.seq)) continue;
      this.indexRow(row, prev);
      n++;
    }
    if (n) this.bump();
  }

  /**
   * TallyVault on / off / new password: store every row of the company again, unchanged, so the
   * next flush writes it encrypted (or plain). `markDirty` (cloud mode) also uploads it on Save.
   */
  resealCompany(companyId: string, markDirty: boolean): number {
    let n = 0;
    for (const prev of [...this.rows.values()]) {
      if (prev.companyId !== companyId) continue;
      if (prev.deleted && !prev.dirty) continue; // a saved tombstone holds no data
      const row: LocalRow = markDirty ? { ...prev, dirty: 1, rev: prev.rev + 1 } : prev;
      if (markDirty) this.indexRow(row, prev);
      this.queueWrite(row);
      n++;
    }
    if (n) this.bump();
    return n;
  }

  /** A record that became unreadable here (encrypted on another device) leaves memory, not the disk. */
  private forgetInMemory(prev: LocalRow): void {
    this.rows.delete(prev.id);
    this.dirty.delete(prev.id);
    const k = key(prev.companyId, prev.kind);
    this.index.get(k)?.delete(prev.id);
    this.touch(k);
  }

  /* -------------------------------------------------------------- internal */

  private indexRow(row: LocalRow, prev?: LocalRow): void {
    if (prev && (prev.companyId !== row.companyId || prev.kind !== row.kind)) {
      const oldKey = key(prev.companyId, prev.kind);
      this.index.get(oldKey)?.delete(prev.id);
      this.touch(oldKey);
    }
    this.rows.set(row.id, row);
    if (row.dirty) this.dirty.add(row.id);
    else this.dirty.delete(row.id);
    this.replaceInIndex(row);
  }

  private replaceInIndex(row: LocalRow): void {
    const k = key(row.companyId, row.kind);
    let slice = this.index.get(k);
    if (!slice) {
      slice = new Map();
      this.index.set(k, slice);
    }
    if (row.deleted) slice.delete(row.id);
    else slice.set(row.id, row);
    this.touch(k);
  }

  private touch(k: string): void {
    this.listCache.delete(k);
    this.kindVersions.set(k, (this.kindVersions.get(k) ?? 0) + 1);
  }

  private queueWrite(row: LocalRow): void {
    this.pending.set(row.id, row);
    if (this.flushScheduled) return;
    this.flushScheduled = true;
    // Next macrotask: many synchronous writes (e.g. seeding a company) become one IDB transaction.
    setTimeout(() => {
      this.flushPromise = this.flush();
    }, 0);
  }

  private async flush(): Promise<void> {
    this.flushScheduled = false;
    if (this.pending.size === 0) return;
    const batch = [...this.pending.values()];
    this.pending.clear();
    try {
      await this.db.putMany(batch);
      this.channel?.postMessage({ ids: batch.map((r) => r.id) });
    } catch (error) {
      // Put them back so the next flush retries; keep the app usable in memory.
      for (const row of batch) if (!this.pending.has(row.id)) this.pending.set(row.id, row);
      console.error('[tally] could not write to IndexedDB', error);
    }
  }

  private async onBroadcast(message: { ids?: string[]; lastSeq?: number }): Promise<void> {
    if (message.ids?.length) {
      // Rows this tab is about to write itself are newer than what the other tab stored.
      const ids = message.ids.filter((id) => !this.pending.has(id));
      const rows = ids.length ? await this.db.getMany(ids) : [];
      let changed = 0;
      for (const row of rows) {
        if (this.pending.has(row.id)) continue;
        this.indexRow(row, this.rows.get(row.id));
        changed++;
      }
      if (changed) this.bump();
    }
    if (typeof message.lastSeq === 'number' && message.lastSeq > this.lastSeq) {
      this.lastSeq = message.lastSeq;
      this.bump();
    }
  }
}

/**
 * Deep equality of JSON values, ignoring object key order (Postgres jsonb reorders
 * keys, so a row that went to the cloud and back is equal but not identical text).
 */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => sameJson(x, b[i]));
  }
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(rb, k) && sameJson(ra[k], rb[k]));
}

/** Strip undefined (IndexedDB + JSON round-trips) and round money-looking fields lightly. */
function normalizeData<T>(data: T): T {
  return JSON.parse(JSON.stringify(data)) as T;
}

/** Helper to build a fresh record. */
export function makeRecord<K extends Kind>(
  companyId: string,
  kind: K,
  data: KindData[K],
  id: string,
): TallyRecord<K> {
  return { id, companyId, kind, data, deleted: false, updatedAt: new Date().toISOString() };
}

/** The one store used by the /admin/tally page. */
export const tallyStore = new TallyStore();
