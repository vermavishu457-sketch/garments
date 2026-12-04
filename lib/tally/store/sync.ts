/**
 * Cloud sync for the books.
 *
 *  pull()  downloads only rows with seq > store.lastSeq (everything on a new
 *          device, only the gap after a long absence), in pages.
 *  save()  pushes every dirty row (the Save button), reports conflicts, then
 *          pulls so this device also gets what others saved meanwhile.
 *
 * The remote is an interface so the same engine runs against Supabase in the
 * browser and against an in-process Postgres (PGlite) in tests.
 */
import type { LocalRow, RemoteRow } from '../types';
import { sameJson, type TallyStore } from './store';

export interface PushRow {
  id: string;
  company_id: string;
  kind: string;
  data: unknown;
  deleted: boolean;
  base_seq: number;
}

export interface PushResult {
  applied: { id: string; seq: number }[];
  conflicts: RemoteRow[];
  /** Rows the server refused one by one (e.g. data over the size limit); the rest were saved. */
  rejected?: { id: string; reason: string }[];
}

/** tally_push refuses a row whose data is larger than this (bytes of its JSON text). */
export const MAX_ROW_BYTES = 512_000;

export interface TallyRemote {
  /** Rows with seq > since, ascending by seq, at most `limit`. */
  pull(since: number, limit: number): Promise<RemoteRow[]>;
  push(rows: PushRow[]): Promise<PushResult>;
}

export type SyncPhase = 'idle' | 'pulling' | 'pushing' | 'error';

export interface SyncStatus {
  phase: SyncPhase;
  /** Rows downloaded so far in the current pull. */
  downloaded: number;
  /** Rows uploaded so far in the current save. */
  uploaded: number;
  error: string | null;
  conflicts: RemoteRow[];
  online: boolean;
}

const PAGE = 1000;
const PUSH_CHUNK = 500;
/**
 * tally_push refuses a call over 16 MB of JSON. A chunk also stops at this many characters
 * of record data (even 3-byte UTF-8 text plus jsonb's spacing stays under the limit).
 */
export const MAX_PUSH_CHARS = 4_000_000;

