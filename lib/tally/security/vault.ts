/**
 * TallyVault — encryption of one company's books at rest (IndexedDB) and in the cloud.
 *
 * The seam sits at the persistence boundary only; in memory the books are plain, so every
 * screen, report, the Tally XML export and the edit log work exactly as for any company.
 *
 *   IndexedDB   wrapDb(inner)    rows of a vault company are encrypted on their way in (row by
 *                                row, so the 500-row blocks of idb.ts hold only ciphertext) and
 *                                decrypted on the way out when the company is unlocked here.
 *                                Rows of a company still locked on this device are "parked":
 *                                kept as they are, never handed to the store.
 *   Cloud       sealPush(rows)   `data` of a vault company's rows becomes {v, iv, ct} before
 *                                tally_push (id, kind and company stay plain so sync works).
 *               openRemote(rows) rows pulled (and conflicts answered) are decrypted when the key
 *                                is known; the rest stay encrypted and the store parks them.
 *
 * Envelope: { v: 1, iv, ct } — AES-GCM-256, a fresh IV per write, the record's company|kind|id as
 * additional data. Key: PBKDF2-SHA256 (600,000 rounds) of the TallyVault password with a
 * per-company salt. The password is never stored: a forgotten password cannot be recovered.
 */
import type { LocalRow, RemoteRow } from '../types';
import type { LocalDb } from '../store/idb';
import type { PushRow } from '../store/sync';
import {
  decryptJson,
  deriveVaultKey,
  encryptJson,
  isEnvelope,
  mapLimit,
  recordAad,
  type Envelope,
} from './crypto';

/** WebCrypto calls in flight at once while sealing / opening many rows. */
const CONCURRENCY = 64;
const PROBE = 'tallyvault-probe';

const hasContent = (data: unknown): boolean =>
  Boolean(data) && typeof data === 'object' && Object.keys(data as object).length > 0;

const companyOfRemote = (r: { id: string; kind: string; company_id: string }) =>
  r.kind === 'company' ? r.id : r.company_id;

/** LocalDb plus an optional "fold everything into fresh blocks" (idb.ts) used after re-encrypting. */
type CompactableDb = LocalDb & { compact?: () => Promise<void> };

export class TallyVault {
  private keys = new Map<string, CryptoKey>();
  /** A small ciphertext per open vault, to check a password again (remove / change). */
  private probes = new Map<string, Envelope>();
  /** Encrypted rows of companies locked on this device: company id → row id → row as stored. */
  private parked = new Map<string, Map<string, LocalRow>>();
  private inner: CompactableDb | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<() => void>();
  version = 0;
  /** Rows of an unlocked company that could not be decrypted (damaged, or another key). */
  undecryptable = 0;

  /* ------------------------------------------------------------- status */

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getVersion = (): number => this.version;

  private emit(): void {
    this.version++;
    for (const l of this.listeners) l();
  }

  /** The company's books are encrypted with TallyVault and open (unlocked) on this device. */
  isVaulted(companyId: string | null | undefined): boolean {
    return Boolean(companyId && this.keys.has(companyId));
  }

  /** The company is encrypted and still locked here (its company record is parked). */
  isLocked(companyId: string | null | undefined): boolean {
    return Boolean(companyId && !this.keys.has(companyId) && this.parked.get(companyId)?.has(companyId));
  }

  /** Companies shown as encrypted in Select Company until their TallyVault password is given. */
  lockedCompanies(): string[] {
    const out: string[] = [];
    for (const [companyId, rows] of this.parked)
      if (!this.keys.has(companyId) && rows.has(companyId)) out.push(companyId);
    return out.sort();
  }

  /** Encrypted rows parked for a locked company (backup of a locked company stays encrypted). */
  parkedRows(companyId: string): LocalRow[] {
    return [...(this.parked.get(companyId)?.values() ?? [])];
  }

  /* ------------------------------------------------------- key management */

