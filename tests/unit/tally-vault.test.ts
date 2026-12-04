/**
 * TallyVault (lib/tally/security/vault.ts) and the password / encryption helpers
 * (lib/tally/security/crypto.ts):
 *  · PBKDF2-SHA256 password hashes (≥ 210,000 rounds, random salt), verify, wrong password
 *  · AES-GCM-256 envelope round trip; the record's company|kind|id is authenticated
 *  · the IndexedDB seam: what reaches storage (rows and the 500-row blocks) is ciphertext,
 *    a reload shows the company as locked, the right password brings the same books back
 *  · the cloud seam against PGlite: tally_records.data holds only {v, iv, ct}; another device
 *    sees the company locked until it gives the password; edits round-trip encrypted
 */
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { getBooks } from '@/lib/tally/engine/books';
import { trialBalance } from '@/lib/tally/engine/statements';
import { fyEnd } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import { createLargeDataset, createSampleCompany } from '@/lib/tally/sample';
import {
  decryptJson,
  deriveVaultKey,
  encryptJson,
  hashPassword,
  isEnvelope,
  PASSWORD_ITERATIONS,
  recordAad,
  verifyPassword,
} from '@/lib/tally/security/crypto';
import { memoryDb, type LocalDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import { SyncEngine, type PushResult, type PushRow, type TallyRemote } from '@/lib/tally/store/sync';
import type { Ledger, LocalRow, RemoteRow, TallyRecord } from '@/lib/tally/types';
import { asRole, createLocalDb, createTestUser } from '@/scripts/lib/local-db';
import { openVaultBackup, vaultRestored } from '@/components/tally/screens/security/backup';
import { sealBackup } from '@/components/tally/screens/security/vault-backup';
import {
  buildBackup,
  parseBackup,
  restoreAsNew,
  serializeBackup,
} from '@/components/tally/screens/utilities/io';

const FY = '2026-04-01';

/* ------------------------------------------------------------- passwords */

describe('Security Control passwords (PBKDF2-SHA256)', () => {
  it('hashes with at least 210,000 rounds and a random 16-byte salt; never keeps the password', async () => {
    expect(PASSWORD_ITERATIONS).toBeGreaterThanOrEqual(210_000);
    const a = await hashPassword('s3cret-pass');
    const b = await hashPassword('s3cret-pass');
    expect(a.iterations).toBe(PASSWORD_ITERATIONS);
    expect(Buffer.from(a.salt, 'base64')).toHaveLength(16);
    expect(Buffer.from(a.hash, 'base64')).toHaveLength(32);
    // Same password, different salt → different hash.
    expect(a.salt).not.toBe(b.salt);
    expect(a.hash).not.toBe(b.hash);
    expect(JSON.stringify(a)).not.toContain('s3cret');
  });

  it('verifies the right password and refuses a wrong one', async () => {
    const h = await hashPassword('Garments@2026', { iterations: 1000 });
    const stored = { passwordHash: h.hash, salt: h.salt, iterations: h.iterations };
    expect(await verifyPassword('Garments@2026', stored)).toBe(true);
    expect(await verifyPassword('garments@2026', stored)).toBe(false);
    expect(await verifyPassword('', stored)).toBe(false);
    expect(await verifyPassword('x', { passwordHash: '', salt: '' })).toBe(false);
  });

  it('matches a PBKDF2-HMAC-SHA256 reference value (RFC 7914 §11 test vector, 1 round)', async () => {
    // PBKDF2-HMAC-SHA256(P="passwd", S="salt", c=1, dkLen=64) = 55 ac 04 6e 56 e3 08 9f …
    const h = await hashPassword('passwd', {
      salt: new TextEncoder().encode('salt') as Uint8Array<ArrayBuffer>,
      iterations: 1,
    });
    expect(Buffer.from(h.hash, 'base64').toString('hex')).toBe(
      '55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc',
    );
  });
});

/* ------------------------------------------------------------- envelope */

describe('TallyVault envelope (AES-GCM-256)', () => {
  it('round-trips a record and binds it to its company|kind|id', async () => {
    const companyId = newId();
    const key = await deriveVaultKey('vault-pass', companyId, 1000);
    const data = { name: 'Cash', amount: 1234.5, nested: { a: [1, 2, 3] } };
    const env = await encryptJson(key, data, recordAad(companyId, 'ledger', 'L1'));
    expect(isEnvelope(env)).toBe(true);
    expect(Object.keys(env).sort()).toEqual(['ct', 'iv', 'v']);
    expect(JSON.stringify(env)).not.toContain('Cash');
    expect(await decryptJson(key, env, recordAad(companyId, 'ledger', 'L1'))).toEqual(data);
    // Moved to another record → refused.
    await expect(decryptJson(key, env, recordAad(companyId, 'ledger', 'L2'))).rejects.toThrow();
    // Wrong password → refused.
    const wrong = await deriveVaultKey('vault-pas', companyId, 1000);
    await expect(decryptJson(wrong, env, recordAad(companyId, 'ledger', 'L1'))).rejects.toThrow();
    // Same password, other company → another key.
    const other = await deriveVaultKey('vault-pass', newId(), 1000);
    await expect(decryptJson(other, env, recordAad(companyId, 'ledger', 'L1'))).rejects.toThrow();
    // A fresh IV every time.
    const again = await encryptJson(key, data, recordAad(companyId, 'ledger', 'L1'));
    expect(again.iv).not.toBe(env.iv);
  });
});

/* ------------------------------------------------------- IndexedDB seam */

/** A LocalDb that records what reaches "disk" (stand-in for IndexedDB). */
function recordingDb(): LocalDb & { written: LocalRow[][]; compactions: number } {
  const inner = memoryDb();
  const db = {
    ...inner,
    written: [] as LocalRow[][],
    compactions: 0,
    async putMany(rows: LocalRow[]) {
      db.written.push(rows.map((r) => structuredClone(r)));
      await inner.putMany(rows);
    },
    async compact() {
      db.compactions++;
    },
  };
  return db;
}

async function openStore(db: LocalDb): Promise<TallyStore> {
  const store = new TallyStore();
  await store.open(`vault-${newId()}`, { db });
  return store;
}

const tb = (store: TallyStore, companyId: string) => {
  const t = trialBalance(getBooks(store, companyId), FY, fyEnd(FY));
  return { dr: t.totalDebit, cr: t.totalCredit, lines: t.lines.length };
};

describe('TallyVault at the IndexedDB boundary', () => {
  it('stores only ciphertext for the vault company, locks it on reload and unlocks with the password', async () => {
    const disk = recordingDb();
    const a = await openStore(disk);
    const vaultCo = createSampleCompany({ fyStart: FY, name: 'Vault Garments' });
    const plainCo = createSampleCompany({ fyStart: FY, name: 'Open Traders' });
    a.putMany([...vaultCo, ...plainCo]);
    await a.flushed();
    const id = vaultCo[0]!.id;
    const before = tb(a, id);

    await a.vault.setPassword(id, 'correct horse');
    const n = a.resealCompany(id, false);
    expect(n).toBe(vaultCo.length);
    await a.flushed();
    await a.vault.compactStorage();
    expect(disk.compactions).toBe(1);

    // On "disk": every row of the vault company is an envelope; the other company is plain.
    const stored = await disk.getAll();
    const mine = stored.filter((r) => r.companyId === id);
    expect(mine.length).toBe(vaultCo.length);
    expect(mine.every((r) => isEnvelope(r.data))).toBe(true);
    expect(JSON.stringify(mine)).not.toMatch(/Vault Garments|Sundry Debtors|Cash/);
    expect(stored.filter((r) => r.companyId !== id).every((r) => !isEnvelope(r.data))).toBe(true);
    // In memory nothing changed: same books.
    expect(tb(a, id)).toEqual(before);
    // A new voucher is written encrypted too.
    const v = a.list(id, 'voucher')[0]!;
    a.put({ ...v, id: newId(), data: { ...v.data, number: '9001', narration: 'secret narration' } });
    await a.flushed();
    expect(JSON.stringify(disk.written.at(-1))).not.toContain('secret narration');
    a.close();

    // Reload: the company is locked (not in memory, listed as encrypted).
    const b = await openStore(disk);
    expect(b.get(id)).toBeUndefined();
    expect(b.companies().map((c) => c.data.name)).toEqual(['Open Traders']);
    expect(b.vault.lockedCompanies()).toEqual([id]);
    expect(b.vault.isLocked(id)).toBe(true);
    // Wrong password: nothing opens.
    expect(await b.vault.unlock(id, 'wrong horse')).toBeNull();
    expect(b.vault.isLocked(id)).toBe(true);
    // Right password: the same books.
    const rows = await b.vault.unlock(id, 'correct horse');
    expect(rows).not.toBeNull();
    b.adoptRows(rows!);
    expect(b.vault.isLocked(id)).toBe(false);
    expect(b.vault.isVaulted(id)).toBe(true);
    expect(b.get<'company'>(id)?.data.name).toBe('Vault Garments');
    expect(b.list(id, 'voucher').length).toBe(a.list(id, 'voucher').length);
    expect(tb(b, id).dr).toBe(tb(b, id).cr);
    expect(await b.vault.checkPassword(id, 'correct horse')).toBe(true);
    expect(await b.vault.checkPassword(id, 'nope')).toBe(false);

    // Remove the vault: rows go back to plain on disk.
    b.vault.remove(id);
    b.resealCompany(id, false);
    await b.flushed();
    expect((await disk.getAll()).filter((r) => r.companyId === id).some((r) => isEnvelope(r.data))).toBe(
      false,
    );
    b.close();
  });

  it('bulk writes (the 500-row blocks) reach storage sealed, and 5,000 vouchers unlock quickly', async () => {
    const disk = recordingDb();
    const a = await openStore(disk);
    const records = createLargeDataset(5000, { fyStart: FY, name: 'Big Vault' });
    a.putMany(records);
    await a.flushed();
    const id = records[0]!.id;
    await a.vault.setPassword(id, 'bulk-pass');
    const t0 = performance.now();
    a.resealCompany(id, true);
    await a.flushed();
    const sealMs = performance.now() - t0;
    const lastBatch = disk.written.at(-1)!;
    expect(lastBatch.length).toBe(records.length);
    expect(lastBatch.every((r) => isEnvelope(r.data))).toBe(true);
    // Cloud mode re-uploads them: every row is unsaved.
    expect(a.dirtyCount()).toBe(records.length);
    a.close();

    const b = await openStore(disk);
    const t1 = performance.now();
    b.adoptRows((await b.vault.unlock(id, 'bulk-pass'))!);
    const openMs = performance.now() - t1;
    expect(b.list(id, 'voucher').length).toBe(5000);
    // Generous ceilings for a slow CI box; typically a few hundred ms each (+ one PBKDF2).
    expect(sealMs).toBeLessThan(15_000);
    expect(openMs).toBeLessThan(15_000);
    b.close();
  });
});

/* ------------------------------------------------------------- backups */

/** An openDialog that answers the TallyVault password box with `password` (no React tree). */
function answering(password: string) {
  return {
    openDialog: async (render: (close: (r?: unknown) => void) => unknown) => {
      const el = render(() => undefined) as { props: { unlock: (pw: string) => Promise<boolean> } };
      return el.props.unlock(password);
    },
  } as unknown as Parameters<typeof openVaultBackup>[0];
}

describe('TallyVault and backups', () => {
  it('a vault company stays encrypted in the backup; restoring it needs the password and keeps it encrypted', async () => {
    const disk = recordingDb();
    const a = await openStore(disk);
    const records = createSampleCompany({ fyStart: FY, name: 'Backup Vault Co' });
    const id = records[0]!.id;
    a.putMany(records);
    await a.vault.setPassword(id, 'backup-pass');
    const file = await sealBackup(a, buildBackup(a, [id]), { includeLocked: true });
    const text = serializeBackup(file);
    expect(text).not.toContain('Backup Vault Co');
    expect(text).not.toContain('Sundry Debtors');
    expect(file.companies[0]!.name).toMatch(/^Encrypted Company \d{5} \(TallyVault\)$/);
    expect(file.companies[0]!.records.every((r) => isEnvelope(r.data))).toBe(true);

    // Wrong password: the restore stops.
    const wrong = await openVaultBackup(answering('nope'), text);
    expect(wrong.ok).toBe(false);
    // Right password: the file reads as an ordinary backup.
    const opened = await openVaultBackup(answering('backup-pass'), text);
    expect(opened.ok).toBe(true);
    const parsed = parseBackup((opened as { text: string }).text);
    expect(parsed.ok).toBe(true);
    const company = (
      parsed as { value: { companies: { id: string; name: string; records: TallyRecord[] }[] } }
    ).value.companies[0]!;
    expect(company.name).toBe('Backup Vault Co');

    // Restored as a new company into another browser: it gets TallyVault again before it is written.
    const disk2 = recordingDb();
    const b = await openStore(disk2);
    const restored = restoreAsNew(company, []);
    const newId = restored.find((r) => r.kind === 'company')!.id;
    await vaultRestored({ store: b }, company.id, newId);
    expect(b.vault.isVaulted(newId)).toBe(true);
    b.putMany(restored);
    await b.flushed();
    const stored = await disk2.getAll();
    expect(stored.length).toBe(restored.length);
    expect(stored.every((r) => isEnvelope(r.data))).toBe(true);
    a.close();
    b.close();
  });

  it('a locked company is backed up as the ciphertext it is stored as', async () => {
    const disk = recordingDb();
    const a = await openStore(disk);
    const records = createSampleCompany({ fyStart: FY, name: 'Locked Backup Co' });
    const id = records[0]!.id;
    a.putMany(records);
    await a.vault.setPassword(id, 'p4ss-word');
    a.resealCompany(id, false);
    await a.flushed();
    a.close();
    const b = await openStore(disk);
    expect(b.vault.isLocked(id)).toBe(true);
    const file = await sealBackup(
      b,
      buildBackup(
        b,
        b.companies().map((c) => c.id),
      ),
      { includeLocked: true },
    );
    expect(file.companies.map((c) => c.id)).toEqual([id]);
    expect(file.companies[0]!.records[0]!.kind).toBe('company');
    expect(serializeBackup(file)).not.toContain('Locked Backup Co');
    b.close();
  });
});

/* ----------------------------------------------------------- cloud seam */

let db: PGlite;
let adminId: string;
const stores: TallyStore[] = [];

beforeAll(async () => {
  db = await createLocalDb();
  adminId = await createTestUser(db, { email: 'vault-owner@factory.example', role: 'admin' });
});
afterAll(async () => {
  await db.close();
});
afterEach(async () => {
  for (const s of stores.splice(0)) s.close();
  await db.exec('reset role');
  await db.exec('truncate public.tally_records');
});

let queue: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const job = queue.catch(() => undefined).then(fn);
  queue = job.catch(() => undefined);
  return job;
}