/** Dirty rows split into push calls: at most PUSH_CHUNK rows and about MAX_PUSH_CHARS of data each. */
export function pushChunks<T extends { deleted: boolean; data: unknown }>(
  rows: readonly T[],
  maxRows = PUSH_CHUNK,
  maxChars = MAX_PUSH_CHARS,
): T[][] {
  const out: T[][] = [];
  let cur: T[] = [];
  let chars = 0;
  for (const r of rows) {
    const size = r.deleted ? 2 : JSON.stringify(r.data ?? {}).length;
    if (cur.length && (cur.length >= maxRows || chars + size > maxChars)) {
      out.push(cur);
      cur = [];
      chars = 0;
    }
    cur.push(r);
    chars += size;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Same id, kind and company: a pushed row and the server's copy describe the same record. */
function sameRecord(mine: LocalRow, theirs: RemoteRow): boolean {
  return (
    mine.kind === theirs.kind &&
    mine.companyId === (theirs.kind === 'company' ? theirs.id : theirs.company_id)
  );
}

/** A named exclusive lock shared by the tabs of one browser (Web Locks API). */
export interface SaveLock {
  run<T>(name: string, fn: () => Promise<T>): Promise<T>;
}

/** navigator.locks when the browser has it; otherwise the job runs at once (each tab still queues its own saves). */
export function defaultSaveLock(): SaveLock {
  return {
    run<T>(name: string, fn: () => Promise<T>): Promise<T> {
      const locks =
        typeof navigator !== 'undefined'
          ? (
              navigator as {
                locks?: {
                  request?: (n: string, o: { mode: 'exclusive' }, f: () => Promise<T>) => Promise<T>;
                };
              }
            ).locks
          : undefined;
      if (!locks?.request) return fn();
      return locks.request(name, { mode: 'exclusive' }, fn);
    },
  };
}

export class SyncEngine {
  status: SyncStatus = {
    phase: 'idle',
    downloaded: 0,
    uploaded: 0,
    error: null,
    conflicts: [],
    online: true,
  };
  private listeners = new Set<() => void>();
  /** Every pull/save runs strictly one after another (two overlapping saves would push the same rows twice). */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly store: TallyStore,
    private readonly remote: TallyRemote | null,
  ) {}

  get enabled(): boolean {
    return this.remote !== null;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getStatus = (): SyncStatus => this.status;

  private set(patch: Partial<SyncStatus>): void {
    this.status = { ...this.status, ...patch };
    for (const l of this.listeners) l();
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const job = this.queue.catch(() => undefined).then(fn);
    this.queue = job.catch(() => undefined);
    return job;
  }

  /** Download everything newer than what this device has. Safe to call repeatedly. */
  async pull(): Promise<number> {
    if (!this.remote) return 0;
    return this.serial(() => this.doPull());
  }

  private async doPull(): Promise<number> {
    const remote = this.remote!;
    this.set({ phase: 'pulling', downloaded: 0, error: null });
    let total = 0;
    try {
      let since = this.store.lastSeq;
      for (;;) {
        // TallyVault: rows of a vault company come encrypted; opened here when its key is known.
        const rows = await this.store.vault.openRemote(await remote.pull(since, PAGE));
        if (rows.length === 0 || rows[rows.length - 1]!.seq <= since) break;
        this.store.applyRemote(rows);
        since = rows[rows.length - 1]!.seq;
        total += rows.length;
        // Rows must be on disk before the high-water mark moves past them, or a crash
        // in between would lose them for good (they would never be downloaded again).
        await this.store.flushed();
        await this.store.setLastSeq(since);
        this.set({ downloaded: total });
        // Keep going until an empty page: the API may cap a page below PAGE (PostgREST max_rows),
        // and stopping on a short page would then silently skip rows.
      }
      await this.store.flushed();
      this.set({ phase: 'idle', online: true });
      return total;
    } catch (error) {
      this.set({ phase: 'error', error: messageOf(error), online: isOnline() });
      throw error;
    }
  }

  /**
   * Cross-tab Save lock: two tabs of the same user never push the same rows at once (the
   * second waits for the first, then finds its rows already saved). Replaceable in tests.
   */
  saveLock: SaveLock = defaultSaveLock();

  /** Save button: upload every local change, then download others' changes. */
  async save(): Promise<{ saved: number; conflicts: RemoteRow[] }> {
    if (!this.remote) return { saved: 0, conflicts: [] };
    return this.serial(() =>
      this.saveLock.run(`tally-save:${this.store.userKey}`, async () => {
        // Rows another tab saved while this one waited arrive through the store first.
        await this.store.flushed();
        return this.doSave();
      }),
    );
  }

  private async doSave(): Promise<{ saved: number; conflicts: RemoteRow[] }> {
    const remote = this.remote!;
    this.set({ phase: 'pushing', uploaded: 0, error: null });
    const conflicts: RemoteRow[] = [];
    const rejected: LocalRow[] = [];
    let saved = 0;
    try {
      const all = this.store.dirtyRows();
      // Created and deleted again before ever reaching the cloud: nothing to upload. A row
      // whose earlier push may have reached the server (`sent`, answer lost) is not local-only.
      const isLocalOnly = (r: LocalRow) => r.deleted && r.seq === 0 && !r.sent;
      const localOnly = all.filter(isLocalOnly);
      if (localOnly.length) {
        this.store.markPushed(
          localOnly.map((r) => ({ id: r.id, seq: 0 })),
          new Map(localOnly.map((r) => [r.id, r.rev])),
        );
      }
      // Companies first so a brand-new company exists before its masters (not required by
      // the schema, but keeps a half-finished save sensible).
      // A record too large for the cloud stays unsaved on its own; it never blocks the others.
      const tooLarge = (r: LocalRow) => !r.deleted && JSON.stringify(r.data ?? {}).length > MAX_ROW_BYTES;
      const dirty = all
        .filter((r) => !isLocalOnly(r))
        .filter((r) => {
          if (!tooLarge(r)) return true;
          rejected.push(r);
          return false;
        })
        .sort((a, b) => (a.kind === 'company' ? -1 : 0) - (b.kind === 'company' ? -1 : 0));
      for (const chunk of pushChunks(dirty)) {
        const revs = new Map(chunk.map((r) => [r.id, r.rev]));
        // Durable before the request: if its answer is lost, a later delete still gets uploaded.
        const fresh = chunk.filter((r) => r.seq === 0 && !r.sent).map((r) => r.id);
        if (fresh.length) {
          this.store.markSent(fresh);
          await this.store.flushed();
        }
        let result = await remote.push(
          // TallyVault: a vault company's data leaves this computer only as {v, iv, ct}.
          await this.store.vault.sealPush(
            chunk.map((r) => ({
              id: r.id,
              company_id: r.companyId,
              kind: r.kind,
              // A tombstone carries no data: a deleted record's details must not stay in the cloud.
              data: r.deleted ? {} : r.data,
              deleted: r.deleted,
              base_seq: r.seq,
            })),
          ),
        );
        result = { ...result, conflicts: await this.store.vault.openRemote(result.conflicts) };
        const sent = new Map(chunk.map((r) => [r.id, r]));
        // A tombstone of a row whose first upload committed but whose answer was lost: the
        // server holds the (undeleted) row we sent then. Delete it on top of that version.
        const retry = result.conflicts.filter((c) => {
          const mine = sent.get(c.id);
          return Boolean(
            mine &&
            mine.deleted &&
            mine.seq === 0 &&
            mine.sent &&
            !c.deleted &&
            sameRecord(mine, c) &&
            sameJson(mine.data, c.data),
          );
        });
        if (retry.length) {
          const again = await remote.push(
            retry.map((c) => {
              const r = sent.get(c.id)!;
              return {
                id: r.id,
                company_id: r.companyId,
                kind: r.kind,
                data: {},
                deleted: true,
                base_seq: c.seq,
              };
            }),
          );
          result = {
            applied: [...result.applied, ...again.applied],
            conflicts: [
              ...result.conflicts.filter((c) => !retry.includes(c)),
              ...(await this.store.vault.openRemote(again.conflicts)),
            ],
            rejected: [...(result.rejected ?? []), ...(again.rejected ?? [])],
          };
        }
        for (const x of result.rejected ?? []) {
          const r = sent.get(x.id);
          if (r) rejected.push(r);
        }
        // A "conflict" holding exactly what we sent is our own earlier upload whose answer never
        // arrived (the connection dropped after the server committed): it is saved, not a conflict.
        const echoes = result.conflicts.filter((c) => {
          const mine = sent.get(c.id);
          // Tombstones are stored without data, so two deletes always match.
          return Boolean(
            mine &&
            mine.deleted === c.deleted &&
            sameRecord(mine, c) &&
            (c.deleted || sameJson(mine.data, c.data)),
          );
        });
        const real = echoes.length ? result.conflicts.filter((c) => !echoes.includes(c)) : result.conflicts;
        const done = echoes.length
          ? [...result.applied, ...echoes.map((c) => ({ id: c.id, seq: c.seq }))]
          : result.applied;
        this.store.markPushed(done, revs);
        // Our rows got the next contiguous seqs right after what we had: nobody else wrote
        // in between, so the high-water mark can move without downloading our own rows back.
        const seqs = result.applied.map((a) => a.seq).sort((x, y) => x - y);
        if (
          seqs.length &&
          seqs[0] === this.store.lastSeq + 1 &&
          seqs[seqs.length - 1]! - seqs[0]! + 1 === seqs.length
        ) {
          await this.store.flushed();
          await this.store.setLastSeq(seqs[seqs.length - 1]!);
        }
        conflicts.push(...real);
        saved += done.length;
        this.set({ uploaded: saved });
      }
      await this.store.flushed();
      this.set({ conflicts });
    } catch (error) {
      this.set({ phase: 'error', error: messageOf(error), online: isOnline() });
      throw error;
    }
    await this.doPull();
    if (rejected.length) {
      const names = rejected.slice(0, 3).map(describeRow).join(', ');
      const more = rejected.length > 3 ? ` and ${rejected.length - 3} more` : '';
      const message = `${rejected.length} record(s) are too large for the cloud (${names}${more}); everything else was saved`;
      this.set({ phase: 'error', error: message, uploaded: saved });
      throw new Error(message);
    }
    return { saved, conflicts };
  }

  /** Resolve one conflict reported by save(). */
  resolve(conflict: RemoteRow, keep: 'mine' | 'theirs'): void {
    if (keep === 'theirs') this.store.acceptRemote(conflict);
    else this.store.keepLocal(conflict.id, conflict.seq);
    this.set({ conflicts: this.status.conflicts.filter((c) => c.id !== conflict.id) });
  }
}

function describeRow(r: LocalRow): string {
  const d = (r.data ?? {}) as { name?: unknown; number?: unknown };
  const label = typeof d.name === 'string' ? d.name : typeof d.number === 'string' ? d.number : r.id;
  return `${r.kind} ${label}`;
}

function isOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error)
    return String((error as { message: unknown }).message);
  return String(error);
}
