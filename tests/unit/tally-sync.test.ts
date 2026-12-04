/**
 * Accounts books (/admin/tally) — sample data and cloud sync.
 *
 * The sync tests run the real SyncEngine + TallyStore against an in-process
 * Postgres (PGlite) with every migration applied, through a TallyRemote that does
 * exactly what the browser does via Supabase: SELECT from `tally_records` (RLS on)
 * and call the `tally_push` RPC — as an admin and as a staff member holding the
 * 'accounts' permission.
 */
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildBackup, restoreReplace } from '@/components/tally/screens/utilities/io';
import { getBooks } from '@/lib/tally/engine/books';
import { balanceSheet, profitAndLoss, trialBalance } from '@/lib/tally/engine/statements';
import { fyEnd } from '@/lib/tally/format';
import { newId } from '@/lib/tally/ids';
import { createLargeDataset, createSampleCompany, SAMPLE_COMPANY_NAME } from '@/lib/tally/sample';
import { memoryDb } from '@/lib/tally/store/idb';
import { TallyStore } from '@/lib/tally/store/store';
import { SyncEngine, type PushResult, type PushRow, type TallyRemote } from '@/lib/tally/store/sync';
import { KINDS, type Ledger, type RemoteRow, type TallyRecord, type Voucher } from '@/lib/tally/types';
import { asRole, createLocalDb, createTestUser } from '@/scripts/lib/local-db';

/* ------------------------------------------------------------------ sample -- */

async function storeWith(records: TallyRecord[]) {
  const store = new TallyStore();
  await store.open(`sample-${Math.random()}`, { db: memoryDb() });
  store.putMany(records);
  return store;
}

describe('sample company', () => {
  it('is a consistent, balanced year of books', async () => {
    const fy = '2026-04-01';
    const records = createSampleCompany({ fyStart: fy });
    const store = await storeWith(records);
    const companyId = records[0]!.id;
    const books = getBooks(store, companyId);
    expect(books.company.data.name).toBe(SAMPLE_COMPANY_NAME);
    expect(books.company.data.gstin).toMatch(/^27/);
    const vouchers = records.filter((r) => r.kind === 'voucher') as TallyRecord<'voucher'>[];
    expect(vouchers.length).toBe(300);
    for (const v of vouchers) {
      const sum = Math.abs(Math.round(v.data.ledgerEntries.reduce((s, e) => s + e.amount, 0) * 100));
      expect(sum, `${books.voucherTypeName(v)} ${v.data.number}`).toBe(0);
      expect(v.data.date >= fy && v.data.date <= fyEnd(fy)).toBe(true);
    }
    const types = new Set(vouchers.map((v) => books.voucherTypeName(v)));
    for (const t of [
      'Sales',
      'Purchase',
      'Receipt',
      'Payment',
      'Contra',
      'Journal',
      'Credit Note',
      'Debit Note',
      'Stock Journal',
      'Delivery Note',
      'Sales Order',
      'Purchase Order',
      'Physical Stock',
    ]) {
      expect(types, t).toContain(t);
    }
    expect(books.ledgers.size).toBeGreaterThanOrEqual(40);
    expect(books.stockItems.size).toBeGreaterThanOrEqual(25);
    expect(books.godowns.size).toBe(3);
    expect([...books.units.values()].some((u) => u.data.type === 'compound')).toBe(true);
    expect(books.openingDifference()).toBe(0);

    const tb = trialBalance(books, fy, fyEnd(fy));
    expect(tb.totalDebit).toBe(tb.totalCredit);
    const bs = balanceSheet(books, fy, fyEnd(fy));
    expect(bs.totalAssets).toBe(bs.totalLiabilities);
    const pl = profitAndLoss(books, fy, fyEnd(fy));
    expect(pl.netProfit).toBeGreaterThan(0);
    for (const id of books.stockItems.keys()) {
      expect(
        books.stockBalance(id, fyEnd(fy)).qty,
        books.stockItems.get(id)!.data.name,
      ).toBeGreaterThanOrEqual(0);
    }
    for (const name of ['Cash', 'HDFC Bank A/c', 'State Bank of India A/c']) {
      expect(books.ledgerBalance(books.ledgerByName(name)!.id, fyEnd(fy)), name).toBeGreaterThan(0);
    }

    // Invoices: bill-wise New Ref on the party, GST from the engine (CGST+SGST in state, IGST outside).
    const sales = vouchers.filter((v) => books.voucherTypeName(v) === 'Sales');
    for (const v of sales) {
      const party = v.data.ledgerEntries.find((e) => e.ledgerId === v.data.partyLedgerId)!;
      expect(party.billAllocations?.[0]?.type).toBe('new');
      const heads = v.data.ledgerEntries
        .map((e) => books.ledgers.get(e.ledgerId)?.data.gstDutyHead)
        .filter(Boolean);
      const local = books.ledgers.get(v.data.partyLedgerId!)!.data.state === 'Maharashtra';
      expect(heads.sort(), `Sales ${v.data.number}`).toEqual(local ? ['CGST', 'SGST'] : ['IGST']);
    }
    // Receipts settle real bills.
    const receipts = vouchers.filter((v) => books.voucherTypeName(v) === 'Receipt');
    expect(receipts.length).toBeGreaterThan(20);
    expect(
      receipts.every((v) => v.data.ledgerEntries.some((e) => e.billAllocations?.[0]?.type === 'agst')),
    ).toBe(true);
  });

  it('is deterministic apart from ids', () => {
    const a = createSampleCompany({ fyStart: '2026-04-01' });
    const b = createSampleCompany({ fyStart: '2026-04-01' });
    const strip = (r: TallyRecord[]) =>
      r
        .filter((x) => x.kind === 'voucher')
        .map((x) => [(x.data as Voucher).date, (x.data as Voucher).number, (x.data as Voucher).narration]);
    expect(strip(a)).toEqual(strip(b));
  });

  it('can stop at a given date (the UI loads it up to today)', async () => {
    const records = createSampleCompany({ fyStart: '2026-04-01', until: '2026-12-04' });
    const vouchers = records.filter((r) => r.kind === 'voucher') as TallyRecord<'voucher'>[];
    expect(vouchers).toHaveLength(300);
    expect(vouchers.every((v) => v.data.date <= '2026-12-04')).toBe(true);
    const books = getBooks(await storeWith(records), records[0]!.id);
    const tb = trialBalance(books, '2026-04-01', '2027-03-31');
    expect(tb.totalDebit).toBe(tb.totalCredit);
  });

  it('builds large datasets with exactly N vouchers', async () => {
    const records = createLargeDataset(5000, { fyStart: '2026-04-01' });
    expect(records.filter((r) => r.kind === 'voucher').length).toBe(5000);
    const store = await storeWith(records);
    const books = getBooks(store, records[0]!.id);
    const tb = trialBalance(books, '2026-04-01', '2027-03-31');
    expect(tb.totalDebit).toBe(tb.totalCredit);
    expect(books.openingDifference()).toBe(0);
  });
});