  /**
   * Open a locked company with its TallyVault password. Returns the decrypted rows for the store
   * (store.adoptRows), or null when the password is wrong.
   */
  async unlock(companyId: string, password: string): Promise<LocalRow[] | null> {
    const rows = this.parked.get(companyId);
    const head = rows?.get(companyId);
    if (!rows || !head || !isEnvelope(head.data)) return null;
    const key = await deriveVaultKey(password, companyId);
    try {
      await decryptJson(key, head.data, recordAad(companyId, head.kind, head.id));
    } catch {
      return null;
    }
    this.keys.set(companyId, key);
    this.probes.set(companyId, await encryptJson(key, PROBE, `probe|${companyId}`));
    const list = [...rows.values()];
    const opened = await mapLimit(list, CONCURRENCY, (r) => this.decryptRow(key, r));
    this.parked.delete(companyId);
    this.emit();
    return opened.filter((r): r is LocalRow => r !== null);
  }

  /** Turn TallyVault on for a company open in memory, or change its password (the caller reseals). */
  async setPassword(companyId: string, password: string): Promise<void> {
    const key = await deriveVaultKey(password, companyId);
    this.keys.set(companyId, key);
    this.probes.set(companyId, await encryptJson(key, PROBE, `probe|${companyId}`));
    this.emit();
  }

  /** Is this the company's current TallyVault password? */
  async checkPassword(companyId: string, password: string): Promise<boolean> {
    const probe = this.probes.get(companyId);
    if (!probe) return false;
    try {
      const key = await deriveVaultKey(password, companyId);
      return (await decryptJson(key, probe, `probe|${companyId}`)) === PROBE;
    } catch {
      return false;
    }
  }

  /** Turn TallyVault off (the caller reseals, which writes the rows in plain form again). */
  remove(companyId: string): void {
    this.keys.delete(companyId);
    this.probes.delete(companyId);
    this.emit();
  }

  /** A locked company was deleted on this device: forget its parked rows. */
  forgetLocked(companyId: string): string[] {
    const ids = [...(this.parked.get(companyId)?.keys() ?? [])];
    this.parked.delete(companyId);
    this.emit();
    return ids;
  }

  /* -------------------------------------------------- IndexedDB boundary */

  /** The LocalDb the store uses: seals on write, opens (or parks) on read. */
  wrapDb(inner: LocalDb): LocalDb {
    const db = inner as CompactableDb;
    this.inner = db;
    this.parked.clear();
    // Writes run one after another: sealing a big batch must never let a later, smaller write
    // of the same row reach IndexedDB first.
    const serial = <T>(fn: () => Promise<T>): Promise<T> => {
      const job = this.queue.catch(() => undefined).then(fn);
      this.queue = job.catch(() => undefined);
      return job;
    };
    const wrapped: CompactableDb = {
      getAll: async () => this.openRows(await db.getAll()),
      getMany: async (ids) => this.openRows(await db.getMany(ids)),
      putMany: (rows) => serial(async () => db.putMany(await this.sealRows(rows))),
      deleteMany: (ids) => serial(() => db.deleteMany(ids)),
      getMeta: <T>(key: string) => db.getMeta<T>(key),
      setMeta: (key, value) => db.setMeta(key, value),
      clear: () =>
        serial(async () => {
          await db.clear();
          this.parked.clear();
          this.emit();
        }),
      close: () => db.close(),
    };
    return wrapped;
  }

  /**
   * After TallyVault was turned on, off or re-keyed and the store flushed: rewrite the stored
   * blocks so no copy of a row in its earlier form stays behind in IndexedDB.
   */
  async compactStorage(): Promise<void> {
    const db = this.inner;
    if (!db?.compact) return;
    const job = this.queue.catch(() => undefined).then(() => db.compact!());
    this.queue = job.catch(() => undefined);
    await job;
  }

  /** Rows on their way to IndexedDB: a vault company's data becomes an envelope. */
  async sealRows(rows: readonly LocalRow[]): Promise<LocalRow[]> {
    if (this.keys.size === 0) return rows as LocalRow[];
    return mapLimit(rows, CONCURRENCY, async (r) => {
      const key = this.keys.get(r.companyId);
      if (!key || isEnvelope(r.data) || !hasContent(r.data)) return r;
      const data = await encryptJson(key, r.data, recordAad(r.companyId, r.kind, r.id));
      return { ...r, data: data as unknown as LocalRow['data'] };
    });
  }

