/**
 * Cloud-only data utilities (Alt+Y / Data Synchronisation / Repair), run against an
 * in-process Postgres (PGlite) with every migration applied, through the same
 * tally_records / tally_push path the browser uses (see tests/unit/tally-sync.test.ts):
 *
 *  · conflict list + Keep Mine / Keep Theirs, including a record deleted elsewhere
 *  · "Import books kept in this browser" (local mode → the signed-in account)
 *  · Repair: save, forget this computer's copy, download it again — and never throw
 *    away a change that could not be saved.
 */
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { getBooks } from '@/lib/tally/engine/books';
import { trialBalance } from '@/lib/tally/engine/statements';
import { newId } from '@/lib/tally/ids';
import { createSampleCompany } from '@/lib/tally/sample';
import { memoryDb, type LocalDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import { SyncEngine, type PushResult, type PushRow, type TallyRemote } from '@/lib/tally/store/sync';
import type { Ledger, RemoteRow, TallyRecord, Voucher } from '@/lib/tally/types';
import {
  localBooksRecords,
  readLocalBooks,
  RepairBlockedError,
  repairLocalCopy,
  syncRows,
  type RepairPhase,
} from '@/components/tally/screens/utilities/cloud';
import { asRole, createLocalDb, createTestUser } from '@/scripts/lib/local-db';

const FY = '2026-04-01';
const FY_END = '2027-03-31';

let db: PGlite;
let adminId: string;
const stores: TallyStore[] = [];

beforeAll(async () => {
  db = await createLocalDb();
  adminId = await createTestUser(db, { email: 'owner@factory.example', role: 'admin' });
}, 120_000);
afterAll(async () => {
  await db.close();
});
afterEach(async () => {
  for (const s of stores.splice(0)) s.close();
  await db.exec('reset role');
  await db.exec('truncate public.tally_records');
});

function pgRemote(userId: string): TallyRemote {
  return {
    async pull(since, limit) {
      const rows = await asRole(db, 'authenticated', userId, (q) =>
        q<{
          id: string;
          company_id: string;
          kind: string;
          data: Record<string, unknown>;
          deleted: boolean;
          seq: string;
          updated_at: string;
        }>(
          `select id::text, company_id::text, kind, data, deleted, seq::text, updated_at::text
             from public.tally_records t where t.seq > $1 order by t.seq asc limit $2`,
          [since, limit],
        ),
      );
      return rows.map((r) => ({ ...r, seq: Number(r.seq) }) as RemoteRow);
    },
    async push(rows: PushRow[]) {
      const [res] = await asRole(db, 'authenticated', userId, (q) =>
        q<{ r: PushResult }>(`select public.tally_push($1::jsonb) as r`, [JSON.stringify(rows)]),
      );
      const result = res!.r;
      return {
        applied: result.applied.map((a) => ({ id: a.id, seq: Number(a.seq) })),
        conflicts: result.conflicts.map((c) => ({ ...c, seq: Number(c.seq) })),
      };
    },
  };
}

async function device(name: string, local: LocalDb = memoryDb()) {
  const store = new TallyStore();
  await store.open(`${name}-${newId()}`, { db: local });
  stores.push(store);
  const sync = new SyncEngine(store, pgRemote(adminId));
  return { store, sync, local };
}

async function serverRows(
  where = 'true',
): Promise<{ id: string; data: Record<string, unknown>; deleted: boolean }[]> {
  await db.exec('reset role');
  const { rows } = await db.query<{ id: string; data: Record<string, unknown>; deleted: boolean }>(
    `select id::text, data, deleted from public.tally_records where ${where}`,
  );
  return rows;
}

const tb = (store: TallyStore, companyId: string) => {
  const t = trialBalance(getBooks(store, companyId), FY, FY_END);
  return [t.totalDebit, t.totalCredit];
};

function ledger(store: TallyStore, companyId: string, name: string): TallyRecord<'ledger'> {
  return store.list(companyId, 'ledger').find((l) => l.data.name === name)!;
}

function rename(store: TallyStore, record: TallyRecord<'ledger'>, name: string) {
  store.put({ ...record, data: { ...record.data, name } as Ledger });
}

/** Two computers with the same saved books. */
async function twoDevices() {
  const a = await device('office');
  const records = createSampleCompany({ fyStart: FY });
  const companyId = records[0]!.id;
  a.store.putMany(records);
  await a.sync.save();
  const b = await device('shop');
  await b.sync.pull();
  return { a, b, records, companyId };
}

describe('Data Synchronisation: conflicts', () => {
  it('lists conflicts first, then the other unsaved changes; Keep Mine / Keep Theirs settle them', async () => {
    const { a, b, companyId } = await twoDevices();
    rename(a.store, ledger(a.store, companyId, 'Rent'), 'Rent (office)');
    await a.sync.save();
    const rentId = ledger(b.store, companyId, 'Rent').id;
    rename(b.store, ledger(b.store, companyId, 'Rent'), 'Rent (shop)');
    rename(b.store, ledger(b.store, companyId, 'Salaries'), 'Salaries (shop)');

    const res = await b.sync.save();
    expect(res.saved).toBe(1); // Salaries went through
    expect(res.conflicts.map((c) => c.id)).toEqual([rentId]);

    const rows = syncRows(b.store, b.sync.status.conflicts);
    expect(rows.map((r) => [r.type, r.kind, r.name])).toEqual([['conflict', 'ledger', 'Rent (office)']]);
    expect(rows[0]!.company).toBe('Sample Garments Pvt. Ltd.');
    // The local edit is still there (and still unsaved) while the conflict is open.
    expect(b.store.get<'ledger'>(rentId)!.data.name).toBe('Rent (shop)');
    expect(b.store.dirtyCount()).toBe(1);

    // Keep Mine → my version is uploaded on the next save and reaches the office.
    b.sync.resolve(rows[0]!.conflict!, 'mine');
    expect(b.sync.status.conflicts).toEqual([]);
    const pending = syncRows(b.store, b.sync.status.conflicts);
    expect(pending.map((r) => [r.type, r.name])).toEqual([['pending', 'Rent (shop)']]);
    expect(await b.sync.save()).toEqual({ saved: 1, conflicts: [] });
    await a.sync.pull();
    expect(a.store.get<'ledger'>(rentId)!.data.name).toBe('Rent (shop)');
    expect(syncRows(b.store, b.sync.status.conflicts)).toEqual([]);
  });

  it('a voucher deleted on another computer while edited here: Keep Theirs removes it, Keep Mine brings it back', async () => {
    const { a, b, companyId } = await twoDevices();
    const [v1, v2] = a.store.list(companyId, 'voucher');
    a.store.remove(v1!.id);
    a.store.remove(v2!.id);
    await a.sync.save();

    for (const v of [v1!, v2!]) {
      const mine = b.store.get<'voucher'>(v.id)!;
      b.store.put({ ...mine, data: { ...mine.data, narration: 'edited at the shop' } as Voucher });
    }
    const res = await b.sync.save();
    expect(res.conflicts.map((c) => c.id).sort()).toEqual([v1!.id, v2!.id].sort());
    const rows = syncRows(b.store, b.sync.status.conflicts);
    expect(rows.every((r) => r.type === 'conflict' && r.deleted && r.kind === 'voucher')).toBe(true);

    b.sync.resolve(rows.find((r) => r.conflict!.id === v1!.id)!.conflict!, 'theirs');
    b.sync.resolve(rows.find((r) => r.conflict!.id === v2!.id)!.conflict!, 'mine');
    expect(b.store.get(v1!.id)).toBeUndefined();
    expect(b.store.get<'voucher'>(v2!.id)!.data.narration).toBe('edited at the shop');
    expect(await b.sync.save()).toEqual({ saved: 1, conflicts: [] });

    const server = await serverRows(`id in ('${v1!.id}', '${v2!.id}')`);
    expect(server.find((r) => r.id === v1!.id)!.deleted).toBe(true);
    expect(server.find((r) => r.id === v2!.id)!.deleted).toBe(false);
    await a.sync.pull();
    expect(a.store.get<'voucher'>(v2!.id)!.data.narration).toBe('edited at the shop');
    expect(tb(a.store, companyId)).toEqual(tb(b.store, companyId));
  });
});

describe('Import books kept in this browser (local mode → account)', () => {
  it('copies the chosen company with its masters and vouchers, and saving uploads it once', async () => {
    // Local mode: books typed in this browser without signing in (saved = marked clean).
    const localDb = memoryDb();
    const localStore = new TallyStore();
    await localStore.open(`local-${newId()}`, { db: localDb });
    stores.push(localStore);
    const records = createSampleCompany({ fyStart: FY });
    const other = createSampleCompany({ fyStart: FY, name: 'Second Unit' });
    const companyId = records[0]!.id;
    localStore.putMany([...records, ...other]);
    const gone = localStore.list(companyId, 'voucher')[0]!;
    localStore.remove(gone.id); // deleted locally: must not be copied
    localStore.markAllClean();
    await localStore.flushed();

    const local = await readLocalBooks(localDb);
    expect(local.companies.map((c) => c.name)).toEqual(['Sample Garments Pvt. Ltd.', 'Second Unit']);
    const sample = local.companies.find((c) => c.id === companyId)!;
    expect(sample.count).toBe(records.length - 1);

    // Signed in on the same browser: copy only the sample company into the account.
    const cloud = await device('cloud');
    const copy = localBooksRecords(local.live, [companyId]);
    expect(copy).toHaveLength(records.length - 1);
    expect(copy.some((r) => r.id === gone.id)).toBe(false);
    expect(copy.every((r) => r.companyId === companyId)).toBe(true);
    cloud.store.putMany(copy);
    expect(cloud.store.dirtyCount()).toBe(copy.length);
    expect(await cloud.sync.save()).toEqual({ saved: copy.length, conflicts: [] });
    expect((await serverRows()).length).toBe(copy.length);

    // Another computer gets the same books.
    const laptop = await device('laptop');
    expect(await laptop.sync.pull()).toBe(copy.length);
    expect(tb(laptop.store, companyId)).toEqual(tb(localStore, companyId));
    expect(laptop.store.list(companyId, 'voucher')).toHaveLength(299);
    expect(laptop.store.companies().map((c) => c.data.name)).toEqual(['Sample Garments Pvt. Ltd.']);

    // Importing the same books again updates them — no second copy, no conflicts.
    cloud.store.putMany(localBooksRecords(local.live, [companyId]));
    expect(await cloud.sync.save()).toEqual({ saved: copy.length, conflicts: [] });
    expect((await serverRows()).length).toBe(copy.length);
  });
});

describe('Repair', () => {
  it('saves unsaved changes first, then replaces a damaged local copy with a fresh download', async () => {
    const { b, records, companyId } = await twoDevices();
    // Damage the shop computer's copy: half of the vouchers vanish from its database
    // while it still believes it is up to date (lastSeq unchanged).
    await b.store.flushed();
    const vouchers = b.store.list(companyId, 'voucher');
    await b.local.deleteMany(vouchers.slice(0, 150).map((v) => v.id));
    b.store.close();
    const damaged = await device('shop-again', b.local);
    const sync = damaged.sync;
    expect(damaged.store.list(companyId, 'voucher')).toHaveLength(150);
    expect(await sync.pull()).toBe(0); // a normal "Get latest" cannot fix it

    // An unsaved change made before running Repair.
    rename(damaged.store, ledger(damaged.store, companyId, 'Rent'), 'Rent (repaired)');
    const phases: RepairPhase[] = [];
    const downloaded = await repairLocalCopy(damaged.store, sync, (p) => {
      if (phases[phases.length - 1] !== p) phases.push(p);
    });
    expect(phases).toEqual(['saving', 'clearing', 'downloading']);
    expect(downloaded).toBe(records.length);
    expect(damaged.store.size()).toBe(records.length);
    expect(damaged.store.list(companyId, 'voucher')).toHaveLength(300);
    expect(damaged.store.dirtyCount()).toBe(0);
    expect(ledger(damaged.store, companyId, 'Rent (repaired)')).toBeDefined();
    expect((await serverRows(`data->>'name' = 'Rent (repaired)'`)).length).toBe(1);
    const fresh = await device('fresh');
    await fresh.sync.pull();
    expect(tb(damaged.store, companyId)).toEqual(tb(fresh.store, companyId));
  });

  it('nothing to save: goes straight to clearing and downloading', async () => {
    const { b, records } = await twoDevices();
    const phases: RepairPhase[] = [];
    expect(await repairLocalCopy(b.store, b.sync, (p) => phases.push(p))).toBe(records.length);
    expect(phases[0]).toBe('clearing');
    expect(b.store.size()).toBe(records.length);
  });

  it('never throws away a change that conflicts with another computer', async () => {
    const { a, b, records, companyId } = await twoDevices();
    rename(a.store, ledger(a.store, companyId, 'Rent'), 'Rent (office)');
    await a.sync.save();
    const rentId = ledger(b.store, companyId, 'Rent').id;
    rename(b.store, ledger(b.store, companyId, 'Rent'), 'Rent (shop)');

    await expect(repairLocalCopy(b.store, b.sync)).rejects.toBeInstanceOf(RepairBlockedError);
    // Nothing was removed: the shop's edit is still here, unsaved, with its conflict listed.
    expect(b.store.size()).toBe(records.length);
    expect(b.store.get<'ledger'>(rentId)!.data.name).toBe('Rent (shop)');
    expect(b.store.dirtyCount()).toBe(1);
    expect(syncRows(b.store, b.sync.status.conflicts).map((r) => r.type)).toEqual(['conflict']);

    // After Keep Mine, Repair goes through and the shop's version is the saved one.
    b.sync.resolve(b.sync.status.conflicts[0]!, 'mine');
    await repairLocalCopy(b.store, b.sync);
    expect(b.store.get<'ledger'>(rentId)!.data.name).toBe('Rent (shop)');
    expect(b.store.dirtyCount()).toBe(0);
    await a.sync.pull();
    expect(a.store.get<'ledger'>(rentId)!.data.name).toBe('Rent (shop)');
  });

  it('local mode: Repair refuses (there is no cloud copy to download)', async () => {
    const store = new TallyStore();
    await store.open(`local-${newId()}`, { db: memoryDb() });
    stores.push(store);
    store.putMany(createSampleCompany({ fyStart: FY }));
    await expect(repairLocalCopy(store, new SyncEngine(store, null))).rejects.toBeInstanceOf(
      RepairBlockedError,
    );
    expect(store.size()).toBeGreaterThan(300);
  });
});