/* -------------------------------------------------------------------- sync -- */

let db: PGlite;
let adminId: string;
let accountantId: string;
const stores: TallyStore[] = [];

beforeAll(async () => {
  db = await createLocalDb();
  adminId = await createTestUser(db, { email: 'owner@factory.example', role: 'admin' });
  accountantId = await createTestUser(db, {
    email: 'accounts@factory.example',
    role: 'staff',
    staffPermissions: ['accounts'],
  });
});
afterAll(async () => {
  await db.close();
});
afterEach(async () => {
  for (const s of stores.splice(0)) s.close();
  pushLog.length = 0;
  await dbQueue;
  await db.exec('reset role');
  await db.exec('truncate public.tally_records');
});

interface PgRemote extends TallyRemote {
  pulls: { since: number; got: number }[];
  pushes: number[];
  /** Server seqs applied by each push, in call order. */
  applied: number[][];
  /** Runs after the server applied a push, before the device sees the answer. */
  afterPush?: () => void;
}

/** Every push from every device, in the order the server ran them. */
const pushLog: { device: string; seqs: number[] }[] = [];
/** PGlite has one connection and asRole() switches its role: run one remote call at a time (devices may call concurrently). */
let dbQueue: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const job = dbQueue.catch(() => undefined).then(fn);
  dbQueue = job.catch(() => undefined);
  return job;
}

/** What supabaseRemote() does, against PGlite, as the given signed-in user. */
function pgRemote(userId: string, label = 'device'): PgRemote {
  const remote: PgRemote = {
    pulls: [],
    pushes: [],
    applied: [],
    async pull(since, limit) {
      const rows = await exclusive(() =>
        asRole(db, 'authenticated', userId, (q) =>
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
        ),
      );
      remote.pulls.push({ since, got: rows.length });
      return rows.map((r) => ({ ...r, seq: Number(r.seq) }) as RemoteRow);
    },
    async push(rows: PushRow[]) {
      const [res] = await exclusive(() =>
        asRole(db, 'authenticated', userId, (q) =>
          q<{ r: PushResult }>(`select public.tally_push($1::jsonb) as r`, [JSON.stringify(rows)]),
        ),
      );
      remote.pushes.push(rows.length);
      const result = res!.r;
      const seqs = result.applied.map((a) => Number(a.seq));
      remote.applied.push(seqs);
      pushLog.push({ device: label, seqs });
      remote.afterPush?.();
      return {
        applied: result.applied.map((a) => ({ id: a.id, seq: Number(a.seq) })),
        conflicts: result.conflicts.map((c) => ({ ...c, seq: Number(c.seq) })),
        rejected: result.rejected ?? [],
      };
    },
  };
  return remote;
}

/** A computer with its own local copy (each gets its own IndexedDB namespace). */
async function device(name: string, userId = adminId) {
  const store = new TallyStore();
  await store.open(`${name}-${newId()}`, { db: memoryDb() });
  stores.push(store);
  const remote = pgRemote(userId, name);
  const sync = new SyncEngine(store, remote);
  return { store, remote, sync };
}

async function serverCount(where = 'true'): Promise<number> {
  await db.exec('reset role');
  const { rows } = await db.query<{ n: number }>(
    `select count(*)::int as n from public.tally_records where ${where}`,
  );
  return rows[0]!.n;
}

async function serverRow(
  id: string,
): Promise<{ data: Record<string, unknown>; deleted: boolean; seq: number; updated_by: string | null }> {
  await db.exec('reset role');
  const { rows } = await db.query<{
    data: Record<string, unknown>;
    deleted: boolean;
    seq: string;
    updated_by: string | null;
  }>(`select data, deleted, seq::text, updated_by::text from public.tally_records where id = $1`, [id]);
  const r = rows[0]!;
  return { ...r, seq: Number(r.seq) };
}

function ledgersOf(store: TallyStore, companyId: string, name: string): TallyRecord<'ledger'> {
  return store.list(companyId, 'ledger').find((l) => l.data.name === name)!;
}

function rename(store: TallyStore, record: TallyRecord<'ledger'>, name: string) {
  store.put({ ...record, data: { ...record.data, name } as Ledger });
}