function pgRemote(userId: string): TallyRemote {
  return {
    async pull(since, limit) {
      const rows = await exclusive(() =>
        asRole(db, 'authenticated', userId, (q) =>
          q<RemoteRow & { seq: string }>(
            `select id::text, company_id::text, kind, data, deleted, seq::text, updated_at::text
             from public.tally_records t where t.seq > $1 order by t.seq asc limit $2`,
            [since, limit],
          ),
        ),
      );
      return rows.map((r) => ({ ...r, seq: Number(r.seq) }));
    },
    async push(rows: PushRow[]) {
      const [res] = await exclusive(() =>
        asRole(db, 'authenticated', userId, (q) =>
          q<{ r: PushResult }>(`select public.tally_push($1::jsonb) as r`, [JSON.stringify(rows)]),
        ),
      );
      const result = res!.r;
      return {
        applied: result.applied.map((a) => ({ id: a.id, seq: Number(a.seq) })),
        conflicts: result.conflicts.map((c) => ({ ...c, seq: Number(c.seq) })),
        rejected: result.rejected ?? [],
      };
    },
  };
}

async function device() {
  const store = new TallyStore();
  await store.open(`dev-${newId()}`, { db: memoryDb() });
  stores.push(store);
  return { store, sync: new SyncEngine(store, pgRemote(adminId)) };
}