  /** Rows read from IndexedDB: decrypted when unlocked here, parked (left out) while locked. */
  async openRows(rows: readonly LocalRow[]): Promise<LocalRow[]> {
    const out: LocalRow[] = [];
    const todo: LocalRow[] = [];
    let changed = false;
    for (const r of rows) {
      if (!isEnvelope(r.data)) {
        changed = this.unpark(r.companyId, r.id) || changed;
        out.push(r);
      } else if (this.keys.has(r.companyId)) todo.push(r);
      else changed = this.park(r) || changed;
    }
    if (todo.length) {
      const opened = await mapLimit(todo, CONCURRENCY, (r) => this.decryptRow(this.keys.get(r.companyId), r));
      opened.forEach((r, i) => {
        if (r) out.push(r);
        else changed = this.park(todo[i]!) || changed;
      });
    }
    if (changed) this.emit();
    return out;
  }

  /** A row of a locked company (from IndexedDB, a pull or a restore) is kept encrypted. */
  park(row: LocalRow): boolean {
    let rows = this.parked.get(row.companyId);
    if (!rows) {
      rows = new Map();
      this.parked.set(row.companyId, rows);
    }
    rows.set(row.id, row);
    return true;
  }

  /** The store keeps a parked row from a pull: tell listeners (Select Company) once per batch. */
  parkFromRemote(row: LocalRow): void {
    const wasLocked = this.isLocked(row.companyId);
    this.park(row);
    if (!wasLocked && this.isLocked(row.companyId)) this.emit();
  }

  private unpark(companyId: string, id: string): boolean {
    const rows = this.parked.get(companyId);
    if (!rows?.delete(id)) return false;
    if (rows.size === 0) this.parked.delete(companyId);
    return true;
  }

  private async decryptRow(key: CryptoKey | undefined, r: LocalRow): Promise<LocalRow | null> {
    if (!key || !isEnvelope(r.data)) return isEnvelope(r.data) ? null : r;
    try {
      const data = await decryptJson<LocalRow['data']>(key, r.data, recordAad(r.companyId, r.kind, r.id));
      return { ...r, data };
    } catch {
      this.undecryptable++;
      return null;
    }
  }

  /* ------------------------------------------------------ cloud boundary */

  /** Rows about to be pushed: the data of a vault company's live rows becomes an envelope. */
  async sealPush(rows: PushRow[]): Promise<PushRow[]> {
    if (this.keys.size === 0) return rows;
    return mapLimit(rows, CONCURRENCY, async (r) => {
      const key = this.keys.get(r.company_id);
      if (!key || r.deleted || isEnvelope(r.data) || !hasContent(r.data)) return r;
      return { ...r, data: await encryptJson(key, r.data, recordAad(r.company_id, r.kind, r.id)) };
    });
  }

  /**
   * Rows from the cloud (pull pages, push conflicts): decrypted when the key is known here; the
   * others keep their envelope and the store parks them. A deleted row of a locked company also
   * leaves the parked set (it must not come back on unlock).
   */
  async openRemote(rows: RemoteRow[]): Promise<RemoteRow[]> {
    let any = false;
    for (const r of rows) {
      if (isEnvelope(r.data) || this.parked.size) {
        any = true;
        break;
      }
    }
    if (!any) return rows;
    let changed = false;
    const out = await mapLimit(rows, CONCURRENCY, async (r) => {
      const companyId = companyOfRemote(r);
      if (!isEnvelope(r.data)) {
        if (r.deleted) changed = this.unpark(companyId, r.id) || changed;
        return r;
      }
      const key = this.keys.get(companyId);
      if (!key) return r;
      try {
        const data = await decryptJson<Record<string, unknown>>(
          key,
          r.data,
          recordAad(companyId, r.kind, r.id),
        );
        return { ...r, data };
      } catch {
        this.undecryptable++;
        return r;
      }
    });
    if (changed) this.emit();
    return out;
  }
}