describe('cloud sync (SyncEngine ↔ tally_push / tally_records)', () => {
  it('a new device downloads everything', async () => {
    const a = await device('office');
    const records = createSampleCompany({ fyStart: '2026-04-01' });
    a.store.putMany(records);
    expect(a.store.dirtyCount()).toBe(records.length);

    const saved = await a.sync.save();
    expect(saved.saved).toBe(records.length);
    expect(saved.conflicts).toEqual([]);
    expect(a.store.dirtyCount()).toBe(0);
    expect(await serverCount()).toBe(records.length);
    expect((await serverRow(records[0]!.id)).updated_by).toBe(adminId);
    // The saving device does not download its own rows back.
    expect(a.remote.pulls.reduce((s, p) => s + p.got, 0)).toBe(0);

    // The accountant (staff with 'accounts') opens the books on a fresh laptop.
    const b = await device('laptop', accountantId);
    const got = await b.sync.pull();
    expect(got).toBe(records.length);
    expect(b.store.size()).toBe(records.length);
    expect(b.store.dirtyCount()).toBe(0);
    expect(b.store.lastSeq).toBe(a.store.lastSeq);
    const companyId = records[0]!.id;
    const tbA = trialBalance(getBooks(a.store, companyId), '2026-04-01', '2027-03-31');
    const tbB = trialBalance(getBooks(b.store, companyId), '2026-04-01', '2027-03-31');
    expect(tbB.totalDebit).toBe(tbA.totalDebit);
    expect(b.store.list(companyId, 'voucher').length).toBe(300);
  });

  it('a device that was away only downloads what changed meanwhile', async () => {
    const a = await device('office');
    const records = createSampleCompany({ fyStart: '2026-04-01' });
    a.store.putMany(records);
    await a.sync.save();
    const b = await device('home');
    await b.sync.pull();
    const seenUpTo = b.store.lastSeq;

    // Months of work on the office computer: 5 new ledgers, 2 altered.
    const companyId = records[0]!.id;
    const group = a.store.list(companyId, 'group').find((g) => g.data.name === 'Sundry Debtors')!;
    for (let i = 0; i < 5; i++) {
      a.store.put({
        id: newId(),
        companyId,
        kind: 'ledger',
        deleted: false,
        updatedAt: '',
        data: {
          name: `New Customer ${i}`,
          groupId: group.id,
          openingBalance: 0,
          billWise: true,
          inventoryAffected: false,
          costCentresApplicable: false,
        },
      });
    }
    rename(a.store, ledgersOf(a.store, companyId, 'Rent'), 'Rent (Factory)');
    rename(a.store, ledgersOf(a.store, companyId, 'Salaries'), 'Salaries & Bonus');
    expect((await a.sync.save()).saved).toBe(7);

    b.remote.pulls.length = 0;
    const got = await b.sync.pull();
    expect(got).toBe(7);
    expect(b.remote.pulls[0]).toEqual({ since: seenUpTo, got: 7 });
    expect(b.remote.pulls[1]).toEqual({ since: b.store.lastSeq, got: 0 });
    expect(b.store.size()).toBe(records.length + 5);
    expect(ledgersOf(b.store, companyId, 'Rent (Factory)')).toBeDefined();

    // Nothing new → nothing downloaded.
    expect(await b.sync.pull()).toBe(0);
  });

  it('concurrent edits are reported as conflicts; keep mine / keep theirs', async () => {
    const a = await device('office');
    const records = createSampleCompany({ fyStart: '2026-04-01' });
    const companyId = records[0]!.id;
    a.store.putMany(records);
    await a.sync.save();
    const b = await device('shop');
    await b.sync.pull();

    // Both computers change the same two ledgers.
    rename(a.store, ledgersOf(a.store, companyId, 'Rent'), 'Rent - office version');
    rename(a.store, ledgersOf(a.store, companyId, 'Bank Charges'), 'Bank Charges - office version');
    await a.sync.save();
    const rentId = ledgersOf(b.store, companyId, 'Rent').id;
    const chargesId = ledgersOf(b.store, companyId, 'Bank Charges').id;
    rename(b.store, ledgersOf(b.store, companyId, 'Rent'), 'Rent - shop version');
    rename(b.store, ledgersOf(b.store, companyId, 'Bank Charges'), 'Bank Charges - shop version');

    const res = await b.sync.save();
    expect(res.saved).toBe(0);
    expect(res.conflicts.map((c) => c.id).sort()).toEqual([rentId, chargesId].sort());
    expect(b.sync.status.conflicts).toHaveLength(2);
    // Nothing was overwritten silently on either side.
    expect((await serverRow(rentId)).data.name).toBe('Rent - office version');
    expect(b.store.get<'ledger'>(rentId)!.data.name).toBe('Rent - shop version');
    expect(
      b.store
        .conflictedRows()
        .map((r) => r.id)
        .sort(),
    ).toEqual([rentId, chargesId].sort());

    const rentConflict = res.conflicts.find((c) => c.id === rentId)!;
    const chargesConflict = res.conflicts.find((c) => c.id === chargesId)!;
    b.sync.resolve(rentConflict, 'mine');
    b.sync.resolve(chargesConflict, 'theirs');
    expect(b.sync.status.conflicts).toHaveLength(0);
    expect(b.store.get<'ledger'>(chargesId)!.data.name).toBe('Bank Charges - office version');
    expect(b.store.dirtyCount()).toBe(1);

    const again = await b.sync.save();
    expect(again).toEqual({ saved: 1, conflicts: [] });
    expect((await serverRow(rentId)).data.name).toBe('Rent - shop version');
    expect((await serverRow(chargesId)).data.name).toBe('Bank Charges - office version');

    await a.sync.pull();
    expect(a.store.get<'ledger'>(rentId)!.data.name).toBe('Rent - shop version');
    expect(a.store.dirtyCount()).toBe(0);
  });

  it('deletes (tombstones) reach every device', async () => {
    const a = await device('office');
    const records = createSampleCompany({ fyStart: '2026-04-01' });
    const companyId = records[0]!.id;
    a.store.putMany(records);
    await a.sync.save();
    const b = await device('shop');
    await b.sync.pull();

    const voucher = a.store.list(companyId, 'voucher')[0]!;
    a.store.remove(voucher.id);
    expect((await a.sync.save()).saved).toBe(1);
    expect((await serverRow(voucher.id)).deleted).toBe(true);
    expect(await b.sync.pull()).toBe(1);
    expect(b.store.get(voucher.id)).toBeUndefined();
    expect(b.store.getRow(voucher.id)?.deleted).toBe(true);
    expect(b.store.list(companyId, 'voucher')).toHaveLength(299);

    // Deleting the whole company.
    a.store.removeCompany(companyId);
    const live = records.length - 1;
    expect((await a.sync.save()).saved).toBe(live);
    expect(await b.sync.pull()).toBe(live);
    expect(b.store.companies()).toHaveLength(0);
    expect(b.store.list(companyId, 'ledger')).toHaveLength(0);
    expect(await serverCount('not deleted')).toBe(0);
  });

  it('never uploads records created and deleted again before a save', async () => {
    const a = await device('office');
    const records = createSampleCompany({ fyStart: '2026-04-01' });
    a.store.putMany(records);
    a.store.removeCompany(records[0]!.id);
    const res = await a.sync.save();
    expect(res).toEqual({ saved: 0, conflicts: [] });
    expect(a.store.dirtyCount()).toBe(0);
    expect(await serverCount()).toBe(0);
  });

  it('an edit made while a save is in flight stays unsaved (and is saved next time)', async () => {
    const a = await device('office');
    const records = createSampleCompany({ fyStart: '2026-04-01' });
    const companyId = records[0]!.id;
    a.store.putMany(records);
    const rent = ledgersOf(a.store, companyId, 'Rent');
    let edited = false;
    a.remote.afterPush = () => {
      if (edited) return;
      edited = true;
      // The user keeps typing while the upload is on its way.
      rename(a.store, a.store.get<'ledger'>(rent.id)!, 'Rent (edited during save)');
    };
    const first = await a.sync.save();
    expect(first.conflicts).toEqual([]);
    expect(a.store.dirtyCount()).toBe(1);
    expect(a.store.dirtyRows()[0]!.id).toBe(rent.id);
    expect((await serverRow(rent.id)).data.name).toBe('Rent');

    const second = await a.sync.save();
    expect(second).toEqual({ saved: 1, conflicts: [] });
    expect(a.store.dirtyCount()).toBe(0);
    expect((await serverRow(rent.id)).data.name).toBe('Rent (edited during save)');
  });

  it('overlapping saves never push the same rows twice', async () => {
    const a = await device('office');
    const records = createSampleCompany({ fyStart: '2026-04-01' });
    a.store.putMany(records);
    const [r1, r2] = await Promise.all([a.sync.save(), a.sync.save()]);
    expect(r1.saved).toBe(records.length);
    expect(r2).toEqual({ saved: 0, conflicts: [] });
    expect(a.sync.status.conflicts).toEqual([]);
  });

  it('uploads and downloads more than 2,500 rows in pages', async () => {
    const a = await device('office');
    const records = createLargeDataset(2600, { fyStart: '2026-04-01' });
    expect(records.length).toBeGreaterThan(2500);
    a.store.putMany(records);
    const res = await a.sync.save();
    expect(res.saved).toBe(records.length);
    expect(a.remote.pushes.every((n) => n <= 500)).toBe(true);
    expect(a.remote.pushes.length).toBe(Math.ceil(records.length / 500));

    const b = await device('laptop', accountantId);
    expect(await b.sync.pull()).toBe(records.length);
    expect(b.remote.pulls.map((p) => p.got)).toEqual([1000, 1000, records.length - 2000, 0]);
    expect(b.store.size()).toBe(records.length);
    expect(b.store.list(records[0]!.id, 'voucher')).toHaveLength(2600);
  });

  it('local mode: no cloud, saving just marks everything clean on this computer', async () => {
    const store = new TallyStore();
    await store.open(`local-${newId()}`, { db: memoryDb() });
    stores.push(store);
    const sync = new SyncEngine(store, null);
    expect(sync.enabled).toBe(false);
    const records = createSampleCompany({ fyStart: '2026-04-01' });
    store.putMany(records);
    expect(await sync.save()).toEqual({ saved: 0, conflicts: [] });
    expect(await sync.pull()).toBe(0);
    expect(store.dirtyCount()).toBe(records.length);
    store.markAllClean();
    expect(store.dirtyCount()).toBe(0);
    expect(store.size()).toBe(records.length);
    expect(
      store.list(records[0]!.id, 'voucher').every((v) => !(v as unknown as { dirty: number }).dirty),
    ).toBe(true);
  });

  it('keeps the local copy across a restart (IndexedDB stand-in) and resumes from lastSeq', async () => {
    const local = memoryDb();
    const a = await device('office');
    const records = createSampleCompany({ fyStart: '2026-04-01' });
    a.store.putMany(records);
    await a.sync.save();

    const first = new TallyStore();
    await first.open(`restart-${newId()}`, { db: local });
    const remote = pgRemote(adminId);
    await new SyncEngine(first, remote).pull();
    await first.flushed();
    const seq = first.lastSeq;
    first.close();

    const again = new TallyStore();
    stores.push(again);
    await again.open(`restart-${newId()}`, { db: local });
    expect(again.size()).toBe(records.length);
    expect(again.lastSeq).toBe(seq);
    remote.pulls.length = 0;
    expect(await new SyncEngine(again, remote).pull()).toBe(0);
    expect(remote.pulls).toEqual([{ since: seq, got: 0 }]);
  });
});