async function serverRows(companyId: string) {
  await db.exec('reset role');
  const { rows } = await db.query<{
    id: string;
    kind: string;
    data: Record<string, unknown>;
    deleted: boolean;
  }>(`select id::text, kind, data, deleted from public.tally_records where company_id = $1`, [companyId]);
  return rows;
}

describe('TallyVault in the cloud copy (SyncEngine ↔ PGlite tally_records)', () => {
  it('the cloud row holds only {v, iv, ct}; another device sees the company locked until it unlocks', async () => {
    const A = await device();
    const records = createSampleCompany({ fyStart: FY, name: 'Cloud Vault Apparels' });
    const id = records[0]!.id;
    A.store.putMany(records);
    await A.sync.save();
    // Plain first (no vault yet).
    expect((await serverRows(id)).some((r) => isEnvelope(r.data))).toBe(false);

    await A.store.vault.setPassword(id, 'cloud-pass');
    A.store.resealCompany(id, true);
    await A.sync.save();
    const server = await serverRows(id);
    expect(server.length).toBe(records.length);
    for (const r of server) {
      expect(Object.keys(r.data).sort(), `${r.kind} ${r.id}`).toEqual(['ct', 'iv', 'v']);
    }
    expect(JSON.stringify(server)).not.toMatch(/Cloud Vault Apparels|Sundry|Cash/);

    // A new device downloads everything, but cannot read it.
    const B = await device();
    await B.sync.pull();
    expect(B.store.get(id)).toBeUndefined();
    expect(B.store.companies()).toEqual([]);
    expect(B.store.vault.lockedCompanies()).toEqual([id]);
    expect(await B.store.vault.unlock(id, 'not it')).toBeNull();
    B.store.adoptRows((await B.store.vault.unlock(id, 'cloud-pass'))!);
    expect(B.store.get<'company'>(id)?.data.name).toBe('Cloud Vault Apparels');
    const tbA = trialBalance(getBooks(A.store, id), FY, fyEnd(FY));
    const tbB = trialBalance(getBooks(B.store, id), FY, fyEnd(FY));
    expect(tbB.totalDebit).toBe(tbA.totalDebit);
    expect(tbB.lines.length).toBe(tbA.lines.length);

    // B alters a ledger: it goes up encrypted, and A reads it after a pull.
    const cash = B.store.list(id, 'ledger').find((l) => l.data.name === 'Cash')!;
    B.store.put({ ...cash, data: { ...cash.data, name: 'Cash in Hand' } as Ledger });
    await B.sync.save();
    const row = (await serverRows(id)).find((r) => r.id === cash.id)!;
    expect(isEnvelope(row.data)).toBe(true);
    expect(JSON.stringify(row.data)).not.toContain('Cash in Hand');
    await A.sync.pull();
    expect(A.store.get<'ledger'>(cash.id)?.data.name).toBe('Cash in Hand');

    // A deletes a voucher while B is offline-locked: the tombstone carries no data either way.
    const v = A.store.list(id, 'voucher')[0]!;
    A.store.remove(v.id);
    await A.sync.save();
    const tomb = (await serverRows(id)).find((r) => r.id === v.id)!;
    expect(tomb.deleted).toBe(true);
    expect(tomb.data).toEqual({});
  });

  it('removing the vault uploads the books in plain form again', async () => {
    const A = await device();
    const records = createSampleCompany({ fyStart: FY, name: 'Unvaulted Knits' });
    const id = records[0]!.id;
    A.store.putMany(records);
    await A.store.vault.setPassword(id, 'temp-pass');
    await A.sync.save();
    expect((await serverRows(id)).every((r) => isEnvelope(r.data))).toBe(true);
    A.store.vault.remove(id);
    A.store.resealCompany(id, true);
    await A.sync.save();
    const rows = await serverRows(id);
    expect(rows.some((r) => isEnvelope(r.data))).toBe(false);
    const company = rows.find((r) => r.kind === 'company') as
      { data: TallyRecord<'company'>['data'] } | undefined;
    expect(company?.data.name).toBe('Unvaulted Knits');
  });
});
