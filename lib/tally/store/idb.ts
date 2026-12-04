/**
 * Minimal promise wrapper around IndexedDB (no dependency).
 *
 * Database `tally-books:<userKey>` (one per signed-in user, so two admins sharing
 * a browser never see each other's cache):
 *   records  keyPath id   indexes: companyId, dirty
 *   meta     keyPath key  (lastSeq, lastSyncAt, …)
 *
 * Speed with big books: reading 20k+ rows one value each costs seconds (IndexedDB
 * pays per value), so the bulk of the rows lives in a few "chunk" values of
 * CHUNK_ROWS rows each, stored in the same `records` store under ids starting
 * with CHUNK_PREFIX (they sort after every real id and carry no companyId/dirty,
 * so the indexes skip them). Small writes still go row by row (a journal on top
 * of the chunks); a row stored on its own always wins over its copy in a chunk.
 * Bulk writes (≥ BULK_ROWS) and a long journal are folded into fresh chunks in
 * one read-write transaction (so another tab's writes are never lost).
 * getAll()/getMany() return plain LocalRows exactly as before.
 */
import type { LocalRow } from '../types';

const DB_VERSION = 1;

/** Ids of chunk values: '\uffff' sorts after every UUID / generated id. */
export const CHUNK_PREFIX = '\uffffchunk:';
const CHUNK_ROWS = 500;
/** Writes of at least this many rows are folded straight into chunks. */
const BULK_ROWS = 2000;
/** Fold the journal into chunks (when the books are opened) once it holds this many rows. */
const COMPACT_AT = 3000;

/** A chunk holds its rows as one JSON string: far cheaper to store and read back than many structured values. */
interface ChunkValue {
  id: string;
  json: string;
}

const isChunk = (v: unknown): v is ChunkValue =>
  typeof (v as ChunkValue).id === 'string' &&
  (v as ChunkValue).id.startsWith(CHUNK_PREFIX) &&
  typeof (v as ChunkValue).json === 'string';

const chunkRows = (c: ChunkValue): LocalRow[] => JSON.parse(c.json) as LocalRow[];

/** Chunks first, then rows stored on their own (newer) on top. */
function mergeStored(values: unknown[]): { rows: Map<string, LocalRow>; journal: number; chunks: number } {
  const rows = new Map<string, LocalRow>();
  let journal = 0;
  let chunks = 0;
  for (const v of values) {
    if (!isChunk(v)) continue;
    chunks++;
    for (const r of chunkRows(v)) rows.set(r.id, r);
  }
  for (const v of values) {
    if (isChunk(v)) continue;
    journal++;
    rows.set((v as LocalRow).id, v as LocalRow);
  }
  return { rows, journal, chunks };
}

export type MetaRow = { key: string; value: unknown };

export interface LocalDb {
  getAll(): Promise<LocalRow[]>;
  getMany(ids: string[]): Promise<LocalRow[]>;
  putMany(rows: LocalRow[]): Promise<void>;
  deleteMany(ids: string[]): Promise<void>;
  getMeta<T>(key: string): Promise<T | undefined>;
  setMeta(key: string, value: unknown): Promise<void>;
  clear(): Promise<void>;
  close(): void;
  /**
   * Optional: fold every stored row into fresh blocks, dropping superseded copies (TallyVault
   * calls it after re-encrypting a company, so no earlier plain copy stays inside a block).
   */
  compact?(): Promise<void>;
}

function promisify<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export function dbName(userKey: string): string {
  return `tally-books:${userKey}`;
}