/* ------------------------------------------------- sync: harder situations -- */

/** Wraps a remote so that the n-th pull / push (1-based) fails like a dropped connection. */
function flaky(
  remote: TallyRemote,
  opts: { failPull?: number; failPush?: number; losePushAnswer?: number },
): TallyRemote {
  let pulls = 0;
  let pushes = 0;
  return {
    async pull(since, limit) {
      if (++pulls === opts.failPull) throw new Error('network down');
      return remote.pull(since, limit);
    },
    async push(rows) {
      const n = ++pushes;
      if (n === opts.failPush) throw new Error('network down');
      const result = await remote.push(rows);
      // The server committed, but the answer never reached this computer.
      if (n === opts.losePushAnswer) throw new Error('connection lost before the answer arrived');
      return result;
    },
  };
}

/** Seq of the n-th row on the server (1-based, ascending). */
async function nthServerSeq(n: number): Promise<number> {
  await db.exec('reset role');
  const { rows } = await db.query<{ seq: string }>(
    `select seq::text from public.tally_records order by seq offset $1 limit 1`,
    [n - 1],
  );
  return Number(rows[0]!.seq);
}

function newLedger(store: TallyStore, companyId: string, name: string): TallyRecord<'ledger'> {
  const like = ledgersOf(store, companyId, 'Salaries');
  return store.put({
    id: newId(),
    companyId,
    kind: 'ledger',
    deleted: false,
    updatedAt: '',
    data: { ...like.data, name } as Ledger,
  });
}

