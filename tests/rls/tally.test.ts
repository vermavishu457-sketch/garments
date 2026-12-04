/**
 * RLS · accounts books (/admin/tally) — `tally_records` + `tally_push()`.
 *
 * Only admins and staff holding the 'accounts' permission may read the cloud copy
 * of the books or write to it, and writes go exclusively through tally_push()
 * (optimistic concurrency, server-assigned seq). Everyone else — anonymous
 * visitors, customers, B2B buyers and staff without 'accounts' — sees nothing and
 * cannot write.
 */
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestUser } from '@/scripts/lib/local-db';
import { ANON, bootWorld, expectDenied, run, SERVICE, truth, user, type Actor, type World } from './helpers';

let db: PGlite;
let w: World;
let accountant: Actor;

const COMPANY = '11111111-1111-4111-8111-111111111111';
const LEDGER = '22222222-2222-4222-8222-222222222222';

type PushResult = {
  applied: { id: string; seq: number }[];
  conflicts: { id: string; seq: number; data: Record<string, unknown> }[];
};

const row = (id: string, kind: string, data: Record<string, unknown>, base_seq = 0, deleted = false) => ({
  id,
  company_id: COMPANY,
  kind,
  data,
  deleted,
  base_seq,
});

async function push(actor: Actor, rows: ReturnType<typeof row>[]): Promise<PushResult> {
  const [res] = await run<{ r: PushResult }>(db, actor, `select public.tally_push($1::jsonb) as r`, [
    JSON.stringify(rows),
  ]);
  return res!.r;
}

async function visibleCount(actor: Actor): Promise<number> {
  const [r] = await run<{ n: number }>(db, actor, `select count(*)::int as n from public.tally_records`);
  return r!.n;
}

beforeAll(async () => {
  ({ db, w } = await bootWorld());
  const id = await createTestUser(db, {
    email: 'accountant@factory.example',
    role: 'staff',
    staffPermissions: ['accounts'],
  });
  accountant = user('staff (accounts)', id);
  // The admin saves a company and one ledger.
  const res = await push(w.actors.admin, [
    row(COMPANY, 'company', { name: 'RLS Garments' }),
    row(LEDGER, 'ledger', { name: 'Cash' }),
  ]);
  expect(res.applied).toHaveLength(2);
});
afterAll(async () => {
  await db.close();
});

describe('tally_records: who can read the books', () => {
  it('anonymous visitors cannot read at all', async () => {
    await expectDenied(run(db, ANON, `select id from public.tally_records`));
  });

  it.each(['alice', 'bob', 'b2b', 'pending'] as const)('customer %s sees nothing', async (key) => {
    expect(await visibleCount(w.actors[key])).toBe(0);
  });

  it.each(['staff', 'manager'] as const)(
    'staff without the accounts permission (%s) sees nothing',
    async (key) => {
      expect(await visibleCount(w.actors[key])).toBe(0);
    },
  );

  it('the admin and staff with the accounts permission see every row', async () => {
    expect(await visibleCount(w.actors.admin)).toBe(2);
    expect(await visibleCount(accountant)).toBe(2);
    const rows = await run<{ id: string; seq: string }>(
      db,
      accountant,
      `select id::text, seq::text from public.tally_records order by seq`,
    );
    expect(rows.map((r) => r.id)).toEqual([COMPANY, LEDGER]);
  });

  it('the service role (server code) sees everything', async () => {
    expect(await visibleCount(SERVICE)).toBe(2);
  });
});

describe('tally_push: who can write', () => {
  it('anonymous visitors cannot call it', async () => {
    await expectDenied(run(db, ANON, `select public.tally_push('[]'::jsonb)`));
  });

  it.each(['alice', 'b2b', 'staff', 'manager'] as const)('%s is refused', async (key) => {
    await expect(push(w.actors[key], [row(LEDGER, 'ledger', { name: 'Hacked' }, 2)])).rejects.toThrow(
      /permission denied/i,
    );
    const [r] = await truth<{ name: string }>(
      db,
      `select data->>'name' as name from public.tally_records where id = $1`,
      [LEDGER],
    );
    expect(r!.name).toBe('Cash');
  });

  it('staff with the accounts permission can write; seq and updated_by are set by the server', async () => {
    const [before] = await truth<{ seq: string }>(
      db,
      `select seq::text from public.tally_records where id = $1`,
      [LEDGER],
    );
    const res = await push(accountant, [
      row(LEDGER, 'ledger', { name: 'Cash in Hand' }, Number(before!.seq)),
    ]);
    expect(res.conflicts).toEqual([]);
    expect(res.applied).toHaveLength(1);
    expect(Number(res.applied[0]!.seq)).toBeGreaterThan(Number(before!.seq));
    const [after] = await truth<{ name: string; updated_by: string; seq: string }>(
      db,
      `select data->>'name' as name, updated_by::text, seq::text from public.tally_records where id = $1`,
      [LEDGER],
    );
    expect(after).toEqual({
      name: 'Cash in Hand',
      updated_by: accountant.id,
      seq: String(res.applied[0]!.seq),
    });
  });

  it('a stale base_seq is returned as a conflict instead of overwriting', async () => {
    const res = await push(w.actors.admin, [row(LEDGER, 'ledger', { name: 'Old edit' }, 1)]);
    expect(res.applied).toEqual([]);
    expect(res.conflicts).toHaveLength(1);
    expect(res.conflicts[0]!.data).toEqual({ name: 'Cash in Hand' });
  });

  it('nobody can write the table directly, not even an admin (only through tally_push)', async () => {
    for (const actor of [w.actors.admin, accountant]) {
      await expectDenied(
        run(
          db,
          actor,
          `insert into public.tally_records (id, company_id, kind, data, seq) values (gen_random_uuid(), $1, 'ledger', '{}', 999999)`,
          [COMPANY],
        ),
      );
      await expectDenied(
        run(db, actor, `update public.tally_records set data = '{}' where id = $1`, [LEDGER]),
      );
      await expectDenied(run(db, actor, `delete from public.tally_records where id = $1`, [LEDGER]));
    }
  });

  it('rejects malformed input', async () => {
    await expect(run(db, w.actors.admin, `select public.tally_push('{}'::jsonb)`)).rejects.toThrow(/array/);
    await expect(
      push(w.actors.admin, [
        { ...row(LEDGER, 'ledger', {}), data: 'x' as unknown as Record<string, unknown> },
      ]),
    ).rejects.toThrow(/data object/);
    await expect(
      push(w.actors.admin, [row('33333333-3333-4333-8333-333333333333', 'not-a-kind', {}, 0)]),
    ).rejects.toThrow(/check/i);
  });

  it('deletes are tombstones that every device can download', async () => {
    const [cur] = await truth<{ seq: string }>(
      db,
      `select seq::text from public.tally_records where id = $1`,
      [LEDGER],
    );
    const res = await push(w.actors.admin, [
      row(LEDGER, 'ledger', { name: 'Cash in Hand' }, Number(cur!.seq), true),
    ]);
    expect(res.applied).toHaveLength(1);
    const rows = await run<{ deleted: boolean }>(
      db,
      accountant,
      `select deleted from public.tally_records where id = $1`,
      [LEDGER],
    );
    expect(rows).toEqual([{ deleted: true }]);
  });
});