export async function openLocalDb(userKey: string): Promise<LocalDb> {
  if (typeof indexedDB === 'undefined') return memoryDb();
  const request = indexedDB.open(dbName(userKey), DB_VERSION);
  request.onupgradeneeded = () => {
    const db = request.result;
    if (!db.objectStoreNames.contains('records')) {
      const store = db.createObjectStore('records', { keyPath: 'id' });
      store.createIndex('companyId', 'companyId', { unique: false });
      store.createIndex('dirty', 'dirty', { unique: false });
    }
    if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
  };
  let db: IDBDatabase;
  try {
    db = await promisify(request);
  } catch {
    // Private mode / blocked storage: keep working in memory for this session.
    return memoryDb();
  }
  // Another page deletes this copy (sign-out, lib/tally/signout.ts) or upgrades it: let go
  // instead of holding it up. Writes after that fail and are logged; the books stay in memory.
  db.onversionchange = () => db.close();

  const chunkRange = () => IDBKeyRange.lowerBound(CHUNK_PREFIX);

  /** Replace everything in the store with chunks of `rows` (inside the caller's read-write transaction). */
  const writeChunks = (store: IDBObjectStore, rows: Map<string, LocalRow>) => {
    store.clear();
    const list = [...rows.values()];
    for (let i = 0, n = 0; i < list.length; i += CHUNK_ROWS, n++) {
      const chunk: ChunkValue = {
        id: CHUNK_PREFIX + String(n).padStart(6, '0'),
        json: JSON.stringify(list.slice(i, i + CHUNK_ROWS)),
      };
      store.put(chunk);
    }
  };

  /** Fold every stored row (+ `extra`, newest; − `drop`) into fresh chunks, in one read-write transaction. */
  const compact = async (extra: readonly LocalRow[] = [], drop?: ReadonlySet<string>): Promise<void> => {
    const tx = db.transaction('records', 'readwrite');
    const store = tx.objectStore('records');
    const req = store.getAll();
    req.onsuccess = () => {
      const { rows } = mergeStored(req.result as unknown[]);
      for (const r of extra) rows.set(r.id, r);
      if (drop) for (const id of drop) rows.delete(id);
      writeChunks(store, rows);
    };
    await txDone(tx);
  };

  const readAll = async () => {
    const tx = db.transaction('records', 'readonly');
    return mergeStored((await promisify(tx.objectStore('records').getAll())) as unknown[]);
  };

  return {
    async getAll() {
      // Read-write: when the journal has grown long (or the books were stored row by row by an
      // older build), it is folded into chunks in this same transaction, so the next start is quick.
      const tx = db.transaction('records', 'readwrite');
      const store = tx.objectStore('records');
      const done = txDone(tx).catch(() => undefined); // a failed fold only means it is tried again next time
      const merged = await new Promise<ReturnType<typeof mergeStored>>((resolve, reject) => {
        const req = store.getAll();
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const m = mergeStored(req.result as unknown[]);
          if (m.journal >= COMPACT_AT) {
            try {
              writeChunks(store, m.rows);
            } catch {
              // quota / aborted: keep the rows as they are
            }
          }
          resolve(m);
        };
      });
      void done;
      return [...merged.rows.values()];
    },
    async getMany(ids) {
      if (ids.length >= BULK_ROWS) {
        const { rows } = await readAll();
        return ids.map((id) => rows.get(id)).filter((r): r is LocalRow => Boolean(r));
      }
      const tx = db.transaction('records', 'readonly');
      const store = tx.objectStore('records');
      const found = await Promise.all(
        ids.map((id) => promisify(store.get(id) as IDBRequest<LocalRow | undefined>)),
      );
      const missing = new Set(ids.filter((_, i) => !found[i]));
      const out = found.filter((r): r is LocalRow => Boolean(r));
      if (missing.size === 0) return out;
      // Not stored on their own: look in the chunks.
      const chunks = (await promisify(
        db.transaction('records', 'readonly').objectStore('records').getAll(chunkRange()),
      )) as unknown[];
      for (const c of chunks) {
        if (!isChunk(c)) continue;
        for (const r of chunkRows(c)) if (missing.has(r.id)) out.push(r);
      }
      return out;
    },
    async putMany(rows) {
      if (rows.length === 0) return;
      if (rows.length >= BULK_ROWS) return compact(rows);
      const tx = db.transaction('records', 'readwrite');
      const store = tx.objectStore('records');
      for (const row of rows) store.put(row);
      await txDone(tx);
    },
    async deleteMany(ids) {
      if (ids.length === 0) return;
      const hasChunks =
        (await promisify(db.transaction('records', 'readonly').objectStore('records').count(chunkRange()))) >
        0;
      if (hasChunks) return compact([], new Set(ids));
      const tx = db.transaction('records', 'readwrite');
      const store = tx.objectStore('records');
      for (const id of ids) store.delete(id);
      await txDone(tx);
    },
    async getMeta<T>(key: string) {
      const tx = db.transaction('meta', 'readonly');
      const row = await promisify(tx.objectStore('meta').get(key) as IDBRequest<MetaRow | undefined>);
      return row?.value as T | undefined;
    },
    async setMeta(key, value) {
      const tx = db.transaction('meta', 'readwrite');
      tx.objectStore('meta').put({ key, value });
      await txDone(tx);
    },
    async clear() {
      const tx = db.transaction(['records', 'meta'], 'readwrite');
      tx.objectStore('records').clear();
      tx.objectStore('meta').clear();
      await txDone(tx);
    },
    close() {
      db.close();
    },
    compact() {
      return compact();
    },
  };
}

/** In-memory fallback with the same interface (tests, private browsing). */
export function memoryDb(): LocalDb {
  const records = new Map<string, LocalRow>();
  const meta = new Map<string, unknown>();
  const clone = <T>(v: T): T => structuredClone(v);
  return {
    async getAll() {
      return [...records.values()].map(clone);
    },
    async getMany(ids) {
      return ids
        .map((id) => records.get(id))
        .filter((r): r is LocalRow => Boolean(r))
        .map(clone);
    },
    async putMany(rows) {
      for (const row of rows) records.set(row.id, clone(row));
    },
    async deleteMany(ids) {
      for (const id of ids) records.delete(id);
    },
    async getMeta<T>(key: string) {
      return meta.get(key) as T | undefined;
    },
    async setMeta(key, value) {
      meta.set(key, value);
    },
    async clear() {
      records.clear();
      meta.clear();
    },
    close() {},
  };
}