const totals = (store: TallyStore, companyId: string) => {
  const tb = trialBalance(getBooks(store, companyId), '2026-04-01', '2027-03-31');
  return { dr: tb.totalDebit, cr: tb.totalCredit };
};

describe('cloud sync: deletes, restore, repair, two devices at once, broken connections', () => {
  it('a device that saved sees another device delete; its own unsaved edit of a deleted row is a conflict', async () => {
    const a = await device('office');
    const records = createSampleCompany({ fyStart: '2026-04-01' });
    const companyId = records[0]!.id;
    a.store.putMany(records);
    await a.sync.save();
    const b = await device('shop');
    await b.sync.pull();

    const rent = ledgersOf(a.store, companyId, 'Rent');
    const charges = ledgersOf(a.store, companyId, 'Bank Charges');
    const salaries = ledgersOf(a.store, companyId, 'Salaries');
    // The office edits two of them (not saved yet); the shop deletes all three and saves.
    rename(a.store, charges, 'Bank Charges (office)');
    rename(a.store, salaries, 'Salaries (office)');
    for (const l of [rent, charges, salaries]) b.store.remove(l.id);
    expect((await b.sync.save()).saved).toBe(3);

    // The office pulls: the untouched ledger disappears; the edited ones stay, flagged.
    expect(await a.sync.pull()).toBe(3);
    expect(a.store.get(rent.id)).toBeUndefined();
    expect(a.store.getRow(rent.id)).toMatchObject({ deleted: true, dirty: 0 });
    expect(a.store.get<'ledger'>(charges.id)!.data.name).toBe('Bank Charges (office)');
    expect(
      a.store
        .conflictedRows()
        .map((r) => r.id)
        .sort(),
    ).toEqual([charges.id, salaries.id].sort());

    // Saving reports the deletes as conflicts instead of silently bringing the ledgers back.
    const res = await a.sync.save();
    expect(res.saved).toBe(0);
    expect(res.conflicts.map((c) => [c.id, c.deleted]).sort()).toEqual(
      [
        [charges.id, true],
        [salaries.id, true],
      ].sort(),
    );
    expect((await serverRow(charges.id)).deleted).toBe(true);

    // Keep theirs → deleted here too. Keep mine → saved again and back on every device.
    a.sync.resolve(
      res.conflicts.find((c) => c.id === charges.id)!,
      'theirs',
    );
    a.sync.resolve(
      res.conflicts.find((c) => c.id === salaries.id)!,
      'mine',
    );
    expect(a.store.get(charges.id)).toBeUndefined();
    expect(a.store.dirtyCount()).toBe(1);
    expect(await a.sync.save()).toEqual({ saved: 1, conflicts: [] });
    expect(await serverRow(salaries.id)).toMatchObject({
      deleted: false,
      data: expect.objectContaining({ name: 'Salaries (office)' }),
    });
    await b.sync.pull();
    expect(b.store.get<'ledger'>(salaries.id)!.data.name).toBe('Salaries (office)');
    expect(b.store.get(charges.id)).toBeUndefined();
    expect(
      b.store
        .list(companyId, 'ledger')
        .map((l) => l.id)
        .sort(),
    ).toEqual(
      a.store
        .list(companyId, 'ledger')
        .map((l) => l.id)
        .sort(),
    );
  });

  it('restoring a backup marks the restored rows unsaved; Save uploads them and other devices follow', async () => {
    const a = await device('office');
    const records = createSampleCompany({ fyStart: '2026-04-01' });
    const companyId = records[0]!.id;
    a.store.putMany(records);
    await a.sync.save();
    const b = await device('shop');
    await b.sync.pull();
    const backup = buildBackup(b.store, [companyId]);
    const before = totals(b.store, companyId);

    // After the backup the office renames a ledger, deletes a voucher and adds a ledger — all saved.
    const rentId = ledgersOf(a.store, companyId, 'Rent').id;
    rename(a.store, ledgersOf(a.store, companyId, 'Rent'), 'Rent (after backup)');
    const voucher = a.store.list(companyId, 'voucher')[0]!;
    a.store.remove(voucher.id);
    const added = newLedger(a.store, companyId, 'Added after backup');
    expect((await a.sync.save()).saved).toBe(3);
    expect(await b.sync.pull()).toBe(3);
    expect(b.store.dirtyCount()).toBe(0);

    // Data → Restore (replace the company) on the shop computer.
    const restored = restoreReplace(b.store, backup.companies[0]!);
    expect(restored.length).toBe(backup.companies[0]!.records.length + 1); // + a tombstone for the added ledger
    b.store.restore(restored);
    expect(b.store.dirtyCount()).toBe(restored.length);
    expect(b.store.get<'ledger'>(rentId)!.data.name).toBe('Rent');
    expect(b.store.get(voucher.id)).toBeDefined();
    expect(b.store.get(added.id)).toBeUndefined();
    expect(totals(b.store, companyId)).toEqual(before);

    // Save: every restored row goes up on top of what the server has (no false conflicts).
    expect(await b.sync.save()).toEqual({ saved: restored.length, conflicts: [] });
    expect(b.store.dirtyCount()).toBe(0);
    expect((await serverRow(rentId)).data.name).toBe('Rent');
    expect((await serverRow(voucher.id)).deleted).toBe(false);
    expect((await serverRow(added.id)).deleted).toBe(true);

    await a.sync.pull();
    expect(a.store.dirtyCount()).toBe(0);
    expect(a.store.get<'ledger'>(rentId)!.data.name).toBe('Rent');
    expect(a.store.get(voucher.id)).toBeDefined();
    expect(a.store.get(added.id)).toBeUndefined();
    expect(totals(a.store, companyId)).toEqual(before);
  });

  it('Data → Repair: clearing the local copy and pulling rebuilds everything, deletes included', async () => {
    const a = await device('office');
    const records = createLargeDataset(1500, { fyStart: '2026-04-01' });
    const companyId = records[0]!.id;
    a.store.putMany(records);
    await a.sync.save();
    const doomed = a.store
      .list(companyId, 'voucher')
      .slice(0, 3)
      .map((v) => v.id);
    for (const id of doomed) a.store.remove(id);
    await a.sync.save();

    const local = memoryDb();
    const laptop = new TallyStore();
    stores.push(laptop);
    await laptop.open(`repair-${newId()}`, { db: local });
    const remote = pgRemote(adminId, 'laptop');
    const sync = new SyncEngine(laptop, remote);
    expect(await sync.pull()).toBe(records.length);
    const fullSeq = laptop.lastSeq;
    const before = totals(laptop, companyId);

    await laptop.clearLocal();
    expect(laptop.size()).toBe(0);
    expect(laptop.lastSeq).toBe(0);
    expect(laptop.companies()).toEqual([]);
    expect(laptop.list(companyId, 'voucher')).toEqual([]);
    expect(await local.getAll()).toEqual([]);
    expect(await local.getMeta('lastSeq')).toBeUndefined();

    remote.pulls.length = 0;
    expect(await sync.pull()).toBe(records.length);
    expect(remote.pulls[0]).toEqual({ since: 0, got: 1000 });
    expect(laptop.size()).toBe(records.length);
    expect(laptop.lastSeq).toBe(fullSeq);
    expect(laptop.dirtyCount()).toBe(0);
    expect(laptop.list(companyId, 'voucher')).toHaveLength(1497);
    for (const id of doomed) expect(laptop.getRow(id)?.deleted).toBe(true);
    expect(totals(laptop, companyId)).toEqual(before);

    // The rebuilt copy is on disk: the next start opens it complete, without downloading again.
    laptop.close();
    const again = new TallyStore();
    stores.push(again);
    await again.open(`repair-${newId()}`, { db: local });
    expect(again.size()).toBe(records.length);
    expect(again.lastSeq).toBe(fullSeq);
    remote.pulls.length = 0;
    expect(await new SyncEngine(again, remote).pull()).toBe(0);
    expect(remote.pulls).toEqual([{ since: fullSeq, got: 0 }]);
  });

  it('two devices saving at the same moment get distinct seqs in push order, and neither misses the other’s rows', async () => {
    const a = await device('office');
    const b = await device('shop', accountantId);
    const ra = createLargeDataset(1100, { fyStart: '2026-04-01', name: 'Office Books' });
    const rb = createSampleCompany({ fyStart: '2026-04-01', name: 'Shop Books' });
    a.store.putMany(ra);
    b.store.putMany(rb);
    const total = ra.length + rb.length;

    const [sa, sb] = await Promise.all([a.sync.save(), b.sync.save()]);
    expect(sa).toEqual({ saved: ra.length, conflicts: [] });
    expect(sb).toEqual({ saved: rb.length, conflicts: [] });

    // The uploads really interleaved on the server (office, shop, office, …) …
    const order = pushLog.map((p) => p.device);
    expect(order.indexOf('shop')).toBeGreaterThan(order.indexOf('office'));
    expect(order.lastIndexOf('office')).toBeGreaterThan(order.indexOf('shop'));
    // … yet each push got one contiguous run of seqs, every later push strictly after the earlier ones.
    let last = 0;
    for (const { seqs } of pushLog) {
      expect(seqs[0]!).toBeGreaterThan(last);
      expect(seqs).toEqual(seqs.map((_, i) => seqs[0]! + i));
      last = seqs[seqs.length - 1]!;
    }
    expect(pushLog.reduce((s, p) => s + p.seqs.length, 0)).toBe(total);
    expect(await serverCount()).toBe(total);

    // One more pull each (the other device's last upload may have landed after this one's final pull).
    await Promise.all([a.sync.pull(), b.sync.pull()]);
    for (const d of [a, b]) {
      expect(d.store.size()).toBe(total);
      expect(d.store.dirtyCount()).toBe(0);
      expect(d.store.lastSeq).toBe(last);
      expect(d.store.list(ra[0]!.id, 'voucher')).toHaveLength(1100);
      expect(d.store.list(rb[0]!.id, 'voucher')).toHaveLength(300);
    }
    expect(totals(b.store, ra[0]!.id)).toEqual(totals(a.store, ra[0]!.id));
    expect(totals(a.store, rb[0]!.id)).toEqual(totals(b.store, rb[0]!.id));
    const c = await device('laptop');
    expect(await c.sync.pull()).toBe(total);
    expect(c.store.lastSeq).toBe(last);
  });

  it('two tabs on one computer share the local copy: a pull or a save in one tab moves the other along', async () => {
    const a = await device('office');
    const records = createSampleCompany({ fyStart: '2026-04-01' });
    const companyId = records[0]!.id;
    a.store.putMany(records);
    await a.sync.save();

    // Same user, same IndexedDB, same BroadcastChannel name.
    const shared = memoryDb();
    const userKey = `tabs-${newId()}`;
    const tab1 = new TallyStore();
    const tab2 = new TallyStore();
    stores.push(tab1, tab2);
    await tab1.open(userKey, { db: shared });
    await tab2.open(userKey, { db: shared });
    const remote2 = pgRemote(adminId, 'tab2');
    const sync1 = new SyncEngine(tab1, pgRemote(adminId, 'tab1'));
    const sync2 = new SyncEngine(tab2, remote2);

    expect(await sync1.pull()).toBe(records.length);
    await vi.waitFor(() => expect(tab2.size()).toBe(records.length));
    await vi.waitFor(() => expect(tab2.lastSeq).toBe(tab1.lastSeq));
    expect(await sync2.pull()).toBe(0);
    expect(remote2.pulls).toEqual([{ since: tab1.lastSeq, got: 0 }]);

    // An edit in tab 2 is unsaved in both tabs; saving it from tab 1 clears both.
    rename(tab2, ledgersOf(tab2, companyId, 'Rent'), 'Rent (tab 2)');
    await tab2.flushed();
    await vi.waitFor(() => expect(tab1.dirtyCount()).toBe(1));
    expect(ledgersOf(tab1, companyId, 'Rent (tab 2)')).toBeDefined();
    expect(await sync1.save()).toEqual({ saved: 1, conflicts: [] });
    await vi.waitFor(() => expect(tab2.dirtyCount()).toBe(0));
    await vi.waitFor(() => expect(tab2.lastSeq).toBe(tab1.lastSeq));
    // Saving in tab 2 afterwards has nothing left to send (no false conflict from a second upload).
    expect(await sync2.save()).toEqual({ saved: 0, conflicts: [] });
    await a.sync.pull();
    expect(ledgersOf(a.store, companyId, 'Rent (tab 2)')).toBeDefined();
  });

  it('unsaved edits survive a restart and the next Save uploads exactly those', async () => {
    const a = await device('office');
    const records = createSampleCompany({ fyStart: '2026-04-01' });
    const companyId = records[0]!.id;
    a.store.putMany(records);
    await a.sync.save();

    const local = memoryDb();
    const first = new TallyStore();
    stores.push(first);
    await first.open(`dirty-restart-${newId()}`, { db: local });
    const remote = pgRemote(adminId, 'laptop');
    await new SyncEngine(first, remote).pull();
    const rentId = ledgersOf(first, companyId, 'Rent').id;
    rename(first, ledgersOf(first, companyId, 'Rent'), 'Rent (edited offline)');
    const voucherId = first.list(companyId, 'voucher')[0]!.id;
    first.remove(voucherId);
    const added = newLedger(first, companyId, 'Added offline');
    await first.flushed();
    first.close(); // the browser is closed before Save is pressed

    const again = new TallyStore();
    stores.push(again);
    await again.open(`dirty-restart-${newId()}`, { db: local });
    expect(again.dirtyCount()).toBe(3);
    remote.pushes.length = 0;
    expect(await new SyncEngine(again, remote).save()).toEqual({ saved: 3, conflicts: [] });
    expect(remote.pushes).toEqual([3]);
    expect(again.dirtyCount()).toBe(0);
    expect((await serverRow(rentId)).data.name).toBe('Rent (edited offline)');
    expect((await serverRow(voucherId)).deleted).toBe(true);
    expect((await serverRow(added.id)).data.name).toBe('Added offline');
  });

  it('a download cut off half way resumes from the last page that reached the local copy', async () => {
    const a = await device('office');
    const records = createLargeDataset(2600, { fyStart: '2026-04-01' });
    a.store.putMany(records);
    await a.sync.save();

    const b = await device('laptop');
    const broken = new SyncEngine(b.store, flaky(b.remote, { failPull: 2 }));
    await expect(broken.pull()).rejects.toThrow('network down');
    expect(broken.status).toMatchObject({ phase: 'error', error: 'network down', downloaded: 1000 });
    expect(b.store.size()).toBe(1000);
    const resumeFrom = await nthServerSeq(1000);
    expect(b.store.lastSeq).toBe(resumeFrom);

    b.remote.pulls.length = 0;
    expect(await b.sync.pull()).toBe(records.length - 1000);
    expect(b.remote.pulls[0]).toEqual({ since: resumeFrom, got: 1000 });
    expect(b.store.size()).toBe(records.length);
    expect(b.store.dirtyCount()).toBe(0);
    expect(b.store.list(records[0]!.id, 'voucher')).toHaveLength(2600);
  });

  it('an upload cut off half way leaves only the unsent rows unsaved; the retry sends just those', async () => {
    const a = await device('office');
    const records = createLargeDataset(1100, { fyStart: '2026-04-01' });
    expect(records.length).toBeGreaterThan(1000);
    a.store.putMany(records);
    const broken = new SyncEngine(a.store, flaky(a.remote, { failPush: 2 }));
    await expect(broken.save()).rejects.toThrow('network down');
    expect(broken.status.phase).toBe('error');
    expect(a.store.dirtyCount()).toBe(records.length - 500);
    expect(await serverCount()).toBe(500);

    a.remote.pushes.length = 0;
    expect(await a.sync.save()).toEqual({ saved: records.length - 500, conflicts: [] });
    expect(a.remote.pushes.reduce((s, n) => s + n, 0)).toBe(records.length - 500);
    expect(await serverCount()).toBe(records.length);
    expect(a.store.dirtyCount()).toBe(0);
  });

  it('a save whose answer never arrived is not reported as a conflict when retried', async () => {
    const a = await device('office');
    const records = createSampleCompany({ fyStart: '2026-04-01' });
    const companyId = records[0]!.id;
    a.store.putMany(records);
    await a.sync.save();

    // 1) The answer is lost; the next background pull brings the same rows back.
    rename(a.store, ledgersOf(a.store, companyId, 'Rent'), 'Rent (answer lost)');
    const added = newLedger(a.store, companyId, 'Added, answer lost');
    await expect(new SyncEngine(a.store, flaky(a.remote, { losePushAnswer: 1 })).save()).rejects.toThrow(
      /answer/,
    );
    expect(a.store.dirtyCount()).toBe(2);
    expect((await serverRow(added.id)).data.name).toBe('Added, answer lost');
    expect(await a.sync.pull()).toBe(2);
    expect(a.store.conflictedRows()).toEqual([]);
    expect(a.store.dirtyCount()).toBe(0);
    expect(await a.sync.save()).toEqual({ saved: 0, conflicts: [] });

    // 2) The answer is lost and the user simply presses Save again.
    rename(a.store, ledgersOf(a.store, companyId, 'Salaries'), 'Salaries (answer lost)');
    a.store.remove(a.store.list(companyId, 'voucher')[0]!.id);
    await expect(new SyncEngine(a.store, flaky(a.remote, { losePushAnswer: 1 })).save()).rejects.toThrow(
      /answer/,
    );
    expect(a.store.dirtyCount()).toBe(2);
    expect(await a.sync.save()).toEqual({ saved: 2, conflicts: [] });
    expect(a.store.dirtyCount()).toBe(0);
    expect(a.sync.status.conflicts).toEqual([]);

    // A real conflict (different content) is still reported.
    const b = await device('shop');
    await b.sync.pull();
    rename(b.store, ledgersOf(b.store, companyId, 'Salaries (answer lost)'), 'Salaries (shop)');
    await b.sync.save();
    rename(a.store, ledgersOf(a.store, companyId, 'Salaries (answer lost)'), 'Salaries (office)');
    const res = await a.sync.save();
    expect(res.saved).toBe(0);
    expect(res.conflicts).toHaveLength(1);
    expect(res.conflicts[0]!.data).toMatchObject({ name: 'Salaries (shop)' });
  });

  it('every kind of record the app stores can be saved (the SQL kind list matches KINDS)', async () => {
    const a = await device('office');
    const companyId = newId();
    a.store.putMany(
      KINDS.map(
        (kind) =>
          ({
            id: kind === 'company' ? companyId : newId(),
            companyId,
            kind,
            deleted: false,
            updatedAt: '',
            data: { name: `Test ${kind}` },
          }) as unknown as TallyRecord,
      ),
    );
    expect(await a.sync.save()).toEqual({ saved: KINDS.length, conflicts: [] });
    const b = await device('laptop');
    expect(await b.sync.pull()).toBe(KINDS.length);
    for (const kind of KINDS) expect(b.store.list(companyId, kind), kind).toHaveLength(1);
  });

  it('deleting a new record whose first save lost its answer still deletes it in the cloud', async () => {
    const a = await device('office');
    const records = createSampleCompany({ fyStart: '2026-04-01' });
    const companyId = records[0]!.id;
    a.store.putMany(records);
    await a.sync.save();

    const added = newLedger(a.store, companyId, 'Created, answer lost');
    await expect(new SyncEngine(a.store, flaky(a.remote, { losePushAnswer: 1 })).save()).rejects.toThrow(
      /answer/,
    );
    expect((await serverRow(added.id)).deleted).toBe(false);
    a.store.remove(added.id);
    expect(await a.sync.save()).toEqual({ saved: 1, conflicts: [] });
    expect(a.store.dirtyCount()).toBe(0);
    expect((await serverRow(added.id)).deleted).toBe(true);
    const b = await device('shop');
    await b.sync.pull();
    expect(b.store.list(companyId, 'ledger').some((l) => l.id === added.id)).toBe(false);
    await a.sync.pull();
    expect(a.store.list(companyId, 'ledger').some((l) => l.id === added.id)).toBe(false);

    // Created and deleted with no push attempt at all: still never uploaded.
    const local = newLedger(a.store, companyId, 'Never saved');
    a.store.remove(local.id);
    expect(await a.sync.save()).toEqual({ saved: 0, conflicts: [] });
    expect(await serverCount(`id = '${local.id}'`)).toBe(0);
  });

  it('a record too large for the cloud stays unsaved without blocking the rest of the save', async () => {
    const a = await device('office');
    const records = createSampleCompany({ fyStart: '2026-04-01' });
    const companyId = records[0]!.id;
    a.store.putMany(records);
    await a.sync.save();

    const big = newLedger(a.store, companyId, 'Huge imported ledger');
    a.store.put({ ...big, data: { ...big.data, narration: 'x'.repeat(600_000) } as Ledger });
    const small = newLedger(a.store, companyId, 'Ordinary ledger');
    await expect(a.sync.save()).rejects.toThrow(/too large/);
    expect((await serverRow(small.id)).data.name).toBe('Ordinary ledger');
    expect(await serverCount(`id = '${big.id}'`)).toBe(0);
    expect(a.store.dirtyRows().map((r) => r.id)).toEqual([big.id]);

    // The server refuses an oversized row on its own and still saves the others in the call.
    const other = newId();
    const res = await a.remote.push([
      {
        id: big.id,
        company_id: companyId,
        kind: 'ledger',
        data: { name: 'x'.repeat(600_000) },
        deleted: false,
        base_seq: 0,
      },
      {
        id: other,
        company_id: companyId,
        kind: 'ledger',
        data: { name: 'Fits' },
        deleted: false,
        base_seq: 0,
      },
    ]);
    expect(res.rejected).toEqual([{ id: big.id, reason: 'too large' }]);
    expect(res.applied.map((x) => x.id)).toEqual([other]);
  });
});
